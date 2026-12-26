// 技能：横扫千军（I 扫整行 / II 扫整行与整列）
// 独立技能模块：自有状态、解锁奖励、瞄准悬停预览、奖励发放与横扫执行全部在本文件内完成。
function createSweepSkill(ctx) {
  const state = { level:0, charges:0, armed:false, unlockedI:false, unlockedII:false, usedI:false, usedII:false, hoverIdx:null, previewEls:[] };

  function area(center, level) {
    const lv = level || state.level || 1;
    const r = Math.floor(center / ctx.state.cols), c = center % ctx.state.cols;
    const arr = [];
    for(let cc = 0; cc < ctx.state.cols; cc++) arr.push(r * ctx.state.cols + cc);
    if(lv >= 2){
      for(let rr = 0; rr < ctx.state.rows; rr++){
        const i = rr * ctx.state.cols + c;
        if(arr.indexOf(i) < 0) arr.push(i);
      }
    }
    return arr;
  }

  function applyPreview() {
    if(state.previewEls && state.previewEls.length){
      for(const i of state.previewEls){
        const node = ctx.state.els[i];
        if(node) node.classList.remove('sweep-preview','sweep-center');
      }
    }
    state.previewEls = [];
    if(!state.armed || ctx.state.status !== 'playing' || state.hoverIdx == null || state.charges <= 0) return;
    const idx = state.hoverIdx;
    if(idx < 0 || idx >= ctx.state.totalCells || !ctx.state.cells[idx]) return;
    const cells = area(idx, state.level);
    for(const j of cells){
      const node = ctx.state.els[j];
      if(!node) continue;
      node.classList.add('sweep-preview');
      if(j === idx) node.classList.add('sweep-center');
    }
    state.previewEls = cells.slice();
  }

  function unlockI() {
    if(ctx.state.mode !== 'skill' || state.unlockedI) return;
    state.unlockedI = true;
    state.level = Math.max(1, state.level);
    state.charges = 1;
    state.armed = false; state.hoverIdx = null;
    ctx.addLog(ctx.bi('「雷区爆破II」升级奖励：解锁一次「横扫千军I」 · 任选一行横扫整行', 'Demolition II upgrade reward: unlocked one Sweep Strike I · Pick any row to sweep it'), 'skill');
    ctx.showToast(ctx.bi('解锁「横扫千军I」！任选一行，扫出整行地雷与信息', 'Sweep Strike I unlocked! Pick any row to sweep all its mines and clues.'), 'sweep', 3600);
    ctx.audio.charge();
    ctx.fx.sparkCard(ctx.dom.sweepCard, ['124,247,255','167,139,250','255,106,213','255,255,255']);
    if(ctx.dom.sweepCard) ctx.restartClass(ctx.dom.sweepCard, 'unlock-flash', 820);
  }

  function unlockII() {
    if(ctx.state.mode !== 'skill' || state.unlockedII) return;
    state.unlockedII = true;
    state.level = 2;
    state.charges = 1;
    state.armed = false; state.hoverIdx = null;
    ctx.addLog(ctx.bi('「雷区爆破III」升级奖励：横扫千军进阶 II · 任选一格横扫整行与整列', 'Demolition III upgrade reward: Sweep Strike advanced to II · Pick any cell to sweep its row and column'), 'skill');
    ctx.showToast(ctx.bi('横扫千军进阶 II！任选一格，横扫该格所在行与列', 'Sweep Strike advanced to II! Pick any cell to sweep its entire row and column.'), 'sweep', 3800);
    ctx.audio.charge();
    ctx.fx.sparkCard(ctx.dom.sweepCard, ['124,247,255','167,139,250','255,106,213','255,255,255']);
    if(ctx.dom.sweepCard) ctx.restartClass(ctx.dom.sweepCard, 'unlock-flash', 820);
  }

  function toggle() {
    if(ctx.state.mode !== 'skill' || reviveActive()) return;
    if(state.armed){
      state.armed = false; state.hoverIdx = null;
      ctx.addLog(ctx.bi('已取消「横扫千军」瞄准', 'Sweep Strike aim cancelled'), 'info');
      ctx.audio.click(); ctx.syncAll();
      return;
    }
    if(ctx.state.status !== 'playing' || state.level <= 0 || state.charges <= 0) return;
    if(ctx.state.flagMode){
      ctx.showToast(ctx.bi('标记模式中无法发动技能，请先按 F 或点击「标记模式」退出', 'Can’t use skills in Flag Mode. Press F or click “Flag Mode” to exit first.'), 'warn', 2200);
      ctx.audio.deny(); return;
    }
    ctx.registry.dispatch('boom', 'cancel', {}, ctx);
    ctx.registry.dispatch('guess', 'cancel', {}, ctx);
    ctx.registry.dispatch('immortal', 'cancel', {}, ctx);
    ctx.registry.dispatch('skyeye', 'cancel', {}, ctx);
    state.armed = true; state.hoverIdx = null;
    const lv = state.level;
    ctx.addLog(ctx.bi('「横扫千军' + (lv >= 2 ? 'II' : 'I') + '」进入瞄准：' + (lv >= 2 ? '任选一格，横扫其所在行与列' : '任选一行，点击该行任意格') + '（Esc 取消）', '“Sweep Strike ' + (lv >= 2 ? 'II' : 'I') + '” aiming: ' + (lv >= 2 ? 'pick any cell to sweep its row and column' : 'pick any row by clicking any cell in it') + ' (Esc to cancel)'), 'skill');
    ctx.audio.arm();
    ctx.fx.sparkCard(ctx.dom.sweepCard, ['124,247,255','167,139,250','255,106,213']);
    ctx.syncAll();
  }

  function execute(center) {
    if(ctx.state.status !== 'playing' || !state.armed || ctx.state.mode !== 'skill' || state.level <= 0 || state.charges <= 0) return;
    const level = state.level;
    const cells = area(center, level);
    let minesHit = 0, safeNew = 0, flagsCleared = 0;
    for(const i of cells){
      const c = ctx.state.cells[i];
      if(!c) continue;
      if(c.flagged){ c.flagged = false; flagsCleared++; }
      if(c.revealed) continue;
      if(c.mine){
        c.revealed = true; c.knownMine = true; c.bySkill = true;
        minesHit++;
      }else{
        c.revealed = true; c.bySkill = true;
        safeNew++;
      }
    }
    state.armed = false;
    state.hoverIdx = null;
    state.charges = Math.max(0, state.charges - 1);
    if(level >= 2) state.usedII = true; else state.usedI = true;
    ctx.state.stats.sweepUsed += 1;
    ctx.state.stats.sweepMines += minesHit;
    try { if(ctx.cutin) ctx.cutin.play('sweep'); } catch(cutinErr) {}
    const row = Math.floor(center / ctx.state.cols) + 1, col = (center % ctx.state.cols) + 1;
    const label = level >= 2 ? 'II' : 'I';
    const targetTextZh = level >= 2 ? ('第 ' + row + ' 行 + 第 ' + col + ' 列') : ('第 ' + row + ' 行');
    const targetTextEn = level >= 2 ? ('Row ' + row + ' + Column ' + col) : ('Row ' + row);
    ctx.addLog(ctx.bi('横扫千军' + label + '：' + targetTextZh + ' 扫出 ' + minesHit + ' 枚雷、翻开 ' + safeNew + ' 格' + (flagsCleared ? '、清除 ' + flagsCleared + ' 面旗' : ''), 'Sweep Strike ' + label + ': ' + targetTextEn + ' swept ' + minesHit + ' mines and opened ' + safeNew + ' cells' + (flagsCleared ? ', cleared ' + flagsCleared + ' flags' : '')), 'skill');
    ctx.showToast(ctx.bi('横扫千军' + label + '！' + targetTextZh + ' 扫出 ' + minesHit + ' 枚雷、' + safeNew + ' 安全格', 'Sweep Strike ' + label + '! ' + targetTextEn + ' swept ' + minesHit + ' mines and ' + safeNew + ' safe cells'), 'sweep', 3200);
    const n = ctx.state.cols;
    const r = Math.floor(center / ctx.state.cols), c = center % ctx.state.cols;
    const rowA = ctx.state.els[r * n], rowB = ctx.state.els[r * n + n - 1];
    const colA = ctx.state.els[c], colB = ctx.state.els[(ctx.state.rows - 1) * n + c];
    const cNode = ctx.state.els[center];
    if(rowA && rowB && colA && colB && cNode){
      const pa = ctx.fx.nodeCenter(rowA), pb = ctx.fx.nodeCenter(rowB);
      const pt = ctx.fx.nodeCenter(colA), pd = ctx.fx.nodeCenter(colB), pc = ctx.fx.nodeCenter(cNode);
      if(level >= 2) ctx.fx.sweepCross(pa, pb, pt, pd, pc, 'II');
      else ctx.fx.sweepRow(pa, pb, pc, 'I');
      ctx.flashScreen(level >= 2 ? 'rgba(124,247,255,.42)' : 'rgba(124,247,255,.28)', pc.x / Math.max(1, window.innerWidth) * 100, pc.y / Math.max(1, window.innerHeight) * 100);
    }else{
      ctx.flashScreen('rgba(124,247,255,.3)');
    }
    if(ctx.dom.board) ctx.restartClass(ctx.dom.board, 'sweep-shake', 540);
    ctx.audio.sweep(level);
    ctx.afterBoardChange({ sweepFx:{ area:cells, center:center, mode:level } });
  }

  function pick(idx) {
    if(!state.armed || ctx.state.status !== 'playing') return;
    execute(idx);
  }

  function hover(idx) {
    if(!state.armed) return false;
    if(idx === state.hoverIdx) return true;
    state.hoverIdx = idx;
    applyPreview();
    return true;
  }

  function clearHover() {
    if(state.hoverIdx == null) return false;
    state.hoverIdx = null;
    applyPreview();
    return true;
  }

  return {
    id: 'sweep',
    meta: { labelZh: '横扫千军', labelEn: 'Sweep Strike', order: 20, modes: ['skill'], difficulties: ['hard', 'hell'] },
    getState: () => state,
    getViewState: () => ({
      armed: !!state.armed,
      level: state.level,
      charges: state.charges,
      ready: !!(ctx.state.mode === 'skill' && ctx.state.status === 'playing' && state.level > 0 && state.charges > 0),
      visible: ctx.state.mode === 'skill'
    }),
    isTargeting: () => !!state.armed,
    actions: {
      toggle: () => toggle(),
      activate: () => toggle(),
      target: (payload) => pick(payload.idx),
      cancel: () => {
        if(!state.armed) return false;
        state.armed = false;
        state.hoverIdx = null;
        return true;
      },
      unlockI: () => unlockI(),
      unlockII: () => unlockII(),
      area: (payload) => area(payload.center, payload.level),
      applyPreview: () => applyPreview(),
      hover: (payload) => hover(payload.idx),
      clearHover: () => clearHover(),
      clearTransient: () => {
        if(state.previewEls && state.previewEls.length){
          for(const i of state.previewEls){ const node = ctx.state.els[i]; if(node) node.classList.remove('sweep-preview','sweep-center'); }
        }
        state.previewEls = [];
        state.hoverIdx = null;
        state.armed = false;
      },
      exportState: () => ({
        level: state.level,
        charges: state.charges,
        unlockedI: state.unlockedI,
        unlockedII: state.unlockedII,
        usedI: state.usedI,
        usedII: state.usedII
      }),
      importState: (payload) => {
        const s = (payload && payload.state && typeof payload.state === 'object') ? payload.state : {};
        const int = (v, min, max, fallback) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
        if(state.previewEls && state.previewEls.length){
          for(const i of state.previewEls){ const node = ctx.state.els[i]; if(node) node.classList.remove('sweep-preview','sweep-center'); }
        }
        state.previewEls = [];
        state.armed = false;
        state.hoverIdx = null;
        state.unlockedI = !!s.unlockedI;
        state.unlockedII = !!s.unlockedII;
        let level = int(s.level, 0, 2, 0);
        if(state.unlockedII) level = 2;
        else if(state.unlockedI && level < 1) level = 1;
        state.level = level;
        state.charges = level > 0 ? int(s.charges, 0, 1, 0) : 0;
        state.usedI = !!s.usedI;
        state.usedII = !!s.usedII;
      }
    },
    hooks: {
      onRoundEnd: () => { state.armed = false; state.hoverIdx = null; }
    },
    reset: () => {
      state.level = 0;
      state.charges = 0;
      state.armed = false;
      state.unlockedI = false;
      state.unlockedII = false;
      state.usedI = false;
      state.usedII = false;
      state.hoverIdx = null;
      state.previewEls = [];
    }
  };
}