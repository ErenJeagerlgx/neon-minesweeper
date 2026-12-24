// 技能：无伤猜测 —— 基础阶段为旧技能适配器，后续迁移 commit 会替换为独立技能模块。
function createGuessSkill() {
  return createLegacySkillAdapter({
    id: 'guess',
    meta: { labelZh: '无伤猜测', labelEn: 'Safe Guess', order: 30 },
    getState: () => S.guess,
    getViewState: () => ({
      active: !!(S.guess && S.guess.active),
      ready: !!(S.guess && S.mode === 'skill' && S.status === 'playing' && S.guess.creditCount >= guessThreshold()),
      usedCount: S.guess ? S.guess.usedCount : 0,
      visible: S.mode === 'skill'
    }),
    isTargeting: () => !!(S.guess && S.guess.active),
    actions: {
      toggle: () => onGuessButton(),
      activate: () => onGuessButton(),
      target: (payload) => handleGuessPick(payload.idx),
      cancel: () => {
        if(!S.guess.active) return false;
        S.guess.active = false;
        return true;
      }
    },
    hooks: {
      onBoardChanged: () => { applyGuessResult(analyzeGuessCached()); },
      onRoundEnd: () => { S.guess.active = false; }
    },
    reset: () => {
      S.guess = { usedCount:0, creditCount:0, active:false, counted:new Set(), cacheKey:'', cachedResult:null };
    }
  });
}