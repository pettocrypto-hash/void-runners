// Minimal static dev server without dependencies: node tools/serve.mjs [port] [--lan]
// Serves the project root with correct MIME types (ES modules, manifest) and no caching.
// --lan also listens on the local network so a phone in the same Wi-Fi can open the game
// (only in trusted networks; the server is read-only and never leaves the project folder).
// A taken port (e.g. a second server next to the dev server) falls through to the next free one.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const lan = args.includes('--lan');
const port = Number(args.find((a) => /^\d+$/.test(a)) || process.env.PORT || 5173);

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
};

// Virtual switches (Hyper-V, WSL, VirtualBox, VMware, Docker) are not reachable from a phone.
const VIRTUAL = /vEthernet|Hyper-V|WSL|VirtualBox|VMware|docker|^br-|^veth|^virbr/i;

function lanAddresses() {
  const all = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) all.push({ name, address: a.address });
    }
  }
  const real = all.filter((a) => !VIRTUAL.test(a.name));
  return (real.length ? real : all).map((a) => a.address);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Forbidden');
      return;
    }
    let info = await stat(file).catch(() => null);
    if (info && info.isDirectory()) {
      file = join(file, 'index.html');
      info = await stat(file).catch(() => null);
    }
    if (!info) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      return;
    }
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': types[extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain' }).end(String(err));
  }
});

const host = lan ? '0.0.0.0' : '127.0.0.1';
let tries = 0;
server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE' || tries >= 10) throw err;
  tries++;
  server.close();
  server.listen(port + tries, host);
});
server.on('listening', () => {
  const actual = server.address().port;
  if (actual !== port) console.log(`Port ${port} ist belegt – nehme ${actual}.`);
  console.log(`VOID RUNNERS dev server: http://localhost:${actual}/`);
  if (!lan) return;
  for (const address of lanAddresses()) console.log(`  im WLAN (Handy): http://${address}:${actual}/`);
});
server.listen(port, host);
