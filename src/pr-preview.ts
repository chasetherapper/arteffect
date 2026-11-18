import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { exportCanvas, screenshot } from './export.js';
import { gitIn, gitInBytes } from './git.js';
import { MANIFEST_FILE } from './manifest.js';
import { diffImages, decodePng, encodePng } from './png.js';
import { REPO_FOLDER } from './store.js';
import { startViewer } from './viewer/server.js';
import { Workspace } from './workspace.js';

/**
 * PR previews: for a pull request that touches exhibits/, draw each changed exhibit as it
 * was on the base and as it is on the head, diff the two images, and post (or update) one
 * comment on the PR with all three. Used by the GitHub Action in action.yml.
 *
 * Exhibits are drawn the way the viewer shows them: each side's files are copied into a
 * throwaway repo, served by the viewer's own content server (same sandbox and content
 * security policy), and screenshotted by a headless Chrome-family browser.
 */

export const COMMENT_MARKER = '<!-- arteffect-pr-preview -->';

export type ChangeStatus = 'added' | 'removed' | 'changed';

export interface ExhibitSide {
  /** The exhibit's folder under exhibits/. */
  folder: string;
  files: Record<string, Uint8Array>;
  /** exhibit.json, parsed (unvalidated: a broken manifest is something to show, not crash on). */
  manifest: { id?: string; name?: string; type?: string; entry?: string };
}

export interface ExhibitChange {
  folder: string;
  status: ChangeStatus;
  before?: ExhibitSide;
  after?: ExhibitSide;
}

const dec = new TextDecoder();

/** Exhibit folders (direct children of exhibits/) with any file changed between two revisions. */
export async function changedExhibits(repo: string, base: string, head: string): Promise<ExhibitChange[]> {
  const out = await gitIn(repo, ['diff', '--name-only', '-z', '--no-renames', base, head, '--', `${REPO_FOLDER}/`]);
  const folders = new Set<string>();
  for (const path of out.split('\0').filter(Boolean)) {
    const parts = path.split('/');
    if (parts.length >= 3 && parts[0] === REPO_FOLDER) folders.add(parts[1]);
  }
  const changes: ExhibitChange[] = [];
  for (const folder of [...folders].sort()) {
    const before = await readExhibitAt(repo, base, folder);
    const after = await readExhibitAt(repo, head, folder);
    // Not an exhibit on either side (no exhibit.json): rule 1 of the folder convention says ignore it.
    if (!before && !after) continue;
    changes.push({ folder, status: !before ? 'added' : !after ? 'removed' : 'changed', before, after });
  }
  return changes;
}

/** An exhibit folder's files at a revision, or undefined when it has no exhibit.json there. */
export async function readExhibitAt(repo: string, rev: string, folder: string): Promise<ExhibitSide | undefined> {
  const prefix = `${REPO_FOLDER}/${folder}/`;
  const list = await gitIn(repo, ['ls-tree', '-r', '-z', '--name-only', rev, '--', prefix]).catch(() => '');
  const paths = list.split('\0').filter(Boolean);
  if (!paths.includes(prefix + MANIFEST_FILE)) return undefined;
  const files: Record<string, Uint8Array> = {};
  for (const p of paths) files[p.slice(prefix.length)] = new Uint8Array(await gitInBytes(repo, ['cat-file', 'blob', `${rev}:${p}`]));
  let manifest: ExhibitSide['manifest'] = {};
  try {
    const parsed = JSON.parse(dec.decode(files[MANIFEST_FILE]));
    if (parsed && typeof parsed === 'object') manifest = parsed;
  } catch {
    // Shown as a render error below.
  }
  return { folder, files, manifest };
}

export interface RenderedSide {
  png?: Buffer;
  /** Why this side could not be drawn. */
  error?: string;
}

export interface PreviewItem {
  folder: string;
  status: ChangeStatus;
  name: string;
  type: string;
  before?: RenderedSide;
  after?: RenderedSide;
  diff?: { png: Buffer; ratio: number; sizeChanged: boolean };
}

export interface RenderOptions {
  /** Viewport for page exhibits (default 1280x800). */
  width?: number;
  height?: number;
  browser?: string;
}

/**
 * Draws one side (before or after) of each change. All exhibits for a side go into one
 * throwaway repo so a single viewer serves them.
 */
async function renderSide(sides: ExhibitSide[], opts: RenderOptions): Promise<Map<string, RenderedSide>> {
  const results = new Map<string, RenderedSide>();
  if (!sides.length) return results;
  const dir = await mkdtemp(join(tmpdir(), 'arteffect-preview-'));
  const prevHome = process.env.ARTEFFECT_HOME, prevConfig = process.env.ARTEFFECT_CONFIG;
  try {
    // A private, empty home store and config, so nothing on the machine leaks into the render.
    process.env.ARTEFFECT_HOME = join(dir, 'home');
    process.env.ARTEFFECT_CONFIG = join(dir, 'config.json');
    const repo = join(dir, 'repo');
    await mkdir(repo, { recursive: true });
    await gitIn(repo, ['init', '--quiet']);
    for (const side of sides) {
      for (const [path, bytes] of Object.entries(side.files)) {
        const dest = join(repo, REPO_FOLDER, side.folder, path);
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, bytes);
      }
    }
    const ws = await Workspace.open({ repoPath: repo });
    const known = new Set((await ws.list()).map((s) => s.id));
    const viewer = await startViewer(ws, { port: 0, contentPort: 0 });
    try {
      for (const side of sides) {
        const id = side.manifest.id;
        try {
          if (!id || !known.has(id)) throw new Error(`exhibits/${side.folder} is not a valid exhibit (check ${MANIFEST_FILE})`);
          const snap = await ws.read(id);
          let png: Buffer;
          if (snap.manifest.type === 'canvas') {
            png = (await exportCanvas(snap, { scale: 1, browser: opts.browser })).png;
          } else {
            const url = `${viewer.contentOrigin}/a/${encodeURIComponent(id)}/${snap.version}/`;
            png = await screenshot(url, { width: opts.width ?? 1280, height: opts.height ?? 800, browser: opts.browser, settle: snap.manifest.type === 'cad' ? 8000 : 4000 });
          }
          results.set(side.folder, { png });
        } catch (err) {
          results.set(side.folder, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    } finally {
      await viewer.close();
    }
  } finally {
    if (prevHome === undefined) delete process.env.ARTEFFECT_HOME; else process.env.ARTEFFECT_HOME = prevHome;
    if (prevConfig === undefined) delete process.env.ARTEFFECT_CONFIG; else process.env.ARTEFFECT_CONFIG = prevConfig;
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  return results;
}

/** Draws before, after and a visual diff for each change. */
export async function renderChanges(changes: ExhibitChange[], opts: RenderOptions = {}): Promise<PreviewItem[]> {
  const before = await renderSide(changes.flatMap((c) => (c.before ? [c.before] : [])), opts);
  const after = await renderSide(changes.flatMap((c) => (c.after ? [c.after] : [])), opts);
  return changes.map((c) => {
    const m = (c.after ?? c.before)!.manifest;
    const item: PreviewItem = {
      folder: c.folder,
      status: c.status,
      name: typeof m.name === 'string' && m.name ? m.name : c.folder,
      type: typeof m.type === 'string' ? m.type : 'unknown',
      before: c.before ? before.get(c.folder) : undefined,
      after: c.after ? after.get(c.folder) : undefined,
    };
    if (item.before?.png && item.after?.png) {
      try {
        const a = decodePng(item.before.png), b = decodePng(item.after.png);
        const d = diffImages(a, b);
        item.diff = { png: encodePng(d.image), ratio: d.ratio, sizeChanged: a.width !== b.width || a.height !== b.height };
      } catch (err) {
        item.after = { ...item.after, error: `Could not diff the images: ${err instanceof Error ? err.message : err}` };
      }
    }
    return item;
  });
}

/** The image files a preview needs, by a path that is unique per PR and head commit. */
export function previewFiles(items: PreviewItem[], dir: string): Record<string, Buffer> {
  const files: Record<string, Buffer> = {};
  for (const it of items) {
    const base = `${dir}/${safeSegment(it.folder)}`;
    if (it.before?.png) files[`${base}-before.png`] = it.before.png;
    if (it.after?.png) files[`${base}-after.png`] = it.after.png;
    if (it.diff) files[`${base}-diff.png`] = it.diff.png;
  }
  return files;
}

function safeSegment(s: string) {
  return s.replace(/[^A-Za-z0-9._-]+/g, '-') || 'exhibit';
}

const mdEsc = (s: string) => s.replace(/[\\`*_[\]<>|]/g, (c) => '\\' + c);

export interface CommentContext {
  /** Head commit the preview was drawn at. */
  head: string;
  /** Turns a path from previewFiles() into an image URL. */
  url: (path: string) => string;
  /** The same dir passed to previewFiles(). */
  dir: string;
}

/** The PR comment: one section per changed exhibit, before | after | diff. */
export function commentBody(items: PreviewItem[], ctx: CommentContext): string {
  const lines = [COMMENT_MARKER, `### Exhibit preview`, ''];
  if (!items.length) {
    lines.push(`No exhibits changed as of ${ctx.head.slice(0, 7)}.`);
    return lines.join('\n');
  }
  const counts = { added: 0, changed: 0, removed: 0 };
  for (const it of items) counts[it.status]++;
  const summary = (['changed', 'added', 'removed'] as const).filter((k) => counts[k]).map((k) => `${counts[k]} ${k}`).join(', ');
  lines.push(`${items.length} exhibit${items.length === 1 ? '' : 's'} in this PR (${summary}), drawn at ${ctx.head.slice(0, 7)}.`, '');
  const files = previewFiles(items, ctx.dir);
  const img = (path: string, alt: string) => (path in files ? `<img src="${ctx.url(path)}" alt="${alt}" width="100%">` : '');
  for (const it of items) {
    const base = `${ctx.dir}/${safeSegment(it.folder)}`;
    const change = it.status === 'changed' && it.diff
      ? it.diff.ratio === 0 ? 'no visible change' : `${formatRatio(it.diff.ratio)} of pixels changed${it.diff.sizeChanged ? ', size changed' : ''}`
      : it.status;
    lines.push(`#### ${mdEsc(it.name)}`, '', `\`exhibits/${it.folder}\` · ${it.type} · ${change}`, '');
    const cell = (side: RenderedSide | undefined, path: string, alt: string, absent: string) =>
      !side ? `_${absent}_` : side.png ? img(path, alt) : `⚠️ Could not draw: ${mdEsc(side.error ?? 'unknown error')}`;
    const before = cell(it.before, `${base}-before.png`, 'Before', 'new exhibit');
    const after = cell(it.after, `${base}-after.png`, 'After', 'removed');
    if (it.diff) {
      lines.push('| Before | After | Diff |', '| --- | --- | --- |', `| ${before} | ${after} | ${img(`${base}-diff.png`, 'Diff')} |`);
    } else {
      lines.push('| Before | After |', '| --- | --- |', `| ${before} | ${after} |`);
    }
    if (it.after?.error && it.after.png) lines.push('', `⚠️ ${mdEsc(it.after.error)}`);
    lines.push('');
  }
  lines.push('<sub>Diff: changed pixels in magenta over a faded copy of the new version. Updated on every push by the arteffect PR preview action.</sub>');
  return lines.join('\n');
}

function formatRatio(r: number) {
  const pct = r * 100;
  return pct < 0.1 ? '<0.1%' : `${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%`;
}

// ---- publishing images --------------------------------------------------------------

/**
 * Commits files onto a branch that is never checked out (e.g. arteffect-previews) and
 * pushes it, so the comment can show the images. Built with git plumbing and a private
 * index, so the checkout's index, branches and working tree are not touched. Retries when
 * another run pushed first. Returns the commit id.
 */
export async function pushPreviewFiles(repo: string, files: Record<string, Buffer>, opts: { remote?: string; branch: string; message: string }): Promise<string> {
  const remote = opts.remote ?? 'origin';
  const ref = `refs/heads/${opts.branch}`;
  // gitIn's stdin is text, so the images go to git through temp files.
  const dir = await mkdtemp(join(tmpdir(), 'arteffect-blobs-'));
  try {
    const blobs: [string, string][] = [];
    let n = 0;
    for (const [path, bytes] of Object.entries(files)) {
      const tmp = join(dir, `${n++}.png`);
      await writeFile(tmp, bytes);
      blobs.push([path, (await gitIn(repo, ['hash-object', '-w', '--', tmp])).trim()]);
    }
    const index = join(dir, 'index');
    for (let attempt = 0; attempt < 4; attempt++) {
      const tracking = `refs/arteffect-preview/${opts.branch}`;
      await gitIn(repo, ['fetch', '--quiet', '--no-tags', remote, `+${ref}:${tracking}`]).catch(() => '');
      const parent = (await gitIn(repo, ['rev-parse', '--verify', '--quiet', `${tracking}^{commit}`]).catch(() => '')).trim();
      const env = { GIT_INDEX_FILE: index };
      await rm(index, { force: true });
      if (parent) await gitIn(repo, ['read-tree', parent], { env });
      for (const [path, sha] of blobs) await gitIn(repo, ['update-index', '--add', '--cacheinfo', `100644,${sha},${path}`], { env });
      const tree = (await gitIn(repo, ['write-tree'], { env })).trim();
      const commit = (await gitIn(repo, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', opts.message])).trim();
      try {
        await gitIn(repo, ['push', '--quiet', remote, `${commit}:${ref}`]);
        return commit;
      } catch (err) {
        if (attempt === 3) throw err;
      }
    }
    throw new Error('unreachable');
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ---- the PR comment -----------------------------------------------------------------

export interface GitHubContext {
  /** owner/name */
  repo: string;
  pr: number;
  token: string;
  /** Default https://api.github.com ($GITHUB_API_URL on Actions). */
  api?: string;
  fetch?: typeof fetch;
}

async function gh(ctx: GitHubContext, method: string, path: string, body?: unknown): Promise<any> {
  const res = await (ctx.fetch ?? fetch)(`${ctx.api ?? 'https://api.github.com'}${path}`, {
    method,
    headers: { authorization: `Bearer ${ctx.token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`GitHub ${method} ${path} failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : res.json();
}

/** The preview comment already on the PR, if any. */
export async function findPreviewComment(ctx: GitHubContext): Promise<{ id: number } | undefined> {
  for (let page = 1; page <= 50; page++) {
    const comments: { id: number; body?: string }[] = await gh(ctx, 'GET', `/repos/${ctx.repo}/issues/${ctx.pr}/comments?per_page=100&page=${page}`);
    const found = comments.find((c) => c.body?.includes(COMMENT_MARKER));
    if (found) return { id: found.id };
    if (comments.length < 100) return undefined;
  }
  return undefined;
}

/**
 * Posts the preview comment, or edits the one already there, so each push updates one
 * comment instead of adding another. With no exhibit changes, nothing is posted, and an
 * earlier comment is updated to say so.
 */
export async function upsertComment(ctx: GitHubContext, body: string, hasChanges: boolean): Promise<'created' | 'updated' | 'none'> {
  const existing = await findPreviewComment(ctx);
  if (existing) {
    await gh(ctx, 'PATCH', `/repos/${ctx.repo}/issues/comments/${existing.id}`, { body });
    return 'updated';
  }
  if (!hasChanges) return 'none';
  await gh(ctx, 'POST', `/repos/${ctx.repo}/issues/${ctx.pr}/comments`, { body });
  return 'created';
}
