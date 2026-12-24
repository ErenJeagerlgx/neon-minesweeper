// 生成 Cloudflare Pages 静态部署目录 dist/
// 用法：node scripts/build-site.mjs
//   node scripts/build-site.mjs --no-cloud [--out dist-cn]  生成国内直连静态版（云端账号/同步禁用）
// 可选环境变量：
//   NEON_API_BASE  默认留空（同源 /api/*）；若前后端分域可设为 Worker URL
//   NEON_SITE_ORIGIN 仅用于写入 Connect-Src 白名单（如 https://neon.luangaoxiang.ccwu.cc）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spliceAudioFXIntoHtml, computeAudioFXModuleInfo } from './audiofx-module.mjs';
import { spliceSkillsIntoHtml, computeSkillsModuleInfo } from './skills-module.mjs';
import { spliceAfterglowIntoHtml, computeAfterglowModuleInfo } from './afterglow-module.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const noCloud = args.includes('--no-cloud');
const outIndex = args.indexOf('--out');
const outArg = outIndex >= 0 ? String(args[outIndex + 1] || '').trim() : '';
const outRel = outArg || (noCloud ? 'dist-cn' : 'dist');
const dist = path.resolve(root, outRel);
if (!dist.startsWith(root + path.sep)) throw new Error('[build-site] --out 必须位于仓库目录内');
fs.mkdirSync(dist, { recursive: true });

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
// 以 frontend/audiofx.js 为唯一事实来源装配 AudioFX 内联块（即使 index.html 暂未同步，dist 也始终使用最新模块源）。
html = spliceAudioFXIntoHtml(html);
const audioInfo = computeAudioFXModuleInfo();
html = spliceSkillsIntoHtml(html);
const skillsInfo = computeSkillsModuleInfo();
html = spliceAfterglowIntoHtml(html);
const afterglowInfo = computeAfterglowModuleInfo();
const apiBase = String(process.env.NEON_API_BASE || '').trim().replace(/\/+$/, '');
if (apiBase && !noCloud) {
  const meta = `<meta name="neon-api-base" content="${apiBase.replace(/"/g, '&quot;')}">`;
  if (html.includes('</title>')) html = html.replace('</title>', '</title>\n' + meta);
  else html = html.replace('<head>', '<head>\n' + meta);
}
if (noCloud) html = applyCnDirectProfile(html);
if (!html.includes('/* <audiofx-module:start> */') || !html.includes('/* <audiofx-module:end> */')) throw new Error('[build-site] AudioFX 内联标记缺失');
if (!html.includes('/* <skills-module:start> */') || !html.includes('/* <skills-module:end> */')) throw new Error('[build-site] skills 内联标记缺失');
if (!html.includes('/* <afterglow-module:start> */') || !html.includes('/* <afterglow-module:end> */')) throw new Error('[build-site] afterglow 内联标记缺失');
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
console.log('[build-site] ' + outRel + '/index.html bytes=' + Buffer.byteLength(html) + ' profile=' + (noCloud ? 'cn-direct' : 'cloud') + ' apiBase=' + (noCloud ? '(disabled)' : (apiBase || '(same-origin)')) + ' audiofx=' + audioInfo.moduleLines + '行/' + audioInfo.moduleBytes + 'B skills=' + skillsInfo.moduleFiles + '文件/' + skillsInfo.moduleLines + '行/' + skillsInfo.moduleBytes + 'B afterglow=' + afterglowInfo.moduleLines + '行/' + afterglowInfo.moduleBytes + 'B sha256=' + distHash.slice(0, 12));

function applyCnDirectProfile(source) {
  let out = source;
  const meta = '<meta name="neon-cloud-disabled" content="1">';
  if (!out.includes(meta)) {
    if (out.includes('</title>')) out = out.replace('</title>', '</title>\n' + meta);
    else out = out.replace('<head>', '<head>\n' + meta);
  }
  if (!out.includes(meta)) throw new Error('[build-site] cn-direct: 无法注入云端禁用标记');
  const style = '<style id="neon-cn-direct-style">.account-btn,#recordsSyncBtn{display:none !important}</style>';
  if (!out.includes('</head>')) throw new Error('[build-site] cn-direct: 缺少 </head>');
  out = out.replace('</head>', style + '\n</head>');

  const footOld = 'NEON MINESWEEPER · 未登录时战绩保存在本机 · 登录账号后自动同步云端';
  const footNew = 'NEON MINESWEEPER · 国内直连版 · 战绩保存在本机';
  const footHtmlOld = '<footer class="site-foot">' + footOld + '</footer>';
  if (!out.includes(footHtmlOld)) throw new Error('[build-site] cn-direct: 未找到页脚文案');
  out = out.replace(footHtmlOld, '<footer class="site-foot">' + footNew + '</footer>');

  const staticEnOld = "  '" + footOld + "':'NEON MINESWEEPER · Records stay on this device when signed out · Sign in to sync to the cloud',";
  if (!out.includes(staticEnOld)) throw new Error('[build-site] cn-direct: 未找到页脚英文词典');
  out = out.replace(staticEnOld, staticEnOld + "\n  '" + footNew + "':'NEON MINESWEEPER · China Direct Edition · Records stay on this device',");
  return out;
}