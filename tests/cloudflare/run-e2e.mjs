// 本地端到端浏览器验收（Edge/Chrome headless + playwright-core）
// 前置：本地 Worker 运行于 127.0.0.1:8787（wrangler dev --local），mock Turnstile 运行于 8799；
//       本脚本自行在 127.0.0.1:8788 启动静态站点 + /api 反向代理，并拦截 Turnstile 脚本为可控假组件。
// 运行：node tests/cloudflare/run-e2e.mjs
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
// 每次运行使用独立测试 IP，避免本地 D1 中历史注册限流桶干扰（生产环境由 Cloudflare 注入真实 cf-connecting-ip）
const E2E_IP = process.env.NEON_E2E_IP || ('10.250.' + (1 + Math.floor(Math.random() * 200)) + '.' + (1 + Math.floor(Math.random() * 200)));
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
  const url = new URL(req.url, `http://127.0.0.1:${SITE_PORT}`);
  if (url.pathname.startsWith('/api/')) {
    const headers = { ...req.headers, host: `127.0.0.1:${API_PORT}`, 'cf-connecting-ip': String(req.headers['x-e2e-ip'] || E2E_IP) };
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
    const html = fs.readFileSync(distIndex);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(html);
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
function assertNoConsoleErrors(consoleErrors, label) {
  // 负向测试会故意触发 401/403/429 等 HTTP 响应，浏览器会打印一条 "Failed to load resource"；其余错误必须为零。
  const meaningful = consoleErrors.filter((e) => {
    if (/^Failed to load resource: net::ERR_INTERNET_DISCONNECTED\b/.test(e)) return false; // 离线补传测试故意断网
    return !/^Failed to load resource: the server responded with a status of (400|401|403|409|413|429|503)\b/.test(e);
  });
  assert.deepEqual(meaningful, [], `${label}: unexpected console/page errors: ${meaningful.join(' | ')}`);
}

async function main() {
  await new Promise((resolve, reject) => { staticServer.once('error', reject); staticServer.listen(SITE_PORT, '127.0.0.1', resolve); });
  server = true;
  const browserPath = findBrowser();
  browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });

  const stamp = Date.now().toString(36);
  const userA = 'e2e_a_' + stamp.slice(-6);
  const userB = 'e2e_b_' + stamp.slice(-6);
  const passA = 'NeonPass!2026A';
  let passB = 'NeonPass!2026B';
  const tokenPass = (n) => `pass-e2e-${stamp}-${n}-${Math.random().toString(36).slice(2, 8)}`;

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const consoleErrors = [];
  const reqLog = { turnstile: 0, wechat: 0, demo: 0, api: [] };
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js**', async (route) => {
    reqLog.turnstile++;
    await route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: FAKE_TURNSTILE });
  });
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('/api/auth/wechat') || u.includes('/api/auth/demo')) reqLog.wechat++;
    if (u.includes('/api/')) { try { reqLog.api.push(new URL(u).pathname); } catch (err) {} }
  });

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

  const waitCloudReady = () => page.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true, null, { timeout: 15000 });
  const waitSynced = () => page.waitForFunction(() => window.NeonMines.cloud.syncState === 'synced' && !window.NeonMines.cloud.syncing, null, { timeout: 20000 });
  const openModal = async () => { await page.click('#accountBtn'); await page.waitForSelector('#accountModal:not(.hidden)'); };

  await run('01 初始加载：无微信入口、未提前加载 Turnstile、基础游戏 UI 可用', async () => {
    await page.goto(`http://127.0.0.1:${SITE_PORT}/?intro=0`, { waitUntil: 'domcontentloaded' });
    await waitCloudReady();
    assert.equal(await page.locator('#accountName').innerText(), '登录 / 注册');
    assert.equal(await page.locator('#accountSub').innerText(), '云端同步战绩');
    assert.equal(await page.locator('#wechatQrShell').count(), 0);
    assert.equal(await page.locator('#demoLoginBtn').count(), 0);
    assert.equal(reqLog.turnstile, 0, 'Turnstile script must not load before register tab');
    assert.equal(reqLog.wechat, 0);
    assert.equal(await page.locator('#board .cell').count() > 0, true, 'board should render');
    assert.equal(await page.locator('#localSavesBtn').evaluate((n) => n.classList.contains('hidden') && getComputedStyle(n).display === 'none'), true, 'local saves button must stay hidden in the Cloudflare edition');
    assert.equal(await page.locator('#unfinishedUploadBtn').evaluate((n) => n.classList.contains('hidden') && getComputedStyle(n).display === 'none'), true, 'guest upload button stays hidden until sign-in');
    assert.equal(await page.evaluate(() => localStorage.getItem('neon-minesweeper-local-saves-v1')), null, 'cloud edition must not create domestic local saves');
    const state = await page.evaluate(() => ({ available: window.NeonMines.cloud.available, user: window.NeonMines.cloud.user, config: window.NeonMines.cloud.config }));
    assert.equal(state.available, true);
    assert.equal(state.user, null);
    assert.equal(state.config.provider, 'cloudflare-workers-d1');
    assert.equal(state.config.storage, 'd1');
    assert.equal(state.config.turnstileSiteKey, '1x00000000000000000000AA');
    assert.equal(state.config.wechatConfigured, false);
    assert.equal(state.config.demoLogin, false);
    assertNoConsoleErrors(consoleErrors, 'initial load');
  });

  await run('02 游客模式：本地战绩写入历史，打开账号弹窗不加载 Turnstile', async () => {
    await page.evaluate(() => {
      const nm = window.NeonMines; const S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('e2e');
      S.elapsed = 12;
      Object.assign(S.stats, { boomUsed: 0, boomMines: 0, sweepUsed: 0, sweepMines: 0, guessUsed: 0, guessMines: 0, immortalUsed: 0, immortalSaves: 0, reviveUsed: 0, reviveSaves: 0 });
      nm.recordFinishedGame('won');
      localStorage.setItem('neon-minesweeper-best-v1:normal:easy:s', '12');
    });
    const hist = await page.evaluate(() => JSON.parse(localStorage.getItem('neon-minesweeper-history-v1') || '[]'));
    assert.equal(hist.length, 1);
    assert.equal(hist[0].result, 'won');
    assert.equal(hist[0].elapsedSec, 12);
    assert.equal(hist[0].mode, 'normal');
    await openModal();
    assert.equal(await page.locator('#authTabLogin').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#loginForm').isVisible(), true);
    assert.equal(await page.locator('#registerForm').isVisible(), false);
    assert.equal(reqLog.turnstile, 0, 'Turnstile script still must not load on login tab');
    assert.equal(await page.locator('#registerClosedNote').isVisible(), false);
    await page.screenshot({ path: path.join(shotDir, 'e2e-01-login-modal.png') });
    assertNoConsoleErrors(consoleErrors, 'guest mode');
  });

  await run('03 切换到注册：动态加载 Turnstile、表单校验、Turnstile 失败后重试注册并合并游客战绩', async () => {
    await page.click('#authTabRegister');
    await page.waitForSelector('#registerForm:not(.hidden)');
    await page.waitForSelector('.fake-ts-btn', { timeout: 10000 });
    assert.equal(reqLog.turnstile, 1, 'Turnstile script loads once when entering register');
    // 表单校验
    await page.fill('#registerUsername', 'ab');
    await page.fill('#registerPassword', 'short');
    await page.fill('#registerPassword2', 'short');
    await page.click('#registerSubmit');
    assert.match(await page.locator('#registerError').innerText(), /用户名需为 3–24 位/);
    await page.fill('#registerUsername', userA);
    await page.fill('#registerPassword', passA);
    await page.fill('#registerPassword2', passA + 'x');
    await page.click('#registerSubmit');
    assert.match(await page.locator('#registerError').innerText(), /两次输入的密码不一致/);
    await page.fill('#registerPassword2', passA);
    await page.click('#registerSubmit');
    await page.waitForFunction(() => document.querySelector('#registerError').textContent.includes('请先完成人机验证'), null, { timeout: 5000 });
    // Turnstile 失败令牌
    await page.evaluate(() => { window.__neonTestTsToken = `fail-e2e-${Date.now()}`; });
    await page.click('.fake-ts-btn');
    await page.waitForFunction(() => window.NeonMines.cloud.turnstileToken.length > 0);
    await page.screenshot({ path: path.join(shotDir, 'e2e-02-register-modal-verified.png') });
    await page.click('#registerSubmit');
    await page.waitForFunction(() => document.querySelector('#registerError').textContent.includes('人机验证未通过'), null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => window.NeonMines.cloud.user), null);
    // 失败后 Turnstile reset 自动重新出 token；换 pass-* 令牌重试
    await page.waitForFunction(() => window.NeonMines.cloud.turnstileToken.length > 0, null, { timeout: 5000 });
    await page.evaluate((t) => { window.__neonTestTsToken = t; }, tokenPass(1));
    await page.click('.fake-ts-btn');
    await page.waitForFunction(() => window.NeonMines.cloud.turnstileToken.startsWith('pass-'), null, { timeout: 5000 });
    await page.click('#registerSubmit');
    await page.waitForFunction(() => window.NeonMines.cloud.user && window.NeonMines.cloud.user.username !== undefined, null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('#accountModal').classList.contains('hidden'), null, { timeout: 15000 });
    await waitSynced();
    const st = await page.evaluate(() => ({
      user: window.NeonMines.cloud.user, bests: window.NeonMines.cloud.bests, totals: window.NeonMines.cloud.totals,
      records: window.NeonMines.cloud.records, guest: localStorage.getItem('neon-minesweeper-history-v1'),
      pending: localStorage.getItem('neon-minesweeper-pending-v1:user:' + window.NeonMines.cloud.user.id)
    }));
    assert.equal(st.user.username, userA);
    assert.equal(st.bests['normal:easy:s'], 12);
    assert.equal(Number(st.totals.games), 1);
    assert.equal(Number(st.totals.wins), 1);
    assert.equal(st.records.length, 1);
    assert.equal(st.records[0].elapsedSec, 12);
    assert.deepEqual(JSON.parse(st.guest || '[]'), [], 'guest history should clear after merge');
    assert.deepEqual(JSON.parse(st.pending || '[]'), [], 'pending queue should clear after merge');
    assert.equal(await page.locator('#accountName').innerText(), userA);
    assert.equal(await page.locator('#accountSub').innerText(), '已同步');
    assertNoConsoleErrors(consoleErrors, 'register + merge');
  });

  await run('04 登录态结算：自动 hydrate + 上传，最佳成绩取更小值，弹窗展示云端统计', async () => {
    await page.evaluate(() => {
      const nm = window.NeonMines; const S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('e2e');
      S.elapsed = 8;
      nm.recordFinishedGame('won');
    });
    await page.waitForFunction(() => window.NeonMines.cloud.bests['normal:easy:s'] === 8 && window.NeonMines.cloud.syncState === 'synced', null, { timeout: 20000 });
    const st = await page.evaluate(() => ({ totals: window.NeonMines.cloud.totals, records: window.NeonMines.cloud.records, bests: window.NeonMines.cloud.bests }));
    assert.equal(Number(st.totals.games), 2);
    assert.equal(Number(st.totals.wins), 2);
    assert.equal(st.records.length, 2);
    // 同一客户端记录重复上传不会重复计数
    await page.evaluate(() => {
      const nm = window.NeonMines; const S = nm.state;
      const dup = window.NeonMines.cloud.records[0];
      const q = JSON.parse(localStorage.getItem('neon-minesweeper-pending-v1:user:' + nm.cloud.user.id) || '[]');
      q.push(dup); localStorage.setItem('neon-minesweeper-pending-v1:user:' + nm.cloud.user.id, JSON.stringify(q));
    });
    await page.evaluate(() => window.NeonMines.cloudManualSync());
    await waitSynced();
    const after = await page.evaluate(() => window.NeonMines.cloud.totals);
    assert.equal(Number(after.games), 2, 'duplicate upload must be idempotent');
    await openModal();
    assert.equal(await page.locator('#authLoggedIn').isVisible(), true);
    assert.match(await page.locator('#profileName').innerText(), new RegExp(userA));
    assert.match(await page.locator('#cloudStats').innerText(), /2/);
    await page.screenshot({ path: path.join(shotDir, 'e2e-03-account-logged-in.png') });
    await page.click('#viewRecordsBtn');
    await page.waitForSelector('#recordsModal:not(.hidden)');
    const recText = await page.locator('#recordsModal').innerText();
    assert.match(recText, /我的云端战绩/);
    assert.match(recText, /00:08|8/);
    assert.doesNotMatch(recText, /微信|WeChat/);
    assert.equal(await page.locator('#recordsList .record-item').count(), 2);
    await page.screenshot({ path: path.join(shotDir, 'e2e-04-records-modal.png') });
    await page.click('#recordsClose');
    assertNoConsoleErrors(consoleErrors, 'logged-in settle');
  });

  await run('05 退出登录与登录失败提示，再以正确密码登录恢复云端数据', async () => {
    await openModal();
    await page.click('#logoutBtn');
    await page.waitForFunction(() => window.NeonMines.cloud.user === null, null, { timeout: 10000 });
    assert.equal(await page.locator('#accountName').innerText(), '登录 / 注册');
    const backup = await page.evaluate(() => JSON.parse(localStorage.getItem('neon-minesweeper-guest-best-backup-v1') || '{}'));
    assert.equal(backup['normal:easy:s'], 12, 'guest best backup restored after logout');
    assert.equal(await page.evaluate(() => localStorage.getItem('neon-minesweeper-best-v1:normal:easy:s')), '12');
    // 重新打开 → 默认登录 tab
    await page.click('#accountClose');
    await openModal();
    await page.fill('#loginUsername', userA);
    await page.fill('#loginPassword', 'WrongPass!999');
    await page.click('#loginSubmit');
    await page.waitForFunction(() => document.querySelector('#loginError').textContent.includes('用户名或密码错误'), null, { timeout: 15000 });
    assert.equal(await page.locator('#loginError').isVisible(), true);
    await page.fill('#loginPassword', passA);
    await page.click('#loginSubmit');
    await page.waitForFunction(() => window.NeonMines.cloud.user && window.NeonMines.cloud.user.username !== undefined, null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('#accountModal').classList.contains('hidden'), null, { timeout: 15000 });
    await waitSynced();
    const st = await page.evaluate(() => ({ best: window.NeonMines.cloud.bests['normal:easy:s'], totals: window.NeonMines.cloud.totals, lsBest: localStorage.getItem('neon-minesweeper-best-v1:normal:easy:s') }));
    assert.equal(st.best, 8);
    assert.equal(st.lsBest, '8');
    assert.equal(Number(st.totals.games), 2);
    assertNoConsoleErrors(consoleErrors, 'logout + login');
  });

  await run('06 离线结算入本地队列，恢复网络后自动补传云端', async () => {
    await context.setOffline(true);
    await page.evaluate(() => {
      const nm = window.NeonMines; const S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('e2e');
      S.elapsed = 7;
      nm.recordFinishedGame('won');
    });
    await page.waitForFunction(() => {
      const c = window.NeonMines.cloud; return c.syncState === 'error' || c.syncState === 'offline';
    }, null, { timeout: 15000 });
    const queued = await page.evaluate(() => JSON.parse(localStorage.getItem('neon-minesweeper-pending-v1:user:' + window.NeonMines.cloud.user.id) || '[]'));
    assert.equal(queued.length, 1, 'failed sync should stay in pending queue');
    assert.equal(queued[0].elapsedSec, 7);
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => {
      const c = window.NeonMines.cloud;
      return c.syncState === 'synced' && c.bests['normal:easy:s'] === 7;
    }, null, { timeout: 25000 });
    const after = await page.evaluate(() => ({
      pending: JSON.parse(localStorage.getItem('neon-minesweeper-pending-v1:user:' + window.NeonMines.cloud.user.id) || '[]'),
      totals: window.NeonMines.cloud.totals
    }));
    assert.equal(after.pending.length, 0, 'pending queue cleared after online retry');
    assert.equal(Number(after.totals.games), 3);
    assertNoConsoleErrors(consoleErrors, 'offline queue');
  });

  await run('07 跨浏览器/新会话登录：服务端成绩与记录完整恢复', async () => {
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    const p2 = await ctx2.newPage();
    const errs2 = [];
    p2.on('console', (m) => { if (m.type() === 'error') errs2.push(m.text()); });
    p2.on('pageerror', (e) => errs2.push('pageerror: ' + e.message));
    await p2.route('https://challenges.cloudflare.com/turnstile/v0/api.js**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: FAKE_TURNSTILE });
    });
    await p2.goto(`http://127.0.0.1:${SITE_PORT}/?intro=0`, { waitUntil: 'domcontentloaded' });
    await p2.waitForFunction(() => window.NeonMines && window.NeonMines.cloud.ready === true, null, { timeout: 15000 });
    await p2.click('#accountBtn');
    await p2.fill('#loginUsername', userA);
    await p2.fill('#loginPassword', passA);
    await p2.click('#loginSubmit');
    await p2.waitForFunction(() => window.NeonMines.cloud.user && window.NeonMines.cloud.user.username !== undefined, null, { timeout: 30000 });
    await p2.waitForFunction(() => window.NeonMines.cloud.syncState === 'synced', null, { timeout: 20000 });
    const st2 = await p2.evaluate(() => ({
      best: window.NeonMines.cloud.bests['normal:easy:s'], totals: window.NeonMines.cloud.totals,
      count: window.NeonMines.cloud.records.length, lsBest: localStorage.getItem('neon-minesweeper-best-v1:normal:easy:s')
    }));
    assert.equal(st2.best, 7);
    assert.equal(Number(st2.totals.games), 3);
    assert.equal(st2.count, 3);
    assert.equal(st2.lsBest, '7');
    assertNoConsoleErrors(errs2, 'cross-browser');
    await ctx2.close();
  });

  await run('08 注册失败（用户名已存在）后重置人机验证，可换新用户名注册', async () => {
    const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    const p3 = await ctx3.newPage();
    // 独立测试 IP：避免与前序测试共享同一 IP 的 3 次/小时注册限流桶
    await p3.setExtraHTTPHeaders({ 'x-e2e-ip': '10.251.' + (1 + Math.floor(Math.random() * 200)) + '.' + (1 + Math.floor(Math.random() * 200)) });
    const errs3 = [];
    p3.on('console', (m) => { if (m.type() === 'error') errs3.push(m.text()); });
    p3.on('pageerror', (e) => errs3.push('pageerror: ' + e.message));
    let tsCalls = 0;
    await p3.route('https://challenges.cloudflare.com/turnstile/v0/api.js**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: FAKE_TURNSTILE });
    });
    await p3.goto(`http://127.0.0.1:${SITE_PORT}/?intro=0`, { waitUntil: 'domcontentloaded' });
    await p3.waitForFunction(() => window.NeonMines && window.NeonMines.cloud.ready === true, null, { timeout: 15000 });
    await p3.click('#accountBtn');
    await p3.click('#authTabRegister');
    await p3.waitForSelector('.fake-ts-btn', { timeout: 10000 });
    await p3.evaluate((t) => { window.__neonTestTsToken = t; }, tokenPass(2));
    await p3.click('.fake-ts-btn');
    await p3.waitForFunction(() => window.NeonMines.cloud.turnstileToken.startsWith('pass-'));
    await p3.fill('#registerUsername', userA);
    await p3.fill('#registerPassword', passB);
    await p3.fill('#registerPassword2', passB);
    await p3.click('#registerSubmit');
    await p3.waitForFunction(() => document.querySelector('#registerError').textContent.includes('该用户名已被使用'), null, { timeout: 15000 });
    assert.equal(await p3.evaluate(() => window.NeonMines.cloud.user), null);
    const retryToken = tokenPass(3);
    await p3.evaluate((t) => { window.__neonTestTsToken = t; }, retryToken);
    await p3.click('.fake-ts-btn');
    await p3.waitForFunction((t) => window.NeonMines.cloud.turnstileToken === t, retryToken, { timeout: 5000 });
    await p3.fill('#registerUsername', userB);
    await p3.fill('#registerPassword', passB);
    await p3.fill('#registerPassword2', passB);
    await p3.click('#registerSubmit');
    await p3.waitForFunction(() => window.NeonMines.cloud.user && window.NeonMines.cloud.user.username !== undefined, null, { timeout: 30000 });
    await p3.waitForFunction(() => window.NeonMines.cloud.syncState === 'synced', null, { timeout: 20000 });
    assert.equal(await p3.evaluate(() => window.NeonMines.cloud.user.username), userB);
    assertNoConsoleErrors(errs3, 'register retry');
    await ctx3.close();
  });

  await run('09 双语切换：英文模式账号弹窗与登录/注册文案无微信残留、无报错', async () => {
    await openModal();
    await page.click('#logoutBtn');
    await page.waitForFunction(() => window.NeonMines.cloud.user === null, null, { timeout: 10000 });
    await page.click('#accountClose');
    await page.click('#langSelect');
    await page.selectOption('#langSelect', 'en');
    await page.waitForFunction(() => window.NeonMines.lang === 'en');
    await openModal();
    assert.match(await page.locator('#accountTitle').innerText(), /Sign In \/ Register/);
    assert.match(await page.locator('#loginSubmit').innerText(), /Sign In/);
    const loginLead = await page.locator('#authLead').innerText();
    assert.match(loginLead, /Cloudflare D1/);
    assert.doesNotMatch(await page.locator('#accountModal').innerText(), /WeChat|微信/);
    await page.click('#authTabRegister');
    await page.waitForSelector('.fake-ts-btn', { timeout: 10000 });
    assert.match(await page.locator('#registerSubmit').innerText(), /Register & Sign In/);
    assert.doesNotMatch(await page.locator('#accountModal').innerText(), /WeChat|微信/);
    await page.click('#accountClose');
    await page.click('#langSelect');
    await page.selectOption('#langSelect', 'zh');
    await page.waitForFunction(() => window.NeonMines.lang === 'zh');
    await openModal();
    await page.click('#authTabRegister');
    await page.waitForSelector('.fake-ts-btn', { timeout: 10000 });
    assert.match(await page.locator('#registerSubmit').innerText(), /注册并登录/);
    await page.click('#accountClose');
    assertNoConsoleErrors(consoleErrors, 'bilingual');
  });

  await run('10 移动端响应式：390×844 账号弹窗/注册表单可见且不超出视口', async () => {
    const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', isMobile: true, deviceScaleFactor: 2 });
    const pm = await ctxM.newPage();
    const errsM = [];
    pm.on('console', (m) => { if (m.type() === 'error') errsM.push(m.text()); });
    pm.on('pageerror', (e) => errsM.push('pageerror: ' + e.message));
    await pm.route('https://challenges.cloudflare.com/turnstile/v0/api.js**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: FAKE_TURNSTILE });
    });
    await pm.goto(`http://127.0.0.1:${SITE_PORT}/?intro=0`, { waitUntil: 'domcontentloaded' });
    await pm.waitForFunction(() => window.NeonMines && window.NeonMines.cloud.ready === true, null, { timeout: 15000 });
    await pm.click('#accountBtn');
    await pm.waitForSelector('#accountModal:not(.hidden)');
    await pm.click('#authTabRegister');
    await pm.waitForSelector('.fake-ts-btn', { timeout: 10000 });
    const box = await pm.locator('#accountModal .account-modal').boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390.5, 'modal should fit viewport horizontally: ' + JSON.stringify(box));
    const closeBox = await pm.locator('#accountClose').boundingBox();
    assert.ok(closeBox && closeBox.x >= 0 && closeBox.x + closeBox.width <= 390.5);
    await pm.screenshot({ path: path.join(shotDir, 'e2e-05-mobile-register.png') });
    assertNoConsoleErrors(errsM, 'mobile');
    await ctxM.close();
  });

  assert.equal(reqLog.wechat, 0, 'no legacy wechat/demo API request should occur');
  await context.close();
  await browser.close();
  browser = null;
  staticServer.close();
  const summary = { ok: true, ranAt: new Date().toISOString(), browser: browserPath, siteOrigin: `http://127.0.0.1:${SITE_PORT}`, tests: results };
  fs.writeFileSync(path.join(root, 'tests/cloudflare/e2e-report.json'), JSON.stringify(summary, null, 2));
  console.log(`\nE2E ALL PASS (${results.length} tests). Report: tests/cloudflare/e2e-report.json`);
}

try { await main(); }
catch (err) {
  console.error('\nE2E FAILED:', err && err.stack || err);
  try {
    const context = browser && browser.contexts()[0];
    if (context) {
      const pages = context.pages();
      if (pages[0]) {
        fs.mkdirSync(shotDir, { recursive: true });
        await pages[0].screenshot({ path: path.join(shotDir, 'e2e-failure.png') });
        console.error('Page text snapshot:', (await pages[0].locator('body').innerText()).slice(0, 1200));
      }
    }
  } catch (e) { /* ignore */ }
  fs.writeFileSync(path.join(root, 'tests/cloudflare/e2e-report.json'), JSON.stringify({ ok: false, ranAt: new Date().toISOString(), error: String(err && err.stack || err), tests: results }, null, 2));
  if (browser) await browser.close().catch(() => {});
  staticServer.close();
  process.exit(1);
}