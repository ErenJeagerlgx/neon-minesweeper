// Post-victory quiet presentation module.
// Loaded inline into the single-file game by scripts/sync-afterglow.mjs.
// The module owns only the presentation layer: trigger decision is delegated
// from the existing checkWin() victory path, and no gameplay state is mutated
// except the result-suppression flags set by the caller.

const AFTERGLOW_LS_PREFIX = 'neon-minesweeper-afterglow-v1:';
const AFTERGLOW_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const AFTERGLOW_LETTER_BLOCKS = [
  { kind: 'title', text: '致每一位突破极限的你' },
  { kind: 'lead', text: '亲爱的玩家：' },
  { kind: 'p', text: '当你看到这封信时，首先，请允许我向你说一声：恭喜你，也谢谢你。' },
  { kind: 'p', text: '你刚刚完成了一项极其艰难的挑战。在无数个未知的格子之间，你凭借自己的判断、勇气与坚持，一步步拨开迷雾，跨越雷区，最终抵达了胜利的彼岸。这不仅仅是一次游戏通关，更是你用行动证明的一件事：即使前方充满未知与困难，只要不轻言放弃，就始终有机会找到通往成功的道路。' },
  { kind: 'p', text: '其实，人生又何尝不是一场漫长的扫雷之旅？' },
  { kind: 'p', text: '我们永远无法提前知道下一个格子里藏着什么。或许是惊喜，或许是挫折；或许是一次意想不到的机遇，也可能是一段不得不独自面对的艰难时光。有时候，我们会犹豫，会犯错，会因为一次失误而感到沮丧，甚至怀疑自己是否还有继续前进的能力。' },
  { kind: 'p', text: '但请记住，真正重要的，从来不是你从未踩中过雷，而是在经历挫折之后，你依然拥有重新出发的勇气。' },
  { kind: 'p', text: '扫雷教会我们的，不只是观察、推理与判断，更是面对未知时的冷静，面对困境时的耐心，以及在看似无路可走时，依然愿意寻找答案的坚持。' },
  { kind: 'p', text: '人生没有可以提前揭晓所有答案的棋盘，也没有保证每一步都正确的攻略。但你可以像今天一样，认真对待每一次选择，坦然接受每一次失误，在一次次探索与尝试中，找到属于自己的方向。' },
  { kind: 'p', text: '最后，感谢你来到《霓虹雷区》，感谢你愿意挑战它最艰难的关卡，也感谢你将自己的时间与耐心留在这里。' },
  { kind: 'p', text: '愿你走出这片雷区之后，依然保有探索世界的勇气。' },
  { kind: 'p', text: '愿你面对人生的未知时，不畏惧、不退缩、不放弃。' },
  { kind: 'p', text: '愿你穿越生命中的重重困难，最终抵达属于自己的远方，创造属于自己的灿烂人生。' },
  { kind: 'highlight', text: '前方仍有未知，但请相信，你有能力走得更远。' },
  { kind: 'sign', text: '——《霓虹雷区》开发者 敬上' }
];

export function createAfterglow(options = {}) {
  const getIdentity = typeof options.getIdentity === 'function' ? options.getIdentity : () => 'guest';
  const getState = typeof options.getState === 'function' ? options.getState : () => null;
  const freezeScene = typeof options.freezeScene === 'function' ? options.freezeScene : () => {};
  const onFinished = typeof options.onFinished === 'function' ? options.onFinished : () => {};
  const audio = options.audio || null;

  let pending = false;
  let active = false;
  let finishing = false;
  let root = null;
  let letter = null;
  let scroll = null;
  let button = null;
  let veil = null;
  let core = null;
  let particles = [];
  let paragraphs = [];
  let animations = [];
  let timers = [];
  let ambientTimer = 0;
  let ambientStopped = false;
  let inertNodes = [];
  let previousFocus = null;
  let styleInjected = false;
  let reducedMotion = false;
  const unlockedMemory = new Set();

  function identityKey() {
    let id = 'guest';
    try {
      const value = getIdentity();
      if (value != null && String(value).trim()) id = String(value).trim();
    } catch (err) {}
    return AFTERGLOW_LS_PREFIX + id;
  }

  function isUnlocked() {
    const key = identityKey();
    if (unlockedMemory.has(key)) return true;
    try {
      return window.localStorage.getItem(key) === '1';
    } catch (err) {
      return false;
    }
  }

  function markUnlocked() {
    const key = identityKey();
    unlockedMemory.add(key);
    try {
      window.localStorage.setItem(key, '1');
    } catch (err) {}
  }

  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia(AFTERGLOW_MOTION_QUERY).matches);
    } catch (err) {
      return false;
    }
  }

  function after(ms, fn) {
    const id = window.setTimeout(() => {
      timers = timers.filter((t) => t !== id);
      if (active) fn();
    }, Math.max(0, ms));
    timers.push(id);
    return id;
  }

  function cancelTimers() {
    for (const id of timers) {
      try { window.clearTimeout(id); } catch (err) {}
    }
    timers = [];
    if (ambientTimer) {
      try { window.clearTimeout(ambientTimer); } catch (err) {}
      ambientTimer = 0;
    }
  }

  function trackAnimation(anim) {
    if (anim) animations.push(anim);
    return anim;
  }

  function playAnimation(node, frames, timing) {
    if (!node) return null;
    if (typeof node.animate === 'function') {
      try {
        const anim = node.animate(frames, timing);
        trackAnimation(anim);
        return anim;
      } catch (err) {}
    }
    const last = frames && frames.length ? frames[frames.length - 1] : null;
    if (last) {
      if (last.opacity != null) node.style.opacity = String(last.opacity);
      if (last.transform != null) node.style.transform = String(last.transform);
      if (last.filter != null) node.style.filter = String(last.filter);
    }
    return null;
  }

  function cancelAnimations() {
    for (const anim of animations) {
      try { anim.cancel(); } catch (err) {}
    }
    animations = [];
  }

  function sfxTone(freq, dur, type, vol, slideTo, delay) {
    if (!audio || typeof audio.tone !== 'function') return;
    try { audio.tone(freq, dur, type, vol, slideTo, delay || 0); } catch (err) {}
  }

  function sfxNoise(dur, vol, cutoff, delay) {
    if (!audio || typeof audio.noise !== 'function') return;
    try { audio.noise(dur, vol, cutoff, delay || 0); } catch (err) {}
  }

  function playDimSound() {
    sfxTone(523.25, 2.5, 'sine', 0.022, 392, 0);
    sfxTone(783.99, 2.3, 'sine', 0.011, 659.25, 0.28);
    sfxNoise(0.95, 0.016, 720, 0.06);
  }

  function playGatherSound() {
    const notes = [880, 1174.66, 1567.98, 2093];
    notes.forEach((freq, i) => sfxTone(freq, 0.55, i % 2 ? 'sine' : 'triangle', 0.011, null, i * 0.11));
    sfxNoise(0.38, 0.012, 2200, 0);
  }

  function playWarmChord() {
    const notes = [261.63, 329.63, 392, 523.25];
    notes.forEach((freq, i) => sfxTone(freq, 3.9, i === 3 ? 'triangle' : 'sine', 0.014, null, i * 0.13));
    sfxTone(659.25, 2.6, 'sine', 0.008, null, 0.62);
  }

  function playCloseSound() {
    sfxTone(659.25, 0.22, 'sine', 0.022, 880);
    sfxTone(987.77, 0.42, 'sine', 0.015, null, 0.11);
  }

  function startAmbient() {
    ambientStopped = false;
    const phrase = () => {
      if (!active || ambientStopped) return;
      const notes = [392, 493.88, 587.33, 783.99, 659.25];
      notes.forEach((freq, i) => sfxTone(freq, 2.4, 'sine', 0.0075, null, i * 0.56));
      sfxTone(261.63, 3.5, 'sine', 0.0065, null, 0.1);
      ambientTimer = window.setTimeout(phrase, 6400);
    };
    phrase();
  }

  function stopAmbient() {
    ambientStopped = true;
    if (ambientTimer) {
      try { window.clearTimeout(ambientTimer); } catch (err) {}
      ambientTimer = 0;
    }
  }

  function injectStyle() {
    if (styleInjected) return;
    styleInjected = true;
    if (document.getElementById('afterglow-style')) return;
    const style = document.createElement('style');
    style.id = 'afterglow-style';
    style.textContent = `
.afterglow-open{overflow:hidden!important}
.afterglow-open .toast-wrap,.afterglow-open .flash,.afterglow-open #soundPanel{opacity:0!important;visibility:hidden!important;pointer-events:none!important}
.afterglow-open .bg-grid,.afterglow-open .orb,.afterglow-open .cell,.afterglow-open .skill-card{animation-play-state:paused!important}
.afterglow-layer{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:clamp(10px,2.2vw,28px);overflow:hidden;isolation:isolate;font-family:inherit;color:#e8f8ff;pointer-events:auto}
.afterglow-veil{position:absolute;inset:0;z-index:0;opacity:0;background:radial-gradient(ellipse at 50% 46%,rgba(8,24,46,.52) 0%,rgba(3,10,24,.76) 55%,rgba(1,5,14,.9) 100%);-webkit-backdrop-filter:brightness(.52) saturate(.82);backdrop-filter:brightness(.52) saturate(.82);pointer-events:auto}
.afterglow-aurora{position:absolute;inset:-12%;z-index:1;pointer-events:none;opacity:.72;mix-blend-mode:screen;filter:blur(10px)}
.afterglow-aurora.a{background:radial-gradient(circle at 22% 30%,rgba(36,188,255,.2),transparent 40%),radial-gradient(circle at 80% 72%,rgba(255,196,110,.09),transparent 38%)}
.afterglow-aurora.b{background:radial-gradient(circle at 74% 24%,rgba(56,226,255,.13),transparent 36%),radial-gradient(circle at 18% 78%,rgba(50,130,255,.12),transparent 42%)}
.afterglow-core{position:absolute;left:50%;top:50%;z-index:2;width:7px;height:7px;margin:-3.5px 0 0 -3.5px;border-radius:50%;background:#d9fbff;box-shadow:0 0 18px 5px rgba(85,225,255,.75),0 0 70px 24px rgba(64,180,255,.28);opacity:0;pointer-events:none}
.afterglow-particle{position:absolute;left:50%;top:50%;z-index:2;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:50%;background:#8ceaff;box-shadow:0 0 10px rgba(70,220,255,.9);opacity:0;pointer-events:none}
.afterglow-letter{position:relative;z-index:3;display:flex;flex-direction:column;width:min(840px,100%);max-height:calc(100vh - clamp(20px,4.4vw,56px));max-height:calc(100dvh - clamp(20px,4.4vw,56px));opacity:0;visibility:hidden;overflow:hidden;border-radius:20px;border:1px solid rgba(100,224,255,.42);background:linear-gradient(158deg,rgba(9,24,44,.93) 0%,rgba(5,15,31,.95) 48%,rgba(4,11,25,.97) 100%);box-shadow:0 0 0 1px rgba(255,211,140,.12),0 34px 110px rgba(0,0,0,.7),inset 0 0 70px rgba(44,184,255,.07),0 0 64px rgba(46,194,255,.18);-webkit-backdrop-filter:blur(16px) saturate(1.12);backdrop-filter:blur(16px) saturate(1.12);pointer-events:auto}
.afterglow-letter::before{content:"";position:absolute;left:12%;right:12%;top:0;height:1px;background:linear-gradient(90deg,transparent,rgba(104,230,255,.9),rgba(255,212,143,.9),rgba(104,230,255,.9),transparent);box-shadow:0 0 18px rgba(80,220,255,.55);pointer-events:none;z-index:4}
.afterglow-letter::after{content:"";position:absolute;inset:10px;border-radius:13px;border:1px solid rgba(116,226,255,.1);pointer-events:none;z-index:4}
.afterglow-scroll{position:relative;z-index:2;flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:clamp(26px,4.1vh,44px) clamp(22px,5.2vw,58px) 12px;scrollbar-width:thin;scrollbar-color:rgba(96,222,255,.46) transparent}
.afterglow-scroll::-webkit-scrollbar{width:6px}
.afterglow-scroll::-webkit-scrollbar-thumb{background:rgba(96,222,255,.4);border-radius:99px}
.afterglow-ornament{display:flex;align-items:center;justify-content:center;gap:14px;margin:0 auto 18px;color:rgba(255,216,148,.86);font-size:12px;letter-spacing:.3em}
.afterglow-ornament i{display:block;width:min(120px,22vw);height:1px;background:linear-gradient(90deg,transparent,rgba(112,228,255,.55))}
.afterglow-ornament i:last-child{background:linear-gradient(90deg,rgba(112,228,255,.55),transparent)}
.afterglow-content{max-width:700px;margin:0 auto}
.afterglow-title{margin:0 0 26px;text-align:center;font-size:clamp(22px,2.5vw,32px);font-weight:650;letter-spacing:.12em;line-height:1.4;color:#f3fdff;text-shadow:0 0 26px rgba(82,220,255,.42),0 0 8px rgba(130,235,255,.34)}
.afterglow-block{margin:0 0 1.04em;color:rgba(226,245,255,.88);font-size:clamp(14.5px,.38vw + 13px,16.5px);line-height:1.94;letter-spacing:.015em;text-align:justify;text-justify:inter-ideograph;word-break:break-word}
.afterglow-lead{margin:0 0 1.1em;color:rgba(242,253,255,.97);font-size:clamp(15.5px,.4vw + 14px,17.5px);letter-spacing:.04em}
.afterglow-highlight{margin:1.55em 0 1.2em;padding:13px 16px;border-radius:11px;border:1px solid rgba(255,213,146,.24);background:linear-gradient(180deg,rgba(255,206,126,.07),rgba(255,206,126,.025));color:#fff2d9;font-size:clamp(15px,.42vw + 13.5px,17px);font-weight:650;line-height:1.75;letter-spacing:.045em;text-align:center;text-shadow:0 0 18px rgba(255,202,124,.22)}
.afterglow-sign{margin:1.5em 0 .2em;text-align:right;color:rgba(255,226,176,.92);font-size:clamp(14px,.32vw + 13px,15.5px);letter-spacing:.06em}
.afterglow-actions{position:relative;z-index:3;flex:0 0 auto;padding:10px clamp(18px,4vw,40px) clamp(18px,2.6vh,26px);text-align:center;background:linear-gradient(180deg,rgba(5,15,31,0),rgba(5,15,31,.88) 38%)}
.afterglow-btn{appearance:none;-webkit-appearance:none;min-height:48px;padding:0 34px;border-radius:999px;border:1px solid rgba(124,232,255,.64);background:linear-gradient(180deg,rgba(21,78,108,.56),rgba(7,28,48,.74));color:#e8fbff;font:inherit;font-size:15px;font-weight:600;letter-spacing:.15em;cursor:pointer;opacity:0;visibility:hidden;box-shadow:inset 0 0 0 1px rgba(255,213,146,.12),0 0 28px rgba(42,202,255,.18);-webkit-tap-highlight-color:transparent}
.afterglow-btn:hover:not(:disabled),.afterglow-btn:focus-visible{outline:none;border-color:rgba(255,224,166,.82);color:#fff8e8;box-shadow:inset 0 0 0 1px rgba(255,224,166,.18),0 0 34px rgba(66,216,255,.32),0 0 20px rgba(255,206,130,.16)}
.afterglow-btn:disabled{cursor:default}
.afterglow-btn.is-visible{visibility:visible;opacity:1}
@media (max-width:720px){
  .afterglow-layer{padding:8px}
  .afterglow-letter{width:100%;border-radius:16px;max-height:calc(100vh - 16px);max-height:calc(100dvh - 16px)}
  .afterglow-scroll{padding:24px 20px 10px}
  .afterglow-title{margin-bottom:20px;font-size:24px;letter-spacing:.09em}
  .afterglow-block{font-size:15px;line-height:1.82;margin-bottom:1em}
  .afterglow-lead{font-size:16px}
  .afterglow-highlight{font-size:15.5px;padding:12px 12px;margin:1.35em 0 1.1em}
  .afterglow-sign{font-size:14.5px;margin-top:1.35em}
  .afterglow-actions{padding:8px 18px 18px}
  .afterglow-btn{width:100%;max-width:320px;padding:0 20px;font-size:15px}
}
@media (max-height:620px){
  .afterglow-layer{padding:6px}
  .afterglow-letter{max-height:calc(100vh - 12px);max-height:calc(100dvh - 12px);border-radius:14px}
  .afterglow-scroll{padding-top:20px;padding-bottom:8px}
  .afterglow-ornament{margin-bottom:10px}
  .afterglow-title{margin-bottom:15px;font-size:21px}
  .afterglow-block{font-size:14px;line-height:1.72;margin-bottom:.85em}
  .afterglow-lead{font-size:15px}
  .afterglow-highlight{font-size:14.5px;padding:10px 12px;margin:1.1em 0 .9em}
  .afterglow-sign{margin-top:1.1em}
  .afterglow-actions{padding:6px 16px 12px}
  .afterglow-btn{min-height:44px}
}
@media (prefers-reduced-motion:reduce){
  .afterglow-layer,.afterglow-letter,.afterglow-btn{scroll-behavior:auto}
}
`;
    (document.head || document.documentElement).appendChild(style);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function buildLayer() {
    const layer = el('div', 'afterglow-layer');
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-labelledby', 'afterglowTitle');
    layer.setAttribute('aria-hidden', 'true');
    layer.dataset.phase = 'silence';

    veil = el('div', 'afterglow-veil');
    const auroraA = el('div', 'afterglow-aurora a');
    const auroraB = el('div', 'afterglow-aurora b');
    auroraA.setAttribute('aria-hidden', 'true');
    auroraB.setAttribute('aria-hidden', 'true');
    core = el('div', 'afterglow-core');
    core.setAttribute('aria-hidden', 'true');

    letter = el('article', 'afterglow-letter');
    letter.tabIndex = -1;

    scroll = el('div', 'afterglow-scroll');
    const content = el('div', 'afterglow-content');
    const ornament = el('div', 'afterglow-ornament');
    ornament.setAttribute('aria-hidden', 'true');
    ornament.innerHTML = '<i></i><span>✦</span><i></i>';
    content.appendChild(ornament);

    paragraphs = [];
    for (const item of AFTERGLOW_LETTER_BLOCKS) {
      if (item.kind === 'title') {
        const title = el('h2', 'afterglow-title', item.text);
        title.id = 'afterglowTitle';
        content.appendChild(title);
        paragraphs.push(title);
      } else {
        const cls = item.kind === 'lead' ? 'afterglow-block afterglow-lead'
          : item.kind === 'highlight' ? 'afterglow-block afterglow-highlight'
          : item.kind === 'sign' ? 'afterglow-block afterglow-sign'
          : 'afterglow-block';
        const p = el('p', cls, item.text);
        content.appendChild(p);
        paragraphs.push(p);
      }
    }
    scroll.appendChild(content);
    scroll.scrollTop = 0;

    const actions = el('div', 'afterglow-actions');
    button = el('button', 'afterglow-btn', '珍藏这份寄语');
    button.type = 'button';
    button.disabled = true;
    button.setAttribute('aria-label', '珍藏这份寄语');
    button.addEventListener('click', (event) => {
      event.preventDefault();
      finish();
    });
    actions.appendChild(button);

    letter.appendChild(scroll);
    letter.appendChild(actions);
    layer.appendChild(veil);
    layer.appendChild(auroraA);
    layer.appendChild(auroraB);
    layer.appendChild(core);
    layer.appendChild(letter);
    root = layer;
    return layer;
  }

  function setInert(on) {
    if (on) {
      const selectors = ['.topbar', 'main.layout', '.site-foot'];
      inertNodes = [];
      for (const selector of selectors) {
        const node = document.querySelector(selector);
        if (!node) continue;
        inertNodes.push({ node, inert: !!node.inert, ariaHidden: node.getAttribute('aria-hidden') });
        try { node.inert = true; } catch (err) {}
        node.setAttribute('aria-hidden', 'true');
      }
      document.body.classList.add('afterglow-open');
    } else {
      for (const entry of inertNodes) {
        try { entry.node.inert = entry.inert; } catch (err) {}
        if (entry.ariaHidden == null) entry.node.removeAttribute('aria-hidden');
        else entry.node.setAttribute('aria-hidden', entry.ariaHidden);
      }
      inertNodes = [];
      document.body.classList.remove('afterglow-open');
    }
  }

  function spawnParticles() {
    particles = [];
    if (!root || reducedMotion) return;
    const offsets = [
      [-210, -96], [186, -142], [-146, 138], [232, 62], [-82, -186], [112, 182],
      [-252, 44], [268, -72], [-32, 214], [64, -228], [154, -42], [-188, -22]
    ];
    for (let i = 0; i < offsets.length; i++) {
      const dot = el('i', 'afterglow-particle');
      dot.setAttribute('aria-hidden', 'true');
      root.appendChild(dot);
      particles.push(dot);
      const [dx, dy] = offsets[i];
      const dur = 1020 + (i % 4) * 110;
      const delay = (i % 6) * 55;
      playAnimation(dot, [
        { opacity: 0, transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.55)' },
        { opacity: 0.85, offset: 0.42, transform: 'translate(' + (dx * 0.35) + 'px,' + (dy * 0.35) + 'px) scale(.9)' },
        { opacity: 0, transform: 'translate(' + (dx * 0.04) + 'px,' + (dy * 0.04) + 'px) scale(.18)' }
      ], { duration: reducedMotion ? 1 : dur, delay: reducedMotion ? 0 : delay, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'both' });
    }
  }

  function revealParagraphs() {
    const step = reducedMotion ? 0 : 86;
    const base = reducedMotion ? 0 : 360;
    paragraphs.forEach((node, i) => {
      if (reducedMotion) {
        node.style.opacity = '1';
        node.style.transform = 'none';
        return;
      }
      playAnimation(node, [
        { opacity: 0, transform: 'translateY(12px)' },
        { opacity: 1, transform: 'translateY(0)' }
      ], { duration: 520, delay: base + i * step, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'both' });
    });
    const readyDelay = reducedMotion ? 180 : base + Math.max(0, paragraphs.length - 1) * step + 560;
    after(readyDelay, showButton);
  }

  function showButton() {
    if (!active || !button) return;
    button.disabled = false;
    button.classList.add('is-visible');
    if (reducedMotion) {
      button.style.opacity = '1';
      button.style.transform = 'none';
      button.style.visibility = 'visible';
      return;
    }
    playAnimation(button, [
      { opacity: 0, transform: 'translateY(9px)' },
      { opacity: 1, transform: 'translateY(0)' }
    ], { duration: 560, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'both' });
  }

  function revealLetter() {
    if (!active || !root) return;
    root.dataset.phase = 'gather';
    root.setAttribute('aria-hidden', 'false');
    letter.style.visibility = 'visible';
    if (reducedMotion) {
      playAnimation(letter, [
        { opacity: 0 },
        { opacity: 1 }
      ], { duration: 280, easing: 'ease-out', fill: 'both' });
      revealParagraphs();
      return;
    }
    playAnimation(core, [
      { opacity: 0, transform: 'scale(.25)' },
      { opacity: 1, offset: 0.4, transform: 'scale(1.75)' },
      { opacity: 0, transform: 'scale(.4)' }
    ], { duration: 900, easing: 'ease-out', fill: 'both' });
    spawnParticles();
    playAnimation(letter, [
      { opacity: 0, transform: 'scale(.945) translateY(8px)', filter: 'blur(16px)' },
      { opacity: 0.55, offset: 0.56, transform: 'scale(.985) translateY(2px)', filter: 'blur(5px)' },
      { opacity: 1, transform: 'scale(1) translateY(0)', filter: 'blur(0)' }
    ], { duration: 980, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'both' });
    after(760, revealParagraphs);
  }

  function initAudio() {
    if (!audio) return;
    try { if (typeof audio.pauseMusic === 'function') audio.pauseMusic(); } catch (err) {}
    playDimSound();
  }

  function cleanupScene() {
    cancelTimers();
    stopAmbient();
    cancelAnimations();
    if (root && root.parentNode) root.parentNode.removeChild(root);
    root = null; letter = null; scroll = null; button = null; veil = null; core = null;
    particles = []; paragraphs = [];
    setInert(false);
    if (previousFocus && typeof previousFocus.focus === 'function') {
      try { previousFocus.focus({ preventScroll: true }); } catch (err) {}
    }
    previousFocus = null;
  }

  function start() {
    if (active) return;
    active = true;
    finishing = false;
    reducedMotion = prefersReducedMotion();
    const state = getState();
    if (state) {
      state.resultDismissed = true;
      state.resultBlocked = true;
    }
    try { freezeScene(); } catch (err) {}
    injectStyle();
    previousFocus = document.activeElement;
    buildLayer();
    document.body.appendChild(root);
    setInert(true);
    try { letter.focus({ preventScroll: true }); } catch (err) {}
    initAudio();

    const silence = reducedMotion ? 160 : 620;
    const dim = reducedMotion ? 360 : 1880;

    after(silence, () => {
      if (!active || !root) return;
      root.dataset.phase = 'dim';
      playAnimation(veil, [{ opacity: 0 }, { opacity: 1 }], {
        duration: dim, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'both'
      });
      if (!reducedMotion) {
        playAnimation(document.querySelector('.afterglow-aurora.a'), [
          { opacity: 0.28, transform: 'scale(.94)' },
          { opacity: 0.68, transform: 'scale(1.02)' }
        ], { duration: 6800, iterations: 2, direction: 'alternate', easing: 'ease-in-out' });
        playAnimation(document.querySelector('.afterglow-aurora.b'), [
          { opacity: 0.2, transform: 'scale(1.04)' },
          { opacity: 0.56, transform: 'scale(.96)' }
        ], { duration: 7600, iterations: 2, direction: 'alternate', easing: 'ease-in-out' });
      }
    });
    after(silence + dim, () => {
      if (!active) return;
      playGatherSound();
      revealLetter();
      playWarmChord();
      after(reducedMotion ? 380 : 1500, startAmbient);
    });
  }

  function finish() {
    if (!active || finishing) return;
    finishing = true;
    const state = getState();
    if (button) {
      button.disabled = true;
      button.classList.remove('is-visible');
    }
    markUnlocked();
    stopAmbient();
    playCloseSound();
    const reduce = reducedMotion || prefersReducedMotion();
    const letterMs = reduce ? 260 : 680;
    const veilMs = reduce ? 360 : 1120;
    if (letter) {
      playAnimation(letter, [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 0, transform: 'scale(.985) translateY(-8px)' }
      ], { duration: letterMs, easing: 'ease-in', fill: 'both' });
    }
    if (veil) {
      playAnimation(veil, [{ opacity: 1 }, { opacity: 0 }], {
        duration: veilMs, easing: 'ease-out', fill: 'both'
      });
    }
    after(reduce ? 420 : 1180, () => {
      cleanupScene();
      active = false;
      finishing = false;
      if (state && state.soundOn && audio && typeof audio.startMusic === 'function') {
        try { audio.startMusic(); } catch (err) {}
      }
      try { onFinished(); } catch (err) {}
    });
  }

  function abort() {
    pending = false;
    if (!active) return;
    cleanupScene();
    active = false;
    finishing = false;
    const state = getState();
    if (state && state.soundOn && audio && typeof audio.startMusic === 'function') {
      try { audio.startMusic(); } catch (err) {}
    }
  }

  function handleKey(event) {
    if (!active || !event) return;
    const key = event.key;
    if (key === 'Tab') {
      event.preventDefault();
      if (button && !button.disabled) {
        try { button.focus({ preventScroll: true }); } catch (err) {}
      } else if (letter) {
        try { letter.focus({ preventScroll: true }); } catch (err) {}
      }
      return;
    }
    if (key === 'Escape') {
      event.preventDefault();
      return;
    }
    if (!scroll) return;
    const targetTag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
    if (targetTag === 'button' && (key === 'Enter' || key === ' ')) return;
    if (key === 'ArrowDown' || key === 'PageDown' || key === ' ' || key === 'ArrowUp' || key === 'PageUp' || key === 'Home' || key === 'End') {
      event.preventDefault();
      const page = Math.max(120, scroll.clientHeight * 0.82);
      if (key === 'ArrowDown') scroll.scrollTop += 44;
      else if (key === 'ArrowUp') scroll.scrollTop -= 44;
      else if (key === 'PageDown' || key === ' ') scroll.scrollTop += page;
      else if (key === 'PageUp') scroll.scrollTop -= page;
      else if (key === 'Home') scroll.scrollTop = 0;
      else if (key === 'End') scroll.scrollTop = scroll.scrollHeight;
    }
  }

  function prepareVictory(state) {
    if (pending || active) return false;
    if (!state) return false;
    if (state.mode !== 'skill' || state.difficulty !== 'hell' || state.size !== 'xxl') return false;
    if (state.status !== 'won') return false;
    if (isUnlocked()) return false;
    pending = true;
    return true;
  }

  function beginIfPending() {
    if (!pending) return false;
    pending = false;
    if (active) return true;
    start();
    return true;
  }

  return {
    prepareVictory,
    beginIfPending,
    isPending() { return pending; },
    isActive() { return active; },
    isUnlocked,
    finish,
    abort,
    handleKey
  };
}