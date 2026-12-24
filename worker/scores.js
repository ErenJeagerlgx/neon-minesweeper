// 战绩写入、幂等去重与服务端最佳成绩计算
import { bestKey } from './auth.js';
import { recordDbWrites } from './guards.js';

export async function insertScore(env, userId, rec, now = Date.now()) {
  const res = await env.DB.prepare(`
    INSERT OR IGNORE INTO scores
      (user_id, client_id, mode, difficulty, size, result, elapsed_sec, played_at, rows, cols, mines, skills_json, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).bind(
    userId, rec.id, rec.mode, rec.difficulty, rec.size, rec.result, rec.elapsedSec,
    rec.playedAt, rec.rows, rec.cols, rec.mines, rec.skillsJson, now
  ).run();
  return !!(res.meta && res.meta.changes === 1);
}

export async function refreshBestForConfig(env, userId, rec, now = Date.now()) {
  // 只从该用户合法胜利记录中取最小值，绝不直接采用客户端上报的 bests
  const row = await env.DB.prepare(`
    SELECT MIN(elapsed_sec) AS best FROM scores
    WHERE user_id = ? AND mode = ? AND difficulty = ? AND size = ? AND result = 'won'
  `).bind(userId, rec.mode, rec.difficulty, rec.size).first();
  if (!row || row.best == null) return false;
  const bestSec = Number(row.best);
  if (!Number.isFinite(bestSec) || bestSec < 0) return false;
  await env.DB.prepare(`
    INSERT INTO bests(user_id, mode, difficulty, size, best_sec, updated_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id, mode, difficulty, size) DO UPDATE SET
      best_sec = excluded.best_sec,
      updated_at = excluded.updated_at
    WHERE excluded.best_sec < bests.best_sec
  `).bind(userId, rec.mode, rec.difficulty, rec.size, bestSec, now).run();
  return true;
}

export async function processRecordsBatch(env, userId, records, now = Date.now()) {
  let inserted = 0;
  let duplicates = 0;
  const affected = new Map();
  for (const rec of records) {
    const ok = await insertScore(env, userId, rec, now);
    if (ok) {
      inserted++;
      affected.set(bestKey(rec.mode, rec.difficulty, rec.size), rec);
    } else {
      duplicates++;
      // 重复上传不重复记录；仍把配置加入刷新集合，以修复可能缺失的 bests 投影
      const k = bestKey(rec.mode, rec.difficulty, rec.size);
      if (!affected.has(k)) affected.set(k, rec);
    }
  }
  let bestsRefreshed = 0;
  for (const rec of affected.values()) {
    if (await refreshBestForConfig(env, userId, rec, now)) bestsRefreshed++;
  }
  if (inserted > 0) {
    await recordDbWrites(env, inserted, 'scores_insert');
    await recordDbWrites(env, bestsRefreshed, 'bests_upsert');
  }
  return { inserted, duplicates, bestsRefreshed, affectedConfigs: affected.size };
}