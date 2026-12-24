// Kong stand-in: routes /auth/v1 -> GoTrue, /rest/v1 -> PostgREST, with CORS. Local dev only.
import http from 'node:http';
const [port, authPort, restPort] = process.argv.slice(2).map(Number);
const routes = [['/auth/v1', authPort], ['/rest/v1', restPort]];
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, prefer, range, x-client-info, accept-profile, content-profile, x-supabase-api-version',
  'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'access-control-expose-headers': 'content-range, content-location',
};
http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const route = routes.find(([p]) => req.url.startsWith(p + '/') || req.url === p || req.url.startsWith(p + '?'));
  if (!route) { res.writeHead(404, { ...cors, 'content-type': 'application/json' }); return res.end('{"message":"not found"}'); }
  const headers = { ...req.headers, host: `127.0.0.1:${route[1]}` };
  const up = http.request({ host: '127.0.0.1', port: route[1], path: req.url.slice(route[0].length) || '/', method: req.method, headers }, (r) => {
    res.writeHead(r.statusCode, { ...r.headers, ...cors });
    r.pipe(res);
  });
  up.on('error', (e) => { res.writeHead(502, cors); res.end(String(e)); });
  req.pipe(up);
}).listen(port, '127.0.0.1', () => console.log(`proxy on ${port}`));
