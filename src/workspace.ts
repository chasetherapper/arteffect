import { homedir } from 'node:os';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expandHome, readConfig } from './config.js';
import { findRepoRoot, gitIn } from './git.js';
import type { Provenance } from './manifest.js';
import { projectSettings } from './projects.js';
import { canonical } from './repos.js';
import { notePaneTouch, setAgentSaveListener } from './pane-env.js';
import { HISTORY_REF, NotFoundError, REPO_FOLDER, Store, type ExhibitSnapshot, type ExhibitSummary, type CreateInput, type StoreKind } from './store.js';

export const STORE_DIR = '.arteffect';

/** Where the home store lives: $ARTEFFECT_HOME, else `home` in the config file, else ~/.arteffect. */
// An agent's save from one of the app's shells marks the exhibit as that shell's work (D46).
setAgentSaveListener((id) => notePaneTouch(homeStorePath(), [id]));

export function homeStorePath(): string {
  if (process.env.ARTEFFECT_HOME) return resolve(process.env.ARTEFFECT_HOME);
  const configured = readConfig().home;
  return configured ? expandHome(configured) : defaultHomeStorePath();
}

export function defaultHomeStorePath(): string {
  return join(homedir(), STORE_DIR);
}

/** A repo made before the exhibits/ folder standard: exhibits in .arteffect/ with their own history. */
export function hasLegacyStore(repoRoot: string): boolean {
  const dir = join(repoRoot, STORE_DIR);
  // A repo at the home folder (a dotfiles repo, or `git init` in ~) holds ~/.arteffect, which is
  // the home store, not an old repo store: opening it as one too listed every exhibit twice.
  return Store.exists(dir) && canonical(dir) !== canonical(homeStorePath());
}

/**
 * Opens a git repo's store: its exhibits/ folder, or, for a repo that still has only a
 * pre-standard .arteffect/ store, that store (until `arteffect migrate`).
 */
export async function openRepoStore(repoRoot: string): Promise<Store> {
  if (hasLegacyStore(repoRoot) && !(await hasRepoHistory(repoRoot)) && !existsSync(join(repoRoot, REPO_FOLDER, 'README.md'))) {
    return Store.open(join(repoRoot, STORE_DIR), 'repo');
  }
  const store = await Store.openRepo(repoRoot);
  store.commentsOnBranch = commentsGoOnBranch(process.env, repoRoot);
  // Bring in history teammates shared (arteffect history share), if any was fetched.
  await store.syncShared().catch(() => undefined);
  // And comments that came with the branch (exhibits/.comments/, e.g. from a cloud agent).
  await store.importBranchComments().catch(() => undefined);
  return store;
}

/**
 * Whether comments in a repo also go to exhibits/.comments/ so they travel with the branch.
 * On where the history ref (refs/exhibits/history) can't be pushed: cloud agent sessions,
 * GitHub Actions and Codespaces. `ARTEFFECT_COMMENTS_ON_BRANCH=1|0`, the repo's own setting
 * (Settings › Projects) or the config's `commentsOnBranch` overrides it, in that order.
 */
export function commentsGoOnBranch(env: NodeJS.ProcessEnv = process.env, repoRoot?: string): boolean {
  const v = env.ARTEFFECT_COMMENTS_ON_BRANCH?.trim().toLowerCase();
  if (v) return !['0', 'false', 'no', 'off'].includes(v);
  const own = repoRoot ? projectSettings(repoRoot).commentsOnBranch : undefined;
  if (typeof own === 'boolean') return own;
  const c = readConfig().commentsOnBranch;
  if (typeof c === 'boolean') return c;
  return env.CLAUDE_CODE_REMOTE === 'true' || env.GITHUB_ACTIONS === 'true' || env.CODESPACES === 'true';
}

async function hasRepoHistory(repoRoot: string): Promise<boolean> {
  try {
    await gitIn(repoRoot, ['rev-parse', '--verify', '--quiet', `${HISTORY_REF}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** Where new exhibits go when the caller doesn't say: the current repo (the default) or home. */
export function defaultStore(): StoreKind {
  return readConfig().defaultStore === 'home' ? 'home' : 'repo';
}

export interface ListFilter {
  query?: string;
  tag?: string;
  type?: string;
  kind?: string;
  store?: StoreKind;
}

/**
 * The home store plus, when working in a git repo, that repo's exhibits/ folder, shown as
 * one set of exhibits. The viewer's library adds every other repo it found. Ids are unique
 * across all of them.
 */
export class Workspace {
  private others: Store[] = [];

  private constructor(
    readonly home: Store,
    readonly repo: Store | undefined,
    readonly repoPath: string | undefined,
  ) {}

  /**
   * Opens the home store, and the store of the git repo containing `repoPath` if given.
   * A repo's store costs nothing until the first exhibit is saved there. A folder that
   * isn't in a git repo has no repo store (its exhibits go home).
   */
  static async open(opts: { repoPath?: string; createRepoStore?: boolean } = {}): Promise<Workspace> {
    const home = await Store.open(homeStorePath(), 'home');
    let repo: Store | undefined;
    let repoPath: string | undefined;
    if (opts.repoPath) {
      const top = await findRepoRoot(resolve(opts.repoPath));
      repoPath = top ?? resolve(opts.repoPath);
      if (top) repo = await openRepoStore(top);
    }
    return new Workspace(home, repo, repoPath);
  }

  /** Adds other repos' stores (the viewer's library). Already open repos are skipped. */
  async addRepos(roots: string[]): Promise<Store[]> {
    const added: Store[] = [];
    const open = new Set(this.stores().map((s) => s.repoRoot && canonical(s.repoRoot)).filter(Boolean));
    for (const root of roots.map(canonical)) {
      if (open.has(root)) continue;
      try {
        const store = await openRepoStore(root);
        this.others.push(store);
        added.push(store);
        open.add(root);
      } catch {
        // Not a git repo any more, or unreadable: leave it out.
      }
    }
    return added;
  }

  /**
   * Stops showing library repos that aren't in `keep` (deleted, or no longer under a scan
   * root). The repo the workspace was opened in always stays.
   */
  dropRepos(keep: string[]): Store[] {
    const want = new Set(keep.map(canonical));
    const dropped = this.others.filter((s) => !s.repoRoot || !want.has(canonical(s.repoRoot)));
    if (dropped.length) this.others = this.others.filter((s) => !dropped.includes(s));
    return dropped;
  }

  /** Every repo whose exhibits are shown, current repo first. */
  repoStores(): Store[] {
    return this.repo ? [this.repo, ...this.others] : this.others;
  }

  stores(): Store[] {
    return [...this.repoStores(), this.home];
  }

  storeFor(id: string): Store {
    const store = this.stores().find((s) => s.has(id));
    if (!store) throw new NotFoundError(`No exhibit with id ${id}`, 'exhibit', id);
    return store;
  }

  target(kind: StoreKind | undefined): Store {
    const want = kind ?? defaultStore();
    if (want === 'repo') {
      if (this.repo) return this.repo;
      if (kind === 'repo') {
        throw new Error(
          this.repoPath
            ? `${this.repoPath} is not in a git repository, so it has no exhibits/ folder. Use the home store, or run git init there first.`
            : 'No repo is configured. Start the server with --repo <path>, or pass a repo path.',
        );
      }
    }
    return this.home;
  }

  async list(filter: ListFilter = {}): Promise<ExhibitSummary[]> {
    const stores = filter.store ? (filter.store === 'repo' ? this.repoStores() : [this.home]) : this.stores();
    // Ids are unique across stores, but one folder reached two ways must still list once.
    const seen = new Set<string>();
    const all = (await Promise.all(stores.map((s) => s.list().catch(() => [] as ExhibitSummary[]))))
      .flat()
      .filter((a) => !seen.has(a.id) && !!seen.add(a.id));
    const q = filter.query?.toLowerCase();
    return all
      .filter((a) => !filter.tag || a.tags.includes(filter.tag))
      .filter((a) => !filter.type || a.type === filter.type)
      .filter((a) => !filter.kind || a.kind === filter.kind)
      .filter((a) => !q || [a.id, a.name, a.description ?? '', ...a.tags].some((s) => s.toLowerCase().includes(q)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async create(input: CreateInput & { store?: StoreKind }): Promise<ExhibitSnapshot> {
    if (input.id && this.stores().some((s) => s.has(input.id!))) throw new Error(`Exhibit ${input.id} already exists`);
    return this.target(input.store).create(input);
  }

  read(id: string, version?: string) {
    return this.storeFor(id).read(id, version);
  }

  /** read() for one exact version, from memory when it was read before (see Store.readVersion). */
  readVersion(id: string, version: string) {
    return this.storeFor(id).readVersion(id, version);
  }

  /**
   * Moves an exhibit between the home store and the repo store (the current repo's, or
   * the library repo at `repoRoot`). The latest version moves; earlier history stays in
   * the store it came from.
   */
  async move(id: string, to: StoreKind, provenance?: Provenance, repoRoot?: string): Promise<ExhibitSnapshot> {
    const from = this.storeFor(id);
    const dest = to === 'repo' && repoRoot ? this.repoStores().find((s) => s.repoRoot && canonical(s.repoRoot) === canonical(repoRoot)) : this.target(to);
    if (!dest) throw new NotFoundError(`No repo at ${repoRoot}`, 'repo');
    if (from === dest) throw new Error(`Exhibit ${id} is already in the ${to} store`);
    const snap = await from.read(id);
    const moved = await dest.importExhibit(snap, `Move ${snap.manifest.name} from the ${from.kind} store (was ${snap.version.slice(0, 12)})`, provenance);
    await dest.importComments(id, await from.comments(id));
    await from.remove(id, `Move ${snap.manifest.name} to the ${to} store`, provenance);
    return moved;
  }

  /** Deletes an exhibit: its files go, and its history and comments stay in its store. */
  async remove(id: string, provenance?: Provenance): Promise<void> {
    const from = this.storeFor(id);
    const snap = await from.read(id);
    await from.remove(id, `Delete ${snap.manifest.name}`, provenance);
  }
}
