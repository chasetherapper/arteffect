import { describe, expect, it } from 'vitest';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { ManifestSchema, validateManifest } from '../src/manifest.js';

const SCHEMA_PATH = join(import.meta.dirname, '..', 'schema', 'artifact.schema.json');

function generate() {
  const schema = z.toJSONSchema(ManifestSchema, { io: 'input' });
  return JSON.stringify(
    {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $id: 'https://github.com/chasetherapper/arteffect/blob/main/schema/artifact.schema.json',
      title: 'arteffect artifact manifest',
      description: 'The artifact.json file at the root of every arteffect artifact folder.',
      ...Object.fromEntries(Object.entries(schema).filter(([k]) => k !== '$schema')),
    },
    null,
    2,
  ) + '\n';
}

describe('artifact.json schema', () => {
  it('matches the manifest types (run with UPDATE_SCHEMA=1 to regenerate)', async () => {
    const expected = generate();
    if (process.env.UPDATE_SCHEMA) await writeFile(SCHEMA_PATH, expected);
    expect(await readFile(SCHEMA_PATH, 'utf8')).toBe(expected);
  });

  it('accepts every example artifact', async () => {
    const root = join(import.meta.dirname, '..', 'examples');
    const dirs = await readdir(root);
    expect(dirs.length).toBeGreaterThanOrEqual(3);
    for (const d of dirs) {
      const manifest = JSON.parse(await readFile(join(root, d, 'artifact.json'), 'utf8'));
      const files: Record<string, string> = {};
      for (const f of await readdir(join(root, d), { recursive: true, withFileTypes: true })) {
        if (f.isFile() && f.name !== 'artifact.json') {
          const rel = join(f.parentPath, f.name).slice(join(root, d).length + 1).replace(/\\/g, '/');
          files[rel] = await readFile(join(f.parentPath, f.name), 'utf8');
        }
      }
      expect(() => validateManifest(manifest, files), d).not.toThrow();
    }
  });
});
