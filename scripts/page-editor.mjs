// Bundles the Markdown page editor and its fonts into dist/vendor/page-editor/.
// Runs after scripts/vendor.mjs (which empties dist/vendor). See src/viewer/page-editor-build.ts.
import { join } from 'node:path';
import { BUNDLED_VENDOR_DIR } from '../dist/viewer/vendor.js';
import { writePageEditor } from '../dist/viewer/page-editor-build.js';

await writePageEditor(join(BUNDLED_VENDOR_DIR, 'page-editor'));
console.error('bundled the page editor into dist/vendor/page-editor');
