// 生成 Cloudflare Pages 静态部署目录 dist/
// 用法：node scripts/build-site.mjs
// 可选环境变量：
//   NEON_API_BASE  默认留空（同源 /api/*）；若前后端分域可设为 Worker URL
//   NEON_SITE_ORIGIN 仅用于写入 Connect-Src 白名单（如 https://neon.luangaoxiang.ccwu.cc）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const apiBase = String(process.env.NEON_API_BASE || '').trim().replace(/\/+$/, '');
if (apiBase) {
  const meta = `<meta name="neon-api-base" content="${apiBase.replace(/"/g, '&quot;')}">`;
  if (html.includes('</title>')) html = html.replace('</title>', '</title>\n' + meta);
  else html = html.replace('<head>', '<head>\n' + meta);
}
fs.writeFileSync(path.join(dist, 'index.html'), html, 'utf8');

const connectExtra = apiBase ? ' ' + apiBase : '';
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: https:",
  "frame-src https://challenges.cloudflare.com",
  `connect-src 'self' https://challenges.cloudflare.com https://cloudflareinsights.com${connectExtra}`,
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

const headers = `/*
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  X-Frame-Options: DENY
  Content-Security-Policy: ${csp}

/index.html
  Cache-Control: no-cache

/
  Cache-Control: no-cache
`;
fs.writeFileSync(path.join(dist, '_headers'), headers, 'utf8');
console.log('[build-site] dist/index.html bytes=' + Buffer.byteLength(html) + ' apiBase=' + (apiBase || '(same-origin)'));