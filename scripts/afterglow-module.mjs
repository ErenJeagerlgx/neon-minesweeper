// Inline assembly for the post-victory presentation module (frontend/afterglow.js -> index.html).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const AFTERGLOW_MODULE_PATH = path.join(REPO_ROOT, 'frontend/afterglow.js');
export const INDEX_HTML_PATH = path.join(REPO_ROOT, 'index.html');
export const AFTERGLOW_START = '/* <afterglow-module:start> */';
export const AFTERGLOW_END = '/* <afterglow-module:end> */';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildAfterglowInlineBlock() {
  const src = fs.readFileSync(AFTERGLOW_MODULE_PATH, 'utf8').replace(/\r\n/g, '\n');
  if (!/^export function createAfterglow\b/m.test(src)) throw new Error('frontend/afterglow.js 缺少 `export function createAfterglow`');
  let body = src.replace(/^export function createAfterglow/m, 'function createAfterglow');
  if (/^\s*(?:export|import)\b/m.test(body)) throw new Error('frontend/afterglow.js 去掉 export 后仍含 ESM 语句');
  body = body.replace(/\n+$/, '');
  return [
    AFTERGLOW_START,
    '/* AUTO-GENERATED from frontend/afterglow.js — edit the module source, then run node scripts/sync-afterglow.mjs */',
    body,
    'const Afterglow = createAfterglow({',
    "  getIdentity: () => (Cloud && Cloud.user && Cloud.user.id) ? ('user:' + Cloud.user.id) : 'guest',",
    '  getState: () => S,',
    '  freezeScene: () => { clearBoardAnimations(); FX.clear(); ImmortalAura.stop(); },',
    '  onFinished: () => { syncAll(); },',
    '  audio: AudioFX',
    '});',
    AFTERGLOW_END
  ].join('\n');
}

export function spliceAfterglowIntoHtml(html) {
  const block = buildAfterglowInlineBlock();
  const markerRe = new RegExp(escapeRe(AFTERGLOW_START) + '[\\s\\S]*?' + escapeRe(AFTERGLOW_END));
  if (markerRe.test(html)) return html.replace(markerRe, () => block);
  throw new Error('index.html 缺少 afterglow-module 标记');
}

export function computeAfterglowModuleInfo() {
  const src = fs.readFileSync(AFTERGLOW_MODULE_PATH, 'utf8').replace(/\r\n/g, '\n');
  const block = buildAfterglowInlineBlock();
  return {
    modulePath: AFTERGLOW_MODULE_PATH,
    moduleBytes: Buffer.byteLength(src, 'utf8'),
    moduleLines: src.split('\n').length,
    moduleSha256: crypto.createHash('sha256').update(src).digest('hex'),
    inlineBytes: Buffer.byteLength(block, 'utf8'),
    inlineLines: block.split('\n').length,
    inlineSha256: crypto.createHash('sha256').update(block).digest('hex')
  };
}

export function isAfterglowInSync() {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8').replace(/\r\n/g, '\n');
  try {
    return { inSync: spliceAfterglowIntoHtml(html) === html, html };
  } catch (err) {
    return { inSync: false, html, error: err.message };
  }
}