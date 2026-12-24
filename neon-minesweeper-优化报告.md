# NEON MINESWEEPER 优化与修复报告（含起死回生反作弊修订、微信登录云同步与 3.2.0 中英双语）

> 本报告记录最终交付的实测/静态检查结果：**§0A 为 3.2.0 最新增补的中英双语界面**；**§0 为 3.1.0 微信扫码登录与云端战绩**；**§1 起保留上一轮性能优化与起死回生反作弊修订原文**（其中“最终版本”指对应历史版本）。测试日志在会话测试目录 `tests/final_logs/`，基准输出在 `tests/bench_out/`。

## 0A. 3.2.0 增补：中文 / English 双语界面（当前交付）

| 项目 | 内容 |
|---|---|
| 功能 | 顶栏语言选择 `中文` / `English`，默认中文；选 English 后立即全英文并持久化（`localStorage` + `neon_lang` Cookie）；覆盖静态/动态全部界面、Toast、日志、规则弹窗、结算、账号/云端弹窗、无障碍标签、浮动特效与「不死之身 / 起死回生」覆盖层 |
| 服务端 | `server.js` 读取 `neon_lang` Cookie 返回英文 OAuth 错误页/回调桥接页、`/api/auth/wechat/url` 与 `/api/auth/demo` 提示、demo 昵称 `WeChat Demo User`；无 Cookie 保持中文兼容旧调用 |
| 移动端 | 390×844 英文顶栏紧凑布局修复（原 `.top-actions` 397.9px / scrollWidth 413px 溢出 → 370px 一行且 `scrollWidth=390`）；360×800 同样无溢出；中文移动端布局不变 |
| 验收 | 双语专项 `test_i18n.js` **66/66**（含移动端 390/360 无溢出、无可见中文残留）；旧玩法、安全、Mock 微信 E2E、自检与解压 ZIP 真实运行验收全部重跑通过（详见 `验收报告.md` §H） |
| 真实边界 | 腾讯官方微信授权页（`open.weixin.qq.com`）语言不受本项目控制；真实微信用户昵称不翻译；真实微信扫码与公网部署仍未验证 |
| 配套更新 | `package.json` 3.2.0；`README.md`、`修复记录.md` §12、`验收报告.md` §H、`验收证据/` 新增 `i18n_*.png` 截图与测试日志 |

## 0. 3.1.0 增补：微信扫码登录与云端战绩（历史交付）

| 项目 | 内容 |
|---|---|
| 3.1.0 交付前端 | `index.html`：**6,757 行 / 347,207 字节 / SHA-256 `bce03c4ce381c2ee4385d372164a77e6329931b1c1115ca9d0f638b15e1e9d45`**（规范入口；上一轮曾名为 `neon-minesweeper.html`） |
| 新增后端 | `server.js`：**886 行 / 40,445 字节 / SHA-256 `ed45b48cd73ccd9903d374244d8acac6d72efd13a79c9e66439631d60dd84e37`**（零第三方依赖，Node ≥ 22.5 内置 `node:sqlite`；含 3.1.0 安全加固） |
| 配套文件 | `README.md`（启动/存储边界/安全/FAQ）、`package.json`（`npm start`/`check`/`verify`）、`.env.example`、`scripts/selfcheck.js`、`修复记录.md`、`验收报告.md`、`生产部署清单.md` |
| 改动基线 | 上一轮 HTML 5,812 行 / 277,941 字节 / SHA-256 `dd7c6ce0879d13fb2f875c2b3061caa066ed09d1df0d6761fe3409c3cb880bf1`；本轮新增 945 行（`tests/wechat_cloud_html.patch`，1,092 行差异） |
| 功能 | 微信扫码登录（官方 `snsapi_login` + iframe 桥接）、昵称头像展示、游客战绩合并、每局自动上传、SQLite 云端保存、退出/清空本地/换浏览器后重新登录同步、离线队列重试、演示授权模式 |
| 验证 | 3.1.0 最终版：`npm run verify` 39/39；安全专项 64/64；Mock 微信 OAuth + 浏览器 E2E 47/47；最终 README 流程真实运行验收 30/30（从解压副本 `npm start` 实操，含真实停服离线补传与重启持久化）；旧回归全部通过。详情见 `验收报告.md`，截图见 `tests/vis_out/accept_*.png` |
| 真实微信边界 | 当前环境无微信开放平台 `AppID / AppSecret`、无公网服务器与 HTTPS 域名，未做真实手机微信扫码，也未部署公网；OAuth 协议与浏览器 iframe 流程使用本地 Mock 微信 API 验证，本地 `data/neon-minesweeper.sqlite` 不是公网云数据库。上线前需按 `生产部署清单.md` 配置已备案 HTTPS 回调域并真机验收 |

### 0.1 实现摘要

1. **前端登录入口与弹窗**：顶栏新增 `#accountBtn`（头像/昵称/同步状态），棋盘工具栏新增 `#recordsBtn`；新增 `#accountModal`（未登录：二维码 iframe/错误提示/演示授权按钮；已登录：头像昵称、同步状态、总对局/胜利/胜率/最佳项、立即同步/查看全部战绩/退出登录）与 `#recordsModal`（最佳成绩 + 最近对局 + 同步状态）。Esc、遮罩点击与焦点管理纳入原有弹窗体系。
2. **前端云端模块 `Cloud`**：通过 `/api/state` 检测服务；`recordFinishedGame` 在 `checkWin` 与 `lose` 中记录对局并写入待同步队列；游客历史存 `neon-minesweeper-history-v1`，登录时通过 `POST /api/scores/sync` 合并游客历史与本机最佳成绩；上传失败保留按用户隔离的 `pending` 队列，在手动同步、`online`、`visibilitychange` 时重试；退出登录恢复登录前游客最佳成绩备份；`file://` 下不发起任何 `/api` 请求，原有离线功能不变。
3. **后端 `server.js`**：启动自动加载同目录 `.env`；SQLite 建表 `users / sessions / oauth_states / login_tickets / scores / bests`；`/api/auth/wechat/url` 生成含一次性 `state`（10 分钟）的官方二维码地址；回调校验 `state` 后用 `code` 调 `/sns/oauth2/access_token` 与 `/sns/userinfo` 获取 `openid/nickname/headimgurl`，签发一次性 `login_ticket`（2 分钟）再换取 30 天 `HttpOnly; SameSite=Lax` 会话 Cookie；成绩按 `(user_id, client_id)` 幂等去重，最佳成绩取最小值；写接口校验同源 Origin，请求体上限 2MB，单次同步最多 1000 条。
4. **安全与资源加固**：CSP 收紧为 `style-src 'self' 'unsafe-inline'`、`font-src 'self' data:`、`img-src 'self' data: https: http:`、`frame-src 'self' https://open.weixin.qq.com`（`'self'` 用于二维码 iframe 回调同源桥接页）；Orbitron WOFF2（11,800 字节）以 base64 内嵌并移除外部字体 CSS，网页离线也能立即打开，无外部字体网络阻塞或 CSP 报错。
5. **演示模式边界**：`ALLOW_DEMO_LOGIN=1` 时提供「模拟微信扫码授权」，固定演示账号「微信体验用户」，所有演示访问共享同一份云数据；仅本机体验使用，生产必须关闭，不能冒充真实微信授权。

### 0.2 验收记录

- `test_wechat_cloud.js`：**WECHAT CLOUD TESTS 46 PASS 0 FAIL**（`tests/final_logs/test_wechat_cloud.log`），覆盖：
  - 后端 API：演示登录、未授权 401、跨源 POST 403、非法记录 400、重复上传幂等、合并上传、最佳成绩最小值、忽略非法 key、退出会话失效、重登恢复、空同步；
  - Mock 微信 OAuth：二维码 URL 参数（appid/redirect_uri/scope/state/hash）、错误 code 502、合法 code 换 token/userinfo、昵称/头像落库与 `http→https`、`login_ticket` 与 `state` 一次性、complete 设置 Cookie 并跳回首页、iframe 内 OAuth 失败/过期时桥接顶层返回错误提示；
  - 浏览器 E2E：未配置提示与演示按钮、游客先玩后登录合并、顶栏/弹窗昵称头像、自动上传胜利与踩雷、战绩弹窗、退出恢复游客最佳、清空 `localStorage` 重登恢复、全新浏览器上下文（跨设备）同步、离线失败入队后手动同步恰好补传一次；
  - 真实 iframe 流程：本地同源 Mock 二维码入口 → 后端 iframe 回调桥接页 → 顶层跳转 complete → 授权昵称/头像与游客战绩合并 → 退出后再次扫码同步；无页面/控制台错误；
  - 持久化：重启后端进程后同一账号仍从 SQLite 读回战绩与最佳成绩。
- 旧回归（本轮改动后重跑）：`test_core` 31/31、`test_skills` 16/16、`test_guess` 14/14、`test_conflicts` 16/16、`test_immortal` 14/14、`test_revive` 23/23、`test_matrix` 50 项、`test_ipad` 10/10、`test_soak` 720 循环通过，页面错误 0。`test_ipad` 短按用例改用 `page.touchscreen.tap` 消除无头 CDP 往返把合成短按拖过 450ms 长按阈值的测试夹具抖动（连续 3 次 10/10），未修改产品触屏逻辑。

---

## 1. 上一轮交付概览（性能优化与起死回生修订）

| 项目 | 内容 |
|---|---|
| 交付 HTML | `index.html`（单文件，可直接在浏览器打开；上一轮版本曾名 `neon-minesweeper.html`） |
| 原始基准（文件 1，未修改） | 4,636 行 / 230,698 字节 / SHA-256 `9ed1e0160ef3513e8c2e11a828cbaa51c273333f94adafa89a7e1ee43aaad054` |
| 最终优化版（本次修订后） | **5,812 行 / 277,941 字节 / SHA-256 `dd7c6ce0879d13fb2f875c2b3061caa066ed09d1df0d6761fe3409c3cb880bf1`** |
| 代码差异 | 65 个差异块；新增 1,502 行、删除 346 行（`tests/final_diff.patch`，2,623 行） |
| 保留规则 | 五档难度、五档棋盘（含 100×50 极端 XXL）、普通模式无猜可解、技能模式、雷区爆破 I/II/III、无伤猜测、不死之身、横扫千军 I/II、起死回生触发规则与原有霓虹特效全部保留 |
| 线上状态 | 本轮没有覆盖旧线上应用，交付物为本地单文件 HTML 与本报告 |

### 本次最新修改摘要（起死回生反作弊与计数 Bug）

1. **隐藏进度条与充能值**：删除起死回生卡片中的 `.skill-meter`、`#reviveMeterLabel`、`#reviveProgressText`、`#reviveBar`；卡片不再显示“×N”“充能中 0/50”“可用 ×N”“已正确标出 N 个雷位”等任何数值或进度，也不显示“已就绪”高亮/解锁动画。
2. **杜绝通过充能反馈反推雷位**：`registerCorrectFlag` 充能时不再弹提示、播充能音效、闪屏、飘卡火花或写可见日志；开局前已插旗的雷首击后只静默补计，不再 toast 提示“检测到 N 个正确旗标”；被动复活与复活结束的日志、屏幕字幕、toast 均移除“剩余 ×N”。
3. **修复“同一雷位取消插旗后再插旗仍加充能”**：为每个格子新增 `reviveCounted` 标记；首次正确插旗时同时写入 `c.reviveCounted = true` 与 `S.revive.credited.add(idx)`，取消插旗只切换 `c.flagged`，不会清除计入标记；再次插旗直接跳过，不增加进度或充能。新开局重建格子对象时标记归零，因此同一雷位每局最多贡献 1 次。
4. **规则说明同步**：规则弹窗写明“取消旗帜后再次插旗不会重复计数；不显示充能进度、统计条、可用次数或已就绪状态，充能时也不提供声光文字提示”。

## 2. 修改前后性能对比（最新一轮实测）

测试环境：Linux 云主机无头 Chromium 146，视口 1440×900，Playwright 驱动。最终 `bench_out/` 为同一轮原始基准与最终 HTML 的实测单次采样。测试期间主机负载有明显波动（同一基准不同轮次可相差数倍），因此大比例差异（横扫布局次数、结构性候选校验、Canvas 光环样式重算）比小毫秒数更可信；小数值仅作本次日志原样记录。

| 场景 | 修改前实测 | 修改后实测 | 结论 |
|---|---:|---:|---|
| 极端 100×50「横扫千军 II」执行耗时（`bench_sweep`） | 1,199.3 ms | **250.4 ms** | 约 4.8× 加速 |
| 同上：LayoutCount / RecalcStyleCount | 145 / 160 | **6 / 10** | 布局与样式重算次数下降约 94%–96% |
| 同上：LayoutDuration / RecalcStyleDuration | 1.0813 s / 0.4515 s | **0.2122 s / 0.4521 s** | 布局耗时下降约 80%；样式重算耗时基本持平 |
| 极端 5000 格「不死之身」瞄准 2 s：RecalcStyleDuration（`bench_immortal`） | 1.1030 s | **0.0955 s** | 下降约 **91.3%** |
| 同上：TaskDuration（2 s 窗口） | 1.7331 s | **0.6498 s** | 下降约 **62.5%** |
| 同上：ScriptDuration / LayoutDuration / rAF 次数 | 0.0148 s / 0.0848 s / 2 | 0.0583 s / 0.0963 s / 4 | 共享 Canvas 带来少量脚本与建布开销，换掉 5,000 个 CSS 动画，总任务耗时仍明显下降 |
| 5000 格 `analyzeGuess`（结构化极端盘，5 次平均，`bench_guess`） | 285.3 ms（57.06 ms/次） | **47.1 ms（9.42 ms/次）** | 约 6.1× 加速 |
| 同上：推断安全格 / 推断雷数 | 78 / 115 | **1,509 / 330** | 修复 0 约束与组合推理后解出更多确定性格 |
| 5000 格 `analyzeGuess`（`bench_baseline` 连算 20 次） | 26.7 ms | **19.1 ms** | 本次单次采样下降约 28% |
| 3661 秒计时显示 | `999` | **`01:01:01`** | 999 秒截断已修复 |
| 普通 9×9 / 16×16 首击（`bench_baseline`） | 270.1 ms / 25.6 ms | 184.5 ms / 15.5 ms | 随机布雷导致高波动，仅作本次采样记录 |
| 极端技能模式首击状态（`bench_baseline`） | `playing`，已揭开 28 格 | `playing`，已揭开 104 格 | 均为 955 雷 / 5000 格，无页错 |
| Ctrl+滚轮缩放 | 1 → 1.25 | 1 → 1.25 | 保持单步缩放 |
| 60 分钟加速耐久：720 个混合循环 | — | **平均 96.37 ms / 最慢 471.5 ms** | 本次主机偏慢仍通过，最慢单循环低于 2,500 ms 阈值；前一轮曾为 50.83 / 248.1 ms |
| 耐久：JS 堆内存（起点→中点→终点） | — | 2.80 → 3.10 → 3.19 MB | 无持续线性增长 |
| 耐久：DOM 节点（起点→中点→终点） | — | 1,627 → 1,673 → 1,832 | 有波动但无持续线性增长 |
| 耐久：监听器 / 文档 / 页面错误 | — | 57 / 57 / 57，1 / 1 / 1，`[]` | 无新增监听器或页面错误 |
| 耐久结束残留 | — | `sweep-pop=0`、`blast-pop=0`、`just-open=0`、`rebirth-tile=0`、`confetti=0`、`fxParticles/Rings/Beams=0`、`auraActive=false`、`reviveTimer=0` | 动画类、粒子、光环、复活计时器全部归零 |

### 2.1 `bench_gen` 初始布雷/首击耗时（最新一轮 15 次采样，全部 `ok:true`、`errors []`）

| 难度 / 尺寸 | 修改前三次（ms） | 修改后三次（ms） |
|---|---:|---:|
| easy / M（9×9） | 232.2 / 4.3 / 14.5 | 170.6 / 2.9 / 1.2 |
| mid / L | 21.9 / 31.1 / 9.5 | 7.4 / 5.3 / 1.8 |
| hell / XXL（100×50） | 1,609.3 / 635.6 / **5,963.5** | 1,921.5 / 372.1 / 1,654.7 |
| easy / XXL | 38.0 / 20.1 / 37.7 | 21.4 / 38.1 / 21.5 |
| mid / XXL | 19.0 / 108.2 / 35.1 | 28.4 / 167.3 / 42.2 |

极端困难 XXL 仍是耗时最高的配置，单次受随机重掷次数和主机负载影响极大（本轮基准最高 5,963.5 ms，修改后最高 1,921.5 ms，中位数约 1,609 vs 1,655 ms）。因此**不宣称普通模式布雷整体提速**；未拆 Web Worker，同步首击卡顿仍是已知风险（§7）。

## 3. 本次起死回生修订（反作弊与重复计数 Bug）

| 要求 | 最终实现 | 最终代码位置 | 验证 |
|---|---|---|---|
| 不得显示进度条 | 删除起死回生卡片 `.skill-meter` 整块（进度标签、进度文本、进度条轨道与填充均不存在于 DOM） | HTML 卡片 L1439–1451；元素映射 L1930 已移除 `reviveMeterLabel`/`reviveProgressText`/`reviveBar` | `test_revive` 断言 `#reviveCard .skill-meter`、`#reviveBar`、`#reviveProgressText`、`#reviveMeterLabel` 均不存在 |
| 不得显示充能值 | 卡片底部固定为“正确标旗自动积蓄 · 进度与次数隐藏”；按钮文字只有状态（等待开局 / 被动待命 / 复活中… / 对局结束），不拼接 `×N` 或 `progress/50`；移除 `is-ready` 高亮、`revive-unlock` 动画与 `.skill-btn.ready` 金色充能态 | `updateSkillUI` L4620–4638；CSS L705–706、L723–724、L789–790 | `test_revive` 对开始、单旗、取消、再插旗、49、50、100 旗及复活中/结束后检查卡片文本不匹配 `×数字 / n/50 / 充能中 / 可用× / 已正确标出 / 已复活 / 被动守护× / 剩余×`，且 `is-ready` 始终为 false |
| 不得通过充能反馈反推雷位 | 充能时不弹 toast、不播 `reviveCharge` 音效、不闪屏、不飘卡粒子、不加 `revive-unlock`、不写“充能 +N（当前 ×N）”日志；开局前已插旗雷首击后只静默计入，不提示正确旗标数量 | `registerCorrectFlag` L3487–3504；`startRoundWithFirstClick` 静默补计 L3403–3407 | `test_revive` 断言第 49→50 个旗标前后卡片 class、按钮文字、footer、日志长度、toast 数量与文本完全一致 |
| 复活过程不泄露剩余次数 | 复活触发日志、全屏字幕、复活结束日志与 toast 均不含“剩余 ×N”；字幕固定为“生命重启 · 2 秒后继续扫雷” | `tryPassiveRevive` L3506–3534；`finishRevive` L3536–3548 | `test_revive` 断言 overlay 字幕、日志、结束 toast 均无 `×`/`剩余`，且两次叠加复活过程一致 |
| 一个雷只能加一次充能 | 格子新增 `reviveCounted:false`；首次正确插旗同时写 `c.reviveCounted=true` 与 `rv.credited.add(idx)`；取消插旗只改 `c.flagged`，不清除计入标记；重插直接 return false | 格子初始化 L2707；`registerCorrectFlag` L3487–3504；新局重建格子 L2692–2718 | `test_revive` 专项回归：第 1 次插旗进度 0→1；取消后仍为 1；再次插旗仍为 1、充能 0、`credited` 仍为 1；第 50 个雷充能后取消再插仍为 1 次充能、进度 0；下一批 50 个独立雷才叠加到 2 |
| 规则说明同步 | 规则弹窗写明单雷单次、取消后重插不重复计数、隐藏进度/次数/就绪状态且充能无声光提示 | 规则弹窗 L1538 | 静态核对 |
| 内部状态保留 | `S.revive.charges / flagProgress / correctFlags / credited` 仅作内部逻辑与自动化验收使用，界面不读取展示 | 状态 L1652；新局重置 L2717 | `test_revive` 内部数值断言 |

## 4. 其余优化与代码位置索引

以下行号均指上一轮最终版 HTML（5,812 行，现已统一规范为 `index.html`）。

### 4.1 求解器与无猜布雷

| 模块 | 最终代码位置 | 内容 | 验证 |
|---|---|---|---|
| 常量配置 | `DIFFS` L1606、`SIZES` L1614、`SKILL_DIFFS` L1621、`ZOOM_STEPS` L1622、`IMMORTAL_NEED` L1623、`REVIVE_FLAG_NEED` L1624、`BOOM_UPGRADE_PENALTY` L1626、`BOOM_TIERS` L1627 | 难度、尺寸、爆破门槛/升级惩罚、复活旗标数等保持原值 | 矩阵/技能/复活测试 |
| 已翻开数字 0 约束 | `analyzeGuess` L3930；`zeroRevealed` L3937–3955；约束构建 L3959–3985 | 修正“已翻开 0 但邻格仍未知”被漏掉导致把 0 已确定的安全格误报为 A/B；0 以 `rem=0` 参与基础/子集/全局/组合推理与候选校验 | `test_guess` 14/14、`verify_guess_exact` 242 盘 0 错 |
| 组合推理 | `comboScratch` L3056；`inferByCombination` L3064；常量 L3065 | 约束分量上限 32 条约束（≤12 变量），节点上限 8,000、解数上限 4,096；超限保守跳过 | `test_guess`、`verify_guess_exact` |
| 候选 A/B 可满足性校验器 | `createGuessCandidateChecker` L3602–3928；候选扫描 L4091–4118 | 惰性构建 CSP：约束连通分量；小分量（≤12 变量且 ≤32 约束）`exactCounts` L3682 精确枚举可行雷数位图；全小分量时 `initGlobalExact` L3761–3778 用 BigInt 卷积求其余分量集合；`feasible` L3887–3902 将自由未知格 `0..freeUnknown` 按区间位掩码判断；大分量 `localCheck` L3783 传播 + 有界 DFS（`DFS_NODES=220` L3782），超限用传播区间与其余分量界回退 | `verify_candidates` 1,008 例、`verify_bench_guess`、`stress_guess`、`verify_stress_cand`（边界见 §7） |
| 大自由未知格位图性能修复 | `initGlobalExact` L3761–3778；`feasible` L3887–3902 | 旧实现为 `0..freeUnknown` 逐位构造 BigInt `freeMask`，5000 格首击后 `freeUnknown≈4,900` 产生约 0.39 s 卡顿；现按候选实现计算 `othersMask` 并在 `[o-freeUnknown,o]` 区间一次位掩码判断 | 剖析日志：单次首击最慢样本 436.9 ms → 51.7 ms；`test_soak` 720 循环通过 |
| 揭格洪泛 | `revealFrom` L3412 | `Set` 改为 `Uint8Array seen` | 核心/技能/矩阵测试 |
| 普通模式无猜布雷 | `randomMineLayout` L2983、`trySolidBlockLayout` L3328、`placeMines` L3366、`startRoundWithFirstClick` L3439、`isNoGuessSolvable` L3152 | 600 次有限随机重掷 + 确定性实心雷块兜底，两者都走同一个无猜验证；全失败恢复 `ready` 并提示，不交付未验证棋盘 | `test_matrix` 50/50（五难度×五尺寸） |
| 求解暂存区/几何缓存 | `solverScratch` L3006、`geometryCache`/`buildGeometry` L1760–1761 | TypedArray 复用、按行列缓存邻接表与 3×3 安全区 | 矩阵/技能/耐久 |

### 4.2 渲染、性能与交互

| 模块 | 最终代码位置 | 内容 | 验证 |
|---|---|---|---|
| 不死之身 5000 格呼吸光环 | CSS L551–559；`#immortalFxCanvas` L1329；`ImmortalAura` L2474–2689（`buildSprite` L2511、`rebuildSprites` L2551、`draw` L2584、`stop` L2643、`sync` L2650） | 5000 个格子的 CSS 无限动画改为单个共享 Canvas 只绘制视口内未揭开格；低/高精灵保留原 1.35 s 周期、缓动和颜色；DPR 变化重建、隐藏页暂停 | `test_immortal` 14/14；§5 相位锁定视觉对照 |
| Canvas 粒子引擎 | `const FX` L2063–2457（`MAX_DPR` L2073、`scheduleResize` L2103、`resize` L2107、`loop` L2217、`clear` L2321、`floatText` L2343） | 单 Canvas + 对象池；脏矩形清除；420 万像素 DPR 预算；resize 合并 rAF；隐藏页暂停；空队列停 rAF；浮字集中清理；粒子/光束/复活参数保持原样 | `test_conflicts` 16/16、`test_soak`；§5 |
| 批量揭格/爆破/横扫动画 | `clearBoardAnimations` L5187、`applyOpenAnimations` L5209、`applyBoomFx` L5235、`applySweepFx` L5265 | 去掉逐格 `setTimeout` 和循环内 `offsetWidth` 强制布局；每批 class 操作合并；清扫/爆破各一个清理定时器；重开/连发/失败统一取消上一批 | `test_skills` 16/16、`test_conflicts` 16/16、`bench_sweep` |
| 技能状态与升级/复活规则 | `registerCorrectFlag` L3487、`tryPassiveRevive` L3506、`finishRevive` L3536、`detectClosedRectangleOpening` L3551、`grantImmortalByRect` L3576；`onBoomUpgrade` L4759、`executeBoom` L4796、`executeSweep` L4871 | 雷区爆破 I/II/III、横扫千军 I/II、无伤猜测、不死之身（20 次安全点击 / 闭合矩形开局双次数）、起死回生（困难/地狱+极端 XXL，每 50 个正确旗标 +1，可叠加）规则原样保留 | `test_skills` 16/16、`test_immortal` 14/14、`test_revive` 23/23 |
| 已知雷数与 HUD | `countKnownMines` L1791、`countFlags` L1797、`countRevealedCells/Mines` L1798–1799、`lose` L5145 | 失败时引爆雷按 `revealed && mine` 统计，HUD 与结算一致 | `test_core` 31/31 |
| 计时器 | `formatTime` L1671、`startTimer` L2947、`freezeTimer` L2953、`paintTimer` L2960 | 移除 999 秒上限，≥1 小时显示 `HH:MM:SS`；后台按真实时间累计，胜负冻结，新局清零 | `test_core`、`test_conflicts`、`bench_baseline` |
| 唯一滚轮监听 | `bindEvents` L5609，`window.addEventListener('wheel')` L5659 | 删除重复 wheel 监听；仅棋盘区域 Ctrl/⌘+滚轮阻止默认并单步 `zoomStep` | `test_core` 5 项 |
| 缩放/平移滚动条 | `schedulePanRails` L2790、`syncPanRails` L2794、`fitBoard` L2822、`zoomStep` L2882 | 滚动条同步合并 rAF、位置计算缓存，减少平移中的 DOM 写入 | `test_ipad` 10/10 |
| 触控长按与延迟 click | `suppressNextBoardClick` L5408、`clearBoardClickSuppress` L5415、`bindBoardTouchGestures` L5420（`touchstart` L5489、`touchmove` L5535、`touchend` L5567、`touchcancel` L5590） | 长按插旗后的延迟 click 抑制由下一次单指 `touchstart`、真正消费的 click 或 `touchend` 后 450 ms 释放；保留 450/560 ms 长按阈值、双指手势与短点揭格 | `test_ipad` 10/10（合成 TouchEvent） |
| 标记模式与技能互斥 | `onToggleFlagMode` L5385、`clearTransientFx` L2733、`startNewGame` L2692、`afterBoardChange` L5309 | 标记模式禁止发动/瞄准技能；技能瞄准中禁止进入标记模式；Esc/切配置/重开清理 armed、预览、动画和粒子 | `test_conflicts` 16/16 |
| 面板与存储 | `setText` L1670、`bestCache` L1802、`updateConfigUI` L4373、`syncCells` L4187、`syncAll` L4295、`updateSkillUI` L4405 | 文本相等跳过写入；配置/最佳成绩仅必要变化更新；格子 DOM 签名跳过未变节点；起死回生仅更新静态隐藏文案 | 各回归套件 |
| 公开调试/验收入口 | `window.NeonMines` L5765 起 | 只读暴露求解/布雷/计时/特效/复活函数，供自动化验证，不改变玩法 | 全部自动化脚本 |

## 5. 动画视觉对照（实测截图 + 逐像素统计）

对照方式：同一视口分别加载原始基准与最终 HTML，在相同棋盘/技能状态下截图后逐像素比较。脚本 `tests/visual_compare.js`、`tests/imm_cmp.js`，总览图 `tests/vis_out/contact_all.png`。本次已在最终 HTML 上重跑。

| 特效 | 对照时刻 | 平均通道差（0–255） | 差值 >12 的像素占比 | 结论 |
|---|---|---:|---:|---|
| 雷区爆破 I | 发动后 350 ms | 2.38 | 3.4% | 冲击波、三色粒子、浮字保留 |
| 横扫千军 II | 发动后 360 ms | 3.09 | 4.2% | 十字光束、多层环、沿线粒子保留 |
| 无伤猜测锁定 | 锁定后 80 ms | 0.00 | 0.0% | 完全一致 |
| 不死之身（自然截图，参考） | 发动后 320 ms | 5.46 | 21.2% | 无头环境 rAF 节流导致采样相位不同，仅作参考 |
| 不死之身（相位锁定） | 0 / 337.5 / 675 / 1012.5 ms | 2.53 / 3.70 / 4.68 / 3.70 | 14.4% / 14.4% / 17.7% / 14.4% | 颜色、内环、外发光与 1.35 s 节奏一致；差异集中在抗锯齿与高斯光晕尾部 |
| 不死之身踩雷重生 | 触发后 380 ms | 2.91 | 9.9% | 重生环、粒子、全屏滤镜与抖动保留 |
| 起死回生 | 触发后 380 ms | 0.81 | 2.3% | 2 秒全屏红闪与居中两行红字保留 |

视觉结论是“特效未削减、状态一致”，不是逐像素完全相同；唯一实现替换是不死之身呼吸由 5000 个 CSS 动画改为共享 Canvas 精灵。起死回生的变化只在卡片/文案的隐藏信息处理，不改变全屏红闪与大字特效。

## 6. 测试覆盖与结果（最终版实际执行）

最终日志位于 `tests/final_logs/`，均针对当前 SHA-256 `dd7c6ce0…` 的 HTML 重新运行。

### 6.1 功能回归

| 测试套件 | 结果 | 主要覆盖 |
|---|---:|---|
| `test_core.js` | **31 / 31** | 计时格式/冻结、失败已确认雷数与结算一致、Ctrl+滚轮单步、普通滚轮不缩放、右键插旗、F/标记模式 |
| `test_skills.js` | **16 / 16** | 爆破 I/II/III 的 3×3/5×5/7×7 与充能门槛、升级/不升级分支、横扫 I 整行、II 十字、连续爆破 III、重开清理 |
| `test_guess.js` | **14 / 14** | 真二选一识别、A/B 标记、不重复计数、视觉重绘不重解、无伤/踩雷无伤、门槛 2→3→4、取消与切配置 |
| `test_revive.js` | **23 / 23** | 仅困难/地狱+极端 XXL；隐藏进度条/充能值/就绪高亮；**同一雷位取消再插旗不重复充能**；错误旗标不计数；49→50 静默充能（UI/日志/toast 不变）；100 旗叠加内部 2 次；被动复活 2 秒红闪与原文大字；字幕/日志/toast 无剩余次数；输入锁、清理、重开、技能互斥 |
| `test_conflicts.js` | **16 / 16** | Esc 取消、标记/技能互斥、切配置重开、连续特效共用单 rAF、隐藏页暂停/恢复、DPR 预算、后台计时追赶 |
| `test_immortal.js` | **14 / 14** | 20 次连续安全点击充能、闭合矩形开局 2 次、消耗后再充能、5000 格光环停止/清理 |
| `test_matrix.js` | **50 / 50** | 五难度 × 五尺寸（含 100×50）普通模式首击安全、无猜可解、UI 一致、无横向溢出；技能模式首击与起死回生卡显隐 |
| `test_ipad.js` | **10 / 10** | 1024×768 / 768×1024 布局；双指缩放、双指平移、单指平移、滚动条拖动、450/560 ms 长按插旗、短点揭格 |
| 合计 | **174 项断言通过** | 页面错误 0 |
| `test_soak.js` | **通过（720 循环）** | 虚拟 60 分钟（30+30 分钟加速）；混合普通/技能/极端棋盘/技能连发/复活/缩放平移/新局；本次：堆 2.80→3.10→3.19 MB、监听器恒定 57、文档 1、节点 1,627→1,673→1,832、平均 96.37 ms、最慢 471.5 ms、页面错误 `[]`、残留类/粒子/光环/复活计时器全部为 0 |

### 6.2 求解器附加校验（最终 HTML 重跑）

| 校验 | 最终结果 |
|---|---|
| `verify_guess_exact.js` | 8×8 盘面穷举比对：`tested=242`、`candCount=2`、`errors=[]` |
| `verify_candidates.js` | 1,008 例：`withCand=245`、`candOk=245`、`candBad=[]`、`candTimeout=0`；共推得 48,788 个确定性格，`infBad=[]`；`inconsistent=0`、`satInvalid=0`；独立 SAT 侧 `satTimeout=6`（表示独立校验器节点上限内未判定，游戏候选均经游戏校验器接受） |
| `verify_bench_guess.js` | 5000 格结构化盘候选 `{3200,3300}`：基准盘 SAT 38 节点；A=雷/B=安全 与 A=安全/B=雷 均 SAT（各 21 节点），确认真二选一 |
| `stress_guess.js` | 30 个 5000 格随机残局：`cand=26`、`incons=0`、总耗时 636.1 ms、平均 21.2 ms、最大 114.3 ms、`over50=4`、`over200=0` |
| `verify_stress_cand.js` | 对压力盘候选 `{36,136}`，独立 Node SAT 在 120,000 节点上限下对基准盘与两种 A/B 取向均 `timeout`；游戏校验器未报不一致，但未获完整独立证明（见 §7） |

### 6.3 测试夹具与脚本变更说明

- `test_guess.js`：旧人工 2×2“只剩两格未知”夹具在修复“已翻开 0 约束”后被正确推导为安全格而不再是候选；现改为真实可二选一 `left2`、`top2`、`top2b` 盘面，仍为 14/14。旧备份 `test_guess.js.bak`。
- `test_conflicts.js`：旧人工 2×2 猜测候选同样受 0 约束修复影响；现改为确定性 PRNG 搜索合法二选一盘面（≤600 次尝试），仍为 16/16。
- `test_revive.js`：按本次要求重写断言：移除对旧进度文本/充能数字/“剩余 ×N”的期待，新增“隐藏进度条与充能值”“49→50 静默充能”“单雷取消再插旗不重复计数”“复活过程无剩余次数”等断言；旧备份 `test_revive.js.bak`。

## 7. 尚未解决的问题与边界说明

1. **候选校验器对大混合分量的回退不是完整证明**：若连通分量变量数 >12 或约束数 >32，且局部 DFS 达到 220 节点上限，则用传播雷数区间与其余分量上下界求交决定接受 A/B 取向。1,008 例小/中盘与 26 个随机 5000 格候选均未误判，但压力盘 `{36,136}` 的独立 SAT 在 120,000 节点超时，超大混合分量的候选声音性没有形式化证明。
2. **极端困难 XXL 普通模式首击仍为同步主线程**：本轮 `bench_gen` 基准三次 1,609.3 / 635.6 / 5,963.5 ms，最终版 1,921.5 / 372.1 / 1,654.7 ms；受随机重掷与主机负载影响极大，最终版未稳定更快，且曾出现秒级卡顿。未拆 Web Worker。循环有 600 次硬上限、求解有组合上限、兜底有限，全部失败会恢复 `ready` 并提示重试，不会交付未验证棋盘。
3. **组合推理仍是保守的**：仅处理 ≤12 变量、≤32 约束的连通分量，节点上限 8,000、解数上限 4,096；更大的高阶联合逻辑会跳过，可能让普通模式拒绝部分实际可解棋盘并重掷。
4. **起死回生反作弊为界面/反馈级**：玩家可见 UI 不含进度条、进度文本、充能次数、就绪高亮、充能声光提示及复活剩余次数；但为自动化测试保留了 `window.NeonMines.state` 内部字段（`S.revive.charges/flagProgress`），打开 DevTools 读取运行时内存仍可查看，不是加密级反作弊。
5. **无真实 iPad / iOS Safari 硬件验证**：触控测试是 Chromium `hasTouch:true`、DPR 2、1024×768 / 768×1024 的合成 TouchEvent，不等于 iPadOS Safari 的真实手势竞争、惯性滚动与 GPU 帧率；开发中间版本曾出现一次单指拖动偶发失败（重跑通过），最终版本轮 10/10，未真机长时验证。
6. **60 分钟耐久是加速模拟**：720 个混合循环，本轮平均 96.37 ms、最慢 471.5 ms（主机偏慢；前一轮 50.83 / 248.1 ms），不是墙钟连续挂机 60 分钟，不覆盖真机热降频与系统级内存回收。
7. **没有 30×20 预设棋盘**：游戏规则固定五档尺寸，未为测试临时改预设；以 22×22、28×28 与 100×50 上下界覆盖。
8. **视觉并非逐像素相同**：Canvas 外发光是对 CSS `box-shadow` 的近似；相位锁定平均差 2.53–4.68、>12 像素占 14.4%–17.7%，肉眼检查颜色/亮度层次/节奏一致，但未做全平台逐像素一致性保证。
9. **音效未人工试听**：WebAudio 代码保持原样，自动化只确认不抛错，无头环境无法验证真实听感。
10. **动态 DPR 真机切换未硬件观测**：已实现 `matchMedia(resolution)` 监听与 DPR 2 模拟预算测试，但未在真实外接显示器/浏览器缩放过程中观测。
11. **性能基准为主机波动下的单次采样**：测试期间同一基准不同轮次相差数倍；§2 中未做多轮中位数，不能把单个毫秒数视为严格统计结论。

## 8. 实际测试 vs 仅静态检查

### 已实际测试（自动化执行，有最终日志）

- 功能回归：8 个套件共 174 项断言全部通过（`test_core` 31、`test_skills` 16、`test_guess` 14、`test_revive` 23、`test_conflicts` 16、`test_immortal` 14、`test_matrix` 50、`test_ipad` 10）。
- 起死回生专项：DOM 中无进度条/进度文本；开始→单旗→取消→重插→49→50→100 旗卡片文本与 class 不暴露充能；单雷取消再插旗不重复计数；50 旗静默充能（日志/toast/UI 不变）；复活字幕/日志/toast 无剩余次数；叠加消耗、输入锁、重开清理。
- 耐久：720 循环加速耐久通过，含极端 100×50 首击、爆破/横扫/复活/不死之身连发、缩放平移、新局清理、堆/节点/监听器/残留统计。
- 求解器：242 盘穷举比对、1,008 例独立 SAT 候选/推断核验、5000 格结构化盘双取向 SAT、30 个 5000 格随机残局压力测试、首击后单次耗时剖析。
- 视觉：6 项技能自然截图对照 + 不死之身 4 个固定相位截图对照（最终 HTML 重跑）。
- 性能：5 个基准脚本对原始版与最终版同轮重跑（`tests/bench_out/`）。
- 触控：Chromium 合成 TouchEvent 的双指缩放/平移、单指平移、滚动条拖动、长按插旗与短点揭格。
- 音效：仅验证 WebAudio 调用无异常（未试听）。

### 仅静态检查 / 未实测

- 真实 iPad、iPadOS Safari、Apple Pencil/触控板手势竞争与真机帧率/温度。
- 真实 60 分钟墙钟挂机；实际设备 GPU 性能与长时内存回收。
- 真实外接显示器切换或浏览器缩放时的动态 DPR 硬件路径。
- 真实音频听感与设备兼容性。
- 超大混合分量候选校验器的完整 SAT 证明（220 节点以上回退路径为静态审查 + 抽样压力测试，存在 §7 所述理论边界）。
- 30×20 精确棋盘（无此预设）。
- 极端盘同步布雷在低端移动设备上的最坏延迟（仅桌面无头 Chromium 采样）。
- DevTools/脚本直接读取 `window.NeonMines.state` 的防作弊（未做加密/混淆，仅隐藏全部用户可见 UI 与反馈）。

## 9. 证据文件与复现命令

- 最终 HTML：`/home/user/Doubao/chats/38461852353862402/index.html`
- 本报告：`/home/user/Doubao/chats/38461852353862402/neon-minesweeper-优化报告.md`
- 差异补丁：`tests/final_diff.patch`
- 测试日志：`tests/final_logs/`（`test_*.log`、`verify_*.log`、`stress_guess.log`、`visual_compare.log`、`first_click_profile_*.log`）
- 基准数据：`tests/bench_out/`
- 视觉截图与指标：`tests/vis_out/`

```bash
cd /home/user/.doubao/agent_mode/workspace/.sessions/38461852353862402/agents/m_0cwrfz6jzUX/tests
node test_core.js && node test_skills.js && node test_guess.js && node test_revive.js
node test_conflicts.js && node test_immortal.js && node test_matrix.js && node test_ipad.js
node test_soak.js
node verify_guess_exact.js && node verify_candidates.js && node verify_bench_guess.js && node stress_guess.js
node visual_compare.js && node imm_cmp.js
node bench_baseline.js /path/to/base.html && node bench_baseline.js /path/to/new.html
node bench_guess.js /path/to/base.html && node bench_guess.js /path/to/new.html
node bench_sweep.js /path/to/base.html && node bench_sweep.js /path/to/new.html
node bench_immortal.js /path/to/base.html && node bench_immortal.js /path/to/new.html
node bench_gen.js /path/to/base.html && node bench_gen.js /path/to/new.html
```