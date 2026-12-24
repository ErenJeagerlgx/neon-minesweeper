# 霓虹雷区 NEON MINESWEEPER · Cloudflare 3.6.1

## 游戏简介

《霓虹雷区 NEON MINESWEEPER》是一款把经典扫雷规则、霓虹科幻视觉、连击技能与原创声效结合起来的多端网页游戏。游戏既保留“数字推理、标记地雷、清空安全格”的纯粹操作，也用无猜校验保证普通模式每一局都能靠逻辑通关；在技能模式中，安全点击会转化为可积累、可升级、可组合的战术技能，让高密度与大棋盘拥有更多破局方式。公网完整版采用 **Cloudflare Pages（前端）+ Workers（API）+ D1（云端数据库）+ Turnstile（人机验证）** 免费架构，并额外提供免 VPN / 免备案的**国内直连静态版**。

### 核心玩法与关卡规模

- **经典扫雷 + 首击安全**：左键 / 点按揭开格子，右键 / 长按插旗；第一次点击的 3×3 范围绝对安全，空白格自动连锁展开，揭开全部安全格即获胜。
- **5 档难度 × 5 档棋盘**：入门 / 初级 / 中级 / 困难 / 地狱，搭配紧凑 S、标准 M、宏大 L、极限 XL、极端 XXL；最大 **100×50（5000 格）**，雷数按难度密度换算，切换配置立即开始新对局。
- **普通模式 · 无猜可解**：每次首击后校验整盘逻辑可解性，最多 600 次随机重掷并用实心雷块兜底，避免“只剩两格、只能 2 选 1”的无解死局。
- **技能模式**：仅困难 / 地狱可选，在随机雷区中引入爆破、扫描、横扫、预判、保命与复活等主动 / 被动技能。

### 六类特色技能

- **雷区爆破 I / II / III**：连续安全点击充能，任选未清理格炸开 3×3 / 5×5 / 7×7 区域，地雷显形不判负；每使用 3 次可自愿升级，充能门槛按 +5 / +7 / +9 递增，**最高 70 次封顶**，达到 70 后继续使用或升级都不再增加。
- **天眼窥视**：每使用 3 次雷区爆破III 激活 1 次；发动后任选棋盘任意一格作为 3×3 中心（越界裁切），区域内的雷会闪烁提示位置，**3 秒后恢复原样**。扫描只显示位置，不揭开格子、不改变旗帜、不触发踩雷或结算；若区域内无雷则提示“未发现地雷”。使用后清零，下一次需再使用 3 次雷区爆破III。
- **横扫千军 I / II**：升级雷区爆破 II 解锁整行横扫；升级 III 进阶为整行 + 整列十字横扫，并显形地雷与数字。
- **无伤猜测**：逻辑无解且只能二选一时自动标出 A / B，累积预判后任选一格；点到安全格正常揭开，点到雷无伤显形并提示位置。
- **不死之身**：连续 20 次安全点击充能；若首击出现闭合矩形开局立即额外获得 1 次；任选一格，安全格无事发生，踩雷原地重生并继续扫雷。
- **起死回生**：技能模式困难 / 地狱 + **极限 XL / 极端 XXL** 专属被动；每正确插旗 50 个雷位静默积蓄 1 次（可叠加、不显示进度与次数），误触地雷时全屏闪红 2 秒并自动复活，雷格保持未揭开。

### 视听、交互与工程创意

- **霓虹科幻视觉**：深空网格、霓虹描边与粒子反馈；Canvas 绘制爆破冲击波、重生光环、浮字与横扫光束，天眼窥视使用 Web Animations 实现雷位闪烁与扫描框，同时适配 `prefers-reduced-motion` 静态提示。
- **原创声音体验**：全程原创背景音乐《霓虹脉冲》与 WebAudio 合成音效；顶栏「音效设置」展开声音控制器，提供**全局音量 / 音效音量 / 音乐音量**三条独立拖动条并持久化。
- **桌面、iPad 与手机多端**：响应式布局与横竖屏适配；支持长按插旗、标记模式、双指捏合缩放、双指/单指拖动平移，以及左侧竖条 / 底部横条浏览超出视口的巨型棋盘。
- **中英双语即时切换**：界面、技能卡、玩法说明、日志与提示均支持中文 / English。
- **双线路访问**：Cloudflare 完整云端版支持独立用户名 / 密码账号与跨设备战绩同步；国内直连静态版免 VPN / 免备案，保留完整玩法、音效与本地战绩。

### 版本沿革

3.3.0 的 Cloudflare 云端架构保持不变；3.4.0 完成 AudioFX 独立模块、技能注册中心与五个技能逐个迁移、原创全程背景音乐《霓虹脉冲》和顶栏「音效设置」声音控制器，并修复一局结算后“剩余雷数”显示为负数的问题；3.5.0 新增国内直连静态版，解决无 VPN 国内直连无法访问的问题；3.5.1 在 GitHub 首页明确区分国内网址与国外网址；3.5.2 将雷区爆破的激活门槛上限设为 70 次；3.6.0 按技能注册中心新增「天眼窥视」技能与 3 秒闪烁扫描特效，将「起死回生」扩展到技能模式困难 / 地狱 + 极限 XL 棋盘（保留极端 XXL），并在仓库首页新增本游戏简介；3.6.1 优化界面演出流程与动画性能，补充减少动态效果适配、本地状态记录与异常清理。

## 在线游玩

| 线路 | 网址 | 说明 |
|---|---|---|
| **国内网址** | <https://gicp.fun/s/uz0iu2> | 国内节点直连，**免 VPN / 免备案**；纯静态单机版，玩法、技能、BGM 与本地战绩完整，不含云端账号同步 |
| **国外网址** | <https://neon.luangaoxiang.ccwu.cc/> | Cloudflare **完整云端版**（全球节点）；支持账号注册 / 登录与云端战绩同步；国内无代理直连可能无法打开 |
| 国外备用域名 | <https://neon-minesweeper.pages.dev> | Cloudflare Pages 默认域名 |

- **Worker API**：同源 `https://neon.luangaoxiang.ccwu.cc/api/*`
- **当前版本**：3.6.1（2026-12-25）

## 一、真实验收状态（先看边界）

| 项目 | 状态 | 证据 |
|---|---|---|
| 自定义域 HTTPS + Pages 静态站点 | 已上线（200，含 HSTS/CSP） | `tests/cloudflare/remote-report.json` 测试 01 |
| Worker `/api/health`、`/api/state` | 已上线，`storage=d1`，`wechatConfigured=false`，`demoLogin=false` | 远程报告测试 02 |
| D1 迁移 | 24 条语句已在远程 D1 执行成功；`users/scores/bests/...` 12 张表 | 远程 D1 / 备份文件 |
| 真实 Turnstile 注册 + 登录 | **真实 Edge 手动完成**：Turnstile 显示“人机验证已通过”，注册成功并进入“登录成功，战绩已同步云端”；远程 D1 已有 1 个真实账号 | 真实 Edge 操作 + 远程 D1 查询 + 远程备份 |
| 远程 D1 数据 | 1 个用户、2 条战绩、1 条最佳成绩（自动化远程验收后） | `tests/cloudflare/remote-report.json` 测试 09 |
| 公网自动化验收 | **9/9 PASS**（HTTPS、安全边界、游客合并、Cookie、退出失效、登录失败、新增战绩、跨浏览器、管理员指标） | `tests/cloudflare/remote-report.json` |
| 本地 API/安全测试 | **15/15 PASS**（本地 wrangler dev + mock Turnstile） | `tests/cloudflare/api-report.json` |
| 本地浏览器 E2E | **10/10 PASS**（Edge headless + mock Turnstile，含离线补传） | `tests/cloudflare/e2e-report.json` |
| 游戏前端烟测 | **6/6 PASS**（25 组棋盘配置、技能面板、5000 格 XXL、特效资产、移动端） | `tests/cloudflare/game-smoke-report.json` |
| 静态语法检查 | 56/56 JS/MJS 通过 + 配置/迁移/前端标记检查 | `npm run check` |
| 3.4.0 工程化与回归 | 第一阶段 11/11 + 对照 11/11；第二阶段黄金基线 6/6（94 步）；音乐与音效设置专项 7/7；A/B 性能 PASS；全量 `npm test` 9/9 | `tests/phase1/evidence/`、`tests/phase2/evidence/` |
| 3.5.0 国内直连静态版 | `npm run test:cn` PASS；线上单文件 SHA-256 与构建产物一致；国内直连 curl 约 0.43–0.47 秒；浏览器加载约 0.64 秒，无 `/api` 与外部请求 | `docs/cn-direct/国内直连版说明.md` |
| 3.5.2 雷区爆破门槛上限 70 | 专项回归 12/12 PASS；第二阶段黄金对照 6/6（94 步）`allPassed=true`；静态检查 50/50 | `tests/phase2/evidence/boom-threshold-cap-70.json`、`boom-cap-70-compare.json` |
| 3.6.0 天眼窥视与起死回生 XL | 天眼专项 19/19 PASS；起死回生 XL 专项 8/8 PASS；黄金对照 6/6（94 步）`allPassed=true`；第一阶段 11/11 + 对照 11/11；游戏烟测 6/6；静态检查 53/53 | `tests/phase2/evidence/skyeye-skill.json`、`revive-xl.json`、`skyeye-golden-compare.json`、`tests/phase1/evidence/skyeye-compare.json`、`tests/cloudflare/game-smoke-report.json` |
| 3.6.1 界面演出与性能优化 | 界面演出自动验收 10/10 PASS；黄金回归 6/6 PASS；第一阶段 11/11 + 对照 11/11；天眼窥视 19/19；起死回生 XL 8/8；静态检查 56/56；Cloudflare 版与国内直连版构建通过 | `docs/phase2/11-界面演出模块与性能优化.md`（验收脚本与证据仅本地留存，未入库） |
| D1 备份 | 远程备份成功（12 表 / 55 条 INSERT，SHA-256 校验）；本地备份+恢复演练通过 | `docs/数据库备份与恢复教程.md` |
| 费用 | 仅使用 Cloudflare 免费资源（Pages / Workers / D1 / Turnstile），未购买域名/服务器/付费套餐 | 见部署验收报告 |

**必须说明的测试限制**：
1. Playwright 自动化下真实 Turnstile 复选框点击不触发挑战请求（Cloudflare 反自动化），因此公网注册由**真实 Edge 界面手动完成**，随后 `run-remote-tests.mjs` 以 `NEON_REMOTE_USER/NEON_REMOTE_PASS` 复用该已注册账号验证登录、游客合并、跨浏览器恢复与 D1 持久化；脚本测试 05 名称已明确标注“跳过自动化无法完成的真实 Turnstile 注册”。没有为通过 Turnstile 添加任何反检测/绕过参数。
2. 生产 Workers WebCrypto 对 PBKDF2 的硬上限是 **100000 次迭代**，高于此值会抛 `NotSupportedError`（本地 Node/Miniflare 不复现）。因此 `PBKDF2_ITERATIONS = 100000`，这是本运行环境允许的最大值；若未来需要更强口令哈希，应评估 Workers 原生支持的替代方案或更大算力，而非继续调高到生产不支持的值。
3. 本轮公网验收使用一个一次性测试账号；密码与 `.cloudflare-turnstile.json` 等密钥均在本地忽略文件中，未写入仓库或公开文档。`.cloudflare-remote-test.json` 不随仓库提交。
4. 3.2.0 的历史文档（根目录 `修复记录.md`、`验收报告.md`、`生产部署清单.md`、`API.md`、`ARCHITECTURE.md`、`DEVELOPMENT.md` 等）描述的是旧 Node.js + 本地 SQLite + 微信登录版本，**仅作历史归档**；当前 3.6.1 以 `README.md`、`docs/phase1/`、`docs/phase2/`、`docs/cn-direct/` 与 3.3.0 云端文档为准。

## 二、功能清单

**玩法与表现（未删减）**
- 普通模式无猜可解棋盘（最多 600 次随机重掷 + 实心雷块兜底）与技能模式（仅困难/地狱）。
- 五档难度 × 五种尺寸（25 组权威配置，最大极端 XXL 100×50 = 5000 格）。
- 六类技能：雷区爆破 I/II/III、天眼窥视、横扫千军 I/II、无伤猜测、不死之身、起死回生（极限 XL / 极端 XXL 专属被动）。
- Canvas 粒子/冲击波/光束/浮字、天眼窥视 WAAPI 雷位闪烁与扫描框、ImmortalAura 光环、CSS 关键帧、WebAudio 合成音效、原创全程 BGM《霓虹脉冲》与顶栏「音效设置」三路声音控制器；中英即时切换（中文/English 按钮，`localStorage` 持久化）。
- 桌面、iPad、390px 手机响应式；长按插旗、双指缩放平移、标记模式。

**账号与云端（Cloudflare 3.3.0 新增/改造）**
- 独立用户名（3–24 位 `A-Za-z0-9_`，NFKC 规范化 + 小写唯一）+ 密码（8–128 位、≤256 字节、禁止控制字符）。
- 注册必须通过服务端 Turnstile 校验（siteverify、hostname/action 校验、一次性令牌防重放）。
- 登录成功后新建随机 256-bit 会话；Cookie `neon_sid` 为 `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`；登录/注册时销毁旧会话防固定。
- 退出登录服务端删除会话；退出后恢复游客模式，不清空游客本地数据。
- 每局结束自动上传；断网/失败进入本机待上传队列，网络恢复后自动补传，支持手动同步。
- 游客账号合并：`INSERT OR IGNORE` 以 `(user_id, client_id)` 幂等，不覆盖云端已有成绩，不重复增加同一局；客户端自报 `bests` 一律忽略，最佳成绩由服务端按合法胜利记录计算。
- 跨设备/跨浏览器登录同一账号恢复历史记录与最佳成绩；清空 `localStorage` 后登录仍可恢复云端数据。
- 分级限流、登录失败冷却（IP+账号双桶 30s/120s/600s/3600s）、防用户名枚举（统一 `401 invalid_credentials` + dummy PBKDF2 等时）、异常监控指标、管理员手动/自动关闭注册、并发重复写入幂等与同名唯一约束。
- 微信登录：旧 3.2.0 代码/文档仅作历史参考，本版本不配置、不启用、不显示入口。

## 三、工程结构（3.6.1）

| 路径 | 说明 |
|---|---|
| `index.html` | 完整游戏前端（单文件；AudioFX、技能注册中心与界面演出区段分别由 `frontend/audiofx.js`、`frontend/skills/`、`frontend/afterglow.js` 同步生成；含顶栏“音效设置”声音控制器浮层）；`scripts/apply-cloud-ui.mjs` 为账号 UI 注入脚本 |
| `frontend/` | `audiofx.js`（AudioFX 模块源与原创 BGM，唯一事实来源）、`afterglow.js`（独立界面演出模块：WAAPI 阶段动画、减少动态效果与本地状态记录）、`skills/`（技能注册中心：`contracts.js`、`bootstrap.js` 与 `boom/sweep/guess/immortal/revive/skyeye` 六个技能模块）、账号弹窗 HTML/CSS 与 `cloud-section.js`（含 `Cloud.disabled` 国内直连分支） |
| `worker/` | Workers 后端：`index.js`（路由/核心业务）、`auth.js`（PBKDF2/会话）、`guards.js`（限流/冷却/异常）、`turnstile.js`、`validate.js`、`scores.js`、`util.js`、`config.js` |
| `migrations/0001_init.sql` | D1 初始化迁移（12 张表 + 索引 + 默认设置） |
| `wrangler.jsonc` | Worker + D1 绑定 + 路由 + 非敏感 vars |
| `.dev.vars.example` | 本地开发环境变量示例（不含真实密钥） |
| `scripts/build-site.mjs` | 从 `index.html` 装配 `frontend/audiofx.js`、`frontend/skills/` 与界面演出模块生成 `dist/index.html` 与 `dist/_headers`；`--no-cloud` 生成国内直连单文件 `dist-cn/index.html`（禁用云端账号/同步） |
| `scripts/audiofx-module.mjs` / `sync-audiofx.mjs` | AudioFX 模块源 → 内联块的装配逻辑与同步/校验脚本（`npm run sync:audiofx` / `check:audiofx`） |
| `scripts/skills-module.mjs` / `sync-skills.mjs` | 技能注册中心模块源 → 内联块的装配逻辑与同步/校验脚本（`npm run sync:skills` / `check:skills`） |
| `scripts/afterglow-module.mjs` / `sync-afterglow.mjs` | 界面演出模块源 → 内联块的装配逻辑与同步/校验脚本（`node scripts/sync-afterglow.mjs` / `--check`） |
| `scripts/backup-d1.mjs` / `restore-d1.mjs` | D1 备份（SQL+SHA-256+清单）与整库恢复脚本 |
| `scripts/check-syntax.mjs` | `npm run check` 静态语法/配置检查 + AudioFX/技能/界面演出模块同步、唯一实例、无全局污染检查 |
| `tests/cloudflare/` | 本地 API、E2E、公网远程验收、游戏烟测、mock Turnstile 与 JSON 报告 |
| `tests/phase1/` | 第一阶段 AudioFX 迁移对照回归、BGM 与声音控制器专项测试及证据（基线/迁移后/对比/AB 性能 JSON） |
| `tests/phase2/` | 第二阶段技能注册中心黄金基线（6 场景 94 步）、技能迁移对照、剩余雷数回归、雷区爆破门槛上限 70、天眼窥视与起死回生 XL 专项回归及证据 |
| `tests/cn-direct/` | 国内直连静态版浏览器冒烟（无 `/api`/外部请求、账号入口隐藏、本地战绩、棋盘与声音设置） |
| `tests/run-all.mjs` | 统一测试入口 `npm test`（9 步）：静态检查→构建→phase1→对照→BGM/音效设置专项→AB 性能→游戏烟测→本地 API→本地 E2E（自动启停本地 8787/8799） |
| `docs/phase1/` | 第一阶段依赖地图、AudioFX 接口、构建/测试流程、对照测试报告、验收交付清单、下一阶段目标架构（技能注册中心） |
| `docs/phase2/` | 第二阶段技能注册中心契约与旧技能适配层、五个技能迁移记录、交付总报告、背景音乐与声音控制器说明、雷区爆破门槛上限 70、天眼窥视与起死回生 XL 扩展说明、界面演出模块与性能优化 |
| `docs/cn-direct/` | 国内直连静态版说明：访问地址、与云端版差异、构建/测试命令与线上验收记录 |
| `docs/` | Cloudflare 部署教程、用户账号系统说明、数据库备份恢复教程、自动化测试报告、安全检查报告、修改记录、部署验收报告、截图 |
| `server.js`、`scripts/selfcheck.js` | 3.2.0 旧 Node.js 后端与自检，**保留作历史参考**，不参与 Cloudflare 运行 |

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

# 4) 构建静态站并运行测试（dist 为生成物，不入库）
npm run sync:audiofx      # 修改 frontend/audiofx.js 后同步 index.html 内联 AudioFX 块
npm run sync:skills       # 修改 frontend/skills/ 后同步 index.html 内联技能注册中心块
npm run check             # 静态检查（含 AudioFX/技能模块同步、唯一实例、无全局污染）
npm run build:site
npm run build:cn          # 国内直连单文件版 -> dist-cn/index.html（禁用云端账号/同步，兼容单文件托管）
npm run test:cn           # 国内直连版浏览器冒烟（无 /api/外部请求、本地战绩、棋盘、声音设置、双语）
npm run test:phase1       # 第一阶段对照回归 11 项（静态服务 + 模拟 AudioContext 探针，无需 Worker）
npm run test:phase1:compare  # 与基线证据逐项对比（11 项）
npm run test:music        # 背景音乐与顶栏“音效设置”专项 7 项
node tests/phase2/run-boom-cap-test.mjs  # 雷区爆破激活门槛上限 70 专项回归（12 项）
node tests/phase2/run-skyeye-test.mjs    # 天眼窥视专项回归（19 项）
node tests/phase2/run-revive-xl-test.mjs # 起死回生扩展至极限 XL 专项回归（8 项）
npm run test:phase1:perf  # 迁移前后 A/B 交替性能对比（5 轮）
npm test                  # 统一全量本地入口（9 步）：上述 + 游戏烟测 + 本地 API/安全 + 本地 E2E（自动启停 wrangler/mock）
npm run test:cf-local      # 本地 API/安全 15 项（会重置本地 D1，可单独运行）
npm run test:e2e           # 本地浏览器 E2E 10 项（脚本自行启动 8788 静态/代理）
npm run test:game-smoke    # 游戏前端烟测 6 项（需 8787 运行）

# 5) 公网验收（需要网络可访问生产域名；已有账号可用 env 复用）
$env:NEON_REMOTE_USER='<已注册测试账号>'; $env:NEON_REMOTE_PASS='<本地保存的密码>'
npm run test:cf-remote
```

> 本地 API 测试会清空**本地** D1（`.wrangler/state`），不会影响远程库。远程测试报告、本地报告均写入 `tests/cloudflare/*.json`。

## 五、部署与运维文档索引

1. [Cloudflare 部署教程](docs/Cloudflare部署教程.md) — D1/Worker/Pages/Turnstile/自定义域/DNS、密钥管理、免费额度、更新回滚与排错。
2. [用户账号系统说明](docs/用户账号系统说明.md) — 注册/登录/退出、会话、Cookie、Turnstile、限流冷却、防枚举、自动/管理员关闭注册。
3. [数据库备份与恢复教程](docs/数据库备份与恢复教程.md) — 远程/本地备份、校验、整库恢复步骤与本地恢复演练结果。
4. [自动化测试报告](docs/自动化测试报告.md) — 静态/本地/公网真实测试逐项结果、测试边界与未覆盖项。
5. [安全检查报告](docs/安全检查报告.md) — 已实施防护、已修复问题与残余风险（不宣称绝对防作弊）。
6. [修改记录](docs/修改记录.md) — 3.2.0 → 3.3.0 逐项修改与修复。
7. [部署验收报告](docs/部署验收报告.md) — 资源 ID、公网状态、真实注册/持久化/跨浏览器验收、费用与仍需本人完成事项。
8. 旧 3.2.0 参考资料：[API.md](API.md)（3.2.0 旧契约，已归档）· [ARCHITECTURE.md](ARCHITECTURE.md)（3.2.0 旧架构）· [DEVELOPMENT.md](DEVELOPMENT.md)（旧规范）· [CHANGELOG.md](CHANGELOG.md)。

### 第一阶段工程化（已合并 main）

9. [第一阶段验收交付清单](docs/phase1/05-验收交付清单.md) — 7 项交付总览、修改文件清单、未解决问题与回滚方法
10. [依赖地图与 AudioFX 评估](docs/phase1/01-依赖地图与AudioFX评估.md) · [AudioFX 模块接口说明](docs/phase1/02-AudioFX模块接口说明.md) · [统一构建与测试流程](docs/phase1/03-构建与测试流程.md) · [迁移前后对照测试报告](docs/phase1/04-迁移前后对照测试报告.md)
11. [下一阶段目标架构 · 技能注册中心](docs/phase1/06-下一阶段目标架构-技能注册中心.md) — 用户提出的理想结构记录；**第一阶段未实施技能重构**

### 第二阶段工程化（已合并 main）

12. [第二阶段交付总报告](docs/phase2/07-第二阶段交付总报告.md) — 技能注册中心、五个技能逐个迁移、黄金对照与剩余雷数修复
13. [技能注册中心接口契约与旧技能适配层](docs/phase2/01-技能注册中心接口契约与旧技能适配层.md) · 迁移记录：[起死回生](docs/phase2/02-迁移-起死回生.md) · [不死之身](docs/phase2/03-迁移-不死之身.md) · [横扫千军](docs/phase2/04-迁移-横扫千军.md) · [雷区爆破](docs/phase2/05-迁移-雷区爆破.md) · [无伤猜测](docs/phase2/06-迁移-无伤猜测.md)
14. [背景音乐与声音控制器说明](docs/phase2/08-背景音乐与声音控制器说明.md) — 原创《霓虹脉冲》BGM、全局/音效/音乐三路音量与顶栏“音效设置”浮层

### 国内直连静态版（已合并 main）

15. [国内直连版说明](docs/cn-direct/国内直连版说明.md) — 免 VPN / 免备案的国内节点单文件版：访问地址 <https://gicp.fun/s/uz0iu2>，禁用云端账号与同步，保留完整玩法与本地战绩；含构建/测试/线上验收记录

### 技能规则更新（已合并 main）

16. [雷区爆破门槛上限 70](docs/phase2/09-雷区爆破门槛上限70.md) — 门槛达到 70 后继续发动或升级都不再增加；含中英文文案同步、专项回归 12/12 与黄金对照 6/6 测试报告（不改数据库/云端 API/其他技能）
17. [天眼窥视与起死回生 XL 扩展](docs/phase2/10-天眼窥视与起死回生XL扩展.md) — 技能注册中心新增天眼窥视（雷区爆破III 3 次激活、任意 3×3、雷位闪烁 3 秒恢复）、起死回生扩展到技能模式困难 / 地狱 + 极限 XL（保留 XXL）；含普通用户变更说明、测试报告与 Worker 同字段兼容校验说明

### 界面流程优化（已合并 main）

18. [界面演出模块与性能优化](docs/phase2/11-界面演出模块与性能优化.md) — 独立界面演出模块的接口、WAAPI 阶段、减少动态效果、本地状态记录、测试结果与回滚方式（不改数据库 / 云端 API / 既有技能）

## 六、已知限制与注意事项

- **不计费、不升级**：全部资源使用 Cloudflare 免费计划；免费额度（Workers 请求数/日、D1 读写行数/日与存储、Pages 构建/带宽）如接近上限需在 Cloudflare Dashboard 观察，未启用任何付费功能。
- **不提供密码找回/邮箱验证**：本版本只有独立用户名+密码；没有邮箱验证与密码找回，忘记密码只能由管理员后续通过运维方式处理（当前无自助找回）。前端已明确提示该限制。
- **防作弊为现实边界**：服务端严格校验棋盘配置、字段白名单、时间范围、幂等、归属与最佳成绩重算，但仍无法证明客户端上报的“真实人类操作过程”；不计入绝对防作弊承诺。
- **国内直连版限制**：<https://gicp.fun/s/uz0iu2> 为纯静态单机版，不包含云端账号、跨设备同步与排行榜；战绩保存在当前浏览器本地。国内 Cloudflare 完整版地址在无代理直连时仍会被 TLS 重置，需代理访问或等待后续备案方案。花生壳 Drop 免费托管条款与链接有效期以平台实时规则为准。
- **界面演出确认状态**：仅保存在当前浏览器 / 设备本地（按游客或已登录账号身份区分），不随云端账号同步；清除站点数据后会重新可触发。
- **Cloudflare 自动注入 Web Analytics**：自定义域经 Cloudflare 代理后 HTML 末尾会被自动注入 `static.cloudflareinsights.com/beacon.min.js`；已加入 CSP 白名单。在本机代理网络下该第三方 beacon 可能 TLS 失败（`ERR_SSL_PROTOCOL_ERROR`），远程测试仅记录为外部诊断，不计入应用错误。
- **本地代理/DNS 环境**：本机 WLAN DNS 可能对 `neon` 子域有旧负缓存；公网解析 A 记录为 Cloudflare 代理 IP（如 `172.67.199.121` / `104.21.58.32`）。Wrangler 命令若 `fetch failed`，可设置 `HTTPS_PROXY/HTTP_PROXY` 后重试（不要写进代码或文档明文）。
- **密钥文件**：`.dev.vars`、`.cloudflare-turnstile.json`、`.cloudflare-remote-test.json`、`backups/` 均已在 `.gitignore` 中；`TURNSTILE_SECRET`、`ADMIN_TOKEN`、`IP_HASH_SALT` 仅通过 `wrangler secret put` 写入云端，不在 `wrangler.jsonc` 中出现。
- **测试账号**：真实 Edge 手动注册的验收账号是临时账号，密码仅保存在本机/测试记录中；正式使用前可在 D1 中删除或保留作为验收证据，不写入公开 README/仓库。