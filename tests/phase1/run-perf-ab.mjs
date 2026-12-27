// 迁移前后性能 A/B 交替对比（消除先后运行顺序与冷启动偏差）
// 用法：node tests/phase1/run-perf-ab.mjs --baseline <baseline-index.html> [--after dist/index.html] [--out tests/phase1/evidence/performance-ab.json]
// 说明：同一浏览器实例 + 同源桩服务，按 B→A / A→B 交替加载两个 HTML（各 5 轮独立 context），
//       页面侧用 performance.now() 计时；WebAudio 用轻量 Mock（不记录事件）只测量真实 JS 节点创建/噪声缓冲填充开销。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const argOf = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : ''; };
const baselineRef = argOf('--baseline-ref');
const baselinePath = argOf('--baseline') ? path.resolve(root, argOf('--baseline')) : '';
const afterPath = path.resolve(root, argOf('--after') || 'dist/index.html');
const outPath = path.resolve(root, argOf('--out') || 'tests/phase1/evidence/performance-ab.json');
if (!baselineRef && (!baselinePath || !fs.existsSync(baselinePath))) throw new Error('用法：node tests/phase1/run-perf-ab.mjs --baseline <file> | --baseline-ref <git-ref> [--after dist/index.html]');
if (!fs.existsSync(afterPath)) throw new Error('after 文件不存在: ' + afterPath);
const anchor = 'window.NeonMines = {';
const legacyAnchor = 'window.NeonMines = Object.freeze({';
const prepare = (buf) => {
  const s = buf.toString('utf8');
  const a = s.includes(anchor) ? anchor : (s.includes(legacyAnchor) ? legacyAnchor : null);
  if (!a) throw new Error('HTML 缺少 window.NeonMines 锚点');
  return s.replace(a, 'window.__phase1AudioFX = AudioFX;\n' + a);
};
const baselineBuf = baselineRef ? execFileSync('git', ['show', `${baselineRef}:index.html`], { cwd: root, maxBuffer: 32 * 1024 * 1024 }) : fs.readFileSync(baselinePath);
const baselineLabel = baselineRef ? `${baselineRef}:index.html` : path.relative(root, baselinePath);
const afterBuf = fs.readFileSync(afterPath);
const variants = { baseline: prepare(baselineBuf), after: prepare(afterBuf) };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

const PORT = Number(process.env.PHASE1_PERF_PORT || 8797);
const BASE = `http://127.0.0.1:${PORT}`;
const API_STUB = JSON.stringify({ ok: true, authenticated: false, cloud: { storage: 'd1', registrationEnabled: true, turnstileSiteKey: '0x4AAAAAAG_cV8aSlvb824u9' } });
const server = http.createServer((req, res) => {
  const u = new URL(req.url, BASE);
  if (u.pathname === '/api/state') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(API_STUB); return; }
  if (u.pathname.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"ok":false}'); return; }
  const key = u.pathname === '/baseline/' ? 'baseline' : u.pathname === '/after/' ? 'after' : '';
  if (key) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(variants[key]); return; }
  res.writeHead(404); res.end('not found');
});

const INIT_SCRIPT = `(() => {
  let __seed = 0x51A7E123;
  Math.random = function () { __seed = (__seed * 1664525 + 1013904223) >>> 0; return __seed / 4294967296; };
  function param() { return { setValueAtTime(){}, exponentialRampToValueAtTime(){} }; }
  function node() { return { connect(dest){ return dest; }, type:'' }; }
  class MockAudioContext {
    constructor() { this.state = 'running'; this.sampleRate = 44100; this.currentTime = 0; this.destination = {}; }
    resume() { return Promise.resolve(); }
    createOscillator() { const o = node(); o.frequency = param(); o.start = function(){}; o.stop = function(){}; return o; }
    createGain() { const g = node(); g.gain = param(); return g; }
    createBuffer(ch, len, sr) { const data = new Float32Array(len); return { length: len, sampleRate: sr, getChannelData(){ return data; } }; }
    createBufferSource() { const s = node(); s.start = function(){}; let b = null; Object.defineProperty(s, 'buffer', { get(){ return b; }, set(v){ b = v; } }); return s; }
    createBiquadFilter() { const f = node(); f.frequency = param(); return f; }
  }
  window.AudioContext = MockAudioContext; window.webkitAudioContext = MockAudioContext;
  window.__perfT0 = performance.now();
})();`;

function findBrowser() {
  const c = [process.env.NEON_BROWSER_PATH, 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'];
  for (const p of c) if (p && fs.existsSync(p)) return p;
  throw new Error('No Edge/Chrome executable');
}
function median(v) { const s = v.slice().sort((a, b) => a - b); const m = Math.floor(s.length / 2); return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 100) / 100; }
function pct(b, a) { return b > 0 ? Math.round((a - b) / b * 1000) / 10 : 0; }

await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const rounds = [];
async function measure(kind) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  await ctx.addInitScript(INIT_SCRIPT);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${BASE}/${kind}/?intro=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true && typeof window.__phase1AudioFX === 'object', null, { timeout: 20000 });
  await page.waitForFunction(() => { const n = document.querySelector('#boardScroll'); return !!n && !!n.style.maxHeight; }, null, { timeout: 8000 });
  const readyMs = await page.evaluate(() => Math.round((performance.now() - window.__perfT0) * 100) / 100);
  const res = await page.evaluate(() => {
    const nm = window.NeonMines, S = nm.state, fx = window.__phase1AudioFX;
    function median(v) { const s = v.slice().sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
    const easy = [], xxl = [];
    for (let i = 0; i < 5; i++) { S.mode = 'normal'; S.difficulty = 'easy'; S.size = 'm'; const t = performance.now(); nm.startNewGame('perf'); easy.push(performance.now() - t); }
    for (let i = 0; i < 3; i++) { S.mode = 'normal'; S.difficulty = 'easy'; S.size = 'xxl'; const t = performance.now(); nm.startNewGame('perf'); xxl.push(performance.now() - t); }
    const methods = [['click', []], ['flag', [true]], ['reveal', [12]], ['arm', []], ['boom', [3]], ['defuse', []], ['guessSafe', []], ['immortalArm', []], ['rebirth', []], ['reviveCharge', []], ['revive', []], ['charge', []], ['sweep', [2]], ['win', []], ['lose', []], ['deny', []]];
    const audio = [];
    for (let round = 0; round < 5; round++) {
      fx.ctx = null;
      const t = performance.now();
      for (let k = 0; k < 10; k++) for (const [name, args] of methods) fx[name].apply(fx, args);
      audio.push(performance.now() - t);
    }
    return { easyMs: easy.map((v) => Math.round(v * 100) / 100), xxlMs: xxl.map((v) => Math.round(v * 100) / 100), audioMs: audio.map((v) => Math.round(v * 100) / 100), easyMedianMs: Math.round(median(easy) * 100) / 100, xxlMedianMs: Math.round(median(xxl) * 100) / 100, audioMedianMs: Math.round(median(audio) * 100) / 100 };
  });
  await ctx.close();
  if (errors.length) throw new Error(kind + ' pageerror: ' + errors.join(' | '));
  return { readyMs, ...res };
}

try {
  for (let r = 0; r < 5; r++) {
    const order = r % 2 === 0 ? ['baseline', 'after'] : ['after', 'baseline'];
    const row = { round: r + 1, order };
    for (const kind of order) row[kind] = await measure(kind);
    rounds.push(row);
    console.log(`round ${r + 1} (${order.join('→')}) ready=${row.baseline.readyMs}/${row.after.readyMs}ms easy=${row.baseline.easyMedianMs}/${row.after.easyMedianMs}ms xxl=${row.baseline.xxlMedianMs}/${row.after.xxlMedianMs}ms audio=${row.baseline.audioMedianMs}/${row.after.audioMedianMs}ms`);
  }
  await browser.close(); server.close();
  const agg = (kind) => {
    const rs = rounds.map((r) => r[kind]);
    const values = {
      readyMs: rs.map((x) => x.readyMs), easyMedianMs: rs.map((x) => x.easyMedianMs), xxlMedianMs: rs.map((x) => x.xxlMedianMs), audioMedianMs: rs.map((x) => x.audioMedianMs)
    };
    return {
      values,
      medians: { readyMs: median(values.readyMs), easyMedianMs: median(values.easyMedianMs), xxlMedianMs: median(values.xxlMedianMs), audioMedianMs: median(values.audioMedianMs) }
    };
  };
  const baseline = agg('baseline'), after = agg('after');
  const metrics = ['readyMs', 'easyMedianMs', 'xxlMedianMs', 'audioMedianMs'];
  const comparison = {};
  const limits = { readyMs: { mul: 1.25, add: 20 }, easyMedianMs: { mul: 1.5, add: 2 }, xxlMedianMs: { mul: 1.3, add: 8 }, audioMedianMs: { mul: 1.25, add: 2 } };
  let ok = true;
  for (const m of metrics) {
    const b = baseline.medians[m], a = after.medians[m], lim = limits[m];
    const maxAllowed = Math.round((b * lim.mul + lim.add) * 100) / 100;
    const pass = a <= maxAllowed;
    if (!pass) ok = false;
    comparison[m] = { baselineMedian: b, afterMedian: a, deltaMs: Math.round((a - b) * 100) / 100, deltaPct: pct(b, a), maxAllowedMs: maxAllowed, gate: `<= baseline×${lim.mul}+${lim.add}ms`, pass };
  }
  const report = { ok, generatedAt: new Date().toISOString(), method: '同一 Edge headless 会话，5 轮交替 B→A / A→B 加载；页面侧 performance.now()；WebAudio 为轻量 Mock', baseline: { ref: baselineLabel, bytes: baselineBuf.length, sha256: sha(baselineBuf) }, after: { path: path.relative(root, afterPath), bytes: afterBuf.length, sha256: sha(afterBuf) }, comparison, medians: { baseline: baseline.medians, after: after.medians }, samples: { baseline: baseline.values, after: after.values }, rounds };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log('\nPERF AB ' + (ok ? 'PASS' : 'FAIL') + ' -> ' + path.relative(root, outPath));
  for (const m of metrics) console.log(`  ${m}: ${comparison[m].baselineMedian} → ${comparison[m].afterMedian} ms (${comparison[m].deltaMs >= 0 ? '+' : ''}${comparison[m].deltaMs}ms / ${comparison[m].deltaPct}%, gate ${comparison[m].gate} = ${comparison[m].maxAllowedMs}ms) ${comparison[m].pass ? 'PASS' : 'FAIL'}`);
  process.exit(ok ? 0 : 1);
} catch (err) {
  console.error('PERF AB FATAL', err && err.stack || err);
  await browser.close().catch(() => {}); server.close(); process.exit(1);
}