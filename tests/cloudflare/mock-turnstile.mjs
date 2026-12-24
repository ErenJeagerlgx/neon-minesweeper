// 本地自动化测试用 Turnstile 模拟校验服务（不用于生产）。
// 启动：node tests/cloudflare/mock-turnstile.mjs [port]
// 令牌规则：
//   pass-*       -> 校验通过（hostname=localhost, action=register）
//   fail-*       -> 校验失败（模拟过期/无效令牌）
//   wronghost-*  -> success=true 但 hostname=evil.example（测试域名白名单）
//   wrongaction-* -> success=true 但 action=login（测试 action 校验）
//   slow-*       -> 延迟 8 秒（测试 fail-closed 超时）
//   replay-*     -> 始终 success=true（用于验证 Worker 一次性消费表防重放）
import http from 'node:http';

const port = Number(process.argv[2] || 8799);
const expectedSecret = process.env.EXPECTED_SECRET || 'local-mock-secret';

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'mock-turnstile' }));
    return;
  }
  if (req.method !== 'POST' || !req.url.startsWith('/siteverify')) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, 'error-codes': ['not-found'] }));
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  const secret = params.get('secret') || '';
  const token = params.get('response') || '';
  if (secret !== expectedSecret) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, 'error-codes': ['invalid-input-secret'] }));
    return;
  }
  if (token.startsWith('slow-')) {
    await new Promise((resolve) => setTimeout(resolve, 8000));
  }
  const base = { 'error-codes': [], 'challenge_ts': new Date().toISOString(), action: 'register', hostname: 'localhost', cdata: '' };
  let payload;
  if (token.startsWith('fail-') || token.length < 8) {
    payload = { ...base, success: false, 'error-codes': ['invalid-input-response'] };
  } else if (token.startsWith('wronghost-')) {
    payload = { ...base, success: true, hostname: 'evil.example' };
  } else if (token.startsWith('wrongaction-')) {
    payload = { ...base, success: true, action: 'login' };
  } else {
    payload = { ...base, success: true };
  }
  try {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  } catch (err) {
    // client already disconnected (timeout test)
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log('[mock-turnstile] listening on http://127.0.0.1:' + port);
});