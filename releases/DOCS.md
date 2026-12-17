# Prompt: bring the docs up to date for {{VERSION}}

You are preparing arteffect {{VERSION}} for release, in CI. The release notes are written. Now
make the docs match what is shipping, so the website's /docs describes this release. Nobody
answers questions here: decide, and keep to the rules.

Where the docs are:
- `website/src/content/docs/*.md`: pages written for the site (frontmatter `title` and
  `description`). The sidebar order is `website/src/lib/docs-nav.ts`.
- `docs/cli.md`, `docs/errors.md`, `docs/exhibits-folder.md`: reference pages the site renders
  straight from the repo, so GitHub and the site show the same text.
- `README.md`: the repo's front page. Keep it in step with the docs for what it already covers.

1. Read `{{CONTEXT}}`: everything merged since the last release, newest first, and
   `releases/{{VERSION}}.json`, the notes written for it.
2. For each change a person using the CLI, the viewer, the desktop app or the MCP server would
   notice, find the page that covers that area and update it. Open the code to see exactly what
   it does now: `src/cli.ts` for commands and flags, `src/errors.ts` for error codes,
   `src/mcp.ts` for MCP tools, `schema/` for the formats. A change with no page that fits gets a
   short section on the closest page. Add a new page only for a whole new area, and then add it
   to `docs-nav.ts` too.
3. Fix what the changes made wrong: renamed or removed commands, flags, settings, defaults.
4. The rules:
   - Only what the code does. Never describe a command, flag, option, setting or behaviour you
     haven't found in the code. If you can't confirm something, leave it out.
   - Match the voice of the page you're editing: short, plain sentences that say what to type
     and what happens. No selling, no praise words, no "we", no exclamation marks, no em dashes.
   - Don't mention versions, release dates, pull requests or "new in". The docs describe how
     things work now; the release notes say what changed.
   - Change only what the release changed. Don't rewrite, reorder or restyle pages otherwise.
   - Internal changes (CI, tests, refactors, the release process itself) need no docs.
5. Run `node scripts/docs-check.mjs` and fix everything it reports, until it says ok.

Only change `website/src/content/docs/`, `website/src/lib/docs-nav.ts`, `docs/*.md` and
`README.md`. If nothing a person would notice changed, change nothing. Don't commit, push or
open anything: the workflow does that after you finish.
