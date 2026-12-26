// 未完成对局 D1 紧凑存储编解码
// 对外 API / 前端快照仍保持完整字段结构；这里只压缩 unfinished_games.game_json 的落库内容。
// 表列已保存 mode / difficulty / size / elapsed_sec / updated_at，棋盘行列与雷数由配置唯一推导；
// 因此落库体只保留棋盘位图、切换标记、缩放、12 项统计与技能状态，旧版完整 JSON 仍原样兼容读取。
import { BOARD_CONFIGS } from './config.js';
import { bytesToBase64Url, base64ToBytes } from './util.js';
import { sanitizeUnfinishedGame, UNFINISHED_STAT_FIELDS } from './validate.js';

export const UNFINISHED_STORE_FORMAT = 2;

const HEX = '0123456789abcdef';

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes) {
  const parts = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) parts[i] = HEX[bytes[i] >> 4] + HEX[bytes[i] & 15];
  return parts.join('');
}

function base64UrlToBytes(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]*$/.test(str) || str.length % 4 === 1) return null;
  const std = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  try {
    return base64ToBytes(std);
  } catch (err) {
    return null;
  }
}

function pushVarint(out, value) {
  let n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 0x3fffffff) return false;
  do {
    let b = n & 0x7f;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return true;
}

function readVarint(bytes, pos) {
  let value = 0;
  let scale = 1;
  for (let i = 0; i < 5; i++) {
    if (pos >= bytes.length) return null;
    const b = bytes[pos++];
    value += (b & 0x7f) * scale;
    if ((b & 0x80) === 0) return { value, pos };
    scale *= 128;
  }
  return null;
}

function packVarints(values) {
  if (!Array.isArray(values)) return null;
  const out = [];
  for (const v of values) if (!pushVarint(out, v)) return null;
  return bytesToBase64Url(Uint8Array.from(out));
}

function unpackVarints(str) {
  const bytes = base64UrlToBytes(str);
  if (!bytes) return null;
  const out = [];
  let pos = 0;
  while (pos < bytes.length) {
    const r = readVarint(bytes, pos);
    if (!r) return null;
    out.push(r.value);
    pos = r.pos;
  }
  return out;
}

// guess.counted 的键固定为 "a-b"（a、b 为格子索引）；按原顺序把两个整数写成 varint 字节流。
// 规范化后会改变的异常键（如前导零、重复键）返回 null，让调用方回退旧版完整 JSON，保证语义不变。
function packGuessCounted(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  const seen = new Set();
  for (const key of list) {
    if (typeof key !== 'string') return null;
    const m = /^(\d{1,6})-(\d{1,6})$/.exec(key);
    if (!m) return null;
    const a = Number(m[1]);
    const b = Number(m[2]);
    const canonical = a + '-' + b;
    if (canonical !== key || seen.has(canonical)) return null;
    seen.add(canonical);
    if (!pushVarint(out, a) || !pushVarint(out, b)) return null;
  }
  return bytesToBase64Url(Uint8Array.from(out));
}

function unpackGuessCounted(str) {
  const bytes = base64UrlToBytes(str);
  if (!bytes) return null;
  const out = [];
  let pos = 0;
  while (pos < bytes.length) {
    const ra = readVarint(bytes, pos);
    if (!ra) return null;
    const rb = readVarint(bytes, ra.pos);
    if (!rb) return null;
    out.push(ra.value + '-' + rb.value);
    pos = rb.pos;
  }
  return out;
}

function packSkills(skills) {
  if (!skills || typeof skills !== 'object' || Array.isArray(skills)) return null;
  const boom = skills.boom, sweep = skills.sweep, guess = skills.guess;
  const immortal = skills.immortal, revive = skills.revive, skyeye = skills.skyeye;
  if (![boom, sweep, guess, immortal, revive, skyeye].every((s) => s && typeof s === 'object' && !Array.isArray(s))) return null;
  const counted = packGuessCounted(guess.counted);
  if (counted == null) return null;
  const credited = packVarints(revive.credited);
  if (credited == null) return null;
  const mask = (sweep.unlockedI ? 1 : 0) | (sweep.unlockedII ? 2 : 0) | (sweep.usedI ? 4 : 0) | (sweep.usedII ? 8 : 0);
  return {
    b: [boom.usedCount, boom.chargeClicks, boom.tier, boom.tierUses, boom.threshold],
    w: [sweep.level, sweep.charges, mask],
    g: [guess.usedCount, guess.creditCount, counted],
    i: [immortal.usedCount, immortal.chargeClicks, immortal.freeUse, immortal.rectBonus ? 1 : 0],
    r: [revive.charges, revive.flagProgress, credited],
    y: [skyeye.progress, skyeye.charge, skyeye.totalUses]
  };
}

function unpackSkills(k) {
  if (!k || typeof k !== 'object' || Array.isArray(k)) return null;
  const b = k.b, w = k.w, g = k.g, i = k.i, r = k.r, y = k.y;
  if (![b, w, g, i, r, y].every((s) => Array.isArray(s))) return null;
  if (b.length !== 5 || w.length !== 3 || g.length !== 3 || i.length !== 4 || r.length !== 3 || y.length !== 3) return null;
  const counted = unpackGuessCounted(g[2]);
  if (counted == null) return null;
  const credited = unpackVarints(r[2]);
  if (credited == null) return null;
  const mask = Number(w[2]) || 0;
  const rectBonus = !!i[3];
  return {
    boom: { usedCount: b[0], chargeClicks: b[1], tier: b[2], tierUses: b[3], threshold: b[4] },
    sweep: {
      level: w[0], charges: w[1],
      unlockedI: !!(mask & 1), unlockedII: !!(mask & 2),
      usedI: !!(mask & 4), usedII: !!(mask & 8)
    },
    guess: { usedCount: g[0], creditCount: g[1], counted },
    immortal: { usedCount: i[0], chargeClicks: i[1], freeUse: i[2], maxUses: rectBonus ? 2 : 1, rectBonus },
    revive: { charges: r[0], flagProgress: r[1], correctFlags: credited.length, credited },
    skyeye: { progress: y[0], charge: y[1], totalUses: y[2] }
  };
}

/**
 * 把 sanitizeUnfinishedGame() 返回的完整快照编码为落库字符串。
 * 无法无损压缩时返回 null，调用方应回退到普通 JSON.stringify(game)。
 */
export function encodeUnfinishedStorage(game) {
  try {
    if (!game || typeof game !== 'object') return null;
    const cfg = BOARD_CONFIGS[game.difficulty] && BOARD_CONFIGS[game.difficulty][game.size];
    if (!cfg || !Array.isArray(UNFINISHED_STAT_FIELDS)) return null;
    const bytes = hexToBytes(game.board);
    if (!bytes || bytes.length !== cfg.rows * cfg.cols) return null;
    const stats = UNFINISHED_STAT_FIELDS.map((key) => game.stats[key]);
    if (!stats.every((v) => Number.isInteger(v))) return null;
    const out = { f: UNFINISHED_STORE_FORMAT, b: bytesToBase64Url(bytes), s: stats };
    if (game.flagMode) out.g = 1;
    if (game.zoom !== 1) out.z = game.zoom;
    if (game.mode === 'skill') {
      const k = packSkills(game.skills);
      if (k == null) return null;
      out.k = k;
    }
    return JSON.stringify(out);
  } catch (err) {
    return null;
  }
}

/**
 * 解码紧凑落库体并还原为对外完整快照；使用表列元数据重建重复字段，并再次走白名单校验。
 * 元数据缺失或数据损坏时返回 null，由读取层按“无暂存对局”处理。
 */
export function decodeUnfinishedStorage(parsed, meta) {
  try {
    if (!parsed || parsed.f !== UNFINISHED_STORE_FORMAT || !meta) return null;
    const mode = String(meta.mode || '');
    const difficulty = String(meta.difficulty || '');
    const size = String(meta.size || '');
    const cfg = BOARD_CONFIGS[difficulty] && BOARD_CONFIGS[difficulty][size];
    if (!cfg) return null;
    const bytes = base64UrlToBytes(parsed.b);
    if (!bytes || bytes.length !== cfg.rows * cfg.cols) return null;
    if (!Array.isArray(parsed.s) || parsed.s.length !== UNFINISHED_STAT_FIELDS.length) return null;
    const stats = {};
    for (let i = 0; i < UNFINISHED_STAT_FIELDS.length; i++) stats[UNFINISHED_STAT_FIELDS[i]] = parsed.s[i];
    let skills = {};
    if (mode === 'skill') {
      skills = unpackSkills(parsed.k);
      if (!skills) return null;
    }
    const updatedAt = Number(meta.updated_at);
    if (!Number.isFinite(updatedAt)) return null;
    const candidate = {
      v: 1,
      mode, difficulty, size,
      rows: cfg.rows, cols: cfg.cols, mines: cfg.mines,
      elapsedSec: meta.elapsed_sec,
      board: bytesToHex(bytes),
      flagMode: parsed.g === 1 || parsed.g === true,
      zoom: parsed.z == null ? 1 : parsed.z,
      stats,
      skills
    };
    return sanitizeUnfinishedGame(candidate, updatedAt);
  } catch (err) {
    return null;
  }
}

/**
 * 读取 D1 unfinished_games 行：紧凑格式解码还原，旧版完整 JSON 原样返回。
 * JSON 损坏或格式不符时返回 null。
 */
export function decodeUnfinishedRow(row) {
  if (!row || typeof row.game_json !== 'string') return null;
  try {
    const parsed = JSON.parse(row.game_json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (parsed.f === UNFINISHED_STORE_FORMAT) return decodeUnfinishedStorage(parsed, row);
    return parsed;
  } catch (err) {
    return null;
  }
}