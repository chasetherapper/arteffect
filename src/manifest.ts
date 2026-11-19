import { z } from 'zod';
import { CAD_FORMATS, FORMATS, FORMAT_INFO, formatFromPath, type ExhibitFormat } from './kinds.js';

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
    sourced.add(file);
  }
  if (manifest.type === 'canvas') parseCanvas(textOf(files[manifest.entry]), files);
  if (manifest.type === 'cad') {
    const ext = manifest.entry.split('.').pop()?.toLowerCase() ?? '';
    if (!CAD_FORMATS.includes(ext)) throw new Error(`A 3D exhibit's entry must be one of: ${CAD_FORMATS.map((f) => '.' + f).join(', ')}`);
  }
  return manifest;
}

// ---- canvas exhibits --------------------------------------------------------

const BoardId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);

export const ArtboardSchema = z.object({
  id: BoardId,
  name: z.string().min(1).max(200),
  file: z.string().min(1).describe('HTML file inside the exhibit that this artboard shows, e.g. "boards/home.html"'),
  x: z.number().finite().default(0),
  y: z.number().finite().default(0),
  width: z.number().finite().min(40).max(10000).default(1280),
  height: z.number().finite().min(40).max(10000).default(800),
  mode: z
    .enum(['static', 'interactive'])
    .optional()
    .describe('"static": a picture of a screen to compare and comment on; its own scripts don\'t run. "interactive" (the default): a live screen people click through.'),
});
export type Artboard = z.infer<typeof ArtboardSchema>;

export const CanvasPageSchema = z.object({
  id: BoardId,
  name: z.string().min(1).max(200),
  artboards: z.array(ArtboardSchema).max(500).default([]),
});

export const CanvasSchema = z.object({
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
      if (!(board.file in files)) throw new Error(`Artboard "${board.id}" points at missing file "${board.file}"`);
    }
  }
  return canvas;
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
