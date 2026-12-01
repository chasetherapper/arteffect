// `npm run dev`: compiles, then recompiles on save and restarts `arteffect dev` when dist/
// changes, and opens the desktop app (desktop/, via `cargo run`) on that viewer. Open viewer
// tabs and the app reload themselves when the server restarts.
//   npm run dev -- --no-desktop     just the viewer, for a browser tab
//   npm run dev -- --port 4500      other args go to `arteffect dev`
//   npm run dev -- --terminal       the workbench: terminals beside exhibits (off without it)
// Linux: switches for comparing WebKitGTK rendering paths in the app (combine freely):
//   --no-dmabuf        WEBKIT_DISABLE_DMABUF_RENDERER=1  (older buffer-sharing path)
//   --no-compositing   WEBKIT_DISABLE_COMPOSITING_MODE=1 (no GPU compositing)
//   --x11              GDK_BACKEND=x11                   (XWayland instead of Wayland)
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
const node = process.execPath;

const args = process.argv.slice(2);
const desktop = !args.includes('--no-desktop');
const terminal = args.includes('--terminal');
const webkitFlags = {
  '--no-dmabuf': ['WEBKIT_DISABLE_DMABUF_RENDERER', '1'],
  '--no-compositing': ['WEBKIT_DISABLE_COMPOSITING_MODE', '1'],
  '--x11': ['GDK_BACKEND', 'x11'],
};
const appEnv = Object.fromEntries(args.filter((a) => a in webkitFlags).map((a) => webkitFlags[a]));
if (Object.keys(appEnv).length && process.platform !== 'linux') console.error('--no-dmabuf, --no-compositing and --x11 only affect WebKitGTK on Linux.');
if (terminal) appEnv.ARTEFFECT_TERMINAL = '1';
const devArgs = args.filter((a) => a !== '--no-desktop' && a !== '--terminal' && !(a in webkitFlags));

// tsc --watch compiles everything on its first pass, so wait for that pass (then vendor the
// viewer's libraries, which reads dist/) before starting the server; otherwise its first
// writes restart a server that just came up.
const watchers = [spawn(node, [tsc, '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput'], { stdio: ['inherit', 'pipe', 'inherit'] })];
let app;
watchers[0].stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  const found = String(chunk).match(/Found (\d+) errors?\. Watching/);
  if (!found || watchers[1]) return;
  if (found[1] !== '0') return console.error('Fix the errors above; the viewer starts once it compiles.');
  const vendor = spawnSync(node, ['scripts/vendor.mjs'], { stdio: 'inherit' });
  if (vendor.status !== 0) return stop(vendor.status ?? 1);
  startServer();
});

function startServer() {
  const server = spawn(node, ['--watch', 'dist/cli.js', 'dev', ...devArgs], { stdio: ['inherit', 'pipe', 'inherit'] });
  watchers.push(server);
  onExit(server);
  // The server prints its URL once it is listening. Open the app on that URL the first time;
  // on later restarts the app's page reloads itself.
  server.stdout.on('data', (chunk) => {
    process.stdout.write(chunk);
    const url = desktop && !app && String(chunk).match(/viewer running at (http:\/\/\S+)/)?.[1];
    if (!url) return;
    const set = Object.entries(appEnv).map(([k, v]) => `${k}=${v}`).join(' ');
    if (set) console.log(`Opening the desktop app with ${set}`);
    const failed = (e) => console.error(`Couldn't start the desktop app (${e.message}). Open ${url} in a browser, or install Rust: https://rustup.rs`);
    const run = () => {
      app = spawn('cargo', ['run'], { cwd: 'desktop', stdio: 'inherit', env: { ...process.env, ...appEnv, ARTEFFECT_URL: url } });
      app.on('error', failed);
    };
    if (!terminal) return run();
    // The workbench starts the session daemon from the binary next to the app's, so
    // build it first (cargo run only builds the desktop package).
    app = spawn('cargo', ['build', '-p', 'arteffect-session'], { stdio: 'inherit' });
    app.on('error', failed);
    app.on('exit', (code) => {
      if (code !== 0) return console.error('Building arteffect-session failed; the in-app terminal will not work.');
      run();
    });
  });
}

function stop(code) {
  for (const c of [...watchers, app]) c?.kill();
  if (code !== undefined) process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
// Closing the app leaves the viewer running; tsc or the server exiting stops everything.
function onExit(c) {
  c.on('exit', (code) => stop(code ?? 0));
}
onExit(watchers[0]);
