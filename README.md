# 霓虹雷区 NEON MINESWEEPER · Cloudflare 3.11.0

## 游戏简介

《霓虹雷区 NEON MINESWEEPER》是一款把经典扫雷规则、霓虹科幻视觉、连击技能与原创声效结合起来的多端网页游戏。游戏既保留“数字推理、标记地雷、清空安全格”的纯粹操作，也用无猜校验保证普通模式每一局都能靠逻辑通关；在技能模式中，安全点击会转化为可积累、可升级、可组合的战术技能，让高密度与大棋盘拥有更多破局方式。公网完整版采用 **Cloudflare Pages（前端）+ Workers（API）+ D1（云端数据库）+ Turnstile（人机验证）** 免费架构，并额外提供免 VPN / 免备案的**国内直连静态版**。

### 核心玩法与关卡规模

- **经典扫雷 + 首击安全**：左键 / 点按揭开格子，右键 / 长按插旗；第一次点击的 3×3 范围绝对安全，空白格自动连锁展开，揭开全部安全格即获胜。
- **5 档难度 × 5 档棋盘**：入门 / 初级 / 中级 / 困难 / 地狱，搭配紧凑 S、标准 M、宏大 L、极限 XL、极端 XXL；最大 **100×50（5000 格）**，雷数按难度密度换算，切换配置立即开始新对局。
- **普通模式 · 无猜可解**：每次首击后校验整盘逻辑可解性，最多 600 次随机重掷并用实心雷块兜底，避免“只剩两格、只能 2 选 1”的无解死局。
- **技能模式**：仅困难 / 地狱可选，在随机雷区中引入爆破、扫描、横扫、预判、保命与复活等主动 / 被动技能。

### 六类特色技能

- **雷区爆破 I / II / III**：连续安全点击充能，任选未清理格炸开 3×3 / 5×5 / 7×7 区域，地雷显形不判负；每使用 3 次可自愿升级，充能门槛按 +5 / +7 / +9 递增，**最高 70 次封顶**，达到 70 后继续使用或升级都不再增加。
- **天眼窥视**：每使用 3 次雷区爆破 III 激活 1 次；发动后任选棋盘任意一格作为 3×3 中心（越界裁切），区域内的雷会闪烁提示位置，**3 秒后恢复原样**。扫描只显示位置，不揭开格子、不改变旗帜、不触发踩雷或结算；若区域内无雷则提示“未发现地雷”。使用后清零，下一次需再使用 3 次雷区爆破 III。
- **横扫千军 I / II**：升级雷区爆破 II 解锁整行横扫；升级 III 进阶为整行 + 整列十字横扫，并显形地雷与数字。
- **无伤猜测**：逻辑无解且只能二选一时自动标出 A / B，累积预判后任选一格；点到安全格正常揭开，点到雷无伤显形并提示位置。
- **不死之身**：连续 20 次安全点击充能；若首击出现闭合矩形开局立即额外获得 1 次；任选一格，安全格无事发生，踩雷原地重生并继续扫雷。
- **起死回生**：技能模式困难 / 地狱 + **极限 XL / 极端 XXL** 专属被动；每正确插旗 50 个雷位静默积蓄 1 次（可叠加、不显示进度与次数），误触地雷时全屏闪红 4.5 秒并自动复活，雷格保持未揭开。

### 视听、交互与工程创意

- **霓虹科幻视觉**：深空网格、霓虹描边与粒子反馈；Canvas 绘制爆破冲击波、重生光环、浮字与横扫光束，天眼窥视使用 Web Animations 实现雷位闪烁与扫描框，同时适配 `prefers-reduced-motion` 静态提示。
- **原创声音体验**：全程原创背景音乐《霓虹脉冲》与 WebAudio 合成音效；顶栏「音效设置」展开声音控制器，提供**全局音量 / 音效音量 / 音乐音量**三条独立拖动条并持久化。
- **桌面、iPad 与手机多端**：响应式布局与横竖屏适配；支持长按插旗、标记模式、双指捏合缩放、双指/单指拖动平移，以及左侧竖条 / 底部横条浏览超出视口的巨型棋盘。
- **中英双语即时切换**：界面、技能卡、玩法说明、日志与提示均支持中文 / English。
- **未完成对局云端续玩（3.7.0 新增）**：云端已登录玩家开局后每 10 秒静默自动保存，切到后台立即保存；关闭网页时可选择「保存并离开 / 不保存并离开 / 继续游戏」，直接关闭也有 `pagehide` 兜底保存；下次打开并登录可恢复上次未完成对局，或选择「重新开始」清空旧存档。每账号云端仅一个存档槽，自动保存、手动保存与兜底保存都覆盖同一槽位；新开局、修改配置或结算自动清空旧存档。云端落库采用紧凑格式，真实极端对局最大约 22.2KB。
- **国内直连版本地多存档（3.8.0 新增）**：国内直连版工具栏「💾 本地存档」可随时把手动保存当前未完成对局到浏览器本地，每次保存生成独立存档、**不设数量上限**；下次打开页面自动列出本地存档，点击「继续此局」即恢复棋盘、用时、缩放、标记模式与六个技能状态并继续计时结算；切换存档前自动保留内容不同的当前对局，支持单条删除与两步确认清空全部。存档只保存在当前浏览器，不发起任何云端请求。
- **国际版手动上传未完成对局（3.9.0 新增）**：Cloudflare 国际版已登录玩家在对局进行中可点击工具栏「☁️ 上传对局」，立即把当前进度手动保存到云端（覆盖该账号唯一云端槽位，与自动保存共用同一存档）；上传不打断计时与操作，成功后本局视为已保存；未开局 / 已结算时给出提示且不上传；离线时自动写入本机待补传草稿，下次联网登录自动补传。游客与国内直连版不显示该按钮。
- **云端反滥用加固（3.9.1 新增）**：注册被 IP 限流拦下或注册关闭期间的请求不再写事件、不再计入自动关闭判定；失败 / 尝试类异常自动关闭（10 分钟失败 ≥100 次或尝试 ≥150 次）还要求来自**至少 5 个不同 IP**（成功 ≥30 个的阈值不变），单人刷请求无法再把全站注册刷关。成绩同步新增**按条数**写入配额（每账号每分钟 400 条、每天 1000 条，合并共用每日额度），超限返回 429 并保留本机待补传，不丢成绩；批量同步改为打包批量写入，200 条成绩的数据库往返从 200 多次降到约 10 次以内。
- **技能角色骨骼切入特效（3.10.0 新增）**：六个技能——雷区爆破、无伤猜测、不死之身、起死回生、天眼窥视、横扫千军——在技能真正生效并扣减次数 / 充能时，在可见棋盘中心播放对应动漫角色的**骨骼级 LBS 蒙皮动画**（动作幅度克制、非廉价晃动）；无矩形照片底板，仅保留与技能主色一致的光影、光环、地面辉光与余烬粒子，无边界融入棋盘。特效只通过技能注册中心接入（`frontend/skills/` 内 `skill-cutin.js` / `skill-cutin-assets.js` 及六个技能的成功路径钩子），不改变技能数值、判定、扣减与结算顺序；起死回生特效时长 **4.5 秒**，字幕闪动频率放慢约 1.6 倍。
- **六技能集结载入动画（3.11.0 新增）**：网页打开时播放「六技能集结 · 矩阵启动」全屏载入动画，六个技能角色依次入场，进度条与真实加载阶段（`ui` / `skills` / `board` / `ready`）联动；基础时长约 **5.4 秒**（至少 5 秒），真实加载阻塞最多顺延 **3 秒**后强制放行，完成后自动淡出；支持点击任意处或按 `Esc` 跳过，`?intro=0` / `?intro=off` 仅用于自动化与性能测试绕过。桌面按 雷区爆破→不死之身→无伤猜测→起死回生→天眼窥视→横扫千军 入场，手机端（≤820px）调整为 无伤猜测→不死之身；同步修正雷区爆破盾牌裁切、起死回生角色比例偏小与手机横屏遮挡问题，适配桌面 / 平板 / 手机横竖屏与中英文。
- **双线路访问**：Cloudflare 完整云端版支持独立用户名 / 密码账号、跨设备战绩同步与未完成对局云端续玩；国内直连静态版免 VPN / 免备案，保留完整玩法、音效、本地战绩与本地未完成对局多存档。

### 版本沿革

3.3.0 的 Cloudflare 云端架构保持不变；3.4.0 完成 AudioFX 独立模块、技能注册中心与五个技能逐个迁移、原创全程背景音乐《霓虹脉冲》和顶栏「音效设置」声音控制器，并修复一局结算后“剩余雷数”显示为负数的问题；3.5.0 新增国内直连静态版，解决无 VPN 国内直连无法访问的问题；3.5.1 在 GitHub 首页明确区分国内网址与国外网址；3.5.2 将雷区爆破的激活门槛上限设为 70 次；3.6.0 按技能注册中心新增「天眼窥视」技能与 3 秒闪烁扫描特效，将「起死回生」扩展到技能模式困难 / 地狱 + 极限 XL 棋盘（保留极端 XXL），并在仓库首页新增本游戏简介；3.6.1 优化界面演出流程与动画性能，补充减少动态效果适配、本地状态记录与异常清理；3.7.0 新增未完成对局云端暂存与恢复（10 秒自动保存、单账号单槽、关闭保存选择、下次登录恢复或重新开始清空、结算与新开局清空）与云端存档紧凑落库优化，并修复 Windows CRLF 工作区下模块同步检查误报；3.8.0 为国内直连版单独新增本地未完成对局多存档（无数量上限、下次打开自动读取并点击恢复）；3.9.0 为 Cloudflare 国际版已登录玩家新增手动「☁️ 上传对局」按钮（不打断对局、覆盖同账号单槽、离线本机兜底）；**3.9.1 修复注册异常自动关闭可被单一来源刷关的缺陷（被限流 / 注册关闭期间的请求不再计数，失败 / 尝试类门槛新增 ≥5 个不同 IP 要求），并为成绩写入增加按条数配额（每分钟 400 条 / 每天 1000 条）与批量写入优化，仅 Worker 变更并已部署上线，前端与国内直连版字节未变；3.10.0 通过技能注册中心接入六个技能角色的骨骼级切入特效（无背景光影并居中可见棋盘），修复四个角色腿部蒙皮变形，并将起死回生特效延长至 4.5 秒、放慢字幕闪动，Cloudflare Pages 与国内直连版均已同步上线；**3.11.0 新增「六技能集结 · 矩阵启动」载入动画（至少 5 秒、真实加载阻塞最多顺延 3 秒、支持点击 / Esc 跳过，六技能角色按桌面与手机顺序入场），Cloudflare Pages 与国内直连版均已同步上线。**

## 在线游玩

| 线路 | 网址 | 说明 |
|---|---|---|
| **国内网址** | <https://gicp.fun/s/uz0iu2> | 国内节点直连，**免 VPN / 免备案**；纯静态单机版，玩法、技能、BGM、本地战绩与**本地未完成对局多存档（无数量上限）**完整，不含云端账号同步 |
| **国外网址** | <https://neon.luangaoxiang.ccwu.cc/> | Cloudflare **完整云端版**（全球节点）；支持账号注册 / 登录、云端战绩同步、未完成对局自动续玩与已登录手动「☁️ 上传对局」；国内无代理直连可能无法打开 |
| 国外备用域名 | <https://neon-minesweeper.pages.dev> | Cloudflare Pages 默认域名 |

- **Worker API**：同源 `https://neon.luangaoxiang.ccwu.cc/api/*`
- **当前 GitHub 版本**：3.11.0（2026-12-27）
- **当前线上版本**：**3.11.0**（Cloudflare Pages 已手动发布 Production `164e54c2.neon-minesweeper.pages.dev`，自定义域与备用域均 200，`dist/index.html` 1,764,704 字节、SHA-256 `23e595be…`；国内直连版已更新花生壳资源 `1798117169599095956`，`https://gicp.fun/s/uz0iu2` 200，`dist-cn/index.html` 1,764,955 字节、SHA-256 `054804a0…`；Worker `neon-minesweeper-api` 无变更，保持 3.9.1 Version ID `e418d954-ae46-4dbc-8111-d57cac2e85c0`）

## 一、真实验收状态（先看边界）

| 项目 | 状态 | 证据 |
|---|---|---|
| 3.11.0 静态检查 `npm run check` | **通过**（63/63 个 JS/MJS 文件 + 配置 / 迁移 / 前端标记 / 模块同步） | 含载入动画专项脚本与 `?intro=0` 测试适配检查 |
| 3.11.0 完整回归 `node tests/run-all.mjs` | **13/13 步通过**（386.2 秒）：静态→存储单测 6/6→构建→**载入动画专项 9/9**→第一阶段 11/11 + 对照 11/11→音乐 7/7→A/B 性能→烟测 6/6→本地 API 16/16→本地 E2E 10/10→未完成对局 API 8/8→未完成对局 E2E 8/8 | `tests/cloudflare/intro-report.json` 等、终端输出 |
| 3.11.0 载入动画专项 `npm run test:intro` | **9/9 通过**：`?intro=0` 绕过；桌面 ≥5 秒与六角色桌面顺序；技能图片解码延迟 2 秒时冻结等待并顺延；就绪信号长期缺失最多多等 3 秒后强制放行；点击与 Esc 跳过；英文模式无中文残留；390×844 先无伤猜测再不死之身且不裁切；667×375 手机横屏不裁切不遮挡；1024×768 横屏平板桌面顺序且不遮挡 | `tests/cloudflare/run-intro-tests.mjs`、`tests/cloudflare/intro-report.json` |
| 3.11.0 发布期间 D1 只读备份 | `backups/neon-minesweeper-remote-20261227T102916Z.sql`（51,025 字节，13 表 / 248 条 INSERT，SHA-256 `d0efd2a059cd9801e760619f69f693665924fe43ec9a9ca45ed922180af84884`） | `backups/`（已 gitignore） |
| 3.11.0 Cloudflare Pages 发布 | 手动发布 Production `164e54c2.neon-minesweeper.pages.dev`；`dist/index.html` 1,764,704 字节、SHA-256 `23e595be3a2495bf3ec02074932f657f5a3cefb328533da010d29b80182c4ee4`；自定义域 200（7.661 秒）、备用域 200（3.314 秒）与新部署子域 200（3.079 秒）均哈希一致；代理 Headless Edge 实测载入动画 5.38 秒完成并清理、桌面六角色顺序、`cloud.ready=true`、`cloud.disabled=false`、账号入口可见、81 格棋盘、应用错误 0（仅外部 Web Analytics beacon 的已知 TLS 诊断） | Wrangler 输出 + 线上 curl + 无头 Edge |
| 3.11.0 Worker / D1 | 无代码 / 配置 / 迁移变更，未重新部署 Worker；Version ID 保持 3.9.1 `e418d954-ae46-4dbc-8111-d57cac2e85c0`；线上 `/api/health` 200（`storage=d1`、`environment=production`、`turnstileConfigured=true`）与 `/api/state` 200；未执行 D1 迁移、未写入数据 | 线上 curl |
| 3.11.0 国内直连版构建与上线 | `dist-cn/index.html` 1,764,955 字节、SHA-256 `054804a0ae32ee5a5aea9a6444791c0a6c0ecb0ca7f15cae87f544623348e2b1`；`npm run test:cn` → `CN_DIRECT_SMOKE_PASS`；更新花生壳资源 `1798117169599095956` 成功（`effective=settled`）；无代理直连 200（0.827 秒，哈希一致）；无代理 Headless Edge 实测载入动画 5.38 秒完成并清理、`cloud.disabled=true`、`cloud.available=false`、账号入口隐藏、本地存档可见、上传对局隐藏、跨站请求 0、控制台错误 0 | 本地构建 + 无代理 curl + 无代理 Edge |
| 3.10.0 静态检查 `npm run check` | **通过**（62 个 JS/MJS 文件 + 配置 / 迁移 / 前端标记 / 模块同步） | 含技能模块 10 文件 3448 行 / 1,212,520B 内联同步检查 |
| 3.10.0 完整回归 `node tests/run-all.mjs` | **12/12 步通过**（325.6 秒）：静态→存储单测 6/6→构建→第一阶段 11/11 + 对照 11/11→音乐 7/7→A/B 性能→烟测 6/6→本地 API 16/16→本地 E2E 10/10→未完成对局 API 8/8→未完成对局 E2E 8/8 | `tests/cloudflare/*.json`、终端输出 |
| 3.10.0 技能切入专项 | **全部通过**：六技能实机触发 / 扣减 / 清理 / 重播 6/6；黄金基线 6/6（94 步，label `baseline-revive-45s`）；起死回生 XL 8/8；起死回生 4.5 秒时序（约 2.4 秒仍在复活与切入，4.58 秒完成复活，4.64 秒切入层清理，雷保持未揭开，0 报错）；六角色 1440 居中无底板与 1920/1440/1280/1024/768 竖屏/390 手机六视口居中误差 ≤0.5px；四角色腿部蒙皮修复复核 | `tests/phase2/evidence/`、专项脚本输出 |
| 3.10.0 部署前 D1 备份 | `backups/neon-minesweeper-remote-20261226T155535Z.sql`（42,458 字节，13 表 / 196 条 INSERT，SHA-256 `d0437cb7f9ebfda559c993d5cdac1f3dc91e19ac0a5d09ecdb448cee4e9e0bd2`） | `backups/`（已 gitignore） |
| 3.10.0 Cloudflare Pages 发布 | 手动发布 Production `f217d641.neon-minesweeper.pages.dev`；`dist/index.html` 1,721,512 字节、SHA-256 `699bd5d12dc120806d637685cde7924a180aa655ea9b59c9094e4769cc344878`；自定义域 200（1.894 秒）与备用域 200（2.039 秒）均哈希一致；代理 Headless Edge 实测 `cloud.ready=true`、`cloud.disabled=false`、账号入口可见、81 格棋盘、无 `.skill-cutin-panel`、含切入与 4.5 秒标记、应用错误 0 | Wrangler 输出 + 线上 curl + 无头 Edge |
| 3.10.0 Worker / D1 | 无代码 / 配置 / 迁移变更，未重新部署 Worker；Version ID 保持 3.9.1 `e418d954-ae46-4dbc-8111-d57cac2e85c0`；线上 `/api/health` 200（`storage=d1`、`environment=production`、`turnstileConfigured=true`）与 `/api/state` 200；未执行 D1 迁移、未写入数据 | 线上 curl |
| 3.10.0 国内直连版构建与上线 | `dist-cn/index.html` 1,721,763 字节、SHA-256 `e4c39c9106c607ac23531f14973cb3ec5c144c3151a42aaa2746a2451656885e`；`npm run test:cn` → `CN_DIRECT_SMOKE_PASS`；更新花生壳资源 `1798117169599095956` 成功；无代理直连 200（0.910 秒，哈希一致）；无代理 Headless Edge 就绪约 2268ms、`cloud.disabled=true`、本地存档可见、上传对局隐藏、跨站请求 0、控制台错误 0 | 本地构建 + 无代理 curl + 无代理 Edge |
| 3.9.1 静态检查 `npm run check` | **通过**（60 个 JS/MJS 文件 + 配置 / 迁移 / 前端标记） | 含云端段同步、0002 迁移、AudioFX / 技能 / afterglow 同步检查 |
| 3.9.1 完整回归 `node tests/run-all.mjs` | **12/12 步通过**（328.4 秒）：静态→存储单测 6/6→构建→第一阶段 11/11 + 对照 11/11→音乐 7/7→A/B 性能→烟测 6/6→本地 API **16/16**→本地 E2E 10/10→未完成对局 API 8/8→未完成对局 E2E 8/8 | `tests/cloudflare/*.json`、终端输出 |
| 3.9.1 反滥用加固专项（本地 API 第 16 项） | **通过**：单 IP 连续 110 次被限流注册请求 → 不写事件、不触发自动关闭；单一 IP 100 次失败不关闭，补足 5 个不同 IP 后正常触发自动关闭；满额 200 条批量同步写入 / 幂等 / 最佳成绩正确；同一分钟第 401 条、当天第 1001 条（含合并）返回 429 | `tests/cloudflare/run-tests.mjs`、`api-report.json` |
| 3.9.1 Worker 线上部署 | `neon-minesweeper-api` 已部署新 Version ID `e418d954-ae46-4dbc-8111-d57cac2e85c0`（含 `SCORE_RECORDS_PER_MIN=400`、`SCORE_RECORDS_PER_DAY=1000`、`AUTO_CLOSE_MIN_IPS=5`）；未执行 D1 迁移、未改动密钥与用户数据；线上 `/api/health`（本机代理）200：`ok=true`、`storage=d1`、`environment=production`、`registrationEnabled=true`、`turnstileConfigured=true`、`wechatConfigured=false`、`demoLogin=false`；`/api/state` 200、`/api/scores` 与 `/api/unfinished` 未登录 401 | 线上 curl（Wrangler 输出 + `/api/health`） |
| 3.9.1 前端与国内直连版（无改动） | `dist/index.html` 仍为 585,289 字节、SHA-256 `b171cb11…`（与 3.9.0 部署一致），自定义域 / 备用域 200 且哈希一致，Pages 保持 `547330cb` 不重新发布；`dist-cn/index.html` 仍为 585,540 字节、SHA-256 `b1c59e85…`，国内直连地址 200（约 0.51 秒），无需更新 | 本地构建哈希 + 线上 curl |
| 3.9.1 部署前 D1 备份 | `backups/neon-minesweeper-remote-20261226T112058Z.sql`（40,691 字节，13 表 / 184 条 INSERT，SHA-256 `93f599607f0257d535e632810c26ca5339d238553f682392dc7052e8710e9ad4`） | `backups/`（已 gitignore） |
| 3.9.0 静态检查 `npm run check` | **通过**（60 个 JS/MJS 文件 + 配置 / 迁移 / 前端标记） | 含云端段同步、0002 迁移、AudioFX / 技能 / afterglow 同步检查 |
| 3.9.0 完整回归 `node tests/run-all.mjs` | **12/12 步通过**（210.5 秒）：静态→存储单测 6/6→构建→第一阶段 11/11 + 对照 11/11→音乐 7/7→A/B 性能→烟测 6/6→本地 API 15/15→本地 E2E 10/10→未完成对局 API 8/8→未完成对局 E2E 8/8 | `tests/cloudflare/*.json`、终端输出 |
| 3.9.0 国际版手动「上传对局」专项 | 已登录且进行中显示「☁️ 上传对局」；未开局 / 已结算提示且不上传；手动上传并覆盖同一云端单槽；上传后关闭不重复提示；局面变化后恢复提示；离线写本机待补传草稿并提示；游客、国内直连版不显示 | `tests/cloudflare/run-unfinished-e2e.mjs`、`tests/cloudflare/run-e2e.mjs`、`tests/cn-direct/run-cn-direct-smoke.mjs` |
| 3.9.0 国内直连版本地存档回归 | `npm run build:cn`（`dist-cn/index.html` 585,540 字节，SHA-256 `b1c59e85…`）与 `npm run test:cn` 通过（`CN_DIRECT_SMOKE_PASS`）；本地多存档全流程与上传按钮隐藏断言通过 | 终端输出；`docs/cn-direct/国内直连版说明.md` |
| 3.9.0 Cloudflare Pages 发布 | 已手动发布 Production（部署 `547330cb.neon-minesweeper.pages.dev`）；`https://neon.luangaoxiang.ccwu.cc/` 与 `https://neon-minesweeper.pages.dev/` 均 200（585,289 字节，SHA-256 `b171cb1128ba099d7dd0c6c5c30de6626a4766a765a439c51fc6ddf7874c68b8`，与本地 `dist/index.html` 一致）；本机代理 Headless Edge 实测 `cloud.ready=true`、账号入口可见、游客状态下上传对局按钮隐藏、本地存档入口隐藏、应用零错误 | 线上 curl + 本机代理 Headless Edge |
| 3.9.0 Worker / D1 | 无代码 / 接口 / 数据库变更，Worker 保持 `ca52dd2a-7e43-48e9-b372-2d7d45b964ef`；`/api/health` 200 且 `storage=d1`；未执行 D1 迁移或数据写入 | 线上 curl |
| 3.9.0 国内直连版线上更新 | 已更新花生壳资源 `1798117169599095956`；`https://gicp.fun/s/uz0iu2` 跳转后 200（585,540 字节，直连 0.551 秒），SHA-256 `b1c59e85d28fbf693ca8f5b58d3d75998086f0952f2bc094429fd78af0135db7` 与本地 `dist-cn/index.html` 完全一致；无代理 Edge 实测加载约 1083ms、无跨站请求、零控制台错误、`cloud.disabled=true`、上传对局按钮隐藏、本地存档入口可见 | 线上 curl + 无代理 Headless Edge |
| 3.8.0 静态检查 `npm run check` | **通过**（60 个 JS/MJS 文件 + 配置 / 迁移 / 前端标记） | 含 `0002_unfinished_games.sql`、云端段与 AudioFX / 技能 / afterglow 同步检查 |
| 3.8.0 完整回归 `node tests/run-all.mjs` | **12/12 步通过**（225.2 秒）：静态→存储单测 6/6→构建→第一阶段 11/11 + 对照 11/11→音乐 7/7→A/B 性能→烟测 6/6→本地 API 15/15→本地 E2E 10/10→未完成对局 API 8/8→未完成对局 E2E 7/7 | `tests/cloudflare/*.json`、`docs/phase3/01-未完成对局云端暂存与恢复.md` |
| 3.8.0 国内直连版本地存档 | `npm run build:cn`（`dist-cn/index.html` 580,482 字节）与 `npm run test:cn` 通过（`CN_DIRECT_SMOKE_PASS`）；覆盖连续保存 5 条独立存档、刷新自动列出 6 条、恢复普通模式入门 M 42 秒、切换时自动保留当前对局、恢复技能模式困难 XL、双语、390×844 移动端、删除与清空；仅 3 次页面请求，无 `/api` 与外部请求 | 终端输出；`docs/cn-direct/国内直连版说明.md` |
| 完整版边界断言 | 云端 E2E 断言 `#localSavesBtn` 在 Cloudflare 版保持隐藏且不写入 `neon-minesweeper-local-saves-v1` | `tests/cloudflare/run-e2e.mjs`、`e2e-report.json` |
| 3.8.0 远程 D1 迁移与备份 | 迁移前备份 `backups/neon-minesweeper-remote-20261226T085138Z.sql`（36,785 字节，12 表 / 167 INSERT，SHA-256 `a4d2ddcd…`）；已应用 `0002_unfinished_games.sql`，新增 `unfinished_games` 表与 `idx_unfinished_games_updated_at` 索引；迁移前后 `users=3`、`scores=19`、`bests=4` 一致；上线后再备份 `20261226T085659Z.sql`（38,042 字节，13 表 / 172 INSERT，SHA-256 `40a025e6…`） | `backups/`（已 gitignore）+ 远程 D1 查询 |
| 3.8.0 Worker 线上部署 | `neon-minesweeper-api` 已部署，Version ID `ca52dd2a-7e43-48e9-b372-2d7d45b964ef`；`/api/health` 返回 `storage=d1`、`wechatConfigured=false`、`demoLogin=false`；`/api/state` 返回 `unfinished:null`；`POST /api/unfinished` 缺 CSRF / 非法 Origin 返回 403、带 CSRF 与同源 Origin 的未登录请求返回 401；`/api/admin/metrics` 鉴权通过 | 线上 curl + 管理员指标 |
| 3.8.0 Cloudflare Pages 发布 | 已手动发布 Production（部署 `af653288.neon-minesweeper.pages.dev`）；`https://neon.luangaoxiang.ccwu.cc/` 与 `https://neon-minesweeper.pages.dev/` 均 200（580,231 字节）；新版云端界面就绪、账号入口可见、本地存档入口隐藏；应用代码零错误（本机代理下 Cloudflare 自动注入的 Web Analytics beacon 有已知 `ERR_SSL_PROTOCOL_ERROR` 外部诊断） | 线上 curl + Headless Edge 实测 |
| 3.8.0 国内直连版线上更新 | 已更新花生壳资源 `1798117169599095956`；`https://gicp.fun/s/uz0iu2` 跳转后 200（580,482 字节，直连 0.608 秒），SHA-256 `6b2541fce04f0a15cfcfc1f3e41a7cc13a534562b3699fc2a46f75b10bde3f8d` 与本地 `dist-cn/index.html` 完全一致；无代理 Edge 实测 903ms 加载、无任何跨站请求、零控制台错误；保存本地存档 → 刷新自动弹出列表 → 点击「继续此局」恢复技能模式困难 XL（28×28 / 137 雷，棋盘逐格一致、65 秒计时与标记模式恢复）通过 | 线上 curl + 无代理 Headless Edge 实测 |
| 3.7.0 未完成对局专项测试（已随 3.8.0 上线） | 紧凑存储单测 6/6 PASS（极端 XXL 真实上限 45,421→22,715 字符，-50.0%）；API 专项 8/8 PASS；浏览器 E2E 7/7 PASS | `tests/cloudflare/unfinished-*-report.json` |
| 真实 Turnstile 注册 + 登录（3.6.1 时期线上验收） | 真实 Edge 手动完成：Turnstile 通过、注册成功并同步战绩；远程 D1 已有真实账号 | 真实 Edge 操作 + 远程 D1 查询 + 备份 |
| 公网自动化验收（3.6.1 时期） | **9/9 PASS**（HTTPS、安全边界、游客合并、Cookie、退出失效、登录失败、新增战绩、跨浏览器、管理员指标）；3.8.0 未重新注册真实账号复跑该套件，本次以本地全量回归 + 线上健康 / 鉴权 / 管理员指标 / 浏览器加载验证为准 | `tests/cloudflare/remote-report.json`（历史公网记录） |
| 既有本地 API/安全、E2E、游戏烟测 | API 15/15、E2E 10/10、游戏烟测 6/6（本次完整回归再次通过） | `tests/cloudflare/api-report.json`、`e2e-report.json`、`game-smoke-report.json` |
| 3.4.0 工程化与回归 | 第一阶段 11/11 + 对照 11/11；第二阶段黄金基线 6/6（94 步）；音乐与音效设置专项 7/7；A/B 性能 PASS | `tests/phase1/evidence/`、`tests/phase2/evidence/` |
| 3.5.0 国内直连静态版 | `npm run test:cn` PASS；线上单文件 SHA-256 与构建产物一致；国内直连 curl 约 0.43–0.47 秒；浏览器加载约 0.64 秒，无 `/api` 与外部请求 | `docs/cn-direct/国内直连版说明.md` |
| 3.5.2 雷区爆破门槛上限 70 | 专项回归 12/12 PASS；第二阶段黄金对照 6/6（94 步）`allPassed=true` | `tests/phase2/evidence/boom-threshold-cap-70.json`、`boom-cap-70-compare.json` |
| 3.6.0 天眼窥视与起死回生 XL | 天眼专项 19/19 PASS；起死回生 XL 专项 8/8 PASS；黄金对照 6/6（94 步）`allPassed=true` | `tests/phase2/evidence/skyeye-skill.json`、`revive-xl.json`、`skyeye-golden-compare.json` |
| 3.6.1 界面演出与性能优化 | 界面演出自动验收 10/10 PASS；黄金回归 6/6 PASS；第一阶段 11/11 + 对照 11/11；天眼窥视 19/19；起死回生 XL 8/8 | `docs/phase2/11-界面演出模块与性能优化.md` |
| D1 备份 | 3.8.0 上线迁移前备份（36,785 字节，12 表 / 167 INSERT）与上线后备份（38,042 字节，13 表 / 172 INSERT）均 SHA-256 校验通过；本地备份 + 恢复演练通过 | `docs/数据库备份与恢复教程.md`、`backups/` |
| 费用 | 仅使用 Cloudflare 免费资源（Pages / Workers / D1 / Turnstile）与国内免费静态托管，未购买域名 / 服务器 / 付费套餐 | 见 `docs/部署验收报告.md`、`生产部署清单.md` |

**必须说明的测试限制**：
1. Playwright 自动化下真实 Turnstile 复选框点击不触发挑战请求（Cloudflare 反自动化），因此公网注册由**真实 Edge 界面手动完成**，随后 `run-remote-tests.mjs` 复用已注册账号验证登录、游客合并、跨浏览器恢复与 D1 持久化；没有为通过 Turnstile 添加任何反检测 / 绕过参数。
2. 生产 Workers WebCrypto 对 PBKDF2 的硬上限是 **100000 次迭代**，高于此值会抛 `NotSupportedError`；因此 `PBKDF2_ITERATIONS = 100000`。
3. 公网验收使用一次性测试账号；密码与 `.cloudflare-turnstile.json`、`.dev.vars`、`.cloudflare-remote-test.json` 均在本地忽略文件中，不写入仓库或公开文档。
4. **3.11.0 已部署上线（载入动画）**：快进合并 `feature/loading-intro`（`b12baf5`）到 `main`，前端新增「六技能集结 · 矩阵启动」载入动画并重新发布 Cloudflare Pages，同步更新国内直连版；Worker / API / 数据库结构与用户数据均未改动，未执行 D1 迁移。发布期间只读备份远程 D1 留档；本地完整回归 **13/13 步**、载入动画专项 **9/9**、`npm run test:cn` 均通过；线上双端哈希与无头 Edge 实测载入动画约 5.38 秒完成并完全清理。未重跑需要真实 Turnstile 人工注册的 `run-remote-tests.mjs`，也未重新做真机（手机 / iPad）视觉回归。
5. **3.10.0 已部署上线（历史记录，技能切入与国内直连版变更）**：合并 `feature/skill-cutin-bones`（`91fd1da`、`5b8480f`、`78709f4`、`87d4d53`）到 `main` 后，先备份远程 D1，再手动发布 Cloudflare Pages 并更新国内直连资源；Worker / API / 数据库结构与用户数据均未改动，未执行 D1 迁移。六个技能的特效通过本地实机验收（触发 / 扣减 / 清理 / 重播 6/6）、黄金基线 6/6、起死回生 XL 8/8、居中无背景 6 视口与 1440 六角色验收及线上页面实测；未重跑需要真实 Turnstile 人工注册的 `run-remote-tests.mjs` 全套公网脚本，也未重新做真机（手机 / iPad）视觉回归。本机代理网络下 Cloudflare 自动注入的 Web Analytics beacon 仍有已知 `ERR_SSL_PROTOCOL_ERROR` 外部诊断，不计入应用错误。
6. 3.2.0 旧 Node.js + 本地 SQLite + 微信登录文档（`API.md`、`DEVELOPMENT.md`、`server.js`、`scripts/selfcheck.js`）仅作历史归档；当前架构已重写于 `ARCHITECTURE.md`，当前版本发布文档（`README.md`、`CHANGELOG.md`、`生产部署清单.md`、`验收报告.md`、`修复记录.md`、`neon-minesweeper-优化报告.md`、`docs/部署验收报告.md`、`docs/cn-direct/国内直连版说明.md` 等）均为 3.11.0，其余专项验收记录保留对应历史版本基线。

## 二、功能清单

**玩法与表现（未删减）**
- 普通模式无猜可解棋盘（最多 600 次随机重掷 + 实心雷块兜底）与技能模式（仅困难 / 地狱）。
- 五档难度 × 五种尺寸（25 组权威配置，最大极端 XXL 100×50 = 5000 格）。
- 六类技能：雷区爆破 I/II/III、天眼窥视、横扫千军 I/II、无伤猜测、不死之身、起死回生（极限 XL / 极端 XXL 专属被动）。
- Canvas 粒子 / 冲击波 / 光束 / 浮字、天眼窥视 WAAPI 雷位闪烁与扫描框、ImmortalAura 光环、CSS 关键帧、WebAudio 合成音效、原创全程 BGM《霓虹脉冲》与顶栏「音效设置」三路声音控制器；中英即时切换（中文 / English，`localStorage` 持久化）。
- 桌面、iPad、390px 手机响应式；长按插旗、双指缩放平移、标记模式。

**账号与云端（Cloudflare 架构）**
- 独立用户名（3–24 位 `A-Za-z0-9_`，NFKC 规范化 + 小写唯一）+ 密码（8–128 位、≤256 字节、禁止控制字符）。
- 注册必须通过服务端 Turnstile 校验（siteverify、hostname / action 校验、一次性令牌防重放）。
- 登录成功后新建随机 256-bit 会话；Cookie `neon_sid` 为 `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`；登录 / 注册时销毁旧会话防固定；退出登录服务端删除会话。
- 每局结束自动上传；断网 / 失败进入本机待上传队列，网络恢复后自动补传；游客账号合并幂等、不覆盖云端已有成绩；客户端自报 `bests` 一律忽略，最佳成绩由服务端按合法胜利记录计算。
- 跨设备 / 跨浏览器登录同一账号恢复历史记录与最佳成绩；分级限流、登录失败冷却（IP + 账号双桶 30s/120s/600s/3600s）、防用户名枚举、异常监控、管理员手动 / 自动关闭注册。
- **3.7.0 未完成对局**：每 10 秒自动保存、切后台立即保存、关闭时保存 / 不保存选择、`pagehide` 兜底、下次登录恢复、「重新开始」/ 新开局 / 结算清空单槽、本地待补传草稿；每账号单槽，旧版完整 JSON 兼容；落库为 `f: 2` 紧凑格式。
- **3.9.0 国际版手动上传**：已登录且对局进行中，点击工具栏「☁️ 上传对局」立即把当前未完成对局上传到云端单槽（覆盖自动存档，不打断计时与操作）；成功后提示并视为已保存，局面变化后关闭会恢复保存提醒；未开局 / 已结算 / 结算演出中提示且不上传；离线写本机待补传草稿并提示，下次联网登录补传；游客与国内直连版隐藏该按钮。
- **3.9.1 反滥用加固**：注册被 IP 限流拦下（429）或注册关闭期间（503）的请求不写 `registration_events`、不参与自动关闭判定；失败 / 尝试类异常自动关闭还要求至少 5 个不同 IP（`AUTO_CLOSE_MIN_IPS`，成功 ≥30 阈值不变）；成绩同步按条数额度（每账号每分钟 400 条、每天 1000 条，合并共用每日额度），超限 429 + `Retry-After`，本机待补传队列保留、额度恢复后自动补传；批量写入改为打包提交（每批 40 条）与批量刷新 bests。
- 微信登录：旧 3.2.0 代码 / 文档仅作历史参考，本版本不配置、不启用、不显示入口。

**国内直连版本地存档（3.8.0，仅国内直连版）**
- 工具栏「💾 本地存档 (N)」按钮与本地存档面板；进行中的对局点击「保存当前对局」保存完整快照（棋盘、难度 / 尺寸 / 模式、已用时间、统计、缩放、标记模式与六个技能状态）。
- 每次保存生成独立存档且**不设数量上限**（存放于 `localStorage['neon-minesweeper-local-saves-v1']`，仅受浏览器本地存储容量限制；容量不足时提示失败并保留已有存档）。
- 下次打开页面且存在有效本地存档时自动列出全部存档（难度 / 尺寸 / 模式 / 雷数 / 已翻开安全格 / 用时 / 保存时间），点击「继续此局」恢复并继续计时、结算与技能逻辑；关闭面板后可通过按钮重新打开。
- 读取另一份存档前，若当前对局未结束且与已有存档内容不同，先自动保存一份避免进度丢失；支持单条删除与 3.5 秒内二次确认的「清空全部」；读取不会删除原存档。
- Cloudflare 完整版不显示该入口、不读写本地存档键；国内直连版画面、玩法、音效、双语与既有本地战绩保持不变。

## 三、工程结构（3.11.0）

| 路径 | 说明 |
|---|---|
| `index.html` | 完整游戏前端（单文件；AudioFX、技能注册中心、界面演出与云端段分别由 `frontend/` 源同步生成；含未完成对局序列化 / 恢复段、保存与恢复弹窗、国际版「☁️ 上传对局」按钮、本地存档面板、顶栏“音效设置”声音控制器浮层） |
| `frontend/` | `audiofx.js`（AudioFX 模块源与原创 BGM）、`afterglow.js`（界面演出模块）、`skills/`（技能注册中心：`contracts.js`、`bootstrap.js` 与 `boom/sweep/guess/immortal/revive/skyeye` 六个技能模块，含 `exportState / importState`；`skill-cutin.js` 六角色骨骼 LBS 切入渲染、`layoutActive()` 居中可见棋盘与无背景光影、`skill-cutin-assets.js` 六角色 rig / 纹理 / 权重资源；`bootstrap.js` 创建 `SkillCutin` 并通过 `SkillContext.cutin.play(id)` 只在技能真实成功路径触发）、账号弹窗 HTML/CSS 与 `cloud-section.js`（账号同步、未完成对局自动保存 / 恢复 / 手动上传 / 单槽清空、`Cloud.disabled` 国内直连分支与本地多存档） |
| `worker/` | Workers 后端：`index.js`（路由 / 业务，含 `/api/unfinished` 与按条数配额校验）、`auth.js`（PBKDF2 / 会话 / 快照读取）、`guards.js`（限流（支持 delta 累计）/ 冷却 / 异常（注册自动关闭多 IP 门槛））、`turnstile.js`、`validate.js`（战绩与未完成对局白名单校验）、`unfinished-store.js`（紧凑落库编解码与旧格式兼容）、`scores.js`（打包批量写入与批量 bests 刷新）、`util.js`、`config.js` |
| `migrations/0001_init.sql` | D1 初始化迁移（12 张表 + 索引 + 默认设置） |
| `migrations/0002_unfinished_games.sql` | 未完成对局单槽表 `unfinished_games` 与 `updated_at` 索引（不修改既有表 / 用户数据；**远程 D1 已应用**） |
| `wrangler.jsonc` | Worker + D1 绑定 + 路由 + 非敏感 vars |
| `.dev.vars.example` | 本地开发环境变量示例（不含真实密钥） |
| `scripts/build-site.mjs` | 装配 AudioFX / 技能 / 界面演出生成 `dist/index.html` 与 `dist/_headers`；`--no-cloud` 生成国内直连单文件 `dist-cn/index.html` |
| `scripts/audiofx-module.mjs` / `skills-module.mjs` / `afterglow-module.mjs` 与 `sync-*.mjs` | 模块源 → 内联块的装配、同步与校验；读取 `index.html` 统一归一化为 LF 以兼容 Windows CRLF 工作区 |
| `scripts/backup-d1.mjs` / `restore-d1.mjs` | D1 备份（SQL + SHA-256 + 清单）与整库恢复脚本 |
| `scripts/check-syntax.mjs` | `npm run check` 静态语法 / 配置检查 + 模块同步、唯一实例、无全局污染、0002 迁移检查 |
| `tests/cloudflare/` | 本地 API、E2E、公网远程验收、游戏烟测、载入动画专项（`run-intro-tests.mjs`，9 项）、mock Turnstile；`run-unfinished-api.mjs`（8 项）、`run-unfinished-e2e.mjs`（8 项，含国际版手动上传按钮）、`unfinished-store.test.mjs`（6 项）及 JSON 报告 |
| `tests/phase1/` | 第一阶段 AudioFX 迁移对照回归、BGM 与声音控制器专项测试及证据 |
| `tests/phase2/` | 第二阶段技能注册中心黄金基线（6 场景 94 步）、技能迁移对照、剩余雷数回归、雷区爆破门槛上限 70、天眼窥视与起死回生 XL 专项回归及证据 |
| `tests/cn-direct/` | 国内直连静态版浏览器冒烟（无 `/api` / 外部请求、账号入口隐藏、本地战绩、棋盘与声音设置、**本地未完成对局多存档全流程**） |
| `tests/run-all.mjs` | 统一测试入口 `npm test`（13 步）：静态检查 → 紧凑存储单测 → 构建 → 载入动画专项 → phase1 → 对照 → BGM / 音效设置 → AB 性能 → 游戏烟测 → 本地 API → 本地 E2E → 未完成对局 API → 未完成对局 E2E（8 项，自动启停本地 8787 / 8799；`--skip-phase1` 为 9 步云回归） |
| `docs/phase1/` | 第一阶段依赖地图、AudioFX 接口、构建 / 测试流程、对照测试报告、验收交付清单、技能注册中心目标架构 |
| `docs/phase2/` | 第二阶段技能注册中心契约与旧技能适配层、五个技能迁移记录、交付总报告、BGM 与声音控制器、雷区爆破门槛上限 70、天眼窥视与起死回生 XL、界面演出模块与性能优化 |
| `docs/phase3/` | 3.7.0 未完成对局云端暂存与恢复：玩家流程、保存内容、紧凑存储与兼容方案、测试与回滚 |
| `docs/cn-direct/` | 国内直连静态版说明：访问地址、与云端版差异、**本地未完成对局多存档**、构建 / 测试命令与线上验收记录 |
| `docs/` | Cloudflare 部署教程、用户账号系统说明、数据库备份恢复教程、自动化测试报告、安全检查报告、修改记录、部署验收报告（自动化测试报告 / 修改记录 / 部署验收报告含 3.11.0 更新，安全检查报告含 3.11.0 状态说明，其余含 3.9.1 更新说明）、截图 |
| 根目录报告 | `验收报告.md`、`修复记录.md`、`生产部署清单.md`、`neon-minesweeper-优化报告.md`、`ARCHITECTURE.md`、`CHANGELOG.md`、`验收证据/`（均为 3.11.0 当前版本；`ARCHITECTURE.md` 已重写为当前 Cloudflare / 单文件前端架构） |
| `API.md`、`DEVELOPMENT.md`、`server.js`、`scripts/selfcheck.js` | 3.2.0 旧 Node.js 后端、接口与开发规范文档，**保留作历史参考**，不参与当前 Cloudflare / 3.11.0 运行与构建 |

## 四、本地开发与测试

前置：Node.js ≥ 22.5，首次 `npm install`（devDependencies：`wrangler`、`playwright-core`、`undici`）。

```powershell
# 1) 复制本地配置（不要提交 .dev.vars）
Copy-Item .dev.vars.example .dev.vars
# 按需填写 ADMIN_TOKEN / IP_HASH_SALT / TURNSTILE_SECRET，本地测试可用官方测试 sitekey/secret

# 2) 本地 D1 迁移 + 启动 Worker（127.0.0.1:8787）
npx wrangler d1 migrations apply neon-minesweeper-db --local
npm run dev

# 3) 另开终端：mock Turnstile（127.0.0.1:8799，供失败/重放测试）
node tests/cloudflare/mock-turnstile.mjs

# 4) 构建与测试（dist / dist-cn 为生成物，不入库）
npm run sync:audiofx      # 修改 frontend/audiofx.js 后同步 index.html 内联 AudioFX 块
npm run sync:skills       # 修改 frontend/skills/ 后同步 index.html 内联技能注册中心块
node scripts/sync-afterglow.mjs  # 修改 frontend/afterglow.js 后同步界面演出块
npm run check             # 静态检查（63 个 JS 文件 + 配置/迁移/前端标记/模块同步）
npm run build:site
npm run build:cn          # 国内直连单文件版 -> dist-cn/index.html
npm run test:cn           # 国内直连版浏览器冒烟
npm run test:intro        # 载入动画专项 9 项（需先 build:site）
node tests/cloudflare/unfinished-store.test.mjs   # 紧凑存储单测 6 项（无需 Worker）
npm run test:phase1       # 第一阶段对照回归 11 项
npm run test:phase1:compare
npm run test:music        # 背景音乐与“音效设置”专项 7 项
npm run test:phase1:perf  # A/B 交替性能对比
npm test                  # 统一全量入口 13 步（含未完成对局 API 8 项与 E2E 8 项，自动启停 wrangler/mock）
node tests/run-all.mjs --skip-phase1  # 跳过第一阶段，仅云回归与载入动画 9 步
npm run test:cf-local     # 本地 API/安全 16 项（会重置本地 D1）
npm run test:e2e          # 本地浏览器 E2E 10 项
npm run test:game-smoke   # 游戏前端烟测 6 项

# 5) 公网验收（3.11.0 已上线；需要网络可访问生产域名，已有账号可用 env 复用）
$env:NEON_REMOTE_USER='<已注册测试账号>'; $env:NEON_REMOTE_PASS='<本地保存的密码>'
npm run test:cf-remote

# 6) 生产部署（详细前置检查与回滚见 生产部署清单.md）
npm run db:backup          # 先备份远程 D1
npm run db:migrate:remote  # 应用待执行迁移（本次 0002 已应用）
npm run deploy:worker      # 部署 Worker
npm run deploy:pages       # 构建并手动发布 Cloudflare Pages
npm run build:cn           # 生成国内直连单文件 dist-cn/index.html 后更新花生壳资源
```

> 本地 API 测试会清空**本地** D1（`.wrangler/state`），不会影响远程库。远程测试报告、本地报告均写入 `tests/cloudflare/*.json`。Windows 使用 `core.autocrlf=true` 时，模块同步脚本会把 `index.html` 归一化为 LF 再比较，不会误报。

## 五、部署与运维文档索引

### 当前版本（3.11.0）

1. [生产部署清单](生产部署清单.md) — 3.11.0 上线执行结果与验收勾选：`feature/loading-intro` 快进合并 → 远程 D1 只读备份 → 手动发布 Cloudflare Pages `164e54c2` → 更新国内直连资源 → 线上哈希 / 无头 Edge 验收 → 回滚手册（Worker 保持 3.9.1 `e418d954`；Pages 回滚目标 3.10.0 `f217d641`）。
2. [独立验收报告](验收报告.md) — 3.11.0 载入动画验收结论、本地回归 13/13 与线上双端部署实测总览、测试边界（保留 3.10.0 技能切入验收原文）。
3. [修复记录](修复记录.md) — 3.11.0 六技能集结载入动画接入、盾牌裁切 / 起死回生比例 / 手机横屏布局修正与上线记录；保留 3.10.0 / 3.9.1 等历史摘要。
4. [优化与修复报告](neon-minesweeper-优化报告.md) — 3.11.0 载入动画体积增量、真实加载闸门与移动端布局优化 + 3.10.0 切入渲染与无背景光影 / 居中布局、构建体积与验证；保留 3.9.1 批量写入与历史优化脉络。
5. [未完成对局云端暂存与恢复](docs/phase3/01-未完成对局云端暂存与恢复.md) — 玩家流程、保存内容、数据 / 接口兼容方案、紧凑格式、测试与回滚（3.7.0 起上线，3.9.0 增手动上传按钮；3.10.0 / 3.11.0 未改动）。
6. [验收证据摘要](验收证据/回归摘要.txt) — 3.11.0 载入动画回归、部署与线上验收证据文字版（含历史版本）。
7. [CHANGELOG](CHANGELOG.md) — 全版本对外变更记录（最新 `[3.11.0] - 2026-12-27`）。

### 运维与安全基线文档（含 3.9.1 更新说明；自动化测试 / 修改记录 / 部署验收含 3.11.0）

8. [Cloudflare 部署教程](docs/Cloudflare部署教程.md) — D1 / Worker / Pages / Turnstile / 自定义域 / DNS、密钥管理、免费额度、更新回滚与排错。
9. [用户账号系统说明](docs/用户账号系统说明.md) — 注册 / 登录 / 退出、会话、Cookie、Turnstile、限流冷却（含 3.9.1 成绩按条数配额与注册自动关闭多 IP 门槛）、防枚举、自动 / 管理员关闭注册。
10. [数据库备份与恢复教程](docs/数据库备份与恢复教程.md) — 远程 / 本地备份、校验、整库恢复步骤与本地恢复演练结果。
11. [自动化测试报告](docs/自动化测试报告.md) — 3.11.0 更新（13/13 步全量回归 + 载入动画专项 9/9 + 双端线上实测）+ 3.10.0 / 3.9.1 / 3.9.0 / 3.8.0 / 3.7.0 / 3.3.0 基线逐项结果、测试边界与未覆盖项。
12. [安全检查报告](docs/安全检查报告.md) — 3.11.0 无安全变更说明 + 3.9.1 反滥用加固安全更新（注册自动关闭多来源门槛、成绩条数额度、批量写入）+ 3.9.0 手动上传安全边界 + 3.7.0 新接口 / 单槽隔离 / 紧凑存储安全 + 3.3.0 基线防护与残余风险。
13. [修改记录](docs/修改记录.md) — 3.11.0 六技能集结载入动画与测试适配及上线更新 + 3.10.0 六技能切入 / 去底板居中 / 起死回生 4.5 秒 + 3.9.1 安全加固 + 3.9.0 国际版手动上传 + 3.8.0 国内本地存档 + 3.7.0 更新 + 3.2.0 → 3.3.0 Cloudflare 迁移逐项记录。
14. [部署验收报告](docs/部署验收报告.md) — 3.11.0 Cloudflare Pages 发布与国内直连更新实测 + 3.10.0 前端 Pages 发布与国内直连更新实测 + 3.9.1 Worker 部署实测记录 + 3.9.0 / 3.8.0 部署 + 3.3.0 资源 ID、公网状态、真实注册 / 持久化验收与费用。
15. [架构说明](ARCHITECTURE.md) — 3.11.0 当前架构（单文件前端 + `frontend/` 内联模块 + Cloudflare Worker / D1 + 国内直连版 + 载入动画与构建部署管线）；旧 3.2.0 资料：[API.md](API.md) · [DEVELOPMENT.md](DEVELOPMENT.md)（历史归档）。

### 第一阶段工程化（已合并 main）

16. [第一阶段验收交付清单](docs/phase1/05-验收交付清单.md) — 7 项交付总览、修改文件清单、未解决问题与回滚方法
17. [依赖地图与 AudioFX 评估](docs/phase1/01-依赖地图与AudioFX评估.md) · [AudioFX 模块接口说明](docs/phase1/02-AudioFX模块接口说明.md) · [统一构建与测试流程](docs/phase1/03-构建与测试流程.md) · [迁移前后对照测试报告](docs/phase1/04-迁移前后对照测试报告.md)
18. [下一阶段目标架构 · 技能注册中心](docs/phase1/06-下一阶段目标架构-技能注册中心.md)

### 第二阶段工程化（已合并 main）

19. [第二阶段交付总报告](docs/phase2/07-第二阶段交付总报告.md) — 技能注册中心、五个技能逐个迁移、黄金对照与剩余雷数修复
20. [技能注册中心接口契约与旧技能适配层](docs/phase2/01-技能注册中心接口契约与旧技能适配层.md) · 迁移记录：[起死回生](docs/phase2/02-迁移-起死回生.md) · [不死之身](docs/phase2/03-迁移-不死之身.md) · [横扫千军](docs/phase2/04-迁移-横扫千军.md) · [雷区爆破](docs/phase2/05-迁移-雷区爆破.md) · [无伤猜测](docs/phase2/06-迁移-无伤猜测.md)
21. [背景音乐与声音控制器说明](docs/phase2/08-背景音乐与声音控制器说明.md) — 原创《霓虹脉冲》BGM、全局 / 音效 / 音乐三路音量与顶栏“音效设置”浮层

### 国内直连静态版与技能更新（已合并 main）

22. [国内直连版说明](docs/cn-direct/国内直连版说明.md) — 免 VPN / 免备案的国内节点单文件版：<https://gicp.fun/s/uz0iu2>，禁用云端账号与同步，保留完整玩法、本地战绩与**本地未完成对局多存档（3.8.0，无数量上限）**；3.11.0 已同步「六技能集结 · 矩阵启动」载入动画（3.10.0 已同步六技能骨骼切入与起死回生 4.5 秒）
23. [雷区爆破门槛上限 70](docs/phase2/09-雷区爆破门槛上限70.md) — 门槛达到 70 后继续发动或升级都不再增加；含中英文文案同步、专项回归 12/12 与黄金对照 6/6
24. [天眼窥视与起死回生 XL 扩展](docs/phase2/10-天眼窥视与起死回生XL扩展.md) — 天眼窥视（雷区爆破 III 3 次激活、任意 3×3、雷位闪烁 3 秒恢复）、起死回生扩展到困难 / 地狱 + 极限 XL（保留 XXL）
25. [界面演出模块与性能优化](docs/phase2/11-界面演出模块与性能优化.md) — 独立界面演出模块接口、WAAPI 阶段、减少动态效果、本地状态记录、测试结果与回滚方式
26. **3.10.0 技能角色骨骼切入特效（已合并 main）** — 见 `CHANGELOG.md` `[3.10.0]`、`docs/部署验收报告.md` 与 `frontend/skills/skill-cutin.js` / `skill-cutin-assets.js`：六角色骨骼级 LBS 动画、无背景光影居中、起死回生 4.5 秒与慢速字幕闪动
27. **3.11.0 六技能集结载入动画（已合并 main 并上线）** — 见 `CHANGELOG.md` `[3.11.0]`、`docs/部署验收报告.md` 第 0 节、`tests/cloudflare/run-intro-tests.mjs` 与 `index.html` 中 `.ni-*` / `createNeonIntro()`：至少 5 秒进度条载入、真实加载阻塞封顶 +3 秒、点击 / Esc 跳过、桌面与手机角色顺序、横竖屏适配与中英文

## 六、已知限制与注意事项

- **线上版本（3.11.0）**：Cloudflare 完整版（Pages 最新部署 `164e54c2.neon-minesweeper.pages.dev`，前端 1,764,704 字节 SHA-256 `23e595be…`；Worker 保持 3.9.1 Version ID `e418d954-ae46-4dbc-8111-d57cac2e85c0`；远程 D1 未迁移、未写入）与国内直连版（1,764,955 字节，SHA-256 `054804a0…`）均已上线；如后续更新需按 `生产部署清单.md` 执行并保留回滚版本。
- **载入动画（3.11.0）**：网页正常打开时默认播放约 5.4 秒；点击任意处或按 Esc 可立即跳过；`?intro=0` / `?intro=off` 仅供自动化 / 性能测试绕过，不影响正常玩家。若真实加载阻塞，进度冻结累计最多 3 秒后强制放行；`9200ms` watchdog 兜底；减少动态效果模式下关闭粒子 / 扫描动画但保留进度与角色呈现。
- **反滥用限额（3.9.1）**：成绩同步每账号每分钟最多写入 400 条、每天最多 1000 条（游客合并共用每日额度），超出返回 429，成绩保留在本机待补传，不丢失；注册异常自动关闭的失败 / 尝试类门槛要求至少 5 个不同 IP；这些限额均可通过 `wrangler.jsonc` 的非敏感 vars 调整。
- **未完成对局适用范围**：云端未完成对局续玩仅 Cloudflare 完整版的已登录用户可用（每账号单槽，页面关闭前最多可能丢失约 10 秒进度；重新开始、新开局与结算会清空云端槽位）；进行中可点击「☁️ 上传对局」手动上传当前进度（覆盖同一槽位、不打断计时，成功后关闭不再重复提示，局面变化后恢复提示，离线写本机待补传草稿）；国内直连版与游客不参与云端暂存，国内直连版使用**本地多存档（不设应用层数量上限，可手动删除 / 清空）**，存档只存在当前浏览器。
- **存档体积与限制**：上传请求体与落库字符串上限 48KB；紧凑格式下真实极端对局最大约 22.2KB（含表列与索引约 22.9KB），服务端白名单理论极端约 39.1KB（含开销约 40.2KB）；异常非规范键会回退旧格式。
- **不计费、不升级**：全部资源使用 Cloudflare 免费计划与国内免费静态托管；免费额度（Workers 请求数 / 日、D1 读写行数 / 日与存储、Pages 构建 / 带宽）如接近上限需在 Cloudflare Dashboard 观察，未启用任何付费功能。
- **不提供密码找回 / 邮箱验证**：本版本只有独立用户名 + 密码；忘记密码只能由管理员后续通过运维方式处理。
- **防作弊为现实边界**：服务端严格校验棋盘配置、字段白名单、时间范围、幂等、归属、单槽与最佳成绩重算，但仍无法证明客户端上报的“真实人类操作过程”；不计入绝对防作弊承诺。
- **国内直连版限制**：<https://gicp.fun/s/uz0iu2> 为纯静态单机版，不包含云端账号、跨设备同步、未完成对局云端续玩与排行榜；战绩与本地未完成对局多存档保存在当前浏览器本地，清除站点数据会一并清除。国内 Cloudflare 完整版地址在无代理直连时仍会被 TLS 重置，需代理访问或等待后续备案方案。花生壳 Drop 免费托管条款与链接有效期以平台实时规则为准。
- **界面演出确认状态**：仅保存在当前浏览器 / 设备本地（按游客或已登录账号身份区分），不随云端账号同步；清除站点数据后会重新可触发。
- **Cloudflare 自动注入 Web Analytics**：自定义域经 Cloudflare 代理后 HTML 末尾会被自动注入 `static.cloudflareinsights.com/beacon.min.js`；已加入 CSP 白名单。在本机代理网络下该第三方 beacon 可能 TLS 失败（`ERR_SSL_PROTOCOL_ERROR`），远程测试仅记录为外部诊断，不计入应用错误。
- **本地代理 / DNS 环境**：本机 WLAN DNS 可能对 `neon` 子域有旧负缓存；公网解析 A 记录为 Cloudflare 代理 IP。Wrangler 命令若 `fetch failed`，可设置 `HTTPS_PROXY/HTTP_PROXY` 后重试（不要写进代码或文档明文）。
- **密钥文件**：`.dev.vars`、`.cloudflare-turnstile.json`、`.cloudflare-remote-test.json`、`backups/` 均已在 `.gitignore` 中；`TURNSTILE_SECRET`、`ADMIN_TOKEN`、`IP_HASH_SALT` 仅通过 `wrangler secret put` 写入云端，不在 `wrangler.jsonc` 中出现。
- **测试账号**：真实 Edge 手动注册的验收账号是临时账号，密码仅保存在本机 / 测试记录中；正式使用前可在 D1 中删除或保留作为验收证据，不写入公开 README / 仓库。