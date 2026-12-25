import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { CACHE_DIR, politeFetch } from '../scripts/lib/site-scrape.mjs';
import { pool } from '../scripts/scrape-brewery-sites.mjs';

const realFetch = globalThis.fetch;
const asked = [];
const answers = {
  'https://a.invalid/robots.txt': new Response('', { status: 404 }),
  'https://a.invalid/beer': new Response(null, { status: 302, headers: { location: 'https://untappd.com/b/1' } }),
  'https://b.invalid/robots.txt': new Response('', { status: 404 }),
  'https://b.invalid/beer': new Response(null, { status: 301, headers: { location: 'https://c.invalid/private/beer' } }),
  'https://c.invalid/robots.txt': new Response('User-agent: *\nDisallow: /private/', { headers: { 'content-type': 'text/plain' } }),
  'https://d.invalid/robots.txt': new Response('', { status: 404 }),
  'https://d.invalid/beer': new Response(null, { status: 301, headers: { location: 'https://e.invalid/beer' } }),
  'https://e.invalid/robots.txt': new Response('', { status: 404 }),
  'https://e.invalid/beer': new Response('<title>Fine</title>', { headers: { 'content-type': 'text/html' } }),
};
globalThis.fetch = async (url) => { asked.push(url); if (!answers[url]) throw new Error(`not expected: ${url}`); return answers[url]; };
after(() => {
  globalThis.fetch = realFetch;
  for (const url of Object.keys(answers)) {
    const file = resolve(CACHE_DIR, `${createHash('sha1').update(url).digest('hex')}.json`);
    if (existsSync(file)) rmSync(file);
  }
});

test('a redirect to a refused host is not followed', async () => {
  assert.equal((await politeFetch('https://a.invalid/beer')).skipped, 'host is never scraped');
  assert.ok(!asked.some((u) => u.includes('untappd')));
});

test('a redirect to a page its robots.txt disallows is not followed', async () => {
  assert.equal((await politeFetch('https://b.invalid/beer')).skipped, 'robots.txt disallows');
  assert.ok(!asked.includes('https://c.invalid/private/beer'));
});

test('an allowed redirect is followed and its final address kept', async () => {
  const r = await politeFetch('https://d.invalid/beer');
  assert.deepEqual([r.status, r.finalUrl, r.body], [200, 'https://e.invalid/beer', '<title>Fine</title>']);
});

test('one item that throws does not stop the others', async () => {
  const done = [];
  const failed = [];
  await pool([1, 2, 3], 2, async (n) => { if (n === 1) throw new Error('bad'); done.push(n); }, (n, e) => failed.push([n, e.message]));
  assert.deepEqual([done, failed], [[2, 3], [[1, 'bad']]]);
});
