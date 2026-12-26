// 技能：雷区爆破（I / II / III）
// 独立技能模块：自有状态、连续安全点击充能、连续 3 次使用升级、升级门槛 +10、解锁横扫与爆破区域显形全部在本文件内完成。
function createBoomSkill(ctx) {
  const state = { usedCount:0, chargeClicks:0, armed:false, tier:1, tierUses:0, threshold:5 };

  function threshold() { return state.threshold; }

  function tierInfo(tier) {
    return BOOM_TIERS[tier || state.tier || 1] || BOOM_TIERS[1];
  }

  function canUpgrade() {
    return ctx.state.mode === 'skill' && state.tier < 3 && state.tierUses >= BOOM_UPGRADE_NEED;
  }

  function area(center, radius) {
    const r0 = Math.floor(center / ctx.state.cols), c0 = center % ctx.state.cols;
    const arr = [];
    for(let dr = -radius; dr <= radius; dr++){
      for(let dc = -radius; dc <= radius; dc++){
        const r = r0 + dr, c = c0 + dc;
        if(r < 0 || r >= ctx.state.rows || c < 0 || c >= ctx.state.cols) continue;
        arr.push(r * ctx.state.cols + c);
      }
    }
    return arr;
  }

  function advanceCharge() {
    if(ctx.state.mode !== 'skill') return;
    const th = threshold();
    if(state.chargeClicks >= th) return;
    state.chargeClicks = Math.min(th, state.chargeClicks + 1);
    if(state.chargeClicks === th){
      const info = tierInfo();
      ctx.addLog(ctx.bi('「雷区爆破' + info.label + '」充能完毕！', 'Demolition ' + info.label + ' fully charged!'), 'skill');
      ctx.audio.charge();
      ctx.fx.sparkCard(ctx.dom.boomCard, ['255,179,71','255,106,92','255,230,176']);
      ctx.showToast(ctx.bi('连续安全点击达成，雷区爆破' + info.label + '已就绪（门槛 ' + th + ' 次）', 'Safe-click streak complete — Demolition ' + info.label + ' is ready (threshold ' + th + ')'), 'skill', 3200);
    }
  }

  function breakStreak() {
    if(ctx.state.mode !== 'skill') return false;
    if(state.chargeClicks < threshold() && state.chargeClicks > 0){
      state.chargeClicks = 0;
      return true;
    }
    return false;
  }

  function applyPreview() {
    if(ctx.state.previewEls && ctx.state.previewEls.length){
      for(const i of ctx.state.previewEls){
        const node = ctx.state.els[i];
        if(node) node.classList.remove('boom-preview','boom-center');
      }
    }
    ctx.state.previewEls = [];
    if(!state.armed || ctx.state.status !== 'playing' || ctx.state.previewCenter == null) return;
    const idx = ctx.state.previewCenter;
    const c = ctx.state.cells[idx];
    if(!c || c.revealed) return;
    const info = tierInfo();
    const cells = area(idx, info.radius);
    const centerRow = Math.floor(idx / ctx.state.cols), centerCol = idx % ctx.state.cols;
    for(const j of cells){
      const node = ctx.state.els[j];
      if(!node) continue;
      node.classList.add('boom-preview');
      if(Math.floor(j / ctx.state.cols) === centerRow && (j % ctx.state.cols) === centerCol) node.classList.add('boom-center');
    }
    ctx.state.previewEls = cells.slice();
  }

  function hover(idx) {
    if(!state.armed) return false;
    if(idx === ctx.state.previewCenter) return true;
    if(ctx.state.cells[idx] && ctx.state.cells[idx].revealed){
      if(ctx.state.previewCenter != null){ ctx.state.previewCenter = null; applyPreview(); }
      return true;
    }
    ctx.state.previewCenter = idx;
    applyPreview();
    return true;
  }

  function clearPreview() {
    if(ctx.state.previewCenter == null) return false;
    ctx.state.previewCenter = null;
    applyPreview();
    return true;
  }

  function toggle() {
    if(ctx.state.mode !== 'skill' || reviveActive()) return;
    if(state.armed){
      state.armed = false; ctx.state.previewCenter = null;
      ctx.audio.click(); ctx.syncAll();
      return;
    }
    if(ctx.state.status !== 'playing') return;
    if(state.chargeClicks < threshold()) return;
    if(ctx.state.flagMode){
      ctx.showToast(ctx.bi('标记模式中无法发动技能，请先按 F 或点击「标记模式」退出', 'Can’t use skills in Flag Mode. Press F or click “Flag Mode” to exit first.'), 'warn', 2200);
      ctx.audio.deny(); return;
    }
    ctx.registry.dispatch('sweep', 'cancel', {}, ctx);
    ctx.registry.dispatch('guess', 'cancel', {}, ctx);
    ctx.registry.dispatch('immortal', 'cancel', {}, ctx);
    ctx.registry.dispatch('skyeye', 'cancel', {}, ctx);
    state.armed = true; ctx.state.previewCenter = null;
    const info = tierInfo();
    ctx.addLog(ctx.bi('「雷区爆破' + info.label + '」进入瞄准：选择 ' + info.size + '×' + info.size + ' 中心格（Esc 取消）', '“Demolition ' + info.label + '” aiming: choose a ' + info.size + '×' + info.size + ' center cell (Esc to cancel)'), 'skill');
    ctx.audio.arm();
    ctx.syncAll();
  }

  function upgrade() {
    if(ctx.state.mode !== 'skill' || ctx.state.status !== 'playing' || reviveActive()) return;
    if(!canUpgrade() || state.tier >= 3 || state.armed) return;
    const fromInfo = tierInfo();
    const toTier = state.tier + 1;
    const toInfo = BOOM_TIERS[toTier];
    const oldTh = state.threshold;
    const newTh = Math.min(BOOM_MAX_THRESHOLD, oldTh + BOOM_UPGRADE_PENALTY);
    const capped = newTh >= BOOM_MAX_THRESHOLD;
    state.tier = toTier;
    state.tierUses = 0;
    state.threshold = newTh;
    state.chargeClicks = 0;
    state.armed = false;
    ctx.state.previewCenter = null;
    const upZh = capped
      ? '首次门槛 ' + newTh + ' 次安全点击（已达上限 ' + BOOM_MAX_THRESHOLD + '）'
      : '首次门槛 ' + oldTh + ' + ' + BOOM_UPGRADE_PENALTY + ' = ' + newTh + ' 次安全点击';
    const upEn = capped
      ? 'first threshold ' + newTh + ' safe clicks (at the ' + BOOM_MAX_THRESHOLD + ' cap)'
      : 'first threshold ' + oldTh + ' + ' + BOOM_UPGRADE_PENALTY + ' = ' + newTh + ' safe clicks';
    ctx.addLog(ctx.bi('「雷区爆破' + fromInfo.label + '」升级为「雷区爆破' + toInfo.label + '」：范围 ' + fromInfo.size + '×' + fromInfo.size + ' → ' + toInfo.size + '×' + toInfo.size + '；' + upZh, '“Demolition ' + fromInfo.label + '” upgraded to “Demolition ' + toInfo.label + '”: blast ' + fromInfo.size + '×' + fromInfo.size + ' → ' + toInfo.size + '×' + toInfo.size + '; ' + upEn), 'skill');
    ctx.showToast(ctx.bi('升级成功！雷区爆破' + toInfo.label + ' · ' + toInfo.size + '×' + toInfo.size + ' 爆破，首次需 ' + newTh + ' 次安全点击' + (capped ? '（已达门槛上限 ' + BOOM_MAX_THRESHOLD + '）' : ''), 'Upgrade complete! Demolition ' + toInfo.label + ' · ' + toInfo.size + '×' + toInfo.size + ' blast; first charge needs ' + newTh + ' safe clicks' + (capped ? ' (at the ' + BOOM_MAX_THRESHOLD + ' threshold cap)' : '') + '.'), 'boom', 3800);
    ctx.audio.charge();
    ctx.fx.sparkCard(ctx.dom.boomCard, ['255,179,71','255,106,92','255,230,176']);
    ctx.flashScreen('rgba(255,170,70,.26)');
    if(ctx.dom.boomCard) ctx.restartClass(ctx.dom.boomCard, 'upgrade-flash', 720);
    if(toTier === 2) ctx.registry.dispatch('sweep', 'unlockI', {}, ctx);
    if(toTier === 3) ctx.registry.dispatch('sweep', 'unlockII', {}, ctx);
    ctx.syncAll();
  }

  function execute(center) {
    if(ctx.state.status !== 'playing' || !state.armed || ctx.state.mode !== 'skill') return;
    const info = tierInfo();
    const cells = area(center, info.radius);
    let minesHit = 0, safeNew = 0, flagsCleared = 0;
    for(const i of cells){
      const c = ctx.state.cells[i];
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
    state.usedCount += 1;
    state.tierUses += 1;
    state.chargeClicks = 0;
    state.threshold = Math.min(BOOM_MAX_THRESHOLD, state.threshold + info.step);
    const reachedCap = state.threshold >= BOOM_MAX_THRESHOLD;
    ctx.state.previewCenter = null;
    ctx.state.stats.boomUsed += 1;
    ctx.state.stats.boomMines += minesHit;
    try { if(ctx.cutin) ctx.cutin.play('boom'); } catch(cutinErr) {}
    const nextTh = threshold();
    const canUp = canUpgrade();
    const nextInfo = state.tier < 3 ? BOOM_TIERS[state.tier + 1] : null;
    const capZh = reachedCap ? '（已达上限 ' + BOOM_MAX_THRESHOLD + '，不再增加）' : '';
    const capEn = reachedCap ? ' (at the ' + BOOM_MAX_THRESHOLD + ' cap; no longer increases)' : '';
    ctx.addLog(ctx.bi('雷区爆破' + info.label + ' ' + ctx.rcLabel(center) + '：' + info.size + '×' + info.size + ' 区域显形 ' + minesHit + ' 枚雷、翻开 ' + safeNew + ' 格' + (flagsCleared ? '、清除 ' + flagsCleared + ' 面旗' : '') + '；下一轮需连续 ' + nextTh + ' 次安全点击' + capZh + (canUp ? '，已可升级为雷区爆破' + nextInfo.label : ''), 'Demolition ' + info.label + ' at ' + ctx.rcLabel(center) + ': ' + info.size + '×' + info.size + ' area revealed ' + minesHit + ' mines and opened ' + safeNew + ' cells' + (flagsCleared ? ', cleared ' + flagsCleared + ' flags' : '') + '; next round needs ' + nextTh + ' consecutive safe clicks' + capEn + (canUp ? ', ready to upgrade to Demolition ' + nextInfo.label : '')), 'skill');
    ctx.showToast(ctx.bi('雷区爆破' + info.label + '！命中 ' + minesHit + ' 枚雷，安全翻开 ' + safeNew + ' 格' + (canUp ? ' · 已可升级 ' + nextInfo.label : ''), 'Demolition ' + info.label + '! Hit ' + minesHit + ' mines and safely opened ' + safeNew + ' cells' + (canUp ? ' · Ready to upgrade to ' + nextInfo.label : '')), 'boom', 3100);
    if(canUp){
      ctx.audio.charge();
      ctx.fx.sparkCard(ctx.dom.boomCard, ['255,179,71','255,106,92','255,230,176']);
    }
    const bNode = ctx.state.els[center];
    const bPoint = bNode ? ctx.fx.nodeCenter(bNode) : null;
    if(bPoint){
      ctx.fx.boomAt(bPoint.x, bPoint.y, info.label);
      ctx.flashScreen('rgba(255,170,70,.5)', bPoint.x / Math.max(1, window.innerWidth) * 100, bPoint.y / Math.max(1, window.innerHeight) * 100);
    }else{
      ctx.flashScreen('rgba(255,170,70,.5)');
    }
    if(ctx.dom.board) ctx.restartClass(ctx.dom.board, 'blast-shake', 560);
    ctx.audio.boom(minesHit);
    ctx.registry.notify('onBoomExecuted', { tier: state.tier, center, cells, minesHit, safeNew, flagsCleared }, ctx);
    ctx.afterBoardChange({ boomFx:{ area:cells, center:center } });
  }

  function pick(idx) {
    const c = ctx.state.cells[idx];
    if(!c) return;
    if(c.revealed){
      ctx.showToast(ctx.bi('请选择未清理的格子作为爆破中心', 'Pick an uncleared cell as the blast center.'), 'warn', 1900);
      ctx.pulseCell(idx);
      ctx.audio.deny();
      return;
    }
    execute(idx);
  }

  return {
    id: 'boom',
    meta: { labelZh: '雷区爆破', labelEn: 'Demolition', order: 10, modes: ['skill'], difficulties: ['hard', 'hell'] },
    getState: () => state,
    getViewState: () => ({
      armed: !!state.armed,
      ready: !!(ctx.state.mode === 'skill' && ctx.state.status === 'playing' && state.chargeClicks >= threshold()),
      tier: state.tier,
      visible: ctx.state.mode === 'skill'
    }),
    isTargeting: () => !!state.armed,
    actions: {
      toggle: () => toggle(),
      activate: () => toggle(),
      upgrade: () => upgrade(),
      target: (payload) => pick(payload.idx),
      cancel: () => {
        if(!state.armed) return false;
        state.armed = false;
        ctx.state.previewCenter = null;
        return true;
      },
      threshold: () => threshold(),
      tierInfo: (payload) => tierInfo(payload.tier),
      canUpgrade: () => canUpgrade(),
      area: (payload) => area(payload.center, payload.radius),
      advanceCharge: () => advanceCharge(),
      breakStreak: () => breakStreak(),
      applyPreview: () => applyPreview(),
      hover: (payload) => hover(payload.idx),
      clearPreview: () => clearPreview(),
      clearTransient: () => {
        if(ctx.state.previewEls && ctx.state.previewEls.length){
          for(const i of ctx.state.previewEls){ const node = ctx.state.els[i]; if(node) node.classList.remove('boom-preview','boom-center'); }
        }
        ctx.state.previewEls = [];
        ctx.state.previewCenter = null;
        state.armed = false;
      },
      exportState: () => ({
        usedCount: state.usedCount,
        chargeClicks: state.chargeClicks,
        tier: state.tier,
        tierUses: state.tierUses,
        threshold: state.threshold
      }),
      importState: (payload) => {
        const s = (payload && payload.state && typeof payload.state === 'object') ? payload.state : {};
        const int = (v, min, max, fallback) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
        const threshold = int(s.threshold, 5, BOOM_MAX_THRESHOLD, 5);
        state.usedCount = int(s.usedCount, 0, 1000000, 0);
        state.tier = int(s.tier, 1, 3, 1);
        state.tierUses = int(s.tierUses, 0, BOOM_UPGRADE_NEED, 0);
        state.threshold = threshold;
        state.chargeClicks = Math.min(int(s.chargeClicks, 0, threshold, 0), threshold);
        state.armed = false;
        ctx.state.previewCenter = null;
      }
    },
    hooks: {
      onSafeReveal: () => { advanceCharge(); },
      onRoundEnd: () => { state.armed = false; }
    },
    reset: () => {
      state.usedCount = 0;
      state.chargeClicks = 0;
      state.armed = false;
      state.tier = 1;
      state.tierUses = 0;
      state.threshold = 5;
    }
  };
}