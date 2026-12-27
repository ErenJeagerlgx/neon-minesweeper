// 未完成对局保存/恢复端到端验收（Edge/Chrome headless + playwright-core）
// 前置：本地 Worker 127.0.0.1:8787 + mock Turnstile 8799 运行中；已构建 dist/index.html；本地 D1 已执行 0002 迁移。
// 运行：node tests/cloudflare/run-unfinished-e2e.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const distIndex = path.join(root, 'dist/index.html');
const shotDir = path.join(root, 'docs/screenshots');
fs.mkdirSync(shotDir, { recursive: true });
if (!fs.existsSync(distIndex)) throw new Error('dist/index.html missing; run node scripts/build-site.mjs first');

const SITE_PORT = 8788;
const API_PORT = 8787;
const ORIGIN = `http://127.0.0.1:${SITE_PORT}`;
const DEFAULT_IP = process.env.NEON_E2E_IP || ('10.252.' + (1 + Math.floor(Math.random() * 200)) + '.' + (1 + Math.floor(Math.random() * 200)));
function uniqueIp() {
  return '10.253.' + (1 + Math.floor(Math.random() * 200)) + '.' + (1 + Math.floor(Math.random() * 200));
}
function readCsp() {
  const raw = fs.readFileSync(path.join(root, 'dist/_headers'), 'utf8');
  const m = raw.match(/Content-Security-Policy:\s*(.+)/);
  return m ? m[1].trim() : '';
}
const CSP = readCsp();
function findBrowser() {
  const candidates = [
    process.env.NEON_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean);
  for (const p of candidates) if (fs.existsSync(p)) return p;
  throw new Error('No Edge/Chrome executable found for playwright-core');
}
const staticServer = http.createServer((req, res) => {
  const url = new URL(req.url, ORIGIN);
  if (url.pathname.startsWith('/api/')) {
    const headers = { ...req.headers, host: `127.0.0.1:${API_PORT}`, 'cf-connecting-ip': String(req.headers['x-e2e-ip'] || DEFAULT_IP) };
    delete headers['x-e2e-ip'];
    const upstream = http.request({ host: '127.0.0.1', port: API_PORT, path: req.url, method: req.method, headers }, (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    });
    upstream.on('error', (err) => { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'proxy_error', message: err.message })); });
    req.pipe(upstream);
    return;
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(fs.readFileSync(distIndex));
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found');
});
const FAKE_TURNSTILE = `(function(){
  const store = {}; let seq = 0;
  function token(){ return window.__neonTestTsToken || 'pass-default-token'; }
  window.turnstile = {
    render(el, opts){
      const id = 'ts-w-' + (++seq); store[id] = { el, opts };
      el.innerHTML = '<button type="button" class="fake-ts-btn" style="padding:10px 16px;border-radius:9px;border:0;background:#1fd68a;color:#04121a;font-weight:800;cursor:pointer">完成人机验证 / Verify</button>';
      el.querySelector('button').addEventListener('click', () => { const o = store[id]; if(o && o.opts.callback) o.opts.callback(token()); });
      window.__neonTestTs = { id, opts };
      return id;
    },
    reset(id){ const o = store[id]; if(o){ setTimeout(() => { if(o.opts.callback) o.opts.callback(token()); }, 40); } },
    remove(id){ if(store[id] && store[id].el) store[id].el.innerHTML = ''; delete store[id]; }
  };
})();`;

const results = [];
let browser;
let server;
function assertNoConsoleErrors(list, label) {
  const meaningful = list.filter((e) => !/^Failed to load resource: net::ERR_INTERNET_DISCONNECTED\b/.test(e));
  assert.deepEqual(meaningful, [], `${label}: unexpected console/page errors: ${meaningful.join(' | ')}`);
}
async function waitCloudReady(page) {
  await page.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true, null, { timeout: 15000 });
}
async function waitSynced(page) {
  await page.waitForFunction(() => window.NeonMines.cloud.syncState === 'synced' && !window.NeonMines.cloud.syncing, null, { timeout: 20000 });
}
async function installRoutes(page) {
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: FAKE_TURNSTILE });
  });
}
async function sessionCookie(context) {
  const cookies = await context.cookies(ORIGIN);
  const c = cookies.find((x) => x.name === 'neon_sid');
  return c ? c.value : '';
}
async function apiStateWithCookie(cookie) {
  const res = await fetch(`http://127.0.0.1:${API_PORT}/api/state`, {
    headers: {
      'Origin': ORIGIN,
      'X-Neon-Requested-With': 'neon-minesweeper',
      'CF-Connecting-IP': uniqueIp(),
      'Cookie': 'neon_sid=' + cookie
    }
  });
  const data = await res.json();
  return { status: res.status, data };
}
async function waitServerUnfinished(context, predicate, timeout = 8000) {
  const cookie = await sessionCookie(context);
  const end = Date.now() + timeout;
  let last = null;
  while (Date.now() < end) {
    try {
      const r = await apiStateWithCookie(cookie);
      last = r.data && r.data.unfinished;
      if (predicate(last)) return last;
    } catch (err) {}
    await new Promise((r) => setTimeout(r, 160));
  }
  throw new Error('timeout waiting unfinished predicate; last=' + JSON.stringify(last));
}
async function waitServerUnfinishedCleared(context, timeout = 8000) {
  return waitServerUnfinished(context, (u) => u == null, timeout);
}
async function syntheticBeforeUnload(page) {
  return page.evaluate(() => {
    const ev = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
}
async function syntheticPageHide(page) {
  await page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); });
}
async function startNormalEasy(page) {
  await page.evaluate(() => {
    const nm = window.NeonMines, S = nm.state;
    S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
    nm.startNewGame('unfinished-e2e');
    nm.handleLeftClick(27);
  });
  await page.waitForFunction(() => window.NeonMines.state.status === 'playing' && window.NeonMines.state.minesPlaced === true, null, { timeout: 5000 });
}
async function registerViaUI(page, username, password, token) {
  await page.click('#accountBtn');
  await page.click('#authTabRegister');
  await page.waitForSelector('.fake-ts-btn', { timeout: 10000 });
  await page.evaluate((t) => { window.__neonTestTsToken = t; }, token);
  await page.click('.fake-ts-btn');
  await page.waitForFunction((t) => window.NeonMines.cloud.turnstileToken === t, token, { timeout: 5000 });
  await page.fill('#registerUsername', username);
  await page.fill('#registerPassword', password);
  await page.fill('#registerPassword2', password);
  await page.click('#registerSubmit');
  await page.waitForFunction((u) => window.NeonMines.cloud.user && window.NeonMines.cloud.user.username === u, username, { timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('#accountModal').classList.contains('hidden'), null, { timeout: 15000 });
  await waitSynced(page);
}
async function loginViaUI(page, username, password) {
  await page.click('#accountBtn');
  await page.waitForSelector('#accountModal:not(.hidden)');
  await page.fill('#loginUsername', username);
  await page.fill('#loginPassword', password);
  await page.click('#loginSubmit');
  await page.waitForFunction((u) => window.NeonMines.cloud.user && window.NeonMines.cloud.user.username === u, username, { timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('#accountModal').classList.contains('hidden'), null, { timeout: 15000 });
}

async function main() {
  await new Promise((resolve, reject) => { staticServer.once('error', reject); staticServer.listen(SITE_PORT, '127.0.0.1', resolve); });
  server = true;
  const browserPath = findBrowser();
  browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });

  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const userMain = ('ufe_' + stamp).slice(0, 24);
  const passMain = 'NeonPass!2026U';
  const tokenPass = (n) => `pass-uf-${stamp}-${n}-${Math.random().toString(36).slice(2, 8)}`;

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  await context.setExtraHTTPHeaders({ 'x-e2e-ip': uniqueIp() });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  await installRoutes(page);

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

  await run('01 初始加载与注册：未开局/游客不触发关闭保存保护', async () => {
    await page.goto(ORIGIN + '/?intro=0', { waitUntil: 'domcontentloaded' });
    await waitCloudReady(page);
    await registerViaUI(page, userMain, passMain, tokenPass(1));
    const uid = await page.evaluate(() => window.NeonMines.cloud.user.id);
    const readyState = await page.evaluate(() => ({ status: window.NeonMines.state.status, canSave: window.NeonMines.cloud.canSaveUnfinishedGame() }));
    assert.equal(readyState.status, 'ready');
    assert.equal(readyState.canSave, false);
    assert.equal(await syntheticBeforeUnload(page), false, 'ready round must not trigger leave warning');
    await syntheticPageHide(page);
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#unfinishedLeaveModal').evaluate((n) => n.classList.contains('hidden')), true);
    assert.equal(await page.evaluate((u) => localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u), uid), null);
    const serverReady = await waitServerUnfinished(context, (u) => u == null, 1500).catch(() => null);
    assert.equal(serverReady, null);
    assert.equal(await page.evaluate(() => document.querySelector('#unfinishedRestoreModal').classList.contains('hidden')), true);

    // 游客即使开局也不触发，也不写任何账号键
    const guestCtx = await browser.newContext({ viewport: { width: 1200, height: 800 }, locale: 'zh-CN' });
    const gp = await guestCtx.newPage();
    const gErrs = [];
    gp.on('console', (m) => { if (m.type() === 'error') gErrs.push(m.text()); });
    gp.on('pageerror', (e) => gErrs.push('pageerror: ' + e.message));
    await gp.goto(ORIGIN + '/?intro=0', { waitUntil: 'domcontentloaded' });
    await waitCloudReady(gp);
    const guestUploadHidden = await gp.evaluate(() => {
      const b = document.getElementById('unfinishedUploadBtn');
      const l = document.getElementById('localSavesBtn');
      return {
        hidden: !b || b.classList.contains('hidden') || getComputedStyle(b).display === 'none',
        localHidden: !!l && l.classList.contains('hidden')
      };
    });
    assert.equal(guestUploadHidden.hidden, true, 'guest has no cloud upload target; upload button stays hidden');
    assert.equal(guestUploadHidden.localHidden, true, 'domestic local saves button must stay hidden in the Cloudflare edition');
    await startNormalEasy(gp);
    assert.equal(await syntheticBeforeUnload(gp), false, 'guest must not trigger cloud unfinished warning');
    await syntheticPageHide(gp);
    await gp.waitForTimeout(300);
    const guestKeys = await gp.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('neon-minesweeper-unfinished')));
    assert.deepEqual(guestKeys, []);
    assertNoConsoleErrors(gErrs, 'guest');
    await guestCtx.close();
    assertNoConsoleErrors(consoleErrors, '01');
  });

  await run('02 技能模式真实对局：关闭保护 → 自定义弹窗保存并离开 → 刷新恢复全部状态 → 继续完成并结算上传', async () => {
    // 构造一局困难 XL 技能模式真实开局，并制造非默认技能/棋盘/视图状态
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'skill'; S.difficulty = 'hard'; S.size = 'xl';
      nm.startNewGame('unfinished-e2e-skill');
      nm.handleLeftClick(14 * 28 + 14);
    });
    await page.waitForFunction(() => window.NeonMines.state.status === 'playing', null, { timeout: 5000 });
    const fixture = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      // 通过合法点击充能雷区爆破并真实发动一次
      for (let i = 0, guard = 0; i < S.cells.length && S.boom.chargeClicks < S.boom.threshold && guard < 900; i++, guard++) {
        if (S.status !== 'playing') break;
        if (S.cells[i].revealed || S.cells[i].mine) continue;
        nm.handleLeftClick(i);
      }
      const beforeArm = { chargeClicks: S.boom.chargeClicks, threshold: S.boom.threshold, status: S.status };
      if (S.status !== 'playing') throw new Error('round ended while charging boom');
      nm.onBoomButton();
      const target = S.cells.findIndex((c) => !c.revealed && !c.mine);
      if (target < 0) throw new Error('no safe target for boom');
      nm.executeBoom(target);
      if (S.status !== 'playing') throw new Error('round ended after boom');
      if (S.boom.usedCount < 1) throw new Error('boom was not used');

      // 在真实棋盘上插对两面旗（会触发起死回生正确标记计数）
      // 注意：无解二选一目标 A/B 被游戏设计禁止插旗（插旗不改变逻辑），随机棋盘命中时跳过，避免测试偶发失败
      const cand = S.candidate;
      const isGuessTarget = (i) => !!(cand && (i === cand.a || i === cand.b));
      const mineIdxs = [];
      for (let i = 0; i < S.cells.length && mineIdxs.length < 2; i++) {
        if (S.cells[i].mine && !S.cells[i].revealed && !S.cells[i].flagged && !isGuessTarget(i)) mineIdxs.push(i);
      }
      for (const idx of mineIdxs) nm.toggleFlag(idx);
      if (mineIdxs.length !== 2 || mineIdxs.some((idx) => !S.cells[idx].flagged)) throw new Error('failed to flag two non-guess-target mines');

      // 非默认技能持久状态夹具（验证导出/服务端规范化/恢复导入全链路）
      S.boom.chargeClicks = 3;
      S.sweep.unlockedI = true; S.sweep.unlockedII = false; S.sweep.level = 1; S.sweep.charges = 1;
      S.sweep.usedI = false; S.sweep.usedII = false;
      S.guess.usedCount = 1; S.guess.creditCount = 2;
      const guessKey = '3-4';
      S.guess.counted.add(guessKey);
      S.immortal.rectBonus = true; S.immortal.maxUses = 2; S.immortal.usedCount = 1;
      S.immortal.freeUse = 1; S.immortal.chargeClicks = 7;
      S.revive.charges = 2; S.revive.flagProgress = 13;
      S.skyeye.charge = 1; S.skyeye.progress = 3; S.skyeye.totalUses = 8;
      nm.setZoom(1.5);
      S.flagMode = true;
      S.clockStart = Date.now() - 137000;
      nm.syncAll();

      const serialized = nm.cloud.serializeUnfinishedGame();
      return {
        beforeArm,
        serialized,
        validated: !!nm.cloud.validateUnfinishedGame(serialized),
        mineIds: mineIdxs,
        guessKey,
        revive: { charges: S.revive.charges, flagProgress: S.revive.flagProgress, correctFlags: S.revive.correctFlags, credited: Array.from(S.revive.credited) },
        boom: Object.assign({}, S.boom),
        mineCountHud: document.querySelector('#mineCount').textContent
      };
    });
    assert.equal(fixture.serialized.v, 1);
    assert.equal(fixture.serialized.mode, 'skill');
    assert.equal(fixture.serialized.difficulty, 'hard');
    assert.equal(fixture.serialized.size, 'xl');
    assert.equal(fixture.serialized.rows, 28);
    assert.equal(fixture.serialized.cols, 28);
    assert.equal(fixture.serialized.mines, 137);
    assert.equal(fixture.serialized.board.length, 28 * 28 * 2);
    assert.equal(fixture.validated, true);
    assert.ok(fixture.serialized.elapsedSec >= 137 && fixture.serialized.elapsedSec <= 142);
    assert.equal(fixture.revive.correctFlags, 2, 'two correct flags should be credited for revive');
    assert.equal(fixture.serialized.skills.revive.charges, 2);
    assert.equal(fixture.serialized.skills.revive.flagProgress, 13);
    assert.equal(fixture.serialized.skills.skyeye.charge, 1);
    assert.equal(fixture.serialized.skills.immortal.rectBonus, true);
    assert.equal(fixture.serialized.skills.sweep.level, 1);
    assert.equal(fixture.serialized.flagMode, true);
    assert.equal(fixture.serialized.zoom, 1.5);

    const prevented = await syntheticBeforeUnload(page);
    assert.equal(prevented, true, 'beforeunload must be prevented while logged in & active');
    await page.waitForSelector('#unfinishedLeaveModal:not(.hidden)', { timeout: 5000 });
    assert.match(await page.locator('#unfinishedLeaveTitle').innerText(), /本局尚未结束/);
    assert.match(await page.locator('#unfinishedLeaveSummary').innerText(), /困难/);
    assert.match(await page.locator('#unfinishedLeaveSummary').innerText(), /技能模式/);
    assert.equal(await page.locator('#unfinishedSaveBtn').innerText(), '保存并离开');
    assert.equal(await page.locator('#unfinishedDiscardLeaveBtn').innerText(), '不保存并离开');
    assert.equal(await page.locator('#unfinishedContinueBtn').innerText(), '继续游戏');
    await page.screenshot({ path: path.join(shotDir, 'unfinished-01-leave-modal.png') });

    await page.click('#unfinishedSaveBtn');
    await page.waitForSelector('#unfinishedLeaveModal', { state: 'hidden', timeout: 8000 });
    const saved = await waitServerUnfinished(context, (u) => u && u.mode === 'skill' && u.difficulty === 'hard' && u.size === 'xl', 8000);
    const uid = await page.evaluate(() => window.NeonMines.cloud.user.id);
    assert.equal(saved.board, fixture.serialized.board);
    assert.deepEqual(saved.stats, fixture.serialized.stats);
    assert.equal(saved.flagMode, true);
    assert.equal(saved.zoom, 1.5);
    assert.equal(saved.skills.boom.usedCount, fixture.serialized.skills.boom.usedCount);
    assert.equal(saved.skills.boom.chargeClicks, 3);
    assert.equal(saved.skills.sweep.level, 1);
    assert.equal(saved.skills.sweep.charges, 1);
    assert.equal(saved.skills.guess.creditCount, 2);
    assert.ok(saved.skills.guess.counted.includes(fixture.guessKey));
    assert.equal(saved.skills.immortal.usedCount, 1);
    assert.equal(saved.skills.immortal.maxUses, 2);
    assert.equal(saved.skills.immortal.freeUse, 1);
    assert.equal(saved.skills.immortal.chargeClicks, 7);
    assert.equal(saved.skills.revive.charges, 2);
    assert.equal(saved.skills.revive.flagProgress, 13);
    assert.equal(saved.skills.revive.correctFlags, 2);
    assert.equal(saved.skills.skyeye.charge, 1);
    assert.equal(saved.skills.skyeye.progress, 3);
    assert.equal(saved.skills.skyeye.totalUses, 8);
    const localAfterSave = await page.evaluate((u) => ({
      pending: localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u),
      discard: localStorage.getItem('neon-minesweeper-unfinished-discard-v1:user:' + u),
      cloudUnfinished: !!window.NeonMines.cloud.unfinished
    }), uid);
    assert.equal(localAfterSave.pending, null, 'pending local copy cleared after successful cloud save');
    assert.equal(localAfterSave.discard, null);
    assert.equal(localAfterSave.cloudUnfinished, true);

    // 刷新页面：会话 cookie 仍在，登录态自动恢复并弹出恢复提示（不自动开局）
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitCloudReady(page);
    await page.waitForFunction(() => window.NeonMines.cloud.user && window.NeonMines.cloud.user.id, null, { timeout: 20000 });
    await page.waitForSelector('#unfinishedRestoreModal:not(.hidden)', { timeout: 15000 });
    const preRestore = await page.evaluate(() => ({
      status: window.NeonMines.state.status,
      title: document.querySelector('#unfinishedRestoreTitle').textContent,
      summary: document.querySelector('#unfinishedRestoreSummary').textContent,
      continueText: document.querySelector('#unfinishedRestoreBtn').textContent,
      discardText: document.querySelector('#unfinishedDiscardBtn').textContent,
      canSave: window.NeonMines.cloud.canSaveUnfinishedGame()
    }));
    assert.equal(preRestore.status, 'ready');
    assert.match(preRestore.title, /发现未完成对局/);
    assert.match(preRestore.summary, /困难/);
    assert.match(preRestore.summary, /技能模式/);
    assert.match(preRestore.summary, /28×28|28×28/);
    assert.match(preRestore.summary, /137/);
    assert.equal(preRestore.continueText, '继续上次对局');
    assert.equal(preRestore.discardText, '重新开始');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(shotDir, 'unfinished-02-restore-modal.png') });

    await page.click('#unfinishedRestoreBtn');
    await page.waitForSelector('#unfinishedRestoreModal', { state: 'hidden', timeout: 5000 });
    await page.waitForFunction(() => window.NeonMines.state.status === 'playing' && window.NeonMines.state.minesPlaced === true, null, { timeout: 8000 });
    const restored = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      const ser = nm.cloud.serializeUnfinishedGame();
      return {
        ser,
        rows: S.rows, cols: S.cols, totalMines: S.totalMines, totalCells: S.totalCells,
        domCells: document.querySelectorAll('#board .cell').length,
        timerRunning: !!S.timerId,
        clockStartPositive: S.clockStart > 0,
        revive: { charges: S.revive.charges, flagProgress: S.revive.flagProgress, correctFlags: S.revive.correctFlags, credited: Array.from(S.revive.credited).sort((a, b) => a - b) },
        reviveCardHidden: document.querySelector('#reviveCard').classList.contains('hidden'),
        hudNegative: document.querySelector('#mineCount').classList.contains('negative')
      };
    });
    assert.equal(restored.rows, 28); assert.equal(restored.cols, 28); assert.equal(restored.totalMines, 137); assert.equal(restored.totalCells, 784);
    assert.equal(restored.domCells, 784);
    assert.equal(restored.timerRunning, true);
    assert.equal(restored.clockStartPositive, true);
    assert.equal(restored.ser.mode, 'skill'); assert.equal(restored.ser.difficulty, 'hard'); assert.equal(restored.ser.size, 'xl');
    assert.equal(restored.ser.board, saved.board, 'board bytes must match after restore');
    assert.deepEqual(restored.ser.stats, saved.stats, 'stats must match after restore');
    assert.equal(restored.ser.flagMode, true);
    assert.equal(restored.ser.zoom, 1.5);
    assert.ok(restored.ser.elapsedSec >= saved.elapsedSec && restored.ser.elapsedSec <= saved.elapsedSec + 5, `elapsed restored=${restored.ser.elapsedSec} saved=${saved.elapsedSec}`);
    assert.deepEqual(restored.ser.skills, saved.skills, 'all skill states must round-trip exactly');
    assert.deepEqual(restored.revive, { charges: 2, flagProgress: 13, correctFlags: 2, credited: saved.skills.revive.credited.slice().sort((a, b) => a - b) });
    assert.equal(restored.reviveCardHidden, false, 'XL skill mode revive card visible after restore');
    assert.equal(restored.hudNegative, false);
    assert.ok(restored.ser.skills.guess.counted.includes(fixture.guessKey));

    // 计时器继续走
    const elapsedBefore = restored.ser.elapsedSec;
    await page.waitForTimeout(1300);
    const elapsedAfter = await page.evaluate(() => Math.floor((Date.now() - window.NeonMines.state.clockStart) / 1000));
    assert.ok(elapsedAfter >= elapsedBefore + 1, `timer should continue: ${elapsedBefore} -> ${elapsedAfter}`);

    // 恢复后保留云端单槽存档（不立即清空），后续自动保存/手动保存继续覆盖同一槽位
    const keptAfterRestore = await waitServerUnfinished(context, (u) => u && u.board === saved.board, 5000);
    assert.equal(keptAfterRestore.board, saved.board);
    const cloudAfterRestore = await page.evaluate((u) => ({ unfinished: !!window.NeonMines.cloud.unfinished, pending: localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u) }), uid);
    assert.equal(cloudAfterRestore.unfinished, true);
    assert.equal(cloudAfterRestore.pending, null);

    // 继续把本局安全格全部翻开并胜利结算，验证恢复的棋盘/技能可正常完成、战绩上传、剩余雷数为 0
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.flagMode = false;
      nm.syncAll();
      const safe = [];
      for (let i = 0; i < S.cells.length; i++) if (!S.cells[i].mine) safe.push(i);
      for (const i of safe) { if (S.status !== 'playing') break; if (!S.cells[i].revealed) nm.handleLeftClick(i); }
    });
    await page.waitForFunction(() => window.NeonMines.state.status === 'won', null, { timeout: 10000 });
    const settled = await page.evaluate(() => ({
      status: window.NeonMines.state.status,
      resultVisible: !document.querySelector('#resultModal').classList.contains('hidden'),
      mineCount: document.querySelector('#mineCount').textContent,
      mineNegative: document.querySelector('#mineCount').classList.contains('negative'),
      totals: window.NeonMines.cloud.totals,
      records: window.NeonMines.cloud.records.length,
      cloudUnfinished: window.NeonMines.cloud.unfinished
    }));
    assert.equal(settled.status, 'won');
    assert.equal(settled.resultVisible, true);
    assert.equal(settled.mineCount, '000', 'remaining mines HUD must be 000 after settlement');
    assert.equal(settled.mineNegative, false);
    assert.equal(settled.cloudUnfinished, null, 'settled round must clear in-memory unfinished save');
    await waitServerUnfinishedCleared(context, 8000);
    await page.waitForFunction(() => window.NeonMines.cloud.syncState === 'synced' && Number(window.NeonMines.cloud.totals.games) >= 1 && !window.NeonMines.cloud.syncing, null, { timeout: 20000 });
    const afterSync = await page.evaluate(() => ({ games: Number(window.NeonMines.cloud.totals.games), records: window.NeonMines.cloud.records.length, pending: JSON.parse(localStorage.getItem('neon-minesweeper-pending-v1:user:' + window.NeonMines.cloud.user.id) || '[]').length }));
    assert.ok(afterSync.games >= 1 && afterSync.records >= 1);
    assert.equal(afterSync.pending, 0);
    assertNoConsoleErrors(consoleErrors, '02');
  });

  await run('03 已结算不触发；进行中「不保存并离开」→ 云端与本地均清空，刷新不再提示', async () => {
    assert.equal(await syntheticBeforeUnload(page), false, 'won round must not trigger leave warning');
    await syntheticPageHide(page);
    await page.waitForTimeout(300);
    await waitServerUnfinishedCleared(context, 1500).catch(() => null);
    assert.equal(await waitServerUnfinished(context, (u) => u == null, 1500).catch(() => 'not-null'), null);

    await startNormalEasy(page);
    assert.equal(await syntheticBeforeUnload(page), true);
    await page.waitForSelector('#unfinishedLeaveModal:not(.hidden)', { timeout: 5000 });
    await page.click('#unfinishedDiscardLeaveBtn');
    await page.waitForSelector('#unfinishedLeaveModal', { state: 'hidden', timeout: 5000 });
    const uid = await page.evaluate(() => window.NeonMines.cloud.user.id);
    await page.waitForFunction((u) => localStorage.getItem('neon-minesweeper-unfinished-discard-v1:user:' + u) === null, uid, { timeout: 8000 });
    assert.equal(await page.evaluate((u) => localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u), uid), null);
    await waitServerUnfinishedCleared(context, 8000);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitCloudReady(page);
    await page.waitForFunction(() => window.NeonMines.cloud.user && window.NeonMines.cloud.user.id, null, { timeout: 20000 });
    await page.waitForTimeout(450);
    const afterReload = await page.evaluate(() => ({
      status: window.NeonMines.state.status,
      restoreHidden: document.querySelector('#unfinishedRestoreModal').classList.contains('hidden'),
      cloudUnfinished: window.NeonMines.cloud.unfinished
    }));
    assert.equal(afterReload.status, 'ready');
    assert.equal(afterReload.restoreHidden, true);
    assert.equal(afterReload.cloudUnfinished, null);
    assertNoConsoleErrors(consoleErrors, '03');
  });

  await run('04 pagehide 默认自动保存（直接关闭兜底）→ 全新浏览器上下文英文界面登录，选择「重新开始」清空云端存档并为新对局让出单槽', async () => {
    await startNormalEasy(page);
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.clockStart = Date.now() - 23000;
      nm.syncAll();
    });
    const expected = await page.evaluate(() => window.NeonMines.cloud.serializeUnfinishedGame());
    assert.equal(expected.elapsedSec >= 23 && expected.elapsedSec <= 26, true);
    await syntheticPageHide(page);
    const autoSaved = await waitServerUnfinished(context, (u) => u && u.mode === 'normal' && u.board === expected.board, 10000);
    assert.equal(autoSaved.board, expected.board);
    assert.ok(autoSaved.elapsedSec >= 23 && autoSaved.elapsedSec <= 28);

    // 新浏览器上下文（无 localStorage / 无 cookie）登录同一账号
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    await ctx2.setExtraHTTPHeaders({ 'x-e2e-ip': uniqueIp() });
    const p2 = await ctx2.newPage();
    const errs2 = [];
    p2.on('console', (m) => { if (m.type() === 'error') errs2.push(m.text()); });
    p2.on('pageerror', (e) => errs2.push('pageerror: ' + e.message));
    await installRoutes(p2);
    await p2.goto(ORIGIN + '/?intro=0', { waitUntil: 'domcontentloaded' });
    await waitCloudReady(p2);
    await p2.click('#langSelect');
    await p2.selectOption('#langSelect', 'en');
    await p2.waitForFunction(() => window.NeonMines.lang === 'en');
    await loginViaUI(p2, userMain, passMain);
    await p2.waitForSelector('#unfinishedRestoreModal:not(.hidden)', { timeout: 15000 });
    const en = await p2.evaluate(() => ({
      status: window.NeonMines.state.status,
      title: document.querySelector('#unfinishedRestoreTitle').textContent,
      summary: document.querySelector('#unfinishedRestoreSummary').textContent,
      cont: document.querySelector('#unfinishedRestoreBtn').textContent,
      discard: document.querySelector('#unfinishedDiscardBtn').textContent,
      note: document.querySelector('#unfinishedRestoreNote').textContent,
      localPending: Object.keys(localStorage).filter((k) => k.startsWith('neon-minesweeper-unfinished'))
    }));
    assert.equal(en.status, 'ready');
    assert.match(en.title, /Unfinished Game Found/);
    assert.match(en.summary, /Difficulty \/ Size/);
    assert.match(en.summary, /Normal Mode/);
    assert.match(en.summary, /Board 8×8/);
    assert.equal(en.cont, 'Continue Game');
    assert.equal(en.discard, 'Start New Game');
    assert.match(en.note, /Continuing restores the board/);
    assert.match(en.note, /clears the cloud save/);
    assert.deepEqual(en.localPending, [], 'fresh context should not have local pending keys');
    await p2.click('#unfinishedDiscardBtn');
    await p2.waitForSelector('#unfinishedRestoreModal', { state: 'hidden', timeout: 5000 });
    await waitServerUnfinishedCleared(ctx2, 8000);
    const afterDiscard = await p2.evaluate(() => ({ cloudUnfinished: window.NeonMines.cloud.unfinished, status: window.NeonMines.state.status }));
    assert.equal(afterDiscard.cloudUnfinished, null);
    assert.equal(afterDiscard.status, 'ready');

    // 选择重新开始后旧槽位已清空；新开一局并切到后台，立即写入新的单槽存档
    await startNormalEasy(p2);
    const newExpected = await p2.evaluate(() => window.NeonMines.cloud.serializeUnfinishedGame());
    await p2.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
    });
    const newSaved = await waitServerUnfinished(ctx2, (u) => u && u.mode === 'normal' && u.size === 's' && u.board === newExpected.board, 8000);
    assert.equal(newSaved.board, newExpected.board);
    assert.equal(newSaved.mode, 'normal');
    assert.equal(newSaved.difficulty, 'easy');
    // 清理：刷新弹出恢复提示，选择重新开始清空新槽位
    await p2.reload({ waitUntil: 'domcontentloaded' });
    await waitCloudReady(p2);
    await p2.waitForFunction(() => window.NeonMines.cloud.user && window.NeonMines.cloud.user.id, null, { timeout: 20000 });
    await p2.waitForSelector('#unfinishedRestoreModal:not(.hidden)', { timeout: 15000 });
    await p2.click('#unfinishedDiscardBtn');
    await p2.waitForSelector('#unfinishedRestoreModal', { state: 'hidden', timeout: 5000 });
    await waitServerUnfinishedCleared(ctx2, 8000);
    await p2.waitForFunction(() => localStorage.getItem('neon-minesweeper-unfinished-discard-v1:user:' + window.NeonMines.cloud.user.id) === null, null, { timeout: 8000 });
    assertNoConsoleErrors(errs2, 'cross-browser EN');
    await ctx2.close();
    assertNoConsoleErrors(consoleErrors, '04');
  });

  await run('05 离线保存兜底：云端失败写本地待上传 → 恢复联网刷新自动补传并恢复', async () => {
    // 直接新开一局：startNewGame 会清空上一局遗留的云端单槽
    await startNormalEasy(page);
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.clockStart = Date.now() - 45000;
      nm.syncAll();
    });
    const expected = await page.evaluate(() => window.NeonMines.cloud.serializeUnfinishedGame());
    const uid = await page.evaluate(() => window.NeonMines.cloud.user.id);
    await waitServerUnfinishedCleared(context, 6000);

    await context.setOffline(true);
    assert.equal(await syntheticBeforeUnload(page), true);
    await page.waitForSelector('#unfinishedLeaveModal:not(.hidden)', { timeout: 5000 });
    await page.click('#unfinishedSaveBtn');
    await page.waitForSelector('#unfinishedLeaveModal', { state: 'hidden', timeout: 8000 });
    await page.waitForFunction((u) => !!localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u), uid, { timeout: 8000 });
    const offlineState = await page.evaluate((u) => ({
      local: JSON.parse(localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u)),
      cloudUnfinished: !!window.NeonMines.cloud.unfinished,
      status: window.NeonMines.state.status
    }), uid);
    assert.equal(offlineState.local.board, expected.board);
    assert.equal(offlineState.status, 'playing');
    assert.equal(offlineState.cloudUnfinished, true);
    // 云端此时不应有这局
    assert.equal(await waitServerUnfinished(context, (u) => u == null, 2000).catch(() => 'server-has-draft'), null);

    await context.setOffline(false);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitCloudReady(page);
    await page.waitForFunction(() => window.NeonMines.cloud.user && window.NeonMines.cloud.user.id, null, { timeout: 20000 });
    await page.waitForSelector('#unfinishedRestoreModal:not(.hidden)', { timeout: 15000 });
    const summaryText = await page.locator('#unfinishedRestoreSummary').innerText();
    assert.match(summaryText, /已翻开/);
    await page.click('#unfinishedRestoreBtn');
    await page.waitForSelector('#unfinishedRestoreModal', { state: 'hidden', timeout: 5000 });
    await page.waitForFunction(() => window.NeonMines.state.status === 'playing', null, { timeout: 8000 });
    const restored = await page.evaluate(() => window.NeonMines.cloud.serializeUnfinishedGame());
    assert.equal(restored.board, expected.board);
    assert.equal(restored.mode, 'normal');
    assert.ok(restored.elapsedSec >= expected.elapsedSec && restored.elapsedSec <= expected.elapsedSec + 8, `${expected.elapsedSec} -> ${restored.elapsedSec}`);
    await page.waitForFunction((u) => localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u) === null, uid, { timeout: 8000 });
    // 恢复后仍保留云端单槽存档，直到重新开始或结算
    const keptAfterOfflineRestore = await waitServerUnfinished(context, (u) => u && u.board === expected.board, 5000);
    assert.equal(keptAfterOfflineRestore.board, expected.board);
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('cleanup');
    });
    await waitServerUnfinishedCleared(context, 8000);
    assertNoConsoleErrors(consoleErrors, '05');
  });

  await run('06 「继续游戏」保留对局且再次关闭仍提醒；移动端 390×844 保存选择弹窗不超出视口', async () => {
    await startNormalEasy(page);
    const t1 = await page.evaluate(() => Math.floor((Date.now() - window.NeonMines.state.clockStart) / 1000));
    assert.equal(await syntheticBeforeUnload(page), true);
    await page.waitForSelector('#unfinishedLeaveModal:not(.hidden)', { timeout: 5000 });
    await page.click('#unfinishedContinueBtn');
    await page.waitForSelector('#unfinishedLeaveModal', { state: 'hidden', timeout: 5000 });
    const continued = await page.evaluate(() => ({ status: window.NeonMines.state.status, modalHidden: document.querySelector('#unfinishedLeaveModal').classList.contains('hidden') }));
    assert.equal(continued.status, 'playing');
    assert.equal(continued.modalHidden, true);
    assert.equal(await syntheticBeforeUnload(page), true, 'continuing must keep warning on next close attempt');
    await page.waitForSelector('#unfinishedLeaveModal:not(.hidden)', { timeout: 5000 });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(120);
    const box = await page.locator('#unfinishedLeaveModal .unfinished-modal').boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390.5, 'leave modal should fit mobile viewport: ' + JSON.stringify(box));
    assert.ok(box && box.y >= 0 && box.y + box.height <= 844.5, 'leave modal height should fit mobile viewport: ' + JSON.stringify(box));
    await page.screenshot({ path: path.join(shotDir, 'unfinished-03-mobile-leave-modal.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(80);

    // 清理：选择不保存，随后重置为 ready 状态
    await page.click('#unfinishedDiscardLeaveBtn');
    await page.waitForSelector('#unfinishedLeaveModal', { state: 'hidden', timeout: 5000 });
    const uid = await page.evaluate(() => window.NeonMines.cloud.user.id);
    await page.waitForFunction((u) => localStorage.getItem('neon-minesweeper-unfinished-discard-v1:user:' + u) === null, uid, { timeout: 8000 });
    await waitServerUnfinishedCleared(context, 8000);
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('cleanup');
    });
    await waitServerUnfinishedCleared(context, 6000);
    await page.waitForFunction((u) => localStorage.getItem('neon-minesweeper-unfinished-discard-v1:user:' + u) === null, uid, { timeout: 8000 }).catch(() => {});
    assert.equal(await syntheticBeforeUnload(page), false, 'ready after cleanup must not warn');
    assertNoConsoleErrors(consoleErrors, '06');
  });

  await run('07 对局中每 10 秒自动保存、切后台立即保存且不弹窗；手动保存覆盖同一单槽', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await startNormalEasy(page);
    const firstExpected = await page.evaluate(() => window.NeonMines.cloud.serializeUnfinishedGame());
    // 等待定时自动保存（最多 12.5 秒）
    const firstSaved = await waitServerUnfinished(context, (u) => u && u.mode === 'normal' && u.size === 's' && u.board === firstExpected.board, 13000);
    assert.equal(firstSaved.board, firstExpected.board);
    const uiAfterAuto = await page.evaluate(() => ({
      status: window.NeonMines.state.status,
      timerRunning: !!window.NeonMines.state.timerId,
      leaveHidden: document.querySelector('#unfinishedLeaveModal').classList.contains('hidden'),
      restoreHidden: document.querySelector('#unfinishedRestoreModal').classList.contains('hidden'),
      cloudUnfinished: !!window.NeonMines.cloud.unfinished
    }));
    assert.equal(uiAfterAuto.status, 'playing', 'auto-save must not interrupt the round');
    assert.equal(uiAfterAuto.timerRunning, true, 'timer continues during auto-save');
    assert.equal(uiAfterAuto.leaveHidden, true, 'auto-save must not open leave modal');
    assert.equal(uiAfterAuto.restoreHidden, true, 'auto-save must not open restore modal');
    assert.equal(uiAfterAuto.cloudUnfinished, true);

    // 自动保存后关闭确认仍保留，用户仍能选择保存 / 不保存
    assert.equal(await syntheticBeforeUnload(page), true, 'auto-save must not suppress close-save choice');
    await page.waitForSelector('#unfinishedLeaveModal:not(.hidden)', { timeout: 5000 });
    await page.click('#unfinishedContinueBtn');
    await page.waitForSelector('#unfinishedLeaveModal', { state: 'hidden', timeout: 5000 });

    // 第二次定时自动保存：覆盖同一个云端单槽（用时更新）
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.clockStart = Date.now() - 23000;
      nm.syncAll();
    });
    const secondSaved = await waitServerUnfinished(context, (u) => u && u.mode === 'normal' && u.board === firstExpected.board && u.elapsedSec >= 23 && u.elapsedSec <= 42, 13000);
    assert.ok(secondSaved.elapsedSec >= 23, 'second 10s auto-save should overwrite elapsed: ' + secondSaved.elapsedSec);
    assert.equal(await page.locator('#unfinishedLeaveModal').evaluate((n) => n.classList.contains('hidden')), true);
    assert.equal(await page.locator('#unfinishedRestoreModal').evaluate((n) => n.classList.contains('hidden')), true);

    // 切到后台 visibilitychange 立即保存最新进度
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.clockStart = Date.now() - 47000;
      nm.syncAll();
    });
    const hiddenAt = Date.now();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
    });
    const hiddenSaved = await waitServerUnfinished(context, (u) => u && u.mode === 'normal' && u.board === firstExpected.board && u.elapsedSec >= 47 && u.elapsedSec <= 65, 5000);
    assert.ok(hiddenSaved.elapsedSec >= 47, 'visibilitychange hidden should save immediately: ' + hiddenSaved.elapsedSec);
    assert.ok(Date.now() - hiddenAt < 5000);
    assert.equal(await page.evaluate(() => window.NeonMines.state.status), 'playing');
    assert.equal(await page.locator('#unfinishedLeaveModal').evaluate((n) => n.classList.contains('hidden')), true);
    assert.equal(await page.locator('#unfinishedRestoreModal').evaluate((n) => n.classList.contains('hidden')), true);

    // 手动保存覆盖自动保存的同一槽位
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.clockStart = Date.now() - 61000;
      nm.syncAll();
    });
    const manualExpected = await page.evaluate(() => window.NeonMines.cloud.serializeUnfinishedGame());
    assert.equal(await syntheticBeforeUnload(page), true);
    await page.waitForSelector('#unfinishedLeaveModal:not(.hidden)', { timeout: 5000 });
    await page.click('#unfinishedSaveBtn');
    await page.waitForSelector('#unfinishedLeaveModal', { state: 'hidden', timeout: 8000 });
    const manualSaved = await waitServerUnfinished(context, (u) => u && u.board === manualExpected.board && u.elapsedSec >= 61, 8000);
    assert.equal(manualSaved.board, manualExpected.board);
    assert.ok(manualSaved.elapsedSec >= 61);
    const serverState = await apiStateWithCookie(await sessionCookie(context));
    assert.equal(Array.isArray(serverState.data.unfinished), false, 'server must expose exactly one unfinished slot');
    assert.equal(serverState.data.unfinished.board, manualExpected.board);

    // 清理：对局有新动作后「不保存并离开」清空单槽，重新开始后不残留
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      const idx = S.cells.findIndex((c) => !c.revealed && !c.mine);
      if (idx >= 0) nm.handleLeftClick(idx);
    });
    await page.waitForFunction(() => window.NeonMines.state.status === 'playing', null, { timeout: 5000 });
    assert.equal(await syntheticBeforeUnload(page), true);
    await page.waitForSelector('#unfinishedLeaveModal:not(.hidden)', { timeout: 5000 });
    await page.click('#unfinishedDiscardLeaveBtn');
    await page.waitForSelector('#unfinishedLeaveModal', { state: 'hidden', timeout: 5000 });
    const uid = await page.evaluate(() => window.NeonMines.cloud.user.id);
    await page.waitForFunction((u) => localStorage.getItem('neon-minesweeper-unfinished-discard-v1:user:' + u) === null, uid, { timeout: 8000 });
    await waitServerUnfinishedCleared(context, 8000);
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('cleanup');
    });
    await waitServerUnfinishedCleared(context, 6000);
    assertNoConsoleErrors(consoleErrors, '07');
  });

  await run('08 国际版「上传对局」按钮：手动上传/覆盖同一单槽/未开局与已结算保护/离线本地兜底', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const uid = await page.evaluate(() => window.NeonMines.cloud.user.id);
    const btnState = await page.evaluate(() => {
      const b = document.getElementById('unfinishedUploadBtn');
      const l = document.getElementById('localSavesBtn');
      return {
        visible: !!b && !b.classList.contains('hidden') && getComputedStyle(b).display !== 'none',
        text: b ? b.textContent : '',
        title: b ? b.title : '',
        disabled: b ? b.disabled : true,
        localHidden: !!l && l.classList.contains('hidden')
      };
    });
    assert.equal(btnState.visible, true, 'manual upload button must be visible in the Cloudflare edition');
    assert.match(btnState.text, /上传对局/);
    assert.match(btnState.title, /未完成对局/);
    assert.equal(btnState.disabled, false);
    assert.equal(btnState.localHidden, true, 'domestic local saves button must stay hidden in the Cloudflare edition');

    // 未开局点击：提示且不上传
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('upload-ready');
    });
    await page.waitForFunction(() => window.NeonMines.state.status === 'ready', null, { timeout: 5000 });
    await waitServerUnfinishedCleared(context, 6000);
    await page.evaluate(() => { const w = document.getElementById('toastWrap'); if (w) w.innerHTML = ''; });
    await page.click('#unfinishedUploadBtn');
    await page.waitForFunction(() => document.getElementById('toastWrap').innerText.includes('尚未开局'), null, { timeout: 4000 });
    assert.equal(await waitServerUnfinished(context, (u) => u == null, 1300).catch(() => 'not-null'), null, 'ready round must not upload');

    // 进行中点击上传：保存到云端，保留进行中状态与计时器
    await startNormalEasy(page);
    const expected1 = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.clockStart = Date.now() - 70000;
      nm.syncAll();
      return nm.cloud.serializeUnfinishedGame();
    });
    await page.evaluate(() => { const w = document.getElementById('toastWrap'); if (w) w.innerHTML = ''; });
    await page.click('#unfinishedUploadBtn');
    const saved1 = await waitServerUnfinished(context, (u) => u && u.mode === 'normal' && u.size === 's' && u.board === expected1.board && u.elapsedSec >= 70, 8000);
    assert.equal(saved1.board, expected1.board);
    await page.waitForFunction(() => document.getElementById('toastWrap').innerText.includes('已上传到云端'), null, { timeout: 5000 });
    const after1 = await page.evaluate((u) => ({
      text: document.getElementById('unfinishedUploadBtn').textContent,
      disabled: document.getElementById('unfinishedUploadBtn').disabled,
      status: window.NeonMines.state.status,
      timerRunning: !!window.NeonMines.state.timerId,
      cloudUnfinished: !!window.NeonMines.cloud.unfinished,
      pending: localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u),
      leaveHidden: document.querySelector('#unfinishedLeaveModal').classList.contains('hidden'),
      restoreHidden: document.querySelector('#unfinishedRestoreModal').classList.contains('hidden')
    }), uid);
    assert.equal(after1.text, '☁️ 上传对局');
    assert.equal(after1.disabled, false);
    assert.equal(after1.status, 'playing');
    assert.equal(after1.timerRunning, true, 'manual upload must not interrupt the round timer');
    assert.equal(after1.cloudUnfinished, true);
    assert.equal(after1.pending, null);
    assert.equal(after1.leaveHidden, true);
    assert.equal(after1.restoreHidden, true);
    assert.equal(await syntheticBeforeUnload(page), false, 'manual upload should mark the current state as saved');
    await syntheticPageHide(page);
    await page.waitForTimeout(300);

    // 局面变化后再次手动上传：覆盖同一云端单槽
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.clockStart = Date.now() - 95000;
      S.flagMode = true;
      nm.syncAll();
    });
    assert.equal(await syntheticBeforeUnload(page), true, 'changed round state should require save choice again');
    await page.waitForSelector('#unfinishedLeaveModal:not(.hidden)', { timeout: 5000 });
    await page.click('#unfinishedContinueBtn');
    await page.waitForSelector('#unfinishedLeaveModal', { state: 'hidden', timeout: 5000 });
    const expected2 = await page.evaluate(() => window.NeonMines.cloud.serializeUnfinishedGame());
    await page.evaluate(() => { const w = document.getElementById('toastWrap'); if (w) w.innerHTML = ''; });
    await page.click('#unfinishedUploadBtn');
    const saved2 = await waitServerUnfinished(context, (u) => u && u.board === expected2.board && u.flagMode === true && u.elapsedSec >= 95, 8000);
    assert.equal(saved2.board, expected2.board);
    assert.equal(saved2.flagMode, true);
    await page.waitForFunction(() => document.getElementById('toastWrap').innerText.includes('已上传到云端'), null, { timeout: 5000 });
    const serverState = await apiStateWithCookie(await sessionCookie(context));
    assert.equal(Array.isArray(serverState.data.unfinished), false, 'server must expose exactly one unfinished slot');
    assert.equal(serverState.data.unfinished.board, expected2.board);
    assert.equal(serverState.data.unfinished.flagMode, true);
    assert.equal(await syntheticBeforeUnload(page), false, 'second manual upload should mark the updated state as saved');

    // 踩雷结算后：云端单槽清空，按钮提示已结算且不再上传
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.flagMode = false;
      nm.syncAll();
      const mine = S.cells.findIndex((c) => c.mine && !c.revealed && !c.flagged);
      if (mine < 0) throw new Error('no unrevealed mine for upload-end test');
      nm.handleLeftClick(mine);
    });
    await page.waitForFunction(() => window.NeonMines.state.status === 'lost', null, { timeout: 5000 });
    await waitServerUnfinishedCleared(context, 8000);
    await page.click('#resultInspect');
    await page.waitForSelector('#resultModal', { state: 'hidden', timeout: 5000 });
    await page.evaluate(() => { const w = document.getElementById('toastWrap'); if (w) w.innerHTML = ''; });
    await page.click('#unfinishedUploadBtn');
    await page.waitForFunction(() => document.getElementById('toastWrap').innerText.includes('已结算'), null, { timeout: 4000 });
    assert.equal(await waitServerUnfinished(context, (u) => u == null, 1300).catch(() => 'not-null'), null, 'ended round must not upload');

    // 离线手动上传：写入本机待补传草稿并提示，联网后清理
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('upload-cleanup');
    });
    await waitServerUnfinishedCleared(context, 8000);
    await startNormalEasy(page);
    const offlineExpected = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.clockStart = Date.now() - 120000;
      nm.syncAll();
      return nm.cloud.serializeUnfinishedGame();
    });
    await waitServerUnfinishedCleared(context, 6000);
    await context.setOffline(true);
    await page.evaluate(() => { const w = document.getElementById('toastWrap'); if (w) w.innerHTML = ''; });
    await page.click('#unfinishedUploadBtn');
    await page.waitForFunction((u) => !!localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u), uid, { timeout: 6000 });
    await page.waitForFunction(() => document.getElementById('toastWrap').innerText.includes('本机'), null, { timeout: 5000 });
    const offlineState = await page.evaluate((u) => {
      const local = JSON.parse(localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u));
      const b = document.getElementById('unfinishedUploadBtn');
      return {
        board: local.board,
        status: window.NeonMines.state.status,
        cloudUnfinished: !!window.NeonMines.cloud.unfinished,
        disabled: b.disabled,
        text: b.textContent
      };
    }, uid);
    assert.equal(offlineState.board, offlineExpected.board);
    assert.equal(offlineState.status, 'playing');
    assert.equal(offlineState.cloudUnfinished, true);
    assert.equal(offlineState.disabled, false);
    assert.equal(offlineState.text, '☁️ 上传对局');
    assert.equal(await waitServerUnfinished(context, (u) => u == null, 1500).catch(() => 'server-has-draft'), null);
    await context.setOffline(false);
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('upload-offline-cleanup');
    });
    await waitServerUnfinishedCleared(context, 8000);
    await page.waitForFunction((u) => localStorage.getItem('neon-minesweeper-unfinished-v1:user:' + u) === null, uid, { timeout: 8000 });
    assertNoConsoleErrors(consoleErrors, '08');
  });

  await context.close();
  await browser.close();
  browser = null;
  staticServer.close();
  const summary = { ok: true, ranAt: new Date().toISOString(), browser: browserPath, siteOrigin: ORIGIN, tests: results };
  fs.writeFileSync(path.join(root, 'tests/cloudflare/unfinished-e2e-report.json'), JSON.stringify(summary, null, 2));
  console.log(`\nUNFINISHED E2E ALL PASS (${results.length} tests). Report: tests/cloudflare/unfinished-e2e-report.json`);
}

try { await main(); }
catch (err) {
  console.error('\nUNFINISHED E2E FAILED:', err && err.stack || err);
  try {
    const context = browser && browser.contexts()[0];
    const pages = context && context.pages();
    if (pages && pages[0]) {
      fs.mkdirSync(shotDir, { recursive: true });
      await pages[0].screenshot({ path: path.join(shotDir, 'unfinished-e2e-failure.png') });
      console.error('Page text snapshot:', (await pages[0].locator('body').innerText()).slice(0, 1400));
    }
  } catch (e) {}
  fs.writeFileSync(path.join(root, 'tests/cloudflare/unfinished-e2e-report.json'), JSON.stringify({ ok: false, ranAt: new Date().toISOString(), error: String(err && err.stack || err), tests: results }, null, 2));
  if (browser) await browser.close().catch(() => {});
  staticServer.close();
  process.exit(1);
}