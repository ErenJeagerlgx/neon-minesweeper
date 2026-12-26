// 输入校验、请求体限制与战绩字段净化
import {
  AppError, clampInt
} from './util.js';
import {
  BOARD_CONFIGS, MODES, DIFFICULTIES, SIZES, RESULTS, SKILL_DIFFICULTIES,
  SKILL_TIERS, SKILL_COUNTER_FIELDS, MAX_ELAPSED_SEC, MIN_PLAYED_AT_MS,
  MAX_FUTURE_SKEW_MS, MAX_SKILL_COUNTER, isValidGameConfig
} from './config.js';

export const UNFINISHED_SCHEMA_VERSION = 1;
export const UNFINISHED_STAT_FIELDS = [
  'clicks', 'flags', 'boomUsed', 'boomMines', 'sweepUsed', 'sweepMines',
  'guessUsed', 'guessMines', 'immortalUsed', 'immortalSaves', 'reviveUsed', 'reviveSaves'
];

export async function readJsonBody(request, maxBytes) {
  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new AppError(415, 'unsupported_media_type', 'Content-Type must be application/json');
  }
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new AppError(413, 'payload_too_large');
  }
  let buffer;
  try {
    buffer = await request.arrayBuffer();
  } catch (err) {
    throw new AppError(400, 'invalid_json');
  }
  if (buffer.byteLength > maxBytes) {
    throw new AppError(413, 'payload_too_large');
  }
  const raw = new TextDecoder().decode(buffer);
  if (!raw.trim()) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new AppError(400, 'invalid_json');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError(400, 'invalid_json_object');
  }
  return parsed;
}

function strictInt(value, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const i = Math.trunc(value);
  if (!Number.isInteger(value) || i !== value) return null;
  if (i < min || i > max) return null;
  return i;
}

export function sanitizeSkills(raw, mode, difficulty, size, totalMines) {
  if (mode !== 'skill') return null; // 普通模式强制清空技能统计，不存储客户端伪造值
  if (raw == null) raw = {};
  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  let tier = raw.boomTier == null ? 'I' : String(raw.boomTier);
  if (!SKILL_TIERS.has(tier)) return undefined;
  const out = { boomTier: tier };
  for (const field of SKILL_COUNTER_FIELDS) {
    const value = raw[field] == null ? 0 : raw[field];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_SKILL_COUNTER) return undefined;
    out[field] = value;
  }
  if (out.boomMines > totalMines || out.sweepMines > totalMines || out.guessMines > totalMines) return undefined;
  // 起死回生仅限技能模式困难/地狱 + 极限 XL / 极端 XXL；同一字段契约不变，兼容历史记录。
  if (size !== 'xl' && size !== 'xxl' && out.reviveUsed > 0) return undefined;
  return JSON.stringify(out);
}

/**
 * 校验并返回规范化战绩；不合法返回 null。
 * 注意：绝不接受客户端提供的 userId / role / bestSec / status 等字段。
 * 只复制白名单字段，其余字段一律忽略。
 */
export function sanitizeRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.id !== 'string') return null;
  const id = raw.id.trim();
  if (!/^[A-Za-z0-9_.:-]{6,96}$/.test(id)) return null;
  const mode = String(raw.mode || '');
  const difficulty = String(raw.difficulty || '');
  const size = String(raw.size || '');
  const result = String(raw.result || '');
  if (!isValidGameConfig(mode, difficulty, size) || !RESULTS.has(result)) return null;

  const elapsedSec = strictInt(raw.elapsedSec, 0, MAX_ELAPSED_SEC);
  if (elapsedSec == null) return null;

  if (typeof raw.playedAt !== 'string' || raw.playedAt.length > 64) return null;
  const playedAt = Date.parse(raw.playedAt);
  if (!Number.isFinite(playedAt) || playedAt < MIN_PLAYED_AT_MS || playedAt > Date.now() + MAX_FUTURE_SKEW_MS) return null;

  const board = BOARD_CONFIGS[difficulty][size];
  const rows = strictInt(raw.rows, 1, 200);
  const cols = strictInt(raw.cols, 1, 200);
  const mines = strictInt(raw.mines, 0, 20000);
  if (rows !== board.rows || cols !== board.cols || mines !== board.mines) return null;

  const skillsJson = sanitizeSkills(raw.skills, mode, difficulty, size, board.mines);
  if (skillsJson === undefined) return null;

  return {
    id, mode, difficulty, size, result, elapsedSec, playedAt,
    rows, cols, mines, skillsJson
  };
}

export function parseBestKey(key) {
  const parts = String(key || '').split(':');
  if (parts.length !== 3) return null;
  const [mode, difficulty, size] = parts;
  if (!isValidGameConfig(mode, difficulty, size)) return null;
  return { mode, difficulty, size };
}

/* ---------- 未完成对局暂存校验 ---------- */
function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function intIn(value, min, max, fallback) {
  const n = strictInt(value, min, max);
  return n == null ? fallback : n;
}
function boolIn(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function sanitizeUnfinishedSkills(raw, mode, difficulty, size, totalCells) {
  if (mode !== 'skill') return {};
  if (raw == null) raw = {};
  if (!plainObject(raw)) return null;
  const boomR = plainObject(raw.boom) ? raw.boom : {};
  const threshold = intIn(boomR.threshold, 5, 70, 5);
  const boom = {
    usedCount: intIn(boomR.usedCount, 0, MAX_SKILL_COUNTER, 0),
    chargeClicks: Math.min(intIn(boomR.chargeClicks, 0, MAX_SKILL_COUNTER, 0), threshold),
    tier: intIn(boomR.tier, 1, 3, 1),
    tierUses: intIn(boomR.tierUses, 0, 3, 0),
    threshold
  };

  const sweepR = plainObject(raw.sweep) ? raw.sweep : {};
  const unlockedI = boolIn(sweepR.unlockedI, false);
  const unlockedII = boolIn(sweepR.unlockedII, false);
  let level = intIn(sweepR.level, 0, 2, 0);
  if (unlockedII) level = 2;
  else if (unlockedI && level < 1) level = 1;
  const sweep = {
    level,
    charges: level > 0 ? intIn(sweepR.charges, 0, 1, 0) : 0,
    unlockedI,
    unlockedII,
    usedI: boolIn(sweepR.usedI, false),
    usedII: boolIn(sweepR.usedII, false)
  };

  const guessR = plainObject(raw.guess) ? raw.guess : {};
  const guessUsed = intIn(guessR.usedCount, 0, MAX_SKILL_COUNTER, 0);
  const counted = [];
  const seenKeys = new Set();
  if (Array.isArray(guessR.counted)) {
    for (const item of guessR.counted) {
      if (counted.length >= 2500) break;
      if (typeof item !== 'string' || item.length > 16 || !/^\d{1,6}-\d{1,6}$/.test(item)) continue;
      if (seenKeys.has(item)) continue;
      seenKeys.add(item);
      counted.push(item);
    }
  }
  const guess = {
    usedCount: guessUsed,
    creditCount: Math.min(intIn(guessR.creditCount, 0, MAX_SKILL_COUNTER, 0), 2 + guessUsed),
    counted
  };

  const immR = plainObject(raw.immortal) ? raw.immortal : {};
  const rectBonus = boolIn(immR.rectBonus, false);
  const maxUses = rectBonus ? 2 : 1;
  const usedImm = Math.min(intIn(immR.usedCount, 0, 2, 0), maxUses);
  const immortal = {
    usedCount: usedImm,
    chargeClicks: intIn(immR.chargeClicks, 0, 20, 0),
    freeUse: Math.min(intIn(immR.freeUse, 0, 1, 0), Math.max(0, maxUses - usedImm)),
    maxUses,
    rectBonus
  };

  const reviveEligible = (difficulty === 'hard' || difficulty === 'hell') && (size === 'xl' || size === 'xxl');
  let revive;
  if (reviveEligible) {
    const revR = plainObject(raw.revive) ? raw.revive : {};
    const credited = [];
    const seenIdx = new Set();
    if (Array.isArray(revR.credited)) {
      for (const idx of revR.credited) {
        if (credited.length >= totalCells) break;
        const v = strictInt(idx, 0, totalCells - 1);
        if (v == null || seenIdx.has(v)) continue;
        seenIdx.add(v);
        credited.push(v);
      }
    }
    revive = {
      charges: intIn(revR.charges, 0, 100000, 0),
      flagProgress: intIn(revR.flagProgress, 0, 49, 0),
      correctFlags: credited.length,
      credited
    };
  } else {
    revive = { charges: 0, flagProgress: 0, correctFlags: 0, credited: [] };
  }

  const skyR = plainObject(raw.skyeye) ? raw.skyeye : {};
  const skyCharge = intIn(skyR.charge, 0, 1, 0);
  const skyeye = {
    progress: skyCharge ? 3 : intIn(skyR.progress, 0, 2, 0),
    charge: skyCharge,
    totalUses: intIn(skyR.totalUses, 0, MAX_SKILL_COUNTER, 0)
  };

  return { boom, sweep, guess, immortal, revive, skyeye };
}

/**
 * 校验并规范化“未完成对局”暂存数据；不合法返回 null。
 * 服务端只接受白名单字段，不信任客户端上报的行列/雷数/棋盘编码。
 */
export function sanitizeUnfinishedGame(raw, now = Date.now()) {
  if (!plainObject(raw)) return null;
  if (raw.v !== UNFINISHED_SCHEMA_VERSION) return null;
  const mode = String(raw.mode || '');
  const difficulty = String(raw.difficulty || '');
  const size = String(raw.size || '');
  if (!isValidGameConfig(mode, difficulty, size)) return null;
  const board = BOARD_CONFIGS[difficulty][size];
  if (strictInt(raw.rows, 1, 200) !== board.rows) return null;
  if (strictInt(raw.cols, 1, 200) !== board.cols) return null;
  if (strictInt(raw.mines, 0, 20000) !== board.mines) return null;
  const elapsedSec = strictInt(raw.elapsedSec, 0, MAX_ELAPSED_SEC);
  if (elapsedSec == null) return null;

  const totalCells = board.rows * board.cols;
  if (typeof raw.board !== 'string' || raw.board.length !== totalCells * 2 || !/^[0-9a-fA-F]+$/.test(raw.board)) return null;
  const boardHex = raw.board.toLowerCase();
  let mineCount = 0;
  let revealedSafe = 0;
  for (let i = 0; i < totalCells; i++) {
    const byte = parseInt(boardHex.slice(i * 2, i * 2 + 2), 16);
    if (byte & 1) mineCount++;
    else if (byte & 2) revealedSafe++;
  }
  const totalSafe = totalCells - board.mines;
  if (mineCount !== board.mines) return null;
  if (revealedSafe < 1 || revealedSafe >= totalSafe) return null;

  if (raw.stats != null && !plainObject(raw.stats)) return null;
  const statsRaw = plainObject(raw.stats) ? raw.stats : {};
  const stats = {};
  for (const field of UNFINISHED_STAT_FIELDS) {
    stats[field] = intIn(statsRaw[field], 0, 1000000, 0);
  }
  if (stats.boomMines > board.mines || stats.sweepMines > board.mines || stats.guessMines > board.mines) return null;
  const reviveEligible = (difficulty === 'hard' || difficulty === 'hell') && (size === 'xl' || size === 'xxl');
  if (stats.reviveUsed > 0 && !reviveEligible) return null;

  const skills = sanitizeUnfinishedSkills(raw.skills, mode, difficulty, size, totalCells);
  if (skills === null) return null;

  const zoomRaw = Number(raw.zoom);
  const zoom = Number.isFinite(zoomRaw) ? Math.round(Math.min(3, Math.max(1, zoomRaw)) * 100) / 100 : 1;

  return {
    v: UNFINISHED_SCHEMA_VERSION,
    savedAt: new Date(now).toISOString(),
    mode,
    difficulty,
    size,
    rows: board.rows,
    cols: board.cols,
    mines: board.mines,
    elapsedSec,
    board: boardHex,
    flagMode: boolIn(raw.flagMode, false),
    zoom,
    stats,
    skills
  };
}

export { clampInt };