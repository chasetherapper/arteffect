import { cp, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn } from './git.js';
import { HISTORY_REF, REPO_FOLDER, REPO_README, Store } from './store.js';
import { STORE_DIR } from './workspace.js';

/**
 * Sharing a repo's exhibit history (refs/exhibits/history) with teammates. It stays local
 * until someone opts in, because it holds every agent save and comment, not just what was
 * committed.
 *
 * Sharing adds two refspecs to the remote:
 * - fetch `+refs/exhibits/*:refs/exhibits-remote/<remote>/*`, so a fetch never overwrites
 *   local history; arteffect folds the fetched history in the next time it opens the repo.
 * - push `refs/exhibits/history:refs/exhibits/history`, so `git push` sends it along. Git
 *   pushes only configured refspecs once a remote has any, so when the remote had none,
 *   `HEAD` is added first to keep `git push` pushing the current branch.
 */
const FETCH = (remote: string) => `+refs/exhibits/*:refs/exhibits-remote/${remote}/*`;
const PUSH = `${HISTORY_REF}:${HISTORY_REF}`;

async function configValues(repo: string, key: string): Promise<string[]> {
  return (await gitIn(repo, ['config', '--get-all', key]).catch(() => '')).split('\n').filter(Boolean);
}

export interface ShareStatus {
  remote: string;
  shared: boolean;
  /** Saves on the local history ref. */
  saves: number;
  /** Whether the remote's copy has been fetched, and how far apart the two are. */
  fetched: boolean;
  ahead?: number;
  behind?: number;
}

export async function shareStatus(repo: string, remote = 'origin'): Promise<ShareStatus> {
  const shared = (await configValues(repo, `remote.${remote}.fetch`)).includes(FETCH(remote));
  const count = async (range: string) => Number((await gitIn(repo, ['rev-list', '--count', range]).catch(() => '0')).trim()) || 0;
  const saves = await count(HISTORY_REF);
  const theirs = `refs/exhibits-remote/${remote}/history`;
  const fetched = !!(await gitIn(repo, ['rev-parse', '--verify', '--quiet', theirs]).catch(() => '')).trim();
  const out: ShareStatus = { remote, shared, saves, fetched };
  if (fetched && saves) {
    out.ahead = await count(`${theirs}..${HISTORY_REF}`);
    out.behind = await count(`${HISTORY_REF}..${theirs}`);
  }
  return out;
}

export async function share(repo: string, remote = 'origin'): Promise<{ changed: boolean; addedHead: boolean }> {
  const remotes = (await gitIn(repo, ['remote'])).split('\n').filter(Boolean);
  if (!remotes.includes(remote)) throw new Error(`No git remote named "${remote}" in ${repo}`);
  let changed = false;
  let addedHead = false;
  if (!(await configValues(repo, `remote.${remote}.fetch`)).includes(FETCH(remote))) {
    await gitIn(repo, ['config', '--add', `remote.${remote}.fetch`, FETCH(remote)]);
    changed = true;
  }
  const push = await configValues(repo, `remote.${remote}.push`);
  if (!push.includes(PUSH)) {
    if (!push.length) {
      await gitIn(repo, ['config', '--add', `remote.${remote}.push`, 'HEAD']);
      await gitIn(repo, ['config', `arteffect.${remote}.addedHeadPush`, 'true']);
      addedHead = true;
    }
    await gitIn(repo, ['config', '--add', `remote.${remote}.push`, PUSH]);
    changed = true;
  }
  return { changed, addedHead };
}

export async function unshare(repo: string, remote = 'origin'): Promise<{ changed: boolean }> {
  let changed = false;
  const drop = async (key: string, value: string) => {
    if (!(await configValues(repo, key)).includes(value)) return;
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await gitIn(repo, ['config', '--unset-all', key, `^${escaped}$`]);
    changed = true;
  };
  await drop(`remote.${remote}.fetch`, FETCH(remote));
  await drop(`remote.${remote}.push`, PUSH);
  if ((await configValues(repo, `arteffect.${remote}.addedHeadPush`)).includes('true')) {
    await drop(`remote.${remote}.push`, 'HEAD');
    await gitIn(repo, ['config', '--unset', `arteffect.${remote}.addedHeadPush`]).catch(() => '');
  }
  return { changed };
}

/**
 * Moves a repo's pre-standard store (.arteffect/) to the exhibits/ folder standard: the
 * exhibit files are copied to exhibits/<id>/, and their history and comments become
 * refs/exhibits/history (same commits, so every version id stays valid). .arteffect/ is
 * left in place for the person to delete once they've checked the result.
 */
export async function migrateRepo(repo: string): Promise<{ moved: string[]; skipped: string[] }> {
  const legacyRoot = join(repo, STORE_DIR);
  if (!Store.exists(legacyRoot)) throw new Error(`No ${STORE_DIR}/ store in ${repo}; nothing to migrate`);
  if ((await gitIn(repo, ['rev-parse', '--verify', '--quiet', HISTORY_REF]).catch(() => '')).trim()) {
    throw new Error(`${repo} already has exhibit history on ${HISTORY_REF}; migrate by moving exhibits one at a time (arteffect move)`);
  }
  // Record hand edits first, so the copied history matches the files.
  const legacy = await Store.open(legacyRoot, 'repo');
  const ids = await legacy.ids();
  for (const id of ids) await legacy.read(id);
  await gitIn(repo, ['fetch', '--quiet', '--no-tags', legacy.gitDir, `+refs/heads/main:${HISTORY_REF}`]);
  const moved: string[] = [];
  const skipped: string[] = [];
  const dest = join(repo, REPO_FOLDER);
  for (const id of ids) {
    const to = join(dest, id);
    if (existsSync(to)) {
      skipped.push(id);
      continue;
    }
    await cp(join(legacy.exhibitsDir, id), to, { recursive: true });
    moved.push(id);
  }
  // Writes the README, and checks the new store reads every exhibit.
  await mkdir(dest, { recursive: true });
  if (!existsSync(join(dest, 'README.md'))) await writeFile(join(dest, 'README.md'), REPO_README);
  const store = await Store.openRepo(repo);
  for (const id of moved) await store.read(id);
  return { moved, skipped };
}
