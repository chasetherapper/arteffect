import { z } from 'zod';

/** Version of the artifact.json format this package reads and writes. */
export const SPEC_VERSION = '0.1';

/** Artifact ids are lowercase slugs, unique across every store. */
export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const ArtifactTypeSchema = z.enum(['html', 'markdown', 'svg', 'data']);
export type ArtifactType = z.infer<typeof ArtifactTypeSchema>;

/** Default entry file for each artifact type. */
export const DEFAULT_ENTRY: Record<ArtifactType, string> = {
  html: 'index.html',
  markdown: 'index.md',
  svg: 'index.svg',
  data: 'data.json',
};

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
    .describe('Hosts the rendered artifact may load from or call, e.g. "cdn.jsdelivr.net". Empty means no network.'),
});

export const ManifestSchema = z.object({
  specVersion: z.literal(SPEC_VERSION),
  id: z.string().regex(ID_PATTERN),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  type: ArtifactTypeSchema,
  entry: z.string().min(1),
  data: z
    .record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]*$/), z.string())
    .optional()
    .describe('Named static data files the page reads, e.g. {"sales": "data/sales.json"}'),
  permissions: PermissionsSchema.optional(),
  tags: z.array(z.string().min(1).max(50)).max(50).optional(),
  provenance: z
    .object({ createdBy: ProvenanceSchema.optional(), updatedBy: ProvenanceSchema.optional() })
    .optional(),
});
export type Manifest = z.infer<typeof ManifestSchema>;

export const MANIFEST_FILE = 'artifact.json';

/**
 * Checks that a file path inside an artifact is relative, normalized and stays
 * inside the artifact folder. Returns the normalized path or throws.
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
export function validateManifest(input: unknown, files: Record<string, string>): Manifest {
  const manifest = ManifestSchema.parse(input);
  if (!(manifest.entry in files)) throw new Error(`Entry file "${manifest.entry}" is missing`);
  for (const [name, path] of Object.entries(manifest.data ?? {})) {
    if (!(path in files)) throw new Error(`Data binding "${name}" points at missing file "${path}"`);
  }
  return manifest;
}

/** Turns a display name into an id: a slug plus a short random suffix. */
export function makeId(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  const suffix = Math.random().toString(16).slice(2, 8).padEnd(6, '0');
  return `${slug || 'artifact'}-${suffix}`;
}
