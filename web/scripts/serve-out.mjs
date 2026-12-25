#!/usr/bin/env node
// Serve the static export for a local look: node web/scripts/serve-out.mjs [port] [--live] [--review]
//   --live    requests for /design-settings/ read the source files in .design/design-system/ instead of
//             the copies in the export, so an edit to a settings file shows on the next reload.
//   --review  review mode: serves the review build (web/out-review, built by npm run design-system:review),
//             reads the settings live, and accepts edits from the style guide's in place editors at
//             POST /__design/check and POST /__design/edit, and from the review settings panel on any
//             page. Bound to 127.0.0.1 only. A save writes its ticket and picture to docs/feedback/<page>/
//             (design-system for the style guide; GABF_DESIGN_FEEDBACK_DIR moves the store).
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { checkSameOriginWrite, readNodeBody } from '../../vendor/request-guards/index.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const SOURCE = resolve(ROOT, '.design/design-system');
const args = process.argv.slice(2);
const review = args.includes('--review');
const live = review || args.includes('--live');
const OUT = resolve(import.meta.dirname, review ? '../out-review' : '../out');
const PORT = Number(args.find((a) => /^\d+$/.test(a)) ?? process.env.PORT ?? (review ? 4175 : 4174));
const HOST = '127.0.0.1';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png' };

let edits = null;
let sanitize = null;
if (review) {
  edits = await import('../../scripts/design-system/edit.mjs');
  // The repository's token shaped value scan (scripts/lib/redact.mjs), the same rule product-feedback applies.
  const { redact } = await import('../../scripts/lib/redact.mjs');
  sanitize = (text) => { const r = redact(text); return { text: r.text, redacted: [...new Set(r.kinds)] }; };
}

// The picture a ticket carries, drawn in a browser from the saved files. On the style guide: the edited
// component's states, or the settings row for a site wide setting. On any other page (an edit from the
// review settings panel): the first instance of the edited component on that page, or the window for a
// site wide setting. Playwright comes from PLAYWRIGHT_MODULE or node_modules; without it the ticket says
// no image was captured.
let browser = null;
async function capture({ target, key, path, route }) {
  const { createRequire } = await import('node:module');
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
  browser ??= await chromium.launch(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}).catch(() => chromium.launch({ channel: 'chrome' }));
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const guide = !route || route === '/design-system/';
  try {
    await page.goto(`http://${HOST}:${PORT}${guide ? '/design-system/' : route}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('html[data-settings-applied="true"]', { timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    if (!guide && target === 'settings') {
      await page.waitForTimeout(500);
      await page.screenshot({ path, animations: 'disabled' });
      return true;
    }
    const el = guide
      ? (target === 'settings' ? page.locator(`tr:has([data-setting=${JSON.stringify(`settings:${key}`)}])`) : page.locator(`#component-${target}-sample`))
      : page.locator(`[data-component=${JSON.stringify(target)}]:not([data-review-panel] *)`);
    if (!(await el.count())) return false;
    await el.first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await el.first().screenshot({ path, animations: 'disabled' });
    return true;
  } finally {
    await page.close();
  }
}

// The edit endpoints read at most 100 KB, counted in bytes (request-guards, vendor/). A larger body is
// answered 413, and a body that breaks off or does not match its length 400. An empty body reads as {}.
const MAX_BODY = 100_000;
const REFUSED = {
  'cross-site': 'Edits are accepted from this machine only.',
  origin: 'Edits are accepted from this machine only.',
  'too-large': 'The edit is larger than 100 KB.',
  'bad-length': 'The edit arrived incomplete.',
};
async function readBody(req) {
  const read = await readNodeBody(req, { maxBytes: MAX_BODY });
  if (!read.ok) return read;
  return { ok: true, value: JSON.parse(Buffer.from(read.body).toString('utf8') || '{}') };
}

const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

createServer(async (req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  if (review && req.method === 'POST' && (url === '/__design/check' || url === '/__design/edit')) {
    // Only this server's own pages may write (request-guards, vendor/). A request with no Origin header,
    // such as one from a command line tool on this machine, is still accepted.
    const write = checkSameOriginWrite(
      { method: req.method, origin: req.headers.origin, secFetchSite: req.headers['sec-fetch-site'] },
      { expectedOrigin: [`http://${HOST}:${PORT}`, `http://localhost:${PORT}`], missingOrigin: 'allow' },
    );
    if (!write.ok) return json(res, write.status, { problems: [REFUSED[write.reason]] });
    try {
      const read = await readBody(req);
      if (!read.ok) { res.setHeader('connection', 'close'); return json(res, read.status, { problems: [REFUSED[read.reason]] }); }
      const body = read.value;
      if (url === '/__design/check') return json(res, 200, await edits.checkDesignEdit(body));
      const feedbackDir = process.env.GABF_DESIGN_FEEDBACK_DIR || resolve(ROOT, edits.FEEDBACK_DIR);
      return json(res, 200, await edits.applyDesignEdit({ ...body, feedbackDir, sanitize, capture }));
    } catch (e) {
      return json(res, 422, { problems: e.problems ?? [e.message] });
    }
  }
  const path = normalize(decodeURIComponent(url)).replace(/^(\.\.[/\\])+/, '');
  const fromSource = live && path.startsWith('/design-settings/');
  const root = fromSource ? SOURCE : OUT;
  let file = join(root, fromSource ? path.slice('/design-settings'.length) : path);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!file.startsWith(root) || !existsSync(file) || (fromSource && extname(file) !== '.md')) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(readFileSync(file));
}).listen(PORT, HOST, () => console.log(`serving ${review ? 'the review build' : 'web/out'} on http://${HOST}:${PORT}/${live ? ' (settings read live from .design/design-system)' : ''}${review ? '; edits are saved to the settings files' : ''}`));
