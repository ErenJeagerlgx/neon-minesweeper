// 起死回生技能黄金行为场景
import { snap, resetProbe, setPaused } from '../lib/harness.mjs';

async function flagMines(page, count) {
  await setPaused(page, true);
  const picked = await page.evaluate((n) => {
    const nm = window.NeonMines, S = nm.state;
    const cand = S.candidate;
    const picked = [];
    for (let i = 0; i < S.totalCells && picked.length < n; i++) {
      const c = S.cells[i];
      if (!c.mine || c.revealed || c.flagged) continue;
      if (cand && (i === cand.a || i === cand.b)) continue;
      nm.toggleFlag(i);
      picked.push(i);
    }
    return picked;
  }, count);
  await setPaused(page, false);
  await resetProbe(page);
  return picked;
}

export default async function run({ page }) {
  const steps = {};
  const ev = (fn, arg) => page.evaluate(fn, arg);

  steps.initial = await snap(page);

  steps.eligibility_checks = await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    const saved = { mode: S.mode, difficulty: S.difficulty, size: S.size };
    const combos = [
      ['skill', 'hard', 'xxl'], ['skill', 'hell', 'xxl'], ['skill', 'easy', 'xxl'],
      ['skill', 'hard', 'xl'], ['normal', 'hard', 'xxl'], ['skill', 'hell', 'xl'], ['normal', 'easy', 'l']
    ];
    const out = combos.map(([mode, difficulty, size]) => {
      S.mode = mode; S.difficulty = difficulty; S.size = size;
      return { mode, difficulty, size, eligible: nm.reviveSkillEligible() };
    });
    S.mode = saved.mode; S.difficulty = saved.difficulty; S.size = saved.size;
    return out;
  });

  await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'xxl' }));
  await resetProbe(page);
  steps.started_xxl = await snap(page);

  const first49 = await flagMines(page, 49);
  steps.flagged_49 = await snap(page);

  await resetProbe(page);
  await ev((i) => { window.NeonMines.toggleFlag(i); window.NeonMines.toggleFlag(i); }, first49[0]);
  steps.unflag_reflag_no_double = await snap(page);

  await resetProbe(page);
  const fiftieth = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await ev((i) => window.NeonMines.toggleFlag(i), fiftieth);
  steps.flag_50_charge = await snap(page);
  steps.flag_50_charge.meta = { fiftieth };

  const safeFlagIdx = await ev(() => {
    const S = window.NeonMines.state, cand = S.candidate;
    for (let i = 0; i < S.totalCells; i++) {
      const c = S.cells[i];
      if (!c.mine && !c.revealed && !c.flagged && (!cand || (i !== cand.a && i !== cand.b))) return i;
    }
    return -1;
  });
  await resetProbe(page);
  await ev((i) => window.NeonMines.toggleFlag(i), safeFlagIdx);
  steps.wrong_flag_safe = await snap(page, { cells: [safeFlagIdx] });
  steps.wrong_flag_safe.meta = { safeFlagIdx };

  // 被动触发：全屏红闪 4.5 秒，不立即判负
  const reviveMine1 = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await ev(() => {
    const S = window.NeonMines.state;
    S.boom.chargeClicks = 2;
    S.immortal.chargeClicks = 3;
  });
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), reviveMine1);
  steps.revive_triggered = await snap(page, { cells: [reviveMine1] });
  steps.revive_triggered.meta = { reviveMine1 };

  // 复活期间所有操作被锁定
  await resetProbe(page);
  await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    nm.handleLeftClick(window.__p2.helpers.safeUnrevealed(0));
    nm.toggleFlag(window.__p2.helpers.mineUnflagged(0));
    nm.onBoomButton();
    nm.onSweepButton();
    nm.onGuessButton();
    nm.onImmortalButton();
    document.getElementById('flagToggle').click();
  });
  steps.blocked_during_revive = await snap(page);

  await page.waitForTimeout(4650);
  steps.revive_finished_timer = await snap(page);

  // 叠加次数：再插 100 个正确旗 -> 2 次机会，连续触发两次
  await flagMines(page, 100);
  steps.stacked_two_charges = await snap(page);

  const reviveMine2 = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), reviveMine2);
  steps.stack_first_trigger = await snap(page, { cells: [reviveMine2] });
  steps.stack_first_trigger.meta = { reviveMine2 };

  await resetProbe(page);
  await ev(() => window.NeonMines.finishRevive());
  const reviveMine3 = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), reviveMine3);
  steps.stack_second_trigger = await snap(page, { cells: [reviveMine3] });
  steps.stack_second_trigger.meta = { reviveMine3 };

  await ev(() => window.NeonMines.finishRevive());

  // 次数耗尽后踩雷才判负并进入失败结算
  const loseMine = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), loseMine);
  steps.zero_charge_lose = await snap(page, { cells: [loseMine] });
  steps.zero_charge_lose.meta = { loseMine };

  // 重置时清除 4.5 秒复活计时器：等待后不得出现迟到日志/状态
  await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'xxl' }));
  await flagMines(page, 50);
  const resetMine = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), resetMine);
  await resetProbe(page);
  await ev(() => window.NeonMines.startNewGame('golden-reset-during-revive'));
  steps.reset_during_revive_immediate = await snap(page);
  await page.waitForTimeout(4650);
  steps.reset_during_revive_after_wait = await snap(page);

  return steps;
}