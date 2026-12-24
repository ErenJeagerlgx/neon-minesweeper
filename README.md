# 霓虹雷区 NEON MINESWEEPER · 中英双语 · 微信扫码登录与战绩同步

本项目在原单文件扫雷游戏上增加了 **中文 / English 即时切换的全英文界面**、**微信扫码登录、微信昵称/头像展示、服务端 SQLite 战绩持久化、退出后再次登录同步、离线队列补传**。后端 `server.js` 零第三方依赖，只使用 Node.js 内置模块（`node:http`、`node:sqlite`、`node:crypto`、`fetch`）。

> **先说明真实边界（很重要）**
> - 本项目已在本地用真实 `server.js` + 真实 Chromium 浏览器完成游玩、演示登录、上传、重启持久化、离线补传验收；自动化测试中的「真实微信 OAuth 协议路径」使用**本地 Mock 微信 API** 验证，**没有**使用真实微信开放平台 `AppID/AppSecret`，**没有**完成真机微信扫码。
> - 本交付**没有部署到公网服务器**，也**没有**购买/配置 HTTPS 域名。运行时使用的 `data/neon-minesweeper.sqlite` 是**运行 `server.js` 这台机器上的本地 SQLite**，不是公网云端数据库；只有把它部署到公网服务器并持久化保存后，才具备真正的跨设备同步能力。
> - 当前版本号 `3.2.0`（规范入口 `index.html`，新增 3.2.0 中英双语界面），详细修复见 `修复记录.md`，验收证据见 `验收报告.md`，上线步骤见 `生产部署清单.md`。

## 一、交付文件

| 文件 | 用途 |
|---|---|
| `index.html` | **规范入口**，完整游戏前端（原有全部玩法/技能/性能优化保留；顶栏新增语言选择「中文 / English」、账号按钮、登录/演示弹窗、个人资料、战绩弹窗、离线队列与同步逻辑；Orbitron 字体已内嵌，直接用浏览器打开也可离线玩单机） |
| `server.js` | 后端：托管 `index.html`、微信 OAuth、演示登录、会话 Cookie、SQLite 存储与同步 API；按 `neon_lang` Cookie 返回对应语言的 OAuth 提示页、回调桥接页、API 提示与演示昵称；启动时检查 `index.html` 是否存在 |
| `package.json` | `npm start` / `npm run check` / `npm run verify` 与 Node 版本要求 |
| `.env.example` | 环境变量模板（复制为 `.env` 使用） |
| `scripts/selfcheck.js` | 零第三方依赖自检：在临时目录真实启动 `server.js`，验证后端关键流程（约 40 项断言） |
| `README.md` | 本文件：启动、功能、存储边界、安全、常见问题 |
| `修复记录.md` | 本轮逐项修复内容与原因（文件名、安全、校验、文档） |
| `验收报告.md` | 实际验收结果，明确区分真实运行、自动化、模拟与未完成项 |
| `生产部署清单.md` | 将来真正上线需要的账号、凭证、域名、服务器资源与上线检查 |
| `验收证据/` | 自检/安全专项/Mock 微信 E2E/真实运行验收日志与关键截图（验收留档，不参与运行） |
| `neon-minesweeper-优化报告.md` | 上一轮性能优化及微信功能实现记录（历史存档） |
| `data/neon-minesweeper.sqlite` | **首次启动自动生成**的本地 SQLite 数据文件（不要提交、不要手动放进静态目录） |

> 请从交付 **ZIP 完整解压**后使用整个文件夹，保持 `index.html` 与 `server.js` 同目录，**不要重命名 HTML 或单独搬移某个文件**。
> 上一轮收到 `neon-minesweeper 3.html` 是因为浏览器重复下载时自动追加编号，而旧 `server.js` 写死查找 `neon-minesweeper.html`，导致首页 500。本轮已统一规范为 `index.html`，并在启动时做 fail-fast 检查。

## 二、环境要求

- **Node.js ≥ 22.5**（使用内置 `node:sqlite`；本次验证版本 `v22.24.0`）
- 无需执行 `npm install`，无任何第三方运行时依赖
- 现代浏览器（Chrome / Edge / Safari / Firefox 等）

某些 Node 版本加载 `node:sqlite` 时会打印一行 `ExperimentalWarning: SQLite is an experimental feature`，这是 Node 的提示，不影响运行。

## 三、快速开始（本地演示模式）

1. 解压整个项目 ZIP，进入包含 `index.html`、`server.js` 的文件夹。
2. 复制配置并修改：

   **macOS / Linux**
   ```bash
   cp .env.example .env
   # 用编辑器打开 .env，确认：
   # HOST=127.0.0.1
   # PORT=3000
   # PUBLIC_ORIGIN=http://localhost:3000
   # ALLOW_DEMO_LOGIN=1
   npm start
   ```

   **Windows PowerShell**
   ```powershell
   Copy-Item .env.example .env
   # 用记事本打开 .env，设置 ALLOW_DEMO_LOGIN=1，其余默认即可
   npm start
   ```

   也可以不用 `.env`，直接临时传环境变量（macOS/Linux 示例）：
   ```bash
   ALLOW_DEMO_LOGIN=1 PUBLIC_ORIGIN=http://localhost:3000 PORT=3000 node server.js
   ```

3. 终端出现类似输出即启动成功：
   ```
   [neon-cloud] listening on http://127.0.0.1:3000
   [neon-cloud] origin=http://localhost:3000 storage=.../data/neon-minesweeper.sqlite wechat=not-configured demo=on
   ```
4. 浏览器打开 **`http://localhost:3000`**。

> **地址必须与 `PUBLIC_ORIGIN` 完全一致**（协议 + 主机 + 端口）。若 `.env` 写的是 `http://localhost:3000`，就请访问 `http://localhost:3000`，不要混用 `http://127.0.0.1:3000`，否则演示登录的同源校验会返回 `403 bad_origin`。反过来若设置 `PUBLIC_ORIGIN=http://127.0.0.1:3000`，就访问 `127.0.0.1` 这个地址。

5. 体验流程：
   1. 先以游客玩一局（产生本机游客记录/最佳成绩）。
   2. 点击右上角「微信扫码登录」→ 点击「模拟微信扫码授权」（演示登录按钮）。
   3. 顶栏与弹窗显示演示账号「微信体验用户」的头像与昵称，刚才的游客战绩自动合并上传到服务端 SQLite。
   4. 再玩几局（胜利/踩雷）会自动上传；点击「战绩」查看同步的最佳成绩与最近对局。
   5. 退出登录 → 再次演示登录，战绩与最佳成绩会从服务端 SQLite 重新拉回。
   6. 可在项目目录运行 `npm run verify` 做一次零依赖自检（使用临时数据目录，不会动你的 `data/`）。

### 本地数据与重置

- 默认数据文件：`./data/neon-minesweeper.sqlite`（可用 `.env` 中 `DATA_DIR` 修改目录）。
- 停止服务后删除 `data/` 文件夹即可清空全部本地账号/会话/战绩；下次启动自动重建空库。
- 备份：停止服务后复制整个 `data/` 目录（包含 `.sqlite`、可能存在的 `-wal` / `-shm` 文件）。

## 四、三层存储边界（localStorage / 本地 SQLite / 公网云端数据库）

| 层次 | 实际位置 | 保存内容 | 生命周期/跨设备含义 |
|---|---|---|---|
| ① 浏览器 `localStorage` | 当前浏览器、当前站点 origin（如 `http://localhost:3000`） | 游客历史 `neon-minesweeper-history-v1`；游客最佳成绩 `neon-minesweeper-best-v1:<模式>:<难度>:<尺寸>`；登录过渡/游客最佳备份；按用户隔离的本地缓存/待上传队列/云缓存 | 清除浏览器站点数据、换浏览器或无痕模式即丢失；**不能跨设备** |
| ② 本地 Node + SQLite | 运行 `server.js` 的这台电脑上的 `data/neon-minesweeper.sqlite` | `users`（openid/昵称/头像）、`sessions`（仅 token 哈希）、`oauth_states`（state 哈希）、`login_tickets`（ticket 哈希）、`scores`、`bests` | 服务重启后仍在；同一台电脑/同一服务地址的浏览器可同步；**不是公网云数据库**。其他设备只有能访问这台机器的服务地址（局域网/VPN/端口转发）时才可能访问，不等于互联网跨设备云同步 |
| ③ 公网服务器云端数据库 | 把同一套 `server.js` 部署到公网服务器后，服务器上的 `data/neon-minesweeper.sqlite`（挂载持久化磁盘/云盘；将来也可替换为托管数据库） | 同 ② | 具备公网 HTTPS 域名 + 微信开放平台凭证 + 持久化存储后，任意设备用同一微信账号登录都从该服务器拉取/写入战绩，才是真正的跨设备云端同步。**本次交付没有完成这一层部署，也没有可用的公网地址** |

说明：
- 前端「云端」是同步功能的产品称呼；实际存储层级取决于你把 `server.js` 部署在哪里——本地运行就是 ②，公网部署后才是 ③。
- 演示登录固定使用同一个演示账号「微信体验用户」，所有演示访问共享同一份数据；它只用于本地体验，生产环境强制关闭。

## 五、功能说明

### 1. 微信扫码登录与账号展示
- 未登录弹窗调用 `GET /api/auth/wechat/url`，得到微信官方扫码地址（`https://open.weixin.qq.com/connect/qrconnect`，`scope=snsapi_login`，带一次性 `state`）。
- 手机微信扫码确认后，微信回调 `GET /api/auth/wechat/callback?code=...&state=...`：
  - 服务端校验并**原子消费** `state`（10 分钟有效、一次性、数据库只存 SHA-256）；
  - 用 `code` 调 `https://api.weixin.qq.com/sns/oauth2/access_token` 与 `/sns/userinfo`，获取 `openid/unionid/nickname/headimgurl`；
  - 签发一次性 `login_ticket`（2 分钟、数据库只存 SHA-256），通过同源桥接页跳转 `GET /api/auth/wechat/complete?ticket=...`；
  - 原子消费 ticket 后签发 30 天会话 Cookie `neon_sid`（`HttpOnly; SameSite=Lax; Path=/`，HTTPS 下带 `Secure`），跳回首页 `?wechat_login=success`。
- 顶栏账号按钮与账号弹窗显示微信头像、昵称、同步状态、总对局/胜利/胜率/最佳项；头像加载失败回退内置头像。前端通过 `textContent` 渲染昵称，服务端只允许 `https://` 头像或内置演示头像路径，拒绝 `javascript:` / `data:` 等协议。

### 2. 战绩同步规则
- 每局结束（胜利或失败）生成本局记录：`id`（客户端 UUID）、模式、难度、尺寸、结果、用时、游玩时间、棋盘行列/雷数、技能统计。
- 登录后通过 `POST /api/scores/sync`（批量）或 `POST /api/scores`（单条）上传；以 `(user_id, client_id)` 为幂等键，重复上传/重试不产生重复记录。
- 最佳成绩按 `(user, mode, difficulty, size)` 取最小值；最佳成绩只能被更小值刷新。
- 登录时自动合并登录前游客历史和本机最佳成绩；退出后恢复登录前的游客最佳成绩备份。
- 上传失败（断网、服务不可用、超时）时记录留在按用户隔离的 `pending` 待上传队列；恢复 `online`、页面重新可见（`visibilitychange`）或点击「立即同步」时重试；队列中的合法记录最终恰好补传一次。
- 直接双击 `index.html` 用 `file://` 打开时不会发起任何 `/api` 请求，单机游戏和游客本机记录仍可用，但无法登录/同步。

### 3. 服务端成绩校验（不信任客户端）
服务端对写入的每条记录校验并只存白名单字段：
- `mode ∈ {normal, skill}`、`difficulty ∈ {easy, junior, mid, hard, hell}`、`size ∈ {s, m, l, xl, xxl}`、`result ∈ {won, lost}`；
- **技能模式仅允许 `hard` / `hell`**；
- `rows / cols / mines` 必须与权威棋盘配置表完全一致（与前端 `getConfig()` 对照）：共 25 组配置，不接受自报数值；
- `elapsedSec` 为 `0 … 7 天` 的整数；`playedAt` 必须是 `2020-01-01` 之后且不超前当前时间 24 小时以上；
- 普通模式强制 `skills=null`；技能模式校验 `boomTier ∈ {I, II, III}`、各技能计数为非负整数且不超过 100000，爆破/横扫/无伤清除雷数不得超过该局总雷数，非 XXL 不允许 `reviveUsed > 0`；未知额外字段丢弃；
- 最佳成绩键必须是合法 `mode:difficulty:size` 配置且 `bestSec ∈ [0, 7 天]`，非法键/值忽略；
- 请求体 ≤ 2MB，单次同步 ≤ 1000 条；非法记录单条返回 400，批量中非法条目被跳过并计入 `skipped`。

> **校验能力边界**：服务端可以校验配置合法性、取值范围、幂等与用户隔离，但扫雷棋盘和用时由客户端上报，服务端没有内置扫雷引擎/回放证明，因此无法 100% 证明「确实玩了这局、确实用了这么久」。若要防顶级作弊/排行榜，需要服务端回放校验或可信对局证明，这超出本版本范围。

### 4. 安全设计摘要
- OAuth `state` 使用 `crypto.randomBytes(24)` 高熵随机数，10 分钟过期，一次性原子消费，数据库仅存 SHA-256。
- `login_ticket` 使用 `crypto.randomBytes(32)`，2 分钟过期，通过条件 `UPDATE ... WHERE used=0 AND expires_at>=now` 原子消费，防重放与并发双击；仅存 SHA-256。
- 会话令牌 32 字节随机、数据库仅存哈希、每次登录新签发；退出仅删除当前会话，多端会话相互独立。
- Cookie：`HttpOnly; SameSite=Lax; Path=/`，`PUBLIC_ORIGIN` 为 https 或请求 `X-Forwarded-Proto: https` 时强制 `Secure`（生产 HTTPS 下不能通过 `COOKIE_SECURE=0` 关闭）。
- 同源校验：带 `Origin` 的 POST 请求，其 host 必须匹配 `PUBLIC_ORIGIN`（未配置时匹配 `Host`，不信任 `X-Forwarded-Host`）；`Origin: null`、前缀伪造、跨站/他源均 403。非浏览器客户端不带 Origin 时允许调用 JSON API（会话仍受 Cookie 保护，且 `SameSite=Lax` 不随跨站 POST 发送 Cookie）。
- 未登录访问 `/api/scores` 返回 401；所有战绩查询只按当前 Cookie 会话用户查询，忽略任何 `user_id` 参数，多用户数据隔离。
- 静态服务只白名单 `/`、`/index.html`、`/favicon.ico` 与固定 API 路径，不提供通用静态目录，`/server.js`、`/data/*.sqlite`、路径穿越请求均 404。
- 所有 SQLite 查询使用参数化语句；昵称等文本清洗控制字符并限制长度；恶意昵称仅作为纯文本返回。
- 安全响应头：`X-Content-Type-Options: nosniff`、`Referrer-Policy`、`Permissions-Policy`、首页 CSP（`default-src 'self'`、`frame-src 'self' https://open.weixin.qq.com`、`frame-ancestors 'none'`、`object-src 'none'`、`base-uri 'self'`、`form-action 'self'` 等）。
- `WECHAT_APP_SECRET` 只在服务端环境变量/`.env` 中使用，从不下发前端，也不写入 API 响应/日志；`.env` 不应提交或分享。
- 演示登录：`ALLOW_DEMO_LOGIN=1` 仅本地体验；`NODE_ENV=production` 时即使设置了 `ALLOW_DEMO_LOGIN=1` 也被强制忽略，`/api/health` 显示 `demoLogin:false`，`POST /api/auth/demo` 返回 `403 demo_disabled`。

### 5. 中英双语界面（中文 / English）
- 顶栏最左侧提供语言下拉框 `#langSelect`（`中文` / `English`）；默认中文，保持原有界面与玩法不变。
- 选择 `English` 后**立即**切换为全英文界面：标题、HUD、棋盘工具栏、状态文字、玩法说明规则弹窗、设置/难度/尺寸选项、技能面板与技能说明、日志、全部 Toast 提示、结算弹窗、账号/登录/云端战绩弹窗、按钮 title / aria-label、棋盘格子无障碍标签、动态日志与浮动特效文字（`REBIRTH`、`REVIVE!`、`NO DAMAGE`、`SAFE` 等）以及「不死之身 / 起死回生」覆盖层标题与提示全部为英文；切回中文即时恢复。
- 语言偏好保存在 `localStorage['neon-minesweeper-lang-v1']` 与 Cookie `neon_lang=zh|en; Path=/; Max-Age=31536000; SameSite=Lax`，刷新或重新打开后保持所选语言；与登录状态、云端战绩互不影响。
- 服务端读取 `neon_lang` Cookie：英文模式下返回的 OAuth 错误页、回调桥接页、`/api/auth/wechat/url` 配置提示、演示登录昵称（`WeChat Demo User`）与 `/api/auth/demo` 禁用提示均为英文；未携带 Cookie 时保持中文，兼容旧调用。
- 切换语言时若账号弹窗处于未登录且已配置微信的状态，会清空并自动刷新二维码 iframe（拿到新的 `state`）；英文回调桥接页也可正常完成登录。实际登录后的微信昵称属于用户数据，不做翻译；腾讯官方授权页（`open.weixin.qq.com` 二维码页面，第三方域名）的显示语言由腾讯控制，不在本项目范围内。
- 移动端（390×844 / 360×800）英文顶栏已做紧凑布局，无横向溢出；中文移动端布局保持原样。

## 六、启用真实微信扫码登录（概要）

真实微信登录需要你自行具备（当前交付**不包含**、也**无法代为生成**）：
1. 微信开放平台（open.weixin.qq.com）已通过审核的「网站应用」及其 `AppID`、`AppSecret`；
2. 可公网访问、完成 ICP 备案的 `HTTPS` 域名，并在开放平台配置授权回调域；
3. 一台运行 `server.js` 的公网服务器 + 持久化磁盘（保存 `data/`）+ HTTPS 反向代理（Nginx/Caddy 等）。

满足后设置类似 `.env`：
```env
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
PUBLIC_ORIGIN=https://game.example.com
WECHAT_APP_ID=wx你的真实AppID
WECHAT_APP_SECRET=你的真实AppSecret
# 可选，留空默认 PUBLIC_ORIGIN + /api/auth/wechat/callback
# WECHAT_REDIRECT_URI=https://game.example.com/api/auth/wechat/callback
ALLOW_DEMO_LOGIN=0
```
并把反向代理设置为转发 `Host`、`X-Forwarded-Proto: https`，将 `https://game.example.com` 反代到 `http://127.0.0.1:3000`。详细账号、域名、服务器资源、备份与上线检查见 `生产部署清单.md`。

## 七、API 一览

| 方法与路径 | 说明 |
|---|---|
| `GET /`、`GET /index.html` | 返回完整游戏页面（200；`Cache-Control: no-store` + CSP） |
| `GET /api/health` | 健康检查：`{ok, storage:'sqlite', wechatConfigured, demoLogin}` |
| `GET /api/state` | 返回当前会话用户资料、最佳成绩、最近对局与统计；未登录返回 `authenticated:false` 与空数据 |
| `GET /api/auth/wechat/url` | 生成微信扫码地址（未配置凭证返回 503） |
| `GET /api/auth/wechat/callback` | 微信 OAuth 回调：校验 state → 换 token/userinfo → 发一次性 ticket → 302/iframe 桥接 |
| `GET /api/auth/wechat/complete` | 消费一次性 ticket → 设置会话 Cookie → 302 回首页 |
| `POST /api/auth/demo` | 本地演示登录（同源校验；生产环境禁用） |
| `POST /api/auth/logout` | 退出当前会话并清 Cookie |
| `GET /api/scores` | 需登录；返回当前用户快照（401 未登录） |
| `POST /api/scores` | 需登录 + 同源；上传单条记录（幂等） |
| `POST /api/scores/sync` | 需登录 + 同源；批量同步记录与最佳成绩（≤1000 条） |
| `GET /api/demo/avatar.svg` | 演示账号内置头像 SVG |

## 八、自检、测试与验收

- `npm run check`：`node --check` 语法检查 `server.js` 与 `scripts/selfcheck.js`。
- `npm run verify`：零依赖自检，在临时目录启动真实服务，覆盖首页 200、安全头、静态白名单/路径穿越 404、未登录 401、跨域 403、Cookie 属性、成绩上传/去重/伪造拦截、同步合并、重启持久化、退出失效、生产禁用演示、缺少 `index.html` 启动失败。
- 3.2.0 双语专项 `tests/test_i18n.js`：66/66 通过（服务端中英响应、静态/动态文案、规则弹窗、技能与特效英文、账号/战绩/结算弹窗、云端登录同步与重登恢复、切换语言刷新二维码、语言持久化、移动端 390/360 无横向溢出）；旧玩法回归与从 ZIP 解压后的真实运行验收全部重跑通过。
- 本轮完整证据见 `验收报告.md`，逐项修改说明见 `修复记录.md`。

## 九、常见问题

| 现象 | 原因与处理 |
|---|---|
| 首页 `/` 返回 500 或「index.html could not be read」 | `index.html` 不在 `server.js` 同目录。请重新完整解压项目 ZIP，不要单独改名或移动 HTML；现在缺入口时服务会启动阶段直接报错退出，而不是假健康运行 |
| 终端报「找不到前端入口文件」 | 同上；确保 `index.html` 与 `server.js` 位于同一层目录 |
| 弹窗里没有「模拟微信扫码授权」按钮 | `.env` 中 `ALLOW_DEMO_LOGIN=1` 未生效，或设置了 `NODE_ENV=production`（生产强制关闭演示）。本地体验请用 `NODE_ENV` 非 production 且 `ALLOW_DEMO_LOGIN=1` |
| 演示登录提示 `403 bad_origin` / 同步失败 | 浏览器地址与 `PUBLIC_ORIGIN` 的主机/端口不一致（如 `localhost` 与 `127.0.0.1` 混用）。统一二者后重试 |
| 端口被占用 `EADDRINUSE` | 修改 `.env` 的 `PORT`，并同步修改 `PUBLIC_ORIGIN` 中的端口 |
| 扫码报配置未就绪 / `wechat_not_configured` | 没有配置真实的 `WECHAT_APP_ID` / `WECHAT_APP_SECRET`。真实微信登录需要微信开放平台网站应用；本地演示请用演示登录 |
| 切换 English 后个别页面还是中文 | 本项目控制范围内已全英文；微信官方扫码授权页（`open.weixin.qq.com`）是腾讯第三方页面，语言由腾讯决定；登录后的微信昵称属于用户数据，原样显示不翻译。若看到本项目界面残留中文，请刷新页面确认版本为 3.2.0 并反馈截图 |
| 语言选择会丢吗 | 不会。保存在 `localStorage['neon-minesweeper-lang-v1']` 与 `neon_lang` Cookie 中，刷新/重新打开后保持；清除站点数据后恢复默认中文 |
| 页面显示「直接打开本地 HTML，无法连接云端」 | 你是用 `file://` 双击打开 `index.html` 的。若需登录/同步请 `npm start` 后通过 `http://localhost:3000` 访问；只用单机玩法可直接双击 |
| 测试时出现 `SQLite is an experimental feature` | Node 对内置 `node:sqlite` 的提示，不影响功能 |
| 换浏览器/清站点数据后没有游客记录 | `localStorage` 是浏览器本地数据，已清除则只能靠之前上传到服务端的账号记录恢复（登录同一账号后从 SQLite 拉回） |
| 本地服务重启后数据还在吗 | 在，只要 `data/neon-minesweeper.sqlite`（及 WAL 文件）未被删除；自检和真实运行验收均验证重启后会话与战绩保留 |
| 想从旧文件夹迁移 | 不要混用旧 `server.js` 与旧命名 HTML；用本轮 ZIP 解压得到的新文件夹替换，旧文件夹里的 `data/` 若要保留可复制到新文件夹（表结构兼容），否则新目录会新建空库 |