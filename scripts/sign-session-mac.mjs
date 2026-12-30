// Signs the debug session daemon (target/debug/arteffect-session) with an identifier that stays
// the same across rebuilds, on a Mac. macOS saves the Local Network permission as a rule with the
// binary's path and its signing identifier, and the linker's own signature puts cargo's build
// hash in that (arteffect_session-<hash>). Once the hash changes, the rule still counts as
// "allowed", so macOS never asks again, but it no longer matches: SSH hosts on the LAN fail with
// "No route to host" while `ssh` works. A rule already saved for this path has the same effect on
// any new name, so its identifier is reused; without one, it's IDENTIFIER.
//
// `npm run dev` runs this after each build. After a plain `cargo build -p arteffect-session`,
// which puts the linker's signature back, run it by hand: node scripts/sign-session-mac.mjs
// A daemon that is already running keeps its old identity until it is restarted.
// The first LAN connection after a rebuild can still fail: macOS caches the binary's UUID with
// the rule and only refreshes it when a connection is blocked. The next try gets through.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const IDENTIFIER = 'dev.arteffect.session.dev';
const RULES = '/Library/Preferences/com.apple.networkextension.plist';

// The identifier in the rule macOS saved for this path, if any. The file is a keyed archive that
// lists a rule's identifier right before its path; if it can't be read that way, there is none.
function savedIdentifier(bin) {
  try {
    const text = execFileSync('plutil', ['-p', RULES], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
    const values = text.split('\n').map((l) => l.match(/^\s*\d+ => "(.*)"$/)?.[1]);
    const id = values[values.indexOf(bin) - 1];
    return id && /^[\w.-]+$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

if (process.platform === 'darwin') {
  const meta = execFileSync('cargo', ['metadata', '--format-version', '1', '--no-deps'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const bin = join(JSON.parse(meta).target_directory, 'debug', 'arteffect-session');
  const id = savedIdentifier(bin) ?? IDENTIFIER;
  execFileSync('codesign', ['--force', '--sign', '-', '--identifier', id, bin], { stdio: 'inherit' });
  console.log(`Signed ${bin} as ${id}`);
}
