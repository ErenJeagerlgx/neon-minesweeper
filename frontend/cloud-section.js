/* ============================================================
   独立账号登录（Cloudflare Workers + D1）& 云端战绩同步
   ============================================================ */
const CLOUD_LS_GUEST_HISTORY = 'neon-minesweeper-history-v1';
const CLOUD_LS_LOGIN_PENDING = 'neon-minesweeper-login-pending-v1';
const CLOUD_LS_GUEST_BEST_BACKUP = 'neon-minesweeper-guest-best-backup-v1';
const CLOUD_LS_HISTORY_PREFIX = 'neon-minesweeper-history-v1:user:';
const CLOUD_LS_PENDING_PREFIX = 'neon-minesweeper-pending-v1:user:';
const CLOUD_LS_CACHE_PREFIX = 'neon-minesweeper-cloud-cache-v1:';
const CLOUD_LS_UNFINISHED_PREFIX = 'neon-minesweeper-unfinished-v1:user:';
const CLOUD_LS_UNFINISHED_DISCARD_PREFIX = 'neon-minesweeper-unfinished-discard-v1:user:';
const CLOUD_TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const CLOUD_USER_SVG = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="currentColor" opacity=".92"/><path d="M4.5 20c.8-4.2 3.7-6.5 7.5-6.5s6.7 2.3 7.5 6.5" fill="currentColor" opacity=".88"/></svg>';
const CLOUD_FALLBACK_AVATAR = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#1fd68a"/><stop offset="1" stop-color="#36e7ff"/></linearGradient></defs><rect width="96" height="96" rx="48" fill="#071126"/><circle cx="48" cy="48" r="40" fill="url(#g)" opacity=".26"/><circle cx="48" cy="36" r="15" fill="#dffbff"/><path d="M20 80c3-16 14-25 28-25s25 9 28 25" fill="#dffbff"/></svg>');
const CLOUD_ALL_CONFIG_KEYS = (() => {
  const out = [];
  for (const mode of ['normal', 'skill']) for (const d of DIFF_ORDER) for (const z of SIZE_ORDER) out.push({ mode, difficulty: d, size: z, key: mode + ':' + d + ':' + z });
  return out;
})();
const CLOUD_ERROR_TEXT = {
  invalid_credentials: ['用户名或密码错误', 'Incorrect username or password'],
  too_many_attempts: ['尝试次数过多，请稍后再试', 'Too many attempts. Please try again later.'],
  registration_rate_limited: ['该网络注册次数已达上限，请稍后再试', 'Registration limit reached for this network. Please try again later.'],
  registration_closed: ['公开注册已暂时关闭，已有账号仍可正常登录', 'Public registration is temporarily closed. Existing accounts can still sign in.'],
  turnstile_failed: ['人机验证未通过，请重新验证后再试', 'Verification failed. Please verify again.'],
  turnstile_unavailable: ['人机验证服务暂时不可用，请稍后重试', 'Verification service is temporarily unavailable. Please try again later.'],
  username_taken: ['该用户名已被使用，请换一个', 'That username is already taken.'],
  invalid_username: ['用户名需为 3–24 位字母、数字或下划线', 'Username must be 3–24 letters, numbers or underscores.'],
  invalid_password: ['密码长度需为 8–128 位', 'Password must be 8–128 characters.'],
  unauthorized: ['请先登录', 'Please sign in first'],
  invalid_request: ['请求格式错误', 'Invalid request'],
  invalid_record: ['战绩数据不合法', 'Invalid match record'],
  invalid_unfinished_game: ['未完成对局数据不合法', 'Invalid unfinished game data'],
  payload_too_large: ['请求内容过大', 'Request body is too large'],
  too_many_records: ['单次同步记录过多', 'Too many records in one sync'],
  invalid_json: ['请求格式错误', 'Invalid request format'],
  invalid_json_object: ['请求格式错误', 'Invalid request format'],
  bad_origin: ['请求来源校验失败，请刷新页面重试', 'Request origin check failed. Refresh the page and try again.'],
  unsupported_media_type: ['请求格式错误', 'Unsupported request format'],
  not_found: ['接口不存在', 'Endpoint not found'],
  internal_error: ['服务器暂时不可用，请稍后重试', 'Server error. Please try again later.'],
  network_error: ['网络异常，请检查连接后重试', 'Network error. Please check your connection and try again.'],
  sync_failed: ['同步失败', 'Sync failed'],
  guest_sync_failed: ['游客战绩合并失败', 'Guest record merge failed'],
  bad_response: ['服务器返回了无法识别的内容', 'Invalid server response'],
  'Failed to fetch': ['网络异常，请检查连接后重试', 'Network error. Please check your connection and try again.'],
  'Load failed': ['网络异常，请检查连接后重试', 'Network error. Please check your connection and try again.'],
  'NetworkError when attempting to fetch resource.': ['网络异常，请检查连接后重试', 'Network error. Please check your connection and try again.']
};

const Cloud = {
  disabled: (() => {
    try {
      const meta = document.querySelector('meta[name="neon-cloud-disabled"]');
      return !!(meta && meta.getAttribute('content') === '1');
    } catch (err) { return false; }
  })(),
  protocolOk: (location.protocol === 'http:' || location.protocol === 'https:'),
  apiBase: (() => {
    try {
      if (typeof window.NEON_API_BASE === 'string') return window.NEON_API_BASE;
      const meta = document.querySelector('meta[name="neon-api-base"]');
      return meta ? String(meta.getAttribute('content') || '') : '';
    } catch (err) { return ''; }
  })(),
  available: false,
  ready: false,
  user: null,
  config: {
    provider: 'cloudflare-workers-d1', storage: 'd1',
    registrationEnabled: true, registrationClosedReason: '',
    turnstileSiteKey: '', wechatConfigured: false, demoLogin: false
  },
  bests: {},
  records: [],
  totals: { games: 0, wins: 0, losses: 0, bestCount: 0 },
  unfinished: null,
  syncState: 'local',
  syncError: '',
  syncing: false,
  syncPromise: null,
  dirty: false,
  initialized: false,
  authMode: 'login',
  authBusy: false,
  authError: '',
  turnstileWidgetId: null,
  turnstileToken: '',
  turnstileLoading: false,
  turnstileLang: '',
  turnstileError: '',
  turnstileScriptPromise: null
};

function cloudParseJson(key, fallback) {
  const raw = safeGet(key);
  if (raw == null || raw === '') return fallback;
  try { const v = JSON.parse(raw); return v == null ? fallback : v; } catch (err) { return fallback; }
}
function cloudReadGuestHistory() {
  const arr = cloudParseJson(CLOUD_LS_GUEST_HISTORY, []);
  return Array.isArray(arr) ? arr.filter((r) => r && typeof r === 'object' && r.id) : [];
}
function cloudWriteGuestHistory(items) {
  safeSet(CLOUD_LS_GUEST_HISTORY, JSON.stringify((items || []).slice(0, 120)));
}
function cloudPendingKey(uid) { return CLOUD_LS_PENDING_PREFIX + uid; }
function cloudReadPending(uid) {
  if (!uid) return [];
  const arr = cloudParseJson(cloudPendingKey(uid), []);
  return Array.isArray(arr) ? arr.filter((r) => r && typeof r === 'object' && r.id) : [];
}
function cloudWritePending(uid, items) {
  if (!uid) return;
  safeSet(cloudPendingKey(uid), JSON.stringify((items || []).slice(0, 300)));
}
function cloudCacheKey(uid) { return CLOUD_LS_CACHE_PREFIX + uid; }
function cloudSaveCache() {
  if (!Cloud.user) return;
  try {
    const cache = {};
    if (Cloud.user && typeof Cloud.user === 'object') cache.profile = Cloud.user;
    safeSet(cloudCacheKey(Cloud.user.id), JSON.stringify({
      profile: Cloud.user, bests: Cloud.bests, records: Cloud.records.slice(0, 120),
      totals: Cloud.totals, cachedAt: Date.now()
    }));
  } catch (err) { /* ignore quota errors */ }
}
function cloudCollectLocalBests() {
  const out = {};
  for (const item of CLOUD_ALL_CONFIG_KEYS) {
    const raw = safeGet('neon-minesweeper-best-v1:' + item.key);
    if (raw != null && raw !== '') {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0) out[item.key] = Math.round(n);
    }
  }
  return out;
}
function cloudApplyBestsSnapshot(bests) {
  bests = bests && typeof bests === 'object' ? bests : {};
  for (const item of CLOUD_ALL_CONFIG_KEYS) {
    const storageKey = 'neon-minesweeper-best-v1:' + item.key;
    const val = bests[item.key];
    if (val == null || !Number.isFinite(Number(val)) || Number(val) < 0) { safeRemove(storageKey); }
    else { safeSet(storageKey, String(Math.round(Number(val)))); }
  }
  bestCache.clear();
  if (el && el.bestTime) updateConfigUI();
}
function cloudBackupGuestBests() {
  const bests = cloudCollectLocalBests();
  safeSet(CLOUD_LS_GUEST_BEST_BACKUP, JSON.stringify(bests));
  return bests;
}
function cloudReadGuestBackup() {
  const b = cloudParseJson(CLOUD_LS_GUEST_BEST_BACKUP, {});
  return (b && typeof b === 'object' && !Array.isArray(b)) ? b : {};
}
function cloudPrepareLogin() {
  cloudBackupGuestBests();
  safeSet(CLOUD_LS_LOGIN_PENDING, '1');
}
function displayNickname(user) {
  if (!user) return T('玩家', 'Player');
  return String(user.username || user.nickname || '').trim() || T('玩家', 'Player');
}
function cloudErrorText(msg) {
  const key = String(msg == null ? '' : msg);
  const pair = CLOUD_ERROR_TEXT[key];
  if (pair) return LANG === 'en' ? pair[1] : pair[0];
  if (!key) return LANG === 'en' ? 'Network error' : '网络异常';
  if (LANG === 'en') return /[\u4e00-\u9fff]/.test(key) ? 'Request failed' : key;
  return key;
}
function cloudApiUrl(path) {
  const base = String(Cloud.apiBase || '').replace(/\/+$/, '');
  return base + path;
}
async function cloudApi(path, opts) {
  if (Cloud.disabled) { const err = new Error('cloud_disabled'); err.code = 'cloud_disabled'; throw err; }
  opts = opts || {};
  const init = {
    method: opts.method || 'GET',
    credentials: 'include',
    headers: {
      'Accept': 'application/json',
      'X-Neon-Requested-With': 'neon-minesweeper'
    }
  };
  if (opts.body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.body);
  }
  if (opts.keepalive) init.keepalive = true;
  const controller = new AbortController();
  const timer = setTimeout(() => { try { controller.abort(); } catch (err) {} }, opts.timeout || 15000);
  init.signal = controller.signal;
  try {
    const res = await fetch(cloudApiUrl(path), init);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    let data = null;
    if (ct.includes('application/json')) data = await res.json();
    else {
      const text = await res.text();
      try { data = JSON.parse(text); } catch (err) { data = { ok: false, error: 'bad_response' }; }
    }
    if (!res.ok || !data || data.ok === false) {
      const err = new Error((data && (data.error || data.message)) || ('http_' + res.status));
      err.status = res.status;
      err.code = data && data.error;
      err.retryAfter = Number((data && data.retryAfter) || res.headers.get('retry-after') || 0) || 0;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}
function cloudMakeRecord(result) {
  let id = '';
  try { if (window.crypto && typeof window.crypto.randomUUID === 'function') id = window.crypto.randomUUID(); } catch (err) {}
  if (!id) id = 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  const skills = S.mode === 'skill' ? {
    boomTier: boomTierInfo().label,
    boomUsed: S.stats.boomUsed, boomMines: S.stats.boomMines,
    sweepUsed: S.stats.sweepUsed, sweepMines: S.stats.sweepMines,
    guessUsed: S.stats.guessUsed, guessMines: S.stats.guessMines,
    immortalUsed: S.stats.immortalUsed, immortalSaves: S.stats.immortalSaves,
    reviveUsed: S.stats.reviveUsed
  } : null;
  return {
    id: id,
    mode: S.mode, difficulty: S.difficulty, size: S.size,
    result: result, elapsedSec: Math.max(0, Math.round(S.elapsed || 0)),
    playedAt: new Date().toISOString(),
    rows: S.rows, cols: S.cols, mines: S.totalMines,
    skills: skills
  };
}
function recordFinishedGame(result) {
  if (S.recorded) return null;
  if (result !== 'won' && result !== 'lost') return null;
  S.recorded = true;
  const rec = cloudMakeRecord(result);
  if (Cloud.user) {
    Cloud.records.unshift(rec);
    Cloud.records = cloudMergeRecords(Cloud.records, []).slice(0, 200);
    Cloud.totals = cloudTotalsWithOptimistic(Cloud.totals, rec);
    if (result === 'won') {
      const k = rec.mode + ':' + rec.difficulty + ':' + rec.size;
      if (Cloud.bests[k] == null || rec.elapsedSec < Cloud.bests[k]) Cloud.bests[k] = rec.elapsedSec;
      Cloud.totals.bestCount = Object.keys(Cloud.bests).length;
    }
    cloudSaveCache();
    const list = cloudReadPending(Cloud.user.id);
    list.unshift(rec);
    cloudWritePending(Cloud.user.id, list);
    renderCloudUI();
    cloudScheduleSync();
    cloudHandleRoundEnded();
  } else {
    const hist = cloudReadGuestHistory();
    hist.unshift(rec);
    cloudWriteGuestHistory(hist);
    if (safeGet(CLOUD_LS_LOGIN_PENDING) === '1') cloudBackupGuestBests();
    renderCloudUI();
  }
  return rec;
}
function cloudTotalsWithOptimistic(base, rec) {
  const t = Object.assign({ games: 0, wins: 0, losses: 0, bestCount: 0 }, base || {});
  t.games = Number(t.games || 0) + 1;
  if (rec.result === 'won') t.wins = Number(t.wins || 0) + 1;
  else t.losses = Number(t.losses || 0) + 1;
  return t;
}
function cloudMergeRecords(primary, secondary) {
  const map = new Map();
  for (const r of (Array.isArray(secondary) ? secondary : [])) {
    if (r && r.id) map.set(r.id, r);
  }
  for (const r of (Array.isArray(primary) ? primary : [])) {
    if (r && r.id) map.set(r.id, r);
  }
  return Array.from(map.values()).sort((a, b) => {
    const ta = Date.parse(a.playedAt || '') || 0, tb = Date.parse(b.playedAt || '') || 0;
    return tb - ta;
  });
}

/* ---------- 未完成对局：单槽云端暂存 / 每 10 秒自动保存 / 关闭前选择 / 恢复提示 ---------- */
const CLOUD_UNFINISHED_AUTOSAVE_MS = 10000;
const CloudUnfinishedState = {
  leaveTimer: 0,
  restoreTimer: 0,
  leavePromptAt: 0,
  saveBusy: false,
  manualUploadBusy: false,
  savedUid: '',
  savedDigest: '',
  skipUid: '',
  skipDigest: '',
  autoTimer: 0,
  slotQueue: Promise.resolve(),
  slotPending: 0,
  discardSeq: 0,
  lastAutoSaveAt: 0,
  lastAutoSaveSource: ''
};
function cloudUnfinishedKey(uid) { return CLOUD_LS_UNFINISHED_PREFIX + uid; }
function cloudUnfinishedDiscardKey(uid) { return CLOUD_LS_UNFINISHED_DISCARD_PREFIX + uid; }
function cloudReadLocalUnfinished(uid) {
  if (!uid) return null;
  const parsed = cloudParseJson(cloudUnfinishedKey(uid), null);
  if (!parsed) return null;
  const game = validateUnfinishedGame(parsed);
  if (!game) { safeRemove(cloudUnfinishedKey(uid)); return null; }
  return game;
}
function cloudWriteLocalUnfinished(uid, game) {
  if (!uid || !game) return;
  try { safeSet(cloudUnfinishedKey(uid), JSON.stringify(game)); } catch (err) {}
}
function cloudClearLocalUnfinished(uid) {
  if (uid) safeRemove(cloudUnfinishedKey(uid));
}
function cloudUnfinishedDigest(game) {
  if (!game || typeof game !== 'object') return '';
  try {
    return [
      game.mode, game.difficulty, game.size, game.rows, game.cols, game.mines, game.board,
      game.flagMode ? 1 : 0,
      game.stats ? JSON.stringify(game.stats) : '',
      game.skills ? JSON.stringify(game.skills) : ''
    ].join('|');
  } catch (err) { return ''; }
}
function cloudCurrentUnfinishedDigest() {
  if (!Cloud.user || S.status !== 'playing' || !S.minesPlaced) return '';
  const game = serializeUnfinishedGame();
  return game ? cloudUnfinishedDigest(game) : '';
}
function cloudUnfinishedLeaveHandled() {
  if (!Cloud.user) return false;
  const uid = Cloud.user.id;
  const digest = cloudCurrentUnfinishedDigest();
  if (!digest) return false;
  if (CloudUnfinishedState.savedUid === uid && CloudUnfinishedState.savedDigest === digest) return true;
  if (CloudUnfinishedState.skipUid === uid && CloudUnfinishedState.skipDigest === digest) return true;
  return false;
}
function cloudShouldWarnUnfinished() {
  if (Cloud.disabled || !Cloud.user) return false;
  if (!canSaveUnfinishedGame()) return false;
  return !cloudUnfinishedLeaveHandled();
}
function cloudEnqueueUnfinishedWrite(task) {
  CloudUnfinishedState.slotPending++;
  const prev = CloudUnfinishedState.slotQueue || Promise.resolve();
  const run = prev.catch(() => {}).then(() => task());
  const settled = run.finally(() => {
    CloudUnfinishedState.slotPending = Math.max(0, CloudUnfinishedState.slotPending - 1);
  });
  CloudUnfinishedState.slotQueue = settled.catch(() => {});
  return settled;
}
function cloudAutoSaveUnfinished(source) {
  if (Cloud.disabled || !Cloud.user) return Promise.resolve(false);
  if (CloudUnfinishedState.saveBusy) return Promise.resolve(false);
  if (!canSaveUnfinishedGame()) return Promise.resolve(false);
  const uid = Cloud.user.id;
  const seq = CloudUnfinishedState.discardSeq;
  return cloudEnqueueUnfinishedWrite(async () => {
    if (Cloud.disabled || !Cloud.user || Cloud.user.id !== uid) return false;
    if (CloudUnfinishedState.discardSeq !== seq) return false;
    if (!canSaveUnfinishedGame()) return false;
    const game = serializeUnfinishedGame();
    if (!game) return false;
    try {
      const data = await cloudApi('/api/unfinished', { method: 'POST', body: { game: game }, timeout: 8000 });
      const normalized = data && data.unfinished ? validateUnfinishedGame(data.unfinished) : null;
      if (!normalized) return false;
      if (!Cloud.user || Cloud.user.id !== uid || CloudUnfinishedState.discardSeq !== seq) return false;
      Cloud.unfinished = normalized;
      cloudClearLocalUnfinished(uid);
      safeRemove(cloudUnfinishedDiscardKey(uid));
      CloudUnfinishedState.lastAutoSaveAt = Date.now();
      CloudUnfinishedState.lastAutoSaveSource = source || 'interval';
      return true;
    } catch (err) { return false; }
  }).catch(() => false);
}
function cloudStartUnfinishedAutoSaveTimer() {
  if (CloudUnfinishedState.autoTimer) return;
  CloudUnfinishedState.autoTimer = setInterval(() => {
    cloudAutoSaveUnfinished('interval');
  }, CLOUD_UNFINISHED_AUTOSAVE_MS);
}
function cloudRenderUnfinishedUploadBtn() {
  if (!el || !el.unfinishedUploadBtn) return;
  if (Cloud.disabled || !Cloud.user) {
    el.unfinishedUploadBtn.classList.add('hidden');
    el.unfinishedUploadBtn.setAttribute('aria-hidden', 'true');
    el.unfinishedUploadBtn.tabIndex = -1;
    return;
  }
  el.unfinishedUploadBtn.classList.remove('hidden');
  el.unfinishedUploadBtn.removeAttribute('aria-hidden');
  el.unfinishedUploadBtn.tabIndex = 0;
  const busy = !!CloudUnfinishedState.manualUploadBusy;
  el.unfinishedUploadBtn.disabled = busy;
  el.unfinishedUploadBtn.classList.toggle('uploading', busy);
  el.unfinishedUploadBtn.textContent = busy
    ? T('☁️ 上传中…', '☁️ Uploading…')
    : T('☁️ 上传对局', '☁️ Upload Round');
  let title = '';
  if (busy) title = T('正在上传当前未完成对局…', 'Uploading the current unfinished round…');
  else if (!canSaveUnfinishedGame()) title = T('开局并翻开第一格后可上传未完成对局', 'Start a round and reveal the first cell to upload an unfinished round');
  else title = T('手动上传当前未完成对局到云端（覆盖该账号唯一的云端存档）', 'Upload the current unfinished round to the cloud (overwrites your account’s single cloud save)');
  el.unfinishedUploadBtn.title = title;
  el.unfinishedUploadBtn.setAttribute('aria-label', title);
}
async function cloudManualUploadUnfinished() {
  if (Cloud.disabled) return false;
  if (!Cloud.user) {
    showToast(BI('请先登录账号，再上传未完成对局', 'Please sign in to upload an unfinished round.'), 'info', 3000);
    cloudOpenAccountModal();
    return false;
  }
  if (CloudUnfinishedState.manualUploadBusy) return false;
  if (!canSaveUnfinishedGame()) {
    let msg = BI('尚未开局：开始并翻开第一格后可上传', 'Not started yet: begin a round and reveal the first cell to upload.');
    if (Afterglow.isActive() || Afterglow.isPending()) msg = BI('结算演出进行中，稍后即可上传', 'Post-round presentation is running; please upload shortly.');
    else if (S.status === 'won' || S.status === 'lost') msg = BI('当前对局已结算，不能上传未完成对局', 'This round has ended and cannot be uploaded as an unfinished round.');
    showToast(msg, 'info', 3000);
    return false;
  }
  const uid = Cloud.user.id;
  const seq = CloudUnfinishedState.discardSeq;
  CloudUnfinishedState.manualUploadBusy = true;
  cloudRenderUnfinishedUploadBtn();
  let saved = false;
  let aborted = false;
  try {
    await cloudEnqueueUnfinishedWrite(async () => {
      if (Cloud.disabled || !Cloud.user || Cloud.user.id !== uid || CloudUnfinishedState.discardSeq !== seq) { aborted = true; return; }
      const game = serializeUnfinishedGame();
      if (!game) { aborted = true; return; }
      // 先写本地待补传草稿：即使上传请求失败，下次联网登录也能补传并恢复
      cloudWriteLocalUnfinished(uid, game);
      Cloud.unfinished = game;
      try {
        const data = await cloudApi('/api/unfinished', { method: 'POST', body: { game: game }, timeout: 12000 });
        const normalized = data && data.unfinished ? validateUnfinishedGame(data.unfinished) : null;
        if (!normalized) return;
        if (Cloud.disabled || !Cloud.user || Cloud.user.id !== uid || CloudUnfinishedState.discardSeq !== seq) { aborted = true; return; }
        Cloud.unfinished = normalized;
        cloudClearLocalUnfinished(uid);
        safeRemove(cloudUnfinishedDiscardKey(uid));
        CloudUnfinishedState.lastAutoSaveAt = Date.now();
        CloudUnfinishedState.lastAutoSaveSource = 'manual';
        CloudUnfinishedState.savedUid = uid;
        CloudUnfinishedState.savedDigest = cloudUnfinishedDigest(game);
        CloudUnfinishedState.skipUid = '';
        CloudUnfinishedState.skipDigest = '';
        saved = true;
      } catch (err) { saved = false; }
    });
  } catch (err) { aborted = true; }
  CloudUnfinishedState.manualUploadBusy = false;
  cloudRenderUnfinishedUploadBtn();
  if (aborted) return false;
  showToast(saved
    ? BI('当前对局已上传到云端，下次登录后可继续', 'Current round uploaded to the cloud. Sign in again to continue.')
    : BI('网络异常，本局已暂存在本机；下次联网打开并登录后会补传', 'Network issue: saved on this device; it will upload next time you open the page online.'),
    saved ? 'success' : 'warn', 3200);
  return saved;
}
function cloudHandleNewGameStart(reason) {
  if (reason === 'restore') return;
  if (Cloud.disabled || !Cloud.user) return;
  const uid = Cloud.user.id;
  // 重新开始 / 换配置 / 再来一局：先清空旧云端存档，为这一局后续自动保存让出单槽
  Cloud.unfinished = null;
  CloudUnfinishedState.savedUid = ''; CloudUnfinishedState.savedDigest = '';
  CloudUnfinishedState.skipUid = ''; CloudUnfinishedState.skipDigest = '';
  cloudClearLocalUnfinished(uid);
  const seq = ++CloudUnfinishedState.discardSeq;
  safeSet(cloudUnfinishedDiscardKey(uid), '1');
  cloudEnqueueUnfinishedWrite(async () => {
    if (Cloud.disabled || !Cloud.user || Cloud.user.id !== uid) return false;
    try {
      await cloudApi('/api/unfinished/discard', { method: 'POST', body: {}, timeout: 8000 });
      if (CloudUnfinishedState.discardSeq === seq && !cloudReadLocalUnfinished(uid) && Cloud.user && Cloud.user.id === uid) safeRemove(cloudUnfinishedDiscardKey(uid));
      return true;
    } catch (err) { return false; }
  }).catch(() => false);
}
function cloudHandleRoundEnded() {
  if (Cloud.disabled || !Cloud.user) return;
  const uid = Cloud.user.id;
  // 已结算的对局不再是可以恢复的“未完成对局”，立即清空单槽
  Cloud.unfinished = null;
  CloudUnfinishedState.savedUid = ''; CloudUnfinishedState.savedDigest = '';
  CloudUnfinishedState.skipUid = ''; CloudUnfinishedState.skipDigest = '';
  cloudClearLocalUnfinished(uid);
  const seq = ++CloudUnfinishedState.discardSeq;
  safeSet(cloudUnfinishedDiscardKey(uid), '1');
  cloudEnqueueUnfinishedWrite(async () => {
    if (Cloud.disabled || !Cloud.user || Cloud.user.id !== uid) return false;
    try {
      await cloudApi('/api/unfinished/discard', { method: 'POST', body: {}, timeout: 10000 });
      if (CloudUnfinishedState.discardSeq === seq && !cloudReadLocalUnfinished(uid) && Cloud.user && Cloud.user.id === uid) safeRemove(cloudUnfinishedDiscardKey(uid));
      return true;
    } catch (err) { return false; }
  }).catch(() => false);
}
function cloudScheduleUnfinishedRestorePrompt(delay) {
  clearTimeout(CloudUnfinishedState.restoreTimer);
  CloudUnfinishedState.restoreTimer = setTimeout(() => {
    CloudUnfinishedState.restoreTimer = 0;
    cloudOfferUnfinishedRestore();
  }, typeof delay === 'number' ? delay : 100);
}
function cloudOfferUnfinishedRestore() {
  if (Cloud.disabled || !Cloud.user || !Cloud.unfinished) return;
  const game = validateUnfinishedGame(Cloud.unfinished);
  if (!game) { Cloud.unfinished = null; return; }
  Cloud.unfinished = game;
  // 用户正在对局或正在结算/浏览其他弹窗时绝不打断，云端暂存留到下次打开再提示
  if (S.status !== 'ready' || isModalOpen()) return;
  cloudOpenUnfinishedRestoreModal(game);
}
async function cloudResolveUnfinishedForUser(snapshot, uid) {
  if (!uid) { Cloud.unfinished = null; return null; }
  const discardKey = cloudUnfinishedDiscardKey(uid);
  const localPending = cloudReadLocalUnfinished(uid);
  const discardPending = safeGet(discardKey) === '1';
  if (discardPending && !localPending) {
    try {
      await cloudApi('/api/unfinished/discard', { method: 'POST', body: {}, timeout: 10000 });
      safeRemove(discardKey);
    } catch (err) { /* 保留标记，下次登录重试 */ }
  }
  if (localPending) {
    try {
      const saved = await cloudApi('/api/unfinished', { method: 'POST', body: { game: localPending }, timeout: 12000 });
      const normalized = saved && saved.unfinished ? validateUnfinishedGame(saved.unfinished) : null;
      if (normalized) {
        cloudClearLocalUnfinished(uid);
        safeRemove(discardKey);
        Cloud.unfinished = normalized;
        return Cloud.unfinished;
      }
    } catch (err) { /* 离线/异常：保留本地待上传，并先用本地草稿恢复 */ }
    Cloud.unfinished = localPending;
    return Cloud.unfinished;
  }
  if (discardPending) { Cloud.unfinished = null; return null; }
  const serverGame = snapshot && snapshot.unfinished ? validateUnfinishedGame(snapshot.unfinished) : null;
  Cloud.unfinished = serverGame;
  return Cloud.unfinished;
}
function cloudOpenUnfinishedRestoreModal(game) {
  if (!el || !el.unfinishedRestoreModal) return;
  const valid = validateUnfinishedGame(game);
  if (!valid) return;
  Cloud.unfinished = valid;
  if (el.unfinishedRestoreKicker) el.unfinishedRestoreKicker.textContent = T('云端暂存', 'CLOUD SAVE FOUND');
  if (el.unfinishedRestoreTitle) el.unfinishedRestoreTitle.textContent = T('发现未完成对局', 'Unfinished Game Found');
  if (el.unfinishedRestoreText) el.unfinishedRestoreText.textContent = T(
    '检测到有一局尚未结束的对局，可以继续上次的进度。',
    'An unfinished round was saved to your account. Continue where you left off?'
  );
  if (el.unfinishedRestoreSummary) el.unfinishedRestoreSummary.textContent = unfinishedSummary(valid);
  if (el.unfinishedRestoreNote) el.unfinishedRestoreNote.textContent = T(
    '继续后将恢复棋盘、已用时间与技能状态；选择「重新开始」会直接清空云端存档，为新的对局做准备。',
    'Continuing restores the board, elapsed time and skill states. “Start New Game” clears the cloud save and prepares a fresh round.'
  );
  if (el.unfinishedRestoreBtn) {
    el.unfinishedRestoreBtn.textContent = T('继续上次对局', 'Continue Game');
    el.unfinishedRestoreBtn.disabled = false;
  }
  if (el.unfinishedDiscardBtn) {
    el.unfinishedDiscardBtn.textContent = T('重新开始', 'Start New Game');
    el.unfinishedDiscardBtn.disabled = false;
  }
  el.unfinishedRestoreModal.classList.remove('hidden');
  syncBodyLock();
  try { if (el.unfinishedRestoreBtn) el.unfinishedRestoreBtn.focus({ preventScroll: true }); } catch (err) {}
}
function cloudCloseUnfinishedRestoreModal() {
  if (!el || !el.unfinishedRestoreModal) return;
  el.unfinishedRestoreModal.classList.add('hidden');
  syncBodyLock();
}
async function cloudPurgeUnfinishedForUser(uid, opts) {
  if (!uid) return false;
  cloudClearLocalUnfinished(uid);
  const seq = ++CloudUnfinishedState.discardSeq;
  safeSet(cloudUnfinishedDiscardKey(uid), '1');
  try {
    await cloudEnqueueUnfinishedWrite(async () => {
      if (Cloud.disabled || !Cloud.user || Cloud.user.id !== uid) throw new Error('not_signed_in');
      await cloudApi('/api/unfinished/discard', {
        method: 'POST', body: {}, timeout: 10000, keepalive: !!(opts && opts.keepalive)
      });
      if (CloudUnfinishedState.discardSeq === seq && !cloudReadLocalUnfinished(uid) && Cloud.user && Cloud.user.id === uid) safeRemove(cloudUnfinishedDiscardKey(uid));
      return true;
    });
    return true;
  } catch (err) { return false; }
}
async function cloudAcceptUnfinishedRestore() {
  if (!Cloud.user || !Cloud.unfinished) { cloudCloseUnfinishedRestoreModal(); return; }
  const uid = Cloud.user.id;
  const game = Cloud.unfinished;
  if (el.unfinishedRestoreBtn) el.unfinishedRestoreBtn.disabled = true;
  const ok = applyUnfinishedGame(game);
  cloudCloseUnfinishedRestoreModal();
  cloudClearLocalUnfinished(uid);
  if (!ok) {
    Cloud.unfinished = null;
    await cloudPurgeUnfinishedForUser(uid);
    showToast(BI('未完成对局存档无法恢复，已开始新对局', 'Saved game could not be restored; starting fresh.'), 'warn', 3200);
    return;
  }
  // 恢复后保留云端单槽存档，后续自动保存/手动保存继续覆盖同一槽位；直到结算或玩家选择重新开始才清空
  Cloud.unfinished = game;
  safeRemove(cloudUnfinishedDiscardKey(uid));
  CloudUnfinishedState.savedUid = ''; CloudUnfinishedState.savedDigest = '';
  CloudUnfinishedState.skipUid = ''; CloudUnfinishedState.skipDigest = '';
}
async function cloudDiscardUnfinishedSave() {
  if (!Cloud.user) { cloudCloseUnfinishedRestoreModal(); return; }
  const uid = Cloud.user.id;
  Cloud.unfinished = null;
  CloudUnfinishedState.savedUid = ''; CloudUnfinishedState.savedDigest = '';
  CloudUnfinishedState.skipUid = ''; CloudUnfinishedState.skipDigest = '';
  if (el.unfinishedDiscardBtn) el.unfinishedDiscardBtn.disabled = true;
  cloudCloseUnfinishedRestoreModal();
  await cloudPurgeUnfinishedForUser(uid);
  showToast(BI('已清空云端存档，可以开始新对局', 'Cloud save cleared — ready for a new game'), 'info', 2600);
}
function cloudOpenLeaveChoiceModal() {
  if (!el || !el.unfinishedLeaveModal || Cloud.disabled) return;
  if (CloudUnfinishedState.saveBusy) return;
  if (!cloudShouldWarnUnfinished()) return;
  const game = serializeUnfinishedGame();
  if (!game) return;
  if (el.unfinishedLeaveKicker) el.unfinishedLeaveKicker.textContent = T('未完成对局', 'UNFINISHED ROUND');
  if (el.unfinishedLeaveTitle) el.unfinishedLeaveTitle.textContent = T('本局尚未结束', 'Unfinished Round');
  if (el.unfinishedLeaveText) el.unfinishedLeaveText.textContent = T(
    '是否保存本局进度？保存后下次打开网页并登录同一账号，可继续完成这局。',
    'Save this round? If saved, sign in with the same account next time you open the page to continue.'
  );
  if (el.unfinishedLeaveSummary) el.unfinishedLeaveSummary.textContent = unfinishedSummary(game);
  if (el.unfinishedLeaveNote) el.unfinishedLeaveNote.textContent = T(
    '点击「保存并离开」后会保存到云端并关闭提示，之后可放心关闭网页；「不保存并离开」不会保留本局进度。',
    '“Save & Leave” stores the round in the cloud and closes this prompt so you can close the page safely. “Don’t Save” keeps no progress.'
  );
  if (el.unfinishedSaveBtn) {
    el.unfinishedSaveBtn.textContent = T('保存并离开', 'Save & Leave');
    el.unfinishedSaveBtn.disabled = false;
  }
  if (el.unfinishedDiscardLeaveBtn) el.unfinishedDiscardLeaveBtn.textContent = T('不保存并离开', 'Don’t Save');
  if (el.unfinishedContinueBtn) el.unfinishedContinueBtn.textContent = T('继续游戏', 'Keep Playing');
  el.unfinishedLeaveModal.classList.remove('hidden');
  syncBodyLock();
  try { if (el.unfinishedSaveBtn) el.unfinishedSaveBtn.focus({ preventScroll: true }); } catch (err) {}
}
function cloudCloseLeaveChoiceModal() {
  if (!el || !el.unfinishedLeaveModal) return;
  el.unfinishedLeaveModal.classList.add('hidden');
  syncBodyLock();
}
async function cloudSaveAndLeave() {
  if (CloudUnfinishedState.saveBusy) return;
  if (!Cloud.user) { cloudCloseLeaveChoiceModal(); return; }
  const uid = Cloud.user.id;
  const seq = CloudUnfinishedState.discardSeq;
  CloudUnfinishedState.saveBusy = true;
  if (el.unfinishedSaveBtn) el.unfinishedSaveBtn.disabled = true;
  let game = null;
  let saved = false;
  let aborted = false;
  try {
    await cloudEnqueueUnfinishedWrite(async () => {
      if (!Cloud.user || Cloud.user.id !== uid || CloudUnfinishedState.discardSeq !== seq) { aborted = true; return; }
      const current = serializeUnfinishedGame();
      if (!current) { aborted = true; return; }
      game = current;
      cloudWriteLocalUnfinished(uid, current);
      Cloud.unfinished = current;
      try {
        const data = await cloudApi('/api/unfinished', { method: 'POST', body: { game: current }, timeout: 12000 });
        const normalized = data && data.unfinished ? validateUnfinishedGame(data.unfinished) : null;
        if (normalized) {
          Cloud.unfinished = normalized;
          cloudClearLocalUnfinished(uid);
          safeRemove(cloudUnfinishedDiscardKey(uid));
          saved = true;
        }
      } catch (err) { saved = false; }
    });
  } catch (err) {
    aborted = true;
  } finally {
    CloudUnfinishedState.saveBusy = false;
    if (el.unfinishedSaveBtn) el.unfinishedSaveBtn.disabled = false;
  }
  if (!game || aborted) { cloudCloseLeaveChoiceModal(); return; }
  CloudUnfinishedState.savedUid = uid;
  CloudUnfinishedState.savedDigest = cloudUnfinishedDigest(game);
  CloudUnfinishedState.skipUid = '';
  CloudUnfinishedState.skipDigest = '';
  cloudCloseLeaveChoiceModal();
  showToast(saved
    ? BI('本局已保存到云端，可以关闭网页；下次登录后可继续', 'Round saved to the cloud. You can close the page and continue next time you sign in.')
    : BI('网络异常，本局已暂存在本机；下次联网打开并登录后会补传并恢复', 'Network issue: saved on this device; it will upload and restore next time you open the page online.'),
    saved ? 'success' : 'warn', 3600);
}
async function cloudDiscardAndLeave() {
  if (CloudUnfinishedState.saveBusy) return;
  if (!Cloud.user) { cloudCloseLeaveChoiceModal(); return; }
  const uid = Cloud.user.id;
  const digest = cloudCurrentUnfinishedDigest();
  CloudUnfinishedState.skipUid = uid;
  CloudUnfinishedState.skipDigest = digest;
  CloudUnfinishedState.savedUid = '';
  CloudUnfinishedState.savedDigest = '';
  Cloud.unfinished = null;
  cloudCloseLeaveChoiceModal();
  await cloudPurgeUnfinishedForUser(uid);
  showToast(BI('已选择不保存本局，可以直接关闭网页', 'Chose not to save this round — you can close the page.'), 'info', 3000);
}
function cloudPersistUnfinishedForUnload() {
  if (Cloud.disabled || !Cloud.user) return;
  if (!cloudShouldWarnUnfinished()) return;
  const uid = Cloud.user.id;
  const game = serializeUnfinishedGame();
  if (!game) return;
  // 先同步写本地待上传，确保 keepalive 请求被系统中断时下次登录仍可补传
  cloudWriteLocalUnfinished(uid, game);
  Cloud.unfinished = game;
  try {
    cloudApi('/api/unfinished', { method: 'POST', body: { game: game }, timeout: 8000, keepalive: true })
      .then(() => {
        if (Cloud.user && Cloud.user.id === uid && safeGet(cloudUnfinishedKey(uid)) != null) {
          cloudClearLocalUnfinished(uid);
          safeRemove(cloudUnfinishedDiscardKey(uid));
        }
      })
      .catch(() => {});
  } catch (err) {}
}
function cloudHandleBeforeUnload(event) {
  if (!cloudShouldWarnUnfinished()) return undefined;
  CloudUnfinishedState.leavePromptAt = Date.now();
  clearTimeout(CloudUnfinishedState.leaveTimer);
  if (event) {
    event.preventDefault();
    event.returnValue = '';
  }
  CloudUnfinishedState.leaveTimer = setTimeout(() => {
    CloudUnfinishedState.leaveTimer = 0;
    if (CloudUnfinishedState.leavePromptAt) {
      CloudUnfinishedState.leavePromptAt = 0;
      cloudOpenLeaveChoiceModal();
    }
  }, 160);
  return '';
}
function cloudHandlePageHide() {
  if (Cloud.disabled || !Cloud.user) return;
  if (!cloudShouldWarnUnfinished()) return;
  cloudPersistUnfinishedForUnload();
}
function cloudCancelUnfinishedPrompts() {
  clearTimeout(CloudUnfinishedState.leaveTimer);
  clearTimeout(CloudUnfinishedState.restoreTimer);
  CloudUnfinishedState.leaveTimer = 0;
  CloudUnfinishedState.restoreTimer = 0;
  CloudUnfinishedState.leavePromptAt = 0;
  CloudUnfinishedState.saveBusy = false;
  if (el) {
    if (el.unfinishedRestoreModal) el.unfinishedRestoreModal.classList.add('hidden');
    if (el.unfinishedLeaveModal) el.unfinishedLeaveModal.classList.add('hidden');
    syncBodyLock();
  }
}
function cloudBindUnfinishedFlow() {
  if (Cloud.disabled || !el) return;
  if (el.unfinishedRestoreBtn) el.unfinishedRestoreBtn.addEventListener('click', () => { AudioFX.click(); cloudAcceptUnfinishedRestore(); });
  if (el.unfinishedDiscardBtn) el.unfinishedDiscardBtn.addEventListener('click', () => { AudioFX.click(); cloudDiscardUnfinishedSave(); });
  if (el.unfinishedSaveBtn) el.unfinishedSaveBtn.addEventListener('click', () => { AudioFX.click(); cloudSaveAndLeave(); });
  if (el.unfinishedDiscardLeaveBtn) el.unfinishedDiscardLeaveBtn.addEventListener('click', () => { AudioFX.click(); cloudDiscardAndLeave(); });
  if (el.unfinishedContinueBtn) el.unfinishedContinueBtn.addEventListener('click', () => { AudioFX.click(); cloudCloseLeaveChoiceModal(); });
  window.addEventListener('beforeunload', cloudHandleBeforeUnload);
  window.addEventListener('pagehide', cloudHandlePageHide);
  cloudStartUnfinishedAutoSaveTimer();
}

/* ---------- 国内直连版：本地未完成对局存档（多存档、不设数量上限） ---------- */
const LOCAL_SAVES_LS_KEY = 'neon-minesweeper-local-saves-v1';
const LocalSavesState = {
  list: [],
  loaded: false,
  bound: false,
  openConfirmClear: false,
  confirmTimer: 0,
  bootTimer: 0
};
function localSavesAvailable() {
  return typeof Cloud !== 'undefined' && Cloud.disabled === true;
}
function localSavesNewId() {
  let id = '';
  try { if (window.crypto && typeof window.crypto.randomUUID === 'function') id = window.crypto.randomUUID(); } catch (err) {}
  if (!id) id = 'ls-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  return id;
}
function localSavesNormalizeEntry(raw, seenIds) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const game = validateUnfinishedGame(raw.game);
  if (!game) return null;
  let id = (typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(raw.id)) ? raw.id : '';
  if (!id || (seenIds && seenIds.has(id))) id = localSavesNewId();
  if (seenIds) seenIds.add(id);
  const savedAt = (typeof raw.savedAt === 'string' && raw.savedAt.length <= 64)
    ? raw.savedAt
    : (game.savedAt || new Date().toISOString());
  return { id: id, savedAt: savedAt, game: game };
}
function localSavesReadStorage() {
  const raw = safeGet(LOCAL_SAVES_LS_KEY);
  if (raw == null || raw === '') return [];
  try {
    const parsed = JSON.parse(raw);
    const rows = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.saves) ? parsed.saves : []);
    const seen = new Set();
    const out = [];
    for (const item of rows) {
      const entry = localSavesNormalizeEntry(item, seen);
      if (entry) out.push(entry);
    }
    return out;
  } catch (err) { return []; }
}
function localSavesWriteStorage(list) {
  try { localStorage.setItem(LOCAL_SAVES_LS_KEY, JSON.stringify(list || [])); return true; }
  catch (err) { return false; }
}
function localSavesLoad() {
  const raw = safeGet(LOCAL_SAVES_LS_KEY);
  const list = localSavesReadStorage();
  LocalSavesState.list = list;
  LocalSavesState.loaded = true;
  if (raw != null && raw !== '') localSavesWriteStorage(list);
  return list;
}
function localSavesEnsure() {
  if (!LocalSavesState.loaded) localSavesLoad();
  return LocalSavesState.list;
}
function localSavesCanSaveCurrent() {
  if (!localSavesAvailable()) return false;
  return S.status === 'playing' && S.minesPlaced === true &&
    S.totalCells > 0 && S.cells.length === S.totalCells &&
    !Afterglow.isActive() && !Afterglow.isPending();
}
function localSavesFormatDate(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function localSavesDescribeGame(game) {
  const diffInfo = DIFFS[game.difficulty];
  const z = SIZES[game.size];
  const diff = diffInfo ? diffInfo.label : String(game.difficulty || '-');
  const sizeLabel = z ? (z.label + ' ' + z.code) : String(game.size || '-');
  const modeLabel = game.mode === 'skill' ? T('技能模式', 'Skill Mode') : T('普通模式', 'Normal Mode');
  const totalSafe = Math.max(0, (Number(game.rows) || 0) * (Number(game.cols) || 0) - (Number(game.mines) || 0));
  let revealedSafe = 0;
  if (typeof game.board === 'string' && /^[0-9a-fA-F]+$/.test(game.board)) {
    const totalCells = Math.min((Number(game.rows) || 0) * (Number(game.cols) || 0), Math.floor(game.board.length / 2));
    for (let i = 0; i < totalCells; i++) {
      const b = parseInt(game.board.slice(i * 2, i * 2 + 2), 16);
      if (!(b & 1) && (b & 2)) revealedSafe++;
    }
  }
  return {
    diff: diff, sizeLabel: sizeLabel, modeLabel: modeLabel,
    rows: game.rows, cols: game.cols, mines: game.mines,
    revealedSafe: revealedSafe, totalSafe: totalSafe,
    elapsed: formatTime(game.elapsedSec || 0), flagMode: !!game.flagMode
  };
}
function localSavesCreateCurrentEntry() {
  if (!localSavesCanSaveCurrent()) return { ok: false, reason: 'not_saveable' };
  let game = null;
  try { game = validateUnfinishedGame(serializeUnfinishedGame()); } catch (err) { game = null; }
  if (!game) return { ok: false, reason: 'invalid' };
  const entry = { id: localSavesNewId(), savedAt: new Date().toISOString(), game: game };
  const next = [entry].concat(localSavesEnsure());
  if (!localSavesWriteStorage(next)) return { ok: false, reason: 'quota' };
  LocalSavesState.list = next;
  LocalSavesState.openConfirmClear = false;
  return { ok: true, entry: entry, count: next.length };
}
function localSavesFindSameDigest(game) {
  const digest = cloudUnfinishedDigest(game);
  if (!digest) return false;
  return localSavesEnsure().some((entry) => cloudUnfinishedDigest(entry.game) === digest);
}
function localSavesOnSaveClick() {
  const res = localSavesCreateCurrentEntry();
  if (!res.ok) {
    if (res.reason === 'quota') {
      showToast(BI('浏览器本地存储空间不足，保存失败；请删除部分旧存档后重试', 'Browser storage is full — save failed. Delete some old saves and try again.'), 'warn', 3800);
    } else {
      showToast(BI('当前没有可保存的进行中对局', 'No in-progress round to save.'), 'info', 2400);
    }
    localSavesRefreshUI();
    return;
  }
  showToast(BI('已保存到本地存档（共 ' + res.count + ' 个存档）', 'Saved locally (' + res.count + ' ' + (res.count === 1 ? 'save' : 'saves') + ' total).'), 'success', 2800);
  localSavesRefreshUI();
}
function localSavesContinue(id) {
  if (!localSavesAvailable()) return;
  const list = localSavesEnsure();
  const entry = list.find((item) => item.id === id);
  if (!entry) {
    showToast(BI('该本地存档不存在或已损坏', 'That local save is missing or invalid.'), 'warn', 2800);
    localSavesRefreshUI();
    return;
  }
  // 读取另一份存档前，若当前有未结束的对局且内容与已有存档都不同，先自动存一份，避免进度丢失
  if (localSavesCanSaveCurrent()) {
    let current = null;
    try { current = validateUnfinishedGame(serializeUnfinishedGame()); } catch (err) { current = null; }
    if (current && cloudUnfinishedDigest(current) !== cloudUnfinishedDigest(entry.game) && !localSavesFindSameDigest(current)) {
      const res = localSavesCreateCurrentEntry();
      if (!res.ok) {
        showToast(res.reason === 'quota'
          ? BI('浏览器本地存储空间不足，当前对局无法自动保存；请先删除旧存档再继续此局', 'Browser storage is full: the current round could not be auto-saved. Delete an old save before continuing.')
          : BI('当前对局无法保存，已取消读取该存档', 'The current round could not be saved; loading that save was cancelled.'), 'warn', 3800);
        localSavesRefreshUI();
        return;
      }
      showToast(BI('当前对局已自动保存为本地存档', 'Current round was auto-saved locally.'), 'info', 2400);
    }
  }
  const ok = applyUnfinishedGame(entry.game);
  if (!ok) {
    showToast(BI('本地存档无法恢复，已保留该存档', 'Saved game could not be restored; the save was kept.'), 'warn', 3200);
    localSavesRefreshUI();
    return;
  }
  localSavesCloseModal();
}
function localSavesDelete(id) {
  const list = localSavesEnsure();
  const next = list.filter((item) => item.id !== id);
  if (next.length === list.length) return;
  if (!localSavesWriteStorage(next)) {
    showToast(BI('本地存储写入失败，未能删除存档', 'Could not update local storage.'), 'warn', 2800);
    return;
  }
  LocalSavesState.list = next;
  LocalSavesState.openConfirmClear = false;
  localSavesRefreshUI();
  showToast(BI('已删除该本地存档', 'Local save deleted.'), 'info', 2000);
}
function localSavesClearAll() {
  const list = localSavesEnsure();
  if (!list.length) return;
  if (!localSavesWriteStorage([])) {
    showToast(BI('本地存储写入失败，未能清空存档', 'Could not update local storage.'), 'warn', 2800);
    return;
  }
  LocalSavesState.list = [];
  LocalSavesState.openConfirmClear = false;
  localSavesRefreshUI();
  showToast(BI('已清空全部本地存档', 'All local saves cleared.'), 'info', 2400);
}
function localSavesRenderButton() {
  if (!el || !el.localSavesBtn || !localSavesAvailable()) return;
  const n = localSavesEnsure().length;
  el.localSavesBtn.classList.remove('hidden');
  el.localSavesBtn.textContent = n > 0 ? T('💾 本地存档 (' + n + ')', '💾 Local Saves (' + n + ')') : T('💾 本地存档', '💾 Local Saves');
  el.localSavesBtn.title = T('保存当前未完成对局，或读取本地存档（无数量上限）', 'Save the current unfinished round or load local saves (no save limit)');
}
function localSavesRenderModal() {
  if (!el || !el.localSavesModal || !localSavesAvailable()) return;
  const list = localSavesEnsure();
  if (el.localSavesTitle) el.localSavesTitle.textContent = T('本地存档', 'Local Saves');
  if (el.localSavesLead) el.localSavesLead.textContent = T(
    '国内直连版：未完成对局保存在此浏览器中，存档数量不设上限。',
    'China Direct Edition: unfinished rounds are stored in this browser with no limit on the number of saves.'
  );
  if (el.localSavesClose) {
    el.localSavesClose.setAttribute('aria-label', T('关闭本地存档', 'Close local saves'));
    el.localSavesClose.title = T('关闭本地存档', 'Close local saves');
  }
  if (el.localSaveCurrentLabel) el.localSaveCurrentLabel.textContent = T('当前对局', 'CURRENT ROUND');
  const canSave = localSavesCanSaveCurrent();
  if (el.localSaveCurrentSummary) {
    let summary = '';
    if (canSave) {
      let cur = null;
      try { cur = validateUnfinishedGame(serializeUnfinishedGame()); } catch (err) { cur = null; }
      if (cur) {
        const info = localSavesDescribeGame(cur);
        summary = T(
          info.diff + ' · ' + info.sizeLabel + ' · ' + info.modeLabel + ' · 已翻开 ' + info.revealedSafe + ' / ' + info.totalSafe + ' 个安全格 · 用时 ' + info.elapsed,
          info.diff + ' · ' + info.sizeLabel + ' · ' + info.modeLabel + ' · ' + info.revealedSafe + ' / ' + info.totalSafe + ' safe cells revealed · Time ' + info.elapsed
        );
      } else {
        summary = T('当前对局暂时无法保存', 'The current round cannot be saved right now.');
      }
    } else if (Afterglow.isActive() || Afterglow.isPending()) {
      summary = T('结算演出进行中，稍后即可保存。', 'Post-round presentation is running; you can save shortly.');
    } else if (S.status === 'won' || S.status === 'lost') {
      summary = T('当前对局已结算，不能保存；可在下方继续其他未完成对局。', 'This round has ended and cannot be saved; continue another saved round below.');
    } else {
      summary = T('尚未开局：开始并翻开第一格后可保存。', 'Not started yet: begin a round and reveal the first cell to save.');
    }
    el.localSaveCurrentSummary.textContent = summary;
  }
  if (el.localSaveNowBtn) {
    el.localSaveNowBtn.textContent = T('保存当前对局', 'Save Current Round');
    el.localSaveNowBtn.disabled = !canSave;
  }
  if (el.localSavesSectionLabel) el.localSavesSectionLabel.textContent = T('已保存对局', 'Saved Rounds');
  if (el.localSavesCount) el.localSavesCount.textContent = T('共 ' + list.length + ' 个', list.length + ' ' + (list.length === 1 ? 'SAVE' : 'SAVES'));
  if (el.localSavesNote) el.localSavesNote.textContent = T(
    '存档仅保存在此浏览器；点击「继续此局」可恢复棋盘、已用时间与技能状态。',
    'Saves stay in this browser only. Click “Continue” to restore the board, elapsed time and skill states.'
  );
  if (el.localSavesClearAllBtn) {
    el.localSavesClearAllBtn.classList.toggle('hidden', list.length === 0);
    el.localSavesClearAllBtn.textContent = LocalSavesState.openConfirmClear
      ? T('确认清空 (' + list.length + ')', 'Confirm Clear (' + list.length + ')')
      : T('清空全部', 'Clear All');
  }
  if (!el.localSavesList) return;
  if (!list.length) {
    el.localSavesList.innerHTML = '<div class="records-empty">' + T(
      '还没有本地存档。进行中的对局点击「保存当前对局」后会出现在这里；存档数量不设上限。',
      'No local saves yet. Save an in-progress round and it will appear here — no limit on saves.'
    ) + '</div>';
    return;
  }
  el.localSavesList.innerHTML = list.map((entry) => {
    const info = localSavesDescribeGame(entry.game);
    const title = info.diff + ' · ' + info.sizeLabel + ' · ' + info.cols + '×' + info.rows + ' · ' + info.mines + T(' 雷', ' mines');
    const meta = info.modeLabel + ' · ' +
      T('已翻开 ' + info.revealedSafe + ' / ' + info.totalSafe + ' 个安全格', info.revealedSafe + ' / ' + info.totalSafe + ' safe cells revealed') + ' · ' +
      T('用时 ' + info.elapsed, 'Time ' + info.elapsed) + (info.flagMode ? T(' · 标记模式', ' · Flag Mode') : '');
    const saved = T('保存于 ', 'Saved ') + (localSavesFormatDate(entry.savedAt) || '-');
    return '<div class="local-save-item" data-save-id="' + esc(entry.id) + '">' +
      '<div class="local-save-info">' +
        '<div class="local-save-title">' + esc(title) + '</div>' +
        '<div class="local-save-meta">' + esc(meta) + '</div>' +
        '<div class="local-save-date">' + esc(saved) + '</div>' +
      '</div>' +
      '<div class="local-save-actions">' +
        '<button class="primary-btn local-save-load-btn" type="button" data-local-save-action="load" data-save-id="' + esc(entry.id) + '">' + T('继续此局', 'Continue') + '</button>' +
        '<button class="ghost-btn danger local-save-del-btn" type="button" data-local-save-action="delete" data-save-id="' + esc(entry.id) + '">' + T('删除', 'Delete') + '</button>' +
      '</div>' +
    '</div>';
  }).join('');
}
function localSavesRefreshUI() {
  if (!localSavesAvailable()) return;
  localSavesRenderButton();
  if (el && el.localSavesModal && !el.localSavesModal.classList.contains('hidden')) localSavesRenderModal();
}
function localSavesOpenModal() {
  if (!localSavesAvailable() || !el || !el.localSavesModal) return;
  localSavesEnsure();
  LocalSavesState.openConfirmClear = false;
  localSavesRenderModal();
  el.localSavesModal.classList.remove('hidden');
  syncBodyLock();
  try { if (el.localSavesClose) el.localSavesClose.focus({ preventScroll: true }); } catch (err) {}
}
function localSavesCloseModal() {
  if (!el || !el.localSavesModal) return;
  el.localSavesModal.classList.add('hidden');
  LocalSavesState.openConfirmClear = false;
  clearTimeout(LocalSavesState.confirmTimer);
  LocalSavesState.confirmTimer = 0;
  syncBodyLock();
}
function localSavesBindUI() {
  if (!localSavesAvailable() || !el || LocalSavesState.bound) return;
  LocalSavesState.bound = true;
  if (el.localSavesBtn) el.localSavesBtn.addEventListener('click', () => { AudioFX.click(); localSavesOpenModal(); });
  if (el.localSavesClose) el.localSavesClose.addEventListener('click', localSavesCloseModal);
  if (el.localSavesModal) el.localSavesModal.addEventListener('click', (e) => { if (e.target === el.localSavesModal) localSavesCloseModal(); });
  if (el.localSaveNowBtn) el.localSaveNowBtn.addEventListener('click', () => { AudioFX.click(); localSavesOnSaveClick(); });
  if (el.localSavesList) el.localSavesList.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('[data-local-save-action]') : null;
    if (!btn || !el.localSavesList.contains(btn)) return;
    const id = btn.getAttribute('data-save-id') || '';
    const action = btn.getAttribute('data-local-save-action');
    AudioFX.click();
    if (action === 'load') localSavesContinue(id);
    else if (action === 'delete') localSavesDelete(id);
  });
  if (el.localSavesClearAllBtn) el.localSavesClearAllBtn.addEventListener('click', () => {
    AudioFX.click();
    const list = localSavesEnsure();
    if (!list.length) return;
    if (!LocalSavesState.openConfirmClear) {
      LocalSavesState.openConfirmClear = true;
      localSavesRenderModal();
      clearTimeout(LocalSavesState.confirmTimer);
      LocalSavesState.confirmTimer = setTimeout(() => {
        LocalSavesState.confirmTimer = 0;
        LocalSavesState.openConfirmClear = false;
        if (el && el.localSavesModal && !el.localSavesModal.classList.contains('hidden')) localSavesRenderModal();
      }, 3500);
      return;
    }
    clearTimeout(LocalSavesState.confirmTimer);
    LocalSavesState.confirmTimer = 0;
    localSavesClearAll();
  });
}
function localSavesInit() {
  if (!localSavesAvailable()) return;
  localSavesLoad();
  localSavesBindUI();
  localSavesRenderButton();
  if (LocalSavesState.list.length) {
    clearTimeout(LocalSavesState.bootTimer);
    LocalSavesState.bootTimer = setTimeout(() => {
      LocalSavesState.bootTimer = 0;
      if (!localSavesAvailable() || !LocalSavesState.list.length) return;
      if (S.status !== 'ready' || Afterglow.isActive() || Afterglow.isPending() || isModalOpen()) return;
      localSavesOpenModal();
    }, 350);
  }
}

function cloudApplySnapshot(snapshot, opts) {
  opts = opts || {};
  if (!snapshot) return;
  if (snapshot.user) Cloud.user = snapshot.user;
  if (snapshot.cloud) Cloud.config = Object.assign({}, Cloud.config, snapshot.cloud);
  const serverRecords = Array.isArray(snapshot.records) ? snapshot.records : [];
  const keep = Array.isArray(opts.keepPendingRecords) ? opts.keepPendingRecords : [];
  const serverIds = new Set(serverRecords.map((r) => r.id));
  const extra = keep.filter((r) => r && r.id && !serverIds.has(r.id));
  Cloud.bests = Object.assign({}, snapshot.bests || {});
  Cloud.records = cloudMergeRecords(extra, serverRecords).slice(0, 200);
  Cloud.totals = Object.assign({ games: 0, wins: 0, losses: 0, bestCount: 0 }, snapshot.totals || {});
  if (extra.length) {
    for (const r of extra) {
      Cloud.totals.games = Number(Cloud.totals.games || 0) + 1;
      if (r.result === 'won') Cloud.totals.wins = Number(Cloud.totals.wins || 0) + 1;
      else Cloud.totals.losses = Number(Cloud.totals.losses || 0) + 1;
    }
  }
  Cloud.totals.bestCount = Object.keys(Cloud.bests).length;
  cloudApplyBestsSnapshot(Cloud.bests);
  cloudSaveCache();
  renderCloudUI();
}
async function cloudAdoptAuthenticated(state, opts) {
  opts = opts || {};
  const fresh = !!opts.fresh;
  Cloud.user = state.user;
  Cloud.config = Object.assign({}, Cloud.config, state.cloud || {});
  let snapshot = state;
  const guestHistory = cloudReadGuestHistory();
  const shouldMergeGuest = fresh || guestHistory.length > 0;
  let mergeFailed = false;
  if (shouldMergeGuest) {
    const pending = cloudReadPending(Cloud.user.id);
    const payloadRecords = cloudMergeRecords(guestHistory.concat(pending), []);
    if (payloadRecords.length) {
      Cloud.syncState = 'syncing'; Cloud.syncError = ''; renderCloudUI();
      try {
        // 游客合并：服务端只接受合法战绩记录并幂等去重，最佳成绩由服务端计算（客户端 bests 不再上送）
        const synced = await cloudApi('/api/scores/merge', { method: 'POST', body: { records: payloadRecords }, timeout: 25000 });
        snapshot = synced;
        cloudWriteGuestHistory([]);
        cloudWritePending(Cloud.user.id, []);
        safeRemove(CLOUD_LS_LOGIN_PENDING);
      } catch (err) {
        mergeFailed = true;
        Cloud.syncState = 'error';
        Cloud.syncError = (err && (err.code || err.message)) || 'guest_sync_failed';
        if (payloadRecords.length) cloudWritePending(Cloud.user.id, payloadRecords);
        if (fresh) safeSet(CLOUD_LS_LOGIN_PENDING, '1');
      }
    } else {
      if (fresh) safeRemove(CLOUD_LS_LOGIN_PENDING);
    }
  } else if (fresh) {
    safeRemove(CLOUD_LS_LOGIN_PENDING);
  }
  Cloud.user = snapshot.user || Cloud.user;
  Cloud.config = Object.assign({}, Cloud.config, snapshot.cloud || {});
  Cloud.syncState = mergeFailed ? 'error' : 'synced';
  Cloud.syncError = mergeFailed ? Cloud.syncError : '';
  cloudApplySnapshot(snapshot);
  renderCloudUI();
  try { await cloudResolveUnfinishedForUser(snapshot, Cloud.user.id); }
  catch (err) { Cloud.unfinished = null; }
  if (!mergeFailed) await cloudScheduleSync();
  else if (cloudReadPending(Cloud.user.id).length) cloudScheduleSync();
  if (fresh && !mergeFailed) showToast(BI('登录成功，战绩已同步云端', 'Signed in · records synced to the cloud'), 'success', 2600);
  else if (fresh && mergeFailed) showToast(BI('已登录，本地战绩将在恢复连接后自动同步', 'Signed in. Local records will sync automatically when the connection returns.'), 'warn', 2800);
  if (Cloud.unfinished) cloudScheduleUnfinishedRestorePrompt(100);
}
async function cloudInit() {
  if (Cloud.initialized) return Cloud.initPromise || Promise.resolve();
  Cloud.initialized = true;
  cloudBindUI();
  if (Cloud.disabled) {
    Cloud.available = false; Cloud.ready = true; Cloud.syncState = 'local'; Cloud.syncError = '';
    localSavesInit();
    renderCloudUI();
    return Promise.resolve();
  }
  if (!Cloud.protocolOk) {
    Cloud.available = false; Cloud.ready = true; Cloud.syncState = 'local';
    renderCloudUI();
    return;
  }
  Cloud.initPromise = (async () => {
    try {
      const state = await cloudApi('/api/state');
      Cloud.available = true; Cloud.ready = true;
      Cloud.config = Object.assign({}, Cloud.config, state.cloud || {});
      if (state.authenticated && state.user) {
        const fresh = safeGet(CLOUD_LS_LOGIN_PENDING) === '1';
        await cloudAdoptAuthenticated(state, { fresh: fresh });
      } else {
        safeRemove(CLOUD_LS_LOGIN_PENDING);
        Cloud.user = null; Cloud.records = []; Cloud.bests = {};
        Cloud.totals = { games: 0, wins: 0, losses: 0, bestCount: 0 };
        Cloud.unfinished = null;
        Cloud.syncState = 'local'; Cloud.syncError = '';
        renderCloudUI();
      }
    } catch (err) {
      Cloud.available = false; Cloud.ready = true; Cloud.syncState = 'local';
      Cloud.syncError = (err && (err.code || err.message)) || 'cloud_unavailable';
      Cloud.unfinished = null;
      renderCloudUI();
    }
    if (el.accountModal && !el.accountModal.classList.contains('hidden') && !Cloud.user && Cloud.authMode === 'register') {
      cloudEnsureTurnstile();
    }
  })();
  return Cloud.initPromise;
}
async function cloudScheduleSync() {
  if (!Cloud.user) return;
  if (Cloud.syncPromise) { Cloud.dirty = true; return Cloud.syncPromise; }
  const uid = Cloud.user.id;
  Cloud.syncPromise = (async () => {
    let guard = 0;
    let failed = false;
    do {
      Cloud.dirty = false;
      const pending = cloudReadPending(uid);
      if (!pending.length) break;
      const batch = pending.slice(0, 200);
      Cloud.syncing = true; Cloud.syncState = 'syncing'; Cloud.syncError = ''; renderCloudUI();
      try {
        const data = await cloudApi('/api/scores/sync', { method: 'POST', body: { records: batch }, timeout: 20000 });
        const sent = new Set(batch.map((r) => r.id));
        const remain = cloudReadPending(uid).filter((r) => !sent.has(r.id));
        cloudWritePending(uid, remain);
        Cloud.user = data.user || Cloud.user;
        Cloud.config = Object.assign({}, Cloud.config, data.cloud || {});
        Cloud.syncing = false;
        cloudApplySnapshot(data, { keepPendingRecords: remain });
      } catch (err) {
        failed = true;
        Cloud.syncing = false;
        Cloud.syncState = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'error';
        Cloud.syncError = (err && (err.code || err.message)) || 'sync_failed';
        renderCloudUI();
        break;
      }
    } while ((Cloud.dirty || cloudReadPending(uid).length > 0) && guard++ < 6);
    Cloud.syncing = false;
    if (!failed && Cloud.syncState === 'syncing') Cloud.syncState = 'synced';
    renderCloudUI();
  })();
  try { await Cloud.syncPromise; } finally { Cloud.syncPromise = null; }
}
async function cloudManualSync() {
  if (!Cloud.user) { cloudOpenAccountModal(); return; }
  if (Cloud.syncState === 'syncing') return;
  Cloud.syncState = 'syncing'; Cloud.syncError = ''; renderCloudUI();
  try {
    await cloudScheduleSync();
    if (cloudReadPending(Cloud.user.id).length) throw new Error(Cloud.syncError || 'sync_failed');
    const state = await cloudApi('/api/state');
    Cloud.syncState = 'synced'; Cloud.syncError = '';
    cloudApplySnapshot(state);
    try { await cloudResolveUnfinishedForUser(state, Cloud.user.id); }
    catch (err) { Cloud.unfinished = null; }
    if (Cloud.unfinished) cloudScheduleUnfinishedRestorePrompt(80);
    showToast(BI('战绩已同步云端', 'Records synced to the cloud'), 'success', 2000);
  } catch (err) {
    Cloud.syncState = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'error';
    Cloud.syncError = (err && (err.code || err.message)) || 'sync_failed';
    renderCloudUI();
    showToast(BI('同步失败，请稍后重试', 'Sync failed. Please try again later.'), 'danger', 2400);
  }
}

/* ---------- 登录 / 注册 / 退出 ---------- */
function cloudResetTurnstile() {
  Cloud.turnstileToken = '';
  Cloud.turnstileError = '';
  if (Cloud.turnstileWidgetId != null && window.turnstile && typeof window.turnstile.reset === 'function') {
    try { window.turnstile.reset(Cloud.turnstileWidgetId); } catch (err) {}
  }
}
function cloudLoadTurnstileScript() {
  if (window.turnstile) return Promise.resolve(true);
  if (Cloud.turnstileScriptPromise) return Cloud.turnstileScriptPromise;
  Cloud.turnstileScriptPromise = new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = CLOUD_TURNSTILE_SRC;
    s.async = true; s.defer = true;
    s.onload = () => resolve(!!window.turnstile);
    s.onerror = () => { Cloud.turnstileScriptPromise = null; resolve(false); };
    document.head.appendChild(s);
  });
  return Cloud.turnstileScriptPromise;
}
async function cloudEnsureTurnstile() {
  if (Cloud.user || Cloud.authMode !== 'register') return;
  if (!Cloud.available) { renderAccountModal(); return; }
  if (Cloud.config.registrationEnabled === false) { renderAccountModal(); return; }
  const sitekey = String(Cloud.config.turnstileSiteKey || '').trim();
  if (!sitekey) {
    Cloud.turnstileError = T('服务端未配置人机验证，暂时无法注册', 'Verification is not configured; registration is unavailable.');
    renderAccountModal();
    return;
  }
  const desiredLang = LANG === 'en' ? 'en' : 'zh-cn';
  if (Cloud.turnstileWidgetId != null) {
    if (Cloud.turnstileLang === desiredLang) { renderAccountModal(); return; }
    if (window.turnstile && typeof window.turnstile.remove === 'function') {
      try { window.turnstile.remove(Cloud.turnstileWidgetId); } catch (err) {}
    }
    Cloud.turnstileWidgetId = null; Cloud.turnstileToken = ''; Cloud.turnstileLang = '';
  }
  if (Cloud.turnstileLoading) return;
  Cloud.turnstileLoading = true; Cloud.turnstileError = ''; renderAccountModal();
  const loaded = await cloudLoadTurnstileScript();
  Cloud.turnstileLoading = false;
  if (!loaded || !window.turnstile) {
    Cloud.turnstileError = T('人机验证加载失败，请检查网络或刷新页面重试', 'Verification failed to load. Check your connection and refresh.');
    renderAccountModal();
    return;
  }
  if (Cloud.user || Cloud.authMode !== 'register' || !el.turnstileWidget) { renderAccountModal(); return; }
  try {
    if (Cloud.turnstileWidgetId != null && typeof window.turnstile.remove === 'function') {
      try { window.turnstile.remove(Cloud.turnstileWidgetId); } catch (err) {}
      Cloud.turnstileWidgetId = null;
    }
    el.turnstileWidget.innerHTML = '';
    Cloud.turnstileWidgetId = window.turnstile.render(el.turnstileWidget, {
      sitekey: sitekey,
      action: 'register',
      theme: 'dark',
      language: desiredLang,
      callback: (token) => { Cloud.turnstileToken = String(token || ''); Cloud.turnstileError = ''; if (Cloud.authError === T('请先完成人机验证', 'Please complete the verification first.')) Cloud.authError = ''; renderAccountModal(); },
      'expired-callback': () => { Cloud.turnstileToken = ''; Cloud.turnstileError = T('人机验证已过期，请重新验证', 'Verification expired. Please verify again.'); renderAccountModal(); },
      'error-callback': () => { Cloud.turnstileToken = ''; Cloud.turnstileError = T('人机验证出现错误，请重试', 'Verification error. Please try again.'); renderAccountModal(); },
      'timeout-callback': () => { Cloud.turnstileToken = ''; Cloud.turnstileError = T('人机验证超时，请重试', 'Verification timed out. Please try again.'); renderAccountModal(); }
    });
    Cloud.turnstileLang = desiredLang;
    Cloud.turnstileError = '';
  } catch (err) {
    Cloud.turnstileWidgetId = null;
    Cloud.turnstileError = T('人机验证初始化失败，请刷新页面重试', 'Verification failed to initialize. Please refresh the page.');
  }
  renderAccountModal();
}
function cloudSetAuthMode(mode) {
  if (Cloud.authBusy) return;
  Cloud.authMode = mode === 'register' ? 'register' : 'login';
  Cloud.authError = '';
  renderAccountModal();
  if (Cloud.authMode === 'register') cloudEnsureTurnstile();
  else if (el.loginUsername) { try { el.loginUsername.focus({ preventScroll: true }); } catch (err) {} }
}
async function cloudSubmitLogin(event) {
  if (event) event.preventDefault();
  if (Cloud.authBusy) return;
  if (!Cloud.available) { Cloud.authError = T('账号服务暂时不可用，请稍后重试', 'Account service is temporarily unavailable.'); renderAccountModal(); return; }
  const username = (el.loginUsername && el.loginUsername.value || '').trim();
  const password = el.loginPassword && el.loginPassword.value || '';
  Cloud.authError = '';
  if (!username || !password) {
    Cloud.authError = T('请输入用户名和密码', 'Enter your username and password.');
    renderAccountModal();
    return;
  }
  Cloud.authBusy = true; renderAccountModal();
  try {
    const state = await cloudApi('/api/auth/login', { method: 'POST', body: { username: username, password: password }, timeout: 15000 });
    cloudPrepareLogin();
    Cloud.authBusy = false; Cloud.authError = '';
    if (el.loginPassword) el.loginPassword.value = '';
    await cloudAdoptAuthenticated(state, { fresh: true });
    cloudCloseAccountModal();
  } catch (err) {
    Cloud.authBusy = false;
    Cloud.authError = cloudErrorText((err && (err.code || err.message)) || 'login_failed');
    renderAccountModal();
  }
}
async function cloudSubmitRegister(event) {
  if (event) event.preventDefault();
  if (Cloud.authBusy) return;
  if (!Cloud.available) { Cloud.authError = T('账号服务暂时不可用，请稍后重试', 'Account service is temporarily unavailable.'); renderAccountModal(); return; }
  const username = (el.registerUsername && el.registerUsername.value || '').trim();
  const password = el.registerPassword && el.registerPassword.value || '';
  const password2 = el.registerPassword2 && el.registerPassword2.value || '';
  Cloud.authError = '';
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    Cloud.authError = T('用户名需为 3–24 位字母、数字或下划线', 'Username must be 3–24 letters, numbers or underscores.');
    renderAccountModal(); return;
  }
  if (password.length < 8 || password.length > 128) {
    Cloud.authError = T('密码长度需为 8–128 位', 'Password must be 8–128 characters.');
    renderAccountModal(); return;
  }
  if (password !== password2) {
    Cloud.authError = T('两次输入的密码不一致', 'The two passwords do not match.');
    renderAccountModal(); return;
  }
  if (!Cloud.turnstileToken) {
    Cloud.authError = T('请先完成人机验证', 'Please complete the verification first.');
    renderAccountModal(); return;
  }
  Cloud.authBusy = true; renderAccountModal();
  try {
    const state = await cloudApi('/api/auth/register', {
      method: 'POST',
      body: { username: username, password: password, turnstileToken: Cloud.turnstileToken },
      timeout: 20000
    });
    cloudPrepareLogin();
    Cloud.authBusy = false; Cloud.authError = '';
    if (el.registerPassword) el.registerPassword.value = '';
    if (el.registerPassword2) el.registerPassword2.value = '';
    cloudResetTurnstile();
    await cloudAdoptAuthenticated(state, { fresh: true });
    cloudCloseAccountModal();
  } catch (err) {
    Cloud.authBusy = false;
    Cloud.authError = cloudErrorText((err && (err.code || err.message)) || 'register_failed');
    cloudResetTurnstile();
    renderAccountModal();
  }
}
async function cloudLogout() {
  try { await cloudApi('/api/auth/logout', { method: 'POST', body: {}, timeout: 10000 }); }
  catch (err) { /* 本地仍退出，避免卡在已登录界面 */ }
  cloudCancelUnfinishedPrompts();
  Cloud.user = null; Cloud.records = []; Cloud.bests = {};
  Cloud.totals = { games: 0, wins: 0, losses: 0, bestCount: 0 };
  Cloud.unfinished = null;
  CloudUnfinishedState.savedUid = ''; CloudUnfinishedState.savedDigest = '';
  CloudUnfinishedState.skipUid = ''; CloudUnfinishedState.skipDigest = '';
  Cloud.syncState = 'local'; Cloud.syncError = ''; Cloud.syncing = false; Cloud.syncPromise = null; Cloud.dirty = false;
  Cloud.authMode = 'login'; Cloud.authBusy = false; Cloud.authError = '';
  cloudResetTurnstile();
  safeRemove(CLOUD_LS_LOGIN_PENDING);
  const backup = cloudReadGuestBackup();
  cloudApplyBestsSnapshot(backup);
  renderCloudUI();
  showToast(BI('已退出登录，本地记录仍保存在此设备', 'Signed out. Local records are still saved on this device.'), 'info', 2400);
}

/* ---------- UI 渲染 ---------- */
function cloudSyncStatus() {
  if (!Cloud.user) return { cls: '', text: T('本地模式', 'Local Mode') };
  if (Cloud.syncState === 'syncing') return { cls: 'syncing', text: T('同步中…', 'Syncing…') };
  if (Cloud.syncState === 'error' || Cloud.syncState === 'offline') return { cls: 'error', text: (Cloud.syncState === 'offline' ? T('离线', 'Offline') : T('同步失败', 'Sync Failed')) };
  return { cls: '', text: T('已同步', 'Synced') };
}
function renderCloudUI() {
  if (!el || !el.accountBtn) return;
  if (Cloud.disabled) {
    el.accountBtn.classList.add('hidden');
    el.accountBtn.setAttribute('aria-hidden', 'true');
    el.accountBtn.tabIndex = -1;
    cloudRenderUnfinishedUploadBtn();
    localSavesRefreshUI();
    if (el.recordsModal && !el.recordsModal.classList.contains('hidden')) renderRecordsModal();
    return;
  }
  const st = cloudSyncStatus();
  let dataState = 'local';
  let name = T('登录 / 注册', 'Sign In / Register');
  let sub = T('云端同步战绩', 'Cloud record sync');
  if (Cloud.user) {
    dataState = st.cls === 'syncing' ? 'syncing' : (st.cls === 'error' ? 'error' : 'online');
    name = displayNickname(Cloud.user);
    sub = st.text;
    if (el.accountAvatar) el.accountAvatar.innerHTML = CLOUD_USER_SVG;
    if (el.accountBadge) el.accountBadge.classList.remove('hidden');
  } else {
    if (el.accountAvatar) el.accountAvatar.innerHTML = CLOUD_USER_SVG;
    if (el.accountBadge) el.accountBadge.classList.add('hidden');
    if (!Cloud.ready) { name = T('连接云端…', 'Connecting to cloud…'); sub = T('正在检测服务', 'Checking service'); }
    else if (Cloud.available) {
      name = T('登录 / 注册', 'Sign In / Register');
      sub = Cloud.config.registrationEnabled === false ? T('云端同步战绩', 'Cloud record sync') : T('云端同步战绩', 'Cloud record sync');
    } else {
      dataState = 'local'; name = T('账号服务不可用', 'Account Service Unavailable'); sub = T('请稍后重试', 'Please try again later');
    }
  }
  el.accountBtn.dataset.state = dataState;
  el.accountBtn.classList.toggle('online', !!Cloud.user);
  if (el.accountName) el.accountName.textContent = name;
  if (el.accountSub) el.accountSub.textContent = sub;
  el.accountBtn.title = Cloud.user
    ? T('已登录：' + name + ' · 点击管理账号与云同步', 'Signed in: ' + name + ' · Click to manage account and cloud sync')
    : T('登录或注册账号 · 云端同步战绩', 'Sign in or register · Cloud record sync');
  cloudRenderUnfinishedUploadBtn();
  if (el.accountModal && !el.accountModal.classList.contains('hidden')) renderAccountModal();
  if (el.recordsModal && !el.recordsModal.classList.contains('hidden')) renderRecordsModal();
}
function cloudStatsHtml(t, rate) {
  const labels = LANG === 'en'
    ? ['Total Games', 'Wins', 'Win Rate', 'Bests']
    : ['总对局', '胜利', '胜率', '最佳项'];
  return '<div class="cloud-stat"><span>' + labels[0] + '</span><strong>' + esc(t.games || 0) + '</strong></div>' +
    '<div class="cloud-stat"><span>' + labels[1] + '</span><strong>' + esc(t.wins || 0) + '</strong></div>' +
    '<div class="cloud-stat"><span>' + labels[2] + '</span><strong>' + esc(rate) + '%</strong></div>' +
    '<div class="cloud-stat"><span>' + labels[3] + '</span><strong>' + esc(t.bestCount || 0) + '</strong></div>';
}
function renderAccountModal() {
  if (!el || !el.accountModal) return;
  const loggedIn = !!Cloud.user;
  el.authLoggedOut.classList.toggle('hidden', loggedIn);
  el.authLoggedIn.classList.toggle('hidden', !loggedIn);
  el.accountTitle.textContent = loggedIn ? T('账号与云同步', 'Account & Cloud Sync') : T('账号登录 / 注册', 'Sign In / Register');

  if (loggedIn) {
    el.authLead.textContent = T(
      '已登录独立账号。每局结算后自动上传到 Cloudflare D1 云端，退出后再次登录会恢复最佳成绩与最近对局。',
      'Signed in with an independent account. Each finished round uploads automatically to Cloudflare D1; signing in again restores your best times and recent matches.'
    );
    const st = cloudSyncStatus();
    el.profileName.textContent = displayNickname(Cloud.user);
    el.profileMeta.textContent = T('独立账号 · 战绩自动保存到云端', 'Independent account · Records saved to the cloud automatically');
    el.profileAvatar.src = CLOUD_FALLBACK_AVATAR;
    el.profileAvatar.alt = T('玩家头像', 'Player avatar');
    el.syncStatusPill.className = 'sync-pill' + (st.cls ? ' ' + st.cls : '');
    el.syncStatusPill.textContent = st.text;
    const t = Cloud.totals || {};
    const rate = t.games ? Math.round((t.wins || 0) * 100 / t.games) : 0;
    el.cloudStats.innerHTML = cloudStatsHtml(t, rate);
    el.cloudSyncNote.className = 'cloud-sync-note' + ((st.cls === 'error') ? ' error' : '');
    if (st.cls === 'error') {
      el.cloudSyncNote.textContent = T(
        '同步暂时失败：' + cloudErrorText(Cloud.syncError || 'sync_failed') + '。记录已保存在本机队列，稍后会自动重试。',
        'Sync failed temporarily: ' + cloudErrorText(Cloud.syncError || 'sync_failed') + '. Records are saved in the local queue and will retry automatically.'
      );
    } else if (st.cls === 'syncing') {
      el.cloudSyncNote.textContent = T('正在把本机记录同步到云端…', 'Syncing local records to the cloud…');
    } else {
      el.cloudSyncNote.textContent = T(
        '记录已保存至云端 · 最近同步 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' }),
        'Synced to the cloud · Last sync ' + new Date().toLocaleTimeString('en-GB', { hour12: false, hour: '2-digit', minute: '2-digit' })
      );
    }
    el.syncNowBtn.disabled = st.cls === 'syncing';
    return;
  }

  el.authLead.textContent = T(
    '使用独立账号登录，战绩自动保存到 Cloudflare D1 云端；跨设备登录同一账号即可同步。',
    'Sign in with your account. Records are stored in Cloudflare D1 and sync across devices.'
  );
  const registerMode = Cloud.authMode === 'register';
  el.authTabLogin.textContent = T('登录', 'Sign In');
  el.authTabRegister.textContent = T('注册', 'Register');
  el.authTabLogin.classList.toggle('active', !registerMode);
  el.authTabRegister.classList.toggle('active', registerMode);
  el.authTabLogin.setAttribute('aria-selected', String(!registerMode));
  el.authTabRegister.setAttribute('aria-selected', String(registerMode));
  el.loginForm.classList.toggle('hidden', registerMode);
  el.registerForm.classList.toggle('hidden', !registerMode);

  const regOpen = Cloud.available && Cloud.config.registrationEnabled !== false;
  // 登录表单
  el.loginUsernameLabel.textContent = T('用户名', 'Username');
  el.loginPasswordLabel.textContent = T('密码', 'Password');
  el.loginUsername.placeholder = T('3–24 位字母、数字或下划线', '3–24 letters, numbers or underscores');
  el.loginPassword.placeholder = T('输入密码', 'Enter password');
  el.loginSubmit.textContent = Cloud.authBusy ? T('正在登录…', 'Signing in…') : T('登录账号', 'Sign In');
  el.loginSubmit.disabled = !Cloud.available || Cloud.authBusy;
  el.loginError.textContent = registerMode ? '' : (Cloud.authError || '');
  el.loginError.classList.toggle('hidden', registerMode || !Cloud.authError);

  // 注册表单
  el.registerUsernameLabel.textContent = T('用户名', 'Username');
  el.registerPasswordLabel.textContent = T('密码（至少 8 位）', 'Password (8+ characters)');
  el.registerPassword2Label.textContent = T('确认密码', 'Confirm password');
  el.registerUsername.placeholder = T('3–24 位字母、数字或下划线', '3–24 letters, numbers or underscores');
  el.registerPassword.placeholder = T('至少 8 位，最多 128 位', '8–128 characters');
  el.registerPassword2.placeholder = T('再次输入密码', 'Re-enter password');
  el.registerSubmit.textContent = Cloud.authBusy ? T('正在注册…', 'Creating account…') : T('注册并登录', 'Register & Sign In');
  el.registerClosedNote.classList.toggle('hidden', regOpen);
  if (!regOpen) {
    el.registerClosedNote.textContent = !Cloud.available
      ? T('账号服务暂时不可用，请检查网络后重试。', 'Account service is temporarily unavailable. Check your connection and try again.')
      : (Cloud.config.registrationEnabled === false
        ? T('公开注册已暂时关闭；已有账号仍可正常登录与同步战绩。', 'Public registration is temporarily closed. Existing accounts can still sign in and sync.')
        : '');
  }
  if (Cloud.turnstileLoading) {
    el.turnstileNote.textContent = T('正在加载人机验证…', 'Loading verification…');
    el.turnstileNote.className = 'auth-field-note';
  } else if (Cloud.turnstileError) {
    el.turnstileNote.textContent = Cloud.turnstileError;
    el.turnstileNote.className = 'auth-field-note err';
  } else if (!Cloud.config.turnstileSiteKey && Cloud.available) {
    el.turnstileNote.textContent = T('服务端未配置人机验证，暂时无法注册。', 'Verification is not configured; registration is unavailable.');
    el.turnstileNote.className = 'auth-field-note err';
  } else if (Cloud.turnstileToken) {
    el.turnstileNote.textContent = T('人机验证已通过，可以注册。', 'Verification passed. You can register now.');
    el.turnstileNote.className = 'auth-field-note ok';
  } else {
    el.turnstileNote.textContent = T('注册前请完成人机验证；验证由 Cloudflare Turnstile 提供，仅在注册时加载。', 'Complete verification before registering. Powered by Cloudflare Turnstile and loaded only when registering.');
    el.turnstileNote.className = 'auth-field-note';
  }
  el.registerError.textContent = registerMode ? (Cloud.authError || '') : '';
  el.registerError.classList.toggle('hidden', !registerMode || !Cloud.authError);
  el.registerSubmit.disabled = !regOpen || Cloud.authBusy;
  el.authTabLogin.disabled = Cloud.authBusy;
  el.authTabRegister.disabled = Cloud.authBusy || !Cloud.available;

  el.authHint.textContent = T(
    '账号仅用于保存扫雷战绩；本版本仅支持独立用户名 / 密码登录，不提供邮箱验证与密码找回。',
    'Accounts are only used to save minesweeper records. This version supports username / password sign-in only; email verification and password recovery are not offered.'
  );
}
function cloudFormatDate(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function cloudBestLabel(key) {
  const [mode, diff, size] = key.split(':');
  if (!DIFFS[diff] || !SIZES[size]) return '';
  return T((mode === 'skill' ? '技能' : '普通') + ' · ' + DIFFS[diff].label + ' ' + SIZES[size].code, (mode === 'skill' ? 'Skill' : 'Normal') + ' · ' + DIFFS[diff].label + ' ' + SIZES[size].code);
}
function renderRecordsModal() {
  if (!el || !el.recordsModal) return;
  const loggedIn = !!Cloud.user;
  const records = loggedIn ? (Cloud.records || []) : cloudReadGuestHistory();
  const bests = loggedIn ? (Cloud.bests || {}) : cloudCollectLocalBests();
  const t = loggedIn ? (Cloud.totals || {}) : (() => {
    const wins = records.filter((r) => r.result === 'won').length;
    return { games: records.length, wins: wins, losses: records.length - wins, bestCount: Object.keys(bests).length };
  })();
  const rate = t.games ? Math.round((t.wins || 0) * 100 / t.games) : 0;
  el.recordsTitle.textContent = loggedIn ? T('我的云端战绩', 'My Cloud Records') : T('我的战绩', 'My Records');
  if (Cloud.disabled) {
    el.recordsLead.textContent = T('国内直连版：最佳成绩与最近对局保存在此浏览器，不连接云端账号。', 'China Direct Edition: best times and recent matches are stored in this browser; cloud accounts are not connected.');
  } else {
    el.recordsLead.textContent = loggedIn
      ? T('已登录「' + displayNickname(Cloud.user) + '」 · 服务端共 ' + (t.games || 0) + ' 局记录，退出后重新登录仍会同步。', 'Signed in as “' + displayNickname(Cloud.user) + '” · ' + (t.games || 0) + ' ' + ((t.games || 0) === 1 ? 'game' : 'games') + ' saved on the server; signing in again after signing out syncs them back.')
      : T('当前为本地模式，最佳成绩与最近对局保存在此浏览器；登录账号后会自动合并并同步到云端。', 'Local Mode: best times and recent matches are stored in this browser. Sign in to merge and sync them to the cloud automatically.');
  }
  el.recordsSummary.innerHTML = cloudStatsHtml(t, rate);

  const bestItems = [];
  for (const item of CLOUD_ALL_CONFIG_KEYS) {
    if (bests[item.key] == null || !Number.isFinite(Number(bests[item.key]))) continue;
    bestItems.push('<div class="best-item"><span class="bi-name">' + esc(cloudBestLabel(item.key)) + '</span><span class="bi-time">' + esc(formatTime(Number(bests[item.key]))) + '</span></div>');
  }
  el.recordsBests.innerHTML = bestItems.length
    ? bestItems.join('')
    : '<div class="records-empty" style="grid-column:1/-1">' + T('暂无最佳成绩。完成一局胜利后，成绩会出现在这里。', 'No best times yet. Win a round and your best time will appear here.') + '</div>';

  const rows = records.slice(0, 100);
  el.recordsList.innerHTML = rows.length ? rows.map((r) => {
    const d = DIFFS[r.difficulty], z = SIZES[r.size];
    if (!d || !z) return '';
    const won = r.result === 'won';
    const badge = won ? T('胜利', 'Win') : T('踩雷', 'Mine Hit');
    const title = d.label + ' · ' + z.label + ' ' + z.code + (r.mode === 'skill' ? T(' · 技能模式', ' · Skill Mode') : T(' · 普通模式', ' · Normal Mode'));
    const metaBits = [];
    if (r.rows && r.cols) metaBits.push(r.cols + '×' + r.rows);
    if (r.mines != null) metaBits.push(T(r.mines + ' 雷', r.mines + (r.mines === 1 ? ' mine' : ' mines')));
    if (r.mode === 'skill' && r.skills) {
      if (r.skills.boomUsed) metaBits.push(T('爆破 ' + r.skills.boomUsed + ' 次', 'Demolition ×' + r.skills.boomUsed));
      if (r.skills.sweepUsed) metaBits.push(T('横扫 ' + r.skills.sweepUsed + ' 次', 'Sweep ×' + r.skills.sweepUsed));
      if (r.skills.guessUsed) metaBits.push(T('无伤 ' + r.skills.guessUsed + ' 次', 'Safe Guess ×' + r.skills.guessUsed));
      if (r.skills.immortalUsed) metaBits.push(T('不死 ' + r.skills.immortalUsed + ' 次', 'Immortal ×' + r.skills.immortalUsed));
      if (r.skills.reviveUsed) metaBits.push(T('起死回生 ' + r.skills.reviveUsed + ' 次', 'Revive ×' + r.skills.reviveUsed));
    }
    return '<div class="record-item">' +
      '<span class="record-badge' + (won ? '' : ' lost') + '">' + badge + '</span>' +
      '<div class="record-main"><div class="record-title">' + esc(title) + '</div><div class="record-meta">' + esc(metaBits.join(' · ') || T('扫雷对局', 'Minesweeper round')) + '</div></div>' +
      '<div class="record-time">' + esc(formatTime(r.elapsedSec || 0)) + '<span class="record-date">' + esc(cloudFormatDate(r.playedAt)) + '</span></div>' +
    '</div>';
  }).join('') : '<div class="records-empty">' + T('还没有对局记录。完成任意一局后，这里会显示结果、用时与配置。', 'No matches yet. Finish a round to see its result, time and setup here.') + '</div>';

  const st = cloudSyncStatus();
  if (Cloud.disabled) {
    const localCount = cloudReadGuestHistory().length;
    el.recordsSyncNote.textContent = T('本地保存 · 共 ' + localCount + ' 局（国内直连版）', 'Saved locally · ' + localCount + ' ' + (localCount === 1 ? 'game' : 'games') + ' (China Direct)');
    el.recordsSyncBtn.classList.add('hidden');
    el.recordsSyncBtn.disabled = true;
  } else if (loggedIn) {
    if (st.cls === 'syncing') el.recordsSyncNote.textContent = T('正在同步到云端…', 'Syncing to the cloud…');
    else if (st.cls === 'error') el.recordsSyncNote.textContent = T('同步失败：' + cloudErrorText(Cloud.syncError || 'sync_failed') + ' · 本机暂存待重试', 'Sync failed: ' + cloudErrorText(Cloud.syncError || 'sync_failed') + ' · Saved locally and will retry');
    else el.recordsSyncNote.textContent = T('已同步云端 · 共 ' + (t.games || 0) + ' 局', 'Synced to the cloud · ' + (t.games || 0) + ' ' + ((t.games || 0) === 1 ? 'game' : 'games'));
    el.recordsSyncBtn.textContent = T('同步云端', 'Sync to Cloud');
  } else {
    const guestCount = cloudReadGuestHistory().length;
    el.recordsSyncNote.textContent = T('本地保存 · ' + guestCount + ' 局记录待同步', 'Saved locally · ' + guestCount + ' ' + (guestCount === 1 ? 'game' : 'games') + ' waiting to sync');
    el.recordsSyncBtn.textContent = T('登录并同步', 'Sign In & Sync');
  }
}
function cloudOpenAccountModal() {
  if (!el || !el.accountModal || Cloud.disabled) return;
  if (!Cloud.user) {
    Cloud.authMode = 'login';
    Cloud.authError = '';
    Cloud.authBusy = false;
    cloudResetTurnstile();
  }
  el.accountModal.classList.remove('hidden');
  syncBodyLock();
  renderCloudUI();
  renderAccountModal();
  if (Cloud.user) {
    if (el.accountClose) el.accountClose.focus({ preventScroll: true });
  } else if (el.loginUsername) {
    try { el.loginUsername.focus({ preventScroll: true }); } catch (err) {}
  }
}
function cloudCloseAccountModal() {
  if (!el || !el.accountModal) return;
  el.accountModal.classList.add('hidden');
  syncBodyLock();
  if (Cloud.user && Cloud.unfinished) cloudScheduleUnfinishedRestorePrompt(60);
}
function cloudOpenRecordsModal() {
  if (!el || !el.recordsModal) return;
  renderRecordsModal();
  el.recordsModal.classList.remove('hidden');
  syncBodyLock();
  if (el.recordsClose) el.recordsClose.focus({ preventScroll: true });
}
function cloudCloseRecordsModal() {
  if (!el || !el.recordsModal) return;
  el.recordsModal.classList.add('hidden');
  syncBodyLock();
}
function cloudRefreshRecords() {
  if (!Cloud.user) return;
  if (Cloud.syncState === 'syncing') return;
  cloudManualSync();
}
function cloudBindUI() {
  if (el.accountBtn) el.accountBtn.addEventListener('click', () => { AudioFX.click(); cloudOpenAccountModal(); });
  if (el.unfinishedUploadBtn) el.unfinishedUploadBtn.addEventListener('click', () => { AudioFX.click(); cloudManualUploadUnfinished(); });
  if (el.recordsBtn) el.recordsBtn.addEventListener('click', () => { AudioFX.click(); cloudOpenRecordsModal(); });
  if (el.accountClose) el.accountClose.addEventListener('click', cloudCloseAccountModal);
  if (el.recordsClose) el.recordsClose.addEventListener('click', cloudCloseRecordsModal);
  if (el.accountModal) el.accountModal.addEventListener('click', (e) => { if (e.target === el.accountModal) cloudCloseAccountModal(); });
  if (el.recordsModal) el.recordsModal.addEventListener('click', (e) => { if (e.target === el.recordsModal) cloudCloseRecordsModal(); });
  if (el.authTabLogin) el.authTabLogin.addEventListener('click', () => { AudioFX.click(); cloudSetAuthMode('login'); });
  if (el.authTabRegister) el.authTabRegister.addEventListener('click', () => { AudioFX.click(); cloudSetAuthMode('register'); });
  if (el.loginForm) el.loginForm.addEventListener('submit', cloudSubmitLogin);
  if (el.registerForm) el.registerForm.addEventListener('submit', cloudSubmitRegister);
  if (el.logoutBtn) el.logoutBtn.addEventListener('click', () => { AudioFX.click(); cloudLogout(); });
  if (el.syncNowBtn) el.syncNowBtn.addEventListener('click', () => { AudioFX.click(); cloudManualSync(); });
  if (el.viewRecordsBtn) el.viewRecordsBtn.addEventListener('click', () => { AudioFX.click(); cloudCloseAccountModal(); cloudOpenRecordsModal(); });
  if (el.recordsSyncBtn) el.recordsSyncBtn.addEventListener('click', () => {
    AudioFX.click();
    if (Cloud.user) cloudRefreshRecords();
    else { cloudCloseRecordsModal(); cloudOpenAccountModal(); }
  });
  window.addEventListener('online', () => { if (Cloud.user) cloudScheduleSync(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (Cloud.user) cloudAutoSaveUnfinished('visibility');
    } else if (Cloud.user && cloudReadPending(Cloud.user.id).length) {
      cloudScheduleSync();
    }
  });
  cloudBindUnfinishedFlow();
}