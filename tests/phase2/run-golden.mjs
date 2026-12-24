// 第二阶段技能黄金测试入口：node tests/phase2/run-golden.mjs [--skill all|boom|sweep|guess|immortal|revive|critical-order] [--label baseline] [--out <file>] [--split-dir <dir>]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createHarness, assertNoErrors } from './lib/harness.mjs';
import boom from './scenarios/boom.mjs';
import sweep from './scenarios/sweep.mjs';
import guess from './scenarios/guess.mjs';
import immortal from './scenarios/immortal.mjs';
import revive from './scenarios/revive.mjs';
import criticalOrder from './scenarios/critical-order.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const argOf = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
const skillArg = argOf('--skill') || 'all';
const label = argOf('--label') || process.env.PHASE2_LABEL || 'current';
const outPath = path.resolve(root, argOf('--out') || process.env.PHASE2_OUT || 'tests/phase2/phase2-golden-report.json');
const splitDirArg = argOf('--split-dir');
const splitDir = splitDirArg ? path.resolve(root, splitDirArg) : '';
const port = Number(process.env.PHASE2_PORT || argOf('--port') || 8796);

const ALL = {
  boom,
  sweep,
  guess,
  immortal,
  revive,
  'critical-order': criticalOrder
};
const names = skillArg === 'all' ? Object.keys(ALL) : [skillArg];
for (const name of names) if (!ALL[name]) throw new Error('未知技能场景: ' + name);

function gitInfo() {
  try {
    return {
      branch: execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
      commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
    };
  } catch { return { branch: 'unknown', commit: 'unknown' }; }
}

const harness = await createHarness({ port });
const startedAt = new Date().toISOString();
const report = {
  kind: 'phase2-skill-golden',
  label,
  startedAt,
  finishedAt: '',
  distSha256: harness.distSha256,
  distBytes: harness.distBytes.length,
  browserPath: harness.browserPath,
  git: gitInfo(),
  skills: {},
  pageErrors: []
};

try {
  for (const name of names) {
    process.stdout.write(`[phase2-golden] ${name} ... `);
    const { page, ctx, errors } = await harness.openScenarioPage();
    try {
      const steps = await ALL[name]({ page });
      assert.ok(steps && typeof steps === 'object' && Object.keys(steps).length > 0, 'scenario returned empty steps');
      for (const [stepName, step] of Object.entries(steps)) {
        if (step && step.state && (step.state.status === 'won' || step.state.status === 'lost')) {
          assert.equal(Number(step.ui.mineCount), 0, `${name}.${stepName}: 结算后剩余雷数应为 0（当前显示 ${step.ui.mineCount}）`);
          assert.equal(step.ui.mineNegative, false, `${name}.${stepName}: 结算后剩余雷数不应标红/为负`);
        }
      }
      await page.waitForTimeout(30);
      assertNoErrors(errors, name);
      report.skills[name] = {
        steps,
        pageErrors: errors,
        stepsCount: Object.keys(steps).length
      };
      process.stdout.write(`ok (${Object.keys(steps).length} steps)\n`);
    } finally {
      await ctx.close();
    }
  }
  assertNoErrors(report.pageErrors, 'all');
  report.finishedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');
  console.log(`[phase2-golden] wrote ${path.relative(root, outPath)}`);
  if (splitDir) {
    fs.mkdirSync(splitDir, { recursive: true });
    for (const name of names) {
      const item = {
        kind: 'phase2-skill-golden-baseline',
        skill: name,
        label,
        recordedAt: report.finishedAt,
        distSha256: report.distSha256,
        distBytes: report.distBytes,
        git: report.git,
        steps: report.skills[name].steps,
        pageErrors: report.skills[name].pageErrors
      };
      const file = path.join(splitDir, name + '.json');
      fs.writeFileSync(file, JSON.stringify(item, null, 2) + '\n');
      console.log(`[phase2-golden] wrote ${path.relative(root, file)}`);
    }
  }
} finally {
  await harness.close();
}