// Phase 0 本地外壳模拟服务器：
//   /sim.html              模拟查看器（沙盒 iframe + hp-need 协议，复用未修改的参考 frame.html）
//   /viewer/frame.html     TapeKit 参考沙盒渲染页（reference/，勿改）
//   /site/*                TapePack 产物（真实模式直开用）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.PORT || 8124);

const ROUTES = [
  ['/sim.html', path.join(root, 'test/shell-sim/sim.html'), 'text/html; charset=utf-8'],
  ['/preview.html', path.join(root, 'test/shell-sim/preview.html'), 'text/html; charset=utf-8'],
  ['/viewer/frame.html', path.join(root, 'reference/TapeKit/viewer/frame.html'), 'text/html; charset=utf-8'],
];
const SITES = { '/site/': 'test/out-fixture', '/site2/': 'test/out-single' };
const BENCH_BASE = process.env.BENCH_DIR ? path.resolve(process.env.BENCH_DIR) : path.join(root, 'test/out-bench');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.tpk': 'application/octet-stream',
  '.bin': 'application/octet-stream' };

const failedOnce = new Set();
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let file = null;
  const route = ROUTES.find(([p]) => p === u.pathname);
  if (route) file = route[1];
  else for (const [prefix, dir] of Object.entries(SITES)) {
    if (u.pathname.startsWith(prefix)) { file = path.join(root, dir, u.pathname.slice(prefix.length)); break; }
  }
  // 基准产物：/p/<site>/<file> → test/out-bench/<site>/<file>
  // /flaky/<site>/<file>：同上，但每个 .tpk 第一次请求回 500（模拟网关读链偶发失败，验证加载器重试）
  const flaky = u.pathname.startsWith('/flaky/');
  if (!file && (flaky || u.pathname.startsWith('/p/'))) {
    const rest = u.pathname.slice(flaky ? 7 : 3);
    const name = rest.slice(0, rest.indexOf('/'));
    if (name && !name.includes('..')) file = path.join(BENCH_BASE, rest);
  }
  if (u.pathname === '/favicon.ico') { res.writeHead(204).end(); return; } // 消掉控制台 404 噪音
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end('not found');
    return;
  }
  const ext = path.extname(file).toLowerCase();
  if (flaky && ext === '.tpk' && !failedOnce.has(u.pathname)) { failedOnce.add(u.pathname); res.writeHead(500).end('rpc quorum failed'); return; }
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => console.log(`shell-sim: http://127.0.0.1:${PORT}/sim.html (bare: /site/index.html; single: /site2/index.html; sim-single: /sim.html?site=site2)`));
