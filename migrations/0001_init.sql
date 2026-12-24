-- ============================================================
-- NEON MINESWEEPER · Cloudflare D1 初始化迁移
-- 0001_init.sql
-- 说明：
--   1. 本迁移只创建新表与索引，不删除、不清空任何已有数据。
--   2. 独立 username/password 账号体系；微信 OAuth 表不在此迁移中启用。
--   3. 战绩以 (user_id, client_id) 作为幂等唯一键；best 仅由服务端根据
--      合法胜利记录计算，客户端不能直接写入最佳成绩。
-- ============================================================

PRAGMA foreign_keys = ON;

-- ---------- 账号 ----------
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_norm TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at INTEGER NOT NULL,
  last_login_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users(created_at);

-- ---------- 会话（只存 token 的 SHA-256） ----------
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  ip_hash TEXT,
  user_agent_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- ---------- 战绩（幂等、用户隔离） ----------
CREATE TABLE IF NOT EXISTS scores (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('normal', 'skill')),
  difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'junior', 'mid', 'hard', 'hell')),
  size TEXT NOT NULL CHECK (size IN ('s', 'm', 'l', 'xl', 'xxl')),
  result TEXT NOT NULL CHECK (result IN ('won', 'lost')),
  elapsed_sec INTEGER NOT NULL CHECK (elapsed_sec >= 0 AND elapsed_sec <= 604800),
  played_at INTEGER NOT NULL,
  rows INTEGER,
  cols INTEGER,
  mines INTEGER,
  skills_json TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, client_id)
);
CREATE INDEX IF NOT EXISTS idx_scores_user_time ON scores(user_id, played_at DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scores_user_config ON scores(user_id, mode, difficulty, size, result, elapsed_sec);

-- ---------- 最佳成绩（服务端权威） ----------
CREATE TABLE IF NOT EXISTS bests (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  size TEXT NOT NULL,
  best_sec INTEGER NOT NULL CHECK (best_sec >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, mode, difficulty, size)
);

-- ---------- 通用固定窗口限流（D1 原子 upsert，不依赖 Cloudflare 近似限流） ----------
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- ---------- 登录失败冷却（IP 维度 + 账号维度） ----------
CREATE TABLE IF NOT EXISTS auth_guard (
  guard_key TEXT PRIMARY KEY,
  fail_count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- ---------- Turnstile 令牌一次性消费记录（防重放/重复使用） ----------
CREATE TABLE IF NOT EXISTS turnstile_tokens (
  token_hash TEXT PRIMARY KEY,
  used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_turnstile_tokens_expires ON turnstile_tokens(expires_at);

-- ---------- 注册事件（用于异常批量注册检测与监控） ----------
CREATE TABLE IF NOT EXISTS registration_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  ip_hash TEXT,
  username_hash TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('attempt', 'success', 'failure', 'turnstile_failed', 'rate_limited', 'closed')),
  reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_registration_events_time ON registration_events(created_at);
CREATE INDEX IF NOT EXISTS idx_registration_events_ip_time ON registration_events(ip_hash, created_at);

-- ---------- 按小时聚合指标（接口请求量、数据库写入量、注册/登录成败等） ----------
CREATE TABLE IF NOT EXISTS metrics_hourly (
  hour_key TEXT NOT NULL,
  metric TEXT NOT NULL,
  dim TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (hour_key, metric, dim)
);
CREATE INDEX IF NOT EXISTS idx_metrics_hour ON metrics_hourly(hour_key);

-- ---------- 安全异常事件 ----------
CREATE TABLE IF NOT EXISTS anomaly_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  ip_hash TEXT,
  detail TEXT,
  severity TEXT NOT NULL DEFAULT 'warn'
);
CREATE INDEX IF NOT EXISTS idx_anomaly_events_time ON anomaly_events(created_at DESC);

-- ---------- 运行开关 ----------
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES
  ('registration_enabled', '1', 0),
  ('registration_closed_reason', '', 0),
  ('auto_closed_until', '0', 0),
  ('reg_limit_per_hour', '3', 0);