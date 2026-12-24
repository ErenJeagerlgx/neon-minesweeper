// 关键执行顺序：踩雷 -> 不死之身 -> 起死回生 -> 失败结算
import { snap, resetProbe, setPaused } from '../lib/harness.mjs';

export default async function run({ page }) {
  const steps = {};
  const ev = (fn, arg) => page.evaluate(fn, arg);

  await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'xxl' }));

  await setPaused(page, true);
  await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    const cand = S.candidate;
    let n = 0;
    for (let i = 0; i < S.totalCells && n < 50; i++) {
      const c = S.cells[i];
      if (!c.mine || c.revealed || c.flagged) continue;
      if (cand && (i === cand.a || i === cand.b)) continue;
      nm.toggleFlag(i);
      n++;
    }
  });
  await setPaused(page, false);
  await resetProbe(page);
  await ev(() => window.__p2.helpers.chargeSafe('immortal', 20));
  await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    S.boom.chargeClicks = 2;
    nm.onImmortalButton();
  });
  steps.prepared = await snap(page);

  const mine1 = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), mine1);
  steps.immortal_before_revive = await snap(page, { cells: [mine1] });
  steps.immortal_before_revive.meta = { mine1 };

  const mine2 = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), mine2);
  steps.revive_after_immortal = await snap(page, { cells: [mine2] });
  steps.revive_after_immortal.meta = { mine2 };

  await resetProbe(page);
  const mineBlocked = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await ev((i) => window.NeonMines.handleLeftClick(i), mineBlocked);
  steps.blocked_mine_hit_during_revive = await snap(page, { cells: [mineBlocked] });
  steps.blocked_mine_hit_during_revive.meta = { mineBlocked };

  await resetProbe(page);
  await ev(() => window.NeonMines.finishRevive());
  steps.revive_finished = await snap(page);

  const mine3 = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), mine3);
  steps.lose_settlement = await snap(page, { cells: [mine3] });
  steps.lose_settlement.meta = { mine3 };

  return steps;
}