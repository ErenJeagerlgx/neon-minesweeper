// 技能：起死回生（极端 XXL 被动）—— 基础阶段为旧技能适配器，后续迁移 commit 会替换为独立技能模块。
function createReviveSkill() {
  return createLegacySkillAdapter({
    id: 'revive',
    meta: { labelZh: '起死回生', labelEn: 'Revive', order: 50 },
    getState: () => S.revive,
    getViewState: () => ({
      active: !!(S.revive && S.revive.active),
      eligible: reviveSkillEligible(),
      charges: S.revive ? S.revive.charges : 0,
      visible: reviveSkillEligible()
    }),
    isTargeting: () => false,
    actions: {},
    hooks: {
      onFlag: (payload) => {
        if(payload.flagged) registerCorrectFlag(payload.idx);
      },
      onMineHit: (payload) => tryPassiveRevive(payload.idx)
    },
    reset: () => {
      S.revive = { charges:0, flagProgress:0, correctFlags:0, credited:new Set(), active:false, timerId:0 };
    }
  });
}