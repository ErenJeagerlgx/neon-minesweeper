# Cloudflare 部署教程（3.3.0）

> 适用仓库：`https://github.com/ErenJeagerlgx/neon-minesweeper`；公网：<https://neon.luangaoxiang.ccwu.cc/>。
> 本文同时适用于“从零重新部署”和“当前生产环境复核/更新”。所有资源均为 Cloudflare 免费计划；**不要购买域名、服务器或升级付费套餐**。

## 1. 架构与资源清单

```
浏览器
  │ https://neon.luangaoxiang.ccwu.cc/
  ▼
Cloudflare Pages 项目 neon-minesweeper（静态 HTML/CSS/JS，uses_functions=false）
  │  自定义域 neon.luangaoxiang.ccwu.cc（状态 active，Google 证书，HTTP 验证通过）
  │  /api/* 由 Worker Route 接管
  ▼
Cloudflare Worker neon-minesweeper-api（worker/index.js）
  ├─ D1: neon-minesweeper-db（binding DB，migrations/0001_init.sql）
  ├─ Turnstile 服务端 siteverify（widget: neon-minesweeper-register，managed）
  └─ secrets: TURNSTILE_SECRET / ADMIN_TOKEN / IP_HASH_SALT（wrangler secret put）
```

| 资源 | 当前实际值 |
|---|---|
| Cloudflare Account ID | `f45f1ae90788768a448f18fa82bf0e23` |
| Workers 子域 | `luangaoxiang-45f.workers.dev` |
| Zone | `luangaoxiang.ccwu.cc`（zone ID `2999813486577d060c5cffd69973a87e`） |
| D1 数据库 | `neon-minesweeper-db`，ID `090d6955-2fb0-49f6-a0f0-e5751ff0abf3`，区域 WNAM |
| Worker | `neon-minesweeper-api`，route `neon.luangaoxiang.ccwu.cc/api/*`，workers.dev `https://neon-minesweeper-api.luangaoxiang-45f.workers.dev` |
| Pages 项目 | `neon-minesweeper`，生产域名 `https://neon-minesweeper.pages.dev` |
| Pages 自定义域 | `neon.luangaoxiang.ccwu.cc`，domain id `7502fda3-6d20-4e44-a26d-6126dacf4812`，状态 **active** |
| DNS 记录（新增） | `neon` CNAME → `neon-minesweeper.pages.dev`，**Proxied**，TTL Auto |
| Turnstile Widget | `neon-minesweeper-register`，sitekey `0x4AAAAAAG_cV8aSlvb824u9`，managed，域名 `neon-minesweeper.pages.dev,neon.luangaoxiang.ccwu.cc` |
| 旧资源（不要改） | Pages `cfoo`（`https://cfoo-7l1.pages.dev`，绑定根域）；KV `cfoo` ID `b54d7f0c23e84b6ab5cbd9a46c0466ef` |

> 旧 zone 根域 `luangaoxiang.ccwu.cc` 与 `luangaoxiang.luangaoxiang.ccwu.cc` 仍指向旧 Pages `cfoo-7l1.pages.dev`；本项目只使用 `neon.luangaoxiang.ccwu.cc` 子域，不改动旧记录。

## 2. 前置条件

1. Cloudflare 账号已登录 Wrangler：`npx wrangler login`（OAuth；本机已登录成功）。
2. Node.js ≥ 22.5，仓库根目录已执行 `npm install`（安装 `wrangler`、`playwright-core`、`undici`）。
3. 已拥有 `luangaoxiang.ccwu.cc` zone（无需购买新域名）。
4. 本地网络若通过系统代理访问 Cloudflare API，可在当前终端临时设置 `$env:HTTPS_PROXY='http://127.0.0.1:10809'; $env:HTTP_PROXY='http://127.0.0.1:10809'`；**不要把代理写进项目代码或提交到仓库**。

## 3. 从零部署步骤

### 3.1 创建并迁移 D1

```powershell
npx wrangler d1 create neon-minesweeper-db
# 将返回的 database_id 填入 wrangler.jsonc 的 d1_databases[0].database_id
npx wrangler d1 migrations apply neon-minesweeper-db --remote
```

- 迁移文件：`migrations/0001_init.sql`（`CREATE TABLE IF NOT EXISTS`，不会删除旧数据）。
- 已验证远程迁移 24 条语句全部成功；12 张表：`users`、`sessions`、`scores`、`bests`、`rate_limits`、`auth_guard`、`turnstile_tokens`、`registration_events`、`metrics_hourly`、`anomaly_events`、`settings`、`d1_migrations`。
- 迁移前后建议各做一次备份（见 `docs/数据库备份与恢复教程.md`）。

### 3.2 配置 Turnstile

1. Cloudflare Dashboard → Turnstile → Add widget：
   - Widget name：`neon-minesweeper-register`
   - Hostnames：`neon-minesweeper.pages.dev`、`neon.luangaoxiang.ccwu.cc`
   - Widget mode：Managed（`managed`）
2. 将 **Site Key** 写入 `wrangler.jsonc` 的 `vars.TURNSTILE_SITE_KEY`（可公开）。
3. 将 **Secret Key** 通过 `wrangler secret put TURNSTILE_SECRET` 写入 Worker（不要写入配置文件）。
4. 确认 `TURNSTILE_ALLOWED_HOSTNAMES` 包含上述两个域名，`TURNSTILE_EXPECTED_ACTION=register`。
5. Worker 会检查：token 缺失/格式错误/重放/已消费 → 403 `turnstile_failed`；siteverify 超时/不可用 → 503 `turnstile_unavailable`；校验不通过一律拒绝注册。

### 3.3 配置 Worker secrets 与 vars

`wrangler.jsonc` 仅保存**非敏感** vars（`ENVIRONMENT`、`APP_ORIGIN`、`ALLOWED_ORIGINS`、站点 key、限流阈值等）。密钥必须用 `wrangler secret put`：

```powershell
npx wrangler secret put TURNSTILE_SECRET   # Turnstile Secret Key
npx wrangler secret put ADMIN_TOKEN       # ≥16 字符随机值；管理员接口 Bearer 令牌
npx wrangler secret put IP_HASH_SALT      # ≥16 字符随机值；用于 IP 哈希，避免 D1 存明文 IP
```

- 当前远程 secrets 已上传（3 项，来源本机 `.cloudflare-turnstile.json`，该文件已 gitignore）。
- 生成随机值示例：`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`。
- `ADMIN_TOKEN` 轮换会让旧令牌立即失效；`IP_HASH_SALT` 轮换会让既有 IP 限流桶/哈希失去关联，轮换前请确认影响（会话本身不依赖 IP 哈希，不受影响）。
- `ALLOWED_ORIGINS` 必须包含实际使用的前端 origin（`https://neon.luangaoxiang.ccwu.cc` 与 `https://neon-minesweeper.pages.dev`）；跨站 Origin 会直接 403 `bad_origin`。
- `APP_ORIGIN=https://neon.luangaoxiang.ccwu.cc` 用于默认同源/Cookie 配置。

### 3.4 部署 Worker

```powershell
npm run build:site
npx wrangler deploy
```

部署输出应显示 D1 binding `DB → neon-minesweeper-db`、环境变量与 secrets、route `neon.luangaoxiang.ccwu.cc/api/*`，并给出当前 Version ID。当前生产版本：`74fcc04d-e334-4327-aabc-16d00c1956a8`（含 PBKDF2 100000 修复；真实账号创建后再次部署该版本，D1 数据保持不变）。

验证：

```powershell
curl.exe -s https://neon.luangaoxiang.ccwu.cc/api/health
# 期望：ok=true, storage=d1, environment=production, registrationEnabled=true, turnstileConfigured=true, wechatConfigured=false, demoLogin=false
curl.exe -s https://neon.luangaoxiang.ccwu.cc/api/state
# 期望：authenticated=false, cloud.storage=d1, cloud.wechatConfigured=false, cloud.demoLogin=false
```

### 3.5 构建并部署 Pages

```powershell
npm run build:site
npx wrangler pages deploy dist --project-name neon-minesweeper --branch main
```

- `scripts/build-site.mjs` 生成 `dist/index.html` 与 `dist/_headers`：HSTS `max-age=31536000`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、CSP（允许 `challenges.cloudflare.com`、`static.cloudflareinsights.com`、`connect-src` 允许 `cloudflareinsights.com` 等）。
- 最近一次部署：`https://bb772f32.neon-minesweeper.pages.dev`（生产别名 `https://neon-minesweeper.pages.dev`）。
- `wrangler pages deploy` 可能提示 `wrangler.jsonc` 缺少 `pages_build_output_dir`，属正常警告：Pages 项目只托管静态 `dist/`，不使用 Pages Functions；`/api/*` 由 Worker route 提供，需保证 Worker 已部署且 route 生效。
- Pages 项目为 `uses_functions=false`；根路径返回 Pages 静态 HTML，`/api/*` 返回 Worker JSON。

### 3.6 自定义域与 DNS

1. 在 Pages 项目 `neon-minesweeper` → Custom domains 添加 `neon.luangaoxiang.ccwu.cc`。
2. 在 Cloudflare Dashboard → zone `luangaoxiang.ccwu.cc` → DNS → Records 添加：
   - Type：`CNAME`
   - Name：`neon`
   - Target：`neon-minesweeper.pages.dev`
   - Proxy status：**Proxied（橙色云）**
   - TTL：Auto
3. 保存后等待证书签发。刚添加时 API 可能显示 `status: pending`、`verification_data.status: active`、`validation_data.status: pending`；通常几分钟内自动变为 `status: active`、`validation_data: {status: active, method: http}`。当前已确认 `active`（Google 证书）。
4. 公网解析应返回 Cloudflare 代理 A 记录（如 `172.67.199.121` / `104.21.58.32`）。本机 WLAN DNS（如 `172.20.10.1`）可能对 `neon` 有旧负缓存，遇到 `ENOTFOUND` 时用 DoH 或切换 DNS/刷新后再试；Edge/系统代理 `127.0.0.1:10809` 可正常访问。

### 3.7 安全头与 Cloudflare Web Analytics 注入

- 自定义域经 Cloudflare 代理时，Cloudflare 会在 HTML 末尾自动注入 `https://static.cloudflareinsights.com/beacon.min.js/...`。若 CSP 未允许该域，真实浏览器会出现 CSP 拦截错误。
- 已在 `scripts/build-site.mjs` 的 CSP 中允许：
  - `script-src`：`https://static.cloudflareinsights.com`
  - `connect-src`：`https://cloudflareinsights.com`
- 该 beacon 为 Cloudflare 第三方诊断脚本，不属于游戏应用代码；在本机代理网络下它可能 TLS 握手失败（`ERR_SSL_PROTOCOL_ERROR`），不影响游戏加载/账号功能；远程测试将其记录到 `externalDiagnostics.cloudflareInsights`，仅在该次加载确实捕获到其失败时过滤对应通用 SSL 错误。

## 4. 更新、回滚与迁移原则

- **更新顺序**：`git pull`（或切分支）→ `npm install` → 本地测试（`npm run check` / `test:cf-local` / `test:e2e`）→ 先备份远程 D1 → `npx wrangler deploy`（Worker）→ `npm run build:site && npx wrangler pages deploy ...`（Pages）→ 跑公网远程验收。
- **回滚**：Worker 在 Cloudflare Dashboard → Workers → `neon-minesweeper-api` → Deployments 选择上一个版本 Rollback；Pages 在 Pages 项目 Deployments 里回滚到上一个部署。回滚 Worker 代码不会回滚 D1 数据。
- **迁移规则**：只新增幂等 `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ADD COLUMN` 等不破坏数据的迁移；不要写 `DROP TABLE`/`DELETE` 清库语句。当前只有 `0001_init.sql`。
- **数据库不要删除**：D1 数据库绑定在 `wrangler.jsonc` 的 `database_id`；删除或重建数据库会丢失数据，只能通过备份恢复。

## 5. 免费额度与用量提示

全部使用免费计划，未升级付费套餐、未启用可能产生费用的资源。免费额度由 Cloudflare 统一规定并可能调整，当前量级参考（以 Dashboard 实际显示为准）：

- **Workers Free**：约 100,000 请求/天；超限后当日停止服务，不会自动扣费。
- **D1 Free**：约 5 GB 存储、500 万行读/天、10 万行写/天（具体以 Cloudflare 官网当前说明为准）。
- **Pages Free**：静态资产请求与带宽不限/高额度，构建次数有限。
- **Turnstile Free**：免费人机验证。

对小型个人游戏/验收账号规模，当前用量远低于免费上限；如未来用户量增长，应先在 Dashboard 观察指标，不擅自升级套餐。

## 6. 常见问题排查

| 现象 | 原因 | 处理 |
|---|---|---|
| 注册返回 500，Worker 日志 `NotSupportedError: Pbkdf2 failed: iteration counts above 100000 are not supported` | 生产 Workers WebCrypto PBKDF2 硬上限 100000，旧代码为 150000（本地 Node 不复现） | 已在 `worker/config.js` 固定 `PBKDF2_ITERATIONS=100000`、`worker/auth.js` 校验上限同步为 100000，`dummyPasswordCheck` 改用相同迭代动态计算；重新 `wrangler deploy` 后成功 |
| 注册弹窗短暂出现错误又立刻消失 | 前端 Turnstile callback 原先无条件清空 `Cloud.authError`，重置验证出新 token 时把失败提示抹掉 | 已改为仅当错误为“请先完成人机验证 / Please complete the verification first.”时清除；`frontend/cloud-section.js` 与注入后的 `index.html` 已同步并部署 |
| 自定义域访问 404/522 | DNS 未添加 CNAME、未 Proxied 或证书 pending | 添加 `neon → neon-minesweeper.pages.dev` CNAME（Proxied）；等待 Pages 自定义域 active |
| 浏览器控制台 CSP 拦截 `static.cloudflareinsights.com` | Cloudflare 自动注入 Web Analytics，CSP 未允许 | 已在 `build-site.mjs` 加入 `script-src`/`connect-src` 白名单并重新部署 Pages |
| `wrangler d1 execute --remote` 偶发 `fetch failed` | 本地网络/代理波动 | 临时设置 `HTTPS_PROXY/HTTP_PROXY`（本机 `http://127.0.0.1:10809`）重试；不要写进代码 |
| 本地 DNS `ENOTFOUND neon.luangaoxiang.ccwu.cc` | 本机 WLAN DNS 负缓存 | 用 DoH（`cloudflare-dns.com/dns-query`）或系统代理访问；`ipconfig /flushdns` 需管理员权限，不必强行提权 |
| Playwright 自动化无法通过真实 Turnstile | Cloudflare 反自动化策略，自动化点击不触发挑战 | 不作绕过；用真实 Edge 手动完成注册后，远程脚本用 `NEON_REMOTE_USER/NEON_REMOTE_PASS` 复用该账号继续验收 |
| 注册提示 429 `registration_rate_limited` | 同 IP 每小时注册次数达 `REG_LIMIT_PER_HOUR`（默认 3，管理员可调 1–20） | 等待窗口过期或管理员临时调高阈值；不要用删除生产数据的方式绕过 |
| 注册提示 503 `registration_closed` | 管理员关闭或异常检测自动关闭（默认 10 分钟窗口异常阈值触发，自动 15 分钟后重开） | 管理员用 `/api/admin/registration` 检查/恢复；已有账号登录/游玩不受影响 |

## 7. 管理员接口速查

管理员鉴权：`Authorization: Bearer <ADMIN_TOKEN>`；失败/缺失 401；`ADMIN_TOKEN` 未配置或长度 <16 时 503 `admin_disabled`；受 `ADMIN_PER_MIN`（默认 60/分钟/IP）限流。

```powershell
# 查看最近 24 小时指标、异常事件、注册状态、D1 行数
curl.exe -s -H "Authorization: Bearer <ADMIN_TOKEN>" "https://neon.luangaoxiang.ccwu.cc/api/admin/metrics?hours=24"

# 关闭注册 30 分钟并说明原因（PowerShell 调用）
$headers = @{
  'Authorization' = 'Bearer <ADMIN_TOKEN>'
  'Origin' = 'https://neon.luangaoxiang.ccwu.cc'
  'X-Neon-Requested-With' = 'neon-minesweeper'
}
$body = '{"enabled":false,"reason":"maintenance","durationMinutes":30}'
Invoke-RestMethod -Method Post -Uri 'https://neon.luangaoxiang.ccwu.cc/api/admin/registration' -Headers $headers -ContentType 'application/json' -Body $body

# 重新开启注册并把每 IP 每小时限额调到 5
$body = '{"enabled":true,"limitPerHour":5}'
Invoke-RestMethod -Method Post -Uri 'https://neon.luangaoxiang.ccwu.cc/api/admin/registration' -Headers $headers -ContentType 'application/json' -Body $body
```

响应字段：`registration.enabled / reason / autoClosedUntil / limitPerHour`；指标包含 `metrics.totals`、`metrics.endpoints`、`metrics.topAnomalousIpPrefixes`、`metrics.hourly`、`anomalies`、`database.users/activeSessions/scores/bests/registrationEvents24h`。管理员手动关闭（`durationMinutes` 缺省/0）不会自动重开；自动关闭（异常检测触发）会在 `auto_closed_until` 到期自动重开并记录 `registration_auto_reopened` 异常事件。