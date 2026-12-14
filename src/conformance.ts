import { existsSync, statSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import { canonical } from './repos.js';
import { gitIn } from './git.js';
import { CAD_FORMATS, FORMAT_INFO, formatFromPath } from './kinds.js';
import { ID_PATTERN, MANIFEST_FILE, ManifestSchema, parseCanvas, SPEC_VERSION } from './manifest.js';
import { COMMENT_SCHEMA_VERSION, COMMENT_SEVERITIES, COMMENT_TYPES, HISTORY_REF, REPO_FOLDER } from './store.js';

/**
 * The conformance kit: an executable check of the open exhibits/ format
 * (docs/exhibits-folder.md), so any tool that reads or writes exhibits can test what it
 * wrote against the spec, without going through arteffect's store.
 *
 * It checks what is on disk and in git, never what arteffect would do with it:
 * - every exhibit folder's exhibit.json (fields, file paths, the format worked out from
 *   the entry when `type` is left out, canvas boards, 3D entries, unique ids);
 * - comment threads (`comments/<id>.json`), typed threads included;
 * - the history ref: its tree layout, each save's `Arteffect-Exhibit` trailer, and that
 *   every version a thread names is a save in that history.
 *
 * Errors break the spec. Warnings are allowed by it but likely mistakes.
 */

export interface ConformanceIssue {
  level: 'error' | 'warning';
  /** Where: a path relative to the checked folder, or `<ref>:<path>` inside history. */
  where: string;
  message: string;
}

export interface ConformanceReport {
  /** The folder checked, absolute. */
  root: string;
  /**
   * What was found there:
   * - `repo`: a git repo with an exhibits/ folder (history on refs/exhibits/history);
   * - `store`: a store with its own history folder (the home store, or a repo's old .arteffect/);
   * - `folder`: an exhibits/ folder (or a folder of exhibit folders) with no history to check;
   * - `comments`: a single comment threads file.
   */
  layout: 'repo' | 'store' | 'folder' | 'comments';
  exhibits: number;
  threads: number;
  /** Saves found in the history, 0 when there is none. */
  saves: number;
  /** The history ref that was checked, if any. */
  history?: string;
  issues: ConformanceIssue[];
  /** No errors (warnings are allowed). */
  ok: boolean;
}

/** Where one check reports to. */
type Report = (level: ConformanceIssue['level'], message: string) => void;

// ---- exhibit.json -----------------------------------------------------------

/** Problems with a relative file path inside an exhibit, or undefined when it is fine. */
export function filePathProblem(path: string): string | undefined {
  if (!path) return 'is empty';
  if (path.includes('\\')) return 'must use "/", not "\\"';
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) return 'must be relative';
  const parts = path.split('/');
  if (parts.some((s) => s === '..')) return 'must not contain ".."';
  if (parts.some((s) => s === '' || s === '.')) return 'must be normalized (no empty or "." parts)';
  return undefined;
}

/**
 * Checks one exhibit.json against the spec, given the paths of the files in its folder
 * (relative, with "/"). Returns the manifest's id when it has a usable one.
 */
export function checkManifest(raw: unknown, files: readonly string[], report: Report): { id?: string; format?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    report('error', `${MANIFEST_FILE} must be a JSON object`);
    return {};
  }
  const m = raw as Record<string, unknown>;
  const parsed = ManifestSchema.safeParse(m);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path.length ? issue.path.join('.') : '(manifest)';
      let message = issue.message;
      if (field === 'specVersion') message = `must be "${SPEC_VERSION}"${m.specVersion === undefined ? ' (missing)' : `, got ${JSON.stringify(m.specVersion)}`}`;
      else if (field === 'id' && typeof m.id === 'string') message = 'must be lowercase letters, digits and dashes, start with a letter or digit, and be at most 64 characters';
      else if (issue.code === 'invalid_type' && m[field] === undefined && issue.path.length === 1) message = 'is required';
      report('error', `${field}: ${message}`);
    }
  }
  const id = typeof m.id === 'string' && ID_PATTERN.test(m.id) ? m.id : undefined;
  const have = new Set(files);
  const entry = typeof m.entry === 'string' ? m.entry : undefined;

  // Every path the manifest names must be a clean relative path to a file that is there.
  const named: Array<[string, unknown]> = [['entry', m.entry]];
  if (m.source !== undefined) named.push(['source', m.source]);
  if (m.data && typeof m.data === 'object') for (const [k, v] of Object.entries(m.data)) named.push([`data.${k}`, v]);
  if (Array.isArray(m.dataSources)) m.dataSources.forEach((s, i) => named.push([`dataSources.${i}.file`, (s as { file?: unknown })?.file]));
  const seenSources = new Set<string>();
  for (const [field, value] of named) {
    if (typeof value !== 'string' || !value) continue; // the schema already reported it
    const problem = filePathProblem(value);
    if (problem) report('error', `${field}: "${value}" ${problem}`);
    else if (value === MANIFEST_FILE) report('error', `${field}: can't be ${MANIFEST_FILE}`);
    else if (!have.has(value)) report('error', `${field}: file "${value}" is missing`);
    if (field.startsWith('dataSources.')) {
      if (seenSources.has(value)) report('error', `${field}: two data sources fill "${value}"`);
      seenSources.add(value);
    }
  }

  // The format: `type` when given, else worked out from the entry's file name.
  const declared = typeof m.type === 'string' && m.type in FORMAT_INFO ? m.type : undefined;
  const inferred = entry ? formatFromPath(entry) : undefined;
  if (m.type === undefined && entry && !inferred) {
    report('error', `type: missing, and the entry "${entry}" doesn't say its format (use a known extension, or set type)`);
  }
  if (declared && inferred && declared !== inferred) {
    report('warning', `type: "${declared}" but the entry "${entry}" looks like ${inferred}`);
  }
  const format = declared ?? (m.type === undefined ? inferred : undefined);
  if (format === 'cad' && entry) {
    const e = entry.split('.').pop()?.toLowerCase() ?? '';
    if (!CAD_FORMATS.includes(e)) report('error', `entry: a 3D exhibit's entry must be one of ${CAD_FORMATS.map((f) => '.' + f).join(', ')}`);
  }
  return { id, format };
}

async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (d: string, prefix: string) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (e.isDirectory()) await walk(join(d, e.name), `${prefix}${e.name}/`);
      else if (e.isFile()) out.push(prefix + e.name);
    }
  };
  await walk(dir, '');
  return out.sort();
}

/**
 * Checks a folder of exhibit folders (an exhibits/ folder). Each direct child holding an
 * exhibit.json is an exhibit; everything else is ignored, as the spec says.
 * `byId`: folders must be named by their exhibit's id (stores with their own history).
 */
async function checkExhibitsFolder(dir: string, rel: string, byId: boolean, issues: ConformanceIssue[]): Promise<string[]> {
  const ids: string[] = [];
  const owner = new Map<string, string>();
  let entries: string[];
  try {
    entries = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort();
  } catch {
    return ids;
  }
  for (const folder of entries) {
    const where = `${rel}${folder}/${MANIFEST_FILE}`;
    const report: Report = (level, message) => issues.push({ level, where, message });
    const file = join(dir, folder, MANIFEST_FILE);
    if (!existsSync(file)) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(file, 'utf8'));
    } catch (err) {
      report('error', `not valid JSON: ${(err as Error).message}`);
      continue;
    }
    const files = (await listFiles(join(dir, folder))).filter((f) => f !== MANIFEST_FILE);
    const { id, format } = checkManifest(raw, files, report);
    if (format === 'canvas' && typeof (raw as { entry?: unknown }).entry === 'string') {
      const entry = (raw as { entry: string }).entry;
      if (files.includes(entry)) {
        try {
          parseCanvas(await readFile(join(dir, folder, entry), 'utf8'), Object.fromEntries(files.map((f) => [f, true])));
        } catch (err) {
          issues.push({ level: 'error', where: `${rel}${folder}/${entry}`, message: canvasMessage(err) });
        }
      }
    }
    if (!id) continue;
    const other = owner.get(id);
    if (other) report('error', `id: "${id}" is also the id of ${rel}${other}/; ids must be unique`);
    else owner.set(id, folder);
    if (byId && folder !== id) report('error', `id: "${id}" but the folder is named "${folder}" (in a store, an exhibit's folder is its id)`);
    ids.push(id);
  }
  return ids;
}

function canvasMessage(err: unknown): string {
  const e = err as { issues?: Array<{ path: PropertyKey[]; message: string }>; message?: string };
  if (Array.isArray(e.issues)) return e.issues.map((i) => `${i.path.join('.') || 'canvas'}: ${i.message}`).join('; ');
  return e.message ?? String(err);
}

// ---- comment threads --------------------------------------------------------

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const HEX_ID = /^[0-9a-f]+$/;
const STATUSES = ['open', 'addressed', 'resolved'];
const EDIT_TYPES = ['proposal', 'fix', 'data-change'];

export interface ThreadContext {
  /** Files of the exhibit, for checking that a proposed edit points at one of them. */
  files?: readonly string[];
  /** Saves in the history, for checking the versions threads name. */
  versions?: ReadonlySet<string>;
  /** The history ref the versions come from, for messages. */
  ref?: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isTime = (v: unknown) => typeof v === 'string' && ISO_TIME.test(v) && !Number.isNaN(Date.parse(v));

function checkAuthor(a: unknown, field: string, report: Report) {
  if (!isObj(a)) return report('error', `${field}: must be {"kind", "name"}`);
  if (a.kind !== 'person' && a.kind !== 'agent') report('error', `${field}.kind: must be "person" or "agent"`);
  if (typeof a.name !== 'string' || !a.name) report('error', `${field}.name: must be a non-empty string`);
}

/**
 * Checks a comment threads file (`{"threads": [...]}`) against the spec. Returns how many
 * threads it holds. Unknown fields are fine: readers must ignore them.
 */
export function checkThreads(raw: unknown, report: Report, ctx: ThreadContext = {}): number {
  if (!isObj(raw) || !Array.isArray(raw.threads)) {
    report('error', 'must be a JSON object {"threads": [...]}');
    return 0;
  }
  const ids = new Set<string>();
  let previous = '';
  raw.threads.forEach((t: unknown, i: number) => {
    const at = (field: string) => `threads[${i}]${isObj(t) && typeof t.id === 'string' ? ` (${t.id})` : ''}${field ? '.' + field : ''}`;
    const err = (field: string, message: string) => report('error', `${at(field)}: ${message}`);
    const warn = (field: string, message: string) => report('warning', `${at(field)}: ${message}`);
    if (!isObj(t)) return err('', 'must be an object');

    if (typeof t.id !== 'string' || !HEX_ID.test(t.id)) err('id', 'must be a lowercase hex string');
    else if (ids.has(t.id)) err('id', 'is used by another thread on this exhibit');
    else ids.add(t.id);
    if (!STATUSES.includes(t.status as string)) err('status', `must be one of ${STATUSES.join(', ')}`);
    if (typeof t.version !== 'string' || !t.version) err('version', 'is required (the version the thread was started on)');
    for (const f of ['createdAt', 'updatedAt']) if (!isTime(t[f])) err(f, 'must be an ISO time');
    if (isTime(t.createdAt)) {
      if (previous && (t.createdAt as string) < previous) warn('createdAt', 'threads should be stored oldest first');
      previous = t.createdAt as string;
    }

    if (!Array.isArray(t.messages) || t.messages.length === 0) err('messages', 'must hold at least one message');
    else {
      const seen = new Set<string>();
      t.messages.forEach((msg: unknown, j: number) => {
        const f = `messages[${j}]`;
        if (!isObj(msg)) return err(f, 'must be an object');
        if (typeof msg.id !== 'string' || !msg.id) err(`${f}.id`, 'is required');
        else if (seen.has(msg.id)) err(`${f}.id`, 'is used by another message in this thread');
        else seen.add(msg.id);
        checkAuthor(msg.author, at(`${f}.author`), report);
        if (typeof msg.body !== 'string') err(`${f}.body`, 'must be a string');
        else if (j === 0 && !msg.body.trim()) err(`${f}.body`, 'the first message must say in words what the thread asks');
        if (!isTime(msg.at)) err(`${f}.at`, 'must be an ISO time');
      });
    }

    // Typed threads: a known type with its versioned schema, or none at all.
    const type = t.type;
    if (type !== undefined) {
      if (typeof type !== 'string' || !COMMENT_TYPES.includes(type as never)) err('type', `unknown type ${JSON.stringify(type)} (use ${COMMENT_TYPES.join(', ')})`);
      else if (type !== 'comment' && t.schema === undefined) err('schema', `a "${type}" thread must carry its schema, e.g. "${type}@${COMMENT_SCHEMA_VERSION}"`);
    }
    if (t.schema !== undefined) {
      const m = typeof t.schema === 'string' ? /^([a-z-]+)@(\d+)$/.exec(t.schema) : null;
      if (!m) err('schema', 'must be "<type>@<version>", e.g. "proposal@1"');
      else if (m[1] !== (type ?? 'comment')) err('schema', `names type "${m[1]}" but the thread's type is "${type ?? 'comment'}"`);
      else if (Number(m[2]) !== COMMENT_SCHEMA_VERSION) warn('schema', `version ${m[2]} is not one this checker knows (${COMMENT_SCHEMA_VERSION}); readers show it as a plain comment`);
    }
    if (t.severity !== undefined && !COMMENT_SEVERITIES.includes(t.severity as never)) err('severity', `must be one of ${COMMENT_SEVERITIES.join(', ')}`);
    if (t.target !== undefined && typeof t.target !== 'string') err('target', 'must be a string');

    if (t.proposal !== undefined) {
      const p = t.proposal;
      if (!EDIT_TYPES.includes((type as string) ?? '')) err('proposal', `only a ${EDIT_TYPES.join(', ')} thread can carry an edit (type is ${JSON.stringify(type ?? 'comment')})`);
      if (!isObj(p)) err('proposal', 'must be {"path", "oldText", "newText", "replaceAll"?}');
      else {
        for (const f of ['path', 'oldText', 'newText']) if (typeof p[f] !== 'string') err(`proposal.${f}`, 'must be a string');
        if (p.replaceAll !== undefined && typeof p.replaceAll !== 'boolean') err('proposal.replaceAll', 'must be true or false');
        const extra = Object.keys(p).filter((k) => !['path', 'oldText', 'newText', 'replaceAll'].includes(k));
        if (extra.length) err('proposal', `unknown field ${extra.join(', ')}`);
        if (typeof p.oldText === 'string' && p.oldText === p.newText) err('proposal', 'oldText and newText are the same');
        if (typeof p.path === 'string') {
          const problem = filePathProblem(p.path);
          if (problem) err('proposal.path', `"${p.path}" ${problem}`);
          else if (ctx.files && !ctx.files.includes(p.path)) err('proposal.path', `"${p.path}" is not a file of this exhibit`);
        }
      }
    }

    if (t.decision !== undefined) {
      const d = t.decision;
      if (!isObj(d)) err('decision', 'must be {"outcome", "by", "at", "version"?}');
      else {
        if (d.outcome !== 'approved' && d.outcome !== 'rejected') err('decision.outcome', 'must be "approved" or "rejected"');
        checkAuthor(d.by, at('decision.by'), report);
        if (!isTime(d.at)) err('decision.at', 'must be an ISO time');
        if (d.version !== undefined && typeof d.version !== 'string') err('decision.version', 'must be a version id');
      }
    }

    if (t.addressedIn !== undefined && typeof t.addressedIn !== 'string') err('addressedIn', 'must be a version id');
    if (t.anchor !== undefined) {
      const a = t.anchor;
      if (!isObj(a)) err('anchor', 'must be an object');
      else {
        for (const f of ['x', 'y']) if (a[f] !== undefined && (typeof a[f] !== 'number' || !Number.isFinite(a[f]))) err(`anchor.${f}`, 'must be a number (a fraction of the width or height)');
        if (a.element !== undefined && (!isObj(a.element) || typeof a.element.selector !== 'string')) err('anchor.element', 'must be an object with a "selector"');
        if (a.region !== undefined) {
          const r = a.region;
          const fr = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
          if (!isObj(r)) err('anchor.region', 'must be an object');
          else {
            for (const f of ['x', 'y']) if (!fr(r[f])) err(`anchor.region.${f}`, 'must be a number from 0 to 1 (a fraction of the image or page)');
            for (const f of ['w', 'h']) if (r[f] !== undefined && !fr(r[f])) err(`anchor.region.${f}`, 'must be a number from 0 to 1 (a fraction of the image or page)');
            if (r.page !== undefined && !(Number.isInteger(r.page) && (r.page as number) >= 1)) err('anchor.region.page', 'must be a page number, counted from 1');
            if (r.snapshot !== undefined && typeof r.snapshot !== 'string') err('anchor.region.snapshot', 'must be a file path');
          }
        }
      }
    }

    // Every version a thread names must be a save in the history.
    if (ctx.versions) {
      const named: Array<[string, unknown]> = [['version', t.version], ['addressedIn', t.addressedIn]];
      if (isObj(t.decision)) named.push(['decision.version', t.decision.version]);
      for (const [f, v] of named) {
        if (typeof v === 'string' && v && !ctx.versions.has(v)) err(f, `"${v}" is not a save in ${ctx.ref ?? 'the history'}`);
      }
    }
  });
  return raw.threads.length;
}

// ---- history ----------------------------------------------------------------

const FIELD = '\x1f';
const RECORD = '\x1e';

interface History {
  /** Runs git against the history. */
  git: (args: string[]) => Promise<string>;
  ref: string;
  /** What the ref is called in messages. */
  label: string;
  /** Top-level paths allowed in its tree besides exhibits/ and comments/. */
  extraTop: string[];
}

async function refExists(h: History): Promise<boolean> {
  try {
    await h.git(['rev-parse', '--verify', '--quiet', `${h.ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** Checks a history ref: tree layout, trailers, and comment threads. Returns [saves, threads]. */
async function checkHistory(h: History, issues: ConformanceIssue[]): Promise<{ saves: number; threads: number; exhibits: string[] }> {
  const at = (path: string) => `${h.label}:${path}`;
  const log = await h.git(['log', `--format=%H${FIELD}%P${FIELD}%(trailers:key=Arteffect-Exhibit,valueonly,separator=%x20)${RECORD}`, h.ref]);
  const versions = new Set<string>();
  let saves = 0;
  for (const rec of log.split(RECORD)) {
    const [sha, parents, exhibit] = rec.trim().split(FIELD).map((s) => (s ?? '').trim());
    if (!sha) continue;
    versions.add(sha);
    const parentCount = parents ? parents.split(' ').length : 0;
    if (parentCount > 1) continue; // merges of two clones' histories carry no trailer
    if (!exhibit) {
      // A store's first commit sets it up; every save after that names its exhibit.
      if (parentCount > 0) issues.push({ level: 'error', where: `${h.label}@${sha.slice(0, 12)}`, message: 'save has no Arteffect-Exhibit trailer' });
      continue;
    }
    saves++;
    if (!ID_PATTERN.test(exhibit)) issues.push({ level: 'error', where: `${h.label}@${sha.slice(0, 12)}`, message: `Arteffect-Exhibit trailer "${exhibit}" is not a valid exhibit id` });
  }

  const paths = (await h.git(['ls-tree', '-r', '--name-only', '-z', h.ref])).split('\0').filter(Boolean);
  const exhibitFiles = new Map<string, string[]>();
  const commentFiles: string[] = [];
  for (const p of paths) {
    const [top, second, ...rest] = p.split('/');
    if (top === 'exhibits' && second && rest.length) {
      if (!ID_PATTERN.test(second)) issues.push({ level: 'error', where: at(p), message: `exhibits/${second}/ is not keyed by a valid exhibit id` });
      exhibitFiles.set(second, [...(exhibitFiles.get(second) ?? []), rest.join('/')]);
    } else if (top === 'comments' && second && !rest.length && second.endsWith('.json')) {
      commentFiles.push(second.slice(0, -'.json'.length));
    } else if (!h.extraTop.includes(top)) {
      issues.push({ level: 'warning', where: at(p), message: 'not part of the history layout (exhibits/<id>/… and comments/<id>.json)' });
    }
  }

  for (const [id, files] of exhibitFiles) {
    const path = `exhibits/${id}/${MANIFEST_FILE}`;
    if (!files.includes(MANIFEST_FILE)) {
      issues.push({ level: 'error', where: at(`exhibits/${id}/`), message: `has no ${MANIFEST_FILE}` });
      continue;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(await h.git(['show', `${h.ref}:${path}`]));
    } catch {
      issues.push({ level: 'error', where: at(path), message: 'not valid JSON' });
      continue;
    }
    const mid = isObj(raw) ? raw.id : undefined;
    if (mid !== id) issues.push({ level: 'error', where: at(path), message: `id is ${JSON.stringify(mid)} but history keys it as "${id}" (history is keyed by id)` });
  }

  let threads = 0;
  for (const id of commentFiles) {
    const path = `comments/${id}.json`;
    const report: Report = (level, message) => issues.push({ level, where: at(path), message });
    if (!ID_PATTERN.test(id)) report('error', 'comments/<id>.json must be named by a valid exhibit id');
    let raw: unknown;
    try {
      raw = JSON.parse(await h.git(['show', `${h.ref}:${path}`]));
    } catch {
      report('error', 'not valid JSON');
      continue;
    }
    threads += checkThreads(raw, report, { files: exhibitFiles.get(id)?.filter((f) => f !== MANIFEST_FILE), versions, ref: h.label });
  }
  return { saves, threads, exhibits: [...exhibitFiles.keys()] };
}

// ---- entry points -------------------------------------------------------------

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

async function repoTop(dir: string): Promise<string | undefined> {
  try {
    return resolve((await gitIn(dir, ['rev-parse', '--show-toplevel'])).trim());
  } catch {
    return undefined;
  }
}

/**
 * Checks a folder against the exhibits/ format. `dir` can be:
 * - a git repo's top folder (its exhibits/ folder and refs/exhibits/history);
 * - a store with its own history folder (the home store, or a repo's .arteffect/);
 * - an exhibits/ folder, or any folder of exhibit folders (like examples/);
 * - a comment threads file (comments/<id>.json), checked on its own.
 */
export async function checkConformance(dir: string): Promise<ConformanceReport> {
  const root = resolve(dir);
  const issues: ConformanceIssue[] = [];
  const done = (r: Omit<ConformanceReport, 'root' | 'issues' | 'ok'>): ConformanceReport => ({ root, ...r, issues, ok: !issues.some((i) => i.level === 'error') });

  if (!existsSync(root)) throw new Error(`Nothing at ${root}`);
  if (!isDir(root)) {
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(root, 'utf8'));
    } catch (err) {
      issues.push({ level: 'error', where: basename(root), message: `not valid JSON: ${(err as Error).message}` });
      return done({ layout: 'comments', exhibits: 0, threads: 0, saves: 0 });
    }
    const threads = checkThreads(raw, (level, message) => issues.push({ level, where: basename(root), message }));
    return done({ layout: 'comments', exhibits: 0, threads, saves: 0 });
  }

  // A store with its own history: <root>/history is its git dir, <root> its work tree.
  const storeRoot = existsSync(join(root, 'history', 'HEAD')) ? root : existsSync(join(root, '.arteffect', 'history', 'HEAD')) && !isDir(join(root, REPO_FOLDER)) ? join(root, '.arteffect') : undefined;
  if (storeRoot) {
    const prefix = storeRoot === root ? '' : '.arteffect/';
    const ids = await checkExhibitsFolder(join(storeRoot, 'exhibits'), `${prefix}exhibits/`, true, issues);
    const gitDir = join(storeRoot, 'history');
    const h: History = { git: (args) => gitIn(storeRoot, ['--git-dir', gitDir, '--work-tree', storeRoot, ...args]), ref: 'HEAD', label: `${prefix}history`, extraTop: ['.gitignore'] };
    if (!(await refExists(h))) return done({ layout: 'store', exhibits: ids.length, threads: 0, saves: 0 });
    const hist = await checkHistory(h, issues);
    return done({ layout: 'store', exhibits: ids.length, threads: hist.threads, saves: hist.saves, history: h.label });
  }

  // A git repo's top folder, or its exhibits/ folder.
  // Git reports the physical path even when the caller used a symlink.
  const physical = canonical(root);
  const top = await repoTop(physical);
  const repoRoot = top && (physical === join(top, REPO_FOLDER) || (physical === top && isDir(join(top, REPO_FOLDER)))) ? top : undefined;
  if (repoRoot) {
    const rel = relative(physical, join(repoRoot, REPO_FOLDER));
    const ids = await checkExhibitsFolder(join(repoRoot, REPO_FOLDER), rel ? `${rel}/` : '', false, issues);
    const h: History = { git: (args) => gitIn(repoRoot, args), ref: HISTORY_REF, label: HISTORY_REF, extraTop: [] };
    if (!(await refExists(h))) return done({ layout: 'repo', exhibits: ids.length, threads: 0, saves: 0 });
    const hist = await checkHistory(h, issues);
    return done({ layout: 'repo', exhibits: ids.length, threads: hist.threads, saves: hist.saves, history: HISTORY_REF });
  }

  // A plain folder: its exhibits/ folder if it has one, else the folder itself.
  const folder = isDir(join(root, REPO_FOLDER)) ? join(root, REPO_FOLDER) : root;
  const ids = await checkExhibitsFolder(folder, folder === root ? '' : `${REPO_FOLDER}/`, false, issues);
  if (!ids.length && !issues.length) issues.push({ level: 'warning', where: '.', message: `no exhibit folders found (a folder with an ${MANIFEST_FILE})` });
  return done({ layout: 'folder', exhibits: ids.length, threads: 0, saves: 0 });
}

/** A conformance report as text: one line per issue, then a summary. */
export function formatConformance(r: ConformanceReport): string {
  const lines = r.issues.map((i) => `${i.level === 'error' ? 'error  ' : 'warning'} ${i.where}: ${i.message}`);
  const errors = r.issues.filter((i) => i.level === 'error').length;
  const warnings = r.issues.length - errors;
  const found = [`${r.exhibits} exhibit${r.exhibits === 1 ? '' : 's'}`];
  if (r.history || r.layout === 'comments') found.push(`${r.threads} comment thread${r.threads === 1 ? '' : 's'}`);
  if (r.history) found.push(`${r.saves} save${r.saves === 1 ? '' : 's'} on ${r.history}`);
  const verdict = r.ok ? `Conforms to exhibits/ format ${SPEC_VERSION}` : `Does not conform to exhibits/ format ${SPEC_VERSION}`;
  const tally = [errors && `${errors} error${errors === 1 ? '' : 's'}`, warnings && `${warnings} warning${warnings === 1 ? '' : 's'}`].filter(Boolean).join(', ');
  return [...lines, ...(lines.length ? [''] : []), `${verdict} (${r.layout}: ${found.join(', ')}${tally ? `; ${tally}` : ''})`].join('\n');
}

/**
 * Test helper: checks `dir` and throws with every error when it doesn't conform. Other
 * tools can call it from their own test suites on what they wrote:
 *
 *     import { assertConformance } from 'arteffect';
 *     await assertConformance(repoDir);
 */
export async function assertConformance(dir: string, opts: { warnings?: boolean } = {}): Promise<ConformanceReport> {
  const r = await checkConformance(dir);
  const bad = r.issues.filter((i) => i.level === 'error' || opts.warnings);
  if (bad.length) throw new Error(`${dir} does not conform to the exhibits/ format:\n${bad.map((i) => `  ${i.level} ${i.where}: ${i.message}`).join('\n')}`);
  return r;
}
