# Changelog

本文件记录《霓虹雷区 NEON MINESWEEPER》的对外版本变化。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)；版本号遵循语义化版本（主版本.次版本.修订号）。

> 说明：3.0.0 及更早版本没有逐一打版本标签；下方「早期基线」只总结已有文档可核实的成果，不补造未记录的版本号。

## [Unreleased]

### Added
- 根目录工程规范文档：`ARCHITECTURE.md`、`DEVELOPMENT.md`、`API.md` 与 `.gitignore`（`.env`、`data/`、SQLite、依赖、日志、ZIP、验收 PNG 不入库）。
- `docs/项目审计报告.md`（逐文件与逐子系统审计、耦合与风险清单、5 个架构问题回答）。
- `docs/模块化架构与迁移路线图.md`（目标目录、依赖规则、Phase 0–8 每阶段七要素与回滚方案）。
- `docs/GitHub-Desktop操作指南.md`（Windows 纯图形化建仓、Private 仓库、首次提交、标签、分支、Diff、回滚）。

### Planned
- 按 `docs/模块化架构与迁移路线图.md` 分阶段迁移模块；本轮（GitHub 接入准备）只新增文档与 `.gitignore`，不改动运行时代码。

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