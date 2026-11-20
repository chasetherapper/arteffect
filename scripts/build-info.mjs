// Stamps dist/build-info.json with the commit it was built from, so `arteffect doctor`
// can tell when the arteffect that agents' hooks call is behind its checkout or the app.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const git = (...args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
};
const commit = git('rev-parse', 'HEAD');
const info = { commit, committedAt: commit ? git('show', '-s', '--format=%cI', 'HEAD') : undefined, builtAt: new Date().toISOString() };
writeFileSync(new URL('../dist/build-info.json', import.meta.url), JSON.stringify(info, null, 2) + '\n');
