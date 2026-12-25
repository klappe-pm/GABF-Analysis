// The copied utilities under vendor/ (vendor/sources.json) are unedited and recorded, and the servers that use them
// keep the behavior this project relies on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { ROOT } from '../scripts/lib/paths.mjs';
import { serveOut } from '../scripts/design-system/serve-out.mjs';
import { createSiteServer } from '../scripts/serve-site.mjs';

const VENDOR = resolve(ROOT, 'vendor');
const record = JSON.parse(readFileSync(join(VENDOR, 'sources.json'), 'utf8'));
const recorded = record.components.flatMap((c) => c.files);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

test('every vendored file is unchanged and recorded, and every component carries its MIT license', () => {
  assert.match(record.commit, /^[0-9a-f]{40,64}$/);
  for (const { to, sha256 } of recorded) {
    assert.equal(createHash('sha256').update(readFileSync(resolve(ROOT, to))).digest('hex'), sha256, to);
  }
  const present = record.components.flatMap((c) => walk(join(VENDOR, c.name))).map((f) => f.slice(ROOT.length + 1).split('\\').join('/'));
  assert.deepEqual(present.sort(), recorded.map((f) => f.to).sort());
  const top = readdirSync(VENDOR).sort();
  assert.deepEqual(top, ['README.md', 'sources.json', ...record.components.map((c) => c.name)].sort());
  for (const c of record.components) assert.ok(statSync(join(VENDOR, c.name)).isDirectory(), c.name);
  for (const c of record.components) {
    assert.equal(c.license, 'MIT', c.name);
    assert.match(readFileSync(join(VENDOR, c.name, 'LICENSE'), 'utf8'), /^MIT License/, c.name);
  }
});

function site() {
  const dir = mkdtempSync(join(tmpdir(), 'vendor-serve-'));
  const put = (rel, text) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
  put('index.html', 'home');
  put('404.html', 'not found');
  put('beers/2026/index.html', 'winners');
  put('data/results.json', '{}');
  put('.env', 'hidden');
  return dir;
}

// A raw request, so a path the URL parser would tidy up reaches the server as written.
async function raw(port, path, method = 'GET') {
  const req = request({ host: '127.0.0.1', port, path, method });
  req.end();
  const [res] = await once(req, 'response');
  let body = '';
  for await (const chunk of res) body += chunk;
  return [res.statusCode, body];
}

test('the CloudFront server answers dot names, bad encodings and other folders as a miss, and never crashes', async () => {
  const dir = site();
  const server = createSiteServer(dir);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  try {
    assert.deepEqual(await raw(port, '/beers/2026'), [200, 'winners']);
    assert.deepEqual(await raw(port, '/data/results.json'), [200, '{}']);
    assert.deepEqual(await raw(port, '/.env'), [404, 'not found']);
    assert.deepEqual(await raw(port, '/../../etc/passwd'), [404, 'not found']);
    assert.equal((await raw(port, '/%E0%A4%A'))[0], 400);
    assert.equal((await raw(port, '/', 'POST'))[0], 405);
    assert.deepEqual(await raw(port, '/'), [200, 'home']);
  } finally { server.close(); }
});

test('the export server for the browser scripts serves folders with or without the slash and 404s the rest', async () => {
  const dir = site();
  const server = await serveOut(dir);
  const { port } = server.address();
  try {
    assert.deepEqual(await raw(port, '/beers/2026'), [200, 'winners']);
    assert.deepEqual(await raw(port, '/beers/2026/'), [200, 'winners']);
    assert.equal((await raw(port, '/no/such/page/'))[0], 404);
    assert.equal((await raw(port, '/.env'))[0], 404);
  } finally { server.close(); }
});
