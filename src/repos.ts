import { readdirSync, existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { expandHome, readConfig } from './config.js';
import { notedRepos } from './delivery.js';
import { readProjects } from './projects.js';
import { MANIFEST_FILE } from './manifest.js';
import { REPO_FOLDER } from './store.js';
import { homeStorePath } from './workspace.js';

/** Folders never worth walking into when looking for repos. */
const SKIP = new Set(['node_modules', 'Library', 'vendor', 'target', 'dist', 'build', 'Pods', 'venv']);

/**
 * A path with symlinks resolved and spelled the way it is on disk, so one repo reached two
 * ways (a symlink, or ~/Projects for ~/projects on a case-insensitive disk) is listed once
 * and matches the paths the app's shells report. The native realpath gives the on-disk
 * case; Node's JS one keeps whatever case it was given.
 */
export function canonical(p: string): string {
  try {
    return realpathSync.native(p);
  } catch {
    return p;
  }
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Whether a repo holds exhibits: an exhibits/ folder with at least one exhibit.json one
 * level down (a folder merely named "exhibits" isn't enough), or a pre-standard
 * .arteffect/ store.
 */
export function repoHasExhibits(repo: string): boolean {
  // An old .arteffect/ store, unless it is the home store (a repo at ~ holds ~/.arteffect).
  const legacy = join(repo, '.arteffect');
  if (existsSync(join(legacy, 'history', 'HEAD')) && canonical(legacy) !== canonical(homeStorePath())) return true;
  const dir = join(repo, REPO_FOLDER);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return false;
  }
  return names.some((n) => !n.startsWith('.') && existsSync(join(dir, n, MANIFEST_FILE)));
}

/**
 * Git repos with exhibits under `roots`, walking `depth` folders down and skipping hidden
 * folders and dependency folders. Stops at the first repo on each path (repos inside
 * repos are rare and expensive to look for). `budget` caps the folders read.
 */
/**
 * A linked worktree (`git worktree add`): its `.git` is a file pointing into the main
 * checkout's `.git/worktrees/`. It holds the same committed exhibits as that checkout, so
 * the scan leaves it out rather than list the repo twice. Submodules (`.git/modules/`) stay.
 */
export function isLinkedWorktree(dir: string): boolean {
  try {
    const git = readFileSync(join(dir, '.git'), 'utf8');
    return /^gitdir:.*[\\/]worktrees[\\/][^\\/]+\s*$/m.test(git);
  } catch {
    return false; // a .git folder (or unreadable): a normal checkout
  }
}

export function findExhibitRepos(roots: string[], depth = 4, budget = 20_000): string[] {
  const found: string[] = [];
  let left = budget;
  const walk = (dir: string, d: number) => {
    if (left-- <= 0) return;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    if (entries.includes('.git')) {
      if (!isLinkedWorktree(dir) && repoHasExhibits(dir)) found.push(dir);
      return;
    }
    if (d >= depth) return;
    for (const e of entries.sort()) {
      if (e.startsWith('.') || SKIP.has(e)) continue;
      const p = join(dir, e);
      if (isDir(p)) walk(p, d + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  return found;
}

export interface LibraryRepo {
  path: string;
  name: string;
}

/**
 * Every repo the library shows: repos with exhibits under the configured scan roots, plus
 * repos an agent made or edited an exhibit from (exhibit-repos.json), wherever they are.
 * The list is cached in `<home>/repos.json` for other tools.
 */
export async function libraryRepos(home: string): Promise<LibraryRepo[]> {
  const roots = (readConfig().scanRoots ?? []).map(expandHome).filter(isDir);
  const scanned = findExhibitRepos(roots);
  // A repo an agent made an exhibit from is shown even if all its exhibits are in the home
  // store, so they can be found there (and moved into it).
  const noted = (await notedRepos()).filter((r) => existsSync(join(r, '.git')));
  // Settings › Projects: repos added by hand are in even with no exhibits; removed ones are out.
  const projects = readProjects();
  const added = Object.entries(projects).filter(([p, v]) => v.added && existsSync(join(p, '.git'))).map(([p]) => p);
  const all = [...new Set([...scanned, ...noted, ...added].map(canonical))].filter((p) => !projects[p]?.removed);
  const repos = all.map((path) => ({ path, name: basename(path) }));
  try {
    await mkdir(home, { recursive: true });
    const file = join(home, 'repos.json');
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ scannedAt: new Date().toISOString(), roots, repos: all }, null, 2) + '\n');
    await rename(tmp, file);
  } catch {
    // The cache is a convenience.
  }
  return repos;
}
