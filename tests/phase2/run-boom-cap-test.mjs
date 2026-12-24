// 雷区爆破激活门槛上限 70 专项回归：验证 I/II/III 使用、升级与 UI 文案均不越过 70
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createHarness, assertNoErrors } from './lib/harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outPath = path.resolve(root, process.argv[2] || 'tests/phase2/evidence/boom-threshold-cap-70.json');
const port = Number(process.env.PHASE2_PORT || 8798);
const harness = await createHarness({ port });
const checks = [];
const record = (name, fn) => {
  try {
    const detail = fn();
    checks.push({ name, pass: true, detail: detail == null ? '' : detail });
    console.log(`[boom-cap] PASS ${name}`);
  } catch (err) {
    checks.push({ name, pass: false, detail: String(err && err.message || err) });
    throw err;
  }
};

function gitInfo() {
  try {
    return {
      branch: execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
      commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
    };
  } catch { return { branch: 'unknown', commit: 'unknown' }; }
}

const report = {
  kind: 'boom-threshold-cap-70',
  startedAt: new Date().toISOString(),
  finishedAt: '',
  git: gitInfo(),
  distSha256: harness.distSha256,
  checks,
  pageErrors: []
};

try {
  const { page, ctx, errors } = await harness.openScenarioPage();
  const ev = (fn, arg) => page.evaluate(fn, arg);
  try {
    const prepareBoom = (tier, threshold, tierUses = 0) => ev(({ tier, threshold, tierUses }) => {
      const nm = window.NeonMines, S = nm.state;
      S.boom.tier = tier;
      S.boom.tierUses = tierUses;
      S.boom.threshold = threshold;
      S.boom.chargeClicks = threshold;
      S.boom.usedCount = 0;
      S.boom.armed = false;
      S.previewCenter = null;
      S.flagMode = false;
      nm.syncAll();
      return {
        threshold: S.boom.threshold,
        cardText: document.getElementById('boomCard').innerText.replace(/\s+/g, ' ').trim(),
        upgradeTitle: document.getElementById('boomUpgradeBtn').title
      };
    }, { tier, threshold, tierUses });

    const useBoom = (setting) => ev((setting) => {
      const nm = window.NeonMines, S = nm.state;
      const logStart = S.logs.length;
      nm.onBoomButton();
      const idx = window.__p2.helpers.safeUnrevealed(0);
      nm.handleLeftClick(idx);
      return {
        idx,
        threshold: S.boom.threshold,
        chargeClicks: S.boom.chargeClicks,
        usedCount: S.boom.usedCount,
        status: S.status,
        logs: S.logs.slice(logStart).map((l) => l.text),
        cardText: document.getElementById('boomCard').innerText.replace(/\s+/g, ' ').trim()
      };
    }, setting);

    await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'xxl' }));

    // 1) I 级：65 + 5 → 70 封顶；达到 70 后继续使用不再增加
    let ui = await prepareBoom(1, 65, 0);
    record('I级门槛65时技能卡显示下轮70', () => {
      assert.match(ui.cardText, /下轮门槛 70 次/);
    });
    let r = await useBoom();
    record('I级 65 使用后到 70', () => {
      assert.equal(r.threshold, 70);
      assert.equal(r.usedCount, 1);
      assert.match(r.logs.join(' '), /下一轮需连续 70 次安全点击/);
      assert.match(r.logs.join(' '), /已达上限 70，不再增加/);
    });
    await ev(() => window.__p2.helpers.chargeSafe('boom', 70));
    r = await useBoom();
    record('I级门槛达到70后再使用仍为70', () => {
      assert.equal(r.threshold, 70);
      assert.equal(r.chargeClicks, 0);
      assert.match(r.logs.join(' '), /下一轮需连续 70 次安全点击/);
      assert.doesNotMatch(r.logs.join(' '), /75 次/);
      assert.match(r.cardText, /下轮门槛 70 次/);
    });

    // 2) II 级：65 + 7 → 70 封顶；再次使用保持 70
    await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'xxl' }));
    await prepareBoom(2, 65, 0);
    r = await useBoom();
    record('II级 65+7 封顶到70', () => {
      assert.equal(r.threshold, 70);
      assert.match(r.logs.join(' '), /已达上限 70，不再增加/);
    });
    await ev(() => window.__p2.helpers.chargeSafe('boom', 70));
    r = await useBoom();
    record('II级门槛达到70后再使用仍为70', () => {
      assert.equal(r.threshold, 70);
      assert.doesNotMatch(r.logs.join(' '), /77 次/);
    });

    // 3) III 级：61 + 9 → 70 封顶；再次使用保持 70
    await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'xxl' }));
    await prepareBoom(3, 61, 0);
    r = await useBoom();
    record('III级 61+9 封顶到70', () => {
      assert.equal(r.threshold, 70);
      assert.match(r.logs.join(' '), /已达上限 70，不再增加/);
    });
    await ev(() => window.__p2.helpers.chargeSafe('boom', 70));
    r = await useBoom();
    record('III级门槛达到70后再使用仍为70', () => {
      assert.equal(r.threshold, 70);
      assert.doesNotMatch(r.logs.join(' '), /79 次/);
    });

    // 4) 升级：门槛 70 时升级仍为 70，且 I 级 65 升级也只到 70
    await prepareBoom(1, 65, 3);
    const up65 = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      nm.onBoomUpgrade();
      return {
        tier: S.boom.tier,
        threshold: S.boom.threshold,
        logs: S.logs.slice(-2).map((l) => l.text),
        cardText: document.getElementById('boomCard').innerText.replace(/\s+/g, ' ').trim()
      };
    });
    record('I级门槛65升级II封顶到70', () => {
      assert.equal(up65.tier, 2);
      assert.equal(up65.threshold, 70);
      assert.match(up65.logs.join(' '), /已达上限 70/);
      assert.match(up65.cardText, /下轮门槛 70 次/);
    });

    ui = await prepareBoom(2, 70, 3);
    record('门槛70时可升级按钮提示上限', () => {
      assert.match(ui.upgradeTitle, /首次充能门槛 70 次（已达上限 70）/);
    });
    const up70 = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      nm.onBoomUpgrade();
      return {
        tier: S.boom.tier,
        threshold: S.boom.threshold,
        logs: S.logs.slice(-2).map((l) => l.text),
        toasts: window.__p2.toasts.map((t) => t.text),
        cardText: document.getElementById('boomCard').innerText.replace(/\s+/g, ' ').trim()
      };
    });
    record('门槛70升级III仍为70且不出现80', () => {
      assert.equal(up70.tier, 3);
      assert.equal(up70.threshold, 70);
      assert.match(up70.logs.join(' '), /首次门槛 70 次安全点击（已达上限 70）/);
      assert.match(up70.toasts.join(' '), /已达门槛上限 70/);
      assert.doesNotMatch(up70.logs.join(' '), /80/);
      assert.match(up70.cardText, /下轮门槛 70 次/);
    });

    // 5) 重置恢复初始门槛 5
    const reset = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      nm.startNewGame('boom-cap-reset');
      return { tier: S.boom.tier, threshold: S.boom.threshold, chargeClicks: S.boom.chargeClicks, status: S.status };
    });
    record('重新开局门槛重置为5', () => {
      assert.equal(reset.threshold, 5);
      assert.equal(reset.chargeClicks, 0);
      assert.equal(reset.tier, 1);
    });

    // 6) 玩法说明（中英文）明确写出上限 70
    const rules = await ev(() => {
      const zh = document.querySelector('[data-lang-panel="zh"]');
      const en = document.querySelector('[data-lang-panel="en"]');
      return {
        zh: zh ? zh.innerText.replace(/\s+/g, ' ').trim() : '',
        en: en ? en.innerText.replace(/\s+/g, ' ').trim() : ''
      };
    });
    record('中英文玩法说明包含门槛上限70', () => {
      assert.match(rules.zh, /门槛上限 70 次/);
      assert.match(rules.zh, /61 → 70 → 70/);
      assert.match(rules.zh, /若升级前已达 70 则保持 70/);
      assert.ok(rules.en.includes('maximum threshold of 70'));
      assert.ok(rules.en.includes('61 → 70 → 70'));
      assert.ok(rules.en.includes('capped at 70'));
    });

    assertNoErrors(errors, 'boom-cap');
    report.pageErrors = errors;
    report.finishedAt = new Date().toISOString();
  } finally {
    await ctx.close();
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');
  console.log(`[boom-cap] ${checks.length}/${checks.length} checks passed; wrote ${path.relative(root, outPath)}`);
} finally {
  await harness.close();
}