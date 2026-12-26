-- ============================================================
-- NEON MINESWEEPER · 未完成对局云端暂存
-- 0002_unfinished_games.sql
-- 说明：
--   1. 本迁移只新增表，不修改、不删除、不清空任何已有表与数据。
--   2. 每个账号最多保存 1 个未完成对局（user_id 主键，天然单槽）；
--      game_json 存放经过服务端白名单校验后的紧凑对局状态（棋盘十六进制编码）。
--   3. 兼容旧客户端：/api/state 等接口仅新增可选字段 unfinished（旧客户端会忽略）。
-- ============================================================

CREATE TABLE IF NOT EXISTS unfinished_games (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  game_json TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('normal', 'skill')),
  difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'junior', 'mid', 'hard', 'hell')),
  size TEXT NOT NULL CHECK (size IN ('s', 'm', 'l', 'xl', 'xxl')),
  elapsed_sec INTEGER NOT NULL CHECK (elapsed_sec >= 0),
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_unfinished_games_updated_at ON unfinished_games(updated_at);