# 02 · AudioFX 模块接口说明

> 模块源（唯一事实来源）：`frontend/audiofx.js`（125 行，6,581 字节，SHA-256 前缀 `d1e8873c3d53`）。
> 装配结果：`index.html` 内联块（108 行，5,574 字节），实例为 `const AudioFX = createAudioFX({ isEnabled: () => S.soundOn });`（第 2521 行）。

---

## 1. 模块导出

```js
// frontend/audiofx.js
export function createAudioFX(options = {}) -> AudioFX
```

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `options.isEnabled` | `() => boolean` | `() => true` | 是否允许创建/操作 `AudioContext`。当前由主 IIFE 注入 `() => S.soundOn`，与原 `getCtx()` 首行 `if(!S.soundOn) return null;` 完全等价 |

- 模块不访问任何全局变量（除 `window.AudioContext` / `window.webkitAudioContext`），不依赖 DOM、`S`、`T`、`FX`、`Cloud`、`localStorage`。
- 返回一个普通对象 `AudioFX`；**不导出其他符号，不产生任何 window 全局**。
- 代码为经典对象方法（`this.getCtx()` / `this.tone()` / `this.noise()`），调用方式必须保持 `AudioFX.click()`、`AudioFX.tone(...)` 这种成员调用（与 3.3.0 一致；原实现同样依赖 `this`）。

---

## 2. 属性

| 属性 | 定义 | 说明 |
|---|---|---|
| `ctx` | getter / setter（初始 `null`） | 当前 `AudioContext`。读取返回当前上下文；赋值为 `null` 可重置上下文（测试与调试用）。与 3.3.0 可读写数据属性 `ctx:null` 行为兼容；枚举性一致 |

**静音门控**：`isEnabled()` 返回 `false` 时，`getCtx()` **立即返回 `null`**，不会访问 `window.AudioContext`、不会检查或创建上下文、不会调用 `resume()`。所有公开音效方法在 `getCtx()` 返回 `null` 时直接返回，零 WebAudio 操作。

---

## 3. 方法一览

### 3.1 底层方法

| 方法 | 行为 |
|---|---|
| `getCtx()` | 若 `!isEnabled()` 返回 `null`；`try` 内懒创建 `new (window.AudioContext \|\| window.webkitAudioContext)()`；若 `ctx.state === 'suspended'` 调用 `ctx.resume().catch(()=>{})`；返回 `ctx`；任何异常返回 `null` |
| `tone(freq, dur, type, vol, slideTo, delay)` | 默认 `dur=0.08, type='sine', vol=0.03, delay=0`；`t0=ctx.currentTime+delay`；创建振荡器+增益：频率 `setValueAtTime(freq,t0)`，有 `slideTo` 时 `exponentialRampToValueAtTime(Math.max(20,slideTo),t0+dur)`；增益从 `0.0001` 指数升至 `Math.max(0.0002,vol)`（`t0+0.012`）再指数降至 `0.0001`（`t0+dur`）；连接 `osc → gain → destination`；`start(t0)`、`stop(t0+dur+0.03)`；异常静默捕获 |
| `noise(dur, vol, cutoff, delay)` | 默认 `dur=0.3, vol=0.14, cutoff=300, delay=0`；`t0=ctx.currentTime+delay`；`len=Math.max(1, Math.floor(ctx.sampleRate*dur))`；单声道缓冲 `data[i]=(Math.random()*2-1)*(1-i/len)`；`BufferSource → lowpass BiquadFilter → Gain → destination`；滤波器频率从 `Math.max(120,cutoff*2.2)` 指数降至 `Math.max(60,cutoff)`（`t0+dur`）；增益从 `vol` 指数降至 `0.0001`；`start(t0)`；异常静默捕获 |

### 3.2 音效方法（固定参数，迁移前后逐项不变）

| 方法 | 合成配方（频率/时长/波形/音量/滑音/延迟） |
|---|---|
| `click()` | `tone(520, .045, 'triangle', .022, 660)` |
| `flag(on)` | `on=true`：`tone(820, .055, 'sine', .026, 980)`；`on=false`：`tone(440, .055, 'sine', .026, 340)` |
| `reveal(count)` | `count>=12`：`[392,523,659,784,1047]`；`count>=4`：`[440,587,784]`；否则 `[480,640]`；逐音 `tone(f, .08, 'triangle', .02, null, i*0.04)` |
| `arm()` | `tone(520,.07,'square',.016,760)` + `tone(880,.1,'sine',.022,1320,.06)` |
| `boom(hits)` | `noise(.55,.25,150)` + `tone(95,.55,'sine',.18,36)`；`hits>0` 追加 `tone(1500,.14,'triangle',.03,420,.04)` |
| `defuse()` | `tone(784,.09,'sine',.032,1175)` + `tone(1175,.18,'sine',.028,1568,.08)` |
| `guessSafe()` | `[659,880,1175]` 逐音 `tone(f,.14,'triangle',.026,null,i*.055)` *(当前无业务调用点，接口保留)* |
| `immortalArm()` | `tone(196,.24,'sine',.07,262)` + `tone(392,.26,'triangle',.028,523,.08)` + `tone(659,.32,'sine',.022,784,.16)` |
| `rebirth()` | `noise(.7,.15,520,0)` + `tone(98,1.05,'sine',.11,49,0)` + `[261.6,392,523.3,659.3,784,1046.5,1318.5]`（`.42,'triangle',.034`，延迟 `.08+i*.07`）+ `tone(1568,.55,'sine',.03,2093,.62)` |
| `reviveCharge()` | `[392,523.3,659.3,880]`（`.18,'triangle',.028`，延迟 `i*.07`）+ `tone(1046.5,.38,'sine',.028,1318.5,.3)` *(当前无业务调用点，接口保留)* |
| `revive()` | `noise(.38,.2,880,0)`；`82Hz` 四次心跳（`.28/.28/.3/.3`，音量 `.16/.15/.17/.16`，延迟 `0/.38/1.0/1.38`）；`196→98`、`147→73.4` sawtooth；`[196,293.7,392,587.3,784,1174.7]`（`.5,'triangle',.032`，延迟 `.74+i*.1`）；`tone(1568,.6,'sine',.026,2093,1.42)` |
| `charge()` | `[523,659,784,1047]`（`.16,'triangle',.028`，延迟 `i*.065`） |
| `sweep(level)` | `heavy = level >= 2`；主音 `heavy?1480:1180`（`.24,'sawtooth',.028,260`）+ `660→990`（`.3,'triangle',.026`，延迟 `.025`）+ `noise(heavy?.44:.3, .12, 1900, .01)`；heavy 追加 `1760→440`（`.32,'sine',.024`，`.06`）与 `220→110`（`.4,'sine',.035`，`.04`）；否则追加 `1320→520`（`.18,'sine',.02`，`.08`） |
| `win()` | `[523,659,784,1047,1319,1568]`（`.26,'triangle',.032`，延迟 `i*.085`） |
| `lose()` | `noise(.6,.28,125)` + `tone(170,.65,'sawtooth',.06,42)` |
| `deny()` | `tone(190,.1,'square',.02,120)` |

> 说明：3.3.0 **没有独立音量滑杆**；用户可调的“音量/设置行为”只有 `S.soundOn` 静音开关（`localStorage['neon-minesweeper-sound-v1'] = 'on' | 'off'`，缺省开启）以及每个音效内部固定的 `vol`/增益参数。本次迁移对两者都做了逐事件比对（`tests/phase1/evidence/comparison.json`）。

---

## 4. 装配与构建方式

为了同时保留“单文件 `index.html` 可直接 `file://` 打开、零额外网络请求、无新增全局变量”与“模块源独立可维护”，采用**模块源 + 内联生成块**：

```
frontend/audiofx.js
   │  scripts/audiofx-module.mjs（唯一装配逻辑）
   │    1) 读取模块源，定位 `export function createAudioFX`
   │    2) 去掉 `export`，其余函数体逐字保留
   │    3) 生成：
   │         /* <audiofx-module:start> */
   │         /* AUTO-GENERATED ... */
   │         function createAudioFX(options = {}) { ... }
   │         const AudioFX = createAudioFX({ isEnabled: () => S.soundOn });
   │         /* <audiofx-module:end> */
   │    4) 校验内联后不含任何 import/export 语句
   ▼
index.html（提交到仓库，保持单文件可直接打开）
   ├─ scripts/sync-audiofx.mjs         写回 index.html（--check 只校验）
   ├─ scripts/build-site.mjs          构建 dist 时再次按模块源 splice（dist 始终使用最新模块源）
   └─ scripts/check-syntax.mjs        校验 index.html 与模块源同步、标记/实例唯一、未挂载 window
```

### 常用命令

| 命令 | 作用 |
|---|---|
| `npm run sync:audiofx` | 修改 `frontend/audiofx.js` 后同步生成 `index.html` 内联块 |
| `npm run check:audiofx` | 只读校验 `index.html` 内联块是否与模块源一致（不一致退出码 1） |
| `npm run build:site` | 构建 `dist/index.html` 与 `dist/_headers`，构建日志打印模块行数/字节数/产物 SHA-256 前缀 |
| `npm run check` | 语法检查（28 个 JS/MJS）+ AudioFX 同步/唯一实例/无全局污染 + 既有标记检查 |

### 兼容性说明

- **无 ES Module 运行时依赖**：`frontend/audiofx.js` 只在构建/检查时被 Node 读取；浏览器拿到的仍是经典内联脚本，兼容原有 `file://` 直接打开、Cloudflare Pages 部署方式与 CSP（仍无外部脚本请求）。
- **执行时序不变**：内联函数定义与 `const AudioFX = ...` 仍位于主 IIFE 顶部工具区、`S` 定义之后、所有调用点之前；初始化期间不会主动创建 `AudioContext`（与原版一致，首次触发音效才懒创建）。
- **浏览器兼容性不降低**：保留 `window.AudioContext || window.webkitAudioContext`、`try/catch` 兜底与 `resume().catch()`；未使用任何较新 API。
- **无新增全局**：`window.AudioFX`、`window.createAudioFX` 均为 `undefined`；`window.NeonMines` 键集合与基线完全一致（57 个键，未新增 `audioFX` 导出）。
- **测试探针不进入产物**：`tests/phase1/run-phase1-tests.mjs` 仅在测试静态服务器响应 HTML 时临时插入 `window.__phase1AudioFX = AudioFX;` 以捕获音效签名；`dist/index.html`、`index.html` 均不含该探针（`npm run check` 会校验）。