// 国内直连静态版（dist-cn/index.html，云端账号/同步禁用）冒烟测试
// 前置：npm run build:cn
// 验证：无 /api 请求、无外部请求、账号入口隐藏、战绩面板本地可用、棋盘/BGM 控制正常、中英双语正常
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const htmlPath = path.join(root, 'dist-cn/index.html');
if (!fs.existsSync(htmlPath)) throw new Error('dist-cn/index.html missing; run npm run build:cn first');
const html = fs.readFileSync(htmlPath);

function findBrowser() {
  const candidates = [
    process.env.NEON_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ];
  for (const p of candidates) if (p && fs.existsSync(p)) return p;
  throw new Error('No Edge/Chrome executable found');
}

const requests = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  requests.push(u.pathname + u.search);
  if (u.pathname === '/' || u.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(html);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

let browser;
async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true, null, { timeout: 20000 });

  const boot = await page.evaluate(() => {
    const nm = window.NeonMines;
    const btn = document.getElementById('accountBtn');
    const style = btn ? getComputedStyle(btn) : null;
    return {
      disabled: !!nm.cloud.disabled,
      cloudAvailable: !!nm.cloud.available,
      cloudReady: !!nm.cloud.ready,
      accountDisplay: style ? style.display : 'missing',
      footer: (document.querySelector('.site-foot') || {}).textContent || '',
      boardCells: document.querySelectorAll('#board .cell').length
    };
  });
  assert.equal(boot.disabled, true, 'Cloud.disabled should be true');
  assert.equal(boot.cloudAvailable, false, 'Cloud.available should be false');
  assert.equal(boot.cloudReady, true, 'Cloud.ready should be true');
  assert.equal(boot.accountDisplay, 'none', 'account button should be hidden');
  assert.match(boot.footer, /国内直连版/, 'footer should mention 国内直连版');
  assert.ok(boot.boardCells > 0, 'board should render');

  // 点击一个格子（首击 3x3 安全），验证游戏可玩
  const firstCell = page.locator('#board .cell').first();
  await firstCell.click({ force: true });
  await page.waitForTimeout(250);
  const revealed = await page.evaluate(() => window.NeonMines.state.cells.filter((c) => c.revealed).length);
  assert.ok(revealed > 0, 'first click should reveal safe cells');

  // 战绩面板：本地可用，同步按钮隐藏，文案为国内直连版
  await page.locator('#recordsBtn').click();
  await page.waitForTimeout(150);
  const records = await page.evaluate(() => {
    const modal = document.getElementById('recordsModal');
    const syncBtn = document.getElementById('recordsSyncBtn');
    return {
      open: modal && !modal.classList.contains('hidden'),
      lead: (document.getElementById('recordsLead') || {}).textContent || '',
      note: (document.getElementById('recordsSyncNote') || {}).textContent || '',
      syncDisplay: syncBtn ? getComputedStyle(syncBtn).display : 'missing'
    };
  });
  assert.equal(records.open, true, 'records modal should open');
  assert.match(records.lead, /国内直连版/, 'records lead should mention 国内直连版');
  assert.match(records.note, /本地保存/, 'records note should show local save');
  assert.equal(records.syncDisplay, 'none', 'sync button should be hidden');
  await page.locator('#recordsClose').click();

  // 顶栏音效设置与音量滑条正常
  await page.locator('#soundBtn').click();
  await page.waitForTimeout(100);
  const sound = await page.evaluate(() => {
    const panel = document.getElementById('soundPanel');
    return {
      open: panel && !panel.hidden,
      sliders: ['masterVolume', 'sfxVolume', 'musicVolume'].filter((id) => document.getElementById(id)).length
    };
  });
  assert.equal(sound.open, true, 'sound panel should open');
  assert.equal(sound.sliders, 3, 'three volume sliders should exist');
  await page.keyboard.press('Escape');

  // 切英文后页脚/本地战绩文案跟随切换
  await page.locator('#langSelect').selectOption('en');
  await page.waitForTimeout(150);
  const enFoot = await page.locator('.site-foot').textContent();
  assert.match(enFoot, /China Direct Edition/, 'english footer should mention China Direct Edition');
  await page.locator('#langSelect').selectOption('zh');

  // 无任何 /api 请求与外部请求
  const apiRequests = requests.filter((r) => r.startsWith('/api/'));
  const externalRequests = requests.filter((r) => !r.startsWith('/'));
  assert.deepEqual(apiRequests, [], 'cn-direct build must not call /api');
  assert.deepEqual(externalRequests, [], 'cn-direct build must not call external resources');
  assert.deepEqual(consoleErrors, [], 'no console/page errors');

  console.log('CN_DIRECT_SMOKE_PASS', JSON.stringify({ revealed, requests, boot: { accountDisplay: boot.accountDisplay, footer: boot.footer }, records: { lead: records.lead, note: records.note }, sound }));
}

main().catch((err) => { console.error('CN_DIRECT_SMOKE_FAIL', err && err.stack || err); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close().catch(() => {});
  server.close();
});