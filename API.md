# API 文档 · NEON MINESWEEPER 3.2.0（历史归档，当前 3.11.0 已迁移 Cloudflare Worker）

> **历史归档说明**：本文件只描述 3.2.0 的 Node.js `server.js` 旧接口，**不是当前生产契约**。当前 3.11.0 使用 Cloudflare Worker `/api/*` 与 D1，实际路由与数据结构以 `worker/index.js`、`worker/*.js`、`migrations/` 和 `ARCHITECTURE.md` 为准；API 路径保持兼容并在此基础上扩展了账号、同步 / 合并、云端未完成对局与管理接口。原文保留在 Git 历史与下方，仅作 3.2.0 → 3.3.0 迁移对照。
>
> 后端：`server.js`（单文件 Node.js HTTP 服务，零第三方依赖，需 Node.js ≥ 22.5）。
> 默认监听：`http://127.0.0.1:3000`（由 `HOST`、`PORT` 控制）。
> 前端与 API 同源部署；所有 JSON 响应默认带 `Cache-Control: no-store`。本文件描述 **3.2.0 现状**，即当前唯一实现的真实契约；迁移后必须保持兼容。

## 1. 通用约定

### 1.1 响应格式

- JSON 响应：`Content-Type: application/json; charset=utf-8`。
- 成功与失败均使用 JSON 字段 `ok: true | false`。
- 失败示例：`{ "ok": false, "error": "unauthorized" }`；部分错误附带 `message`（按语言 Cookie 返回中文或英文）。
- 安全响应头（所有响应）：`X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy: camera=(), microphone=(), geolocation=()`。
- HTML 响应（OAuth 页面）额外带：
  `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'`。

### 1.2 Cookie

| Cookie | 取值 | 属性 | 用途 |
|---|---|---|---|
| `neon_sid` | 会话 token（32 字节随机，服务端只存 SHA-256） | `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`（30 天）；在 `PUBLIC_ORIGIN` 为 https、请求为 https 或 `COOKIE_SECURE=1` 时附加 `Secure` | 登录态 |
| `neon_lang` | `zh` / `en` | 由前端 `document.cookie` 写入 | 仅影响服务端返回的提示、OAuth 错误页/桥接页、演示昵称；缺省 `zh`；不参与认证 |

### 1.3 同源校验（POST）

`POST` 接口若带 `Origin` 头，必须与 `PUBLIC_ORIGIN` 的 host 相同（配置了 `PUBLIC_ORIGIN` 时），否则与请求 `Host` 相同；无 `Origin` 视为非浏览器客户端放行。不通过统一返回 `403 { "ok": false, "error": "bad_origin" }`。

### 1.4 请求体限制

- 最大 `2 MB`（`MAX_BODY_BYTES = 2 * 1024 * 1024`），超过返回 `413 { "ok": false, "error": "payload_too_large" }`。
- 空请求体视为 `{}`；非法 JSON 返回 `400 { "ok": false, "error": "invalid_json" }`；JSON 不是对象（数组/字符串/数字/null）返回 `400 { "ok": false, "error": "invalid_json_object" }`。

### 1.5 枚举与配置值

| 字段 | 可选值 |
|---|---|
| `mode` | `normal`、`skill`（`skill` 仅允许 `difficulty` 为 `hard` / `hell`） |
| `difficulty` | `easy`、`junior`、`mid`、`hard`、`hell` |
| `size` | `s`、`m`、`l`、`xl`、`xxl` |
| `result` | `won`、`lost` |
| `boomTier` | `I`、`II`、`III` |

**权威棋盘配置（`BOARD_CONFIGS`，服务端拒绝不一致的 rows/cols/mines）**：

| difficulty \ size | s | m | l | xl | xxl |
|---|---|---|---|---|---|
| easy | 8×8 / 7 | 9×9 / 10 | 11×11 / 14 | 13×13 / 20 | 50×100 / 617 |
| junior | 10×10 / 14 | 12×12 / 20 | 14×14 / 29 | 17×17 / 39 | 50×100 / 694 |
| mid | 14×14 / 29 | 16×16 / 40 | 19×19 / 58 | 22×22 / 78 | 50×100 / 781 |
| hard | 17×17 / 51 | 20×20 / 70 | 24×24 / 101 | 28×28 / 137 | 50×100 / 875 |
| hell | 20×20 / 79 | 24×24 / 110 | 29×29 / 158 | 34×34 / 216 | 50×100 / 955 |

格式：`rows×cols / mines`。

### 1.6 数据模型

#### User（`publicUser`）

```json
{ "id": "uuid", "nickname": "微信用户", "avatarUrl": "https://... 或 /api/demo/avatar.svg?v=1", "createdAt": "2026-12-24T00:00:00.000Z" }
```

#### Record（战绩）

```json
{
  "id": "client-uuid-6to96",
  "mode": "skill",
  "difficulty": "hard",
  "size": "m",
  "result": "won",
  "elapsedSec": 123,
  "playedAt": "2026-12-24T02:00:00.000Z",
  "rows": 20,
  "cols": 20,
  "mines": 70,
  "skills": {
    "boomTier": "II",
    "boomUsed": 3, "boomMines": 5,
    "sweepUsed": 1, "sweepMines": 4,
    "guessUsed": 0, "guessMines": 0,
    "immortalUsed": 1, "immortalSaves": 1,
    "reviveUsed": 0
  }
}
```

校验规则（`sanitizeRecord` / `sanitizeSkills`）：

- `id`：6–96 位 `[A-Za-z0-9_.:-]`；不合法时服务端改为 `srv-<uuid>`（仍可入库，但失去客户端幂等键）。
- `elapsedSec`：0–604800 的整数（7 天）。
- `playedAt`：不早于 2020-01-01T00:00:00Z，且不晚于服务器当前时间 + 24 小时。
- `rows`/`cols`/`mines` 必须严格等于上表对应配置，否则整条拒绝。
- `normal` 模式：`skills` 强制存 `null`（忽略客户端内容）。
- `skill` 模式：`skills` 缺省视为 `{}`；`boomTier` 缺省 `I`，必须为 `I/II/III`；计数字段共 9 个：`boomUsed`、`boomMines`、`sweepUsed`、`sweepMines`、`guessUsed`、`guessMines`、`immortalUsed`、`immortalSaves`、`reviveUsed`，均为 0–100000 的非负整数；`boomMines`/`sweepMines`/`guessMines` 不得超过该盘总雷数；非 `xxl` 时 `reviveUsed` 必须为 0。
- 幂等：数据库主键 `(user_id, client_id)`；`INSERT OR IGNORE`，重复 id 不会重复入库，也不会报错。

#### Snapshot（`/api/state`、`/api/scores`、同步响应共用）

```json
{
  "ok": true,
  "authenticated": true,
  "user": { "id": "uuid", "nickname": "微信用户", "avatarUrl": "https://...", "createdAt": "..." },
  "bests": { "normal:easy:s": 4, "skill:hard:m": 123 },
  "records": [ /* Record[]，按 played_at DESC, created_at DESC，最多 limit 条 */ ],
  "totals": { "games": 10, "wins": 7, "losses": 3, "bestCount": 5 },
  "cloud": { "wechatConfigured": true, "demoLogin": false, "storage": "sqlite" }
}
```

- 未登录时：`authenticated: false`、`user: null`、`bests: {}`、`records: []`、`totals` 全 0，`cloud` 仍返回服务端配置状态，HTTP 200。
- `bests` 的 key 为 `mode:difficulty:size`；只有 `won` 记录且用时更小才会更新最佳成绩。
- `totals` 基于该用户全部战绩统计，不受 `limit` 影响。
- `limit`：`/api/state` 固定 100；`/api/scores` GET 固定 200；POST 写入固定 100；sync 固定 200；服务端内部夹取 1–500。

---

## 2. 接口总览

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/api/health` | 否 | 健康检查与配置状态 |
| GET | `/api/state` | 可选 | 获取当前登录态快照（未登录返回空快照） |
| GET | `/api/auth/wechat/url` | 否 | 生成微信扫码登录 URL 与一次性 state |
| GET | `/api/auth/wechat/callback` | 否 | 微信 OAuth 回调（微信服务器跳转到这里） |
| GET | `/api/auth/wechat/complete` | 否 | 消费一次性 ticket、签发会话并从顶层页面跳回首页 |
| POST | `/api/auth/demo` | 否 | 演示登录（仅非生产环境且开启开关时） |
| POST | `/api/auth/logout` | 否（有会话则注销） | 退出登录并清除 Cookie |
| GET | `/api/scores` | 是 | 获取快照（最多 200 条记录），未登录 401 |
| POST | `/api/scores` | 是 | 上传单条战绩（幂等） |
| POST | `/api/scores/sync` | 是 | 批量同步记录并合并最佳成绩（最多 1000 条） |
| GET | `/api/demo/avatar.svg` | 否 | 演示登录头像（静态 SVG，缓存 1 天） |
| GET | `/`、`/index.html`、`/favicon.ico` | 否 | 静态入口与图标 |
| 任意 | `/api/*` 其他 | — | `404 { "ok": false, "error": "not_found" }` |
| 任意 | 其他路径 | — | `404` 纯文本 |

---

## 3. 接口详情

### 3.1 `GET /api/health`

响应 `200`：

```json
{ "ok": true, "storage": "sqlite", "wechatConfigured": false, "demoLogin": true }
```

- `wechatConfigured`：`WECHAT_APP_ID` 与 `WECHAT_APP_SECRET` 均非空时为 `true`。
- `demoLogin`：`ALLOW_DEMO_LOGIN=1` 且 `NODE_ENV` 不是 `production` 时为 `true`。

### 3.2 `GET /api/state`

响应 `200`：Snapshot（未登录也返回 200，见 1.6）。前端启动、登录完成、退出、语言切换后的 UI 刷新均依赖此接口。

### 3.3 `GET /api/auth/wechat/url`

- 未配置微信：`503`

```json
{ "ok": false, "error": "wechat_not_configured", "message": "服务端尚未配置 WECHAT_APP_ID / WECHAT_APP_SECRET" }
```

  Cookie `neon_lang=en` 时 `message` 为英文 `The server is missing WECHAT_APP_ID / WECHAT_APP_SECRET configuration`。

- 已配置：`200`

```json
{ "ok": true, "url": "https://open.weixin.qq.com/connect/qrconnect?appid=...&redirect_uri=...&response_type=code&scope=snsapi_login&state=...#wechat_redirect", "expiresIn": 600 }
```

说明：服务端每次生成 24 字节随机 `state`，数据库只存 SHA-256，10 分钟有效；同时清理过期 `oauth_states` 与 `login_tickets`。前端将其设置给账号弹窗内 iframe 的 `src`，用户在 iframe 内完成扫码授权。

### 3.4 `GET /api/auth/wechat/callback`

微信开放平台回调地址（通常为 `https://<域名>/api/auth/wechat/callback`，由 `WECHAT_REDIRECT_URI` 覆盖）。

- 查询参数：`code`、`state`（微信返回）。
- 识别 `Sec-Fetch-Dest: iframe`：
  - **在 iframe 内**：所有结果返回 `200 text/html` 的同源桥接页（CSP `frame-ancestors 'self'`），由桥接脚本让顶层窗口跳转到目标 URL；错误时跳到 `/?wechat_login=error&reason=<reason>`，成功时跳到 `/api/auth/wechat/complete?ticket=<ticket>`。
  - **非 iframe**：成功 `302` 到 `/api/auth/wechat/complete?ticket=...`；失败返回 `400/502/503 text/html` 错误页（按 `neon_lang` 显示中/英文）。
- 处理顺序与错误原因：

| 条件 | `reason` | HTTP（非 iframe） |
|---|---|---|
| 服务端未配置微信参数 | `not_configured` | 503 |
| 缺少 `state` 或 `code` | `missing_params` | 400 |
| `state` 过期/已使用/不存在（原子 `DELETE ... WHERE expires_at >= now` 未命中） | `state_expired` | 400 |
| 微信 `access_token` 或用户信息接口失败 | `oauth_failed` | 502 |
| 成功 | — | 302（iframe 内为 200 桥接页） |

- 成功后：`upsertWechatUser` 写入/更新 `users`（`openid` 唯一；昵称清洗控制字符，最长 64 字符；头像只允许 `https://` 或 `/api/demo/avatar.svg`）；签发 32 字节随机 ticket，仅存 SHA-256，2 分钟有效、一次性。

### 3.5 `GET /api/auth/wechat/complete`

- 查询参数：`ticket`。
- 处理：原子 `UPDATE login_tickets SET used = 1 WHERE ticket_hash = ? AND used = 0 AND expires_at >= ?`。
- 成功：签发 30 天 `neon_sid` Cookie，`302` 到 `<origin>/?wechat_login=success`。
- 失败（不返回 JSON，均为顶层 `302` 重定向）：
  - 缺少 ticket：`/?wechat_login=error&reason=missing_ticket`
  - ticket 过期/已用/不存在：`...&reason=ticket_expired`
  - 用户记录不存在：`...&reason=user_missing`
- 前端首页读取 `wechat_login` 与 `reason` 查询参数，显示对应提示并清理地址栏参数。

### 3.6 `POST /api/auth/demo`

仅在 `ALLOW_DEMO_LOGIN=1` 且非生产环境可用；用于本地无微信开放平台凭证时体验完整云同步。

- 失败：
  - 未开启或生产环境：`403 { "ok": false, "error": "demo_disabled", "message": "演示登录未开启" }`（英文：`Demo sign-in is disabled`）。
  - 非同源：`403 { "ok": false, "error": "bad_origin" }`。
- 成功：`200` Snapshot + `Set-Cookie: neon_sid=...`。
  - 固定用户 `openid = demo_local_user`；昵称按 `neon_lang` 为 `微信体验用户` 或 `WeChat Demo User`；头像 `/api/demo/avatar.svg?v=1`。
  - 每次调用复用同一用户（会更新 `last_login_at`），不会重复创建。

### 3.7 `POST /api/auth/logout`

- 请求体：无要求。
- 非同源：`403 { "ok": false, "error": "bad_origin" }`。
- 成功：`200 { "ok": true }` + `Set-Cookie: neon_sid=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`（https 时带 `Secure`）。存在会话时删除 `sessions` 对应行。

### 3.8 `GET /api/scores`

- 未登录：`401 { "ok": false, "error": "unauthorized" }`。
- 已登录：`200` Snapshot，`records` 最多 200 条，排序 `played_at DESC, created_at DESC`。

### 3.9 `POST /api/scores`

请求体支持 `{ "record": { ...Record } }` 或直接传 `Record` 对象。

- 错误：
  - 非同源：`403 { "ok": false, "error": "bad_origin" }`
  - 未登录：`401 { "ok": false, "error": "unauthorized" }`
  - 校验失败：`400 { "ok": false, "error": "invalid_record" }`
  - 请求体超限 / 非法 JSON：`413 payload_too_large` / `400 invalid_json` / `400 invalid_json_object`
- 成功：`200`

```json
{ "ok": true, "duplicate": false, "record": { /* 规范化后的 Record */ }, "authenticated": true, "user": {}, "bests": {}, "records": [], "totals": {}, "cloud": {} }
```

  - 单条记录一个 `BEGIN IMMEDIATE` 事务：`INSERT OR IGNORE scores`；新插入且 `result === 'won'` 时刷新 `bests`；重复记录 `duplicate: true`，不改 `bests`。
  - 响应中的 `records` 为写入后快照（最多 100 条）。

### 3.10 `POST /api/scores/sync`

用于登录后合并游客记录/离线队列。

请求体：

```json
{
  "records": [ /* Record[]，最多 1000 条，多余 413 */ ],
  "bests": { "normal:easy:s": 4, "skill:hell:xxl": 955 }
}
```

- `records` 非数组视为空数组；逐条 `sanitizeRecord`，非法条目跳过并计入 `skipped`（不会导致整个请求失败）。
- `bests` 为对象时最多取前 200 个 key；key 必须为合法的 `mode:difficulty:size`，值 `bestSec` 夹取为 0–604800 的整数；只在新值更小时更新（`ON CONFLICT ... WHERE excluded.best_sec < bests.best_sec`）。
- 整个同步在一个 `BEGIN IMMEDIATE` 事务中完成；异常则 `ROLLBACK` 并返回 500。
- 错误：`401 unauthorized`、`403 bad_origin`、`413 { "ok": false, "error": "too_many_records", "max": 1000 }`、`400 invalid_json*`。
- 成功：`200`

```json
{
  "ok": true,
  "accepted": 12,
  "skipped": 1,
  "inserted": 10,
  "bestMerged": 5,
  "authenticated": true,
  "user": {},
  "bests": {},
  "records": [],
  "totals": {},
  "cloud": {}
}
```

  - `accepted`：通过校验的条数；`skipped`：被拒绝条数；`inserted`：实际新入库条数（重复 id 不计）；`bestMerged`：尝试合并的最佳成绩条数（合法且通过 SQL 的条数，不区分是否真的变小）。
  - `records` 为同步后快照（最多 200 条）。

### 3.11 `GET /api/demo/avatar.svg`

返回内置 SVG 头像（`Content-Type: image/svg+xml; charset=utf-8`，`Cache-Control: public, max-age=86400`）。仅用于演示登录。

### 3.12 静态资源与未匹配路由

- `GET /`、`GET /index.html`：返回 `index.html`（带 CSP 与安全头，`Cache-Control: no-store`）。
- `GET /favicon.ico`：`204 No Content`。
- `/api/*` 不匹配：`404 { "ok": false, "error": "not_found" }`。
- 其他路径：`404 not found`（纯文本）。不会读取或暴露 `data/`、`.env`、源码目录中的其他文件。

---

## 4. 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `3000` | 监听端口（1–65535 的整数，否则启动失败） |
| `HOST` | `127.0.0.1` | 监听地址；对外部署时通常为 `0.0.0.0` |
| `DATA_DIR` | `./data` | SQLite 目录；自动创建；库文件 `neon-minesweeper.sqlite` |
| `NODE_ENV` | 空 | `production` 时强制关闭演示登录，并在缺微信配置/非 https `PUBLIC_ORIGIN` 时告警 |
| `PUBLIC_ORIGIN` | 空 | 对外访问源（仅 scheme+host+port，不含路径/查询）；配置后同源校验、回调地址、跳转均以它为准 |
| `WECHAT_APP_ID` | 空 | 微信开放平台网站应用 AppID |
| `WECHAT_APP_SECRET` | 空 | 微信开放平台 AppSecret（仅放 `.env` 或环境变量，不入库） |
| `WECHAT_REDIRECT_URI` | 空 | 覆盖默认 `<origin>/api/auth/wechat/callback` |
| `WECHAT_API_BASE` | `https://api.weixin.qq.com` | 微信 API 基址（测试 Mock 用） |
| `WECHAT_QR_BASE` | `https://open.weixin.qq.com/connect/qrconnect` | 微信扫码页基址（测试 Mock 用） |
| `ALLOW_DEMO_LOGIN` | 关 | `1/true/yes/on` 且非生产环境时开启演示登录 |
| `COOKIE_SECURE` | 自动 | `1/true/yes/on` 强制 `Secure` Cookie；`0/false` 关闭显式强制（https 请求仍会自动 Secure） |
| `SESSION_TTL_MS` 等内部常量 | 代码固定 | 会话 30 天、state 10 分钟、ticket 2 分钟；当前不是环境变量 |

---

## 5. 错误码速查

| HTTP | `error` | 场景 |
|---|---|---|
| 400 | `invalid_json` / `invalid_json_object` | 请求体 JSON 非法 / 不是对象 |
| 400 | `invalid_record` | 单条战绩校验失败 |
| 400 | `missing_params` / `state_expired`（OAuth 页面 reason） | 回调缺参 / state 过期或已用 |
| 401 | `unauthorized` | 未登录访问 `/api/scores*` |
| 403 | `bad_origin` | POST 跨源 |
| 403 | `demo_disabled` | 演示登录关闭或生产环境 |
| 404 | `not_found` | `/api/*` 未匹配路由 |
| 413 | `payload_too_large` | 请求体 > 2MB |
| 413 | `too_many_records` | 同步数组 > 1000 条 |
| 500 | `internal_error` | 未捕获异常（服务端记录日志） |
| 503 | `wechat_not_configured` | 未配置微信参数时请求扫码 URL |

---

## 6. 本地调用示例

```bash
# 健康检查
curl http://127.0.0.1:3000/api/health

# 演示登录并保存 Cookie（需 ALLOW_DEMO_LOGIN=1 且非 production）
curl -i -c cookies.txt -X POST http://127.0.0.1:3000/api/auth/demo

# 查看登录态与战绩
curl -b cookies.txt http://127.0.0.1:3000/api/state

# 上传单条战绩
curl -b cookies.txt -H 'Content-Type: application/json' -X POST http://127.0.0.1:3000/api/scores \
  -d '{"record":{"id":"demo-record-0001","mode":"normal","difficulty":"easy","size":"s","result":"won","elapsedSec":12,"playedAt":"2026-12-24T02:00:00.000Z","rows":8,"cols":8,"mines":7}}'
```

> 调用方注意：前端 `cloudApi` 与开发期 `tests/test_wechat_cloud.js`、`scripts/selfcheck.js` 是上述契约的现有实现/验证；修改 API 时须同步更新本文件、测试与 `CHANGELOG.md`。