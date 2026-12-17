// Copies the viewer's browser libraries into dist/vendor/, so the npm package serves them
// without three, mermaid or occt-import-js installed. Runs after tsc (see "build").
import { cpSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';
import { BUNDLED_VENDOR_DIR, VENDOR, vendorRoot } from '../dist/viewer/vendor.js';

const require = createRequire(import.meta.url);
const isPackageRoot = (dir, pkg) => {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name === pkg;
  } catch {
    return false;
  }
};

rmSync(BUNDLED_VENDOR_DIR, { recursive: true, force: true });
let total = 0;
for (const name of Object.keys(VENDOR)) {
  const root = vendorRoot(name);
  if (!root) throw new Error(`Can't find ${VENDOR[name].pkg}; run npm install first.`);
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else {
        const rel = relative(root, p).split(sep).join('/');
        if (!VENDOR[name].allowed.test(rel)) continue;
        cpSync(p, join(BUNDLED_VENDOR_DIR, name, rel));
        total += statSync(p).size;
      }
    }
  };
  walk(root);
  // Ship each library's license with it (occt-import-js is LGPL-2.1, the rest MIT).
  let pkgRoot = dirname(require.resolve(VENDOR[name].pkg));
  while (!isPackageRoot(pkgRoot, VENDOR[name].pkg)) {
    if (dirname(pkgRoot) === pkgRoot) throw new Error(`Can't find the package folder of ${VENDOR[name].pkg}`);
    pkgRoot = dirname(pkgRoot);
  }
  const licenses = readdirSync(pkgRoot).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f));
  if (!licenses.length) throw new Error(`No license file found for ${VENDOR[name].pkg}`);
  for (const f of licenses) cpSync(join(pkgRoot, f), join(BUNDLED_VENDOR_DIR, name, f));
  if (!readdirSync(join(BUNDLED_VENDOR_DIR, name), { recursive: true }).length) throw new Error(`No files copied for ${name}`);
}
console.error(`vendored viewer assets: ${(total / 1e6).toFixed(1)} MB in ${relative(process.cwd(), BUNDLED_VENDOR_DIR)}`);

// The workbench page (the desktop app's window: desktop/dist/terminal.html and its committed
// bundle), which the viewer also serves at / for browsers.
const WORKBENCH_DIR = join(dirname(BUNDLED_VENDOR_DIR), 'workbench');
rmSync(WORKBENCH_DIR, { recursive: true, force: true });
for (const f of ['terminal.html', 'terminal/terminal.js', 'terminal/terminal.js.LEGAL.txt', 'terminal/xterm.css', 'terminal/fonts']) {
  cpSync(join('desktop/dist', f), join(WORKBENCH_DIR, f), { recursive: true });
}
console.error(`copied the workbench page into ${relative(process.cwd(), WORKBENCH_DIR)}`);
