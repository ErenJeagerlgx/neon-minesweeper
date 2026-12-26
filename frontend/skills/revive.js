// 技能：起死回生（困难 / 地狱 + 极限 XL / 极端 XXL 专属被动）
// 独立技能模块：自有状态、规则判定、标旗充能、被动触发、4.5 秒复活与清理全部在本文件内完成。
// 与核心的交互仅通过注册中心动作/事件与上下文对象（ctx）完成。
const REVIVE_DURATION_MS = 4500;
function createReviveSkill(ctx) {
  const state = { charges:0, flagProgress:0, correctFlags:0, credited:new Set(), active:false, timerId:0 };

  function eligible() {
    return ctx.state.mode === 'skill' && SKILL_DIFFS.has(ctx.state.difficulty) && (ctx.state.size === 'xl' || ctx.state.size === 'xxl');
  }

  function creditCorrectFlag(idx) {
    if(!eligible() || !ctx.state.minesPlaced) return false;
    const c = ctx.state.cells[idx];
    // 一个雷位整局最多计入一次：取消插旗不会清除已计入标记，再次插旗不重复加进度/充能
    if(!c || !c.mine || !c.flagged || c.reviveCounted || state.credited.has(idx)) return false;
    c.reviveCounted = true;
    state.credited.add(idx);
    state.correctFlags += 1;
    state.flagProgress += 1;
    while(state.flagProgress >= REVIVE_FLAG_NEED){
      state.flagProgress -= REVIVE_FLAG_NEED;
      state.charges += 1;
    }
    // 不显示进度、充能值，也不在充能时给出声光/文字提示，避免被用来反推插旗对错
    return true;
  }

  function completeRevive() {
    if(!state.active) return;
    state.active = false;
    if(state.timerId){ clearTimeout(state.timerId); state.timerId = 0; }
    if(ctx.dom.reviveFx) ctx.dom.reviveFx.classList.remove('run');
    if(ctx.dom.board) ctx.dom.board.classList.remove('revive-shake');
    ctx.addLog(ctx.bi('「起死回生」完成复活，恢复正常扫雷', '“Revive” completed — sweeping resumes'), 'skill');
    ctx.showToast(ctx.bi('起死回生完成！继续扫雷', 'Revive complete! Keep sweeping.'), 'revive', 3400);
    ctx.syncAll();
  }

  function triggerPassiveRevive(idx) {
    if(!eligible() || ctx.state.status !== 'playing' || state.active) return false;
    if(state.charges <= 0) return false;
    state.charges -= 1;
    state.active = true;
    ctx.state.stats.reviveUsed += 1;
    ctx.state.stats.reviveSaves += 1;
    ctx.addLog(ctx.bi('「起死回生」被动触发：' + ctx.rcLabel(idx) + ' 是雷 · 全屏红闪 4.5 秒后复活', '“Revive” passive trigger: ' + ctx.rcLabel(idx) + ' is a mine · full-screen red flash for 4.5s before revival'), 'skill');
    const node = ctx.state.els[idx];
    const p = node ? ctx.fx.nodeCenter(node) : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    if(ctx.dom.reviveFx){
      ctx.dom.reviveFx.style.setProperty('--rx', p.x + 'px');
      ctx.dom.reviveFx.style.setProperty('--ry', p.y + 'px');
      if(ctx.dom.reviveFxSub) ctx.dom.reviveFxSub.textContent = ctx.t('生命重启 · 4.5 秒后继续扫雷', 'Life restarted · Sweeping resumes in 4.5s');
      ctx.dom.reviveFx.classList.remove('run');
      void ctx.dom.reviveFx.offsetWidth;
      ctx.dom.reviveFx.classList.add('run');
    }
    ctx.fx.reviveAt(p.x, p.y);
    ctx.flashScreen('rgba(255,30,60,.58)', p.x / Math.max(1, window.innerWidth) * 100, p.y / Math.max(1, window.innerHeight) * 100);
    if(ctx.dom.board) ctx.restartClass(ctx.dom.board, 'revive-shake', 760);
    ctx.audio.revive();
    // 仅在真正扣减充能并进入 4.5 秒复活后播放角色骨骼切入；与既有红闪 / 提示并行，不参与任何规则判定。
    try { if(ctx.cutin) ctx.cutin.play('revive'); } catch(cutinErr) {}
    breakSafeStreaks();
    if(state.timerId) clearTimeout(state.timerId);
    state.timerId = setTimeout(completeRevive, REVIVE_DURATION_MS);
    ctx.syncAll();
    return true;
  }

  return {
    id: 'revive',
    meta: { labelZh: '起死回生', labelEn: 'Revive', order: 50, modes: ['skill'], difficulties: ['hard', 'hell'] },
    getState: () => state,
    getViewState: () => ({
      active: !!state.active,
      eligible: eligible(),
      charges: state.charges,
      visible: eligible()
    }),
    isTargeting: () => false,
    actions: {
      eligible: () => eligible(),
      isActive: () => !!state.active,
      registerFlag: (payload) => creditCorrectFlag(payload.idx),
      tryPassiveRevive: (payload) => triggerPassiveRevive(payload.idx),
      finish: () => completeRevive(),
      exportState: () => ({
        charges: state.charges,
        flagProgress: state.flagProgress,
        correctFlags: state.correctFlags,
        credited: Array.from(state.credited)
      }),
      importState: (payload) => {
        const s = (payload && payload.state && typeof payload.state === 'object') ? payload.state : {};
        const int = (v, min, max, fallback) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
        if(state.timerId){ clearTimeout(state.timerId); state.timerId = 0; }
        state.active = false;
        state.charges = int(s.charges, 0, 100000, 0);
        state.flagProgress = int(s.flagProgress, 0, REVIVE_FLAG_NEED - 1, 0);
        // 以棋盘格上的 reviveCounted 标记为权威重建已计入集合，避免重复插旗再次充能。
        const credited = new Set();
        const cells = ctx.state.cells || [];
        const total = ctx.state.totalCells || 0;
        for(let i = 0; i < total; i++){
          if(cells[i] && cells[i].reviveCounted) credited.add(i);
        }
        state.credited = credited;
        state.correctFlags = credited.size;
      }
    },
    hooks: {
      onMinesPlaced: (payload) => {
        if(!eligible()) return;
        // 静默计入开局前已插对的小旗，不显示数量或进度，避免利用提示反推雷位
        const total = payload.total || ctx.state.totalCells;
        for(let i = 0; i < total; i++){
          if(ctx.state.cells[i].mine && ctx.state.cells[i].flagged) creditCorrectFlag(i);
        }
      },
      onFlag: (payload) => {
        if(payload.flagged) creditCorrectFlag(payload.idx);
      },
      onMineHit: (payload) => triggerPassiveRevive(payload.idx)
    },
    reset: () => {
      state.charges = 0;
      state.flagProgress = 0;
      state.correctFlags = 0;
      state.credited.clear();
      state.active = false;
      state.timerId = 0;
    }
  };
}