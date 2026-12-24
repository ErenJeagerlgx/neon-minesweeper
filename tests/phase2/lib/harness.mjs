// 第二阶段黄金对照测试公共工具：静态服务器、Edge 浏览器、探针与快照
// 说明：仅在测试服务器响应里插入 AudioFX/FX 引用探针，不修改磁盘产物。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export function findBrowser() {
  const candidates = [
    process.env.NEON_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean);
  for (const p of candidates) if (fs.existsSync(p)) return p;
  throw new Error('未找到 Edge/Chrome 可执行文件');
}

// 与 phase1 相同的确定性随机序列：保证棋盘、粒子与随机 ID 在前后构建之间逐字节一致
const RANDOM_PROBE_INIT = `(() => {
  let __seed = 0x51A7E123;
  Math.random = function () { __seed = (__seed * 1664525 + 1013904223) >>> 0; return __seed / 4294967296; };
})();`;

const INSTALL_PROBES = () => {
  // 关闭 CSS 动画本身（JS 仍会同步增删动画 class，并由 MutationObserver 记录触发事件），
  // 避免抓取瞬间恰逢棋盘抖动 transform 造成元素坐标出现亚像素级漂移。
  const style = document.createElement('style');
  style.id = '__p2_no_css_anim__';
  style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}';
  document.head.appendChild(style);

  const p2 = window.__p2 = {
    audio: [], fx: [], toasts: [], animations: [], paused: false,
    reset() { this.audio = []; this.fx = []; this.toasts = []; this.animations = []; },
    snap() {
      const out = this.buildSnapshot();
      if (!this.paused) {
        const seenAnim = new Set();
        const animations = this.animations.filter((a) => {
          const key = a.target + ':' + a.className;
          if (seenAnim.has(key)) return false;
          seenAnim.add(key);
          return true;
        });
        out.probe = {
          audio: this.audio.slice(), fx: this.fx.slice(), toasts: this.toasts.slice(),
          animations
        };
        this.reset();
        const tw = document.getElementById('toastWrap');
        if (tw) tw.innerHTML = '';
      }
      return out;
    }
  };

  // 临时动画 class 会在数百毫秒后由 setTimeout 移除；快照时刻不同会偶发漏/捕。
  // 因此把「动画 class 被加上」这一事件用 MutationObserver 稳定记录下来，
  // 快照里的 class 列表则过滤掉这些临时 class，保证黄金基线逐字节可复现。
  const TRANSIENT_CLASSES = new Set([
    'shake', 'blast-shake', 'sweep-shake', 'revive-shake', 'rebirth-shake',
    'upgrade-flash', 'unlock-flash', 'deny-pulse'
  ]);
  for (const [targetName, node] of [
    ['board', document.getElementById('board')],
    ['boom', document.getElementById('boomCard')],
    ['sweep', document.getElementById('sweepCard')],
    ['guess', document.getElementById('guessCard')],
    ['immortal', document.getElementById('immortalCard')],
    ['revive', document.getElementById('reviveCard')]
  ]) {
    if (!node) continue;
    new MutationObserver((records) => {
      if (p2.paused) return;
      for (const rec of records) {
        const before = new Set(String(rec.oldValue || '').split(/\s+/).filter(Boolean));
        const after = Array.from(rec.target.classList);
        for (const cls of after) {
          if (!before.has(cls) && TRANSIENT_CLASSES.has(cls)) {
            p2.animations.push({ target: targetName, className: cls });
          }
        }
      }
    }).observe(node, { attributes: true, attributeOldValue: true, attributeFilter: ['class'] });
  }

  function norm(v) {
    if (v == null) return v;
    if (typeof v === 'number') return Math.round(v * 100) / 100;
    if (typeof v === 'boolean' || typeof v === 'string') return v;
    if (Array.isArray(v)) return v.map(norm);
    if (v.nodeType === 1) {
      if (v.id) return '#' + v.id;
      if (v.dataset && v.dataset.i != null) return 'cell:' + v.dataset.i;
      return 'node:' + String(v.className || v.tagName || '');
    }
    if (typeof v === 'object') {
      if ('x' in v && 'y' in v) return { point: true };
      return '[obj]';
    }
    return String(v);
  }

  const audio = window.__phase2AudioFX;
  const audioMethods = ['click','flag','reveal','arm','boom','defuse','guessSafe','immortalArm','rebirth','reviveCharge','revive','charge','sweep','win','lose','deny'];
  for (const name of audioMethods) {
    if (audio && typeof audio[name] === 'function') {
      const orig = audio[name];
      audio[name] = function (...args) {
        if (!p2.paused) p2.audio.push({ method: name, args: args.map(norm) });
        // 黄金对照只验证调用序列与参数；音频波形由第一阶段 phase1 测试覆盖
        void orig;
      };
    }
  }

  const fx = window.__phase2FX;
  const fxMethods = ['sparkCard','boomAt','guessLock','guessResolve','rebirth','reviveAt','floatText','sweepRow','sweepCross'];
  for (const name of fxMethods) {
    if (fx && typeof fx[name] === 'function') {
      const orig = fx[name];
      fx[name] = function (...args) {
        if (!p2.paused) p2.fx.push({ method: name, args: args.map(norm) });
        return orig.apply(this, args);
      };
    }
  }

  const tw = document.getElementById('toastWrap');
  if (tw) {
    new MutationObserver((muts) => {
      for (const m of muts) {
        for (const node of Array.from(m.addedNodes || [])) {
          if (node.nodeType === 1) {
            p2.toasts.push({
              className: node.className,
              text: (node.querySelector('.toast-text') || node).textContent.trim()
            });
          }
        }
      }
    }).observe(tw, { childList: true });
  }

  p2.buildSnapshot = function () {
    const nm = window.NeonMines;
    const S = nm.state;
    const q = (sel) => document.querySelector(sel);
    const normText = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    const card = (id) => {
      const node = q('#' + id);
      if (!node) return null;
      const btn = node.querySelector('button.skill-btn');
      const upg = node.querySelector('.upgrade-btn');
      const stableClasses = (node) => Array.from(node.classList).filter((c) => c && !TRANSIENT_CLASSES.has(c)).sort();
      return {
        hidden: node.classList.contains('hidden'),
        classes: stableClasses(node),
        text: normText(node.innerText),
        button: btn ? {
          text: normText(btn.textContent), disabled: btn.disabled, className: btn.className,
          title: btn.title, aria: btn.getAttribute('aria-label')
        } : null,
        upgrade: upg ? {
          hidden: upg.classList.contains('hidden'), text: normText(upg.textContent),
          disabled: upg.disabled, title: upg.title, aria: upg.getAttribute('aria-label')
        } : null
      };
    };
    const listSet = (set) => set ? Array.from(set).map((v) => (typeof v === 'number' ? v : String(v))).sort((a, b) => String(a).localeCompare(String(b))) : [];
    const cellSummary = {
      revealedSafe: S.cells.filter((c) => c.revealed && !c.mine).length,
      revealedMines: S.cells.filter((c) => c.revealed && c.mine).length,
      knownMines: S.cells.filter((c) => c.revealed && c.knownMine).length,
      flagged: S.cells.filter((c) => c.flagged && !c.revealed).length,
      bySkill: S.cells.filter((c) => c.bySkill).length,
      rebirth: S.cells.filter((c) => c.rebirth).length
    };
    const cand = S.candidate;
    const resultModal = q('#resultModal');
    const board = q('#board');
    const flash = q('#flash');
    const reviveFx = q('#reviveFx');
    return {
      state: {
        mode: S.mode, difficulty: S.difficulty, size: S.size, rows: S.rows, cols: S.cols,
        totalCells: S.totalCells, totalMines: S.totalMines, totalSafe: S.totalSafe,
        status: S.status, minesPlaced: S.minesPlaced, boomIndex: S.boomIndex,
        flagMode: S.flagMode, soundOn: S.soundOn, zoom: S.zoom,
        candidate: cand ? { a: cand.a, b: cand.b, key: cand.key, via: cand.via } : null,
        hasDeduction: !!S.hasDeduction,
        previewCenter: S.previewCenter == null ? null : S.previewCenter,
        previewEls: (S.previewEls || []).slice(),
        boom: {
          usedCount: S.boom.usedCount, chargeClicks: S.boom.chargeClicks, armed: !!S.boom.armed,
          tier: S.boom.tier, tierUses: S.boom.tierUses, threshold: S.boom.threshold
        },
        sweep: {
          level: S.sweep.level, charges: S.sweep.charges, armed: !!S.sweep.armed,
          unlockedI: !!S.sweep.unlockedI, unlockedII: !!S.sweep.unlockedII,
          usedI: !!S.sweep.usedI, usedII: !!S.sweep.usedII,
          hoverIdx: S.sweep.hoverIdx == null ? null : S.sweep.hoverIdx,
          previewEls: (S.sweep.previewEls || []).slice()
        },
        guess: {
          usedCount: S.guess.usedCount, creditCount: S.guess.creditCount, active: !!S.guess.active,
          counted: listSet(S.guess.counted), cacheKey: S.guess.cacheKey || ''
        },
        immortal: {
          usedCount: S.immortal.usedCount, chargeClicks: S.immortal.chargeClicks,
          freeUse: S.immortal.freeUse, maxUses: S.immortal.maxUses,
          rectBonus: !!S.immortal.rectBonus, armed: !!S.immortal.armed
        },
        revive: {
          charges: S.revive.charges, flagProgress: S.revive.flagProgress,
          correctFlags: S.revive.correctFlags, credited: listSet(S.revive.credited),
          active: !!S.revive.active
        },
        stats: Object.assign({}, S.stats),
        logs: S.logs.map((l) => ({ type: l.type, text: l.text, textEn: l.textEn })),
        cells: cellSummary
      },
      ui: {
        panelHidden: q('#skillPanel').classList.contains('hidden'),
        guideHidden: q('#guidePanel').classList.contains('hidden'),
        panelTag: normText(q('#skillPanelTag') && q('#skillPanelTag').textContent),
        cards: {
          boom: card('boomCard'), sweep: card('sweepCard'), guess: card('guessCard'),
          immortal: card('immortalCard'), revive: card('reviveCard')
        },
        candLine: normText(q('#candLine') && q('#candLine').textContent),
        candLineHas: !!(q('#candLine') && q('#candLine').classList.contains('has')),
        boardClasses: board ? Array.from(board.classList).filter((c) => c && !TRANSIENT_CLASSES.has(c)).sort() : [],
        boardHint: normText(q('#boardHint') && q('#boardHint').textContent),
        statusText: normText(q('#statusText') && q('#statusText').textContent),
        statusTone: q('#statusText') ? q('#statusText').dataset.tone || '' : '',
        mineCount: normText(q('#mineCount') && q('#mineCount').textContent),
        mineNegative: !!(q('#mineCount') && q('#mineCount').classList.contains('negative')),
        flagToggleActive: !!(q('#flagToggle') && q('#flagToggle').classList.contains('active')),
        clearProgressWidth: q('#clearProgress') ? q('#clearProgress').style.width : '',
        candidateCells: Array.from(document.querySelectorAll('#board .cell.candidate')).map((n) => Number(n.dataset.i)),
        activePickCells: Array.from(document.querySelectorAll('#board .cell.active-pick')).map((n) => Number(n.dataset.i)),
        boomPreviewCells: Array.from(document.querySelectorAll('#board .cell.boom-preview')).map((n) => Number(n.dataset.i)),
        boomCenterCells: Array.from(document.querySelectorAll('#board .cell.boom-center')).map((n) => Number(n.dataset.i)),
        sweepPreviewCells: Array.from(document.querySelectorAll('#board .cell.sweep-preview')).map((n) => Number(n.dataset.i)),
        sweepCenterCells: Array.from(document.querySelectorAll('#board .cell.sweep-center')).map((n) => Number(n.dataset.i)),
        flash: flash ? { className: flash.className, color: flash.style.getPropertyValue('--flash-color'), x: flash.style.getPropertyValue('--fx-x'), y: flash.style.getPropertyValue('--fx-y') } : null,
        reviveFx: reviveFx ? { className: reviveFx.className, rx: reviveFx.style.getPropertyValue('--rx'), ry: reviveFx.style.getPropertyValue('--ry') } : null,
        result: resultModal ? {
          hidden: resultModal.classList.contains('hidden'),
          title: normText(q('#resultTitle') && q('#resultTitle').textContent),
          sub: normText(q('#resultSub') && q('#resultSub').textContent),
          stats: normText(q('#resultStats') && q('#resultStats').innerText).replace(/用时\s*\d+:\d{2}（\d+\s*秒）/g, '用时<已用时>'),
          best: normText(q('#resultBest') && q('#resultBest').textContent)
        } : null
      }
    };
  };

  p2.cell = function (idx) {
    const c = window.NeonMines.state.cells[idx];
    if (!c) return null;
    return {
      mine: !!c.mine, num: c.num, revealed: !!c.revealed, flagged: !!c.flagged,
      knownMine: !!c.knownMine, bySkill: !!c.bySkill, boom: !!c.boom,
      rebirth: !!c.rebirth, reviveCounted: !!c.reviveCounted
    };
  };

  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  p2.helpers = {
    async start({ mode = 'skill', difficulty = 'hard', size = 'l', firstIdx = null } = {}) {
      const nm = window.NeonMines, S = nm.state;
      S.mode = mode; S.difficulty = difficulty; S.size = size;
      nm.startNewGame('golden');
      if (firstIdx != null) nm.handleLeftClick(firstIdx);
      await nextFrame(); // 等 startNewGame 调度的 fitBoard() 完成，避免布局未稳定导致坐标漂移
      return { rows: S.rows, cols: S.cols, mines: S.totalMines, status: S.status };
    },
    // 找到一个不会触发「闭合矩形开局」加成、可正常游玩的普通开局
    async startNoRect({ mode = 'skill', difficulty = 'hard', size = 'l', maxTries = 80 } = {}) {
      const nm = window.NeonMines, S = nm.state;
      for (let idx = 0; idx < maxTries && idx < 5000; idx++) {
        S.mode = mode; S.difficulty = difficulty; S.size = size;
        nm.startNewGame('golden');
        nm.handleLeftClick(idx);
        if (S.status === 'playing' && !S.immortal.rectBonus) {
          await nextFrame();
          return { firstIdx: idx, rows: S.rows, cols: S.cols, mines: S.totalMines, status: S.status };
        }
      }
      throw new Error('未找到非闭合矩形开局（' + size + '/' + difficulty + '）');
    },
    safeUnrevealed(skip = 0) {
      const S = window.NeonMines.state;
      let seen = 0;
      for (let i = 0; i < S.totalCells; i++) {
        const c = S.cells[i];
        if (!c.mine && !c.revealed && !c.flagged) {
          if (seen >= skip) return i;
          seen++;
        }
      }
      return -1;
    },
    mineUnflagged(skip = 0) {
      const S = window.NeonMines.state;
      const cand = S.candidate;
      let seen = 0;
      for (let i = 0; i < S.totalCells; i++) {
        const c = S.cells[i];
        if (c.mine && !c.revealed && !c.flagged && (!cand || (i !== cand.a && i !== cand.b))) {
          if (seen >= skip) return i;
          seen++;
        }
      }
      return -1;
    },
    chargeSafe(kind, target) {
      const nm = window.NeonMines, S = nm.state;
      let guard = 0, clicked = 0;
      while (guard++ < 3000) {
        if (S.status !== 'playing') break;
        if (kind === 'boom' && S.boom.chargeClicks >= target) break;
        if (kind === 'immortal' && S.immortal.chargeClicks >= target) break;
        const i = p2.helpers.safeUnrevealed(0);
        if (i < 0) break;
        nm.handleLeftClick(i);
        clicked++;
      }
      return { clicked, boom: S.boom.chargeClicks, immortal: S.immortal.chargeClicks, status: S.status };
    },
    // 黄金测试专用：构造一个“只剩 A/B 两格未知、50 已知雷”的确定性二选一残局，
    // 并保留可选的安全未知格 extraHidden（用于验证安全格分支不直接胜利）。
    paintGuessBoard(a, b, extraHidden) {
      const nm = window.NeonMines, S = nm.state, cells = S.cells, n = S.totalCells;
      const neighA = S.neighbors[a], neighB = S.neighbors[b];
      const setA = new Set(neighA), setB = new Set(neighB);
      const exclusive = [];
      for (const x of neighA) if (x !== b && !setB.has(x)) exclusive.push(x);
      for (const x of neighB) if (x !== a && !setA.has(x)) exclusive.push(x);
      const forbidden = new Set([a, b, ...neighA, ...neighB]);
      if (extraHidden != null) forbidden.add(extraHidden);
      const known = new Set(exclusive);
      const needKnown = S.totalMines - 1;
      for (let i = 0; i < n && known.size < needKnown; i++) {
        if (!forbidden.has(i) && i !== a && i !== b) known.add(i);
      }
      const mine = new Uint8Array(n), nums = new Uint8Array(n);
      for (const i of known) mine[i] = 1;
      mine[a] = 1;
      nm.computeBoardNumbers(mine, nums);
      for (let i = 0; i < n; i++) {
        cells[i] = {
          mine: !!mine[i], num: mine[i] ? 0 : nums[i],
          revealed: false, flagged: false, knownMine: false, bySkill: false, boom: false,
          rebirth: false, reviveCounted: false
        };
      }
      for (let i = 0; i < n; i++) {
        if (i === a || i === b) continue;
        cells[i].revealed = true;
        if (known.has(i)) cells[i].knownMine = true;
      }
      if (extraHidden != null) {
        cells[extraHidden].revealed = false;
        cells[extraHidden].mine = false;
        cells[extraHidden].knownMine = false;
      }
      S.sig = new Array(n).fill('');
      S.minesPlaced = true;
      S.status = 'playing';
      S.elapsed = 0;
      S.clockStart = Date.now();
      // 同一残局形状替换候选位置时，已揭开格数与已确认雷数不变；测试主动失效缓存以触发新的求解
      S.guess.cacheKey = '';
      S.guess.cachedResult = null;
      nm.afterBoardChange({});
      return {
        candidate: S.candidate ? { a: S.candidate.a, b: S.candidate.b, key: S.candidate.key, via: S.candidate.via } : null,
        creditCount: S.guess.creditCount,
        hasDeduction: !!S.hasDeduction
      };
    }
  };
};

export async function createHarness({ distPath = 'dist/index.html', port = 8796 } = {}) {
  const distIndex = path.resolve(root, distPath);
  if (!fs.existsSync(distIndex)) throw new Error('dist/index.html 不存在，请先执行 npm run build:site');
  const distBytes = fs.readFileSync(distIndex);
  const distSha256 = crypto.createHash('sha256').update(distBytes).digest('hex');
  let sourceHtml = distBytes.toString('utf8');
  const ANCHOR = 'window.NeonMines = Object.freeze({';
  if (!sourceHtml.includes(ANCHOR)) throw new Error('未找到 window.NeonMines 测试锚点');
  if (!/\bconst AudioFX\s*=|\bAudioFX\s*=/.test(sourceHtml)) throw new Error('未找到 AudioFX 定义');
  const servedHtml = sourceHtml.replace(ANCHOR, 'window.__phase2AudioFX = AudioFX;\nwindow.__phase2FX = FX;\n' + ANCHOR);

  const BASE = `http://127.0.0.1:${port}`;
  const API_STUB = JSON.stringify({ ok: true, authenticated: false, cloud: { storage: 'd1', wechatConfigured: false, demoLogin: false, registrationEnabled: true, turnstileSiteKey: '0x4AAAAAAG_cV8aSlvb824u9' } });
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, BASE);
    if (u.pathname === '/api/state') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(API_STUB); return; }
    if (u.pathname.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"ok":false}'); return; }
    if (u.pathname === '/' || u.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      res.end(servedHtml); return;
    }
    if (u.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found');
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

  const browserPath = findBrowser();
  const browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  async function openScenarioPage() {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    await ctx.addInitScript(RANDOM_PROBE_INIT);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err && err.stack || err)));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push('console: ' + msg.text()); });
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.NeonMines && window.NeonMines.cloud && window.NeonMines.cloud.ready === true, null, { timeout: 20000 });
    await page.evaluate(INSTALL_PROBES);
    await page.waitForFunction(() => window.__p2 && typeof window.__p2.snap === 'function');
    // 等待初始棋盘布局稳定
    await page.waitForFunction(() => { const n = document.querySelector('#boardScroll'); return !!n && !!n.style.maxHeight && n.getBoundingClientRect().height > 0; }, null, { timeout: 8000 });
    await page.waitForTimeout(80);
    return { page, ctx, errors };
  }

  async function close() {
    try { await browser.close(); } catch (err) {}
    await new Promise((resolve) => server.close(resolve));
  }

  return { root, browserPath, distBytes, distSha256, openScenarioPage, close, BASE };
}

export async function snap(page, opts = {}) {
  await page.waitForTimeout(15);
  return page.evaluate((o) => {
    const out = window.__p2.snap();
    if (o && o.cells) {
      out.cells = {};
      for (const i of o.cells) out.cells[String(i)] = window.__p2.cell(i);
    }
    return out;
  }, opts || {});
}

export async function resetProbe(page) {
  await page.evaluate(() => {
    window.__p2.reset();
    const tw = document.getElementById('toastWrap');
    if (tw) tw.innerHTML = '';
  });
}

export async function setPaused(page, paused) {
  await page.evaluate((v) => { window.__p2.paused = !!v; }, paused);
}

export function assertNoErrors(errors, scope) {
  assert.equal(errors.length, 0, (scope || 'page') + ' errors:\n' + errors.join('\n'));
}