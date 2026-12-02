#!/usr/bin/env node
// Checks that a built desktop bundle carries the session daemon and exactly the static remote
// servers being released, byte for byte (by sha256 against the release's checksums file).
// Used by .github/workflows/release.yml and scripts/release-mac.sh before anything is attached.
//
//   node scripts/check-bundle.mjs <bundle> <servers dir>
//
// <bundle> is a macOS .app (Contents/MacOS/arteffect-session, Contents/Resources/servers/) or
// the root of an unpacked .deb/AppImage (usr/bin/arteffect-session, usr/lib/arteffect/servers/).
// <servers dir> holds arteffect-session-checksums.txt ("<sha256>  <name>" per line) and the
// files it names: every Linux server it lists must be in the bundle with that digest, and the
// bundle must hold nothing else there. Other names in the manifest (Mac servers of an older
// release) are not bundled (D68) and are ignored.
import { createHash } from 'node:crypto';
import { accessSync, constants, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

const CHECKSUMS = 'arteffect-session-checksums.txt';
const [bundle, serversDir] = process.argv.slice(2);
if (!bundle || !serversDir) {
  console.error('usage: check-bundle.mjs <bundle .app or unpacked .deb root> <servers dir>');
  process.exit(2);
}

const problems = [];
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

const mac = bundle.replace(/\/+$/, '').endsWith('.app');
const daemon = mac ? join(bundle, 'Contents/MacOS/arteffect-session') : join(bundle, 'usr/bin/arteffect-session');
const bundled = mac ? join(bundle, 'Contents/Resources/servers') : join(bundle, 'usr/lib/arteffect/servers');

if (!existsSync(daemon)) problems.push(`no session daemon at ${daemon}`);
else {
  try {
    accessSync(daemon, constants.X_OK);
  } catch {
    problems.push(`${daemon} is not executable`);
  }
}

const manifest = join(serversDir, CHECKSUMS);
const want = new Map();
if (!existsSync(manifest)) problems.push(`no ${CHECKSUMS} in ${serversDir}`);
else {
  for (const line of readFileSync(manifest, 'utf8').split('\n')) {
    const m = /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(line.trim());
    if (m && m[2].includes('-linux-')) want.set(m[2], m[1]);
  }
  if (!want.size) problems.push(`${manifest} lists no Linux servers`);
}
// The release's own files must match its manifest too, or the comparison below means nothing.
for (const [name, digest] of want) {
  const f = join(serversDir, name);
  if (!existsSync(f)) problems.push(`${name} is in ${CHECKSUMS} but not in ${serversDir}`);
  else if (sha(f) !== digest) problems.push(`${f} doesn't match ${CHECKSUMS}`);
}

if (!existsSync(bundled) || !statSync(bundled).isDirectory()) problems.push(`no servers folder at ${bundled}`);
else {
  const have = readdirSync(bundled);
  for (const [name, digest] of want) {
    const f = join(bundled, name);
    if (!have.includes(name)) problems.push(`bundle has no ${name}`);
    else if (sha(f) !== digest) problems.push(`bundled ${name} is not the released one (sha256 ${sha(f)}, release ${digest})`);
    else {
      try {
        accessSync(f, constants.X_OK);
      } catch {
        problems.push(`bundled ${name} is not executable`);
      }
    }
  }
  for (const name of have) if (!want.has(name)) problems.push(`bundle has an unexpected ${join(basename(bundled), name)}`);
}

if (problems.length) {
  for (const p of problems) console.error(`check-bundle: ${p}`);
  process.exit(1);
}
console.log(`check-bundle: ${bundle} has the daemon and ${[...want.keys()].join(', ')} as released`);
for (const [name, digest] of want) console.log(`  ${digest}  ${name}`);
