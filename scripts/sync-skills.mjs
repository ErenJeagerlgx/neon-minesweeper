// 将 frontend/skills/*.js 同步为 index.html 内联块。
// 用法：node scripts/sync-skills.mjs [--check]
import fs from 'node:fs';
import { INDEX_HTML_PATH, spliceSkillsIntoHtml, computeSkillsModuleInfo } from './skills-module.mjs';

const checkOnly = process.argv.includes('--check');
const before = fs.readFileSync(INDEX_HTML_PATH, 'utf8').replace(/\r\n/g, '\n');
const after = spliceSkillsIntoHtml(before);
const info = computeSkillsModuleInfo();
if (checkOnly) {
  if (before !== after) {
    console.error('[sync-skills] index.html 内联技能模块与 frontend/skills/*.js 不一致，请运行 npm run sync:skills');
    process.exit(1);
  }
  console.log(`[sync-skills] in-sync files=${info.moduleFiles} ${info.moduleLines}行/${info.moduleBytes}B inline=${info.inlineLines}行/${info.inlineBytes}B sha256=${info.moduleSha256.slice(0, 12)}`);
} else if (before !== after) {
  fs.writeFileSync(INDEX_HTML_PATH, after);
  console.log(`[sync-skills] index.html 已同步：files=${info.moduleFiles} ${info.moduleLines}行/${info.moduleBytes}B -> inline=${info.inlineLines}行/${info.inlineBytes}B sha256=${info.moduleSha256.slice(0, 12)}`);
} else {
  console.log(`[sync-skills] 已是最新：files=${info.moduleFiles} ${info.moduleLines}行/${info.moduleBytes}B inline=${info.inlineLines}行/${info.inlineBytes}B sha256=${info.moduleSha256.slice(0, 12)}`);
}