// 独立用户名/密码账号、PBKDF2 密码哈希、随机会话与快照
import {
  SESSION_COOKIE, SESSION_TTL_MS, PBKDF2_ITERATIONS
} from './config.js';
import {
  AppError, bytesToBase64, bytesToBase64Url, base64ToBytes, bytesToBase64 as _b64,
  randomToken, sha256Hex, constantTimeEqual, parseCookies
} from './util.js';
import { getRegistrationState } from './guards.js';
import { decodeUnfinishedRow } from './unfinished-store.js';

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    key,
    256
  );
  return 'pbkdf2$' + PBKDF2_ITERATIONS + '$' + toBase64(salt) + '$' + toBase64(new Uint8Array(bits));
}

export async function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
    const iterations = Number(parts[1]);
    // 与 Cloudflare Workers 生产 WebCrypto 支持的 PBKDF2 上限一致
    if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 100000) return false;
    const salt = base64ToBytes(parts[2]);
    const expected = parts[3];
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      key,
      256
    );
    const actual = toBase64(new Uint8Array(bits));
    return constantTimeEqual(actual, expected);
  } catch (err) {
    return false;
  }
}

export async function dummyPasswordCheck(password) {
  // 刻意与正常校验保持同样的 PBKDF2 计算量（固定盐 + 相同迭代次数），避免耗时枚举用户名。
  // 不比较结果，也不保存固定哈希，避免迭代次数调整后 dummy 与真实校验不同步。
  try {
    const salt = base64ToBytes('bmVvbi1taW5lc3dlZXBlci1kdW1teS1zYWx0');
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveBits']);
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
      key,
      256
    );
  } catch (err) { /* 认证失败路径统一处理，不泄漏错误细节 */ }
  return false;
}

export async function createSession(env, userId, ipHash, uaHash, now = Date.now()) {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = now + SESSION_TTL_MS;
  await env.DB.prepare(
    'INSERT INTO sessions(token_hash, user_id, created_at, expires_at, last_seen_at, ip_hash, user_agent_hash) VALUES (?,?,?,?,?,?,?)'
  ).bind(tokenHash, userId, now, expiresAt, now, ipHash || '', uaHash || '').run();
  if (Math.random() < 0.05) {
    await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now).run();
  }
  return { token, expiresAt };
}

export async function getSessionUser(env, request, now = Date.now()) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token || typeof token !== 'string' || token.length < 20 || token.length > 160) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(`
    SELECT u.id, u.username, u.username_norm, u.role, u.status, u.created_at, u.last_login_at,
           s.expires_at AS session_expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'
  `).bind(tokenHash, now).first();
  return row || null;
}

export async function destroySessionByRequest(env, request) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token) return;
  try {
    const tokenHash = await sha256Hex(token);
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  } catch (err) {
    console.error('[logout_failed]', err && err.message || err);
  }
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    nickname: row.username,
    avatarUrl: '',
    createdAt: new Date(Number(row.created_at)).toISOString()
  };
}

function mapScoreRow(row) {
  let skills = null;
  if (row.skills_json) {
    try { skills = JSON.parse(row.skills_json); } catch (err) { skills = null; }
  }
  return {
    id: row.client_id,
    mode: row.mode,
    difficulty: row.difficulty,
    size: row.size,
    result: row.result,
    elapsedSec: row.elapsed_sec,
    playedAt: new Date(Number(row.played_at)).toISOString(),
    rows: row.rows == null ? null : row.rows,
    cols: row.cols == null ? null : row.cols,
    mines: row.mines == null ? null : row.mines,
    skills
  };
}

export function bestKey(mode, difficulty, size) { return mode + ':' + difficulty + ':' + size; }

async function loadUnfinishedGame(env, userId) {
  try {
    const row = await env.DB.prepare(
      'SELECT game_json, mode, difficulty, size, elapsed_sec, updated_at FROM unfinished_games WHERE user_id = ?'
    ).bind(userId).first();
    if (!row || typeof row.game_json !== 'string') return null;
    // 紧凑落库体（f=2）按表列元数据还原完整快照；旧版完整 JSON 无 f 字段，原样返回以兼容存量数据。
    return decodeUnfinishedRow(row);
  } catch (err) {
    // 兼容尚未执行 0002 迁移的旧库：缺少表时按“无暂存对局”处理，不影响原有接口。
    const message = String(err && err.message || err);
    if (/no such table/i.test(message)) return null;
    console.error('[unfinished_load]', message);
    return null;
  }
}

export async function buildSnapshot(env, user, limit = 100, now = Date.now()) {
  const regState = await getRegistrationState(env, now);
  const cloud = {
    provider: 'cloudflare-workers-d1',
    storage: 'd1',
    registrationEnabled: regState.enabled,
    registrationClosedReason: regState.enabled ? '' : regState.reason,
    registrationLimitPerHour: regState.limitPerHour,
    turnstileSiteKey: env.TURNSTILE_SITE_KEY || '',
    wechatConfigured: false,
    demoLogin: false,
    maxRecordsPerSync: 200
  };
  if (!user) {
    return {
      ok: true,
      authenticated: false,
      user: null,
      bests: {},
      records: [],
      totals: { games: 0, wins: 0, losses: 0, bestCount: 0 },
      unfinished: null,
      cloud
    };
  }
  const safeLimit = Math.min(Math.max(1, Number(limit) || 100), 500);
  const results = await env.DB.batch([
    env.DB.prepare('SELECT mode, difficulty, size, best_sec FROM bests WHERE user_id = ?').bind(user.id),
    env.DB.prepare('SELECT * FROM scores WHERE user_id = ? ORDER BY played_at DESC, created_at DESC LIMIT ?').bind(user.id, safeLimit),
    env.DB.prepare(`
      SELECT COUNT(*) AS games,
             COALESCE(SUM(CASE WHEN result = 'won' THEN 1 ELSE 0 END), 0) AS wins,
             COALESCE(SUM(CASE WHEN result = 'lost' THEN 1 ELSE 0 END), 0) AS losses
      FROM scores WHERE user_id = ?
    `).bind(user.id)
  ]);
  const unfinished = await loadUnfinishedGame(env, user.id);
  const bestRows = (results[0] && results[0].results) || [];
  const scoreRows = (results[1] && results[1].results) || [];
  const totalRow = (results[2] && results[2].results && results[2].results[0]) || { games: 0, wins: 0, losses: 0 };
  const bests = {};
  for (const row of bestRows) bests[bestKey(row.mode, row.difficulty, row.size)] = Number(row.best_sec);
  const records = scoreRows.map(mapScoreRow);
  return {
    ok: true,
    authenticated: true,
    user: publicUser(user),
    bests,
    records,
    totals: {
      games: Number(totalRow.games || 0),
      wins: Number(totalRow.wins || 0),
      losses: Number(totalRow.losses || 0),
      bestCount: Object.keys(bests).length
    },
    unfinished,
    cloud
  };
}