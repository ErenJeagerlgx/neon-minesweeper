// 战绩写入、幂等去重与服务端最佳成绩计算
import { bestKey } from './auth.js';
import { recordDbWrites } from './guards.js';

// 批量写入每批语句数：一次 env.DB.batch() 往返提交，明显少于逐条往返；
// 同时避免单条 SQL / 单批过大。
const INSERT_BATCH_SIZE = 40;

function insertScoreStatement(env, userId, rec, now) {
  return env.DB.prepare(`
    INSERT OR IGNORE INTO scores
      (user_id, client_id, mode, difficulty, size, result, elapsed_sec, played_at, rows, cols, mines, skills_json, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).bind(
    userId, rec.id, rec.mode, rec.difficulty, rec.size, rec.result, rec.elapsedSec,
    rec.playedAt, rec.rows, rec.cols, rec.mines, rec.skillsJson, now
  );
}

function bestSelectStatement(env, userId, rec) {
  return env.DB.prepare(`
    SELECT MIN(elapsed_sec) AS best FROM scores
    WHERE user_id = ? AND mode = ? AND difficulty = ? AND size = ? AND result = 'won'
  `).bind(userId, rec.mode, rec.difficulty, rec.size);
}

function bestUpsertStatement(env, userId, rec, bestSec, now) {
  return env.DB.prepare(`
    INSERT INTO bests(user_id, mode, difficulty, size, best_sec, updated_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id, mode, difficulty, size) DO UPDATE SET
      best_sec = excluded.best_sec,
      updated_at = excluded.updated_at
    WHERE excluded.best_sec < bests.best_sec
  `).bind(userId, rec.mode, rec.difficulty, rec.size, bestSec, now);
}

export async function insertScore(env, userId, rec, now = Date.now()) {
  const res = await insertScoreStatement(env, userId, rec, now).run();
  return !!(res.meta && res.meta.changes === 1);
}

export async function refreshBestForConfig(env, userId, rec, now = Date.now()) {
  // 只从该用户合法胜利记录中取最小值，绝不直接采用客户端上报的 bests
  const row = await bestSelectStatement(env, userId, rec).first();
  if (!row || row.best == null) return false;
  const bestSec = Number(row.best);
  if (!Number.isFinite(bestSec) || bestSec < 0) return false;
  await bestUpsertStatement(env, userId, rec, bestSec, now).run();
  return true;
}

// 对受影响的每个配置批量重算最佳成绩：先一次 batch 查询各配置的 MIN，再一次 batch 写入 bests。
async function refreshBestsForConfigs(env, userId, recs, now) {
  if (!recs.length) return 0;
  const selectResults = await env.DB.batch(recs.map((rec) => bestSelectStatement(env, userId, rec)));
  const upserts = [];
  for (let i = 0; i < recs.length; i++) {
    const result = selectResults[i];
    const row = result && result.results && result.results[0];
    if (!row || row.best == null) continue;
    const bestSec = Number(row.best);
    if (!Number.isFinite(bestSec) || bestSec < 0) continue;
    upserts.push(bestUpsertStatement(env, userId, recs[i], bestSec, now));
  }
  if (upserts.length) await env.DB.batch(upserts);
  return upserts.length;
}

export async function processRecordsBatch(env, userId, records, now = Date.now()) {
  let inserted = 0;
  let duplicates = 0;
  const affected = new Map();
  for (let start = 0; start < records.length; start += INSERT_BATCH_SIZE) {
    const chunk = records.slice(start, start + INSERT_BATCH_SIZE);
    const results = await env.DB.batch(chunk.map((rec) => insertScoreStatement(env, userId, rec, now)));
    for (let i = 0; i < chunk.length; i++) {
      const rec = chunk[i];
      const changes = Number(results[i] && results[i].meta && results[i].meta.changes) || 0;
      if (changes === 1) inserted++; else duplicates++;
      // 重复上传不重复记录；仍把配置加入刷新集合，以修复可能缺失的 bests 投影
      const key = bestKey(rec.mode, rec.difficulty, rec.size);
      if (!affected.has(key)) affected.set(key, rec);
    }
  }
  const bestsRefreshed = await refreshBestsForConfigs(env, userId, Array.from(affected.values()), now);
  if (inserted > 0) {
    await recordDbWrites(env, inserted, 'scores_insert');
    await recordDbWrites(env, bestsRefreshed, 'bests_upsert');
  }
  return { inserted, duplicates, bestsRefreshed, affectedConfigs: affected.size };
}