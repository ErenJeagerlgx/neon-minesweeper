// 本地 API 自动化与安全测试：针对 wrangler dev（127.0.0.1:8787）+ mock Turnstile（127.0.0.1:8799）
// 运行：node tests/cloudflare/run-tests.mjs
// 注意：本脚本会在开始时清空「本地」D1 数据（不影响远程），以便精确验证限流/异常检测。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BASE = process.env.NEON_API_BASE || 'http://127.0.0.1:8787';
const ORIGIN = 'http://127.0.0.1:8788';
const RUN = Date.now().toString(36);

function readDevVars() {
  const out = {};
  for (const line of fs.readFileSync(path.join(root, '.dev.vars'), 'utf8').split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}
const DEV = readDevVars();
const ADMIN_TOKEN = DEV.ADMIN_TOKEN;

const tmpSql = path.join(root, 'tests/cloudflare/.tmp-d1.sql');
function d1Run(sql, parse = false) {
  fs.writeFileSync(tmpSql, sql, 'utf8');
  const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'neon-minesweeper-db', '--local', '--json', '--file', tmpSql], {
    cwd: root, encoding: 'utf8', shell: true, maxBuffer: 8 * 1024 * 1024
  });
  try { fs.unlinkSync(tmpSql); } catch (err) { /* ignore */ }
  if (r.status !== 0) throw new Error('d1 cli failed: ' + (r.stderr || '') + '\n' + (r.stdout || ''));
  if (!parse) return null;
  const text = String(r.stdout || '');
  const startIdx = text.indexOf('[');
  if (startIdx < 0) throw new Error('d1 json output missing: ' + text.slice(0, 300));
  return JSON.parse(text.slice(startIdx));
}
function d1Query(sql) {
  const parsed = d1Run(sql, true);
  return (parsed && parsed[0] && parsed[0].results) || [];
}

const RESET_SQL = `
DELETE FROM scores;
DELETE FROM bests;
DELETE FROM unfinished_games;
DELETE FROM sessions;
DELETE FROM users;
DELETE FROM rate_limits;
DELETE FROM auth_guard;
DELETE FROM turnstile_tokens;
DELETE FROM registration_events;
DELETE FROM metrics_hourly;
DELETE FROM anomaly_events;
UPDATE settings SET value='1' WHERE key='registration_enabled';
UPDATE settings SET value='' WHERE key='registration_closed_reason';
UPDATE settings SET value='0' WHERE key='auto_closed_until';
UPDATE settings SET value='3' WHERE key='reg_limit_per_hour';
`;

let ipCounter = 0;
function uniqueIp() {
  ipCounter++;
  const n = 10 + Math.floor(Math.random() * 200);
  return `10.${n}.${Math.floor(ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`;
}
let tokenCounter = 0;
function passToken() {
  tokenCounter++;
  return `pass-api-${RUN}-${tokenCounter}-${Math.random().toString(36).slice(2, 7)}`;
}

async function call(pathname, opts = {}) {
  const headers = {};
  if (opts.origin !== null) headers['Origin'] = opts.origin || ORIGIN;
  if (!opts.noClientHeader) headers['X-Neon-Requested-With'] = 'neon-minesweeper';
  if (opts.cookie) headers['Cookie'] = 'neon_sid=' + opts.cookie;
  headers['CF-Connecting-IP'] = opts.ip || uniqueIp();
  if (opts.authorization) headers['Authorization'] = opts.authorization;
  for (const [k, v] of Object.entries(opts.headers || {})) headers[k] = v;
  let body;
  if (opts.rawBody !== undefined) {
    headers['Content-Type'] = opts.contentType || 'application/json';
    body = opts.rawBody;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = opts.contentType || 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(BASE + pathname, { method: opts.method || 'GET', headers, body });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (err) { data = { _raw: text }; }
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
  let cookie = null;
  for (const c of setCookies) {
    const m = /(?:^|;\s*)neon_sid=([^;]*)/.exec(c || '');
    if (m && m[1]) cookie = m[1];
  }
  return { status: res.status, data, headers: res.headers, setCookies, cookie };
}

async function waitWorker() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await call('/api/health', { origin: null });
      if (r.status === 200) return;
    } catch (err) { /* retry */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Worker not ready at ' + BASE);
}

const results = [];
async function run(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log('PASS', name);
  } catch (err) {
    results.push({ name, ok: false, ms: Date.now() - t0, error: err && (err.stack || err.message) || String(err) });
    console.log('FAIL', name, String(err && err.message || err).split('\n')[0]);
  }
}

function makeRecord(over = {}) {
  return Object.assign({
    id: 'rec-' + RUN + '-' + Math.random().toString(36).slice(2, 10),
    mode: 'normal', difficulty: 'easy', size: 's',
    result: 'won', elapsedSec: 12, playedAt: new Date().toISOString(),
    rows: 8, cols: 8, mines: 7, skills: null
  }, over);
}

async function registerUser(prefix, opts = {}) {
  const username = (prefix + '_' + RUN + '_' + Math.random().toString(36).slice(2, 6)).slice(0, 24);
  const password = opts.password || 'NeonPass!2026';
  const ip = opts.ip || uniqueIp();
  const body = { username, password, turnstileToken: opts.token || passToken() };
  if (opts.extra) Object.assign(body, opts.extra);
  const r = await call('/api/auth/register', { method: 'POST', body, ip });
  return { username, password, ip, res: r, cookie: r.cookie };
}

async function main() {
  await waitWorker();
  console.log('[setup] resetting local D1 data...');
  d1Run(RESET_SQL);
  console.log('[setup] local D1 reset done');

  const ctx = {};

  await run('01 健康检查、CORS 与基础路由', async () => {
    const health = await call('/api/health', { origin: null });
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.storage, 'd1');
    assert.equal(health.data.wechatConfigured, false);
    assert.equal(health.data.demoLogin, false);
    assert.equal(health.data.turnstileConfigured, true);
    assert.equal(health.headers.get('access-control-allow-origin'), null);

    const badOrigin = await call('/api/health', { origin: 'https://evil.example' });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.data.error, 'bad_origin');
    assert.equal(badOrigin.headers.get('access-control-allow-origin'), null);

    const pre = await fetch(BASE + '/api/auth/login', {
      method: 'OPTIONS',
      headers: {
        Origin: ORIGIN,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,x-neon-requested-with'
      }
    });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal(pre.headers.get('access-control-allow-credentials'), 'true');
    assert.match(pre.headers.get('access-control-allow-headers') || '', /X-Neon-Requested-With/i);
    assert.match(pre.headers.get('access-control-allow-methods') || '', /POST/);

    const state = await call('/api/state');
    assert.equal(state.status, 200);
    assert.equal(state.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal(state.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(state.data.authenticated, false);
    assert.equal(state.data.cloud.provider, 'cloudflare-workers-d1');
    assert.equal(state.data.cloud.storage, 'd1');
    assert.equal(state.data.cloud.wechatConfigured, false);
    assert.equal(state.data.cloud.demoLogin, false);
    assert.equal(state.data.cloud.registrationEnabled, true);
    assert.equal(state.data.cloud.registrationLimitPerHour, 3);

    const notFound = await call('/api/nope');
    assert.equal(notFound.status, 404);
    assert.equal(notFound.data.error, 'not_found');
    const wrongMethod = await call('/api/auth/login', { method: 'GET' });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.data.error, 'method_not_allowed');
  });

  await run('02 CSRF 头、Origin 白名单、Content-Type、JSON/体积限制', async () => {
    const noHeader = await call('/api/auth/login', { method: 'POST', body: { username: 'abc', password: '12345678' }, noClientHeader: true });
    assert.equal(noHeader.status, 403);
    assert.equal(noHeader.data.error, 'bad_origin');
    assert.equal(noHeader.setCookies.length, 0);

    const noHeaderRegister = await call('/api/auth/register', { method: 'POST', body: { username: 'abc', password: '12345678', turnstileToken: passToken() }, noClientHeader: true });
    assert.equal(noHeaderRegister.status, 403);
    const noHeaderScore = await call('/api/scores', { method: 'POST', body: makeRecord(), noClientHeader: true });
    assert.equal(noHeaderScore.status, 403);

    const badOrigin = await call('/api/auth/logout', { method: 'POST', body: {}, origin: 'https://evil.example' });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.data.error, 'bad_origin');

    const textPlain = await call('/api/auth/login', { method: 'POST', rawBody: JSON.stringify({ username: 'abc', password: '12345678' }), contentType: 'text/plain' });
    assert.equal(textPlain.status, 415);
    assert.equal(textPlain.data.error, 'unsupported_media_type');

    const badJson = await call('/api/auth/login', { method: 'POST', rawBody: '{' });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.data.error, 'invalid_json');

    const jsonArray = await call('/api/auth/login', { method: 'POST', rawBody: '[]' });
    assert.equal(jsonArray.status, 400);
    assert.equal(jsonArray.data.error, 'invalid_json_object');

    const tooBig = await call('/api/auth/register', {
      method: 'POST',
      rawBody: JSON.stringify({ username: 'abc', password: 'x'.repeat(9000), turnstileToken: passToken() }),
      ip: uniqueIp()
    });
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.data.error, 'payload_too_large');

    const logoutAnon = await call('/api/auth/logout', { method: 'POST', body: {} });
    assert.equal(logoutAnon.status, 200);
    assert.equal(logoutAnon.data.ok, true);
  });

  await run('03 注册参数校验与 Turnstile 负向/重放测试', async () => {
    for (const badName of ['ab', 'a'.repeat(25), 'bad-name', '中文名', 'a b c']) {
      const r = await call('/api/auth/register', {
        method: 'POST', body: { username: badName, password: 'NeonPass!2026', turnstileToken: passToken() }, ip: uniqueIp()
      });
      assert.equal(r.status, 400, 'bad username should 400: ' + badName);
      assert.equal(r.data.error, 'invalid_username');
    }
    for (const badPass of ['short', 'x'.repeat(129), 'abcd\n1234', 'abcd\u00001234']) {
      const r = await call('/api/auth/register', {
        method: 'POST', body: { username: 'valid_name', password: badPass, turnstileToken: passToken() }, ip: uniqueIp()
      });
      assert.equal(r.status, 400, 'bad password should 400');
      assert.equal(r.data.error, 'invalid_password');
    }
    const missing = await call('/api/auth/register', {
      method: 'POST', body: { username: 'valid_name', password: 'NeonPass!2026' }, ip: uniqueIp()
    });
    assert.equal(missing.status, 403);
    assert.equal(missing.data.error, 'turnstile_failed');

    for (const badToken of ['fail-' + RUN + '-1', 'wronghost-' + RUN + '-1', 'wrongaction-' + RUN + '-1']) {
      const r = await call('/api/auth/register', {
        method: 'POST', body: { username: 'valid_name', password: 'NeonPass!2026', turnstileToken: badToken }, ip: uniqueIp()
      });
      assert.equal(r.status, 403, badToken + ' should be rejected');
      assert.equal(r.data.error, 'turnstile_failed');
    }

    const replayToken = passToken();
    const u1 = await registerUser('replay1', { token: replayToken });
    assert.equal(u1.res.status, 200);
    const u2 = await registerUser('replay2', { token: replayToken });
    assert.equal(u2.res.status, 403);
    assert.equal(u2.res.data.error, 'turnstile_failed');
    ctx.replayUser = u1;

    const caseA = await registerUser('CaseUser');
    assert.equal(caseA.res.status, 200);
    const lower = caseA.username.toLowerCase();
    const caseB = await call('/api/auth/register', {
      method: 'POST', body: { username: lower, password: 'NeonPass!2026', turnstileToken: passToken() }, ip: uniqueIp()
    });
    assert.equal(caseB.status, 409);
    assert.equal(caseB.data.error, 'username_taken');

    // Turnstile 服务超时：slow-* 延迟 8 秒，Worker 6 秒超时后应 fail-closed 为 503 turnstile_unavailable
    const t0 = Date.now();
    const slow = await call('/api/auth/register', {
      method: 'POST', body: { username: 'slow_user', password: 'NeonPass!2026', turnstileToken: 'slow-' + RUN + '-1' }, ip: uniqueIp()
    });
    const elapsed = Date.now() - t0;
    assert.equal(slow.status, 503);
    assert.equal(slow.data.error, 'turnstile_unavailable');
    assert.ok(elapsed >= 5000 && elapsed < 9500, 'slow token should hit server verify timeout; elapsed=' + elapsed);
    const health = await call('/api/health', { origin: null });
    assert.equal(health.data.registrationEnabled, true, 'turnstile outage must not auto-close registration');
  });

  await run('04 注册成功：Cookie 安全属性、密码哈希、角色固定、session 可用', async () => {
    const ip = uniqueIp();
    const u = await registerUser('alpha', {
      ip,
      extra: { role: 'admin', status: 'disabled', bests: { 'normal:easy:s': 1 }, userId: 'forged' }
    });
    assert.equal(u.res.status, 200, JSON.stringify(u.res.data));
    assert.equal(u.res.data.ok, true);
    assert.equal(u.res.data.authenticated, true);
    assert.equal(u.res.data.user.username, u.username);
    assert.equal(u.res.data.records.length, 0);
    assert.deepEqual(u.res.data.bests, {});
    assert.equal(u.res.data.cloud.storage, 'd1');
    assert.equal(u.res.data.cloud.wechatConfigured, false);
    const sc = u.res.setCookies.find((c) => /neon_sid=/.test(c));
    assert.ok(sc, 'Set-Cookie neon_sid present');
    assert.match(sc, /HttpOnly/i);
    assert.match(sc, /SameSite=Lax/i);
    assert.match(sc, /Max-Age=2592000/i);
    assert.match(sc, /Path=\//);
    assert.doesNotMatch(sc, /Secure/i, 'local COOKIE_SECURE=0 over http should not set Secure');
    assert.ok(u.cookie && u.cookie.length >= 40);

    const rows = d1Query(`SELECT role, status, password_hash, username_norm FROM users WHERE username_norm = '${u.username.toLowerCase()}';`);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].role, 'user');
    assert.equal(rows[0].status, 'active');
    assert.match(rows[0].password_hash, /^pbkdf2\$100000\$[A-Za-z0-9+/=]{24}\$[A-Za-z0-9+/=]{44}$/);
    assert.ok(!rows[0].password_hash.includes(u.password));

    const state = await call('/api/state', { cookie: u.cookie });
    assert.equal(state.status, 200);
    assert.equal(state.data.authenticated, true);
    assert.equal(state.data.user.username, u.username);
    ctx.alpha = u;
  });

  await run('05 注册 IP 限流：同一 IP 1 小时内超过 3 次即 429', async () => {
    const ip = uniqueIp();
    for (let i = 0; i < 3; i++) {
      const r = await call('/api/auth/register', {
        method: 'POST', body: { username: 'ab', password: 'NeonPass!2026', turnstileToken: passToken() }, ip
      });
      assert.equal(r.status, 400, 'attempt ' + (i + 1) + ' should pass rate limit and fail validation');
    }
    const fourth = await call('/api/auth/register', {
      method: 'POST', body: { username: 'valid_name_' + RUN, password: 'NeonPass!2026', turnstileToken: passToken() }, ip
    });
    assert.equal(fourth.status, 429);
    assert.equal(fourth.data.error, 'registration_rate_limited');
    assert.ok(Number(fourth.headers.get('retry-after')) > 0);
    assert.equal(fourth.data.limitPerHour, 3);
    // 反滥用加固：被限流拦下的请求不写注册事件、不参与自动关闭判定
    const rows = d1Query("SELECT COUNT(*) AS c FROM registration_events WHERE outcome = 'rate_limited';");
    assert.equal(Number(rows[0].c), 0, 'rate-limited requests must not be recorded as registration_events');
  });

  await run('06 登录防枚举：未知用户/错误密码/格式错误/禁用账号统一 401 invalid_credentials', async () => {
    const unknown = await call('/api/auth/login', { method: 'POST', body: { username: 'no_such_user_' + RUN, password: 'WrongPass!123' }, ip: uniqueIp() });
    const wrongPass = await call('/api/auth/login', { method: 'POST', body: { username: ctx.alpha.username, password: 'WrongPass!123' }, ip: uniqueIp() });
    const badName = await call('/api/auth/login', { method: 'POST', body: { username: 'x', password: 'WrongPass!123' }, ip: uniqueIp() });
    const shortPass = await call('/api/auth/login', { method: 'POST', body: { username: ctx.alpha.username, password: 'a' }, ip: uniqueIp() });
    for (const r of [unknown, wrongPass, badName, shortPass]) {
      assert.equal(r.status, 401);
      assert.equal(r.data.error, 'invalid_credentials');
      assert.equal(r.setCookies.length, 0);
      assert.equal(r.data.ok, false);
      assert.equal('username' in r.data || 'user' in r.data || 'exists' in r.data, false, 'must not leak account existence');
    }
    assert.deepEqual(Object.keys(unknown.data).sort(), ['error', 'message', 'ok']);
    assert.deepEqual(Object.keys(wrongPass.data).sort(), ['error', 'message', 'ok']);
    assert.equal(unknown.data.message, wrongPass.data.message);

    // 禁用账号同样返回 401 invalid_credentials
    const disabledUser = await registerUser('disabled');
    assert.equal(disabledUser.res.status, 200);
    d1Query(`UPDATE users SET status = 'disabled' WHERE username_norm = '${disabledUser.username.toLowerCase()}';`);
    const dis = await call('/api/auth/login', { method: 'POST', body: { username: disabledUser.username, password: disabledUser.password }, ip: uniqueIp() });
    assert.equal(dis.status, 401);
    assert.equal(dis.data.error, 'invalid_credentials');
    // 禁用后旧 session 也立即失效
    const disState = await call('/api/state', { cookie: disabledUser.cookie });
    assert.equal(disState.data.authenticated, false);
    d1Query(`UPDATE users SET status = 'active' WHERE username_norm = '${disabledUser.username.toLowerCase()}';`);
    // 清理测试产生的失败计数，避免影响后续
    d1Query('DELETE FROM auth_guard; DELETE FROM rate_limits;');
  });

  await run('07 登录失败冷却：5/7/10/15 次阈值 30s/120s/600s/3600s，IP 与账号双桶', async () => {
    const u = await registerUser('lockuser');
    assert.equal(u.res.status, 200);
    const ip = uniqueIp();
    // 第 1-4 次：401；第 5 次：429 + ~30s
    for (let i = 1; i <= 4; i++) {
      const r = await call('/api/auth/login', { method: 'POST', body: { username: u.username, password: 'WrongPass!123' }, ip });
      assert.equal(r.status, 401, 'failure #' + i + ' should be 401');
    }
    const fifth = await call('/api/auth/login', { method: 'POST', body: { username: u.username, password: 'WrongPass!123' }, ip });
    assert.equal(fifth.status, 429);
    assert.equal(fifth.data.error, 'too_many_attempts');
    const ra5 = Number(fifth.headers.get('retry-after'));
    assert.ok(ra5 >= 25 && ra5 <= 30, '5th failure Retry-After ~30, got ' + ra5);
    // 冷却期内：正确密码（同 IP）429；不同 IP 同账号（账号桶）429；同 IP 不同账号（IP 桶）429
    const correctLocked = await call('/api/auth/login', { method: 'POST', body: { username: u.username, password: u.password }, ip });
    assert.equal(correctLocked.status, 429);
    const acctLocked = await call('/api/auth/login', { method: 'POST', body: { username: u.username, password: u.password }, ip: uniqueIp() });
    assert.equal(acctLocked.status, 429);
    assert.equal(acctLocked.data.error, 'too_many_attempts');
    const ipLocked = await call('/api/auth/login', { method: 'POST', body: { username: 'other_user', password: 'WrongPass!123' }, ip });
    assert.equal(ipLocked.status, 429);

    const clearLocks = () => d1Query("UPDATE auth_guard SET locked_until = 0;");
    const failOnce = async () => call('/api/auth/login', { method: 'POST', body: { username: u.username, password: 'WrongPass!123' }, ip });
    // 第 6 次（仍 >=5）：30s；第 7 次：120s
    clearLocks();
    const sixth = await failOnce();
    assert.equal(sixth.status, 429);
    clearLocks();
    const seventh = await failOnce();
    const ra7 = Number(seventh.headers.get('retry-after'));
    assert.ok(ra7 >= 115 && ra7 <= 120, '7th failure Retry-After ~120, got ' + ra7);
    // 8,9,10 -> 10th 600s
    clearLocks(); await failOnce();
    clearLocks(); await failOnce();
    clearLocks();
    const tenth = await failOnce();
    const ra10 = Number(tenth.headers.get('retry-after'));
    assert.ok(ra10 >= 590 && ra10 <= 600, '10th failure Retry-After ~600, got ' + ra10);
    // 11..15 -> 15th 3600s
    for (let i = 11; i <= 14; i++) { clearLocks(); await failOnce(); }
    clearLocks();
    const fifteenth = await failOnce();
    const ra15 = Number(fifteenth.headers.get('retry-after'));
    assert.ok(ra15 >= 3590 && ra15 <= 3600, '15th failure Retry-After ~3600, got ' + ra15);
    const anomalies = d1Query("SELECT COUNT(*) AS c FROM anomaly_events WHERE event_type = 'login_cooldown_triggered';");
    assert.ok(Number(anomalies[0].c) >= 1);
    ctx.lockUser = u;
    ctx.lockIp = ip;
  });

  await run('08 登录成功、会话轮换（防固定）与退出登录', async () => {
    const u = await registerUser('session');
    assert.equal(u.res.status, 200);
    const login1 = await call('/api/auth/login', { method: 'POST', body: { username: u.username, password: u.password }, ip: uniqueIp() });
    assert.equal(login1.status, 200);
    assert.ok(login1.cookie);
    const sc = login1.setCookies.find((c) => /neon_sid=/.test(c));
    assert.match(sc, /HttpOnly/i);
    assert.match(sc, /SameSite=Lax/i);
    assert.equal(login1.data.user.username, u.username);
    // 用旧 cookie 再登录同一账号 -> 旧会话销毁，新 cookie 不同
    const login2 = await call('/api/auth/login', { method: 'POST', body: { username: u.username, password: u.password }, cookie: login1.cookie, ip: uniqueIp() });
    assert.equal(login2.status, 200);
    assert.notEqual(login2.cookie, login1.cookie);
    const oldState = await call('/api/state', { cookie: login1.cookie });
    assert.equal(oldState.data.authenticated, false, 'old session must be destroyed after new login');
    const newState = await call('/api/state', { cookie: login2.cookie });
    assert.equal(newState.data.authenticated, true);
    // session cookie 不能访问管理接口
    const adminWithSession = await call('/api/admin/metrics', { cookie: login2.cookie });
    assert.equal(adminWithSession.status, 401);
    // 退出：cookie 清除 + 会话销毁
    const logout = await call('/api/auth/logout', { method: 'POST', body: {}, cookie: login2.cookie, ip: uniqueIp() });
    assert.equal(logout.status, 200);
    const cleared = logout.setCookies.find((c) => /neon_sid=/.test(c));
    assert.match(cleared, /Max-Age=0/i);
    const afterLogout = await call('/api/state', { cookie: login2.cookie });
    assert.equal(afterLogout.data.authenticated, false);
    ctx.sessionUser = u;
  });

  await run('09 战绩鉴权、字段校验、幂等与客户端 bests 伪造忽略', async () => {
    const u = ctx.alpha;
    const unauthSingle = await call('/api/scores', { method: 'POST', body: makeRecord() });
    assert.equal(unauthSingle.status, 401);
    assert.equal(unauthSingle.data.error, 'unauthorized');
    const unauthSync = await call('/api/scores/sync', { method: 'POST', body: { records: [] } });
    assert.equal(unauthSync.status, 401);
    const unauthMerge = await call('/api/scores/merge', { method: 'POST', body: { records: [] } });
    assert.equal(unauthMerge.status, 401);
    const unauthGet = await call('/api/scores');
    assert.equal(unauthGet.status, 401);

    const r1 = makeRecord({ id: 'idem-1-' + RUN, elapsedSec: 12 });
    const s1 = await call('/api/scores', { method: 'POST', body: r1, cookie: u.cookie });
    assert.equal(s1.status, 200, JSON.stringify(s1.data));
    assert.equal(s1.data.duplicate, false);
    assert.equal(s1.data.bests['normal:easy:s'], 12);
    assert.equal(s1.data.totals.games, 1);
    assert.equal(s1.data.totals.wins, 1);
    // 同 id 重传（更小用时）应幂等且不改变记录/最佳成绩
    const s1dup = await call('/api/scores', { method: 'POST', body: Object.assign({}, r1, { elapsedSec: 3 }), cookie: u.cookie });
    assert.equal(s1dup.status, 200);
    assert.equal(s1dup.data.duplicate, true);
    assert.equal(s1dup.data.bests['normal:easy:s'], 12);
    assert.equal(s1dup.data.totals.games, 1);
    // 伪造 userId / role / bests 等字段
    const spoof = makeRecord({ id: 'spoof-1-' + RUN, elapsedSec: 20, userId: 'someone-else', role: 'admin', bests: { 'normal:easy:s': 1 }, bestSec: 1 });
    const s2 = await call('/api/scores', { method: 'POST', body: { record: spoof, userId: 'someone-else', bests: { 'normal:easy:s': 1 }, user: { role: 'admin' } }, cookie: u.cookie });
    assert.equal(s2.status, 200);
    assert.equal(s2.data.user.username, u.username);
    assert.equal(s2.data.bests['normal:easy:s'], 12, 'client bests must be ignored');
    assert.equal(s2.data.totals.games, 2);
    // 失败记录（elapsed 1）不能覆盖最佳
    const lost = makeRecord({ id: 'lost-1-' + RUN, result: 'lost', elapsedSec: 1 });
    const s3 = await call('/api/scores', { method: 'POST', body: lost, cookie: u.cookie });
    assert.equal(s3.status, 200);
    assert.equal(s3.data.bests['normal:easy:s'], 12);
    assert.equal(s3.data.totals.games, 3);
    assert.equal(s3.data.totals.wins, 2);
    assert.equal(s3.data.totals.losses, 1);

    // 非法单条记录
    const invalidCases = [
      makeRecord({ elapsedSec: -1 }),
      makeRecord({ elapsedSec: 604801 }),
      makeRecord({ rows: 9 }),
      makeRecord({ mines: 8 }),
      makeRecord({ id: 'abc' }),
      makeRecord({ id: 'bad id with space' }),
      makeRecord({ mode: 'skill', difficulty: 'easy', size: 's' }),
      makeRecord({ result: 'draw' }),
      makeRecord({ playedAt: new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString() }),
      makeRecord({ playedAt: 'not-a-date' }),
      makeRecord({ difficulty: 'nope' })
    ];
    for (const rec of invalidCases) {
      const r = await call('/api/scores', { method: 'POST', body: rec, cookie: u.cookie });
      assert.equal(r.status, 400, 'invalid record should 400: ' + JSON.stringify(rec));
      assert.equal(r.data.error, 'invalid_record');
    }
    // 技能模式合法记录（hard/s + 技能字段）
    const skillRec = makeRecord({
      id: 'skill-1-' + RUN, mode: 'skill', difficulty: 'hard', size: 's',
      rows: 17, cols: 17, mines: 51, elapsedSec: 33,
      skills: { boomTier: 'II', boomUsed: 1, boomMines: 3, sweepUsed: 1, sweepMines: 2, guessUsed: 1, guessMines: 1, immortalUsed: 1, immortalSaves: 1, reviveUsed: 0 }
    });
    const sSkill = await call('/api/scores', { method: 'POST', body: skillRec, cookie: u.cookie });
    assert.equal(sSkill.status, 200, JSON.stringify(sSkill.data));
    assert.equal(sSkill.data.bests['skill:hard:s'], 33);
    assert.equal(sSkill.data.record.skills.boomUsed, 1);
    // 非法技能字段
    const badSkill = Object.assign({}, skillRec, { id: 'skill-bad-' + RUN, skills: Object.assign({}, skillRec.skills, { boomMines: 999 }) });
    const badSkillRes = await call('/api/scores', { method: 'POST', body: badSkill, cookie: u.cookie });
    assert.equal(badSkillRes.status, 400);
    // 普通模式伪造技能字段被清空而不是报错
    const normalWithSkills = makeRecord({ id: 'normalskill-' + RUN, elapsedSec: 15, skills: { boomUsed: 99 } });
    const nsRes = await call('/api/scores', { method: 'POST', body: normalWithSkills, cookie: u.cookie });
    assert.equal(nsRes.status, 200);
    assert.equal(nsRes.data.record.skills, null);

    ctx.alphaTotalGames = nsRes.data.totals.games; // 6
  });

  await run('10 批量同步/游客合并：忽略 bests、跳过非法、数量与体积限制、合并限流', async () => {
    const u = ctx.alpha;
    // 批量同步
    const recs = [
      makeRecord({ id: 'batch-1-' + RUN, elapsedSec: 10 }),
      makeRecord({ id: 'batch-1-' + RUN, elapsedSec: 1 }),
      makeRecord({ id: 'batch-2-' + RUN, elapsedSec: 7 }),
      makeRecord({ id: 'bad-' + RUN, rows: 99 }),
      makeRecord({ id: 'batch-3-' + RUN, result: 'lost', elapsedSec: 2 }),
      makeRecord({ id: 'batch-4-' + RUN, elapsedSec: 9, userId: 'evil', role: 'admin' })
    ];
    const sync = await call('/api/scores/sync', {
      method: 'POST', cookie: u.cookie,
      body: { records: recs, bests: { 'normal:easy:s': 1 }, userId: 'evil', role: 'admin' }
    });
    assert.equal(sync.status, 200, JSON.stringify(sync.data));
    assert.equal(sync.data.accepted, 5);
    assert.equal(sync.data.skipped, 1);
    assert.equal(sync.data.inserted, 4);
    assert.equal(sync.data.duplicates, 1);
    assert.equal(sync.data.bests['normal:easy:s'], 7, 'best must be recalculated from legal won records only');
    assert.equal(sync.data.totals.games, ctx.alphaTotalGames + 4);
    assert.equal(sync.data.user.username, u.username);

    // 同步 201 条 -> 413
    const tooManySync = await call('/api/scores/sync', {
      method: 'POST', cookie: u.cookie,
      body: { records: Array.from({ length: 201 }, (_, i) => makeRecord({ id: 'many-' + RUN + '-' + i })) }
    });
    assert.equal(tooManySync.status, 413);
    assert.equal(tooManySync.data.error, 'too_many_records');
    // 合并 501 条 -> 413
    const tooManyMerge = await call('/api/scores/merge', {
      method: 'POST', cookie: u.cookie,
      body: { records: Array.from({ length: 501 }, (_, i) => makeRecord({ id: 'manym-' + RUN + '-' + i })) }
    });
    assert.equal(tooManyMerge.status, 413);
    assert.equal(tooManyMerge.data.error, 'too_many_records');
    // 合并请求体过大（>256KiB）
    const hugeMerge = await call('/api/scores/merge', {
      method: 'POST', cookie: u.cookie,
      body: { records: [makeRecord({ id: 'huge-' + RUN, skills: null })], pad: 'x'.repeat(270 * 1024) }
    });
    assert.equal(hugeMerge.status, 413);
    assert.equal(hugeMerge.data.error, 'payload_too_large');

    // 游客合并正常 + 单用户 10 次/小时限流
    const mergeIp = uniqueIp();
    const mergeRes = await call('/api/scores/merge', {
      method: 'POST', cookie: u.cookie, ip: mergeIp,
      body: { records: [makeRecord({ id: 'merged-1-' + RUN, elapsedSec: 6 })], bests: { 'normal:easy:s': 1 } }
    });
    assert.equal(mergeRes.status, 200, JSON.stringify(mergeRes.data));
    assert.equal(mergeRes.data.merged, true);
    assert.equal(mergeRes.data.bests['normal:easy:s'], 6);
    ctx.alphaTotalGames = mergeRes.data.totals.games;
    // 已经用了 1 次（上面 501 条与过大 body 在限流之后 body 读取之前被拒？501 条已消耗 1 次 merge 配额，过大 body 也已消耗 1 次！）
    // 因此这里用新用户专门验证 10 次/小时限流。
    const limUser = await registerUser('mergelim');
    assert.equal(limUser.res.status, 200);
    const limIp = uniqueIp();
    for (let i = 0; i < 10; i++) {
      const r = await call('/api/scores/merge', { method: 'POST', cookie: limUser.cookie, ip: limIp, body: { records: [] } });
      assert.equal(r.status, 200, 'merge #' + (i + 1) + ' should pass');
    }
    const eleventh = await call('/api/scores/merge', { method: 'POST', cookie: limUser.cookie, ip: limIp, body: { records: [] } });
    assert.equal(eleventh.status, 429);
    assert.equal(eleventh.data.error, 'too_many_requests');
    ctx.mergeIp = limIp;
  });

  await run('11 并发重复写入幂等 & 并发同名注册唯一约束', async () => {
    // 并发同步同一条记录 12 次
    const u = await registerUser('concurrent');
    assert.equal(u.res.status, 200);
    const rec = makeRecord({ id: 'concurrent-1-' + RUN, elapsedSec: 9 });
    const calls = [];
    for (let i = 0; i < 12; i++) {
      calls.push(call('/api/scores/sync', { method: 'POST', cookie: u.cookie, body: { records: [rec] } }));
    }
    const resps = await Promise.all(calls);
    for (const r of resps) assert.equal(r.status, 200, 'concurrent sync should 200: ' + JSON.stringify(r.data));
    const insertedSum = resps.reduce((s, r) => s + Number(r.data.inserted || 0), 0);
    assert.equal(insertedSum, 1, 'exactly one concurrent insert should win');
    const state = await call('/api/state', { cookie: u.cookie });
    assert.equal(state.data.totals.games, 1);
    assert.equal(state.data.bests['normal:easy:s'], 9);

    // 并发注册同名（不同 IP、不同 token）-> 一个 200，一个 409
    const name = ('race_' + RUN + '_' + Math.random().toString(36).slice(2, 6)).slice(0, 24);
    const [ra, rb] = await Promise.all([
      call('/api/auth/register', { method: 'POST', ip: uniqueIp(), body: { username: name, password: 'NeonPass!2026', turnstileToken: passToken() } }),
      call('/api/auth/register', { method: 'POST', ip: uniqueIp(), body: { username: name, password: 'NeonPass!2026', turnstileToken: passToken() } })
    ]);
    const statuses = [ra.status, rb.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409], 'concurrent same username should yield one 200 and one 409; got ' + JSON.stringify(statuses));
    const rows = d1Query(`SELECT COUNT(*) AS c FROM users WHERE username_norm = '${name.toLowerCase()}';`);
    assert.equal(Number(rows[0].c), 1);
  });

  await run('12 用户隔离：会话用户 ID 强制归属，无法读写他人战绩', async () => {
    const victim = await registerUser('victim');
    const attacker = await registerUser('attacker');
    assert.equal(victim.res.status, 200);
    assert.equal(attacker.res.status, 200);
    const vRec = makeRecord({ id: 'victim-1-' + RUN, elapsedSec: 11 });
    const vr = await call('/api/scores', { method: 'POST', cookie: victim.cookie, body: { record: vRec, userId: attacker.res.data.user.id } });
    assert.equal(vr.status, 200);
    assert.equal(vr.data.user.username, victim.username);
    // 攻击者伪造 victim 的 userId 写入自己的记录
    const aRec = makeRecord({ id: 'attacker-1-' + RUN, elapsedSec: 5 });
    const ar = await call('/api/scores', { method: 'POST', cookie: attacker.cookie, body: { record: aRec, userId: victim.res.data.user.id } });
    assert.equal(ar.status, 200);
    assert.equal(ar.data.user.username, attacker.username);
    assert.equal(ar.data.records.length, 1);
    assert.equal(ar.data.records[0].id, aRec.id);
    assert.equal(ar.data.bests['normal:easy:s'], 5);
    const victimState = await call('/api/state', { cookie: victim.cookie });
    assert.equal(victimState.data.records.length, 1);
    assert.equal(victimState.data.records[0].id, vRec.id);
    assert.equal(victimState.data.bests['normal:easy:s'], 11);
    assert.equal(victimState.data.totals.games, 1);
    // 未带/伪造 cookie 无法读取
    const noCookie = await call('/api/scores', { cookie: 'forged-token-000000000000000000000000000' });
    assert.equal(noCookie.status, 401);
  });

  await run('13 分级限流：单条 120/分钟、同步 60/分钟、登录 20/10 分钟、合并 IP 30/小时', async () => {
    const u = await registerUser('ratelimit');
    assert.equal(u.res.status, 200);
    const ip = uniqueIp();
    // 单条 120/min：使用非法记录以少写数据库（仍会消耗限流桶，返回 400；第 121 次返回 429）
    const invalidSingle = makeRecord({ elapsedSec: -1 });
    for (let i = 0; i < 120; i++) {
      const r = await call('/api/scores', { method: 'POST', cookie: u.cookie, ip, body: invalidSingle });
      assert.equal(r.status, 400, 'single #' + (i + 1) + ' should pass rate limit');
    }
    const single121 = await call('/api/scores', { method: 'POST', cookie: u.cookie, ip, body: invalidSingle });
    assert.equal(single121.status, 429);
    assert.equal(single121.data.error, 'too_many_requests');
    // 同步 60/min（空记录）
    for (let i = 0; i < 60; i++) {
      const r = await call('/api/scores/sync', { method: 'POST', cookie: u.cookie, ip, body: { records: [] } });
      assert.equal(r.status, 200, 'sync #' + (i + 1) + ' should pass rate limit');
    }
    const sync61 = await call('/api/scores/sync', { method: 'POST', cookie: u.cookie, ip, body: { records: [] } });
    assert.equal(sync61.status, 429);
    assert.equal(sync61.data.error, 'too_many_requests');

    // 登录 IP 限流 20/10min：同一 IP 连续正确登录 20 次（不触发失败冷却），第 21 次 429
    const loginIp = uniqueIp();
    for (let i = 0; i < 20; i++) {
      const r = await call('/api/auth/login', { method: 'POST', ip: loginIp, body: { username: ctx.alpha.username, password: ctx.alpha.password } });
      assert.equal(r.status, 200, 'login #' + (i + 1) + ' should be 200: ' + JSON.stringify(r.data));
    }
    const login21 = await call('/api/auth/login', { method: 'POST', ip: loginIp, body: { username: ctx.alpha.username, password: ctx.alpha.password } });
    assert.equal(login21.status, 429);
    assert.equal(login21.data.error, 'too_many_attempts');

    // 合并 IP 限流 30/小时：3 个用户各 10 次 + 第 4 个用户第 1 次 -> 429
    const mergeIp = uniqueIp();
    for (let ui = 0; ui < 3; ui++) {
      const mu = await registerUser('mergeip' + ui);
      assert.equal(mu.res.status, 200);
      for (let i = 0; i < 10; i++) {
        const r = await call('/api/scores/merge', { method: 'POST', cookie: mu.cookie, ip: mergeIp, body: { records: [] } });
        assert.equal(r.status, 200, 'merge ip user ' + ui + ' #' + (i + 1) + ' should pass');
      }
    }
    const mu4 = await registerUser('mergeip3');
    assert.equal(mu4.res.status, 200);
    const ip31 = await call('/api/scores/merge', { method: 'POST', cookie: mu4.cookie, ip: mergeIp, body: { records: [] } });
    assert.equal(ip31.status, 429);
    assert.equal(ip31.data.error, 'too_many_requests');
  });

  await run('14 管理员接口：鉴权、监控指标、注册关闭/限流阈值切换与手动关闭不自动恢复', async () => {
    const noAuth = await call('/api/admin/metrics');
    assert.equal(noAuth.status, 401);
    const wrong = await call('/api/admin/metrics', { authorization: 'Bearer wrong-token-1234567890' });
    assert.equal(wrong.status, 401);

    const auth = { authorization: 'Bearer ' + ADMIN_TOKEN };
    const metrics = await call('/api/admin/metrics?hours=24', { authorization: 'Bearer ' + ADMIN_TOKEN });
    assert.equal(metrics.status, 200, JSON.stringify(metrics.data));
    assert.equal(metrics.data.ok, true);
    assert.equal(metrics.data.registration.enabled, true);
    assert.equal(metrics.data.registration.limitPerHour, 3);
    assert.ok(metrics.data.metrics.totals.api_request > 0);
    assert.ok(metrics.data.metrics.totals.registration_attempt > 0);
    assert.ok(metrics.data.metrics.totals.registration_success > 0);
    assert.ok(metrics.data.metrics.totals.registration_failure > 0);
    assert.ok(metrics.data.metrics.totals.login_attempt > 0);
    assert.ok(metrics.data.metrics.totals.login_failure > 0);
    assert.ok(metrics.data.metrics.totals.anomalous_ip > 0);
    assert.ok(metrics.data.metrics.totals.api_rate_limited > 0);
    assert.ok(metrics.data.metrics.totals.db_write > 0);
    assert.ok(Array.isArray(metrics.data.metrics.endpoints) && metrics.data.metrics.endpoints.some((e) => e.key === 'auth_register'));
    assert.ok(Array.isArray(metrics.data.metrics.topAnomalousIpPrefixes) && metrics.data.metrics.topAnomalousIpPrefixes.length > 0);
    assert.ok(Array.isArray(metrics.data.metrics.hourly) && metrics.data.metrics.hourly.length >= 1);
    assert.ok(Array.isArray(metrics.data.anomalies) && metrics.data.anomalies.length >= 1);
    assert.ok(metrics.data.database.users >= 1);
    assert.ok(metrics.data.database.activeSessions >= 1);
    assert.ok(metrics.data.database.scores >= 1);
    assert.ok(metrics.data.database.bests >= 1);
    assert.ok(metrics.data.database.registrationEvents24h >= 1);

    // 参数校验：无效 limit 不得副作用
    const before = await call('/api/admin/metrics', { authorization: 'Bearer ' + ADMIN_TOKEN });
    const badLimit = await call('/api/admin/registration', { method: 'POST', authorization: 'Bearer ' + ADMIN_TOKEN, body: { enabled: false, limitPerHour: 0 } });
    assert.equal(badLimit.status, 400);
    const badLimit2 = await call('/api/admin/registration', { method: 'POST', authorization: 'Bearer ' + ADMIN_TOKEN, body: { enabled: false, limitPerHour: 21 } });
    assert.equal(badLimit2.status, 400);
    const missingEnabled = await call('/api/admin/registration', { method: 'POST', authorization: 'Bearer ' + ADMIN_TOKEN, body: { limitPerHour: 3 } });
    assert.equal(missingEnabled.status, 400);
    const afterBad = await call('/api/admin/metrics', { authorization: 'Bearer ' + ADMIN_TOKEN });
    assert.equal(afterBad.data.registration.enabled, true, 'invalid admin request must not change registration');
    assert.equal(afterBad.data.registration.limitPerHour, 3);

    // 手动关闭注册（不带 durationMinutes -> autoClosedUntil=0，不自动恢复）
    const close = await call('/api/admin/registration', { method: 'POST', authorization: 'Bearer ' + ADMIN_TOKEN, body: { enabled: false, reason: 'maintenance_test' } });
    assert.equal(close.status, 200);
    assert.equal(close.data.registration.enabled, false);
    assert.equal(close.data.registration.reason, 'maintenance_test');
    assert.equal(close.data.registration.autoClosedUntil, 0);
    const healthClosed = await call('/api/health', { origin: null });
    assert.equal(healthClosed.data.registrationEnabled, false);
    const regClosed = await call('/api/auth/register', {
      method: 'POST', ip: uniqueIp(), body: { username: 'closed_user', password: 'NeonPass!2026', turnstileToken: passToken() }
    });
    assert.equal(regClosed.status, 503);
    assert.equal(regClosed.data.error, 'registration_closed');
    // 已有账号登录/读取战绩不受影响
    const loginWhileClosed = await call('/api/auth/login', { method: 'POST', ip: uniqueIp(), body: { username: ctx.alpha.username, password: ctx.alpha.password } });
    assert.equal(loginWhileClosed.status, 200);
    const stateWhileClosed = await call('/api/state', { cookie: loginWhileClosed.cookie });
    assert.equal(stateWhileClosed.data.authenticated, true);
    assert.equal(stateWhileClosed.data.cloud.registrationEnabled, false);
    assert.equal(stateWhileClosed.data.cloud.registrationClosedReason, 'maintenance_test');

    // 重新开放 + limitPerHour=2
    const reopen = await call('/api/admin/registration', { method: 'POST', authorization: 'Bearer ' + ADMIN_TOKEN, body: { enabled: true, limitPerHour: 2 } });
    assert.equal(reopen.status, 200);
    assert.equal(reopen.data.registration.enabled, true);
    assert.equal(reopen.data.registration.reason, '');
    assert.equal(reopen.data.registration.limitPerHour, 2);
    const limitIp = uniqueIp();
    for (let i = 0; i < 2; i++) {
      const r = await call('/api/auth/register', { method: 'POST', ip: limitIp, body: { username: 'ab', password: 'NeonPass!2026', turnstileToken: passToken() } });
      assert.equal(r.status, 400);
    }
    const third = await call('/api/auth/register', { method: 'POST', ip: limitIp, body: { username: 'valid_user_x', password: 'NeonPass!2026', turnstileToken: passToken() } });
    assert.equal(third.status, 429);
    assert.equal(third.data.error, 'registration_rate_limited');
    assert.equal(third.data.limitPerHour, 2);
    const restore = await call('/api/admin/registration', { method: 'POST', authorization: 'Bearer ' + ADMIN_TOKEN, body: { enabled: true, limitPerHour: 3 } });
    assert.equal(restore.status, 200);
    assert.equal(restore.data.registration.limitPerHour, 3);

    const anomalies = d1Query("SELECT COUNT(*) AS c FROM anomaly_events WHERE event_type = 'admin_registration_toggle';");
    assert.ok(Number(anomalies[0].c) >= 3);
    ctx.adminAuth = auth;
  });

  await run('15 批量异常注册自动关闭 & 到期自动重开（全部在本地 D1 模拟验证）', async () => {
    const auth = ctx.adminAuth;
    // 确保开启、limit=3
    await call('/api/admin/registration', { method: 'POST', authorization: auth.authorization, body: { enabled: true, limitPerHour: 3 } });
    // 模拟 10 分钟内 30 个成功注册事件
    const now = Date.now();
    const values = Array.from({ length: 30 }, (_, i) => `(${now - i * 1000},'seed','seed','success','seed_auto_close')`).join(',');
    d1Run(`INSERT INTO registration_events(created_at, ip_hash, username_hash, outcome, reason) VALUES ${values};`);
    // 触发一次注册失败（缺 token），该请求内部调用 evaluateRegistrationAnomaly -> 自动关闭
    const trigger = await call('/api/auth/register', {
      method: 'POST', ip: uniqueIp(), body: { username: 'auto_trigger', password: 'NeonPass!2026' }
    });
    assert.equal(trigger.status, 403);
    assert.equal(trigger.data.error, 'turnstile_failed');
    const health = await call('/api/health', { origin: null });
    assert.equal(health.data.registrationEnabled, false, 'auto-close should trigger after >=30 successes in 10 min');
    const metrics = await call('/api/admin/metrics', { authorization: auth.authorization });
    assert.equal(metrics.data.registration.enabled, false);
    assert.equal(metrics.data.registration.reason, 'auto_anomaly');
    assert.ok(metrics.data.registration.autoClosedUntil > Date.now(), 'autoClosedUntil should be in the future');
    const autoClosedAnomaly = d1Query("SELECT COUNT(*) AS c FROM anomaly_events WHERE event_type = 'registration_auto_closed';");
    assert.ok(Number(autoClosedAnomaly[0].c) >= 1);
    // 自动关闭期间注册返回 503，但登录正常
    const blocked = await call('/api/auth/register', {
      method: 'POST', ip: uniqueIp(), body: { username: 'auto_blocked', password: 'NeonPass!2026', turnstileToken: passToken() }
    });
    assert.equal(blocked.status, 503);
    assert.equal(blocked.data.error, 'registration_closed');
    const login = await call('/api/auth/login', { method: 'POST', ip: uniqueIp(), body: { username: ctx.alpha.username, password: ctx.alpha.password } });
    assert.equal(login.status, 200);
    // 模拟 15 分钟到期：把 auto_closed_until 改为过去，GET /api/health 读取配置时自动重开
    d1Run("UPDATE settings SET value = '1' WHERE key = 'auto_closed_until';");
    const reopenedHealth = await call('/api/health', { origin: null });
    assert.equal(reopenedHealth.data.registrationEnabled, true);
    const reopenedAnomaly = d1Query("SELECT COUNT(*) AS c FROM anomaly_events WHERE event_type = 'registration_auto_reopened';");
    assert.ok(Number(reopenedAnomaly[0].c) >= 1);
    // 恢复配置并删除种子事件
    d1Run("DELETE FROM registration_events WHERE reason = 'seed_auto_close';");
    await call('/api/admin/registration', { method: 'POST', authorization: auth.authorization, body: { enabled: true, limitPerHour: 3 } });
    const finalState = await call('/api/state');
    assert.equal(finalState.data.cloud.registrationEnabled, true);
    assert.equal(finalState.data.cloud.registrationLimitPerHour, 3);
  });

  await run('16 反滥用加固：注册关闭需多来源、被限流请求不计数、成绩写入条数配额与批量写入', async () => {
    const auth = ctx.adminAuth;
    // 先清掉前面用例在 10 分钟窗口内留下的注册事件，避免历史成功/失败计数干扰本用例的门槛判定
    d1Run('DELETE FROM registration_events;');

    // ---------- A. 单 IP 连续被限流的注册请求：不写事件、不触发自动关闭 ----------
    const spamIp = uniqueIp();
    for (let i = 0; i < 3; i++) {
      const r = await call('/api/auth/register', { method: 'POST', ip: spamIp, body: { username: 'ab', password: 'NeonPass!2026', turnstileToken: passToken() } });
      assert.equal(r.status, 400, 'spam prelude #' + (i + 1));
    }
    const eventsBefore = Number(d1Query('SELECT COUNT(*) AS c FROM registration_events;')[0].c);
    const tSpam = Date.now();
    for (let i = 0; i < 110; i++) {
      const r = await call('/api/auth/register', { method: 'POST', ip: spamIp, body: { username: 'valid_spam_' + RUN, password: 'NeonPass!2026', turnstileToken: passToken() } });
      assert.equal(r.status, 429, 'spam #' + (i + 1) + ' should stay rate limited');
      assert.equal(r.data.error, 'registration_rate_limited');
    }
    const eventsAfter = Number(d1Query('SELECT COUNT(*) AS c FROM registration_events;')[0].c);
    assert.equal(eventsAfter, eventsBefore, 'rate-limited requests must not write registration_events');
    const healthAfterSpam = await call('/api/health', { origin: null });
    assert.equal(healthAfterSpam.data.registrationEnabled, true, 'single-IP rate-limit spam must not auto-close registration');
    const anomalyAfterSpam = d1Query(`SELECT COUNT(*) AS c FROM anomaly_events WHERE event_type = 'registration_auto_closed' AND created_at >= ${tSpam};`);
    assert.equal(Number(anomalyAfterSpam[0].c), 0);

    // ---------- B. 失败事件来自单一 IP 不关闭；来自 >=5 个不同 IP 才关闭 ----------
    const seedNow = Date.now();
    const seedOneIp = Array.from({ length: 100 }, (_, i) => `(${seedNow - i}, 'seed-one-ip', 'seed', 'turnstile_failed', 'seed_min_ips')`).join(',');
    d1Run(`INSERT INTO registration_events(created_at, ip_hash, username_hash, outcome, reason) VALUES ${seedOneIp};`);
    const trig1 = await call('/api/auth/register', { method: 'POST', ip: uniqueIp(), body: { username: 'auto_trigger2', password: 'NeonPass!2026' } });
    assert.equal(trig1.status, 403);
    assert.equal(trig1.data.error, 'turnstile_failed');
    const healthOneIp = await call('/api/health', { origin: null });
    assert.equal(healthOneIp.data.registrationEnabled, true, 'failures from a single IP must not auto-close registration');
    const seedMoreIps = Array.from({ length: 4 }, (_, i) => `(${seedNow - i}, 'seed-extra-ip-${i}', 'seed', 'turnstile_failed', 'seed_min_ips')`).join(',');
    d1Run(`INSERT INTO registration_events(created_at, ip_hash, username_hash, outcome, reason) VALUES ${seedMoreIps};`);
    const trig2 = await call('/api/auth/register', { method: 'POST', ip: uniqueIp(), body: { username: 'auto_trigger3', password: 'NeonPass!2026' } });
    assert.equal(trig2.status, 403);
    const healthMultiIp = await call('/api/health', { origin: null });
    assert.equal(healthMultiIp.data.registrationEnabled, false, 'failures from >=5 distinct IPs should auto-close registration');
    const closedMetrics = await call('/api/admin/metrics', { authorization: auth.authorization });
    assert.equal(closedMetrics.data.registration.reason, 'auto_anomaly');
    d1Run("DELETE FROM registration_events WHERE reason = 'seed_min_ips';");
    const reopen = await call('/api/admin/registration', { method: 'POST', authorization: auth.authorization, body: { enabled: true, limitPerHour: 3 } });
    assert.equal(reopen.data.registration.enabled, true);

    // ---------- C. 满额 200 条批量写入：结果与逐条写入一致（打包批量写） ----------
    const bulkUser = await registerUser('bulk');
    assert.equal(bulkUser.res.status, 200);
    const bulkRecs = Array.from({ length: 200 }, (_, i) => makeRecord({
      id: 'bulk-' + RUN + '-' + i, result: i % 5 === 0 ? 'lost' : 'won', elapsedSec: 10 + i
    }));
    const bulkRes = await call('/api/scores/sync', { method: 'POST', cookie: bulkUser.cookie, body: { records: bulkRecs } });
    assert.equal(bulkRes.status, 200, JSON.stringify(bulkRes.data).slice(0, 200));
    assert.equal(bulkRes.data.accepted, 200);
    assert.equal(bulkRes.data.inserted, 200);
    assert.equal(bulkRes.data.duplicates, 0);
    assert.equal(bulkRes.data.bests['normal:easy:s'], 11, 'best should be the minimum elapsed among won records only');
    assert.equal(bulkRes.data.totals.games, 200);
    const bulkDup = await call('/api/scores/sync', { method: 'POST', cookie: bulkUser.cookie, body: { records: bulkRecs } });
    assert.equal(bulkDup.status, 200, JSON.stringify(bulkDup.data).slice(0, 200));
    assert.equal(bulkDup.data.inserted, 0);
    assert.equal(bulkDup.data.duplicates, 200);
    assert.equal(bulkDup.data.totals.games, 200, 'duplicate sync must not duplicate rows');

    // ---------- D. 每分钟 400 条记录配额：200 + 200 通过，第 401 条返回 429 ----------
    const overMinute = await call('/api/scores/sync', { method: 'POST', cookie: bulkUser.cookie, body: { records: [makeRecord({ id: 'bulk-over-' + RUN, elapsedSec: 5 })] } });
    assert.equal(overMinute.status, 429, '401st record within the same minute should be rejected');
    assert.equal(overMinute.data.error, 'too_many_requests');
    assert.ok(Number(overMinute.headers.get('retry-after')) > 0);

    // ---------- E. 每天 1000 条记录配额：sync 与 merge 共用，超出返回 429 ----------
    const dayUser = await registerUser('daily');
    assert.equal(dayUser.res.status, 200);
    const dayUid = dayUser.res.data.user.id;
    const daySeedNow = Date.now();
    d1Run(`INSERT INTO rate_limits(bucket, count, window_start, updated_at) VALUES ('score_records_day:user:${dayUid}', 999, ${daySeedNow}, ${daySeedNow});`);
    const dayOk = await call('/api/scores/sync', { method: 'POST', cookie: dayUser.cookie, body: { records: [makeRecord({ id: 'daily-1-' + RUN, elapsedSec: 8 })] } });
    assert.equal(dayOk.status, 200, 'record #1000 of the day should pass: ' + JSON.stringify(dayOk.data).slice(0, 160));
    const dayOver = await call('/api/scores/sync', { method: 'POST', cookie: dayUser.cookie, body: { records: [makeRecord({ id: 'daily-2-' + RUN, elapsedSec: 8 })] } });
    assert.equal(dayOver.status, 429, 'record #1001 of the day should be rejected');
    assert.equal(dayOver.data.error, 'too_many_requests');
    assert.ok(Number(dayOver.headers.get('retry-after')) > 0, 'daily quota retry-after should be positive');
    const dayMerge = await call('/api/scores/merge', { method: 'POST', cookie: dayUser.cookie, body: { records: [makeRecord({ id: 'daily-merge-' + RUN, elapsedSec: 8 })] } });
    assert.equal(dayMerge.status, 429, 'merge shares the daily record quota');
    assert.equal(dayMerge.data.error, 'too_many_requests');
  });

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  const report = { ok: failed === 0, ranAt: new Date().toISOString(), base: BASE, passed, failed, results };
  fs.writeFileSync(path.join(root, 'tests/cloudflare/api-report.json'), JSON.stringify(report, null, 2));
  console.log(`\nAPI TESTS: ${passed} passed, ${failed} failed. Report: tests/cloudflare/api-report.json`);
  if (failed) {
    for (const r of results.filter((x) => !x.ok)) console.log('\n--- FAIL', r.name, '---\n', r.error);
    process.exit(1);
  }
}

main().catch((err) => { console.error('FATAL', err); process.exit(1); });