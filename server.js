#!/usr/bin/env node
/*
 * NEON MINESWEEPER · 微信扫码登录 + 云端战绩服务
 * 零第三方依赖：Node.js >= 22.5（内置 node:sqlite、fetch、crypto）
 *
 * 生产环境必须配置：
 *   WECHAT_APP_ID / WECHAT_APP_SECRET / PUBLIC_ORIGIN
 *   （并在微信开放平台「网站应用」中把 PUBLIC_ORIGIN 的域名加入授权回调域）
 *
 * 本地无微信开放平台凭证时可设置 ALLOW_DEMO_LOGIN=1 使用「演示扫码」体验完整云同步流程。
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

/* ---------- 加载本地 .env ---------- */
function loadDotEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadDotEnv();

/* ---------- 配置 ---------- */
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const NODE_ENV = String(process.env.NODE_ENV || '').trim().toLowerCase();
const IS_PRODUCTION = NODE_ENV === 'production';
function normalizePublicOrigin(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let parsed;
  try { parsed = new URL(raw); } catch (err) { throw new Error('PUBLIC_ORIGIN must be a valid http(s) origin URL'); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('PUBLIC_ORIGIN must use http:// or https://');
  if (parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname && parsed.pathname !== '/')) {
    throw new Error('PUBLIC_ORIGIN must contain only scheme + host + optional port (no path/query/hash/credentials)');
  }
  return parsed.origin;
}
let PUBLIC_ORIGIN = '';
try {
  PUBLIC_ORIGIN = normalizePublicOrigin(process.env.PUBLIC_ORIGIN);
} catch (err) {
  console.error('[config error] ' + err.message);
  process.exit(1);
}
const WECHAT_APP_ID = String(process.env.WECHAT_APP_ID || '').trim();
const WECHAT_APP_SECRET = String(process.env.WECHAT_APP_SECRET || '').trim();
const WECHAT_REDIRECT_URI = String(process.env.WECHAT_REDIRECT_URI || '').trim();
const WECHAT_API_BASE = String(process.env.WECHAT_API_BASE || 'https://api.weixin.qq.com').replace(/\/+$/, '');
const WECHAT_QR_BASE = String(process.env.WECHAT_QR_BASE || 'https://open.weixin.qq.com/connect/qrconnect');
const DEMO_REQUESTED = /^(1|true|yes|on)$/i.test(String(process.env.ALLOW_DEMO_LOGIN || ''));
// 生产环境强制关闭演示登录：即使误设 ALLOW_DEMO_LOGIN=1 也不会生效。
const ALLOW_DEMO_LOGIN = DEMO_REQUESTED && !IS_PRODUCTION;
const DEMO_DISABLED_BY_PRODUCTION = DEMO_REQUESTED && IS_PRODUCTION;
const COOKIE_SECURE_RAW = process.env.COOKIE_SECURE != null
  ? /^(1|true|yes|on)$/i.test(String(process.env.COOKIE_SECURE))
  : null;
const WECHAT_CONFIGURED = !!(WECHAT_APP_ID && WECHAT_APP_SECRET);
const INDEX_FILE = path.join(__dirname, 'index.html');
const SESSION_COOKIE = 'neon_sid';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;
const TICKET_TTL_MS = 2 * 60 * 1000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_RECORDS_PER_SYNC = 1000;
const MAX_ELAPSED_SEC = 7 * 24 * 60 * 60;
const MIN_PLAYED_AT_MS = Date.UTC(2020, 0, 1);
const MAX_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;
const MAX_SKILL_COUNTER = 100000;

const MODES = new Set(['normal', 'skill']);
const DIFFICULTIES = new Set(['easy', 'junior', 'mid', 'hard', 'hell']);
const SIZES = new Set(['s', 'm', 'l', 'xl', 'xxl']);
const RESULTS = new Set(['won', 'lost']);
const SKILL_DIFFICULTIES = new Set(['hard', 'hell']);
const SKILL_TIERS = new Set(['I', 'II', 'III']);
const SKILL_COUNTER_FIELDS = [
  'boomUsed', 'boomMines', 'sweepUsed', 'sweepMines',
  'guessUsed', 'guessMines', 'immortalUsed', 'immortalSaves', 'reviveUsed'
];
// 与前端 getConfig()/DIFFS/SIZES 保持一致的权威棋盘配置（服务端不信任客户端上报的 rows/cols/mines）。
const BOARD_CONFIGS = {
  easy:   { s: { rows: 8,  cols: 8,   mines: 7 },   m: { rows: 9,  cols: 9,   mines: 10 },  l: { rows: 11, cols: 11, mines: 14 },  xl: { rows: 13, cols: 13, mines: 20 },  xxl: { rows: 50, cols: 100, mines: 617 } },
  junior: { s: { rows: 10, cols: 10,  mines: 14 },  m: { rows: 12, cols: 12,  mines: 20 },  l: { rows: 14, cols: 14, mines: 29 },  xl: { rows: 17, cols: 17, mines: 39 },  xxl: { rows: 50, cols: 100, mines: 694 } },
  mid:    { s: { rows: 14, cols: 14,  mines: 29 },  m: { rows: 16, cols: 16,  mines: 40 },  l: { rows: 19, cols: 19, mines: 58 },  xl: { rows: 22, cols: 22, mines: 78 },  xxl: { rows: 50, cols: 100, mines: 781 } },
  hard:   { s: { rows: 17, cols: 17,  mines: 51 },  m: { rows: 20, cols: 20,  mines: 70 },  l: { rows: 24, cols: 24, mines: 101 }, xl: { rows: 28, cols: 28, mines: 137 }, xxl: { rows: 50, cols: 100, mines: 875 } },
  hell:   { s: { rows: 20, cols: 20,  mines: 79 },  m: { rows: 24, cols: 24,  mines: 110 }, l: { rows: 29, cols: 29, mines: 158 }, xl: { rows: 34, cols: 34, mines: 216 }, xxl: { rows: 50, cols: 100, mines: 955 } }
};
function isValidGameConfig(mode, difficulty, size) {
  if (!MODES.has(mode) || !DIFFICULTIES.has(difficulty) || !SIZES.has(size)) return false;
  if (mode === 'skill' && !SKILL_DIFFICULTIES.has(difficulty)) return false;
  return true;
}

/* ---------- 启动前检查（fail-fast） ---------- */
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  console.error('[config error] PORT must be an integer between 1 and 65535, got: ' + process.env.PORT);
  process.exit(1);
}
if (!fs.existsSync(INDEX_FILE) || !fs.statSync(INDEX_FILE).isFile()) {
  console.error('[startup error] 找不到前端入口文件: ' + INDEX_FILE);
  console.error('[startup error] 请确认 index.html 与 server.js 位于同一目录（请从交付 ZIP 完整解压，不要重命名单个 HTML 文件）。');
  process.exit(1);
}
if (DEMO_DISABLED_BY_PRODUCTION) {
  console.warn('[neon-cloud] NODE_ENV=production 已强制关闭演示登录（忽略 ALLOW_DEMO_LOGIN）。');
}
if (IS_PRODUCTION && !WECHAT_CONFIGURED) {
  console.warn('[neon-cloud] 警告：生产环境尚未配置 WECHAT_APP_ID / WECHAT_APP_SECRET，真实微信登录不可用。');
}
if (IS_PRODUCTION && PUBLIC_ORIGIN && !/^https:/i.test(PUBLIC_ORIGIN)) {
  console.warn('[neon-cloud] 警告：生产环境 PUBLIC_ORIGIN 不是 https，微信 OAuth 与 Secure Cookie 将无法正常工作。');
}

/* ---------- 数据库 ---------- */
fs.mkdirSync(DATA_DIR, { recursive: true });
const dbPath = path.join(DATA_DIR, 'neon-minesweeper.sqlite');
const db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA synchronous = NORMAL;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    openid TEXT NOT NULL UNIQUE,
    unionid TEXT,
    nickname TEXT NOT NULL,
    avatar_url TEXT,
    created_at INTEGER NOT NULL,
    last_login_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS oauth_states (
    state TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS login_tickets (
    ticket_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS scores (
    user_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    size TEXT NOT NULL,
    result TEXT NOT NULL,
    elapsed_sec INTEGER NOT NULL,
    played_at INTEGER NOT NULL,
    rows INTEGER,
    cols INTEGER,
    mines INTEGER,
    skills_json TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, client_id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_scores_user_time ON scores(user_id, played_at DESC, created_at DESC);

  CREATE TABLE IF NOT EXISTS bests (
    user_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    size TEXT NOT NULL,
    best_sec INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, mode, difficulty, size),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

/* ---------- 小工具 ---------- */
function nowMs() { return Date.now(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text)).digest('hex'); }
function randomToken(bytes = 32) { return crypto.randomBytes(bytes).toString('base64url'); }
function clampInt(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const i = Math.trunc(n);
  if (i < min || i > max) return null;
  return i;
}
function cleanText(value, maxLen) {
  return Array.from(String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, maxLen).join('');
}
function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    nickname: row.nickname,
    avatarUrl: row.avatar_url || '',
    createdAt: new Date(row.created_at).toISOString()
  };
}
function bestKey(mode, difficulty, size) { return mode + ':' + difficulty + ':' + size; }
function parseBestKey(key) {
  const parts = String(key || '').split(':');
  if (parts.length !== 3) return null;
  const [mode, difficulty, size] = parts;
  if (!isValidGameConfig(mode, difficulty, size)) return null;
  return { mode, difficulty, size };
}

/* ---------- HTTP 辅助 ---------- */
function baseHeaders(extra) {
  return Object.assign({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
  }, extra || {});
}
function sendJson(res, status, data, extraHeaders) {
  const body = JSON.stringify(data);
  res.writeHead(status, baseHeaders(Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  }, extraHeaders || {})));
  res.end(body);
}
function sendHtml(res, status, html, extraHeaders) {
  const body = Buffer.from(String(html), 'utf8');
  res.writeHead(status, baseHeaders(Object.assign({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': body.length,
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'"
  }, extraHeaders || {})));
  res.end(body);
}
function sendText(res, status, text, extraHeaders) {
  const body = Buffer.from(String(text), 'utf8');
  res.writeHead(status, baseHeaders(Object.assign({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': body.length
  }, extraHeaders || {})));
  res.end(body);
}
function redirect(res, location, extraHeaders) {
  res.writeHead(302, baseHeaders(Object.assign({ Location: location, 'Cache-Control': 'no-store', 'Content-Length': 0 }, extraHeaders || {})));
  res.end();
}
function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const chunk of raw.split(';')) {
    const eq = chunk.indexOf('=');
    if (eq < 0) continue;
    const key = chunk.slice(0, eq).trim();
    const val = chunk.slice(eq + 1).trim();
    if (!key) continue;
    try { out[key] = decodeURIComponent(val); } catch (err) { out[key] = val; }
  }
  return out;
}
/* 语言：前端写入 neon_lang Cookie（zh / en）；缺省中文，兼容既有中文提示与测试 */
function requestLang(req) {
  try {
    const cookies = parseCookies(req || { headers: {} });
    return cookies.neon_lang === 'en' ? 'en' : 'zh';
  } catch (err) {
    return 'zh';
  }
}
function pickLang(req, zh, en) {
  return requestLang(req) === 'en' ? en : zh;
}
function requestIsHttps(req) {
  if (!req) return false;
  if (req.socket && req.socket.encrypted) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}
function cookieShouldBeSecure(req) {
  // 只要 PUBLIC_ORIGIN 或当前请求是 https，就强制 Secure；显式 COOKIE_SECURE=1 也可在本地启用。
  if (/^https:/i.test(PUBLIC_ORIGIN) || requestIsHttps(req)) return true;
  return COOKIE_SECURE_RAW === true;
}
function sessionCookie(token, maxAgeSec, secure) {
  const parts = [
    SESSION_COOKIE + '=' + encodeURIComponent(token),
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + Math.max(0, Math.floor(maxAgeSec))
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}
function clearSessionCookie(secure) { return sessionCookie('', 0, secure); }

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let failed = false;
    req.on('data', (chunk) => {
      if (failed) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        failed = true;
        const err = new Error('payload_too_large');
        err.status = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('invalid_json_object');
          err.status = 400;
          return reject(err);
        }
        resolve(parsed);
      } catch (err) {
        const e = new Error('invalid_json');
        e.status = 400;
        reject(e);
      }
    });
    req.on('error', (err) => { if (!failed) reject(err); });
  });
}
function sameOriginPost(req) {
  const origin = req.headers.origin;
  // 非浏览器客户端可能不带 Origin；浏览器跨站 JSON POST 会携带 Origin，必须校验。
  if (!origin) return true;
  let originHost;
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') return false;
    originHost = parsedOrigin.host;
  } catch (err) { return false; }
  // 配置了 PUBLIC_ORIGIN 时只信任它，不再信任可被伪造的 Host / X-Forwarded-Host。
  if (PUBLIC_ORIGIN) return originHost === new URL(PUBLIC_ORIGIN).host;
  const host = String(req.headers.host || '').split(',')[0].trim();
  if (!host) return false;
  return originHost === host;
}
function requestOrigin(req) {
  if (PUBLIC_ORIGIN) return PUBLIC_ORIGIN;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || ('localhost:' + PORT)).split(',')[0].trim();
  let proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  if (!proto) proto = req.socket && req.socket.encrypted ? 'https' : 'http';
  return proto + '://' + host;
}
function wechatRedirectUri(req) {
  if (WECHAT_REDIRECT_URI) return WECHAT_REDIRECT_URI;
  return requestOrigin(req) + '/api/auth/wechat/callback';
}

/* ---------- 用户 & 会话 ---------- */
function getUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
}
function upsertWechatUser(profile) {
  const openid = cleanText(profile.openid, 128);
  if (!openid) throw new Error('missing_openid');
  const unionid = cleanText(profile.unionid || '', 128) || null;
  const nickname = cleanText(profile.nickname || '微信用户', 64) || '微信用户';
  let avatarUrl = String(profile.avatarUrl || '').trim().replace(/[\u0000-\u001f\u007f]/g, '');
  if (avatarUrl.startsWith('http://')) avatarUrl = 'https://' + avatarUrl.slice(7);
  // 仅允许 HTTPS 头像或内置演示头像路径，拒绝 javascript:/data: 等异常协议
  if (avatarUrl && !/^https:\/\//i.test(avatarUrl) && !/^\/api\/demo\/avatar\.svg(\?|$)/.test(avatarUrl)) avatarUrl = '';
  avatarUrl = avatarUrl.slice(0, 500);
  const now = nowMs();
  const existing = db.prepare('SELECT * FROM users WHERE openid = ?').get(openid);
  if (existing) {
    db.prepare('UPDATE users SET unionid = ?, nickname = ?, avatar_url = ?, last_login_at = ? WHERE id = ?')
      .run(unionid || existing.unionid || null, nickname, avatarUrl || existing.avatar_url || '', now, existing.id);
    return getUserById(existing.id);
  }
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO users (id, openid, unionid, nickname, avatar_url, created_at, last_login_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, openid, unionid, nickname, avatarUrl, now, now);
  return getUserById(id);
}
function createSession(userId) {
  const token = randomToken(32);
  const now = nowMs();
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)')
    .run(sha256(token), userId, now, now + SESSION_TTL_MS);
  // 顺手清理过期会话
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  return token;
}
function sessionUserFromRequest(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const hash = sha256(token);
  const row = db.prepare(`
    SELECT u.*, s.expires_at AS session_expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(hash);
  if (!row) return null;
  if (row.session_expires_at < nowMs()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }
  return row;
}
function destroySession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

/* ---------- 微信 OAuth ---------- */
async function fetchWechatJson(url) {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000)
  });
  const text = await response.text();
  if (!response.ok) throw new Error('wechat_http_' + response.status);
  let data;
  try { data = JSON.parse(text); } catch (err) { throw new Error('wechat_bad_json'); }
  return data;
}
async function exchangeWechatCode(code, lang) {
  const params = new URLSearchParams({
    appid: WECHAT_APP_ID,
    secret: WECHAT_APP_SECRET,
    code,
    grant_type: 'authorization_code'
  });
  const tokenData = await fetchWechatJson(WECHAT_API_BASE + '/sns/oauth2/access_token?' + params.toString());
  if (!tokenData || tokenData.errcode || !tokenData.access_token || !tokenData.openid) {
    throw new Error('wechat_token_failed_' + (tokenData && tokenData.errcode || 'unknown'));
  }
  const infoParams = new URLSearchParams({
    access_token: tokenData.access_token,
    openid: tokenData.openid,
    lang: 'zh_CN'
  });
  const info = await fetchWechatJson(WECHAT_API_BASE + '/sns/userinfo?' + infoParams.toString());
  if (!info || info.errcode || !info.openid) {
    throw new Error('wechat_userinfo_failed_' + (info && info.errcode || 'unknown'));
  }
  return {
    openid: info.openid || tokenData.openid,
    unionid: info.unionid || tokenData.unionid || '',
    nickname: info.nickname || (lang === 'en' ? 'WeChat User' : '微信用户'),
    avatarUrl: info.headimgurl || ''
  };
}
function buildWechatQrUrl(req, state) {
  const redirectUri = wechatRedirectUri(req);
  const params = new URLSearchParams({
    appid: WECHAT_APP_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'snsapi_login',
    state
  });
  return WECHAT_QR_BASE + '?' + params.toString() + '#wechat_redirect';
}
function oauthErrorPage(message, lang) {
  const en = lang === 'en';
  const fallback = en ? 'WeChat authorization was not completed. Please go back and try again.' : '微信授权未完成，请返回重试。';
  const safe = cleanText(message || fallback, 160);
  const esc = safe.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const title = en ? 'WeChat Sign-in' : '微信登录';
  const heading = en ? 'WeChat sign-in not completed' : '微信登录未完成';
  const back = en ? 'Back to Neon Minesweeper' : '返回霓虹雷区';
  return '<!doctype html><html lang="' + (en ? 'en' : 'zh-CN') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title>' +
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#050714;color:#eaf4ff;font-family:system-ui,"Microsoft YaHei",sans-serif;text-align:center;padding:24px}div{max-width:360px}p{color:#95a5cf;font-size:14px;line-height:1.7}</style>' +
    '</head><body><div><h2>' + heading + '</h2><p>' + esc + '</p><p><a style="color:#36e7ff" href="/">' + back + '</a></p></div></body></html>';
}
function callbackBridgePage(completeUrl, lang) {
  const en = lang === 'en';
  const urlJs = JSON.stringify(completeUrl);
  const escUrl = completeUrl.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const title = en ? 'WeChat Sign-in' : '微信登录';
  const okText = en ? 'WeChat authorization successful. Entering Neon Minesweeper…' : '微信授权成功，正在进入霓虹雷区…';
  const linkText = en ? 'If you are not redirected automatically, click here' : '若页面未自动跳转，请点击这里';
  return '<!doctype html><html lang="' + (en ? 'en' : 'zh-CN') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title>' +
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#050714;color:#eaf4ff;font-family:system-ui,"Microsoft YaHei",sans-serif;text-align:center;padding:24px}p{color:#95a5cf;font-size:14px}</style>' +
    '</head><body><div><p>' + okText + '</p><p><a style="color:#36e7ff" href="' + escUrl + '">' + linkText + '</a></p></div>' +
    '<script>(function(){try{(window.top||window).location.replace(' + urlJs + ');}catch(e){window.location.replace(' + urlJs + ');}})();</script>' +
    '</body></html>';
}
function topErrorBridgePage(errorUrl, lang) {
  const en = lang === 'en';
  const urlJs = JSON.stringify(errorUrl);
  const title = en ? 'WeChat Sign-in' : '微信登录';
  return '<!doctype html><html lang="' + (en ? 'en' : 'zh-CN') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title></head><body>' +
    '<script>(function(){try{(window.top||window).location.replace(' + urlJs + ');}catch(e){window.location.replace(' + urlJs + ');}})();</script>' +
    '</body></html>';
}
function demoAvatarSvg() {
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#1fd68a"/><stop offset="1" stop-color="#36e7ff"/></linearGradient></defs>' +
    '<rect width="128" height="128" rx="64" fill="#071126"/><circle cx="64" cy="64" r="54" fill="url(#g)" opacity=".22"/>' +
    '<g fill="#f4fbff"><ellipse cx="48" cy="57" rx="23" ry="19"/><ellipse cx="80" cy="57" rx="23" ry="19"/>' +
    '<path d="M32 74c2 13 14 21 28 21 8 0 15-3 20-8-2-10-9-16-18-18-4 2-9 3-14 3-5 0-11 1-16 2z"/></g>' +
    '<circle cx="40" cy="55" r="3.5" fill="#0a1c33"/><circle cx="56" cy="55" r="3.5" fill="#0a1c33"/><circle cx="74" cy="55" r="3.5" fill="#0a1c33"/><circle cx="90" cy="55" r="3.5" fill="#0a1c33"/></svg>';
}

/* ---------- 战绩数据 ---------- */
function sanitizeSkills(raw, mode, difficulty, size, totalMines) {
  if (mode !== 'skill') return null; // 普通模式强制清空 skills，不存储客户端伪造的技能统计
  if (raw == null) raw = {};
  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  let tier = raw.boomTier == null ? 'I' : String(raw.boomTier);
  if (!SKILL_TIERS.has(tier)) return undefined;
  const out = { boomTier: tier };
  for (const field of SKILL_COUNTER_FIELDS) {
    const value = raw[field] == null ? 0 : Number(raw[field]);
    if (!Number.isInteger(value) || value < 0 || value > MAX_SKILL_COUNTER) return undefined;
    out[field] = value;
  }
  // 单局内被爆破/横扫/无伤猜清除的雷数不可能超过该棋盘总雷数
  if (out.boomMines > totalMines || out.sweepMines > totalMines || out.guessMines > totalMines) return undefined;
  // 起死回生仅在技能模式 + 极端 XXL 可用
  if (size !== 'xxl' && out.reviveUsed > 0) return undefined;
  return JSON.stringify(out);
}
function sanitizeRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let id = cleanText(raw.id, 96);
  if (!/^[A-Za-z0-9_.:-]{6,96}$/.test(id)) id = 'srv-' + crypto.randomUUID();
  const mode = String(raw.mode || '');
  const difficulty = String(raw.difficulty || '');
  const size = String(raw.size || '');
  const result = String(raw.result || '');
  if (!isValidGameConfig(mode, difficulty, size) || !RESULTS.has(result)) return null;
  const elapsedSec = clampInt(raw.elapsedSec, 0, MAX_ELAPSED_SEC);
  if (elapsedSec == null) return null;
  const playedAt = Date.parse(raw.playedAt);
  if (!Number.isFinite(playedAt) || playedAt < MIN_PLAYED_AT_MS || playedAt > nowMs() + MAX_FUTURE_SKEW_MS) return null;
  const board = BOARD_CONFIGS[difficulty][size];
  const rows = clampInt(raw.rows, 1, 200);
  const cols = clampInt(raw.cols, 1, 200);
  const mines = clampInt(raw.mines, 0, 20000);
  // 棋盘尺寸/雷数必须与权威配置完全一致，不能接受任意自报数值
  if (rows !== board.rows || cols !== board.cols || mines !== board.mines) return null;
  const skillsJson = sanitizeSkills(raw.skills, mode, difficulty, size, board.mines);
  if (skillsJson === undefined) return null;
  return {
    id, mode, difficulty, size, result, elapsedSec, playedAt,
    rows, cols, mines, skillsJson
  };
}
function insertScore(userId, rec) {
  const result = db.prepare(`
    INSERT OR IGNORE INTO scores
      (user_id, client_id, mode, difficulty, size, result, elapsed_sec, played_at, rows, cols, mines, skills_json, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(userId, rec.id, rec.mode, rec.difficulty, rec.size, rec.result, rec.elapsedSec, rec.playedAt, rec.rows, rec.cols, rec.mines, rec.skillsJson, nowMs());
  return result.changes > 0;
}
function mergeBest(userId, mode, difficulty, size, bestSec) {
  const sec = clampInt(bestSec, 0, MAX_ELAPSED_SEC);
  if (sec == null) return false;
  if (!isValidGameConfig(mode, difficulty, size)) return false;
  db.prepare(`
    INSERT INTO bests (user_id, mode, difficulty, size, best_sec, updated_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id, mode, difficulty, size) DO UPDATE SET
      best_sec = excluded.best_sec,
      updated_at = excluded.updated_at
    WHERE excluded.best_sec < bests.best_sec
  `).run(userId, mode, difficulty, size, sec, nowMs());
  return true;
}
function refreshBestFromRecord(userId, rec) {
  if (rec.result !== 'won') return;
  mergeBest(userId, rec.mode, rec.difficulty, rec.size, rec.elapsedSec);
}
function mapScoreRow(row) {
  let skills = null;
  if (row.skills_json) { try { skills = JSON.parse(row.skills_json); } catch (err) { skills = null; } }
  return {
    id: row.client_id,
    mode: row.mode,
    difficulty: row.difficulty,
    size: row.size,
    result: row.result,
    elapsedSec: row.elapsed_sec,
    playedAt: new Date(row.played_at).toISOString(),
    rows: row.rows == null ? null : row.rows,
    cols: row.cols == null ? null : row.cols,
    mines: row.mines == null ? null : row.mines,
    skills
  };
}
function getSnapshot(user, options) {
  options = options || {};
  const limit = Math.min(Math.max(1, Number(options.limit) || 100), 500);
  if (!user) {
    return {
      ok: true,
      authenticated: false,
      user: null,
      bests: {},
      records: [],
      totals: { games: 0, wins: 0, losses: 0, bestCount: 0 },
      cloud: { wechatConfigured: WECHAT_CONFIGURED, demoLogin: ALLOW_DEMO_LOGIN, storage: 'sqlite' }
    };
  }
  const bests = {};
  for (const row of db.prepare('SELECT mode, difficulty, size, best_sec FROM bests WHERE user_id = ?').all(user.id)) {
    bests[bestKey(row.mode, row.difficulty, row.size)] = row.best_sec;
  }
  const records = db.prepare('SELECT * FROM scores WHERE user_id = ? ORDER BY played_at DESC, created_at DESC LIMIT ?').all(user.id, limit).map(mapScoreRow);
  const totalsRow = db.prepare(`
    SELECT COUNT(*) AS games,
           COALESCE(SUM(CASE WHEN result = 'won' THEN 1 ELSE 0 END), 0) AS wins,
           COALESCE(SUM(CASE WHEN result = 'lost' THEN 1 ELSE 0 END), 0) AS losses
    FROM scores WHERE user_id = ?
  `).get(user.id);
  return {
    ok: true,
    authenticated: true,
    user: publicUser(user),
    bests,
    records,
    totals: {
      games: Number(totalsRow.games || 0),
      wins: Number(totalsRow.wins || 0),
      losses: Number(totalsRow.losses || 0),
      bestCount: Object.keys(bests).length
    },
    cloud: { wechatConfigured: WECHAT_CONFIGURED, demoLogin: ALLOW_DEMO_LOGIN, storage: 'sqlite' }
  };
}

/* ---------- 路由处理 ---------- */
async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const pathname = url.pathname;

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { ok: true, storage: 'sqlite', wechatConfigured: WECHAT_CONFIGURED, demoLogin: ALLOW_DEMO_LOGIN });
  }

  if (pathname === '/api/state' && method === 'GET') {
    return sendJson(res, 200, getSnapshot(sessionUserFromRequest(req), { limit: 100 }));
  }

  if (pathname === '/api/auth/wechat/url' && method === 'GET') {
    if (!WECHAT_CONFIGURED) {
      return sendJson(res, 503, { ok: false, error: 'wechat_not_configured', message: pickLang(req, '服务端尚未配置 WECHAT_APP_ID / WECHAT_APP_SECRET', 'The server is missing WECHAT_APP_ID / WECHAT_APP_SECRET configuration') });
    }
    const state = randomToken(24);
    const now = nowMs();
    // 数据库只存 state 的 SHA-256，避免数据库泄漏后 state 可被直接使用
    db.prepare('INSERT INTO oauth_states (state, created_at, expires_at) VALUES (?,?,?)').run(sha256(state), now, now + STATE_TTL_MS);
    db.prepare('DELETE FROM oauth_states WHERE expires_at < ?').run(now);
    db.prepare('DELETE FROM login_tickets WHERE expires_at < ?').run(now);
    return sendJson(res, 200, { ok: true, url: buildWechatQrUrl(req, state), expiresIn: Math.floor(STATE_TTL_MS / 1000) });
  }

  if (pathname === '/api/auth/wechat/callback' && method === 'GET') {
    const state = url.searchParams.get('state') || '';
    const code = url.searchParams.get('code') || '';
    const origin = requestOrigin(req);
    const lang = requestLang(req);
    const isFrame = String(req.headers['sec-fetch-dest'] || '') === 'iframe';
    const fail = (status, message, reason) => {
      if (isFrame) return sendHtml(res, 200, topErrorBridgePage(origin + '/?wechat_login=error&reason=' + encodeURIComponent(reason), lang));
      return sendHtml(res, status, oauthErrorPage(message, lang));
    };
    if (!WECHAT_CONFIGURED) return fail(503, pickLang(req, '服务端未配置微信开放平台参数。', 'WeChat Open Platform parameters are not configured on the server.'), 'not_configured');
    if (!state || !code) return fail(400, pickLang(req, '授权参数不完整，请返回重新扫码。', 'Incomplete authorization parameters. Please go back and scan the QR code again.'), 'missing_params');
    // 原子消费：DELETE 带 expires_at 条件，只有一个并发请求能拿到 changes === 1
    const consumedState = db.prepare('DELETE FROM oauth_states WHERE state = ? AND expires_at >= ?').run(sha256(state), nowMs());
    if (consumedState.changes !== 1) {
      return fail(400, pickLang(req, '二维码已过期或已使用，请返回页面刷新二维码后重试。', 'This QR code has expired or has already been used. Go back and refresh the QR code to try again.'), 'state_expired');
    }
    let user;
    try {
      const profile = await exchangeWechatCode(code, lang);
      user = upsertWechatUser(profile);
    } catch (err) {
      console.error('[wechat callback failed]', err && err.message || err);
      return fail(502, pickLang(req, '微信授权校验失败，请稍后重试。', 'WeChat authorization verification failed. Please try again later.'), 'oauth_failed');
    }
    const ticket = randomToken(32);
    const now = nowMs();
    db.prepare('INSERT INTO login_tickets (ticket_hash, user_id, created_at, expires_at, used) VALUES (?,?,?,?,0)')
      .run(sha256(ticket), user.id, now, now + TICKET_TTL_MS);
    db.prepare('DELETE FROM login_tickets WHERE expires_at < ?').run(now);
    const completeUrl = origin + '/api/auth/wechat/complete?ticket=' + encodeURIComponent(ticket);
    if (isFrame) return sendHtml(res, 200, callbackBridgePage(completeUrl, lang));
    return redirect(res, completeUrl);
  }

  if (pathname === '/api/auth/wechat/complete' && method === 'GET') {
    const ticket = url.searchParams.get('ticket') || '';
    const origin = requestOrigin(req);
    if (!ticket) return redirect(res, origin + '/?wechat_login=error&reason=missing_ticket');
    const hash = sha256(ticket);
    const now = nowMs();
    // 原子消费一次性 ticket（带 used=0 与 expires_at 条件），阻止重放与并发双击
    const consumed = db.prepare('UPDATE login_tickets SET used = 1 WHERE ticket_hash = ? AND used = 0 AND expires_at >= ?').run(hash, now);
    if (consumed.changes !== 1) {
      return redirect(res, origin + '/?wechat_login=error&reason=ticket_expired');
    }
    const ticketRow = db.prepare('SELECT user_id FROM login_tickets WHERE ticket_hash = ?').get(hash);
    const user = ticketRow ? getUserById(ticketRow.user_id) : null;
    if (!user) return redirect(res, origin + '/?wechat_login=error&reason=user_missing');
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, user.id);
    const token = createSession(user.id);
    return redirect(res, origin + '/?wechat_login=success', { 'Set-Cookie': sessionCookie(token, Math.floor(SESSION_TTL_MS / 1000), cookieShouldBeSecure(req)) });
  }

  if (pathname === '/api/auth/demo' && method === 'POST') {
    if (!ALLOW_DEMO_LOGIN) return sendJson(res, 403, { ok: false, error: 'demo_disabled', message: pickLang(req, '演示登录未开启', 'Demo sign-in is disabled') });
    if (!sameOriginPost(req)) return sendJson(res, 403, { ok: false, error: 'bad_origin' });
    const user = upsertWechatUser({ openid: 'demo_local_user', unionid: 'demo_local_user', nickname: pickLang(req, '微信体验用户', 'WeChat Demo User'), avatarUrl: '/api/demo/avatar.svg?v=1' });
    const token = createSession(user.id);
    const snapshot = getSnapshot(getUserById(user.id), { limit: 100 });
    return sendJson(res, 200, snapshot, { 'Set-Cookie': sessionCookie(token, Math.floor(SESSION_TTL_MS / 1000), cookieShouldBeSecure(req)) });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    if (!sameOriginPost(req)) return sendJson(res, 403, { ok: false, error: 'bad_origin' });
    destroySession(req);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie(cookieShouldBeSecure(req)) });
  }

  if (pathname === '/api/scores' && method === 'GET') {
    const user = sessionUserFromRequest(req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    return sendJson(res, 200, getSnapshot(user, { limit: 200 }));
  }

  if (pathname === '/api/scores' && method === 'POST') {
    if (!sameOriginPost(req)) return sendJson(res, 403, { ok: false, error: 'bad_origin' });
    const user = sessionUserFromRequest(req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    const body = await readJsonBody(req);
    const rec = sanitizeRecord(body.record || body);
    if (!rec) return sendJson(res, 400, { ok: false, error: 'invalid_record' });
    let inserted = false;
    db.exec('BEGIN IMMEDIATE');
    try {
      inserted = insertScore(user.id, rec);
      if (inserted) refreshBestFromRecord(user.id, rec);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const snapshot = getSnapshot(user, { limit: 100 });
    return sendJson(res, 200, Object.assign({ ok: true, duplicate: !inserted, record: rec }, snapshot));
  }

  if (pathname === '/api/scores/sync' && method === 'POST') {
    if (!sameOriginPost(req)) return sendJson(res, 403, { ok: false, error: 'bad_origin' });
    const user = sessionUserFromRequest(req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    const body = await readJsonBody(req);
    const rawRecords = Array.isArray(body.records) ? body.records : [];
    if (rawRecords.length > MAX_RECORDS_PER_SYNC) return sendJson(res, 413, { ok: false, error: 'too_many_records', max: MAX_RECORDS_PER_SYNC });
    const records = rawRecords.map(sanitizeRecord).filter(Boolean);
    let insertedCount = 0;
    let bestMerged = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const rec of records) {
        if (insertScore(user.id, rec)) {
          insertedCount++;
          refreshBestFromRecord(user.id, rec);
        }
      }
      if (body.bests && typeof body.bests === 'object' && !Array.isArray(body.bests)) {
        const entries = Object.entries(body.bests).slice(0, 200);
        for (const [key, value] of entries) {
          const parsed = parseBestKey(key);
          if (!parsed) continue;
          if (mergeBest(user.id, parsed.mode, parsed.difficulty, parsed.size, value)) bestMerged++;
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const snapshot = getSnapshot(user, { limit: 200 });
    return sendJson(res, 200, Object.assign({ ok: true, accepted: records.length, skipped: rawRecords.length - records.length, inserted: insertedCount, bestMerged }, snapshot));
  }

  if (pathname === '/api/demo/avatar.svg' && method === 'GET') {
    const svg = demoAvatarSvg();
    res.writeHead(200, baseHeaders({
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
      'Content-Length': Buffer.byteLength(svg)
    }));
    return res.end(svg);
  }

  return sendJson(res, 404, { ok: false, error: 'not_found' });
}

function serveIndex(req, res) {
  try {
    const html = fs.readFileSync(INDEX_FILE);
    res.writeHead(200, baseHeaders({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': html.length,
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: https: http:; frame-src 'self' https://open.weixin.qq.com; connect-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    }));
    return res.end(html);
  } catch (err) {
    console.error('[serve index failed]', err);
    return sendText(res, 500, 'index.html could not be read beside server.js');
  }
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url || '/', requestOrigin(req)); }
  catch (err) { return sendText(res, 400, 'Bad Request'); }

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    const method = req.method || 'GET';
    if ((method === 'GET' || method === 'HEAD') && (url.pathname === '/' || url.pathname === '/index.html')) {
      if (method === 'HEAD') {
        res.writeHead(200, baseHeaders({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }));
        return res.end();
      }
      return serveIndex(req, res);
    }
    if (url.pathname === '/favicon.ico') {
      res.writeHead(204, baseHeaders({}));
      return res.end();
    }
    return sendText(res, 404, 'Not Found');
  } catch (err) {
    const status = err && err.status ? err.status : 500;
    if (status >= 500) console.error('[request failed]', req.method, req.url, err && err.stack || err);
    if (res.headersSent) { try { res.end(); } catch (e) {} return; }
    if (url.pathname.startsWith('/api/')) {
      return sendJson(res, status, { ok: false, error: err && err.message || 'internal_error' });
    }
    return sendText(res, status, status === 413 ? 'Payload Too Large' : 'Server Error');
  }
});

server.listen(PORT, HOST, () => {
  console.log('[neon-cloud] listening on http://' + HOST + ':' + PORT);
  console.log('[neon-cloud] origin=' + (PUBLIC_ORIGIN || 'auto') + ' storage=' + dbPath + ' wechat=' + (WECHAT_CONFIGURED ? 'configured' : 'not-configured') + ' demo=' + (ALLOW_DEMO_LOGIN ? 'on' : 'off'));
  if (ALLOW_DEMO_LOGIN) console.warn('[neon-cloud] 演示登录已开启（仅限本地体验；生产环境设置 NODE_ENV=production 会自动关闭）。');
});
server.on('error', (err) => {
  console.error('[neon-cloud] server error: ' + (err && err.message || err));
  process.exit(1);
});

function shutdown(signal) {
  console.log('[neon-cloud] shutting down (' + signal + ')');
  server.close(() => {
    try { db.close(); } catch (err) {}
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2500).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));