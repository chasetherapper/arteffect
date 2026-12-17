# arteffect website

The public site: the landing page at `/` and the docs at `/docs`. Built with [Astro](https://astro.build) as a fully static site, so `npm run build` writes plain files to `dist/` that any static host can serve.

```sh
cd website
npm install
npm run dev       # http://localhost:4321
npm run build     # writes dist/
npm run preview   # serves dist/
```

## Where things are

| Path | What it is |
| --- | --- |
| `src/pages/index.astro` | The landing page, assembled from `src/components/landing/` |
| `src/components/landing/` | Landing sections, ported from the Landing page exhibit (`exhibits/landing-page`, Redesign page) |
| `src/scripts/landing.js`, `src/styles/landing.css` | The landing page's animation and styles, from the same exhibit |
| `src/content/docs/` | Docs pages written for the site, from the README and the code |
| `../docs/` | `cli.md`, `errors.md` and `exhibits-folder.md` are rendered straight from the repo's docs folder, so GitHub and the site show the same text |
| `src/lib/docs-nav.ts` | The docs sidebar, in reading order. Add a page here and as a Markdown file |
| `src/lib/repo-links.mjs` | Turns repo-relative links in `../docs` into `/docs` pages or GitHub links |
| `public/` | Self-hosted fonts (Schibsted Grotesk, IBM Plex Mono), agent logos and the favicon |

## Docs and releases

Docs come from the README and the code, never invented. `node scripts/docs-check.mjs` (run in CI and on release) fails if a page names a command or flag that `src/cli.ts` doesn't have, or a page is missing from the sidebar.

Each release updates the docs too: Prepare release (`.github/workflows/release-notes.yml`) runs its agent a second time with `releases/DOCS.md`, which edits only the docs pages, `docs/*.md` and `README.md` for what the release changed. The edits land in the release pull request, and the site deploys them when it merges.

## Deploying

`render.yaml` at the repo root is a Render Blueprint for a static site: root directory `website`, build `npm ci && npm run build`, publish `dist`. It rebuilds only when `website/` or `docs/` change. Put Cloudflare in front as you would for any origin.

The only setting is `SITE_URL`, the public origin, used for canonical links. There are no secrets and nothing calls out at runtime.

Elsewhere: any static host works with the same build command and output folder.
