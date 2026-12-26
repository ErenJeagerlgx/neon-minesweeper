// 技能：天眼窥视（技能模式专属 · 雷区爆破III 联动）
// 独立技能模块：每使用 3 次雷区爆破III 获得 1 次；任选棋盘任意 3×3 区域，雷位闪烁 3 秒后恢复原样。
// 只读取雷位并做临时视觉提示，不改变棋盘格状态、不触发踩雷或结算。
function createSkyEyeSkill(ctx) {
  const NEED = 3;
  const RADIUS = 1;
  const FLASH_MS = 3000;
  const state = {
    progress: 0,
    charge: 0,
    armed: false,
    active: false,
    hoverIdx: null,
    previewEls: [],
    flashCells: [],
    flashSet: new Set(),
    timerId: 0,
    scanTimerId: 0,
    scanEl: null,
    flashAnims: [],
    totalUses: 0,
    expiresAt: 0
  };

  function eligible() {
    return ctx.state.mode === 'skill';
  }

  function inRound() {
    return eligible() && ctx.state.status === 'playing';
  }

  function area(center) {
    const rows = ctx.state.rows, cols = ctx.state.cols;
    const out = [];
    if(center == null || center < 0 || center >= rows * cols) return out;
    const cr = Math.floor(center / cols), cc = center % cols;
    for(let r = Math.max(0, cr - RADIUS); r <= Math.min(rows - 1, cr + RADIUS); r++){
      for(let c = Math.max(0, cc - RADIUS); c <= Math.min(cols - 1, cc + RADIUS); c++){
        out.push(r * cols + c);
      }
    }
    return out;
  }

  function clearPreviewClasses() {
    if(state.previewEls && state.previewEls.length){
      for(const i of state.previewEls){
        const node = ctx.state.els[i];
        if(node) node.classList.remove('skyeye-preview', 'skyeye-center');
      }
    }
    state.previewEls = [];
  }

  function applyPreview() {
    clearPreviewClasses();
    if(!state.armed || ctx.state.status !== 'playing' || state.hoverIdx == null) return;
    const cells = area(state.hoverIdx);
    if(!cells.length) return;
    for(const j of cells){
      const node = ctx.state.els[j];
      if(!node) continue;
      node.classList.add('skyeye-preview');
    }
    const centerNode = ctx.state.els[state.hoverIdx];
    if(centerNode) centerNode.classList.add('skyeye-center');
    state.previewEls = cells;
  }

  function hover(idx) {
    if(!state.armed) return false;
    if(typeof idx !== 'number' || idx < 0 || idx >= ctx.state.rows * ctx.state.cols) return false;
    if(state.hoverIdx === idx) return true;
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

  function clearFlashDom() {
    if(state.timerId){ clearTimeout(state.timerId); state.timerId = 0; }
    if(state.scanTimerId){ clearTimeout(state.scanTimerId); state.scanTimerId = 0; }
    if(state.scanEl && state.scanEl.parentNode) state.scanEl.parentNode.removeChild(state.scanEl);
    state.scanEl = null;
    for(const anim of state.flashAnims){ try{ anim.cancel(); }catch(err){} }
    state.flashAnims = [];
    state.flashCells = [];
    state.flashSet = new Set();
    state.expiresAt = 0;
  }

  function finishFlash(quiet) {
    const wasActive = state.active;
    clearFlashDom();
    state.active = false;
    if(!wasActive) return;
    if(!quiet){
      ctx.addLog(ctx.bi('「天眼窥视」效果结束：闪烁区域已恢复原样', '“Sky Eye” effect ended: the flashing area is restored'), 'info');
    }
    ctx.syncAll();
  }

  function unlockFromBoom() {
    if(state.charge >= 1) return; // 已就绪时继续使用雷区爆破III 不叠层
    state.progress += 1;
    if(state.progress < NEED){
      ctx.addLog(ctx.bi('「天眼窥视」充能 ' + state.progress + '/' + NEED + '：再使用 ' + (NEED - state.progress) + ' 次雷区爆破III 即可激活', '“Sky Eye” charge ' + state.progress + '/' + NEED + ': use Demolition III ' + (NEED - state.progress) + ' more time(s) to activate'), 'skill');
      return;
    }
    state.progress = NEED;
    state.charge = 1;
    ctx.addLog(ctx.bi('「天眼窥视」已激活：点击技能后任选任意 3×3 区域，雷位将闪烁提示 3 秒', '“Sky Eye” activated: click the skill, then pick any 3×3 area; mines flash for 3 seconds'), 'skill');
    ctx.showToast(ctx.bi('天眼窥视已就绪！任选 3×3 区域扫描地雷位置', 'Sky Eye ready! Pick any 3×3 area to scan for mines'), 'skyeye', 3000);
    ctx.audio.charge();
    ctx.fx.sparkCard(ctx.dom.skyEyeCard, ['158,247,255', '196,181,253', '255,143,224']);
    if(ctx.dom.skyEyeCard) ctx.restartClass(ctx.dom.skyEyeCard, 'unlock-flash', 820);
  }

  function toggle() {
    if(!inRound() || reviveActive()) return;
    if(state.armed){
      state.armed = false;
      state.hoverIdx = null;
      clearPreviewClasses();
      ctx.audio.click();
      ctx.syncAll();
      return;
    }
    if(state.charge < 1) return;
    if(ctx.state.flagMode){
      ctx.showToast(ctx.bi('标记模式中无法发动技能，请先按 F 或点击「标记模式」退出', 'Can’t use skills in Flag Mode. Press F or click “Flag Mode” to exit first.'), 'warn', 2200);
      ctx.audio.deny(); return;
    }
    ctx.registry.dispatch('boom', 'cancel', {}, ctx);
    ctx.registry.dispatch('sweep', 'cancel', {}, ctx);
    ctx.registry.dispatch('guess', 'cancel', {}, ctx);
    ctx.registry.dispatch('immortal', 'cancel', {}, ctx);
    state.armed = true;
    state.hoverIdx = null;
    clearPreviewClasses();
    ctx.addLog(ctx.bi('「天眼窥视」进入瞄准：任选棋盘上任意一格作为 3×3 区域中心（Esc 取消）', '“Sky Eye” aiming: pick any cell on the board as the center of a 3×3 area (Esc to cancel)'), 'skill');
    ctx.audio.arm();
    ctx.syncAll();
  }

  function spawnScanOverlay(cells) {
    if(typeof document === 'undefined' || !document.body || !cells.length) return;
    let minL = Infinity, minT = Infinity, maxR = -Infinity, maxB = -Infinity;
    for(const i of cells){
      const node = ctx.state.els[i];
      if(!node) continue;
      const r = node.getBoundingClientRect();
      if(!r.width || !r.height) continue;
      minL = Math.min(minL, r.left); minT = Math.min(minT, r.top);
      maxR = Math.max(maxR, r.right); maxB = Math.max(maxB, r.bottom);
    }
    if(!Number.isFinite(minL) || !Number.isFinite(minT)) return;
    const overlay = document.createElement('div');
    overlay.className = 'skyeye-scan';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.left = (minL - 4) + 'px';
    overlay.style.top = (minT - 4) + 'px';
    overlay.style.width = (maxR - minL + 8) + 'px';
    overlay.style.height = (maxB - minT + 8) + 'px';
    const line = document.createElement('span');
    line.className = 'skyeye-scan-line';
    overlay.appendChild(line);
    document.body.appendChild(overlay);
    state.scanEl = overlay;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(typeof overlay.animate === 'function' && !reduced){
      overlay.animate([
        { opacity: 0, transform: 'scale(.92)' },
        { opacity: 1, transform: 'scale(1)', offset: .16 },
        { opacity: 1, transform: 'scale(1)', offset: .68 },
        { opacity: 0, transform: 'scale(1.035)' }
      ], { duration: 1200, easing: 'ease-out' });
      if(typeof line.animate === 'function'){
        line.animate([
          { transform: 'translateY(0)', opacity: .15 },
          { transform: 'translateY(' + Math.max(0, maxB - minT) + 'px)', opacity: 1 }
        ], { duration: 480, iterations: 2, easing: 'ease-in-out' });
      }
    }
    state.scanTimerId = setTimeout(() => {
      state.scanTimerId = 0;
      if(state.scanEl === overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if(state.scanEl === overlay) state.scanEl = null;
    }, 1280);
  }

  function startFlashAnims() {
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(reduced || typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') return;
    state.flashCells.forEach((idx, order) => {
      const node = ctx.state.els[idx];
      if(!node || typeof node.animate !== 'function') return;
      const anim = node.animate([
        { filter: 'brightness(1)', boxShadow: 'inset 0 0 0 2px rgba(214,251,255,.7), 0 0 15px rgba(124,247,255,.55)' },
        { filter: 'brightness(1.55)', boxShadow: 'inset 0 0 0 2px rgba(255,234,255,.98), 0 0 28px rgba(255,86,160,.95), 0 0 38px rgba(124,247,255,.7)' }
      ], {
        duration: 390,
        delay: Math.min(order, 8) * 35,
        iterations: 7,
        direction: 'alternate',
        easing: 'ease-in-out',
        fill: 'both'
      });
      state.flashAnims.push(anim);
    });
  }

  function execute(center) {
    if(!inRound() || !state.armed || state.charge < 1) return;
    const cells = area(center);
    if(!cells.length) return;
    const mines = cells.filter((i) => ctx.state.cells[i] && ctx.state.cells[i].mine);
    clearFlashDom();
    state.armed = false;
    state.hoverIdx = null;
    clearPreviewClasses();
    state.charge = 0;
    state.progress = 0;
    state.totalUses += 1;
    state.active = true;
    state.flashCells = mines.slice();
    state.flashSet = new Set(mines);
    state.expiresAt = Date.now() + FLASH_MS;
    ctx.syncAll();
    startFlashAnims();
    spawnScanOverlay(cells);
    try { if(ctx.cutin) ctx.cutin.play('skyeye'); } catch(cutinErr) {}

    const centerNode = ctx.state.els[center];
    const point = centerNode ? ctx.fx.nodeCenter(centerNode) : null;
    if(point) ctx.fx.floatText(point.x, point.y - 16, ctx.bi('天眼窥视', 'Sky Eye'), '#aef8ff', 22);
    ctx.flashScreen('rgba(124,247,255,.22)');
    if(ctx.dom.board) ctx.restartClass(ctx.dom.board, 'sweep-shake', 520);
    ctx.fx.sparkCard(ctx.dom.skyEyeCard, ['158,247,255', '196,181,253', '255,143,224']);
    ctx.audio.tone(760, .12, 'sine', .045);
    ctx.audio.tone(1140, .2, 'triangle', .035);

    if(mines.length){
      ctx.addLog(ctx.bi('「天眼窥视」扫描 ' + ctx.rcLabel(center) + ' 周围 3×3：发现 ' + mines.length + ' 枚雷位，闪烁提示 3 秒后恢复原样', '“Sky Eye” scanned the 3×3 area around ' + ctx.rcLabel(center) + ': ' + mines.length + ' mine(s) found; flashes for 3 seconds, then restores'), 'skill');
      ctx.showToast(ctx.bi('天眼窥视：发现 ' + mines.length + ' 枚雷位，3 秒后恢复原样', 'Sky Eye: ' + mines.length + ' mine(s) found — restores in 3 seconds'), 'skyeye', 3000);
    }else{
      ctx.addLog(ctx.bi('「天眼窥视」扫描 ' + ctx.rcLabel(center) + ' 周围 3×3：未发现地雷，3 秒后恢复原样', '“Sky Eye” scanned the 3×3 area around ' + ctx.rcLabel(center) + ': no mines found; restores in 3 seconds'), 'skill');
      ctx.showToast(ctx.bi('天眼窥视：区域内未发现地雷', 'Sky Eye: no mines found in this area'), 'skyeye', 2600);
    }
    state.timerId = setTimeout(() => {
      state.timerId = 0;
      finishFlash(false);
    }, FLASH_MS);
  }

  return {
    id: 'skyeye',
    meta: { labelZh: '天眼窥视', labelEn: 'Sky Eye', order: 25, modes: ['skill'], difficulties: ['hard', 'hell'], need: NEED },
    getState: () => state,
    getViewState: () => ({
      visible: ctx.state.mode === 'skill',
      armed: !!state.armed,
      active: !!state.active,
      ready: !!(inRound() && state.charge >= 1),
      charge: state.charge,
      progress: state.progress,
      need: NEED,
      flashCount: state.flashCells.length,
      totalUses: state.totalUses
    }),
    isTargeting: () => !!state.armed,
    actions: {
      toggle: () => toggle(),
      activate: () => toggle(),
      cancel: () => {
        if(!state.armed) return false;
        state.armed = false;
        state.hoverIdx = null;
        clearPreviewClasses();
        return true;
      },
      target: (payload) => {
        if(!state.armed) return false;
        execute(payload.idx);
      },
      area: (payload) => area(payload.center),
      applyPreview: () => applyPreview(),
      hover: (payload) => hover(payload.idx),
      clearHover: () => clearHover(),
      clearTransient: () => {
        clearPreviewClasses();
        state.armed = false;
        state.hoverIdx = null;
        clearFlashDom();
        state.active = false;
      },
      exportState: () => ({
        progress: state.charge >= 1 ? NEED : state.progress,
        charge: state.charge >= 1 ? 1 : 0,
        totalUses: state.totalUses
      }),
      importState: (payload) => {
        const s = (payload && payload.state && typeof payload.state === 'object') ? payload.state : {};
        const int = (v, min, max, fallback) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
        clearPreviewClasses();
        clearFlashDom();
        state.armed = false;
        state.hoverIdx = null;
        state.active = false;
        const charge = int(s.charge, 0, 1, 0);
        state.charge = charge;
        state.progress = charge ? NEED : int(s.progress, 0, NEED - 1, 0);
        state.totalUses = int(s.totalUses, 0, 1000000, 0);
      }
    },
    hooks: {
      onBoomExecuted: (payload) => {
        if(!payload || payload.tier !== 3) return;
        if(!eligible()) return;
        unlockFromBoom();
      },
      onRoundEnd: () => {
        state.armed = false;
        state.hoverIdx = null;
        clearPreviewClasses();
        clearFlashDom();
        state.active = false;
      }
    },
    reset: () => {
      clearPreviewClasses();
      clearFlashDom();
      state.active = false;
      state.armed = false;
      state.hoverIdx = null;
      state.progress = 0;
      state.charge = 0;
      state.totalUses = 0;
    }
  };
}