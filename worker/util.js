// 通用工具：错误类型、编码、时间、哈希、Cookie 解析
export class AppError extends Error {
  constructor(status, code, message, extra) {
    super(message || code);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.extra = extra || null;
  }
}

export function nowMs() { return Date.now(); }

const encoder = new TextEncoder();

export function bytesToBase64(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

export function base64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken(bytes = 32) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return bytesToBase64Url(arr);
}

export function randomHex(bytes = 16) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, '0');
  return out;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(text == null ? '' : text)));
  const arr = new Uint8Array(digest);
  let out = '';
  for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, '0');
  return out;
}

export async function sha256Base64(text) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(text == null ? '' : text)));
  return bytesToBase64(new Uint8Array(digest));
}

export function constantTimeEqual(a, b) {
  const left = String(a == null ? '' : a);
  const right = String(b == null ? '' : b);
  const len = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < len; i++) {
    diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function clampInt(value, min, max) {
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const i = Math.trunc(n);
  if (i < min || i > max) return null;
  return i;
}

export function cleanText(value, maxLen) {
  const text = Array.from(String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, maxLen).join('');
  return text;
}

export function normalizeUsername(raw) {
  return String(raw == null ? '' : raw).normalize('NFKC').trim().toLowerCase();
}

export function isValidUsername(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  return /^[A-Za-z0-9_]{3,24}$/.test(s);
}

export function isValidPassword(raw) {
  if (typeof raw !== 'string') return false;
  if (raw.length < 8 || raw.length > 128) return false;
  if (new TextEncoder().encode(raw).length > 256) return false;
  return !/[\u0000-\u001f\u007f]/.test(raw);
}

export function hourKey(ms = Date.now()) {
  const d = new Date(ms);
  return d.toISOString().slice(0, 13); // YYYY-MM-DDTHH (UTC)
}

export function parseCookies(request) {
  const out = {};
  const raw = request && request.headers ? (request.headers.get('cookie') || '') : '';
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

export function getClientIp(request) {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf && cf.trim()) return cf.trim().slice(0, 64);
  const xff = request.headers.get('x-forwarded-for');
  if (xff && xff.trim()) return xff.split(',')[0].trim().slice(0, 64);
  return '127.0.0.1';
}

export async function hashIp(env, ip) {
  const salt = (env && (env.IP_HASH_SALT || env.ADMIN_TOKEN || env.TURNSTILE_SECRET)) || 'neon-minesweeper-local-ip-salt';
  return sha256Hex(salt + '|ip|' + String(ip || ''));
}

export async function hashUserAgent(request) {
  const ua = (request.headers.get('user-agent') || '').slice(0, 512);
  return sha256Hex('ua|' + ua);
}

export function sameSiteAllowed(env) {
  const raw = String((env && env.COOKIE_SAME_SITE) || 'Lax').trim();
  if (raw === 'Strict' || raw === 'Lax' || raw === 'None') return raw;
  return 'Lax';
}

export function isHttpsRequest(request) {
  try {
    const u = new URL(request.url);
    if (u.protocol === 'https:') return true;
  } catch (err) { /* ignore */ }
  const proto = String(request.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

export function cookieShouldBeSecure(request, env) {
  if (String((env && env.COOKIE_SECURE) || '') === '1') return true;
  return isHttpsRequest(request);
}

export function buildSessionCookie(request, env, token, maxAgeSec) {
  const parts = [
    `neon_sid=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSiteAllowed(env)}`,
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`
  ];
  if (cookieShouldBeSecure(request, env)) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie(request, env) {
  const parts = ['neon_sid=', 'Path=/', 'HttpOnly', `SameSite=${sameSiteAllowed(env)}`, 'Max-Age=0'];
  if (cookieShouldBeSecure(request, env)) parts.push('Secure');
  return parts.join('; ');
}

export function jsonResponse(status = 200, data = null, extraHeaders = {}) {
  const headers = new Headers(extraHeaders || {});
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorResponse(status, code, message, extraHeaders = {}, extra) {
  const body = { ok: false, error: code };
  if (message) body.message = message;
  if (extra && typeof extra === 'object') Object.assign(body, extra);
  return jsonResponse(status, body, extraHeaders);
}

export function allowedOrigins(env) {
  const out = new Set();
  for (const raw of [env && env.APP_ORIGIN, env && env.ALLOWED_ORIGINS]) {
    if (!raw) continue;
    for (const item of String(raw).split(',')) {
      const s = item.trim();
      if (!s) continue;
      try { out.add(new URL(s).origin); } catch (err) { /* ignore invalid */ }
    }
  }
  return Array.from(out);
}