// 起死回生扩展至极限 XL 专项回归：资格、面板显隐、50 旗充能、被动复活、与天眼/踩雷顺序、XXL 兼容与 Worker 校验
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createHarness, assertNoErrors } from './lib/harness.mjs';
import { sanitizeSkills } from '../../worker/validate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outPath = path.resolve(root, process.argv[2] || 'tests/phase2/evidence/revive-xl.json');
const port = Number(process.env.PHASE2_PORT || 8800);
const harness = await createHarness({ port });
const checks = [];
const record = (name, fn) => {
  try {
    const detail = fn();
    checks.push({ name, pass: true, detail: detail == null ? '' : detail });
    console.log(`[revive-xl] PASS ${name}`);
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
  kind: 'revive-xl',
  startedAt: new Date().toISOString(),
  finishedAt: '',
  git: gitInfo(),
  distSha256: harness.distSha256,
  checks,
  details: {},
  pageErrors: []
};

try {
  // Worker 战绩校验：同一字段契约，新增 XL 合法，继续拒绝小棋盘伪造
  record('Worker 校验允许技能模式困难/地狱 XL 的 reviveUsed，仍拒绝小棋盘伪造', () => {
    const xl = JSON.parse(sanitizeSkills({ boomTier: 'I', reviveUsed: 1 }, 'skill', 'hard', 'xl', 137));
    const hellXl = JSON.parse(sanitizeSkills({ boomTier: 'III', reviveUsed: 2 }, 'skill', 'hell', 'xl', 216));
    const xxl = JSON.parse(sanitizeSkills({ boomTier: 'I', reviveUsed: 1 }, 'skill', 'hard', 'xxl', 875));
    const lBad = sanitizeSkills({ boomTier: 'I', reviveUsed: 1 }, 'skill', 'hard', 'l', 101);
    const mBad = sanitizeSkills({ boomTier: 'I', reviveUsed: 1 }, 'skill', 'hard', 'm', 70);
    assert.equal(xl.reviveUsed, 1);
    assert.equal(hellXl.reviveUsed, 2);
    assert.equal(xxl.reviveUsed, 1);
    assert.equal(lBad, undefined);
    assert.equal(mBad, undefined);
    return { xl, hellXl, xxl };
  });

  const { page, ctx, errors } = await harness.openScenarioPage();
  const ev = (fn, arg) => page.evaluate(fn, arg);
  try {
    const matrix = [];
    for (const c of [
      { mode: 'skill', difficulty: 'hard', size: 'xl', expect: true, tag: 'SKILL MODE · 6' },
      { mode: 'skill', difficulty: 'hell', size: 'xl', expect: true, tag: 'SKILL MODE · 6' },
      { mode: 'skill', difficulty: 'hard', size: 'xxl', expect: true, tag: 'SKILL MODE · 6' },
      { mode: 'skill', difficulty: 'hell', size: 'xxl', expect: true, tag: 'SKILL MODE · 6' },
      { mode: 'skill', difficulty: 'hard', size: 'l', expect: false, tag: 'SKILL MODE · 5' },
      { mode: 'skill', difficulty: 'hard', size: 'm', expect: false, tag: 'SKILL MODE · 5' },
      { mode: 'normal', difficulty: 'hard', size: 'xl', expect: false, tag: 'SKILL MODE · 5' },
      { mode: 'skill', difficulty: 'easy', size: 'xl', expect: false, tag: 'SKILL MODE · 5' }
    ]) {
      const r = await ev((c) => {
        const nm = window.NeonMines, S = nm.state;
        S.mode = c.mode; S.difficulty = c.difficulty; S.size = c.size;
        nm.startNewGame('eligibility');
        return {
          eligible: nm.reviveSkillEligible(),
          reviveVisible: !document.getElementById('reviveCard').classList.contains('hidden'),
          panelTag: document.getElementById('skillPanelTag').textContent,
          rows: S.rows, cols: S.cols, mines: S.totalMines
        };
      }, c);
      matrix.push({ ...c, ...r });
    }
    record('资格矩阵：仅技能模式困难/地狱 + 极限 XL / 极端 XXL 启用起死回生', () => {
      for (const r of matrix) {
        assert.equal(r.eligible, r.expect, `${r.mode}/${r.difficulty}/${r.size}`);
        assert.equal(r.reviveVisible, r.expect, `${r.mode}/${r.difficulty}/${r.size} card`);
        assert.equal(r.panelTag, r.tag, `${r.mode}/${r.difficulty}/${r.size} tag`);
      }
      const hardXl = matrix.find((r) => r.mode === 'skill' && r.difficulty === 'hard' && r.size === 'xl');
      assert.equal(hardXl.rows, 28); assert.equal(hardXl.cols, 28); assert.equal(hardXl.mines, 137);
      const hellXl = matrix.find((r) => r.mode === 'skill' && r.difficulty === 'hell' && r.size === 'xl');
      assert.equal(hellXl.rows, 34); assert.equal(hellXl.cols, 34); assert.equal(hellXl.mines, 216);
    });
    report.details.matrix = matrix;

    const rules = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'skill'; S.difficulty = 'hard'; S.size = 'xl';
      nm.startNewGame('rules');
      const zh = document.querySelector('[data-lang-panel="zh"]').innerText;
      const en = document.querySelector('[data-lang-panel="en"]').innerText;
      const promo = document.getElementById('guidePanel').innerText;
      const logs = S.logs.map((l) => l.text);
      return { zh, en, promo, logs };
    });
    record('极限 XL 起死回生规则、指南与开局日志文案齐全', () => {
      assert.match(rules.zh, /起死回生（困难 \/ 地狱 · 极限 XL \/ 极端 XXL 专属）/);
      assert.match(rules.zh, /极限 XL[\s\S]*极端 XXL/);
      assert.match(rules.en, /Revive \(Expert \/ Inferno · Giant XL \/ Extreme XXL only\)/);
      assert.match(rules.en, /Giant XL[\s\S]*Extreme XXL/);
      assert.match(rules.promo, /极限 XL \/ 极端 XXL/);
      assert.match(rules.logs.join(' '), /极限 XL 专属技能「起死回生」已启用/);
    });
    report.details.rules = { zhOk: true, enOk: true, logs: rules.logs };

    // 在实际 XL 棋盘游玩：50 面正确旗 → 1 次起死回生；同时验证天眼扫描与被动复活的执行顺序
    await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'xl' }));
    const charged = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      const mines = [];
      const cand = S.candidate;
      for (let i = 0; i < S.totalCells && mines.length < 50; i++) {
        if(!S.cells[i].mine || S.cells[i].flagged) continue;
        if(cand && (i === cand.a || i === cand.b)) continue;
        mines.push(i);
      }
      const toastsBefore = document.querySelectorAll('#toastWrap .toast').length;
      for (const i of mines) nm.toggleFlag(i);
      const card = document.getElementById('reviveCard');
      return {
        flagged: mines.length,
        charges: S.revive.charges,
        flagProgress: S.revive.flagProgress,
        correctFlags: S.revive.correctFlags,
        cardClass: card.className,
        cardText: card.innerText.replace(/\s+/g, ' ').trim(),
        tagText: document.getElementById('reviveTag').textContent,
        footText: document.getElementById('reviveFoot').textContent,
        hasMeter: !!card.querySelector('.skill-meter'),
        buttonText: document.getElementById('reviveBtn').textContent,
        toastsAfter: document.querySelectorAll('#toastWrap .toast').length - toastsBefore
      };
    });
    record('极限 XL 上正确标出 50 个雷位获得 1 次起死回生，且界面不泄露进度/次数', () => {
      assert.equal(charged.flagged, 50);
      assert.equal(charged.charges, 1);
      assert.equal(charged.flagProgress, 0);
      assert.equal(charged.correctFlags, 50);
      assert.doesNotMatch(charged.cardClass, /is-ready/);
      assert.equal(charged.hasMeter, false);
      assert.equal(charged.tagText, '被动 · 可叠加');
      assert.equal(charged.footText, '正确标旗自动积蓄 · 进度与次数隐藏');
      assert.equal(charged.buttonText, '被动待命');
      assert.equal(charged.toastsAfter, 0);
    });
    report.details.charged = charged;

    // 天眼已激活并瞄准时点击雷格：只执行天眼扫描（不揭开、不触发复活）
    const order1 = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      S.skyeye.progress = 3; S.skyeye.charge = 1; S.skyeye.active = false; S.skyeye.armed = false;
      nm.syncAll();
      document.getElementById('skyEyeBtn').click();
      const armed = S.skyeye.armed;
      let idx = -1;
      for (let i = 0; i < S.totalCells; i++) {
        if(S.cells[i].mine && !S.cells[i].revealed && !S.cells[i].flagged){ idx = i; break; }
      }
      nm.handleLeftClick(idx);
      return {
        armed, idx,
        skyActive: S.skyeye.active,
        skyFlash: S.skyeye.flashCells.length,
        reviveActive: S.revive.active,
        reviveCharges: S.revive.charges,
        reviveUsed: S.stats.reviveUsed,
        mineRevealed: S.cells[idx].revealed,
        status: S.status
      };
    });
    record('技能顺序①：天眼瞄准中点雷只扫描，不揭开雷格也不消耗起死回生', () => {
      assert.equal(order1.armed, true);
      assert.equal(order1.skyActive, true);
      assert.ok(order1.skyFlash >= 1);
      assert.equal(order1.reviveActive, false);
      assert.equal(order1.reviveCharges, 1);
      assert.equal(order1.reviveUsed, 0);
      assert.equal(order1.mineRevealed, false);
      assert.equal(order1.status, 'playing');
    });
    report.details.order1 = order1;

    // 紧接着再次点击同一雷格：天眼已结束瞄准，无其他技能发动 → 起死回生被动触发
    const order2 = await ev((idx) => {
      const nm = window.NeonMines, S = nm.state;
      nm.handleLeftClick(idx);
      return {
        reviveActive: S.revive.active,
        reviveCharges: S.revive.charges,
        reviveUsed: S.stats.reviveUsed,
        reviveSaves: S.stats.reviveSaves,
        mineRevealed: S.cells[idx].revealed,
        mineFlagged: S.cells[idx].flagged,
        status: S.status,
        logs: S.logs.slice(-2).map((l) => l.text),
        reviveClass: document.getElementById('reviveCard').className,
        reviveFxRun: document.getElementById('reviveFx').classList.contains('run')
      };
    }, order1.idx);
    record('技能顺序②：随后点同一雷格触发起死回生，不判负且雷格保持未揭开', () => {
      assert.equal(order2.reviveActive, true);
      assert.equal(order2.reviveCharges, 0);
      assert.equal(order2.reviveUsed, 1);
      assert.equal(order2.reviveSaves, 1);
      assert.equal(order2.mineRevealed, false);
      assert.equal(order2.mineFlagged, false);
      assert.equal(order2.status, 'playing');
      assert.match(order2.logs.join(' '), /「起死回生」被动触发/);
      assert.match(order2.reviveClass, /is-reviving/);
      assert.equal(order2.reviveFxRun, true);
    });
    report.details.order2 = order2;

    await page.waitForTimeout(4650);
    const afterRevive = await ev((idx) => {
      const S = window.NeonMines.state;
      return {
        reviveActive: S.revive.active,
        status: S.status,
        mineRevealed: S.cells[idx].revealed,
        reviveClass: document.getElementById('reviveCard').className,
        logs: S.logs.slice(-2).map((l) => l.text)
      };
    }, order1.idx);
    record('XL 上起死回生 4.5 秒后完成，恢复正常扫雷且不消耗剩余次数', () => {
      assert.equal(afterRevive.reviveActive, false);
      assert.equal(afterRevive.status, 'playing');
      assert.equal(afterRevive.mineRevealed, false);
      assert.doesNotMatch(afterRevive.reviveClass, /is-reviving/);
      assert.match(afterRevive.logs.join(' '), /完成复活，恢复正常扫雷/);
    });
    report.details.afterRevive = afterRevive;

    // 现有 XXL 日志原文保持不变（兼容旧黄金）
    const xxl = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      S.mode = 'skill'; S.difficulty = 'hard'; S.size = 'xxl';
      nm.startNewGame('xxl');
      return { eligible: nm.reviveSkillEligible(), logs: S.logs.map((l) => l.text), rows: S.rows, cols: S.cols };
    });
    record('既有极端 XXL 起死回生资格与日志保持原样', () => {
      assert.equal(xxl.eligible, true);
      assert.equal(xxl.rows, 50); assert.equal(xxl.cols, 100);
      assert.match(xxl.logs.join(' '), /极端 XXL 专属技能「起死回生」已启用/);
    });
    report.details.xxl = xxl;

    await assertNoErrors(errors);
    report.pageErrors = errors.slice();
  } finally {
    await ctx.close();
  }
  report.finishedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(`[revive-xl] ALL ${checks.length}/${checks.length} PASS -> ${path.relative(root, outPath)}`);
} catch (err) {
  report.finishedAt = new Date().toISOString();
  report.failure = String(err && err.stack || err);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.error('[revive-xl] FAIL', err);
  process.exitCode = 1;
} finally {
  await harness.close();
}