import { execFileSync } from 'node:child_process';
import { findBrowser } from '../src/export.js';

export default function setup() {
  // GitHub Actions builds the CLI in npm ci's prepare step on a clean checkout.
  // Local runs can have stale dist/ files even when the entry point hasn't changed.
  if (process.env.GITHUB_ACTIONS !== 'true') {
    execFileSync('npm', ['run', 'build'], { stdio: 'inherit' });
  } else if (!findBrowser()) {
    throw new Error('Browser tests require Chrome or Chromium on the CI runner. Set ARTEFFECT_BROWSER to its executable.');
  }
}
