import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { expandHome, readConfig } from './config.js';
import { findRepoRoot } from './git.js';
import type { Provenance } from './manifest.js';
import { NotFoundError, Store, type ExhibitSnapshot, type ExhibitSummary, type CreateInput, type StoreKind } from './store.js';

export const STORE_DIR = '.arteffect';

/** Where the home store lives: $ARTEFFECT_HOME, else `home` in the config file, else ~/.arteffect. */
export function homeStorePath(): string {
  if (process.env.ARTEFFECT_HOME) return resolve(process.env.ARTEFFECT_HOME);
  const configured = readConfig().home;
  return configured ? expandHome(configured) : defaultHomeStorePath();
}

export function defaultHomeStorePath(): string {
  return join(homedir(), STORE_DIR);
}

export interface ListFilter {
  query?: string;
  tag?: string;
  type?: string;
  store?: StoreKind;
}

/**
 * The home store plus, optionally, one repo's store, shown as one set of
 * exhibits. Ids are unique across both.
 */
export class Workspace {
  private constructor(
    readonly home: Store,
    readonly repo: Store | undefined,
    readonly repoPath: string | undefined,
  ) {}

  /**
   * Opens the home store, and the repo store for `repoPath` if given. With
   * `createRepoStore` false, a repo store is only used if it already exists.
   */
  static async open(opts: { repoPath?: string; createRepoStore?: boolean } = {}): Promise<Workspace> {
    const home = await Store.open(homeStorePath(), 'home');
    let repo: Store | undefined;
    let repoPath: string | undefined;
    if (opts.repoPath) {
      repoPath = (await findRepoRoot(resolve(opts.repoPath))) ?? resolve(opts.repoPath);
      const root = join(repoPath, STORE_DIR);
      if (opts.createRepoStore || Store.exists(root)) repo = await Store.open(root, 'repo');
    }
    return new Workspace(home, repo, repoPath);
  }

  stores(): Store[] {
    return this.repo ? [this.repo, this.home] : [this.home];
  }

  storeFor(id: string): Store {
    const store = this.stores().find((s) => s.has(id));
    if (!store) throw new NotFoundError(`No exhibit with id ${id}`);
    return store;
  }

  target(kind: StoreKind | undefined): Store {
    if (kind === 'repo') {
      if (!this.repo) {
        throw new Error(
          this.repoPath
            ? `No repo store in ${this.repoPath}. Run "arteffect init --repo" there first.`
            : 'No repo is configured. Start the server with --repo <path>, or pass a repo path.',
        );
      }
      return this.repo;
    }
    return this.home;
  }

  async list(filter: ListFilter = {}): Promise<ExhibitSummary[]> {
    const stores = filter.store ? [this.target(filter.store)] : this.stores();
    const all = (await Promise.all(stores.map((s) => s.list()))).flat();
    const q = filter.query?.toLowerCase();
    return all
      .filter((a) => !filter.tag || a.tags.includes(filter.tag))
      .filter((a) => !filter.type || a.type === filter.type)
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

  /**
   * Moves an exhibit between the home store and the repo store. The latest
   * version moves; earlier history stays in the store it came from.
   */
  async move(id: string, to: StoreKind, provenance?: Provenance): Promise<ExhibitSnapshot> {
    const from = this.storeFor(id);
    const dest = this.target(to);
    if (from === dest) throw new Error(`Exhibit ${id} is already in the ${to} store`);
    const snap = await from.read(id);
    const moved = await dest.importExhibit(snap, `Move ${snap.manifest.name} from the ${from.kind} store (was ${snap.version.slice(0, 12)})`, provenance);
    await dest.importComments(id, await from.comments(id));
    await from.remove(id, `Move ${snap.manifest.name} to the ${to} store`, provenance);
    return moved;
  }
}
