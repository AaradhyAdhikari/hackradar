// Local preview of the site: node serve.mjs  ->  http://localhost:3030
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { memoryStore, respond } from './teams.mjs';
import { config } from './api/config.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), 'site');
const PORT = Number(process.env.PORT) || 3030;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const teams = memoryStore(); // teams last until this preview stops
async function api(req, res) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const r = await respond(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), teams);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(await r.text());
}

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/api/team') { await api(req, res); return; }
  if (path === '/api/config') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(config())); return; }
  const file = normalize(join(ROOT, path.endsWith('/') ? `${path}index.html` : path));
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(PORT, () => console.log(`HackRadar on http://localhost:${PORT}`));
