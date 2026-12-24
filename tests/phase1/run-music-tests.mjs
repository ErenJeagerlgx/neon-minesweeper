// 背景音乐与声音控制器专项测试（本地静态服务器 + Edge/Chrome headless）
// 覆盖：默认 UI、三路音量拖动与持久化、BGM 启动与持续调度、独立音量缩放、静音暂停恢复、双语与多端布局、真实 AudioContext 烟测
// 运行：node tests/phase1/run-music-tests.mjs [--out <report.json>]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { performance as nodePerf } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const argOf = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
const label = argOf('--label') || process.env.MUSIC_TEST_LABEL || 'music-volume';
const outPath = path.resolve(root, argOf('--out') || process.env.MUSIC_TEST_OUT || 'tests/phase1/evidence/music-volume-report.json');
const distIndex = path.resolve(root, argOf('--dist') || 'dist/index.html');
if (!fs.existsSync(distIndex)) throw new Error('dist/index.html 不存在，请先执行 npm run build:site');
const sourceHtml = fs.readFileSync(distIndex, 'utf8');
const HOOK_ANCHOR = 'window.NeonMines = Object.freeze({';
if (!sourceHtml.includes(HOOK_ANCHOR)) throw new Error('未找到 window.NeonMines 测试锚点');
const servedHtml = sourceHtml.replace(HOOK_ANCHOR, 'window.__phase1AudioFX = AudioFX;\n' + HOOK_ANCHOR);

function findBrowser() {
  const candidates = [
    process.env.NEON_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean);
  for (const p of candidates) if (fs.existsSync(p)) return p;
  throw new Error('未找到 Edge/Chrome 可执行文件');
}

const MOCK_INIT = `(() => {
  const round = (v, digits) => { const k = Math.pow(10, digits == null ? 4 : digits); return Math.round(Number(v) * k) / k; };
  const probe = { contexts: 0, events: [], seq: 0, paused: false, reset() { this.contexts = 0; this.events = []; this.seq = 0; }, snapshot() { return { contexts: this.contexts, events: this.events.slice() }; } };
  window.__audioProbe = probe;
  function rec(ev) { if (!probe.paused) probe.events.push(ev); }
  class MockAudioContext {
    constructor() {
      this.state = 'running'; this.sampleRate = 44100; this.destination = { __dest: true };
      this._t0 = performance.now(); probe.contexts++; rec({ k: 'createContext' });
    }
    get currentTime() { return (performance.now() - this._t0) / 1000; }
    resume() { rec({ k: 'resume' }); this.state = 'running'; return Promise.resolve(); }
    createOscillator() {
      const id = ++probe.seq;
      rec({ k: 'create', type: 'oscillator', id });
      return {
        type: 'sine',
        frequency: {
          setValueAtTime(v, t) { rec({ k: 'param', id, param: 'freq', op: 'set', v: round(v), t: round(t, 5) }); },
          exponentialRampToValueAtTime(v, t) { rec({ k: 'param', id, param: 'freq', op: 'exp', v: round(v), t: round(t, 5) }); }
        },
        connect(dest) { rec({ k: 'connect', from: id, to: dest && dest.__dest ? 'dest' : (dest && dest.__id) || '?' }); return dest; },
        start(t) { rec({ k: 'start', id, t: round(t, 5) }); },
        stop(t) { rec({ k: 'stop', id, t: round(t, 5) }); }
      };
    }
    createGain() {
      const id = ++probe.seq;
      rec({ k: 'create', type: 'gain', id });
      return {
        __id: id,
        gain: {
          value: 1,
          setValueAtTime(v, t) { this.value = v; rec({ k: 'param', id, param: 'gain', op: 'set', v: round(v), t: round(t, 5) }); },
          exponentialRampToValueAtTime(v, t) { rec({ k: 'param', id, param: 'gain', op: 'exp', v: round(v), t: round(t, 5) }); }
        },
        connect(dest) { rec({ k: 'connect', from: id, to: dest && dest.__dest ? 'dest' : (dest && dest.__id) || '?' }); return dest; }
      };
    }
    createBuffer(channels, len, sampleRate) {
      const id = ++probe.seq; rec({ k: 'create', type: 'buffer', id, channels, len, sampleRate });
      const data = new Float32Array(len);
      return { _id: id, length: len, sampleRate, getChannelData() { return data; } };
    }
    createBufferSource() {
      const id = ++probe.seq; rec({ k: 'create', type: 'bufferSource', id });
      const node = {
        __id: id, _buffer: null,
        set buffer(b) { this._buffer = b; rec({ k: 'bufferAttach', id, fromBuffer: b && b._id }); },
        get buffer() { return this._buffer; },
        connect(dest) { rec({ k: 'connect', from: id, to: dest && dest.__dest ? 'dest' : (dest && dest.__id) || '?' }); return dest; },
        start(t) { rec({ k: 'start', id, t: round(t, 5) }); },
        stop(t) { rec({ k: 'stop', id, t: round(t, 5) }); }
      };
      return node;
    }
    createBiquadFilter() {
      const id = ++probe.seq; rec({ k: 'create', type: 'filter', id });
      return {
        __id: id, type: 'lowpass',
        frequency: {
          setValueAtTime(v, t) { rec({ k: 'param', id, param: 'filterFreq', op: 'set', v: round(v), t: round(t, 5) }); },
          exponentialRampToValueAtTime(v, t) { rec({ k: 'param', id, param: 'filterFreq', op: 'exp', v: round(v), t: round(t, 5) }); }
        },
        connect(dest) { rec({ k: 'connect', from: id, to: dest && dest.__dest ? 'dest' : (dest && dest.__id) || '?' }); return dest; }
      };
    }
  }
  window.AudioContext = MockAudioContext;
  window.webkitAudioContext = MockAudioContext;
})();`;

const SITE_PORT = Number(process.env.MUSIC_TEST_PORT || 8794);
const BASE = `http://127.0.0.1:${SITE_PORT}`;
const API_STUB = JSON.stringify({ ok: true, authenticated: false, cloud: { storage: 'd1', wechatConfigured: false, demoLogin: false, registrationEnabled: true, turnstileSiteKey: '0x4AAAAAAG_cV8aSlvb824u9' } });
const server = http.createServer((req, res) => {
  const u = new URL(req.url, BASE);
  if (u.pathname === '/api/state') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(API_STUB); return; }
  if (u.pathname.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"ok":false}'); return; }
  if (u.pathname === '/' || u.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(servedHtml); return;
  }
  if (u.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found');
});

const results = [];
const data = { kind: 'bgm-volume-tests', label, ranAt: new Date().toISOString(), distBytes: Buffer.byteLength(sourceHtml), browser: findBrowser(), tests: results };
let browser;
let pageErrors = [];
async function openPage(ctx) {
  const page = await ctx.newPage();
  page.on('pageerror', (err) => pageErrors.push(String(err && err.stack || err)));
  page.on('console', (msg) => { if (msg.type() === 'error') pageErrors.push('console: ' + msg.text()); });
  return page;
}
async function waitReady(page) {
  await page.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true && typeof window.__phase1AudioFX === 'object', null, { timeout: 20000 });
  await page.waitForFunction(() => { const n = document.querySelector('#boardScroll'); return !!n && !!n.style.maxHeight && n.getBoundingClientRect().height > 0; }, null, { timeout: 8000 });
  await page.waitForTimeout(100);
}
async function newMockContext(viewport = { width: 1440, height: 900 }, hasTouch = false) {
  const ctx = await browser.newContext({ viewport, locale: 'zh-CN', hasTouch, isMobile: hasTouch, deviceScaleFactor: hasTouch ? 2 : 1 });
  await ctx.addInitScript(MOCK_INIT);
  const page = await openPage(ctx);
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  return { ctx, page };
}
async function setSlider(page, id, value) {
  await page.evaluate(([id, value]) => {
    const input = document.getElementById(id);
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, [id, value]);
}
async function run(name, fn) {
  const t0 = nodePerf.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Math.round((nodePerf.now() - t0) * 10) / 10, detail: detail === undefined ? null : detail });
    console.log('PASS', name);
  } catch (err) {
    results.push({ name, ok: false, ms: Math.round((nodePerf.now() - t0) * 10) / 10, error: String(err && err.stack || err) });
    console.error('FAIL', name, String(err && err.message || err).split('\n')[0]);
  }
}

async function main() {
  await new Promise((resolve) => server.listen(SITE_PORT, '127.0.0.1', resolve));
  browser = await chromium.launch({ executablePath: data.browser, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  await run('01 声音控制器 UI：三条独立拖动条、默认 100/100/55、初始不创建 AudioContext', async () => {
    const { ctx, page } = await newMockContext();
    try {
      const info = await page.evaluate(() => {
        const ids = ['masterVolume', 'sfxVolume', 'musicVolume'];
        const rows = ids.map((id) => {
          const n = document.getElementById(id);
          return { id, value: n && n.value, min: n && n.min, max: n && n.max, step: n && n.step, type: n && n.type, aria: n && n.getAttribute('aria-label'), pct: n && n.style.getPropertyValue('--vol') };
        });
        return {
          rows,
          vals: [document.getElementById('masterVolumeVal').textContent, document.getElementById('sfxVolumeVal').textContent, document.getElementById('musicVolumeVal').textContent],
          title: document.querySelector('.sound-card .card-title').textContent.trim(),
          stateVolumes: window.NeonMines.state.volumes,
          fxVolumes: window.__phase1AudioFX.getVolumes(),
          music: window.__phase1AudioFX.getMusicState(),
          probe: window.__audioProbe.snapshot()
        };
      });
      assert.deepEqual(info.rows.map((r) => r.id), ['masterVolume', 'sfxVolume', 'musicVolume']);
      for (const r of info.rows) { assert.equal(r.type, 'range'); assert.equal(r.min, '0'); assert.equal(r.max, '100'); assert.equal(r.step, '1'); assert.ok(r.aria && r.aria.length > 0); }
      assert.deepEqual(info.rows.map((r) => r.value), ['100', '100', '55']);
      assert.deepEqual(info.vals, ['100%', '100%', '55%']);
      assert.equal(info.title, '声音控制器');
      assert.deepEqual(info.stateVolumes, { master: 1, sfx: 1, music: 0.55 });
      assert.deepEqual(info.fxVolumes, { master: 1, sfx: 1, music: 0.55 });
      assert.equal(info.music.playing, false); assert.equal(info.music.requested, false);
      assert.equal(info.probe.contexts, 0);
      return { sliders: info.rows.length, defaults: info.vals, contexts: info.probe.contexts };
    } finally { await ctx.close(); }
  });

  await run('02 音量条真实拖动、百分比显示、AudioFX 同步、localStorage 持久化与重载恢复', async () => {
    const { ctx, page } = await newMockContext();
    try {
      const box = await page.locator('#masterVolume').boundingBox();
      assert.ok(box && box.width > 40 && box.height > 0);
      await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2, { steps: 8 });
      await page.mouse.up();
      const master = await page.evaluate(() => ({
        value: Number(document.getElementById('masterVolume').value),
        pct: document.getElementById('masterVolumeVal').textContent,
        state: window.NeonMines.state.volumes.master,
        fx: window.__phase1AudioFX.getVolumes().master
      }));
      assert.ok(master.value >= 18 && master.value <= 32, '拖动后主音量应在 25% 附近: ' + master.value);
      assert.equal(master.pct, master.value + '%');
      assert.ok(Math.abs(master.state - master.value / 100) < 1e-9);
      assert.ok(Math.abs(master.fx - master.value / 100) < 1e-9);

      await setSlider(page, 'sfxVolume', 60);
      await setSlider(page, 'musicVolume', 35);
      const after = await page.evaluate(() => ({
        vals: [document.getElementById('masterVolumeVal').textContent, document.getElementById('sfxVolumeVal').textContent, document.getElementById('musicVolumeVal').textContent],
        state: window.NeonMines.state.volumes,
        fx: window.__phase1AudioFX.getVolumes(),
        ls: JSON.parse(localStorage.getItem('neon-minesweeper-volumes-v1') || 'null')
      }));
      assert.deepEqual(after.vals, [master.value + '%', '60%', '35%']);
      assert.deepEqual(after.fx, after.state);
      assert.deepEqual(after.ls, { master: master.value, sfx: 60, music: 35 });

      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(page);
      const restored = await page.evaluate(() => ({
        values: ['masterVolume', 'sfxVolume', 'musicVolume'].map((id) => document.getElementById(id).value),
        vals: ['masterVolumeVal', 'sfxVolumeVal', 'musicVolumeVal'].map((id) => document.getElementById(id).textContent),
        state: window.NeonMines.state.volumes,
        fx: window.__phase1AudioFX.getVolumes()
      }));
      assert.deepEqual(restored.values, [String(master.value), '60', '35']);
      assert.deepEqual(restored.vals, [master.value + '%', '60%', '35%']);
      assert.deepEqual(restored.fx, restored.state);
      assert.ok(Math.abs(restored.fx.master - master.value / 100) < 1e-9);
      assert.ok(Math.abs(restored.fx.sfx - 0.6) < 1e-9);
      assert.ok(Math.abs(restored.fx.music - 0.35) < 1e-9);
      return { draggedMaster: master.value, persisted: after.ls, restored: restored.vals };
    } finally { await ctx.close(); }
  });

  await run('03 背景音乐：首次棋盘交互后启动、持续调度、重开与打开弹窗不中断', async () => {
    const { ctx, page } = await newMockContext();
    try {
      const before = await page.evaluate(() => ({ music: window.__phase1AudioFX.getMusicState(), probe: window.__audioProbe.snapshot() }));
      assert.equal(before.music.playing, false);
      assert.equal(before.music.requested, false);
      assert.equal(before.probe.contexts, 0);

      await page.locator('.cell[data-i="40"]').click();
      await page.waitForTimeout(280);
      const started = await page.evaluate(() => ({ music: window.__phase1AudioFX.getMusicState(), probe: window.__audioProbe.snapshot(), status: window.NeonMines.state.status }));
      assert.equal(started.music.playing, true);
      assert.equal(started.music.requested, true);
      assert.equal(started.music.gain, true);
      assert.equal(started.music.context, true);
      assert.ok(started.music.step >= 4, 'BGM 应已推进多个 16 分步: ' + started.music.step);
      assert.ok(started.probe.events.some((e) => e.k === 'create' && e.type === 'oscillator'));
      assert.ok(started.probe.events.some((e) => e.k === 'param' && e.param === 'freq' && e.op === 'set' && (e.v === 440 || e.v === 220 || e.v === 110)));
      assert.ok(started.probe.events.some((e) => e.k === 'create' && e.type === 'bufferSource'));
      assert.equal(started.status, 'playing');

      const step1 = started.music.step;
      await page.waitForTimeout(420);
      const later = await page.evaluate(() => window.__phase1AudioFX.getMusicState());
      assert.equal(later.playing, true);
      assert.ok(later.step > step1 + 1, 'BGM 应持续调度: ' + step1 + ' -> ' + later.step);

      await page.locator('#resetBtn').click();
      await page.waitForTimeout(180);
      const restarted = await page.evaluate(() => ({ music: window.__phase1AudioFX.getMusicState(), status: window.NeonMines.state.status }));
      assert.equal(restarted.music.playing, true);

      await page.locator('#rulesBtn').click();
      await page.waitForTimeout(180);
      const modal = await page.evaluate(() => ({ music: window.__phase1AudioFX.getMusicState(), modalOpen: !document.getElementById('rulesModal').classList.contains('hidden') }));
      assert.equal(modal.modalOpen, true);
      assert.equal(modal.music.playing, true);
      await page.locator('#rulesClose').click();
      return { startedStep: step1, laterStep: later.step, continuousAfterRestartAndModal: modal.music.playing };
    } finally { await ctx.close(); }
  });

  await run('04 三路音量独立生效：全局*音效缩放 SFX，全局*音乐控制 BGM 增益，0 音量静音', async () => {
    const { ctx, page } = await newMockContext();
    try {
      await page.locator('.cell[data-i="40"]').click();
      await page.waitForTimeout(160);
      await setSlider(page, 'masterVolume', 50);
      await setSlider(page, 'sfxVolume', 50);
      await setSlider(page, 'musicVolume', 20);
      const vols = await page.evaluate(() => ({ state: window.NeonMines.state.volumes, fx: window.__phase1AudioFX.getVolumes(), gainSignal: window.__audioProbe.snapshot().events.some((e) => e.k === 'param' && e.param === 'gain' && e.op === 'set' && Math.abs(e.v - 0.1) < 1e-6) }));
      assert.deepEqual(vols.fx, { master: 0.5, sfx: 0.5, music: 0.2 });
      assert.equal(vols.gainSignal, true, '音乐总线增益应被更新为 0.5*0.2=0.1');

      const sfxScaled = await page.evaluate(() => {
        const fx = window.__phase1AudioFX, probe = window.__audioProbe;
        fx.pauseMusic();
        probe.reset();
        fx.flag(true);
        const snap = probe.snapshot();
        const gains = snap.events.filter((e) => e.k === 'param' && e.param === 'gain' && (e.op === 'set' || e.op === 'exp')).map((e) => e.v);
        return { max: Math.max(...gains), events: snap.events.length };
      });
      assert.ok(sfxScaled.events > 0);
      assert.ok(Math.abs(sfxScaled.max - 0.026 * 0.5 * 0.5) < 0.0002, 'flag(true) 增益应为 0.0065，实际 ' + sfxScaled.max);

      const sfxZero = await page.evaluate(() => {
        const fx = window.__phase1AudioFX, probe = window.__audioProbe, input = document.getElementById('sfxVolume');
        input.value = '0'; input.dispatchEvent(new Event('input', { bubbles: true }));
        fx.pauseMusic(); probe.reset(); fx.click();
        return { events: probe.snapshot().events.length, contexts: probe.snapshot().contexts, vol: fx.getVolumes().sfx };
      });
      assert.equal(sfxZero.vol, 0);
      assert.equal(sfxZero.events, 0); assert.equal(sfxZero.contexts, 0);

      const masterZero = await page.evaluate(() => {
        const fx = window.__phase1AudioFX, probe = window.__audioProbe;
        const s = document.getElementById('sfxVolume'); s.value = '50'; s.dispatchEvent(new Event('input', { bubbles: true }));
        const m = document.getElementById('masterVolume'); m.value = '0'; m.dispatchEvent(new Event('input', { bubbles: true }));
        const musicGainZero = probe.snapshot().events.some((e) => e.k === 'param' && e.param === 'gain' && e.op === 'set' && e.v === 0);
        fx.pauseMusic(); probe.reset(); fx.flag(true);
        const snap = probe.snapshot();
        return { events: snap.events.length, contexts: snap.contexts, master: fx.getVolumes().master, musicGainZero };
      });
      assert.equal(masterZero.master, 0);
      assert.equal(masterZero.events, 0); assert.equal(masterZero.contexts, 0);
      assert.equal(masterZero.musicGainZero, true, '全局 0 应把音乐总线设为 0');
      return { sfxScaledMaxGain: sfxScaled.max, sfxZeroEvents: sfxZero.events, masterZeroEvents: masterZero.events };
    } finally { await ctx.close(); }
  });

  await run('05 静音开关：关闭暂停 BGM 并阻止 SFX，重新开启恢复 BGM 与音效', async () => {
    const { ctx, page } = await newMockContext();
    try {
      await page.locator('.cell[data-i="40"]').click();
      await page.waitForTimeout(220);
      assert.equal(await page.evaluate(() => window.__phase1AudioFX.getMusicState().playing), true);

      await page.locator('#soundBtn').click();
      const off = await page.evaluate(() => ({ soundOn: window.NeonMines.state.soundOn, music: window.__phase1AudioFX.getMusicState(), ls: localStorage.getItem('neon-minesweeper-sound-v1') }));
      assert.equal(off.soundOn, false); assert.equal(off.ls, 'off'); assert.equal(off.music.playing, false);
      const mutedCall = await page.evaluate(() => { const p = window.__audioProbe; p.reset(); window.__phase1AudioFX.click(); return p.snapshot(); });
      assert.equal(mutedCall.contexts, 0); assert.equal(mutedCall.events.length, 0);
      const mutedSlider = await page.evaluate(() => {
        const p = window.__audioProbe, input = document.getElementById('musicVolume');
        p.reset();
        input.value = '80'; input.dispatchEvent(new Event('input', { bubbles: true }));
        const snap = p.snapshot();
        const gainValues = snap.events.filter((e) => e.k === 'param' && e.param === 'gain' && e.op === 'set').map((e) => e.v);
        input.value = '55'; input.dispatchEvent(new Event('input', { bubbles: true }));
        return { gainValues, music: window.__phase1AudioFX.getMusicState(), vol: window.__phase1AudioFX.getVolumes().music };
      });
      assert.equal(mutedSlider.music.playing, false);
      assert.ok(mutedSlider.gainValues.every((v) => v === 0), '静音状态下拖动音量条不应抬起音乐增益: ' + JSON.stringify(mutedSlider.gainValues));
      assert.ok(Math.abs(mutedSlider.vol - 0.55) < 1e-9);

      await page.locator('#rulesBtn').click();
      await page.waitForTimeout(120);
      assert.equal(await page.evaluate(() => window.__phase1AudioFX.getMusicState().playing), false, '静音状态下点击界面不应启动 BGM');
      await page.locator('#rulesClose').click();

      await page.locator('#soundBtn').click();
      await page.waitForTimeout(220);
      const on = await page.evaluate(() => ({ soundOn: window.NeonMines.state.soundOn, music: window.__phase1AudioFX.getMusicState(), probeReset: (() => { const p = window.__audioProbe; p.reset(); window.__phase1AudioFX.click(); return p.snapshot(); })() }));
      assert.equal(on.soundOn, true);
      assert.equal(on.music.playing, true);
      assert.ok(on.music.step > 0);
      assert.ok(on.probeReset.events.length > 0);
      return { pausedOnMute: true, resumed: on.music.playing, resumedStep: on.music.step };
    } finally { await ctx.close(); }
  });

  await run('06 多端响应式与双语：桌面 / iPad 横竖屏 / 手机无横向溢出，英文标签同步', async () => {
    const viewports = [
      { name: 'desktop', width: 1440, height: 900, touch: false },
      { name: 'ipadLandscape', width: 1024, height: 768, touch: true },
      { name: 'ipadPortrait', width: 768, height: 1024, touch: true },
      { name: 'mobile', width: 390, height: 844, touch: true }
    ];
    const layouts = {};
    for (const vp of viewports) {
      const { ctx, page } = await newMockContext({ width: vp.width, height: vp.height }, vp.touch);
      try {
        const layout = await page.evaluate(() => {
          const r = (sel) => { const n = document.querySelector(sel); if (!n) return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right) }; };
          return {
            innerWidth, scrollWidth: document.documentElement.scrollWidth,
            card: r('.sound-card'), master: r('#masterVolume'), sfx: r('#sfxVolume'), music: r('#musicVolume'),
            cardVisible: !!document.querySelector('.sound-card') && document.querySelector('.sound-card').offsetParent !== null
          };
        });
        assert.ok(layout.scrollWidth <= layout.innerWidth + 1, vp.name + ' 横向溢出: ' + layout.scrollWidth + ' > ' + layout.innerWidth);
        assert.equal(layout.cardVisible, true, vp.name + ' 声音控制器不可见');
        for (const key of ['master', 'sfx', 'music']) {
          const b = layout[key];
          assert.ok(b && b.w > 40 && b.h >= 14, vp.name + ' ' + key + ' 尺寸异常: ' + JSON.stringify(b));
          assert.ok(b.x >= -1 && b.right <= layout.innerWidth + 1, vp.name + ' ' + key + ' 超出视口: ' + JSON.stringify(b));
        }
        layouts[vp.name] = layout;
        if (vp.name === 'desktop') {
          await page.evaluate(() => window.NeonMines.setLanguage('en'));
          const en = await page.evaluate(() => ({
            title: document.querySelector('.sound-card .card-title').textContent.trim(),
            labels: Array.from(document.querySelectorAll('.sound-card .volume-head label')).map((n) => n.textContent.trim()),
            jpTitle: (() => { const n = document.querySelector('.sound-card .card-title'); return n.textContent.trim(); })(),
            aria: ['masterVolume', 'sfxVolume', 'musicVolume'].map((id) => document.getElementById(id).getAttribute('aria-label'))
          }));
          assert.equal(en.title, 'Sound Mixer');
          assert.deepEqual(en.labels, ['Master Volume', 'SFX Volume', 'Music Volume']);
          assert.deepEqual(en.aria, ['Master Volume', 'SFX Volume', 'Music Volume']);
          await page.evaluate(() => window.NeonMines.setLanguage('zh'));
          const zh = await page.evaluate(() => document.querySelector('.sound-card .card-title').textContent.trim());
          assert.equal(zh, '声音控制器');
        }
      } finally { await ctx.close(); }
    }
    return { layouts: Object.fromEntries(Object.entries(layouts).map(([k, v]) => [k, { scrollWidth: v.scrollWidth, innerWidth: v.innerWidth, card: v.card }])) };
  });

  await run('07 真实浏览器 AudioContext 烟测：真实点击启动 BGM，零页面错误', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    const before = pageErrors.length;
    const page = await openPage(ctx);
    try {
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      await waitReady(page);
      await page.locator('.cell[data-i="40"]').click();
      await page.waitForTimeout(600);
      const state = await page.evaluate(() => {
        const fx = window.__phase1AudioFX;
        const m = fx.getMusicState();
        return { music: m, ctxState: fx.ctx ? fx.ctx.state : null, sampleRate: fx.ctx ? fx.ctx.sampleRate : 0, status: window.NeonMines.state.status };
      });
      assert.equal(state.status, 'playing');
      assert.equal(state.music.playing, true);
      assert.equal(state.music.gain, true);
      assert.ok(state.ctxState === 'running' || state.ctxState === 'suspended', 'AudioContext 状态异常: ' + state.ctxState);
      assert.equal(pageErrors.length, before, '真实 AudioContext 页面出现错误: ' + pageErrors.slice(before).join('; '));
      return state;
    } finally { await ctx.close(); }
  });

  data.pageErrors = pageErrors.slice();
  const ok = results.every((r) => r.ok) && pageErrors.length === 0;
  data.ok = ok;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(data, null, 2));
  console.log(`\nMUSIC/VOLUME TESTS ${ok ? 'ALL PASS' : 'FAILED'} (${results.filter((r) => r.ok).length}/${results.length}) -> ${outPath}`);
  await browser.close();
  server.close();
  if (!ok) process.exit(1);
}

main().catch((err) => { console.error(err && err.stack || err); server.close(); process.exit(1); });