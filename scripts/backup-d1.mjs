// 备份 Cloudflare D1 数据库为 SQL 文件，并生成 SHA-256 校验与清单。
// 用法：
//   node scripts/backup-d1.mjs                 # 备份远程生产 D1（默认）
//   node scripts/backup-d1.mjs --local         # 备份本地 wrangler dev 的 D1
//   node scripts/backup-d1.mjs --output backups/my.sql
// 说明：输出目录 backups/ 已在 .gitignore 中；备份文件含用户数据与密码哈希，请按敏感文件保管。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wranglerBin = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
if (!fs.existsSync(wranglerBin)) {
  console.error('[backup] 未找到本地 wrangler，请先执行 npm install');
  process.exit(1);
}

const argv = process.argv.slice(2);
const has = (name) => argv.includes(name);
const valueOf = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
if (has('--help') || has('-h')) {
  console.log('用法: node scripts/backup-d1.mjs [--local] [--remote] [--db <name>] [--output <file.sql>]');
  process.exit(0);
}
const local = has('--local') && !has('--remote');
const db = valueOf('--db') || 'neon-minesweeper-db';
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const requested = valueOf('--output') || '';
const output = path.resolve(root, requested || path.join('backups', `neon-minesweeper-${local ? 'local' : 'remote'}-${stamp}.sql`));
fs.mkdirSync(path.dirname(output), { recursive: true });

console.log(`[backup] 导出 ${db}（${local ? 'local' : 'remote'}）→ ${output}`);
const result = spawnSync(process.execPath, [
  wranglerBin, 'd1', 'export', db, local ? '--local' : '--remote', '--output', output, '--skip-confirmation'
], { cwd: root, stdio: 'inherit', env: process.env });
if (result.status !== 0) {
  console.error('[backup] wrangler d1 export 失败，未生成可用备份');
  process.exit(result.status || 1);
}
if (!fs.existsSync(output)) {
  console.error('[backup] 导出命令已返回，但未找到输出文件');
  process.exit(1);
}
const bytes = fs.readFileSync(output);
if (bytes.length === 0) {
  console.error('[backup] 导出文件为空，拒绝作为有效备份');
  process.exit(1);
}
const text = bytes.toString('utf8');
const tables = (text.match(/CREATE TABLE/gi) || []).length;
const inserts = (text.match(/INSERT INTO/gi) || []).length;
if (tables === 0) {
  console.error('[backup] 导出文件不含 CREATE TABLE，可能不是有效 D1 SQL 备份');
  process.exit(1);
}
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
const checksumPath = output + '.sha256';
const manifestPath = output + '.manifest.json';
const manifest = {
  format: 'neon-minesweeper-d1-backup-manifest-v1',
  createdAt: new Date().toISOString(),
  database: db,
  mode: local ? 'local' : 'remote',
  file: path.basename(output),
  bytes: bytes.length,
  sha256,
  createTableStatements: tables,
  insertStatements: inserts,
  restoreHint: `node scripts/restore-d1.mjs ${local ? '--local' : '--remote'} --file ${path.basename(output)} --yes`
};
fs.writeFileSync(checksumPath, `${sha256}  ${path.basename(output)}\n`, 'utf8');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`[backup] 成功 ${bytes.length} bytes | SHA-256 ${sha256}`);
console.log(`[backup] 表结构 ${tables} 条 | 数据 INSERT ${inserts} 条`);
console.log(`[backup] 校验文件 ${checksumPath}`);
console.log(`[backup] 清单文件 ${manifestPath}`);