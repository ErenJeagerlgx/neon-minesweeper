// 技能：不死之身 —— 基础阶段为旧技能适配器，后续迁移 commit 会替换为独立技能模块。
function createImmortalSkill() {
  return createLegacySkillAdapter({
    id: 'immortal',
    meta: { labelZh: '不死之身', labelEn: 'Immortal Body', order: 40 },
    getState: () => S.immortal,
    getViewState: () => ({
      armed: !!(S.immortal && S.immortal.armed),
      ready: !!(S.immortal && S.mode === 'skill' && S.status === 'playing' && immortalReady()),
      usedCount: S.immortal ? S.immortal.usedCount : 0,
      maxUses: S.immortal ? S.immortal.maxUses : 1,
      visible: S.mode === 'skill'
    }),
    isTargeting: () => !!(S.immortal && S.immortal.armed),
    actions: {
      toggle: () => onImmortalButton(),
      activate: () => onImmortalButton(),
      target: (payload) => handleImmortalPick(payload.idx),
      cancel: () => {
        if(!S.immortal.armed) return false;
        S.immortal.armed = false;
        return true;
      }
    },
    hooks: {
      onSafeReveal: () => { advanceImmortalCharge(); },
      onFirstReveal: (payload) => {
        if(payload.isOpening && S.mode === 'skill' && S.immortal.usedCount === 0 && !S.immortal.rectBonus){
          const rect = detectClosedRectangleOpening();
          if(rect) grantImmortalByRect(rect);
        }
      },
      onRoundEnd: () => { S.immortal.armed = false; }
    },
    reset: () => {
      S.immortal = { usedCount:0, chargeClicks:0, freeUse:0, maxUses:1, rectBonus:false, armed:false };
    }
  });
}