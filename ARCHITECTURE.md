# 架构说明 · NEON MINESWEEPER（3.11.0，2026-12-27）

> 适用版本：**3.11.0**（`main` 分支，已上线 Cloudflare Pages 与国内直连版）。本文描述当前生产架构。3.2.0 的 Node.js + 本地 SQLite + 微信扫码旧架构已退出生产，原文保留在 Git 历史及 `API.md` / `DEVELOPMENT.md` 历史归档文档中。

## 1. 总览

《霓虹雷区》是**单文件前端 + 可选边缘后端**的扫雷游戏：

```text
玩家浏览器（手机 / iPad / 桌面）
        │
        ├── 国际版（Cloudflare Pages）
        │       ├── 静态单文件：dist/index.html（index.html + 内联模块 + 内嵌角色资源）
        │       └── 同源 /api/* → Cloudflare Worker（neon-minesweeper-api）→ D1（neon-minesweeper-db）
        │                         ↳ Turnstile 人机校验 / Cookie 会话 / 限流 / 紧凑云存档
        │
        └── 国内直连版（花生壳静态托管，单文件 dist-cn/index.html）
                └── 完全单机：禁用云端账号与 /api/*，战绩与未完成对局存档保存在本机
```

- **前端**：`index.html` 是游戏唯一页面源文件，构建产物为单文件 HTML（CSS / JS / 图片 / 音频全部内联），无独立运行时依赖、无外部 CDN 资源。
- **后端**：仅在 Cloudflare 国际版使用，全部为 Worker 路由 + D1；无可常驻服务器进程，无 Node.js 运行时依赖。
- **国内直连版**：由同一 `index.html` 通过 `node scripts/build-site.mjs --no-cloud` 生成，注入 `neon-cloud-disabled=1` 标记，隐藏账号入口与上传对局按钮，页脚显示“国内直连版 · 战绩保存在本机”。

## 2. 前端架构（`index.html` 与 `frontend/`）

### 2.1 页面与核心玩法

- `index.html`：完整游戏页面，包含样式、DOM、核心扫雷状态机、棋盘生成与无猜解算、技能 UI、设置 / 声音控制器、结算与云同步 / 本地存档入口。
- 玩法配置：五档难度（入门 / 初级 / 中级 / 困难 / 地狱）× 五档棋盘尺寸（含 100×50 的极端 XXL）；普通模式无 2 选 1 无解局面；技能模式开放于困难 / 地狱。
- 平台与输入：桌面鼠标；移动端长按插旗；iPad / 手机双指捏合缩放棋盘与双指拖动画布；横竖屏响应式布局；中英文切换（`LANG`）。
- 世界坐标 / 视图：棋盘可缩放平移；技能切入特效与载入动画均浮于可见主玩法层之上，不成为常驻节点。

### 2.2 内联模块（唯一事实来源在 `frontend/`，构建时装配进单文件）

| 模块 | 源文件 | 职责 |
|---|---|---|
| AudioFX 与声音控制 | `frontend/audiofx.js` | Web Audio 音效合成、原创 BGM、全局 / 音效 / 音乐三路音量控制（“音效设置”面板）；由 `scripts/sync-audiofx.mjs` 同步，`scripts/build-site.mjs` 装配 |
| 技能注册中心与六技能 | `frontend/skills/contracts.js`、`bootstrap.js`、`boom.js`、`guess.js`、`immortal.js`、`revive.js`、`skyeye.js`、`sweep.js` | 统一注册、生命周期、事件分发与旧技能适配；保留既有技能数值、判定与结算顺序 |
| 技能骨骼切入特效 | `frontend/skills/skill-cutin.js`、`skill-cutin-assets.js` | 六角色骨骼级 LBS 蒙皮动画；WebGL 优先、Canvas2D 回退；无背景光影居中主玩法区域；起死回生 4.5 秒；仅通过技能注册表接入 |
| 结算演出 | `frontend/afterglow.js` | 通关 / 失败结算的星屑与界面演出；由 `scripts/sync-afterglow.mjs` 同步 |
| 云端账号与同步段 | `frontend/cloud-section.js`、`frontend/account-modal.html`、`frontend/account-auth.css` | 注册 / 登录 / 退出、Turnstile、云端成绩同步、云端单槽未完成对局自动 / 手动上传、账号弹窗与样式；引入方式见 `scripts/apply-cloud-ui.mjs` |

### 2.3 载入动画（3.11.0）

- 实现位置：`index.html` 内 `.ni-*` 样式块、`#neonIntro` 载入层 DOM、`createNeonIntro()` 控制器；`init()` 调用 `NeonIntro.mark('ui')` 与 `NeonIntro.mark('init')`。
- 真实加载闸门：`ui`（760ms）→ `skills`（1200ms，六角色图片 `load` / `decode`）→ `board`（2080ms，棋盘初始化完成）→ `ready`（3980ms，棋盘 + 技能资源 + `document.fonts.ready`）。
- 时序：`MIN_TOTAL_MS=5380`（约 5.38 秒，至少 5 秒）；`EXIT_AT=4700`、`EXIT_FADE_MS=680`、`SKIP_FADE_MS=320`；真实加载未就绪时冻结虚拟进度累计，达到 `PAUSE_CAP_MS=3000` 后强制放行；`9200ms` watchdog 兜底；完成后移除 `#neonIntro`。
- 交互与适配：点击任意处或按 `Esc` 跳过；`?intro=0` / `?intro=off` 仅用于自动化与性能测试绕过；桌面 / 横屏平板（>820px）顺序 `boom → immortal → guess → revive → skyeye → sweep`，手机端（≤820px，含横屏）顺序 `boom → guess → immortal → revive → skyeye → sweep`；支持 `prefers-reduced-motion` 降级与中英文。
- 调试接口：`window.NeonMines.introSnapshot()` 为不可枚举只读方法，仅用于读取动画状态、进度、闸门与跳过标志，不改变既有 `NeonMines` 接口键集合。

### 2.4 数据与存储（前端侧）

- 未登录 / 国内直连版：战绩、设置、本地未完成对局多存档保存在浏览器 `localStorage`（国内直连版无存档数量上限，单档独立槽位）。
- 国际版已登录：云端 D1 保存战绩与**单槽未完成对局**（每 10 秒及页面切后台 `visibilitychange` 时自动覆盖保存；手动保存覆盖自动存档；重新开始对局清空旧存档；压缩后单档最大约 2KB）。国际版页面提供“上传对局”按钮把本地未完成对局上传到云端。
- 国内直连版不发起 `/api/*` 或跨站请求；国际版所有 API 请求为同源 `/api/*`（除非构建时显式配置 `NEON_API_BASE`）。

## 3. 后端架构（`worker/` + D1）

### 3.1 Worker 模块

| 文件 | 职责 |
|---|---|
| `worker/index.js` | 入口与路由分发、CORS / 安全头 / 方法校验、请求上下文与响应封装 |
| `worker/config.js` | 环境变量读取与生产默认值校验（Turnstile、Cookie、限流阈值、自动开关注册等） |
| `worker/auth.js` | 注册 / 登录 / 退出、PBKDF2-SHA256（100,000 次）密码哈希、会话 Cookie、CSRF 校验、当前用户解析 |
| `worker/guards.js` | IP 限流、冷却、注册自动开关多来源门槛、管理员接口限流与 D1 计数 |
| `worker/turnstile.js` | Cloudflare Turnstile 服务端 siteverify 与一次性 token 防重放 |
| `worker/validate.js` | 请求体校验、昵称 / 密码规则、成绩与未完成对局字段校验 |
| `worker/scores.js` | 成绩读取、按条数配额写入、同步 / 合并（幂等与上限控制） |
| `worker/unfinished-store.js` | 云端单槽未完成对局的紧凑编解码、大小 / 结构校验与读写 |
| `worker/util.js` | 时间、JSON、字符串、响应与通用工具 |

### 3.2 API 路由（同源 `/api/*`）

- 健康与状态：`GET /api/health`、`GET /api/state`
- 账号：`POST /api/auth/register`、`POST /api/auth/login`、`POST /api/auth/logout`
- 成绩：`GET /api/scores`、`POST /api/scores`、`POST /api/scores/sync`、`POST /api/scores/merge`
- 未完成对局：`POST /api/unfinished`、`POST /api/unfinished/discard`（读取随 `/api/state` 返回当前用户单槽）
- 管理：`GET /api/admin/metrics`、`POST /api/admin/registration`（仅管理员会话可访问；独立管理页仅本地保存、不发布到 GitHub）

### 3.3 D1 数据模型（`neon-minesweeper-db`，绑定 `DB`）

- `migrations/0001_init.sql`（11 张表）：`users`、`sessions`、`scores`、`bests`、`rate_limits`、`auth_guard`、`turnstile_tokens`、`registration_events`、`metrics_hourly`、`anomaly_events`、`settings`。
- `migrations/0002_unfinished_games.sql`（1 张表）：`unfinished_games`（每用户单槽；保存压缩棋盘、难度 / 尺寸、计时与时间戳，复合校验防越权）。
- 3.11.0 未修改上述表结构、索引、API 契约或用户数据；发布期间只读备份留档 `backups/neon-minesweeper-remote-20261227T102916Z.sql`（已 gitignore）。

## 4. 构建与同步管线

| 命令 | 作用 | 产物 |
|---|---|---|
| `npm run build:site` | 将 `frontend/audiofx.js`、`frontend/skills/*`、`frontend/afterglow.js` 装配进 `index.html`，写入 `_headers`（CSP / HSTS / 缓存策略） | `dist/index.html`、`dist/_headers`（Cloudflare 国际版） |
| `npm run build:cn` | 同上并注入国内直连配置（禁用云端标记、隐藏账号 / 同步、替换页脚与英文词典） | `dist-cn/index.html`（国内直连版） |
| `npm run sync:audiofx` / `sync:skills` | 将 `frontend/` 模块源同步回 `index.html` 内联区，保持唯一事实来源 | 更新 `index.html` |
| `npm run check` | 静态语法、模块 / 前端标记 / 内联同步一致性检查（63/63） | 终端输出 |
| `npm run test:intro` | 载入动画专项 9 项（基于 `dist/index.html`） | `tests/cloudflare/intro-report.json` |
| `npm test` / `node tests/run-all.mjs` | 统一全量回归 13 步（静态 → 存储单测 → 构建 → 载入动画 → phase1 / 对照 → 音乐 → A/B 性能 → 烟测 → 本地 API / E2E → 未完成对局 API / E2E） | `tests/cloudflare/*.json`、`tests/phase1/evidence/` 等 |

- `dist/` 与 `dist-cn/` 为 gitignore 的本地构建产物，不在版本库中。
- 关键测试辅助：`tests/phase2/lib/harness.mjs` 使用 `/?intro=0` 跳转；`tests/phase1/compare-phase1-reports.mjs` 含 `LOADER_KEYFRAMES` 白名单（11 个 `ni*` keyframes）。

## 5. 部署架构

| 组件 | 生产配置 | 3.11.0 状态 |
|---|---|---|
| Cloudflare Pages | 项目 `neon-minesweeper`；Production 手动发布 `dist/`；自定义域 `https://neon.luangaoxiang.ccwu.cc/`、备用域 `https://neon-minesweeper.pages.dev/` | 当前部署 `164e54c2.neon-minesweeper.pages.dev`；`dist/index.html` 1,764,704 字节、SHA-256 `23e595be…`；上一回滚目标 `f217d641`（3.10.0） |
| Cloudflare Worker | `neon-minesweeper-api`；路由 `neon.luangaoxiang.ccwu.cc/api/*`；绑定 D1 `DB` 与 `TURNSTILE_SITE_KEY` / 限流等 `vars`；敏感项通过 `wrangler secret`（`.dev.vars` 仅本地） | 无变更，保持 3.9.1 Version ID `e418d954-ae46-4dbc-8111-d57cac2e85c0` |
| Cloudflare D1 | `neon-minesweeper-db`（ID `090d6955-2fb0-49f6-a0f0-e5751ff0abf3`），迁移 `0001_init.sql`、`0002_unfinished_games.sql` | 无迁移、无数据写入；已只读备份留档 |
| 国内直连版 | 单文件 `dist-cn/index.html` 上传至花生壳文件托管资源 `1798117169599095956`，访问入口 `https://gicp.fun/s/uz0iu2` | 1,764,955 字节、SHA-256 `054804a0…`；无代理直连 200（0.827 秒） |
| 安全头与 CSP | `dist/_headers`：HSTS、`X-Content-Type-Options`、`Referrer-Policy`、`Permissions-Policy`、`X-Frame-Options: DENY`、`Content-Security-Policy`（允许 Turnstile 与 Cloudflare Web Analytics，禁止 object / 外站 frame） | 随 Pages 发布 |

## 6. 与 3.2.0 旧架构的差异（历史说明）

| 维度 | 3.2.0（旧，已归档） | 3.11.0（当前） |
|---|---|---|
| 后端运行环境 | Node.js `server.js` 常驻服务 | Cloudflare Worker（无服务器）+ D1；国内直连版纯静态无后端 |
| 数据库 | 本地 SQLite 文件 | Cloudflare D1（远程 SQLite 兼容） |
| 登录与账号 | 微信扫码登录（含 OAuth 回调） | 邮箱账号 + 密码 + Turnstile（可选关闭注册 / 管理员开关）+ HttpOnly Cookie 会话 |
| 成绩同步 | Node.js 本地 API | `/api/scores` 系列接口，紧凑存储、条数配额、同步 / 合并 |
| 前端交付 | 多文件静态资源 | 单文件 HTML（内联模块与角色资源），`dist` / `dist-cn` 双构建 |
| 特色系统 | 基础技能 | 技能注册中心 + 六技能独立模块 + 六角色骨骼级切入特效 + 3.11.0 载入动画 + BGM / 音量控制 + 结算演出 + 未完成对局存档 |
| 测试与部署 | 本地 selfcheck | 13 步全量回归 + 专项测试 + 双端线上验收；Cloudflare Pages 手动发布 + 花生壳国内直连 |

> 旧 `server.js`、`scripts/selfcheck.js`（legacy `npm run verify`）与 `API.md`、`DEVELOPMENT.md` 仅作为 3.2.0 历史归档保留，不参与当前构建、测试与生产部署；`ARCHITECTURE.md` 自 3.11.0 起改为描述当前架构。历史审计与迁移设计见 `docs/项目审计报告.md`、`docs/模块化架构与迁移路线图.md`、`docs/phase1/`、`docs/phase2/`、`docs/phase3/`。