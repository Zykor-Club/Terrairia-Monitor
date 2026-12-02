// 开发用静态服务：node dev-server.mjs [port] [worldPath]
// 世界文件通过 /world.wld 暴露给页面，便于离线兜底调试。
// /rest/** 反代到 TShock REST（默认 http://127.0.0.1:7878），绕开浏览器 CORS —— TShock 不返回 CORS 头。
import { createServer, request as httpRequest } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2] ?? 7799);
const worldPath = process.argv[3] ? resolve(process.argv[3]) : null;
const restBase = (process.env.MV_REST || 'http://127.0.0.1:7878').replace(/\/+$/, '');

const types = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.json':'application/json', '.png':'image/png', '.wld':'application/octet-stream' };

function proxyRest(req, res, rawUrl) {
  const target = restBase + rawUrl.slice('/rest'.length);
  const up = httpRequest(target, { method: req.method, headers: { accept: 'application/json' } }, (upRes) => {
    const headers = { 'content-type': upRes.headers['content-type'] || 'application/json', 'cache-control': 'no-store' };
    res.writeHead(upRes.statusCode || 502, headers);
    upRes.pipe(res);
  });
  up.on('error', (e) => { res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }); res.end('REST 代理失败：' + e.message); });
  up.end();
}

createServer(async (req, res) => {
  try {
    const rawUrl = req.url || '/';
    if (rawUrl.startsWith('/rest/')) { proxyRest(req, res, rawUrl); return; }
    const url = decodeURIComponent(rawUrl.split('?')[0]);
    if (url === '/world.wld') {
      if (!worldPath) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('未指定世界文件'); return; }
      const body = await readFile(worldPath);
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
      return;
    }
    const rel = normalize(url === '/' ? '/index.html' : url).replace(/^([/\\])+/, '');
    const body = await readFile(join(root, rel));
    res.writeHead(200, { 'content-type': types[extname(rel)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch (e) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('404 ' + (e && e.message || ''));
  }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + (worldPath ? '  world=' + worldPath : '') + '  rest=' + restBase));