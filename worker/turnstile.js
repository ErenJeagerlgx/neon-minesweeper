// Cloudflare Turnstile 服务端校验（fail-closed）与令牌一次性消费
import { AppError } from './util.js';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function assertTurnstileUnused(env, tokenHash, now = Date.now()) {
  const row = await env.DB.prepare('SELECT used_at FROM turnstile_tokens WHERE token_hash = ?').bind(tokenHash).first();
  if (row) throw new AppError(403, 'turnstile_failed');
}

export async function consumeTurnstileToken(env, tokenHash, ipHash, now = Date.now()) {
  const res = await env.DB.prepare(
    'INSERT OR IGNORE INTO turnstile_tokens(token_hash, used_at, expires_at, ip_hash) VALUES (?,?,?,?)'
  ).bind(tokenHash, now, now + 10 * 60 * 1000, ipHash || '').run();
  if (!res.meta || res.meta.changes !== 1) {
    throw new AppError(403, 'turnstile_failed');
  }
  if (Math.random() < 0.02) {
    await env.DB.prepare('DELETE FROM turnstile_tokens WHERE expires_at < ?').bind(now).run();
  }
}

export async function verifyTurnstile(env, token, remoteIp) {
  if (!env.TURNSTILE_SECRET) {
    // 未配置密钥时默认拒绝注册，不能回退到“无验证可通过”
    throw new AppError(503, 'turnstile_unavailable');
  }
  if (typeof token !== 'string' || token.length < 8 || token.length > 4096) {
    throw new AppError(403, 'turnstile_failed');
  }
  const isProduction = String(env.ENVIRONMENT || '').toLowerCase() === 'production';
  const verifyUrl = (!isProduction && env.TURNSTILE_VERIFY_URL) ? env.TURNSTILE_VERIFY_URL : SITEVERIFY_URL;

  const form = new URLSearchParams();
  form.set('secret', env.TURNSTILE_SECRET);
  form.set('response', token);
  if (remoteIp) form.set('remoteip', remoteIp);

  const controller = new AbortController();
  const timer = setTimeout(() => { try { controller.abort(); } catch (err) { /* ignore */ } }, 6000);
  let response;
  try {
    response = await fetch(verifyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
      body: form.toString(),
      signal: controller.signal
    });
  } catch (err) {
    throw new AppError(503, 'turnstile_unavailable');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    throw new AppError(503, 'turnstile_unavailable');
  }
  let data;
  try {
    data = await response.json();
  } catch (err) {
    throw new AppError(503, 'turnstile_unavailable');
  }
  if (!data || data.success !== true) {
    throw new AppError(403, 'turnstile_failed');
  }
  const allowedHosts = String(env.TURNSTILE_ALLOWED_HOSTNAMES || '')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allowedHosts.length && !allowedHosts.includes(String(data.hostname || '').toLowerCase())) {
    throw new AppError(403, 'turnstile_failed');
  }
  const expectedAction = String(env.TURNSTILE_EXPECTED_ACTION || '').trim();
  if (expectedAction && String(data.action || '') !== expectedAction) {
    throw new AppError(403, 'turnstile_failed');
  }
  return data;
}