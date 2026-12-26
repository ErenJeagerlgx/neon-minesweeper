// 技能：无伤猜测
// 独立技能模块：自有状态、无解二选一累积充能、锁定 A/B、无伤试错结算与棋盘变化分析全部在本文件内完成。
function createGuessSkill(ctx) {
  const state = { usedCount:0, creditCount:0, active:false, counted:new Set(), cacheKey:'', cachedResult:null };

  function threshold() { return 2 + state.usedCount; }

  function countRevealedCells() {
    let n = 0;
    const cells = ctx.state.cells;
    for(let i = 0; i < ctx.state.totalCells; i++){ if(cells[i].revealed) n++; }
    return n;
  }

  function countRevealedMines() {
    let n = 0;
    const cells = ctx.state.cells;
    for(let i = 0; i < ctx.state.totalCells; i++){ const c = cells[i]; if(c.revealed && c.mine) n++; }
    return n;
  }

  function analyzeCached() {
    const key = countRevealedCells() + ':' + countRevealedMines();
    if(state.cacheKey === key && state.cachedResult) return state.cachedResult;
    const result = ctx.analyzeGuess();
    state.cacheKey = key;
    state.cachedResult = result;
    return result;
  }

  function applyResult(result) {
    ctx.state.hasDeduction = !!(result && result.hasDeduction);
    if(!result || result.inconsistent){
      ctx.state.candidate = null;
      return;
    }
    const cand = result.candidate;
    ctx.state.candidate = cand;
    if(!cand) return;
    // 必猜目标上不需要（也不显示）旗帜，避免旗帜状态遮挡 A/B 标记
    for(const ci of [cand.a, cand.b]){
      if(ctx.state.cells[ci] && !ctx.state.cells[ci].revealed) ctx.state.cells[ci].flagged = false;
    }
    if(state.counted.has(cand.key)) return;
    state.counted.add(cand.key);
    const th = threshold();
    const pairText = 'A ' + ctx.rcLabel(cand.a) + ' / B ' + ctx.rcLabel(cand.b);
    if(state.creditCount < th){
      state.creditCount += 1;
      const now = state.creditCount;
      ctx.addLog(ctx.bi('检测到无解二选一：' + pairText + '（预判 ' + now + '/' + th + '）', 'Forced 50/50 detected: ' + pairText + ' (reads ' + now + '/' + th + ')'), 'warn');
      if(now >= th){
        ctx.addLog(ctx.bi('「无伤猜测」充能完毕，可锁定 A / B 发动', '“Safe Guess” fully charged — lock A / B and activate'), 'skill');
        ctx.audio.charge();
        ctx.fx.sparkCard(ctx.dom.guessCard, ['54,231,255','166,107,255','255,255,255']);
        ctx.showToast(ctx.bi('无伤猜测已就绪：在 ' + pairText + ' 中任选一格无伤试错', 'Safe Guess is ready: pick either cell of ' + pairText + ' for a risk-free try'), 'skill', 3400);
      }else{
        ctx.showToast(ctx.bi('发现无解二选一，无伤预判 +1（' + now + '/' + th + '）', 'Unsolvable 50/50 found — Safe Guess read +1 (' + now + '/' + th + ')'), 'info', 2500);
      }
    }else{
      ctx.addLog(ctx.bi('检测到无解二选一：' + pairText + '（预判已满，等待发动）', 'Forced 50/50 detected: ' + pairText + ' (reads full, waiting to activate)'), 'warn');
    }
  }

  function toggle() {
    if(ctx.state.mode !== 'skill' || reviveActive()) return;
    if(state.active){
      state.active = false;
      ctx.addLog(ctx.bi('已取消「无伤猜测」锁定', 'Safe Guess lock cancelled'), 'info');
      ctx.audio.click(); ctx.syncAll();
      return;
    }
    if(ctx.state.status !== 'playing') return;
    if(state.creditCount < threshold() || !ctx.state.candidate) return;
    if(ctx.state.flagMode){
      ctx.showToast(ctx.bi('标记模式中无法发动技能，请先按 F 或点击「标记模式」退出', 'Can’t use skills in Flag Mode. Press F or click “Flag Mode” to exit first.'), 'warn', 2200);
      ctx.audio.deny(); return;
    }
    ctx.registry.dispatch('boom', 'cancel', {}, ctx);
    ctx.registry.dispatch('immortal', 'cancel', {}, ctx);
    ctx.registry.dispatch('sweep', 'cancel', {}, ctx);
    ctx.registry.dispatch('skyeye', 'cancel', {}, ctx);
    state.active = true;
    ctx.addLog(ctx.bi('「无伤猜测」锁定：A ' + ctx.rcLabel(ctx.state.candidate.a) + ' / B ' + ctx.rcLabel(ctx.state.candidate.b) + '，任选一格', '“Safe Guess” locked: A ' + ctx.rcLabel(ctx.state.candidate.a) + ' / B ' + ctx.rcLabel(ctx.state.candidate.b) + ' — pick either cell'), 'skill');
    ctx.audio.arm();
    ctx.fx.guessLock(ctx.state.els[ctx.state.candidate.a], ctx.state.els[ctx.state.candidate.b]);
    ctx.syncAll();
  }

  function pick(idx) {
    const cand = ctx.state.candidate;
    if(!cand || (idx !== cand.a && idx !== cand.b)){
      const msg = cand
        ? ctx.bi('无伤预判已锁定：只能在 A ' + ctx.rcLabel(cand.a) + ' 或 B ' + ctx.rcLabel(cand.b) + ' 中任选一格', 'Safe Guess is locked: choose only cell A ' + ctx.rcLabel(cand.a) + ' or B ' + ctx.rcLabel(cand.b))
        : ctx.bi('当前没有可用的必猜目标', 'No valid guess target is available right now');
      ctx.showToast(msg, 'warn', 2100);
      if(cand){ ctx.pulseCell(cand.a); ctx.pulseCell(cand.b); }
      ctx.audio.deny();
      return;
    }
    const c = ctx.state.cells[idx];
    if(!c || c.revealed) return;
    if(c.flagged) c.flagged = false;

    state.active = false;
    state.usedCount += 1;
    state.creditCount = 0;
    ctx.state.stats.guessUsed += 1;
    try { if(ctx.cutin) ctx.cutin.play('guess'); } catch(cutinErr) {}
    const nextTh = threshold();

    if(c.mine){
      c.revealed = true; c.knownMine = true; c.bySkill = true;
      ctx.state.stats.guessMines += 1;
      ctx.addLog(ctx.bi('无伤猜测命中：' + ctx.rcLabel(idx) + ' 是雷，已无伤显形；下一轮需 ' + nextTh + ' 次无解二选一', 'Safe Guess hit: ' + ctx.rcLabel(idx) + ' is a mine, revealed harmlessly; next round needs ' + nextTh + ' forced 50/50s'), 'skill');
      ctx.showToast(ctx.bi('此位置是雷！无伤显形 ' + ctx.rcLabel(idx) + '，不判负', 'This cell is a mine! ' + ctx.rcLabel(idx) + ' revealed harmlessly — no loss'), 'safe', 3300);
      const gPoint = ctx.state.els[idx] ? ctx.fx.nodeCenter(ctx.state.els[idx]) : null;
      if(gPoint){
        ctx.fx.guessResolve(ctx.state.els[idx], true);
        ctx.flashScreen('rgba(54,231,255,.42)', gPoint.x / Math.max(1, window.innerWidth) * 100, gPoint.y / Math.max(1, window.innerHeight) * 100);
      }else{
        ctx.flashScreen('rgba(54,231,255,.42)');
      }
      ctx.audio.defuse();
      ctx.breakSafeStreaks();
      ctx.afterBoardChange({ defuseIdx: idx });
    }else{
      const opened = ctx.revealFrom(idx);
      ctx.addLog(ctx.bi('无伤猜测成功：' + ctx.rcLabel(idx) + ' 安全，翻开 ' + opened.length + ' 格；下一轮需 ' + nextTh + ' 次无解二选一', 'Safe Guess success: ' + ctx.rcLabel(idx) + ' is safe, opened ' + opened.length + ' cells; next round needs ' + nextTh + ' forced 50/50s'), 'skill');
      ctx.showToast(ctx.bi('安全！' + ctx.rcLabel(idx) + ' 已翻开', 'Safe! ' + ctx.rcLabel(idx) + ' revealed'), 'success', 2300);
      ctx.fx.guessResolve(ctx.state.els[idx], false);
      ctx.audio.reveal(opened.length);
      ctx.afterBoardChange({ animateOpen: opened, advanceBoom: true });
    }
  }

  return {
    id: 'guess',
    meta: { labelZh: '无伤猜测', labelEn: 'Safe Guess', order: 30, modes: ['skill'], difficulties: ['hard', 'hell'] },
    getState: () => state,
    getViewState: () => ({
      active: !!state.active,
      ready: !!(ctx.state.mode === 'skill' && ctx.state.status === 'playing' && state.creditCount >= threshold()),
      usedCount: state.usedCount,
      visible: ctx.state.mode === 'skill'
    }),
    isTargeting: () => !!state.active,
    actions: {
      toggle: () => toggle(),
      activate: () => toggle(),
      target: (payload) => pick(payload.idx),
      cancel: () => {
        if(!state.active) return false;
        state.active = false;
        return true;
      },
      threshold: () => threshold(),
      cached: () => analyzeCached(),
      clearTransient: () => {
        state.active = false;
        state.cacheKey = '';
        state.cachedResult = null;
      },
      exportState: () => ({
        usedCount: state.usedCount,
        creditCount: state.creditCount,
        counted: Array.from(state.counted)
      }),
      importState: (payload) => {
        const s = (payload && payload.state && typeof payload.state === 'object') ? payload.state : {};
        const int = (v, min, max, fallback) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
        state.usedCount = int(s.usedCount, 0, 1000000, 0);
        state.creditCount = Math.min(int(s.creditCount, 0, 1000000, 0), 2 + state.usedCount);
        const next = new Set();
        if(Array.isArray(s.counted)){
          for(const item of s.counted){
            if(next.size >= 2500) break;
            if(typeof item !== 'string' || item.length > 16 || !/^\d{1,6}-\d{1,6}$/.test(item)) continue;
            next.add(item);
          }
        }
        state.counted = next;
        state.active = false;
        state.cacheKey = '';
        state.cachedResult = null;
      }
    },
    hooks: {
      onBoardChanged: () => { applyResult(analyzeCached()); },
      onRoundEnd: () => { state.active = false; }
    },
    reset: () => {
      state.usedCount = 0;
      state.creditCount = 0;
      state.active = false;
      state.counted.clear();
      state.cacheKey = '';
      state.cachedResult = null;
    }
  };
}