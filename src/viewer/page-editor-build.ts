import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The Markdown page editor (src/viewer/page-editor/editor.mjs, tiptap) is one browser file,
 * bundled with esbuild, plus the fonts Pages use. `npm run build` writes them to
 * dist/vendor/page-editor/ (scripts/page-editor.mjs); a checkout without a build bundles
 * them on first use instead (see vendor.ts).
 */

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

/** The editor's source: next to this file in src/, or the checkout's src/ when this runs from dist/. */
export function pageEditorEntry(): string | undefined {
  for (const p of [join(here, 'page-editor', 'editor.mjs'), join(here, '..', '..', 'src', 'viewer', 'page-editor', 'editor.mjs')]) if (existsSync(p)) return p;
  return undefined;
}

/** Fonts Pages are set in, by the name they're served at. */
export const PAGE_FONTS: Record<string, [pkg: string, file: string]> = {
  'inter.woff2': ['@fontsource-variable/inter', 'files/inter-latin-wght-normal.woff2'],
  'inter-italic.woff2': ['@fontsource-variable/inter', 'files/inter-latin-wght-italic.woff2'],
  'mono.woff2': ['@fontsource-variable/jetbrains-mono', 'files/jetbrains-mono-latin-wght-normal.woff2'],
};

/** Where a font's file is in node_modules, if the package is installed. */
export function fontSource(name: string): string | undefined {
  const f = PAGE_FONTS[name];
  if (!f) return undefined;
  try {
    return join(dirname(require.resolve(`${f[0]}/package.json`)), f[1]);
  } catch {
    return undefined;
  }
}

/** A package's own folder, found from its main file (some packages don't export package.json). */
function packageRoot(pkg: string): string | undefined {
  let dir: string;
  try { dir = dirname(require.resolve(pkg)); } catch { return undefined; }
  for (;;) {
    try { if (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name === pkg) return dir; } catch { /* keep looking */ }
    if (dirname(dir) === dir) return undefined;
    dir = dirname(dir);
  }
}

/** Bundles the editor to one minified script. */
export async function bundlePageEditor(): Promise<string> {
  const entry = pageEditorEntry();
  if (!entry) throw new Error('The page editor source is missing');
  const esbuild = await import('esbuild');
  const out = await esbuild.build({ entryPoints: [entry], bundle: true, minify: true, format: 'iife', target: ['es2020', 'safari15'], write: false, legalComments: 'none', logLevel: 'silent' });
  return out.outputFiles[0].text;
}

/** Writes the bundle, fonts and licenses into a folder (dist/vendor/page-editor at build time). */
export async function writePageEditor(dir: string): Promise<void> {
  const { writeFileSync } = await import('node:fs');
  mkdirSync(join(dir, 'fonts'), { recursive: true });
  writeFileSync(join(dir, 'editor.js'), await bundlePageEditor());
  for (const name of Object.keys(PAGE_FONTS)) {
    const src = fontSource(name);
    if (!src) throw new Error(`Can't find ${PAGE_FONTS[name][0]}; run npm install first.`);
    copyFileSync(src, join(dir, 'fonts', name));
  }
  for (const [pkg, as] of [['@tiptap/core', 'LICENSE-tiptap.md'], ['@fontsource-variable/inter', 'LICENSE-inter'], ['@fontsource-variable/jetbrains-mono', 'LICENSE-jetbrains-mono']]) {
    const root = packageRoot(pkg);
    if (!root) continue;
    const lic = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((f) => join(root, f)).find((f) => existsSync(f));
    if (lic) copyFileSync(lic, join(dir, as));
  }
}
