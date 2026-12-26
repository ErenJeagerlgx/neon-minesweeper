// 静态语法检查（npm run check）
// 仅做静态检查，不代表功能测试通过；功能/安全/公网验收见 tests/cloudflare/*.json 与 docs/自动化测试报告.md。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isAudioFXInSync, computeAudioFXModuleInfo } from './audiofx-module.mjs';
import { isSkillsInSync, computeSkillsModuleInfo } from './skills-module.mjs';
import { isAfterglowInSync, computeAfterglowModuleInfo } from './afterglow-module.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = [];
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(?:m?js)$/.test(entry.name)) out.push(full);
  }
  return out;
}
for (const dir of ['worker', 'scripts', 'frontend', 'tests']) targets.push(...walk(path.join(root, dir)));
for (const file of ['server.js']) if (fs.existsSync(path.join(root, file))) targets.push(path.join(root, file));
const uniqueTargets = Array.from(new Set(targets)).sort();
let failed = 0;
for (const file of uniqueTargets) {
  const r = spawnSync(process.execPath, ['--check', file], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) {
    failed++;
    console.error('SYNTAX FAIL', path.relative(root, file));
    if (r.stderr || r.stdout) console.error(String(r.stderr || r.stdout).trim());
  }
}
console.log(`[check] node --check: ${uniqueTargets.length - failed}/${uniqueTargets.length} 个 JS/MJS 文件通过`);

function fail(message) { failed++; console.error('[check] FAIL ' + message); }
function ok(message) { console.log('[check] OK ' + message); }

// JSON 配置
for (const jsonFile of ['package.json', 'wrangler.jsonc']) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(root, jsonFile), 'utf8'));
    if (jsonFile === 'wrangler.jsonc') {
      if (!parsed.d1_databases || !parsed.d1_databases.some((d) => d.binding === 'DB')) fail('wrangler.jsonc 缺少 D1 binding DB');
      else ok('wrangler.jsonc JSON 可解析且包含 D1 binding DB');
    } else {
      if (!parsed.scripts || !parsed.scripts['test:cf-local'] || !parsed.scripts['db:backup']) fail('package.json 缺少必要脚本');
      else ok('package.json JSON 可解析且包含测试/备份脚本');
    }
  } catch (err) { fail(`${jsonFile} JSON 解析失败: ${err.message}`); }
}

// 迁移与前端关键标记
const migration = fs.readFileSync(path.join(root, 'migrations/0001_init.sql'), 'utf8');
for (const table of ['users', 'sessions', 'scores', 'bests', 'rate_limits', 'auth_guard', 'turnstile_tokens', 'registration_events', 'metrics_hourly', 'anomaly_events', 'settings']) {
  if (!new RegExp('CREATE TABLE IF NOT EXISTS\\s+' + table + '\\b', 'i').test(migration)) fail('迁移缺少表 ' + table);
}
ok('0001_init.sql 已包含核心表');
const migration2Path = path.join(root, 'migrations/0002_unfinished_games.sql');
if (!fs.existsSync(migration2Path)) fail('缺少迁移 migrations/0002_unfinished_games.sql');
else {
  const migration2 = fs.readFileSync(migration2Path, 'utf8');
  if (!/CREATE TABLE IF NOT EXISTS\s+unfinished_games\b/i.test(migration2)) fail('0002_unfinished_games.sql 缺少 unfinished_games 表');
  else ok('0002_unfinished_games.sql 已定义 unfinished_games 暂存表');
}
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
try {
  const cloudSrc = fs.readFileSync(path.join(root, 'frontend/cloud-section.js'), 'utf8').replace(/\r\n/g, '\n');
  const cloudStartMarker = '/* ============================================================\n   独立账号登录（Cloudflare Workers + D1）& 云端战绩同步\n   ============================================================ */';
  const cloudEndMarker = '/* ============================================================\n   新局 & 棋盘构建';
  const htmlLf = html.replace(/\r\n/g, '\n');
  const cs = htmlLf.indexOf(cloudStartMarker);
  const ce = htmlLf.indexOf(cloudEndMarker, cs);
  const inlineCloud = cs >= 0 && ce > cs ? htmlLf.slice(cs, ce).trimEnd() : '';
  if (!inlineCloud || inlineCloud !== cloudSrc.trimEnd()) fail('index.html 内联云端段与 frontend/cloud-section.js 不一致');
  else ok(`云端段模块源已同步（frontend/cloud-section.js ${cloudSrc.split('\n').length} 行 / ${Buffer.byteLength(cloudSrc)}B）`);
} catch (err) { fail('云端段模块源检查异常: ' + err.message); }
if (!html.includes('NEON ACCOUNT // CLOUD SYNC')) fail('index.html 缺少 Cloudflare 账号 UI');
else ok('index.html 包含 Cloudflare 账号 UI');
if (!html.includes('challenges.cloudflare.com/turnstile')) fail('index.html 缺少 Turnstile 加载地址');
else ok('index.html 引用 Cloudflare Turnstile');
if (/id=["'](?:wechatQrShell|demoLoginBtn)["']/.test(html)) fail('index.html 仍包含微信扫码或演示登录入口元素');
else ok('index.html 不含微信扫码/演示登录入口元素');
if (!/PBKDF2_ITERATIONS\s*=\s*100000/.test(fs.readFileSync(path.join(root, 'worker/config.js'), 'utf8'))) fail('worker/config.js PBKDF2_ITERATIONS 必须为 100000（Workers 生产上限）');
else ok('PBKDF2_ITERATIONS = 100000（符合 Workers WebCrypto 上限）');
// AudioFX 模块源一致性（frontend/audiofx.js -> index.html 内联块）
try {
  const sync = isAudioFXInSync();
  const info = computeAudioFXModuleInfo();
  if (!sync.inSync) fail('index.html 内联 AudioFX 与 frontend/audiofx.js 不一致，请运行 npm run sync:audiofx');
  else ok(`AudioFX 模块源已同步（module ${info.moduleLines} 行 / ${info.moduleBytes}B；inline ${info.inlineLines} 行 / ${info.inlineBytes}B）`);
  const markers = (html.match(/\/\* <audiofx-module:start> \*\//g) || []).length;
  const ends = (html.match(/\/\* <audiofx-module:end> \*\//g) || []).length;
  const factory = (html.match(/function createAudioFX\(/g) || []).length;
  const instance = (html.match(/const AudioFX = createAudioFX\(\{ isEnabled: \(\) => S\.soundOn \}\);/g) || []).length;
  if (markers !== 1 || ends !== 1 || factory !== 1 || instance !== 1) fail(`AudioFX 内联结构异常（start=${markers} end=${ends} factory=${factory} instance=${instance}）`);
  else ok('index.html 中 AudioFX 内联块唯一且由 createAudioFX({ isEnabled: () => S.soundOn }) 实例化');
  if (/\bwindow\.AudioFX\b|\bglobalThis\.AudioFX\b/.test(html)) fail('index.html 不得把 AudioFX 挂载到 window/globalThis');
  else ok('AudioFX 未挂载到 window/globalThis（无新增全局污染）');
} catch (err) { fail('AudioFX 模块源检查异常: ' + err.message); }
// 技能注册中心模块源一致性（frontend/skills/*.js -> index.html 内联块）
try {
  const sync = isSkillsInSync();
  const info = computeSkillsModuleInfo();
  if (!sync.inSync) fail('index.html 内联技能模块与 frontend/skills/*.js 不一致，请运行 npm run sync:skills');
  else ok(`技能模块源已同步（${info.moduleFiles} 个文件 / ${info.moduleLines} 行 / ${info.moduleBytes}B；inline ${info.inlineLines} 行 / ${info.inlineBytes}B）`);
  const markers = (html.match(/\/\* <skills-module:start> \*\//g) || []).length;
  const ends = (html.match(/\/\* <skills-module:end> \*\//g) || []).length;
  if (markers !== 1 || ends !== 1) fail(`技能模块内联标记异常（start=${markers} end=${ends}）`);
  else ok('index.html 中技能模块内联块唯一');
  if (/\bwindow\.SkillRegistry\b|\bglobalThis\.SkillRegistry\b|\bwindow\.SkillContext\b|\bglobalThis\.SkillContext\b/.test(html)) fail('技能注册中心不得挂载到 window/globalThis');
  else ok('技能注册中心未挂载到 window/globalThis（无新增全局污染）');
} catch (err) { fail('技能模块源检查异常: ' + err.message); }
// 胜利后演出模块源一致性（frontend/afterglow.js -> index.html 内联块）
try {
  const sync = isAfterglowInSync();
  const info = computeAfterglowModuleInfo();
  if (!sync.inSync) fail('index.html 内联 afterglow 模块与 frontend/afterglow.js 不一致，请运行 node scripts/sync-afterglow.mjs');
  else ok(`胜利后演出模块源已同步（${info.moduleLines} 行 / ${info.moduleBytes}B；inline ${info.inlineLines} 行 / ${info.inlineBytes}B）`);
  const markers = (html.match(/\/\* <afterglow-module:start> \*\//g) || []).length;
  const ends = (html.match(/\/\* <afterglow-module:end> \*\//g) || []).length;
  if (markers !== 1 || ends !== 1) fail(`胜利后演出模块内联标记异常（start=${markers} end=${ends}）`);
  else ok('index.html 中胜利后演出模块内联块唯一');
} catch (err) { fail('胜利后演出模块源检查异常: ' + err.message); }
for (const secretFile of ['.cloudflare-turnstile.json', '.dev.vars']) {
  if (fs.existsSync(path.join(root, secretFile))) ok(`${secretFile} 存在（本地敏感文件，已被 .gitignore 忽略）`);
}

if (failed > 0) { console.error(`[check] 静态检查失败：${failed} 项`); process.exit(1); }
console.log(`[check] 静态检查通过（${uniqueTargets.length} 个 JS 文件 + 配置/迁移/前端标记）。注意：这不是功能测试。`);