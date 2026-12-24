// 输入校验、请求体限制与战绩字段净化
import {
  AppError, clampInt
} from './util.js';
import {
  BOARD_CONFIGS, MODES, DIFFICULTIES, SIZES, RESULTS, SKILL_DIFFICULTIES,
  SKILL_TIERS, SKILL_COUNTER_FIELDS, MAX_ELAPSED_SEC, MIN_PLAYED_AT_MS,
  MAX_FUTURE_SKEW_MS, MAX_SKILL_COUNTER, isValidGameConfig
} from './config.js';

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

export { clampInt };