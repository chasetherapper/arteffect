// Smoke test for the npm package: packs it (or takes a .tgz), installs it globally into an
// empty temp folder with its own HOME, and checks that setup, create, the viewer (with every
// vendored asset) and doctor work with no repo checkout. Usage:
//   node scripts/smoke-pack.mjs [arteffect-x.y.z.tgz]
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '..');
const tmp = mkdtempSync(join(tmpdir(), 'arteffect-smoke-'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const step = (s) => console.log(`\n▸ ${s}`);
const fail = (s) => {
  console.error(`✗ ${s}`);
  process.exit(1);
};

let tgz = process.argv[2] && resolve(process.argv[2]);
if (!tgz) {
  step('npm pack');
  const out = JSON.parse(execFileSync(npm, ['pack', '--json', '--pack-destination', tmp], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
  // npm up to 11 prints an array of packages; npm 12 prints an object keyed by package name.
  const first = Array.isArray(out) ? out[0] : Object.values(out)[0];
  if (!first?.filename) fail(`npm pack --json gave no filename: ${JSON.stringify(out).slice(0, 200)}`);
  tgz = join(tmp, first.filename);
}
const size = statSync(tgz).size;
console.log(`tarball ${tgz} (${(size / 1e6).toFixed(1)} MB)`);

const home = join(tmp, 'home');
const prefix = join(tmp, 'prefix');
const work = join(tmp, 'work');
for (const d of [home, prefix, work, join(home, '.claude')]) mkdirSync(d, { recursive: true });
const bin = process.platform === 'win32' ? prefix : join(prefix, 'bin');
const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  PATH: `${bin}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH}`,
  // Keep using the real npm cache, so the install doesn't refetch everything.
  npm_config_cache: process.env.npm_config_cache ?? execFileSync(npm, ['config', 'get', 'cache'], { encoding: 'utf8' }).trim(),
  npm_config_update_notifier: 'false',
};
for (const k of ['ARTEFFECT_HOME', 'ARTEFFECT_CONFIG', 'XDG_CONFIG_HOME']) delete env[k];
const run = (cmd, args, opts = {}) => {
  console.log(`$ ${[cmd, ...args].join(' ')}`);
  try {
    const out = execFileSync(cmd, args, { cwd: work, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    process.stdout.write(out);
    return out;
  } catch (e) {
    process.stdout.write(e.stdout ?? '');
    process.stderr.write(e.stderr ?? '');
    fail(`${cmd} ${args.join(' ')} exited ${e.status}`);
  }
};

step('npm i -g the tarball into an empty prefix');
run(npm, ['i', '-g', '--prefix', prefix, '--no-audit', '--no-fund', tgz]);
const pkgDir = process.platform === 'win32' ? join(prefix, 'node_modules', 'arteffect') : join(prefix, 'lib', 'node_modules', 'arteffect');
for (const f of ['dist/cli.js', 'dist/vendor/three/build/three.module.js', 'dist/vendor/occt/occt-import-js.wasm', 'dist/vendor/mermaid/mermaid.min.js', 'dist/vendor/marked/marked.umd.js', 'dist/vendor/pdfjs/build/pdf.min.mjs', 'dist/workbench/terminal.html', 'dist/workbench/terminal/terminal.js', 'schema', 'docs/exhibits-folder.md', 'skills/arteffect/SKILL.md']) {
  if (!existsSync(join(pkgDir, f))) fail(`installed package is missing ${f}`);
}
const deps = readdirSync(join(pkgDir, 'node_modules')).concat(existsSync(join(prefix, 'lib', 'node_modules')) ? readdirSync(join(prefix, 'lib', 'node_modules')) : []);
for (const d of ['three', 'mermaid', 'occt-import-js', 'pdfjs-dist', 'typescript', 'vitest']) if (deps.includes(d)) fail(`${d} was installed; it should only be a devDependency`);

step('arteffect version / setup');
const arteffect = process.platform === 'win32' ? join(bin, 'arteffect.cmd') : join(bin, 'arteffect');
run(arteffect, ['version']);
const setup = run(arteffect, ['setup', '--yes', '--agent', 'claude-code']);
if (!/Claude Code/.test(setup)) fail('setup did not connect Claude Code');

step('arteffect create');
writeFileSync(join(work, 'index.html'), '<!doctype html><h1>smoke</h1>');
writeFileSync(join(work, 'diagram.mmd'), 'graph TD; A-->B');
run(arteffect, ['create', '--name', 'Smoke page', '--type', 'html', 'index.html']);
run(arteffect, ['create', '--name', 'Smoke diagram', '--type', 'mermaid', 'diagram.mmd']);
const ls = run(arteffect, ['ls']);
if (!/Smoke page/.test(ls) || !/Smoke diagram/.test(ls)) fail('ls does not list the new exhibits');

step('arteffect dev: the viewer and every vendored asset');
const viewer = spawn(arteffect, ['dev', '--port', '0'], { cwd: work, env, stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32' });
try {
  const urls = await new Promise((ok, no) => {
    let buf = '';
    const t = setTimeout(() => no(new Error(`viewer did not start: ${buf}`)), 30_000);
    viewer.stdout.on('data', (d) => {
      buf += d;
      const app = buf.match(/running at (\S+)/)?.[1];
      const content = buf.match(/sandboxed on (\S+?)\.? /)?.[1];
      if (app && content) {
        clearTimeout(t);
        ok({ app, content });
      }
    });
    viewer.on('exit', (c) => no(new Error(`viewer exited ${c}: ${buf}`)));
  });
  console.log(urls);
  const get = async (url, type) => {
    const r = await fetch(url);
    if (r.status !== 200) fail(`GET ${url} → ${r.status}`);
    if (type && !r.headers.get('content-type')?.includes(type)) fail(`GET ${url} → ${r.headers.get('content-type')}, wanted ${type}`);
    console.log(`200 ${url}`);
    return r;
  };
  await get(urls.app, 'text/html');
  const lib = await (await get(`${urls.app}/api/exhibits`, 'json')).json();
  if (!JSON.stringify(lib).includes('Smoke page')) fail('/api/exhibits does not include the new exhibit');
  for (const p of ['three/build/three.module.js', 'three/build/three.core.js', 'three/examples/jsm/controls/OrbitControls.js', 'occt/occt-import-js.js', 'mermaid/mermaid.min.js', 'marked/marked.umd.js']) {
    await get(`${urls.content}/__arteffect/vendor/${p}`, 'javascript');
  }
  await get(`${urls.content}/__arteffect/vendor/occt/occt-import-js.wasm`, 'application/wasm');
} finally {
  viewer.kill();
}

step('npx ./<tarball> doctor');
// A relative ./path, as a person would type it (npx runs an absolute .tgz path as a command),
// and without the global install on PATH, so this is the tarball's own copy running.
const doctor = run(npx, ['--yes', `./${basename(tgz)}`, 'doctor'], { cwd: dirname(tgz), env: { ...env, PATH: process.env.PATH } });
if (!/✓ Claude Code/.test(doctor)) fail('doctor did not check Claude Code');

rmSync(tmp, { recursive: true, force: true });
console.log(`\n✓ package smoke test passed (tarball ${(size / 1e6).toFixed(1)} MB)`);
