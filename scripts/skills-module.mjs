// 技能模块源（frontend/skills/*.js）-> index.html 内联块 的唯一装配逻辑（供 sync / build / check 共用）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const INDEX_HTML_PATH = path.join(REPO_ROOT, 'index.html');
export const SKILLS_START = '/* <skills-module:start> */';
export const SKILLS_END = '/* <skills-module:end> */';

export const SKILL_MODULE_FILES = [
  'frontend/skills/contracts.js',
  'frontend/skills/skill-cutin-assets.js',
  'frontend/skills/skill-cutin.js',
  'frontend/skills/boom.js',
  'frontend/skills/sweep.js',
  'frontend/skills/guess.js',
  'frontend/skills/immortal.js',
  'frontend/skills/revive.js',
  'frontend/skills/skyeye.js',
  'frontend/skills/bootstrap.js'
];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function readModule(file) {
  const full = path.join(REPO_ROOT, file);
  const raw = fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n');
  let body = raw.replace(/^export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, '');
  if (/^\s*(?:export|import)\b/m.test(body)) {
    throw new Error(file + ' 去掉 export 后仍含 ESM import/export 语句，无法安全内联');
  }
  if (/<\/script/i.test(body)) throw new Error(file + ' 含 </script> 字面量，无法安全内联');
  return body.replace(/\n+$/, '');
}

/** 生成内联块（去掉 ESM export，保留源码其余内容；顺序即注册顺序：boom→sweep→guess→immortal→revive→skyeye）。 */
export function buildSkillsInlineBlock() {
  const parts = [
    SKILLS_START,
    '/* AUTO-GENERATED from frontend/skills/*.js by scripts/sync-skills.mjs — 请修改模块源后运行 npm run sync:skills，勿直接改此段。 */'
  ];
  for (const file of SKILL_MODULE_FILES) {
    parts.push('/* ---- ' + file + ' ---- */');
    parts.push(readModule(file));
  }
  parts.push(SKILLS_END);
  return parts.join('\n');
}

/** 将内联块插入 init() 前（首次）或替换已有标记区间。 */
export function spliceSkillsIntoHtml(html) {
  const block = buildSkillsInlineBlock();
  const markerRe = new RegExp(escapeRe(SKILLS_START) + '[\\s\\S]*?' + escapeRe(SKILLS_END));
  if (markerRe.test(html)) return html.replace(markerRe, () => block);
  const callRe = /\ninit\(\);\n/;
  if (!callRe.test(html)) throw new Error('index.html 中既无 skills-module 标记，也未找到启动调用 init();');
  return html.replace(callRe, () => '\n' + block + '\n\ninit();\n');
}

export function computeSkillsModuleInfo() {
  const block = buildSkillsInlineBlock();
  const sources = SKILL_MODULE_FILES.map((file) => {
    const src = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8').replace(/\r\n/g, '\n');
    return { file, bytes: Buffer.byteLength(src, 'utf8'), lines: src.split('\n').length, sha256: crypto.createHash('sha256').update(src).digest('hex') };
  });
  return {
    moduleFiles: SKILL_MODULE_FILES.length,
    moduleBytes: sources.reduce((n, s) => n + s.bytes, 0),
    moduleLines: sources.reduce((n, s) => n + s.lines, 0),
    moduleSha256: crypto.createHash('sha256').update(sources.map((s) => s.sha256).join('')).digest('hex'),
    inlineBytes: Buffer.byteLength(block, 'utf8'),
    inlineLines: block.split('\n').length,
    inlineSha256: crypto.createHash('sha256').update(block).digest('hex'),
    sources
  };
}

export function isSkillsInSync() {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8').replace(/\r\n/g, '\n');
  return { inSync: spliceSkillsIntoHtml(html) === html, html };
}