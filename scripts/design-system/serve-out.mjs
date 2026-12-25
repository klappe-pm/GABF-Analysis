// A static server for web/out on a free port, for the scripts that drive a browser against the build.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { serve } from '../../vendor/static-site-check/serve.mjs';
import { WEB } from './lib.mjs';

export const OUT = resolve(WEB, 'out');

// static-site-check's server (vendor/) on 127.0.0.1 and a free port, with no store caching. A folder is
// served with or without its slash, and a miss is a plain 404, not the export's 404 page. Resolves the
// http.Server, as before.
export async function serveOut(dir = OUT) {
  const site = await serve(dir, { notFound: false });
  return site.server;
}

// Playwright from PLAYWRIGHT_MODULE (a path to its package) or from node_modules. Chromium is Playwright's
// own build, or the installed Chrome when PLAYWRIGHT_CHANNEL=chrome, or PLAYWRIGHT_CHROMIUM (a path).
export async function launch() {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
  if (process.env.PLAYWRIGHT_CHROMIUM) return chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM });
  if (process.env.PLAYWRIGHT_CHANNEL) return chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
  try {
    return await chromium.launch();
  } catch {
    return chromium.launch({ channel: 'chrome' });
  }
}

// Open the style guide and wait until the settings files have loaded and been applied.
export async function openStyleGuide(context, origin) {
  const page = await context.newPage();
  await page.goto(`${origin}/design-system/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('html[data-settings-applied="true"]', { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  return page;
}
