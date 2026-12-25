#!/usr/bin/env node
// Serve the site artifact (_site/, npm run site:assemble) the way CloudFront serves it from the bucket,
// so a deploy can be checked by hand before it goes out:
//   /path/ and /path (no file extension) are answered from /path/index.html, as the distribution's
//   viewer-request function rewrites them;
//   an address with no file is answered with /404.html and status 404, as the distribution's error
//   responses do for the bucket's 403 and 404.
//
//   node scripts/serve-site.mjs [--dir _site] [--port 8090]

import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHandler } from '../vendor/static-site-check/serve.mjs';
import { ROOT, parseArgs } from './lib/paths.mjs';

// The key CloudFront asks the bucket for, after the viewer-request function. The vendored handler's
// 'cloudfront' rules apply the same mapping; tests/serve-site.test.mjs checks the server against this function.
export function objectKey(uri) {
  if (uri.endsWith('/')) return `${uri}index.html`;
  if (!extname(uri.split('/').pop())) return `${uri}/index.html`;
  return uri;
}

// The handler is static-site-check's (vendor/). It answers GET and HEAD only, and treats a name starting
// with a dot (other than .well-known at the top), a link that leaves the folder and a name in another
// case as a miss.
export function createSiteServer(dir) {
  return createServer(createHandler(dir, { rules: 'cloudfront' }));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2));
  const dir = resolve(ROOT, args.dir || '_site');
  if (!existsSync(join(dir, 'index.html'))) { console.error(`${dir} has no index.html; run npm run site:assemble first`); process.exit(1); }
  const port = Number(args.port ?? 8090);
  createSiteServer(dir).listen(port, () => console.log(`serving ${dir} with the CloudFront path rules at http://localhost:${port}/`));
}
