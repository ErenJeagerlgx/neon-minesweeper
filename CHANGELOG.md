# Changelog

本文件记录《霓虹雷区 NEON MINESWEEPER》的对外版本变化。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)；版本号遵循语义化版本（主版本.次版本.修订号）。

> **当前最新版本：[3.11.0] - 2026-12-27**（「六技能集结 · 矩阵启动」网页载入动画，已合并 `main` 并上线）。
>
> 说明：3.0.0 及更早版本没有逐一打版本标签；下方「早期基线」只总结已有文档可核实的成果，不补造未记录的版本号。

## [Unreleased]

### Planned
- 观测 24 小时 Cloudflare Workers / D1 免费额度与错误率；继续按 `docs/模块化架构与迁移路线图.md` 推进模块化。

## [3.11.0] - 2026-12-27

### Added
- **「六技能集结 · 矩阵启动」网页载入动画**：`index.html` 新增整块 `.ni-*` 样式、`#neonIntro` 载入层与 `createNeonIntro()` 控制器；网页打开时依次呈现六个技能角色（雷区爆破、无伤猜测、不死之身、起死回生、天眼窥视、横扫千军）、矩阵网格、扫描光效、标题与进度条，进度条按真实加载阶段推进：`ui`（760ms）→ `skills`（1200ms，六角色图片 load / decode）→ `board`（2080ms，棋盘初始化）→ `ready`（3980ms，棋盘、技能资源与字体全部就绪）。动画总时长基准 **5.38 秒**（`MIN_TOTAL_MS=5380`、`EXIT_AT=4700`、`EXIT_FADE_MS=680`），满足至少 5 秒要求；真实加载阻塞时可冻结进度等待，累计最多顺延 **3 秒**（`PAUSE_CAP_MS=3000`）后强制放行；点击任意位置或按 `Esc` 可跳过（`SKIP_FADE_MS=320`）；`?intro=0` / `?intro=off` 仅用于自动化与性能测试绕过；`9200ms` watchdog 兜底防卡死；中英文随当前语言切换，`prefers-reduced-motion` 下关闭粒子 / 扫描 / 角色入场动画并保留进度与角色呈现。
- **桌面 / 手机差异化入场与视觉比例**：桌面与横屏平板（宽度 >820px）入场顺序为 `boom → immortal → guess → revive → skyeye → sweep`；手机端（≤820px，含竖屏与横屏）调整为 `boom → guess → immortal → revive → skyeye → sweep`（先「无伤猜测」再「不死之身」）。角色视觉比例统一为 revive 1.30、boom 1.08、immortal 1.28、guess 1.00、skyeye 1.06、sweep 1.14；修复雷区爆破盾牌左侧被裁切、起死回生桌面与手机端偏小、横屏平板 / 手机角色列被撑宽裁切及手机竖屏起死回生翅膀左缘裁切的问题，保证桌面、1024×768 横屏平板、390×844 手机竖屏、667×375 / 844×390 手机横屏下角色不裁切、不遮挡标题与进度条。
- 新增载入动画专项测试 `tests/cloudflare/run-intro-tests.mjs`（9 项）与 npm 脚本 `test:intro`，并在 `tests/run-all.mjs` 中加入该专项步骤（完整回归 12 步 → **13 步**）。

### Changed
- `window.NeonMines` 新增不可枚举只读调试方法 `introSnapshot()`（以 `Object.defineProperty(..., enumerable:false)` 挂载后再 `Object.freeze`），不改变既有 `NeonMines` 接口键集合；`init()` 内增加 `NeonIntro.mark('ui')` 与 `mark('init')` 钩子。
- 既有浏览器测试与性能测试页面跳转统一改为 `/?intro=0`，避免 5 秒载入层阻塞；`tests/phase1/compare-phase1-reports.mjs` 增加 `LOADER_KEYFRAMES` 白名单（11 个 `ni*` keyframes）；静态测试的 `HOOK_ANCHOR` 更新为 `window.NeonMines = {`（性能 A/B 脚本兼容旧基线 `Object.freeze({` 锚点）。
- 不修改 `worker/`、`migrations/`、`wrangler.jsonc`、数据库表结构、云端 API 契约、密钥与用户数据；不改变既有技能数值、判定、结算顺序与技能切入特效。
- 快进合并功能分支 `feature/loading-intro`（提交 `b12baf5`）到 `main`，统一更新对外版本号为 **3.11.0**（`README.md` 标题与当前版本、`package.json`、`package-lock.json` 根版本、`CHANGELOG.md` 本条目与 README 阶段 / 文档索引）。

### Deployed
- **3.11.0 已部署上线（前端与国内直连版变更）**：
  - 发布期间只读留档远程 D1：`backups/neon-minesweeper-remote-20261227T102916Z.sql`（51,025 字节，13 表 / 248 条 INSERT，SHA-256 `d0efd2a059cd9801e760619f69f693665924fe43ec9a9ca45ed922180af84884`）；本次未执行 D1 迁移、未改动用户数据。
  - Worker `neon-minesweeper-api` 无代码 / 配置 / 迁移变更，未重新部署，保持 Version ID `e418d954-ae46-4dbc-8111-d57cac2e85c0`（3.9.1）；线上 `GET /api/health` 200（`ok=true`、`storage=d1`、`environment=production`、`registrationEnabled=true`、`turnstileConfigured=true`、`wechatConfigured=false`、`demoLogin=false`），`GET /api/state` 200。
  - `npm run build:site` → `dist/index.html` **1,764,704 字节**，SHA-256 `23e595be3a2495bf3ec02074932f657f5a3cefb328533da010d29b80182c4ee4`；经本机代理手动发布 Cloudflare Pages Production **`https://164e54c2.neon-minesweeper.pages.dev`**；自定义域 `https://neon.luangaoxiang.ccwu.cc/`、备用域 `https://neon-minesweeper.pages.dev/` 与新部署子域均 200，字节数与 SHA-256 与本地一致；代理 Headless Edge 实测载入动画 5.38 秒完成并完全清理、桌面六角色顺序正确、`cloud.ready=true`、`cloud.disabled=false`、账号入口可见、81 格棋盘、应用错误 0（仅 Cloudflare 自动注入的 Web Analytics beacon 外部 `ERR_SSL_PROTOCOL_ERROR` 诊断）。
  - 国内直连版：`npm run build:cn` → `dist-cn/index.html` **1,764,955 字节**，SHA-256 `054804a0ae32ee5a5aea9a6444791c0a6c0ecb0ca7f15cae87f544623348e2b1`；`npm run test:cn` → `CN_DIRECT_SMOKE_PASS`；更新花生壳资源 `1798117169599095956` 成功（`effective=settled`）；无代理 `curl -L --noproxy "*"` 200（1,764,955 字节，0.827 秒，哈希一致）；无代理 Headless Edge 实测载入动画 5.38 秒完成并完全清理、`cloud.disabled=true`、`cloud.ready=true`、`cloud.available=false`、账号入口 `display:none`、本地存档入口可见、上传对局按钮隐藏、仅请求 `gicp.fun`、跨站请求 0、控制台错误 0。

### Verified
- `npm run check`：**63/63** 个 JS/MJS 文件与配置 / 迁移 / 前端标记 / 模块同步检查通过。
- 载入动画专项 `npm run test:intro`：**9/9 PASS**（`?intro=0` 绕过；桌面 ≥5 秒与六角色顺序；技能图片解码延迟 2 秒时冻结等待并顺延；就绪信号长期缺失最多多等 3 秒后强制放行；点击与 Esc 跳过；英文模式无中文残留；390×844 手机竖屏先无伤猜测再不死之身且不裁切；667×375 手机横屏不裁切不遮挡；1024×768 横屏平板桌面顺序且不遮挡）。
- 完整 `node tests/run-all.mjs`：**13/13 步全部通过**（386.2 秒），含静态检查、紧凑存储单测 6/6、构建、载入动画专项 9/9、第一阶段 11/11 + 对照 11/11、音乐 7/7、A/B 性能、游戏烟测 6/6、本地 API 16/16、本地 E2E 10/10、未完成对局 API 8/8、未完成对局 E2E 8/8。
- 发布后 `npm run check`、`npm run build:site` / `build:cn`、`npm run test:cn` 通过；线上双端 curl 字节 / 哈希与无头 Edge 加载校验通过。未重跑需真实 Turnstile 人工注册的 `run-remote-tests.mjs`；未重跑真机（手机 / iPad）视觉回归。

## [3.10.0] - 2026-12-26

### Added
- **六个技能角色骨骼级切入特效**：雷区爆破、无伤猜测、不死之身、起死回生、天眼窥视、横扫千军各有一名动漫风角色，以骨骼级 LBS 蒙皮动画在技能**真正生效并扣减次数 / 充能**时播放；动作幅度克制、无廉价晃动，服装与配色贴合霓虹科幻游戏与技能风格。只通过技能注册中心接入：`frontend/skills/skill-cutin.js`（六角色骨骼渲染、切入编排、居中与光效）、`frontend/skills/skill-cutin-assets.js`（六角色 rig / 纹理 / 权重），`bootstrap.js` 创建 `SkillCutin = createSkillCutinService()` 并通过 `SkillContext.cutin` 暴露；六个技能模块只在真实成功路径调用 `ctx.cutin.play(id)`，并在 `onRoundEnd` / `onMinesPlaced` 清理与预加载。不改变技能数值、判定、扣减、结算顺序、音效与按钮布局。
- **无边界光影与居中舞台**：人物特效不再使用暗色矩形底板与扫光，只保留技能主色光影、光环、地面辉光、余烬粒子与 drop-shadow；`layoutActive()` 取 `#board` 与 `#boardScroll` 可见区域交集并夹在视口内，人物中心对准可见棋盘中心；新增 `ResizeObserver` 在棋盘尺寸变化时重新居中。桌面 `W>=760` 尺寸 `min(440, visH*.86/1.5, visW*.62)` 下限 170，手机 `min(236, W*.5, visH*.78/1.5)` 下限 140，按屏幕左右半区从 -64px / +64px 入场。
- **起死回生特效延长至 4.5 秒**：`skill-cutin.js` 中 revive rig `duration: 4500`（`exitLead: 450`）；`frontend/skills/revive.js` 新增 `REVIVE_DURATION_MS = 4500`，复活计时、日志、字幕与中英文案统一为 4.5 秒；`index.html` 中 `.revive-flash` 改为 4.5s / 7 次脉动，`.revive-copy` 改为 `reviveCopyPulse 4.5s`（7 个峰值、6 个低谷，明暗循环约 0.38 秒 → 0.60 秒，放慢约 1.6 倍），三圈光环 `reviveRing 1.45s` 延迟 `0.04s / 1.42s / 2.8s`。

### Fixed
- 修复技能角色腿部蒙皮变形：重做雷区爆破、不死之身、天眼窥视、横扫千军四个角色腿部区域权重与骨骼绑定，消除横扫千军左腿扭曲、天眼窥视左脚 / 右大腿变形、不死之身左腿变细扭曲、雷区爆破左腿变粗右腿变细。
- 修复技能切入人物像“矩形照片插入”及位于棋盘旁空白区的问题：删除 `.skill-cutin-panel` / `.skill-cutin-sheen`，改为无边界光影并居中可见棋盘，覆盖冷启动排版后棋盘尺寸变化（490 → 602）的居中时序。

### Changed
- 快进合并功能分支 `feature/skill-cutin-bones`（`91fd1da`、`5b8480f`、`78709f4`、`87d4d53`）到 `main`，统一更新对外版本号为 **3.10.0**（`README.md` 标题与当前版本、`package.json`、`package-lock.json` 根版本、`CHANGELOG.md` 本条目与 README 阶段 / 文档索引）。
- 测试等待时间同步更新：`tests/phase2/scenarios/revive.mjs` 与 `tests/phase2/run-revive-xl-test.mjs` 等待 4650ms；六份黄金基线重新生成（label `baseline-revive-45s`），与原基线差异仅为 4.5 秒相关文案 / 时序。
- 不修改 `worker/`、`migrations/`、`wrangler.jsonc`、数据库表结构、云端 API 契约、密钥与用户数据；技能模式仅困难 / 地狱可选等既有规则不变。`技能角色图/` 2K 角色母版与验收单文件留在本地，不提交仓库。

### Deployed
- **3.10.0 已部署上线（前端与国内直连版变更）**：
  - 部署前经本机代理备份远程 D1：`backups/neon-minesweeper-remote-20261226T155535Z.sql`（42,458 字节，13 表 / 196 条 INSERT，SHA-256 `d0437cb7f9ebfda559c993d5cdac1f3dc91e19ac0a5d09ecdb448cee4e9e0bd2`）；未执行 D1 迁移、未改动用户数据。
  - Worker `neon-minesweeper-api` 无代码 / 配置 / 迁移变更，未重新部署，保持 Version ID `e418d954-ae46-4dbc-8111-d57cac2e85c0`（3.9.1）；线上 `GET /api/health` 200（`ok=true`、`storage=d1`、`environment=production`、`registrationEnabled=true`、`turnstileConfigured=true`、`wechatConfigured=false`、`demoLogin=false`），`GET /api/state` 200。
  - `npm run build:site` → `dist/index.html` **1,721,512 字节**，SHA-256 `699bd5d12dc120806d637685cde7924a180aa655ea9b59c9094e4769cc344878`（技能模块 10 文件 3448 行 / 1,212,520B，内联 3460 行 / 1,213,173B）；经本机代理手动发布 Cloudflare Pages Production **`https://f217d641.neon-minesweeper.pages.dev`**；自定义域 `https://neon.luangaoxiang.ccwu.cc/` 200（1,721,512 字节，1.894 秒，哈希一致），备用域 `https://neon-minesweeper.pages.dev/` 200（1,721,512 字节，2.039 秒，哈希一致）；代理 Headless Edge 实测 `cloud.ready=true`、`cloud.disabled=false`、账号入口可见、81 格棋盘、无 `.skill-cutin-panel`、含切入与 4.5 秒标记、应用错误 0。
  - 国内直连版：`npm run build:cn` → `dist-cn/index.html` **1,721,763 字节**，SHA-256 `e4c39c9106c607ac23531f14973cb3ec5c144c3151a42aaa2746a2451656885e`；`npm run test:cn` → `CN_DIRECT_SMOKE_PASS`；更新花生壳资源 `1798117169599095956` 成功（`effective=settled`）；无代理 `curl -L --noproxy "*"` 200（1,721,763 字节，0.910 秒，哈希一致）；无代理 Headless Edge 就绪约 2268ms、`cloud.disabled=true`、`cloud.ready=true`、账号入口隐藏、本地存档可见、上传对局隐藏、跨站请求 0、控制台错误 0。

### Verified
- `npm run check`：62/62 个 JS/MJS 文件与配置 / 迁移 / 前端标记 / 技能模块同步检查通过。
- 完整 `npm test`：**12/12 步全部通过**（325.6 秒），含静态检查、紧凑存储单测 6/6、构建、第一阶段 11/11 + 对照 11/11、音乐 7/7、A/B 性能、游戏烟测 6/6、本地 API/安全 16/16、本地 E2E 10/10、未完成对局 API 8/8、未完成对局 E2E 8/8。
- 技能切入专项：六技能实机触发 / 扣减 / 清理 / 重播 **6/6 PASS**；黄金基线 **6/6 PASS**（94 步）；起死回生 XL **8/8 PASS**；起死回生 4.5 秒时序 PASS；六角色 1440 居中无底板与 1920×1080 / 1440×900 / 1280×800 / 1024×768 / 768×1024 / 390×844 六视口居中误差 ≤0.5px。
- `npm run build:site` / `npm run build:cn` / `npm run test:cn` 通过；线上双端 curl 字节 / 哈希与无头 Edge 加载校验通过。
- 未重跑需真实 Turnstile 人工注册的 `run-remote-tests.mjs`；未重跑真机（手机 / iPad）视觉回归。本机代理网络下 Cloudflare 自动注入 Web Analytics beacon 的已知外部 `ERR_SSL_PROTOCOL_ERROR` 诊断不计入应用错误。

## [3.9.1] - 2026-12-26

### Security
- **注册异常自动关闭加固（防单一来源刷关）**：`POST /api/auth/register` 被 IP 固定窗口限流拦下（429 `registration_rate_limited`）或处于注册关闭期间（503 `registration_closed`）的请求，不再写入 `registration_events`、不再计入失败 / 尝试次数、不再触发异常评估（仅保留 1 条 `api_rate_limited` 指标），避免同一个人刷约 100 次被限流请求就把全站注册自动关闭 15 分钟并反复续关；`registration_attempt` 指标移到限流与关闭检查之后。
- **自动关闭门槛新增多来源要求**：10 分钟窗口内失败满 100 次或尝试满 150 次，除数值门槛外还要求来自 **至少 5 个不同 IP**（`AUTO_CLOSE_MIN_IPS=5`，可配置）；"成功注册满 30 个自动关闭" 的原有保护不变；异常事件 detail 增加 `failureIps / ipCount / minIps`。
- **成绩写入"按条数"配额（防单账号放大 D1 写入）**：同步接口新增每用户 **每分钟 400 条 + 每天 1000 条** 记录额度（`SCORE_RECORDS_PER_MIN=400`、`SCORE_RECORDS_PER_DAY=1000`）；游客合并共用每天 1000 条额度；超限返回 429 `too_many_requests` 与 `Retry-After`，待上传成绩保留在本机，额度恢复后自动补传。单次请求上限（同步 200 条 / 合并 500 条）与 API 契约不变。

### Changed
- **战绩批量写入改为批量提交**：`processRecordsBatch` 由逐条 `INSERT` + 逐配置重算 bests 改为 `env.DB.batch()` 分批写入（每批 40 条 `INSERT OR IGNORE`）与批量查询 MIN / 批量 upsert bests，单请求 200~500 条成绩的数据库往返大幅减少；`consumeRateLimit` 支持按 delta 累计条数（默认仍为 1）。
- `wrangler.jsonc` 与 `.dev.vars.example` 增加 `SCORE_RECORDS_PER_MIN=400`、`SCORE_RECORDS_PER_DAY=1000`、`AUTO_CLOSE_MIN_IPS=5` 三个非敏感配置。
- 不修改数据库表结构、D1 迁移、API 路径 / 请求 / 响应结构、用户数据；前端静态文件（`index.html`、`dist/index.html`、`dist-cn/index.html`）字节未变。

### Added
- 本地 API/安全测试新增第 16 项（API 测试 15 → 16 项）：单 IP 连续 110 次被限流的注册请求不写事件、不触发自动关闭；单一 IP 100 次失败不关闭，补足 5 个不同 IP 后正常触发自动关闭；满额 200 条批量同步的写入 / 幂等 / 最佳成绩正确；同一分钟第 401 条与当天第 1001 条（含合并）返回 429。用例 05 同步改为断言被限流请求不再产生 `registration_events`。

### Deployed
- **3.9.1 已部署上线（Worker 唯一变更）**：
  - 合并分支 `fix/anti-abuse-hardening`（提交 `0256617`）到 `main`。
  - 远程 D1 部署前备份 `backups/neon-minesweeper-remote-20261226T112058Z.sql`（40,691 字节，13 表 / 184 条 INSERT，SHA-256 `93f599607f0257d535e632810c26ca5339d238553f682392dc7052e8710e9ad4`）。
  - Worker `neon-minesweeper-api` 已部署新 Version ID `e418d954-ae46-4dbc-8111-d57cac2e85c0`（含 3 个新增 vars），未执行 D1 迁移、未改动密钥与用户数据；线上 `GET https://neon.luangaoxiang.ccwu.cc/api/health`（本机代理）200：`ok=true`、`storage=d1`、`environment=production`、`registrationEnabled=true`、`turnstileConfigured=true`、`wechatConfigured=false`、`demoLogin=false`；`/api/state` 200、`/api/scores` 未登录 401、`/api/unfinished` 未登录 401。
  - 前端无改动：`npm run build:site` 重新生成的 `dist/index.html` 仍为 585,289 字节、SHA-256 `b171cb1128ba099d7dd0c6c5c30de6626a4766a765a439c51fc6ddf7874c68b8`，线上自定义域 / 备用域 200 且哈希一致，Cloudflare Pages 保持最新部署 `547330cb.neon-minesweeper.pages.dev`（无需重新发布）；`dist-cn/index.html` 仍为 585,540 字节、SHA-256 `b1c59e85d28fbf693ca8f5b58d3d75998086f0952f2bc094429fd78af0135db7`，国内直连地址 200（约 0.51 秒），国内直连版无需更新。

### Verified
- `npm run check`：60 个 JS/MJS 文件与配置 / 迁移 / 前端标记检查通过。
- `node tests/run-all.mjs`：**12/12 步全部通过**（328.4 秒），含本地 API/安全 **16/16**（含新增第 16 项）、本地 E2E 10/10、未完成对局 API 8/8、未完成对局 E2E 8/8、第一阶段 11/11 + 对照 11/11、音乐 7/7、A/B 性能、烟测 6/6。
- 线上验证：Worker 新 Version ID、`/api/health` 200 与安全响应头、页面指纹与哈希、`/api/state` / `/api/scores` / `/api/unfinished` 匿名边界；未重跑需真实 Turnstile 人工注册的 `run-remote-tests.mjs`。

## [3.9.0] - 2026-12-26

### Added
- **Cloudflare 国际版手动「上传对局」按钮**：已登录且对局进行中时，点击棋盘工具栏「☁️ 上传对局」可手动把当前未完成对局上传到云端（复用 `POST /api/unfinished` 单账号单槽，覆盖自动保存的同一存档）；上传成功后提示并视为已保存，不打断计时与操作；局面发生变化后再次关闭仍会提示保存选择；未开局、已结算或结算演出进行中时给出提示且不上传；离线时写入本机待补传草稿并提示，下次联网登录自动补传。游客、国内直连版不显示该按钮。
- 未完成对局浏览器 E2E 扩展至 8 项，新增覆盖：游客不显示按钮、已登录显示按钮、未开局与已结算保护、手动上传并覆盖同一云端单槽、上传后关闭不重复提示、局面变化后恢复提示、离线本机兜底；Cloudflare 基础 E2E 与国内直连冒烟分别断言国际版游客状态隐藏、国内直连版始终隐藏该按钮。

### Changed
- 合并功能分支 `feat/intl-unfinished-upload-btn`（提交 `788ed27`）到 `main`，统一更新对外版本号为 **3.9.0**（`README.md` 标题与当前版本、`package.json`、`package-lock.json` 根版本、`CHANGELOG.md` 本条目与 README 文档索引）。
- 不修改数据库结构、云端 API 契约、Worker 代码、用户数据与既有技能 / 音效 / 文案；手工上传与自动保存共用同一云端单槽。

### Deployed
- **3.9.0 已部署上线**：
  - Cloudflare Pages 已手动发布 Production：部署 `547330cb.neon-minesweeper.pages.dev`；自定义域 `https://neon.luangaoxiang.ccwu.cc/` 与 `https://neon-minesweeper.pages.dev/` 均 200（585,289 字节，SHA-256 `b171cb1128ba099d7dd0c6c5c30de6626a4766a765a439c51fc6ddf7874c68b8`，与本地 `dist/index.html` 一致）；本机代理 Headless Edge 实测 `cloud.ready=true`、账号入口可见、游客状态下上传对局按钮隐藏（登录后显示）、本地存档入口隐藏、应用零错误。
  - Worker `neon-minesweeper-api` 无代码 / 接口 / 数据库变更，保持 Version ID `ca52dd2a-7e43-48e9-b372-2d7d45b964ef`；`/api/health` 200 且 `storage=d1`；未执行 D1 迁移或数据写入。
  - 国内直连版同步重建并更新花生壳资源 `1798117169599095956`；`https://gicp.fun/s/uz0iu2` 200（585,540 字节，SHA-256 `b1c59e85d28fbf693ca8f5b58d3d75998086f0952f2bc094429fd78af0135db7`，与本地 `dist-cn/index.html` 一致），无代理 Edge 实测加载约 1083ms、无外部请求、零控制台错误、`cloud.disabled=true`、上传对局按钮隐藏、本地存档入口可见。

### Verified
- `npm run check`：60 个 JS/MJS 文件与配置 / 迁移 / 前端标记检查通过。
- `node tests/run-all.mjs`：**12/12 步全部通过**（210.5 秒），含静态检查、紧凑存储单测 6/6、构建、第一阶段 11/11 + 对照 11/11、音乐 7/7、A/B 性能、游戏烟测 6/6、本地 API 15/15、本地 E2E 10/10、未完成对局 API 8/8、未完成对局 E2E 8/8。
- Cloudflare E2E 断言基础游客态 `#unfinishedUploadBtn` 隐藏、完整版本地存档入口隐藏；未完成对局 E2E 覆盖已登录手动上传、覆盖同一云端单槽、上传后关闭不重复提示、局面变化恢复提示、未开局 / 已结算保护、离线本机草稿兜底；国内直连冒烟通过并断言上传对局按钮始终隐藏。
- 线上验证：Cloudflare 自定义域 / 备用域 200 与字节 / SHA / 按钮文案校验、`/api/health` 200、国内直连 200 与字节 / SHA 校验、无代理 / 代理 Headless Edge 实测通过；未重跑需真实 Turnstile 人工注册的 `run-remote-tests.mjs`。

## [3.8.0] - 2026-12-26

### Added
- **国内直连版本地未完成对局存档（无数量上限）**：
  - 新增工具栏「💾 本地存档」入口与本地存档面板（仅国内直连版显示，Cloudflare 完整版隐藏且不读写该本地存档键）。
  - 进行中的对局点击「保存当前对局」即可完整保存棋盘、难度 / 尺寸 / 模式、已用时间、统计、缩放、标记模式与六个技能状态；每次保存创建独立存档，按保存时间倒序排列，**不设数量上限**（仅受浏览器 `localStorage` 容量约束，容量不足时提示并保留原有存档）。
  - 下次打开页面且存在有效存档时自动列出本地存档，显示难度、尺寸、模式、雷数、已翻开安全格、用时与保存时间；点击「继续此局」即恢复未完成对局并继续计时、结算与技能逻辑；关闭面板后可通过「💾 本地存档 (N)」重新打开。
  - 读取另一份存档前，若当前有内容不同且未结束的对局，会先自动保存一份，避免进度丢失；支持单条删除与 3.5 秒内二次确认的「清空全部」。
  - 存储键 `localStorage['neon-minesweeper-local-saves-v1']`，加载时逐条校验、过滤损坏条目并修复重复 id；不发起任何 `/api` 或外部请求。
  - 冒烟测试扩展本地存档全流程（连续保存 5 条独立存档、第 6 局保存后刷新自动列出 6 条、恢复 42 秒计时的普通模式入门 M、切换标记模式后读取技能模式困难 XL 存档时自动保留当前对局并逐字段恢复、7 条存档列表、中英文切换、390×844 移动端不溢出、单条删除、两步确认清空、清空后刷新不再自动弹窗）；Cloudflare E2E 增加断言确认完整版不显示本地存档入口且不写入该存储键。

### Changed
- 合并功能分支 `feature/cn-direct-local-saves`（提交 `df06e74`）到 `main`，统一更新对外版本号为 **3.8.0**（`README.md` 标题与当前版本、`package.json`、`package-lock.json` 根版本、`CHANGELOG.md` 本条目与 README 文档索引）。

### Deployed
- **3.7.0 + 3.8.0 已正式部署上线**（此前 3.7.0 仅合并未发布，线上为 3.6.1）：
  - 远程 D1 迁移前备份 `backups/neon-minesweeper-remote-20261226T085138Z.sql`（36,785 字节，12 表 / 167 条 INSERT，SHA-256 `a4d2ddcd...`）；已应用 `0002_unfinished_games.sql`，新增 `unfinished_games` 表与 `idx_unfinished_games_updated_at` 索引；迁移前后 `users=3`、`scores=19`、`bests=4` 不变。
  - Worker `neon-minesweeper-api` 已部署，新 Version ID `ca52dd2a-7e43-48e9-b372-2d7d45b964ef`；线上 `/api/health` 返回 `storage=d1`，`/api/state` 返回 `unfinished:null`，`/api/unfinished` 无 CSRF / 非法 Origin 返回 403、已带 CSRF 与 Origin 的未登录请求返回 401。
  - Cloudflare Pages 已手动发布 Production（部署 `af653288.neon-minesweeper.pages.dev`），自定义域 `https://neon.luangaoxiang.ccwu.cc/` 与 `https://neon-minesweeper.pages.dev/` 均返回 200（580,231 字节）；新版云端界面加载正常，本地存档入口保持隐藏。
  - 国内直连版已更新花生壳资源 `1798117169599095956`，`https://gicp.fun/s/uz0iu2` 跳转后 200，580,482 字节，SHA-256 `6b2541fce04f0a15cfcfc1f3e41a7cc13a534562b3699fc2a46f75b10bde3f8d` 与本地 `dist-cn/index.html` 完全一致；无代理 Edge 实测 903ms 加载、无任何跨站请求、无控制台错误，保存本地存档 → 刷新自动列出 → 点击继续恢复技能模式困难 XL（28×28 / 137 雷，棋盘逐格一致、65 秒计时与标记模式恢复）全部通过。
  - 上线后再次备份 `backups/neon-minesweeper-remote-20261226T085659Z.sql`（38,042 字节，13 表 / 172 条 INSERT，SHA-256 `40a025e6...`）。

### Verified
- `npm run check`：60 个 JS/MJS 文件与配置 / 迁移 / 前端标记检查通过。
- `node tests/run-all.mjs`：**12/12 步全部通过**（225.2 秒），含静态检查、紧凑存储单测 6/6、构建、第一阶段 11/11 + 对照 11/11、音乐 7/7、A/B 性能、游戏烟测 6/6、本地 API 15/15、本地 E2E 10/10、未完成对局 API 8/8、未完成对局 E2E 7/7。
- `npm run build:cn`（580,482 字节）与 `npm run test:cn` 通过（`CN_DIRECT_SMOKE_PASS`，仅 3 次页面请求，无 `/api` 与外部请求）；Cloudflare E2E 断言本地存档入口在完整版隐藏且不创建本地存档键。
- 线上验证：Worker 健康 / 状态 / 鉴权 / 管理员指标、Cloudflare Pages 自定义域与备用域 200、国内直连地址 SHA-256 与无代理浏览器实测通过（详见 `生产部署清单.md` 与 `验收报告.md`）。

## [3.7.0] - 2026-12-26

### Added
- **未完成对局云端暂存与恢复**（分支 `feat/unfinished-game-save` 已合并 `main`，发布版本 3.7.0，**已随 3.8.0 部署到生产环境**，部署记录见 3.8.0）：
  - 云端已登录用户在游戏已开始但未结束时关闭网页，会先出现浏览器原生离开确认；留在页面后弹出保存选择弹窗（保存并离开 / 不保存并离开 / 继续游戏），直接确认离开则在卸载前自动保存。下次打开网页并登录且尚未开局时，会弹出恢复提示并展示对局摘要，可继续上次对局或选择「重新开始」。
  - 对局进行中每 10 秒静默自动保存一次，页面切到后台（`visibilitychange` 隐藏）时立即保存一次；复用 `POST /api/unfinished`，不弹窗、不打断操作，且不取消关闭网页时的手动保存 / 不保存确认。每账号云端只有一个存档槽，自动保存、手动保存、`pagehide` 兜底保存与恢复后的后续保存全部覆盖同一条记录。
  - 恢复提示中新增「重新开始」：直接清空该账号的云端存档与本地草稿，为新的对局写入做准备；重新开局（含修改难度 / 尺寸 / 模式、结算后「再来一局」、对局中重新开始）也会清空旧云端存档，胜利或失败结算同样自动清空未完成对局存档。选择「继续上次对局」后保留云端存档，直到后续保存覆盖、结算清空或重新开始清空。
  - 保存内容涵盖棋盘格状态、难度 / 尺寸 / 模式、已用时、12 项统计、缩放 / 插旗模式及六个技能状态；恢复后继续计时与结算，支持技能模式与极端 XXL 棋盘。离线时写入按用户隔离的本地待补传草稿，联网登录后自动补传；明确不保存 / 重新开始的存档不会复活。
  - 云端存档落库前压缩为紧凑格式：复用表列中的模式 / 难度 / 尺寸 / 已用时 / 更新时间，省略可由配置推导的行列雷数与常量字段；棋盘改 Base64URL 位图，统计改定长数组，技能状态改短数组与位掩码，二选一记录与起死回生计数改 varint 字节流。普通 8×8 存档由 494 字符降至 130 字符（-73.7%）；极端地狱 XXL 技能真实上限由 45421 字符降至 22715 字符（-50.0%）；服务端理论极端由 74750 字符降至 40030 字符（-46.4%）。不改变数据库表结构、API 契约与前端快照字段，旧版完整 JSON 原样兼容读取；新增紧凑存储单元测试 6 项并通过本地云回归 8/8 步。
  - 新增 `migrations/0002_unfinished_games.sql` 新建 `unfinished_games` 表（`user_id` 主键单槽，不修改既有表与用户数据）；新增仅接受 POST 的 `POST /api/unfinished`（单槽覆盖 upsert）与 `POST /api/unfinished/discard`，均带 CSRF / Origin / 登录校验、服务端白名单规范化与用户级限流；`GET /api/state` 与登录 / 注册快照仅新增可选 `unfinished` 字段，旧客户端忽略，向后兼容。
  - 技能注册中心新增可选 `exportStates / importStates` 与六个技能的 `exportState / importState`；不改变技能规则、数值、文案、动画、音效、结算顺序，不新增 `window` 全局或 `NeonMines` 顶层键。
  - 新增专项 API 测试 8 项、专项浏览器 E2E 7 项与紧凑存储单元测试 6 项（含真实 10 秒定时自动保存、切后台立即保存、手动保存覆盖同一单槽、重新开始清空存档与结算清空验证），并新增三张界面截图。

### Changed
- 统一更新对外版本号为 **3.7.0**（`README.md` 标题与当前版本、`package.json`、`package-lock.json` 根版本、`CHANGELOG.md` 与本条目）。
- 刷新根目录与 GitHub 首页文档：`README.md`（功能、验收状态、工程结构、测试命令与文档索引）、`验收报告.md`、`修复记录.md`、`生产部署清单.md`、`neon-minesweeper-优化报告.md`、`验收证据/` 以及 `docs/phase3/`、`docs/部署验收报告.md`、`docs/自动化测试报告.md`、`docs/安全检查报告.md`、`docs/修改记录.md` 的 3.7.0 更新说明；历史 3.2.0 旧 Node.js/SQLite 文档内容保留在 Git 历史中。
- 修复 Windows CRLF 工作区下模块同步检查误报：`scripts/audiofx-module.mjs`、`scripts/skills-module.mjs`、`scripts/afterglow-module.mjs` 与三个 `sync-*.mjs` 读取 `index.html` 后先归一化为 LF 再比较 / 装配，不改变页面内容与线上产物。

### Verified
- `npm run check`：60 个 JS/MJS 文件与配置 / 迁移 / 前端标记检查通过。
- 紧凑存储单元测试 6/6 PASS（极端 XXL 编解码平均约 3ms）。
- 未完成对局专项 API 8/8 PASS、专项浏览器 E2E 7/7 PASS；本地 D1 实测落库为 `{"f":2,...}` 紧凑格式（普通对局 145 字符）。
- `node tests/run-all.mjs` 全量 12/12 步通过（含静态检查、紧凑存储单测、构建、第一阶段回归 11/11 与对照 11/11、音乐 7/7、A/B 性能、游戏烟测 6/6、本地 API 15/15、本地 E2E 10/10、未完成对局 API 8/8、未完成对局 E2E 7/7）；`npm run build:cn` 与 `npm run test:cn` 通过。详见 `docs/phase3/01-未完成对局云端暂存与恢复.md`。
- 3.7.0 合并与版本更新当时未修改线上生产环境（线上为 3.6.1）；随后已随 3.8.0 完成远程 D1 迁移、Worker 部署、Cloudflare Pages 发布与国内直连版替换，部署与线上验收记录见 `[3.8.0]`。

## [3.6.1] - 2026-12-25

### Added
- 新增独立界面演出模块 `frontend/afterglow.js`，通过 `scripts/sync-afterglow.mjs` 装配为 `index.html` 内联块；`scripts/build-site.mjs` 与 `scripts/check-syntax.mjs` 自动校验模块同步与标记唯一性。
- 新增 `docs/phase2/11-界面演出模块与性能优化.md`，记录模块接口、阶段流程、性能与无障碍适配、本地状态记录与回滚方式。
- 支持 `prefers-reduced-motion` 简化过渡、`inert` 背景隔离与键盘焦点管理；使用 `localStorage` 按游客 / 登录身份记录本地确认状态（仅当前浏览器 / 设备，不跨设备同步）。

### Changed
- 优化界面流程衔接：演出层采用 Web Animations API 完成遮罩渐暗、光点聚合、内容显现与确认按钮启用；演出期间暂停背景网格、棋盘与技能卡 CSS 动画并清理临时特效，降低大型棋盘场景下的无效动画开销。
- 确认按钮防重复点击；重新开局、键盘输入、焦点管理与背景音乐恢复均增加清理与容错处理；不改变既有技能数值、规则、动画、音效、按钮布局与中英文文案。
- 版本号与 `README.md` 标题、当前版本、版本沿革、验收状态、工程结构与文档索引统一更新至 3.6.1。

### Verified
- 界面演出自动验收 10/10 PASS；黄金回归 6/6 PASS；第一阶段回归 11/11 + 对照 11/11 PASS；天眼窥视专项 19/19 PASS；起死回生 XL 专项 8/8 PASS；`npm run check` 56/56 PASS；`npm run build:site` 与 `npm run build:cn` 构建通过。
- 未修改数据库结构、云端 API 契约、用户数据、Worker 或其他技能模块；本次未手动执行部署命令；验收脚本与证据仅本地留存，未入库。

## [3.6.0] - 2026-12-24

### Added
- 按技能注册中心架构新增第六个技能「**天眼窥视**」（`frontend/skills/skyeye.js`）：
  - 仅技能模式困难 / 地狱可用；每成功使用 3 次「雷区爆破III」激活 1 次（就绪期间继续使用不叠层）。
  - 发动后任选棋盘任意一格作为中心，预瞄并扫描 3×3 区域（棋盘边缘自动裁切）；区域内实际有雷的格子闪烁并显示地雷图标约 3 秒后恢复原样，同时出现扫描框与提示浮字；无雷时提示“未发现地雷”。
  - 扫描只读取雷位做临时视觉提示，不修改 `revealed` / `flagged` / `knownMine` 等真实状态，不揭开安全格、不触发踩雷或结算；使用后累计与充能清零，需再次使用 3 次雷区爆破III。
  - 与雷区爆破 / 横扫千军 / 无伤猜测 / 不死之身保持互斥取消；重新开局、失败结算、胜利结算清理瞄准、覆盖层与定时器。
  - 同步技能卡 `#skyEyeCard`、规则弹窗、棋盘提示、日志、按钮与中英文文案；特效使用 WAAPI 实现闪烁与动态扫描框，不新增 CSS `@keyframes`、`FX` 接口键或 `window.NeonMines` 键。
- 新增天眼窥视专项回归 `tests/phase2/run-skyeye-test.mjs`（19 项），覆盖激活、预览、裁切、状态零改动、3 秒恢复、互斥取消、空区域、重置、失败 / 胜利结算清理与中英文卡片，结果 **19/19 PASS**。
- 仓库首页 `README.md` 第一栏新增「游戏简介」，全面介绍核心玩法、5 档难度 × 5 档棋盘、无猜可解、六类技能、霓虹视觉、原创 BGM 与声音控制器、多端交互、中英双语与国内外双线路访问方式。
- 新增 `docs/phase2/10-天眼窥视与起死回生XL扩展.md`（普通用户变更说明、规则表、测试报告与工程边界）。

### Changed
- 技能「**起死回生**」从技能模式困难 / 地狱 + 极端 XXL 扩展到 **极限 XL 或极端 XXL**（保留 XXL 原行为与文案）：极限 XL 每正确插旗 50 个雷位获得 1 次机会，踩雷后全屏闪红 2 秒并自动复活。
- `frontend/skills/revive.js` 资格判断更新为 `xl || xxl`；`index.html` 中尺寸 / 模式选择、开局提示、专属技能弹卡与中英文规则同步；`worker/validate.js` 的 `sanitizeSkills` 仅放宽既有 `reviveUsed` 字段允许的尺寸白名单到 `xl`（无数据库结构或云端 API 契约变更，历史战绩兼容）。
- 新增起死回生 XL 专项回归 `tests/phase2/run-revive-xl-test.mjs`（8 项），并更新黄金基线中新增天眼后的技能面板可见数预期（`panelTag` 4→5 / 5→6）与 XL 资格预期。
- 版本号与 `README.md` 标题、当前版本、功能清单、工程结构、验收表、测试 / 开发命令与文档索引统一更新至 3.6.0。

### Verified
- 天眼窥视专项 19/19 PASS；起死回生 XL 专项 8/8 PASS；第二阶段技能黄金对照 6/6（94 步）`allPassed=true`；第一阶段 AudioFX / 性能对照 11/11 + 11/11 PASS；游戏前端烟测 6/6 PASS；`npm run check` 53/53 PASS。
- 保留第一阶段 AudioFX、BGM、三路音量控制器与性能优化成果；未改变其他技能数值、规则、动画、音效、按钮布局与既有中英文文案；未修改数据库结构、云端 API 契约、用户数据或生产环境；未自动部署线上。

## [3.5.2] - 2026-12-24

### Changed
- 技能「雷区爆破」激活门槛新增上限 **70**：
  - I 级每次发动后下次门槛 +5，但封顶 70（`Math.min(70, 当前门槛 + 5)`）；达到 70 后继续发动不再增加。
  - 升级到 II / III 的首次门槛改为 `Math.min(70, 升级前既有门槛 + 10)`；若升级前已达 70 则保持 70。
  - II 级（+7）与 III 级（+9）的后续门槛同样封顶 70。
- 技能卡“下轮门槛”显示按封顶后的数值计算；升级按钮在触顶时提示“已达上限 70”；日志与升级 Toast 在门槛达到 70 时提示“已达上限 70，不再增加”；中英文玩法说明同步更新。
- 版本号与 `README.md` 标题、当前版本、工程结构统一更新至 3.5.2；新增 `docs/phase2/09-雷区爆破门槛上限70.md`。

### Added
- 新增雷区爆破门槛上限专项回归 `tests/phase2/run-boom-cap-test.mjs`，覆盖 I/II/III 门槛封顶、70 门槛升级仍为 70、UI 提示、重置与中英文规则说明，结果 **12/12 PASS**。

### Verified
- 第二阶段技能黄金对照 6/6（94 步）`allPassed=true`，未触顶路径行为与基线一致；专项回归 12/12 PASS；`npm run check` 50/50 PASS。
- 未修改数据库结构、云端 API 契约、用户数据、Worker、其他四个技能、音效/动画/按钮布局；未自动部署线上环境。

## [3.5.1] - 2026-12-24

### Changed
- GitHub 首页 `README.md` 新增“在线游玩”线路表，明确标注：
  - **国内网址**：<https://gicp.fun/s/uz0iu2>（国内节点直连，免 VPN / 免备案；纯静态单机版，保留玩法、技能、BGM 与本地战绩，不含云端账号同步）
  - **国外网址**：<https://neon.luangaoxiang.ccwu.cc/>（Cloudflare 完整云端版，支持账号注册/登录与云端战绩同步；国内无代理直连可能无法打开）
  - **国外备用域名**：<https://neon-minesweeper.pages.dev>
- 版本号与 `README.md` 标题、当前版本、工程结构统一更新至 3.5.1。

### Verified
- 仅文档与版本号变更，未修改运行时代码、Worker、D1 或任何线上部署。

## [3.5.0] - 2026-12-24

### Added
- 国内直连静态版构建：`node scripts/build-site.mjs --no-cloud` / `npm run build:cn` 生成单文件 `dist-cn/index.html`（约 459 KB），在 HTML 中注入 `neon-cloud-disabled` 标记与隐藏账号/同步按钮的样式，页脚改为“国内直连版 · 战绩保存在本机”。
- 国内直连版已发布到花生壳 Drop 免费国内节点：<https://gicp.fun/s/uz0iu2>（免 VPN、免备案、单文件托管；当前实测国内直连约 0.43–0.47 秒完成 459 KB 下载）。
- 云端禁用分支：`frontend/cloud-section.js` 与 `index.html` 内联段新增 `Cloud.disabled` 判断；禁用时 `cloudInit()` 直接进入本地模式、`cloudApi()` 拒绝请求、`renderCloudUI()`/`renderRecordsModal()` 隐藏账号与同步入口并显示本地战绩说明、`cloudOpenAccountModal()` 直接返回。
- 新增 `tests/cn-direct/run-cn-direct-smoke.mjs` 与 `npm run test:cn`：验证国内直连版无 `/api` 与外部请求、无控制台错误、账号入口隐藏、本地战绩面板、棋盘点击、顶栏“音效设置”三路滑杆、中英文切换。
- 新增文档 `docs/cn-direct/国内直连版说明.md`；`.gitignore` 忽略 `.hsk/` 与 `dist-cn/`。

### Changed
- `scripts/build-site.mjs` 支持 `--no-cloud` 与 `--out` 参数，并在读取 `index.html` 时统一换行；默认 Cloudflare 完整版构建行为保持不变。
- 版本号、根 `README.md`、`package.json`、`package-lock.json` 与 `CHANGELOG.md` 统一升级至 3.5.0。

### Verified
- 静态检查 49/49 JS/MJS 通过；`npm run test:cn` PASS。
- 国内直连线上验证：`https://gicp.fun/s/uz0iu2` 返回 HTTP 200，下载 458,858 字节，与本地 `dist-cn/index.html` SHA-256 完全一致（`c78a0f6eed2b...`）；Edge 无代理加载约 639 ms，仅 2 个同源请求，无 `/api`、无外部请求、无控制台错误。
- 未修改 Cloudflare Worker、D1 数据库、用户数据与 Cloudflare 线上站点；Cloudflare 完整版仍保留原地址与完整账号同步能力。

## [3.4.0] - 2026-12-24

### Added
- 第一阶段工程化：AudioFX 拆分为 `frontend/audiofx.js` 独立模块源，构建时由 `scripts/audiofx-module.mjs` / `scripts/sync-audiofx.mjs` 装配内联回 `index.html`；保留原有 16 个音效方法与默认音量下逐事件参数。
- 第二阶段技能注册中心：独立落地 `frontend/skills/`（接口契约 `contracts.js`、事件分发与旧技能适配层 `bootstrap.js`），五个技能（起死回生、不死之身、横扫千军、雷区爆破、无伤猜测）逐个迁移为独立模块且行为不变。
- 原创全程循环背景音乐《霓虹脉冲 / Neon Pulse》：96 BPM、A 小调、16 小节、约 40 秒无缝循环，全部由 WebAudio 实时合成，无外部音频文件，BGM 随机噪声使用固定种子不影响玩法随机序列。
- 声音控制器：支持全局音量、音效音量、音乐音量三条可拖动滑块，默认 100% / 100% / 55%，使用 `neon-minesweeper-volumes-v1` 持久化。
- 测试：第二阶段黄金基线 6 场景 94 步（含踩雷、起死回生、不死之身与失败结算执行顺序）；背景音乐与音效设置专项 7 项；剩余雷数回归测试。

### Changed
- 原侧栏声音控制器移入顶栏“音效设置”浮层：原“音效”按钮改为“音效设置”，点击展开面板，再次点击、点击外部或按 `Esc` 收起；打开面板不会提前创建 AudioContext，也不中断正在播放的 BGM。
- 构建与测试：`scripts/build-site.mjs` 装配 AudioFX 与技能注册中心模块源；`npm test` 统一为 9 步入口（静态检查、构建、第一阶段回归与对照、BGM/音效设置专项、A/B 性能、游戏烟测、本地 API、本地 E2E）。
- 文档与版本号统一升级至 3.4.0：更新根 `README.md`、`package.json`、`package-lock.json` 与 `CHANGELOG.md`，补充 `docs/phase1/`、`docs/phase2/` 文档索引。

### Fixed
- 修复一局结算后棋盘左上角“剩余雷数”显示为负数（`-全图雷数`）的问题，胜利结算后正确归零。
- 修复静音状态下拖动音量条会把已预调度 BGM 重新抬起的问题（音乐增益受总开关门控）。

### Verified
- 静态检查 48/48 JS/MJS；第一阶段回归 11/11 与基线对照 11/11；第二阶段黄金基线 6/6（94 步）；BGM 与声音控制器专项 7/7；A/B 性能对比 PASS；全量 `npm test` 9/9（约 176 秒）。
- 未修改数据库结构、Worker 云端 API 契约与用户数据；未手动部署线上。

## [3.3.0] - 2026-12-24

### Added
- Cloudflare 免费架构：Pages 静态前端 + Worker `neon-minesweeper-api` + D1 `neon-minesweeper-db` + Turnstile（managed，服务端 siteverify，一次性 token 防重放）。
- 独立用户名/密码账号（注册/登录/退出），PBKDF2-HMAC-SHA-256 100000 次迭代 + 16 字节随机盐；会话 Cookie `neon_sid`（HttpOnly/Secure/SameSite=Lax，30 天，服务端只存 hash）；登录/注册轮换会话。
- 云端战绩：自动上传、离线待上传队列自动补传、游客合并（`INSERT OR IGNORE` 幂等）、跨浏览器恢复、服务端重算最佳成绩（忽略客户端 `bests`）。
- 安全与运维：注册 IP 限流、登录失败冷却（IP+账号双桶 30s/120s/600s/3600s）、防用户名枚举（统一 401 + dummy PBKDF2）、请求体/Origin/CSRF/Content-Type 校验、分级限流、D1 原子限流表、小时指标/注册事件/异常事件、自动关闭注册（10 分钟阈值 + 15 分钟自动重开）、管理员手动关闭与阈值调整、管理员指标接口。
- 运维脚本：`scripts/backup-d1.mjs`（SQL + SHA-256 + manifest）、`scripts/restore-d1.mjs`（校验 + 整库替换恢复）、`scripts/check-syntax.mjs`。
- 测试：本地 API/安全 15 项、E2E 10 项、公网真实环境 9 项、游戏前端烟测 6 项。
- 文档：`docs/Cloudflare部署教程.md`、`docs/用户账号系统说明.md`、`docs/数据库备份与恢复教程.md`、`docs/自动化测试报告.md`、`docs/安全检查报告.md`、`docs/修改记录.md`、`docs/部署验收报告.md`。

### Changed
- 前端账号弹窗改为登录/注册双标签，移除微信扫码与演示登录入口；注册标签才按需加载 Turnstile。
- 域名部署：`https://neon.luangaoxiang.ccwu.cc/`（Pages 自定义域 active，CNAME Proxied）；`/api/*` 由 Worker route 接管。
- Pages `_headers` 增加 HSTS；CSP 允许 Cloudflare 自动注入的 Web Analytics 域名。
- devDependencies 显式加入 `undici`；`.gitignore` 增加 `.wrangler/`、`.wrangler-dry/`。

### Fixed
- 生产 Workers PBKDF2 迭代上限 100000（原 150000 导致真实注册 500 `NotSupportedError`）；`worker/auth.js` 上限同步、dummy 校验改为同迭代动态计算、本地测试断言更新为 `pbkdf2$100000$`。
- Turnstile callback 不再无条件清空 `Cloud.authError`，避免注册失败提示被新 token 抹掉；`frontend/cloud-section.js` 与注入后的 `index.html` 同步。
- 真实 Edge 手动完成 Turnstile 注册+登录；远程 D1 真实写入 1 用户/2 战绩/1 最佳；远程自动化验收 9/9 通过（测试 05 复用真实账号并明确标注自动化无法完成真实 Turnstile 注册）；Worker 重新部署后 D1 数据保持。

### Verified (真实边界)
- 静态检查 21/21 JS/MJS + 配置/迁移/前端标记通过；本地 API 15/15；本地 E2E 10/10；公网远程 9/9；游戏烟测 6/6；远程 D1 备份成功、本地恢复演练与篡改校验通过。
- 未验证/未执行项：真实微信 OAuth（本次暂停）、Playwright 自动化通过真实 Turnstile、全技能逐项交互穷尽回归、真机 iPad/Safari/Firefox 像素级回归、远程生产库整库恢复、生产环境故意触发限流/自动关闭、30 天自然过期、免费额度压测。详见 `docs/自动化测试报告.md` 第 8 节。

## [3.2.0] - 2026-12-24

### Added
- 顶栏语言选择「中文 / English」；默认中文，选择 `English` 后立即切换为全英文界面，并持久化到 `localStorage['neon-minesweeper-lang-v1']` 与 `neon_lang` Cookie。
- 全英文覆盖：标题、HUD、设置/难度/尺寸、玩法说明弹窗、技能面板、日志、Toast、结算弹窗、账号/微信登录/云端战绩弹窗、按钮 `title`/`aria-label`、棋盘无障碍标签，以及浮字 / 「不死之身」「起死回生」覆盖层特效文字。
- 服务端按 `neon_lang` Cookie 返回英文 OAuth 错误页、回调桥接页、`/api/auth/wechat/url` 与 `/api/auth/demo` 提示，以及演示昵称 `WeChat Demo User`；无 Cookie 时保持中文。

### Changed
- 移动端英文顶栏采用紧凑布局：390×844 与 360×800 下无横向溢出；中文移动端布局保持原样。
- 账号弹窗未登录且已配置微信时，切换语言会刷新二维码地址与一次性 `state`；登录状态与云端战绩不受切换影响。

### Fixed
- 修复英文 390×844 顶栏 `.top-actions` 宽约 397.9px、页面 `scrollWidth=413` 导致 Sound 按钮被裁切的问题。

### Verified (本地实测范围)
- 双语专项 `tests/test_i18n.js` 66/66；旧玩法/安全/Mock 微信回归通过；`npm run verify` 39/39；解压 ZIP 真实运行验收 30/30。
- 未验证边界：真实手机微信扫码（无开放平台凭证）、公网 HTTPS 部署、公域跨设备同步；腾讯官方授权页语言不受本项目控制。

## [3.1.0] - 2026-12-24

### Added
- 微信扫码登录（官方 `snsapi_login`，iframe 同源桥接页）、微信昵称/头像展示与演示登录模式（`ALLOW_DEMO_LOGIN=1`）。
- Node.js 零第三方依赖后端 `server.js`：SQLite（`node:sqlite`）持久化、30 天会话 Cookie、一次性 OAuth `state` 与 `login_ticket`。
- 战绩自动上传、游客战绩合并、退出/清空本地后重新登录恢复、按用户隔离的离线待上传队列与重试。
- 完整账号弹窗、个人资料卡、战绩/最佳成绩弹窗；`README.md`、`修复记录.md`、`验收报告.md`、`生产部署清单.md`、`验收证据/`。

### Changed
- 统一前端入口为 `index.html`；`server.js` 启动时检查入口文件，缺失则 fail-fast。
- 服务端严格校验记录（25 组权威棋盘配置、技能字段白名单、时间范围、最多 1000 条/次、2MB 请求体上限）与同源 Origin、CSP、Cookie 安全属性。
- 演示登录在 `NODE_ENV=production` 下强制关闭。

### Fixed
- 修复旧入口文件名不一致导致 `/` 返回 500 的交付故障；补齐静态白名单、路径穿越与数据库文件不可下载。

### Verified (本地实测范围)
- `npm run verify` 39/39；安全专项 64/64；Mock 微信 E2E 47/47；解压 ZIP 真实运行验收 30/30；旧玩法回归通过。
- 未验证边界：真实微信开放平台扫码、公网部署与公网云数据库。

## 早期基线（3.0.0 及更早，无独立版本标签）

### Added
- 完整扫雷玩法：普通模式无猜可解棋盘（最多 600 次随机重掷 + 实心雷块兜底）、技能模式（仅困难/地狱）。
- 五类技能：雷区爆破 I/II/III、横扫千军 I/II、无伤猜测、不死之身（含闭合矩形开局加成）、起死回生（极端 XXL 专属被动）。
- 求解器：基础/子集/全局/小分量组合推理与无解二选一（forced 50/50）检测；另有候选声音性校验。
- Canvas 粒子/冲击波/光束特效引擎、不死之身共享呼吸光环、46 组 CSS 关键帧、WebAudio 合成音效、霓虹玻璃拟态 UI。
- 桌面、iPad 横竖屏、移动端（390px）适配；长按插旗、双指缩放/平移、棋盘缩放与平移条。
- `scripts/selfcheck.js` 零依赖后端自检；开发会话目录内的一套 Playwright 浏览器回归脚本与截图/基准工具。