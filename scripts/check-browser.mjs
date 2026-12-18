// The browser the check-*.mjs scripts drive: always headless, so nothing opens on screen.
// Chrome or Chromium already on the machine (CHROMIUM_EXECUTABLE, else the one `arteffect
// export` finds), so no browser download is needed; ENGINE=webkit uses Playwright's own
// WebKit (`npx playwright install webkit`), the closest thing to the Mac app's web view.
import { createRequire } from 'node:module';
import { findBrowser } from '../dist/export.js';

const { chromium, webkit } = createRequire(import.meta.url)('playwright');

export const engineName = process.env.ENGINE === 'webkit' ? 'WebKit' : 'Chromium';

export function launchBrowser() {
  if (process.env.ENGINE === 'webkit') return webkit.launch({ headless: true });
  return chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || findBrowser() || undefined });
}
