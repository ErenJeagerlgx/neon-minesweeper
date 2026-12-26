// NEON MINESWEEPER · Cloudflare Workers 配置与游戏权威常量
// 与前端 index.html 的 DIFFS / SIZES / getConfig() 保持完全一致。

export const APP_NAME = 'neon-minesweeper-api';
export const SESSION_COOKIE = 'neon_sid';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_BODY_SINGLE = 8 * 1024;        // 单条战绩 / 登录 / 注册
export const MAX_BODY_SYNC = 128 * 1024;        // 常规同步（最多 200 条）
export const MAX_BODY_MERGE = 256 * 1024;       // 游客合并（最多 500 条）
export const MAX_BODY_UNFINISHED = 48 * 1024;   // 未完成对局上传（完整快照，含棋盘与技能记录；落库前会压缩为紧凑格式）
export const MAX_UNFINISHED_JSON_CHARS = 48 * 1024; // 落库字符串硬上限（紧凑格式实际最大约 40KB，真实对局约 22.7KB）
export const MAX_RECORDS_PER_SYNC = 200;
export const MAX_RECORDS_PER_MERGE = 500;
export const MAX_ELAPSED_SEC = 7 * 24 * 60 * 60;
export const MIN_PLAYED_AT_MS = Date.UTC(2020, 0, 1);
export const MAX_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;
export const MAX_SKILL_COUNTER = 100000;
// Cloudflare Workers 生产 WebCrypto 对 PBKDF2 的硬上限为 100000 次迭代；
// 高于该值会抛 NotSupportedError（本地 Node/Miniflare 不复现），因此固定使用运行时允许的最大值。
export const PBKDF2_ITERATIONS = 100000;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;

export const MODES = new Set(['normal', 'skill']);
export const DIFFICULTIES = new Set(['easy', 'junior', 'mid', 'hard', 'hell']);
export const SIZES = new Set(['s', 'm', 'l', 'xl', 'xxl']);
export const RESULTS = new Set(['won', 'lost']);
export const SKILL_DIFFICULTIES = new Set(['hard', 'hell']);
export const SKILL_TIERS = new Set(['I', 'II', 'III']);
export const SKILL_COUNTER_FIELDS = [
  'boomUsed', 'boomMines', 'sweepUsed', 'sweepMines',
  'guessUsed', 'guessMines', 'immortalUsed', 'immortalSaves', 'reviveUsed'
];

// 权威棋盘配置：服务端不信任客户端上报的 rows/cols/mines。
export const BOARD_CONFIGS = {
  easy:   { s: { rows: 8,  cols: 8,   mines: 7 },   m: { rows: 9,  cols: 9,   mines: 10 },  l: { rows: 11, cols: 11, mines: 14 },  xl: { rows: 13, cols: 13, mines: 20 },  xxl: { rows: 50, cols: 100, mines: 617 } },
  junior: { s: { rows: 10, cols: 10,  mines: 14 },  m: { rows: 12, cols: 12,  mines: 20 },  l: { rows: 14, cols: 14, mines: 29 },  xl: { rows: 17, cols: 17, mines: 39 },  xxl: { rows: 50, cols: 100, mines: 694 } },
  mid:    { s: { rows: 14, cols: 14,  mines: 29 },  m: { rows: 16, cols: 16,  mines: 40 },  l: { rows: 19, cols: 19, mines: 58 },  xl: { rows: 22, cols: 22, mines: 78 },  xxl: { rows: 50, cols: 100, mines: 781 } },
  hard:   { s: { rows: 17, cols: 17,  mines: 51 },  m: { rows: 20, cols: 20,  mines: 70 },  l: { rows: 24, cols: 24, mines: 101 }, xl: { rows: 28, cols: 28, mines: 137 }, xxl: { rows: 50, cols: 100, mines: 875 } },
  hell:   { s: { rows: 20, cols: 20,  mines: 79 },  m: { rows: 24, cols: 24,  mines: 110 }, l: { rows: 29, cols: 29, mines: 158 }, xl: { rows: 34, cols: 34, mines: 216 }, xxl: { rows: 50, cols: 100, mines: 955 } }
};

export function isValidGameConfig(mode, difficulty, size) {
  if (!MODES.has(mode) || !DIFFICULTIES.has(difficulty) || !SIZES.has(size)) return false;
  if (mode === 'skill' && !SKILL_DIFFICULTIES.has(difficulty)) return false;
  return true;
}

export function envInt(env, key, fallback) {
  const n = Number(env && env[key]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function envNumber(env, key, fallback) {
  const n = Number(env && env[key]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const DEFAULTS = {
  REG_LIMIT_PER_HOUR: 3,
  LOGIN_LIMIT_PER_10MIN: 20,
  SCORE_SINGLE_PER_MIN: 120,
  SCORE_SYNC_PER_MIN: 60,
  SCORE_RECORDS_PER_MIN: 400,   // 成绩写入条数配额（sync）：每用户每分钟最多 400 条
  SCORE_RECORDS_PER_DAY: 1000,  // 成绩写入条数配额（sync + merge 共用）：每用户每天最多 1000 条
  MERGE_PER_HOUR: 10,
  MERGE_IP_PER_HOUR: 30,
  STATE_PER_MIN: 240,
  UNFINISHED_SAVE_PER_MIN: 30,
  UNFINISHED_DISCARD_PER_MIN: 120,
  ADMIN_PER_MIN: 60,
  AUTO_CLOSE_REG_SUCCESS_10M: 30,
  AUTO_CLOSE_REG_FAILURES_10M: 100,
  AUTO_CLOSE_REG_ATTEMPTS_10M: 150,
  AUTO_CLOSE_MIN_IPS: 5,        // 失败/尝试类异常自动关闭至少需要来自多少个不同 IP
  AUTO_REOPEN_MINUTES: 15
};