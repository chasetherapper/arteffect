// `npm run dev`: builds once, then recompiles on save and restarts `arteffect dev` when dist/
// changes. Open viewer tabs (and the desktop app, which attaches to this server) reload
// themselves when the server restarts. Extra args go to `arteffect dev`: npm run dev -- --port 4500
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
const node = process.execPath;

const build = spawnSync(node, [tsc, '-p', 'tsconfig.json'], { stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);
const vendor = spawnSync(node, ['scripts/vendor.mjs'], { stdio: 'inherit' });
if (vendor.status !== 0) process.exit(vendor.status ?? 1);

const children = [
  spawn(node, [tsc, '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput'], { stdio: 'inherit' }),
  spawn(node, ['--watch', 'dist/cli.js', 'dev', ...process.argv.slice(2)], { stdio: 'inherit' }),
];

const stop = () => {
  for (const c of children) c.kill();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const c of children) c.on('exit', (code) => {
  stop();
  process.exitCode = code ?? 0;
});
