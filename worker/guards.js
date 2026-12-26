// 反滥用核心：D1 原子限流、登录失败冷却、指标、异常检测与注册开关
import { hourKey, sha256Hex } from './util.js';
import { envInt, envNumber, DEFAULTS } from './config.js';

const LOGIN_FAILURE_WINDOW_MS = 60 * 60 * 1000;
const REG_ANOMALY_WINDOW_MS = 10 * 60 * 1000;

/* ---------- 指标 ---------- */
export async function incMetric(env, metric, dim = '', delta = 1) {
  try {
    const h = hourKey();
    await env.DB.prepare(`
      INSERT INTO metrics_hourly(hour_key, metric, dim, count, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(hour_key, metric, dim) DO UPDATE SET
        count = metrics_hourly.count + excluded.count,
        updated_at = excluded.updated_at
    `).bind(h, metric, String(dim || '').slice(0, 80), delta, Date.now()).run();
  } catch (err) {
    // 监控写入失败不应影响业务请求；但记录到 Worker 日志便于排查
    console.error('[metric_failed]', metric, err && err.message || err);
  }
}

export async function recordDbWrites(env, count = 1, dim = '') {
  if (!count) return;
  // 把数据库写入量聚合到同一指标，避免每个请求写多行
  await incMetric(env, 'db_write', dim || 'write', count);
}

/* ---------- D1 固定窗口限流（delta 可用于按“条数/次数”累计，默认 1） ---------- */
export async function consumeRateLimit(env, bucket, limit, windowMs, now = Date.now(), delta = 1) {
  const cutoff = now - windowMs;
  const amount = Math.max(1, Math.trunc(Number(delta) || 1));
  const row = await env.DB.prepare(`
    INSERT INTO rate_limits(bucket, count, window_start, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(bucket) DO UPDATE SET
      count = CASE WHEN rate_limits.window_start <= ? THEN excluded.count ELSE rate_limits.count + excluded.count END,
      window_start = CASE WHEN rate_limits.window_start <= ? THEN ? ELSE rate_limits.window_start END,
      updated_at = ?
    RETURNING count, window_start
  `).bind(bucket, amount, now, now, cutoff, cutoff, now, now).first();
  const count = row ? Number(row.count) : amount;
  const start = row ? Number(row.window_start) : now;
  const allowed = count <= limit;
  return {
    allowed,
    count,
    limit,
    retryAfter: allowed ? 0 : Math.max(1, Math.ceil((start + windowMs - now) / 1000))
  };
}

/* ---------- 登录失败冷却（IP + 账号双桶） ---------- */
export function cooldownMsForFailures(failCount) {
  if (failCount >= 15) return 60 * 60 * 1000;
  if (failCount >= 10) return 10 * 60 * 1000;
  if (failCount >= 7) return 2 * 60 * 1000;
  if (failCount >= 5) return 30 * 1000;
  return 0;
}

export async function getActiveLoginLock(env, guardKeys, now = Date.now()) {
  let lockedUntil = 0;
  for (const key of guardKeys) {
    const row = await env.DB.prepare('SELECT fail_count, window_start, locked_until FROM auth_guard WHERE guard_key = ?').bind(key).first();
    if (!row) continue;
    if (now - Number(row.window_start) > LOGIN_FAILURE_WINDOW_MS) continue;
    if (Number(row.locked_until) > now) lockedUntil = Math.max(lockedUntil, Number(row.locked_until));
  }
  return {
    locked: lockedUntil > now,
    lockedUntil,
    retryAfter: lockedUntil > now ? Math.max(1, Math.ceil((lockedUntil - now) / 1000)) : 0
  };
}

export async function recordLoginFailure(env, guardKeys, now = Date.now()) {
  let maxLockedUntil = 0;
  for (const key of guardKeys) {
    const cutoff = now - LOGIN_FAILURE_WINDOW_MS;
    const row = await env.DB.prepare(`
      INSERT INTO auth_guard(guard_key, fail_count, window_start, locked_until, updated_at)
      VALUES (?, 1, ?, 0, ?)
      ON CONFLICT(guard_key) DO UPDATE SET
        fail_count = CASE WHEN auth_guard.window_start <= ? THEN 1 ELSE auth_guard.fail_count + 1 END,
        window_start = CASE WHEN auth_guard.window_start <= ? THEN ? ELSE auth_guard.window_start END,
        updated_at = ?
      RETURNING fail_count, window_start, locked_until
    `).bind(key, now, now, cutoff, cutoff, now, now).first();
    const failCount = row ? Number(row.fail_count) : 1;
    const cooldown = cooldownMsForFailures(failCount);
    if (cooldown > 0) {
      const until = now + cooldown;
      await env.DB.prepare('UPDATE auth_guard SET locked_until = MAX(locked_until, ?), updated_at = ? WHERE guard_key = ?')
        .bind(until, now, key).run();
      maxLockedUntil = Math.max(maxLockedUntil, until);
    }
  }
  return {
    locked: maxLockedUntil > now,
    lockedUntil: maxLockedUntil,
    retryAfter: maxLockedUntil > now ? Math.max(1, Math.ceil((maxLockedUntil - now) / 1000)) : 0
  };
}

export async function clearLoginGuard(env, guardKey) {
  await env.DB.prepare('DELETE FROM auth_guard WHERE guard_key = ?').bind(guardKey).run();
}

/* ---------- 设置与注册开关 ---------- */
function settingStmt(env, key, value, now) {
  return env.DB.prepare(`
    INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).bind(key, String(value), now);
}

export async function getRegistrationState(env, now = Date.now()) {
  const rows = await env.DB.prepare(
    "SELECT key, value FROM settings WHERE key IN ('registration_enabled','registration_closed_reason','auto_closed_until','reg_limit_per_hour')"
  ).all();
  const map = {};
  for (const row of rows.results || []) map[row.key] = row.value;
  let enabled = map.registration_enabled !== '0';
  let reason = map.registration_closed_reason || '';
  let autoClosedUntil = Number(map.auto_closed_until) || 0;
  const configuredLimit = Number(map.reg_limit_per_hour);
  const limitPerHour = Number.isInteger(configuredLimit) && configuredLimit >= 1 && configuredLimit <= 20
    ? configuredLimit
    : envInt(env, 'REG_LIMIT_PER_HOUR', DEFAULTS.REG_LIMIT_PER_HOUR);

  if (!enabled && autoClosedUntil > 0 && now >= autoClosedUntil) {
    // 自动关闭到期后自动恢复；管理员手动关闭（auto_closed_until=0）不会自动恢复
    await env.DB.batch([
      settingStmt(env, 'registration_enabled', '1', now),
      settingStmt(env, 'registration_closed_reason', '', now),
      settingStmt(env, 'auto_closed_until', '0', now)
    ]);
    await recordAnomaly(env, {
      type: 'registration_auto_reopened',
      detail: 'auto-closed registration window expired; reopened automatically'
    });
    return { enabled: true, reason: '', autoClosedUntil: 0, limitPerHour };
  }
  return { enabled, reason, autoClosedUntil: enabled ? 0 : autoClosedUntil, limitPerHour };
}

export async function setRegistrationEnabled(env, enabled, reason, now = Date.now(), autoCloseMs = 0) {
  const autoUntil = enabled ? 0 : (autoCloseMs > 0 ? now + autoCloseMs : 0);
  await env.DB.batch([
    settingStmt(env, 'registration_enabled', enabled ? '1' : '0', now),
    settingStmt(env, 'registration_closed_reason', enabled ? '' : String(reason || 'admin_manual').slice(0, 80), now),
    settingStmt(env, 'auto_closed_until', String(autoUntil), now)
  ]);
  return { enabled: enabled, reason: enabled ? '' : String(reason || 'admin_manual').slice(0, 80), autoClosedUntil: autoUntil };
}

export async function setRegistrationLimit(env, limitPerHour, now = Date.now()) {
  await settingStmt(env, 'reg_limit_per_hour', String(limitPerHour), now).run();
}

/* ---------- 注册事件、异常检测与告警 ---------- */
export async function recordRegistrationEvent(env, { ipHash, usernameHash, outcome, reason }) {
  try {
    const now = Date.now();
    await env.DB.prepare(
      'INSERT INTO registration_events(created_at, ip_hash, username_hash, outcome, reason) VALUES (?,?,?,?,?)'
    ).bind(now, ipHash || '', usernameHash || '', outcome, String(reason || '').slice(0, 80)).run();
    if (Math.random() < 0.02) {
      await env.DB.prepare('DELETE FROM registration_events WHERE created_at < ?').bind(now - 7 * 24 * 60 * 60 * 1000).run();
    }
  } catch (err) {
    console.error('[reg_event_failed]', err && err.message || err);
  }
}

export async function recordAnomaly(env, { type, ipHash = '', detail = '', severity = 'warn' }) {
  try {
    await env.DB.prepare(
      'INSERT INTO anomaly_events(created_at, event_type, ip_hash, detail, severity) VALUES (?,?,?,?,?)'
    ).bind(Date.now(), String(type).slice(0, 64), ipHash || '', String(detail || '').slice(0, 500), severity).run();
  } catch (err) {
    console.error('[anomaly_log_failed]', err && err.message || err);
  }
}

export async function evaluateRegistrationAnomaly(env, now = Date.now()) {
  const state = await getRegistrationState(env, now);
  if (!state.enabled) return { closed: false, alreadyClosed: true };
  const since = now - REG_ANOMALY_WINDOW_MS;
  // 只统计真正进入注册流程的尝试（被 IP 限流拦下或注册关闭期间的请求不再写事件、不参与判定）。
  // 失败 / 尝试类异常还要求来自足够多的不同 IP，避免单一来源刷请求把全站注册刷关。
  const row = await env.DB.prepare(`
    SELECT COUNT(*) AS attempts,
           COALESCE(SUM(CASE WHEN outcome = 'success' THEN 1 ELSE 0 END), 0) AS success,
           COALESCE(SUM(CASE WHEN outcome IN ('failure','turnstile_failed') THEN 1 ELSE 0 END), 0) AS failures,
           COUNT(DISTINCT CASE WHEN outcome IN ('failure','turnstile_failed') THEN ip_hash END) AS failure_ips,
           COUNT(DISTINCT ip_hash) AS ip_count
    FROM registration_events
    WHERE created_at >= ? AND outcome IN ('attempt','success','failure','turnstile_failed')
  `).bind(since).first();
  const attempts = Number(row && row.attempts || 0);
  const success = Number(row && row.success || 0);
  const failures = Number(row && row.failures || 0);
  const failureIps = Number(row && row.failure_ips || 0);
  const ipCount = Number(row && row.ip_count || 0);
  const maxSuccess = envNumber(env, 'AUTO_CLOSE_REG_SUCCESS_10M', DEFAULTS.AUTO_CLOSE_REG_SUCCESS_10M);
  const maxFailures = envNumber(env, 'AUTO_CLOSE_REG_FAILURES_10M', DEFAULTS.AUTO_CLOSE_REG_FAILURES_10M);
  const maxAttempts = envNumber(env, 'AUTO_CLOSE_REG_ATTEMPTS_10M', DEFAULTS.AUTO_CLOSE_REG_ATTEMPTS_10M);
  const minIps = envInt(env, 'AUTO_CLOSE_MIN_IPS', DEFAULTS.AUTO_CLOSE_MIN_IPS);
  const failureBurst = failures >= maxFailures && failureIps >= minIps;
  const attemptBurst = attempts >= maxAttempts && ipCount >= minIps;
  const triggered = success >= maxSuccess || failureBurst || attemptBurst;
  if (!triggered) return { closed: false, attempts, success, failures, failureIps, ipCount };
  const reopenMinutes = envInt(env, 'AUTO_REOPEN_MINUTES', DEFAULTS.AUTO_REOPEN_MINUTES);
  await setRegistrationEnabled(env, false, 'auto_anomaly', now, reopenMinutes * 60 * 1000);
  await recordAnomaly(env, {
    type: 'registration_auto_closed',
    detail: JSON.stringify({
      windowMinutes: 10, attempts, success, failures, failureIps, ipCount,
      thresholds: { maxAttempts, maxSuccess, maxFailures, minIps }, reopenMinutes
    }),
    severity: 'critical'
  });
  return { closed: true, attempts, success, failures, failureIps, ipCount };
}

export async function hashUsernameForEvent(usernameNorm) {
  return sha256Hex('user|' + String(usernameNorm || ''));
}