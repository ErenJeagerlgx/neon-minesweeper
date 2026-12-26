// 技能注册中心启动：构造唯一实例，按注册顺序注册六个技能。
// 此块内联在 index.html 主 IIFE 内、init() 调用之前；不新增任何 window 全局变量。
const SkillRegistry = createSkillRegistry({
  name: 'neon-minesweeper-skills',
  version: '1.0.0'
});

const SkillCutin = createSkillCutinService();

const SkillContext = {
  get state(){ return S; },
  get dom(){ return el; },
  get audio(){ return AudioFX; },
  get fx(){ return FX; },
  get registry(){ return SkillRegistry; },
  get cutin(){ return SkillCutin; },
  bi: BI,
  t: T,
  addLog: addLog,
  showToast: showToast,
  syncAll: syncAll,
  afterBoardChange: afterBoardChange,
  revealFrom: revealFrom,
  rcLabel: rcLabel,
  pulseCell: pulseCell,
  flashScreen: flashScreen,
  restartClass: restartClass,
  updateSkillUI: updateSkillUI,
  breakSafeStreaks: breakSafeStreaks,
  analyzeGuess: analyzeGuess
};

SkillRegistry.register(createBoomSkill(SkillContext));
S.boom = SkillRegistry.getState('boom', SkillContext);
SkillRegistry.register(createSweepSkill(SkillContext));
S.sweep = SkillRegistry.getState('sweep', SkillContext);
SkillRegistry.register(createGuessSkill(SkillContext));
S.guess = SkillRegistry.getState('guess', SkillContext);
SkillRegistry.register(createImmortalSkill(SkillContext));
S.immortal = SkillRegistry.getState('immortal', SkillContext);
SkillRegistry.register(createReviveSkill(SkillContext));
// 已迁移技能：兼容旧读取路径 S.revive（与技能自有状态为同一对象，不保留第二份数据）。
S.revive = SkillRegistry.getState('revive', SkillContext);
SkillRegistry.register(createSkyEyeSkill(SkillContext));
S.skyeye = SkillRegistry.getState('skyeye', SkillContext);

// 技能角色切入层仅订阅生命周期事件清理自身动效，不读取/改动任何技能规则或状态。
SkillRegistry.subscribe('onRoundEnd', () => { SkillCutin.cancelAll(); });
SkillRegistry.subscribe('onMinesPlaced', () => { SkillCutin.cancelAll(); });
['revive', 'boom', 'sweep', 'guess', 'immortal', 'skyeye'].forEach((id) => { SkillCutin.preload(id); });