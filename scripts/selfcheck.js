#!/usr/bin/env node
/*
 * 零第三方依赖自检脚本（Node.js >= 22.5）
 * 用法：npm run verify
 *
 * 做的事：在临时目录启动真实的 server.js（不污染项目 data/），通过 HTTP 验证：
 *   首页 200、/api/health、静态路由白名单、未登录 401、跨域 Origin 403、
 *   演示登录 Cookie 属性、成绩上传/去重/服务端校验、最佳成绩合并、
 *   服务重启后 SQLite 与会话仍保留、退出登录失效、NODE_ENV=production 强制关闭演示登录、
 *   缺少 index.html 时启动 fail-fast。
 * 说明：本脚本只验证本地后端流程，不代表真实微信开放平台扫码或公网部署。
 */
'use strict';

const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : '')); }
}
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
}
async function waitHealth(base, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(base + '/api/health');
      if (r.ok) return true;
    } catch (err) {}
    await sleep(120);
  }
  return false;
}
function startServer(port, dataDir, extraEnv, cwd) {
  const logs = [];
  const child = spawn(process.execPath, ['server.js'], {
    cwd: cwd || ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      PUBLIC_ORIGIN: 'http://127.0.0.1:' + port,
      ALLOW_DEMO_LOGIN: '1',
      COOKIE_SECURE: '0',
      NODE_ENV: 'test',
      WECHAT_APP_ID: '',
      WECHAT_APP_SECRET: '',
      WECHAT_REDIRECT_URI: '',
      WECHAT_API_BASE: '',
      WECHAT_QR_BASE: ''
    }, extraEnv || {}),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', (d) => logs.push(String(d)));
  child.stderr.on('data', (d) => logs.push(String(d)));
  return { child, logs };
}
function stopServer(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve();
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (err) {} }, 3000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    try { child.kill('SIGTERM'); } catch (err) { clearTimeout(timer); resolve(); }
  });
}
async function httpReq(base, method, pathname, opts) {
  opts = opts || {};
  const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
  let body;
  if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json); }
  const res = await fetch(base + pathname, { method, headers, body, redirect: 'manual' });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (err) {}
  return { status: res.status, headers: res.headers, text, json };
}
function rawGet(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, (res) => {
      let text = ''; res.setEncoding('utf8'); res.on('data', (c) => text += c); res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject); req.end();
  });
}
function cookiePair(res) {
  const setCookie = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie') || ''];
  const raw = setCookie.find((x) => x && x.startsWith('neon_sid=')) || '';
  return { raw, pair: raw.split(';')[0], flags: raw };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neon-selfcheck-'));
  const dataDir = path.join(tmp, 'data');
  const port = await getFreePort();
  const base = 'http://127.0.0.1:' + port;
  let srv = null;
  try {
    console.log('== 1. 启动、首页与基础安全头 ==');
    srv = startServer(port, dataDir);
    const up = await waitHealth(base, 12000);
    check('server.js 启动并通过 /api/health 就绪', up, srv.logs.join(''));
    if (!up) throw new Error('server_start_failed');

    let r = await httpReq(base, 'GET', '/');
    check('GET / 返回 200 且为完整游戏 HTML', r.status === 200 && r.text.includes('<!DOCTYPE html') && r.text.includes('NEON') && r.text.length > 200000, { status: r.status, len: r.text.length });
    check('首页带 CSP：frame-ancestors none + 允许微信 iframe 源', /frame-ancestors 'none'/.test(r.headers.get('content-security-policy') || '') && /frame-src 'self' https:\/\/open\.weixin\.qq\.com/.test(r.headers.get('content-security-policy') || ''), r.headers.get('content-security-policy'));
    check('首页 Cache-Control: no-store + nosniff', (r.headers.get('cache-control') || '').includes('no-store') && r.headers.get('x-content-type-options') === 'nosniff');
    r = await httpReq(base, 'GET', '/index.html');
    check('GET /index.html 返回 200', r.status === 200 && r.text.includes('NEON'));
    r = await rawGet(port, '/neon-minesweeper.html');
    check('旧文件名 /neon-minesweeper.html 不再作为别名提供（404）', r.status === 404, r.status);
    r = await rawGet(port, '/server.js');
    check('静态白名单拒绝读取 /server.js 源码（404）', r.status === 404, r.status);
    r = await rawGet(port, '/data/neon-minesweeper.sqlite');
    check('静态白名单拒绝读取数据库文件（404）', r.status === 404, r.status);
    r = await rawGet(port, '/..%2f..%2fserver.js');
    check('路径穿越尝试被拒绝（404）', r.status === 404, r.status);
    r = await httpReq(base, 'GET', '/api/health');
    check('/api/health 返回 sqlite 存储与 demo 可用', r.status === 200 && r.json && r.json.ok === true && r.json.storage === 'sqlite' && r.json.demoLogin === true && r.json.wechatConfigured === false, r.json);

    console.log('== 2. 未登录边界与演示登录 ==');
    r = await httpReq(base, 'GET', '/api/state');
    check('未登录 /api/state 返回 authenticated=false 且无战绩', r.status === 200 && r.json.authenticated === false && r.json.records.length === 0 && Object.keys(r.json.bests).length === 0, r.json);
    r = await httpReq(base, 'GET', '/api/scores');
    check('未登录 GET /api/scores 返回 401', r.status === 401, r.status);
    r = await httpReq(base, 'POST', '/api/scores', { json: { record: {} } });
    check('未登录 POST /api/scores 返回 401', r.status === 401, r.status);
    r = await httpReq(base, 'POST', '/api/auth/demo', { headers: { Origin: 'http://evil.example' } });
    check('跨域 Origin POST /api/auth/demo 返回 403', r.status === 403 && r.json && r.json.error === 'bad_origin', { status: r.status, json: r.json });
    r = await httpReq(base, 'POST', '/api/auth/demo', { headers: { Origin: 'http://127.0.0.1:' + port + '.evil.example' } });
    check('前缀伪造 Origin 也被 403 拒绝', r.status === 403, r.status);
    r = await httpReq(base, 'POST', '/api/auth/demo', { headers: { Origin: base } });
    const ck = cookiePair(r);
    check('同源演示登录成功，返回「微信体验用户」', r.status === 200 && r.json.authenticated === true && r.json.user.nickname === '微信体验用户' && !!r.json.user.avatarUrl, r.json && r.json.user);
    check('会话 Cookie 含 HttpOnly + SameSite=Lax + Path=/', /HttpOnly/i.test(ck.flags) && /SameSite=Lax/i.test(ck.flags) && /Path=\//.test(ck.flags), ck.flags);
    check('本地 HTTP 且 COOKIE_SECURE=0 时不带 Secure', !/;\s*Secure/i.test(ck.flags), ck.flags);
    const cookie = ck.pair;
    const originHeader = { Origin: base, Cookie: cookie };

    console.log('== 3. 成绩上传、去重与服务端校验 ==');
    const nowIso = new Date().toISOString();
    const recEasy = { id: 'selfcheck-easy-0001', mode: 'normal', difficulty: 'easy', size: 's', result: 'won', elapsedSec: 42, playedAt: nowIso, rows: 8, cols: 8, mines: 7, skills: null };
    r = await httpReq(base, 'POST', '/api/scores', { headers: originHeader, json: { record: recEasy } });
    check('上传合法普通/easy/s 胜局成功并生成最佳成绩', r.status === 200 && r.json.ok === true && r.json.duplicate === false && r.json.totals.games === 1 && r.json.totals.wins === 1 && r.json.bests['normal:easy:s'] === 42, r.json);
    r = await httpReq(base, 'POST', '/api/scores', { headers: originHeader, json: { record: recEasy } });
    check('同 client_id 重复提交幂等（duplicate=true，不重复计数）', r.status === 200 && r.json.duplicate === true && r.json.totals.games === 1, r.json);
    r = await httpReq(base, 'POST', '/api/scores', { headers: originHeader, json: { record: Object.assign({}, recEasy, { id: 'forged-board-0001', rows: 9, cols: 9, mines: 10 }) } });
    check('伪造棋盘尺寸/雷数（easy/s 报 9x9）被 400 拒绝', r.status === 400 && r.json.error === 'invalid_record', r.json);
    r = await httpReq(base, 'POST', '/api/scores', { headers: originHeader, json: { record: Object.assign({}, recEasy, { id: 'forged-skill-0001', mode: 'skill', difficulty: 'easy' }) } });
    check('伪造技能模式+不允许的 easy 难度被 400 拒绝', r.status === 400, r.status);
    r = await httpReq(base, 'POST', '/api/scores', { headers: originHeader, json: { record: Object.assign({}, recEasy, { id: 'forged-revive-0001', mode: 'skill', difficulty: 'hard', size: 's', rows: 17, cols: 17, mines: 51, skills: { boomTier: 'I', reviveUsed: 1 } }) } });
    check('非 XXL 棋盘伪造 reviveUsed>0 被 400 拒绝', r.status === 400, r.status);
    r = await httpReq(base, 'POST', '/api/scores', { headers: originHeader, json: { record: Object.assign({}, recEasy, { id: 'forged-future-0001', playedAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString() }) } });
    check('过度超前 playedAt（+48h）被 400 拒绝', r.status === 400, r.status);
    r = await httpReq(base, 'POST', '/api/scores', { headers: originHeader, json: { record: Object.assign({}, recEasy, { id: 'forged-elapsed-0001', elapsedSec: 999999999 }) } });
    check('超范围 elapsedSec 被 400 拒绝', r.status === 400, r.status);
    r = await httpReq(base, 'POST', '/api/scores', { headers: originHeader, json: { record: Object.assign({}, recEasy, { id: 'valid-skill-00001', mode: 'skill', difficulty: 'hard', size: 's', rows: 17, cols: 17, mines: 51, skills: { boomTier: 'II', boomUsed: 1, boomMines: 3, sweepUsed: 0, sweepMines: 0, guessUsed: 0, guessMines: 0, immortalUsed: 0, immortalSaves: 0, reviveUsed: 0, injected: 'ignored' } }) } });
    check('合法技能战绩通过且只保存白名单技能字段', r.status === 200 && r.json.records.some((x) => x.id === 'valid-skill-00001' && x.skills && x.skills.boomTier === 'II' && !('injected' in x.skills)), r.json && r.json.records);

    const recLost = { id: 'selfcheck-junior-001', mode: 'normal', difficulty: 'junior', size: 's', result: 'lost', elapsedSec: 13, playedAt: nowIso, rows: 10, cols: 10, mines: 14, skills: null };
    const rawSync = { records: [recLost, Object.assign({}, recLost, { id: 'forged-junior-0002', rows: 12, cols: 12, mines: 20 })], bests: { 'normal:easy:s': 35, 'skill:easy:s': 1, 'normal:hell:xl': 999999999, 'bogus:key:x': 1 } };
    r = await httpReq(base, 'POST', '/api/scores/sync', { headers: originHeader, json: rawSync });
    check('同步接口部分接收：1 条合法入队、1 条伪造棋盘 skipped', r.status === 200 && r.json.accepted === 1 && r.json.skipped === 1 && r.json.inserted === 1, r.json);
    check('同步后总数/胜负与最佳成绩合并正确（35 秒更优；非法 bests 忽略）', r.json.totals.games === 3 && r.json.totals.wins === 2 && r.json.totals.losses === 1 && r.json.bests['normal:easy:s'] === 35 && !Object.prototype.hasOwnProperty.call(r.json.bests, 'skill:easy:s') && r.json.bests['normal:hell:xl'] === undefined, { totals: r.json.totals, bests: r.json.bests });
    r = await httpReq(base, 'POST', '/api/scores/sync', { headers: { Origin: 'http://evil.example', Cookie: cookie }, json: rawSync });
    check('已登录但跨域 Origin 的同步请求返回 403', r.status === 403, r.status);

    console.log('== 4. 重启后 SQLite / 会话持久化 ==');
    await stopServer(srv.child);
    srv = startServer(port, dataDir);
    const up2 = await waitHealth(base, 12000);
    check('服务器重启成功', up2, srv.logs.join(''));
    r = await httpReq(base, 'GET', '/api/state', { headers: { Cookie: cookie } });
    check('重启后旧会话 Cookie 仍有效，战绩/最佳成绩保留', r.status === 200 && r.json.authenticated === true && r.json.totals.games === 3 && r.json.bests['normal:easy:s'] === 35, r.json && { auth: r.json.authenticated, totals: r.json.totals, bests: r.json.bests });
    const cookiesFile = path.join(dataDir, 'neon-minesweeper.sqlite');
    check('SQLite 数据库文件已落盘（WAL）', fs.existsSync(cookiesFile) && fs.statSync(cookiesFile).size > 0);

    console.log('== 5. 退出登录与会话失效 ==');
    r = await httpReq(base, 'POST', '/api/auth/logout', { headers: originHeader });
    check('退出登录成功并清除 Cookie', r.status === 200 && r.json.ok === true && /Max-Age=0/.test(cookiePair(r).flags), r.json);
    r = await httpReq(base, 'GET', '/api/state', { headers: { Cookie: cookie } });
    check('退出后旧 Cookie 再访问 /api/state 变为未登录', r.status === 200 && r.json.authenticated === false, r.json);
    r = await httpReq(base, 'GET', '/api/scores', { headers: { Cookie: cookie } });
    check('退出后旧 Cookie 再访问 /api/scores 返回 401', r.status === 401, r.status);

    console.log('== 6. 生产环境禁用演示登录 ==');
    const portProd = await getFreePort();
    const prodData = path.join(tmp, 'prod-data');
    const prodSrv = startServer(portProd, prodData, { NODE_ENV: 'production' });
    try {
      const prodBase = 'http://127.0.0.1:' + portProd;
      const upProd = await waitHealth(prodBase, 12000);
      check('NODE_ENV=production 且 ALLOW_DEMO_LOGIN=1 时服务器可启动', upProd, prodSrv.logs.join(''));
      if (upProd) {
        r = await httpReq(prodBase, 'GET', '/api/health');
        check('生产环境 /api/health 显示 demoLogin=false', r.status === 200 && r.json.demoLogin === false, r.json);
        r = await httpReq(prodBase, 'POST', '/api/auth/demo', { headers: { Origin: prodBase } });
        check('生产环境演示登录返回 403 demo_disabled', r.status === 403 && r.json.error === 'demo_disabled', { status: r.status, json: r.json });
      }
    } finally {
      await stopServer(prodSrv.child);
    }

    console.log('== 7. 缺少 index.html 时启动 fail-fast ==');
    const brokenDir = path.join(tmp, 'broken');
    fs.mkdirSync(brokenDir, { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'server.js'), path.join(brokenDir, 'server.js'));
    const badSrv = startServer(await getFreePort(), path.join(tmp, 'broken-data'), {}, brokenDir);
    const badExit = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ timedOut: true }), 5000);
      badSrv.child.once('exit', (code) => { clearTimeout(timer); resolve({ code }); });
    });
    const badLogs = badSrv.logs.join('');
    if (badExit.timedOut) await stopServer(badSrv.child);
    check('缺少 index.html 时进程非零退出且提示入口缺失（不再假健康运行）', !badExit.timedOut && badExit.code !== 0 && /找不到前端入口文件/.test(badLogs), { badExit, badLogs: badLogs.slice(0, 400) });
  } finally {
    await stopServer(srv && srv.child);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (err) {}
  }
  console.log('\nSELFCHECK ' + pass + ' PASS, ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error('SELFCHECK ERROR', err && err.stack || err); process.exit(1); });