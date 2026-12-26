// 技能：不死之身（普通开局 1 次；闭合矩形开局 2 次）
// 独立技能模块：自有状态、20 次安全点击充能、闭合矩形开局检测与奖励、守护瞄准、踩雷原地重生全部在本文件内完成。
function createImmortalSkill(ctx) {
  const state = { usedCount:0, chargeClicks:0, freeUse:0, maxUses:1, rectBonus:false, armed:false };

  function ready() {
    if(ctx.state.mode !== 'skill') return false;
    if(state.usedCount >= state.maxUses) return false;
    return state.freeUse > 0 || state.chargeClicks >= IMMORTAL_NEED;
  }

  function availCount() {
    if(ctx.state.mode !== 'skill') return 0;
    const raw = (state.freeUse > 0 ? 1 : 0) + (state.chargeClicks >= IMMORTAL_NEED ? 1 : 0);
    return Math.min(raw, Math.max(0, state.maxUses - state.usedCount));
  }

  function advanceCharge() {
    if(ctx.state.mode !== 'skill') return;
    if(state.usedCount >= state.maxUses || state.chargeClicks >= IMMORTAL_NEED) return;
    state.chargeClicks = Math.min(IMMORTAL_NEED, state.chargeClicks + 1);
    if(state.chargeClicks === IMMORTAL_NEED){
      const second = state.maxUses > 1;
      ctx.addLog(ctx.bi(second ? '连续 20 次安全点击达成 · 「不死之身」第 2 次已就绪' : '连续 20 次安全点击达成 · 「不死之身」已就绪', second ? '20 consecutive safe clicks reached · Immortal Body use 2 ready' : '20 consecutive safe clicks reached · Immortal Body ready'), 'skill');
      ctx.audio.charge();
      ctx.fx.sparkCard(ctx.dom.immortalCard, ['125,255,176','255,226,122','255,255,255']);
      ctx.showToast(ctx.bi(second ? '连续 20 次安全点击达成，「不死之身」第 2 次已就绪' : '连续 20 次安全点击达成，「不死之身」已就绪（本局 1 次）', second ? '20 consecutive safe clicks reached — Immortal Body use 2 is ready' : '20 consecutive safe clicks reached — Immortal Body is ready (1 use this round)'), 'skill', 3600);
    }
  }

  function breakStreak() {
    if(state.usedCount < state.maxUses && state.chargeClicks < IMMORTAL_NEED && state.chargeClicks > 0){
      state.chargeClicks = 0;
      return true;
    }
    return false;
  }

  function detectClosedRectangleOpening() {
    const revealed = [];
    for(let i = 0; i < ctx.state.totalCells; i++){ if(ctx.state.cells[i].revealed) revealed.push(i); }
    if(revealed.length < 4) return null;
    let minR = ctx.state.rows, maxR = -1, minC = ctx.state.cols, maxC = -1;
    for(const idx of revealed){
      const r = Math.floor(idx / ctx.state.cols), c = idx % ctx.state.cols;
      if(r < minR) minR = r; if(r > maxR) maxR = r;
      if(c < minC) minC = c; if(c > maxC) maxC = c;
    }
    const h = maxR - minR + 1, w = maxC - minC + 1;
    if(h < 2 || w < 2) return null;
    if(h * w < 6) return null;
    if(h * w !== revealed.length) return null;
    // 验证包围矩形外圈（含对角）全部是未揭开格或棋盘边界
    for(let r = minR - 1; r <= maxR + 1; r++){
      for(let c = minC - 1; c <= maxC + 1; c++){
        if(r >= minR && r <= maxR && c >= minC && c <= maxC) continue;
        if(r < 0 || r >= ctx.state.rows || c < 0 || c >= ctx.state.cols) continue;
        if(ctx.state.cells[r * ctx.state.cols + c].revealed) return null;
      }
    }
    return { r:minR, c:minC, h:h, w:w, area:revealed.length };
  }

  function grantByRect(rect) {
    if(!rect) return;
    if(ctx.state.mode !== 'skill' || state.usedCount >= state.maxUses || state.rectBonus) return;
    state.rectBonus = true;
    state.maxUses = 2;
    state.freeUse = 1;
    state.chargeClicks = 0;
    ctx.addLog(ctx.bi('开局出现 ' + rect.h + '×' + rect.w + ' 闭合矩形安全区 · 「不死之身」第 1 次已激活（本局共 2 次）', 'Opening revealed a ' + rect.h + '×' + rect.w + ' closed-rectangle safe zone · Immortal Body use 1 activated (2 uses this round)'), 'skill');
    ctx.showToast(ctx.bi('检测到闭合矩形开局！「不死之身」第 1 次已激活，第 2 次需连续 20 次安全点击', 'Closed-rectangle opening detected! Immortal Body use 1 activated; use 2 needs 20 consecutive safe clicks.'), 'rebirth', 4200);
    ctx.audio.charge();
    ctx.fx.sparkCard(ctx.dom.immortalCard, ['125,255,176','255,226,122','255,255,255']);
    ctx.flashScreen('rgba(125,255,176,.34)');
    ctx.updateSkillUI();
  }

  function toggle() {
    if(ctx.state.mode !== 'skill' || reviveActive()) return;
    if(state.armed){
      state.armed = false;
      ctx.addLog(ctx.bi('已取消「不死之身」守护（次数保留）', '“Immortal Body” guard cancelled (uses kept)'), 'info');
      ctx.audio.click(); ctx.syncAll();
      return;
    }
    if(ctx.state.status !== 'playing' || !ready()) return;
    if(ctx.state.flagMode){
      ctx.showToast(ctx.bi('标记模式中无法发动技能，请先按 F 或点击「标记模式」退出', 'Can’t use skills in Flag Mode. Press F or click “Flag Mode” to exit first.'), 'warn', 2200);
      ctx.audio.deny(); return;
    }
    // 通过注册中心取消其他技能的瞄准/锁定，保持同一时刻只有一个技能可行动
    ctx.registry.dispatch('boom', 'cancel', {}, ctx);
    ctx.registry.dispatch('guess', 'cancel', {}, ctx);
    ctx.registry.dispatch('sweep', 'cancel', {}, ctx);
    ctx.registry.dispatch('skyeye', 'cancel', {}, ctx);
    state.armed = true;
    const left = Math.max(0, state.maxUses - state.usedCount);
    ctx.addLog(ctx.bi('「不死之身」已发动：本局剩余 ' + left + ' 次机会 · 点击任意未清理格，踩雷将原地重生', '“Immortal Body” activated: ' + enUses(left) + ' left this round · Click any uncleared cell; a mine triggers an in-place rebirth'), 'skill');
    ctx.showToast(ctx.bi('不死之身守护中：放心点选一格，踩雷也能原地复活', 'Immortal Body is guarding: pick any cell — even a mine revives you in place'), 'rebirth', 3000);
    ctx.audio.immortalArm();
    ctx.fx.sparkCard(ctx.dom.immortalCard, ['125,255,176','255,226,122','255,255,255']);
    ctx.syncAll();
  }

  function pick(idx) {
    if(!state.armed || ctx.state.status !== 'playing' || !ready()) return;
    const c = ctx.state.cells[idx];
    if(!c) return;
    if(c.revealed){
      ctx.showToast(ctx.bi('该格已清理，请选择未清理的格子发动「不死之身」', 'That cell is already cleared. Pick an uncleared cell to activate “Immortal Body”.'), 'warn', 2100);
      ctx.pulseCell(idx); ctx.audio.deny();
      return;
    }
    if(c.flagged) c.flagged = false;

    state.armed = false;
    if(state.freeUse > 0){ state.freeUse -= 1; }
    else { state.chargeClicks = 0; }
    state.usedCount += 1;
    ctx.state.stats.immortalUsed += 1;
    try { if(ctx.cutin) ctx.cutin.play('immortal'); } catch(cutinErr) {}
    const left = Math.max(0, state.maxUses - state.usedCount);
    const leftTxtZh = left > 0 ? ('剩余 ' + left + ' 次机会') : '本局次数已用尽';
    const leftTxtEn = left > 0 ? (left + ' ' + (left === 1 ? 'use' : 'uses') + ' left') : 'No uses left this round';

    if(c.mine){
      c.revealed = true; c.knownMine = true; c.bySkill = true; c.rebirth = true;
      ctx.state.stats.immortalSaves += 1;
      ctx.addLog(ctx.bi('不死之身触发：' + ctx.rcLabel(idx) + ' 是雷 · 原地重生，继续扫雷（' + leftTxtZh + '）', 'Immortal Body triggered: ' + ctx.rcLabel(idx) + ' is a mine · in-place rebirth, sweeping continues (' + leftTxtEn + ')'), 'skill');
      ctx.showToast(ctx.bi('不死之身触发！此位置是雷，已无伤重生 · ' + (left > 0 ? '剩余 ' + left + ' 次机会，继续扫雷' : '继续扫雷'), 'Immortal Body triggered! That cell was a mine — reborn harmlessly · ' + (left > 0 ? left + ' ' + (left === 1 ? 'use' : 'uses') + ' left, keep sweeping' : 'Keep sweeping')), 'rebirth', 4200);
      const rPoint = ctx.state.els[idx] ? ctx.fx.nodeCenter(ctx.state.els[idx]) : null;
      ctx.fx.rebirth(rPoint ? rPoint.x : window.innerWidth / 2, rPoint ? rPoint.y : window.innerHeight / 2);
      if(rPoint) ctx.flashScreen('rgba(125,255,176,.5)', rPoint.x / Math.max(1, window.innerWidth) * 100, rPoint.y / Math.max(1, window.innerHeight) * 100);
      ctx.audio.rebirth();
      if(ctx.dom.board) ctx.restartClass(ctx.dom.board, 'rebirth-shake', 700);
      ctx.breakSafeStreaks();
      ctx.afterBoardChange({ rebirthIdx: idx });
    }else{
      const opened = ctx.revealFrom(idx);
      ctx.addLog(ctx.bi('不死之身未触发雷：' + ctx.rcLabel(idx) + ' 是安全格，正常翻开 ' + opened.length + ' 格（' + leftTxtZh + '）', 'Immortal Body hit no mine: ' + ctx.rcLabel(idx) + ' is safe, opened ' + opened.length + ' cells (' + leftTxtEn + ')'), 'skill');
      ctx.showToast(ctx.bi('安全格，一切如常 · ' + (left > 0 ? '「不死之身」剩余 ' + left + ' 次机会' : '「不死之身」本局已用尽'), 'Safe cell, nothing unusual · ' + (left > 0 ? '“Immortal Body” has ' + left + ' ' + (left === 1 ? 'use' : 'uses') + ' left' : '“Immortal Body” is spent this round')), 'success', 2800);
      ctx.fx.guessResolve(ctx.state.els[idx], false);
      ctx.audio.reveal(opened.length);
      ctx.afterBoardChange({ animateOpen: opened, advanceBoom: true });
    }
  }

  return {
    id: 'immortal',
    meta: { labelZh: '不死之身', labelEn: 'Immortal Body', order: 40, modes: ['skill'], difficulties: ['hard', 'hell'] },
    getState: () => state,
    getViewState: () => ({
      armed: !!state.armed,
      ready: !!(ctx.state.mode === 'skill' && ctx.state.status === 'playing' && ready()),
      usedCount: state.usedCount,
      maxUses: state.maxUses,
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
        return true;
      },
      ready: () => ready(),
      availCount: () => availCount(),
      advanceCharge: () => advanceCharge(),
      breakStreak: () => breakStreak(),
      detectRectangle: () => detectClosedRectangleOpening(),
      grantByRect: (payload) => grantByRect(payload.rect),
      exportState: () => ({
        usedCount: state.usedCount,
        chargeClicks: state.chargeClicks,
        freeUse: state.freeUse,
        maxUses: state.maxUses,
        rectBonus: state.rectBonus
      }),
      importState: (payload) => {
        const s = (payload && payload.state && typeof payload.state === 'object') ? payload.state : {};
        const int = (v, min, max, fallback) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
        state.rectBonus = !!s.rectBonus;
        state.maxUses = state.rectBonus ? 2 : 1;
        state.usedCount = Math.min(int(s.usedCount, 0, 2, 0), state.maxUses);
        state.freeUse = Math.min(int(s.freeUse, 0, 1, 0), Math.max(0, state.maxUses - state.usedCount));
        state.chargeClicks = int(s.chargeClicks, 0, IMMORTAL_NEED, 0);
        state.armed = false;
      }
    },
    hooks: {
      onSafeReveal: () => { advanceCharge(); },
      onFirstReveal: (payload) => {
        if(payload.isOpening && ctx.state.mode === 'skill' && state.usedCount === 0 && !state.rectBonus){
          const rect = detectClosedRectangleOpening();
          if(rect) grantByRect(rect);
        }
      },
      onRoundEnd: () => { state.armed = false; }
    },
    reset: () => {
      state.usedCount = 0;
      state.chargeClicks = 0;
      state.freeUse = 0;
      state.maxUses = 1;
      state.rectBonus = false;
      state.armed = false;
    }
  };
}