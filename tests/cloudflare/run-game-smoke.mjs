// 游戏前端基础回归（25 组棋盘配置 / 技能模式面板 / 5000 格 XXL / 特效资产 / 移动端布局）
// 这是“游戏前端烟测”，不等于穷尽全部技能交互；结果写入 tests/cloudflare/game-smoke-report.json。
// 前置：本地 Worker 127.0.0.1:8787 运行中；先执行 node scripts/build-site.mjs。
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
const SITE_PORT = 8791, API_PORT = 8787;
const BASE = `http://127.0.0.1:${SITE_PORT}`;
const MATRIX = {
  easy:   { s: [8, 8, 7],   m: [9, 9, 10],   l: [11, 11, 14], xl: [13, 13, 20], xxl: [50, 100, 617] },
  junior: { s: [10, 10, 14], m: [12, 12, 20], l: [14, 14, 29], xl: [17, 17, 39], xxl: [50, 100, 694] },
  mid:    { s: [14, 14, 29], m: [16, 16, 40], l: [19, 19, 58], xl: [22, 22, 78], xxl: [50, 100, 781] },
  hard:   { s: [17, 17, 51], m: [20, 20, 70], l: [24, 24, 101], xl: [28, 28, 137], xxl: [50, 100, 875] },
  hell:   { s: [20, 20, 79], m: [24, 24, 110], l: [29, 29, 158], xl: [34, 34, 216], xxl: [50, 100, 955] }
};
const DIFFS = ['easy', 'junior', 'mid', 'hard', 'hell'];
const SIZES = ['s', 'm', 'l', 'xl', 'xxl'];
function findBrowser() {
  const c = [process.env.NEON_BROWSER_PATH, 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'];
  for (const p of c) if (p && fs.existsSync(p)) return p;
  throw new Error('No Edge/Chrome executable found');
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, BASE);
  if (u.pathname.startsWith('/api/')) {
    const headers = { ...req.headers, host: `127.0.0.1:${API_PORT}` };
    const up = http.request({ host: '127.0.0.1', port: API_PORT, path: req.url, method: req.method, headers }, (r) => { res.writeHead(r.statusCode || 502, r.headers); r.pipe(res); });
    up.on('error', () => { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end('{"ok":false}'); });
    req.pipe(up); return;
  }
  if (u.pathname === '/' || u.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(fs.readFileSync(distIndex)); return;
  }
  res.writeHead(404); res.end('not found');
});
const results = [];
async function run(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log('PASS', name); }
  catch (err) { results.push({ name, ok: false, ms: Date.now() - t0, error: String(err && err.stack || err) }); console.error('FAIL', name, String(err && err.message || err).split('\n')[0]); throw err; }
}
let browser, page;
async function main() {
  await new Promise((resolve) => server.listen(SITE_PORT, '127.0.0.1', resolve));
  browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  page = await context.newPage();
  await page.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true, null, { timeout: 20000 });

  await run('01 25 组权威棋盘配置（5 难度 × 5 尺寸）行/列/雷数与棋盘 DOM 完全一致', async () => {
    for (const difficulty of DIFFS) for (const size of SIZES) {
      const [rows, cols, mines] = MATRIX[difficulty][size];
      await page.evaluate(({ difficulty, size }) => {
        const nm = window.NeonMines, S = nm.state;
        S.mode = 'normal'; S.difficulty = difficulty; S.size = size;
        nm.startNewGame('smoke');
      }, { difficulty, size });
      const st = await page.evaluate(() => {
        const S = window.NeonMines.state;
        return { rows: S.rows, cols: S.cols, totalMines: S.totalMines, totalCells: S.totalCells, cellsLen: S.cells.length, domCells: document.querySelectorAll('#board .cell').length, boardMode: S.mode };
      });
      assert.equal(st.rows, rows, `${difficulty}/${size} rows`); assert.equal(st.cols, cols, `${difficulty}/${size} cols`);
      assert.equal(st.totalMines, mines, `${difficulty}/${size} mines`); assert.equal(st.totalCells, rows * cols, `${difficulty}/${size} totalCells`);
      assert.equal(st.cellsLen, rows * cols); assert.equal(st.domCells, rows * cols, `${difficulty}/${size} dom cells`);
      assert.equal(st.boardMode, 'normal');
    }
  });

  await run('02 技能模式：困难/地狱显示技能面板；起死回生仅困难/地狱 + 极限 XL / 极端 XXL 生效', async () => {
    for (const difficulty of ['hard', 'hell']) {
      await page.evaluate((difficulty) => {
        const nm = window.NeonMines, S = nm.state;
        S.mode = 'skill'; S.difficulty = difficulty; S.size = 'm';
        nm.startNewGame('smoke');
      }, difficulty);
      await page.waitForTimeout(30);
      const st = await page.evaluate(() => ({
        mode: window.NeonMines.state.mode,
        panelHidden: document.querySelector('#skillPanel').classList.contains('hidden'),
        reviveHiddenM: document.querySelector('#reviveCard').classList.contains('hidden'),
        eligibleM: window.NeonMines.reviveSkillEligible(),
        boomExists: !!document.querySelector('#boomBtn'), sweepExists: !!document.querySelector('#sweepBtn'), guessExists: !!document.querySelector('#guessBtn'), immortalExists: !!document.querySelector('#immortalBtn'), skyEyeExists: !!document.querySelector('#skyEyeBtn')
      }));
      assert.equal(st.mode, 'skill'); assert.equal(st.panelHidden, false, `${difficulty} skill panel hidden`); assert.equal(st.reviveHiddenM, true); assert.equal(st.eligibleM, false);
      assert.ok(st.boomExists && st.sweepExists && st.guessExists && st.immortalExists && st.skyEyeExists);
      for (const size of ['xl', 'xxl']) {
        await page.evaluate(({ difficulty, size }) => {
          const nm = window.NeonMines, S = nm.state;
          S.mode = 'skill'; S.difficulty = difficulty; S.size = size;
          nm.startNewGame('smoke');
        }, { difficulty, size });
        await page.waitForTimeout(50);
        const big = await page.evaluate(() => ({
          eligible: window.NeonMines.reviveSkillEligible(),
          reviveVisible: !document.querySelector('#reviveCard').classList.contains('hidden'),
          panelHidden: document.querySelector('#skillPanel').classList.contains('hidden'),
          domCells: document.querySelectorAll('#board .cell').length
        }));
        assert.equal(big.eligible, true); assert.equal(big.reviveVisible, true); assert.equal(big.panelHidden, false);
        const expectedCells = size === 'xxl' ? 5000 : (difficulty === 'hell' ? 34 * 34 : 28 * 28);
        assert.equal(big.domCells, expectedCells);
      }
    }
  });

  await run('03 5000 格 XXL 棋盘（100×50）渲染与页面状态正常', async () => {
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 'xxl';
      nm.startNewGame('smoke');
    });
    const st = await page.evaluate(() => ({
      rows: window.NeonMines.state.rows, cols: window.NeonMines.state.cols, totalCells: window.NeonMines.state.totalCells,
      domCells: document.querySelectorAll('#board .cell').length, totalMines: window.NeonMines.state.totalMines,
      boardVisible: !!document.querySelector('#board'), width: window.NeonMines.state.cols
    }));
    assert.equal(st.rows, 50); assert.equal(st.cols, 100); assert.equal(st.totalCells, 5000); assert.equal(st.domCells, 5000); assert.equal(st.totalMines, 617); assert.equal(st.boardVisible, true);
  });

  await run('04 技能/粒子/动画资产保留：关键帧数量、FX 接口与粒子触发存在', async () => {
    const st = await page.evaluate(() => {
      let keyframes = 0;
      for (const sheet of Array.from(document.styleSheets)) {
        try { for (const rule of Array.from(sheet.cssRules || [])) if (rule.type === CSSRule.KEYFRAMES_RULE) keyframes++; } catch (e) { /* ignore */ }
      }
      const nm = window.NeonMines;
      const cell = document.querySelector('#board .cell');
      if (cell && typeof nm.FX.sparkCard === 'function') nm.FX.sparkCard(cell);
      return { keyframes, fxFns: ['boomAt', 'sparkCard', 'floatText', 'reviveAt', 'sweepRow', 'guessResolve'].every((k) => typeof nm.FX[k] === 'function'), fxCountAfter: nm.fxCount(), cells: document.querySelectorAll('#board .cell').length };
    });
    assert.ok(st.keyframes >= 45, 'CSS keyframes should be preserved, got ' + st.keyframes);
    assert.equal(st.fxFns, true);
    assert.ok(st.fxCountAfter >= 0);
  });

  await run('05 对局结束记录写入本地游客历史（无云端账号时不丢本地数据）', async () => {
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('smoke');
      S.elapsed = 9;
      nm.recordFinishedGame('won');
    });
    const st = await page.evaluate(() => {
      const raw = localStorage.getItem('neon-minesweeper-history-v1') || '[]';
      return JSON.parse(raw).length;
    });
    assert.ok(st >= 1);
  });

  await run('06 移动端 390×844 首页与棋盘布局不超出视口', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
    const p = await ctx.newPage();
    await p.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true, null, { timeout: 20000 });
    const st = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, cells: document.querySelectorAll('#board .cell').length }));
    assert.ok(st.cells > 0);
    assert.ok(st.sw <= st.cw + 2, `mobile horizontal overflow: scrollWidth=${st.sw} clientWidth=${st.cw}`);
    await p.screenshot({ path: path.join(shotDir, 'game-smoke-mobile-home.png') });
    await ctx.close();
  });

  await context.close();
  await browser.close(); browser = null;
  const summary = { ok: true, ranAt: new Date().toISOString(), base: BASE, kind: 'local browser game smoke (headless Edge + built dist, API proxy to local wrangler dev)', tests: results };
  fs.writeFileSync(path.join(root, 'tests/cloudflare/game-smoke-report.json'), JSON.stringify(summary, null, 2));
  console.log(`\nGAME SMOKE ALL PASS (${results.length} tests). Report: tests/cloudflare/game-smoke-report.json`);
}
try { await main(); }
catch (err) {
  console.error('\nGAME SMOKE FAILED:', err && err.stack || err);
  fs.writeFileSync(path.join(root, 'tests/cloudflare/game-smoke-report.json'), JSON.stringify({ ok: false, ranAt: new Date().toISOString(), tests: results, error: String(err && err.stack || err) }, null, 2));
  if (browser) await browser.close().catch(() => {});
  server.close();
  process.exit(1);
}
server.close();