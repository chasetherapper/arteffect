# Writing release notes

Every release has one file, `releases/<version>.json` ([schema](../schema/release.schema.json)).
Everything people read about a release is made from it, so nobody rebuilds any of it by hand:

| Made from the file | Where | How |
| --- | --- | --- |
| The **What's new** window | Desktop app, over the workbench, the first time a new version starts; tray › What's new any time | `src/releases.ts` `renderWindow`, served by the viewer at `/whats-new?v=X.Y.Z` |
| **CHANGELOG.md** | Repo root | `npm run release-notes -- changelog` |
| The **GitHub Release** text | Releases page | `release.yml` runs `npm run release-notes -- body X.Y.Z` |
| **`arteffect whats-new`** | Terminal | `src/cli.ts` |

The window's look is fixed (`releases/kit/whats-new.css`, from the reviewed design in
`exhibits/release-notes`). A release changes words and pictures, never the layout or the CSS.

## Start one

1. `cp releases/TEMPLATE.json releases/X.Y.Z.json` and make a folder `releases/X.Y.Z/` for pictures.
2. `npm run release-notes -- context X.Y.Z` lists everything merged since the last tag.
3. Write the file and the pictures (below), then:
   `npm run build && npm run release-notes -- check X.Y.Z && npm run release-notes -- changelog`
4. Look at it: `npm run release-notes -- preview X.Y.Z` writes `whats-new-X.Y.Z.html` (don't commit it),
   or open `http://localhost:4400/whats-new?v=X.Y.Z` with the viewer running. Check light and dark.

In CI, **Actions › Prepare release** does all of this with an agent and opens a pull request
(`.github/workflows/release-notes.yml`).

## The parts

- **changes** (3 to 6): the major changes, in the order the window steps through them. Leave it
  empty (`[]`) for a patch release: then the window doesn't open, and the notes only go to the
  changelog and the GitHub Release.
- **also** (up to 8): smaller changes worth a line. The window's last step lists them.
- **cli**: new or changed commands and flags, one line each, Markdown allowed (backticks). Not in
  the window; in the changelog, the GitHub Release and `arteffect whats-new`.
- **fixes**: bug fixes, one line each. Changelog and GitHub Release only.

## House rules (from Chase's review of the design)

These are what `check` enforces where it can. The rest is on you.

- **No action buttons.** A change is a title, two sentences and a picture. Don't add "Open …" or
  "Try it" buttons, links or shortcuts to the text either ("From the GitHub button on a New tab"
  was cut as noise).
- **No badges or labels.** No New, Improved, Fixed, Beta, no numbers in front of titles, no emoji.
- **No internal names.** No PR or issue numbers, no design ids (D57, M5), no bead ids, no branch
  or file names unless the person types them (a CLI command is fine).
- **Titles say what you can now do**, in sentence case, no full stop, at most 48 characters:
  "A GitHub dashboard for every project", "The + opens a New tab page".
- **Bodies are two sentences**: what it is, then why it helps or how it works. At most 280
  characters. Plain words a person who uses the app would use (Settings › Projects, the sidebar,
  a New tab), not code words.
- **Pick what people will notice.** Group several pull requests into one change when they are one
  thing to a person (every "Pages: …" fix is part of "Pages you can write in"). Leave out CI,
  tests, refactors, dependency bumps and anything only a contributor would see.
- **The headline and date are made for you** ("What's new in X.Y.Z", the date above it). There is
  no lede, no subtitle, no "Major changes" label.

## Pictures

Each change has a picture on the right: what the person will see, not a diagram of how it works.

- **Preferred: an HTML fragment** (`releases/X.Y.Z/name.html`), drawn with the window's own
  stylesheet so it matches the app in light and dark. Start from a template in
  `releases/kit/pictures/` (a list in a window, a page with cards, Settings, a sidebar and
  terminal, a terminal with an agent's question) or from an earlier release's pictures, and
  change the words. Use the kit's classes; inline `style=""` only for sizes and colours. No
  scripts, no `<style>`/`<link>`, nothing loaded from the network (inline SVG for icons).
- **Or a screenshot** (`.png`, `.jpg`, `.webp`) or a **short silent video** (`.mp4`) of the real
  app, about 1500 px wide, for changes that a mockup can't show.
- Use made-up but believable content: fictional project names (landing-page, harbor, migrate),
  never real private repos or people's names other than the agents' (Claude, Codex, OpenCode).
