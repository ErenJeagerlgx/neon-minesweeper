// Bug 回归测试：每局结算后棋盘左上角“剩余雷数”必须为 0，且对局进行中仍正常计算。
// 运行：node tests/phase2/run-bugfix-regression.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createHarness, snap, assertNoErrors } from './lib/harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const evidencePath = path.join(root, 'tests/phase2/evidence/bugfix-remaining-mines.json');
const harness = await createHarness({ port: 8796 });
const { page, ctx, errors } = await harness.openScenarioPage();
const result = {
  kind: 'phase2-bugfix-remaining-mines-regression',
  generatedAt: new Date().toISOString(),
  distSha256: harness.distSha256,
  git: process.env.P2_GIT || null,
  cases: {}
};

try {
  // 场景 1：20×20、70 雷，插 44 面旗、只剩最后 1 个安全格时获胜。
  // 修复前 HUD 公式 = 70 - 44 - 70 = -44（与用户截图一致），修复后应为 0。
  const winSetup = await page.evaluate(async () => {
    const nm = window.NeonMines, S = nm.state;
    const info = await window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'm' });
    let lastSafe = -1, flags = 0, mines = 0;
    for (let i = 0; i < S.totalCells; i++) {
      const c = S.cells[i];
      if (c.mine) {
        mines++;
        if (flags < 44) { c.flagged = true; flags++; }
      } else {
        c.revealed = true;
        lastSafe = i;
      }
    }
    // 留最后一个安全格未揭开，点它触发胜利结算
    S.cells[lastSafe].revealed = false;
    S.status = 'playing';
    nm.syncAll();
    const before = {
      mineCount: document.querySelector('#mineCount').textContent.trim(),
      negative: document.querySelector('#mineCount').classList.contains('negative'),
      totalMines: S.totalMines, flags, mines, lastSafe
    };
    nm.handleLeftClick(lastSafe);
    return { info, before, after: {
      status: S.status,
      mineCount: document.querySelector('#mineCount').textContent.trim(),
      negative: document.querySelector('#mineCount').classList.contains('negative'),
      resultHidden: document.querySelector('#resultModal').classList.contains('hidden')
    } };
  });
  assert.equal(winSetup.info.mines, 70);
  assert.equal(winSetup.after.status, 'won');
  assert.equal(Number(winSetup.after.mineCount), 0, `胜利结算后剩余雷数应为 0，实际 ${winSetup.after.mineCount}`);
  assert.equal(winSetup.after.negative, false);
  assert.equal(winSetup.after.resultHidden, false);
  result.cases.winWith44Flags = { pass: true, ...winSetup };

  // 场景 2：失败结算后同样归零，不再显示剩余未确认雷数。
  const loseSetup = await page.evaluate(async () => {
    const nm = window.NeonMines, S = nm.state;
    await window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'm' });
    let bomb = -1, flags = 0;
    for (let i = 0; i < S.totalCells; i++) {
      const c = S.cells[i];
      if (c.mine && flags < 10) { c.flagged = true; flags++; }
      else if (c.mine && bomb < 0) bomb = i;
    }
    S.status = 'playing';
    nm.syncAll();
    const before = document.querySelector('#mineCount').textContent.trim();
    nm.handleLeftClick(bomb);
    return {
      bomb, flags, before,
      after: {
        status: S.status,
        mineCount: document.querySelector('#mineCount').textContent.trim(),
        negative: document.querySelector('#mineCount').classList.contains('negative'),
        resultHidden: document.querySelector('#resultModal').classList.contains('hidden')
      }
    };
  });
  assert.equal(loseSetup.after.status, 'lost');
  assert.equal(Number(loseSetup.after.mineCount), 0, `失败结算后剩余雷数应为 0，实际 ${loseSetup.after.mineCount}`);
  assert.equal(loseSetup.after.negative, false);
  assert.equal(loseSetup.after.resultHidden, false);
  result.cases.loseWithFlags = { pass: true, ...loseSetup };

  // 场景 3：对局进行中计数仍按“总雷数 - 已插旗 - 已确认雷”正常变化，不是永远显示 0。
  const playing = await page.evaluate(async () => {
    const nm = window.NeonMines, S = nm.state;
    await window.__p2.helpers.startNoRect({ mode: 'skill', difficulty: 'hard', size: 'm' });
    let flags = 0;
    for (let i = 0; i < S.totalCells && flags < 3; i++) {
      if (S.cells[i].mine) { S.cells[i].flagged = true; flags++; }
    }
    nm.syncAll();
    const known = S.cells.filter((c) => c.revealed && c.mine).length;
    return {
      status: S.status, totalMines: S.totalMines, flags, known,
      mineCount: document.querySelector('#mineCount').textContent.trim(),
      negative: document.querySelector('#mineCount').classList.contains('negative')
    };
  });
  assert.equal(playing.status, 'playing');
  assert.equal(Number(playing.mineCount), playing.totalMines - playing.flags - playing.known);
  assert.ok(Number(playing.mineCount) > 0);
  assert.equal(playing.negative, false);
  result.cases.playingCounter = { pass: true, ...playing };

  const finalSnap = await snap(page);
  result.pageErrors = errors;
  assert.equal(finalSnap.probe && Array.isArray(finalSnap.probe.audio), true);
  assertNoErrors(errors, 'bugfix-regression');
  result.passed = true;
} catch (err) {
  result.passed = false;
  result.error = String(err && err.stack || err);
  result.pageErrors = errors;
  throw err;
} finally {
  fs.mkdirSync(path.dirname(evidencePath), { recursive: true });
  fs.writeFileSync(evidencePath, JSON.stringify(result, null, 2) + '\n');
  await ctx.close();
  await harness.close();
}
console.log('[phase2-bugfix] PASS -> ' + path.relative(root, evidencePath));