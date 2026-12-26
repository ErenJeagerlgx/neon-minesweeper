// 将 frontend/audiofx.js 同步为 index.html 内联块。
// 用法：node scripts/sync-audiofx.mjs [--check]
//   --check 只校验是否一致（不写文件）；不一致时退出码 1。
import fs from 'node:fs';
import { INDEX_HTML_PATH, spliceAudioFXIntoHtml, computeAudioFXModuleInfo } from './audiofx-module.mjs';

const checkOnly = process.argv.includes('--check');
const before = fs.readFileSync(INDEX_HTML_PATH, 'utf8').replace(/\r\n/g, '\n');
const after = spliceAudioFXIntoHtml(before);
const info = computeAudioFXModuleInfo();
if (checkOnly) {
  if (before !== after) {
    console.error('[sync-audiofx] index.html 内联 AudioFX 与 frontend/audiofx.js 不一致，请运行 npm run sync:audiofx');
    process.exit(1);
  }
  console.log(`[sync-audiofx] in-sync module=${info.moduleLines}行/${info.moduleBytes}B inline=${info.inlineLines}行/${info.inlineBytes}B sha256=${info.moduleSha256.slice(0, 12)}`);
} else {
  if (before !== after) {
    fs.writeFileSync(INDEX_HTML_PATH, after);
    console.log(`[sync-audiofx] index.html 已同步：module=${info.moduleLines}行/${info.moduleBytes}B -> inline=${info.inlineLines}行/${info.inlineBytes}B sha256=${info.moduleSha256.slice(0, 12)}`);
  } else {
    console.log(`[sync-audiofx] 已是最新：module=${info.moduleLines}行/${info.moduleBytes}B inline=${info.inlineLines}行/${info.inlineBytes}B sha256=${info.moduleSha256.slice(0, 12)}`);
  }
}