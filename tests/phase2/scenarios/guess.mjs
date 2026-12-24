// 无伤猜测技能黄金行为场景
import { snap, resetProbe } from '../lib/harness.mjs';

export default async function run({ page }) {
  const steps = {};
  const ev = (fn, arg) => page.evaluate(fn, arg);

  steps.initial = await snap(page);

  await ev(() => window.__p2.helpers.start({ mode: 'skill', difficulty: 'hard', size: 's' }));
  await resetProbe(page);
  const first = await ev(() => window.__p2.helpers.paintGuessBoard(72, 73, 288));
  steps.detected_1 = await snap(page, { cells: [72, 73, 288] });
  steps.detected_1.meta = first;

  await resetProbe(page);
  await ev(() => window.NeonMines.toggleFlag(72));
  steps.flag_candidate_denied = await snap(page, { cells: [72, 73] });

  await resetProbe(page);
  const second = await ev(() => window.__p2.helpers.paintGuessBoard(124, 125, 0));
  steps.detected_2_ready = await snap(page, { cells: [124, 125, 0] });
  steps.detected_2_ready.meta = second;

  await resetProbe(page);
  const duplicate = await ev(() => window.__p2.helpers.paintGuessBoard(124, 125, 1));
  steps.duplicate_no_double_credit = await snap(page, { cells: [124, 125, 1] });
  steps.duplicate_no_double_credit.meta = duplicate;

  await ev(() => { const S = window.NeonMines.state; S.flagMode = true; window.NeonMines.syncAll(); });
  await resetProbe(page);
  await ev(() => window.NeonMines.onGuessButton());
  steps.flag_mode_deny = await snap(page);
  await ev(() => { const S = window.NeonMines.state; S.flagMode = false; window.NeonMines.syncAll(); });

  await resetProbe(page);
  await ev(() => window.NeonMines.onGuessButton());
  steps.activated = await snap(page, { cells: [124, 125, 1] });

  await resetProbe(page);
  await ev(() => window.NeonMines.handleLeftClick(1));
  steps.wrong_target_denied = await snap(page, { cells: [124, 125, 1] });

  await resetProbe(page);
  await ev(() => window.NeonMines.onGuessButton());
  steps.cancelled = await snap(page);

  // 重新发动并选择雷格：无伤显形 + 中断未满安全连击（与爆破/不死交互）
  await ev(() => window.NeonMines.onGuessButton());
  await ev(() => {
    const S = window.NeonMines.state;
    S.boom.chargeClicks = 2;
    S.immortal.chargeClicks = 3;
  });
  await resetProbe(page);
  await ev(() => window.NeonMines.handleLeftClick(124));
  steps.picked_mine = await snap(page, { cells: [124, 125, 1] });

  // 第二次发动：需要 3 次新的必猜预判（使用后门槛变 3）
  await resetProbe(page);
  const c1 = await ev(() => window.__p2.helpers.paintGuessBoard(61, 62, 288));
  steps.second_charge_1 = await snap(page);
  steps.second_charge_1.meta = c1;
  await ev(() => window.__p2.helpers.paintGuessBoard(114, 115, 287));
  await resetProbe(page);
  const c3 = await ev(() => window.__p2.helpers.paintGuessBoard(195, 196, 286));
  steps.second_charge_ready = await snap(page, { cells: [195, 196, 286] });
  steps.second_charge_ready.meta = c3;

  await resetProbe(page);
  await ev(() => window.NeonMines.onGuessButton());
  await resetProbe(page);
  await ev(() => window.NeonMines.handleLeftClick(196));
  steps.picked_safe_no_win = await snap(page, { cells: [195, 196, 286] });

  await resetProbe(page);
  await ev(() => window.NeonMines.startNewGame('golden-reset'));
  steps.reset = await snap(page);

  // 结算：第二次安全格选择直接清空全部安全格，触发胜利
  await ev(() => window.__p2.helpers.start({ mode: 'skill', difficulty: 'hard', size: 's' }));
  await ev(() => window.__p2.helpers.paintGuessBoard(150, 151));
  await ev(() => window.__p2.helpers.paintGuessBoard(170, 171));
  await ev(() => window.NeonMines.onGuessButton());
  await resetProbe(page);
  await ev(() => window.NeonMines.handleLeftClick(171));
  steps.win_settlement = await snap(page, { cells: [170, 171] });

  return steps;
}