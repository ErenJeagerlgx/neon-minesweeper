# 01 · 模块依赖地图与 AudioFX 可行性评估

> 基线：`main` 分支 `7d9f527`（《霓虹雷区》3.3.0，Cloudflare Pages + Workers + D1）。
> 本文件属于第一阶段工程化交付，代码在 `feature/audiofx-module` 分支上完成，**未合并 main、未部署线上**。
> 文内行号均为迁移后 `index.html` 的行号（迁移只替换了 AudioFX 区段，其余代码行号整体约 +8 行）。

---

## 1. 运行时总览

整个前端仍是**一个 `index.html` 单文件**：`<script>` IIFE 从第 1941 行开始，到 `window.NeonMines = Object.freeze({...})`（第 7382 行）结束。浏览器全局唯一暴露的游戏调试/验收入口仍是 `window.NeonMines`，本次迁移**没有新增任何 window/globalThis 属性**。

```
浏览器
└─ index.html（单文件，file:// 可直接打开）
   └─ 主 IIFE（1941–7445，'use strict'）
      ├─ i18n 层：LANG / T / BI / tx（1948–）
      ├─ 状态对象：S（2233）
      ├─ 本地存储/最佳成绩：bestCache / safeGet / safeSet / safeRemove（约 2400–2414）
      ├─ AudioFX（模块源 frontend/audiofx.js -> 内联 createAudioFX 2417–2520，实例 2521）
      ├─ DOM 缓存 el + collectDom（2527）
      ├─ 偏好与音效按钮：loadPrefs / updateSoundBtn（2584–2594）
      ├─ 视觉特效：FX（2696）与 ImmortalAura（3111）
      ├─ 账号与云同步：Cloud / cloudApi / cloudInit（3373 / 3495 / 3672）
      ├─ 棋盘与玩法：startNewGame（4225）、buildBoardDOM（4294）、fitBoard（4359）、
      │  handleLeftClick（6691）、toggleFlag（6671）、checkWin（6228）、lose（6741）
      ├─ 技能：onBoomButton（6305）、executeBoom（6388）、onSweepButton（6438）、
      │  executeSweep（6463）、onGuessButton（6515）、handleGuessPick（6535）、
      │  onImmortalButton（6584）、handleImmortalPick（6605）、cancelArmed（6658）
      ├─ 结算与云同步：recordFinishedGame（3554）、syncAll（5850）
      └─ 事件与启动：bindBoardTouchGestures（7020）、bindEvents（7209）、初始化
```

---

## 2. 关键全局状态与边界

| 名称 | 定义/位置 | 拥有的数据 | 主要读取者 | 主要写入者 |
|---|---|---|---|---|
| `S` | 2233 | 对局配置（mode/difficulty/size/rows/cols/totalMines/totalCells）、`cells` 棋盘、`status`、`minesPlaced`、计时（`elapsed/clockStart/timerId`）、技能状态（`boom/sweep/guess/immortal/revive`）、`soundOn`、`zoom`、`flagMode`、`stats/logs/resultDismissed` 等 | 几乎所有 UI/玩法/技能/FX/Cloud/AudioFX（仅 `soundOn`） | `startNewGame`、`placeMines`、`revealFrom`、`handleLeftClick`、`toggleFlag`、各技能函数、`loadPrefs`、`setLanguage`、云同步 hydrate 等 |
| `LANG` / `T` / `BI` / `tx` | 1948–1955 | 当前语言（`localStorage['neon-minesweeper-lang-v1']`）、双语文本包装 | 所有 UI/Toast/日志/浮字/Cloud | `setLanguage`（2159） |
| `el` + `collectDom` | 2527 | 全部 DOM 引用（board、boardScroll、soundBtn、技能面板、弹窗等） | UI/技能/FX/Cloud | `collectDom`（初始化一次） |
| `AudioFX` | 模块源 `frontend/audiofx.js`；内联实例 2521 | 仅 WebAudio 上下文 `ctx` | 59 处音效调用点 | 自身 `getCtx` 与测试重置 `ctx` |
| `FX` | 2696 | Canvas 粒子/光环/光束/浮字；`count()`、`debugInfo()` | 技能、开局/翻开动画、结算、`window.NeonMines.fxCount/FX` | `FX.init/resize/clear` 及触发方法 |
| `ImmortalAura` | 3111 | 不死之身共享呼吸光环 Canvas 循环 | 技能、布局、`window.NeonMines.ImmortalAura` | `startNewGame`、`fitBoard`、技能激活/结束 |
| `Cloud` | 3373 | 登录态、云端战绩/最佳、待上传队列、同步状态、Turnstile 配置 | 结算、账号弹窗、`setLanguage`、`window.NeonMines.cloud*` | `cloudInit`、`cloudSubmitLogin/Register`、`recordFinishedGame`、`cloudManualSync` 等 |
| `bestCache` / `safeGet` / `safeSet` / `safeRemove` | 约 2400–2414 | 本地最佳成绩缓存；localStorage 安全读写 | 最佳成绩显示、历史、设置、Cloud 游客备份 | 对局结束、设置切换、Cloud 合并 |

### 2.1 持久化键（本次未改动）

- `neon-minesweeper-sound-v1`：`'on'` / `'off'`（`loadPrefs` 2584–2587 读取；`bindEvents` 音效按钮 7308–7313 写回；`safeGet` 缺省视为开启）。
- `neon-minesweeper-lang-v1`：`'zh'` / `'en'`。
- 历史/最佳/云缓存/待上传队列等键保持原样（见 `docs/模块化架构与迁移路线图.md` Phase 5 列表）。
- `window.NeonMines` 仍暴露测试入口（`state/startNewGame/handleLeftClick/toggleFlag/FX/ImmortalAura/cloud*` 等），迁移前后键集合逐项相同（见 `tests/phase1/evidence/comparison.json`）。

---

## 3. 关键调用链

### 3.1 启动

```
init()
├─ initStaticI18n / collectDom()（2527）
├─ buildControlOptions()
├─ loadPrefs()（2584）→ S.soundOn = saved !== 'off'
├─ updateSoundBtn()（2588）→ aria-pressed / innerHTML / label
├─ bindEvents()（7209）→ soundBtn 点击 7308–7313
├─ renderLogs()
├─ startNewGame()（4225）→ buildBoardDOM()（4294）→ fitBoard()（4359）
└─ cloudInit()（3672）→ GET /api/state（游客态完成 cloud.ready）
```

### 3.2 输入与结算

```
点击格子 → handleLeftClick(idx)（6691）
├─ startRoundWithFirstClick → placeMines → revealFrom → AudioFX.reveal(count)（6725）
├─ 翻开动画 / afterBoardChange / syncAll
├─ checkWin()（6228）→ AudioFX.win()（6242）→ recordFinishedGame('won')（3554）
└─ 踩雷 → lose(idx)（6741）→ AudioFX.lose()（6752）→ recordFinishedGame('lost') → Cloud 同步

右键/标记 → toggleFlag(idx)（6671）→ AudioFX.deny()（6679）/ AudioFX.flag(on)（6684）
```

### 3.3 技能链（现状：逻辑分散在核心函数中，是下一阶段“技能注册中心”的首要改造对象）

```
雷区爆破：handleLeftClick → advanceBoomCharge（charge@4994）
        → onBoomButton（click/deny/arm @6309/6314/6320）
        → handleBoomTarget → executeBoom（charge/boom @6419/6431）
        → onBoomUpgrade（charge@6367）→ unlockSweepI/II（charge@6333/6346）
横扫千军：onSweepButton（click/deny/arm @6443/6447/6453）→ executeSweep（sweep@6508）
无伤猜测：onGuessButton（click/deny/arm @6520/6525/6530）→ handleGuessPick（deny/defuse/reveal @6543/6568/6576）
        → applyGuessResult（charge@5706）
不死之身：grantImmortalByRect（charge@5121）/ advanceImmortalCharge（charge@5007）
        → onImmortalButton（click/deny/immortalArm @6589/6593/6600）
        → handleImmortalPick（deny/rebirth/reveal @6611/6633/6642）
起死回生：tryPassiveRevive（revive@5065）→ 被动触发（仅技能模式困难/地狱 + 极难 XXL）
取消：cancelArmed（click@6665）
```

---

## 4. AudioFX 依赖审计与可行性结论

### 4.1 迁移前实现（3.3.0 `7d9f527`）

- 位置：`index.html` 原 2415–2514 行，`const AudioFX = { ctx:null, getCtx(), tone(...), noise(...), ... }`。
- 入口：`getCtx()` 第一行 `if(!S.soundOn) return null;`，之后 `window.AudioContext || window.webkitAudioContext`；`ctx.state === 'suspended'` 时 `ctx.resume().catch(()=>{})`；全程 `try/catch` 返回 `null` 兜底。
- 调用：`AudioFX.<method>()` 共 **59 处**（`click` 27、`deny` 9、`charge` 8、`arm` 3、`reveal` 3，`revive/win/boom/sweep/defuse/immortalArm/rebirth/flag/lose` 各 1；`guessSafe`、`reviveCharge` 已定义但当前无调用点）。

### 4.2 依赖结论

| 审计项 | 结果 |
|---|---|
| 业务全局依赖 | **仅** `S.soundOn`（布尔开关）；不访问 `S` 其他字段 |
| DOM 依赖 | 无（不查询/不修改任何元素） |
| 其他模块依赖 | 不依赖 `T/LANG`、`FX`、`ImmortalAura`、`Cloud`、`el`、bestCache |
| 本地存储依赖 | 无（`localStorage` 读写集中在 `loadPrefs`/`bindEvents`） |
| 浏览器 API | `window.AudioContext \|\| window.webkitAudioContext`、`OscillatorNode`、`GainNode`、`AudioBufferSourceNode`、`BiquadFilterNode`、`AudioParam`（`setValueAtTime` / `exponentialRampToValueAtTime`） |
| 外部资源 | 无（白噪声缓冲由 `Math.random()` 现场生成；无音频文件/网络请求） |
| 公开可写属性 | `ctx`（测试与复用需要可读写；迁移后用 getter/setter 保持） |
| 全局污染 | 无（内联块仍在主 IIFE 作用域内；迁移前后均无 `window.AudioFX`） |

**可行性结论：依赖边界清晰，适合作为第一个独立模块迁移。** 采用“ESM 模块源 + 构建期内联装配”的方式，可同时满足单文件直接打开、零新增网络请求、零新增全局变量与行为逐事件不变。

### 4.3 音效方法清单（16 个方法 + 2 个底层方法）

`getCtx`、`tone`、`noise`、`click`、`flag(on)`、`reveal(count)`、`arm`、`boom(hits)`、`defuse`、`guessSafe`、`immortalArm`、`rebirth`、`reviveCharge`、`revive`、`charge`、`sweep(level)`、`win`、`lose`、`deny`。

完整参数、固定音量/包络与接口说明见 [`02-AudioFX模块接口说明.md`](02-AudioFX模块接口说明.md)；24 组调用的 898 条 WebAudio 遥测事件在迁移前后逐事件完全一致，见 [`04-迁移前后对照测试报告.md`](04-迁移前后对照测试报告.md)。

---

## 5. 模块依赖边界（迁移后）

```
frontend/audiofx.js（ESM 源，唯一事实来源）
   └─ export function createAudioFX({ isEnabled })
        依赖：isEnabled()（由主 IIFE 注入 () => S.soundOn）+ 浏览器 WebAudio API
        ▲
        │ scripts/audiofx-module.mjs 去掉 export、生成内联块（标记 /* <audiofx-module:start/end> */）
        │ scripts/sync-audiofx.mjs 写回 index.html；scripts/build-site.mjs 构建 dist 时强制按模块源装配
        │ scripts/check-syntax.mjs 检查同步、唯一实例、未挂载 window
        │
index.html 主 IIFE 内：function createAudioFX(...) { ... }
                     const AudioFX = createAudioFX({ isEnabled: () => S.soundOn });（2521，作用域与旧版一致）

59 处业务调用点：AudioFX.click() / AudioFX.charge() / ...（文本零改动、调用时机零改动）
```

**边界规则（后续迁移请沿用）**：

1. `frontend/audiofx.js` 不得 import 其他前端模块，不得访问 DOM / `S` / `T` / `FX` / `Cloud` / `localStorage`；所有环境依赖通过 `createAudioFX({ isEnabled })` 注入。
2. `index.html` 中 AudioFX 区段是生成物，只改 `frontend/audiofx.js` 后执行 `npm run sync:audiofx`，避免双源漂移。
3. 其他模块只能调用 `AudioFX` 的方法，不得直接操作 `AudioFX.ctx`（测试探针除外）。
4. 任何新增音效方法必须同时更新模块源、接口文档与 `tests/phase1` 遥测签名用例。

---

## 6. 依赖地图对下一阶段的意义

- 游戏核心仍是一个大 IIFE，`S` 是全局共享状态；**技能相关字段（`S.boom/sweep/guess/immortal/revive`）目前与核心状态混在一起，技能分支散落在 `startNewGame`、`handleLeftClick`、`toggleFlag`、`syncAll`、`recordFinishedGame`、多个按钮处理函数与 `bindEvents` 中**。
- 这正是用户提出的“技能注册中心 → 技能 A/B/C → 游戏核心系统统一接口调用”目标架构要解决的问题；目标设计见 [`06-下一阶段目标架构-技能注册中心.md`](06-下一阶段目标架构-技能注册中心.md)。
- 按《新阶段要求.md》，**第一阶段不做技能系统/求解器/双 Canvas/i18n 重构**；本阶段仅用依赖地图锁定边界，供后续分阶段迁移。