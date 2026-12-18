#!/usr/bin/env node
// Release notes from releases/<version>.json (src/releases.ts; how to write one: releases/WRITING.md).
// Needs a build (npm run build) for dist/releases.js.
//
//   npm run release-notes -- check [version] [--text-only]   the file(s) follow the format and the house rules
//                                                 (--text-only: not the pictures, which are taken after)
//   npm run release-notes -- changelog [--check]  write CHANGELOG.md from every release (--check: fail if stale)
//   npm run release-notes -- body <version>       the GitHub Release text, Markdown, to stdout
//   npm run release-notes -- preview <version> [--out file.html]
//                                                 the What's new window as one HTML file, to look at
//   npm run release-notes -- context <version> [--from vX.Y.Z]
//                                                 what changed since the last tag, for whoever writes the notes
//   npm run release-notes -- review <version> [--ref branch]   the release PR's pictures section (Markdown)
//   npm run release-notes -- bump <version>       set the version in the four places release.yml checks (+ the CLI's)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist', 'releases.js');
if (!existsSync(dist)) fail('Run `npm run build` first (this reads dist/releases.js).');
const R = await import(dist);

const [cmd, ...args] = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? (args.splice(i, 2)[1] ?? true) : undefined;
};

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function load(version) {
  const r = R.readRelease(version);
  if (!r) fail(`No releases/${version}.json. Copy releases/TEMPLATE.json to start one.`);
  return r;
}

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

if (cmd === 'check') {
  // --text-only: the words, and well-formed picture names; the pictures are taken afterwards.
  const textOnly = args.includes('--text-only');
  if (textOnly) args.splice(args.indexOf('--text-only'), 1);
  const versions = args[0] ? [args[0]] : R.listReleases();
  let bad = 0;
  for (const v of versions) {
    let r;
    try {
      r = JSON.parse(readFileSync(join(R.RELEASES_DIR, `${v}.json`), 'utf8'));
    } catch (e) {
      console.error(`releases/${v}.json: ${e.message}`);
      bad++;
      continue;
    }
    const problems = R.checkRelease(r, undefined, undefined, { pictures: !textOnly });
    if (problems.length) {
      bad++;
      console.error(`releases/${v}.json:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    } else console.log(`releases/${v}.json: ok (${r.changes.length ? `${r.changes.length} changes, opens What's new` : 'no major changes, What’s new stays closed'})`);
  }
  if (bad) process.exit(1);
} else if (cmd === 'changelog') {
  const md = R.changelogMarkdown();
  const file = join(root, 'CHANGELOG.md');
  if (flag('--check')) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== md) fail('CHANGELOG.md is out of date: npm run release-notes -- changelog');
    console.log('CHANGELOG.md is up to date');
  } else {
    writeFileSync(file, md);
    console.log('Wrote CHANGELOG.md');
  }
} else if (cmd === 'body') {
  const r = load(args[0] ?? fail('Usage: release-notes body <version>'));
  process.stdout.write(`${R.releaseMarkdown(r)}\n[Full changelog](${R.REPO_URL}/blob/main/CHANGELOG.md)\n`);
} else if (cmd === 'review') {
  // The release PR's "What's new pictures" section: each change's title, text and picture in
  // light and dark, so Chase reviews the pictures in the PR itself. --ref: the branch they're on.
  const ref = flag('--ref') ?? 'main';
  const r = load(args[0] ?? fail('Usage: release-notes review <version> [--ref branch]'));
  const url = (rel) => `${R.REPO_URL}/blob/${ref}/releases/${rel}?raw=true`;
  const out = ["## What's new pictures (for review)", '', 'Each change as the window shows it: its title, its text, and its picture in light and dark.', ''];
  r.changes.forEach((c, i) => {
    out.push(`### ${i + 1}. ${c.title}`, '', c.body, '');
    if (!existsSync(join(R.RELEASES_DIR, c.picture))) out.push(`_Picture not taken yet: \`${c.picture}\`._`, '');
    else if (/\.(png|jpe?g|webp)$/.test(c.picture)) out.push('| Light | Dark |', '| --- | --- |', `| <img src="${url(c.picture)}" width="430"> | <img src="${url(R.darkTwin(c.picture))}" width="430"> |`, '');
    else out.push(`[${c.picture}](${R.REPO_URL}/blob/${ref}/releases/${c.picture})`, '');
  });
  if (r.also?.length) out.push('### Also in this release', '', ...r.also.map((a) => `- **${a.title}.** ${a.body}`), '');
  process.stdout.write(out.join('\n') + '\n');
} else if (cmd === 'preview') {
  const out = flag('--out');
  const r = load(args[0] ?? fail('Usage: release-notes preview <version> [--out file.html]'));
  const file = typeof out === 'string' ? out : join(root, `whats-new-${r.version}.html`);
  writeFileSync(file, R.renderWindow(r));
  console.log(`Wrote ${file}. Open it in a browser, or see it in the viewer at /whats-new?v=${r.version}.`);
} else if (cmd === 'context') {
  const version = args[0] ?? fail('Usage: release-notes context <version> [--from vX.Y.Z]');
  const from = flag('--from') || git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*.[0-9]*.[0-9]*', 'HEAD');
  const log = git('log', '--first-parent', '--format=%x1e%h%x1f%s%x1f%b', `${from}..HEAD`);
  const entries = log
    .split('\x1e')
    .filter(Boolean)
    .map((e) => {
      const [hash, subject, body = ''] = e.split('\x1f');
      // A merge commit says the PR's title on its first body line.
      const merge = subject.match(/^Merge pull request (#\d+)/);
      const title = merge ? `${body.split('\n')[0].trim() || subject} (${merge[1]})` : subject;
      const detail = (merge ? body.split('\n').slice(1).join('\n') : body).replace(/^(Co-Authored-By|Claude-Session|Signed-off-by):.*$/gim, '').trim();
      return { hash, title, detail: detail.length > 1200 ? `${detail.slice(0, 1200)}…` : detail };
    });
  const stat = git('diff', '--shortstat', `${from}..HEAD`);
  const notes = R.listReleases().filter((v) => R.compareVersions(v, version) < 0)[0];
  console.log(`# What changed for ${version} (since ${from})\n\n${entries.length} changes on main. ${stat}.`);
  if (notes) console.log(`The last notes were releases/${notes}.json: don't repeat what they said.`);
  for (const e of entries) console.log(`\n## ${e.title}  [${e.hash}]\n${e.detail ? `\n${e.detail}\n` : ''}`);
} else if (cmd === 'bump') {
  const v = args[0];
  if (!/^\d+\.\d+\.\d+$/.test(v ?? '')) fail('Usage: release-notes bump X.Y.Z');
  const edit = (file, re, to) => {
    const path = join(root, file);
    const s = readFileSync(path, 'utf8');
    if (!re.test(s)) fail(`No version found in ${file}`);
    writeFileSync(path, s.replace(re, to));
  };
  edit('package.json', /("version":\s*")\d+\.\d+\.\d+(")/, `$1${v}$2`);
  edit('desktop/tauri.conf.json', /("version":\s*")\d+\.\d+\.\d+(")/, `$1${v}$2`);
  edit('desktop/Cargo.toml', /^(version\s*=\s*")\d+\.\d+\.\d+(")/m, `$1${v}$2`);
  edit('crates/session/Cargo.toml', /^(version\s*=\s*")\d+\.\d+\.\d+(")/m, `$1${v}$2`);
  edit('src/version.ts', /(SERVER_VERSION = ')\d+\.\d+\.\d+(')/, `$1${v}$2`);
  // The lockfiles name our own packages' versions too.
  edit('package-lock.json', /^(\{\s*"name":\s*"arteffect",\s*"version":\s*")\d+\.\d+\.\d+(")/, `$1${v}$2`);
  edit('package-lock.json', /("packages":\s*\{\s*"":\s*\{\s*"name":\s*"arteffect",\s*"version":\s*")\d+\.\d+\.\d+(")/, `$1${v}$2`);
  for (const name of ['arteffect-desktop', 'arteffect-session']) edit('Cargo.lock', new RegExp(`(name = "${name}"\\nversion = ")\\d+\\.\\d+\\.\\d+(")`), `$1${v}$2`);
  console.log(`Set ${v} in package.json, package-lock.json, desktop/tauri.conf.json, desktop/Cargo.toml, crates/session/Cargo.toml, Cargo.lock and src/version.ts`);
} else {
  fail(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 13).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
}
