// 未完成对局 D1 紧凑存储单元测试（不依赖网络/Worker）
// 运行：node tests/cloudflare/unfinished-store.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { sanitizeUnfinishedGame } from '../../worker/validate.js';
import {
  encodeUnfinishedStorage, decodeUnfinishedStorage, decodeUnfinishedRow
} from '../../worker/unfinished-store.js';
import { MAX_UNFINISHED_JSON_CHARS } from '../../worker/config.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);
const results = [];
const metrics = [];

function makeBoard(rows, cols, mines, revealed = 1, reviveIdx = []) {
  const total = rows * cols;
  const bytes = new Uint8Array(total);
  for (let i = 0; i < mines; i++) bytes[i] = 1;
  for (let i = 0; i < revealed; i++) bytes[mines + i] = 2;
  for (const idx of reviveIdx) bytes[idx] |= 128;
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function makeExtreme({ creditedCount, countedMode }) {
  const rows = 50, cols = 100, mines = 955, total = rows * cols;
  const credited = [];
  for (let i = 0; i < creditedCount; i++) credited.push(Math.floor(i * total / creditedCount) % total);
  const counted = [];
  for (let i = 0; i < 2500; i++) {
    const a = countedMode === 'big' ? 700000 + i : 4000 + Math.floor(i / 50);
    const b = countedMode === 'big' ? 900000 + i : 4800 + (i % 50);
    counted.push(a + '-' + b);
  }
  return {
    v: 1, savedAt: '2000-01-01T00:00:00.000Z',
    mode: 'skill', difficulty: 'hell', size: 'xxl', rows, cols, mines,
    elapsedSec: 604800,
    board: makeBoard(rows, cols, mines, 1),
    flagMode: true, zoom: 3,
    stats: {
      clicks: 1000000, flags: 1000000, boomUsed: 1000000, boomMines: 955,
      sweepUsed: 1000000, sweepMines: 955, guessUsed: 1000000, guessMines: 955,
      immortalUsed: 2, immortalSaves: 2, reviveUsed: 1000000, reviveSaves: 1000000
    },
    skills: {
      boom: { usedCount: 1000000, chargeClicks: 70, tier: 3, tierUses: 3, threshold: 70 },
      sweep: { level: 2, charges: 1, unlockedI: true, unlockedII: true, usedI: true, usedII: true },
      guess: { usedCount: 1000000, creditCount: 1000000, counted },
      immortal: { usedCount: 2, chargeClicks: 20, freeUse: 0, maxUses: 2, rectBonus: true },
      revive: { charges: 100000, flagProgress: 49, correctFlags: credited.length, credited },
      skyeye: { progress: 3, charge: 1, totalUses: 1000000 }
    }
  };
}

function rowMeta(game) {
  return {
    mode: game.mode, difficulty: game.difficulty, size: game.size,
    elapsed_sec: game.elapsedSec, updated_at: NOW
  };
}

function run(name, fn) {
  const t0 = performance.now();
  try {
    fn();
    results.push({ name, ok: true, ms: Math.round((performance.now() - t0) * 100) / 100 });
    console.log('PASS', name);
  } catch (err) {
    results.push({ name, ok: false, error: String(err && err.stack || err) });
    console.log('FAIL', name, String(err && err.message || err).split('\n')[0]);
    throw err;
  }
}

run('01 普通模式 8×8：去重元数据后往返一致并明显缩小', () => {
  const raw = {
    v: 1, savedAt: 'x', mode: 'normal', difficulty: 'easy', size: 's',
    rows: 8, cols: 8, mines: 7, elapsedSec: 12, board: makeBoard(8, 8, 7, 1),
    flagMode: false, zoom: 1, stats: {}, skills: {}
  };
  const game = sanitizeUnfinishedGame(raw, NOW);
  assert.ok(game);
  const legacy = JSON.stringify(game);
  const compact = encodeUnfinishedStorage(game);
  assert.ok(compact);
  const stored = JSON.parse(compact);
  assert.deepEqual(Object.keys(stored), ['f', 'b', 's']);
  for (const key of ['v', 'savedAt', 'mode', 'difficulty', 'size', 'rows', 'cols', 'mines', 'elapsedSec', 'skills']) {
    assert.equal(JSON.stringify(stored).includes('"' + key + '"'), false, 'compact storage must omit ' + key);
  }
  const decoded = decodeUnfinishedRow({ game_json: compact, ...rowMeta(game) });
  assert.deepEqual(decoded, game);
  metrics.push({ scene: '普通 easy S（8×8）', legacyChars: legacy.length, compactChars: compact.length });
});

run('02 极端 XXL 技能真实上限（955 雷 credited + 2500 二选一记录）：往返一致，体积约减半', () => {
  const raw = makeExtreme({ creditedCount: 955, countedMode: 'normal' });
  const game = sanitizeUnfinishedGame(raw, NOW);
  assert.ok(game);
  const legacy = JSON.stringify(game);
  const compact = encodeUnfinishedStorage(game);
  assert.ok(compact);
  const decoded = decodeUnfinishedRow({ game_json: compact, ...rowMeta(game) });
  assert.deepEqual(decoded, game);
  assert.ok(compact.length < legacy.length * 0.51, 'compact should be ~half of legacy');
  metrics.push({ scene: '技能 hell XXL（credited 955 / counted 2500）', legacyChars: legacy.length, compactChars: compact.length });
});

run('03 服务端白名单理论极端：仍能无损往返且低于 48KB 存储上限', () => {
  const raw = makeExtreme({ creditedCount: 5000, countedMode: 'big' });
  const game = sanitizeUnfinishedGame(raw, NOW);
  assert.ok(game);
  const legacy = JSON.stringify(game);
  const compact = encodeUnfinishedStorage(game);
  assert.ok(compact);
  assert.ok(compact.length < MAX_UNFINISHED_JSON_CHARS, `compact ${compact.length} must stay under ${MAX_UNFINISHED_JSON_CHARS}`);
  const decoded = decodeUnfinishedRow({ game_json: compact, ...rowMeta(game) });
  assert.deepEqual(decoded, game);
  metrics.push({ scene: '技能 hell XXL（credited 5000 / counted 2500 六位数）', legacyChars: legacy.length, compactChars: compact.length });
});

run('04 旧版完整 JSON 原样兼容读取；损坏/截断的紧凑数据返回 null', () => {
  const game = sanitizeUnfinishedGame({
    v: 1, savedAt: 'x', mode: 'skill', difficulty: 'hard', size: 'xl',
    rows: 28, cols: 28, mines: 137, elapsedSec: 204,
    board: makeBoard(28, 28, 137, 5), flagMode: true, zoom: 1.5,
    stats: { clicks: 12, flags: 3, boomUsed: 2, boomMines: 4 },
    skills: {
      boom: { usedCount: 2, chargeClicks: 4, tier: 2, tierUses: 1, threshold: 20 },
      sweep: { level: 2, charges: 1, unlockedI: true, unlockedII: true, usedI: false, usedII: false },
      guess: { usedCount: 3, creditCount: 5, counted: ['0-1', '1-27'] },
      immortal: { usedCount: 0, chargeClicks: 0, freeUse: 0, maxUses: 2, rectBonus: true },
      revive: { charges: 2, flagProgress: 13, correctFlags: 2, credited: [137, 1] },
      skyeye: { progress: 3, charge: 1, totalUses: 8 }
    }
  }, NOW);
  assert.ok(game);
  const legacyRow = { game_json: JSON.stringify(game), ...rowMeta(game) };
  assert.deepEqual(decodeUnfinishedRow(legacyRow), game, 'legacy full JSON must load unchanged');

  const compact = encodeUnfinishedStorage(game);
  const stored = JSON.parse(compact);
  const goodRow = { game_json: compact, ...rowMeta(game) };
  assert.deepEqual(decodeUnfinishedRow(goodRow), game);

  const badBoard = JSON.parse(compact);
  badBoard.b = badBoard.b.slice(0, -4);
  assert.equal(decodeUnfinishedStorage(badBoard, rowMeta(game)), null);
  const badSkills = JSON.parse(compact);
  badSkills.k.unknown = true;
  delete badSkills.k.r;
  assert.equal(decodeUnfinishedStorage(badSkills, rowMeta(game)), null);
  const badStats = JSON.parse(compact);
  badStats.s = badStats.s.slice(0, 3);
  assert.equal(decodeUnfinishedStorage(badStats, rowMeta(game)), null);
  const badMeta = { ...rowMeta(game), elapsed_sec: -1 };
  assert.equal(decodeUnfinishedStorage(stored, badMeta), null);
  assert.equal(decodeUnfinishedRow({ game_json: '{', ...rowMeta(game) }), null, 'malformed JSON returns null');
});

run('05 非规范 counted 键（前导零）回退旧格式，保持原有键字符串不被改写', () => {
  const game = sanitizeUnfinishedGame({
    v: 1, savedAt: 'x', mode: 'skill', difficulty: 'hard', size: 'xl',
    rows: 28, cols: 28, mines: 137, elapsedSec: 10, board: makeBoard(28, 28, 137, 1),
    flagMode: false, zoom: 1, stats: {},
    skills: { guess: { counted: ['07-1', '0-1'] } }
  }, NOW);
  assert.ok(game);
  assert.deepEqual(game.skills.guess.counted, ['07-1', '0-1']);
  assert.equal(encodeUnfinishedStorage(game), null, 'non-canonical keys should use legacy JSON fallback');
});

run('06 极端 XXL 编解码耗时（记录用于性能检查）', () => {
  const game = sanitizeUnfinishedGame(makeExtreme({ creditedCount: 955, countedMode: 'normal' }), NOW);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) {
    const compact = encodeUnfinishedStorage(game);
    decodeUnfinishedRow({ game_json: compact, ...rowMeta(game) });
  }
  const avgMs = (performance.now() - t0) / 20;
  assert.ok(avgMs < 25, 'encode+decode average should be well under 25ms, got ' + avgMs.toFixed(2));
  console.log(`  average encode+decode: ${avgMs.toFixed(2)} ms`);
  metrics.push({ scene: '编解码平均耗时（极端 XXL）', avgMs: Math.round(avgMs * 100) / 100 });
});

const report = { ok: true, ranAt: new Date().toISOString(), tests: results, metrics };
fs.writeFileSync(path.join(root, 'tests/cloudflare/unfinished-store-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`\nUNFINISHED STORE ALL PASS (${results.length} tests). Report: tests/cloudflare/unfinished-store-report.json`);
for (const m of metrics) console.log(' ', JSON.stringify(m));