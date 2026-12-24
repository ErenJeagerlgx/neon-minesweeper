// 横扫千军 I / II 技能黄金行为场景
import { snap, resetProbe } from '../lib/harness.mjs';

export default async function run({ page }) {
  const steps = {};
  const ev = (fn, arg) => page.evaluate(fn, arg);

  steps.initial = await snap(page);

  // 正常解锁路径：先完成雷区爆破 II 升级（通过正式升级动作触发解锁）
  await ev(async () => {
    const nm = window.NeonMines, S = nm.state;
    await window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' });
    S.boom.tier = 1; S.boom.tierUses = 3; S.boom.threshold = 20; S.boom.chargeClicks = 0;
    nm.syncAll();
  });
  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomUpgrade());
  steps.unlocked_I = await snap(page);

  // 异常：标记模式下无法发动
  await ev(() => { const S = window.NeonMines.state; S.flagMode = true; window.NeonMines.syncAll(); });
  await resetProbe(page);
  await ev(() => window.NeonMines.onSweepButton());
  steps.flag_mode_deny = await snap(page);
  await ev(() => { const S = window.NeonMines.state; S.flagMode = false; window.NeonMines.syncAll(); });

  await resetProbe(page);
  await ev(() => window.NeonMines.onSweepButton());
  steps.armed_I = await snap(page);

  const hoverInfo = await ev(() => {
    const S = window.NeonMines.state;
    const idx = window.__p2.helpers.safeUnrevealed(0);
    const node = document.querySelector('#board .cell[data-i="' + idx + '"]');
    node.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    return { idx };
  });
  steps.hover_I = await snap(page, { cells: [hoverInfo.idx] });
  steps.hover_I.meta = hoverInfo;

  await resetProbe(page);
  await ev(() => {
    document.getElementById('board').dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, pointerType: 'mouse' }));
  });
  steps.hover_clear_I = await snap(page);

  await resetProbe(page);
  await ev(() => window.NeonMines.onSweepButton());
  steps.cancel_I = await snap(page);

  // 正常使用横扫千军 I
  await resetProbe(page);
  await ev(() => window.NeonMines.onSweepButton());
  const sweep1 = await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    const idx = window.__p2.helpers.safeUnrevealed(0);
    const area = nm.sweepArea(idx, 1);
    return { idx, area };
  });
  await resetProbe(page);
  await ev(({ idx }) => window.NeonMines.handleLeftClick(idx), sweep1);
  steps.target_I = await snap(page, { cells: sweep1.area });
  steps.target_I.meta = sweep1;

  // 异常：无剩余次数时点击按钮无反应
  await resetProbe(page);
  await ev(() => window.NeonMines.onSweepButton());
  steps.activate_no_charges = await snap(page);

  // 进阶 II：雷区爆破 III 升级奖励
  await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    S.boom.tier = 2; S.boom.tierUses = 3; S.boom.threshold = 50; S.boom.chargeClicks = 0;
    nm.syncAll();
  });
  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomUpgrade());
  steps.unlocked_II = await snap(page);

  await resetProbe(page);
  await ev(() => window.NeonMines.onSweepButton());
  steps.armed_II = await snap(page);

  const sweep2 = await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    const idx = window.__p2.helpers.safeUnrevealed(0);
    const area = nm.sweepArea(idx, 2);
    return { idx, area };
  });
  await resetProbe(page);
  await ev(({ idx }) => window.NeonMines.handleLeftClick(idx), sweep2);
  steps.target_II = await snap(page, { cells: sweep2.area });
  steps.target_II.meta = sweep2;

  // 技能交互：瞄准状态互斥 + Esc 取消
  await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    S.boom.tier = 3; S.boom.tierUses = 0; S.boom.threshold = 5; S.boom.chargeClicks = 5;
    S.boom.armed = false; S.boom.usedCount = 2;
    S.sweep.level = 2; S.sweep.unlockedI = true; S.sweep.unlockedII = true;
    S.sweep.charges = 1; S.sweep.armed = false; S.sweep.hoverIdx = null;
    nm.syncAll();
  });
  await resetProbe(page);
  await ev(() => { window.NeonMines.onBoomButton(); window.NeonMines.onSweepButton(); });
  steps.interaction_sweep_overrides_boom = await snap(page);
  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomButton());
  steps.interaction_boom_overrides_sweep = await snap(page);
  await resetProbe(page);
  await page.keyboard.press('Escape');
  steps.interaction_escape_cancel = await snap(page);

  await resetProbe(page);
  await ev(() => window.NeonMines.startNewGame('golden-reset'));
  steps.reset = await snap(page);

  // 结算：使用一次横扫千军后清空最后一个安全格
  await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
  await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    S.boom.tier = 1; S.boom.tierUses = 3; S.boom.threshold = 20; S.boom.chargeClicks = 0;
    nm.syncAll();
    nm.onBoomUpgrade();
    nm.onSweepButton();
    const idx = window.__p2.helpers.safeUnrevealed(0);
    nm.handleLeftClick(idx);
  });
  await resetProbe(page);
  await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    let last = -1;
    for (let i = 0; i < S.totalCells; i++) {
      const c = S.cells[i];
      if (!c.mine && !c.revealed) {
        if (last === -1) last = i;
        else c.revealed = true;
      }
    }
    if (last >= 0) S.cells[last].revealed = false;
    nm.syncAll();
    nm.handleLeftClick(last);
  });
  steps.win_settlement = await snap(page);

  return steps;
}