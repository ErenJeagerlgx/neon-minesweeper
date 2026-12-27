// 统一本地测试入口（npm test）
// 顺序：静态检查 → 构建 → 第一阶段前端对照回归 → （默认）本地 Worker API/安全 → 浏览器 E2E → 游戏烟测
// 说明：cloudflare 本地测试需要 .dev.vars 与本地 D1；本脚本会自动启动 mock Turnstile（8799）与 wrangler dev（8787），
//       结束时关闭，不涉及远程线上环境；本地 API 测试会重置本地 .wrangler/state D1（不影响远程）。
// 用法：node tests/run-all.mjs [--skip-cloud] [--skip-phase1] [--keep-logs]
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const skipCloud = argv.includes('--skip-cloud');
const skipPhase1 = argv.includes('--skip-phase1');
const logDir = path.join(root, 'tests/cloudflare');
const steps = [];
const started = Date.now();

function runStep(name, args, opts = {}) {
  console.log('\n==================== ' + name + ' ====================');
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...(opts.env || {}) }, timeout: opts.timeout || 300000 });
  const ok = r.status === 0;
  steps.push({ name, ok, ms: Date.now() - t0, args });
  console.log(`[run-all] ${ok ? 'PASS' : 'FAIL'} ${name} (${Date.now() - t0}ms)`);
  return ok;
}

function portOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const s = net.createConnection({ port, host });
    const done = (v) => { s.destroy(); resolve(v); };
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
    s.setTimeout(800, () => done(false));
  });
}
async function waitHttp(url, timeoutMs = 45000) {
  const end = Date.now() + timeoutMs;
  let lastErr = '';
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.ok) return true; lastErr = 'HTTP ' + r.status; } catch (err) { lastErr = String(err && err.message || err); }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`等待 ${url} 超时：${lastErr}`);
}
function spawnServer(name, args, logFile, env = {}) {
  const fd = fs.openSync(logFile, 'w');
  const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, NO_COLOR: '1', ...env }, stdio: ['ignore', fd, fd], windowsHide: true });
  child.__name = name; child.__fd = fd; child.__log = logFile;
  return child;
}
function stopServer(child) {
  if (!child) return;
  if (child.exitCode === null) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
  try { fs.closeSync(child.__fd); } catch (err) {}
}
function tailText(file, lines = 25) {
  try { const arr = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/); return arr.slice(-lines).join('\n'); } catch (err) { return '(no log)'; }
}

const procs = [];
let exitCode = 0;
function cleanup(keepLogs) {
  while (procs.length) stopServer(procs.pop());
  if (!keepLogs) for (const f of [path.join(logDir, '.tmp-run-all-wrangler.log'), path.join(logDir, '.tmp-run-all-turnstile.log')]) { try { fs.unlinkSync(f); } catch (err) {} }
}
process.on('SIGINT', () => { cleanup(false); process.exit(130); });

try {
  // 1) 静态检查（含 AudioFX 模块源同步、全局污染、关键标记）
  if (!runStep('静态检查 npm run check', ['scripts/check-syntax.mjs'], { timeout: 120000 })) throw new Error('静态检查失败');
  // 1.5) 未完成对局紧凑存储编解码单元测试（纯 Node，无需 Worker）
  if (!runStep('未完成对局紧凑存储单元测试 6 项', ['tests/cloudflare/unfinished-store.test.mjs'], { timeout: 60000 })) throw new Error('未完成对局紧凑存储单元测试失败');
  // 2) 构建
  if (!runStep('构建静态站点 dist/', ['scripts/build-site.mjs'], { timeout: 60000 })) throw new Error('构建失败');
  // 2.5) 载入动画专项（默认路径不绕过载入层）
  if (!runStep('载入动画专项 9 项（≥5s/真实加载+≤3s/跳过/双语/多端/登场顺序）', ['tests/cloudflare/run-intro-tests.mjs'], { timeout: 180000 })) throw new Error('载入动画专项失败');
  // 3) 第一阶段前端对照回归 + 与基线对比
  if (!skipPhase1) {
    if (!runStep('第一阶段前端回归（启动/音效/玩法/技能/动画/性能/iPad）', ['tests/phase1/run-phase1-tests.mjs', '--label', 'after-audiofx-module', '--out', 'tests/phase1/evidence/after-audiofx-module.json'], { timeout: 300000 })) throw new Error('第一阶段前端回归失败');
    const baseline = path.join(root, 'tests/phase1/evidence/baseline-7d9f527.json');
    if (fs.existsSync(baseline)) {
      if (!runStep('迁移前后报告对比（逐事件音效签名/交互/动画/布局/性能阈值）', ['tests/phase1/compare-phase1-reports.mjs', 'tests/phase1/evidence/baseline-7d9f527.json', 'tests/phase1/evidence/after-audiofx-module.json', '--out', 'tests/phase1/evidence/comparison.json'], { timeout: 60000 })) throw new Error('迁移前后对比失败');
    } else {
      console.warn('[run-all] 未找到 baseline-7d9f527.json，跳过前后对比');
    }
    if (!runStep('背景音乐与音效设置专项（7 项：浮层交互/BGM 调度/三路音量/持久化/多端/双语）', ['tests/phase1/run-music-tests.mjs', '--label', 'music-volume', '--out', 'tests/phase1/evidence/music-volume-report.json'], { timeout: 180000 })) throw new Error('背景音乐与声音控制器专项测试失败');
    if (!runStep('迁移前后 A/B 交替性能对比（启动/建盘/音效，5 轮交替）', ['tests/phase1/run-perf-ab.mjs', '--baseline-ref', '7d9f527', '--after', 'dist/index.html', '--out', 'tests/phase1/evidence/performance-ab.json'], { timeout: 180000 })) throw new Error('A/B 性能对比失败');
  }
  // 4) 本地 Cloudflare Worker / E2E / 游戏烟测
  if (!skipCloud) {
    if (!fs.existsSync(path.join(root, '.dev.vars'))) throw new Error('缺少 .dev.vars，无法启动本地 Worker 测试（可参考 .dev.vars.example）');
    if (await portOpen(8787)) throw new Error('端口 8787 已被占用，请先停止旧的 wrangler dev 后重试');
    if (await portOpen(8799)) throw new Error('端口 8799 已被占用，请先停止旧的 mock Turnstile 后重试');
    const tsLog = path.join(logDir, '.tmp-run-all-turnstile.log');
    const wrLog = path.join(logDir, '.tmp-run-all-wrangler.log');
    const ts = spawnServer('mock-turnstile', ['tests/cloudflare/mock-turnstile.mjs', '8799'], tsLog);
    procs.push(ts);
    await waitHttp('http://127.0.0.1:8799/health', 10000);
    const wr = spawnServer('wrangler-dev', [path.join(root, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--local', '--ip', '127.0.0.1', '--port', '8787'], wrLog, { WRANGLER_SEND_METRICS: 'false', CI: '1' });
    procs.push(wr);
    try { await waitHttp('http://127.0.0.1:8787/api/health', 60000); }
    catch (err) { console.error('[run-all] wrangler dev 启动失败，日志末尾：\n' + tailText(wrLog, 30)); throw err; }
    if (!runStep('游戏前端烟测 6 项（25 配置/技能/XXL/特效/移动端）', ['tests/cloudflare/run-game-smoke.mjs'], { timeout: 300000 })) throw new Error('游戏烟测失败');
    if (!runStep('本地 Worker API/安全测试 16 项（会重置本地 D1）', ['tests/cloudflare/run-tests.mjs'], { timeout: 360000 })) throw new Error('本地 API/安全测试失败');
    if (!runStep('本地浏览器 E2E 10 项（Edge headless + mock Turnstile）', ['tests/cloudflare/run-e2e.mjs'], { timeout: 300000 })) throw new Error('本地 E2E 失败');
    if (!runStep('未完成对局云暂存 API/安全专项 8 项', ['tests/cloudflare/run-unfinished-api.mjs'], { timeout: 300000 })) throw new Error('未完成对局 API 专项失败');
    if (!runStep('未完成对局保存/恢复与自动保存浏览器 E2E 8 项', ['tests/cloudflare/run-unfinished-e2e.mjs'], { timeout: 300000 })) throw new Error('未完成对局 E2E 失败');
    cleanup(argv.includes('--keep-logs'));
    procs.length = 0;
  }
} catch (err) {
  console.error('\n[run-all] 中止：' + (err && err.message || err));
  exitCode = 1;
} finally {
  cleanup(argv.includes('--keep-logs') || exitCode !== 0);
}

const total = Math.round((Date.now() - started) / 100) / 10;
const okCount = steps.filter((s) => s.ok).length;
console.log(`\n[run-all] ${exitCode === 0 ? 'ALL PASS' : 'FAILED'}：${okCount}/${steps.length} 步通过，用时 ${total}s`);
if (exitCode !== 0) process.exit(1);