// TIDEWORDS local dev server (Node 22, standard library only).
//
// Serves the game/ directory on http://localhost:8080 so the game can
// be played in a browser with no install and no network. Start it with:
//
//   node serve.ts
//
// Then open http://localhost:8080/ in any browser. Stop it with Ctrl-C.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// The directory this file lives in; the game files sit in game/ below it.
const here = fileURLToPath(new URL('.', import.meta.url));
const gameRoot = resolve(join(here, 'game'));
const port = 8080;

// Content types for the file kinds the game actually serves. Anything
// else falls back to a generic binary type so it still downloads.
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let requestPath = decodeURIComponent(url.pathname);
    if (requestPath === '/') requestPath = '/index.html';

    // Resolve inside the game root and refuse anything that escapes it,
    // so a crafted path can never read files outside the game.
    const filePath = resolve(join(gameRoot, normalize(requestPath)));
    if (filePath !== gameRoot && !filePath.startsWith(gameRoot + sep)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Forbidden\n');
      return;
    }

    const data = await readFile(filePath);
    const type = contentTypes[extname(filePath)] ?? 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found\n');
  }
});

server.listen(port, () => {
  console.log(`TIDEWORDS dev server: http://localhost:${port}/`);
  console.log('Press Ctrl-C to stop.');
});
