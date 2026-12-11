// 로컬 실행용 간이 서버: 정적 파일 + /api/* (Vercel 함수와 같은 핸들러 사용)
// 사용: node scripts/dev-server.mjs   (ANTHROPIC_API_KEY 없으면 모의 모드)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  const env = fs.readFileSync(path.join(root, '.env'), 'utf8');
  for (const line of env.split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
} catch {}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.md': 'text/plain; charset=utf-8' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.status = c => { res.statusCode = c; return res; };
  res.json = o => { res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); };
  if (url.pathname.startsWith('/api/')) {
    const name = url.pathname.slice(5).replace(/[^a-z-]/g, '');
    const file = path.join(root, 'api', name + '.js');
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'not found' });
    let body = '';
    for await (const chunk of req) body += chunk;
    req.query = Object.fromEntries(url.searchParams);
    req.body = body ? JSON.parse(body) : {};
    const mod = await import(file + '?t=' + Date.now());
    return mod.default(req, res);
  }
  let p = path.join(root, decodeURIComponent(url.pathname));
  if (url.pathname === '/') p = path.join(root, 'index.html');
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('content-type', TYPES[path.extname(p)] || 'application/octet-stream');
  fs.createReadStream(p).pipe(res);
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => console.log(`CS Copilot dev → http://localhost:${port}  (mode: ${process.env.ANTHROPIC_API_KEY && process.env.MOCK_LLM !== '1' ? 'Claude API' : 'MOCK'})`));
