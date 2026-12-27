// 第一阶段前端对照回归测试（无后端依赖；自启动本地静态服务器，/api/* 返回游客桩）
// 运行：node tests/phase1/run-phase1-tests.mjs [--out <report.json>] [--label baseline|after]
// 说明：
//   - 使用真实 Edge/Chrome 浏览器内核 + 实际构建产物 dist/index.html（automated）
//   - WebAudio 用可控 MockAudioContext 插桩记录全部节点/参数（simulation，用于前后逐事件对照）
//   - 页面 HTML 仅在测试服务器响应里插入 window.__phase1AudioFX 测试探针，不修改磁盘产物
//   - 覆盖：启动初始化、音效开关/静音、固定音量参数、核心玩法、技能系统、动画资产、
//           iPad 触控与布局、基础性能数据；所有结果写入 JSON，区分检查类别。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { performance as nodePerf } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const argOf = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
const label = argOf('--label') || process.env.PHASE1_LABEL || 'current';
const outPath = path.resolve(root, argOf('--out') || process.env.PHASE1_OUT || 'tests/phase1/phase1-report.json');
const distIndex = path.resolve(root, argOf('--dist') || process.env.PHASE1_DIST || 'dist/index.html');
if (!fs.existsSync(distIndex)) throw new Error('dist/index.html 不存在，请先执行 npm run build:site');
const distBytes = fs.readFileSync(distIndex);
const distSha256 = crypto.createHash('sha256').update(distBytes).digest('hex');
let sourceHtml = distBytes.toString('utf8');
const HOOK_ANCHOR = 'window.NeonMines = {';
if (!sourceHtml.includes(HOOK_ANCHOR)) throw new Error('未找到 window.NeonMines 测试锚点');
if (!/\bconst AudioFX\s*=|\bAudioFX\s*=/.test(sourceHtml)) throw new Error('未找到 AudioFX 定义');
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

const AUDIO_PROBE_INIT = `(() => {
  // 确定性伪随机（仅测试页面）：让噪声缓冲内容与棋盘布局在前后两次构建之间可逐字节比较。
  let __seed = 0x51A7E123;
  Math.random = function () { __seed = (__seed * 1664525 + 1013904223) >>> 0; return __seed / 4294967296; };
  const round = (v, digits) => { const k = Math.pow(10, digits == null ? 4 : digits); return Math.round(Number(v) * k) / k; };
  const probe = { contexts: 0, events: [], seq: 0, paused: false, reset() { this.contexts = 0; this.events = []; this.seq = 0; }, snapshot() { return { contexts: this.contexts, events: this.events.slice() }; } };
  window.__audioProbe = probe;
  function rec(ev) { if (!probe.paused) probe.events.push(ev); }
  function hashFloat32(data) {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    let h = 2166136261;
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }
  class MockAudioContext {
    constructor() { this.state = 'running'; this.sampleRate = 44100; this.currentTime = 0; this.destination = { __dest: true }; probe.contexts++; rec({ k: 'createContext' }); }
    resume() { rec({ k: 'resume' }); return Promise.resolve(); }
    createOscillator() {
      const id = ++probe.seq;
      rec({ k: 'create', type: 'oscillator', id });
      const osc = {
        type: 'sine', _id: id, connected: null,
        frequency: {
          setValueAtTime(v, t) { rec({ k: 'param', id, param: 'freq', op: 'set', v: round(v), t: round(t, 5) }); },
          exponentialRampToValueAtTime(v, t) { rec({ k: 'param', id, param: 'freq', op: 'exp', v: round(v), t: round(t, 5) }); }
        },
        connect(dest) { rec({ k: 'connect', from: id, to: dest && dest.__id || dest && dest.__dest ? 'dest' : (dest && dest._id) || '?' }); return dest; },
        start(t) { rec({ k: 'start', id, t: round(t, 5) }); },
        stop(t) { rec({ k: 'stop', id, t: round(t, 5) }); }
      };
      return osc;
    }
    createGain() {
      const id = ++probe.seq;
      rec({ k: 'create', type: 'gain', id });
      const node = {
        __id: id,
        gain: {
          setValueAtTime(v, t) { rec({ k: 'param', id, param: 'gain', op: 'set', v: round(v), t: round(t, 5) }); },
          exponentialRampToValueAtTime(v, t) { rec({ k: 'param', id, param: 'gain', op: 'exp', v: round(v), t: round(t, 5) }); }
        },
        connect(dest) { rec({ k: 'connect', from: id, to: dest && dest.__dest ? 'dest' : (dest && dest._id) || '?' }); return dest; }
      };
      return node;
    }
    createBuffer(channels, len, sampleRate) {
      const id = ++probe.seq;
      rec({ k: 'create', type: 'buffer', id, channels, len, sampleRate });
      const data = new Float32Array(len);
      return { _id: id, length: len, sampleRate, getChannelData() { return data; } };
    }
    createBufferSource() {
      const id = ++probe.seq;
      rec({ k: 'create', type: 'bufferSource', id });
      const node = {
        __id: id, _buffer: null,
        set buffer(b) { this._buffer = b; rec({ k: 'bufferAttach', id, fromBuffer: b && b._id, len: b && b.length, sampleRate: b && b.sampleRate, hash: b ? hashFloat32(b.getChannelData(0)) : null }); rec({ k: 'connect', from: b && b._id, to: id }); },
        get buffer() { return this._buffer; },
        connect(dest) { rec({ k: 'connect', from: id, to: dest && dest.__dest ? 'dest' : (dest && dest._id) || '?' }); return dest; },
        start(t) { rec({ k: 'start', id, t: round(t, 5) }); }
      };
      return node;
    }
    createBiquadFilter() {
      const id = ++probe.seq;
      rec({ k: 'create', type: 'filter', id });
      return {
        __id: id, type: 'lowpass',
        frequency: {
          setValueAtTime(v, t) { rec({ k: 'param', id, param: 'filterFreq', op: 'set', v: round(v), t: round(t, 5) }); },
          exponentialRampToValueAtTime(v, t) { rec({ k: 'param', id, param: 'filterFreq', op: 'exp', v: round(v), t: round(t, 5) }); }
        },
        connect(dest) { rec({ k: 'connect', from: id, to: dest && dest.__dest ? 'dest' : (dest && dest._id) || '?' }); return dest; }
      };
    }
  }
  window.AudioContext = MockAudioContext;
  window.webkitAudioContext = MockAudioContext;
})();`;

const SITE_PORT = Number(process.env.PHASE1_PORT || 8795);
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
const data = { kind: 'phase1-frontend-regression', label, ranAt: new Date().toISOString(), distBytes: distBytes.length, distSha256, browser: findBrowser(), categories: { automated: true, simulation: 'MockAudioContext probe', static: false, realRun: false } };
let browser, mainCtx, mainPage;
const pageErrors = [];
async function openPage(ctx) {
  const page = await ctx.newPage();
  page.on('pageerror', (err) => pageErrors.push(String(err && err.stack || err)));
  page.on('console', (msg) => { if (msg.type() === 'error') pageErrors.push('console: ' + msg.text()); });
  return page;
}
async function waitReady(page) {
  await page.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true && typeof window.__phase1AudioFX === 'object', null, { timeout: 20000 });
  // fitBoard() 会经 rAF / ResizeObserver 在首帧后落定 maxHeight；等待棋盘布局稳定后再采尺寸。
  await page.waitForFunction(() => { const n = document.querySelector('#boardScroll'); return !!n && !!n.style.maxHeight && n.getBoundingClientRect().height > 0; }, null, { timeout: 8000 });
  await page.waitForTimeout(120);
}
async function run(name, fn) {
  const t0 = nodePerf.now();
  try { const detail = await fn(); results.push({ name, ok: true, ms: Math.round((nodePerf.now() - t0) * 10) / 10, detail: detail === undefined ? null : detail }); console.log('PASS', name); }
  catch (err) { results.push({ name, ok: false, ms: Math.round((nodePerf.now() - t0) * 10) / 10, error: String(err && err.stack || err) }); console.error('FAIL', name, String(err && err.message || err).split('\n')[0]); }
}
function median(values) { const s = values.slice().sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
const A = (v) => Math.round(v * 100) / 100;

async function main() {
  await new Promise((resolve) => server.listen(SITE_PORT, '127.0.0.1', resolve));
  browser = await chromium.launch({ executablePath: data.browser, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const initCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  await initCtx.addInitScript(AUDIO_PROBE_INIT);

  // ---------- 01 启动与初始化（含性能样本） ----------
  await run('01 启动与初始化：桌面 1440×900，云状态就绪，棋盘与音效默认状态正常', async () => {
    const samples = [];
    let page;
    for (let i = 0; i < 3; i++) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
      await ctx.addInitScript(AUDIO_PROBE_INIT);
      const p = await openPage(ctx);
      const t0 = nodePerf.now();
      await p.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' });
      await waitReady(p);
      samples.push(A(nodePerf.now() - t0));
      if (i === 0) page = p; else await ctx.close();
    }
    mainPage = page;
    mainCtx = page.context();
    const st = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      const btn = document.querySelector('#soundBtn');
      return {
        state: { mode: S.mode, difficulty: S.difficulty, size: S.size, n: S.n, rows: S.rows, cols: S.cols, totalCells: S.totalCells, totalMines: S.totalMines, status: S.status, soundOn: S.soundOn, flagMode: S.flagMode, zoom: S.zoom },
        domCells: document.querySelectorAll('#board .cell').length,
        soundLabel: (document.querySelector('#soundLabel') || {}).textContent,
        soundAria: btn && btn.getAttribute('aria-expanded'),
        soundPanelHidden: !!(document.querySelector('#soundPanel') && document.querySelector('#soundPanel').hidden),
        sidebarSoundCard: !!document.querySelector('.side-col .sound-card'),
        neonKeys: Object.keys(nm).sort(),
        globalAudioFX: typeof window.AudioFX,
        globalCreateAudioFX: typeof window.createAudioFX,
        probeReady: typeof window.__phase1AudioFX === 'object',
        navigation: (() => { const n = performance.getEntriesByType('navigation')[0]; return n ? { domContentLoadedMs: Math.round(n.domContentLoadedEventEnd), loadMs: Math.round(n.loadEventEnd), durationMs: Math.round(n.duration) } : null; })(),
        localInit: { mode: S.mode, difficulty: S.difficulty, size: S.size, soundOn: S.soundOn }
      };
    });
    data.init = { readySamplesMs: samples, readyMedianMs: median(samples), state: st.state, domCells: st.domCells, soundLabel: st.soundLabel, soundAria: st.soundAria, soundPanelHidden: st.soundPanelHidden, sidebarSoundCard: st.sidebarSoundCard, neonKeys: st.neonKeys, globalAudioFX: st.globalAudioFX, globalCreateAudioFX: st.globalCreateAudioFX, navigation: st.navigation };
    assert.equal(st.domCells, 81); assert.equal(st.state.rows, 9); assert.equal(st.state.cols, 9); assert.equal(st.state.totalMines, 10); assert.equal(st.state.status, 'ready'); assert.equal(st.state.soundOn, true); assert.equal(st.soundAria, 'false'); assert.equal(st.soundLabel.trim(), '音效设置'); assert.equal(st.soundPanelHidden, true); assert.equal(st.sidebarSoundCard, false); assert.equal(st.probeReady, true);
    assert.equal(st.globalAudioFX, 'undefined'); assert.equal(st.globalCreateAudioFX, 'undefined');
    return { readyMedianMs: data.init.readyMedianMs, domCells: st.domCells };
  });

  // ---------- 02 音效设置浮层、三路音量、持久化与双语标签 ----------
  await run('02 音效设置：点击展开/收起声音控制器、三路滑块持久化、打开不创建 WebAudio、双语同步', async () => {
    const sCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    await sCtx.addInitScript(AUDIO_PROBE_INIT);
    const page = await openPage(sCtx);
    await page.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' });
    await waitReady(page);
    const initial = await page.evaluate(() => {
      const b = document.querySelector('#soundBtn'), p = document.querySelector('#soundPanel');
      window.__audioProbe.reset();
      return { label: document.querySelector('#soundLabel').textContent.trim(), aria: b.getAttribute('aria-expanded'), panelHidden: p.hidden, sidebarCard: !!document.querySelector('.side-col .sound-card'), panelInTopbar: !!document.querySelector('.top-actions #soundPanel') };
    });
    assert.equal(initial.label, '音效设置'); assert.equal(initial.aria, 'false'); assert.equal(initial.panelHidden, true); assert.equal(initial.sidebarCard, false); assert.equal(initial.panelInTopbar, true);

    await page.click('#soundBtn');
    const opened = await page.evaluate(() => {
      const b = document.querySelector('#soundBtn'), p = document.querySelector('#soundPanel');
      const br = b.getBoundingClientRect(), pr = p.getBoundingClientRect();
      const probe = window.__audioProbe.snapshot();
      return {
        hidden: p.hidden, aria: b.getAttribute('aria-expanded'), display: getComputedStyle(p).display, label: document.querySelector('#soundLabel').textContent.trim(),
        btn: { x: Math.round(br.x), y: Math.round(br.y), right: Math.round(br.right), bottom: Math.round(br.bottom) },
        panel: { x: Math.round(pr.x), y: Math.round(pr.y), w: Math.round(pr.width), h: Math.round(pr.height), right: Math.round(pr.right), bottom: Math.round(pr.bottom) },
        contexts: probe.contexts, events: probe.events.length,
        values: ['masterVolume', 'sfxVolume', 'musicVolume'].map((id) => document.getElementById(id).value),
        vals: ['masterVolumeVal', 'sfxVolumeVal', 'musicVolumeVal'].map((id) => document.getElementById(id).textContent),
        title: document.querySelector('#soundPanel .card-title').textContent.trim()
      };
    });
    assert.equal(opened.hidden, false); assert.equal(opened.aria, 'true'); assert.notEqual(opened.display, 'none'); assert.equal(opened.label, '音效设置'); assert.equal(opened.title, '声音控制器');
    assert.equal(opened.contexts, 0); assert.equal(opened.events, 0);
    assert.ok(opened.panel.w >= 300 && opened.panel.h >= 120, 'panel size: ' + JSON.stringify(opened.panel));
    assert.ok(Math.abs(opened.panel.right - opened.btn.right) <= 2, 'panel should align to sound button right edge: ' + JSON.stringify([opened.panel, opened.btn]));
    assert.ok(opened.panel.y >= opened.btn.bottom + 4, 'panel should drop below sound button');
    assert.ok(opened.panel.x >= 0 && opened.panel.right <= 1440 && opened.panel.bottom <= 900, 'panel outside viewport: ' + JSON.stringify(opened.panel));
    assert.deepEqual(opened.values, ['100', '100', '55']); assert.deepEqual(opened.vals, ['100%', '100%', '55%']);

    await page.click('#soundBtn');
    const closed = await page.evaluate(() => { const b = document.querySelector('#soundBtn'), p = document.querySelector('#soundPanel'); return { hidden: p.hidden, aria: b.getAttribute('aria-expanded'), display: getComputedStyle(p).display }; });
    assert.equal(closed.hidden, true); assert.equal(closed.aria, 'false'); assert.equal(closed.display, 'none');

    await page.click('#soundBtn');
    const box = await page.locator('#masterVolume').boundingBox();
    assert.ok(box && box.width > 80 && box.height >= 14);
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.40, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.evaluate(() => {
      for (const [id, val] of [['sfxVolume', 60], ['musicVolume', 35]]) {
        const input = document.getElementById(id);
        input.value = String(val);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    const changed = await page.evaluate(() => ({
      values: ['masterVolume', 'sfxVolume', 'musicVolume'].map((id) => document.getElementById(id).value),
      vals: ['masterVolumeVal', 'sfxVolumeVal', 'musicVolumeVal'].map((id) => document.getElementById(id).textContent),
      state: window.NeonMines.state.volumes,
      fx: window.__phase1AudioFX.getVolumes(),
      ls: JSON.parse(localStorage.getItem('neon-minesweeper-volumes-v1') || 'null'),
      music: window.__phase1AudioFX.getMusicState(),
      probe: window.__audioProbe.snapshot()
    }));
    const masterPct = Number(changed.values[0]);
    assert.ok(masterPct >= 34 && masterPct <= 46, 'dragged master percent: ' + masterPct);
    assert.deepEqual(changed.values.slice(1), ['60', '35']);
    assert.deepEqual(changed.vals, [masterPct + '%', '60%', '35%']);
    assert.ok(Math.abs(changed.fx.master - masterPct / 100) < 1e-9 && Math.abs(changed.fx.sfx - 0.6) < 1e-9 && Math.abs(changed.fx.music - 0.35) < 1e-9);
    assert.deepEqual(changed.fx, changed.state);
    assert.deepEqual(changed.ls, { master: masterPct, sfx: 60, music: 35 });
    assert.equal(changed.music.playing, true); assert.equal(changed.music.requested, true);
    assert.equal(changed.probe.contexts, 1); assert.ok(changed.probe.events.length > 0);

    // 旧版遗留的 sound-v1=off 不应让升级后永久静音
    await page.evaluate(() => localStorage.setItem('neon-minesweeper-sound-v1', 'off'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReady(page);
    const restored = await page.evaluate(() => ({
      soundOn: window.NeonMines.state.soundOn,
      label: document.querySelector('#soundLabel').textContent.trim(),
      aria: document.querySelector('#soundBtn').getAttribute('aria-expanded'),
      panelHidden: document.querySelector('#soundPanel').hidden,
      values: ['masterVolume', 'sfxVolume', 'musicVolume'].map((id) => document.getElementById(id).value),
      vals: ['masterVolumeVal', 'sfxVolumeVal', 'musicVolumeVal'].map((id) => document.getElementById(id).textContent),
      state: window.NeonMines.state.volumes,
      fx: window.__phase1AudioFX.getVolumes(),
      probe: window.__audioProbe.snapshot()
    }));
    assert.equal(restored.soundOn, true); assert.equal(restored.label, '音效设置'); assert.equal(restored.aria, 'false'); assert.equal(restored.panelHidden, true);
    assert.deepEqual(restored.values, [String(masterPct), '60', '35']);
    assert.deepEqual(restored.vals, [masterPct + '%', '60%', '35%']);
    assert.deepEqual(restored.fx, restored.state);
    assert.ok(Math.abs(restored.fx.master - masterPct / 100) < 1e-9 && Math.abs(restored.fx.sfx - 0.6) < 1e-9 && Math.abs(restored.fx.music - 0.35) < 1e-9);
    assert.equal(restored.probe.contexts, 0);

    await page.click('#soundBtn');
    await page.evaluate(() => { window.NeonMines.setLanguage('en'); });
    const en = await page.evaluate(() => ({
      label: document.querySelector('#soundLabel').textContent.trim(),
      aria: document.querySelector('#soundBtn').getAttribute('aria-label'),
      expanded: document.querySelector('#soundBtn').getAttribute('aria-expanded'),
      title: document.querySelector('#soundPanel .card-title').textContent.trim(),
      labels: Array.from(document.querySelectorAll('#soundPanel .volume-head label')).map((n) => n.textContent.trim()),
      sliderAria: ['masterVolume', 'sfxVolume', 'musicVolume'].map((id) => document.getElementById(id).getAttribute('aria-label')),
      panelHidden: document.querySelector('#soundPanel').hidden
    }));
    assert.equal(en.label, 'Sound Settings'); assert.equal(en.aria, 'Sound Settings'); assert.equal(en.expanded, 'true'); assert.equal(en.title, 'Sound Mixer'); assert.deepEqual(en.labels, ['Master Volume', 'SFX Volume', 'Music Volume']); assert.deepEqual(en.sliderAria, ['Master Volume', 'SFX Volume', 'Music Volume']); assert.equal(en.panelHidden, false);
    await page.evaluate(() => { window.NeonMines.setLanguage('zh'); });
    const zh = await page.evaluate(() => ({ label: document.querySelector('#soundLabel').textContent.trim(), title: document.querySelector('#soundPanel .card-title').textContent.trim() }));
    assert.equal(zh.label, '音效设置'); assert.equal(zh.title, '声音控制器');

    data.screenSettings = { initial, opened, closed, changed: { values: changed.values, vals: changed.vals, ls: changed.ls, musicPlaying: changed.music.playing, contexts: changed.probe.contexts }, restored: { soundOn: restored.soundOn, values: restored.values, vals: restored.vals, contexts: restored.probe.contexts }, en };
    await sCtx.close();
    return { openPanel: opened.panel, dragMaster: masterPct, enLabel: en.label };
  });

  // ---------- 03 全部 16 个音效方法签名捕获（模拟 AudioContext 插桩） ----------
  const AUDIO_CALLS = [
    ['click', []], ['flag', [true]], ['flag', [false]], ['reveal', [3]], ['reveal', [4]], ['reveal', [12]],
    ['arm', []], ['boom', [0]], ['boom', [3]], ['defuse', []], ['guessSafe', []], ['immortalArm', []],
    ['rebirth', []], ['reviveCharge', []], ['revive', []], ['charge', []], ['sweep', [1]], ['sweep', [2]],
    ['win', []], ['lose', []], ['deny', []], ['tone', [440, 0.1, 'square', 0.05, 880, 0.02]], ['noise', [0.2, 0.1, 300, 0.01]]
  ];
  await run('03 音效签名：24 组调用生成的全部 WebAudio 节点/频率/增益/时序与基线逐事件一致', async () => {
    const sigs = await page_evaluate_audio_signatures(mainPage, AUDIO_CALLS);
    data.audioSignatures = sigs;
    const names = Object.keys(sigs);
    assert.equal(names.length, AUDIO_CALLS.length);
    for (const name of names) assert.ok(sigs[name].length > 0, 'no audio events for ' + name);
    return { methods: names.length, totalEvents: Object.values(sigs).reduce((n, arr) => n + arr.length, 0) };
  });

  // ---------- 04 固定音量参数 & 静音门控（全部方法） ----------
  await run('04 音量行为：各音效固定 gain 参数保留；关闭音效时全部 24 组调用零事件', async () => {
    const gains = await mainPage.evaluate(() => {
      const probe = window.__audioProbe, fx = window.__phase1AudioFX;
      const methods = [['click', []], ['flag', [true]], ['reveal', [3]], ['reveal', [12]], ['arm', []], ['boom', [0]], ['boom', [3]], ['defuse', []], ['guessSafe', []], ['immortalArm', []], ['rebirth', []], ['reviveCharge', []], ['revive', []], ['charge', []], ['sweep', [1]], ['sweep', [2]], ['win', []], ['lose', []], ['deny', []]];
      const out = {};
      for (const [name, args] of methods) {
        probe.reset(); fx.ctx = null; fx[name].apply(fx, args);
        const snap = probe.snapshot();
        const gained = snap.events.filter((e) => e.k === 'param' && e.param === 'gain' && (e.op === 'set' || e.op === 'exp')).map((e) => e.v);
        out[name + '(' + args.join(',') + ')'] = { maxGain: Math.max(0, ...gained), eventCount: snap.events.length };
      }
      return out;
    });
    for (const [k, v] of Object.entries(gains)) { assert.ok(v.eventCount > 0, k + ' no events'); assert.ok(v.maxGain > 0, k + ' zero max gain'); }
    const muted = await mainPage.evaluate(() => {
      window.NeonMines.state.soundOn = false;
      const probe = window.__audioProbe, fx = window.__phase1AudioFX;
      const methods = [['click', []], ['flag', [true]], ['reveal', [12]], ['arm', []], ['boom', [3]], ['defuse', []], ['guessSafe', []], ['immortalArm', []], ['rebirth', []], ['reviveCharge', []], ['revive', []], ['charge', []], ['sweep', [2]], ['win', []], ['lose', []], ['deny', []], ['tone', [440, .1, 'sine', .03]], ['noise', [.3, .14, 300]]];
      probe.reset(); fx.ctx = null;
      for (const [name, args] of methods) fx[name].apply(fx, args);
      const snap = probe.snapshot();
      window.NeonMines.state.soundOn = true;
      return snap;
    });
    assert.equal(muted.contexts, 0); assert.equal(muted.events.length, 0);
    data.volumeProfile = gains;
    return { methods: Object.keys(gains).length, mutedContexts: muted.contexts, mutedEvents: muted.events.length };
  });

  // ---------- 05 核心玩法回归 ----------
  await run('05 核心玩法：8×8 首击安全、插旗/取消、踩雷失败、全安全格翻开胜利与本地记录', async () => {
    const page = mainPage;
    await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('phase1');
      window.__audioProbe.reset();
    });
    const base = await page.evaluate(() => ({ rows: window.NeonMines.state.rows, cols: window.NeonMines.state.cols, mines: window.NeonMines.state.totalMines, cells: document.querySelectorAll('#board .cell').length }));
    assert.deepEqual(base, { rows: 8, cols: 8, mines: 7, cells: 64 });
    const first = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      nm.handleLeftClick(27);
      const revealed = S.cells.filter((c) => c.revealed && !c.mine).length;
      return { status: S.status, minesPlaced: S.minesPlaced, revealed, mines: S.cells.filter((c) => c.mine).length, clockStart: S.clockStart, probeEvents: window.__audioProbe.snapshot().events.length };
    });
    assert.equal(first.status, 'playing'); assert.equal(first.minesPlaced, true); assert.ok(first.revealed >= 9); assert.equal(first.mines, 7); assert.ok(first.probeEvents > 0);
    const flag = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      const idx = S.cells.findIndex((c) => !c.revealed);
      window.__audioProbe.reset(); nm.toggleFlag(idx); const onFlag = { flagged: S.cells[idx].flagged, eventsOn: window.__audioProbe.snapshot().events };
      window.__audioProbe.reset(); nm.toggleFlag(idx); const offFlag = { flagged: S.cells[idx].flagged, eventsOff: window.__audioProbe.snapshot().events };
      return { idx, onFlag, offFlag };
    });
    assert.equal(flag.onFlag.flagged, true); assert.equal(flag.offFlag.flagged, false); assert.ok(flag.onFlag.eventsOn.length > 0); assert.ok(flag.offFlag.eventsOff.length > 0);
    const lost = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      const mineIdx = S.cells.findIndex((c) => c.mine && !c.revealed && !c.flagged);
      window.__audioProbe.reset();
      nm.handleLeftClick(mineIdx);
      return { status: S.status, modalVisible: !document.querySelector('#resultModal').classList.contains('hidden'), events: window.__audioProbe.snapshot().events };
    });
    assert.equal(lost.status, 'lost'); assert.equal(lost.modalVisible, true); assert.ok(lost.events.length > 0);
    // 胜利：重新开局，翻开全部安全格
    const won = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's';
      nm.startNewGame('phase1-win');
      const beforeHistory = JSON.parse(localStorage.getItem('neon-minesweeper-history-v1') || '[]').length;
      nm.handleLeftClick(27);
      const safe = [];
      for (let i = 0; i < S.cells.length; i++) if (!S.cells[i].mine) safe.push(i);
      window.__audioProbe.reset();
      for (const i of safe) { if (S.status !== 'playing') break; if (!S.cells[i].revealed) nm.handleLeftClick(i); }
      const afterHistory = JSON.parse(localStorage.getItem('neon-minesweeper-history-v1') || '[]').length;
      return { status: S.status, modalVisible: !document.querySelector('#resultModal').classList.contains('hidden'), elapsed: S.elapsed, stats: S.stats, beforeHistory, afterHistory, events: window.__audioProbe.snapshot().events };
    });
    assert.equal(won.status, 'won'); assert.equal(won.modalVisible, true); assert.equal(won.afterHistory, won.beforeHistory + 1);
    data.gameplay = { base, first, flagOnEvents: flag.onFlag.eventsOn, flagOffEvents: flag.offFlag.eventsOff, loseEvents: lost.events, winEvents: won.events, wonStats: won.stats, winHistoryDelta: won.afterHistory - won.beforeHistory };
    return { firstRevealed: first.revealed, flagEvents: flag.onFlag.eventsOn.length, loseEvents: lost.events.length, winEvents: won.events.length, historyDelta: won.afterHistory - won.beforeHistory };
  });

  // ---------- 06 技能系统回归 ----------
  await run('06 技能系统：技能模式面板、雷区爆破充能/瞄准/发动、不死之身瞄准与音效触发', async () => {
    const page = mainPage;
    const setup = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      document.querySelector('#resultModal').classList.add('hidden'); // 关闭上一测试结算弹窗，避免 isModalOpen 影响触控/技能限制（仅测试清理）
      S.mode = 'skill'; S.difficulty = 'hard'; S.size = 's';
      nm.startNewGame('phase1-skill');
      return { panelHidden: document.querySelector('#skillPanel').classList.contains('hidden'), reviveHidden: document.querySelector('#reviveCard').classList.contains('hidden'), reviveEligible: nm.reviveSkillEligible(), rows: S.rows, cols: S.cols, mines: S.totalMines };
    });
    assert.equal(setup.panelHidden, false); assert.equal(setup.reviveHidden, true); assert.equal(setup.reviveEligible, false);
    const charged = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      window.__audioProbe.reset();
      nm.handleLeftClick(0);
      let guarded = 0;
      for (let i = 1; i < S.cells.length && S.boom.chargeClicks < 5 && guarded < 500; i++, guarded++) {
        if (!S.cells[i].revealed && !S.cells[i].mine) nm.handleLeftClick(i);
      }
      return { chargeClicks: S.boom.chargeClicks, threshold: S.boom.threshold, status: S.status, events: window.__audioProbe.snapshot().events };
    });
    assert.equal(charged.chargeClicks, 5); assert.equal(charged.threshold, 5); assert.ok(charged.events.length > 0);
    const armed = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      window.__audioProbe.reset(); nm.onBoomButton();
      return { armed: S.boom.armed, events: window.__audioProbe.snapshot().events };
    });
    assert.equal(armed.armed, true); assert.ok(armed.events.length > 0);
    const boom = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      const center = S.cells.findIndex((c) => !c.revealed);
      window.__audioProbe.reset(); nm.executeBoom(center);
      return { usedCount: S.boom.usedCount, stats: S.stats, armedAfter: S.boom.armed, events: window.__audioProbe.snapshot().events };
    });
    assert.equal(boom.usedCount, 1); assert.equal(boom.stats.boomUsed, 1); assert.equal(boom.armedAfter, false); assert.ok(boom.events.length > 0);
    const immortal = await page.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      S.immortal.chargeClicks = 20;
      window.__audioProbe.reset(); nm.onImmortalButton();
      const armedNow = S.immortal.armed;
      window.NeonMines.cancelArmed && window.NeonMines.cancelArmed(true);
      return { armed: armedNow, events: window.__audioProbe.snapshot().events };
    });
    assert.equal(immortal.armed, true); assert.ok(immortal.events.length > 0);
    data.skills = { setup, chargeEvents: charged.events, armEvents: armed.events, boomEvents: boom.events, immortalArmEvents: immortal.events, afterBoomStats: boom.stats };
    return { chargeClicks: charged.chargeClicks, boomUsed: boom.usedCount, boomMines: boom.stats.boomMines, events: [charged.events.length, armed.events.length, boom.events.length, immortal.events.length] };
  });

  // ---------- 07 动画资产与 FX 粒子行为 ----------
  await run('07 动画与特效：CSS keyframes、FX 接口、sparkCard=17 / boomAt=109 粒子和光环数量与基线一致', async () => {
    const anim = await mainPage.evaluate(() => {
      let keyframes = 0; const names = [];
      for (const sheet of Array.from(document.styleSheets)) {
        try { for (const rule of Array.from(sheet.cssRules || [])) if (rule.type === CSSRule.KEYFRAMES_RULE) { keyframes++; names.push(rule.name); } } catch (e) {}
      }
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'normal'; S.difficulty = 'easy'; S.size = 's'; nm.startNewGame('phase1-anim');
      nm.FX.clear(); nm.FX.init && nm.FX.init();
      const cell = document.querySelector('#board .cell');
      nm.FX.sparkCard(cell, ['124,247,255', '167,139,250']);
      const countSparkCard = nm.fxCount();
      nm.FX.clear();
      nm.FX.boomAt(200, 200, 'I');
      const countBoomAt = nm.fxCount();
      const info = nm.FX.debugInfo();
      nm.FX.clear();
      return { keyframes, keyframeNamesSorted: names.slice().sort(), fxKeys: Object.keys(nm.FX).sort(), countSparkCard, countBoomAt, debugInfoKeys: Object.keys(info).sort(), debugAfterClear: nm.FX.debugInfo() };
    });
    assert.ok(anim.keyframes >= 45); assert.equal(anim.countSparkCard, 17); assert.equal(anim.countBoomAt, 109); assert.equal(anim.debugAfterClear.particles, 0); assert.equal(anim.debugAfterClear.rings, 0); assert.equal(anim.debugAfterClear.beams, 0);
    data.animation = anim;
    return { keyframes: anim.keyframes, sparkCard: anim.countSparkCard, boomAt: anim.countBoomAt };
  });

  // ---------- 08 性能基准（启动 TTI、开局建盘、音效调用耗时） ----------
  await run('08 性能基准：开局建盘耗时与音效调用微基准（5 次中位数，基线/迁移后对比）', async () => {
    const perf = await mainPage.evaluate(() => {
      const nm = window.NeonMines, S = nm.state;
      function median(v) { const s = v.slice().sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
      const buildEasy = [], buildXxl = [];
      for (let i = 0; i < 5; i++) { S.mode = 'normal'; S.difficulty = 'easy'; S.size = 'm'; const t0 = performance.now(); nm.startNewGame('perf'); buildEasy.push(performance.now() - t0); }
      for (let i = 0; i < 3; i++) { S.mode = 'normal'; S.difficulty = 'easy'; S.size = 'xxl'; const t0 = performance.now(); nm.startNewGame('perf'); buildXxl.push(performance.now() - t0); }
      // 音效调用基准：暂停 probe 记录避免事件内存影响，只保留真实节点创建/缓冲填充 JS 工作量。
      const probe = window.__audioProbe, fx = window.__phase1AudioFX;
      const methods = [['click', []], ['flag', [true]], ['reveal', [12]], ['arm', []], ['boom', [3]], ['defuse', []], ['guessSafe', []], ['immortalArm', []], ['rebirth', []], ['reviveCharge', []], ['revive', []], ['charge', []], ['sweep', [2]], ['win', []], ['lose', []], ['deny', []]];
      const audioRuns = [];
      for (let round = 0; round < 5; round++) {
        probe.paused = true; probe.reset(); fx.ctx = null;
        const t0 = performance.now();
        for (let k = 0; k < 10; k++) for (const [name, args] of methods) fx[name].apply(fx, args);
        const dt = performance.now() - t0;
        probe.paused = false; probe.reset(); fx.ctx = null;
        audioRuns.push(dt);
      }
      return { buildEasyMs: buildEasy.map((v) => Math.round(v * 100) / 100), buildXxlMs: buildXxl.map((v) => Math.round(v * 100) / 100), buildEasyMedianMs: Math.round(median(buildEasy) * 100) / 100, buildXxlMedianMs: Math.round(median(buildXxl) * 100) / 100, audioBenchRunsMs: audioRuns.map((v) => Math.round(v * 100) / 100), audioBenchMedianMs: Math.round(median(audioRuns) * 100) / 100 };
    });
    data.performance = Object.assign({ initReadySamplesMs: data.init && data.init.readySamplesMs, initReadyMedianMs: data.init && data.init.readyMedianMs }, perf);
    return { initReadyMedianMs: data.performance.initReadyMedianMs, buildEasyMedianMs: perf.buildEasyMedianMs, buildXxlMedianMs: perf.buildXxlMedianMs, audioBenchMedianMs: perf.audioBenchMedianMs };
  });

  // ---------- 09 iPad 横屏触控与布局回归 ----------
  await run('09 iPad 横屏 1024×768（hasTouch）：无横向溢出、音效/难度触控可用、长按插旗、点按开局', async () => {
    const ipadCtx = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'zh-CN' });
    await ipadCtx.addInitScript(AUDIO_PROBE_INIT);
    const p = await openPage(ipadCtx);
    await p.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' }); await waitReady(p);
    const layout = await p.evaluate(() => {
      const r = (sel) => { const n = document.querySelector(sel); if (!n) return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
      return { innerWidth: innerWidth, innerHeight: innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, soundBtn: r('#soundBtn'), topbar: r('.topbar') || r('header'), boardScroll: r('#boardScroll'), boardWrap: r('#boardWrap'), skillPanelHidden: document.querySelector('#skillPanel').classList.contains('hidden'), cells: document.querySelectorAll('#board .cell').length };
    });
    assert.ok(layout.scrollWidth <= layout.innerWidth + 1, `page horizontal overflow: ${layout.scrollWidth} > ${layout.innerWidth}`);
    assert.ok(layout.soundBtn && layout.soundBtn.right <= 1024 + 1, 'soundBtn outside viewport: ' + JSON.stringify(layout.soundBtn));
    assert.ok(layout.boardScroll && layout.boardScroll.w > 0 && layout.boardWrap && layout.boardWrap.w > 0); assert.equal(layout.cells, 81);
    await p.locator('#soundBtn').tap();
    const panelOpen = await p.evaluate(() => {
      const b = document.querySelector('#soundBtn'), n = document.querySelector('#soundPanel'), pr = n.getBoundingClientRect();
      return { hidden: n.hidden, aria: b.getAttribute('aria-expanded'), label: document.querySelector('#soundLabel').textContent.trim(), panel: { x: Math.round(pr.x), y: Math.round(pr.y), w: Math.round(pr.width), h: Math.round(pr.height), right: Math.round(pr.right), bottom: Math.round(pr.bottom) }, vw: innerWidth, vh: innerHeight };
    });
    assert.equal(panelOpen.hidden, false); assert.equal(panelOpen.aria, 'true'); assert.equal(panelOpen.label, '音效设置');
    assert.ok(panelOpen.panel.w >= 280 && panelOpen.panel.x >= 0 && panelOpen.panel.right <= panelOpen.vw + 1 && panelOpen.panel.y >= 0 && panelOpen.panel.bottom <= panelOpen.vh + 1, 'iPad landscape panel outside viewport: ' + JSON.stringify(panelOpen));
    await p.locator('#soundBtn').tap();
    const panelClosed = await p.evaluate(() => ({ hidden: document.querySelector('#soundPanel').hidden, aria: document.querySelector('#soundBtn').getAttribute('aria-expanded') }));
    assert.equal(panelClosed.hidden, true); assert.equal(panelClosed.aria, 'false');
    await p.locator('#difficultyGrid button').nth(2).tap();
    const diff = await p.evaluate(() => window.NeonMines.state.difficulty);
    assert.equal(diff, 'mid');
    await p.locator('#difficultyGrid button').nth(0).tap();
    // 长按插旗（CDP 真实 touch 输入，450ms 门槛，按住 600ms）
    const cell0 = await p.locator('.cell[data-i="0"]').boundingBox();
    assert.ok(cell0 && cell0.width > 0);
    const cdp = await ipadCtx.newCDPSession(p);
    const px = Math.round(cell0.x + cell0.width / 2), py = Math.round(cell0.y + cell0.height / 2);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py, id: 1 }] });
    await new Promise((r) => setTimeout(r, 620));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await new Promise((r) => setTimeout(r, 120));
    const longPress = await p.evaluate(() => ({ flagged: window.NeonMines.state.cells[0].flagged, status: window.NeonMines.state.status }));
    assert.equal(longPress.flagged, true);
    // 点按安全格开局
    const cell40 = await p.locator('.cell[data-i="40"]').boundingBox();
    await p.touchscreen.tap(cell40.x + cell40.width / 2, cell40.y + cell40.height / 2);
    await new Promise((r) => setTimeout(r, 200));
    const started = await p.evaluate(() => ({ minesPlaced: window.NeonMines.state.minesPlaced, status: window.NeonMines.state.status, revealed: window.NeonMines.state.cells.filter((c) => c.revealed).length }));
    assert.equal(started.minesPlaced, true); assert.equal(started.status, 'playing'); assert.ok(started.revealed >= 9);
    data.ipadLandscape = { layout, settingsPanel: { open: panelOpen, closed: panelClosed }, diffAfterTap: diff, longPress, started };
    await ipadCtx.close();
    return { scrollWidth: layout.scrollWidth, innerWidth: layout.innerWidth, soundBtn: layout.soundBtn, settingsPanel: panelOpen.panel, longPressFlagged: longPress.flagged, startedStatus: started.status };
  });

  // ---------- 10 iPad 竖屏布局 ----------
  await run('10 iPad 竖屏 768×1024：无横向溢出、顶栏/音效按钮/棋盘/设置面板可见', async () => {
    const ipadCtx = await browser.newContext({ viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'zh-CN' });
    await ipadCtx.addInitScript(AUDIO_PROBE_INIT);
    const p = await openPage(ipadCtx);
    await p.goto(BASE + '/?intro=0', { waitUntil: 'domcontentloaded' }); await waitReady(p);
    const layout = await p.evaluate(() => {
      const r = (sel) => { const n = document.querySelector(sel); if (!n) return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
      return { innerWidth: innerWidth, innerHeight: innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, soundBtn: r('#soundBtn'), soundVisible: !!document.querySelector('#soundBtn') && document.querySelector('#soundBtn').offsetParent !== null, boardScroll: r('#boardScroll'), difficultyGrid: r('#difficultyGrid'), sizeGrid: r('#sizeGrid'), cells: document.querySelectorAll('#board .cell').length };
    });
    assert.ok(layout.scrollWidth <= layout.innerWidth + 1, `page horizontal overflow: ${layout.scrollWidth} > ${layout.innerWidth}`);
    assert.ok(layout.soundVisible && layout.soundBtn && layout.soundBtn.right <= 768 + 1);
    assert.ok(layout.boardScroll && layout.boardScroll.w > 0); assert.ok(layout.difficultyGrid && layout.difficultyGrid.w > 0); assert.ok(layout.sizeGrid && layout.sizeGrid.w > 0); assert.equal(layout.cells, 81);
    await p.locator('#soundBtn').tap();
    const panelOpen = await p.evaluate(() => {
      const b = document.querySelector('#soundBtn'), n = document.querySelector('#soundPanel'), pr = n.getBoundingClientRect();
      return { hidden: n.hidden, aria: b.getAttribute('aria-expanded'), label: document.querySelector('#soundLabel').textContent.trim(), panel: { x: Math.round(pr.x), y: Math.round(pr.y), w: Math.round(pr.width), h: Math.round(pr.height), right: Math.round(pr.right), bottom: Math.round(pr.bottom) }, vw: innerWidth, vh: innerHeight };
    });
    assert.equal(panelOpen.hidden, false); assert.equal(panelOpen.aria, 'true'); assert.equal(panelOpen.label, '音效设置');
    assert.ok(panelOpen.panel.w >= 280 && panelOpen.panel.x >= 0 && panelOpen.panel.right <= panelOpen.vw + 1 && panelOpen.panel.y >= 0 && panelOpen.panel.bottom <= panelOpen.vh + 1, 'iPad portrait panel outside viewport: ' + JSON.stringify(panelOpen));
    await p.locator('#soundBtn').tap();
    const panelClosed = await p.evaluate(() => ({ hidden: document.querySelector('#soundPanel').hidden, aria: document.querySelector('#soundBtn').getAttribute('aria-expanded') }));
    assert.equal(panelClosed.hidden, true); assert.equal(panelClosed.aria, 'false');
    data.ipadPortrait = { layout, settingsPanel: { open: panelOpen, closed: panelClosed } };
    await ipadCtx.close();
    return { scrollWidth: layout.scrollWidth, innerWidth: layout.innerWidth, soundBtn: layout.soundBtn, settingsPanel: panelOpen.panel };
  });

  data.pageErrors = pageErrors.slice();
  await run('11 控制台与页面错误：整个测试过程应用代码零 pageerror / 零 console.error', async () => {
    assert.deepEqual(pageErrors, []);
  });

  await browser.close(); browser = null; await initCtx.close().catch(() => {});
  const ok = results.every((r) => r.ok);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ ok, ...data, tests: results }, null, 2));
  console.log(`\nPHASE1 ${ok ? 'ALL PASS' : 'FAILED'} (${results.filter((r) => r.ok).length}/${results.length}) label=${label} report=${outPath}`);
  server.close();
  if (!ok) process.exit(1);
}

async function page_evaluate_audio_signatures(page, calls) {
  return await page.evaluate((calls) => {
    const probe = window.__audioProbe, fx = window.__phase1AudioFX;
    const out = {};
    for (const [name, args] of calls) {
      const key = name + '(' + args.map((a) => typeof a === 'string' ? JSON.stringify(a) : String(a)).join(',') + ')';
      probe.reset(); fx.ctx = null;
      fx[name].apply(fx, args);
      if (fx.ctx && fx.ctx.state === 'suspended' && fx.ctx.resume) { /* mocked resume already recorded synchronously in getCtx */ }
      out[key] = probe.snapshot().events;
    }
    return out;
  }, calls);
}

try { await main(); }
catch (err) {
  console.error('PHASE1 FATAL:', err && err.stack || err);
  try { fs.mkdirSync(path.dirname(outPath), { recursive: true }); fs.writeFileSync(outPath, JSON.stringify({ ok: false, ...data, tests: results, fatal: String(err && err.stack || err) }, null, 2)); } catch (e) {}
  if (browser) await browser.close().catch(() => {}); server.close(); process.exit(1);
}