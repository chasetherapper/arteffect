// Renders the app icon PNGs, icon.icns and icon.ico from the SVGs in this folder.
// Needs Playwright (Chromium) and Python 3 with Pillow:  node desktop/icons/src/render.mjs
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const src = dirname(fileURLToPath(import.meta.url));
const out = join(src, '..');
const tmp = mkdtempSync(join(tmpdir(), 'arteffect-icon-'));
// Small sizes use simpler grids so the tiles stay readable.
const pick = (px) => (px >= 128 ? 'icon.svg' : px >= 32 ? 'icon-small.svg' : 'icon-tiny.svg');
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const px of sizes) {
  const svg = readFileSync(join(src, pick(px)), 'utf8').replace('width="1024" height="1024"', `width="${px}" height="${px}"`);
  await page.setViewportSize({ width: px, height: px });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.screenshot({ path: join(tmp, `${px}.png`), omitBackground: true, clip: { x: 0, y: 0, width: px, height: px } });
}
await browser.close();

const py = `
import sys, shutil
from PIL import Image
tmp, out = sys.argv[1], sys.argv[2]
im = lambda n: Image.open(f"{tmp}/{n}.png").convert("RGBA")
shutil.copy(f"{tmp}/1024.png", f"{out}/source.png")
shutil.copy(f"{tmp}/32.png", f"{out}/32x32.png")
shutil.copy(f"{tmp}/128.png", f"{out}/128x128.png")
shutil.copy(f"{tmp}/256.png", f"{out}/128x128@2x.png")
im(256).save(f"{out}/icon.ico", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(256,256)],
            append_images=[im(n) for n in (16,24,32,48,64)])
im(1024).save(f"{out}/icon.icns", append_images=[im(n) for n in (16,32,64,128,256,512)])
`;
execFileSync('python3', ['-c', py, tmp, out], { stdio: 'inherit' });
console.log('wrote icons to', out);
