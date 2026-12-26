// Sync frontend/afterglow.js into index.html.
// Usage: node scripts/sync-afterglow.mjs [--check]
import fs from 'node:fs';
import { INDEX_HTML_PATH, spliceAfterglowIntoHtml, computeAfterglowModuleInfo } from './afterglow-module.mjs';

const checkOnly = process.argv.includes('--check');
const before = fs.readFileSync(INDEX_HTML_PATH, 'utf8').replace(/\r\n/g, '\n');
const after = spliceAfterglowIntoHtml(before);
const info = computeAfterglowModuleInfo();
if (checkOnly) {
  if (before !== after) {
    console.error('[sync-afterglow] index.html inline module is out of sync; run node scripts/sync-afterglow.mjs');
    process.exit(1);
  }
  console.log(`[sync-afterglow] in-sync ${info.moduleLines} lines / ${info.moduleBytes}B -> inline ${info.inlineLines} lines / ${info.inlineBytes}B sha=${info.moduleSha256.slice(0, 12)}`);
} else if (before !== after) {
  fs.writeFileSync(INDEX_HTML_PATH, after);
  console.log(`[sync-afterglow] synced ${info.moduleLines} lines / ${info.moduleBytes}B -> inline ${info.inlineLines} lines / ${info.inlineBytes}B sha=${info.moduleSha256.slice(0, 12)}`);
} else {
  console.log(`[sync-afterglow] up-to-date ${info.moduleLines} lines / ${info.moduleBytes}B -> inline ${info.inlineLines} lines / ${info.inlineBytes}B sha=${info.moduleSha256.slice(0, 12)}`);
}