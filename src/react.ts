import { createRequire } from 'node:module';
import { dirname, posix } from 'node:path';
import { build, type Loader, type Message, type Plugin } from 'esbuild';
import { textOf, type FileContent } from './manifest.js';

/**
 * React exhibits: an App.jsx (or any .jsx/.tsx entry) shown as a Page.
 *
 * The viewer bundles the entry with esbuild, in memory, into one HTML page: the exhibit's
 * own files plus React and React DOM from arteffect's own dependencies, all inline. So it
 * needs no network, no npm install and no CDN, and it runs under the same exhibit CSP as an
 * HTML page. The entry's default export is mounted into #root; an entry with no default
 * export is run as is (it can call createRoot itself).
 *
 * Only react and react-dom (and their subpaths) can be imported from outside the exhibit.
 */

export class ReactBuildError extends Error {
  constructor(readonly errors: string[]) {
    super(errors.join('\n\n'));
  }
}

const require = createRequire(import.meta.url);
const packageDir = (pkg: string) => dirname(require.resolve(`${pkg}/package.json`));
const ALLOWED = /^(react|react-dom)(\/.*)?$/;
/** A folder that sees react and react-dom: arteffect's own node_modules. */
const REACT_DIR = dirname(dirname(packageDir('react')));

const LOADERS: Record<string, Loader> = { js: 'jsx', mjs: 'jsx', jsx: 'jsx', ts: 'ts', mts: 'ts', tsx: 'tsx', css: 'css', json: 'json', svg: 'text', txt: 'text', md: 'text' };
const ext = (p: string) => p.split('.').pop()!.toLowerCase();
const MOUNT = '__arteffect_mount__.jsx';

/** Turns an esbuild message into "App.jsx:3:10: Expected ")" but found "}"" plus the line. */
function describe(m: Message): string {
  const at = m.location ? `${m.location.file.replace(/^exhibit:/, '')}:${m.location.line}:${m.location.column + 1}: ` : '';
  const line = m.location?.lineText ? `\n    ${m.location.lineText}\n    ${' '.repeat(m.location.column)}^` : '';
  return `${at}${m.text}${line}`;
}

/** Bundles a React entry and its imports into JS and CSS. Throws ReactBuildError with readable messages. */
export async function bundleReact(files: Record<string, FileContent>, entry: string): Promise<{ js: string; css: string }> {
  if (!(entry in files)) throw new ReactBuildError([`${entry} is missing`]);
  const exhibit: Plugin = {
    name: 'arteffect-exhibit',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (args.path === MOUNT) return { path: MOUNT, namespace: 'exhibit' };
        if (args.namespace !== 'exhibit') return undefined; // inside react itself
        // React comes from arteffect's own dependencies, never from the exhibit.
        if (ALLOWED.test(args.path)) return b.resolve(args.path, { kind: args.kind, resolveDir: REACT_DIR });
        if (!args.path.startsWith('.') && !args.path.startsWith('/')) {
          return { errors: [{ text: `Can't import "${args.path}": React exhibits can only import react, react-dom and the exhibit's own files` }] };
        }
        const base = posix.dirname(args.importer || entry);
        const p = posix.normalize(args.path.startsWith('/') ? args.path.slice(1) : posix.join(base, args.path));
        const candidates = [p, ...['.jsx', '.tsx', '.js', '.ts', '.mjs'].map((e) => p + e), ...['jsx', 'tsx', 'js', 'ts'].map((e) => `${p}/index.${e}`)];
        const hit = candidates.find((c) => c in files);
        if (!hit) return { errors: [{ text: `Can't find "${args.path}" in this exhibit` }] };
        return { path: hit, namespace: 'exhibit' };
      });
      b.onLoad({ filter: /.*/, namespace: 'exhibit' }, (args) => {
        if (args.path === MOUNT) {
          const spec = JSON.stringify('./' + entry);
          return {
            loader: 'jsx',
            resolveDir: '/',
            contents: `import * as Entry from ${spec};\nimport { createElement } from 'react';\nimport { createRoot } from 'react-dom/client';\nconst App = Entry.default;\nif (typeof App === 'function' || (App && typeof App === 'object' && App.$$typeof)) createRoot(document.getElementById('root')).render(createElement(App));\n`,
          };
        }
        const loader = LOADERS[ext(args.path)];
        if (!loader) return { errors: [{ text: `Can't import ${args.path}: use .jsx, .tsx, .js, .ts, .css or .json files` }] };
        const body = files[args.path];
        return { loader, contents: typeof body === 'string' ? body : loader === 'text' ? textOf(body) : body };
      });
    },
  };
  try {
    const out = await build({
      entryPoints: [MOUNT],
      bundle: true,
      write: false,
      outdir: '/out',
      format: 'iife',
      platform: 'browser',
      target: 'es2020',
      jsx: 'automatic',
      minify: true,
      legalComments: 'none',
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [exhibit],
    });
    const js = out.outputFiles.filter((f) => f.path.endsWith('.js')).map((f) => f.text).join('\n');
    const css = out.outputFiles.filter((f) => f.path.endsWith('.css')).map((f) => f.text).join('\n');
    return { js, css };
  } catch (err) {
    const errors = (err as { errors?: Message[] }).errors;
    if (errors?.length) throw new ReactBuildError(errors.map(describe));
    throw err;
  }
}

/** Keeps inline code from ending its own tag. */
const inline = (s: string, tag: 'script' | 'style') => s.replace(new RegExp(`</(${tag})`, 'gi'), '<\\/$1');
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The page a React exhibit renders as: one self-contained HTML file. */
export function reactPage(title: string, bundle: { js: string; css: string }): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>body{margin:0;font-family:system-ui,sans-serif}${inline(bundle.css, 'style')}</style></head><body><div id="root"></div><script>${inline(bundle.js, 'script')}</script></body></html>`;
}

/**
 * Shown instead of the exhibit when it doesn't compile. It also logs the error, so the render
 * check (exhibit_check) reports it as a console error.
 */
export function reactErrorPage(title: string, err: ReactBuildError): string {
  const text = err.errors.join('\n\n');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>
body{margin:0;padding:24px;font:14px/1.5 system-ui,sans-serif;background:#fff5f5;color:#3b0d0d}
h1{font-size:16px;margin:0 0 12px;color:#b00020}
pre{white-space:pre-wrap;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;background:#fff;border:1px solid #f0c0c0;border-radius:8px;padding:12px;overflow:auto}
@media (prefers-color-scheme: dark){body{background:#2a1215;color:#ffd7d7}h1{color:#ff8a8a}pre{background:#1c0b0d;border-color:#5a2a2e}}
</style></head><body><h1>This React exhibit doesn't compile</h1><pre id="error">${escapeHtml(text)}</pre><script>console.error(${inline(JSON.stringify('React build failed:\n' + text), 'script')})</script></body></html>`;
}

/** Builds the page for a React exhibit, or the error page when it doesn't compile. */
export async function renderReact(title: string, files: Record<string, FileContent>, entry: string): Promise<{ html: string; error?: ReactBuildError }> {
  try {
    return { html: reactPage(title, await bundleReact(files, entry)) };
  } catch (err) {
    if (!(err instanceof ReactBuildError)) throw err;
    return { html: reactErrorPage(title, err), error: err };
  }
}

/** For tool results: undefined when it compiles, else a sentence an agent can act on. */
export async function reactProblems(files: Record<string, FileContent>, entry: string): Promise<string | undefined> {
  try {
    await bundleReact(files, entry);
    return undefined;
  } catch (err) {
    if (err instanceof ReactBuildError) return `${entry} doesn't compile, so the viewer shows an error instead of the exhibit. Fix it with exhibit_patch:\n${err.message}`;
    throw err;
  }
}
