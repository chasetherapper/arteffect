// @ts-check
import { defineConfig } from 'astro/config';
import { repoLinks } from './src/lib/repo-links.mjs';

// The site is fully static: `npm run build` writes plain files to dist/.
// SITE_URL is the public origin, used for canonical links.
export default defineConfig({
  // Set SITE_URL (e.g. https://your-domain) in the host's build environment. Left unset, pages omit the canonical link.
  site: process.env.SITE_URL || undefined,
  output: 'static',
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  markdown: {
    remarkPlugins: [repoLinks],
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      defaultColor: false,
    },
  },
});
