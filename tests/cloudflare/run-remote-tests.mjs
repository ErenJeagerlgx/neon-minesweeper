// 公网真实环境验收（Cloudflare Pages + Workers + D1 + 真实 Turnstile）
// 默认使用本机 Edge/Chrome（有头模式，便于真实 Turnstile 完成验证），访问生产自定义域。
// 运行：node tests/cloudflare/run-remote-tests.mjs
// 可选环境变量：
//   NEON_REMOTE_BASE=https://neon.luangaoxiang.ccwu.cc
//   NEON_REMOTE_USER / NEON_REMOTE_PASS  复用已有测试账号（跳过注册）
//   NEON_ADMIN_TOKEN                     管理员指标校验（未设置时读取 .cloudflare-turnstile.json）
//   NEON_REMOTE_HEADLESS=1               无头模式（Turnstile 挑战可能无法自动通过）
// 说明：真实注册会占用该出口 IP 每小时 3 次的注册额度；脚本不会写入或打印密码到报告。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import dns from 'node:dns';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { ProxyAgent, fetch as undiciFetch } from 'undici';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BASE = String(process.env.NEON_REMOTE_BASE || 'https://neon.luangaoxiang.ccwu.cc').replace(/\/+$/, '');
const shotDir = path.join(root, 'docs/screenshots');
const reportPath = path.join(root, 'tests/cloudflare/remote-report.json');
const statePath = path.join(root, '.cloudflare-remote-test.json');
fs.mkdirSync(shotDir, { recursive: true });

function loadLocalSecrets() {
  try { return JSON.parse(fs.readFileSync(path.join(root, '.cloudflare-turnstile.json'), 'utf8')); }
  catch (err) { return {}; }
}
const localSecrets = loadLocalSecrets();
const ADMIN_TOKEN = process.env.NEON_ADMIN_TOKEN || localSecrets.adminToken || '';

function findBrowser() {
  const candidates = [
    process.env.NEON_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome'
  ].filter(Boolean);
  for (const p of candidates) if (fs.existsSync(p)) return p;
  throw new Error('No Edge/Chrome executable found for playwright-core');
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const targetHost = new URL(BASE).hostname;
let targetIp = '';

// 读取系统代理（Windows Internet Settings），让 Node 与真实浏览器走同一网络路径；
// 未配置代理时直接连接。仅用于测试，不改变系统设置。
function detectSystemProxy() {
  const envProxy = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  if (envProxy) return envProxy;
  if (process.platform !== 'win32') return '';
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'], { encoding: 'utf8' });
    if (!/ProxyEnable\s+REG_DWORD\s+0x1/i.test(out)) return '';
    const m = out.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
    if (!m) return '';
    let s = m[1].trim();
    if (/=/.test(s)) {
      const parts = s.split(';').map((x) => x.trim());
      const httpsPart = parts.find((x) => /^https=/i.test(x)) || parts.find((x) => /^http=/i.test(x));
      s = httpsPart ? httpsPart.replace(/^[^=]+=/, '') : '';
    }
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    return s;
  } catch (err) { return ''; }
}

const systemProxy = detectSystemProxy();
const proxyDispatcher = systemProxy ? new ProxyAgent(systemProxy) : null;
function remoteFetch(url, opts = {}) {
  return proxyDispatcher ? undiciFetch(url, { ...opts, dispatcher: proxyDispatcher }) : undiciFetch(url, opts);
}

// 通过公共 DoH 复核生产域名 A 记录（仅记录证据；实际请求由浏览器/代理按真实域名发起）。
async function resolveTargetIp() {
  const res = await remoteFetch('https://cloudflare-dns.com/dns-query?name=' + encodeURIComponent(targetHost) + '&type=A', { headers: { accept: 'application/dns-json' } });
  const j = await res.json();
  const a = (j.Answer || []).filter((x) => x.type === 1 && x.data).map((x) => x.data)[0];
  if (!a) throw new Error('DoH A record lookup failed: ' + JSON.stringify(j));
  return a;
}

async function http(pathname, opts = {}) {
  const res = await remoteFetch(BASE + pathname, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (err) { /* html */ }
  return { status: res.status, headers: res.headers, text, json };
}

const results = [];
let browser;
let context;
let page;
let registerAttempted = false;
let consoleErrors = [];
const cloudflareInsightsNotes = [];

function attachDiagnostics(p, errs, notes) {
  p.on('console', (m) => {
    if (m.type() !== 'error') return;
    let loc = '';
    try { loc = (m.location() && m.location().url) || ''; } catch (err) { /* ignore */ }
    if (/cloudflareinsights\.com/i.test(loc)) {
      notes.push('console: ' + m.text() + ' @ ' + loc);
      return;
    }
    errs.push(m.text() + (loc ? ' @ ' + loc : ''));
  });
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('requestfailed', (r) => {
    const u = r.url();
    const why = (r.failure() && r.failure().errorText) || 'failed';
    if (/cloudflareinsights\.com/i.test(u)) notes.push('requestfailed: ' + u + ' (' + why + ')');
    else errs.push('requestfailed: ' + u + ' (' + why + ')');
  });
}

// Cloudflare 会在被代理的 HTML 响应末尾自动注入 Web Analytics(cloudflareinsights.com) beacon。
// 它不属于应用资源；在部分网络/代理下可能加载失败（浏览器只给出通用 ERR_SSL_PROTOCOL_ERROR）。
// 仅当同次页面加载确实捕获到 cloudflareinsights.com 失败记录时，忽略该条通用网络错误并留档。
function assertNoMeaningfulConsoleErrors(label, errs = consoleErrors, notes = cloudflareInsightsNotes) {
  const hasInsightsFailure = notes.some((n) => /cloudflareinsights\.com/i.test(n));
  const meaningful = errs.filter((e) => {
    if (/^Failed to load resource: the server responded with a status of (400|401|403|409|413|429|503)\b/.test(e)) return false;
    if (/^Failed to load resource: net::ERR_INTERNET_DISCONNECTED\b/.test(e)) return false;
    if (/cloudflareinsights\.com/i.test(e)) return false;
    if (hasInsightsFailure && /^Failed to load resource: net::ERR_SSL_PROTOCOL_ERROR\b/.test(e)) return false;
    return true;
  });
  assert.deepEqual(meaningful, [], `${label}: unexpected console/page errors: ${meaningful.join(' | ')}`);
}

async function waitCloudReady(p) {
  await p.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true, null, { timeout: 20000 });
}
async function waitSynced(p) {
  await p.waitForFunction(() => window.NeonMines.cloud.syncState === 'synced' && !window.NeonMines.cloud.syncing, null, { timeout: 25000 });
}
async function openModal(p) {
  await p.click('#accountBtn');
  await p.waitForSelector('#accountModal:not(.hidden)');
}
async function waitAuthOutcome(p, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const st = await p.evaluate(() => {
      const c = window.NeonMines.cloud;
      return { user: c.user, busy: c.authBusy, error: c.authError };
    });
    if (st.user) return st;
    if (!st.busy && st.error) throw new Error('Auth error: ' + st.error);
    await delay(400);
  }
  throw new Error('Auth outcome timeout');
}

// 真实 Turnstile：优先等待托管模式自动通过；若显示交互式复选框，则模拟点击组件左侧复选框。
async function waitRealTurnstile(p, timeoutMs = 90000) {
  const start = Date.now();
  let lastClick = 0;
  while (Date.now() - start < timeoutMs) {
    const st = await p.evaluate(() => {
      const c = window.NeonMines.cloud;
      return { token: String(c.turnstileToken || ''), err: String(c.turnstileError || ''), loading: !!c.turnstileLoading };
    });
    if (st.token) return st.token;
    if (st.err) throw new Error('Turnstile error: ' + st.err);
    if (!st.loading && Date.now() - lastClick > 9000) {
      lastClick = Date.now();
      try {
        const box = await p.locator('#turnstileWidget').boundingBox();
        if (box) await p.mouse.click(box.x + 30, box.y + Math.min(34, Math.max(18, box.height / 2)));
      } catch (err) { /* retry */ }
    }
    await delay(700);
  }
  const diag = await p.evaluate(() => ({
    url: location.href,
    widget: document.querySelector('#turnstileWidget') ? document.querySelector('#turnstileWidget').innerHTML.slice(0, 800) : '(none)',
    iframes: Array.from(document.querySelectorAll('iframe')).map((f) => f.src).slice(0, 8)
  }));
  const frames = p.frames().map((f) => f.url());
  throw new Error('Turnstile token timeout: ' + JSON.stringify(diag) + ' frames=' + frames.join(' | '));
}

async function run(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log('PASS', name);
  } catch (err) {
    results.push({ name, ok: false, ms: Date.now() - t0, error: String(err && err.stack || err) });
    console.error('FAIL', name, String(err && err.message || err).split('\n')[0]);
    throw err;
  }
}

let username = process.env.NEON_REMOTE_USER || '';
let password = process.env.NEON_REMOTE_PASS || '';
if (!username) {
  const stamp = Date.now().toString(36);
  username = 'pub_' + stamp.slice(-8);
  password = 'NeonPub!' + stamp + 'A9';
} else if (!password) {
  password = 'NeonPass!2026A';
}

async function main() {
  const browserPath = findBrowser();
  const headless = process.env.NEON_REMOTE_HEADLESS === '1';
  targetIp = process.env.NEON_REMOTE_IP || await resolveTargetIp();
  console.log('Remote base:', BASE, '| resolved IP:', targetIp, '| proxy:', systemProxy || 'direct', '| browser:', browserPath, '| headless:', headless, '| fresh registration:', !process.env.NEON_REMOTE_USER);

  await run('01 公网 HTTPS / Pages 静态站点 / 安全响应头', async () => {
    const rootRes = await http('/');
    assert.equal(rootRes.status, 200);
    assert.match((rootRes.headers.get('content-type') || ''), /text\/html/);
    assert.ok(rootRes.text.includes('NEON ACCOUNT // CLOUD SYNC'), 'new account UI marker missing');
    assert.ok(rootRes.text.includes('challenges.cloudflare.com/turnstile'), 'Turnstile loader missing');
    assert.ok(!rootRes.text.includes('1x00000000000000000000AA'), 'local test sitekey leaked to production');
    const csp = rootRes.headers.get('content-security-policy') || '';
    assert.match(csp, /challenges\.cloudflare\.com/);
    assert.equal(rootRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(rootRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(rootRes.headers.get('strict-transport-security') || '', /max-age=/);
  });

  await run('02 公网 Worker /api/health 与匿名 /api/state（D1 + Turnstile 生产配置）', async () => {
    const health = await http('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.service, 'neon-minesweeper-api');
    assert.equal(health.json.storage, 'd1');
    assert.equal(health.json.environment, 'production');
    assert.equal(health.json.registrationEnabled, true);
    assert.equal(health.json.turnstileConfigured, true);
    assert.match(health.json.turnstileSiteKey, /^0x4/);
    assert.equal(health.json.wechatConfigured, false);
    assert.equal(health.json.demoLogin, false);
    const state = await http('/api/state');
    assert.equal(state.status, 200);
    assert.equal(state.json.ok, true);
    assert.equal(state.json.authenticated, false);
    assert.equal(state.json.cloud.storage, 'd1');
    assert.equal(state.json.cloud.registrationEnabled, true);
    assert.equal(state.json.cloud.turnstileSiteKey, health.json.turnstileSiteKey);
    assert.equal(state.json.cloud.wechatConfigured, false);
    assert.equal(state.json.cloud.demoLogin, false);
  });

  await run('03 公网安全边界：未登录拒绝读取战绩、跨站 Origin 被拒、管理接口需令牌', async () => {
    const anonScores = await http('/api/scores');
    assert.equal(anonScores.status, 401);
    assert.equal(anonScores.json.error, 'unauthorized');
    const anonSync = await http('/api/scores/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Neon-Requested-With': 'neon-minesweeper', 'Origin': BASE },
      body: JSON.stringify({ records: [] })
    });
    assert.equal(anonSync.status, 401);
    const badOrigin = await http('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Neon-Requested-With': 'neon-minesweeper', 'Origin': 'https://evil.example' },
      body: JSON.stringify({ username: 'nobody', password: 'WrongPass!123' })
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.json.error, 'bad_origin');
    const noCsrf = await http('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Origin': BASE },
      body: JSON.stringify({ username: 'nobody', password: 'WrongPass!123' })
    });
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.json.error, 'bad_origin');
    const adminNoAuth = await http('/api/admin/metrics?hours=24');
    assert.equal(adminNoAuth.status, 401);
    const adminWrong = await http('/api/admin/metrics?hours=24', { headers: { Authorization: 'Bearer definitely-not-the-token' } });
    assert.equal(adminWrong.status, 401);
    if (ADMIN_TOKEN) {
      const adminOk = await http('/api/admin/metrics?hours=24', { headers: { Authorization: 'Bearer ' + ADMIN_TOKEN } });
      assert.equal(adminOk.status, 200);
      assert.equal(adminOk.json.ok, true);
      assert.ok(adminOk.json.database && typeof adminOk.json.database.users === 'number');
      assert.equal(typeof adminOk.json.registration.enabled, 'boolean');
    } else {
      results[results.length - 1].skipped = 'NEON_ADMIN_TOKEN not available; admin metrics positive check skipped';
    }
  });

  await run('04 真实浏览器初始加载：无微信/演示登录入口，未进入注册前不加载 Turnstile', async () => {
    const launchOptions = { executablePath: browserPath, headless, args: ['--no-sandbox'] };
    if (systemProxy) launchOptions.proxy = { server: systemProxy };
    browser = await chromium.launch(launchOptions);
    context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    page = await context.newPage();
    const requests = [];
    attachDiagnostics(page, consoleErrors, cloudflareInsightsNotes);
    page.on('request', (r) => {
      const u = r.url();
      if (/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/.test(u)) requests.push('turnstile-script');
      if (/challenges\.cloudflare\.com/.test(u)) requests.push('turnstile-any');
      if (/\/api\/auth\/(wechat|demo)/.test(u)) requests.push('legacy-auth');
    });
    await page.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' });
    await waitCloudReady(page);
    assert.equal(await page.locator('#wechatQrShell').count(), 0);
    assert.equal(await page.locator('#demoLoginBtn').count(), 0);
    assert.equal(await page.locator('#accountName').innerText(), '登录 / 注册');
    assert.equal(await page.locator('#board .cell').count() > 0, true, 'game board should render');
    const st = await page.evaluate(() => ({
      available: window.NeonMines.cloud.available,
      user: window.NeonMines.cloud.user,
      config: window.NeonMines.cloud.config
    }));
    assert.equal(st.available, true);
    assert.equal(st.user, null);
    assert.equal(st.config.provider, 'cloudflare-workers-d1');
    assert.equal(st.config.storage, 'd1');
    assert.match(st.config.turnstileSiteKey, /^0x4/);
    assert.equal(st.config.wechatConfigured, false);
    assert.equal(st.config.demoLogin, false);
    assert.equal(requests.includes('turnstile-script'), false, 'Turnstile api.js must not preload before register tab');
    assert.equal(requests.includes('legacy-auth'), false);
    await page.screenshot({ path: path.join(shotDir, 'remote-01-home.png') });
    assertNoMeaningfulConsoleErrors('initial load');
  });

  let newRegistration = false;
  await run(`05 游客战绩 → ${process.env.NEON_REMOTE_USER ? '已有账号登录（跳过自动化无法完成的真实 Turnstile 注册）' : '注册页真实 Turnstile → 注册成功'} → 合并游客战绩`, async () => {
    await page.evaluate(() => {
      const nm = window.NeonMines; const S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('remote');
      S.elapsed = 12;
      Object.assign(S.stats, { boomUsed: 0, boomMines: 0, sweepUsed: 0, sweepMines: 0, guessUsed: 0, guessMines: 0, immortalUsed: 0, immortalSaves: 0, reviveUsed: 0, reviveSaves: 0 });
      nm.recordFinishedGame('won');
      localStorage.setItem('neon-minesweeper-best-v1:normal:easy:s', '12');
    });
    await openModal(page);
    assert.equal(await page.locator('#loginForm').isVisible(), true);
    assert.equal(await page.locator('#authTabRegister').getAttribute('aria-selected'), 'false');
    const preScripts = await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.includes('challenges.cloudflare.com')).length);
    assert.equal(preScripts, 0, 'Turnstile must not load on login tab');

    if (process.env.NEON_REMOTE_USER) {
      await page.click('#authTabLogin');
      await page.fill('#loginUsername', username);
      await page.fill('#loginPassword', password);
      await page.click('#loginSubmit');
      await waitAuthOutcome(page);
    } else {
      await page.click('#authTabRegister');
      await page.waitForSelector('#registerForm:not(.hidden)');
      await page.waitForFunction(() => {
        const c = window.NeonMines.cloud;
        return !c.turnstileLoading && (c.turnstileWidgetId != null || c.turnstileError);
      }, null, { timeout: 30000 });
      assert.doesNotMatch(await page.locator('#turnstileNote').innerText(), /加载失败|初始化失败|未配置/);
      await waitRealTurnstile(page);
      await page.screenshot({ path: path.join(shotDir, 'remote-02-register-turnstile.png') });
      assert.match(await page.locator('#turnstileNote').innerText(), /人机验证已通过/);
      await page.fill('#registerUsername', username);
      await page.fill('#registerPassword', password);
      await page.fill('#registerPassword2', password);
      registerAttempted = true;
      await page.click('#registerSubmit');
      await waitAuthOutcome(page, 60000);
      newRegistration = true;
    }
    await page.waitForFunction(() => document.querySelector('#accountModal').classList.contains('hidden'), null, { timeout: 15000 });
    await waitSynced(page);
    const st = await page.evaluate(() => ({
      user: window.NeonMines.cloud.user,
      best: window.NeonMines.cloud.bests['normal:easy:s'],
      totals: window.NeonMines.cloud.totals,
      records: window.NeonMines.cloud.records,
      guest: localStorage.getItem('neon-minesweeper-history-v1'),
      pending: localStorage.getItem('neon-minesweeper-pending-v1:user:' + window.NeonMines.cloud.user.id)
    }));
    assert.equal(st.user.username, username);
    assert.equal(st.best, 12);
    assert.equal(Number(st.totals.games), 1);
    assert.equal(Number(st.totals.wins), 1);
    assert.equal(st.records.length, 1);
    assert.equal(st.records[0].elapsedSec, 12);
    assert.deepEqual(JSON.parse(st.guest || '[]'), []);
    assert.deepEqual(JSON.parse(st.pending || '[]'), []);
    assert.equal(await page.locator('#accountName').innerText(), username);
    assert.equal(await page.locator('#accountSub').innerText(), '已同步');
    assertNoMeaningfulConsoleErrors('register + merge');

    if (newRegistration) {
      const saved = { username, password, createdAt: new Date().toISOString(), base: BASE, note: 'throwaway public acceptance account; keep local only' };
      fs.writeFileSync(statePath, JSON.stringify(saved, null, 2));
    }
  });

  await run('06 会话 Cookie 安全属性 + 主动退出后服务端会话失效', async () => {
    const cookies = await context.cookies(BASE);
    const sid = cookies.find((c) => c.name === 'neon_sid');
    assert.ok(sid, 'neon_sid cookie missing');
    assert.equal(sid.httpOnly, true);
    assert.equal(sid.secure, true);
    assert.equal(sid.sameSite, 'Lax');
    assert.equal(sid.path, '/');
    const jsCookie = await page.evaluate(() => document.cookie);
    assert.equal(jsCookie.includes('neon_sid'), false, 'session cookie must be HttpOnly');
    const oldSid = sid.value;
    await openModal(page);
    await page.waitForSelector('#authLoggedIn:not(.hidden)');
    await page.click('#logoutBtn');
    await page.waitForFunction(() => window.NeonMines.cloud.user === null, null, { timeout: 15000 });
    assert.equal(await page.locator('#accountName').innerText(), '登录 / 注册');
    const afterLogout = await http('/api/state', { headers: { Cookie: 'neon_sid=' + oldSid } });
    assert.equal(afterLogout.status, 200);
    assert.equal(afterLogout.json.authenticated, false, 'old session must be invalidated');
  });

  await run('07 登录失败通用提示 → 正确密码登录 → 新增战绩写入云端并更新最佳成绩', async () => {
    await page.click('#accountClose');
    await openModal(page);
    await page.fill('#loginUsername', username);
    await page.fill('#loginPassword', 'WrongPass!999');
    await page.click('#loginSubmit');
    await page.waitForFunction(() => document.querySelector('#loginError').textContent.includes('用户名或密码错误'), null, { timeout: 20000 });
    assert.equal(await page.locator('#loginError').isVisible(), true);
    await page.fill('#loginPassword', password);
    await page.click('#loginSubmit');
    await waitAuthOutcome(page);
    await page.waitForFunction(() => document.querySelector('#accountModal').classList.contains('hidden'), null, { timeout: 15000 });
    await waitSynced(page);
    let st = await page.evaluate(() => ({
      best: window.NeonMines.cloud.bests['normal:easy:s'],
      totals: window.NeonMines.cloud.totals,
      lsBest: localStorage.getItem('neon-minesweeper-best-v1:normal:easy:s')
    }));
    assert.equal(st.best, 12);
    assert.equal(Number(st.totals.games), 1);
    assert.equal(st.lsBest, '12');

    await page.evaluate(() => {
      const nm = window.NeonMines; const S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('remote');
      S.elapsed = 8;
      nm.recordFinishedGame('won');
    });
    await page.waitForFunction(() => window.NeonMines.cloud.bests['normal:easy:s'] === 8 && window.NeonMines.cloud.syncState === 'synced', null, { timeout: 25000 });
    st = await page.evaluate(() => ({
      best: window.NeonMines.cloud.bests['normal:easy:s'],
      totals: window.NeonMines.cloud.totals,
      records: window.NeonMines.cloud.records
    }));
    assert.equal(st.best, 8);
    assert.equal(Number(st.totals.games), 2);
    assert.equal(Number(st.totals.wins), 2);
    assert.equal(st.records.length, 2);

    await openModal(page);
    await page.waitForSelector('#authLoggedIn:not(.hidden)');
    assert.match(await page.locator('#profileName').innerText(), new RegExp(username));
    await page.screenshot({ path: path.join(shotDir, 'remote-03-account.png') });
    await page.click('#viewRecordsBtn');
    await page.waitForSelector('#recordsModal:not(.hidden)');
    const recText = await page.locator('#recordsModal').innerText();
    assert.match(recText, /我的云端战绩/);
    assert.doesNotMatch(recText, /微信|WeChat/);
    assert.equal(await page.locator('#recordsList .record-item').count(), 2);
    await page.screenshot({ path: path.join(shotDir, 'remote-04-records.png') });
    await page.click('#recordsClose');
    assertNoMeaningfulConsoleErrors('login + sync');
  });

  await run('08 全新浏览器上下文登录同一账号：跨浏览器恢复 1 条首局 + 1 条新局与最佳成绩', async () => {
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    const p2 = await ctx2.newPage();
    const errs2 = [];
    const notes2 = [];
    attachDiagnostics(p2, errs2, notes2);
    await p2.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' });
    await waitCloudReady(p2);
    await p2.click('#accountBtn');
    await p2.fill('#loginUsername', username);
    await p2.fill('#loginPassword', password);
    await p2.click('#loginSubmit');
    await p2.waitForFunction(() => window.NeonMines.cloud.user && window.NeonMines.cloud.user.username !== undefined, null, { timeout: 30000 });
    await waitSynced(p2);
    const st2 = await p2.evaluate(() => ({
      best: window.NeonMines.cloud.bests['normal:easy:s'],
      totals: window.NeonMines.cloud.totals,
      count: window.NeonMines.cloud.records.length,
      lsBest: localStorage.getItem('neon-minesweeper-best-v1:normal:easy:s'),
      user: window.NeonMines.cloud.user.username
    }));
    assert.equal(st2.user, username);
    assert.equal(st2.best, 8);
    assert.equal(Number(st2.totals.games), 2);
    assert.equal(st2.count, 2);
    assert.equal(st2.lsBest, '8');
    assertNoMeaningfulConsoleErrors('cross-browser', errs2, notes2);
    await ctx2.close();
  });

  await run('09 管理员指标接口（真实远程 D1 数据）', async () => {
    if (!ADMIN_TOKEN) return; // skipped marker already recorded in test 03
    const admin = await http('/api/admin/metrics?hours=24', { headers: { Authorization: 'Bearer ' + ADMIN_TOKEN } });
    assert.equal(admin.status, 200);
    assert.equal(admin.json.ok, true);
    assert.ok(admin.json.database.users >= 1, 'D1 should contain registered test user');
    assert.ok(admin.json.database.scores >= 2, 'D1 should contain uploaded scores');
    assert.ok(admin.json.metrics && typeof admin.json.metrics.totals === 'object');
  });

  await context.close();
  await browser.close();
  browser = null;
  const summary = {
    ok: results.every((r) => r.ok),
    ranAt: new Date().toISOString(),
    base: BASE,
    browser: browserPath,
    headless,
    account: { username, freshRegistration: newRegistration, passwordStoredLocally: newRegistration },
    externalDiagnostics: { cloudflareInsights: Array.from(new Set(cloudflareInsightsNotes)) },
    tests: results
  };
  fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2));
  console.log(`\nREMOTE ALL PASS (${results.length} tests). Report: tests/cloudflare/remote-report.json`);
}

try { await main(); }
catch (err) {
  console.error('\nREMOTE FAILED:', err && err.stack || err);
  try {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: path.join(shotDir, 'remote-failure.png') });
      console.error('Page snapshot:', (await page.locator('body').innerText()).slice(0, 1500));
    }
  } catch (e) { /* ignore */ }
  const summary = {
    ok: false,
    ranAt: new Date().toISOString(),
    base: BASE,
    registerAttempted,
    tests: results,
    error: String(err && err.stack || err)
  };
  fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2));
  if (browser) await browser.close().catch(() => {});
  process.exit(1);
}