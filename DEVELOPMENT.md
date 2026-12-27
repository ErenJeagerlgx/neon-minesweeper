# 开发规范 · NEON MINESWEEPER（3.2.0 历史归档；当前 3.11.0 流程见 README / ARCHITECTURE）

> **历史归档说明**：本文适用版本为旧 Node.js 阶段 **3.2.0**，其中 `server.js` / `npm run verify` 等流程已不参与当前生产与统一测试。当前 3.11.0 的开发、构建、测试与发布规范请以 `README.md` 第四节、`ARCHITECTURE.md`、`生产部署清单.md` 为准；3.2.0 原文仅作历史参考保留。

> 适用版本：3.2.0。本文是后续所有修改（人工或 AI）必须遵循的流程、边界与测试规范。GitHub Desktop 图形界面操作步骤见 [`docs/GitHub-Desktop操作指南.md`](docs/GitHub-Desktop操作指南.md)。

## 1. 环境与启动

- **Node.js ≥ 22.5**（依赖内置 `node:sqlite`、`fetch`、`crypto`）。
- 运行时**零第三方依赖**，不需要 `npm install` 即可运行游戏与后端。
- 浏览器：最新 Chrome / Edge / Safari；移动端与 iPad 适配需回归对应视口。
- 开发期 E2E 测试使用 Playwright + Chromium（属于**开发工具**，当前不在 `package.json` 依赖中；测试基建将在迁移 Phase 1 统一收编）。

### 1.1 本地运行

```bash
# 1）离线单文件模式：直接双击 index.html 即可（无云端功能）
# 2）完整云端本地体验：
cp .env.example .env            # Windows PowerShell: Copy-Item .env.example .env
# 编辑 .env：ALLOW_DEMO_LOGIN=1，PUBLIC_ORIGIN=http://localhost:3000
npm start                       # = node server.js
# 浏览器打开 http://localhost:3000
```

> 本地无微信开放平台凭证时使用 `ALLOW_DEMO_LOGIN=1` 的演示登录；`NODE_ENV=production` 会强制关闭演示登录。不要将 `.env` 提交到 Git。

### 1.2 当前已有命令（真实存在）

| 命令 | 实际执行 | 说明 |
|---|---|---|
| `npm start` | `node server.js` | 启动后端并托管 `/` |
| `npm run check` | `node --check server.js && node --check scripts/selfcheck.js` | 仅静态语法检查，不是功能测试 |
| `npm run verify` | `node scripts/selfcheck.js` | 零依赖后端自检（39 项；启动临时服务与临时 `DATA_DIR`） |

`npm test` **目前不存在**；不要假设它可用。E2E 脚本现状见第 5 节。

## 2. 最高优先级约束（任何修改都不得违反）

1. **不破坏现有游戏体验**：普通/技能模式、5 个难度 × 5 个尺寸（25 组配置）、无猜棋盘、技能充能/升级/次数、闭合矩形开局、极端 XXL 起死回生、账号与云同步行为均须保持。
2. **不牺牲动画质量**：不得删除/简化粒子、冲击波、光束、呼吸光环、46 组 CSS 关键帧、技能动画、覆盖层文字与音效；改动表现层必须用截图/录屏对比。
3. **不擅自改核心算法**：布雷、无猜可解验证（`isNoGuessSolvable`、实心块兜底）、`createGuessCandidateChecker`、`analyzeGuess`、闭合矩形检测、技能阈值/充能逻辑。只有发现真实缺陷并有复现用例时才改，且先写 characterization 测试。
4. **不一次性大规模重构**：严格按 [`docs/模块化架构与迁移路线图.md`](docs/模块化架构与迁移路线图.md) 阶段推进，每阶段独立分支、独立验收、独立回滚。
5. **不虚报测试**：报告必须区分「真实运行」「自动化」「模拟（Mock）」「静态检查」「未验证」。没有执行的测试不得写“通过”。
6. **不部署、不产生费用**：不擅自购买服务器/域名/云数据库，不擅自上线公网。

## 3. 每次修改的标准流程（10 步）

1. **先阅读相关模块**：按第 6 节「任务路由表」只读相关文件与契约；不确定时先补读，不凭文件名猜测。
2. **明确修改范围与影响范围**：写清「要改什么 / 不改什么 / 影响哪些模块 / 必跑哪些测试」。
3. **先建 Git 分支**：从最新 `develop` 建 `feature/<名称>` 或 `fix/<名称>`（紧急修复可从 `main` 建 `fix/` 并回合 `develop`）。
4. **尽量只改与任务直接相关的模块**；禁止顺手格式化/重命名无关代码。
5. **不得为新增一个功能重写其他模块**；需要跨模块改动时，优先加稳定接口/扩展点。
6. **执行对应模块测试**（见第 5 节矩阵）。
7. **执行核心玩法回归**（至少 `test_core`；改技能再加对应技能测试；改表现层加截图对比）。
8. **检查 Git Diff**：GitHub Desktop `Changes` / `History` 逐文件确认无意外改动、无 `.env` / `data/` / 数据库 / 压缩包 / 密钥 / 临时文件。
9. **测试通过后再合并**：通过 Pull Request 或本地合并到 `develop`；`main` 只接收已验证的稳定版本。
10. **重要版本打稳定标签**：更新 `CHANGELOG.md` 与版本号，创建 `vX.Y.Z` 标签，保留随时可回滚的稳定点。

### 3.1 分支模型

| 分支 | 用途 | 规则 |
|---|---|---|
| `main` | 稳定版本 | 只允许已验证的版本进入；每个版本打 `vX.Y.Z` 标签 |
| `develop` | 日常集成分支 | 功能/fix 分支先合入这里 |
| `feature/<名称>` | 新功能 | 从 `develop` 切出；如 `feature/skill-new` |
| `fix/<名称>` | Bug 修复 | 从 `develop` 或 `main`（紧急）切出；如 `fix/i18n-missing-label` |

### 3.2 提交信息（建议 Conventional Commits）

- `feat: ...` 新功能；`fix: ...` 缺陷修复；`refactor: ...` 不改变行为的重构；`docs: ...` 文档；`test: ...` 测试；`chore: ...` 构建/配置/依赖。
- 每次提交只做一件事；重构提交不混入功能改动，功能提交不混入大规模格式化。
- 示例：
  - `chore: import neon minesweeper v3.2.0 baseline`
  - `refactor(server): extract http response helpers`
  - `fix(i18n): translate revive overlay in English mode`

## 4. 当前代码边界与修改禁忌

### 4.1 前端 `index.html`

- 单文件内联 CSS/HTML/JS；上线/交付前若未来进入模块化，`index.html` 将是构建产物，**不要手动直接改生成物**（迁移前仍是源码）。
- 禁止新增内联事件属性（如 `onclick=`）；统一用 `addEventListener` / `collectDom` 的 `el` 缓存。
- 禁止将未转义的服务端/用户文本直接拼进 `innerHTML`（沿用 `esc` 或 `textContent`）。
- 修改 DOM id/class、`FX` 注入的 class 或 CSS `@keyframes` 前，先搜索全部引用；这些是运行时契约。
- 双语改动必须中英文同时补齐，并通过 `test_i18n`；仅改中文会导致英文界面残留或断言失败。
- 修改移动端/布局必须回归 390×844、360×800 与 iPad 横竖屏（`test_i18n` 含移动端断言，`test_ipad` 负责 iPad）。
- 修改 Canvas/粒子/光环，注意 `FX` 与 `ImmortalAura` 各自维护 resize/visibility 监听，以及 `prefers-reduced-motion` / 页面隐藏分支。

### 4.2 后端 `server.js`

- 保持零第三方依赖；不引入 ORM/框架。
- 数据库结构变动必须提供迁移方案与备份说明；目前无 migration 版本表（迁移 Phase 3 引入）。
- 不信任客户端：新增可写字段必须走 `sanitizeRecord` 等白名单校验；棋盘配置必须与 `BOARD_CONFIGS` 对齐。
- 所有 `POST` 保持同源校验；所有 Cookie 保持 `HttpOnly; SameSite=Lax`，https 下 `Secure`。
- 不泄露 AppSecret、token、openid 到日志或响应；`publicUser` 只返回 `id/nickname/avatarUrl/createdAt`。
- 静态服务保持白名单（`/`、`/index.html`、`/favicon.ico`），不得暴露 `data/`、`.env` 或其他文件。
- 若 `index.html` 若因构建移到 `dist/`，必须同步更新 `INDEX_FILE` 与静态白名单并补测试；当前路径为项目根目录。

### 4.3 敏感信息与仓库卫生

- `.env`、真实 `WECHAT_APP_SECRET`、Token、密码、`data/`、`*.sqlite*`、日志、`node_modules`、`.zip` 一律不得提交（`.gitignore` 已配置）。
- `.env.example` 只能保留空值或明显示例值。
- 如发现疑似真实密钥：立即指出，不要擅自删除或泄露；先轮换密钥，再清理 Git 历史。
- 验收截图/基准 PNG 默认不入库；需要归档时放 GitHub Release 或单独网盘，不放进主仓库历史。

## 5. 测试体系现状与回归矩阵

### 5.1 现状说明（3.2.0，实事求是）

- 项目内现有：`scripts/selfcheck.js`（零依赖，后端 39 项断言，真实启动临时服务与随机端口/临时 `DATA_DIR`）。
- 完整 E2E/回归脚本目前在开发会话临时目录（未进入项目 ZIP）；脚本使用 Playwright + 本机 Chromium，且路径/端口有硬编码（例如 Linux 项目目录与 `/usr/local/bin/chromium`），**不能直接在 Windows 运行**。
- 迁移 Phase 1 将统一：脚本收编到 `tests/`、路径/浏览器/端口改为环境变量与自动探测、`package.json` 增加 `test` / `test:e2e` / `verify` / `build` 脚本与明确的 devDependencies（仅开发期）。
- 上轮 3.2.0 已真实执行的自动化结果见 `验收报告.md` / `验收证据/`（例如 `test_i18n` 66/66、`npm run verify` 39/39、解压 ZIP 验收 30/30）；**本轮审计未修改运行时，也未重跑全部 E2E**，只在交付前重跑 `npm run check` 与 `npm run verify`。

### 5.2 开发会话现有测试脚本（迁移前参考）

| 脚本 | 覆盖范围 | 备注 |
|---|---|---|
| `test_core.js` | 核心玩法基础回归 | 每次改代码必跑 |
| `test_skills.js` | 雷区爆破/横扫基础机制 | 改技能/UI 时 |
| `test_guess.js` | 无伤猜测 | 改求解器/猜测时 |
| `test_conflicts.js` | 规则冲突、交互遮挡、状态一致性 | 改 UI/交互/技能时 |
| `test_immortal.js` | 不死之身与闭合矩形开局 | 改充能/开局/技能时 |
| `test_revive.js` | 起死回生（困难/地狱 + XXL） | 改失败判定/结算时 |
| `test_matrix.js` | 25 组配置与无猜矩阵 | 改配置/布雷/无猜时 |
| `test_ipad.js` | iPad 横竖屏与触控 | 改布局/手势时 |
| `test_i18n.js` | 中英双语全界面 + 移动端 390px/360px + 服务端语言 | 改任何文案/布局时；共 66 项 |
| `test_wechat_cloud.js` | Mock 微信 OAuth、登录、云同步、退出重登 | 改账号/API/前端 Cloud 时 |
| `test_security_audit.js` | 安全专项（头部、越权、注入、路径、Cookie 等） | 改后端/认证/静态服务时 |
| `test_soak.js` | 长时间交互稳定性/性能 | 改动画/渲染/计时时 |
| `test_delivery_accept.js` | 解压交付 ZIP 真实运行验收 | 发版前；对交付包执行 |
| `shot_i18n.js` | 双语截图采集 | 视觉对比/证据采集 |
| 其他 bench/stress/probe/shot 脚本 | 性能/调试/探针/截图 | 非强制门禁，按需使用 |

### 5.3 按改动类型的必跑矩阵

| 改动类型 | 必跑（最低） | 追加/说明 |
|---|---|---|
| 只改文档 / `.gitignore` | `npm run check`、`npm run verify`（确认未破坏基线） | 查看 `git diff --stat` 与 Changes 无源码变更 |
| 核心玩法/棋盘/计时 | `test_core`、`test_matrix`、`npm run verify` | 涉及失败判定加 `test_revive` |
| 求解器/布雷/无猜 | `test_matrix`、`test_core`、`test_guess`、`test_conflicts` | 性能敏感，必要时跑 bench/stress 对比 |
| 任一技能 | 对应技能脚本 + `test_conflicts` + `test_core` | 涉及结算加 `test_revive`；涉及动画加截图对比 |
| UI / 布局 / 手势 | `test_conflicts`、`test_ipad`、`test_i18n` | 附桌面/iPad/390 移动端截图对比 |
| 文案 / i18n | `test_i18n`（含服务端语言断言） | 中英文都要检查静态与动态文案、aria-label、Toast、覆盖层 |
| 动画 / Canvas / 音效 | `test_soak`、相关技能脚本、截图/录屏 | 不能以“看起来差不多”替代，需保留基准对比 |
| 后端 API / 认证 / DB | `npm run check`、`npm run verify`、`test_security_audit`、`test_wechat_cloud` | 涉及交付结构加 `test_delivery_accept`；数据库改动需迁移与备份验证 |
| 发版前 | 全量回归 + `npm run verify` + 解压 ZIP 验收 + 真实 `npm start` 冒烟 | 记录命令、环境、通过数、未验证项 |

> 模拟测试（Mock 微信/OAuth）不得表述为“真实微信扫码通过”。真实微信开放平台扫码、公网 HTTPS、真实多设备同步在未实际执行前必须列为「未验证」。

## 6. 任务路由：让未来 AI/DeepSeek 只读相关模块

迁移完成后，每个任务先读根目录规范，再按表只读对应源码；**不要每次全文阅读 `index.html`**。当前阶段（3.2.0 尚未拆分）用「原文件行号区块」作为等价路由。

### 6.1 任务路由表（当前 3.2.0 对应位置）

| 任务类型 | 必读文件/区块（3.2.0） | 迁移后目标模块 | 必跑测试 |
|---|---|---|---|
| 新技能 / 技能 Bug | `index.html` 6116–6460（技能）、`handleLeftClick` 6461–6749、`afterBoardChange`、`startNewGame`、`updateSkillUI`、`showResult` | `src/skills/registry.js`、对应 `src/skills/*.js`、`src/core/*` | 对应技能 + `test_conflicts` + `test_core` |
| 棋盘/布雷/胜负 | `index.html` 4036–5530、6039–6115 | `src/core/board.js`、`mines.js`、`gameFlow.js`、`win.js` | `test_core`、`test_matrix`、`test_revive` |
| 求解器/无猜/猜测 | `index.html` `4318–5530`（尤其 `isNoGuessSolvable`、`createGuessCandidateChecker`、`analyzeGuess*`） | `src/solver/*` | `test_matrix`、`test_guess`、`test_conflicts` |
| 动画 / 粒子 / 光环 / 音效 | `index.html` CSS 9–1411、`FX` 2641–3051、`ImmortalAura` 3052–3273、`AudioFX` 2372–2472 | `src/animation/*`、`src/rendering/*` | `test_soak` + 截图对比 |
| UI / 弹窗 / 控制栏 | `index.html` CSS + HTML 1412–1898 + 2473–2640、6750–6812 | `src/rendering/*`、`src/ui/*` | `test_conflicts`、`test_ipad`、`test_i18n` |
| 账号 / 云同步（前端） | `index.html` 3274–4035、`cloudAdoptAuthenticated`、`recordFinishedGame`、`renderCloudUI` | `src/account/*` | `test_wechat_cloud`、`test_i18n` |
| 账号 / API / DB（后端） | `server.js` 238–840（重点 543–840） | `server/http/*`、`server/services/*`、`server/database/*`、`server/routes/*`、`server/auth/*` | `npm run verify`、`test_security_audit`、`test_wechat_cloud` |
| 双语 / 文案 | `index.html` 1903–2151 + 对应业务区块 `T/BI` 调用；`server.js` 中 `pickLang` / `oauthErrorPage` 等 | `src/i18n/*`、业务模块文案 | `test_i18n` |
| 构建 / 发版 / Git | `package.json`、`.gitignore`、`CHANGELOG.md`、`scripts/selfcheck.js` | `scripts/build.js`、`docs/*` | 全量回归 + ZIP 验收 |

### 6.2 给未来 DeepSeek 的任务模板（复制使用）

```text
项目：NEON MINESWEEPER（当前分支 <branch>，版本 <version>）。
必读：ARCHITECTURE.md、DEVELOPMENT.md，以及 ARCHITECTURE.md 中「任务路由表」指定的模块文件：
- 必读文件：<列出来源文件，例如 src/skills/guess.js、src/solver/guessAnalyzer.js>
- 只读不改：<禁止修改的模块，例如 src/core/mines.js、src/animation/fxEngine.js>
- 允许修改范围：<精确到文件/函数>
- 明确不做：不重写核心算法、不删除/简化动画、不改无关模块、不改文案语言行为。
- 公共接口约束：<涉及导出的函数/事件/数据结构>
- 必须执行的测试：<从 DEVELOPMENT.md 矩阵复制，例如 test_guess、test_conflicts、test_core>
- 验收证据：列出真实执行的命令与结果；未执行的测试必须明示「未验证」。
- 交付：仅提交上述范围内的最小 Diff，并说明影响模块与回滚方式。
```

### 6.3 日常维护方式（让路由表持续有效）

- 每完成一个迁移阶段，同步更新 `ARCHITECTURE.md` 的模块表与本文路由表，并在 `CHANGELOG.md` 记录。
- 每个模块文件顶部写明：职责（1–2 句）、导出接口、禁止依赖、对应测试。
- 公共接口变更必须同时改 `ARCHITECTURE.md` / `API.md` 与测试；文档与代码不一致视为未完成。
- 任务分工时优先通过 `docs/` 与模块头注释定位，减少对整份 40 万字符文件的重复阅读。

## 7. 发版与回滚检查清单

### 7.1 发版前

- [ ] `package.json` 版本号与 `CHANGELOG.md` 一致（当前 3.2.0）。
- [ ] `npm run check` 与 `npm run verify` 通过。
- [ ] 按改动类型完成第 5 节矩阵的全部测试，记录真实通过数。
- [ ] `index.html` 可直接打开（离线模式）；`npm start` 通过 `http://localhost:3000` 冒烟。
- [ ] 桌面、iPad 横竖屏、390px/360px 移动端视觉检查；中英文界面检查。
- [ ] 敏感信息扫描：无 `.env`、真实 AppSecret、Token、`data/`、SQLite、ZIP、截图/日志入库。
- [ ] Git Diff 审查通过；合并 `develop` → `main`；打 `vX.Y.Z` 标签并推送。
- [ ] 如需交付 ZIP：从干净工作树/解压产物验收，不包含 `.env`、`data/`、`node_modules`、临时目录。

### 7.2 回滚策略

- 未提交的改动：GitHub Desktop `Changes` 右键文件 → `Discard changes…`（不可恢复，先确认）。
- 单个已提交改动：`History` 右键该提交 → `Revert Changes in Commit…`，生成反向提交并推送（保留历史，推荐）。
- 整阶段回滚：每个阶段开始前打标签或保留分支；回滚时从稳定标签/分支重新发版，或用 GitHub `Releases` 中的稳定 ZIP 重建工作目录，并记录原因到 `CHANGELOG.md`。
- 数据库变更：回滚前先停止服务并备份 `data/neon-minesweeper.sqlite`；当前无自动迁移版本，涉及 schema 的变更在 Phase 3 实施后才按迁移回滚方案执行。

## 8. 相关文档

- [项目审计报告（现状、依赖、风险、5 个问题回答）](docs/项目审计报告.md)
- [模块化架构与迁移路线图](docs/模块化架构与迁移路线图.md)
- [GitHub Desktop 图形化操作指南](docs/GitHub-Desktop操作指南.md)
- [架构说明](ARCHITECTURE.md) · [API 文档](API.md) · [变更日志](CHANGELOG.md)