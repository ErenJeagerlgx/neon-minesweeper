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
  await page.goto(base + '/?intro=0', { waitUntil: 'domcontentloaded' });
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
      uploadHidden: (() => { const u = document.getElementById('unfinishedUploadBtn'); return !u || u.classList.contains('hidden') || getComputedStyle(u).display === 'none'; })(),
      footer: (document.querySelector('.site-foot') || {}).textContent || '',
      boardCells: document.querySelectorAll('#board .cell').length
    };
  });
  assert.equal(boot.disabled, true, 'Cloud.disabled should be true');
  assert.equal(boot.cloudAvailable, false, 'Cloud.available should be false');
  assert.equal(boot.cloudReady, true, 'Cloud.ready should be true');
  assert.equal(boot.accountDisplay, 'none', 'account button should be hidden');
  assert.equal(boot.uploadHidden, true, 'cloud upload button should stay hidden in cn-direct');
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

  // ---------- 国内直连版：本地未完成对局存档（多存档 / 无数量限制 / 刷新后恢复） ----------
  async function waitCloudReady(p) {
    await p.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true, null, { timeout: 20000 });
  }
  async function openLocalSaves() {
    if (!(await page.locator('#localSavesModal').evaluate((n) => n.classList.contains('hidden')))) return;
    await page.locator('#localSavesBtn').click();
    await page.waitForSelector('#localSavesModal:not(.hidden)', { timeout: 3000 });
  }
  async function closeLocalSaves() {
    if (await page.locator('#localSavesModal').evaluate((n) => n.classList.contains('hidden'))) return;
    await page.locator('#localSavesClose').click();
    await page.waitForSelector('#localSavesModal', { state: 'hidden', timeout: 3000 });
  }

  const saveBtnInfo = await page.evaluate(() => {
    const b = document.getElementById('localSavesBtn');
    return {
      visible: !!b && !b.classList.contains('hidden') && getComputedStyle(b).display !== 'none',
      text: b ? b.textContent : '',
      title: b ? b.title : ''
    };
  });
  assert.equal(saveBtnInfo.visible, true, 'local saves button should be visible in cn-direct');
  assert.match(saveBtnInfo.text, /本地存档/);
  assert.match(saveBtnInfo.title, /无数量上限/);

  // 准备一局有进度的技能模式困难 XL，记录可对比的状态
  const fixture = await page.evaluate(() => {
    const nm = window.NeonMines, S = nm.state;
    S.mode = 'skill'; S.difficulty = 'hard'; S.size = 'xl';
    nm.startNewGame('cn-local-saves-smoke');
    nm.handleLeftClick(14 * 28 + 14);
    for (let i = 0, guard = 0; i < S.cells.length && S.boom.chargeClicks < S.boom.threshold && guard < 900; i++, guard++) {
      if (S.status !== 'playing') break;
      if (S.cells[i].revealed || S.cells[i].mine) continue;
      nm.handleLeftClick(i);
    }
    if (S.status !== 'playing') throw new Error('round ended while preparing local save fixture');
    S.flagMode = true;
    nm.setZoom(1.25);
    S.clockStart = Date.now() - 83000;
    nm.syncAll();
    const snapshot = nm.cloud.serializeUnfinishedGame();
    if (!snapshot) throw new Error('serializeUnfinishedGame returned null');
    return {
      mode: S.mode, difficulty: S.difficulty, size: S.size, rows: S.rows, cols: S.cols, mines: S.totalMines,
      board: snapshot.board, skills: snapshot.skills, flagMode: S.flagMode, zoom: S.zoom,
      revealed: S.cells.filter((c) => c.revealed && !c.mine).length
    };
  });
  assert.ok(fixture.revealed > 0, 'fixture should have revealed safe cells');

  await openLocalSaves();
  const currentCard = await page.evaluate(() => ({
    summary: (document.getElementById('localSaveCurrentSummary') || {}).textContent || '',
    enabled: !(document.getElementById('localSaveNowBtn') || {}).disabled,
    empty: !!document.querySelector('#localSavesList .records-empty')
  }));
  assert.equal(currentCard.enabled, true, 'save current button should be enabled during an in-progress round');
  assert.match(currentCard.summary, /困难/);
  assert.match(currentCard.summary, /极限 XL/);
  assert.match(currentCard.summary, /技能模式/);
  assert.equal(currentCard.empty, true, 'local save list should start empty');

  // 连续保存 5 次：验证不设数量上限（每次生成独立存档）
  for (let i = 0; i < 5; i++) {
    await page.locator('#localSaveNowBtn').click();
    await page.waitForTimeout(60);
  }
  const savedFive = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('neon-minesweeper-local-saves-v1') || '[]');
    return {
      count: raw.length,
      items: document.querySelectorAll('#localSavesList .local-save-item').length,
      uniqueIds: new Set(raw.map((e) => e.id)).size,
      btn: document.getElementById('localSavesBtn').textContent,
      countLabel: document.getElementById('localSavesCount').textContent
    };
  });
  assert.equal(savedFive.count, 5, 'five saves should be stored without any cap');
  assert.equal(savedFive.items, 5, 'five save rows should be listed');
  assert.equal(savedFive.uniqueIds, 5, 'each save should have a unique id');
  assert.match(savedFive.btn, /5/);
  assert.match(savedFive.countLabel, /5/);
  await closeLocalSaves();

  // 另开一局普通模式入门 M，保存后刷新页面，验证启动时自动读取本地存档列表
  await page.evaluate(() => {
    const nm = window.NeonMines, S = nm.state;
    S.mode = 'normal'; S.difficulty = 'easy'; S.size = 'm';
    nm.startNewGame('cn-local-easy-m');
    nm.handleLeftClick(0);
    S.clockStart = Date.now() - 42000;
    nm.syncAll();
  });
  await openLocalSaves();
  await page.locator('#localSaveNowBtn').click();
  await page.waitForTimeout(100);
  const savedSix = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('neon-minesweeper-local-saves-v1') || '[]');
    return { count: raw.length, newest: raw[0] && raw[0].game ? { mode: raw[0].game.mode, difficulty: raw[0].game.difficulty, size: raw[0].game.size } : null };
  });
  assert.equal(savedSix.count, 6);
  assert.deepEqual(savedSix.newest, { mode: 'normal', difficulty: 'easy', size: 'm' });
  await closeLocalSaves();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitCloudReady(page);
  await page.waitForSelector('#localSavesModal:not(.hidden)', { timeout: 6000 });
  const bootList = await page.evaluate(() => ({
    title: document.getElementById('localSavesTitle').textContent,
    items: document.querySelectorAll('#localSavesList .local-save-item').length,
    btn: document.getElementById('localSavesBtn').textContent,
    firstTitle: (document.querySelector('#localSavesList .local-save-title') || {}).textContent || '',
    firstMeta: (document.querySelector('#localSavesList .local-save-meta') || {}).textContent || ''
  }));
  assert.equal(bootList.items, 6, 'all six local saves should be listed after reopening the page');
  assert.match(bootList.btn, /6/);
  assert.match(bootList.firstTitle, /入门 · 标准 M/);
  assert.match(bootList.firstMeta, /普通模式/);

  // 点击最新存档「继续此局」：恢复普通模式入门 M 与 42 秒用时
  await page.locator('#localSavesList .local-save-item').first().locator('.local-save-load-btn').click();
  await page.waitForSelector('#localSavesModal', { state: 'hidden', timeout: 4000 });
  const restoredEasy = await page.evaluate(() => {
    const S = window.NeonMines.state;
    return { mode: S.mode, difficulty: S.difficulty, size: S.size, status: S.status, elapsed: S.elapsed, rows: S.rows, cols: S.cols, mines: S.totalMines };
  });
  assert.equal(restoredEasy.mode, 'normal');
  assert.equal(restoredEasy.difficulty, 'easy');
  assert.equal(restoredEasy.size, 'm');
  assert.equal(restoredEasy.status, 'playing');
  assert.ok(restoredEasy.elapsed >= 42 && restoredEasy.elapsed <= 48, 'restored elapsed time should continue from 42s, got ' + restoredEasy.elapsed);

  // 改变当前对局（切换标记模式）后读取较早的技能模式 XL 存档：当前对局应自动存成新的本地存档
  await page.keyboard.press('f');
  await page.waitForTimeout(80);
  await openLocalSaves();
  const beforeSwitch = await page.evaluate(() => JSON.parse(localStorage.getItem('neon-minesweeper-local-saves-v1') || '[]').length);
  await page.locator('#localSavesList .local-save-item').last().locator('.local-save-load-btn').click();
  await page.waitForSelector('#localSavesModal', { state: 'hidden', timeout: 4000 });
  const afterSwitch = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('neon-minesweeper-local-saves-v1') || '[]');
    const S = window.NeonMines.state;
    return {
      count: raw.length,
      newest: raw[0] ? { mode: raw[0].game.mode, difficulty: raw[0].game.difficulty, size: raw[0].game.size, flagMode: raw[0].game.flagMode } : null,
      state: { mode: S.mode, difficulty: S.difficulty, size: S.size, rows: S.rows, cols: S.cols, mines: S.totalMines, status: S.status, board: S.cells.map((c) => (c.mine ? 1 : 0) + (c.revealed ? 2 : 0) + (c.flagged ? 4 : 0) + (c.knownMine ? 8 : 0) + (c.bySkill ? 16 : 0) + (c.boom ? 32 : 0) + (c.rebirth ? 64 : 0) + (c.reviveCounted ? 128 : 0)).map((b) => b.toString(16).padStart(2, '0')).join(''), skills: window.NeonMines.cloud.serializeUnfinishedGame().skills, elapsed: S.elapsed, flagMode: S.flagMode, zoom: S.zoom }
    };
  });
  assert.equal(afterSwitch.count, beforeSwitch + 1, 'current round should be auto-saved before loading another save');
  assert.equal(afterSwitch.newest.mode, 'normal');
  assert.equal(afterSwitch.newest.flagMode, true, 'auto-saved current round should keep toggled flag mode');
  assert.equal(afterSwitch.state.mode, 'skill');
  assert.equal(afterSwitch.state.difficulty, 'hard');
  assert.equal(afterSwitch.state.size, 'xl');
  assert.equal(afterSwitch.state.rows, 28);
  assert.equal(afterSwitch.state.cols, 28);
  assert.equal(afterSwitch.state.mines, 137);
  assert.equal(afterSwitch.state.status, 'playing');
  assert.equal(afterSwitch.state.board, fixture.board, 'restored board must match saved snapshot exactly');
  assert.deepEqual(afterSwitch.state.skills, fixture.skills, 'restored skill states must match saved snapshot');
  assert.equal(afterSwitch.state.flagMode, true);
  assert.equal(afterSwitch.state.zoom, 1.25);
  assert.ok(afterSwitch.state.elapsed >= 83 && afterSwitch.state.elapsed <= 90, 'restored XL elapsed time should continue from 83s, got ' + afterSwitch.state.elapsed);

  // 双语切换与移动端弹窗适配
  await page.locator('#langSelect').selectOption('en');
  await page.waitForTimeout(120);
  await openLocalSaves();
  const enModal = await page.evaluate(() => ({
    title: document.getElementById('localSavesTitle').textContent,
    saveBtn: document.getElementById('localSaveNowBtn').textContent,
    btn: document.getElementById('localSavesBtn').textContent,
    items: document.querySelectorAll('#localSavesList .local-save-item').length
  }));
  assert.equal(enModal.title, 'Local Saves');
  assert.equal(enModal.saveBtn, 'Save Current Round');
  assert.match(enModal.btn, /Local Saves/);
  assert.equal(enModal.items, 7);
  await closeLocalSaves();
  await page.locator('#langSelect').selectOption('zh');
  await page.waitForTimeout(120);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(120);
  await openLocalSaves();
  const mobile = await page.evaluate(() => {
    const modal = document.querySelector('#localSavesModal .modal');
    const rect = modal.getBoundingClientRect();
    return {
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      left: rect.left, right: rect.right, top: rect.top, width: window.innerWidth, height: window.innerHeight
    };
  });
  assert.equal(mobile.docOverflow, false, 'mobile local saves modal must not overflow horizontally');
  assert.ok(mobile.left >= -1 && mobile.right <= mobile.width + 1, 'mobile local saves modal should stay inside viewport');
  await page.locator('#localSavesClose').click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(120);

  // 删除单个存档与两步确认清空；清空后刷新不再自动弹窗
  await openLocalSaves();
  const countBeforeDelete = await page.evaluate(() => JSON.parse(localStorage.getItem('neon-minesweeper-local-saves-v1') || '[]').length);
  await page.locator('#localSavesList .local-save-del-btn').first().click();
  await page.waitForTimeout(100);
  const afterDelete = await page.evaluate(() => ({
    count: JSON.parse(localStorage.getItem('neon-minesweeper-local-saves-v1') || '[]').length,
    items: document.querySelectorAll('#localSavesList .local-save-item').length
  }));
  assert.equal(afterDelete.count, countBeforeDelete - 1, 'delete should remove one save');
  assert.equal(afterDelete.items, afterDelete.count);
  await page.locator('#localSavesClearAllBtn').click();
  await page.waitForTimeout(80);
  const confirmText = await page.locator('#localSavesClearAllBtn').textContent();
  assert.match(confirmText, /确认清空/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('neon-minesweeper-local-saves-v1') || '[]').length), afterDelete.count, 'first clear click should only ask for confirmation');
  await page.locator('#localSavesClearAllBtn').click();
  await page.waitForTimeout(100);
  const cleared = await page.evaluate(() => ({
    stored: JSON.parse(localStorage.getItem('neon-minesweeper-local-saves-v1') || '[]').length,
    items: document.querySelectorAll('#localSavesList .local-save-item').length,
    empty: !!document.querySelector('#localSavesList .records-empty'),
    btn: document.getElementById('localSavesBtn').textContent
  }));
  assert.equal(cleared.stored, 0);
  assert.equal(cleared.items, 0);
  assert.equal(cleared.empty, true);
  assert.equal(cleared.btn, '💾 本地存档');
  await closeLocalSaves();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitCloudReady(page);
  await page.waitForTimeout(700);
  const afterClearedReload = await page.evaluate(() => ({
    modalHidden: document.getElementById('localSavesModal').classList.contains('hidden'),
    btn: document.getElementById('localSavesBtn').textContent,
    stored: JSON.parse(localStorage.getItem('neon-minesweeper-local-saves-v1') || '[]').length
  }));
  assert.equal(afterClearedReload.modalHidden, true, 'no auto-open after all local saves are cleared');
  assert.equal(afterClearedReload.btn, '💾 本地存档');
  assert.equal(afterClearedReload.stored, 0);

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