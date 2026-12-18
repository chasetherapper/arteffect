import { mkdir, open, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { kindOf, resolveFormat, type ExhibitKind } from './kinds.js';
import { git, gitBytes, gitIn, gitInBytes, type GitInOptions } from './git.js';
import { appendEvents, commentEvents, logFile, storeKey, type ExhibitEvent, type NewEvent } from './events.js';
import { agentSaved } from './pane-env.js';
import type { Plan } from './plans.js';
import {
  ID_PATTERN,
  MANIFEST_FILE,
  SPEC_VERSION,
  checkFilePath,
  makeId,
  slugify,
  validateManifest,
  withFormat,
  type DataSource,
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
  /** The file format (exhibit.json `type`). */
  type: ExhibitType;
  /** What people can do with it: page, picture, 3d or board. */
  kind: ExhibitKind;
  tags: string[];
  version: string;
  updatedAt: string;
  store: StoreKind;
  /** For an exhibit in a repo: the repo's top folder. */
  repo?: string;
}

type ListedVersion = Pick<ExhibitSummary, 'version' | 'updatedAt'>;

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
  /** On a live board: the page of the running app it is on. */
  url?: string;
  /** Text selected within the element (a Markdown page's drag-to-comment), with a little context to find it again. */
  quote?: TextQuote;
}

/** A run of text a comment is about: the words themselves, plus up to 32 characters either side. */
export interface TextQuote {
  exact: string;
  prefix?: string;
  suffix?: string;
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

/**
 * Where a comment on a Picture (an image, or a page of a PDF) points: a pin at a point, or a
 * box a person dragged. Positions are fractions (0 to 1) of the image or page, measured from
 * its top left, so they hold at any zoom.
 */
export interface RegionAnchor {
  /** For a PDF: the page, counted from 1. */
  page?: number;
  /** The pin, or the box's top left corner. */
  x: number;
  y: number;
  /** A box's width and height. Left out for a pin. */
  w?: number;
  h?: number;
  /** The image's (or PDF page's) size in its own units: pixels for an image, points for a PDF. */
  size?: [number, number];
  /** The exhibit file it is on. */
  file?: string;
  /** A PNG on disk of the area pointed at, with a little margin, so an agent can look at it. */
  snapshot?: string;
}

/** A request for fresh live data (the viewer's Refresh button): the data files to refresh. */
export interface RefreshAnchor {
  files: string[];
}

/**
 * What a thread is for. Old threads have no type and read as a plain "comment".
 * - comment: a note or request (the default)
 * - question: asks something; the other side answers, or approves/rejects
 * - fix: points at something wrong that should change
 * - proposal: suggests a change, usually with an exact find-and-replace edit to approve
 * - approve: asks for (or gives) a sign-off
 * - data-change: suggests a change to the data a page reads
 */
export type CommentType = 'comment' | 'question' | 'fix' | 'proposal' | 'approve' | 'data-change';
export const COMMENT_TYPES: readonly CommentType[] = ['comment', 'question', 'fix', 'proposal', 'approve', 'data-change'];
/** The schema version written with each typed thread, as "<type>@<version>" (e.g. "proposal@1"). */
export const COMMENT_SCHEMA_VERSION = 1;
export type CommentSeverity = 'low' | 'medium' | 'high';
export const COMMENT_SEVERITIES: readonly CommentSeverity[] = ['low', 'medium', 'high'];

/** An exact find-and-replace edit a proposal suggests. Approving it saves the edit as a new version. */
export interface ProposedEdit {
  /** The exhibit file to change. */
  path: string;
  /** Text that must occur in the file exactly once (or more, with replaceAll). */
  oldText: string;
  newText: string;
  replaceAll?: boolean;
}

/** A person's decision on a proposal, question or sign-off request. */
export interface CommentDecision {
  outcome: 'approved' | 'rejected';
  by: CommentMessage['author'];
  at: string;
  /** For an approved edit: the version that applied it. */
  version?: string;
}

export interface CommentThread {
  id: string;
  status: CommentStatus;
  /** What the thread is for. Missing means "comment". */
  type?: CommentType;
  /**
   * The versioned schema of `type` and its structured fields, e.g. "proposal@1". Written
   * with every typed thread. A reader that doesn't know it treats the thread as a plain
   * comment (its text is always in `messages`), so a type is never guessed.
   */
  schema?: string;
  severity?: CommentSeverity;
  /** What it is about, in a few words (e.g. "the revenue chart", "data/sales.json"). */
  target?: string;
  /** For a proposal: the exact edit to apply when a person approves it. */
  proposal?: ProposedEdit;
  /** Set once a person approves or rejects it. */
  decision?: CommentDecision;
  /** Exhibit version the thread was started on. */
  version: string;
  /** Where it is pinned: a canvas page and artboard, a point as fractions of the artboard (or page) size, and the element there. */
  anchor?: {
    page?: string;
    artboard?: string;
    x?: number;
    y?: number;
    element?: ElementAnchor;
    model?: ModelAnchor;
    /** A pin or box on an image or a PDF page. */
    region?: RegionAnchor;
    /** A picture on a Board page (its id in canvas.json); region says where on it. */
    image?: string;
    refresh?: RefreshAnchor;
    /** A point on a canvas page's empty space, in canvas units (no artboard). */
    at?: { x: number; y: number };
    /** With at: the artboard nearest the point, which "this" in the comment means. */
    near?: string;
  };
  messages: CommentMessage[];
  /** Version that addressed it, when an agent marks it addressed. */
  addressedIn?: string;
  /** Who resolved it and when, while it stays resolved. */
  resolved?: { by: CommentMessage['author']; at: string };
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
  /** The branch checked out when it was saved (repo stores). */
  branch?: string;
  /** True when a person made this version by hand: in the viewer, or by editing the files outside arteffect. */
  handEdit?: boolean;
}

/** One version a person made by hand. */
export interface HandEdit {
  version: string;
  date: string;
  summary: string;
  /** Who: the person's name, or "someone outside arteffect" for files edited on disk. */
  by: string;
  /** Exhibit files the version changed. */
  files: string[];
}

/** Hand edits made since the last save by an agent, newest first. */
export interface HandEditNotice {
  /** The agent's last save: diff from here to see what people changed. */
  since: string;
  edits: HandEdit[];
}

/** Whether a history entry is a person's edit, not an agent's save or a checkout bringing back old files. */
export function isHandEdit(agent: string | undefined, summary: string): boolean {
  if (!agent) return false;
  if (agent.startsWith('person:')) return true;
  return agent === 'external' && !summary.startsWith('Files match ') && !summary.endsWith('(made outside arteffect)');
}

/** Saves recorded by arteffect itself on noticing files, rather than by an agent. */
function isBookkeeping(agent: string | undefined, summary: string): boolean {
  return agent === 'external' && !isHandEdit(agent, summary);
}

export interface CreateInput {
  name: string;
  /** The format. Optional: worked out from the entry, or from the files. */
  type?: ExhibitType;
  files: Record<string, FileContent>;
  id?: string;
  entry?: string;
  /** For a model built from code: the script the entry is generated from. */
  source?: string;
  description?: string;
  tags?: string[];
  data?: Record<string, string>;
  /** Live data: the MCP tool that refreshes each data file. */
  dataSources?: DataSource[];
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
  manifest?: Partial<Pick<Manifest, 'name' | 'description' | 'entry' | 'source' | 'data' | 'dataSources' | 'permissions' | 'tags'>>;
  provenance?: Provenance;
  summary?: string;
  /**
   * Fold this save into the previous one when that was the same author's save of this exhibit,
   * with the same summary, under this many milliseconds ago: one version per sitting of typing,
   * not one per autosave. The folded version's id is replaced by the new one.
   */
  foldWithinMs?: number;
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

/** Raised when an exhibit, version or repo isn't there. `what` and `id` let callers suggest a way out. */
export class NotFoundError extends Error {
  constructor(
    message: string,
    readonly what: 'exhibit' | 'version' | 'repo' = 'exhibit',
    readonly id?: string,
  ) {
    super(message);
  }
}

const FIELD = '\x1f';
const RECORD = '\x1e';

/** The side ref that holds a repo's per-save exhibit history and comments. */
export const HISTORY_REF = 'refs/exhibits/history';
/** The folder at a repo's root that holds its exhibits (the exhibits/ folder standard). */
export const REPO_FOLDER = 'exhibits';
/**
 * Inside exhibits/: comment threads that travel with the branch, one <id>.json per exhibit.
 * Written by agents that can push only their branch (cloud and CI sessions), and folded into
 * the history ref of whichever clone opens them. See docs/exhibits-folder.md.
 */
export const BRANCH_COMMENTS_DIR = '.comments';
const BRANCH_COMMENTS_SEEN = 'arteffect-branch-comments.json';
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * How a store keeps its history:
 * - `store`: a folder with its own git repo in `<root>/history` (the home store, and
 *   repo stores made before the exhibits/ folder standard, in `<repo>/.arteffect`).
 * - `repo`: exhibits in `<repo>/exhibits/<folder>/`, tracked by the repo's own git like any
 *   other file, with every save recorded on the side ref refs/exhibits/history in that same
 *   repo. Saves never touch the repo's index, branches or working tree outside exhibits/.
 */
export type StoreLayout = 'store' | 'repo';

/** How much exhibit content the snapshot cache keeps in memory, and how many versions. */
const SNAPSHOT_CACHE_BYTES = 64 * 1024 * 1024;
const SNAPSHOT_CACHE_COUNT = 32;

/** A file changed this recently isn't trusted as a cache key yet (file times can be as coarse as a second or two). */
const SETTLE_MS = 2500;
/** Past this many files an exhibit's folder isn't summarized by its files' stamps; it is checked with git each time. */
const SIGNATURE_MAX_FILES = 5000;

/**
 * What a file looks like on disk without reading it, for telling whether it changed since it
 * was read. `fresh` means it changed so recently that a coarse clock could hide one more
 * change, so nothing read now should be kept. Undefined when the file isn't there.
 */
function fileStamp(file: string): { stamp: string; fresh: boolean } | undefined {
  try {
    const st = statSync(file);
    return { stamp: `${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`, fresh: Date.now() - Math.max(st.mtimeMs, st.ctimeMs) < SETTLE_MS };
  } catch {
    return undefined;
  }
}

/**
 * A folder of exhibits with its own version history.
 */
export class Store {
  /** The git directory holding the history (for a repo store, the repo's common git dir). */
  readonly gitDir: string;
  readonly exhibitsDir: string;
  /** The ref every save moves. */
  readonly ref: string;
  /** For a repo store: the repo's top folder. */
  readonly repoRoot?: string;
  /**
   * Repo stores only: also write comment threads to exhibits/.comments/<id>.json, so they reach
   * people through the branch when the history ref can't be pushed (see workspace.ts).
   */
  commentsOnBranch = false;
  private queue: Promise<unknown> = Promise.resolve();
  private branchCommentsChecked = new Map<string, number>();
  private folderCache = new Map<string, { mtime: number; id?: string }>();
  private listedVersions?: { head: string; versions: Map<string, ListedVersion> };
  /** The comment files as last read from the history ref, and what the ref looked like on disk then (see refStamp). */
  private commentBlobs?: { stamp: string; specs: string; blobs: (Buffer | undefined)[] };
  /** Small files read again and again by listings (manifests, a home store's comments), by path. */
  private textFiles = new Map<string, { stamp: string; text: string }>();
  /** Exhibits whose folder matched the history when last checked, with what both looked like on disk then. */
  private inStep = new Map<string, { ref: string; files: string; latest: string }>();
  /**
   * Snapshots by exhibit and full version. A version never changes, so a board whose
   * artboards ask for the same version dozens of times reads it from git once.
   */
  private snapshots = new Map<string, { snap: ExhibitSnapshot; bytes: number }>();
  private snapshotBytes = 0;

  private constructor(
    readonly root: string,
    readonly kind: StoreKind,
    readonly layout: StoreLayout,
    gitDir: string,
  ) {
    this.gitDir = gitDir;
    if (layout === 'repo') {
      this.exhibitsDir = join(root, REPO_FOLDER);
      this.ref = HISTORY_REF;
      this.repoRoot = root;
    } else {
      this.exhibitsDir = join(root, 'exhibits');
      this.ref = 'HEAD';
      if (kind === 'repo') this.repoRoot = dirname(root);
    }
  }

  /** Opens a store with its own history folder, creating it on first use. */
  static async open(root: string, kind: StoreKind): Promise<Store> {
    const store = new Store(root, kind, 'store', join(root, 'history'));
    await mkdir(store.exhibitsDir, { recursive: true });
    if (!existsSync(join(store.gitDir, 'HEAD'))) {
      await git(store.gitDir, root, ['init', '--quiet', '--initial-branch=main']);
      await writeFile(join(root, '.gitignore'), 'history/\n.lock\n');
      await store.git(['add', '.gitignore']);
      await store.git(['commit', '--quiet', '-m', 'Initialize arteffect store']);
    }
    return store;
  }

  /**
   * Opens the exhibits/ folder of the git repo at `repoRoot`. Nothing is written until
   * the first save, which creates exhibits/ (with a README) and the history ref.
   */
  static async openRepo(repoRoot: string): Promise<Store> {
    const common = (await gitIn(repoRoot, ['rev-parse', '--git-common-dir'])).trim();
    return new Store(repoRoot, 'repo', 'repo', resolve(repoRoot, common));
  }

  /** Returns true if a store with its own history folder already exists at `root`. */
  static exists(root: string): boolean {
    return existsSync(join(root, 'history', 'HEAD'));
  }

  /** This store's name in event-log cursors ("home", or "repo-" and a hash of its folder). */
  get key(): string {
    return storeKey(this.kind, this.repoRoot);
  }

  /** This store's append-only event log (see events.ts). Local state, never committed. */
  get eventsFile(): string {
    return logFile(this.gitDir);
  }

  /** Appends to the event log. Call only under the store lock. */
  private logEvents(events: NewEvent[]): Promise<ExhibitEvent[]> {
    return appendEvents(this.eventsFile, this.key, events);
  }

  private async logSaved(snap: ExhibitSnapshot, provenance?: Provenance): Promise<ExhibitSnapshot> {
    const agent = provenance?.agent;
    const author = agent ? (agent.startsWith('person:') ? { kind: 'person' as const, name: agent.slice('person:'.length) } : { kind: 'agent' as const, name: agent }) : undefined;
    await this.logEvents([{ type: 'exhibit.saved', exhibit: snap.manifest.id, version: snap.version, ...(author ? { author } : {}) }]);
    if (author?.kind === 'agent') agentSaved(snap.manifest.id);
    return snap;
  }

  /** The file that changes whenever a save lands (for watching). */
  get refFile(): string {
    return this.layout === 'repo' ? join(this.gitDir, ...HISTORY_REF.split('/')) : join(this.gitDir, 'refs', 'heads', 'main');
  }

  private git(args: string[], opts?: GitInOptions): Promise<string> {
    return this.layout === 'repo' ? gitIn(this.root, args, opts) : git(this.gitDir, this.root, args);
  }

  private gitBytes(args: string[], opts?: GitInOptions): Promise<Buffer> {
    return this.layout === 'repo' ? gitInBytes(this.root, args, opts) : gitBytes(this.gitDir, this.root, args, opts);
  }

  /**
   * What the history ref looks like on disk, without starting git: the loose ref file and
   * packed-refs (where git moves it when it packs refs). Git replaces either file to change a
   * ref, so the same stamp means the same history. Undefined when it can't be told that way:
   * no history yet, a ref backend that keeps refs elsewhere, or a file changed so recently that
   * a coarse clock could hide another change. Callers then ask git as before.
   */
  private refStamp(): string | undefined {
    const loose = fileStamp(this.refFile);
    const packed = fileStamp(join(this.gitDir, 'packed-refs'));
    if (!loose && !packed) return undefined;
    if (loose?.fresh || packed?.fresh) return undefined;
    return `${loose?.stamp ?? ''}|${packed?.stamp ?? ''}`;
  }

  /**
   * A small text file's content, read again only when the file changed on disk. Listings read
   * every manifest (and a home store's comment files) each time, and idle agents list every
   * couple of seconds. Fails like readFile when the file is gone.
   */
  private async readText(file: string): Promise<string> {
    const st = fileStamp(file);
    const cached = this.textFiles.get(file);
    if (st && !st.fresh && cached?.stamp === st.stamp) return cached.text;
    this.textFiles.delete(file);
    const text = await readFile(file, 'utf8');
    if (st && !st.fresh) this.textFiles.set(file, { stamp: st.stamp, text });
    return text;
  }

  /** Several blobs in one git process (`cat-file --batch`), in the order asked; undefined for a missing one. */
  private async blobs(specs: string[]): Promise<(Buffer | undefined)[]> {
    if (!specs.length) return [];
    const out = await this.gitBytes(['cat-file', '--batch'], { input: specs.join('\n') + '\n' });
    const res: (Buffer | undefined)[] = [];
    let at = 0;
    for (let i = 0; i < specs.length; i++) {
      const nl = out.indexOf(0x0a, at);
      if (nl < 0) throw new Error('git cat-file ended early');
      const header = out.subarray(at, nl).toString('utf8');
      at = nl + 1;
      if (header.endsWith(' missing') || header.endsWith(' ambiguous')) {
        res.push(undefined);
        continue;
      }
      const size = Number(header.slice(header.lastIndexOf(' ') + 1));
      if (!Number.isFinite(size)) throw new Error(`Unexpected git cat-file header: ${header}`);
      res.push(Buffer.from(out.subarray(at, at + size)));
      at += size + 1;
    }
    return res;
  }

  /** Exhibit id to folder name, read from each folder's exhibit.json. */
  private folders(): Map<string, string> {
    const out = new Map<string, string>();
    if (this.layout !== 'repo') return out;
    let names: string[];
    try {
      names = readdirSync(this.exhibitsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
        .map((e) => e.name)
        .sort();
    } catch {
      return out;
    }
    for (const name of names) {
      const file = join(this.exhibitsDir, name, MANIFEST_FILE);
      let mtime: number;
      try {
        mtime = statSync(file).mtimeMs;
      } catch {
        this.folderCache.delete(name);
        continue;
      }
      let entry = this.folderCache.get(name);
      if (!entry || entry.mtime !== mtime) {
        let id: string | undefined;
        try {
          const m = JSON.parse(readFileSync(file, 'utf8'));
          id = typeof m?.id === 'string' && ID_PATTERN.test(m.id) ? m.id : undefined;
        } catch {}
        // The spec asks for an id; a folder whose manifest has none goes by its folder name.
        if (!id && ID_PATTERN.test(name)) id = name;
        entry = { mtime, id };
        this.folderCache.set(name, entry);
      }
      if (entry.id && !out.has(entry.id)) out.set(entry.id, name);
    }
    return out;
  }

  /** The exhibit id whose folder is `folder`, if any (for file watchers). */
  idForFolder(folder: string): string | undefined {
    if (this.layout !== 'repo') return folder;
    for (const [id, f] of this.folders()) if (f === folder) return id;
    return undefined;
  }

  /** The exhibit's folder on disk, when it has one, so agents can open its files. */
  folderOf(id: string): string | undefined {
    return this.has(id) ? this.dir(id) : undefined;
  }

  private dir(id: string): string {
    if (this.layout !== 'repo') return join(this.exhibitsDir, id);
    return join(this.exhibitsDir, this.folders().get(id) ?? id);
  }

  /** Where an exhibit lives in the history's tree: exhibits/<id>, whatever its folder is called. */
  private rel(id: string): string {
    return `exhibits/${id}`;
  }

  has(id: string): boolean {
    if (!ID_PATTERN.test(id)) return false;
    if (this.layout === 'repo') return this.folders().has(id);
    return existsSync(join(this.dir(id), MANIFEST_FILE));
  }

  async ids(): Promise<string[]> {
    if (this.layout === 'repo') return [...this.folders().keys()].sort();
    const entries = await readdir(this.exhibitsDir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && this.has(e.name)).map((e) => e.name).sort();
  }

  /** The history commit, or an empty string before the first save. */
  private async historyHead(): Promise<string> {
    return (await this.git(['rev-parse', '--verify', '--quiet', `${this.ref}^{commit}`]).catch(() => '')).trim();
  }

  // ---- reads -------------------------------------------------------------

  /** Resolve folder names once per listing. Files on a checked-out branch can change without a save. */
  private async manifests(only?: string) {
    const folders = this.layout === 'repo' ? this.folders() : undefined;
    if (only && (!ID_PATTERN.test(only) || (folders && !folders.has(only)))) return [];
    const ids = only ? [only] : folders ? [...folders.keys()].sort() : await this.ids();
    const items: { id: string; file: string; manifest: Manifest }[] = [];
    for (const id of ids) {
      const file = join(this.exhibitsDir, folders?.get(id) ?? id, MANIFEST_FILE);
      try {
        const manifest = withFormat(JSON.parse(await this.readText(file)));
        items.push({ id, file, manifest });
      } catch {
        continue;
      }
    }
    return items;
  }

  /** Find the last save of each exhibit in one history walk. Comment-only saves don't count. */
  private async versionsForList(ids: string[]): Promise<Map<string, ListedVersion>> {
    const versions = new Map<string, ListedVersion>();
    if (!ids.length) return versions;
    const head = await this.historyHead();
    if (!head) return versions;
    const cached = this.listedVersions;
    if (cached?.head === head && ids.every((id) => cached.versions.has(id))) return cached.versions;

    const pending = new Set(ids);
    let ref = head;
    // Bound each response, and use a path-specific log when only one exhibit is left.
    while (ref && pending.size > 1) {
      // A leading slash marks a commit header: git paths are relative and NUL-delimited.
      const log = await this.git(['log', '--first-parent', '-n1024', '--root', '--no-renames', '--name-only', '-z', '--format=/%H %aI %P', ref]);
      let save: ListedVersion | undefined;
      let merge = false;
      for (const entry of log.split('\0')) {
        if (entry.startsWith('/')) {
          const [version, updatedAt, parent, secondParent] = entry.slice(1).split(' ');
          if (secondParent) {
            // Shared history can take a different parent for each exhibit. Let git choose below.
            ref = version;
            merge = true;
            break;
          }
          save = { version, updatedAt };
          ref = parent;
        } else {
          const id = /^\n?exhibits\/([^/]+)\//.exec(entry)?.[1];
          if (save && id && pending.delete(id)) versions.set(id, save);
        }
      }
      if (merge || !save) break;
    }
    for (const id of pending) {
      const [version = '', updatedAt = ''] = ref
        ? (await this.git(['log', '-1', `--format=%H${FIELD}%aI`, ref, '--', this.rel(id)])).trim().split(FIELD)
        : [];
      versions.set(id, { version, updatedAt });
    }
    this.listedVersions = { head, versions };
    return versions;
  }

  async list(): Promise<ExhibitSummary[]> {
    const items = await this.manifests();
    const versions = await this.versionsForList(items.map((e) => e.id));
    const out: ExhibitSummary[] = [];
    for (const { id, file, manifest } of items) {
      const { version = '', updatedAt = '' } = versions.get(id) ?? {};
      out.push({
        id,
        name: manifest.name ?? id,
        description: manifest.description,
        type: manifest.type,
        kind: kindOf(manifest.type),
        tags: manifest.tags ?? [],
        version,
        updatedAt: updatedAt || (await this.mtime(file)),
        store: this.kind,
        ...(this.repoRoot ? { repo: this.repoRoot } : {}),
      });
    }
    return out;
  }

  private async mtime(file: string): Promise<string> {
    try {
      return (await stat(file)).mtime.toISOString();
    } catch {
      return '';
    }
  }

  /** Reads an exhibit at its latest version, or at `version` if given. */
  read(id: string, version?: string): Promise<ExhibitSnapshot> {
    return this.locked(() => this.readUnlocked(id, version, true));
  }

  /**
   * What an exhibit's folder and the history ref look like on disk, without reading a file or
   * starting git. Undefined when that can't vouch for anything: something changed in the last
   * moments (see SETTLE_MS), the folder is huge, or the ref can't be seen as a file.
   */
  private settledSignature(id: string): { ref: string; files: string } | undefined {
    const ref = this.refStamp();
    if (!ref) return undefined;
    const parts: string[] = [];
    let fresh = false;
    const walk = (d: string, prefix: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.name === '.DS_Store' || e.name === 'Thumbs.db' || e.name === '.git') continue;
        if (e.isDirectory()) {
          parts.push(`${prefix}${e.name}/`);
          walk(join(d, e.name), `${prefix}${e.name}/`);
          continue;
        }
        const st = fileStamp(join(d, e.name));
        if (!st || st.fresh) fresh = true;
        parts.push(`${prefix}${e.name}=${st?.stamp}`);
        if (parts.length > SIGNATURE_MAX_FILES) throw new Error('too many files');
      }
    };
    try {
      walk(this.dir(id), '');
    } catch {
      return undefined;
    }
    return fresh ? undefined : { ref, files: parts.sort().join('\n') };
  }

  /**
   * `settled`: a plain read (the viewer opening an exhibit, serving its files, polling it).
   * Checking the folder for edits made outside arteffect hashes every file and takes five or
   * six git processes, so when neither the folder nor the history ref has changed on disk since
   * the last check found them in step, that check's answer stands. Saves always check.
   */
  private async readUnlocked(id: string, version?: string, settled = false): Promise<ExhibitSnapshot> {
    this.mustHave(id);
    const sig = settled ? this.settledSignature(id) : undefined;
    const known = sig && this.inStep.get(id);
    let latest: string;
    if (known && known.ref === sig.ref && known.files === sig.files) {
      latest = known.latest;
    } else {
      this.inStep.delete(id);
      await this.commitExternalEdits(id);
      latest = await this.latestVersion(id);
      // Kept only if nothing moved while it was checked: the files' stamps were taken before
      // the check (a later edit won't match them), and the ref must look the same after it.
      if (sig && this.refStamp() === sig.ref) this.inStep.set(id, { ...sig, latest });
    }
    const ref = version ? await this.resolveVersion(id, version) : latest;
    const cached = this.cachedSnapshot(id, ref);
    if (cached) return cached;
    const prefix = `${this.rel(id)}/`;
    const paths = (await this.git(['ls-tree', '-r', '--name-only', ref, '--', prefix])).split('\n').filter(Boolean);
    if (paths.length === 0) throw new NotFoundError(`Exhibit ${id} has no files at version ${version}`, 'version', id);
    const files: Record<string, FileContent> = {};
    let manifest: Manifest | undefined;
    const blobs = await this.blobs(paths.map((p) => `${ref}:${p}`));
    paths.forEach((p, i) => {
      const bytes = blobs[i];
      if (!bytes) throw new Error(`Exhibit ${id} is missing ${p} at ${ref}`);
      const name = p.slice(prefix.length);
      if (name === MANIFEST_FILE) manifest = withFormat(JSON.parse(bytes.toString('utf8')));
      else files[name] = decodeFile(bytes);
    });
    if (!manifest) throw new Error(`Exhibit ${id} has no ${MANIFEST_FILE} at ${ref}`);
    if (!manifest.id) manifest.id = id;
    const snap: ExhibitSnapshot = { manifest, files, version: ref, store: this.kind };
    this.cacheSnapshot(id, snap);
    return this.cachedSnapshot(id, ref) ?? snap;
  }

  /**
   * Reads one version of an exhibit the fast way when it has been read before: no lock and no
   * git, since a full version id always names the same files. Falls back to read() otherwise.
   * For callers that serve many files of one version, like the viewer's artboard frames.
   */
  async readVersion(id: string, version: string): Promise<ExhibitSnapshot> {
    if (/^[0-9a-f]{40}$/.test(version)) {
      this.mustHave(id);
      const hit = this.cachedSnapshot(id, version);
      if (hit) return hit;
    }
    return this.read(id, version);
  }

  /** A copy of a cached snapshot, so callers can't change the cached one. */
  private cachedSnapshot(id: string, version: string): ExhibitSnapshot | undefined {
    const key = `${id}@${version}`;
    const hit = this.snapshots.get(key);
    if (!hit) return undefined;
    // Most recently used last.
    this.snapshots.delete(key);
    this.snapshots.set(key, hit);
    const { snap } = hit;
    return { ...snap, manifest: structuredClone(snap.manifest), files: { ...snap.files } };
  }

  private cacheSnapshot(id: string, snap: ExhibitSnapshot) {
    const bytes = Object.values(snap.files).reduce((n, f) => n + (typeof f === 'string' ? f.length * 2 : f.byteLength), 0);
    if (bytes > SNAPSHOT_CACHE_BYTES / 4) return;
    const key = `${id}@${snap.version}`;
    const had = this.snapshots.get(key);
    if (had) this.snapshotBytes -= had.bytes;
    this.snapshots.delete(key);
    this.snapshots.set(key, { snap: { ...snap, files: { ...snap.files } }, bytes });
    this.snapshotBytes += bytes;
    for (const [k, v] of this.snapshots) {
      if (this.snapshotBytes <= SNAPSHOT_CACHE_BYTES && this.snapshots.size <= SNAPSHOT_CACHE_COUNT) break;
      this.snapshots.delete(k);
      this.snapshotBytes -= v.bytes;
    }
  }

  async history(id: string, limit = 50): Promise<HistoryEntry[]> {
    this.mustHave(id);
    if (!(await this.historyHead())) return [];
    const trailer = (key: string) => `%(trailers:key=Arteffect-${key},valueonly,separator=%x20)`;
    const format = ['%H', '%aI', '%s', trailer('Agent'), trailer('Model'), trailer('Task'), trailer('Branch')].join(FIELD) + RECORD;
    // --full-history keeps saves made in another clone and folded in by syncShared().
    const raw = await this.git(['log', '--full-history', '--no-merges', `-n${limit}`, `--format=${format}`, this.ref, '--', this.rel(id)]);
    return raw
      .split(RECORD)
      .map((r) => r.trim())
      .filter(Boolean)
      .map((r) => {
        const [version, date, summary, agent, model, task, branch] = r.split(FIELD).map((s) => s.trim());
        return {
          version,
          date,
          summary,
          agent: agent || undefined,
          model: model || undefined,
          task: task || undefined,
          ...(branch ? { branch } : {}),
          ...(isHandEdit(agent || undefined, summary) ? { handEdit: true } : {}),
        };
      });
  }

  /**
   * When each of an exhibit's files last changed: the newest version that touched it, with
   * its date and who saved it. Files no version has touched yet are left out.
   */
  async fileUpdates(id: string, paths: string[]): Promise<Record<string, { version: string; date: string; agent?: string }>> {
    this.mustHave(id);
    const out: Record<string, { version: string; date: string; agent?: string }> = {};
    if (!paths.length || !(await this.historyHead())) return out;
    for (const path of paths) {
      const raw = (await this.git(['log', '--full-history', '--no-merges', '-1', `--format=%H${FIELD}%aI${FIELD}%(trailers:key=Arteffect-Agent,valueonly,separator=%x20)`, this.ref, '--', `${this.rel(id)}/${checkFilePath(path)}`])).trim();
      if (!raw) continue;
      const [version, date, agent] = raw.split(FIELD).map((s) => s.trim());
      out[path] = { version, date, ...(agent ? { agent } : {}) };
    }
    return out;
  }

  /**
   * The versions people made by hand (in the viewer, or by editing the files outside
   * arteffect) since an agent last saved the exhibit, newest first. Undefined when there
   * are none, or when no agent has saved it yet. Records any edits on disk first.
   */
  handEdits(id: string): Promise<HandEditNotice | undefined> {
    return this.locked(async () => {
      this.mustHave(id);
      await this.commitExternalEdits(id);
      const edits: HandEdit[] = [];
      for (const v of await this.history(id, 100)) {
        if (v.handEdit) {
          const changed = await this.git(['diff-tree', '-r', '--no-commit-id', '--name-only', '--root', v.version, '--', `${this.rel(id)}/`]);
          const prefix = `${this.rel(id)}/`;
          const all = changed.split('\n').filter(Boolean).map((f) => (f.startsWith(prefix) ? f.slice(prefix.length) : f));
          // A viewer save rewrites the manifest's provenance too; name it only when it is all that changed.
          const content = all.filter((f) => f !== MANIFEST_FILE);
          const files = content.length ? content : all;
          const by = v.agent === 'external' ? 'someone outside arteffect' : v.agent!.slice('person:'.length);
          edits.push({ version: v.version, date: v.date, summary: v.summary, by, files });
          continue;
        }
        if (isBookkeeping(v.agent, v.summary)) continue;
        return edits.length ? { since: v.version, edits } : undefined;
      }
      return undefined;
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
      const { type, entry } = resolveFormat({ type: input.type, entry: input.entry, source: input.source, files });
      const manifest = validateManifest(
        {
          specVersion: SPEC_VERSION,
          id,
          name: input.name,
          description: input.description,
          type,
          entry,
          source: input.source,
          data: input.data,
          dataSources: input.dataSources,
          permissions: input.permissions,
          tags: input.tags,
          provenance: input.provenance ? { createdBy: input.provenance, updatedBy: input.provenance } : undefined,
        },
        files,
      );
      await this.writeExhibit(id, manifest, files);
      await this.commit(id, input.summary ?? `Create ${manifest.name}`, input.provenance);
      return this.logSaved(await this.readUnlocked(id), input.provenance);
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
      const summary = input.summary ?? `Update ${manifest.name}`;
      const fold = input.foldWithinMs ? await this.foldable(id, current.version, summary, input.provenance, input.foldWithinMs) : false;
      await this.writeExhibit(id, manifest, files);
      const committed = await this.commit(id, summary, input.provenance, undefined, fold);
      if (!committed) return current;
      return this.logSaved(await this.readUnlocked(id), input.provenance);
    });
  }

  /** Restores an earlier version as a new version. History is kept. */
  revert(id: string, version: string, provenance?: Provenance): Promise<ExhibitSnapshot> {
    return this.locked(async () => {
      const old = await this.readUnlocked(id, version);
      await this.writeExhibit(id, old.manifest, old.files);
      await this.commit(id, `Revert to ${old.version.slice(0, 12)}`, provenance);
      return this.logSaved(await this.readUnlocked(id), provenance);
    });
  }

  /** Adds an exhibit that already has an id and manifest, e.g. one moved from another store. */
  importExhibit(snapshot: { manifest: Manifest; files: Record<string, FileContent> }, summary: string, provenance?: Provenance): Promise<ExhibitSnapshot> {
    return this.locked(async () => {
      const { manifest, files } = snapshot;
      if (this.has(manifest.id)) throw new Error(`Exhibit ${manifest.id} already exists in the ${this.kind} store`);
      await this.writeExhibit(manifest.id, validateManifest(manifest, files), files);
      await this.commit(manifest.id, summary, provenance);
      return this.logSaved(await this.readUnlocked(manifest.id), provenance);
    });
  }

  /** Removes an exhibit's files. Its history stays in this store. */
  remove(id: string, summary: string, provenance?: Provenance): Promise<void> {
    return this.locked(async () => {
      this.mustHave(id);
      await rm(this.dir(id), { recursive: true, force: true });
      this.folderCache.clear();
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
    await this.importBranchComments(id);
    return this.readComments(id);
  }

  /** The inbox needs exhibit names and threads, without a version lookup for every exhibit. */
  async listComments(only?: string) {
    const items = await this.manifests(only).catch(() => []);
    if (!items.length) return [];
    await this.importBranchComments(only);
    // Missing blobs are normal: many exhibits have never had a comment. If the batch
    // fails, fall back to reading each independently as for a home store.
    const blobs = this.layout === 'repo' ? await this.commentFiles(items.map(({ id }) => id)).catch(() => undefined) : undefined;
    const out: { id: string; name: string; threads: CommentThread[] }[] = [];
    for (const [i, { id, manifest }] of items.entries()) {
      const threads = blobs ? parseThreads(blobs[i]?.toString('utf8')) : await this.readComments(id);
      out.push({ id, name: manifest.name ?? id, threads });
    }
    return out;
  }

  /**
   * Each exhibit's comments file on the history ref. Every idle agent asks for these every
   * couple of seconds (the MCP server's comment push, a waiting hook), so while the ref is
   * unchanged on disk the last answer is used again and no git process starts.
   */
  private async commentFiles(ids: string[]): Promise<(Buffer | undefined)[]> {
    const specs = ids.map((id) => `${this.ref}:${this.commentsRel(id)}`);
    const key = specs.join('\n');
    // Read the stamp first: a save that lands while git runs leaves it older than the ref, never newer.
    const stamp = this.refStamp();
    const cached = this.commentBlobs;
    if (stamp && cached?.stamp === stamp && cached.specs === key) return cached.blobs;
    const blobs = await this.blobs(specs);
    this.commentBlobs = stamp ? { stamp, specs: key, blobs } : undefined;
    return blobs;
  }

  /** exhibits/.comments/<id>.json: an exhibit's threads as they travel with the branch. */
  branchCommentsFile(id: string): string {
    return join(this.exhibitsDir, BRANCH_COMMENTS_DIR, `${id}.json`);
  }

  private seenFile(): string {
    return join(this.gitDir, BRANCH_COMMENTS_SEEN);
  }

  private readSeen(): Record<string, string> {
    try {
      const v = JSON.parse(readFileSync(this.seenFile(), 'utf8'));
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  }

  private async markSeen(id: string, hash: string) {
    const seen = this.readSeen();
    if (seen[id] === hash) return;
    seen[id] = hash;
    await writeFile(this.seenFile(), JSON.stringify(seen, null, 2) + '\n');
  }

  /**
   * Folds comment threads that came with the branch (exhibits/.comments/<id>.json, e.g. from an
   * agent in the cloud) into this clone's history ref. Each version of a file is brought in
   * once, so threads changed or resolved here afterwards stay as they are. Threads are combined
   * with mergeThreads (every message from both sides; the newer status wins). Versions this
   * clone doesn't have are pointed at its latest save of the exhibit. Returns the ids changed.
   */
  async importBranchComments(only?: string): Promise<string[]> {
    if (this.layout !== 'repo') return [];
    const dir = join(this.exhibitsDir, BRANCH_COMMENTS_DIR);
    let names: string[];
    try {
      names = readdirSync(dir).filter((n) => n.endsWith('.json'));
    } catch {
      return [];
    }
    if (only) names = names.filter((n) => n === `${only}.json`);
    const changed: string[] = [];
    for (const name of names) {
      const id = name.slice(0, -'.json'.length);
      const file = join(dir, name);
      let mtime: number;
      try {
        mtime = statSync(file).mtimeMs;
      } catch {
        continue;
      }
      if (this.branchCommentsChecked.get(id) === mtime) continue;
      this.branchCommentsChecked.set(id, mtime);
      if (!ID_PATTERN.test(id) || !this.has(id)) continue;
      const raw = await readFile(file, 'utf8').catch(() => '');
      const hash = sha256(raw);
      if (!raw || this.readSeen()[id] === hash) continue;
      let incoming: CommentThread[];
      try {
        const v = JSON.parse(raw);
        incoming = (Array.isArray(v?.threads) ? v.threads : []).filter(validThread);
      } catch {
        continue;
      }
      // A thread started on a save this clone never had (it was made in the other clone).
      const versions = new Set<string>();
      for (const t of incoming) for (const v of [t.version, t.addressedIn, t.decision?.version]) if (v) versions.add(v);
      const unknown = new Set<string>();
      for (const v of versions) {
        const ok = /^[0-9a-f]{4,64}$/i.test(v) && (await this.git(['cat-file', '-e', `${v}^{commit}`]).then(() => true, () => false));
        if (!ok) unknown.add(v);
      }
      const before = JSON.stringify(await this.readComments(id));
      await this.updateComments(id, `Bring in comments on ${id} from the branch`, undefined, (threads, latest) => {
        const fix = (v?: string) => (v && unknown.has(v) ? latest : v);
        const mapped = incoming.map((t) => ({
          ...t,
          version: fix(t.version)!,
          ...(t.addressedIn ? { addressedIn: fix(t.addressedIn) } : {}),
          ...(t.decision ? { decision: { ...t.decision, ...(t.decision.version ? { version: fix(t.decision.version) } : {}) } } : {}),
        }));
        threads.splice(0, threads.length, ...mergeThreads(threads, mapped));
      }, { mirror: false });
      await this.markSeen(id, hash);
      if (JSON.stringify(await this.readComments(id)) !== before) changed.push(id);
    }
    return changed;
  }

  /** Writes exhibits/.comments/<id>.json for every exhibit with comments (`arteffect history export`). */
  async exportBranchComments(only?: string): Promise<string[]> {
    if (this.layout !== 'repo') throw new Error('Only exhibits in a git repo have a branch to carry comments');
    const ids = only ? [only] : await this.ids();
    const out: string[] = [];
    for (const id of ids) {
      this.mustHave(id);
      const threads = await this.readComments(id);
      if (!threads.length) continue;
      out.push(await this.writeBranchComments(id, threads));
    }
    return out;
  }

  private async writeBranchComments(id: string, threads: CommentThread[]): Promise<string> {
    const file = this.branchCommentsFile(id);
    const json = JSON.stringify({ exhibit: id, threads }, null, 2) + '\n';
    await mkdir(dirname(file), { recursive: true });
    const readme = join(dirname(file), 'README.md');
    if (!existsSync(readme)) await writeFile(readme, BRANCH_COMMENTS_README);
    if ((await readFile(file, 'utf8').catch(() => '')) !== json) await writeFile(file, json);
    await this.markSeen(id, sha256(json));
    this.branchCommentsChecked.set(id, statSync(file).mtimeMs);
    return file;
  }

  private async readComments(id: string): Promise<CommentThread[]> {
    try {
      const raw =
        this.layout === 'repo'
          ? await this.git(['show', `${this.ref}:${this.commentsRel(id)}`])
          : await this.readText(join(this.root, this.commentsRel(id)));
      return parseThreads(raw);
    } catch {
      return [];
    }
  }

  /**
   * Changes an exhibit's comment threads under the store lock and commits the
   * result. Comments are versioned with the store but are not exhibit versions.
   * In a repo they live only on the history ref, never in the working tree.
   */
  updateComments<T>(id: string, summary: string, provenance: Provenance | undefined, fn: (threads: CommentThread[], latestVersion: string) => T, opts: { log?: boolean; mirror?: boolean } = {}): Promise<T> {
    return this.locked(async () => {
      this.mustHave(id);
      await this.commitExternalEdits(id);
      const threads = await this.readComments(id);
      const before = structuredClone(threads);
      const version = await this.latestVersion(id);
      const result = fn(threads, version);
      const json = JSON.stringify({ threads }, null, 2) + '\n';
      if (this.layout === 'repo') {
        await this.commitToRef(id, summary, provenance, { exhibit: false, comments: json });
        if (this.commentsOnBranch && opts.mirror !== false) await this.writeBranchComments(id, threads);
      } else {
        await mkdir(join(this.root, 'comments'), { recursive: true });
        await writeFile(join(this.root, this.commentsRel(id)), json);
        await this.commit(id, summary, provenance, [this.commentsRel(id)]);
      }
      if (opts.log !== false) await this.logEvents(commentEvents(id, version, before, threads));
      return result;
    });
  }

  // ---- plans ---------------------------------------------------------------

  /** An exhibit's agent plans: placeholder frames for artboards being drafted (see plans.ts). Review state next to the event log, never committed. */
  plansFile(id: string): string {
    return join(this.gitDir, 'arteffect-plans', `${id}.json`);
  }

  async plans(id: string): Promise<Plan[]> {
    try {
      const v = JSON.parse(await readFile(this.plansFile(id), 'utf8'));
      return Array.isArray(v?.plans) ? v.plans : [];
    } catch {
      return [];
    }
  }

  /** Changes an exhibit's plans under the store lock and logs the events the change returns. */
  updatePlans<T>(id: string, fn: (plans: Plan[]) => { result: T; events: NewEvent[] }): Promise<T> {
    return this.locked(async () => {
      this.mustHave(id);
      const plans = await this.plans(id);
      const { result, events } = fn(plans);
      const file = this.plansFile(id);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify({ plans }, null, 2) + '\n');
      await this.logEvents(events);
      return result;
    });
  }

  /** Writes a full set of threads, e.g. when an exhibit moves in from another store. */
  importComments(id: string, threads: CommentThread[]): Promise<void> {
    if (!threads.length) return Promise.resolve();
    return this.updateComments(id, `Move comments for ${id}`, undefined, (existing) => {
      existing.splice(0, existing.length, ...threads);
    }, { log: false });
  }

  // ---- shared history (repo stores) ----------------------------------------

  /**
   * Folds in history fetched from teammates (refs/exhibits-remote/<remote>/history, see
   * `arteffect history share`). Fast-forwards when one side is behind. When both sides saved,
   * it records a merge: each exhibit keeps the side that changed it (this clone's when both
   * did, with the other side's versions still in History to restore), and comment threads
   * are combined. File contents are never merged line by line.
   */
  syncShared(): Promise<string[]> {
    if (this.layout !== 'repo') return Promise.resolve([]);
    return this.locked(async () => {
      const remotes = (await this.git(['for-each-ref', '--format=%(refname)', 'refs/exhibits-remote/'])).split('\n').filter((r) => r.endsWith('/history'));
      const merged: string[] = [];
      for (const remote of remotes) if (await this.integrate(remote)) merged.push(remote);
      return merged;
    });
  }

  private async integrate(remote: string): Promise<boolean> {
    const theirs = (await this.git(['rev-parse', remote])).trim();
    const ours = await this.historyHead();
    if (!ours) {
      await this.git(['update-ref', this.ref, theirs, '']);
      return true;
    }
    if (ours === theirs) return false;
    const base = (await this.git(['merge-base', ours, theirs]).catch(() => '')).trim();
    if (base === theirs) return false;
    const entry = async (commit: string, path: string) => {
      if (!commit) return '';
      return (await this.git(['rev-parse', '--verify', '--quiet', `${commit}:${path}`]).catch(() => '')).trim();
    };
    const top = async (commit: string, dir: string) =>
      (await this.git(['ls-tree', '--name-only', `${commit}:${dir}`]).catch(() => '')).split('\n').filter(Boolean);
    const index = await this.tempIndex();
    try {
      const env = { GIT_INDEX_FILE: index };
      await this.git(['read-tree', ours], { env });
      const ids = new Set([...(await top(ours, 'exhibits')), ...(await top(theirs, 'exhibits'))]);
      for (const id of ids) {
        const path = `exhibits/${id}`;
        const [o, t] = await Promise.all([entry(ours, path), entry(theirs, path)]);
        if (o === t) continue;
        // The files in exhibits/ are the truth (they travel with the branch). Take the other
        // side's tree only when the files here already match it (the branch was pulled), or
        // when this clone has never seen the exhibit. Either way both sides' saves stay in History.
        const here = this.folders().has(id) ? await this.workingTree(id) : '';
        if (here !== t && (o || here)) continue;
        await this.dropFromIndex(path, env);
        if (t) await this.git(['read-tree', `--prefix=${path}/`, t], { env });
      }
      const files = new Set([...(await top(ours, 'comments')), ...(await top(theirs, 'comments'))]);
      for (const f of files) {
        const path = `comments/${f}`;
        const [o, t] = await Promise.all([entry(ours, path), entry(theirs, path)]);
        if (!t || o === t) continue;
        const read = async (sha: string) => (sha ? (JSON.parse(await this.git(['cat-file', 'blob', sha])).threads ?? []) as CommentThread[] : []);
        const json = JSON.stringify({ threads: mergeThreads(await read(o), await read(t)) }, null, 2) + '\n';
        const sha = (await this.git(['hash-object', '-w', '--stdin'], { input: json })).trim();
        await this.git(['update-index', '--add', '--cacheinfo', `100644,${sha},${path}`], { env });
      }
      const tree = (await this.git(['write-tree'], { env })).trim();
      if (base === ours && tree === (await this.git(['rev-parse', `${theirs}^{tree}`])).trim()) {
        await this.git(['update-ref', this.ref, theirs, ours]);
        return true;
      }
      const name = remote.split('/')[2] ?? 'a teammate';
      const commit = (await this.git(['commit-tree', tree, '-p', ours, '-p', theirs, '-m', `Merge exhibit history from ${name}`])).trim();
      await this.git(['update-ref', this.ref, commit, ours]);
      return true;
    } finally {
      await rm(index, { force: true });
    }
  }

  // ---- internals ---------------------------------------------------------

  private mustHave(id: string) {
    if (!this.has(id)) throw new NotFoundError(`No exhibit with id ${id} in the ${this.kind} store`, 'exhibit', id);
  }

  private async latestVersion(id: string): Promise<string> {
    const v = (await this.historyHead()) ? (await this.git(['log', '-1', '--format=%H', this.ref, '--', this.rel(id)])).trim() : '';
    if (!v) throw new NotFoundError(`Exhibit ${id} has no history`, 'exhibit', id);
    return v;
  }

  /** Resolves a full or abbreviated version to a full commit id that touched this exhibit. */
  private async resolveVersion(id: string, version: string): Promise<string> {
    if (!/^[0-9a-f]{4,64}$/i.test(version)) throw new Error(`Invalid version "${version}"`);
    let full: string;
    try {
      full = (await this.git(['rev-parse', '--verify', '--quiet', `${version}^{commit}`])).trim();
    } catch {
      throw new NotFoundError(`Unknown version ${version}`, 'version', id);
    }
    const touched = (await this.git(['log', '--full-history', '--format=%H', this.ref, '--', this.rel(id)])).split('\n');
    if (!touched.includes(full)) throw new NotFoundError(`Version ${version} is not a version of ${id}`, 'version', id);
    return full;
  }

  /**
   * Records edits someone made to the files by hand (or an exhibit another tool added to
   * exhibits/ on its own), so versions stay honest.
   */
  private async commitExternalEdits(id: string) {
    if (this.layout === 'repo') {
      const known = (await this.git(['rev-parse', '--verify', '--quiet', `${this.ref}:${this.rel(id)}`]).catch(() => '')).trim();
      if (!known) {
        await this.commitToRef(id, `Add ${id} (made outside arteffect)`, { agent: 'external' });
        return;
      }
      const here = await this.workingTree(id);
      if (!here || here === known) return;
      // A checkout, pull or teammate's version can bring back files some earlier save had.
      const versions = (await this.git(['log', '--full-history', '--no-merges', '-n50', '--format=%H', this.ref, '--', this.rel(id)])).split('\n').filter(Boolean);
      // Look up all tree ids together, in newest-first order, without reading the file contents.
      const input = versions.map((v) => `${v}:${this.rel(id)}\n`).join('');
      const trees = await this.git(['cat-file', '--batch-check=%(objectname)'], { input });
      const match = versions[trees.split('\n').indexOf(here)];
      await this.commitToRef(id, match ? `Files match ${match.slice(0, 12)} again (checkout or pull)` : 'Edit outside arteffect', { agent: 'external' });
      return;
    }
    const status = (await this.git(['status', '--porcelain', '--', this.rel(id)])).trim();
    if (status) await this.commit(id, 'Edit outside arteffect', { agent: 'external' });
  }

  private async writeExhibit(id: string, manifest: Manifest, files: Record<string, FileContent>) {
    let dir = this.dir(id);
    if (this.layout === 'repo' && !this.folders().has(id)) {
      await this.ensureRepoFolder();
      dir = join(this.exhibitsDir, this.freeFolder(manifest.name));
    }
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    for (const [p, content] of Object.entries(files)) {
      const target = join(dir, p);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    await writeFile(join(dir, MANIFEST_FILE), JSON.stringify(manifest, null, 2) + '\n');
  }

  /** A folder name for a new exhibit: its name as a slug, numbered if taken. */
  private freeFolder(name: string): string {
    const base = slugify(name);
    for (let n = 1; ; n++) {
      const candidate = n === 1 ? base : `${base}-${n}`;
      if (!existsSync(join(this.exhibitsDir, candidate))) return candidate;
    }
  }

  /** Creates exhibits/ with its README the first time a repo gets an exhibit. */
  private async ensureRepoFolder() {
    await mkdir(this.exhibitsDir, { recursive: true });
    const readme = join(this.exhibitsDir, 'README.md');
    if (!existsSync(readme)) await writeFile(readme, REPO_README);
  }

  /** Commits the exhibit's folder. Returns false if nothing changed. */
  private async commit(id: string, summary: string, provenance?: Provenance, paths: string[] = [this.rel(id)], fold = false): Promise<boolean> {
    if (this.layout === 'repo') return this.commitToRef(id, summary, provenance, { fold });
    await this.git(['add', '-A', '--', ...paths]);
    const staged = (await this.git(['diff', '--cached', '--name-only', '--', ...paths])).trim();
    if (!staged) return false;
    await this.git(['commit', '--quiet', ...(fold ? ['--amend', '--date=now'] : []), '-m', await this.message(id, summary, provenance), '--', ...paths]);
    return true;
  }

  /**
   * Whether a save can replace the newest commit instead of adding one: that commit is this
   * exhibit's latest version, has the same author and summary, has no other parent history to
   * lose (it isn't a merge), and was made within the window.
   */
  private async foldable(id: string, version: string, summary: string, provenance: Provenance | undefined, withinMs: number): Promise<boolean> {
    if (!provenance?.agent) return false;
    const head = await this.historyHead();
    if (!head || head !== version) return false;
    const raw = await this.git(['log', '-1', `--format=%ct${FIELD}%P${FIELD}%B`, head]).catch(() => '');
    const [ct, parents = '', body = ''] = raw.split(FIELD);
    if (parents.trim().split(/\s+/).filter(Boolean).length > 1) return false;
    if (Date.now() - Number(ct) * 1000 > withinMs) return false;
    return body.trim() === (await this.message(id, summary, provenance)).trim();
  }

  private async message(id: string, summary: string, provenance?: Provenance): Promise<string> {
    const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
    const trailers = [`Arteffect-Exhibit: ${id}`];
    if (provenance?.agent) trailers.push(`Arteffect-Agent: ${oneLine(provenance.agent)}`);
    if (provenance?.model) trailers.push(`Arteffect-Model: ${oneLine(provenance.model)}`);
    if (provenance?.task) trailers.push(`Arteffect-Task: ${oneLine(provenance.task).slice(0, 500)}`);
    if (this.layout === 'repo') {
      const branch = (await this.git(['symbolic-ref', '--short', '-q', 'HEAD']).catch(() => '')).trim();
      if (branch) trailers.push(`Arteffect-Branch: ${branch}`);
    }
    return `${oneLine(summary).slice(0, 200)}\n\n${trailers.join('\n')}`;
  }

  private tempIndex(): Promise<string> {
    return Promise.resolve(join(tmpdir(), `arteffect-index-${process.pid}-${Math.random().toString(16).slice(2)}`));
  }

  /**
   * Records a save on the history ref with git plumbing: the exhibit's files (as they are
   * in exhibits/<folder>/, stored under exhibits/<id>/) and, if given, its comments. Uses a
   * private index, so the repo's own index, branch and working tree are left alone.
   * Returns false if nothing changed.
   */
  private async commitToRef(id: string, summary: string, provenance: Provenance | undefined, opts: { exhibit?: boolean; comments?: string; fold?: boolean } = {}): Promise<boolean> {
    const head = await this.historyHead();
    // Folding: the new commit takes the place of the head, on the head's own parent.
    const parent = opts.fold && head ? (await this.git(['rev-parse', '--verify', '--quiet', `${head}^`]).catch(() => '')).trim() : head;
    const from = opts.fold ? head : parent;
    const index = await this.tempIndex();
    const env = { GIT_INDEX_FILE: index };
    try {
      if (from) await this.git(['read-tree', from], { env });
      if (opts.exhibit !== false) {
        const path = this.rel(id);
        await this.dropFromIndex(path, env);
        await this.stageFolder(id, env);
      }
      if (opts.comments !== undefined) {
        const sha = (await this.git(['hash-object', '-w', '--stdin'], { input: opts.comments })).trim();
        await this.git(['update-index', '--add', '--cacheinfo', `100644,${sha},${this.commentsRel(id)}`], { env });
      }
      const tree = (await this.git(['write-tree'], { env })).trim();
      if (from && tree === (await this.git(['rev-parse', `${from}^{tree}`])).trim()) return false;
      const msg = await this.message(id, summary, provenance);
      const commit = (await this.git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-F', '-'], { input: msg })).trim();
      await this.git(['update-ref', '-m', 'arteffect save', this.ref, commit, head]);
      return true;
    } finally {
      await rm(index, { force: true });
    }
  }

  /** Adds an exhibit's files, as they are in its folder, to a private index under exhibits/<id>/. */
  private async stageFolder(id: string, env: Record<string, string>) {
    const dir = this.folders().has(id) ? this.dir(id) : undefined;
    const files = dir ? await listFiles(dir) : [];
    if (!files.length) return;
    const shas = (await this.git(['hash-object', '-w', '--no-filters', '--stdin-paths'], { input: files.map((f) => join(dir!, f)).join('\n') + '\n' }))
      .trim()
      .split('\n');
    const info = files.map((f, i) => `100644 ${shas[i]}\t${this.rel(id)}/${f}`).join('\n') + '\n';
    await this.git(['update-index', '--add', '--index-info'], { env, input: info });
  }

  /** The git tree id of an exhibit's folder as it is now. */
  private async workingTree(id: string): Promise<string> {
    const index = await this.tempIndex();
    const env = { GIT_INDEX_FILE: index };
    try {
      await this.stageFolder(id, env);
      return (await this.git(['write-tree', `--prefix=${this.rel(id)}/`], { env }).catch(() => '')).trim();
    } finally {
      await rm(index, { force: true });
    }
  }

  /** Removes everything under `path` from a private index (git rm would compare it with the repo's HEAD). */
  private async dropFromIndex(path: string, env: Record<string, string>) {
    const listed = await this.git(['ls-files', '-z', '--', path], { env });
    if (listed) await this.git(['update-index', '--force-remove', '-z', '--stdin'], { env, input: listed });
  }

  /** Serializes writes within this process and across processes sharing the store. */
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const lock = this.layout === 'repo' ? join(this.gitDir, 'arteffect.lock') : join(this.root, '.lock');
      const release = await acquireFileLock(lock);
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

/** Every file under `dir`, as sorted relative paths with forward slashes (OS clutter skipped). */
async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (d: string, prefix: string) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (e.name === '.DS_Store' || e.name === 'Thumbs.db' || e.name === '.git') continue;
      if (e.isDirectory()) await walk(join(d, e.name), prefix + e.name + '/');
      else if (e.isFile()) out.push(prefix + e.name);
    }
  };
  await walk(dir, '');
  return out.sort();
}

function parseThreads(raw?: string): CommentThread[] {
  if (!raw) return [];
  try {
    const threads = JSON.parse(raw)?.threads;
    return Array.isArray(threads) ? threads : [];
  } catch {
    return [];
  }
}

function validThread(t: unknown): t is CommentThread {
  const v = t as CommentThread;
  return !!v && typeof v === 'object' && typeof v.id === 'string' && typeof v.status === 'string' && typeof v.createdAt === 'string' && typeof v.updatedAt === 'string' &&
    Array.isArray(v.messages) && v.messages.length > 0 && v.messages.every((m) => m && typeof m.id === 'string' && typeof m.body === 'string' && typeof m.at === 'string' && m.author && typeof m.author.name === 'string');
}

/** The README in exhibits/.comments/. */
export const BRANCH_COMMENTS_README = `# Exhibit comments on this branch

Comment threads on the exhibits in this folder's parent, one \`<exhibit id>.json\` each.
They are written by agents that can push only their branch (cloud and CI sessions), so their
review questions reach the people who open the exhibits. arteffect folds them into each
clone's exhibit history the next time it opens the repo; editing them by hand isn't needed.
`;

/** Two clones' threads on one exhibit, combined: every thread and message from both sides. */
export function mergeThreads(a: CommentThread[], b: CommentThread[]): CommentThread[] {
  const byId = new Map<string, CommentThread>();
  for (const t of [...a, ...b]) {
    const prev = byId.get(t.id);
    if (!prev) {
      byId.set(t.id, { ...t, messages: [...t.messages] });
      continue;
    }
    const seen = new Set(prev.messages.map((m) => m.id));
    const messages = [...prev.messages, ...t.messages.filter((m) => !seen.has(m.id))].sort((x, y) => x.at.localeCompare(y.at));
    const newer = t.updatedAt > prev.updatedAt ? t : prev;
    byId.set(t.id, { ...newer, messages, createdAt: prev.createdAt < t.createdAt ? prev.createdAt : t.createdAt });
  }
  return [...byId.values()].sort((x, y) => x.createdAt.localeCompare(y.createdAt));
}

/** The README written into a repo's exhibits/ folder: for people browsing the repo, and for agents. */
export const REPO_README = `# Exhibits

This folder holds exhibits: pages, dashboards, documents, diagrams, data and 3D models made
for this project, often by coding agents, and kept here so they can be reviewed and versioned
with the code.

Each exhibit is one folder with an \`exhibit.json\` manifest:

\`\`\`
exhibits/
  launch-dashboard/
    exhibit.json      # {"specVersion": "0.1", "id": "launch-dashboard-3f2a1c", "name": "Launch dashboard", "type": "html", "entry": "index.html"}
    index.html
\`\`\`

For agents: make new exhibits here, one folder each, with a manifest that has a stable \`id\`
(lowercase letters, digits and dashes), a \`name\`, a \`type\` (html, markdown, svg, data,
canvas, cad or mermaid) and the \`entry\` file to show. Edit an exhibit's files in place;
don't rename its id. Comments and per-save history are kept outside this folder.

Spec: https://github.com/chasetherapper/arteffect/blob/main/docs/exhibits-folder.md
`;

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

/**
 * The type a reader may act on: the stored type only when it is known and carries a schema
 * version this build understands. Anything else (no type, an unknown type, a missing or
 * newer schema, or a thread imported from elsewhere) is a plain "comment".
 */
export function commentType(t: Pick<CommentThread, 'type' | 'schema'>): CommentType {
  if (!t.type || !COMMENT_TYPES.includes(t.type)) return 'comment';
  return t.schema === `${t.type}@${COMMENT_SCHEMA_VERSION}` ? t.type : 'comment';
}
