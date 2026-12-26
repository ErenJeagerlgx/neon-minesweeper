// NEON MINESWEEPER · Cloudflare Workers API 入口
// 独立账号 + D1 云端战绩 + Turnstile + 分级限流 + 异常监控与注册开关
import {
  APP_NAME, SESSION_COOKIE, SESSION_TTL_MS, MAX_BODY_SINGLE, MAX_BODY_SYNC, MAX_BODY_MERGE,
  MAX_BODY_UNFINISHED, MAX_UNFINISHED_JSON_CHARS,
  MAX_RECORDS_PER_SYNC, MAX_RECORDS_PER_MERGE, DEFAULTS, envInt, envNumber
} from './config.js';
import {
  AppError, nowMs, jsonResponse, errorResponse, allowedOrigins, getClientIp, hashIp, hashUserAgent,
  sha256Hex, constantTimeEqual, buildSessionCookie, clearSessionCookie, hourKey
} from './util.js';
import { readJsonBody, sanitizeRecord, sanitizeUnfinishedGame } from './validate.js';
import { encodeUnfinishedStorage } from './unfinished-store.js';
import {
  hashPassword, verifyPassword, dummyPasswordCheck, createSession, getSessionUser,
  destroySessionByRequest, publicUser, buildSnapshot
} from './auth.js';
import {
  incMetric, recordDbWrites, consumeRateLimit, getActiveLoginLock, recordLoginFailure,
  clearLoginGuard, getRegistrationState, setRegistrationEnabled, setRegistrationLimit,
  recordRegistrationEvent, recordAnomaly, evaluateRegistrationAnomaly, hashUsernameForEvent
} from './guards.js';
import { verifyTurnstile, assertTurnstileUnused, consumeTurnstileToken } from './turnstile.js';
import { insertScore, refreshBestForConfig, processRecordsBatch } from './scores.js';
import {
  normalizeUsername, isValidUsername, isValidPassword, cleanText
} from './util.js';

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  }
};

function corsHeadersFor(origin) {
  const headers = new Headers();
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Vary', 'Origin');
    headers.set('Access-Control-Expose-Headers', 'Retry-After');
  }
  return headers;
}

function withCors(response, origin) {
  if (!origin) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Credentials', 'true');
  headers.set('Vary', 'Origin');
  headers.set('Access-Control-Expose-Headers', 'Retry-After');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function preflight(origin) {
  const headers = corsHeadersFor(origin);
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Neon-Requested-With');
  headers.set('Access-Control-Max-Age', '86400');
  return new Response(null, { status: 204, headers });
}

function routeKeyFor(pathname, method) {
  if (pathname === '/api/health') return 'health';
  if (pathname === '/api/state') return 'state';
  if (pathname === '/api/auth/register') return 'auth_register';
  if (pathname === '/api/auth/login') return 'auth_login';
  if (pathname === '/api/auth/logout') return 'auth_logout';
  if (pathname === '/api/scores' && method === 'GET') return 'scores_get';
  if (pathname === '/api/scores' && method === 'POST') return 'scores_post';
  if (pathname === '/api/scores/sync') return 'scores_sync';
  if (pathname === '/api/scores/merge') return 'scores_merge';
  if (pathname === '/api/unfinished' && method === 'POST') return 'unfinished_save';
  if (pathname === '/api/unfinished/discard' && method === 'POST') return 'unfinished_discard';
  if (pathname === '/api/admin/metrics') return 'admin_metrics';
  if (pathname === '/api/admin/registration') return 'admin_registration';
  return 'unknown';
}

function requireClientHeader(request) {
  // CSRF 防护：浏览器跨站表单无法设置自定义头；同时配合 Origin 白名单与 SameSite Cookie。
  if (request.headers.get('x-neon-requested-with') !== 'neon-minesweeper') {
    throw new AppError(403, 'bad_origin');
  }
}

async function enforceIpRate(env, prefix, ipHash, limit, windowMs, now, code = 'too_many_requests', dim = '') {
  const rl = await consumeRateLimit(env, prefix + ipHash, limit, windowMs, now);
  if (!rl.allowed) {
    await incMetric(env, 'api_rate_limited', dim || prefix);
    throw new AppError(429, code, null, { retryAfter: rl.retryAfter });
  }
  return rl;
}

async function enforceUserRate(env, prefix, userId, limit, windowMs, now, code = 'too_many_requests', dim = '') {
  const rl = await consumeRateLimit(env, prefix + userId, limit, windowMs, now);
  if (!rl.allowed) {
    await incMetric(env, 'api_rate_limited', dim || prefix);
    throw new AppError(429, code, null, { retryAfter: rl.retryAfter });
  }
  return rl;
}

// 成绩写入“按条数”配额：与请求次数限流互补，防止单个账号一次带很多条把 D1 写入额度放大。
// sync：每分钟 + 每天；merge：只占每天（单次请求本身已限 500 条、每小时 10 次）。
async function enforceScoreRecordQuota(env, userId, recordCount, now, opts) {
  const count = Math.max(0, Math.trunc(Number(recordCount) || 0));
  if (!count) return;
  const options = opts || {};
  if (options.perDay) {
    const perDay = envInt(env, 'SCORE_RECORDS_PER_DAY', DEFAULTS.SCORE_RECORDS_PER_DAY);
    const day = await consumeRateLimit(env, 'score_records_day:user:' + userId, perDay, 24 * 60 * 60 * 1000, now, count);
    if (!day.allowed) {
      await incMetric(env, 'api_rate_limited', 'score_records_day');
      throw new AppError(429, 'too_many_requests', null, { retryAfter: day.retryAfter });
    }
  }
  if (options.perMinute) {
    const perMinute = envInt(env, 'SCORE_RECORDS_PER_MIN', DEFAULTS.SCORE_RECORDS_PER_MIN);
    const minute = await consumeRateLimit(env, 'score_records_min:user:' + userId, perMinute, 60 * 1000, now, count);
    if (!minute.allowed) {
      await incMetric(env, 'api_rate_limited', 'score_records_min');
      throw new AppError(429, 'too_many_requests', null, { retryAfter: minute.retryAfter });
    }
  }
}

async function requireUser(env, request, now) {
  const user = await getSessionUser(env, request, now);
  if (!user) throw new AppError(401, 'unauthorized');
  return user;
}

async function handleRequest(request, env, ctx) {
  const url = new URL(request.url);
  const method = (request.method || 'GET').toUpperCase();
  const now = nowMs();
  const origin = request.headers.get('origin') || '';
  const allowed = allowedOrigins(env);

  if (origin && !allowed.includes(origin)) {
    return errorResponse(403, 'bad_origin');
  }
  if (method === 'OPTIONS') {
    return preflight(origin);
  }
  if (!url.pathname.startsWith('/api/')) {
    return errorResponse(404, 'not_found');
  }

  const routeKey = routeKeyFor(url.pathname, method);
  try {
    const ip = getClientIp(request);
    const ipHash = await hashIp(env, ip);
    await incMetric(env, 'api_request', routeKey);

    let response;
    if (url.pathname === '/api/health' && method === 'GET') {
      response = await handleHealth(request, env, now, ipHash);
    } else if (url.pathname === '/api/state' && method === 'GET') {
      response = await handleState(request, env, now, ipHash);
    } else if (url.pathname === '/api/auth/register' && method === 'POST') {
      requireClientHeader(request);
      response = await handleRegister(request, env, now, ip, ipHash);
    } else if (url.pathname === '/api/auth/login' && method === 'POST') {
      requireClientHeader(request);
      response = await handleLogin(request, env, now, ip, ipHash);
    } else if (url.pathname === '/api/auth/logout' && method === 'POST') {
      requireClientHeader(request);
      response = await handleLogout(request, env, now, ipHash);
    } else if (url.pathname === '/api/scores' && method === 'GET') {
      response = await handleScoresGet(request, env, now, ipHash);
    } else if (url.pathname === '/api/scores' && method === 'POST') {
      requireClientHeader(request);
      response = await handleScoreSingle(request, env, now, ipHash);
    } else if (url.pathname === '/api/scores/sync' && method === 'POST') {
      requireClientHeader(request);
      response = await handleScoresSync(request, env, now, ipHash);
    } else if (url.pathname === '/api/scores/merge' && method === 'POST') {
      requireClientHeader(request);
      response = await handleScoresMerge(request, env, now, ipHash);
    } else if (url.pathname === '/api/unfinished' && method === 'POST') {
      requireClientHeader(request);
      response = await handleUnfinishedSave(request, env, now, ipHash);
    } else if (url.pathname === '/api/unfinished/discard' && method === 'POST') {
      requireClientHeader(request);
      response = await handleUnfinishedDiscard(request, env, now, ipHash);
    } else if (url.pathname === '/api/admin/metrics' && method === 'GET') {
      response = await handleAdminMetrics(request, env, now, ipHash, url);
    } else if (url.pathname === '/api/admin/registration' && method === 'POST') {
      response = await handleAdminRegistration(request, env, now, ipHash);
    } else if (routeKey === 'unknown') {
      throw new AppError(404, 'not_found');
    } else {
      throw new AppError(405, 'method_not_allowed');
    }
    return withCors(response, origin);
  } catch (err) {
    if (err instanceof AppError) {
      const extraHeaders = new Headers();
      if (err.extra && typeof err.extra === 'object') {
        if (err.extra.retryAfter) extraHeaders.set('Retry-After', String(err.extra.retryAfter));
      }
      return withCors(errorResponse(err.status, err.code, err.message, extraHeaders, err.extra), origin);
    }
    console.error('[worker_error]', routeKey, err && err.stack || err);
    return withCors(errorResponse(500, 'internal_error'), origin);
  }
}

/* ---------- 健康检查与状态 ---------- */
async function handleHealth(request, env, now, ipHash) {
  await enforceIpRate(env, 'health:ip:', ipHash, 240, 60 * 1000, now);
  const reg = await getRegistrationState(env, now);
  return jsonResponse(200, {
    ok: true,
    service: APP_NAME,
    storage: 'd1',
    time: new Date(now).toISOString(),
    environment: env.ENVIRONMENT || 'development',
    registrationEnabled: reg.enabled,
    turnstileConfigured: !!(env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY),
    turnstileSiteKey: env.TURNSTILE_SITE_KEY || '',
    wechatConfigured: false,
    demoLogin: false
  });
}

async function handleState(request, env, now, ipHash) {
  await enforceIpRate(env, 'state:ip:', ipHash, envInt(env, 'STATE_PER_MIN', DEFAULTS.STATE_PER_MIN), 60 * 1000, now);
  const user = await getSessionUser(env, request, now);
  const snapshot = await buildSnapshot(env, user, 100, now);
  return jsonResponse(200, snapshot);
}

/* ---------- 注册 ---------- */
async function rejectRegistration(env, { ipHash, usernameHash, outcome, reason, code, status, now, extra }) {
  await recordRegistrationEvent(env, { ipHash, usernameHash, outcome, reason });
  await incMetric(env, 'registration_failure', reason || code || 'unknown');
  if (reason !== 'turnstile_unavailable') {
    await incMetric(env, 'anomalous_ip', String(ipHash || '').slice(0, 12));
  }
  await evaluateRegistrationAnomaly(env, now);
  throw new AppError(status, code, null, extra || null);
}

async function handleRegister(request, env, now, ip, ipHash) {
  let regState = await getRegistrationState(env, now);

  // 1) 基于 IP 的原子固定窗口限流：默认每小时 3 次（可通过 env 或管理员设置调整）
  //    被限流拦下的请求直接返回 429：不写注册事件、不参与自动关闭判定，防止单一来源刷请求把全站注册刷关。
  const rl = await consumeRateLimit(env, 'reg:ip:' + ipHash, regState.limitPerHour, 60 * 60 * 1000, now);
  if (!rl.allowed) {
    await incMetric(env, 'api_rate_limited', 'auth_register');
    throw new AppError(429, 'registration_rate_limited', null, { retryAfter: rl.retryAfter, limitPerHour: regState.limitPerHour });
  }
  // 注册已关闭期间直接返回 503：同样不写事件、不参与异常判定。
  if (!regState.enabled) {
    throw new AppError(503, 'registration_closed');
  }
  await incMetric(env, 'registration_attempt', 'register');

  let body;
  try {
    body = await readJsonBody(request, MAX_BODY_SINGLE);
  } catch (err) {
    if (err instanceof AppError) {
      await rejectRegistration(env, {
        ipHash, usernameHash: '', outcome: 'failure', reason: err.code,
        code: err.code, status: err.status, now
      });
    }
    throw err;
  }

  const usernameRaw = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const usernameNorm = normalizeUsername(usernameRaw);
  const usernameHash = await hashUsernameForEvent(usernameNorm || 'invalid');

  if (!isValidUsername(usernameRaw)) {
    await rejectRegistration(env, {
      ipHash, usernameHash, outcome: 'failure', reason: 'invalid_username',
      code: 'invalid_username', status: 400, now
    });
  }
  if (!isValidPassword(password)) {
    await rejectRegistration(env, {
      ipHash, usernameHash, outcome: 'failure', reason: 'invalid_password',
      code: 'invalid_password', status: 400, now
    });
  }

  // 2) Turnstile：必须在服务端向 Cloudflare 校验；缺失/过期/重放/异常一律拒绝
  const token = typeof body.turnstileToken === 'string'
    ? body.turnstileToken
    : (typeof body['cf-turnstile-response'] === 'string' ? body['cf-turnstile-response'] : '');
  if (!token || token.length < 8 || token.length > 4096) {
    await rejectRegistration(env, {
      ipHash, usernameHash, outcome: 'turnstile_failed', reason: 'missing_token',
      code: 'turnstile_failed', status: 403, now
    });
  }
  const tokenHash = await sha256Hex(token);
  try {
    await assertTurnstileUnused(env, tokenHash, now);
  } catch (err) {
    await rejectRegistration(env, {
      ipHash, usernameHash, outcome: 'turnstile_failed', reason: 'replay',
      code: 'turnstile_failed', status: 403, now
    });
  }
  try {
    await verifyTurnstile(env, token, ip);
  } catch (err) {
    const code = (err instanceof AppError) ? err.code : 'turnstile_unavailable';
    const status = (err instanceof AppError) ? err.status : 503;
    await rejectRegistration(env, {
      ipHash, usernameHash, outcome: 'turnstile_failed', reason: code,
      code, status, now
    });
  }
  try {
    await consumeTurnstileToken(env, tokenHash, ipHash, now);
  } catch (err) {
    await rejectRegistration(env, {
      ipHash, usernameHash, outcome: 'turnstile_failed', reason: 'replay_race',
      code: 'turnstile_failed', status: 403, now
    });
  }

  // 3) 唯一性检查；数据库 UNIQUE 约束兜底并发注册
  const existing = await env.DB.prepare('SELECT id FROM users WHERE username_norm = ?').bind(usernameNorm).first();
  if (existing) {
    await rejectRegistration(env, {
      ipHash, usernameHash, outcome: 'failure', reason: 'username_taken',
      code: 'username_taken', status: 409, now
    });
  }

  const passwordHash = await hashPassword(password);
  const userId = crypto.randomUUID();
  try {
    await env.DB.prepare(`
      INSERT INTO users(id, username, username_norm, password_hash, role, status, created_at, updated_at)
      VALUES (?,?,?,?, 'user', 'active', ?, ?)
    `).bind(userId, cleanText(usernameRaw, 24), usernameNorm, passwordHash, now, now).run();
  } catch (err) {
    if (/UNIQUE|constraint/i.test(String(err && err.message || err))) {
      await rejectRegistration(env, {
        ipHash, usernameHash, outcome: 'failure', reason: 'username_taken',
        code: 'username_taken', status: 409, now
      });
    }
    throw err;
  }
  await recordDbWrites(env, 1, 'user_insert');
  await incMetric(env, 'registration_success', 'register');
  await recordRegistrationEvent(env, { ipHash, usernameHash, outcome: 'success', reason: 'ok' });

  // 4) 新会话（随机会话 ID、防固定）
  const uaHash = await hashUserAgent(request);
  await destroySessionByRequest(env, request);
  const session = await createSession(env, userId, ipHash, uaHash, now);
  await recordDbWrites(env, 1, 'session_create');

  // 5) 异常批量注册检测（达到阈值自动暂时关闭注册，已有用户登录/游玩不受影响）
  await evaluateRegistrationAnomaly(env, now);

  const userRow = { id: userId, username: cleanText(usernameRaw, 24), username_norm: usernameNorm, role: 'user', status: 'active', created_at: now };
  const snapshot = await buildSnapshot(env, userRow, 100, now);
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return jsonResponse(200, snapshot, {
    'Set-Cookie': buildSessionCookie(request, env, session.token, maxAge)
  });
}

/* ---------- 登录 ---------- */
async function handleLogin(request, env, now, ip, ipHash) {
  await incMetric(env, 'login_attempt', 'login');
  const loginLimit = envInt(env, 'LOGIN_LIMIT_PER_10MIN', DEFAULTS.LOGIN_LIMIT_PER_10MIN);
  const rl = await consumeRateLimit(env, 'login:ip:' + ipHash, loginLimit, 10 * 60 * 1000, now);
  if (!rl.allowed) {
    await incMetric(env, 'login_failure', 'rate_limited');
    await incMetric(env, 'anomalous_ip', ipHash.slice(0, 12));
    throw new AppError(429, 'too_many_attempts', null, { retryAfter: rl.retryAfter });
  }

  let body;
  try {
    body = await readJsonBody(request, MAX_BODY_SINGLE);
  } catch (err) {
    await incMetric(env, 'login_failure', 'invalid_request');
    throw err;
  }
  const usernameRaw = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const usernameNorm = normalizeUsername(usernameRaw);
  const validShape = isValidUsername(usernameRaw) && typeof password === 'string' && password.length >= 1 && password.length <= 128;
  const accountSeed = validShape ? usernameNorm : ('invalid|' + (await sha256Hex(usernameRaw.slice(0, 80))));
  const accountHash = await sha256Hex('acct|' + accountSeed);
  const ipKey = 'ip:' + ipHash;
  const acctKey = 'acct:' + accountHash;

  // 冷却检查：IP 桶（防止换用户名绕过）+ 账号桶（防止换 IP 打同一账号）
  const lock = await getActiveLoginLock(env, [ipKey, acctKey], now);
  if (lock.locked) {
    await incMetric(env, 'login_failure', 'cooldown');
    throw new AppError(429, 'too_many_attempts', null, { retryAfter: lock.retryAfter });
  }

  let user = null;
  if (validShape) {
    user = await env.DB.prepare(
      'SELECT id, username, username_norm, password_hash, role, status, created_at FROM users WHERE username_norm = ?'
    ).bind(usernameNorm).first();
  }
  let ok = false;
  if (user && user.status === 'active') {
    ok = await verifyPassword(password, user.password_hash);
  } else {
    // 不存在 / 格式不合法 / 已禁用：执行等时 dummy PBKDF2 并返回同样的错误
    await dummyPasswordCheck(password || 'x');
    ok = false;
  }

  if (!ok) {
    const failure = await recordLoginFailure(env, [ipKey, acctKey], now);
    await incMetric(env, 'login_failure', 'invalid_credentials');
    await incMetric(env, 'anomalous_ip', ipHash.slice(0, 12));
    if (failure.locked) {
      await recordAnomaly(env, {
        type: 'login_cooldown_triggered',
        ipHash: ipHash.slice(0, 16),
        detail: 'progressive cooldown after repeated login failures',
        severity: 'warn'
      });
      throw new AppError(429, 'too_many_attempts', null, { retryAfter: failure.retryAfter });
    }
    throw new AppError(401, 'invalid_credentials');
  }

  // 成功：清账号失败桶，但不重置 IP 失败桶（防止用一个已知账号重置攻击 IP 的失败计数）
  await clearLoginGuard(env, acctKey);
  await env.DB.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').bind(now, now, user.id).run();
  await incMetric(env, 'login_success', 'login');
  await recordDbWrites(env, 1, 'login_update');

  const uaHash = await hashUserAgent(request);
  await destroySessionByRequest(env, request);
  const session = await createSession(env, user.id, ipHash, uaHash, now);
  const snapshot = await buildSnapshot(env, user, 100, now);
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return jsonResponse(200, snapshot, {
    'Set-Cookie': buildSessionCookie(request, env, session.token, maxAge)
  });
}

async function handleLogout(request, env, now, ipHash) {
  await enforceIpRate(env, 'logout:ip:', ipHash, 120, 60 * 1000, now);
  await destroySessionByRequest(env, request);
  return jsonResponse(200, { ok: true }, {
    'Set-Cookie': clearSessionCookie(request, env)
  });
}

/* ---------- 战绩读取与上传 ---------- */
function recordToClient(rec) {
  return {
    id: rec.id,
    mode: rec.mode,
    difficulty: rec.difficulty,
    size: rec.size,
    result: rec.result,
    elapsedSec: rec.elapsedSec,
    playedAt: new Date(rec.playedAt).toISOString(),
    rows: rec.rows,
    cols: rec.cols,
    mines: rec.mines,
    skills: rec.skillsJson ? (() => { try { return JSON.parse(rec.skillsJson); } catch (err) { return null; } })() : null
  };
}

async function handleScoresGet(request, env, now, ipHash) {
  const user = await requireUser(env, request, now);
  await enforceUserRate(env, 'scores_get:user:', user.id, 120, 60 * 1000, now);
  const snapshot = await buildSnapshot(env, user, 200, now);
  return jsonResponse(200, snapshot);
}

async function handleScoreSingle(request, env, now, ipHash) {
  const user = await requireUser(env, request, now);
  await enforceUserRate(env, 'score_single:user:', user.id, envInt(env, 'SCORE_SINGLE_PER_MIN', DEFAULTS.SCORE_SINGLE_PER_MIN), 60 * 1000, now);
  const body = await readJsonBody(request, MAX_BODY_SINGLE);
  const raw = (body.record && typeof body.record === 'object' && !Array.isArray(body.record)) ? body.record : body;
  const rec = sanitizeRecord(raw);
  if (!rec) throw new AppError(400, 'invalid_record');
  const inserted = await insertScore(env, user.id, rec, now);
  // 无论是否重复都刷新该配置最佳成绩，修复缺失投影且保证服务端权威
  const bestsRefreshed = await refreshBestForConfig(env, user.id, rec, now) ? 1 : 0;
  if (inserted) {
    await recordDbWrites(env, 1, 'score_insert');
    if (bestsRefreshed) await recordDbWrites(env, 1, 'best_upsert');
  }
  const snapshot = await buildSnapshot(env, user, 100, now);
  return jsonResponse(200, Object.assign({
    duplicate: !inserted,
    record: recordToClient(rec)
  }, snapshot));
}

function parseRecordsArray(body, maxRecords) {
  if (!Array.isArray(body.records)) throw new AppError(400, 'invalid_request');
  if (body.records.length > maxRecords) throw new AppError(413, 'too_many_records', null, { max: maxRecords });
  const valid = [];
  let skipped = 0;
  for (const raw of body.records) {
    const rec = sanitizeRecord(raw);
    if (rec) valid.push(rec); else skipped++;
  }
  return { valid, skipped };
}

async function handleScoresSync(request, env, now, ipHash) {
  const user = await requireUser(env, request, now);
  await enforceUserRate(env, 'score_sync:user:', user.id, envInt(env, 'SCORE_SYNC_PER_MIN', DEFAULTS.SCORE_SYNC_PER_MIN), 60 * 1000, now);
  const body = await readJsonBody(request, MAX_BODY_SYNC);
  const { valid, skipped } = parseRecordsArray(body, MAX_RECORDS_PER_SYNC);
  // 按“条数”的写入配额：防止单账号用满额数组把 D1 写入放大（每分钟 400 条 + 每天 1000 条）
  await enforceScoreRecordQuota(env, user.id, valid.length, now, { perDay: true, perMinute: true });
  // 注意：body.bests 被完全忽略，最佳成绩只能由服务端根据合法胜利记录计算。
  const result = await processRecordsBatch(env, user.id, valid, now);
  const snapshot = await buildSnapshot(env, user, 200, now);
  return jsonResponse(200, Object.assign({
    accepted: valid.length,
    skipped,
    inserted: result.inserted,
    duplicates: result.duplicates,
    bestsRefreshed: result.bestsRefreshed
  }, snapshot));
}

async function handleScoresMerge(request, env, now, ipHash) {
  const user = await requireUser(env, request, now);
  const limitPerHour = envInt(env, 'MERGE_PER_HOUR', DEFAULTS.MERGE_PER_HOUR);
  const ipLimitPerHour = envInt(env, 'MERGE_IP_PER_HOUR', DEFAULTS.MERGE_IP_PER_HOUR);
  await enforceUserRate(env, 'merge:user:', user.id, limitPerHour, 60 * 60 * 1000, now, 'too_many_requests', 'merge');
  await enforceIpRate(env, 'merge:ip:', ipHash, ipLimitPerHour, 60 * 60 * 1000, now, 'too_many_requests', 'merge');
  const body = await readJsonBody(request, MAX_BODY_MERGE);
  const { valid, skipped } = parseRecordsArray(body, MAX_RECORDS_PER_MERGE);
  // 同样占用每天 1000 条的写入配额（单次最多 500 条、每小时 10 次已另有请求级限流）
  await enforceScoreRecordQuota(env, user.id, valid.length, now, { perDay: true });
  // 游客合并同样不接受客户端自报 bests，不覆盖服务端已有记录（INSERT OR IGNORE）。
  const result = await processRecordsBatch(env, user.id, valid, now);
  const snapshot = await buildSnapshot(env, user, 200, now);
  return jsonResponse(200, Object.assign({
    merged: true,
    accepted: valid.length,
    skipped,
    inserted: result.inserted,
    duplicates: result.duplicates,
    bestsRefreshed: result.bestsRefreshed
  }, snapshot));
}

/* ---------- 未完成对局暂存（每个账号单槽） ---------- */
async function handleUnfinishedSave(request, env, now, ipHash) {
  const user = await requireUser(env, request, now);
  await enforceUserRate(env, 'unfinished_save:user:', user.id, envInt(env, 'UNFINISHED_SAVE_PER_MIN', DEFAULTS.UNFINISHED_SAVE_PER_MIN), 60 * 1000, now, 'too_many_requests', 'unfinished');
  const body = await readJsonBody(request, MAX_BODY_UNFINISHED);
  const raw = (body.game && typeof body.game === 'object' && !Array.isArray(body.game)) ? body.game : body;
  const game = sanitizeUnfinishedGame(raw, now);
  if (!game) throw new AppError(400, 'invalid_unfinished_game');
  const compactJson = encodeUnfinishedStorage(game);
  const gameJson = compactJson != null ? compactJson : JSON.stringify(game);
  if (gameJson.length > MAX_UNFINISHED_JSON_CHARS) throw new AppError(413, 'payload_too_large');
  await env.DB.prepare(`
    INSERT INTO unfinished_games (user_id, game_json, mode, difficulty, size, elapsed_sec, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      game_json = excluded.game_json,
      mode = excluded.mode,
      difficulty = excluded.difficulty,
      size = excluded.size,
      elapsed_sec = excluded.elapsed_sec,
      updated_at = excluded.updated_at
  `).bind(user.id, gameJson, game.mode, game.difficulty, game.size, game.elapsedSec, now).run();
  await recordDbWrites(env, 1, 'unfinished_upsert');
  return jsonResponse(200, { ok: true, unfinished: game });
}

async function handleUnfinishedDiscard(request, env, now, ipHash) {
  const user = await requireUser(env, request, now);
  await enforceUserRate(env, 'unfinished_discard:user:', user.id, envInt(env, 'UNFINISHED_DISCARD_PER_MIN', DEFAULTS.UNFINISHED_DISCARD_PER_MIN), 60 * 1000, now, 'too_many_requests', 'unfinished');
  const result = await env.DB.prepare('DELETE FROM unfinished_games WHERE user_id = ?').bind(user.id).run();
  const changes = Number(result && result.meta && result.meta.changes) || 0;
  if (changes > 0) await recordDbWrites(env, changes, 'unfinished_delete');
  return jsonResponse(200, { ok: true, discarded: changes > 0 });
}

/* ---------- 管理员接口 ---------- */
async function requireAdmin(env, request, ipHash, now) {
  if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 16) throw new AppError(503, 'admin_disabled');
  const header = request.headers.get('authorization') || '';
  if (!header.startsWith('Bearer ')) throw new AppError(401, 'unauthorized');
  const provided = header.slice(7).trim();
  if (!provided || !constantTimeEqual(await sha256Hex(provided), await sha256Hex(env.ADMIN_TOKEN))) {
    throw new AppError(401, 'unauthorized');
  }
  await enforceIpRate(env, 'admin:ip:', ipHash, envInt(env, 'ADMIN_PER_MIN', DEFAULTS.ADMIN_PER_MIN), 60 * 1000, now, 'too_many_requests', 'admin');
}

async function handleAdminMetrics(request, env, now, ipHash, url) {
  await requireAdmin(env, request, ipHash, now);
  const hoursRaw = Number(url.searchParams.get('hours') || 24);
  const hours = Number.isFinite(hoursRaw) ? Math.min(168, Math.max(1, Math.trunc(hoursRaw))) : 24;
  const since = hourKey(now - hours * 60 * 60 * 1000);
  const [metricRes, anomalyRes, regState, counts] = await Promise.all([
    env.DB.prepare('SELECT hour_key, metric, dim, count FROM metrics_hourly WHERE hour_key >= ? ORDER BY hour_key ASC').bind(since).all(),
    env.DB.prepare('SELECT id, created_at, event_type, ip_hash, detail, severity FROM anomaly_events ORDER BY id DESC LIMIT 50').all(),
    getRegistrationState(env, now),
    env.DB.batch([
      env.DB.prepare('SELECT COUNT(*) AS c FROM users'),
      env.DB.prepare('SELECT COUNT(*) AS c FROM sessions WHERE expires_at > ?').bind(now),
      env.DB.prepare('SELECT COUNT(*) AS c FROM scores'),
      env.DB.prepare('SELECT COUNT(*) AS c FROM bests'),
      env.DB.prepare('SELECT COUNT(*) AS c FROM registration_events WHERE created_at >= ?').bind(now - 24 * 60 * 60 * 1000)
    ])
  ]);
  const rows = (metricRes && metricRes.results) || [];
  const totals = {};
  const endpoints = {};
  const anomalousIps = {};
  const hourly = {};
  for (const row of rows) {
    const count = Number(row.count || 0);
    totals[row.metric] = (totals[row.metric] || 0) + count;
    if (row.metric === 'api_request') endpoints[row.dim] = (endpoints[row.dim] || 0) + count;
    if (row.metric === 'anomalous_ip' && row.dim) anomalousIps[row.dim] = (anomalousIps[row.dim] || 0) + count;
    if (!hourly[row.hour_key]) hourly[row.hour_key] = {};
    hourly[row.hour_key][row.metric] = (hourly[row.hour_key][row.metric] || 0) + count;
  }
  const top = (obj, n = 15) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n).map(([key, count]) => ({ key, count }));
  const flatCounts = (counts || []).map((r) => Number((r.results && r.results[0] && r.results[0].c) || 0));
  return jsonResponse(200, {
    ok: true,
    generatedAt: new Date(now).toISOString(),
    windowHours: hours,
    registration: regState,
    metrics: {
      totals,
      endpoints: top(endpoints, 30),
      topAnomalousIpPrefixes: top(anomalousIps, 20),
      hourly: Object.entries(hourly).map(([hour, values]) => ({ hour, ...values }))
    },
    anomalies: ((anomalyRes && anomalyRes.results) || []).map((r) => ({
      id: r.id,
      time: new Date(Number(r.created_at)).toISOString(),
      type: r.event_type,
      ipPrefix: r.ip_hash ? String(r.ip_hash).slice(0, 12) : '',
      detail: r.detail,
      severity: r.severity
    })),
    database: {
      users: flatCounts[0] || 0,
      activeSessions: flatCounts[1] || 0,
      scores: flatCounts[2] || 0,
      bests: flatCounts[3] || 0,
      registrationEvents24h: flatCounts[4] || 0
    }
  });
}

async function handleAdminRegistration(request, env, now, ipHash) {
  await requireAdmin(env, request, ipHash, now);
  const body = await readJsonBody(request, MAX_BODY_SINGLE);
  if (typeof body.enabled !== 'boolean') throw new AppError(400, 'invalid_request');
  let limitPerHour = null;
  if (body.limitPerHour != null) {
    limitPerHour = Number(body.limitPerHour);
    if (!Number.isInteger(limitPerHour) || limitPerHour < 1 || limitPerHour > 20) throw new AppError(400, 'invalid_request');
  }
  const reason = cleanText(body.reason || (body.enabled ? '' : 'admin_manual'), 80) || 'admin_manual';
  const durationMinutes = Number(body.durationMinutes || 0);
  const autoCloseMs = (!body.enabled && Number.isInteger(durationMinutes) && durationMinutes > 0 && durationMinutes <= 1440)
    ? durationMinutes * 60 * 1000 : 0;
  await setRegistrationEnabled(env, body.enabled, reason, now, autoCloseMs);
  if (limitPerHour != null) await setRegistrationLimit(env, limitPerHour, now);
  await recordAnomaly(env, {
    type: 'admin_registration_toggle',
    ipHash: ipHash.slice(0, 16),
    detail: JSON.stringify({ enabled: body.enabled, reason, durationMinutes: autoCloseMs ? durationMinutes : 0, limitPerHour: body.limitPerHour == null ? null : Number(body.limitPerHour) })
  });
  const regState = await getRegistrationState(env, now);
  return jsonResponse(200, { ok: true, registration: regState });
}