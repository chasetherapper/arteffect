# arteffect

A local workspace for the pages, dashboards, mockups, and docs your AI agents build. Works with Claude Code, Cursor, Codex, and any agent that speaks [MCP](https://modelcontextprotocol.io).

Instead of losing agent outputs in chat threads—or watching the next prompt overwrite the version you liked—arteffect gives them a home on your machine with live preview, version history, and visual commenting.

> **[Screenshot placeholder: `docs/images/hero.png`]**
> *Capture `arteffect dev` open to a clean, realistic exhibit (e.g. a dashboard or landing page) with the sidebar and live preview visible.*

## Quick start

1. Initialize arteffect and connect your agent:

   ```sh
   npx arteffect init
   claude mcp add arteffect -- npx -y arteffect mcp
   ```

   *(Using Cursor, Codex, or another MCP client? `arteffect init` prints the config snippet to paste in.)*

2. Ask your agent to build something—for example:
   > *"Turn this CSV into an interactive dashboard as an exhibit."*

3. Open the local viewer:

   ```sh
   npx arteffect dev
   ```

   Visit `http://127.0.0.1:4400`. The viewer updates live as your agent works.

## What you can do

### Preview, diff, and roll back

Every edit your agent makes is saved as a version with who made it, which model ran, and why. You can inspect diffs between versions and restore any earlier version with a click or command.

> **[Screenshot placeholder: `docs/images/history-diff.png`]**
> *Capture the viewer with the **Changes** tab open, showing version provenance (agent, model, task) and a diff next to the preview.*

### Iterate side by side on a canvas

For UI work, a **canvas** exhibit lays out multiple HTML artboards on an infinite board. Instead of overwriting your favorite pass, your agent adds a new artboard next to the last one so you can compare them.

- Press `V` to select and drag artboards (moving one saves a new version).
- Scroll or drag empty space to pan; `Cmd/Ctrl + scroll` to zoom (`Shift+1` fits, `Shift+0` resets to 100%).
- Double-click any artboard to interact with it.

> **[Screenshot placeholder: `docs/images/canvas.png`]**
> *Capture a canvas exhibit zoomed out to show 2–3 artboard iterations laid out side by side.*

### Leave point-and-click feedback

Press `C` (or click the comment button) on any HTML, Markdown, SVG, or canvas exhibit, hover over an element, and click to leave a note.

Your comment is pinned to that exact element—file, selector, text, and HTML—so your agent knows precisely what to change. Comments wait for the agent even if it's offline, and the viewer shows when an agent is connected.

> **[Screenshot placeholder: `docs/images/pinned-comment.png`]**
> *Capture a highlighted element in the viewer with a pinned comment thread open.*

### Keep exhibits personal or commit them with your repo

- **Home store** (`~/.arteffect`) — the default. Shared across all your projects and agents.
- **Repo store** (`<repo>/.arteffect`) — opt-in (`arteffect init --repo`) for exhibits that belong alongside your code.

The viewer, CLI, and MCP server show both together, and you can move exhibits between them anytime with `arteffect move <id> --to repo|home`.

---

## Reference

<details>
<summary><strong>Live comments with Claude Code channels</strong></summary>

`arteffect mcp` watches for new comments and pushes them to connected clients:

- **Claude Code channels** (research preview): Arteffect declares the `claude/channel` capability so new comments arrive directly in your running Claude Code session. Start Claude with:

  ```sh
  claude --dangerously-load-development-channels server:arteffect
  ```

  `arteffect` is the name you used in `claude mcp add`. The flag is required while arteffect is not on the approved channel list, and Claude will ask you to confirm at startup. Works with a claude.ai login (Team/Enterprise admins must enable channels).

- **Standard MCP**: Open feedback is exposed as `arteffect://feedback` (and each exhibit as `arteffect://exhibit/{id}`). Subscribed clients receive `notifications/resources/updated` on new comments.

Comments left while no agent is connected wait for `exhibit_feedback_list`.

</details>

<details>
<summary><strong>Exhibit format & security model</strong></summary>

An exhibit is a plain folder containing an `exhibit.json` manifest and its files (see [`schema/exhibit.schema.json`](schema/exhibit.schema.json) and [`examples/`](examples)):

```
launch-dashboard-3fa91c/
  exhibit.json
  index.html
  data/weekly.json
```

| Field | Purpose |
| --- | --- |
| `id`, `name`, `description` | Identity and display |
| `type` | `html`, `markdown`, `svg`, `data`, or `canvas` |
| `entry` | File to render |
| `data` | Named static data files the page reads |
| `permissions.network` | Hosts the page may load from (empty by default) |
| `tags` | Search and grouping |
| `provenance` | Agent and model that created and last updated it |

**Canvas format:**

```json
{
  "pages": [
    {
      "id": "home",
      "name": "Home",
      "artboards": [
        { "id": "v1", "name": "First pass", "file": "boards/v1.html", "x": 0, "y": 0, "width": 1280, "height": 800 }
      ]
    }
  ]
}
```

**Sandboxing:** Exhibits render in a sandboxed iframe on a separate origin (the next port up) with a strict Content Security Policy. Nothing external loads unless listed in `permissions.network`. Markdown is rendered safely, and SVGs are displayed as images so embedded scripts never run.

**Version history:** The home store (`~/.arteffect`, or `$ARTEFFECT_HOME`) records every edit as a git commit. Repo stores keep their version history in `.arteffect/history/` (git-ignored) so agent iterations don't clutter your project's git log.

</details>

<details>
<summary><strong>MCP tools & resources</strong></summary>

| Tool | What it does |
| --- | --- |
| `exhibit_create` | Create an exhibit from a name, type, and files |
| `exhibit_patch` | Apply find-and-replace edits, file writes, deletes, or manifest updates as a new version (supports `baseVersion` conflict detection) |
| `exhibit_read` | Read manifest and files at the latest or a specific version |
| `exhibit_list` | Search across both stores |
| `exhibit_history` | List versions with agent, model, and task |
| `exhibit_diff` | Unified diff between versions |
| `exhibit_revert` | Restore an earlier version as a new version |
| `exhibit_move` | Move an exhibit between home and repo stores |
| `exhibit_feedback_list` | List open comment threads |
| `exhibit_feedback_reply` | Reply to a thread or mark it addressed/resolved |

Each exhibit is also exposed as an MCP resource at `arteffect://exhibit/{id}`. The server targets the 2026-07-28 MCP spec via the v2 TypeScript SDK while remaining compatible with 2025-era clients.

</details>

<details>
<summary><strong>CLI commands</strong></summary>

```sh
arteffect init [--repo]            # Set up the home store (and repo store with --repo)
arteffect mcp [--repo <path>]      # Start the MCP server over stdio
arteffect dev [--port 4400]        # Open the local viewer
arteffect ls [query]               # List exhibits
arteffect show <id> [--version v]  # Print an exhibit's manifest and files
arteffect log <id>                 # Show version history
arteffect diff <id> <from> [to]    # Diff two versions
arteffect revert <id> <version>    # Restore an earlier version
arteffect move <id> --to home|repo # Move between stores
```

</details>

<details>
<summary><strong>Development</strong></summary>

```sh
npm install
npm test                                          # Run tests (vitest)
npm run build                                     # Build TypeScript -> dist/
UPDATE_SCHEMA=1 npx vitest run test/schema.test.ts # Regenerate JSON Schema
```

</details>

## License

MIT
