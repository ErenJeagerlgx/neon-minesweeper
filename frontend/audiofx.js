/*
 * AudioFX 独立音效与背景音乐模块源（唯一事实来源）
 * ------------------------------------------------------------
 * 该文件是《霓虹雷区》全部 WebAudio 合成音效与原创背景音乐的唯一源码。
 * scripts/sync-audiofx.mjs 会去掉首行 export 后，将其注入根 index.html 的主 IIFE
 * （生成 `const AudioFX = createAudioFX({ isEnabled: () => S.soundOn });`），
 * 从而保持：
 *   - 单文件 index.html 直接用 file:// 打开，零额外网络请求；
 *   - 不新增任何 window 全局变量；
 *   - 原 `AudioFX` 对象的方法名、参数、调用时序与固定音量/包络参数完全不变。
 *
 * 对外接口（与 3.3.0 内联对象逐项兼容）：
 *   createAudioFX({ isEnabled }) -> AudioFX
 *   - isEnabled: () => boolean，是否允许创建/操作 AudioContext（当前映射 S.soundOn）
 *   - 可读写属性 ctx：当前 AudioContext（可由测试重置为 null）
 *   - 方法：getCtx, tone, noise, click, flag, reveal, arm, boom, defuse, guessSafe,
 *           immortalArm, rebirth, reviveCharge, revive, charge, sweep, win, lose, deny
 *   - 音量与音乐：getVolumes / setVolumes（master 全局、sfx 音效、music 音乐，0..1）、
 *           setEnabled、startMusic、pauseMusic、stopMusic、getMusicState
 *
 * 背景音乐《霓虹脉冲 / Neon Pulse》为原创 16 小节循环（96 BPM，A 小调）：
 * Am–F–C–G / Am–F–C–Em / F–G–Am–Am / F–G–C–E，
 * 由铺底和弦、八分音符琶音、低音脉冲、主旋律与轻量鼓组构成，全部实时合成。
 *
 * 依赖约束：仅允许依赖传入的 isEnabled 与浏览器 WebAudio API；
 * 不访问 DOM / S / T / FX / Cloud / localStorage，不定义全局变量。
 */
export function createAudioFX(options = {}) {
  const isEnabled = typeof options.isEnabled === 'function' ? options.isEnabled : () => true;
  let ctx = null;
  let masterVolume = 1;
  let sfxVolume = 1;
  let musicVolume = 0.55;

  // 背景音乐运行状态
  let musicRequested = false;
  let musicTimer = null;
  let musicGain = null;
  let musicCtx = null;
  let musicNoise = null;
  let musicNoiseCtx = null;
  let musicStep = 0;
  let musicNextTime = 0;

  const BGM_BPM = 96;
  const BGM_STEP = 60 / BGM_BPM / 4;
  const BGM_BARS = 16;
  const BGM_STEPS = BGM_BARS * 16;
  // 16 小节和弦进行（A 小调）：Am F C G | Am F C Em | F G Am Am | F G C E
  const BGM_CHORDS = [
    { root: 45, notes: [57, 60, 64, 69] },
    { root: 41, notes: [53, 57, 60, 65] },
    { root: 48, notes: [52, 55, 60, 64] },
    { root: 43, notes: [50, 55, 59, 62] },
    { root: 45, notes: [57, 60, 64, 69] },
    { root: 41, notes: [53, 57, 60, 65] },
    { root: 48, notes: [52, 55, 60, 64] },
    { root: 40, notes: [52, 55, 59, 64] },
    { root: 41, notes: [53, 57, 60, 65] },
    { root: 43, notes: [50, 55, 59, 62] },
    { root: 45, notes: [57, 60, 64, 69] },
    { root: 45, notes: [57, 60, 64, 69] },
    { root: 41, notes: [53, 57, 60, 65] },
    { root: 43, notes: [50, 55, 59, 62] },
    { root: 48, notes: [52, 55, 60, 64] },
    { root: 40, notes: [52, 56, 59, 64] }
  ];
  // 原创主旋律：每小节 [起始 16 分步, MIDI 音高, 持续 16 分步]
  const BGM_LEAD = [
    [[0,69,4],[4,72,2],[6,76,6],[12,74,2],[14,72,2]],
    [[0,69,4],[4,72,2],[6,77,6],[12,76,2],[14,72,2]],
    [[0,67,4],[4,72,2],[6,76,4],[10,79,4],[14,76,2]],
    [[0,74,6],[6,71,2],[8,67,4],[12,71,2],[14,74,2]],
    [[0,69,4],[4,76,4],[8,81,4],[12,79,2],[14,76,2]],
    [[0,65,4],[4,69,2],[6,72,6],[12,69,2],[14,72,2]],
    [[0,76,4],[4,79,2],[6,76,4],[10,72,4],[14,74,2]],
    [[0,71,6],[6,76,2],[8,74,4],[12,71,4]],
    [[0,69,4],[4,72,4],[8,77,4],[12,76,2],[14,72,2]],
    [[0,71,4],[4,74,4],[8,79,4],[12,74,2],[14,71,2]],
    [[0,69,4],[4,76,4],[8,81,4],[12,79,2],[14,76,2]],
    [[0,72,4],[4,74,4],[8,76,6],[14,74,2]],
    [[0,77,4],[4,76,2],[6,72,4],[10,69,4],[14,72,2]],
    [[0,74,4],[4,79,4],[8,74,2],[10,71,4],[14,67,2]],
    [[0,76,4],[4,79,4],[8,76,4],[12,72,4]],
    [[0,71,6],[6,68,2],[8,76,4],[12,74,4]]
  ];
  const BGM_ARP_PATTERN = [0, 2, 1, 3, 2, 1, 0, 2];
  const BGM_BASS_STEPS = [0, 4, 6, 8, 12, 14];

  function clamp01(v) {
    v = Number(v);
    if (!isFinite(v)) return 0;
    return Math.max(0, Math.min(1, v));
  }
  function sfxFactor() { return masterVolume * sfxVolume; }
  // 静音开关关闭时音乐总线保持 0，避免已预调度的音符在静音状态下被音量条重新抬起
  function musicFactor() { return isEnabled() ? masterVolume * musicVolume : 0; }
  function mtof(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  function ensureMusicGraph(c) {
    if (musicGain && musicCtx === c) return musicGain;
    musicCtx = c;
    musicNoise = null;
    musicNoiseCtx = null;
    musicStep = 0;
    musicNextTime = c.currentTime + 0.08;
    try {
      const gain = c.createGain();
      gain.gain.setValueAtTime(musicFactor(), c.currentTime);
      gain.connect(c.destination);
      musicGain = gain;
    } catch (err) {
      musicGain = null;
    }
    return musicGain;
  }

  // 背景音乐音符（合成器 pluck / bass / lead）
  function bgmVoice(c, freq, t, dur, vol, type, slideTo) {
    if (!musicGain || musicFactor() <= 0) return;
    try {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(musicGain);
      osc.start(t);
      osc.stop(t + dur + 0.04);
    } catch (err) {}
  }

  // 背景音乐铺底和弦（慢起音、长衰减）
  function bgmPad(c, freq, t, dur, vol, type) {
    if (!musicGain || musicFactor() <= 0) return;
    try {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.34);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(musicGain);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    } catch (err) {}
  }

  // 背景音乐轻量噪声打击（hat / snare），使用固定种子噪声，不消耗 Math.random
  function bgmNoise(c, t, dur, vol, cutoff, type) {
    if (!musicGain || musicFactor() <= 0) return;
    try {
      if (!musicNoise || musicNoiseCtx !== c) {
        const len = Math.max(1, Math.floor(c.sampleRate * 0.2));
        const buf = c.createBuffer(1, len, c.sampleRate);
        const data = buf.getChannelData(0);
        let seed = 0x9e3779b9;
        for (let i = 0; i < len; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          data[i] = seed / 2147483648 - 1;
        }
        musicNoise = buf;
        musicNoiseCtx = c;
      }
      const src = c.createBufferSource();
      src.buffer = musicNoise;
      const filter = c.createBiquadFilter();
      filter.type = type || 'highpass';
      filter.frequency.setValueAtTime(cutoff || 6000, t);
      const gain = c.createGain();
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter).connect(gain).connect(musicGain);
      src.start(t);
      if (typeof src.stop === 'function') src.stop(t + dur + 0.02);
    } catch (err) {}
  }

  function scheduleMusicStep() {
    const c = musicCtx;
    if (!c || !musicGain || musicCtx !== c) return;
    const now = c.currentTime;
    // 页面切到后台后定时器会被节流，恢复时避免补播积压的音符
    if (musicNextTime < now - 0.25) musicNextTime = now + 0.05;
    while (musicNextTime < now + 0.35) {
      const step = musicStep % BGM_STEPS;
      const bar = Math.floor(step / 16);
      const s = step % 16;
      const chord = BGM_CHORDS[bar];
      const t = musicNextTime;
      if (musicFactor() > 0) {
        // 1) 铺底和弦：每小节第 1 步起音，持续约整小节
        if (s === 0) {
          for (let i = 0; i < chord.notes.length; i++) {
            bgmPad(c, mtof(chord.notes[i]), t, BGM_STEP * 15.3, i < 2 ? 0.010 : 0.008, i % 2 ? 'triangle' : 'sine');
          }
        }
        // 2) 低音脉冲：根音与高八度点缀
        if (BGM_BASS_STEPS.indexOf(s) >= 0) {
          const accent = (s === 6 || s === 14);
          const bassMidi = chord.root + (accent ? 12 : 0);
          bgmVoice(c, mtof(bassMidi), t, accent ? 0.15 : ((s === 0 || s === 8) ? 0.34 : 0.20), accent ? 0.034 : 0.050, 'triangle');
          if (s === 0 || s === 8) bgmVoice(c, mtof(bassMidi), t, 0.36, 0.038, 'sine');
        }
        // 3) 霓虹琶音：八分音符，按和弦音循环
        if (s % 2 === 0) {
          const arp = [chord.notes[3] + 12, chord.notes[2] + 12, chord.notes[1] + 12, chord.notes[0] + 12];
          const midi = arp[BGM_ARP_PATTERN[s / 2]];
          bgmVoice(c, mtof(midi), t, 0.16, 0.009, 'triangle');
        }
        // 4) 主旋律与轻回声
        const lead = BGM_LEAD[bar];
        for (let i = 0; i < lead.length; i++) {
          const ev = lead[i];
          if (ev[0] !== s) continue;
          const freq = mtof(ev[1]);
          const dur = Math.max(0.18, ev[2] * BGM_STEP * 0.86);
          bgmVoice(c, freq, t, dur, 0.023, 'triangle');
          if (ev[2] >= 4) bgmVoice(c, freq, t + BGM_STEP * 3, Math.max(0.15, dur * 0.55), 0.0065, 'sine');
        }
        // 5) 轻量鼓组：软底鼓 / 轻军鼓 / 闭镲
        if (s === 0 || s === 8 || (s === 14 && bar % 4 === 3)) {
          bgmVoice(c, 110, t, 0.20, 0.062, 'sine', 42);
        }
        if (s === 4 || s === 12) {
          bgmNoise(c, t, 0.13, 0.024, 1700, 'bandpass');
          bgmVoice(c, 180, t, 0.09, 0.012, 'triangle');
        }
        if (s === 2 || s === 6 || s === 10 || s === 14) {
          bgmNoise(c, t, 0.045, 0.011, 7000, 'highpass');
        }
      }
      musicStep++;
      musicNextTime += BGM_STEP;
    }
  }

  function startMusic() {
    musicRequested = true;
    if (!isEnabled()) return false;
    const c = getAudioContext();
    if (!c) return false;
    if (!ensureMusicGraph(c)) return false;
    if (musicTimer) return true;
    musicNextTime = c.currentTime + 0.08;
    musicStep = 0;
    try { musicGain.gain.setValueAtTime(musicFactor(), c.currentTime); } catch (err) {}
    musicTimer = setInterval(scheduleMusicStep, 70);
    scheduleMusicStep();
    return true;
  }

  function pauseMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
    if (musicGain && musicCtx) {
      try { musicGain.gain.setValueAtTime(0, musicCtx.currentTime); } catch (err) {}
    }
  }

  function stopMusic() {
    musicRequested = false;
    pauseMusic();
  }

  function getAudioContext() {
    if (!isEnabled()) return null;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); }
      return ctx;
    } catch (err) { return null; }
  }

  const AudioFX = {
    get ctx() { return ctx; },
    set ctx(value) { ctx = value; },
    getCtx() { return getAudioContext(); },
    getVolumes() { return { master: masterVolume, sfx: sfxVolume, music: musicVolume }; },
    setVolumes(v) {
      v = v || {};
      if (v.master != null) masterVolume = clamp01(v.master);
      if (v.sfx != null) sfxVolume = clamp01(v.sfx);
      if (v.music != null) musicVolume = clamp01(v.music);
      if (musicGain && musicCtx) {
        try { musicGain.gain.setValueAtTime(musicFactor(), musicCtx.currentTime); } catch (err) {}
      }
      return { master: masterVolume, sfx: sfxVolume, music: musicVolume };
    },
    setEnabled(on) {
      if (!on) { pauseMusic(); return; }
      if (musicRequested && !musicTimer) startMusic();
    },
    startMusic() { return startMusic(); },
    pauseMusic() { pauseMusic(); },
    stopMusic() { stopMusic(); },
    getMusicState() {
      return {
        requested: musicRequested,
        playing: !!musicTimer && isEnabled(),
        step: musicStep,
        context: !!musicCtx,
        gain: !!musicGain
      };
    },
    tone(freq, dur, type, vol, slideTo, delay) {
      const k = sfxFactor(); if (k <= 0) return;
      const ctx = this.getCtx(); if (!ctx) return;
      dur = dur || 0.08; type = type || 'sine'; vol = vol || 0.03; delay = delay || 0;
      if (k !== 1) vol *= k;
      try {
        const t0 = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t0);
        if (slideTo) { osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur); }
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.03);
      } catch (err) {}
    },
    noise(dur, vol, cutoff, delay) {
      const k = sfxFactor(); if (k <= 0) return;
      const ctx = this.getCtx(); if (!ctx) return;
      dur = dur || 0.3; vol = vol || 0.14; cutoff = cutoff || 300; delay = delay || 0;
      if (k !== 1) vol *= k;
      try {
        const t0 = ctx.currentTime + delay;
        const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
        const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < len; i++) { data[i] = (Math.random() * 2 - 1) * (1 - i / len); }
        const src = ctx.createBufferSource(); src.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(Math.max(120, cutoff * 2.2), t0);
        filter.frequency.exponentialRampToValueAtTime(Math.max(60, cutoff), t0 + dur);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(vol, t0);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(filter).connect(gain).connect(ctx.destination);
        src.start(t0);
      } catch (err) {}
    },
    click() { this.tone(520, .045, 'triangle', .022, 660); },
    flag(on) { this.tone(on ? 820 : 440, .055, 'sine', .026, on ? 980 : 340); },
    reveal(count) { const seq = count >= 12 ? [392, 523, 659, 784, 1047] : (count >= 4 ? [440, 587, 784] : [480, 640]); seq.forEach((f, i) => this.tone(f, .08, 'triangle', .02, null, i * 0.04)); },
    arm() { this.tone(520, .07, 'square', .016, 760); this.tone(880, .1, 'sine', .022, 1320, .06); },
    boom(hits) { this.noise(.55, .25, 150); this.tone(95, .55, 'sine', .18, 36); if (hits > 0) this.tone(1500, .14, 'triangle', .03, 420, .04); },
    defuse() { this.tone(784, .09, 'sine', .032, 1175); this.tone(1175, .18, 'sine', .028, 1568, .08); },
    guessSafe() { [659, 880, 1175].forEach((f, i) => this.tone(f, .14, 'triangle', .026, null, i * .055)); },
    immortalArm() { this.tone(196, .24, 'sine', .07, 262); this.tone(392, .26, 'triangle', .028, 523, .08); this.tone(659, .32, 'sine', .022, 784, .16); },
    rebirth() {
      this.noise(.7, .15, 520, 0);
      this.tone(98, 1.05, 'sine', .11, 49, 0);
      [261.6, 392, 523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, i) => this.tone(f, .42, 'triangle', .034, null, .08 + i * .07));
      this.tone(1568, .55, 'sine', .03, 2093, .62);
    },
    reviveCharge() { [392, 523.3, 659.3, 880].forEach((f, i) => this.tone(f, .18, 'triangle', .028, null, i * .07)); this.tone(1046.5, .38, 'sine', .028, 1318.5, .3); },
    revive() {
      // 2 秒红色警报 + 心跳 + 破晓式回升和弦
      this.noise(.38, .2, 880, 0);
      this.tone(82, .28, 'sine', .16, 44, 0);
      this.tone(82, .28, 'sine', .15, 44, .38);
      this.tone(82, .3, 'sine', .17, 42, 1.0);
      this.tone(82, .3, 'sine', .16, 42, 1.38);
      this.tone(196, .62, 'sawtooth', .034, 98, .06);
      this.tone(147, .7, 'sawtooth', .026, 73.4, .22);
      [196, 293.7, 392, 587.3, 784, 1174.7].forEach((f, i) => this.tone(f, .5, 'triangle', .032, null, .74 + i * .1));
      this.tone(1568, .6, 'sine', .026, 2093, 1.42);
    },
    charge() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, .16, 'triangle', .028, null, i * .065)); },
    sweep(level) {
      const heavy = level >= 2;
      this.tone(heavy ? 1480 : 1180, .24, 'sawtooth', .028, 260, 0);
      this.tone(660, .3, 'triangle', .026, 990, .025);
      this.noise(heavy ? .44 : .3, .12, 1900, .01);
      if (heavy) {
        this.tone(1760, .32, 'sine', .024, 440, .06);
        this.tone(220, .4, 'sine', .035, 110, .04);
      } else {
        this.tone(1320, .18, 'sine', .02, 520, .08);
      }
    },
    win() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => this.tone(f, .26, 'triangle', .032, null, i * .085)); },
    lose() { this.noise(.6, .28, 125); this.tone(170, .65, 'sawtooth', .06, 42); },
    deny() { this.tone(190, .1, 'square', .02, 120); }
  };
  return AudioFX;
}