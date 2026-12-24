// 第二阶段黄金对照：node tests/phase2/compare-golden.mjs --baseline-dir <dir> --after <after-report.json> [--out <comparison.json>]
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const argOf = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
const baselineDir = path.resolve(root, argOf('--baseline-dir') || 'tests/phase2/evidence/baselines');
const afterPath = path.resolve(root, argOf('--after') || 'tests/phase2/phase2-golden-report.json');
const outPath = path.resolve(root, argOf('--out') || 'tests/phase2/comparison.json');

if (!fs.existsSync(afterPath)) throw new Error('after report 不存在: ' + afterPath);
const after = JSON.parse(fs.readFileSync(afterPath, 'utf8'));
if (!after.skills || typeof after.skills !== 'object') throw new Error('after report 缺少 skills');
const skillIds = Object.keys(after.skills);

function firstDiff(a, b, pathStr = '') {
  if (isDeepStrictEqual(a, b)) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${pathStr}.length: ${a.length} !== ${b.length}`;
    for (let i = 0; i < a.length; i++) {
      const d = firstDiff(a[i], b[i], `${pathStr}[${i}]`);
      if (d) return d;
    }
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).sort();
    for (const k of keys) {
      const d = firstDiff(a[k], b[k], pathStr ? `${pathStr}.${k}` : k);
      if (d) return d;
    }
  }
  return `${pathStr}: baseline=${JSON.stringify(a)} after=${JSON.stringify(b)}`;
}

const checks = [];
let allPassed = true;
for (const id of skillIds) {
  const baseFile = path.join(baselineDir, id + '.json');
  if (!fs.existsSync(baseFile)) {
    checks.push({ skill: id, pass: false, error: '缺少黄金基线: ' + baseFile });
    allPassed = false;
    continue;
  }
  const base = JSON.parse(fs.readFileSync(baseFile, 'utf8'));
  const baseSteps = base.steps || (base.skills && base.skills[id] && base.skills[id].steps);
  const afterSteps = after.skills[id].steps;
  const diff = firstDiff(baseSteps, afterSteps, 'steps');
  const pageErrors = after.skills[id].pageErrors || [];
  const pass = diff == null && pageErrors.length === 0;
  if (!pass) allPassed = false;
  checks.push({
    skill: id,
    pass,
    stepCount: Object.keys(afterSteps || {}).length,
    baselineStepCount: Object.keys(baseSteps || {}).length,
    firstDiff: diff,
    pageErrors
  });
  console.log(`[phase2-compare] ${id}: ${pass ? 'PASS' : 'FAIL'}${diff ? ' — ' + diff : ''}`);
}

const result = {
  kind: 'phase2-skill-golden-comparison',
  generatedAt: new Date().toISOString(),
  baselineDir: path.relative(root, baselineDir),
  afterReport: path.relative(root, afterPath),
  afterLabel: after.label || '',
  afterDistSha256: after.distSha256 || '',
  afterGit: after.git || null,
  allPassed,
  checks
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n');
console.log(`[phase2-compare] allPassed=${allPassed} -> ${path.relative(root, outPath)}`);
if (!allPassed) process.exit(1);