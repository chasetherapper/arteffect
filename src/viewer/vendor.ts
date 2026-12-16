import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The browser libraries the viewer serves on the content origin (three.js, the OpenCascade
 * WebAssembly build, mermaid, marked, pdf.js), so exhibits work offline and under the exhibit CSP.
 *
 * `npm run build` copies the allowed files into dist/vendor/<name>/ (scripts/vendor.mjs), so
 * the published package carries them and doesn't need these packages installed. Running from
 * a checkout without a build (tests, `tsx`), they're read from node_modules instead.
 */

export interface VendorPackage {
  /** npm package it comes from. */
  pkg: string;
  /** Walk up this many folders from the package's main file to reach the served root. */
  up: number;
  /** Only these paths (relative to the served root) are served and copied. */
  allowed: RegExp;
}

export const VENDOR: Record<string, VendorPackage> = {
  three: { pkg: 'three', up: 2, allowed: /^(build\/three\.(module|core)\.js|examples\/jsm\/(controls|loaders|libs|utils)\/[A-Za-z0-9_./-]+\.js)$/ }, // .../three/build/three.cjs
  occt: { pkg: 'occt-import-js', up: 1, allowed: /^occt-import-js\.(js|wasm)$/ }, // .../occt-import-js/dist/occt-import-js.js
  mermaid: { pkg: 'mermaid', up: 1, allowed: /^mermaid\.min\.js$/ }, // .../mermaid/dist/mermaid.core.mjs
  marked: { pkg: 'marked', up: 1, allowed: /^marked\.umd\.js$/ }, // .../marked/lib/marked.esm.js
  pdfjs: { pkg: 'pdfjs-dist', up: 2, allowed: /^build\/pdf(\.worker)?\.min\.mjs$/ }, // .../pdfjs-dist/build/pdf.mjs
};

const TYPES: Record<string, string> = { js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', wasm: 'application/wasm', woff2: 'font/woff2' };

/** dist/vendor, next to dist/viewer/ where this module is built to. */
export const BUNDLED_VENDOR_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'vendor');

const require = createRequire(import.meta.url);
const roots = new Map<string, string | undefined>();

/** Where a vendored package's files are read from: the bundled copy, else node_modules. */
export function vendorRoot(name: string): string | undefined {
  if (roots.has(name)) return roots.get(name);
  const v = VENDOR[name];
  let root: string | undefined;
  const bundled = join(BUNDLED_VENDOR_DIR, name);
  if (existsSync(bundled)) root = bundled;
  else {
    try {
      root = require.resolve(v.pkg);
      for (let i = 0; i < v.up; i++) root = dirname(root);
    } catch {
      root = undefined;
    }
  }
  roots.set(name, root);
  return root;
}

/** Reads a vendored viewer file, e.g. "three/build/three.module.js", or undefined if it isn't one. */
export async function vendorFile(path: string): Promise<{ body: Buffer; type: string } | undefined> {
  if (path.startsWith('page-editor/')) return pageEditorFile(path.slice('page-editor/'.length));
  const slash = path.indexOf('/');
  const name = path.slice(0, slash);
  const rest = normalize(path.slice(slash + 1));
  if (!Object.hasOwn(VENDOR, name) || rest.includes('..') || !VENDOR[name].allowed.test(rest)) return undefined;
  const root = vendorRoot(name);
  if (!root) return undefined;
  try {
    return { body: await readFile(join(root, rest)), type: TYPES[rest.split('.').pop() ?? ''] ?? 'application/octet-stream' };
  } catch {
    return undefined;
  }
}

/**
 * The Markdown page editor and its fonts (see page-editor-build.ts): from dist/vendor/page-editor
 * after a build, else bundled from the source on first use and kept in memory.
 */
let editorBundle: Promise<string> | undefined;
async function pageEditorFile(rest: string): Promise<{ body: Buffer; type: string } | undefined> {
  const font = /^fonts\/([a-z-]+\.woff2)$/.exec(rest)?.[1];
  if (rest !== 'editor.js' && !font) return undefined;
  const built = join(BUNDLED_VENDOR_DIR, 'page-editor', rest);
  try {
    return { body: await readFile(built), type: TYPES[rest.split('.').pop() ?? ''] };
  } catch {
    // Not built: work it out from the source and node_modules.
  }
  const { bundlePageEditor, fontSource } = await import('./page-editor-build.js');
  try {
    if (font) {
      const src = fontSource(font);
      return src ? { body: await readFile(src), type: TYPES.woff2 } : undefined;
    }
    editorBundle ??= bundlePageEditor();
    return { body: Buffer.from(await editorBundle), type: TYPES.js };
  } catch {
    editorBundle = undefined;
    return undefined;
  }
}
