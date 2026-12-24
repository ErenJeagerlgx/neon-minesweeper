// 天眼窥视技能专项回归：注册中心接入、雷区爆破III 3 次激活、任意 3×3 扫描、3 秒闪烁恢复、状态零改动、互斥与重置
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createHarness, assertNoErrors } from './lib/harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outPath = path.resolve(root, process.argv[2] || 'tests/phase2/evidence/skyeye-skill.json');
const port = Number(process.env.PHASE2_PORT || 8799);
const harness = await createHarness({ port });
const checks = [];
const record = (name, fn) => {
  try {
    const detail = fn();
    checks.push({ name, pass: true, detail: detail == null ? '' : detail });
    console.log(`[skyeye] PASS ${name}`);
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
  kind: 'skyeye-skill',
  startedAt: new Date().toISOString(),
  finishedAt: '',
  git: gitInfo(),
  distSha256: harness.distSha256,
  checks,
  details: {},
  pageErrors: []
};

try {
  const { page, ctx, errors } = await harness.openScenarioPage();
  const ev = (fn, arg) => page.evaluate(fn, arg);
  try {
    await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));

    const init = await ev(() => {
      const S = window.NeonMines.state;
      const q = (s) => document.querySelector(s);
      const zh = q('[data-lang-panel="zh"]').innerText;
      const en = q('[data-lang-panel="en"]').innerText;
      return {
        stateExists: !!S.skyeye,
        progress: S.skyeye.progress,
        charge: S.skyeye.charge,
        armed: S.skyeye.armed,
        active: S.skyeye.active,
        totalUses: S.skyeye.totalUses,
        cardHidden: q('#skyEyeCard').classList.contains('hidden'),
        btnDisabled: q('#skyEyeBtn').disabled,
        btnText: q('#skyEyeBtn').textContent,
        progressText: q('#skyEyeProgressText').textContent,
        panelTag: q('#skillPanelTag').textContent,
        rulesZh: zh.includes('天眼窥视') && zh.includes('3 秒后恢复原样'),
        rulesEn: en.includes('Sky Eye') && en.includes('restore after 3 seconds')
      };
    });
    record('技能注册与初始界面：天眼窥视卡片可见、未激活、规则中英齐全', () => {
      assert.equal(init.stateExists, true);
      assert.deepEqual([init.progress, init.charge, init.armed, init.active, init.totalUses], [0, 0, false, false, 0]);
      assert.equal(init.cardHidden, false);
      assert.equal(init.btnDisabled, true);
      assert.equal(init.btnText, '未激活');
      assert.equal(init.progressText, '0 / 3');
      assert.equal(init.panelTag, 'SKILL MODE · 5');
      assert.equal(init.rulesZh, true);
      assert.equal(init.rulesEn, true);
    });
    report.details.init = init;

    const useBoomAt = (tier) => ev((tier) => {
      const nm = window.NeonMines, S = nm.state;
      const idx = window.__p2.helpers.safeUnrevealed(0);
      S.boom.tier = tier;
      S.boom.tierUses = 0;
      S.boom.threshold = tier === 1 ? 5 : (tier === 2 ? 7 : 9);
      S.boom.chargeClicks = S.boom.threshold;
      S.boom.armed = false;
      S.flagMode = false;
      nm.syncAll();
      const logStart = S.logs.length;
      nm.onBoomButton();
      const armed = S.boom.armed;
      nm.handleLeftClick(idx);
      return {
        tier, idx, armed, status: S.status,
        used: S.boom.usedCount,
        skyProgress: S.skyeye.progress,
        skyCharge: S.skyeye.charge,
        logs: S.logs.slice(logStart).map((l) => l.text),
        btnText: document.getElementById('skyEyeBtn').textContent,
        btnDisabled: document.getElementById('skyEyeBtn').disabled,
        cardClass: document.getElementById('skyEyeCard').className,
        progressText: document.getElementById('skyEyeProgressText').textContent
      };
    }, tier);

    let r1 = await useBoomAt(1);
    let r2 = await useBoomAt(2);
    record('仅雷区爆破III 累积天眼进度：I / II 级不充能', () => {
      assert.equal(r1.status, 'playing'); assert.equal(r1.armed, true);
      assert.equal(r1.skyProgress, 0); assert.equal(r1.skyCharge, 0);
      assert.equal(r2.skyProgress, 0); assert.equal(r2.skyCharge, 0);
    });
    report.details.boomTier12 = { r1, r2 };

    // 连续 3 次雷区爆破III：0→1→2→3，第 3 次激活
    const seq = [];
    for (let n = 1; n <= 3; n++) seq.push(await useBoomAt(3));
    record('使用 3 次雷区爆破III 后激活 1 次天眼窥视', () => {
      assert.deepEqual(seq.map((x) => x.skyProgress), [1, 2, 3]);
      assert.deepEqual(seq.map((x) => x.skyCharge), [0, 0, 1]);
      assert.equal(seq[0].btnDisabled, true);
      assert.match(seq[0].logs.join(' '), /充能 1\/3/);
      assert.match(seq[0].logs.join(' '), /再使用 2 次雷区爆破III/);
      assert.match(seq[1].logs.join(' '), /充能 2\/3/);
      assert.match(seq[2].logs.join(' '), /已激活/);
      assert.equal(seq[2].btnDisabled, false);
      assert.equal(seq[2].btnText, '发动天眼窥视');
      assert.match(seq[2].cardClass, /is-ready/);
      assert.equal(seq[2].progressText, '已激活');
    });
    report.details.boomTier3Unlock = seq;

    const extra = await useBoomAt(3);
    record('天眼已就绪时继续使用雷区爆破III 不叠层', () => {
      assert.equal(extra.skyProgress, 3);
      assert.equal(extra.skyCharge, 1);
      assert.equal(extra.status, 'playing');
    });
    report.details.extraBoomWhileReady = extra;

    // 互斥 / 瞄准预览 / 取消
    const readyBoom = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      S.boom.tier = 3; S.boom.threshold = 9; S.boom.chargeClicks = 9; S.boom.armed = false; nm.syncAll();
      return document.getElementById('boomBtn').disabled;
    });
    assert.equal(readyBoom, false);
    await ev(() => document.getElementById('boomBtn').click());
    let arm = await ev(() => {
      const S = window.NeonMines.state;
      return { boomArmed: S.boom.armed, skyArmed: S.skyeye.armed };
    });
    assert.deepEqual(arm, { boomArmed: true, skyArmed: false });
    await ev(() => document.getElementById('skyEyeBtn').click());
    arm = await ev(() => {
      const S = window.NeonMines.state;
      const board = document.getElementById('board');
      return {
        boomArmed: S.boom.armed, skyArmed: S.skyeye.armed,
        boardClass: board.className,
        cardClass: document.getElementById('skyEyeCard').className,
        btnText: document.getElementById('skyEyeBtn').textContent,
        btnDisabled: document.getElementById('skyEyeBtn').disabled
      };
    });
    record('发动天眼窥视会取消雷区爆破瞄准，并进入瞄准状态', () => {
      assert.equal(arm.boomArmed, false);
      assert.equal(arm.skyArmed, true);
      assert.match(arm.boardClass, /skyeye-armed/);
      assert.match(arm.cardClass, /is-armed/);
      assert.equal(arm.btnText, '取消瞄准');
      assert.equal(arm.btnDisabled, false);
    });

    // 取一个内部、周围 3×3 内有雷的中心；同时插旗一个雷位验证 3 秒后旗帜恢复
    const target = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      const rows = S.rows, cols = S.cols;
      let center = -1, area = [];
      for (let r = 1; r < rows - 1 && center < 0; r++) {
        for (let c = 1; c < cols - 1; c++) {
          const i = r * cols + c;
          if(!S.cells[i].mine || S.cells[i].revealed) continue;
          const cells = [];
          for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) cells.push((r + dr) * cols + c + dc);
          if(cells.some((j) => S.cells[j].mine)){ center = i; area = cells; break; }
        }
      }
      if(center < 0) throw new Error('未找到合适的 3×3 雷区中心');
      if(!S.cells[center].flagged) nm.toggleFlag(center);
      const beforeCells = area.map((i) => {
        const c = S.cells[i];
        const node = S.els[i];
        return {
          i, mine: !!c.mine, num: c.num, revealed: !!c.revealed, flagged: !!c.flagged,
          knownMine: !!c.knownMine, bySkill: !!c.bySkill, boom: !!c.boom, reviveCounted: !!c.reviveCounted,
          className: node.className, html: node.innerHTML, aria: node.getAttribute('aria-label')
        };
      });
      // 记录前先悬停预览
      const node = S.els[center];
      node.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
      const previewCount = document.querySelectorAll('#board .cell.skyeye-preview').length;
      const centerCount = document.querySelectorAll('#board .cell.skyeye-center').length;
      return {
        center, area, beforeCells, previewCount, centerCount,
        previewFromState: S.skyeye.previewEls.slice(),
        centerFlagged: S.cells[center].flagged,
        expectedMines: area.filter((i) => S.cells[i].mine),
        revealedSafeBefore: S.cells.filter((c) => c.revealed && !c.mine).length,
        flagsBefore: S.cells.filter((c) => c.flagged).length,
        statusBefore: S.status
      };
    });
    record('瞄准时悬停预览覆盖 3×3 区域并高亮中心', () => {
      assert.equal(target.previewCount, 9);
      assert.equal(target.centerCount, 1);
      assert.deepEqual(target.previewFromState.slice().sort((a, b) => a - b), target.area.slice().sort((a, b) => a - b));
      assert.equal(target.centerFlagged, true);
    });

    // 按 F 不应切换到标记模式（技能瞄准中）
    await page.keyboard.press('f');
    const flagBlocked = await ev(() => window.NeonMines.state.flagMode);
    record('天眼瞄准期间按 F 不会误切标记模式', () => assert.equal(flagBlocked, false));

    // 通过真实 DOM 点击目标格发动
    await ev((center) => { document.querySelector('#board .cell[data-i="' + center + '"]').click(); }, target.center);
    const during = await ev(({ center, area }) => {
      const nm = window.NeonMines, S = nm.state;
      const rows = S.rows, cols = S.cols;
      const now = Date.now();
      return {
        center, area, now,
        active: S.skyeye.active,
        armed: S.skyeye.armed,
        charge: S.skyeye.charge,
        progress: S.skyeye.progress,
        totalUses: S.skyeye.totalUses,
        expiresAt: S.skyeye.expiresAt,
        flashSet: Array.from(S.skyeye.flashSet).sort((a, b) => a - b),
        flashCount: S.skyeye.flashCells.length,
        flashAnims: S.skyeye.flashAnims.length,
        waapiOnMine: (() => {
          const n = document.querySelector('#board .cell.skyeye-reveal');
          return !!(n && typeof n.getAnimations === 'function' && n.getAnimations().length > 0);
        })(),
        scanOverlay: document.querySelectorAll('.skyeye-scan').length,
        scanLabelOk: !!document.querySelector('.skyeye-scan .skyeye-scan-line'),
        revealDom: area.filter((i) => S.els[i].classList.contains('skyeye-reveal')).sort((a, b) => a - b),
        boardClass: document.getElementById('board').className,
        cardClass: document.getElementById('skyEyeCard').className,
        btnText: document.getElementById('skyEyeBtn').textContent,
        btnDisabled: document.getElementById('skyEyeBtn').disabled,
        boardHint: document.getElementById('boardHint').textContent,
        statusText: document.getElementById('statusText').textContent,
        cardText: document.getElementById('skyEyeCard').innerText.replace(/\s+/g, ' ').trim(),
        cellsAfter: area.map((i) => {
          const c = S.cells[i], node = S.els[i];
          return {
            i, mine: !!c.mine, num: c.num, revealed: !!c.revealed, flagged: !!c.flagged,
            knownMine: !!c.knownMine, bySkill: !!c.bySkill, boom: !!c.boom, reviveCounted: !!c.reviveCounted,
            className: node.className, html: node.innerHTML, aria: node.getAttribute('aria-label')
          };
        }),
        logs: S.logs.slice(-4).map((l) => l.text),
        status: S.status,
        revealedSafeAfter: S.cells.filter((c) => c.revealed && !c.mine).length,
        flagsAfter: S.cells.filter((c) => c.flagged).length
      };
    }, { center: target.center, area: target.area });
    report.details.scan = { target, during };

    record('发动天眼：雷位立即闪烁显形、扫描框出现、消耗 1 次并清零进度', () => {
      assert.equal(during.active, true);
      assert.equal(during.armed, false);
      assert.equal(during.charge, 0);
      assert.equal(during.progress, 0);
      assert.equal(during.totalUses, 1);
      assert.deepEqual(during.flashSet, target.expectedMines.slice().sort((a, b) => a - b));
      assert.equal(during.flashCount, target.expectedMines.length);
      assert.equal(during.flashAnims, target.expectedMines.length);
      assert.equal(during.waapiOnMine, true);
      assert.equal(during.scanOverlay, 1);
      assert.equal(during.scanLabelOk, true);
      assert.deepEqual(during.revealDom, target.expectedMines.slice().sort((a, b) => a - b));
      assert.ok(during.expiresAt - during.now >= 2900 && during.expiresAt - during.now <= 3100, `expires delta=${during.expiresAt - during.now}`);
      assert.doesNotMatch(during.boardClass, /skyeye-armed/);
      assert.match(during.cardClass, /is-scanning/);
      assert.equal(during.btnText, '扫描生效中');
      assert.equal(during.btnDisabled, true);
      assert.match(during.boardHint, /3 秒后自动恢复/);
      assert.match(during.logs.join(' '), /发现 \d+ 枚雷位，闪烁提示 3 秒后恢复原样/);
      // 被插旗的雷位临时显示为雷，不显示旗
      assert.equal(during.cellsAfter.find((x) => x.i === target.center).html.includes('<svg'), true);
      assert.equal(during.cellsAfter.find((x) => x.i === target.center).aria.includes('天眼窥视地雷'), true);
    });

    record('天眼扫描不改变任何棋盘格真实状态、不触发踩雷或结算', () => {
      assert.equal(during.status, 'playing');
      assert.equal(during.revealedSafeAfter, target.revealedSafeBefore);
      assert.equal(during.flagsAfter, target.flagsBefore);
      const stateFields = (arr) => arr.map(({ i, mine, num, revealed, flagged, knownMine, bySkill, boom, reviveCounted }) => ({
        i, mine, num, revealed, flagged, knownMine, bySkill, boom, reviveCounted
      }));
      assert.deepEqual(stateFields(during.cellsAfter), stateFields(target.beforeCells));
    });

    await page.waitForTimeout(1450);
    const mid = await ev(({ center, area }) => {
      const S = window.NeonMines.state;
      return {
        active: S.skyeye.active,
        scanOverlay: document.querySelectorAll('.skyeye-scan').length,
        revealDom: area.filter((i) => S.els[i].classList.contains('skyeye-reveal')).sort((a, b) => a - b),
        flashCount: S.skyeye.flashCells.length
      };
    }, { center: target.center, area: target.area });
    record('3 秒未到时仍保持闪烁，扫描框约 1.28 秒后先行淡出', () => {
      assert.equal(mid.active, true);
      assert.equal(mid.scanOverlay, 0);
      assert.deepEqual(mid.revealDom, target.expectedMines.slice().sort((a, b) => a - b));
      assert.equal(mid.flashCount, target.expectedMines.length);
    });

    await page.waitForTimeout(1900);
    const restored = await ev(({ center, area }) => {
      const S = window.NeonMines.state;
      return {
        active: S.skyeye.active,
        flashCount: S.skyeye.flashCells.length,
        flashSetSize: S.skyeye.flashSet.size,
        scanOverlay: document.querySelectorAll('.skyeye-scan').length,
        revealDomCount: document.querySelectorAll('#board .cell.skyeye-reveal').length,
        currentCells: area.map((i) => {
          const c = S.cells[i], node = S.els[i];
          return {
            i, mine: !!c.mine, num: c.num, revealed: !!c.revealed, flagged: !!c.flagged,
            knownMine: !!c.knownMine, bySkill: !!c.bySkill, boom: !!c.boom, reviveCounted: !!c.reviveCounted,
            className: node.className, html: node.innerHTML, aria: node.getAttribute('aria-label')
          };
        }),
        btnText: document.getElementById('skyEyeBtn').textContent,
        btnDisabled: document.getElementById('skyEyeBtn').disabled,
        status: S.status,
        logs: S.logs.slice(-3).map((l) => l.text)
      };
    }, { center: target.center, area: target.area });
    report.details.restored = restored;

    record('3 秒后天眼效果结束：雷格闪烁消失、已插旗雷位原样恢复、棋盘状态不变', () => {
      assert.equal(restored.active, false);
      assert.equal(restored.flashCount, 0);
      assert.equal(restored.flashSetSize, 0);
      assert.equal(restored.scanOverlay, 0);
      assert.equal(restored.revealDomCount, 0);
      assert.deepEqual(restored.currentCells, target.beforeCells);
      assert.equal(restored.btnText, '未激活');
      assert.equal(restored.btnDisabled, true);
      assert.equal(restored.status, 'playing');
      assert.match(restored.logs.join(' '), /效果结束：闪烁区域已恢复原样/);
    });

    // 使用后重新计数：再 3 次雷区爆破III 才再次激活
    const recharge = [];
    for (let n = 1; n <= 3; n++) recharge.push(await useBoomAt(3));
    record('天眼使用后清零，下一次必须再使用 3 次雷区爆破III', () => {
      assert.deepEqual(recharge.map((x) => x.skyProgress), [1, 2, 3]);
      assert.deepEqual(recharge.map((x) => x.skyCharge), [0, 0, 1]);
      assert.equal(recharge[0].btnDisabled, true);
      assert.equal(recharge[2].btnDisabled, false);
    });
    report.details.recharge = recharge;

    // 与横扫千军 / 无伤猜测 / 不死之身的互斥：对方发动时取消天眼瞄准，天眼保持次数可再次发动
    const mutex = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      const click = (id) => document.getElementById(id).click();
      click('skyEyeBtn');
      const firstArmed = S.skyeye.armed;
      S.sweep.level = 1; S.sweep.unlockedI = true; S.sweep.charges = 1; nm.syncAll();
      click('sweepBtn');
      const afterSweep = { sky: !!S.skyeye.armed, sweep: !!S.sweep.armed };
      click('sweepBtn');
      click('skyEyeBtn');
      const secondArmed = S.skyeye.armed;
      S.candidate = { a: 0, b: 1, key: 'skyeye-mutex-test', via: 'test' };
      S.guess.creditCount = 999; nm.syncAll();
      click('guessBtn');
      const afterGuess = { sky: !!S.skyeye.armed, guess: !!S.guess.active };
      click('guessBtn');
      click('skyEyeBtn');
      const thirdArmed = S.skyeye.armed;
      S.immortal.chargeClicks = 20; nm.syncAll();
      click('immortalBtn');
      const afterImmortal = { sky: !!S.skyeye.armed, immortal: !!S.immortal.armed };
      click('immortalBtn');
      return { firstArmed, secondArmed, thirdArmed, afterSweep, afterGuess, afterImmortal, charge: S.skyeye.charge };
    });
    record('天眼瞄准与横扫千军 / 无伤猜测 / 不死之身互斥取消，不消耗激活次数', () => {
      assert.equal(mutex.firstArmed, true);
      assert.equal(mutex.secondArmed, true);
      assert.equal(mutex.thirdArmed, true);
      assert.deepEqual(mutex.afterSweep, { sky: false, sweep: true });
      assert.deepEqual(mutex.afterGuess, { sky: false, guess: true });
      assert.deepEqual(mutex.afterImmortal, { sky: false, immortal: true });
      assert.equal(mutex.charge, 1);
    });
    report.details.mutex = mutex;

    // 扫描空区域 + 扫描中重置
    const empty = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      const rows = S.rows, cols = S.cols;
      let center = -1;
      for (let r = 1; r < rows - 1 && center < 0; r++) {
        for (let c = 1; c < cols - 1; c++) {
          let mines = 0;
          for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
            if(S.cells[(r + dr) * cols + c + dc].mine) mines++;
          }
          if(mines === 0){ center = r * cols + c; break; }
        }
      }
      if(center < 0) throw new Error('未找到 3×3 无雷区域');
      document.getElementById('skyEyeBtn').click();
      const armed = S.skyeye.armed;
      nm.handleLeftClick(center);
      return {
        center, armed,
        active: S.skyeye.active,
        flashCount: S.skyeye.flashCells.length,
        scanOverlay: document.querySelectorAll('.skyeye-scan').length,
        revealCount: document.querySelectorAll('#board .cell.skyeye-reveal').length,
        logs: S.logs.slice(-6).map((l) => l.text),
        status: S.status
      };
    });
    record('3×3 区域内无雷时：提示未发现地雷，仍持续 3 秒后恢复', () => {
      assert.equal(empty.armed, true);
      assert.equal(empty.active, true);
      assert.equal(empty.flashCount, 0);
      assert.equal(empty.scanOverlay, 1);
      assert.equal(empty.revealCount, 0);
      assert.match(empty.logs.join(' '), /未发现地雷，3 秒后恢复原样/);
      assert.equal(empty.status, 'playing');
    });
    report.details.emptyArea = empty;

    // 扫描特效进行中直接开始新一局：计时器 / 覆盖层 / 临时样式全部清理
    await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
    const afterReset = await ev(() => {
      const S = window.NeonMines.state;
      return {
        active: S.skyeye.active,
        armed: S.skyeye.armed,
        progress: S.skyeye.progress,
        charge: S.skyeye.charge,
        totalUses: S.skyeye.totalUses,
        scanOverlay: document.querySelectorAll('.skyeye-scan').length,
        revealCount: document.querySelectorAll('#board .cell.skyeye-reveal').length,
        boardClass: document.getElementById('board').className,
        progressText: document.getElementById('skyEyeProgressText').textContent,
        btnText: document.getElementById('skyEyeBtn').textContent
      };
    });
    record('扫描过程中重置对局：定时器与覆盖层清理，天眼状态归零', () => {
      assert.deepEqual([afterReset.active, afterReset.armed, afterReset.progress, afterReset.charge, afterReset.totalUses], [false, false, 0, 0, 0]);
      assert.equal(afterReset.scanOverlay, 0);
      assert.equal(afterReset.revealCount, 0);
      assert.doesNotMatch(afterReset.boardClass, /skyeye-armed/);
      assert.equal(afterReset.progressText, '0 / 3');
      assert.equal(afterReset.btnText, '未激活');
    });

    // 棋盘角落瞄准：3×3 自动裁切为 2×2
    await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
    const edge = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      S.skyeye.charge = 1; nm.syncAll();
      document.getElementById('skyEyeBtn').click();
      const node = S.els[0];
      node.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
      const out = {
        armed: S.skyeye.armed,
        preview: document.querySelectorAll('#board .cell.skyeye-preview').length,
        center: document.querySelectorAll('#board .cell.skyeye-center').length,
        hasCenterZero: S.els[0].classList.contains('skyeye-center')
      };
      document.getElementById('skyEyeBtn').click();
      out.afterCancelPreview = document.querySelectorAll('#board .cell.skyeye-preview').length;
      return out;
    });
    record('瞄准棋盘角落时预览自动裁切为 2×2（4 格）并高亮中心', () => {
      assert.equal(edge.armed, true);
      assert.equal(edge.preview, 4);
      assert.equal(edge.center, 1);
      assert.equal(edge.hasCenterZero, true);
      assert.equal(edge.afterCancelPreview, 0);
    });
    report.details.edgeCrop = edge;

    // 失败结算：天眼扫描生效中踩雷失败，结算钩子清理扫描覆盖层与定时器
    await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
    const failSettlement = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      S.skyeye.charge = 1; nm.syncAll();
      document.getElementById('skyEyeBtn').click();
      const firstMine = window.__p2.helpers.mineUnflagged(0);
      nm.handleLeftClick(firstMine);
      const scanActiveBeforeFail = S.skyeye.active && S.status === 'playing';
      const secondMine = window.__p2.helpers.mineUnflagged(1);
      nm.handleLeftClick(secondMine);
      return {
        scanActiveBeforeFail,
        status: S.status,
        active: S.skyeye.active,
        armed: S.skyeye.armed,
        progress: S.skyeye.progress,
        charge: S.skyeye.charge,
        scanOverlay: document.querySelectorAll('.skyeye-scan').length,
        revealCount: document.querySelectorAll('#board .cell.skyeye-reveal').length,
        resultVisible: !document.getElementById('resultModal').classList.contains('hidden'),
        btnText: document.getElementById('skyEyeBtn').textContent
      };
    });
    record('失败结算清理天眼扫描：覆盖层与定时器消失，状态归零', () => {
      assert.equal(failSettlement.scanActiveBeforeFail, true);
      assert.equal(failSettlement.status, 'lost');
      assert.equal(failSettlement.active, false);
      assert.equal(failSettlement.armed, false);
      assert.equal(failSettlement.progress, 0);
      assert.equal(failSettlement.charge, 0);
      assert.equal(failSettlement.scanOverlay, 0);
      assert.equal(failSettlement.revealCount, 0);
      assert.equal(failSettlement.resultVisible, true);
      assert.equal(failSettlement.btnText, '对局结束');
    });
    report.details.failSettlement = failSettlement;

    // 胜利结算：天眼扫描生效中清空全部安全格，结算钩子同样清理覆盖层
    await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
    const winSettlement = await ev(() => {
      const nm = window.NeonMines, S = nm.state;
      S.skyeye.charge = 1; nm.syncAll();
      document.getElementById('skyEyeBtn').click();
      const safeCenter = window.__p2.helpers.safeUnrevealed(0);
      nm.handleLeftClick(safeCenter);
      const scanActiveBeforeWin = S.skyeye.active && S.status === 'playing';
      let guard = 0;
      for (let i = 0; i < S.totalCells && S.status === 'playing' && guard < 5000; i++) {
        const c = S.cells[i];
        if (!c.mine && !c.revealed && !c.flagged) { nm.handleLeftClick(i); guard++; }
      }
      return {
        scanActiveBeforeWin,
        status: S.status,
        active: S.skyeye.active,
        armed: S.skyeye.armed,
        scanOverlay: document.querySelectorAll('.skyeye-scan').length,
        revealCount: document.querySelectorAll('#board .cell.skyeye-reveal').length,
        resultVisible: !document.getElementById('resultModal').classList.contains('hidden')
      };
    });
    record('胜利结算清理天眼扫描：覆盖层与定时器消失，正常弹出结算', () => {
      assert.equal(winSettlement.scanActiveBeforeWin, true);
      assert.equal(winSettlement.status, 'won');
      assert.equal(winSettlement.active, false);
      assert.equal(winSettlement.armed, false);
      assert.equal(winSettlement.scanOverlay, 0);
      assert.equal(winSettlement.revealCount, 0);
      assert.equal(winSettlement.resultVisible, true);
    });
    report.details.winSettlement = winSettlement;

    // 英文界面切换后文案同步（先开新局，避免结算后的“对局结束”按钮文案干扰）
    await ev(() => window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'l' }));
    const enState = await ev(() => {
      const sel = document.getElementById('langSelect');
      sel.value = 'en';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      window.NeonMines.syncAll();
      const out = {
        name: document.getElementById('skyEyeName').textContent,
        meter: document.getElementById('skyEyeMeterLabel').textContent,
        foot: document.getElementById('skyEyeFoot').textContent,
        desc: document.getElementById('skyEyeDesc').textContent
      };
      sel.value = 'zh';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      window.NeonMines.syncAll();
      return out;
    });
    record('中英切换后天眼卡片文案同步为英文', () => {
      assert.equal(enState.name, 'Sky Eye');
      assert.equal(enState.meter, 'Demolition III Uses');
      assert.match(enState.desc, /3 Demolition III uses/);
      assert.match(enState.foot, /Demolition III/);
    });
    report.details.en = enState;

    await assertNoErrors(errors);
    report.pageErrors = errors.slice();
  } finally {
    await ctx.close();
  }
  report.finishedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(`[skyeye] ALL ${checks.length}/${checks.length} PASS -> ${path.relative(root, outPath)}`);
} catch (err) {
  report.finishedAt = new Date().toISOString();
  report.failure = String(err && err.stack || err);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.error('[skyeye] FAIL', err);
  process.exitCode = 1;
} finally {
  await harness.close();
}