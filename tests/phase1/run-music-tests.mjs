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
const HOOK_ANCHOR = 'window.NeonMines = {';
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
  await page.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' });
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

  await run('01 音效设置入口：顶栏按钮「音效设置」+ 下拉浮层、三条滑块默认 100/100/55、初始与展开均不创建 AudioContext', async () => {
    const { ctx, page } = await newMockContext();
    try {
      const info = await page.evaluate(() => {
        const ids = ['masterVolume', 'sfxVolume', 'musicVolume'];
        const rows = ids.map((id) => {
          const n = document.getElementById(id);
          return { id, value: n && n.value, min: n && n.min, max: n && n.max, step: n && n.step, type: n && n.type, aria: n && n.getAttribute('aria-label'), pct: n && n.style.getPropertyValue('--vol') };
        });
        const btn = document.getElementById('soundBtn'), panel = document.getElementById('soundPanel');
        return {
          rows,
          vals: [document.getElementById('masterVolumeVal').textContent, document.getElementById('sfxVolumeVal').textContent, document.getElementById('musicVolumeVal').textContent],
          btnLabel: document.getElementById('soundLabel').textContent.trim(),
          btnAriaPressed: btn.getAttribute('aria-pressed'),
          btnAriaExpanded: btn.getAttribute('aria-expanded'),
          btnHaspopup: btn.getAttribute('aria-haspopup'),
          btnControls: btn.getAttribute('aria-controls'),
          panelHidden: panel.hidden,
          panelRole: panel.getAttribute('role'),
          panelInTopbar: !!document.querySelector('.top-actions #soundPanel'),
          sidebarCard: !!document.querySelector('.side-col .sound-card'),
          title: document.querySelector('#soundPanel .card-title').textContent.trim(),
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
      assert.equal(info.btnLabel, '音效设置');
      assert.equal(info.btnAriaPressed, null);
      assert.equal(info.btnAriaExpanded, 'false');
      assert.equal(info.btnHaspopup, 'dialog');
      assert.equal(info.btnControls, 'soundPanel');
      assert.equal(info.panelHidden, true);
      assert.equal(info.panelRole, 'dialog');
      assert.equal(info.panelInTopbar, true);
      assert.equal(info.sidebarCard, false, '侧栏不应再保留声音控制器卡片');
      assert.equal(info.title, '声音控制器');
      assert.deepEqual(info.stateVolumes, { master: 1, sfx: 1, music: 0.55 });
      assert.deepEqual(info.fxVolumes, { master: 1, sfx: 1, music: 0.55 });
      assert.equal(info.music.playing, false); assert.equal(info.music.requested, false);
      assert.equal(info.probe.contexts, 0);

      // 点击“音效设置”展开声音控制器浮层：只展开，不创建 AudioContext，不启动 BGM
      await page.locator('#soundBtn').click();
      await page.waitForTimeout(60);
      const open = await page.evaluate(() => {
        const btn = document.getElementById('soundBtn'), panel = document.getElementById('soundPanel');
        const br = btn.getBoundingClientRect(), pr = panel.getBoundingClientRect();
        const sliders = ['masterVolume', 'sfxVolume', 'musicVolume'].map((id) => {
          const b = document.getElementById(id).getBoundingClientRect();
          return { id, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right) };
        });
        return {
          hidden: panel.hidden, display: getComputedStyle(panel).display, visible: getComputedStyle(panel).visibility,
          ariaExpanded: btn.getAttribute('aria-expanded'), btnLabel: document.getElementById('soundLabel').textContent.trim(),
          btn: { x: Math.round(br.x), y: Math.round(br.y), right: Math.round(br.right), bottom: Math.round(br.bottom) },
          panel: { x: Math.round(pr.x), y: Math.round(pr.y), w: Math.round(pr.width), h: Math.round(pr.height), right: Math.round(pr.right), bottom: Math.round(pr.bottom) },
          sliders, vw: innerWidth, vh: innerHeight, probe: window.__audioProbe.snapshot()
        };
      });
      assert.equal(open.hidden, false); assert.notEqual(open.display, 'none'); assert.notEqual(open.visible, 'hidden');
      assert.equal(open.ariaExpanded, 'true'); assert.equal(open.btnLabel, '音效设置');
      assert.ok(open.panel.w >= 300 && open.panel.h >= 120, 'panel size: ' + JSON.stringify(open.panel));
      assert.ok(Math.abs(open.panel.right - open.btn.right) <= 2, '浮层应右对齐音效设置按钮: ' + JSON.stringify([open.panel, open.btn]));
      assert.ok(open.panel.y >= open.btn.bottom + 4, '浮层应在音效设置按钮下方展开: ' + JSON.stringify([open.panel, open.btn]));
      assert.ok(open.panel.x >= 0 && open.panel.right <= open.vw + 1 && open.panel.bottom <= open.vh + 1, 'panel outside viewport: ' + JSON.stringify(open.panel));
      for (const s of open.sliders) { assert.ok(s.w >= 120 && s.h >= 14, 'slider size: ' + JSON.stringify(s)); assert.ok(s.x >= 0 && s.right <= open.vw + 1, 'slider outside viewport: ' + JSON.stringify(s)); }
      assert.equal(open.probe.contexts, 0); assert.equal(open.probe.events.length, 0);

      // 再次点击收起
      await page.locator('#soundBtn').click();
      const closed = await page.evaluate(() => { const b = document.getElementById('soundBtn'), p = document.getElementById('soundPanel'); return { hidden: p.hidden, display: getComputedStyle(p).display, ariaExpanded: b.getAttribute('aria-expanded'), probe: window.__audioProbe.snapshot() }; });
      assert.equal(closed.hidden, true); assert.equal(closed.display, 'none'); assert.equal(closed.ariaExpanded, 'false');
      assert.equal(closed.probe.contexts, 0); assert.equal(closed.probe.events.length, 0);
      return { sliders: info.rows.length, defaults: info.vals, openPanel: open.panel, anchorRightDelta: open.panel.right - open.btn.right, contexts: closed.probe.contexts };
    } finally { await ctx.close(); }
  });

  await run('02 浮层内音量条真实拖动、百分比显示、AudioFX 同步、localStorage 持久化与重载恢复', async () => {
    const { ctx, page } = await newMockContext();
    try {
      await page.locator('#soundBtn').click();
      const box = await page.locator('#masterVolume').boundingBox();
      assert.ok(box && box.width > 100 && box.height >= 14, 'master slider visible size: ' + JSON.stringify(box));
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
        ls: JSON.parse(localStorage.getItem('neon-minesweeper-volumes-v1') || 'null'),
        music: window.__phase1AudioFX.getMusicState(),
        panelHidden: document.getElementById('soundPanel').hidden
      }));
      assert.deepEqual(after.vals, [master.value + '%', '60%', '35%']);
      assert.deepEqual(after.fx, after.state);
      assert.deepEqual(after.ls, { master: master.value, sfx: 60, music: 35 });
      assert.equal(after.music.playing, true, '拖动音量条后 BGM 应启动');
      assert.equal(after.panelHidden, false, '拖动滑块时浮层应保持展开');

      // 旧版本可能保存过 sound-v1=off；新版不再有开关按钮，必须忽略旧偏好避免永久静音
      await page.evaluate(() => localStorage.setItem('neon-minesweeper-sound-v1', 'off'));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(page);
      const restored = await page.evaluate(() => ({
        label: document.getElementById('soundLabel').textContent.trim(),
        expanded: document.getElementById('soundBtn').getAttribute('aria-expanded'),
        panelHidden: document.getElementById('soundPanel').hidden,
        soundOn: window.NeonMines.state.soundOn,
        values: ['masterVolume', 'sfxVolume', 'musicVolume'].map((id) => document.getElementById(id).value),
        vals: ['masterVolumeVal', 'sfxVolumeVal', 'musicVolumeVal'].map((id) => document.getElementById(id).textContent),
        state: window.NeonMines.state.volumes,
        fx: window.__phase1AudioFX.getVolumes(),
        probe: window.__audioProbe.snapshot()
      }));
      assert.equal(restored.label, '音效设置'); assert.equal(restored.expanded, 'false'); assert.equal(restored.panelHidden, true);
      assert.equal(restored.soundOn, true);
      assert.deepEqual(restored.values, [String(master.value), '60', '35']);
      assert.deepEqual(restored.vals, [master.value + '%', '60%', '35%']);
      assert.deepEqual(restored.fx, restored.state);
      assert.ok(Math.abs(restored.fx.master - master.value / 100) < 1e-9);
      assert.ok(Math.abs(restored.fx.sfx - 0.6) < 1e-9);
      assert.ok(Math.abs(restored.fx.music - 0.35) < 1e-9);
      assert.equal(restored.probe.contexts, 0);

      await page.locator('#soundBtn').click();
      const reopened = await page.evaluate(() => {
        const p = document.getElementById('soundPanel'), b = document.getElementById('soundBtn');
        return { hidden: p.hidden, expanded: b.getAttribute('aria-expanded'), values: ['masterVolume', 'sfxVolume', 'musicVolume'].map((id) => document.getElementById(id).value), probe: window.__audioProbe.snapshot() };
      });
      assert.equal(reopened.hidden, false); assert.equal(reopened.expanded, 'true'); assert.deepEqual(reopened.values, [String(master.value), '60', '35']);
      assert.equal(reopened.probe.contexts, 0, '仅展开设置浮层不应创建 AudioContext');
      return { draggedMaster: master.value, persisted: after.ls, restored: restored.vals, restoredSoundOn: restored.soundOn };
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
      await page.locator('#soundBtn').click();
      assert.equal(await page.evaluate(() => window.__phase1AudioFX.getMusicState().playing), true, '打开音效设置不应中断 BGM');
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

  await run('05 音效设置浮层交互：点击内部不收起、Esc/点击外部关闭、BGM 不中断、全局 0 静音并可恢复', async () => {
    const { ctx, page } = await newMockContext();
    try {
      await page.evaluate(() => window.__audioProbe.reset());
      await page.locator('#soundBtn').click();
      await page.waitForTimeout(60);
      const opened = await page.evaluate(() => { const b = document.getElementById('soundBtn'), p = document.getElementById('soundPanel'); return { hidden: p.hidden, aria: b.getAttribute('aria-expanded'), display: getComputedStyle(p).display, probe: window.__audioProbe.snapshot(), music: window.__phase1AudioFX.getMusicState() }; });
      assert.equal(opened.hidden, false); assert.equal(opened.aria, 'true'); assert.notEqual(opened.display, 'none');
      assert.equal(opened.probe.contexts, 0); assert.equal(opened.probe.events.length, 0); assert.equal(opened.music.playing, false);

      // 点击浮层内部标题不应收起，也不应触发 BGM
      await page.locator('#soundPanel .card-title').click();
      await page.waitForTimeout(60);
      const inside = await page.evaluate(() => ({ hidden: document.getElementById('soundPanel').hidden, probe: window.__audioProbe.snapshot() }));
      assert.equal(inside.hidden, false); assert.equal(inside.probe.contexts, 0); assert.equal(inside.probe.events.length, 0);

      // 在浮层内拖动音乐音量：启动并保持 BGM，浮层保持展开
      await setSlider(page, 'musicVolume', 30);
      await page.waitForTimeout(240);
      const started = await page.evaluate(() => ({ music: window.__phase1AudioFX.getMusicState(), hidden: document.getElementById('soundPanel').hidden, contexts: window.__audioProbe.snapshot().contexts }));
      assert.equal(started.music.playing, true); assert.ok(started.music.step > 0); assert.equal(started.hidden, false); assert.equal(started.contexts, 1);
      const stepOpen = started.music.step;
      await page.waitForTimeout(240);
      const whileOpen = await page.evaluate(() => ({ music: window.__phase1AudioFX.getMusicState(), hidden: document.getElementById('soundPanel').hidden }));
      assert.equal(whileOpen.music.playing, true); assert.equal(whileOpen.hidden, false); assert.ok(whileOpen.music.step > stepOpen, '浮层展开时 BGM 应持续调度: ' + stepOpen + ' -> ' + whileOpen.music.step);

      // Esc 收起浮层，BGM 不中断
      await page.keyboard.press('Escape');
      await page.waitForTimeout(60);
      const esc = await page.evaluate(() => { const b = document.getElementById('soundBtn'), p = document.getElementById('soundPanel'); return { hidden: p.hidden, display: getComputedStyle(p).display, aria: b.getAttribute('aria-expanded'), music: window.__phase1AudioFX.getMusicState(), rulesHidden: document.getElementById('rulesModal').classList.contains('hidden') }; });
      assert.equal(esc.hidden, true); assert.equal(esc.display, 'none'); assert.equal(esc.aria, 'false'); assert.equal(esc.music.playing, true); assert.equal(esc.rulesHidden, true);
      const stepEsc = esc.music.step;
      await page.waitForTimeout(220);
      const afterEsc = await page.evaluate(() => window.__phase1AudioFX.getMusicState());
      assert.equal(afterEsc.playing, true); assert.ok(afterEsc.step > stepEsc, '收起浮层后 BGM 应继续播放');

      // 重新展开，点击页面其他位置（浮层外部）收起，BGM 不中断
      await page.locator('#soundBtn').click();
      assert.equal(await page.evaluate(() => document.getElementById('soundPanel').hidden), false);
      await page.locator('.brand h1').click();
      await page.waitForTimeout(60);
      const outside = await page.evaluate(() => ({ hidden: document.getElementById('soundPanel').hidden, aria: document.getElementById('soundBtn').getAttribute('aria-expanded'), music: window.__phase1AudioFX.getMusicState() }));
      assert.equal(outside.hidden, true); assert.equal(outside.aria, 'false'); assert.equal(outside.music.playing, true);

      // 全局音量 0：SFX 与 BGM 总线归零；恢复到 50% 后音效与 BGM 恢复
      await page.locator('#soundBtn').click();
      await page.evaluate(() => window.__audioProbe.reset());
      await setSlider(page, 'masterVolume', 0);
      const zero = await page.evaluate(() => {
        const fx = window.__phase1AudioFX, probe = window.__audioProbe;
        const gainZero = probe.snapshot().events.some((e) => e.k === 'param' && e.param === 'gain' && e.op === 'set' && e.v === 0);
        probe.reset(); fx.flag(true); fx.click();
        const snap = probe.snapshot();
        return { master: fx.getVolumes().master, gainZero, sfxEvents: snap.events.length, sfxContexts: snap.contexts, panelHidden: document.getElementById('soundPanel').hidden };
      });
      assert.equal(zero.master, 0); assert.equal(zero.gainZero, true, '全局 0 应把音乐总线设为 0'); assert.equal(zero.sfxEvents, 0); assert.equal(zero.sfxContexts, 0); assert.equal(zero.panelHidden, false);

      await page.evaluate(() => window.__audioProbe.reset());
      await setSlider(page, 'masterVolume', 50);
      await page.waitForTimeout(220);
      const restored = await page.evaluate(() => {
        const fx = window.__phase1AudioFX, probe = window.__audioProbe;
        const gainBack = probe.snapshot().events.some((e) => e.k === 'param' && e.param === 'gain' && e.op === 'set' && Math.abs(e.v - 0.15) < 1e-6);
        probe.reset(); fx.click();
        return { master: fx.getVolumes().master, music: fx.getVolumes().music, gainBack, clickEvents: probe.snapshot().events.length, musicState: fx.getMusicState() };
      });
      assert.equal(restored.master, 0.5); assert.ok(Math.abs(restored.music - 0.3) < 1e-9);
      assert.equal(restored.gainBack, true, '恢复全局音量后音乐总线应为 0.5*0.3=0.15');
      assert.ok(restored.clickEvents > 0, '恢复全局音量后音效应重新发声');
      assert.equal(restored.musicState.playing, true);
      return { openNoContext: true, stayedOpenOnInsideClick: true, stepWhileOpen: [stepOpen, whileOpen.music.step], closedByEsc: true, closedByOutside: true, masterZeroSilencesSfx: true, resumedAfterMasterRestore: restored.musicState.playing };
    } finally { await ctx.close(); }
  });

  await run('06 多端响应式与双语：桌面 / iPad 横竖屏 / 手机展开浮层均无横向溢出、浮层在视口内、英文标签同步', async () => {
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
        const initial = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth, sidebarCard: !!document.querySelector('.side-col .sound-card'), btnLabel: document.getElementById('soundLabel').textContent.trim(), btnVisible: !!document.querySelector('#soundBtn') && document.querySelector('#soundBtn').offsetParent !== null }));
        assert.ok(initial.scrollWidth <= initial.innerWidth + 1, vp.name + ' 初始横向溢出: ' + initial.scrollWidth + ' > ' + initial.innerWidth);
        assert.equal(initial.sidebarCard, false, vp.name + ' 侧栏不应再有声音控制器卡片');
        assert.equal(initial.btnLabel, '音效设置'); assert.equal(initial.btnVisible, true);
        if (vp.touch) await page.locator('#soundBtn').tap(); else await page.locator('#soundBtn').click();
        await page.waitForTimeout(80);
        const layout = await page.evaluate(() => {
          const r = (sel) => { const n = document.querySelector(sel); if (!n) return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
          const p = document.getElementById('soundPanel');
          return {
            innerWidth, innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight,
            btn: r('#soundBtn'), panel: r('#soundPanel'), master: r('#masterVolume'), sfx: r('#sfxVolume'), music: r('#musicVolume'),
            panelHidden: p.hidden, panelDisplay: getComputedStyle(p).display, expanded: document.getElementById('soundBtn').getAttribute('aria-expanded'),
            probeContexts: window.__audioProbe.snapshot().contexts
          };
        });
        assert.ok(layout.scrollWidth <= layout.innerWidth + 1, vp.name + ' 展开浮层后横向溢出: ' + layout.scrollWidth + ' > ' + layout.innerWidth);
        assert.equal(layout.panelHidden, false, vp.name + ' 浮层未展开'); assert.notEqual(layout.panelDisplay, 'none'); assert.equal(layout.expanded, 'true');
        assert.equal(layout.probeContexts, 0, vp.name + ' 仅展开浮层不应创建 AudioContext');
        assert.ok(layout.panel && layout.panel.w >= 280 && layout.panel.h >= 120, vp.name + ' 浮层尺寸异常: ' + JSON.stringify(layout.panel));
        assert.ok(layout.panel.x >= -1 && layout.panel.right <= layout.innerWidth + 1 && layout.panel.y >= -1 && layout.panel.bottom <= layout.innerHeight + 1, vp.name + ' 浮层超出视口: ' + JSON.stringify(layout.panel));
        assert.ok(Math.abs(layout.panel.right - layout.btn.right) <= 2, vp.name + ' 浮层未右对齐音效设置按钮: ' + JSON.stringify(layout));
        for (const key of ['master', 'sfx', 'music']) {
          const b = layout[key];
          assert.ok(b && b.w >= 100 && b.h >= 14, vp.name + ' ' + key + ' 尺寸异常: ' + JSON.stringify(b));
          assert.ok(b.x >= -1 && b.right <= layout.innerWidth + 1, vp.name + ' ' + key + ' 超出视口: ' + JSON.stringify(b));
        }
        layouts[vp.name] = layout;
        if (vp.name === 'desktop') {
          await page.evaluate(() => window.NeonMines.setLanguage('en'));
          const en = await page.evaluate(() => ({
            btnLabel: document.getElementById('soundLabel').textContent.trim(),
            btnAria: document.getElementById('soundBtn').getAttribute('aria-label'),
            expanded: document.getElementById('soundBtn').getAttribute('aria-expanded'),
            panelHidden: document.getElementById('soundPanel').hidden,
            title: document.querySelector('#soundPanel .card-title').textContent.trim(),
            labels: Array.from(document.querySelectorAll('#soundPanel .volume-head label')).map((n) => n.textContent.trim()),
            aria: ['masterVolume', 'sfxVolume', 'musicVolume'].map((id) => document.getElementById(id).getAttribute('aria-label'))
          }));
          assert.equal(en.btnLabel, 'Sound Settings'); assert.equal(en.btnAria, 'Sound Settings'); assert.equal(en.expanded, 'true'); assert.equal(en.panelHidden, false);
          assert.equal(en.title, 'Sound Mixer');
          assert.deepEqual(en.labels, ['Master Volume', 'SFX Volume', 'Music Volume']);
          assert.deepEqual(en.aria, ['Master Volume', 'SFX Volume', 'Music Volume']);
          await page.evaluate(() => window.NeonMines.setLanguage('zh'));
          const zh = await page.evaluate(() => ({ btnLabel: document.getElementById('soundLabel').textContent.trim(), title: document.querySelector('#soundPanel .card-title').textContent.trim(), panelHidden: document.getElementById('soundPanel').hidden }));
          assert.equal(zh.btnLabel, '音效设置'); assert.equal(zh.title, '声音控制器'); assert.equal(zh.panelHidden, false);
        }
        if (vp.touch) await page.locator('#soundBtn').tap(); else await page.locator('#soundBtn').click();
        const closed = await page.evaluate(() => ({ hidden: document.getElementById('soundPanel').hidden, expanded: document.getElementById('soundBtn').getAttribute('aria-expanded') }));
        assert.equal(closed.hidden, true); assert.equal(closed.expanded, 'false');
      } finally { await ctx.close(); }
    }
    return { layouts: Object.fromEntries(Object.entries(layouts).map(([k, v]) => [k, { scrollWidth: v.scrollWidth, innerWidth: v.innerWidth, panel: v.panel }])) };
  });

  await run('07 真实浏览器 AudioContext 烟测：真实点击启动 BGM，零页面错误', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    const before = pageErrors.length;
    const page = await openPage(ctx);
    try {
      await page.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' });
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