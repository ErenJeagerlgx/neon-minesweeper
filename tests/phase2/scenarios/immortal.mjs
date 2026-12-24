// 不死之身技能黄金行为场景
import { snap, resetProbe } from '../lib/harness.mjs';

export default async function run({ page }) {
  const steps = {};
  const ev = (fn, arg) => page.evaluate(fn, arg);

  steps.initial = await snap(page);

  await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
  await resetProbe(page);
  await ev(() => window.__p2.helpers.chargeSafe('immortal', 19));
  steps.charge_19 = await snap(page);
  await resetProbe(page);
  await ev(() => window.__p2.helpers.chargeSafe('immortal', 20));
  steps.charged_20 = await snap(page);

  await ev(() => { const S = window.NeonMines.state; S.flagMode = true; window.NeonMines.syncAll(); });
  await resetProbe(page);
  await ev(() => window.NeonMines.onImmortalButton());
  steps.flag_mode_deny = await snap(page);
  await ev(() => { const S = window.NeonMines.state; S.flagMode = false; window.NeonMines.syncAll(); });

  await resetProbe(page);
  await ev(() => window.NeonMines.onImmortalButton());
  steps.armed = await snap(page);

  const revealedIdx = await ev(() => {
    const S = window.NeonMines.state;
    for (let i = 0; i < S.totalCells; i++) if (S.cells[i].revealed) return i;
    return 0;
  });
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), revealedIdx);
  steps.target_invalid_revealed = await snap(page, { cells: [revealedIdx] });
  steps.target_invalid_revealed.meta = { revealedIdx };

  await resetProbe(page);
  await ev(() => window.NeonMines.onImmortalButton());
  steps.cancel_keeps_use = await snap(page);

  // 命中地雷：原地重生
  await resetProbe(page);
  await ev(() => window.NeonMines.onImmortalButton());
  const mineIdx = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), mineIdx);
  steps.rebirth_mine = await snap(page, { cells: [mineIdx] });
  steps.rebirth_mine.meta = { mineIdx };

  await resetProbe(page);
  await ev(() => window.NeonMines.onImmortalButton());
  steps.activate_spent_noop = await snap(page);

  await resetProbe(page);
  await ev(() => window.NeonMines.startNewGame('golden-reset'));
  steps.reset = await snap(page);

  // 安全格目标分支
  await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
  await ev(() => window.__p2.helpers.chargeSafe('immortal', 20));
  await ev(() => window.NeonMines.onImmortalButton());
  const safeIdx = await ev(() => window.__p2.helpers.safeUnrevealed(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), safeIdx);
  steps.safe_target = await snap(page, { cells: [safeIdx] });
  steps.safe_target.meta = { safeIdx };

  // 闭合矩形开局奖励：清空已揭开区，构造闭合 3×3 开局 -> 检测矩形 -> 第一次免费 -> 连续 20 次安全点击 -> 第二次就绪
  await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
  const rectInfo = await ev(() => {
    const nm = window.NeonMines, S = nm.state;
    for (let i = 0; i < S.totalCells; i++) {
      S.cells[i].revealed = false;
      S.cells[i].knownMine = false;
      S.cells[i].bySkill = false;
      S.cells[i].boom = false;
      S.cells[i].flagged = false;
    }
    // 寻找一块 3×3 非雷区域并标记为已揭开；外圈全部未揭开
    let rect = null;
    for (let r = 0; r <= S.rows - 3 && !rect; r++) {
      for (let c = 0; c <= S.cols - 3 && !rect; c++) {
        let ok = true;
        for (let dr = 0; dr < 3 && ok; dr++) for (let dc = 0; dc < 3; dc++) {
          if (S.cells[(r + dr) * S.cols + c + dc].mine) { ok = false; break; }
        }
        if (ok) rect = { r, c, h: 3, w: 3 };
      }
    }
    for (let dr = 0; dr < rect.h; dr++) for (let dc = 0; dc < rect.w; dc++) {
      const idx = (rect.r + dr) * S.cols + rect.c + dc;
      S.cells[idx].revealed = true;
    }
    S.sig = new Array(S.totalCells).fill('');
    nm.syncAll();
    const detected = nm.detectClosedRectangleOpening();
    return { detected, targetRect: rect };
  });
  await resetProbe(page);
  await ev((rect) => window.NeonMines.grantImmortalByRect(rect), rectInfo.detected);
  steps.rect_granted = await snap(page);
  steps.rect_granted.meta = rectInfo;

  await ev(() => window.NeonMines.onImmortalButton());
  const mine1 = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), mine1);
  steps.rect_use_first_mine = await snap(page, { cells: [mine1] });
  steps.rect_use_first_mine.meta = { mine1 };

  await resetProbe(page);
  const rectCharge = await ev(() => window.__p2.helpers.chargeSafe('immortal', 20));
  steps.rect_second_charged = await snap(page);
  steps.rect_second_charged.meta = rectCharge;

  await ev(() => window.NeonMines.onImmortalButton());
  const mine2 = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await resetProbe(page);
  await ev((i) => window.NeonMines.handleLeftClick(i), mine2);
  steps.rect_use_second_mine = await snap(page, { cells: [mine2] });
  steps.rect_use_second_mine.meta = { mine2 };

  // 次数用尽后矩形奖励不得再次触发
  await resetProbe(page);
  await ev(() => window.NeonMines.grantImmortalByRect({ r: 2, c: 2, h: 3, w: 3 }));
  steps.grant_after_spent_noop = await snap(page);

  // 结算：不死之身使用后清空最后一个安全格获胜
  await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
  await ev(() => { const S = window.NeonMines.state; S.immortal.chargeClicks = 20; window.NeonMines.syncAll(); });
  await ev(() => window.NeonMines.onImmortalButton());
  const lastMine = await ev(() => window.__p2.helpers.mineUnflagged(0));
  await ev((i) => window.NeonMines.handleLeftClick(i), lastMine);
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