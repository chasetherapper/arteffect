import { parseEvery } from './every.js';
import { z } from 'zod';
import { CAD_FORMATS, FORMATS, FORMAT_INFO, SLIDE_EXTENSIONS, formatFromPath, type ExhibitFormat } from './kinds.js';

/** Version of the exhibit.json format this package reads and writes. */
export const SPEC_VERSION = '0.1';

/** Exhibit ids are lowercase slugs, unique across every store. */
export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** An exhibit's file format, stored as `type`. See kinds.ts for how formats group into kinds. */
export const ExhibitTypeSchema = z.enum(FORMATS);
export type ExhibitType = ExhibitFormat;

/** Default entry file for each format. */
export const DEFAULT_ENTRY: Record<ExhibitType, string> = Object.fromEntries(FORMATS.map((f) => [f, FORMAT_INFO[f].defaultEntry])) as Record<ExhibitType, string>;

export { CAD_FORMATS };

export const ProvenanceSchema = z.object({
  agent: z.string().max(200).optional().describe('The agent or client that made the change, e.g. "claude-code"'),
  model: z.string().max(200).optional().describe('The model that made the change'),
  task: z.string().max(2000).optional().describe('The prompt or task the change came from'),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const PermissionsSchema = z.object({
  network: z
    .array(z.string().max(253))
    .max(50)
    .default([])
    .describe('Hosts the rendered exhibit may load from or call, e.g. "cdn.jsdelivr.net". Empty means no network.'),
});

/**
 * Where a data file's numbers come from: an MCP tool the agent calls to refresh it. The
 * viewer never calls it; when someone asks for fresh data the agent calls the tool and
 * saves the file as a new version.
 */
export const DataSourceSchema = z.object({
  file: z.string().min(1).describe('The data file this source fills, e.g. "data/issues.json"'),
  server: z.string().min(1).max(200).describe('The MCP server to call, as the agent knows it, e.g. "linear"'),
  tool: z.string().min(1).max(200).describe('The tool on that server, e.g. "list_issues"'),
  arguments: z.record(z.string(), z.unknown()).optional().describe('Arguments to pass to the tool'),
  instructions: z
    .string()
    .max(2000)
    .optional()
    .describe('How to turn the tool\'s result into the file, e.g. "count open issues by state, as [{state, count}]"'),
  every: z
    .string()
    .regex(/^(open|\d+(\.\d+)?\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hours?))$/i, 'an interval like "30s", "1m", "5m" or "open"')
    .optional()
    .describe('Keep the file live: arteffect itself calls the tool this often while the dashboard is open ("30s", "1m", "5m", at least 10s; "open" = once each time it is opened) and the page gets the tool\'s answer as is (its structuredContent, or its text as JSON). Needs the server in Settings › Connections under the same name. Leave out to have an agent refresh the file on request instead.'),
});
export type DataSource = z.infer<typeof DataSourceSchema>;

export const ManifestSchema = z.object({
  specVersion: z.literal(SPEC_VERSION),
  id: z.string().regex(ID_PATTERN),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  type: ExhibitTypeSchema.optional().describe('The entry file\'s format. Optional: when left out it is worked out from the entry file name (.html, .md, .csv, .svg, .mmd, .png, .pdf, .step, canvas.json, ...).'),
  entry: z.string().min(1).describe('The file the viewer shows'),
  source: z
    .string()
    .min(1)
    .optional()
    .describe('For a model built from code: the script the entry is generated from, e.g. "model.py" (CadQuery) or "model.scad" (OpenSCAD). `arteffect build` runs it and saves the result.'),
  data: z
    .record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]*$/), z.string())
    .optional()
    .describe('Named static data files the page reads, e.g. {"sales": "data/sales.json"}'),
  dataSources: z
    .array(DataSourceSchema)
    .max(20)
    .optional()
    .describe('Live data: for each data file, the MCP tool an agent calls to refresh it. Refreshing saves the file as a new version.'),
  permissions: PermissionsSchema.optional(),
  tags: z.array(z.string().min(1).max(50)).max(50).optional(),
  provenance: z
    .object({ createdBy: ProvenanceSchema.optional(), updatedBy: ProvenanceSchema.optional() })
    .optional(),
});
/** A manifest as arteffect uses it: the format is always known (inferred when the file leaves it out). */
export type Manifest = z.infer<typeof ManifestSchema> & { type: ExhibitType };

/**
 * Fills in a manifest's format from its entry when the file leaves it out, so readers can
 * rely on `type`. Throws when the entry's format isn't one arteffect shows.
 */
export function withFormat<T extends { type?: ExhibitType; entry: string }>(m: T): T & { type: ExhibitType } {
  if (m.type) return m as T & { type: ExhibitType };
  const type = formatFromPath(m.entry);
  if (!type) throw new Error(`Can't tell the format of "${m.entry}"; set type in exhibit.json`);
  return { ...m, type };
}

export const MANIFEST_FILE = 'exhibit.json';

/**
 * A file's content: text, or bytes for binary files such as CAD models and images.
 * Text files stay strings so agents can read and edit them.
 */
export type FileContent = string | Uint8Array;

/** Reads bytes back as text when they are valid UTF-8 without NUL bytes, else keeps the bytes. */
export function decodeFile(bytes: Uint8Array): FileContent {
  if (bytes.includes(0)) return bytes;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return bytes;
  }
}

export function isBinary(content: FileContent): content is Uint8Array {
  return typeof content !== 'string';
}

/** Files for a JSON answer: text as is, binary files as a short note (agents read text). */
export function describeFiles(files: Record<string, FileContent>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [p, c] of Object.entries(files)) out[p] = isBinary(c) ? `<binary file, ${c.byteLength} bytes>` : c;
  return out;
}

/** A file as text, for readers that only take text (a binary file decodes lossily). */
export function textOf(content: FileContent | undefined): string {
  if (content === undefined) return '';
  return typeof content === 'string' ? content : Buffer.from(content).toString('utf8');
}


/**
 * Checks that a file path inside an exhibit is relative, normalized and stays
 * inside the exhibit folder. Returns the normalized path or throws.
 */
export function checkFilePath(path: string): string {
  const p = path.replace(/\\/g, '/');
  if (!p || p.startsWith('/') || /^[A-Za-z]:/.test(p)) throw new Error(`File path must be relative: ${path}`);
  const parts = p.split('/');
  if (parts.some((s) => s === '' || s === '.' || s === '..')) throw new Error(`Invalid file path: ${path}`);
  if (parts[0] === '.git') throw new Error(`Invalid file path: ${path}`);
  if (p === MANIFEST_FILE) throw new Error(`${MANIFEST_FILE} is managed by arteffect; change the manifest fields instead`);
  return p;
}

/** Validates a manifest and its relationship to the files it ships with. */
export function validateManifest(input: unknown, files: Record<string, FileContent>): Manifest {
  const manifest = withFormat(ManifestSchema.parse(input));
  if (!(manifest.entry in files)) throw new Error(`Entry file "${manifest.entry}" is missing`);
  if (manifest.source && !(manifest.source in files)) throw new Error(`Source file "${manifest.source}" is missing`);
  for (const [name, path] of Object.entries(manifest.data ?? {})) {
    if (!(path in files)) throw new Error(`Data binding "${name}" points at missing file "${path}"`);
  }
  const sourced = new Set<string>();
  for (const src of manifest.dataSources ?? []) {
    const file = checkFilePath(src.file);
    if (file !== src.file) throw new Error(`Data source file "${src.file}" should be written "${file}"`);
    if (!(file in files)) throw new Error(`Data source points at missing file "${file}"`);
    if (sourced.has(file)) throw new Error(`Two data sources fill "${file}"`);
    if (src.every !== undefined && parseEvery(src.every) === undefined) throw new Error(`Data source "${file}": every "${src.every}" must be "open" or from 10s to 24h, like "30s", "1m" or "5m"`);
    sourced.add(file);
  }
  if (manifest.type === 'canvas') parseCanvas(textOf(files[manifest.entry]), files);
  if (manifest.type === 'slides') {
    const ext = manifest.entry.split('.').pop()?.toLowerCase() ?? '';
    if (!SLIDE_EXTENSIONS.includes(ext)) throw new Error('A deck\'s entry must be Markdown (slides.md, --- between slides) or HTML (slides.html, one <section> per slide)');
  }
  if (manifest.type === 'cad') {
    const ext = manifest.entry.split('.').pop()?.toLowerCase() ?? '';
    if (!CAD_FORMATS.includes(ext)) throw new Error(`A 3D exhibit's entry must be one of: ${CAD_FORMATS.map((f) => '.' + f).join(', ')}`);
  }
  return manifest;
}

// ---- canvas exhibits --------------------------------------------------------

const BoardId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);

/** Controls the viewer draws above an artboard without any code in it. */
export const STOCK_CONTROLS = ['replay', 'pause', 'theme'] as const;
/** Controls the viewer adds to every artboard on its own; they can't be declared. */
export const VIEW_CONTROLS = ['interact', 'expand'] as const;
/** Icons a custom control can name. Anything else shows the control's label instead. */
export const CONTROL_ICONS = [
  'replay', 'play', 'pause', 'sun', 'moon', 'arrow-right', 'arrow-left', 'arrow-up', 'arrow-down', 'shuffle', 'grid',
  'eye', 'layers', 'maximize', 'reset', 'plus', 'minus', 'check', 'star', 'refresh', 'list', 'type', 'image', 'zap',
] as const;

const ControlId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
export const CustomControlSchema = z
  .object({
    id: ControlId.describe('What the artboard is told when the control is pressed, e.g. "next".'),
    label: z.string().min(1).max(60).describe('Shown as the tooltip, or as the button text when there is no icon.'),
    icon: z.string().max(40).optional().describe(`One of: ${CONTROL_ICONS.join(', ')}. Leave out to show the label.`),
    toggle: z.boolean().optional().describe('An on/off control. The artboard is sent true or false.'),
    options: z.array(z.string().min(1).max(40)).min(2).max(6).optional().describe('A small choice, e.g. ["Monthly", "Yearly"]. The artboard is sent the picked option; the first is the default.'),
  })
  .refine((c) => !(c.toggle && c.options), { message: 'A control is a toggle or has options, not both' })
  .refine((c) => !(STOCK_CONTROLS as readonly string[]).includes(c.id) && !(VIEW_CONTROLS as readonly string[]).includes(c.id), {
    message: `Control ids ${[...STOCK_CONTROLS, ...VIEW_CONTROLS].join(', ')} are built in; use the plain string for a stock control`,
  });
export const ControlSchema = z.union([z.enum(STOCK_CONTROLS), CustomControlSchema]);
export type Control = z.infer<typeof ControlSchema>;
const ControlsSchema = z
  .array(ControlSchema)
  .max(12)
  .describe('Controls the viewer draws in a small toolbar above the artboard. Stock: "replay" (reload it), "pause" (freeze its animations), "theme" (flip light/dark), which need no code in the artboard. Custom: {id, label, icon?, toggle?, options?}; the artboard handles them with window.arteffectControls = { id(value) {...} }.');

export const ArtboardSchema = z.object({
  id: BoardId,
  name: z.string().min(1).max(200),
  file: z.string().min(1).optional().describe('HTML file inside the exhibit that this artboard shows, e.g. "boards/home.html". A board has file or path, not both.'),
  path: z
    .string()
    .regex(/^\/[^\s]*$/, 'path is a route that starts with "/"')
    .max(2000)
    .optional()
    .describe('A live board: the route of the page\'s running app (canvas "app.url") that this artboard shows, e.g. "/settings". Its own scripts run, hot reload updates it in place, and comments point at its elements.'),
  steps: z
    .array(z.object({ click: z.string().min(1).max(200).describe('What to click: a button\'s or link\'s visible text (e.g. "New invoice"), or a CSS selector') }))
    .max(20)
    .optional()
    .describe('A live board only: clicks replayed, in order, each time its page loads, to reach what a URL alone can\'t (a tab, a dialog). Save them with "arteffect live save".'),
  x: z.number().finite().default(0),
  y: z.number().finite().default(0),
  width: z.number().finite().min(40).max(10000).default(1280),
  height: z.number().finite().min(40).max(10000).default(800),
  mode: z
    .enum(['static', 'interactive'])
    .optional()
    .describe('"static": a picture of a screen to compare and comment on; its own scripts don\'t run. "interactive" (the default): its scripts run, so it can animate and answer controls.'),
  interactive: z
    .boolean()
    .optional()
    .describe('Whether people use the board\'s content: buttons to press, fields to type in, links to follow. Leave it out and the viewer looks for those itself; set true when clicks are handled only from script (e.g. a canvas game), false to stop a board with incidental links being treated as usable. Controls don\'t make a board interactive. Ignored for "static" boards.'),
  controls: ControlsSchema.optional(),
});
export type Artboard = z.infer<typeof ArtboardSchema>;

export const NOTE_COLORS = ['butter', 'peach', 'rose', 'sage', 'sky', 'lilac'] as const;
/** A sticky note on a Board page: context people and agents leave on the canvas. Notes don't wake agents; comments do. */
export const NoteSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  text: z.string().max(2000),
  color: z.enum(NOTE_COLORS).optional().describe('Default "butter"'),
  on: BoardId.optional().describe('The artboard it is stuck to. Then x and y are from that board\'s top left, so it moves with the board.'),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().min(80).max(1200).optional().describe('Default 200; the height follows the text'),
  by: z.object({ kind: z.enum(['person', 'agent']), name: z.string().min(1).max(200) }).optional(),
  at: z.string().max(40).optional().describe('When the text last changed (ISO time)'),
});
export type Note = z.infer<typeof NoteSchema>;

/**
 * A picture on a Board page: a screenshot or reference image someone dropped or pasted, or an
 * agent placed. The file lives in the exhibit (images/...), so the board stays portable.
 */
export const CanvasImageSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  file: z.string().min(1).max(300).describe('The image file inside the exhibit, e.g. "images/hero-3f9a2c.png"'),
  name: z.string().max(200).optional().describe('What it is, e.g. the dropped file\'s name'),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().min(16).max(20000).describe('Shown width in canvas units'),
  height: z.number().finite().min(16).max(20000).describe('Shown height in canvas units (keeps the picture\'s aspect)'),
  size: z.tuple([z.number().int().positive(), z.number().int().positive()]).optional().describe('The picture\'s own size in pixels'),
  source: z.string().max(2000).optional().describe('Where it came from, e.g. the page it was dragged from'),
  by: z.object({ kind: z.enum(['person', 'agent']), name: z.string().min(1).max(200) }).optional(),
  at: z.string().max(40).optional().describe('When it was added (ISO time)'),
});
export type CanvasImage = z.infer<typeof CanvasImageSchema>;

export const CanvasPageSchema = z.object({
  id: BoardId,
  name: z.string().min(1).max(200),
  artboards: z.array(ArtboardSchema).max(500).default([]),
  controls: ControlsSchema.optional().describe('Controls for every artboard on this page that doesn\'t list its own.'),
  notes: z.array(NoteSchema).max(500).optional().describe('Sticky notes on this page, drawn over the canvas.'),
  images: z.array(CanvasImageSchema).max(500).optional().describe('Pictures on this page (screenshots, references), drawn on the canvas under the notes.'),
});

/** Only a dev server on this machine can be shown on a live board. */
export const LIVE_APP_URL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d{2,5}\/?$/;
export const LiveAppSchema = z.object({
  url: z.string().regex(LIVE_APP_URL, 'app.url is the dev server on this machine, e.g. "http://localhost:5173"').describe('The running app on this machine, e.g. "http://localhost:5173". Live boards show routes of it.'),
  start: z.string().min(1).max(500).optional().describe('The command that starts it, run from the repo root when someone presses Start dev server, e.g. "npm run dev".'),
});
export type LiveApp = z.infer<typeof LiveAppSchema>;

export const CanvasSchema = z.object({
  app: LiveAppSchema.optional().describe('The repo\'s running app, for live boards (artboards with "path" instead of "file").'),
  pages: z.array(CanvasPageSchema).min(1).max(100),
});
export type Canvas = z.infer<typeof CanvasSchema>;

/** Parses canvas.json and checks ids are unique and every artboard's file exists. */
export function parseCanvas(text: string, files: Record<string, unknown>): Canvas {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('canvas.json is not valid JSON');
  }
  const canvas = CanvasSchema.parse(raw);
  const pageIds = new Set<string>();
  const boardIds = new Set<string>();
  for (const page of canvas.pages) {
    if (pageIds.has(page.id)) throw new Error(`Duplicate page id "${page.id}" in canvas.json`);
    pageIds.add(page.id);
    for (const board of page.artboards) {
      if (boardIds.has(board.id)) throw new Error(`Duplicate artboard id "${board.id}" in canvas.json`);
      boardIds.add(board.id);
      if (board.steps && !board.path) throw new Error(`Artboard "${board.id}" has steps but no path; steps are for live boards`);
      if (board.file && board.path) throw new Error(`Artboard "${board.id}" has both "file" and "path"; a board shows a file or a live route, not both`);
      if (board.path) {
        if (!canvas.app) throw new Error(`Artboard "${board.id}" is a live board (path "${board.path}") but canvas.json has no "app" with the dev server's url`);
      } else if (!board.file) throw new Error(`Artboard "${board.id}" needs "file" (an HTML file in the exhibit) or "path" (a route of the canvas "app")`);
      else if (!(board.file in files)) throw new Error(`Artboard "${board.id}" points at missing file "${board.file}"`);
      checkControls(board.controls, `artboard "${board.id}"`);
    }
    checkControls(page.controls, `page "${page.id}"`);
    const noteIds = new Set<string>();
    for (const n of page.notes ?? []) {
      if (noteIds.has(n.id)) throw new Error(`Duplicate note id "${n.id}" on page "${page.id}"`);
      noteIds.add(n.id);
    }
    const imageIds = new Set<string>();
    for (const im of page.images ?? []) {
      if (imageIds.has(im.id)) throw new Error(`Duplicate image id "${im.id}" on page "${page.id}"`);
      imageIds.add(im.id);
    }
  }
  return canvas;
}

function checkControls(controls: Control[] | undefined, where: string): void {
  const seen = new Set<string>();
  for (const c of controls ?? []) {
    const id = typeof c === 'string' ? c : c.id;
    if (seen.has(id)) throw new Error(`Duplicate control "${id}" on ${where} in canvas.json`);
    seen.add(id);
  }
}

/** A display name as a readable folder name, e.g. "Launch dashboard" to "launch-dashboard". */
export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return slug || 'exhibit';
}

/** Turns a display name into an id: a slug plus a short random suffix. */
export function makeId(name: string): string {
  const suffix = Math.random().toString(16).slice(2, 8).padEnd(6, '0');
  return `${slugify(name)}-${suffix}`;
}
