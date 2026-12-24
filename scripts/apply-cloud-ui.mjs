// 一次性/幂等前端补丁：将 3.2.0 index.html 的微信登录 UI/逻辑替换为独立账号 + Turnstile UI。
// 运行：node scripts/apply-cloud-ui.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const indexPath = path.join(root, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');

const css = fs.readFileSync(path.join(root, 'frontend/account-auth.css'), 'utf8');
const modal = fs.readFileSync(path.join(root, 'frontend/account-modal.html'), 'utf8');
const cloudJs = fs.readFileSync(path.join(root, 'frontend/cloud-section.js'), 'utf8');

const APPLIED_MARK = 'NEON ACCOUNT // CLOUD SYNC';
if (html.includes(APPLIED_MARK)) {
  console.log('[apply-cloud-ui] already applied; nothing to do');
  process.exit(0);
}

// 1) CSS
const cssAnchor = '.profile-card{display:flex;align-items:center;gap:13px;';
const cssPos = html.indexOf(cssAnchor);
if (cssPos < 0) throw new Error('CSS anchor not found');
html = html.slice(0, cssPos) + css + '\n' + html.slice(cssPos);

// 2) Account modal HTML
const modalStart = html.indexOf('<!-- ===== 账号 / 微信扫码登录 ===== -->');
const modalEnd = html.indexOf('<!-- ===== 战绩档案 ===== -->');
if (modalStart < 0 || modalEnd < 0 || modalEnd <= modalStart) throw new Error('account modal markers not found');
html = html.slice(0, modalStart) + modal + '\n\n' + html.slice(modalEnd);

// 3) el ids list
const oldIds = `    'accountModal','accountClose','accountTitle','authLead','authLoggedOut','authLoggedIn',
    'wechatQrShell','wechatQrLoading','wechatQrLoadingText','wechatQrError','wechatQrErrorTitle','wechatQrErrorText',
    'wechatQrFrame','wechatQrFallback','wechatQrFallbackText','wechatAuthActions','wechatRedirectBtn','wechatRefreshBtn',
    'demoDivider','demoLoginBtn','authHint',`;
const newIds = `    'accountModal','accountClose','accountTitle','authLead','authLoggedOut','authLoggedIn',
    'authTabLogin','authTabRegister','loginForm','loginUsername','loginUsernameLabel','loginPassword','loginPasswordLabel',
    'loginSubmit','loginError','registerForm','registerUsername','registerUsernameLabel','registerPassword','registerPasswordLabel',
    'registerPassword2','registerPassword2Label','registerSubmit','registerError','turnstileWidget','turnstileNote','registerClosedNote',
    'authHint',`;
if (!html.includes(oldIds)) throw new Error('el ids block not found');
html = html.replace(oldIds, newIds);

// 4) updateI18n QR reload block
const oldI18n = `  const cloudReady = typeof Cloud !== 'undefined' && Cloud;
  const accountOpen = !!(el.accountModal && !el.accountModal.classList.contains('hidden'));
  const shouldReloadQr = !!(changed && cloudReady && accountOpen && !Cloud.user && Cloud.available && Cloud.config && Cloud.config.wechatConfigured && !Cloud.qrLoading);
  if(shouldReloadQr){
    // 微信授权页的本地错误页/演示提示会读取 neon_lang Cookie；切换语言后重新取一份二维码地址与 ticket
    Cloud.qrUrl = '';
    Cloud.qrLoadedAt = 0;
  }
  if(cloudReady) renderCloudUI();
  if(shouldReloadQr && !Cloud.qrUrl && !Cloud.qrLoading) cloudLoadWechatQr();`;
const newI18n = `  const cloudReady = typeof Cloud !== 'undefined' && Cloud;
  if(cloudReady) renderCloudUI();
  if(cloudReady && el.accountModal && !el.accountModal.classList.contains('hidden') && !Cloud.user && Cloud.authMode === 'register'){
    // 切换语言后重建 Turnstile 组件以刷新语言；不会影响已登录用户
    if(Cloud.turnstileWidgetId != null && window.turnstile && typeof window.turnstile.remove === 'function'){
      try{ window.turnstile.remove(Cloud.turnstileWidgetId); }catch(e){}
      Cloud.turnstileWidgetId = null;
    }
    Cloud.turnstileToken = '';
    cloudEnsureTurnstile();
  }`;
if (!html.includes(oldI18n)) throw new Error('updateI18n block not found');
html = html.replace(oldI18n, newI18n);

// 5) Replace Cloud JS section
const jsStart = html.indexOf('/* ============================================================\n   微信扫码登录 & 云端战绩同步');
const jsEnd = html.indexOf('/* ============================================================\n   新局 & 棋盘构建');
if (jsStart < 0 || jsEnd < 0 || jsEnd <= jsStart) throw new Error('Cloud JS section markers not found');
html = html.slice(0, jsStart) + cloudJs + '\n\n' + html.slice(jsEnd);

// 6) Update top comment/header labels for account panel if present (non-blocking)
fs.writeFileSync(indexPath, html, 'utf8');
console.log('[apply-cloud-ui] patched index.html; bytes=' + Buffer.byteLength(html));