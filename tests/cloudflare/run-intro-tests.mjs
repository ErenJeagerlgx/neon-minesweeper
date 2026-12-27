// 载入动画「六技能集结 · 矩阵启动」专项回归（本地静态服务 + 构建后的 dist/index.html + Headless Edge）
// 覆盖：默认至少 5 秒、按真实加载进程等待且最多 +3 秒、跳过（点击 / Esc）、?intro=0 绕过、
//       中英文文案、桌面 / 手机 / 横屏多端布局不裁切、手机端独立登场顺序（先无伤猜测，再不死之身）。
// 前置：先执行 node scripts/build-site.mjs（npm test 会自动构建）。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const distIndex = path.join(root, 'dist/index.html');
if (!fs.existsSync(distIndex)) throw new Error('dist/index.html missing; run node scripts/build-site.mjs first');
const SERVE_FILE = fs.readFileSync(distIndex);
const ORDER_DESKTOP = ['boom', 'immortal', 'guess', 'revive', 'skyeye', 'sweep'];
const ORDER_MOBILE = ['boom', 'guess', 'immortal', 'revive', 'skyeye', 'sweep'];
const reportPath = path.join(root, 'tests/cloudflare/intro-report.json');

function findBrowser() {
  const c = [process.env.NEON_BROWSER_PATH, 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'];
  for (const p of c) if (p && fs.existsSync(p)) return p;
  throw new Error('No Edge/Chrome executable found');
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname === '/' || u.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(SERVE_FILE); return;
  }
  res.writeHead(404); res.end('not found');
});
const results = [];
async function run(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log('PASS', name); }
  catch (err) { results.push({ name, ok: false, ms: Date.now() - t0, error: String(err && err.stack || err) }); console.error('FAIL', name, String(err && err.message || err).split('\n')[0]); throw err; }
}
const INIT_REVEAL_LOG = () => {
  window.__niRevealLog = [];
  document.addEventListener('DOMContentLoaded', () => {
    const cast = document.getElementById('niCast');
    if (!cast) return;
    const record = () => {
      cast.querySelectorAll('.ni-slot.on').forEach((el) => {
        const id = el.dataset.char;
        if (id && !window.__niRevealLog.includes(id)) window.__niRevealLog.push(id);
      });
    };
    new MutationObserver(record).observe(cast, { subtree: true, attributes: true, attributeFilter: ['class'] });
    record();
  });
};
const INIT_LANG_EN = () => {
  try { localStorage.setItem('neon-minesweeper-lang-v1', 'en'); } catch (e) {}
};
const INIT_DECODE_DELAY = (ms) => {
  const orig = HTMLImageElement.prototype.decode;
  HTMLImageElement.prototype.decode = function () {
    if (this.classList && this.classList.contains('ni-art')) {
      return new Promise((resolve, reject) => setTimeout(() => {
        try { Promise.resolve(orig.call(this)).then(resolve, reject); } catch (e) { reject(e); }
      }, ms));
    }
    return orig.call(this);
  };
};
const INIT_BLOCK_FONTS = () => {
  // 模拟字体/就绪信号长期不返回：验证 PAUSE_CAP_MS=3000 到点强制放行
  try { Object.defineProperty(Document.prototype, 'fonts', { configurable: true, get() { return { ready: new Promise(() => {}) }; } }); } catch (e) { window.__niBlockFontsErr = String(e); }
};
const snapshot = (page) => page.evaluate(() => window.NeonMines && window.NeonMines.introSnapshot());
const waitDone = (page, timeout = 11000) => page.waitForFunction(() => {
  const s = window.NeonMines && window.NeonMines.introSnapshot && window.NeonMines.introSnapshot();
  return s && s.state === 'done';
}, null, { timeout });
const layoutRects = (page) => page.evaluate(() => {
  const rect = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
  const slots = Array.from(document.querySelectorAll('#niCast .ni-slot')).map((s) => ({ id: s.dataset.char, rect: rect(s), img: rect(s.querySelector('.ni-art')) }));
  return { vw: window.innerWidth, vh: window.innerHeight, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, status: rect(document.querySelector('#niStatusLine')), brand: rect(document.querySelector('.ni-brand')), foot: rect(document.querySelector('.ni-foot')), track: rect(document.querySelector('#niTrack')), slots };
});
function assertCastLayout(pos, expectedOrder, label, opts = {}) {
  assert.equal(pos.slots.length, 6, `${label}: six slots`);
  for (const item of pos.slots) {
    assert.ok(item.img.l >= -1.5 && item.img.r <= pos.vw + 1.5, `${label} ${item.id}: horizontal clip l=${item.img.l.toFixed(1)} r=${item.img.r.toFixed(1)} vw=${pos.vw}`);
    if (opts.artTop === false) {
      // 竖屏 3×2 网格中图片素材带透明上边距并做整体比例放大，按槽位边界校验不覆盖顶栏
      assert.ok(item.rect.t >= pos.status.b - 1.5, `${label} ${item.id}: slot overlaps header slotTop=${item.rect.t.toFixed(1)} statusBottom=${pos.status.b.toFixed(1)}`);
    } else {
      assert.ok(item.img.t >= pos.status.b - 1.5, `${label} ${item.id}: overlaps header artTop=${item.img.t.toFixed(1)} statusBottom=${pos.status.b.toFixed(1)}`);
    }
    assert.ok(item.img.b <= pos.track.t + 1.5, `${label} ${item.id}: overlaps progress artBottom=${item.img.b.toFixed(1)} trackTop=${pos.track.t.toFixed(1)}`);
    assert.ok(item.rect.b <= pos.foot.b + 1.5, `${label} ${item.id}: tag below footer`);
  }
  const sorted = pos.slots.slice().sort((a, b) => {
    const dy = a.rect.t - b.rect.t;
    if (Math.abs(dy) > Math.max(8, a.rect.h * 0.3)) return dy;
    return a.rect.l - b.rect.l;
  }).map((s) => s.id);
  assert.deepEqual(sorted, expectedOrder, `${label}: visual slot order`);
  assert.ok(pos.sw <= pos.cw + 1, `${label}: horizontal overflow scrollWidth=${pos.sw} clientWidth=${pos.cw}`);
}

let browser;
async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const BASE = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const open = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 800 }, locale: 'zh-CN', hasTouch: !!opts.mobile, isMobile: !!opts.mobile });
    if (opts.revealLog) await ctx.addInitScript(INIT_REVEAL_LOG);
    if (opts.langEn) await ctx.addInitScript(INIT_LANG_EN);
    if (opts.delayDecode) await ctx.addInitScript(INIT_DECODE_DELAY, opts.delayDecode);
    if (opts.blockFonts) await ctx.addInitScript(INIT_BLOCK_FONTS);
    return ctx;
  };

  await run('01 绕过参数：?intro=0 不显示载入层、不锁滚动、游戏 UI 立即可用', async () => {
    const ctx = await open({});
    const page = await ctx.newPage();
    await page.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' });
    const st = await page.evaluate(() => ({
      hasRoot: !!document.getElementById('neonIntro'),
      lock: document.documentElement.classList.contains('ni-lock'),
      ds: document.documentElement.dataset.neonIntro,
      snap: window.NeonMines && window.NeonMines.introSnapshot && window.NeonMines.introSnapshot(),
      cells: document.querySelectorAll('#board .cell').length,
      nm: !!(window.NeonMines && window.NeonMines.startNewGame)
    }));
    assert.equal(st.hasRoot, false, 'loader root removed');
    assert.equal(st.lock, false, 'no scroll lock');
    assert.equal(st.ds, 'skipped');
    assert.equal(st.snap && st.snap.state, 'skipped');
    assert.ok(st.nm, 'game API ready');
    assert.ok(st.cells > 0, 'board rendered');
    await ctx.close();
  });

  await run('02 桌面默认：进度条 + 动态角色 ≥5 秒、实际加载无阻塞、六角色桌面顺序、结算后完全清理', async () => {
    const ctx = await open({ revealLog: true });
    const page = await ctx.newPage();
    const pageErrors = [];
    const requests = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('request', (r) => requests.push(r.url()));
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(320);
    const early = await page.evaluate(() => {
      const root = document.getElementById('neonIntro');
      const fill = document.getElementById('niFill');
      const art = Array.from(document.querySelectorAll('#niCast .ni-art'));
      const srcs = art.map((im) => im.getAttribute('src') || '');
      return {
        root: !!root, lock: document.documentElement.classList.contains('ni-lock'),
        state: window.NeonMines.introSnapshot(),
        pct: document.getElementById('niPct') ? document.getElementById('niPct').textContent : '',
        fillW: fill ? fill.getBoundingClientRect().width : 0,
        trackW: document.getElementById('niTrack') ? document.getElementById('niTrack').getBoundingClientRect().width : 0,
        particles: document.querySelectorAll('#niParticles .ni-particle').length,
        slots: document.querySelectorAll('#niCast .ni-slot').length,
        artOk: art.length === 6 && art.every((im) => im.complete && im.naturalWidth === 720 && im.naturalHeight === 1080),
        artSame: srcs.length === 6 && srcs.every((s) => s.startsWith('data:image/webp;base64,')) && new Set(srcs).size === 6,
        fixed: root ? getComputedStyle(root).position : ''
      };
    });
    assert.equal(early.root, true, 'loader present at 320ms');
    assert.equal(early.lock, true, 'scroll locked while loading');
    assert.equal(early.fixed, 'fixed', 'loader covers viewport');
    assert.equal(early.state.state, 'running');
    assert.equal(early.state.minTotalMs >= 5000, true, 'minimum total duration >= 5000ms');
    assert.equal(early.state.pauseCapMs, 3000, 'real-load extension cap is 3s');
    assert.equal(early.slots, 6);
    assert.ok(early.artOk, 'six role textures loaded (720x1080)');
    assert.ok(early.artSame, 'six distinct embedded webp textures reused without extra assets');
    assert.ok(requests.every((u) => u.startsWith(BASE)), 'no external network requests during intro: ' + requests.filter((u) => !u.startsWith(BASE)).join(', '));
    assert.ok(early.particles > 0, 'particles rendered');
    const pct1 = parseInt(early.pct, 10);
    assert.ok(pct1 > 0 && pct1 < 100, `progress in motion early pct=${early.pct}`);
    assert.ok(early.fillW > 0 && early.fillW < early.trackW, 'progress fill grows');
    await page.waitForTimeout(720);
    const mid = await page.evaluate(() => ({
      pct: parseInt(document.getElementById('niPct').textContent, 10),
      fillW: document.getElementById('niFill').getBoundingClientRect().width,
      on: document.querySelectorAll('#niCast .ni-slot.on').length,
      state: window.NeonMines.introSnapshot().state
    }));
    assert.equal(mid.state, 'running');
    assert.ok(mid.pct > pct1, `progress advanced ${pct1} -> ${mid.pct}`);
    assert.ok(mid.fillW > early.fillW, 'fill width advanced');
    assert.ok(mid.on >= 1, 'skill characters start revealing during load');
    await page.waitForFunction(() => {
      const s = window.NeonMines && window.NeonMines.introSnapshot && window.NeonMines.introSnapshot();
      return !!(s && s.virtualT >= 3980 && document.getElementById('neonIntro'));
    }, null, { timeout: 6000 });
    const at100 = await page.evaluate(() => ({ snap: window.NeonMines.introSnapshot(), root: !!document.getElementById('neonIntro'), count: document.getElementById('niMetaCount').textContent, on: document.querySelectorAll('#niCast .ni-slot.on').length, fillW: document.getElementById('niFill').getBoundingClientRect().width, trackW: document.getElementById('niTrack').getBoundingClientRect().width, pct: document.getElementById('niPct').textContent }));
    assert.equal(at100.root, true, 'still visible at 100%');
    assert.equal(at100.pct, '100', 'progress label 100%');
    assert.ok(at100.snap.virtualT >= 3980, 'progress reaches 100% only after full timeline');
    assert.equal(at100.on, 6, 'all six characters online at 100%');
    assert.ok(at100.fillW >= at100.trackW - 4, `progress bar full fill=${at100.fillW} track=${at100.trackW}`);
    assert.ok(/6\s*\/\s*6/.test(at100.count), 'counter shows 6/6');
    await waitDone(page);
    const end = await page.evaluate(() => ({
      snap: window.NeonMines.introSnapshot(),
      hasRoot: !!document.getElementById('neonIntro'),
      lock: document.documentElement.classList.contains('ni-lock'),
      ds: document.documentElement.dataset.neonIntro,
      revealLog: window.__niRevealLog,
      cells: document.querySelectorAll('#board .cell').length
    }));
    assert.equal(end.snap.state, 'done');
    assert.equal(end.snap.skipped, false);
    assert.equal(end.snap.forced, false, 'no forced release on normal load');
    assert.ok(end.snap.finishedElapsedMs >= 5000, `animation lasted >=5s (${end.snap.finishedElapsedMs}ms)`);
    assert.ok(end.snap.finishedElapsedMs <= end.snap.minTotalMs + 2200, `normal load not artificially long (${end.snap.finishedElapsedMs}ms)`);
    assert.deepEqual(end.snap.revealOrder, ORDER_DESKTOP);
    assert.deepEqual(end.revealLog, ORDER_DESKTOP, 'actual DOM reveal order desktop');
    assert.equal(end.hasRoot, false, 'loader removed after finish');
    assert.equal(end.lock, false, 'scroll lock cleared');
    assert.equal(end.ds, 'done');
    assert.ok(end.cells > 0, 'game board present after intro');
    assert.deepEqual(pageErrors, [], 'no page errors');
    assert.ok(end.snap.real.ui && end.snap.real.init && end.snap.real.skills && end.snap.real.board && end.snap.real.fonts && end.snap.real.ready, 'all real load milestones marked');
    await ctx.close();
  });

  await run('03 真实加载变慢（技能图片解码延迟 2s）：冻结进度等待并相应延长，不提前放行', async () => {
    const ctx = await open({ delayDecode: 2000 });
    const page = await ctx.newPage();
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const s = window.NeonMines && window.NeonMines.introSnapshot && window.NeonMines.introSnapshot();
      return !!(s && s.state === 'running' && !s.real.skills && s.pausedMs >= 300);
    }, null, { timeout: 4000 });
    const mid = await snapshot(page);
    assert.equal(mid.state, 'running');
    assert.equal(mid.real.skills, false, 'skills still loading during pause');
    assert.ok(mid.pausedMs >= 300 && mid.pausedMs < 3000, `paused waiting for real skills load pausedMs=${mid.pausedMs}`);
    assert.equal(mid.forced, false);
    await waitDone(page, 12000);
    const end = await snapshot(page);
    assert.equal(end.state, 'done');
    assert.equal(end.forced, false, 'released by real load before cap');
    assert.ok(end.pausedMs >= 300 && end.pausedMs < 3000, `pausedMs=${end.pausedMs}`);
    assert.ok(end.finishedElapsedMs >= end.minTotalMs + 250, `extended by real load (${end.finishedElapsedMs}ms)`);
    assert.ok(end.finishedElapsedMs <= end.minTotalMs + 3000, `never exceeds base + 3s (${end.finishedElapsedMs}ms)`);
    assert.equal(await page.locator('#neonIntro').count(), 0);
    await ctx.close();
  });

  await run('04 就绪信号长期缺失：冻结进度最多只多等 3 秒，到点强制放行并正常退场', async () => {
    const ctx = await open({ blockFonts: true });
    const page = await ctx.newPage();
    const t0 = Date.now();
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const s = window.NeonMines && window.NeonMines.introSnapshot && window.NeonMines.introSnapshot();
      return !!(s && s.state === 'running' && s.pausedMs >= 1200 && !s.real.ready);
    }, null, { timeout: 8000 });
    const mid = await snapshot(page);
    assert.equal(mid.real.fonts, false, 'ready gate blocked by pending fonts');
    assert.equal(mid.real.ready, false, 'ready stays false while paused');
    assert.equal(mid.forced, false, 'not forced before cap');
    await waitDone(page, 12000);
    const end = await snapshot(page);
    const wall = Date.now() - t0;
    assert.equal(end.state, 'done');
    assert.equal(end.forced, true, 'forced release after reaching 3s cap');
    assert.equal(end.pausedMs, 3000, `pause capped at 3000ms (${end.pausedMs})`);
    assert.ok(end.finishedElapsedMs <= end.minTotalMs + 3000 + 450, `base + max 3s cap (${end.finishedElapsedMs}ms, min ${end.minTotalMs})`);
    assert.ok(end.finishedElapsedMs >= end.minTotalMs + 1800, `did wait extra time (${end.finishedElapsedMs}ms)`);
    assert.ok(wall < 9500, `watchdog/finish completed (${wall}ms)`);
    assert.equal(await page.locator('#neonIntro').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('ni-lock')), false);
    await ctx.close();
  });

  await run('05 跳过：点击任意位置与 Esc 均立即结束并清理，不影响后续游戏 UI', async () => {
    for (const mode of ['click', 'esc']) {
      const ctx = await open({});
      const page = await ctx.newPage();
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(900);
      const before = await snapshot(page);
      assert.equal(before.state, 'running');
      const tSkip = Date.now();
      if (mode === 'click') await page.mouse.click(640, 400); else await page.keyboard.press('Escape');
      await waitDone(page, 3000);
      const end = await snapshot(page);
      const took = Date.now() - tSkip;
      assert.equal(end.skipped, true, mode + ' marked skipped');
      assert.ok(took < 1600, `${mode} skip exits fast (${took}ms)`);
      assert.ok(end.finishedElapsedMs < 2800, `${mode} skipped before full duration (${end.finishedElapsedMs}ms)`);
      assert.equal(await page.locator('#neonIntro').count(), 0, mode + ' loader removed');
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('ni-lock')), false);
      assert.ok(await page.evaluate(() => document.querySelectorAll('#board .cell').length > 0), mode + ' board ready');
      await ctx.close();
    }
  });

  await run('06 英文模式：载入层无中文，六角色与状态文案完整英文化', async () => {
    const ctx = await open({ langEn: true, revealLog: true });
    const page = await ctx.newPage();
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(420);
    const st = await page.evaluate(() => {
      const root = document.getElementById('neonIntro');
      return {
        snap: window.NeonMines.introSnapshot(),
        text: root ? root.innerText : '',
        aria: root ? root.getAttribute('aria-label') : ''
      };
    });
    assert.equal(st.snap.lang, 'en');
    assert.ok(st.text.includes('NEON MINESWEEPER'), 'english brand title');
    assert.ok(!/[\u3400-\u9fff]/.test(st.text), 'no CJK visible in intro (en): ' + st.text.replace(/\s+/g, ' ').slice(0, 160));
    assert.ok(!/[\u3400-\u9fff]/.test(st.aria || ''), 'aria label english');
    await page.waitForFunction(() => document.querySelectorAll('#niCast .ni-slot.on').length === 6, null, { timeout: 5000 });
    const enFull = await page.evaluate(() => document.getElementById('neonIntro').innerText);
    assert.ok(!/[\u3400-\u9fff]/.test(enFull), 'no CJK visible at 6/6 (en)');
    assert.ok(/6\s*\/\s*6\s+UNITS\s+ONLINE|ALL SIX UNITS ONLINE|MINEFIELD READY|LOAD COMPLETE/.test(enFull), 'english completion copy');
    await waitDone(page);
    const end = await page.evaluate(() => ({ snap: window.NeonMines.introSnapshot(), log: window.__niRevealLog }));
    assert.equal(end.snap.state, 'done');
    assert.equal(end.snap.lang, 'en');
    assert.ok(end.snap.finishedElapsedMs >= 5000, 'en duration >=5s');
    assert.deepEqual(end.log, ORDER_DESKTOP);
    await ctx.close();
  });

  await run('07 手机竖屏 390×844：≥5 秒、先无伤猜测再不死之身、角色不裁切不遮挡', async () => {
    const ctx = await open({ viewport: { width: 390, height: 844 }, mobile: true, revealLog: true });
    const page = await ctx.newPage();
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    const early = await snapshot(page);
    assert.equal(early.layout, 'mobile');
    assert.deepEqual(early.revealOrder, ORDER_MOBILE, 'mobile timeline swaps guess before immortal');
    await page.waitForFunction(() => document.querySelectorAll('#niCast .ni-slot.on').length === 6, null, { timeout: 5200 });
    const pos = await layoutRects(page);
    assertCastLayout(pos, ORDER_MOBILE, '390x844', { artTop: false });
    await waitDone(page);
    const end = await page.evaluate(() => ({ snap: window.NeonMines.introSnapshot(), log: window.__niRevealLog, hasRoot: !!document.getElementById('neonIntro') }));
    assert.equal(end.snap.state, 'done');
    assert.ok(end.snap.finishedElapsedMs >= 5000, `mobile duration >=5s (${end.snap.finishedElapsedMs}ms)`);
    assert.equal(end.hasRoot, false);
    assert.deepEqual(end.log, ORDER_MOBILE, 'actual DOM reveal order mobile: guess then immortal');
    await ctx.close();
  });

  await run('08 手机横屏 667×375：先无伤猜测再不死之身、角色不裁切且不遮挡顶栏', async () => {
    const ctx = await open({ viewport: { width: 667, height: 375 }, mobile: true, revealLog: true });
    const page = await ctx.newPage();
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    assert.equal((await snapshot(page)).layout, 'mobile');
    await page.waitForFunction(() => document.querySelectorAll('#niCast .ni-slot.on').length === 6, null, { timeout: 5200 });
    const pos = await layoutRects(page);
    assertCastLayout(pos, ORDER_MOBILE, '667x375');
    await page.keyboard.press('Escape');
    await waitDone(page, 3000);
    assert.equal((await snapshot(page)).skipped, true);
    await ctx.close();
  });

  await run('09 横屏平板 1024×768：桌面顺序、角色不裁切且不遮挡顶栏/进度条', async () => {
    const ctx = await open({ viewport: { width: 1024, height: 768 }, revealLog: true });
    const page = await ctx.newPage();
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    const st = await snapshot(page);
    assert.equal(st.layout, 'desktop');
    await page.waitForFunction(() => document.querySelectorAll('#niCast .ni-slot.on').length === 6, null, { timeout: 5000 });
    const pos = await layoutRects(page);
    assertCastLayout(pos, ORDER_DESKTOP, '1024x768');
    await page.keyboard.press('Escape');
    await waitDone(page, 3000);
    await ctx.close();
  });

  await browser.close(); browser = null;
  const summary = { ok: true, ranAt: new Date().toISOString(), kind: 'loading intro regression (headless Edge + built dist/index.html)', tests: results };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2));
  console.log(`\nINTRO TESTS ALL PASS (${results.length} tests). Report: tests/cloudflare/intro-report.json`);
}
try { await main(); }
catch (err) {
  console.error('\nINTRO TESTS FAILED:', err && err.stack || err);
  try { fs.writeFileSync(reportPath, JSON.stringify({ ok: false, ranAt: new Date().toISOString(), tests: results, error: String(err && err.stack || err) }, null, 2)); } catch (e) {}
  if (browser) await browser.close().catch(() => {});
  server.close();
  process.exit(1);
}
server.close();