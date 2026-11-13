import { mkdir, open, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git } from './git.js';
import {
  DEFAULT_ENTRY,
  ID_PATTERN,
  MANIFEST_FILE,
  SPEC_VERSION,
  checkFilePath,
  makeId,
  validateManifest,
  type ArtifactType,
  type Manifest,
  type Provenance,
} from './manifest.js';

export type StoreKind = 'home' | 'repo';

export interface ArtifactSummary {
  id: string;
  name: string;
  description?: string;
  type: ArtifactType;
  tags: string[];
  version: string;
  updatedAt: string;
  store: StoreKind;
}

export interface ArtifactSnapshot {
  manifest: Manifest;
  files: Record<string, string>;
  version: string;
  store: StoreKind;
}

export interface HistoryEntry {
  version: string;
  date: string;
  summary: string;
  agent?: string;
  model?: string;
  task?: string;
}

export interface CreateInput {
  name: string;
  type: ArtifactType;
  files: Record<string, string>;
  id?: string;
  entry?: string;
  description?: string;
  tags?: string[];
  data?: Record<string, string>;
  permissions?: { network: string[] };
  provenance?: Provenance;
  summary?: string;
}

export interface Edit {
  path: string;
  oldText: string;
  newText: string;
  replaceAll?: boolean;
}

export interface PatchInput {
  /** Version the edits were written against. If it is not the latest, the patch fails. */
  baseVersion?: string;
  edits?: Edit[];
  writes?: { path: string; content: string }[];
  deletes?: string[];
  manifest?: Partial<Pick<Manifest, 'name' | 'description' | 'entry' | 'data' | 'permissions' | 'tags'>>;
  provenance?: Provenance;
  summary?: string;
}

/** Raised when a patch was written against a version that is no longer the latest. */
export class VersionConflictError extends Error {
  constructor(
    readonly id: string,
    readonly baseVersion: string,
    readonly current: ArtifactSnapshot,
  ) {
    super(
      `Artifact ${id} changed since version ${baseVersion.slice(0, 12)}; the latest is ${current.version.slice(0, 12)}. Re-read it and apply your edits to the latest version.`,
    );
  }
}

export class NotFoundError extends Error {}

const FIELD = '\x1f';
const RECORD = '\x1e';

/**
 * A folder of artifacts with its own git history. The history lives in
 * `<root>/history`, separate from any project repository the folder sits in.
 */
export class Store {
  readonly gitDir: string;
  readonly artifactsDir: string;
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(
    readonly root: string,
    readonly kind: StoreKind,
  ) {
    this.gitDir = join(root, 'history');
    this.artifactsDir = join(root, 'artifacts');
  }

  /** Opens a store, creating it on first use. */
  static async open(root: string, kind: StoreKind): Promise<Store> {
    const store = new Store(root, kind);
    await mkdir(store.artifactsDir, { recursive: true });
    if (!existsSync(join(store.gitDir, 'HEAD'))) {
      await git(store.gitDir, root, ['init', '--quiet', '--initial-branch=main']);
      await writeFile(join(root, '.gitignore'), 'history/\n.lock\n');
      await store.git(['add', '.gitignore']);
      await store.git(['commit', '--quiet', '-m', 'Initialize arteffect store']);
    }
    return store;
  }

  /** Returns true if a store already exists at `root`. */
  static exists(root: string): boolean {
    return existsSync(join(root, 'history', 'HEAD'));
  }

  private git(args: string[]): Promise<string> {
    return git(this.gitDir, this.root, args);
  }

  private dir(id: string): string {
    return join(this.artifactsDir, id);
  }

  private rel(id: string): string {
    return `artifacts/${id}`;
  }

  has(id: string): boolean {
    return ID_PATTERN.test(id) && existsSync(join(this.dir(id), MANIFEST_FILE));
  }

  async ids(): Promise<string[]> {
    const entries = await readdir(this.artifactsDir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && this.has(e.name)).map((e) => e.name).sort();
  }

  // ---- reads -------------------------------------------------------------

  async list(): Promise<ArtifactSummary[]> {
    const out: ArtifactSummary[] = [];
    for (const id of await this.ids()) {
      const manifest = JSON.parse(await readFile(join(this.dir(id), MANIFEST_FILE), 'utf8')) as Manifest;
      const [version = '', updatedAt = ''] = (await this.git(['log', '-1', `--format=%H${FIELD}%aI`, '--', this.rel(id)]))
        .trim()
        .split(FIELD);
      out.push({
        id,
        name: manifest.name,
        description: manifest.description,
        type: manifest.type,
        tags: manifest.tags ?? [],
        version,
        updatedAt,
        store: this.kind,
      });
    }
    return out;
  }

  /** Reads an artifact at its latest version, or at `version` if given. */
  read(id: string, version?: string): Promise<ArtifactSnapshot> {
    return this.locked(() => this.readUnlocked(id, version));
  }

  private async readUnlocked(id: string, version?: string): Promise<ArtifactSnapshot> {
    this.mustHave(id);
    await this.commitExternalEdits(id);
    const latest = await this.latestVersion(id);
    const ref = version ? await this.resolveVersion(id, version) : latest;
    const prefix = `${this.rel(id)}/`;
    const paths = (await this.git(['ls-tree', '-r', '--name-only', ref, '--', prefix])).split('\n').filter(Boolean);
    if (paths.length === 0) throw new NotFoundError(`Artifact ${id} has no files at version ${version}`);
    const files: Record<string, string> = {};
    let manifest: Manifest | undefined;
    for (const p of paths) {
      const content = await this.git(['show', `${ref}:${p}`]);
      const name = p.slice(prefix.length);
      if (name === MANIFEST_FILE) manifest = JSON.parse(content);
      else files[name] = content;
    }
    if (!manifest) throw new Error(`Artifact ${id} has no ${MANIFEST_FILE} at ${ref}`);
    return { manifest, files, version: ref, store: this.kind };
  }

  async history(id: string, limit = 50): Promise<HistoryEntry[]> {
    this.mustHave(id);
    const trailer = (key: string) => `%(trailers:key=Arteffect-${key},valueonly,separator=%x20)`;
    const format = ['%H', '%aI', '%s', trailer('Agent'), trailer('Model'), trailer('Task')].join(FIELD) + RECORD;
    const raw = await this.git(['log', `-n${limit}`, `--format=${format}`, '--', this.rel(id)]);
    return raw
      .split(RECORD)
      .map((r) => r.trim())
      .filter(Boolean)
      .map((r) => {
        const [version, date, summary, agent, model, task] = r.split(FIELD).map((s) => s.trim());
        return { version, date, summary, agent: agent || undefined, model: model || undefined, task: task || undefined };
      });
  }

  /** Unified diff of an artifact between two versions (`to` defaults to the latest). */
  async diff(id: string, from: string, to?: string): Promise<string> {
    this.mustHave(id);
    const a = await this.resolveVersion(id, from);
    const b = to ? await this.resolveVersion(id, to) : await this.latestVersion(id);
    return this.git(['diff', '--no-color', a, b, '--', this.rel(id)]);
  }

  // ---- writes ------------------------------------------------------------

  create(input: CreateInput): Promise<ArtifactSnapshot> {
    return this.locked(async () => {
      const id = input.id ?? makeId(input.name);
      if (!ID_PATTERN.test(id)) throw new Error(`Invalid id "${id}"`);
      if (this.has(id)) throw new Error(`Artifact ${id} already exists`);
      const files = normalizeFiles(input.files);
      const manifest = validateManifest(
        {
          specVersion: SPEC_VERSION,
          id,
          name: input.name,
          description: input.description,
          type: input.type,
          entry: input.entry ?? DEFAULT_ENTRY[input.type],
          data: input.data,
          permissions: input.permissions,
          tags: input.tags,
          provenance: input.provenance ? { createdBy: input.provenance, updatedBy: input.provenance } : undefined,
        },
        files,
      );
      await this.writeArtifact(id, manifest, files);
      await this.commit(id, input.summary ?? `Create ${manifest.name}`, input.provenance);
      return this.readUnlocked(id);
    });
  }

  patch(id: string, input: PatchInput): Promise<ArtifactSnapshot> {
    return this.locked(async () => {
      const current = await this.readUnlocked(id);
      if (input.baseVersion) {
        const base = await this.resolveVersion(id, input.baseVersion);
        if (base !== current.version) throw new VersionConflictError(id, base, current);
      }
      const files = { ...current.files };
      for (const path of input.deletes ?? []) {
        const p = checkFilePath(path);
        if (!(p in files)) throw new Error(`Cannot delete ${p}: no such file`);
        delete files[p];
      }
      for (const w of input.writes ?? []) files[checkFilePath(w.path)] = w.content;
      for (const e of input.edits ?? []) {
        const p = checkFilePath(e.path);
        if (!(p in files)) throw new Error(`Cannot edit ${p}: no such file`);
        files[p] = applyEdit(files[p], e);
      }
      const manifest = validateManifest(
        {
          ...current.manifest,
          ...stripUndefined(input.manifest ?? {}),
          provenance: input.provenance
            ? { ...current.manifest.provenance, updatedBy: input.provenance }
            : current.manifest.provenance,
        },
        files,
      );
      await this.writeArtifact(id, manifest, files);
      const committed = await this.commit(id, input.summary ?? `Update ${manifest.name}`, input.provenance);
      if (!committed) return current;
      return this.readUnlocked(id);
    });
  }

  /** Restores an earlier version as a new version. History is kept. */
  revert(id: string, version: string, provenance?: Provenance): Promise<ArtifactSnapshot> {
    return this.locked(async () => {
      const old = await this.readUnlocked(id, version);
      await this.writeArtifact(id, old.manifest, old.files);
      await this.commit(id, `Revert to ${old.version.slice(0, 12)}`, provenance);
      return this.readUnlocked(id);
    });
  }

  /** Adds an artifact that already has an id and manifest, e.g. one moved from another store. */
  importArtifact(snapshot: { manifest: Manifest; files: Record<string, string> }, summary: string, provenance?: Provenance): Promise<ArtifactSnapshot> {
    return this.locked(async () => {
      const { manifest, files } = snapshot;
      if (this.has(manifest.id)) throw new Error(`Artifact ${manifest.id} already exists in the ${this.kind} store`);
      await this.writeArtifact(manifest.id, validateManifest(manifest, files), files);
      await this.commit(manifest.id, summary, provenance);
      return this.readUnlocked(manifest.id);
    });
  }

  /** Removes an artifact's files. Its history stays in this store. */
  remove(id: string, summary: string, provenance?: Provenance): Promise<void> {
    return this.locked(async () => {
      this.mustHave(id);
      await rm(this.dir(id), { recursive: true, force: true });
      await this.commit(id, summary, provenance);
    });
  }

  // ---- internals ---------------------------------------------------------

  private mustHave(id: string) {
    if (!this.has(id)) throw new NotFoundError(`No artifact with id ${id} in the ${this.kind} store`);
  }

  private async latestVersion(id: string): Promise<string> {
    const v = (await this.git(['log', '-1', '--format=%H', '--', this.rel(id)])).trim();
    if (!v) throw new NotFoundError(`Artifact ${id} has no history`);
    return v;
  }

  /** Resolves a full or abbreviated version to a full commit id that touched this artifact. */
  private async resolveVersion(id: string, version: string): Promise<string> {
    if (!/^[0-9a-f]{4,64}$/i.test(version)) throw new Error(`Invalid version "${version}"`);
    let full: string;
    try {
      full = (await this.git(['rev-parse', '--verify', '--quiet', `${version}^{commit}`])).trim();
    } catch {
      throw new NotFoundError(`Unknown version ${version}`);
    }
    const touched = (await this.git(['log', '--format=%H', '--', this.rel(id)])).split('\n');
    if (!touched.includes(full)) throw new NotFoundError(`Version ${version} is not a version of ${id}`);
    return full;
  }

  /** Commits edits someone made to the files by hand, so versions stay honest. */
  private async commitExternalEdits(id: string) {
    const status = (await this.git(['status', '--porcelain', '--', this.rel(id)])).trim();
    if (status) await this.commit(id, 'Edit outside arteffect', { agent: 'external' });
  }

  private async writeArtifact(id: string, manifest: Manifest, files: Record<string, string>) {
    const dir = this.dir(id);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    for (const [p, content] of Object.entries(files)) {
      const target = join(dir, p);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    await writeFile(join(dir, MANIFEST_FILE), JSON.stringify(manifest, null, 2) + '\n');
  }

  /** Commits the artifact's folder. Returns false if nothing changed. */
  private async commit(id: string, summary: string, provenance?: Provenance): Promise<boolean> {
    await this.git(['add', '-A', '--', this.rel(id)]);
    const staged = (await this.git(['diff', '--cached', '--name-only', '--', this.rel(id)])).trim();
    if (!staged) return false;
    const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
    const trailers = [`Arteffect-Artifact: ${id}`];
    if (provenance?.agent) trailers.push(`Arteffect-Agent: ${oneLine(provenance.agent)}`);
    if (provenance?.model) trailers.push(`Arteffect-Model: ${oneLine(provenance.model)}`);
    if (provenance?.task) trailers.push(`Arteffect-Task: ${oneLine(provenance.task).slice(0, 500)}`);
    await this.git(['commit', '--quiet', '-m', `${oneLine(summary).slice(0, 200)}\n\n${trailers.join('\n')}`, '--', this.rel(id)]);
    return true;
  }

  /** Serializes writes within this process and across processes sharing the store. */
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const release = await acquireFileLock(join(this.root, '.lock'));
      try {
        return await fn();
      } finally {
        await release();
      }
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
}

function normalizeFiles(files: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [p, content] of Object.entries(files)) out[checkFilePath(p)] = content;
  return out;
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Applies one exact find-and-replace edit. The text must match exactly once unless replaceAll is set. */
export function applyEdit(content: string, edit: Edit): string {
  if (edit.oldText === '') throw new Error(`Edit to ${edit.path}: oldText must not be empty`);
  const count = content.split(edit.oldText).length - 1;
  if (count === 0) throw new Error(`Edit to ${edit.path}: oldText was not found`);
  if (count > 1 && !edit.replaceAll) {
    throw new Error(`Edit to ${edit.path}: oldText matches ${count} times; include more context or set replaceAll`);
  }
  return edit.replaceAll ? content.split(edit.oldText).join(edit.newText) : content.replace(edit.oldText, () => edit.newText);
}

const LOCK_STALE_MS = 30_000;
const LOCK_TIMEOUT_MS = 10_000;

async function acquireFileLock(path: string): Promise<() => Promise<void>> {
  const started = Date.now();
  for (;;) {
    try {
      const handle = await open(path, 'wx');
      await handle.writeFile(String(process.pid));
      await handle.close();
      return () => unlink(path).catch(() => undefined);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      const info = await stat(path).catch(() => undefined);
      if (info && Date.now() - info.mtimeMs > LOCK_STALE_MS) {
        await unlink(path).catch(() => undefined);
        continue;
      }
      if (Date.now() - started > LOCK_TIMEOUT_MS) throw new Error(`Timed out waiting for the store lock at ${path}`);
      await new Promise((r) => setTimeout(r, 25 + Math.random() * 50));
    }
  }
}
