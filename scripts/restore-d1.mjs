// 从 backup-d1.mjs 生成的 SQL 备份恢复 Cloudflare D1。
// 用法：
//   node scripts/restore-d1.mjs --remote --file backups/xxx.sql --yes
//   node scripts/restore-d1.mjs --local  --file backups/xxx.sql --yes
// 安全说明：
//   1. 恢复是“整库替换”：脚本会先删除备份中出现的全部表，再导入备份 SQL；
//   2. 默认要求显式传 --yes 才会执行；--dry-run 只打印步骤；
//   3. 若存在同名 .sha256 校验文件，会先校验文件完整性，不一致立即中止。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wranglerBin = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
if (!fs.existsSync(wranglerBin)) {
  console.error('[restore] 未找到本地 wrangler，请先执行 npm install');
  process.exit(1);
}
const argv = process.argv.slice(2);
const has = (name) => argv.includes(name);
const valueOf = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
if (has('--help') || has('-h')) {
  console.log('用法: node scripts/restore-d1.mjs (--remote|--local) --file <backup.sql> --yes [--db <name>] [--dry-run] [--no-reset]');
  process.exit(0);
}
const local = has('--local') && !has('--remote');
const mode = local ? 'local' : 'remote';
const db = valueOf('--db') || 'neon-minesweeper-db';
const fileArg = valueOf('--file');
if (!fileArg) {
  console.error('[restore] 缺少 --file <backup.sql>');
  process.exit(2);
}
const file = path.resolve(process.cwd(), fileArg);
if (!fs.existsSync(file)) {
  console.error('[restore] 备份文件不存在：' + file);
  process.exit(1);
}
const bytes = fs.readFileSync(file);
const text = bytes.toString('utf8');
if (bytes.length === 0 || !/CREATE TABLE/i.test(text)) {
  console.error('[restore] 备份文件为空或不包含 CREATE TABLE，已中止');
  process.exit(1);
}
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
const checksumPath = file + '.sha256';
if (fs.existsSync(checksumPath)) {
  const expected = String(fs.readFileSync(checksumPath, 'utf8')).trim().split(/\s+/)[0].toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expected) || expected !== sha256) {
    console.error('[restore] SHA-256 校验失败！文件可能已损坏或被修改。');
    console.error('  期望: ' + expected);
    console.error('  实际: ' + sha256);
    process.exit(1);
  }
  console.log('[restore] SHA-256 校验通过: ' + sha256);
} else {
  console.log('[restore] 未找到 .sha256 校验文件，跳过校验（仍将检查 SQL 非空）');
}

const tableNames = Array.from(text.matchAll(/CREATE TABLE(?:\s+IF NOT EXISTS)?\s+"?([A-Za-z0-9_]+)"?/gi)).map((m) => m[1]);
const uniqueTables = Array.from(new Set(tableNames));
const dropOrder = ['scores', 'bests', 'sessions', 'turnstile_tokens', 'registration_events', 'metrics_hourly', 'anomaly_events', 'rate_limits', 'auth_guard', 'settings', 'd1_migrations', 'users'];
const ordered = dropOrder.filter((t) => uniqueTables.includes(t)).concat(uniqueTables.filter((t) => !dropOrder.includes(t)));
const dropSql = 'PRAGMA defer_foreign_keys=TRUE;\n' + ordered.map((t) => `DROP TABLE IF EXISTS "${t.replace(/"/g, '""')}";`).join('\n');

console.log(`[restore] 目标 D1: ${db}（${mode}） | 备份: ${file} | ${bytes.length} bytes | ${uniqueTables.length} 张表`);
console.log(`[restore] 将按以下顺序整库替换：${ordered.join(', ')}`);
if (has('--dry-run')) {
  console.log('[restore] --dry-run：未执行任何修改。');
  process.exit(0);
}
if (!has('--yes')) {
  console.error('[restore] 恢复会清空并覆盖目标数据库现有数据，请确认后追加 --yes 再执行。');
  process.exit(2);
}

function runWrangler(args) {
  const r = spawnSync(process.execPath, [wranglerBin].concat(args), { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  if (r.status !== 0) {
    if (r.stdout) process.stderr.write(String(r.stdout));
    if (r.stderr) process.stderr.write(String(r.stderr));
  }
  return r;
}
if (!has('--no-reset')) {
  console.log('[restore] 第 1 步：删除备份中包含的现有表…');
  const dropResult = runWrangler(['d1', 'execute', db, local ? '--local' : '--remote', '--command', dropSql, '--yes']);
  if (dropResult.status !== 0) {
    console.error('[restore] 删除旧表失败，未导入备份。');
    process.exit(dropResult.status || 1);
  }
}
console.log('[restore] 第 2 步：导入备份 SQL…');
const importResult = runWrangler(['d1', 'execute', db, local ? '--local' : '--remote', '--file', file, '--yes']);
if (importResult.status !== 0) {
  console.error('[restore] 导入备份失败；目标数据库现在可能是不完整状态，请修复后重试或联系维护者。');
  process.exit(importResult.status || 1);
}
console.log('[restore] 恢复完成。建议立即执行：');
console.log(`  node scripts/backup-d1.mjs ${local ? '--local' : '--remote'}`);
console.log(`  以及访问 /api/health 与 /api/state 核对服务状态。`);