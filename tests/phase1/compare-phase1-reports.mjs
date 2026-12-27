// 对比迁移前后两份 run-phase1-tests.mjs 报告，输出机器可校验的对照结果。
// 用法：node tests/phase1/compare-phase1-reports.mjs <baseline.json> <after.json> [--out comparison.json]
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const outIdx = process.argv.indexOf('--out');
const outPath = outIdx >= 0 ? process.argv[outIdx + 1] : 'tests/phase1/evidence/comparison.json';
if (args.length < 2) { console.error('用法: node tests/phase1/compare-phase1-reports.mjs <baseline.json> <after.json> [--out file]'); process.exit(2); }
const base = JSON.parse(fs.readFileSync(args[0], 'utf8'));
const after = JSON.parse(fs.readFileSync(args[1], 'utf8'));
const checks = [];
function check(name, fn) {
  try { const detail = fn(); checks.push({ name, ok: true, detail: detail === undefined ? null : detail }); console.log('COMPARE PASS', name); }
  catch (err) { checks.push({ name, ok: false, error: err.message }); console.error('COMPARE FAIL', name, err.message.split('\n')[0]); }
}
function nearLayout(a, b, tol = 2) {
  assert.ok(a && b, 'missing layout object');
  for (const section of ['layout']) {
    for (const key of ['innerWidth', 'innerHeight', 'scrollWidth', 'topbar', 'boardScroll', 'boardWrap', 'difficultyGrid', 'sizeGrid', 'cells']) {
      const av = a[section] && a[section][key], bv = b[section] && b[section][key];
      if (typeof av === 'number' && typeof bv === 'number') assert.ok(Math.abs(av - bv) <= tol, `${key}: ${av} vs ${bv}`);
      else if (av && typeof av === 'object' && bv) {
        assert.ok(bv, key + ' missing in after');
        for (const f of ['x', 'y', 'w', 'h', 'right', 'bottom']) if (typeof av[f] === 'number') assert.ok(Math.abs(av[f] - bv[f]) <= tol, `${key}.${f}: ${av[f]} vs ${bv[f]}`);
      } else assert.deepEqual(bv, av, key);
    }
  }
}

check('两份报告均全部通过（baseline ok + after ok）', () => { assert.equal(base.ok, true); assert.equal(after.ok, true); assert.ok(base.tests.every((t) => t.ok)); assert.ok(after.tests.every((t) => t.ok)); return { basePass: base.tests.length, afterPass: after.tests.length }; });
check('启动初始状态 / NeonMines 接口键 / 无新增 window 全局一致；顶栏音效按钮按新需求改为「音效设置」', () => {
  for (const k of ['state', 'domCells', 'neonKeys', 'globalAudioFX', 'globalCreateAudioFX']) assert.deepEqual(after.init[k], base.init[k], k);
  assert.equal(after.init.soundLabel, '音效设置');
  assert.equal(after.init.soundAria, 'false');
  assert.equal(after.init.soundPanelHidden, true);
  assert.equal(after.init.sidebarSoundCard, false);
  assert.equal(base.init.globalAudioFX, 'undefined'); assert.equal(after.init.globalAudioFX, 'undefined');
  return { neonKeys: after.init.neonKeys.length, soundLabel: after.init.soundLabel, sidebarSoundCardRemoved: true };
});
check('24 组音效 WebAudio 遥测签名（节点/频率/滑音/增益/包络/延迟/噪声缓冲内容）逐事件完全一致', () => {
  assert.deepEqual(Object.keys(after.audioSignatures), Object.keys(base.audioSignatures));
  for (const k of Object.keys(base.audioSignatures)) assert.deepEqual(after.audioSignatures[k], base.audioSignatures[k], k);
  return { calls: Object.keys(base.audioSignatures).length, events: Object.values(base.audioSignatures).reduce((n, e) => n + e.length, 0) };
});
check('固定音量参数画像一致；新音效设置浮层静默展开、三路音量持久化且忽略旧 sound-v1=off 偏好', () => {
  assert.deepEqual(after.volumeProfile, base.volumeProfile);
  const ss = after.screenSettings;
  assert.ok(ss && ss.opened && ss.closed && ss.restored, '缺少 screenSettings 证据');
  assert.equal(ss.initial.label, '音效设置'); assert.equal(ss.initial.aria, 'false'); assert.equal(ss.initial.panelHidden, true); assert.equal(ss.initial.sidebarCard, false); assert.equal(ss.initial.panelInTopbar, true);
  assert.equal(ss.opened.hidden, false); assert.equal(ss.opened.aria, 'true'); assert.equal(ss.opened.contexts, 0); assert.equal(ss.opened.events, 0); assert.equal(ss.opened.title, '声音控制器');
  assert.equal(ss.closed.hidden, true); assert.equal(ss.closed.aria, 'false');
  assert.equal(ss.changed.musicPlaying, true); assert.equal(ss.changed.contexts, 1); assert.equal(ss.changed.ls.sfx, 60); assert.equal(ss.changed.ls.music, 35);
  assert.equal(ss.restored.soundOn, true); assert.deepEqual(ss.restored.values, ss.changed.values); assert.equal(ss.restored.contexts, 0);
  assert.equal(ss.en.label, 'Sound Settings'); assert.equal(ss.en.title, 'Sound Mixer');
  return { methods: Object.keys(base.volumeProfile).length, sliders: 3, persisted: ss.changed.ls };
});
check('核心玩法：建盘、首击、插旗/取消、踩雷失败、完整胜利的触发事件序列一致', () => {
  assert.deepEqual(after.gameplay.base, base.gameplay.base);
  for (const k of ['status', 'minesPlaced', 'revealed', 'mines', 'probeEvents']) assert.equal(after.gameplay.first[k], base.gameplay.first[k], 'first.' + k);
  assert.ok(base.gameplay.first.clockStart > 0 && after.gameplay.first.clockStart > 0, 'clockStart 应已启动定时器');
  assert.deepEqual(after.gameplay.flagOnEvents, base.gameplay.flagOnEvents);
  assert.deepEqual(after.gameplay.flagOffEvents, base.gameplay.flagOffEvents);
  assert.deepEqual(after.gameplay.loseEvents, base.gameplay.loseEvents);
  assert.deepEqual(after.gameplay.winEvents, base.gameplay.winEvents);
  assert.deepEqual(after.gameplay.wonStats, base.gameplay.wonStats);
  assert.equal(after.gameplay.winHistoryDelta, base.gameplay.winHistoryDelta);
  return { firstRevealed: after.gameplay.first.revealed, winEvents: after.gameplay.winEvents.length, loseEvents: after.gameplay.loseEvents.length };
});
check('技能系统：雷区爆破充能/瞄准/发动、不死之身瞄准的状态与事件序列一致', () => {
  assert.deepEqual(after.skills.setup, base.skills.setup);
  assert.deepEqual(after.skills.chargeEvents, base.skills.chargeEvents);
  assert.deepEqual(after.skills.armEvents, base.skills.armEvents);
  assert.deepEqual(after.skills.boomEvents, base.skills.boomEvents);
  assert.deepEqual(after.skills.immortalArmEvents, base.skills.immortalArmEvents);
  assert.deepEqual(after.skills.afterBoomStats, base.skills.afterBoomStats);
  return { events: [after.skills.chargeEvents.length, after.skills.armEvents.length, after.skills.boomEvents.length, after.skills.immortalArmEvents.length] };
});
// 技能层级视觉切入（skill-cutin.js）与网页载入动画（#neonIntro）为已批准的纯表现层增量，允许在基线之外新增这些 keyframes；其余基线动画资产仍须逐项一致。
const SKILL_CUTIN_KEYFRAMES = ['skillCutinAura', 'skillCutinBloom', 'skillCutinEmber', 'skillCutinGround', 'skillCutinIn', 'skillCutinOut', 'skillCutinSheen', 'skillCutinSpin'];
const LOADER_KEYFRAMES = ['niBarSheen', 'niCharBob', 'niCharIn', 'niCssFallback', 'niDotPulse', 'niExitFlash', 'niOrbDrift', 'niRadarSpin', 'niRise', 'niScanSweep', 'niStatusSwap'];
const APPROVED_EXTRA_KEYFRAMES = SKILL_CUTIN_KEYFRAMES.concat(LOADER_KEYFRAMES);
check('动画资产：基线 46 个 CSS keyframes、FX 接口键、sparkCard=17 与 boomAt=109 粒子数一致（另允许技能切入层与载入动画表现层 keyframes）', () => {
  const animAfter = { ...after.animation };
  const extra = (animAfter.keyframeNamesSorted || []).filter((n) => APPROVED_EXTRA_KEYFRAMES.includes(n));
  animAfter.keyframes = (animAfter.keyframes || 0) - extra.length;
  animAfter.keyframeNamesSorted = (animAfter.keyframeNamesSorted || []).filter((n) => !APPROVED_EXTRA_KEYFRAMES.includes(n));
  assert.deepEqual(animAfter, base.animation);
  return { keyframes: after.animation.keyframes, baselineKeyframes: animAfter.keyframes, cutinKeyframes: extra.length, sparkCard: after.animation.countSparkCard, boomAt: after.animation.countBoomAt };
});
check('iPad 横屏 1024×768 触控与布局：棋盘/设置/长按插旗一致（坐标容差 ≤2px）；音效设置浮层展开在视口内且可收起', () => {
  nearLayout(base.ipadLandscape, after.ipadLandscape, 2);
  const sp = after.ipadLandscape.settingsPanel;
  assert.ok(sp && sp.open && sp.closed, '缺少 iPad 横屏音效设置浮层证据');
  assert.equal(sp.open.hidden, false); assert.equal(sp.open.aria, 'true'); assert.equal(sp.open.label, '音效设置');
  assert.ok(sp.open.panel.w >= 280 && sp.open.panel.x >= 0 && sp.open.panel.right <= sp.open.vw + 1 && sp.open.panel.y >= 0 && sp.open.panel.bottom <= sp.open.vh + 1);
  assert.equal(sp.closed.hidden, true); assert.equal(sp.closed.aria, 'false');
  assert.equal(after.ipadLandscape.diffAfterTap, base.ipadLandscape.diffAfterTap);
  assert.deepEqual(after.ipadLandscape.longPress, base.ipadLandscape.longPress);
  assert.deepEqual(after.ipadLandscape.started, base.ipadLandscape.started);
  return { layout: after.ipadLandscape.layout, settingsPanel: sp.open.panel, longPress: after.ipadLandscape.longPress };
});
check('iPad 竖屏 768×1024 布局：无横向溢出、控件可见（坐标容差 ≤2px）；音效设置浮层展开在视口内且可收起', () => {
  nearLayout(base.ipadPortrait, after.ipadPortrait, 2);
  if (base.ipadPortrait.layout.soundVisible !== undefined) assert.equal(after.ipadPortrait.layout.soundVisible, base.ipadPortrait.layout.soundVisible);
  const sp = after.ipadPortrait.settingsPanel;
  assert.ok(sp && sp.open && sp.closed, '缺少 iPad 竖屏音效设置浮层证据');
  assert.equal(sp.open.hidden, false); assert.equal(sp.open.aria, 'true'); assert.equal(sp.open.label, '音效设置');
  assert.ok(sp.open.panel.w >= 280 && sp.open.panel.x >= 0 && sp.open.panel.right <= sp.open.vw + 1 && sp.open.panel.y >= 0 && sp.open.panel.bottom <= sp.open.vh + 1);
  assert.equal(sp.closed.hidden, true); assert.equal(sp.closed.aria, 'false');
  return { layout: after.ipadPortrait.layout, settingsPanel: sp.open.panel };
});

const perf = {
  initReadyMedianMs: { baseline: base.performance.initReadyMedianMs, after: after.performance.initReadyMedianMs, deltaMs: Math.round((after.performance.initReadyMedianMs - base.performance.initReadyMedianMs) * 100) / 100, limit: '上限 = baseline × 1.35 + 60ms' },
  buildEasyMedianMs: { baseline: base.performance.buildEasyMedianMs, after: after.performance.buildEasyMedianMs, deltaMs: Math.round((after.performance.buildEasyMedianMs - base.performance.buildEasyMedianMs) * 100) / 100, limit: '上限 = baseline × 1.5 + 3ms' },
  buildXxlMedianMs: { baseline: base.performance.buildXxlMedianMs, after: after.performance.buildXxlMedianMs, deltaMs: Math.round((after.performance.buildXxlMedianMs - base.performance.buildXxlMedianMs) * 100) / 100, limit: '上限 = baseline × 1.3 + 10ms' },
  audioBenchMedianMs: { baseline: base.performance.audioBenchMedianMs, after: after.performance.audioBenchMedianMs, deltaMs: Math.round((after.performance.audioBenchMedianMs - base.performance.audioBenchMedianMs) * 100) / 100, limit: '上限 = baseline × 1.4 + 3ms' }
};
check('性能无回退（启动就绪、开局建盘、音效调用微基准；含 5 次/3 次中位数）', () => {
  assert.ok(perf.initReadyMedianMs.after <= base.performance.initReadyMedianMs * 1.35 + 60, 'initReadyMedianMs 回退');
  assert.ok(perf.buildEasyMedianMs.after <= base.performance.buildEasyMedianMs * 1.5 + 3, 'buildEasyMedianMs 回退');
  assert.ok(perf.buildXxlMedianMs.after <= base.performance.buildXxlMedianMs * 1.3 + 10, 'buildXxlMedianMs 回退');
  assert.ok(perf.audioBenchMedianMs.after <= base.performance.audioBenchMedianMs * 1.4 + 3, 'audioBenchMedianMs 回退');
  return perf;
});
check('构建产物信息记录（仅比较代码增量，不要求哈希相同）', () => {
  assert.ok(after.distBytes > 0 && base.distBytes > 0);
  return { baselineBytes: base.distBytes, afterBytes: after.distBytes, deltaBytes: after.distBytes - base.distBytes, baselineSha256: base.distSha256, afterSha256: after.distSha256 };
});

const ok = checks.every((c) => c.ok);
const report = {
  ok,
  generatedAt: new Date().toISOString(),
  baseline: { label: base.label, commit: base.commit || null, distBytes: base.distBytes, distSha256: base.distSha256 },
  after: { label: after.label, commit: after.commit || null, distBytes: after.distBytes, distSha256: after.distSha256 },
  performance: perf,
  checks
};
const outAbs = path.resolve(process.cwd(), outPath);
fs.mkdirSync(path.dirname(outAbs), { recursive: true });
fs.writeFileSync(outAbs, JSON.stringify(report, null, 2));
console.log(`\nCOMPARISON ${ok ? 'ALL PASS' : 'FAILED'} (${checks.filter((c) => c.ok).length}/${checks.length}) -> ${outAbs}`);
if (!ok) process.exit(1);