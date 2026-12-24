// 雷区爆破技能黄金行为场景
import { snap, resetProbe, setPaused } from '../lib/harness.mjs';

export default async function run({ page }) {
  const steps = {};
  const ev = (fn, arg) => page.evaluate(fn, arg);

  steps.initial = await snap(page);

  await resetProbe(page);
  await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'xxl' }));
  steps.first_click = await snap(page);

  await resetProbe(page);
  await ev(() => window.__p2.helpers.chargeSafe('boom', 5));
  steps.charged_5 = await snap(page);

  await ev(() => { const S = window.NeonMines.state; S.flagMode = true; window.NeonMines.syncAll(); });
  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomButton());
  steps.flag_mode_deny = await snap(page);
  await ev(() => { const S = window.NeonMines.state; S.flagMode = false; window.NeonMines.syncAll(); });

  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomButton());
  steps.armed = await snap(page);

  const hoverInfo = await ev(() => {
    const S = window.NeonMines.state;
    let idx = -1;
    for (let i = 0; i < S.totalCells; i++) {
      const c = S.cells[i];
      if (!c.revealed && !c.flagged) { idx = i; break; }
    }
    const node = document.querySelector('#board .cell[data-i="' + idx + '"]');
    node.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    return { idx };
  });
  steps.hover_preview = await snap(page, { cells: [hoverInfo.idx] });
  steps.hover_preview.meta = hoverInfo;

  await resetProbe(page);
  await ev(() => {
    const board = document.getElementById('board');
    board.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, pointerType: 'mouse' }));
  });
  steps.hover_leave = await snap(page);

  const revealedIdx = await ev(() => {
    const S = window.NeonMines.state;
    let idx = -1;
    for (let i = 0; i < S.totalCells; i++) {
      if (S.cells[i].revealed && !S.cells[i].mine) { idx = i; break; }
    }
    return idx;
  });
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), revealedIdx);
  steps.target_invalid_revealed = await snap(page, { cells: [revealedIdx] });
  steps.target_invalid_revealed.meta = { revealedIdx };

  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomButton());
  steps.cancel_by_button = await snap(page);

  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomButton());
  const boom1 = await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    const idx = window.__p2.helpers.safeUnrevealed(0);
    const area = nm.boomArea(idx, nm.boomTierInfo().radius);
    return { idx, area };
  });
  await resetProbe(page);
  await ev(({ idx }) => window.NeonMines.handleLeftClick(idx), boom1);
  steps.used_1 = await snap(page, { cells: boom1.area });
  steps.used_1.meta = boom1;

  // 第二次使用：充能门槛 10，使用后门槛变 17
  await resetProbe(page);
  const charge2 = await ev(() => window.__p2.helpers.chargeSafe('boom', 10));
  steps.charged_use2 = await snap(page);
  steps.charged_use2.meta = charge2;
  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomButton());
  const boom2 = await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    const idx = window.__p2.helpers.safeUnrevealed(0);
    const area = nm.boomArea(idx, nm.boomTierInfo().radius);
    return { idx, area };
  });
  await resetProbe(page);
  await ev(({ idx }) => window.NeonMines.handleLeftClick(idx), boom2);
  steps.used_2 = await snap(page, { cells: boom2.area });
  steps.used_2.meta = boom2;

  // 第三次使用：充能门槛 17，使用后 tierUses=3，可升级
  await resetProbe(page);
  const charge3 = await ev(() => window.__p2.helpers.chargeSafe('boom', 15));
  steps.charged_use3 = await snap(page);
  steps.charged_use3.meta = charge3;
  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomButton());
  const boom3 = await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    const idx = window.__p2.helpers.safeUnrevealed(0);
    const area = nm.boomArea(idx, nm.boomTierInfo().radius);
    return { idx, area };
  });
  await resetProbe(page);
  await ev(({ idx }) => window.NeonMines.handleLeftClick(idx), boom3);
  steps.used_3 = await snap(page, { cells: boom3.area });
  steps.used_3.meta = boom3;

  await resetProbe(page);
  await ev(() => window.NeonMines.syncAll());
  steps.upgrade_ready = await snap(page);

  // 异常：已瞄准时升级按钮不生效
  await ev(() => {
    const S = window.NeonMines.state;
    S.boom.tier = 1; S.boom.tierUses = 3; S.boom.threshold = 20; S.boom.chargeClicks = 20;
    S.boom.usedCount = 3; S.boom.armed = false; S.previewCenter = null;
    window.NeonMines.syncAll();
  });
  await ev(() => window.NeonMines.onBoomButton());
  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomUpgrade());
  steps.upgrade_blocked_while_armed = await snap(page);
  await ev(() => window.NeonMines.onBoomButton());

  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomUpgrade());
  steps.upgrade_to_II = await snap(page);

  // 升到 III 的分支（通过状态准备到 II 的三次使用后，再走正式升级动作）
  await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    S.boom.tier = 2; S.boom.tierUses = 3; S.boom.threshold = 50; S.boom.chargeClicks = 0;
    S.boom.usedCount = 3; S.boom.armed = false; S.previewCenter = null;
    S.sweep.level = 1; S.sweep.unlockedI = true; S.sweep.unlockedII = false;
    S.sweep.charges = 0; S.sweep.armed = false; S.sweep.hoverIdx = null;
    nm.syncAll();
  });
  await resetProbe(page);
  await ev(() => window.NeonMines.onBoomUpgrade());
  steps.upgrade_to_III = await snap(page);

  // 技能交互：雷区爆破与横扫千军互相排斥瞄准；Esc 取消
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

  // 重置生命周期
  await ev(() => window.NeonMines.onBoomButton());
  await resetProbe(page);
  await ev(() => window.NeonMines.startNewGame('golden-reset'));
  steps.reset = await snap(page);

  // 结算：使用一次爆破后，揭开最后一个安全格触发胜利
  await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
  await ev(() => window.__p2.helpers.chargeSafe('boom', 5));
  await ev(() => window.NeonMines.onBoomButton());
  await ev(() => {
    const nm = window.NeonMines, S = nm.state;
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
        else { c.revealed = true; c.knownMine = false; }
      }
    }
    // 确保目标格重新成为唯一未揭开安全格
    if (last >= 0) S.cells[last].revealed = false;
    nm.syncAll();
    nm.handleLeftClick(last);
  });
  steps.win_settlement = await snap(page);

  return steps;
}