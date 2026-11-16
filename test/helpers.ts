import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

/** Points the home store at a fresh temp folder and returns a cleanup function. */
export async function tempHome() {
  const dir = await mkdtemp(join(tmpdir(), 'arteffect-home-'));
  const previous = process.env.ARTEFFECT_HOME;
  const previousConfig = process.env.ARTEFFECT_CONFIG;
  process.env.ARTEFFECT_HOME = dir;
  // Keep the machine's own config file (e.g. its defaultStore) out of tests.
  process.env.ARTEFFECT_CONFIG = join(dir, 'test-config.json');
  return {
    dir,
    async cleanup() {
      if (previous === undefined) delete process.env.ARTEFFECT_HOME;
      else process.env.ARTEFFECT_HOME = previous;
      if (previousConfig === undefined) delete process.env.ARTEFFECT_CONFIG;
      else process.env.ARTEFFECT_CONFIG = previousConfig;
      await rm(dir, { recursive: true, force: true });
    },
  };
}

/** Creates an empty git repo, standing in for a user's project. */
export async function tempRepo() {
  const dir = await mkdtemp(join(tmpdir(), 'arteffect-repo-'));
  execFileSync('git', ['init', '--quiet', dir]);
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}
