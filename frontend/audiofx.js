/*
 * AudioFX 独立音效模块源（唯一事实来源）
 * ------------------------------------------------------------
 * 该文件是《霓虹雷区》全部 WebAudio 合成音效的唯一源码。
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
 *
 * 依赖约束：仅允许依赖传入的 isEnabled 与浏览器 WebAudio API；
 * 不访问 DOM / S / T / FX / Cloud / localStorage，不定义全局变量。
 */
export function createAudioFX(options = {}) {
  const isEnabled = typeof options.isEnabled === 'function' ? options.isEnabled : () => true;
  let ctx = null;

  const AudioFX = {
    get ctx(){ return ctx; },
    set ctx(value){ ctx = value; },
    getCtx(){
      if(!isEnabled()) return null;
      try{
        if(!ctx){
          const AC = window.AudioContext || window.webkitAudioContext;
          if(!AC) return null;
          ctx = new AC();
        }
        if(ctx.state === 'suspended'){ ctx.resume().catch(()=>{}); }
        return ctx;
      }catch(err){ return null; }
    },
    tone(freq, dur, type, vol, slideTo, delay){
      const ctx = this.getCtx(); if(!ctx) return;
      dur = dur || 0.08; type = type || 'sine'; vol = vol || 0.03; delay = delay || 0;
      try{
        const t0 = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t0);
        if(slideTo){ osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur); }
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.03);
      }catch(err){}
    },
    noise(dur, vol, cutoff, delay){
      const ctx = this.getCtx(); if(!ctx) return;
      dur = dur || 0.3; vol = vol || 0.14; cutoff = cutoff || 300; delay = delay || 0;
      try{
        const t0 = ctx.currentTime + delay;
        const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
        const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for(let i = 0; i < len; i++){ data[i] = (Math.random() * 2 - 1) * (1 - i / len); }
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
      }catch(err){}
    },
    click(){ this.tone(520, .045, 'triangle', .022, 660); },
    flag(on){ this.tone(on ? 820 : 440, .055, 'sine', .026, on ? 980 : 340); },
    reveal(count){ const seq = count >= 12 ? [392, 523, 659, 784, 1047] : (count >= 4 ? [440, 587, 784] : [480, 640]); seq.forEach((f, i) => this.tone(f, .08, 'triangle', .02, null, i * 0.04)); },
    arm(){ this.tone(520, .07, 'square', .016, 760); this.tone(880, .1, 'sine', .022, 1320, .06); },
    boom(hits){ this.noise(.55, .25, 150); this.tone(95, .55, 'sine', .18, 36); if(hits > 0) this.tone(1500, .14, 'triangle', .03, 420, .04); },
    defuse(){ this.tone(784, .09, 'sine', .032, 1175); this.tone(1175, .18, 'sine', .028, 1568, .08); },
    guessSafe(){ [659, 880, 1175].forEach((f, i) => this.tone(f, .14, 'triangle', .026, null, i * .055)); },
    immortalArm(){ this.tone(196, .24, 'sine', .07, 262); this.tone(392, .26, 'triangle', .028, 523, .08); this.tone(659, .32, 'sine', .022, 784, .16); },
    rebirth(){
      this.noise(.7, .15, 520, 0);
      this.tone(98, 1.05, 'sine', .11, 49, 0);
      [261.6, 392, 523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, i) => this.tone(f, .42, 'triangle', .034, null, .08 + i * .07));
      this.tone(1568, .55, 'sine', .03, 2093, .62);
    },
    reviveCharge(){ [392, 523.3, 659.3, 880].forEach((f, i) => this.tone(f, .18, 'triangle', .028, null, i * .07)); this.tone(1046.5, .38, 'sine', .028, 1318.5, .3); },
    revive(){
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
    charge(){ [523, 659, 784, 1047].forEach((f, i) => this.tone(f, .16, 'triangle', .028, null, i * .065)); },
    sweep(level){
      const heavy = level >= 2;
      this.tone(heavy ? 1480 : 1180, .24, 'sawtooth', .028, 260, 0);
      this.tone(660, .3, 'triangle', .026, 990, .025);
      this.noise(heavy ? .44 : .3, .12, 1900, .01);
      if(heavy){
        this.tone(1760, .32, 'sine', .024, 440, .06);
        this.tone(220, .4, 'sine', .035, 110, .04);
      }else{
        this.tone(1320, .18, 'sine', .02, 520, .08);
      }
    },
    win(){ [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => this.tone(f, .26, 'triangle', .032, null, i * .085)); },
    lose(){ this.noise(.6, .28, 125); this.tone(170, .65, 'sawtooth', .06, 42); },
    deny(){ this.tone(190, .1, 'square', .02, 120); }
  };
  return AudioFX;
}