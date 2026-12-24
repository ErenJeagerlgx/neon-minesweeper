// 技能：横扫千军（I / II）—— 基础阶段为旧技能适配器，后续迁移 commit 会替换为独立技能模块。
function createSweepSkill() {
  return createLegacySkillAdapter({
    id: 'sweep',
    meta: { labelZh: '横扫千军', labelEn: 'Sweep Strike', order: 20 },
    getState: () => S.sweep,
    getViewState: () => ({
      armed: !!(S.sweep && S.sweep.armed),
      level: S.sweep ? S.sweep.level : 0,
      charges: S.sweep ? S.sweep.charges : 0,
      ready: !!(S.sweep && S.mode === 'skill' && S.status === 'playing' && S.sweep.level > 0 && S.sweep.charges > 0),
      visible: S.mode === 'skill'
    }),
    isTargeting: () => !!(S.sweep && S.sweep.armed),
    actions: {
      toggle: () => onSweepButton(),
      activate: () => onSweepButton(),
      target: (payload) => handleSweepTarget(payload.idx),
      cancel: () => {
        if(!S.sweep.armed) return false;
        S.sweep.armed = false;
        S.sweep.hoverIdx = null;
        return true;
      }
    },
    hooks: {
      onRoundEnd: () => { S.sweep.armed = false; S.sweep.hoverIdx = null; }
    },
    reset: () => {
      S.sweep = { level:0, charges:0, armed:false, unlockedI:false, unlockedII:false, usedI:false, usedII:false, hoverIdx:null, previewEls:[] };
    }
  });
}