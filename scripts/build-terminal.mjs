// Bundles the desktop app's terminal page (desktop/web/terminal.ts: xterm.js + addons +
// @tauri-apps/api) into desktop/dist/terminal/, which the app serves as terminal.html.
// The output is committed, like the rest of desktop/dist, so `cargo build` needs no npm.
//   node scripts/build-terminal.mjs
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
mkdirSync('desktop/dist/terminal', { recursive: true });
await build({
  entryPoints: ['desktop/web/terminal.ts'],
  outfile: 'desktop/dist/terminal/terminal.js',
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  legalComments: 'linked',
  logLevel: 'info',
});
cpSync(require.resolve('@xterm/xterm/css/xterm.css'), 'desktop/dist/terminal/xterm.css');
