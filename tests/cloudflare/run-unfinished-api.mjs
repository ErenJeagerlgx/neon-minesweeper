// 未完成对局云暂存 API / 安全专项测试（本地 wrangler dev:8787 + mock Turnstile:8799）
// 运行：node tests/cloudflare/run-unfinished-api.mjs
// 前置：mock Turnstile(8799) 与 wrangler dev(8787) 已启动，且已执行 npm run db:migrate:local。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BASE = process.env.NEON_API_BASE || 'http://127.0.0.1:8787';
const ORIGIN = 'http://127.0.0.1:8788';
const RUN = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

let ipCounter = 0;
function uniqueIp() {
  ipCounter++;
  const a = 30 + Math.floor(Math.random() * 150);
  const b = Math.floor(Math.random() * 250);
  return `10.${a}.${b}.${(ipCounter % 240) + 1}`;
}
let tokenCounter = 0;
function passToken() {
  tokenCounter++;
  return `pass-unfinished-${RUN}-${tokenCounter}-${Math.random().toString(36).slice(2, 7)}`;
}
async function call(pathname, opts = {}) {
  const headers = {};
  if (opts.origin !== null) headers['Origin'] = opts.origin || ORIGIN;
  if (!opts.noClientHeader) headers['X-Neon-Requested-With'] = 'neon-minesweeper';
  if (opts.cookie) headers['Cookie'] = 'neon_sid=' + opts.cookie;
  headers['CF-Connecting-IP'] = opts.ip || uniqueIp();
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
  return { status: res.status, data, headers: res.headers, cookie };
}
async function waitWorker() {
  for (let i = 0; i < 40; i++) {
    try { const r = await call('/api/health', { origin: null }); if (r.status === 200) return; } catch (err) {}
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
    throw err;
  }
}
async function registerUser(prefix) {
  const username = (prefix + '_' + RUN + '_' + Math.random().toString(36).slice(2, 6)).slice(0, 24);
  const password = 'NeonPass!2026';
  const ip = uniqueIp();
  const r = await call('/api/auth/register', {
    method: 'POST', ip, body: { username, password, turnstileToken: passToken() }
  });
  assert.equal(r.status, 200, 'register should succeed: ' + JSON.stringify(r.data));
  assert.ok(r.cookie, 'register should set session cookie');
  return { username, password, ip, cookie: r.cookie, userId: r.data.user && r.data.user.id };
}
async function loginUser(username, password) {
  const r = await call('/api/auth/login', { method: 'POST', body: { username, password } });
  return r;
}
function boardHex(rows, cols, mines, revealCount = 1) {
  const total = rows * cols;
  const bytes = new Uint8Array(total);
  for (let i = 0; i < mines; i++) bytes[i] = 1;
  let revealed = 0;
  for (let i = mines; i < total && revealed < revealCount; i++, revealed++) bytes[i] = 2;
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
function makeUnfinished(over = {}) {
  return Object.assign({
    v: 1,
    savedAt: '2000-01-01T00:00:00.000Z',
    mode: 'normal', difficulty: 'easy', size: 's',
    rows: 8, cols: 8, mines: 7,
    elapsedSec: 123,
    board: boardHex(8, 8, 7, 1),
    flagMode: false, zoom: 1,
    stats: {
      clicks: 4, flags: 1, boomUsed: 0, boomMines: 0, sweepUsed: 0, sweepMines: 0,
      guessUsed: 0, guessMines: 0, immortalUsed: 0, immortalSaves: 0, reviveUsed: 0, reviveSaves: 0
    },
    skills: {}
  }, over);
}
function makeSkillGame(over = {}) {
  return makeUnfinished(Object.assign({
    mode: 'skill', difficulty: 'hard', size: 'xl',
    rows: 28, cols: 28, mines: 137,
    elapsedSec: 204,
    board: boardHex(28, 28, 137, 5),
    flagMode: true, zoom: 1.5,
    stats: {
      clicks: 12, flags: 3, boomUsed: 2, boomMines: 4, sweepUsed: 1, sweepMines: 2,
      guessUsed: 3, guessMines: 1, immortalUsed: 1, immortalSaves: 1, reviveUsed: 0, reviveSaves: 0
    },
    skills: {
      boom: { usedCount: 2, chargeClicks: 4, tier: 2, tierUses: 1, threshold: 20, extra: 'drop' },
      sweep: { level: 2, charges: 1, unlockedI: true, unlockedII: true, usedI: false, usedII: false },
      guess: { usedCount: 3, creditCount: 99, counted: ['0-1', '0-1', '1-27', 'bad-key', 123] },
      immortal: { usedCount: 9, chargeClicks: 99, freeUse: 5, maxUses: 1, rectBonus: true },
      revive: { charges: 2, flagProgress: 13, correctFlags: 99, credited: [137, 137, -1, 'x', 999999, 1] },
      skyeye: { progress: 1, charge: 1, totalUses: 8 }
    }
  }, over));
}

async function main() {
  await waitWorker();
  const ctx = {};

  await run('01 未登录/CSRF/Origin/Content-Type 防护', async () => {
    const saveBody = { game: makeUnfinished() };
    const unauth = await call('/api/unfinished', { method: 'POST', body: saveBody });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.data.error, 'unauthorized');
    const unauthDiscard = await call('/api/unfinished/discard', { method: 'POST', body: {} });
    assert.equal(unauthDiscard.status, 401);
    const noHeader = await call('/api/unfinished', { method: 'POST', body: saveBody, noClientHeader: true });
    assert.equal(noHeader.status, 403);
    const noHeaderDiscard = await call('/api/unfinished/discard', { method: 'POST', body: {}, noClientHeader: true });
    assert.equal(noHeaderDiscard.status, 403);
    const badOrigin = await call('/api/unfinished', { method: 'POST', body: saveBody, origin: 'https://evil.example' });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.data.error, 'bad_origin');
    const badJson = await call('/api/unfinished', { method: 'POST', rawBody: '{', cookie: 'invalid' });
    assert.equal(badJson.status, 401, 'auth is checked before body parsing');
    const getSave = await call('/api/unfinished', { method: 'GET' });
    assert.equal(getSave.status, 404);
    const getDiscard = await call('/api/unfinished/discard', { method: 'GET' });
    assert.equal(getDiscard.status, 404);
  });

  ctx.userA = await registerUser('ufa');
  ctx.userB = await registerUser('ufb');

  await run('02 客户端鉴权后非法 JSON / 数组 / 空对象均被拒绝', async () => {
    const c = ctx.userB.cookie;
    const badJson = await call('/api/unfinished', { method: 'POST', rawBody: '{', cookie: c });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.data.error, 'invalid_json');
    const arr = await call('/api/unfinished', { method: 'POST', rawBody: '[]', cookie: c });
    assert.equal(arr.status, 400);
    assert.equal(arr.data.error, 'invalid_json_object');
    const empty = await call('/api/unfinished', { method: 'POST', body: {}, cookie: c });
    assert.equal(empty.status, 400);
    assert.equal(empty.data.error, 'invalid_unfinished_game');
    const textPlain = await call('/api/unfinished', { method: 'POST', rawBody: JSON.stringify({ game: makeUnfinished() }), contentType: 'text/plain', cookie: c });
    assert.equal(textPlain.status, 415);
    assert.equal(textPlain.data.error, 'unsupported_media_type');
  });

  await run('03 未开局/已结束/配置与棋盘/统计/体积等非法数据全部拒绝', async () => {
    const c = ctx.userB.cookie;
    const base = makeUnfinished();
    const hexAll = base.board.split('');
    const cases = [
      ['bad version', makeUnfinished({ v: 2 })],
      ['normal + skill-only? bad mode', makeUnfinished({ mode: 'weird' })],
      ['skill mode on easy', makeUnfinished({ mode: 'skill', difficulty: 'easy' })],
      ['rows mismatch', makeUnfinished({ rows: 9 })],
      ['cols mismatch', makeUnfinished({ cols: 9 })],
      ['mines mismatch meta', makeUnfinished({ mines: 8 })],
      ['board mine count mismatch', makeUnfinished({ board: boardHex(8, 8, 6, 1) })],
      ['not started (no revealed safe)', makeUnfinished({ board: boardHex(8, 8, 7, 0) })],
      ['already finished (all safe revealed)', makeUnfinished({ board: boardHex(8, 8, 7, 57) })],
      ['negative elapsed', makeUnfinished({ elapsedSec: -1 })],
      ['fractional elapsed', makeUnfinished({ elapsedSec: 1.5 })],
      ['board too short', makeUnfinished({ board: base.board.slice(0, -2) })],
      ['board non-hex', makeUnfinished({ board: 'zz' + base.board.slice(2) })],
      ['stats invalid shape', makeUnfinished({ stats: [] })],
      ['boomMines exceeds mines', makeUnfinished({ stats: Object.assign({}, base.stats, { boomMines: 8 }) })],
      ['revive used on ineligible config', makeUnfinished({ stats: Object.assign({}, base.stats, { reviveUsed: 1 }) })],
      ['skills not object in skill mode', makeSkillGame({ skills: [] })],
      ['board wrong size for normal config', makeSkillGame({ mode: 'normal', difficulty: 'easy', size: 's' })]
    ];
    for (const [label, payload] of cases) {
      const r = await call('/api/unfinished', { method: 'POST', body: { game: payload }, cookie: c });
      assert.equal(r.status, 400, `${label} should be 400, got ${r.status}: ${JSON.stringify(r.data)}`);
      assert.equal(r.data.error, 'invalid_unfinished_game', label);
    }
    const tooBig = await call('/api/unfinished', {
      method: 'POST', cookie: c, body: { game: base, pad: 'x'.repeat(50 * 1024) }
    });
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.data.error, 'payload_too_large');
    const hugeGameOverflow = await call('/api/unfinished', {
      method: 'POST', cookie: c, body: { game: makeUnfinished({ board: base.board, extra: hexAll.join('') + '' }) }
    });
    assert.equal(hugeGameOverflow.status, 200, 'extra unknown fields ignored, normalized body remains small');
    await call('/api/unfinished/discard', { method: 'POST', body: {}, cookie: c });
    const state = await call('/api/state', { cookie: c });
    assert.equal(state.status, 200);
    assert.equal(state.data.authenticated, true);
    assert.equal(state.data.unfinished, null);
  });

  await run('04 合法普通对局保存 → state 快照读取 → 单槽覆盖更新', async () => {
    const c = ctx.userA.cookie;
    const g1 = makeUnfinished();
    const before = Date.now();
    const r1 = await call('/api/unfinished', { method: 'POST', body: { game: g1 }, cookie: c });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.ok, true);
    assert.equal(r1.data.unfinished.v, 1);
    assert.equal(r1.data.unfinished.mode, 'normal');
    assert.equal(r1.data.unfinished.board, g1.board);
    assert.equal(r1.data.unfinished.elapsedSec, 123);
    assert.equal(r1.data.unfinished.stats.clicks, 4);
    assert.equal(r1.data.unfinished.savedAt, r1.data.unfinished.savedAt.slice(0, 24) + r1.data.unfinished.savedAt.slice(24));
    assert.notEqual(r1.data.unfinished.savedAt, g1.savedAt, 'server must set savedAt');
    assert.ok(Date.parse(r1.data.unfinished.savedAt) >= before - 2000);
    assert.deepEqual(Object.keys(r1.data.unfinished).sort(), ['board', 'cols', 'difficulty', 'elapsedSec', 'flagMode', 'mines', 'mode', 'rows', 'savedAt', 'size', 'skills', 'stats', 'v', 'zoom'].sort());

    const state1 = await call('/api/state', { cookie: c });
    assert.equal(state1.status, 200);
    assert.equal(state1.data.authenticated, true);
    assert.equal(state1.data.unfinished.board, g1.board);
    assert.equal(state1.data.unfinished.elapsedSec, 123);

    const g2 = makeUnfinished({ board: boardHex(8, 8, 7, 10), elapsedSec: 456, flagMode: true, zoom: 2, stats: Object.assign({}, g1.stats, { clicks: 99 }) });
    const r2 = await call('/api/unfinished', { method: 'POST', body: { game: g2 }, cookie: c });
    assert.equal(r2.status, 200);
    const state2 = await call('/api/state', { cookie: c });
    assert.equal(state2.data.unfinished.board, g2.board);
    assert.equal(state2.data.unfinished.elapsedSec, 456);
    assert.equal(state2.data.unfinished.flagMode, true);
    assert.equal(state2.data.unfinished.zoom, 2);
    assert.equal(state2.data.unfinished.stats.clicks, 99);
    ctx.savedA = state2.data.unfinished;
  });

  await run('05 账号隔离：B 看不到 A 的暂存，B 保存不影响 A；丢弃只删除自己的槽位', async () => {
    const stB0 = await call('/api/state', { cookie: ctx.userB.cookie });
    assert.equal(stB0.data.authenticated, true);
    assert.equal(stB0.data.unfinished, null);
    const gB = makeUnfinished({ elapsedSec: 77 });
    const rB = await call('/api/unfinished', { method: 'POST', body: { game: gB }, cookie: ctx.userB.cookie });
    assert.equal(rB.status, 200);
    const stA = await call('/api/state', { cookie: ctx.userA.cookie });
    assert.equal(stA.data.unfinished.elapsedSec, 456, 'A slot unchanged by B save');
    const stB1 = await call('/api/state', { cookie: ctx.userB.cookie });
    assert.equal(stB1.data.unfinished.elapsedSec, 77);
    const dA = await call('/api/unfinished/discard', { method: 'POST', body: {}, cookie: ctx.userA.cookie });
    assert.equal(dA.status, 200);
    assert.equal(dA.data.discarded, true);
    const stA2 = await call('/api/state', { cookie: ctx.userA.cookie });
    assert.equal(stA2.data.unfinished, null);
    const stB2 = await call('/api/state', { cookie: ctx.userB.cookie });
    assert.equal(stB2.data.unfinished.elapsedSec, 77, 'B slot survives A discard');
    const dB = await call('/api/unfinished/discard', { method: 'POST', body: {}, cookie: ctx.userB.cookie });
    assert.equal(dB.data.discarded, true);
    const dB2 = await call('/api/unfinished/discard', { method: 'POST', body: {}, cookie: ctx.userB.cookie });
    assert.equal(dB2.status, 200);
    assert.equal(dB2.data.discarded, false);
  });

  await run('06 技能模式状态白名单/范围规范化与跨字段约束', async () => {
    const c = ctx.userA.cookie;
    const raw = makeSkillGame();
    raw.savedAt = '1999-01-01T00:00:00.000Z';
    raw.unknownTop = 'drop-me';
    const r = await call('/api/unfinished', { method: 'POST', body: { game: raw }, cookie: c });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const g = r.data.unfinished;
    assert.equal(g.mode, 'skill'); assert.equal(g.difficulty, 'hard'); assert.equal(g.size, 'xl');
    assert.equal(g.flagMode, true); assert.equal(g.zoom, 1.5);
    assert.equal(g.unknownTop, undefined);
    assert.ok(Date.parse(g.savedAt) > Date.now() - 10000, 'savedAt replaced by server time');
    assert.deepEqual(g.skills.boom, { usedCount: 2, chargeClicks: 4, tier: 2, tierUses: 1, threshold: 20 });
    assert.deepEqual(g.skills.sweep, { level: 2, charges: 1, unlockedI: true, unlockedII: true, usedI: false, usedII: false });
    assert.deepEqual(g.skills.guess, { usedCount: 3, creditCount: 5, counted: ['0-1', '1-27'] });
    assert.deepEqual(g.skills.immortal, { usedCount: 0, chargeClicks: 0, freeUse: 0, maxUses: 2, rectBonus: true });
    assert.deepEqual(g.skills.revive, { charges: 2, flagProgress: 13, correctFlags: 2, credited: [137, 1] });
    assert.deepEqual(g.skills.skyeye, { progress: 3, charge: 1, totalUses: 8 });
    assert.equal(g.stats.boomMines, 4);
    const state = await call('/api/state', { cookie: c });
    assert.deepEqual(state.data.unfinished.skills, g.skills);

    // 已激活 charge=1 时，服务端强制 progress=3；charge=0 时 progress 只接受 0..2
    const raw2 = makeSkillGame({ skills: Object.assign({}, raw.skills, { skyeye: { progress: 3, charge: 0, totalUses: 8 } }) });
    const r2 = await call('/api/unfinished', { method: 'POST', body: { game: raw2 }, cookie: c });
    assert.equal(r2.status, 200);
    assert.deepEqual(r2.data.unfinished.skills.skyeye, { progress: 0, charge: 0, totalUses: 8 });

    // 非 XL/XXL 的 hard 棋盘：revive 强制清零；模拟客户端伪造 credited
    const rawSmall = makeUnfinished({
      mode: 'skill', difficulty: 'hard', size: 's', rows: 17, cols: 17, mines: 51,
      board: boardHex(17, 17, 51, 2), elapsedSec: 10,
      skills: { revive: { charges: 5, flagProgress: 20, correctFlags: 3, credited: [1, 2, 3] } }
    });
    const rSmall = await call('/api/unfinished', { method: 'POST', body: { game: rawSmall }, cookie: c });
    assert.equal(rSmall.status, 200, JSON.stringify(rSmall.data));
    assert.deepEqual(rSmall.data.unfinished.skills.revive, { charges: 0, flagProgress: 0, correctFlags: 0, credited: [] });
    await call('/api/unfinished/discard', { method: 'POST', body: {}, cookie: c });
  });

  await run('07 退出登录后重新登录：快照仍返回未完成对局（跨会话恢复数据源）', async () => {
    const u = await registerUser('ufc');
    const saved = makeUnfinished({ elapsedSec: 321, flagMode: true, zoom: 1.25 });
    const save = await call('/api/unfinished', { method: 'POST', body: { game: saved }, cookie: u.cookie });
    assert.equal(save.status, 200);
    const logout = await call('/api/auth/logout', { method: 'POST', body: {}, cookie: u.cookie });
    assert.equal(logout.status, 200);
    const stateAfterLogout = await call('/api/state', { cookie: u.cookie });
    assert.equal(stateAfterLogout.data.authenticated, false);
    assert.equal(stateAfterLogout.data.unfinished, null);
    const login = await loginUser(u.username, u.password);
    assert.equal(login.status, 200);
    assert.equal(login.data.authenticated, true);
    assert.ok(login.data.unfinished, 'login snapshot must include unfinished game');
    assert.equal(login.data.unfinished.elapsedSec, 321);
    assert.equal(login.data.unfinished.flagMode, true);
    assert.equal(login.data.unfinished.zoom, 1.25);
    assert.equal(login.data.unfinished.board, saved.board);
    assert.equal(login.data.user.username, u.username);
    const stateNew = await call('/api/state', { cookie: login.cookie });
    assert.equal(stateNew.data.unfinished.board, saved.board);
    await call('/api/auth/logout', { method: 'POST', body: {}, cookie: login.cookie });
  });

  await run('08 限流：同一用户每分钟超过 30 次保存返回 429，并返回 Retry-After', async () => {
    const u = await registerUser('ufd');
    const g = makeUnfinished();
    let limited = null;
    for (let i = 0; i < 32; i++) {
      const r = await call('/api/unfinished', { method: 'POST', body: { game: g }, cookie: u.cookie });
      if (r.status === 429) { limited = r; break; }
      assert.equal(r.status, 200, 'save #' + (i + 1) + ' failed: ' + JSON.stringify(r.data));
    }
    assert.ok(limited, '32nd save should be rate limited');
    assert.equal(limited.data.error, 'too_many_requests');
    assert.ok(Number(limited.headers.get('retry-after') || 0) > 0);
    // 丢弃使用独立限流桶，仍可调用
    const discard = await call('/api/unfinished/discard', { method: 'POST', body: {}, cookie: u.cookie });
    assert.equal(discard.status, 200);
    assert.equal(discard.data.discarded, true);
  });

  const report = { ok: true, ranAt: new Date().toISOString(), base: BASE, tests: results };
  fs.writeFileSync(path.join(root, 'tests/cloudflare/unfinished-api-report.json'), JSON.stringify(report, null, 2));
  console.log(`\nUNFINISHED API ALL PASS (${results.length} tests). Report: tests/cloudflare/unfinished-api-report.json`);
}
try { await main(); }
catch (err) {
  console.error('\nUNFINISHED API FAILED:', err && err.stack || err);
  fs.writeFileSync(path.join(root, 'tests/cloudflare/unfinished-api-report.json'), JSON.stringify({ ok: false, ranAt: new Date().toISOString(), error: String(err && err.stack || err), tests: results }, null, 2));
  process.exit(1);
}