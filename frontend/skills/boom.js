// 技能：雷区爆破（I / II / III）—— 基础阶段为旧技能适配器，后续迁移 commit 会替换为独立技能模块。
function createBoomSkill() {
  return createLegacySkillAdapter({
    id: 'boom',
    meta: { labelZh: '雷区爆破', labelEn: 'Demolition', order: 10 },
    getState: () => S.boom,
    getViewState: () => ({
      armed: !!(S.boom && S.boom.armed),
      ready: !!(S.boom && S.mode === 'skill' && S.status === 'playing' && S.boom.chargeClicks >= boomThreshold()),
      tier: S.boom ? S.boom.tier : 1,
      visible: S.mode === 'skill'
    }),
    isTargeting: () => !!(S.boom && S.boom.armed),
    actions: {
      toggle: () => onBoomButton(),
      activate: () => onBoomButton(),
      upgrade: () => onBoomUpgrade(),
      target: (payload) => handleBoomTarget(payload.idx),
      cancel: () => {
        if(!S.boom.armed) return false;
        S.boom.armed = false;
        S.previewCenter = null;
        return true;
      }
    },
    hooks: {
      onSafeReveal: () => { advanceBoomCharge(); },
      onRoundEnd: () => { S.boom.armed = false; }
    },
    reset: () => {
      S.boom = { usedCount:0, chargeClicks:0, armed:false, tier:1, tierUses:0, threshold:5 };
    }
  });
}