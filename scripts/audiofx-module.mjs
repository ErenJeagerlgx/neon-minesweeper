// AudioFX 模块源 -> index.html 内联块 的唯一装配逻辑（供 sync / build / check 共用）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const AUDIOFX_MODULE_PATH = path.join(REPO_ROOT, 'frontend/audiofx.js');
export const INDEX_HTML_PATH = path.join(REPO_ROOT, 'index.html');
export const AUDIOFX_START = '/* <audiofx-module:start> */';
export const AUDIOFX_END = '/* <audiofx-module:end> */';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 读取 frontend/audiofx.js，生成可直接嵌入主 IIFE 的内联块（去掉 ESM export，保留其他字节不变）。 */
export function buildAudioFXInlineBlock() {
  const src = fs.readFileSync(AUDIOFX_MODULE_PATH, 'utf8').replace(/\r\n/g, '\n');
  const idx = src.indexOf('export function createAudioFX');
  if (idx < 0) throw new Error('frontend/audiofx.js 缺少 `export function createAudioFX`');
  let body = src.slice(idx).replace(/^export function createAudioFX/, 'function createAudioFX');
  if (/^\s*(?:export|import)\b/m.test(body)) throw new Error('frontend/audiofx.js 去掉 export 后仍含 ESM import/export 语句，无法安全内联');
  body = body.replace(/\n+$/, '');
  return [
    AUDIOFX_START,
    '/* AUTO-GENERATED from frontend/audiofx.js by scripts/sync-audiofx.mjs — 请修改模块源后运行 npm run sync:audiofx，勿直接改此段。 */',
    body,
    'const AudioFX = createAudioFX({ isEnabled: () => S.soundOn });',
    AUDIOFX_END
  ].join('\n');
}

/** 将 index.html 中标记区间替换为最新内联块；若尚未有标记，则从 3.3.0 旧内联区段完成一次性迁移。 */
export function spliceAudioFXIntoHtml(html) {
  const block = buildAudioFXInlineBlock();
  const markerRe = new RegExp(escapeRe(AUDIOFX_START) + '[\\s\\S]*?' + escapeRe(AUDIOFX_END));
  if (markerRe.test(html)) return html.replace(markerRe, () => block);
  const legacyRe = /\/\* =+\r?\n\s*音效（WebAudio 合成，无外部资源）[\s\S]*?\r?\n\};\r?\n\r?\n\/\* =+\r?\n\s*DOM 引用 & 初始化/;
  if (!legacyRe.test(html)) throw new Error('index.html 中既无 audiofx-module 标记，也未找到 3.3.0 旧内联 AudioFX 区段');
  return html.replace(legacyRe, () => block + '\n\n/* ============================================================\n   DOM 引用 & 初始化');
}

export function computeAudioFXModuleInfo() {
  const src = fs.readFileSync(AUDIOFX_MODULE_PATH, 'utf8').replace(/\r\n/g, '\n');
  const block = buildAudioFXInlineBlock();
  return {
    modulePath: AUDIOFX_MODULE_PATH,
    moduleBytes: Buffer.byteLength(src, 'utf8'),
    moduleLines: src.split('\n').length,
    moduleSha256: crypto.createHash('sha256').update(src).digest('hex'),
    inlineBytes: Buffer.byteLength(block, 'utf8'),
    inlineLines: block.split('\n').length,
    inlineSha256: crypto.createHash('sha256').update(block).digest('hex')
  };
}

export function isAudioFXInSync() {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8').replace(/\r\n/g, '\n');
  return { inSync: spliceAudioFXIntoHtml(html) === html, html };
}