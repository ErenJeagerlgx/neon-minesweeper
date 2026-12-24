// 生成 Cloudflare Pages 静态部署目录 dist/
// 用法：node scripts/build-site.mjs
// 可选环境变量：
//   NEON_API_BASE  默认留空（同源 /api/*）；若前后端分域可设为 Worker URL
//   NEON_SITE_ORIGIN 仅用于写入 Connect-Src 白名单（如 https://neon.luangaoxiang.ccwu.cc）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spliceAudioFXIntoHtml, computeAudioFXModuleInfo } from './audiofx-module.mjs';
import { spliceSkillsIntoHtml, computeSkillsModuleInfo } from './skills-module.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
// 以 frontend/audiofx.js 为唯一事实来源装配 AudioFX 内联块（即使 index.html 暂未同步，dist 也始终使用最新模块源）。
html = spliceAudioFXIntoHtml(html);
const audioInfo = computeAudioFXModuleInfo();
html = spliceSkillsIntoHtml(html);
const skillsInfo = computeSkillsModuleInfo();
const apiBase = String(process.env.NEON_API_BASE || '').trim().replace(/\/+$/, '');
if (apiBase) {
  const meta = `<meta name="neon-api-base" content="${apiBase.replace(/"/g, '&quot;')}">`;
  if (html.includes('</title>')) html = html.replace('</title>', '</title>\n' + meta);
  else html = html.replace('<head>', '<head>\n' + meta);
}
if (!html.includes('/* <audiofx-module:start> */') || !html.includes('/* <audiofx-module:end> */')) throw new Error('[build-site] AudioFX 内联标记缺失');
if (!html.includes('/* <skills-module:start> */') || !html.includes('/* <skills-module:end> */')) throw new Error('[build-site] skills 内联标记缺失');
fs.writeFileSync(path.join(dist, 'index.html'), html, 'utf8');
const distHash = crypto.createHash('sha256').update(html, 'utf8').digest('hex');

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
console.log('[build-site] dist/index.html bytes=' + Buffer.byteLength(html) + ' apiBase=' + (apiBase || '(same-origin)') + ' audiofx=' + audioInfo.moduleLines + '行/' + audioInfo.moduleBytes + 'B skills=' + skillsInfo.moduleFiles + '文件/' + skillsInfo.moduleLines + '行/' + skillsInfo.moduleBytes + 'B sha256=' + distHash.slice(0, 12));