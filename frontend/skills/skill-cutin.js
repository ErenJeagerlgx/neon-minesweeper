// 技能角色骨骼切入动效（2D 蒙皮骨骼动画 + 技能立绘切入）
// 仅依赖浏览器标准 API（WebGL / Canvas2D / DOM），不读取、不修改任何游戏规则或状态。
// 数据来源：SKILL_CUTIN_ASSETS（压缩纹理 + 烘焙权重 + 骨骼静止位） + 本文件的视觉/动作配置。

const SKILL_CUTIN_TAU = Math.PI * 2;
const SKILL_CUTIN_DEG = Math.PI / 180;

function cutinClamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function cutinSmoothstep(a, b, x) {
  const t = cutinClamp01((x - a) / (b - a || 1e-9));
  return t * t * (3 - 2 * t);
}
function cutinSampleKeys(u, keys) {
  if (u <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (u <= keys[i][0]) {
      const t = cutinClamp01((u - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0] || 1e-9));
      const e = t * t * (3 - 2 * t);
      return keys[i - 1][1] + (keys[i][1] - keys[i - 1][1]) * e;
    }
  }
  return keys[keys.length - 1][1];
}
function cutinHexToRgba(hex, alpha) {
  const raw = String(hex || '').replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = parseInt(full, 16);
  if (full.length !== 6 || !isFinite(n)) return 'rgba(255,255,255,' + alpha + ')';
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
}

// 首个验收角色：起死回生（红金凤凰医疗少女）
const SKILL_CUTIN_REVIVE_BURST = {
  spine: -0.7, chest: -0.9, neck: -0.65, head: -1.45,
  armR_up: 2.1, armR_fore: 1.3, armR_hand: 1.0, flagpole: -0.75,
  armL_up: -1.9, armL_fore: -1.3, armL_hand: -2.4,
  wingL1: 2.2, wingL2: 1.6, wingL3: 2.0, wingR1: -2.2, wingR2: -1.6, wingR3: -2.0,
  hairL1: -1.2, hairL2: -1.5, hairL3: -1.8, hairR1: 1.2, hairR2: 1.5, hairR3: 1.8,
  coatL1: -1.2, coatL2: -1.4, coatL3: -1.6, coatR1: 1.2, coatR2: 1.4, coatR3: 1.6,
  thighL: 0.75, shinL: 0.85, footL: 1.2, thighR: 0.55, shinR: 0.7, footR: 0.9
};
// [幅度°, 相位, 二次谐波比例]
const SKILL_CUTIN_REVIVE_SWAY = {
  pelvis: [0.16, 0.0, 0.2], spine: [0.3, -0.2, 0.24], chest: [0.4, -0.5, 0.28], neck: [0.26, -0.7, 0.2], head: [0.5, -0.9, 0.25],
  armR_up: [0.36, 0.35, 0.2], armR_fore: [0.3, 0.15, 0.2], armR_hand: [0.52, -0.1, 0.3], flagpole: [0.34, 0.9, 0.25],
  armL_up: [0.4, 0.5, 0.2], armL_fore: [0.32, 0.3, 0.2], armL_hand: [0.72, 0.05, 0.3],
  wingL1: [0.52, 0.3, 0.25], wingL2: [0.66, -0.15, 0.3], wingL3: [0.86, -0.6, 0.35],
  wingR1: [-0.52, 0.55, 0.25], wingR2: [-0.66, 0.1, 0.3], wingR3: [-0.86, -0.35, 0.35],
  hairL1: [-0.66, 0.15, 0.35], hairL2: [-0.9, -0.35, 0.4], hairL3: [-1.12, -0.85, 0.45],
  hairR1: [0.66, 0.35, 0.35], hairR2: [0.9, -0.15, 0.4], hairR3: [1.12, -0.65, 0.45],
  coatL1: [-0.52, 0.25, 0.3], coatL2: [-0.68, -0.2, 0.35], coatL3: [-0.86, -0.65, 0.4],
  coatR1: [0.52, 0.45, 0.3], coatR2: [0.68, 0.0, 0.35], coatR3: [0.86, -0.45, 0.4],
  thighL: [0.26, 0.4, 0.2], shinL: [0.4, -0.1, 0.25], footL: [0.62, -0.55, 0.3],
  thighR: [-0.22, 0.65, 0.2], shinR: [0.34, 0.15, 0.25], footR: [0.52, -0.3, 0.3]
};
const SKILL_CUTIN_REVIVE_FLAG_AMP = [0.86, 1.52, 2.02, 2.55];

function cutinRevivePose(mode, t, rig) {
  const out = {};
  let env = 0, presence = 1;
  const theta = SKILL_CUTIN_TAU * t / 3.6;
  let global;

  if (mode === 'idle') {
    for (const id in SKILL_CUTIN_REVIVE_SWAY) {
      const s = SKILL_CUTIN_REVIVE_SWAY[id];
      out[id] = s[0] * (Math.sin(theta + s[1]) + s[2] * Math.sin(theta * 1.71 + s[1] * 1.6 + 0.7));
    }
    const ft = SKILL_CUTIN_TAU * t / 1.34;
    for (let i = 1; i <= 4; i++) {
      out['flag' + i] = SKILL_CUTIN_REVIVE_FLAG_AMP[i - 1] * 0.9 *
        (Math.sin(ft - i * 0.92) + 0.3 * Math.sin(ft * 2.12 - i * 0.55 + 0.4));
    }
    global = {
      x: 2.4 * Math.sin(SKILL_CUTIN_TAU * t / 4.8 + 0.4),
      y: 1.5 + 5.2 * Math.sin(SKILL_CUTIN_TAU * t / 3.6),
      scale: 1.004 + 0.0038 * Math.sin(SKILL_CUTIN_TAU * t / 3.6 + 1.1),
      rot: 0.18 * Math.sin(SKILL_CUTIN_TAU * t / 4.8 + 0.9)
    };
    return { bones: out, global };
  }

  const D = rig.duration / 1000;
  const u = cutinClamp01(t / D);
  env = cutinSampleKeys(u, [[0, 0], [0.2, 0.78], [0.34, 1], [0.62, 0.91], [0.84, 0.94], [1, 0.05]]);
  presence = cutinSmoothstep(0, 0.24, u) * (1 - 0.85 * cutinSmoothstep(0.92, 1, u));
  for (const id in SKILL_CUTIN_REVIVE_SWAY) {
    const s = SKILL_CUTIN_REVIVE_SWAY[id];
    out[id] = (SKILL_CUTIN_REVIVE_BURST[id] || 0) * env +
      s[0] * presence * (Math.sin(theta + s[1]) + s[2] * Math.sin(theta * 1.71 + s[1] * 1.6 + 0.7));
  }
  const ft = SKILL_CUTIN_TAU * t / 1.28;
  const fScale = presence * (0.62 + 0.38 * Math.min(1, env * 0.9 + 0.12));
  for (let i = 1; i <= 4; i++) {
    out['flag' + i] = SKILL_CUTIN_REVIVE_FLAG_AMP[i - 1] * fScale *
      (Math.sin(ft - i * 0.92) + 0.3 * Math.sin(ft * 2.12 - i * 0.55 + 0.4));
  }
  const lift = cutinSmoothstep(0, 0.34, u);
  const rel = cutinSmoothstep(0.86, 1, u);
  global = {
    x: 7 * (1 - lift) - 1.5 * lift + 2.4 * Math.sin(SKILL_CUTIN_TAU * t / 4.4 + 0.4) * lift,
    y: 26 * (1 - lift) - 6 * lift + 4.6 * Math.sin(SKILL_CUTIN_TAU * t / 3.4) * lift - 8 * rel,
    scale: 0.958 + 0.048 * lift + 0.005 * Math.sin(Math.PI * lift) +
      0.0032 * Math.sin(SKILL_CUTIN_TAU * t / 3.4 + 1.1) * lift - 0.012 * rel,
    rot: 0.8 * (1 - lift) - 0.28 * lift + 0.16 * Math.sin(SKILL_CUTIN_TAU * t / 4.6 + 0.25) * lift
  };
  return { bones: out, global };
}

// ---------------- 其余五个技能的骨骼动效配置 ----------------
// 通用摆动叠加：[幅度°, 相位, 二次谐波比例]；全部为确定性三角函数，不触碰 Math.random。
function cutinMixPose(out, burst, sway, theta, env, presence) {
  for (const id in sway) {
    const s = sway[id];
    const wave = Math.sin(theta + s[1]) + s[2] * Math.sin(theta * 1.71 + s[1] * 1.6 + 0.7);
    out[id] = (burst[id] || 0) * env + s[0] * presence * wave;
  }
  for (const id in burst) {
    if (!(id in sway)) out[id] = burst[id] * env;
  }
}

// 雷区爆破：齿轮法器蓄能、抬掌引爆，衣摆与短发随冲击回弹
const SKILL_CUTIN_BOOM_BURST = {
  pelvis: 0.5, spine: 0.85, chest: 1.35, neck: 0.8, head: 1.15,
  armL_up: -1.9, armL_fore: -1.55, armL_hand: -1.2, gear: 3.2,
  armR_up: 2.25, armR_fore: 1.65, armR_hand: 1.35,
  hairTop: 1.9, hairL1: -1.55, hairL2: -2.0, hairR1: 1.5, hairR2: 1.95,
  jacketL1: -1.75, jacketL2: -2.25, jacketR1: 1.9, jacketR2: 2.45,
  thighL: 1.1, shinL: 0.8, footL: 0.7, thighR: -0.85, shinR: -0.6, footR: -0.5
};
const SKILL_CUTIN_BOOM_SWAY = {
  pelvis: [0.2, 0.1, 0.2], spine: [0.3, -0.15, 0.24], chest: [0.4, -0.45, 0.28], neck: [0.24, -0.7, 0.2], head: [0.46, -0.9, 0.26],
  armL_up: [0.36, 0.2, 0.2], armL_fore: [0.3, 0.0, 0.2], armL_hand: [0.48, -0.25, 0.3], gear: [0.55, 0.65, 0.32],
  armR_up: [0.34, 0.45, 0.2], armR_fore: [0.3, 0.25, 0.22], armR_hand: [0.52, 0.0, 0.3],
  hairTop: [0.82, -0.5, 0.36], hairL1: [-0.7, 0.15, 0.35], hairL2: [-0.94, -0.35, 0.42], hairR1: [0.68, 0.35, 0.34], hairR2: [0.92, -0.2, 0.42],
  jacketL1: [-0.62, 0.25, 0.32], jacketL2: [-0.88, -0.3, 0.4], jacketR1: [0.64, 0.45, 0.32], jacketR2: [0.9, -0.1, 0.42],
  thighL: [0.24, 0.35, 0.2], shinL: [0.36, -0.1, 0.24], footL: [0.54, -0.55, 0.3],
  thighR: [-0.22, 0.6, 0.2], shinR: [0.32, 0.15, 0.24], footR: [0.48, -0.3, 0.3]
};
function cutinBoomPose(mode, t, rig) {
  const out = {};
  const theta = SKILL_CUTIN_TAU * t / 3.4;
  if (mode === 'idle') {
    cutinMixPose(out, {}, SKILL_CUTIN_BOOM_SWAY, theta, 0, 1);
    out.gear += 1.15 * Math.sin(SKILL_CUTIN_TAU * t / 2.5);
    return {
      bones: out,
      global: {
        x: 1.7 * Math.sin(SKILL_CUTIN_TAU * t / 4.6 + 0.3),
        y: 1.3 + 4.2 * Math.sin(SKILL_CUTIN_TAU * t / 3.4),
        scale: 1.003 + 0.0034 * Math.sin(SKILL_CUTIN_TAU * t / 3.4 + 1.0),
        rot: 0.15 * Math.sin(SKILL_CUTIN_TAU * t / 4.6 + 0.8)
      }
    };
  }
  const D = rig.duration / 1000;
  const u = cutinClamp01(t / D);
  const env = cutinSampleKeys(u, [[0, 0], [0.18, 0.72], [0.32, 1], [0.48, 0.9], [0.76, 0.93], [1, 0.05]]);
  const presence = cutinSmoothstep(0, 0.23, u) * (1 - 0.85 * cutinSmoothstep(0.92, 1, u));
  cutinMixPose(out, SKILL_CUTIN_BOOM_BURST, SKILL_CUTIN_BOOM_SWAY, theta, env, presence);
  // 齿轮在引爆瞬间多转半拍，随后回稳
  out.gear += 2.6 * Math.sin(Math.PI * cutinSmoothstep(0.16, 0.66, u)) * presence;
  const lift = cutinSmoothstep(0, 0.3, u);
  const rel = cutinSmoothstep(0.86, 1, u);
  return {
    bones: out,
    global: {
      x: -9 * (1 - lift) + 1.1 * lift + 2.0 * Math.sin(SKILL_CUTIN_TAU * t / 4.2 + 0.3) * lift,
      y: 21 * (1 - lift) - 5 * lift + 3.9 * Math.sin(SKILL_CUTIN_TAU * t / 3.2) * lift - 7 * rel,
      scale: 0.965 + 0.04 * lift + 0.006 * Math.sin(Math.PI * lift) +
        0.003 * Math.sin(SKILL_CUTIN_TAU * t / 3.2 + 1.0) * lift - 0.012 * rel,
      rot: -0.95 * (1 - lift) + 0.3 * lift + 0.14 * Math.sin(SKILL_CUTIN_TAU * t / 4.4 + 0.25) * lift
    }
  };
}

// 无伤猜测：抬掌明牌、光环轻旋，长发与长外套缓慢流泻
const SKILL_CUTIN_GUESS_BURST = {
  pelvis: -0.35, spine: -0.55, chest: -0.95, neck: -0.65, head: 1.75, halo: 3.4,
  armR_up: 2.35, armR_fore: 1.7, armR_hand: 2.2,
  armL_up: -1.0, armL_fore: -0.8, armL_hand: -0.55,
  hairL1: -1.15, hairL2: -1.45, hairL3: -1.8, hairL4: -2.15, hairR1: 1.15, hairR2: 1.55,
  coatL1: -1.45, coatL2: -1.8, coatL3: -2.15, coatL4: -2.5,
  coatR1: 1.55, coatR2: 1.9, coatR3: 2.25, coatR4: 2.6,
  strapL1: -1.35, strapL2: -1.85, strapR1: 1.45, strapR2: 1.95,
  thighL: -0.75, shinL: 0.58, footL: 0.5, thighR: 0.68, shinR: -0.5, footR: -0.42
};
const SKILL_CUTIN_GUESS_SWAY = {
  pelvis: [0.16, 0.0, 0.2], spine: [0.26, -0.2, 0.24], chest: [0.34, -0.5, 0.28], neck: [0.22, -0.7, 0.2], head: [0.44, -0.95, 0.26], halo: [0.8, 0.3, 0.3],
  armR_up: [0.38, 0.45, 0.22], armR_fore: [0.32, 0.2, 0.22], armR_hand: [0.64, -0.05, 0.34],
  armL_up: [0.3, -0.2, 0.2], armL_fore: [0.26, -0.4, 0.2], armL_hand: [0.38, -0.6, 0.24],
  hairL1: [-0.58, 0.15, 0.34], hairL2: [-0.78, -0.25, 0.38], hairL3: [-0.98, -0.65, 0.42], hairL4: [-1.2, -1.05, 0.46],
  hairR1: [0.55, 0.35, 0.34], hairR2: [0.78, -0.05, 0.4],
  coatL1: [-0.42, 0.2, 0.3], coatL2: [-0.56, -0.15, 0.34], coatL3: [-0.72, -0.5, 0.38], coatL4: [-0.9, -0.85, 0.42],
  coatR1: [0.46, 0.4, 0.3], coatR2: [0.6, 0.05, 0.34], coatR3: [0.76, -0.3, 0.38], coatR4: [0.94, -0.65, 0.42],
  strapL1: [-0.5, 0.3, 0.32], strapL2: [-0.78, -0.2, 0.4], strapR1: [0.52, 0.5, 0.32], strapR2: [0.8, 0.0, 0.4],
  thighL: [0.2, 0.35, 0.2], shinL: [0.3, -0.1, 0.22], footL: [0.44, -0.5, 0.28],
  thighR: [-0.18, 0.6, 0.2], shinR: [0.26, 0.15, 0.22], footR: [0.4, -0.25, 0.28]
};
function cutinGuessPose(mode, t, rig) {
  const out = {};
  const theta = SKILL_CUTIN_TAU * t / 3.8;
  if (mode === 'idle') {
    cutinMixPose(out, {}, SKILL_CUTIN_GUESS_SWAY, theta, 0, 1);
    out.halo += 0.95 * Math.sin(SKILL_CUTIN_TAU * t / 3.1);
    return {
      bones: out,
      global: {
        x: 1.9 * Math.sin(SKILL_CUTIN_TAU * t / 5.0 + 0.3),
        y: 1.0 + 5.0 * Math.sin(SKILL_CUTIN_TAU * t / 3.8),
        scale: 1.003 + 0.0034 * Math.sin(SKILL_CUTIN_TAU * t / 3.8 + 1.15),
        rot: 0.17 * Math.sin(SKILL_CUTIN_TAU * t / 5.0 + 0.85)
      }
    };
  }
  const D = rig.duration / 1000;
  const u = cutinClamp01(t / D);
  const env = cutinSampleKeys(u, [[0, 0], [0.2, 0.76], [0.34, 1], [0.6, 0.92], [0.84, 0.95], [1, 0.05]]);
  const presence = cutinSmoothstep(0, 0.24, u) * (1 - 0.85 * cutinSmoothstep(0.92, 1, u));
  cutinMixPose(out, SKILL_CUTIN_GUESS_BURST, SKILL_CUTIN_GUESS_SWAY, theta, env, presence);
  // 光环先于手掌亮起，轻轻转半圈后回正
  out.halo += 2.8 * Math.sin(Math.PI * cutinSmoothstep(0.2, 0.7, u)) * presence;
  const lift = cutinSmoothstep(0, 0.32, u);
  const rel = cutinSmoothstep(0.86, 1, u);
  return {
    bones: out,
    global: {
      x: 8 * (1 - lift) - 1.4 * lift + 2.1 * Math.sin(SKILL_CUTIN_TAU * t / 4.6 + 0.35) * lift,
      y: 20 * (1 - lift) - 6 * lift + 4.8 * Math.sin(SKILL_CUTIN_TAU * t / 3.6) * lift - 7 * rel,
      scale: 0.962 + 0.044 * lift + 0.006 * Math.sin(Math.PI * lift) +
        0.0032 * Math.sin(SKILL_CUTIN_TAU * t / 3.6 + 1.1) * lift - 0.012 * rel,
      rot: 1.05 * (1 - lift) - 0.24 * lift + 0.16 * Math.sin(SKILL_CUTIN_TAU * t / 4.8 + 0.25) * lift
    }
  };
}

// 不死之身：沉肩举拳、盾徽脉冲，整体幅度克制而稳重
const SKILL_CUTIN_IMMORTAL_BURST = {
  pelvis: 0.35, spine: 1.0, chest: 1.65, neck: 0.85, head: -1.15, shield: 3.2,
  armL_up: -2.5, armL_fore: -1.95, armL_hand: -1.45,
  armR_up: 1.75, armR_fore: 1.35, armR_hand: 1.1,
  hairTop: 1.65, hairL1: -1.35, hairL2: -1.75, hairR1: 1.35, hairR2: 1.75,
  thighL: -0.95, shinL: 0.58, footL: 0.48, thighR: 0.86, shinR: -0.5, footR: -0.4
};
const SKILL_CUTIN_IMMORTAL_SWAY = {
  pelvis: [0.15, 0.0, 0.18], spine: [0.24, -0.2, 0.22], chest: [0.34, -0.45, 0.24], neck: [0.2, -0.7, 0.2], head: [0.38, -0.9, 0.24], shield: [0.62, 0.45, 0.3],
  armL_up: [0.34, 0.25, 0.2], armL_fore: [0.28, 0.05, 0.2], armL_hand: [0.44, -0.2, 0.26],
  armR_up: [0.3, 0.45, 0.2], armR_fore: [0.26, 0.25, 0.2], armR_hand: [0.4, 0.0, 0.26],
  hairTop: [0.64, -0.45, 0.34], hairL1: [-0.56, 0.15, 0.34], hairL2: [-0.78, -0.3, 0.4], hairR1: [0.55, 0.35, 0.34], hairR2: [0.76, -0.15, 0.4],
  thighL: [0.16, 0.35, 0.18], shinL: [0.24, -0.1, 0.2], footL: [0.34, -0.5, 0.24],
  thighR: [-0.15, 0.6, 0.18], shinR: [0.22, 0.15, 0.2], footR: [0.32, -0.25, 0.24]
};
function cutinImmortalPose(mode, t, rig) {
  const out = {};
  const theta = SKILL_CUTIN_TAU * t / 3.6;
  if (mode === 'idle') {
    cutinMixPose(out, {}, SKILL_CUTIN_IMMORTAL_SWAY, theta, 0, 1);
    out.shield += 0.42 * Math.sin(SKILL_CUTIN_TAU * t / 3.1 + 0.5);
    return {
      bones: out,
      global: {
        x: 1.1 * Math.sin(SKILL_CUTIN_TAU * t / 4.8 + 0.3),
        y: 1.0 + 2.7 * Math.sin(SKILL_CUTIN_TAU * t / 3.6),
        scale: 1.002 + 0.0028 * Math.sin(SKILL_CUTIN_TAU * t / 3.6 + 1.0),
        rot: 0.11 * Math.sin(SKILL_CUTIN_TAU * t / 4.8 + 0.8)
      }
    };
  }
  const D = rig.duration / 1000;
  const u = cutinClamp01(t / D);
  const env = cutinSampleKeys(u, [[0, 0], [0.19, 0.74], [0.33, 1], [0.62, 0.93], [0.84, 0.95], [1, 0.05]]);
  const presence = cutinSmoothstep(0, 0.24, u) * (1 - 0.85 * cutinSmoothstep(0.92, 1, u));
  cutinMixPose(out, SKILL_CUTIN_IMMORTAL_BURST, SKILL_CUTIN_IMMORTAL_SWAY, theta, env, presence);
  // 盾徽随举拳脉冲式转过一个小角度，像护盾展开
  out.shield += 2.3 * Math.sin(Math.PI * cutinSmoothstep(0.18, 0.66, u)) * presence;
  const lift = cutinSmoothstep(0, 0.3, u);
  const rel = cutinSmoothstep(0.86, 1, u);
  return {
    bones: out,
    global: {
      x: 1.5 * (1 - lift) - 1.0 * lift + 1.4 * Math.sin(SKILL_CUTIN_TAU * t / 4.4 + 0.3) * lift,
      y: 23 * (1 - lift) - 4 * lift + 2.8 * Math.sin(SKILL_CUTIN_TAU * t / 3.5) * lift - 6 * rel,
      scale: 0.968 + 0.038 * lift + 0.005 * Math.sin(Math.PI * lift) - 0.011 * rel,
      rot: 0.4 * (1 - lift) - 0.18 * lift + 0.1 * Math.sin(SKILL_CUTIN_TAU * t / 4.4 + 0.25) * lift
    }
  };
}

// 天眼窥视：抬手点星、双披风向外展开，发丝与披风尾随轻浮
const SKILL_CUTIN_SKYEYE_BURST = {
  pelvis: -0.3, spine: -0.68, chest: -1.25, neck: -0.85, head: -1.65,
  armL_up: -2.2, armL_fore: -1.65, armL_hand: -2.35,
  hairL1: -1.45, hairL2: -1.95, hairR1: 1.45, hairR2: 1.95,
  cloakL1: 1.75, cloakL2: 2.45, cloakL3: 3.1, cloakL4: 3.75,
  cloakR1: -1.55, cloakR2: -2.2, cloakR3: -2.85, cloakR4: -3.45, cloakR5: -4.0,
  thighL: -1.15, shinL: 0.78, footL: 0.94, thighR: 0.86, shinR: -0.58, footR: -0.48
};
const SKILL_CUTIN_SKYEYE_SWAY = {
  pelvis: [0.18, 0.05, 0.2], spine: [0.28, -0.15, 0.24], chest: [0.38, -0.45, 0.28], neck: [0.22, -0.7, 0.2], head: [0.46, -0.9, 0.26],
  armL_up: [0.42, 0.3, 0.22], armL_fore: [0.36, 0.1, 0.22], armL_hand: [0.62, -0.15, 0.32],
  hairL1: [-0.7, 0.15, 0.35], hairL2: [-0.98, -0.3, 0.42], hairR1: [0.68, 0.35, 0.34], hairR2: [0.95, -0.15, 0.42],
  cloakL1: [0.72, 0.3, 0.32], cloakL2: [1.0, -0.1, 0.38], cloakL3: [1.32, -0.5, 0.44], cloakL4: [1.68, -0.9, 0.5],
  cloakR1: [-0.68, 0.35, 0.32], cloakR2: [-0.94, -0.05, 0.38], cloakR3: [-1.24, -0.45, 0.44], cloakR4: [-1.56, -0.85, 0.5], cloakR5: [-1.86, -1.25, 0.54],
  thighL: [0.22, 0.35, 0.2], shinL: [0.32, -0.1, 0.22], footL: [0.46, -0.5, 0.28],
  thighR: [-0.2, 0.6, 0.2], shinR: [0.28, 0.15, 0.22], footR: [0.42, -0.25, 0.28]
};
function cutinSkyeyePose(mode, t, rig) {
  const out = {};
  const theta = SKILL_CUTIN_TAU * t / 4.0;
  if (mode === 'idle') {
    cutinMixPose(out, {}, SKILL_CUTIN_SKYEYE_SWAY, theta, 0, 1);
    return {
      bones: out,
      global: {
        x: 2.2 * Math.sin(SKILL_CUTIN_TAU * t / 5.4 + 0.3),
        y: 1.2 + 5.8 * Math.sin(SKILL_CUTIN_TAU * t / 4.0),
        scale: 1.003 + 0.0036 * Math.sin(SKILL_CUTIN_TAU * t / 4.0 + 1.15),
        rot: 0.2 * Math.sin(SKILL_CUTIN_TAU * t / 5.4 + 0.9)
      }
    };
  }
  const D = rig.duration / 1000;
  const u = cutinClamp01(t / D);
  const env = cutinSampleKeys(u, [[0, 0], [0.2, 0.76], [0.35, 1], [0.63, 0.92], [0.85, 0.95], [1, 0.05]]);
  const presence = cutinSmoothstep(0, 0.24, u) * (1 - 0.85 * cutinSmoothstep(0.92, 1, u));
  cutinMixPose(out, SKILL_CUTIN_SKYEYE_BURST, SKILL_CUTIN_SKYEYE_SWAY, theta, env, presence);
  const lift = cutinSmoothstep(0, 0.34, u);
  const rel = cutinSmoothstep(0.86, 1, u);
  return {
    bones: out,
    global: {
      x: -7 * (1 - lift) + 1.4 * lift + 2.2 * Math.sin(SKILL_CUTIN_TAU * t / 4.8 + 0.35) * lift,
      y: 28 * (1 - lift) - 8 * lift + 5.4 * Math.sin(SKILL_CUTIN_TAU * t / 3.8) * lift - 8 * rel,
      scale: 0.956 + 0.05 * lift + 0.006 * Math.sin(Math.PI * lift) +
        0.0034 * Math.sin(SKILL_CUTIN_TAU * t / 3.8 + 1.1) * lift - 0.013 * rel,
      rot: -1.05 * (1 - lift) + 0.28 * lift + 0.18 * Math.sin(SKILL_CUTIN_TAU * t / 5.0 + 0.25) * lift
    }
  };
}

// 横扫千军：拧身送枪、青羽与马尾顺势展开，长枪只做极小跟随避免手与枪脱节
const SKILL_CUTIN_SWEEP_BURST = {
  pelvis: 0.55, spine: 1.25, chest: 2.05, neck: 0.85, head: 1.45,
  armR_up: 1.15, armR_fore: -0.95, armR_hand: 0.75, spear: 0.22,
  hairR: 1.55, hairL: -1.35,
  pony1: -2.0, pony2: -2.7, pony3: -3.35, pony4: -3.95, pony5: -4.5,
  wingTop1: -1.95, wingTop2: -2.55, wingTop3: -3.15,
  wingMid1: 2.05, wingMid2: 2.75, wingMid3: 3.45,
  wingLow1: 2.35, wingLow2: 3.1, wingLow3: 3.85, wingLow4: 4.6,
  thighL: 1.15, shinL: -0.78, footL: -0.68, thighR: -0.95, shinR: 0.78, footR: 0.88
};
const SKILL_CUTIN_SWEEP_SWAY = {
  pelvis: [0.2, 0.05, 0.2], spine: [0.3, -0.15, 0.24], chest: [0.42, -0.45, 0.28], neck: [0.24, -0.7, 0.2], head: [0.46, -0.9, 0.26],
  armR_up: [0.28, 0.35, 0.2], armR_fore: [0.24, 0.15, 0.2], armR_hand: [0.42, -0.1, 0.28], spear: [0.16, 0.45, 0.18],
  hairR: [0.72, 0.3, 0.36], hairL: [-0.58, 0.1, 0.32],
  pony1: [-0.72, 0.3, 0.34], pony2: [-1.0, -0.1, 0.4], pony3: [-1.32, -0.5, 0.44], pony4: [-1.66, -0.9, 0.48], pony5: [-2.0, -1.3, 0.52],
  wingTop1: [0.76, 0.35, 0.34], wingTop2: [1.04, -0.05, 0.4], wingTop3: [1.34, -0.45, 0.46],
  wingMid1: [0.82, 0.25, 0.34], wingMid2: [1.12, -0.15, 0.4], wingMid3: [1.44, -0.55, 0.46],
  wingLow1: [0.88, 0.2, 0.34], wingLow2: [1.2, -0.2, 0.4], wingLow3: [1.54, -0.6, 0.46], wingLow4: [1.9, -1.0, 0.52],
  thighL: [0.24, 0.35, 0.2], shinL: [0.34, -0.1, 0.24], footL: [0.5, -0.5, 0.28],
  thighR: [-0.22, 0.6, 0.2], shinR: [0.32, 0.15, 0.24], footR: [0.46, -0.25, 0.28]
};
function cutinSweepPose(mode, t, rig) {
  const out = {};
  const theta = SKILL_CUTIN_TAU * t / 3.7;
  if (mode === 'idle') {
    cutinMixPose(out, {}, SKILL_CUTIN_SWEEP_SWAY, theta, 0, 1);
    return {
      bones: out,
      global: {
        x: 2.1 * Math.sin(SKILL_CUTIN_TAU * t / 4.8 + 0.25),
        y: 1.2 + 4.4 * Math.sin(SKILL_CUTIN_TAU * t / 3.7),
        scale: 1.003 + 0.0034 * Math.sin(SKILL_CUTIN_TAU * t / 3.7 + 1.1),
        rot: 0.18 * Math.sin(SKILL_CUTIN_TAU * t / 4.8 + 0.85)
      }
    };
  }
  const D = rig.duration / 1000;
  const u = cutinClamp01(t / D);
  const env = cutinSampleKeys(u, [[0, 0], [0.19, 0.74], [0.33, 1], [0.58, 0.93], [0.84, 0.95], [1, 0.05]]);
  const presence = cutinSmoothstep(0, 0.24, u) * (1 - 0.85 * cutinSmoothstep(0.92, 1, u));
  cutinMixPose(out, SKILL_CUTIN_SWEEP_BURST, SKILL_CUTIN_SWEEP_SWAY, theta, env, presence);
  const lift = cutinSmoothstep(0, 0.32, u);
  const rel = cutinSmoothstep(0.86, 1, u);
  return {
    bones: out,
    global: {
      x: 10 * (1 - lift) - 2.2 * lift + 2.2 * Math.sin(SKILL_CUTIN_TAU * t / 4.4 + 0.3) * lift,
      y: 19 * (1 - lift) - 4 * lift + 4.2 * Math.sin(SKILL_CUTIN_TAU * t / 3.5) * lift - 7 * rel,
      scale: 0.962 + 0.044 * lift + 0.006 * Math.sin(Math.PI * lift) +
        0.0032 * Math.sin(SKILL_CUTIN_TAU * t / 3.5 + 1.1) * lift - 0.012 * rel,
      rot: 1.35 * (1 - lift) - 0.42 * lift + 0.16 * Math.sin(SKILL_CUTIN_TAU * t / 4.6 + 0.25) * lift
    }
  };
}

const SKILL_CUTIN_RIGS = {
  revive: {
    id: 'revive',
    duration: 2350,
    exitLead: 450,
    center: [832, 1248],
    palette: { c1: '#ff3d5f', c2: '#ffb347', c3: '#ffe7bd', panel: 'rgba(28,8,18,.80)' },
    spring: {
      torso: [95, 15], head: [88, 14.5], armR: [92, 14.5], armL: [88, 14], legL: [82, 13.5], legR: [82, 13.5],
      wingL: [48, 6.4], wingR: [48, 6.4], hairL: [54, 6.8], hairR: [54, 6.8],
      coatL: [48, 6.2], coatR: [48, 6.2], flagcloth: [38, 5.2], flag: [62, 8.8]
    },
    pose: cutinRevivePose,
    phases: [[0, '入场·聚焰'], [0.28, '振翼·升华'], [0.62, '定格·回生'], [0.86, '收势']]
  },
  boom: {
    id: 'boom',
    duration: 2300,
    exitLead: 430,
    center: [832, 1300],
    palette: { c1: '#ff8a3d', c2: '#ffd34d', c3: '#fff3cf', panel: 'rgba(30,14,8,.82)',
      aura: 'radial-gradient(circle,rgba(255,150,60,.38) 0%,rgba(255,170,80,.2) 26%,rgba(255,110,50,.08) 48%,transparent 68%)' },
    spring: {
      torso: [98, 15.5], head: [88, 14.5], armL: [82, 13.2], armR: [86, 13.8], gear: [58, 7.2],
      jacketL: [44, 5.8], jacketR: [44, 5.8], hairL: [52, 6.6], hairR: [52, 6.6], legL: [94, 14.2], legR: [94, 14.2]
    },
    pose: cutinBoomPose,
    phases: [[0, '亮相·蓄能'], [0.26, '引爆·冲击'], [0.58, '余波·定格'], [0.86, '收势']]
  },
  sweep: {
    id: 'sweep',
    duration: 2350,
    exitLead: 440,
    center: [860, 1320],
    palette: { c1: '#33e6ff', c2: '#ffe08a', c3: '#eaffff', panel: 'rgba(6,16,28,.82)',
      aura: 'radial-gradient(circle,rgba(70,225,255,.36) 0%,rgba(255,220,140,.18) 26%,rgba(70,200,255,.08) 48%,transparent 68%)' },
    spring: {
      torso: [102, 15.8], head: [90, 14.8], armR: [96, 15], spear: [150, 21],
      wingTop: [42, 5.4], wingMid: [36, 4.8], wingLow: [30, 4.2], pony: [38, 5.2],
      hairL: [52, 6.4], hairR: [52, 6.4], legL: [92, 14], legR: [88, 13.4]
    },
    pose: cutinSweepPose,
    phases: [[0, '入场·蓄势'], [0.28, '横扫·斩击'], [0.58, '定格·余威'], [0.86, '收势']]
  },
  guess: {
    id: 'guess',
    duration: 2200,
    exitLead: 420,
    center: [840, 1280],
    palette: { c1: '#8c9bff', c2: '#7fe9ff', c3: '#f2f4ff', panel: 'rgba(12,14,32,.80)',
      aura: 'radial-gradient(circle,rgba(150,165,255,.36) 0%,rgba(120,225,255,.18) 26%,rgba(130,140,255,.08) 48%,transparent 68%)' },
    spring: {
      torso: [96, 15], head: [86, 14], armR: [76, 11.5], armL: [82, 12.5], halo: [46, 7.5],
      hairL: [40, 5.4], hairR: [40, 5.4], coatL: [38, 5.0], coatR: [38, 5.0], strapL: [46, 5.8], strapR: [46, 5.8],
      legL: [84, 13.4], legR: [84, 13.4]
    },
    pose: cutinGuessPose,
    phases: [[0, '入场·凝神'], [0.28, '摊掌·洞察'], [0.58, '明牌·定格'], [0.86, '收势']]
  },
  immortal: {
    id: 'immortal',
    duration: 2250,
    exitLead: 430,
    center: [800, 1320],
    palette: { c1: '#3dffa0', c2: '#ffd76a', c3: '#eafff2', panel: 'rgba(6,24,16,.82)',
      aura: 'radial-gradient(circle,rgba(70,255,165,.34) 0%,rgba(255,220,120,.16) 26%,rgba(60,220,140,.08) 48%,transparent 68%)' },
    spring: {
      torso: [112, 17], head: [90, 15], armL: [86, 13.8], armR: [90, 14.5], shield: [62, 9],
      hairL: [58, 7.8], hairR: [58, 7.8], legL: [108, 16.2], legR: [108, 16.2]
    },
    pose: cutinImmortalPose,
    phases: [[0, '入场·承盾'], [0.26, '振臂·护体'], [0.60, '定格·不屈'], [0.86, '收势']]
  },
  skyeye: {
    id: 'skyeye',
    duration: 2400,
    exitLead: 450,
    center: [840, 1360],
    palette: { c1: '#a46bff', c2: '#6fd6ff', c3: '#f0e8ff', panel: 'rgba(16,8,34,.82)',
      aura: 'radial-gradient(circle,rgba(160,110,255,.38) 0%,rgba(110,215,255,.18) 26%,rgba(140,90,255,.08) 48%,transparent 68%)' },
    spring: {
      torso: [100, 15.5], head: [88, 14.4], armL: [80, 12.6], hairL: [46, 6.0], hairR: [46, 6.0],
      cloakL: [28, 4.4], cloakR: [25, 4.1], legL: [86, 13.8], legR: [86, 13.8]
    },
    pose: cutinSkyeyePose,
    phases: [[0, '入场·起阵'], [0.28, '指星·开眼'], [0.60, '远眺·定格'], [0.86, '收势']]
  }
};

function cutinDecodeB64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function cutinLoadTexture(src) {
  return new Promise((resolve, reject) => {
    if (src && typeof src === 'object' && src.tagName === 'IMG') {
      if (src.complete && src.naturalWidth) { resolve(src); return; }
      src.addEventListener('load', () => resolve(src), { once: true });
      src.addEventListener('error', () => reject(new Error('cutin texture image error')), { once: true });
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    if (typeof src === 'string' && !src.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('cutin texture load error'));
    img.src = src;
  });
}

function cutinHasWebGL(doc) {
  try {
    if (typeof WebGLRenderingContext === 'undefined') return false;
    const c = doc.createElement('canvas');
    const g = c.getContext('webgl') || c.getContext('experimental-webgl');
    if (!g) return false;
    const lose = g.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch (e) {
    return false;
  }
}

function cutinCreateGl(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('cutin shader compile failed: ' + log);
  }
  return sh;
}

// 通用骨骼蒙皮舞台：游戏内切入层与动作验收页共用同一套渲染/动画代码。
function createSkillCutinStage(options) {
  const opt = options || {};
  const canvas = opt.canvas;
  const debugCanvas = opt.debugCanvas || null;
  const asset = opt.asset;
  const rig = opt.rig;
  const textureSource = opt.textureSource != null ? opt.textureSource : asset.texture;
  const onFrame = typeof opt.onFrame === 'function' ? opt.onFrame : null;
  const onEnd = typeof opt.onEnd === 'function' ? opt.onEnd : null;
  const doc = canvas.ownerDocument || document;
  const win = doc.defaultView || window;

  const W = asset.image.width, H = asset.image.height;
  const bones = asset.bones;
  const nb = bones.length;
  const boneIndex = Object.create(null);
  for (let i = 0; i < nb; i++) boneIndex[bones[i].id] = i;
  const parentIdx = new Int16Array(nb);
  for (let i = 0; i < nb; i++) parentIdx[i] = bones[i].parent ? boneIndex[bones[i].parent] : -1;

  const cols = asset.skin.cols, rows = asset.skin.rows, cell = asset.skin.cell || (W / (cols - 1));
  const nv = cols * rows;
  const idxBytes = cutinDecodeB64(asset.skin.idx_b64);
  const wBytes = cutinDecodeB64(asset.skin.w_b64);
  // 调试叠层使用的可见顶点掩码（只标记角色轮廓附近的网格顶点，避免透明区域铺满网格）
  const activeVert = new Uint8Array(nv);
  if (asset.skin.active_b64) {
    const ab = cutinDecodeB64(asset.skin.active_b64);
    for (let v = 0; v < nv; v++) activeVert[v] = (ab[v >> 3] >> (v & 7)) & 1;
  } else {
    activeVert.fill(1);
  }

  const restX = new Float32Array(nv), restY = new Float32Array(nv);
  const uvData = new Float32Array(nv * 2);
  for (let i = 0; i < nv; i++) {
    const ix = i % cols, iy = (i / cols) | 0;
    const x = Math.min(W, ix * cell), y = Math.min(H, iy * cell);
    restX[i] = x; restY[i] = y;
    uvData[i * 2] = x / W; uvData[i * 2 + 1] = y / H;
  }
  // 索引缓冲：每个格子两个三角形
  const triCount = (cols - 1) * (rows - 1) * 2;
  const triIdx = new Uint16Array(triCount * 3);
  let ti = 0;
  for (let iy = 0; iy < rows - 1; iy++) {
    for (let ix = 0; ix < cols - 1; ix++) {
      const a = iy * cols + ix, b = a + 1, c = a + cols, d = c + 1;
      triIdx[ti++] = a; triIdx[ti++] = b; triIdx[ti++] = d;
      triIdx[ti++] = a; triIdx[ti++] = d; triIdx[ti++] = c;
    }
  }

  // 弹簧参数（按骨骼分组）
  const springK = new Float32Array(nb), springC = new Float32Array(nb);
  const springMap = rig.spring || {};
  for (let i = 0; i < nb; i++) {
    const p = springMap[bones[i].group] || [88, 14];
    springK[i] = p[0]; springC[i] = p[1];
  }
  const sAngle = new Float32Array(nb), sVel = new Float32Array(nb);
  const mc = new Float32Array(nb), ms = new Float32Array(nb), mtx = new Float32Array(nb), mty = new Float32Array(nb);
  const posClip = new Float32Array(nv * 2);

  let gl = null, prog = null, posBuf = null, uvBuf = null, idxBuf = null, tex = null;
  let posLoc = -1, uvLoc = -1, texLoc = -1;
  // Canvas2D 软件蒙皮兼容渲染（内嵌浏览器/远程桌面等 WebGL 被禁用的环境）
  let ctx2d = null, fbImg = null, fbTriList = null;
  let renderer = 'pending';
  const view = { cssW: 1, cssH: 1, dpr: 1 };
  let dctx = null;
  let debug = { bones: false, mesh: false, weights: false };

  let mode = 'idle', time = 0, paused = false, speed = 1, loop = false, ended = false;
  let rafId = 0, lastNow = 0, destroyed = false, started = false;
  let lastPose = null;
  let fps = 0, fpsFrames = 0, fpsAcc = 0;
  let resizeObs = null;

  let resolveReady, rejectReady;
  const ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });

  function phaseInfo() {
    if (mode !== 'cast') return { progress: 0, phaseLabel: '待机呼吸' };
    const u = cutinClamp01(time / rig.duration);
    let label = rig.phases[0][1];
    for (const p of rig.phases) if (u >= p[0]) label = p[1];
    return { progress: u, phaseLabel: ended ? '演出结束' : label };
  }

  function computeTargets(tSec) {
    const pose = rig.pose(mode, tSec, rig);
    const target = new Float32Array(nb);
    for (const id in pose.bones) {
      const bi = boneIndex[id];
      if (bi != null) target[bi] = pose.bones[id];
    }
    return { pose, target };
  }

  function resetSprings() {
    const tSec = mode === 'cast' ? Math.min(time, rig.duration) / 1000 : time / 1000;
    const { pose, target } = computeTargets(tSec);
    for (let i = 0; i < nb; i++) { sAngle[i] = target[i]; sVel[i] = 0; }
    lastPose = pose;
  }

  function stepSprings(dt, target) {
    if (!(dt > 0)) return;
    const steps = Math.min(8, Math.max(1, Math.ceil(dt / 0.0045)));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < nb; i++) {
        const acc = springK[i] * (target[i] - sAngle[i]) - springC[i] * sVel[i];
        sVel[i] += acc * h;
        sAngle[i] += sVel[i] * h;
      }
    }
  }

  function computeWorld() {
    for (let i = 0; i < nb; i++) {
      const rad = sAngle[i] * SKILL_CUTIN_DEG;
      const cs = Math.cos(rad), sn = Math.sin(rad);
      const ax = bones[i].a[0], ay = bones[i].a[1];
      const lc = cs, ls = sn;
      const ltx = ax - cs * ax + sn * ay;
      const lty = ay - sn * ax - cs * ay;
      const p = parentIdx[i];
      if (p < 0) {
        mc[i] = lc; ms[i] = ls; mtx[i] = ltx; mty[i] = lty;
      } else {
        const pc = mc[p], ps = ms[p], ptx = mtx[p], pty = mty[p];
        mc[i] = pc * lc - ps * ls;
        ms[i] = ps * lc + pc * ls;
        mtx[i] = pc * ltx - ps * lty + ptx;
        mty[i] = ps * ltx + pc * lty + pty;
      }
    }
  }

  function applyGlobal(px, py, g) {
    const cx = rig.center[0], cy = rig.center[1];
    const rad = (g.rot || 0) * SKILL_CUTIN_DEG;
    const cs = Math.cos(rad), sn = Math.sin(rad);
    const qx = (px - cx) * (g.scale == null ? 1 : g.scale);
    const qy = (py - cy) * (g.scale == null ? 1 : g.scale);
    return [cx + qx * cs - qy * sn + (g.x || 0), cy + qx * sn + qy * cs + (g.y || 0)];
  }
  function posePoint(bi, px, py, g) {
    const x = mc[bi] * px - ms[bi] * py + mtx[bi];
    const y = ms[bi] * px + mc[bi] * py + mty[bi];
    return applyGlobal(x, y, g);
  }

  function drawGl(pose) {
    computeWorld();
    const g = pose.global;
    const gl2 = gl;
    const invW = 2 / W, invH = 2 / H;
    for (let v = 0; v < nv; v++) {
      let x = 0, y = 0;
      const base = v * 4, rx = restX[v], ry = restY[v];
      for (let k = 0; k < 4; k++) {
        const w = wBytes[base + k];
        if (!w) continue;
        const bi = idxBytes[base + k];
        const ww = w / 255;
        x += ww * (mc[bi] * rx - ms[bi] * ry + mtx[bi]);
        y += ww * (ms[bi] * rx + mc[bi] * ry + mty[bi]);
      }
      const p = applyGlobal(x, y, g);
      posClip[v * 2] = p[0] * invW - 1;
      posClip[v * 2 + 1] = 1 - p[1] * invH;
    }
    gl2.viewport(0, 0, canvas.width, canvas.height);
    gl2.clearColor(0, 0, 0, 0);
    gl2.clear(gl2.COLOR_BUFFER_BIT);
    gl2.useProgram(prog);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, posBuf);
    gl2.bufferSubData(gl2.ARRAY_BUFFER, 0, posClip);
    gl2.enableVertexAttribArray(posLoc);
    gl2.vertexAttribPointer(posLoc, 2, gl2.FLOAT, false, 0, 0);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, uvBuf);
    gl2.enableVertexAttribArray(uvLoc);
    gl2.vertexAttribPointer(uvLoc, 2, gl2.FLOAT, false, 0, 0);
    gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl2.activeTexture(gl2.TEXTURE0);
    gl2.bindTexture(gl2.TEXTURE_2D, tex);
    gl2.uniform1i(texLoc, 0);
    gl2.enable(gl2.BLEND);
    gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE_MINUS_SRC_ALPHA);
    gl2.drawElements(gl2.TRIANGLES, triIdx.length, gl2.UNSIGNED_SHORT, 0);
  }

  // 降采样网格，减少每帧裁剪绘制次数；只保留角色轮廓附近（任一角点可见）的格子
  function cutinBuildFallbackTris() {
    const list = [];
    const step = 2;
    for (let iy = 0; iy < rows - 1; iy += step) {
      const iy2 = Math.min(rows - 1, iy + step);
      for (let ix = 0; ix < cols - 1; ix += step) {
        const ix2 = Math.min(cols - 1, ix + step);
        let any = false;
        for (let yy = iy; yy <= iy2 && !any; yy++) {
          for (let xx = ix; xx <= ix2; xx++) {
            if (activeVert[yy * cols + xx]) { any = true; break; }
          }
        }
        if (!any) continue;
        const a = iy * cols + ix, b = iy * cols + ix2, c = iy2 * cols + ix, d = iy2 * cols + ix2;
        list.push(a, b, d, a, d, c);
      }
    }
    return new Uint16Array(list);
  }

  // 用 Canvas2D 对每个网格三角形做仿射贴图：不依赖 WebGL，动作/蒙皮公式与 WebGL 完全一致。
  function draw2d(pose) {
    if (!ctx2d || !fbImg) return;
    computeWorld();
    const pts = computeSkinnedPose(pose);
    const cw = canvas.width, ch = canvas.height;
    ctx2d.setTransform(1, 0, 0, 1, 0, 0);
    ctx2d.clearRect(0, 0, cw, ch);
    if (!cw || !ch) return;
    if (!fbTriList) fbTriList = cutinBuildFallbackTris();
    const sx = cw / W, sy = ch / H;
    const padW = 0.45 / Math.max(0.0001, Math.min(sx, sy));
    const margin = padW * 2.5;
    const ctx = ctx2d;
    for (let t = 0; t < fbTriList.length; t += 3) {
      const ia = fbTriList[t], ib = fbTriList[t + 1], ic = fbTriList[t + 2];
      const x0 = pts[ia * 2], y0 = pts[ia * 2 + 1];
      const x1 = pts[ib * 2], y1 = pts[ib * 2 + 1];
      const x2 = pts[ic * 2], y2 = pts[ic * 2 + 1];
      const minX = Math.min(x0, x1, x2), maxX = Math.max(x0, x1, x2);
      const minY = Math.min(y0, y1, y2), maxY = Math.max(y0, y1, y2);
      if (maxX < -margin || minX > W + margin || maxY < -margin || minY > H + margin) continue;
      const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
      if (Math.abs(area) < 0.001) continue;
      const rx0 = restX[ia], ry0 = restY[ia];
      const ux = restX[ib] - rx0, uy = restY[ib] - ry0;
      const vx = restX[ic] - rx0, vy = restY[ic] - ry0;
      const det = ux * vy - uy * vx;
      if (Math.abs(det) < 1e-6) continue;
      const dux = x1 - x0, duy = y1 - y0, dvx = x2 - x0, dvy = y2 - y0;
      const m00 = (dux * vy - dvx * uy) / det;
      const m01 = (dvx * ux - dux * vx) / det;
      const m10 = (duy * vy - dvy * uy) / det;
      const m11 = (dvy * ux - duy * vx) / det;
      const e = x0 - (m00 * rx0 + m01 * ry0);
      const f = y0 - (m10 * rx0 + m11 * ry0);
      const cx3 = (x0 + x1 + x2) / 3, cy3 = (y0 + y1 + y2) / 3;
      ctx.save();
      ctx.setTransform(sx, 0, 0, sy, 0, 0);
      ctx.beginPath();
      let dx = x0 - cx3, dy = y0 - cy3, len = Math.sqrt(dx * dx + dy * dy) || 1, k = 1 + padW / len;
      ctx.moveTo(cx3 + dx * k, cy3 + dy * k);
      dx = x1 - cx3; dy = y1 - cy3; len = Math.sqrt(dx * dx + dy * dy) || 1; k = 1 + padW / len;
      ctx.lineTo(cx3 + dx * k, cy3 + dy * k);
      dx = x2 - cx3; dy = y2 - cy3; len = Math.sqrt(dx * dx + dy * dy) || 1; k = 1 + padW / len;
      ctx.lineTo(cx3 + dx * k, cy3 + dy * k);
      ctx.closePath();
      ctx.clip();
      ctx.transform(m00, m10, m01, m11, e, f);
      ctx.drawImage(fbImg, 0, 0, W, H);
      ctx.restore();
    }
  }

  const GROUP_COLORS = {
    torso: '#7df9ff', head: '#7df9ff', armR: '#58ffd1', armL: '#58ffd1', legL: '#a6ff7d', legR: '#a6ff7d',
    wingL: '#ffd166', wingR: '#ffd166', hairL: '#ff7ad9', hairR: '#ff7ad9',
    coatL: '#8db4ff', coatR: '#8db4ff', flagcloth: '#ffb16e', flag: '#ff6b6b', root: '#ffffff',
    gear: '#ffb347', halo: '#7fe9ff', shield: '#7dffb0', jacketL: '#c0a4ff', jacketR: '#c0a4ff',
    strapL: '#ffcf6e', strapR: '#ffcf6e', cloakL: '#9b8cff', cloakR: '#b58cff', spear: '#ffe08a',
    wingTop: '#67f0d8', wingMid: '#55e6cc', wingLow: '#45d8c0', pony: '#6fe6ff'
  };
  const weightColors = [];
  for (let i = 0; i < nb; i++) weightColors.push('hsl(' + ((i * 137.508) % 360).toFixed(1) + ' 86% 64%)');
  let weightBuckets = null;

  function drawDebug(pose) {
    if (!debugCanvas || !dctx) return;
    if (!debug.bones && !debug.mesh && !debug.weights) {
      dctx.setTransform(1, 0, 0, 1, 0, 0);
      dctx.clearRect(0, 0, debugCanvas.width, debugCanvas.height);
      return;
    }
    const dpr = view.dpr, sx = view.cssW * dpr / W, sy = view.cssH * dpr / H;
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.clearRect(0, 0, debugCanvas.width, debugCanvas.height);
    dctx.setTransform(sx, 0, 0, sy, 0, 0);
    const g = pose.global;

    if (debug.mesh) {
      dctx.lineWidth = Math.max(1.2, 2.6);
      dctx.strokeStyle = 'rgba(125,225,255,.28)';
      dctx.beginPath();
      // 网格线由已蒙皮顶点位置绘制（与 WebGL 顶点使用同一套权重公式）
      const pts = computeSkinnedPose(pose);
      for (let iy = 0; iy < rows; iy++) {
        for (let ix = 0; ix < cols - 1; ix++) {
          const a = iy * cols + ix, b = a + 1;
          if (!activeVert[a] || !activeVert[b]) continue;
          const pa = a * 2, pb = b * 2;
          dctx.moveTo(pts[pa], pts[pa + 1]); dctx.lineTo(pts[pb], pts[pb + 1]);
        }
      }
      for (let ix = 0; ix < cols; ix++) {
        for (let iy = 0; iy < rows - 1; iy++) {
          const a = iy * cols + ix, b = a + cols;
          if (!activeVert[a] || !activeVert[b]) continue;
          const pa = a * 2, pb = b * 2;
          dctx.moveTo(pts[pa], pts[pa + 1]); dctx.lineTo(pts[pb], pts[pb + 1]);
        }
      }
      dctx.stroke();
    }

    if (debug.weights) {
      if (!weightBuckets) {
        weightBuckets = [];
        for (let i = 0; i < nb; i++) weightBuckets.push([]);
        for (let v = 0; v < nv; v++) {
          if (!activeVert[v]) continue;
          const bi = idxBytes[v * 4];
          weightBuckets[bi].push(v);
        }
      }
      for (let bi = 0; bi < nb; bi++) {
        const list = weightBuckets[bi];
        if (!list.length) continue;
        dctx.fillStyle = weightColors[bi];
        for (let k = 0; k < list.length; k++) {
          const v = list[k];
          const p = posePoint(bi, restX[v], restY[v], g);
          dctx.fillRect(p[0] - 3, p[1] - 3, 6, 6);
        }
      }
    }

    if (debug.bones) {
      for (let i = 0; i < nb; i++) {
        const b = bones[i];
        const pa = posePoint(i, b.a[0], b.a[1], g);
        const pb = posePoint(i, b.b[0], b.b[1], g);
        dctx.strokeStyle = 'rgba(8,12,22,.7)';
        dctx.lineWidth = 10;
        dctx.beginPath(); dctx.moveTo(pa[0], pa[1]); dctx.lineTo(pb[0], pb[1]); dctx.stroke();
        dctx.strokeStyle = GROUP_COLORS[b.group] || '#ffffff';
        dctx.lineWidth = 5.5;
        dctx.beginPath(); dctx.moveTo(pa[0], pa[1]); dctx.lineTo(pb[0], pb[1]); dctx.stroke();
        dctx.fillStyle = '#08101c';
        dctx.beginPath(); dctx.arc(pa[0], pa[1], 11, 0, SKILL_CUTIN_TAU); dctx.fill();
        dctx.fillStyle = GROUP_COLORS[b.group] || '#ffffff';
        dctx.beginPath(); dctx.arc(pa[0], pa[1], 7, 0, SKILL_CUTIN_TAU); dctx.fill();
      }
    }
    dctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // 单独计算一套蒙皮后的顶点坐标（供调试网格线使用，与 drawGl 中同一公式）
  function computeSkinnedPose(pose) {
    const g = pose.global;
    const pts = new Float32Array(nv * 2);
    // 注意：调用 drawDebug 前 drawGl 已 computeWorld；若未来解耦可在此重复 computeWorld
    for (let v = 0; v < nv; v++) {
      let x = 0, y = 0;
      const base = v * 4, rx = restX[v], ry = restY[v];
      for (let k = 0; k < 4; k++) {
        const w = wBytes[base + k];
        if (!w) continue;
        const bi = idxBytes[base + k];
        const ww = w / 255;
        x += ww * (mc[bi] * rx - ms[bi] * ry + mtx[bi]);
        y += ww * (ms[bi] * rx + mc[bi] * ry + mty[bi]);
      }
      const p = applyGlobal(x, y, g);
      pts[v * 2] = p[0]; pts[v * 2 + 1] = p[1];
    }
    return pts;
  }

  function draw(pose) {
    if (gl) drawGl(pose);
    else if (ctx2d) draw2d(pose);
    else return;
    drawDebug(pose);
  }

  function frameInfo() {
    const pi = phaseInfo();
    return {
      mode, time: time / 1000, duration: rig.duration / 1000, progress: pi.progress,
      phaseLabel: pi.phaseLabel, paused, speed, loop, ended, fps: Math.round(fps)
    };
  }

  function tick(now) {
    if (destroyed) return;
    rafId = 0;
    const dtReal = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0;
    lastNow = now;
    fpsFrames++; fpsAcc += dtReal;
    if (fpsAcc >= 0.4) { fps = fpsFrames / fpsAcc; fpsFrames = 0; fpsAcc = 0; }

    if (paused) {
      draw(lastPose || computeTargets(time / 1000).pose);
      if (onFrame) onFrame(frameInfo());
      return;
    }

    const dt = dtReal * speed;
    if (mode === 'cast') {
      time += dt * 1000;
      if (time >= rig.duration) {
        if (loop) { time = 0; resetSprings(); }
        else { time = rig.duration; ended = true; }
      }
    } else {
      time += dt * 1000;
    }

    const tSec = mode === 'cast' ? Math.min(time, rig.duration) / 1000 : time / 1000;
    const { pose, target } = computeTargets(tSec);
    stepSprings(dt, target);
    lastPose = pose;
    draw(pose);
    if (onFrame) onFrame(frameInfo());

    if (mode === 'cast' && ended && !loop) {
      if (onEnd) onEnd(frameInfo());
      return;
    }
    rafId = win.requestAnimationFrame(tick);
  }

  function ensureLoop() {
    if (destroyed || rafId) return;
    lastNow = 0;
    rafId = win.requestAnimationFrame(tick);
  }

  function resize() {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 300));
    const cssH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 450));
    const dpr = Math.min(win.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(cssW * dpr)), ph = Math.max(1, Math.round(cssH * dpr));
    view.cssW = cssW; view.cssH = cssH; view.dpr = dpr;
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    if (debugCanvas) {
      if (debugCanvas.width !== pw || debugCanvas.height !== ph) { debugCanvas.width = pw; debugCanvas.height = ph; }
      dctx = debugCanvas.getContext('2d');
    } else {
      dctx = null;
    }
    if (gl) gl.viewport(0, 0, pw, ph);
    if (started && !paused) {
      if (lastPose) draw(lastPose);
      ensureLoop();
    } else if (started) {
      if (lastPose) draw(lastPose);
      if (onFrame) onFrame(frameInfo());
    }
  }

  function startStage(img) {
    resize();
    resetSprings();
    if (typeof ResizeObserver === 'function') {
      resizeObs = new ResizeObserver(() => resize());
      resizeObs.observe(canvas);
    } else {
      win.addEventListener('resize', resize);
    }
    if (opt.autoplay !== false) {
      started = true;
      resetSprings();
      ensureLoop();
    }
    resolveReady(stage);
  }

  function boot() {
    try {
      if (!canvas) throw new Error('cutin canvas missing');
      if (!asset || !asset.bones || !asset.skin) throw new Error('cutin asset missing');
      const imgPromise = cutinLoadTexture(textureSource);
      const allowGl = opt.renderer !== 'canvas2d' && cutinHasWebGL(doc);
      gl = allowGl ? (canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false, depth: false, stencil: false })
        || canvas.getContext('experimental-webgl', { alpha: true, antialias: true, premultipliedAlpha: false })) : null;
      if (gl) {
        renderer = 'webgl';
        const vs = cutinCreateGl(gl, gl.VERTEX_SHADER, 'attribute vec2 aPos; attribute vec2 aUv; varying vec2 vUv; void main(){ vUv = aUv; gl_Position = vec4(aPos, 0.0, 1.0); }');
        const fs = cutinCreateGl(gl, gl.FRAGMENT_SHADER, 'precision mediump float; uniform sampler2D uTex; varying vec2 vUv; void main(){ vec4 c = texture2D(uTex, vUv); if(c.a < 0.008) discard; gl_FragColor = c; }');
        prog = gl.createProgram();
        gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('cutin program link failed: ' + gl.getProgramInfoLog(prog));
        posLoc = gl.getAttribLocation(prog, 'aPos');
        uvLoc = gl.getAttribLocation(prog, 'aUv');
        texLoc = gl.getUniformLocation(prog, 'uTex');
        posBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.bufferData(gl.ARRAY_BUFFER, posClip.byteLength, gl.DYNAMIC_DRAW);
        uvBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf); gl.bufferData(gl.ARRAY_BUFFER, uvData, gl.STATIC_DRAW);
        idxBuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triIdx, gl.STATIC_DRAW);
        gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
        imgPromise.then((img) => {
          if (destroyed) return;
          tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          startStage(img);
        }).catch((err) => rejectReady(err));
        return;
      }
      // WebGL 不可用：改用 Canvas2D 软件蒙皮，动作、弹簧与调试叠层保持同一套逻辑
      ctx2d = canvas.getContext('2d');
      if (!ctx2d) throw new Error('WebGL / Canvas2D unavailable');
      renderer = 'canvas2d';
      imgPromise.then((img) => {
        if (destroyed) return;
        fbImg = img;
        startStage(img);
      }).catch((err) => rejectReady(err));
    } catch (err) {
      rejectReady(err);
    }
  }

  const stage = {
    ready,
    canvas,
    get rig() { return rig; },
    get asset() { return asset; },
    get renderer() { return renderer; },
    play(config) {
      const c = config || {};
      if (destroyed) return;
      mode = c.mode === 'idle' ? 'idle' : 'cast';
      if (c.restart !== false) time = 0;
      paused = !!c.paused;
      ended = false;
      loop = c.loop != null ? !!c.loop : mode === 'idle';
      lastNow = 0;
      started = true;
      resetSprings();
      if (paused) {
        if (gl || ctx2d) { draw(lastPose); if (onFrame) onFrame(frameInfo()); }
      } else {
        ensureLoop();
      }
    },
    pause() {
      if (paused) return;
      paused = true;
      if (rafId) { win.cancelAnimationFrame(rafId); rafId = 0; }
      if (started && lastPose) draw(lastPose);
      if (onFrame) onFrame(frameInfo());
    },
    resume() {
      if (!paused) { ensureLoop(); return; }
      paused = false;
      if (mode === 'cast' && ended && !loop) { time = 0; ended = false; resetSprings(); }
      ensureLoop();
    },
    togglePause() { if (paused) this.resume(); else this.pause(); return paused; },
    setSpeed(v) { const n = Number(v); if (isFinite(n) && n > 0) speed = Math.max(0.05, Math.min(4, n)); },
    setLoop(v) { loop = !!v; },
    setDebug(patch) { if (patch) for (const k in patch) debug[k] = !!patch[k]; if (!rafId && started && lastPose) draw(lastPose); },
    // 定位到技能演出的某一时刻（按真实帧率步进重放弹簧状态，供时间轴拖拽与验收查看）
    seek(ms) {
      if (destroyed) return;
      const target = Math.max(0, Number(ms) || 0);
      if (mode === 'cast') {
        const D = rig.duration;
        const end = Math.min(D, target);
        time = 0; ended = false;
        resetSprings();
        const steps = Math.max(1, Math.ceil(end / 1000 * 240));
        const h = (end / 1000) / steps;
        for (let s = 1; s <= steps; s++) {
          time = end * s / steps;
          const cur = computeTargets(Math.min(time, D) / 1000);
          stepSprings(h, cur.target);
        }
        time = end;
        ended = end >= D && !loop;
        lastPose = computeTargets(Math.min(time, D) / 1000).pose;
      } else {
        time = target;
        resetSprings();
      }
      if ((gl || ctx2d) && lastPose) {
        draw(lastPose);
        if (onFrame) onFrame(frameInfo());
      }
      if (started && !paused && !(mode === 'cast' && ended && !loop)) ensureLoop();
    },
    resize,
    getState() { return frameInfo(); },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId) { win.cancelAnimationFrame(rafId); rafId = 0; }
      if (resizeObs) { try { resizeObs.disconnect(); } catch (e) {} resizeObs = null; }
      win.removeEventListener('resize', resize);
      try {
        if (gl) {
          if (tex) gl.deleteTexture(tex);
          if (posBuf) gl.deleteBuffer(posBuf);
          if (uvBuf) gl.deleteBuffer(uvBuf);
          if (idxBuf) gl.deleteBuffer(idxBuf);
          if (prog) gl.deleteProgram(prog);
          const lose = gl.getExtension('WEBGL_lose_context');
          if (lose) lose.loseContext();
        }
      } catch (e) {}
      gl = null;
      ctx2d = null;
      fbImg = null;
      fbTriList = null;
    }
  };
  boot();
  return stage;
}

// ---------------- 游戏内切入层服务 ----------------
let SKILL_CUTIN_STYLE_READY = false;
function ensureSkillCutinStyles() {
  if (SKILL_CUTIN_STYLE_READY) return;
  const doc = document;
  if (doc.getElementById('skill-cutin-style')) { SKILL_CUTIN_STYLE_READY = true; return; }
  const style = doc.createElement('style');
  style.id = 'skill-cutin-style';
  style.textContent = `
.skill-cutin-layer{position:fixed;inset:0;z-index:95;pointer-events:none;overflow:hidden;contain:strict;-webkit-user-select:none;user-select:none}
.skill-cutin-card{--cutin-in-x:64px;--cutin-in-y:12px;--cutin-in-r:1.2deg;--cutin-c1:#ff3d5f;--cutin-c2:#ffb347;--cutin-c3:#ffe7bd;--cutin-glow:rgba(255,61,95,.62);--cutin-glow-soft:rgba(255,61,95,.3);position:absolute;opacity:0;will-change:transform,opacity;isolation:isolate}
.skill-cutin-card.is-in{animation:skillCutinIn .4s cubic-bezier(.17,.84,.28,1) both}
.skill-cutin-card.is-out{animation:skillCutinOut .44s cubic-bezier(.45,.02,.72,.42) both}
@keyframes skillCutinIn{0%{opacity:0;transform:translate3d(var(--cutin-in-x),var(--cutin-in-y),0) scale(.93) rotate(var(--cutin-in-r))}62%{opacity:1;transform:translate3d(0,-5px,0) scale(1.012) rotate(0deg)}100%{opacity:1;transform:translate3d(0,0,0) scale(1) rotate(0deg)}}
@keyframes skillCutinOut{0%{opacity:1;transform:translate3d(0,0,0) scale(1) rotate(0deg)}100%{opacity:0;transform:translate3d(calc(var(--cutin-in-x) * .45),-18px,0) scale(.965) rotate(calc(var(--cutin-in-r) * -.6))}}
.skill-cutin-aura{position:absolute;z-index:-3;left:50%;top:52%;width:205%;aspect-ratio:1;transform:translate(-50%,-50%);background:radial-gradient(circle,rgba(255,110,110,.36) 0%,rgba(255,120,90,.2) 26%,rgba(255,70,90,.08) 48%,transparent 68%);filter:blur(18px);pointer-events:none;opacity:.92;animation:skillCutinAura 2.2s ease-in-out infinite alternate}
@keyframes skillCutinAura{0%{opacity:.55;transform:translate(-50%,-50%) scale(.9)}100%{opacity:.95;transform:translate(-50%,-50%) scale(1.08)}}
.skill-cutin-ground{position:absolute;z-index:-1;left:50%;bottom:2%;width:82%;height:14%;transform:translateX(-50%);border-radius:50%;pointer-events:none;background:radial-gradient(ellipse at 50% 50%,var(--cutin-glow) 0%,var(--cutin-glow-soft) 34%,transparent 72%);filter:blur(10px);opacity:.5;animation:skillCutinGround 2.4s ease-in-out infinite alternate}
@keyframes skillCutinGround{0%{opacity:.32;transform:translateX(-50%) scaleX(.86)}100%{opacity:.58;transform:translateX(-50%) scaleX(1.06)}}
.skill-cutin-bloom{position:absolute;z-index:-2;left:50%;top:46%;width:136%;aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;pointer-events:none;background:radial-gradient(circle,rgba(255,255,255,.46) 0%,rgba(255,255,255,.16) 22%,transparent 58%);filter:blur(9px);opacity:0;animation:skillCutinBloom 1.9s cubic-bezier(.2,.7,.2,1) .1s both}
@keyframes skillCutinBloom{0%{opacity:0;transform:translate(-50%,-50%) scale(.45)}22%{opacity:.72;transform:translate(-50%,-50%) scale(1.02)}48%{opacity:.36;transform:translate(-50%,-50%) scale(1.18)}100%{opacity:0;transform:translate(-50%,-50%) scale(1.34)}}
.skill-cutin-ring{position:absolute;left:50%;top:49%;width:96%;aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;pointer-events:none;background:conic-gradient(from 0deg,transparent 0deg,var(--cutin-c2) 42deg,transparent 108deg,var(--cutin-c1) 190deg,transparent 260deg,var(--cutin-c3) 330deg,transparent 360deg);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 5px),#000 calc(100% - 4px));mask:radial-gradient(farthest-side,transparent calc(100% - 5px),#000 calc(100% - 4px));opacity:.64;animation:skillCutinSpin 7s linear infinite}
.skill-cutin-ring.r2{width:76%;opacity:.38;animation-duration:10s;animation-direction:reverse}
@keyframes skillCutinSpin{to{transform:translate(-50%,-50%) rotate(360deg)}}
.skill-cutin-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;filter:drop-shadow(0 0 7px var(--cutin-glow)) drop-shadow(0 0 26px var(--cutin-glow-soft))}
.skill-cutin-embers{position:absolute;inset:-6% -10% 0 -10%;pointer-events:none;overflow:visible;z-index:3}
.skill-cutin-ember{position:absolute;left:var(--ex);bottom:6%;width:var(--es);height:var(--es);border-radius:50%;background:var(--cutin-c2);box-shadow:0 0 7px var(--cutin-glow),0 0 16px var(--cutin-glow-soft);opacity:0;animation:skillCutinEmber var(--ed) cubic-bezier(.18,.6,.35,1) var(--dl) infinite}
@keyframes skillCutinEmber{0%{opacity:0;transform:translate3d(0,0,0) scale(.6)}18%{opacity:.95}70%{opacity:.75}100%{opacity:0;transform:translate3d(var(--ex2),-150px,0) scale(.2)}}
.skill-cutin-static{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 0 14px var(--cutin-glow)) drop-shadow(0 0 30px var(--cutin-glow-soft))}
@media (prefers-reduced-motion: reduce){.skill-cutin-card.is-in,.skill-cutin-card.is-out{transition:opacity .25s ease;animation:none}.skill-cutin-card.is-in{opacity:1}.skill-cutin-card.is-out{opacity:0}.skill-cutin-aura,.skill-cutin-ground,.skill-cutin-bloom,.skill-cutin-ring,.skill-cutin-ember{animation:none;display:none}}
`;
  doc.head.appendChild(style);
  SKILL_CUTIN_STYLE_READY = true;
}

function createSkillCutinService() {
  let active = null;
  let seq = 0;
  const preloadCache = Object.create(null);

  function preload(skillId) {
    const asset = typeof SKILL_CUTIN_ASSETS !== 'undefined' ? SKILL_CUTIN_ASSETS[skillId] : null;
    if (!asset || !asset.texture) return null;
    if (preloadCache[skillId]) return preloadCache[skillId];
    const img = new Image();
    img.decoding = 'async';
    img.src = asset.texture;
    preloadCache[skillId] = img;
    return img;
  }

  function cleanupActive() {
    if (!active) return;
    const a = active;
    active = null;
    if (a.exitTimer) clearTimeout(a.exitTimer);
    if (a.endTimer) clearTimeout(a.endTimer);
    try { if (a.stage) a.stage.destroy(); } catch (e) {}
    try { if (a.onResize) window.removeEventListener('resize', a.onResize); } catch (e) {}
    try { if (a.layoutObs) a.layoutObs.disconnect(); } catch (e) {}
    try { if (a.layer && a.layer.parentNode) a.layer.parentNode.removeChild(a.layer); } catch (e) {}
  }

  function layoutActive() {
    if (!active) return;
    const a = active;
    const W = window.innerWidth, H = window.innerHeight;
    const card = a.card;
    const board = document.getElementById('board');
    const scroll = document.getElementById('boardScroll');
    const boardRect = board ? board.getBoundingClientRect() : null;
    const scrollRect = scroll ? scroll.getBoundingClientRect() : null;

    // 人物固定出现在棋盘可见区域的正中心（大棋盘/缩放时取当前可见棋盘范围），不再躲到旁边空白区。
    let left = 0, top = 0, right = W, bottom = H;
    if (boardRect && boardRect.width > 0 && boardRect.height > 0) {
      left = scrollRect ? Math.max(boardRect.left, scrollRect.left) : boardRect.left;
      right = scrollRect ? Math.min(boardRect.right, scrollRect.right) : boardRect.right;
      top = scrollRect ? Math.max(boardRect.top, scrollRect.top) : boardRect.top;
      bottom = scrollRect ? Math.min(boardRect.bottom, scrollRect.bottom) : boardRect.bottom;
      if (right - left < 40 || bottom - top < 40) { left = 0; right = W; top = 0; bottom = H; }
    }
    left = Math.max(8, Math.min(W - 48, left));
    right = Math.min(W - 8, Math.max(48, right));
    top = Math.max(64, Math.min(H - 80, top));
    bottom = Math.min(H - 8, Math.max(140, bottom));
    if (right - left < 80) { left = 8; right = W - 8; }
    if (bottom - top < 120) { top = 64; bottom = H - 8; }
    const visW = Math.max(60, right - left);
    const visH = Math.max(120, bottom - top);
    const cx = (left + right) / 2;
    const cy = (top + bottom) / 2;

    let w;
    if (W >= 760) {
      const maxH = Math.max(180, Math.min(visH * 0.86, H - 84));
      w = Math.min(440, maxH / 1.5, visW * 0.62);
      w = Math.max(170, w);
    } else {
      const maxH = Math.max(160, Math.min(visH * 0.78, H - 120));
      w = Math.min(236, W * 0.5, maxH / 1.5);
      w = Math.max(140, w);
    }
    const h = w * 1.5;
    const x = Math.max(8, Math.min(W - w - 8, cx - w / 2));
    const y = Math.max(64, Math.min(H - h - 8, cy - h / 2));
    const fromX = cx < W * 0.5 ? -64 : 64;
    const fromR = fromX < 0 ? -1.25 : 1.25;

    card.style.left = Math.round(x) + 'px';
    card.style.top = Math.round(y) + 'px';
    card.style.width = Math.round(w) + 'px';
    card.style.height = Math.round(h) + 'px';
    card.style.setProperty('--cutin-in-x', fromX.toFixed(1) + 'px');
    card.style.setProperty('--cutin-in-r', fromR.toFixed(2) + 'deg');
    if (a.stage) a.stage.resize();
  }

  function play(skillId) {
    const rig = typeof SKILL_CUTIN_RIGS !== 'undefined' ? SKILL_CUTIN_RIGS[skillId] : null;
    const asset = typeof SKILL_CUTIN_ASSETS !== 'undefined' ? SKILL_CUTIN_ASSETS[skillId] : null;
    if (!rig || !asset || typeof document === 'undefined') return false;
    cleanupActive();
    ensureSkillCutinStyles();
    const token = ++seq;
    const doc = document;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const layer = doc.createElement('div');
    layer.className = 'skill-cutin-layer';
    layer.setAttribute('aria-hidden', 'true');
    const card = doc.createElement('div');
    card.className = 'skill-cutin-card';
    card.style.setProperty('--cutin-c1', rig.palette.c1);
    card.style.setProperty('--cutin-c2', rig.palette.c2);
    card.style.setProperty('--cutin-c3', rig.palette.c3);
    card.style.setProperty('--cutin-glow', cutinHexToRgba(rig.palette.c1, 0.62));
    card.style.setProperty('--cutin-glow-soft', cutinHexToRgba(rig.palette.c1, 0.3));
    layer.appendChild(card);

    // 只保留无边界的光影层：柔和背光、中心光晕、脚下光池、旋转光环与光尘，不绘制任何底板或矩形背景。
    const aura = doc.createElement('div'); aura.className = 'skill-cutin-aura'; if (rig.palette.aura) aura.style.background = rig.palette.aura; card.appendChild(aura);
    const ground = doc.createElement('div'); ground.className = 'skill-cutin-ground'; card.appendChild(ground);
    const bloom = doc.createElement('div'); bloom.className = 'skill-cutin-bloom';
    bloom.style.background = 'radial-gradient(circle,rgba(255,255,255,.46) 0%,' + cutinHexToRgba(rig.palette.c2, 0.22) + ' 22%,' + cutinHexToRgba(rig.palette.c1, 0.12) + ' 42%,transparent 64%)';
    card.appendChild(bloom);
    const ring1 = doc.createElement('div'); ring1.className = 'skill-cutin-ring'; card.appendChild(ring1);
    const ring2 = doc.createElement('div'); ring2.className = 'skill-cutin-ring r2'; card.appendChild(ring2);

    const rec = { token, layer, card, stage: null, exitTimer: 0, endTimer: 0, onResize: null, layoutObs: null };
    active = rec;
    // 棋盘尺寸/位置在对局首次排版后仍可能变化（例如冷启动字体/面板稳定），尺寸变化时把人物重新对回可见棋盘中心。
    if (typeof ResizeObserver === 'function') {
      try {
        rec.layoutObs = new ResizeObserver(() => { if (active === rec) layoutActive(); });
        const boardEl = doc.getElementById('board');
        const scrollEl = doc.getElementById('boardScroll');
        if (boardEl) rec.layoutObs.observe(boardEl);
        if (scrollEl) rec.layoutObs.observe(scrollEl);
      } catch (e) { rec.layoutObs = null; }
    }

    // 减少动态效果偏好：直接降级为静帧淡入；其余环境优先 WebGL，被禁用时舞台内部自动切 Canvas2D 蒙皮。
    if (reduce) {
      const img = doc.createElement('img');
      img.className = 'skill-cutin-static';
      img.alt = '';
      img.src = asset.texture;
      card.appendChild(img);
      layoutActive();
      doc.body.appendChild(layer);
      requestAnimationFrame(() => { if (active === rec) card.classList.add('is-in'); });
      rec.endTimer = setTimeout(() => { if (active && active.token === token) cleanupActive(); }, Math.min(1900, rig.duration));
      return true;
    }

    const canvas = doc.createElement('canvas');
    canvas.className = 'skill-cutin-canvas';
    card.appendChild(canvas);
    const embers = doc.createElement('div'); embers.className = 'skill-cutin-embers'; card.appendChild(embers);
    for (let i = 0; i < 16; i++) {
      // 确定性伪随机：不使用 Math.random，避免打乱游戏/测试既有的随机序列。
      const f1 = Math.abs(Math.sin((i + 1) * 12.9898 + 4.1414) * 43758.5453) % 1;
      const f2 = Math.abs(Math.sin((i + 1) * 78.233 + 1.2345) * 12543.853) % 1;
      const f3 = Math.abs(Math.sin((i + 1) * 39.3467 + 2.7182) * 24634.6345) % 1;
      const f4 = Math.abs(Math.sin((i + 1) * 5.7163 + 0.5772) * 96321.123) % 1;
      const sp = doc.createElement('span');
      sp.className = 'skill-cutin-ember';
      sp.style.setProperty('--ex', (8 + f1 * 84).toFixed(1) + '%');
      sp.style.setProperty('--ex2', ((f2 - 0.5) * 70).toFixed(0) + 'px');
      sp.style.setProperty('--es', (2.4 + f3 * 3.8).toFixed(1) + 'px');
      sp.style.setProperty('--ed', (1.3 + f4 * 1.5).toFixed(2) + 's');
      sp.style.setProperty('--dl', (f1 * 1.1).toFixed(2) + 's');
      embers.appendChild(sp);
    }
    doc.body.appendChild(layer);
    layoutActive();

    let stage;
    try {
      stage = createSkillCutinStage({
        canvas,
        asset,
        rig,
        textureSource: preloadCache[skillId] || asset.texture,
        autoplay: false,
        onFrame: null,
        onEnd: null
      });
    } catch (e) {
      // 极端环境（如 WebGL 初始化异常）退化为静帧淡入
      card.innerHTML = '';
      const img = doc.createElement('img'); img.className = 'skill-cutin-static'; img.alt = ''; img.src = asset.texture; card.appendChild(img);
      requestAnimationFrame(() => { if (active === rec) card.classList.add('is-in'); });
      rec.endTimer = setTimeout(() => { if (active && active.token === token) cleanupActive(); }, Math.min(1900, rig.duration));
      return true;
    }
    rec.stage = stage;
    rec.onResize = () => { if (active === rec) layoutActive(); };
    window.addEventListener('resize', rec.onResize);

    stage.ready.then(() => {
      if (!active || active.token !== token) { try { stage.destroy(); } catch (e) {} return; }
      layoutActive();
      stage.play({ mode: 'cast', loop: false, paused: false });
      card.classList.add('is-in');
      const exitAt = Math.max(120, rig.duration - rig.exitLead);
      rec.exitTimer = setTimeout(() => {
        if (!active || active.token !== token) return;
        card.classList.remove('is-in');
        card.classList.add('is-out');
      }, exitAt);
      rec.endTimer = setTimeout(() => {
        if (active && active.token === token) cleanupActive();
      }, rig.duration + 40);
    }).catch(() => {
      if (!active || active.token !== token) return;
      // 回退：静帧淡入
      try { card.innerHTML = ''; } catch (e) {}
      const img = doc.createElement('img'); img.className = 'skill-cutin-static'; img.alt = ''; img.src = asset.texture; card.appendChild(img);
      layoutActive();
      card.classList.add('is-in');
      rec.endTimer = setTimeout(() => { if (active && active.token === token) cleanupActive(); }, Math.min(1900, rig.duration));
    });
    return true;
  }

  function cancelAll() { cleanupActive(); }
  function cancel(skillId) { if (active) cleanupActive(); }

  return { play, cancelAll, cancel, preload, isPlaying: () => !!active };
}