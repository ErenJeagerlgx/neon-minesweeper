# 架构说明 · NEON MINESWEEPER

> 适用版本：**3.2.0**（当前稳定版，含中英双语、微信扫码登录与云端战绩同步）。
> 状态：本文件描述「当前真实架构」与「经审计确认的目标模块化架构」。目标结构尚未实施，仅作为 `docs/模块化架构与迁移路线图.md` 的基准；本轮不修改任何运行时代码。
> 相关文档：[项目审计报告](docs/项目审计报告.md) · [迁移路线图](docs/模块化架构与迁移路线图.md) · [API](API.md) · [开发规范](DEVELOPMENT.md) · [变更日志](CHANGELOG.md)

---

## 1. 系统总览

项目由两个运行时文件构成，**无任何第三方运行时依赖**（Node.js ≥ 22.5，使用内置 `node:http`、`node:fs`、`node:crypto`、`node:sqlite`、全局 `fetch`）：

```
┌──────────────────────────────────────────────────────────────────────┐
│ 浏览器（同源加载 index.html，同时支持 file:// 单文件运行）           │
│                                                                      │
│  index.html（单文件：内联 CSS 1,403 行 + HTML 结构 487 行 + JS 5,358 行）│
│  ├─ i18n（T / BI / STATIC_TEXT_EN / setLanguage）                    │
│  ├─ 游戏核心（S 全局状态、棋盘生成、揭开、无猜求解器、胜负）          │
│  ├─ 技能系统（Boom / Sweep / Guess / Immortal / Revive，耦合在 S）    │
│  ├─ 表现层（DOM/HUD、CSS 关键帧、FX Canvas、ImmortalAura Canvas、AudioFX）│
│  ├─ 账号与云同步（Cloud 状态、cloudApi、localStorage 离线队列）       │
│  └─ 交互（鼠标点击、触屏手势、顶栏/弹窗事件、缩放平移）               │
└───────────────┬──────────────────────────────────────────────────────┘
                │ fetch（同源，Cookie: neon_sid / neon_lang）
                ▼
┌──────────────────────────────────────────────────────────────────────┐
│ server.js（单文件 Node.js HTTP 服务，910 行）                         │
│  ├─ 配置与启动检查（.env 加载、BOARD_CONFIGS、fail-fast）             │
│  ├─ HTTP 辅助（JSON/HTML 响应、Cookie、同源校验、请求体上限）         │
│  ├─ 会话与微信 OAuth（state → callback → 一次性 login_ticket → 会话） │
│  ├─ 战绩校验与聚合（sanitizeRecord / skills / bests / snapshot）      │
│  ├─ 路由（/api/* 与静态白名单 /、/index.html、/favicon.ico）          │
│  └─ SQLite（模块级单例 db，直接预编译 SQL，WAL + foreign_keys）       │
└───────────────┬──────────────────────────────────────────────────────┘
                │
     ┌──────────┴───────────┐
     ▼                      ▼
 data/neon-minesweeper.sqlite   WeChat Open Platform（可选，外部 HTTPS API）
```

关键设计约束（必须保留）：

1. **单文件可离线运行**：`index.html` 不依赖外部 CDN/字体/图片/音频（WebAudio 合成音效，SVG 图标内联），可双击打开；云端功能在无后端时自动降级为本地游客模式。
2. **零第三方依赖**：不引入 npm 运行时依赖；测试期使用的外部 Playwright 仅是开发期工具（当前尚未写入 `package.json`，见审计报告）。
3. **服务端不信任客户端**：棋盘 rows/cols/mines 必须匹配服务端 `BOARD_CONFIGS` 的 25 组权威配置；技能字段、时间、身份、同源、Cookie 均由服务端校验。
4. **视觉体验是硬约束**：霓虹配色、46 组 CSS `@keyframes`、双 Canvas 粒子/光环、技能动画与文字特效不得在迁移中降级或删除。

---

## 2. 当前前端架构（`index.html`，7,259 行 / 401,675 B）

一个 HTML 文件内按顺序包含 `<style>`、`<body>` 结构与单个 `<script>`。下表按实际代码块划分（行号为 3.2.0 实测）：

| 区块 | 行范围 | 主要内容与职责 | 关键全局/接口 | 耦合点 |
|---|---:|---|---|---|
| CSS | 9–1411 | 设计变量、顶栏、布局、棋盘、侧栏/技能卡、弹窗、闪光/Toast、技能特效、微信/云端、响应式（900/720/400/380px）、iPad 紧凑与触控 | 46 个 `@keyframes`；class 名为运行时 DOM 契约 | 与 JS DOM 结构、`FX` 注入 class/内联样式强耦合；改布局必须回归视觉截图 |
| HTML 结构 | 1412–1898 | 顶栏、主棋盘区、侧栏、4 个弹窗（规则/结算/账号/战绩）、2 个 Canvas（`fxCanvas`、`immortalFxCanvas`） | 无内联 `onclick`，全部通过 `addEventListener` 绑定 | 约 120+ 个 id 由 `collectDom` 缓存到 `el`；HTML 节点缺失会直接导致初始化/功能失败 |
| i18n | 1903–2151 | `T(zh,en)` / `BI(zh,en)`、`STATIC_TEXT_EN` 精确中文 key 字典、`staticI18n` 文本节点与 `title/aria-label/alt/placeholder` 快照替换、`setLanguage` 全量刷新 | `T`、`BI`、`setLanguage`、`applyStaticI18n`、`syncOverlayLanguage`、`FX.refreshLanguage` | `setLanguage` 是**隐藏扇出中心**：扇出调用 10+ 模块；静态文案按精确中文 key 匹配，新增中文若漏字典会残留中文 |
| 配置常量 | 2152–2186 | `DIFFS`、`SIZES`、`getConfig()`（与 `server.js` 的 25 组 `BOARD_CONFIGS` 双份定义）、计时/默认参数 | `getConfig(difficulty, size)` | 前后端配置漂移风险（当前一致，由 `test_matrix` 与 `npm run verify` 覆盖） |
| 全局状态 `S` | 2187–2214 | 当前棋盘、模式/难度/尺寸、计时器、技能状态、音效/语言等所有可变状态 | 全局对象 `S` | 几乎所有函数直接读写 `S`；技能状态直接挂在 `S.boom/sweep/guess/immortal/revive` |
| 工具函数 | 2215–2371 | `esc`、`formatTime`、计时/标签、计数器格式化、随机/数组辅助、`getConfig` 等 | 顶层函数 | 纯工具与 DOM 依赖混在一起 |
| `AudioFX` | 2372–2472 | WebAudio 合成音效（无外部音频文件），受 `S.soundOn` 控制 | `AudioFX.play/...` | 依赖 `S.soundOn`，相对独立，是最容易迁移的叶子模块之一 |
| DOM 收集与选项 | 2473–2543 | `collectDom()` 缓存 `el`、`buildControlOptions()` 重建模式/难度/尺寸/音效控件、控制栏状态 | `el`、`collectDom` | `el` 被所有 UI 与特效代码直接访问 |
| Toast / 日志 / 弹窗 | 2544–2640 | `showToast`、`addLog`、`renderLogs`、弹窗开关与焦点处理 | `showToast`、`addLog`、`openModal/closeModal` | 依赖 `T` 与 `el`；日志/Toast 刷新被 `setLanguage` 扇出调用 |
| `FX` 粒子引擎 | 2641–3051 | 独立 Canvas 粒子池、圆环、光束、浮字、dirty-rect、DPR、页面可见性、`prefers-reduced-motion`；对外 `init/resize/clear/sparkCard/boomAt/guessLock/guessResolve/reburth/reviveAt/floatText/nodeCenter/sweepRow/sweepCross/refreshLanguage/count/isRunning/debugInfo` | `FX` | 依赖 `el.fxCanvas`、DOM 单元格坐标、CSS class/keyframes；`FX.nodeCenter` 取 DOM 位置；与技能调用时序耦合 |
| `ImmortalAura` | 3052–3273 | 不死之身共享呼吸光环的独立 Canvas 渲染循环 | `ImmortalAura` | 与 `FX` 各自注册 resize/visualViewport/visibility 监听（重复逻辑）；与 `S.immortal.armed` 和 CSS 强耦合 |
| Cloud 账号/云同步 | 3274–4035 | 云状态对象 `Cloud`、`cloudApi`、游客成绩合并、离线待上传队列、登录/退出、演示登录、微信二维码加载、`renderCloudUI`、`cloudBindUI`、`recordFinishedGame` | `Cloud`、`cloudApi`、`cloudBindUI`、`renderCloudUI`、`recordFinishedGame` | 762 行集中式逻辑；依赖 `AudioFX`、`el`、i18n、局末结算与 `localStorage` 多 key；队列/重试存在竞态面 |
| 新局/棋盘构建 | 4036–4294 | `startNewGame`、建立行列/格子/邻接表/区域、首次点击安全开局 | `startNewGame`、棋盘构建函数 | 直接重置 `S` 中所有子系统和技能；重入需保持现有顺序 |
| 计时 | 4295–4317 | 首次有效点击开始计时、暂停/结算停止、秒级 UI 刷新 | 计时相关函数 | 与 `S.startedAt`、`showResult`、技能状态共享 |
| 布雷/揭开 | 4318–5530 | 布雷、首次点击后布雷、揭开/flood fill、标旗、胜负前置判定、无猜求解器、无解二选一检测、闭合矩形检测、`trySolidBlockLayout` 兜底、候选声音性校验、复用暂存区 | `createGuessCandidateChecker`、`isNoGuessSolvable`、`analyzeGuess`、`applyGuessResult` 等 | 最核心、最不能改行为的区域；直接读写 `S`、typed array、邻接/区域表；`S.skillMode` 下走二选一分支 |
| 状态同步/渲染 | 5531–6038 | `syncAll`、HUD/计时/剩余雷数、棋盘 DOM 更新（按格 patch 而非全量重建）、技能卡状态、按钮可用性、标旗/数字样式 | `syncAll`、`updateSkillUI` | UI 与状态强绑定；每个技能都在这里插入自己的 UI 分支 |
| 胜负结算 | 6039–6115 | `checkWin`、`lose`、`showResult`、弹窗总结、最佳成绩写入、调用云同步 `recordFinishedGame` | `checkWin`、`lose`、`showResult` | 连接技能（`Revive`/`Immortal` 阻止失败）、Cloud、i18n、FX |
| 技能系统 | 6116–6460 | 雷区爆破 I/II/III、横扫 I/II、无伤猜测、不死之身（安全点击充能 + 闭合矩形开局双次数）、起死回生（极端 XXL 被动） | `onBoomButton`、`onBoomUpgrade`、`handleBoomTarget`、`executeBoom`、`onSweepButton`、`executeSweep`、`onGuessButton`、`handleGuessPick`、`onImmortalButton`、`handleImmortalPick`、`grantImmortalByRect`、`registerCorrectFlag`、`tryPassiveRevive`、`finishRevive`、`updateSkillUI` | 345 行本身不大，但状态、UI、点击分派、充能、结算散落在 8+ 个区域，是耦合最集中的部分 |
| 交互 | 6461–6749 | 棋盘左右键点击、长按、技能目标选择、按钮事件、键盘/弹窗交互 | `handleLeftClick` 等 | 技能选择模式会改变点击语义（`S.boom.aiming` 等） |
| 设置切换 | 6750–6812 | 模式/难度/尺寸/音效切换、语言切换绑定、重开 | — | 切换模式/难度会重建控制项与棋盘，需保证与技能、i18n、Cloud 同步 |
| 触屏手势 | 6813–7019 | `bindBoardTouchGestures`：长按插旗、双指缩放/平移、Safari gesture 阻止、`suppressBoardClick`、平移轨道、`fitBoard`/`zoomStep` | — | 依赖 `boardScroll` DOM、CSS 断点与平板尺寸；回归需覆盖 iPad 与 390px 移动端 |
| 事件绑定/初始化 | 7020–7259 | 全局事件、`init()`、对外 `window.NeonMines` 调试接口 | `window.NeonMines` | 初始化顺序敏感：`collectDom` → i18n → 状态 → FX → 手势 → 首局 |

### 2.1 当前前端依赖关系（实测归纳）

```
                  ┌──────────────────────────────────────────────┐
                  │                全局 S / el                    │
                  └───────▲──────────────▲──────────────▲────────┘
                          │              │              │
   ┌──────────────┐  ┌────┴─────┐  ┌─────┴─────┐  ┌─────┴──────┐
   │ 布雷/求解器   │  │ 技能系统  │  │  渲染/HUD  │  │  交互/手势  │
   └──────┬───────┘  └────┬─────┘  └─────┬─────┘  └─────┬──────┘
          │               │              │              │
          ▼               ▼              ▼              ▼
   ┌──────────────────────────────────────────────────────────┐
   │        表现层：AudioFX / FX / ImmortalAura / Toast        │
   └──────────────────────────────────────────────────────────┘
                          │
                          ▼
   ┌──────────────────────────────────────────────────────────┐
   │  Cloud（cloudApi + localStorage 队列 + renderCloudUI）    │
   └──────────────────────────────────────────────────────────┘

   横切所有层：i18n（T/BI）；setLanguage 反向调用 UI/FX/Cloud/结算等 10+ 函数
```

**核心耦合事实：**

- `S` 与 `el` 是被所有子系统直接读写的全局枢纽；没有状态更新边界，也没有依赖注入。
- 5 个技能的状态都在 `S` 内，规则动作散布在：技能区、`handleLeftClick`、`afterBoardChange`、`startNewGame`、`syncAll`、`updateSkillUI`、`showResult`。新增技能需要在这 8 处左右各加分支，而不仅是新增一个技能文件。
- `FX` 与 `ImmortalAura` 是两个独立 Canvas 闭包，没有直接依赖，但共享 `el`、CSS 变量/类名与页面坐标系；两者各自维护 resize/可见性监听。
- `Cloud` 是前端第二大集中模块（762 行），通过 `Cloud` 单例 + 顶层函数实现，与结算、i18n、`el` 和 9 个 `localStorage` key 耦合。
- `setLanguage` 是事实上的「全局刷新总线」；i18n 使用精确中文文本作为字典 key，新增文案极易遗漏英文。

---

## 3. 当前后端架构（`server.js`，910 行 / 42,268 B）

| 区块 | 行范围 | 职责 | 关键函数 / 数据 | 风险与说明 |
|---|---:|---|---|---|
| 依赖与 `.env` 加载 | 1–39 | `require` 核心模块；简易 `.env` 解析（不覆盖已有环境变量） | `loadDotEnv` | 无第三方依赖；`.env` 不入库 |
| 配置常量 | 40–112 | `PORT/HOST/DATA_DIR/NODE_ENV/PUBLIC_ORIGIN`、微信配置、TTL、上限、25 组 `BOARD_CONFIGS`、`isValidGameConfig` | `BOARD_CONFIGS`、`isValidGameConfig` | 配置与逻辑同文件；`BOARD_CONFIGS` 与前端 `getConfig()` 是两份定义 |
| 启动 fail-fast | 113–132 | 校验端口、`index.html` 存在；生产环境关闭 demo 并警告 | — | 缺 `index.html` 直接退出，防止 500 |
| SQLite 初始化 | 133–205 | 创建 `data/`；打开 `neon-minesweeper.sqlite`；建 6 张表与索引；WAL、外键、`synchronous=NORMAL` | `db`（模块级单例）、`users`、`sessions`、`oauth_states`、`login_tickets`、`scores`、`bests` | 无 migration 版本表、无 repository 层；路由直接执行 SQL |
| 工具函数 | 206–237 | `cleanText`、`publicUser`、`bestKey`/`parseBestKey` | — | 纯函数，易独立 |
| HTTP 辅助 | 238–393 | 安全响应头、JSON/HTML/文本/302 响应、Cookie 解析、语言 Cookie、HTTPS 判定、Secure Cookie、同源 POST 校验、请求源、微信回调地址 | `sendJson`、`sendHtml`、`readJsonBody`、`sameOriginPost`、`requestLang` | 安全边界集中处；`sendHtml` 自带 CSP 与 `frame-ancestors 'self'` |
| 用户与会话 | 394–450 | 用户 upsert、头像协议白名单、创建/销毁/查询会话（SHA-256 token、30 天、清理过期） | `upsertWechatUser`、`createSession`、`sessionUserFromRequest`、`destroySession` | 模块级 `db` 直接注入；事务边界不在这一层 |
| OAuth 与页面 | 451–542 | 微信 `access_token`/用户信息交换、扫码 URL 构造、中英错误页/iframe 桥接页、演示头像 SVG | `fetchWechatJson`、`exchangeWechatCode`、`buildWechatQrUrl`、`oauthErrorPage`、`callbackBridgePage`、`topErrorBridgePage`、`demoAvatarSvg` | OAuth 与 HTML 模板混在同一层；可安全提取为纯函数 |
| 战绩校验与快照 | 543–671 | `sanitizeSkills`、`sanitizeRecord`、`insertScore`、`mergeBest`、`refreshBestFromRecord`、`mapScoreRow`、`getSnapshot` | 记录白名单、权威棋盘比对、幂等主键 `(user_id, client_id)` | 校验规则密集，最需要单元测试固定行为 |
| API 路由 | 672–840 | 健康检查、状态快照、微信二维码/回调/完成、演示登录/退出、成绩读取/写入/同步、演示头像 | `handleApi` | 单函数内顺序 `if` 分发；直接调用 `db` 与 service 函数 |
| 静态资源与入口 | 841–857 | 仅服务 `/`、`/index.html`、`/favicon.ico`；注入安全头；拒绝其他路径 | `serveIndex` | 严格白名单，不暴露 `data/`、`.env`、源码 |
| HTTP 服务与生命周期 | 858–910 | 请求分发、异常兜底、404、监听、`SIGINT/SIGTERM` 关闭 | `server` | 端口冲突等错误直接退出 |

### 3.1 数据库表一览

| 表 | 主键 | 关键字段 | 用途 |
|---|---|---|---|
| `users` | `id` (UUID) | `openid` 唯一、`unionid`、`nickname`、`avatar_url`、`created_at`、`last_login_at` | 微信/演示用户资料 |
| `sessions` | `token_hash` | `user_id` FK、`created_at`、`expires_at` | 30 天登录会话；只存 token 哈希 |
| `oauth_states` | `state`（哈希） | `created_at`、`expires_at`（10 分钟） | 扫码 state，防 CSRF/重放；原子消费 |
| `login_tickets` | `ticket_hash` | `user_id` FK、`expires_at`（2 分钟）、`used` | 回调到会话签发之间的一次性票据 |
| `scores` | `(user_id, client_id)` | 模式/难度/尺寸/结果/用时/时间/盘面/技能 JSON/`created_at` | 战绩；`INSERT OR IGNORE` 幂等 |
| `bests` | `(user_id, mode, difficulty, size)` | `best_sec`、`updated_at` | 各配置最佳用时，仅更小值覆盖 |

索引：`idx_scores_user_time (user_id, played_at DESC, created_at DESC)`。

### 3.2 请求主流程

```
GET /api/state ──► sessionUserFromRequest ──► getSnapshot(user|null, limit 100)
                  ├─ 未登录：200 { authenticated:false, records:[], ... cloud 配置 }
                  └─ 已登录：200 { user, bests, records, totals, cloud }

微信扫码：
浏览器 GET /api/auth/wechat/url ──► 生成 state（24B 随机，库内存 SHA-256，10 分钟）
   └─► 前端把 url 设为 iframe(src) → 微信官方二维码页 → 用户扫码授权
        └─► GET /api/auth/wechat/callback?code&state
              ├─ iframe 内(Sec-Fetch-Dest: iframe)：校验 state → 换 code → upsert 用户
              │    → 生成一次性 ticket → 返回同源桥接 HTML（parent 跳转 complete）
              └─ 非 iframe：302 → /api/auth/wechat/complete?ticket=...
                    └─► 原子消费 ticket → 签发 neon_sid Cookie → 302 /?wechat_login=success

成绩同步：
前端 cloudAdoptAuthenticated() ──► POST /api/scores/sync
   { records:[{id, mode, difficulty, size, result, elapsedSec, playedAt, rows, cols, mines, skills}], bests:{ "mode:difficulty:size": sec } }
   ──► sanitizeRecord 逐条校验 → BEGIN IMMEDIATE → INSERT OR IGNORE scores → 刷新 bests → COMMIT
   ──► 200 { ok, accepted, skipped, inserted, bestMerged, ...getSnapshot(limit 200) }
```

---

## 4. 目标模块化架构（建议，尚未实施）

设计原则：**不为了模块化而模块化**。目标目录按真实耦合边界划分，不照搬模板；保留单文件离线构建产物；后端零依赖不变；避免循环依赖；每种能力只有一个负责人。

```
neon-minesweeper/
├── index.html                  # 构建产物（单文件离线入口）；构建脚本由 src/ 生成
├── server.js                   # 薄入口：加载 server/app.js（保留 node server.js 启动方式）
├── package.json                # 版本、npm scripts（check/verify/test/build）；零运行时依赖
├── .env.example                # 仅示例，不含真实密钥
├── .gitignore
├── CHANGELOG.md
├── ARCHITECTURE.md
├── DEVELOPMENT.md
├── API.md
├── README.md                   # 面向使用者的总览（历史文档归入 docs/archive/）
├── src/
│   ├── main.js                 # 前端启动/编排：collectDom → i18n → FX → 手势 → 首局
│   ├── app/
│   │   ├── state.js            # 创建 S；定义状态形状与 reset 约定；只允许 store API 修改（分阶段引入）
│   │   ├── config.js           # DIFFS/SIZES/BOARD_CONFIGS（与后端共享源或构建时同步校验）
│   │   └── events.js           # 少量跨模块通知（语言变更、局末、云状态变更）
│   ├── core/
│   │   ├── board.js            # 棋盘数据、邻接/区域构建、揭开/flood fill、标旗
│   │   ├── mines.js            # 布雷、无猜可解验证、实心块兜底
│   │   ├── timer.js            # 计时开始/停止/格式化
│   │   ├── gameFlow.js         # 新局、胜负判定、结算触发（不处理具体技能）
│   │   └── win.js              # 胜负判定条件
│   ├── solver/
│   │   ├── engine.js           # isNoGuessSolvable 编排 + SOLVER_MAX_CELLS
│   │   ├── guessAnalyzer.js    # analyzeGuess / analyzeGuessCached / createGuessCandidateChecker
│   │   ├── closedRect.js       # detectClosedRectangleOpening
│   │   └── scratch.js          # solverScratch / mineLayoutScratch / comboScratch 复用区
│   ├── skills/
│   │   ├── registry.js         # 技能注册表与统一 hook 调度
│   │   ├── boom.js             # 雷区爆破 I/II/III
│   │   ├── sweep.js            # 横扫千军 I/II
│   │   ├── guess.js            # 无伤猜测
│   │   ├── immortal.js         # 不死之身（含闭合矩形开局加成）
│   │   ├── revive.js           # 起死回生（被动）
│   │   └── contracts.js        # 技能描述符接口与校验（仅开发期/文档契约）
│   ├── rendering/
│   │   ├── boardRenderer.js    # 棋盘 DOM 创建/补丁/数字与旗帜样式
│   │   ├── hud.js              # 计时/剩余雷数/状态栏
│   │   ├── skillPanel.js       # 技能卡渲染
│   │   ├── modals.js           # 规则/结算/账号/战绩弹窗统一开关与焦点
│   │   └── icons.js            # 内联 SVG 图标字符串
│   ├── animation/
│   │   ├── fxEngine.js         # FX（粒子/圆环/光束/浮字/dirty-rect/DPR）
│   │   ├── immortalAura.js     # 不死之身共享呼吸光环 Canvas
│   │   ├── boardAnimations.js  # 棋盘格 CSS class 触发与关键帧时序（与 FX 协作）
│   │   └── audiofx.js          # AudioFX（WebAudio 合成）
│   ├── ui/
│   │   ├── controls.js         # 顶栏/控制栏选项、设置切换
│   │   ├── toastLog.js         # Toast、日志、日志渲染
│   │   └── gestures.js         # 触屏手势、长按插旗、双指缩放、平移、fitBoard
│   ├── account/
│   │   ├── cloudStore.js       # localStorage 封装（游客备份/缓存/历史/待上传队列）
│   │   ├── cloudClient.js      # cloudApi 网络封装（fetch + 超时/错误归一）
│   │   ├── cloudSession.js     # 登录态/合并/队列重试/退出恢复
│   │   └── cloudUi.js          # 账号/战绩弹窗渲染与绑定
│   ├── i18n/
│   │   ├── index.js            # T/BI/currentLang/setLanguage 核
│   │   ├── staticTextEn.js     # STATIC_TEXT_EN 字典（按页面/弹窗分组）
│   │   └── overlay.js          # staticI18n 文本快照替换 + 动态覆盖层刷新
│   └── utils/
│       ├── dom.js              # el 缓存、DOM 查询/安全文本写入
│       ├── format.js           # esc/formatTime/rcLabel/formatCounter
│       └── validate.js         # 前端轻量输入校验（如记录 DTO 形状，非安全边界）
├── server/
│   ├── app.js                  # 创建 HTTP server，组装路由/中间件，优雅退出
│   ├── config.js               # 环境变量解析、PUBLIC_ORIGIN 校验、BOARD_CONFIGS、TTL/上限
│   ├── http/
│   │   ├── headers.js          # baseHeaders/CSP
│   │   ├── respond.js          # sendJson/sendHtml/sendText/redirect
│   │   ├── cookies.js          # parseCookies/requestLang/sessionCookie/cookieShouldBeSecure
│   │   ├── security.js         # sameOriginPost/requestOrigin/requestIsHttps/wechatRedirectUri
│   │   └── body.js             # readJsonBody（2MB 上限、JSON 对象校验）
│   ├── auth/
│   │   ├── sessions.js         # createSession/destroySession/sessionUserFromRequest
│   │   ├── wechatOAuth.js       # fetchWechatJson/exchangeWechatCode/buildWechatQrUrl
│   │   ├── pages.js            # OAuth 错误页/桥接页/demoAvatarSvg（中英）
│   │   └── tickets.js          # state 与 login_ticket 的签发/原子消费
│   ├── services/
│   │   ├── userService.js      # upsertWechatUser/publicUser、头像协议白名单
│   │   ├── scoreService.js     # sanitizeSkills/sanitizeRecord/insert/mergeBest/refresh
│   │   └── snapshotService.js  # getSnapshot/映射记录/汇总统计
│   ├── database/
│   │   ├── db.js               # 打开 SQLite、PRAGMA、迁移入口
│   │   ├── migrations.js       # 版本化 schema（基线 001_init）
│   │   └── repositories/
│   │       ├── usersRepo.js
│   │       ├── sessionsRepo.js
│   │       ├── oauthRepo.js
│   │       ├── scoresRepo.js
│   │       └── bestsRepo.js
│   └── routes/
│       ├── api.js              # /api/* 路由表与统一错误处理
│       ├── authRoutes.js       # wechat url/callback/complete、demo、logout
│       ├── scoreRoutes.js      # GET/POST /api/scores、sync
│       └── staticRoutes.js     # /、/index.html、/favicon.ico、404
├── scripts/
│   ├── selfcheck.js            # 现有 39 项零依赖后端自检（保持）
│   ├── build.js                # Phase 1 新增：零依赖内联 CSS/JS → index.html（保持离线单文件）
│   └── verify-config.js        # 校验前端与后端 BOARD_CONFIGS 25 组完全一致（防止漂移）
├── tests/
│   ├── README.md               # 环境要求（Node ≥22.5、Chromium/Playwright）、运行命令
│   ├── unit/                   # 纯函数：format/esc/sanitize/solver 小用例
│   ├── integration/            # selfcheck、API/OAuth Mock、Cloud 合并
│   ├── e2e/                    # 浏览器回归：core/skills/guess/conflicts/immortal/revive/matrix/ipad/i18n/wechat_cloud/security
│   ├── visual/                 # 截图基准（基准图放 Git LFS/Release 或按 .gitignore 外部管理）
│   └── helpers/                # 路径/端口/Chromium 探测统一配置（环境变量驱动）
└── docs/
    ├── 项目审计报告.md
    ├── 模块化架构与迁移路线图.md
    ├── GitHub-Desktop操作指南.md
    └── archive/                # 历史文档：修复记录、验收报告、生产部署清单、优化报告
```

> 说明：相较任务书参考结构，以下差异是**结合代码现实**做的调整：
> 1. 增加 `src/app/`（状态/配置/事件）和 `src/i18n/`：`S`、`el` 和 i18n 是当前三大横切中心，必须有明确归属，不能塞进 `utils`。
> 2. 把 `animation/` 细分为 `fxEngine`/`immortalAura`/`boardAnimations`/`audiofx`，并保留 `rendering/` 负责 DOM 结构：动画逻辑与渲染 DOM 可独立演进，便于单独做性能优化。
> 3. 后端增加 `http/`、`database/repositories/` 与 `database/migrations.js`：将安全边界、数据访问、SQL schema 各归其位。
> 4. 增加 `scripts/build.js`：迁移后 `src/` 为源码，`index.html` 仍是可直接双击/部署的单文件构建产物，不牺牲现有离线运行方式（`file://` 下不能用原生 ES Module，因为会被 CORS 阻止，所以必须打包/拼接或保持经典脚本）。
> 5. `tests/` 从开发会话临时目录收编入项目，但基准截图/日志不入 Git（`.gitignore` 已配置）。

---

## 5. 目标模块依赖规则（强制）

### 5.1 前端分层（只允许箭头方向依赖）

```
utils (零业务依赖)
  ▲
  ├── i18n（只依赖 utils；纯文案与 DOM 静态快照）
  ├── app/config + app/state（只依赖 utils；不依赖渲染/动画）
  ├── core + solver（只依赖 utils / app，纯算法与棋盘状态；禁止碰 DOM / AudioFX / FX / i18n）
  │        ▲
  │        ├── skills（通过 contracts 读取只读棋盘视图、输出动作结果；不直接操作 DOM/Canvas）
  │        ▼
  ├── rendering + animation + audiofx（可依赖 utils/i18n，从 app/kernel 读状态快照）
  ├── ui（controls/toastLog/gestures；依赖 app/rendering/i18n）
  ├── account（cloudStore/client/session 不依赖 UI；cloudUi 依赖 rendering/i18n）
  └── main.js（唯一编排层；允许依赖全部，但其他模块不得反向 import main）
```

强制规则：

1. **core/solver 禁止直接访问 DOM、`AudioFX`、`FX`、`el` 或 `window`**；对棋盘的操作返回结果/事件，由上层驱动动画与提示。
2. **animation 不读写游戏规则状态**；只接收「坐标/尺寸/颜色/文字/时长」等参数并渲染。`FX` 与 `ImmortalAura` 不再读取 `S`。
3. **skills 通过 `SkillContext` 获取棋盘视图与提交动作**，不直接改 `S.cells` 或操作 DOM；真实状态修改由 core/solver 的公开 API 执行后，由 hook 响应结果。
4. **UI 不包含规则算法**：点击事件最终调用 core/skills 的公开入口，不在事件处理中内嵌规则判断。
5. **i18n 不反向依赖业务模块**：语言切换由 `i18n` 发布 `neon:langchange` 事件，UI/动画/账号各自订阅刷新；不再由 `setLanguage` 逐一调用 10+ 函数。
6. **不要循环依赖**：`core` 不得引用 `skills` 具体实现；技能通过 `registry` 注册、由上层装配；`account` 不引用 `ui`；`server` 的 repo 不引用 route/service。
7. **公共接口稳定**：每个模块导出少量明确 API；其他模块不得访问未导出内部变量。目标状态把 `S` 从「全局可改」收缩为 `state` 模块的读写 API（先加 getter/setter 包装，再逐步迁移）。

### 5.2 后端分层（只允许箭头方向依赖）

```
config / utils
   ▲
   ├── http（headers/respond/cookies/security/body）
   ├── database（db/migrations/repositories）  ◄── 只有 repositories 可以执行 SQL
   │        ▲
   │        └── services（user/score/snapshot） ◄── 业务校验、事务；不接触 req/res
   ├── auth（sessions/wechatOAuth/pages/tickets）── 依赖 services/http/database
   └── routes（api/auth/score/static）── 只做 HTTP 解析与响应，调用 services/auth/http
            ▲
            └── app.js（装配路由、错误兜底、启动/关闭）
```

强制规则：

1. 只有 `server/database/repositories/*` 可以写 SQL；路由与 service 不直接持有 `db`。
2. 服务层不接收 `req`/`res`（事务边界在 service），便于单元测试与未来替换存储。
3. `routes` 统一抛错→`app.js` 错误映射，避免每个分支重复 `try/catch`。
4. 环境变量只在 `server/config.js` 读取；其他模块通过配置对象注入。
5. `BOARD_CONFIGS` 以单一来源生成/校验：构建期或自检时比较前端 `src/app/config.js` 与服务端 `server/config.js` 的 25 组值，任何不一致令 `npm run verify` 失败。

---

## 6. 未来扩展契约（迁移到位后生效）

### 6.1 技能插件契约（解决「新增技能改核心」）

每个技能模块导出一个 descriptor（示意，大写字段名仅为文档约定，具体以 Phase 7 实施为准）：

```js
module.exports = {
  id: 'revive',
  name: { zh: '起死回生', en: 'Second Wind' },   // 或通过 i18n key
  modes: ['skill'],
  difficulties: ['hard', 'hell'],
  sizes: ['xxl'],
  // 状态初始化：只返回纯数据，由 skills/registry 挂到技能状态表
  createState(gameConfig) { /* ... */ },
  // 局面生命周期
  onNewGame(ctx) {},
  onCellReveal(ctx, { r, c, mine, safe }) {},  // 替代改 afterBoardChange
  onFlag(ctx, { r, c, correct }) {},
  onBeforeLose(ctx) { return { prevented: false }; }, // 起死回生 / 不死之身
  onBeforeWin(ctx) {},
  // 技能自身动作（由 UI 按钮调用）
  actions: {
    boom: { canUse(ctx) {}, use(ctx, target) {}, upgrade(ctx) {} },
  },
  // 供渲染与结算读取
  getCardState(ctx) {},
  getResultSummary(ctx) {},
};
```

- 核心只调用 `skills/registry` 的固定 hook，**不再出现 `if (skill === 'boom')` 分支**；新增技能=新增 `src/skills/<id>.js` + 注册一行 + 文案/图标/CSS，不改 core 流程（除非需要新通用 hook，那应当是可复用机制）。
- 动画通过 `ctx.fx` 的窄接口请求，例如 `ctx.fx.play('boom', target)`，技能不直接碰 Canvas。
- 技能迁移顺序：先迁被动且改动最少的 `revive` → `guess` → `boom` → `sweep` → `immortal`（含闭合矩形开局加成，依赖 `closedRect` 检测与 `startNewGame`，最后迁）。

### 6.2 动画与渲染契约

- 保留 `FX` 对外能力集合与视觉参数常量；拆分为 `fxEngine.js` 后，函数签名与调用顺序不变，只把「状态访问」改为参数传入。
- 保留 46 组 CSS `@keyframes` 与 DOM class/自定义属性契约（例如 `FX` 注入的 class、`immortalFxCanvas`、闪光层）。任何 CSS 移动只允许原样搬移，不改名、不改时序。
- 保留 `prefers-reduced-motion` 分支与 `document.hidden` 时停止/降频逻辑。
- 视觉回归基准（截图）按设备/模式矩阵保存，用于迁移前后对比；截图不进 Git，可在 Release 中归档。

### 6.3 i18n 契约

- 新文案必须同时提供中文与英文；静态 HTML 使用 `data-i18n-key` 或集中字典（Phase 8 改造），避免精确中文快照漏翻。
- 服务端返回给界面的错误/提示使用稳定 `error` code + 客户端翻译，或同时提供 `message`（服务端已按 `neon_lang` Cookie 选语言）；迁移时保持现有响应字段向后兼容。
- 语言切换通过事件通知各模块刷新，禁止新增「在 `setLanguage` 里追加一行」的扇出写法。

---

## 7. 与任务书参考结构的对应关系

| 任务书参考项 | 本项目对应 | 说明 |
|---|---|---|
| `src/core` | `src/core` + `src/app/state|config` | 核心规则与可变状态分开；`solver` 单列 |
| `src/skills` | `src/skills` | 5 个现有技能 + `registry` + `contracts` |
| `src/solver` | `src/solver` | 无猜验证、无解二选一、闭合矩形、复用暂存区 |
| `src/rendering` | `src/rendering` | 棋盘/HUD/技能卡/弹窗/图标 DOM 渲染 |
| `src/animation` | `src/animation` | `FX`、`ImmortalAura`、棋盘动画、`AudioFX` |
| `src/ui` | `src/ui` | 控制栏、Toast/日志、触屏手势 |
| `src/account` | `src/account` | 本地存储、网络封装、会话合并、账号 UI |
| `src/utils` | `src/utils` + `src/i18n` | i18n 独立成层 |
| `server/routes|services|database|auth` | `server/http` + 同名目录 | 增加 HTTP 安全边界层与 repositories/migrations |
| `tests/` | `tests/` | 统一路径/端口/浏览器探测，接入 npm scripts |
| `docs/` | `docs/` + 根目录规范文档 | 历史文档归档到 `docs/archive/` |

更细粒度的迁移步骤、每阶段验收与回滚见 [docs/模块化架构与迁移路线图.md](docs/模块化架构与迁移路线图.md)。