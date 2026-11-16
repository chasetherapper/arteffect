import { mkdir, open, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git, gitBytes } from './git.js';
import {
  DEFAULT_ENTRY,
  ID_PATTERN,
  MANIFEST_FILE,
  SPEC_VERSION,
  checkFilePath,
  makeId,
  validateManifest,
  type ExhibitType,
  type Manifest,
  type Provenance,
  decodeFile,
  isBinary,
  type FileContent,
} from './manifest.js';
export { decodeFile, isBinary, textOf, type FileContent } from './manifest.js';

export type StoreKind = 'home' | 'repo';

export interface ExhibitSummary {
  id: string;
  name: string;
  description?: string;
  type: ExhibitType;
  tags: string[];
  version: string;
  updatedAt: string;
  store: StoreKind;
}

export interface ExhibitSnapshot {
  manifest: Manifest;
  files: Record<string, FileContent>;
  version: string;
  store: StoreKind;
}

export type CommentStatus = 'open' | 'addressed' | 'resolved';

export interface CommentMessage {
  id: string;
  author: { kind: 'person' | 'agent'; name: string };
  body: string;
  at: string;
}

/** The page element a comment points at, as the viewer saw it. */
export interface ElementAnchor {
  /** CSS selector for the element within its file. */
  selector: string;
  /** Short name, e.g. "button.primary". */
  tag: string;
  /** Its visible text, trimmed. */
  text?: string;
  /** Its HTML, trimmed. */
  html?: string;
  /** The exhibit file it is in. */
  file?: string;
}

export type Vec3 = [number, number, number];

/** Where a comment on a 3D model points, in the model file's own coordinates (mm for STEP and IGES). */
export interface ModelAnchor {
  /** The part (mesh) name, or "part N" when the file doesn't name it. */
  part: string;
  /** The CAD face number within the part (STEP, IGES and BREP only), counted from 1. */
  face?: number;
  /** The point clicked on the surface. */
  point: Vec3;
  /** The surface direction there. */
  normal?: Vec3;
  /** When the comment is on an edge: its two end points. */
  edge?: [Vec3, Vec3];
  /** The model file. */
  file?: string;
}

export interface CommentThread {
  id: string;
  status: CommentStatus;
  /** Exhibit version the thread was started on. */
  version: string;
  /** Where it is pinned: a canvas page and artboard, a point as fractions of the artboard (or page) size, and the element there. */
  anchor?: { page?: string; artboard?: string; x?: number; y?: number; element?: ElementAnchor; model?: ModelAnchor };
  messages: CommentMessage[];
  /** Version that addressed it, when an agent marks it addressed. */
  addressedIn?: string;
  createdAt: string;
  updatedAt: string;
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
  type: ExhibitType;
  files: Record<string, FileContent>;
  id?: string;
  entry?: string;
  /** For a model built from code: the script the entry is generated from. */
  source?: string;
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
  writes?: { path: string; content: FileContent }[];
  deletes?: string[];
  manifest?: Partial<Pick<Manifest, 'name' | 'description' | 'entry' | 'source' | 'data' | 'permissions' | 'tags'>>;
  provenance?: Provenance;
  summary?: string;
}

/** Raised when a patch was written against a version that is no longer the latest. */
export class VersionConflictError extends Error {
  constructor(
    readonly id: string,
    readonly baseVersion: string,
    readonly current: ExhibitSnapshot,
  ) {
    super(
      `Exhibit ${id} changed since version ${baseVersion.slice(0, 12)}; the latest is ${current.version.slice(0, 12)}. Re-read it and apply your edits to the latest version.`,
    );
  }
}

export class NotFoundError extends Error {}

const FIELD = '\x1f';
const RECORD = '\x1e';

/**
 * A folder of exhibits with its own git history. The history lives in
 * `<root>/history`, separate from any project repository the folder sits in.
 */
export class Store {
  readonly gitDir: string;
  readonly exhibitsDir: string;
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(
    readonly root: string,
    readonly kind: StoreKind,
  ) {
    this.gitDir = join(root, 'history');
    this.exhibitsDir = join(root, 'exhibits');
  }

  /** Opens a store, creating it on first use. */
  static async open(root: string, kind: StoreKind): Promise<Store> {
    const store = new Store(root, kind);
    await mkdir(store.exhibitsDir, { recursive: true });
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
    return join(this.exhibitsDir, id);
  }

  private rel(id: string): string {
    return `exhibits/${id}`;
  }

  has(id: string): boolean {
    return ID_PATTERN.test(id) && existsSync(join(this.dir(id), MANIFEST_FILE));
  }

  async ids(): Promise<string[]> {
    const entries = await readdir(this.exhibitsDir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && this.has(e.name)).map((e) => e.name).sort();
  }

  // ---- reads -------------------------------------------------------------

  async list(): Promise<ExhibitSummary[]> {
    const out: ExhibitSummary[] = [];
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

  /** Reads an exhibit at its latest version, or at `version` if given. */
  read(id: string, version?: string): Promise<ExhibitSnapshot> {
    return this.locked(() => this.readUnlocked(id, version));
  }

  private async readUnlocked(id: string, version?: string): Promise<ExhibitSnapshot> {
    this.mustHave(id);
    await this.commitExternalEdits(id);
    const latest = await this.latestVersion(id);
    const ref = version ? await this.resolveVersion(id, version) : latest;
    const prefix = `${this.rel(id)}/`;
    const paths = (await this.git(['ls-tree', '-r', '--name-only', ref, '--', prefix])).split('\n').filter(Boolean);
    if (paths.length === 0) throw new NotFoundError(`Exhibit ${id} has no files at version ${version}`);
    const files: Record<string, FileContent> = {};
    let manifest: Manifest | undefined;
    for (const p of paths) {
      const bytes = await gitBytes(this.gitDir, this.root, ['show', `${ref}:${p}`]);
      const name = p.slice(prefix.length);
      if (name === MANIFEST_FILE) manifest = JSON.parse(bytes.toString('utf8'));
      else files[name] = decodeFile(bytes);
    }
    if (!manifest) throw new Error(`Exhibit ${id} has no ${MANIFEST_FILE} at ${ref}`);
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

  /** Unified diff of an exhibit between two versions (`to` defaults to the latest). */
  async diff(id: string, from: string, to?: string): Promise<string> {
    this.mustHave(id);
    const a = await this.resolveVersion(id, from);
    const b = to ? await this.resolveVersion(id, to) : await this.latestVersion(id);
    return this.git(['diff', '--no-color', a, b, '--', this.rel(id)]);
  }

  // ---- writes ------------------------------------------------------------

  create(input: CreateInput): Promise<ExhibitSnapshot> {
    return this.locked(async () => {
      const id = input.id ?? makeId(input.name);
      if (!ID_PATTERN.test(id)) throw new Error(`Invalid id "${id}"`);
      if (this.has(id)) throw new Error(`Exhibit ${id} already exists`);
      const files = normalizeFiles(input.files);
      const manifest = validateManifest(
        {
          specVersion: SPEC_VERSION,
          id,
          name: input.name,
          description: input.description,
          type: input.type,
          entry: input.entry ?? DEFAULT_ENTRY[input.type],
          source: input.source,
          data: input.data,
          permissions: input.permissions,
          tags: input.tags,
          provenance: input.provenance ? { createdBy: input.provenance, updatedBy: input.provenance } : undefined,
        },
        files,
      );
      await this.writeExhibit(id, manifest, files);
      await this.commit(id, input.summary ?? `Create ${manifest.name}`, input.provenance);
      return this.readUnlocked(id);
    });
  }

  patch(id: string, input: PatchInput): Promise<ExhibitSnapshot> {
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
        const current = files[p];
        if (isBinary(current)) throw new Error(`Cannot edit ${p}: it is a binary file; write it whole instead`);
        files[p] = applyEdit(current, e);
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
      await this.writeExhibit(id, manifest, files);
      const committed = await this.commit(id, input.summary ?? `Update ${manifest.name}`, input.provenance);
      if (!committed) return current;
      return this.readUnlocked(id);
    });
  }

  /** Restores an earlier version as a new version. History is kept. */
  revert(id: string, version: string, provenance?: Provenance): Promise<ExhibitSnapshot> {
    return this.locked(async () => {
      const old = await this.readUnlocked(id, version);
      await this.writeExhibit(id, old.manifest, old.files);
      await this.commit(id, `Revert to ${old.version.slice(0, 12)}`, provenance);
      return this.readUnlocked(id);
    });
  }

  /** Adds an exhibit that already has an id and manifest, e.g. one moved from another store. */
  importExhibit(snapshot: { manifest: Manifest; files: Record<string, FileContent> }, summary: string, provenance?: Provenance): Promise<ExhibitSnapshot> {
    return this.locked(async () => {
      const { manifest, files } = snapshot;
      if (this.has(manifest.id)) throw new Error(`Exhibit ${manifest.id} already exists in the ${this.kind} store`);
      await this.writeExhibit(manifest.id, validateManifest(manifest, files), files);
      await this.commit(manifest.id, summary, provenance);
      return this.readUnlocked(manifest.id);
    });
  }

  /** Removes an exhibit's files. Its history stays in this store. */
  remove(id: string, summary: string, provenance?: Provenance): Promise<void> {
    return this.locked(async () => {
      this.mustHave(id);
      await rm(this.dir(id), { recursive: true, force: true });
      await this.commit(id, summary, provenance);
    });
  }

  // ---- comments ----------------------------------------------------------

  private commentsRel(id: string): string {
    return `comments/${id}.json`;
  }

  /** All comment threads on an exhibit, oldest first. */
  async comments(id: string): Promise<CommentThread[]> {
    this.mustHave(id);
    return this.readComments(id);
  }

  private async readComments(id: string): Promise<CommentThread[]> {
    try {
      return JSON.parse(await readFile(join(this.root, this.commentsRel(id)), 'utf8')).threads ?? [];
    } catch {
      return [];
    }
  }

  /**
   * Changes an exhibit's comment threads under the store lock and commits the
   * result. Comments are versioned with the store but are not exhibit versions.
   */
  updateComments<T>(id: string, summary: string, provenance: Provenance | undefined, fn: (threads: CommentThread[], latestVersion: string) => T): Promise<T> {
    return this.locked(async () => {
      this.mustHave(id);
      await this.commitExternalEdits(id);
      const threads = await this.readComments(id);
      const result = fn(threads, await this.latestVersion(id));
      await mkdir(join(this.root, 'comments'), { recursive: true });
      await writeFile(join(this.root, this.commentsRel(id)), JSON.stringify({ threads }, null, 2) + '\n');
      await this.commit(id, summary, provenance, [this.commentsRel(id)]);
      return result;
    });
  }

  /** Writes a full set of threads, e.g. when an exhibit moves in from another store. */
  importComments(id: string, threads: CommentThread[]): Promise<void> {
    if (!threads.length) return Promise.resolve();
    return this.updateComments(id, `Move comments for ${id}`, undefined, (existing) => {
      existing.splice(0, existing.length, ...threads);
    });
  }

  // ---- internals ---------------------------------------------------------

  private mustHave(id: string) {
    if (!this.has(id)) throw new NotFoundError(`No exhibit with id ${id} in the ${this.kind} store`);
  }

  private async latestVersion(id: string): Promise<string> {
    const v = (await this.git(['log', '-1', '--format=%H', '--', this.rel(id)])).trim();
    if (!v) throw new NotFoundError(`Exhibit ${id} has no history`);
    return v;
  }

  /** Resolves a full or abbreviated version to a full commit id that touched this exhibit. */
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

  private async writeExhibit(id: string, manifest: Manifest, files: Record<string, FileContent>) {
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

  /** Commits the exhibit's folder. Returns false if nothing changed. */
  private async commit(id: string, summary: string, provenance?: Provenance, paths: string[] = [this.rel(id)]): Promise<boolean> {
    await this.git(['add', '-A', '--', ...paths]);
    const staged = (await this.git(['diff', '--cached', '--name-only', '--', ...paths])).trim();
    if (!staged) return false;
    const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
    const trailers = [`Arteffect-Exhibit: ${id}`];
    if (provenance?.agent) trailers.push(`Arteffect-Agent: ${oneLine(provenance.agent)}`);
    if (provenance?.model) trailers.push(`Arteffect-Model: ${oneLine(provenance.model)}`);
    if (provenance?.task) trailers.push(`Arteffect-Task: ${oneLine(provenance.task).slice(0, 500)}`);
    await this.git(['commit', '--quiet', '-m', `${oneLine(summary).slice(0, 200)}\n\n${trailers.join('\n')}`, '--', ...paths]);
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

function normalizeFiles(files: Record<string, FileContent>): Record<string, FileContent> {
  const out: Record<string, FileContent> = {};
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
