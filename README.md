# arteffect

Open source, agent-agnostic tools for creating, versioning and reviewing the exhibits agents make: pages, dashboards, documents, diagrams and data. Chat apps call these artifacts; arteffect calls them exhibits so agents never confuse its tools with a host's built-in artifact feature.

Any agent that speaks [MCP](https://modelcontextprotocol.io) (Claude Code, Cursor, Codex and others) can create an exhibit, edit it, see its history and roll it back. Every edit is a version you can diff, with a record of which agent made it and why.

> Status: early. This has the exhibit format, the stores, the MCP server, the CLI and a live local viewer. Comments and feedback to agents, the render check and PR previews come next.

## Quick start

```sh
npx arteffect init                    # set up the home store and print MCP config
claude mcp add arteffect -- npx -y arteffect mcp
```

Then ask your agent to make something, for example "make a dashboard of this CSV as an exhibit", and open the viewer:

```sh
npx arteffect dev                     # http://127.0.0.1:4400
```

## Viewer

`arteffect dev` opens a local canvas that lists every exhibit in both stores, previews it, and updates live as agents edit it. The Changes tab shows each version with the agent, model and task behind it, and a diff against the version before.

Exhibits run in a sandboxed iframe on a separate origin (the next port up) with a strict content security policy: nothing outside the exhibit loads unless its manifest lists the host under `permissions.network`. Markdown is rendered, and SVGs are shown as images so their scripts never run.

### Canvases

A `canvas` exhibit is a set of pages, each holding artboards laid out on an infinite board. Each artboard is an HTML file in the exhibit, so an agent iterates by adding a new artboard next to the last one instead of overwriting it.

```json
{ "pages": [{ "id": "home", "name": "Home", "artboards": [
  { "id": "v1", "name": "First pass", "file": "boards/v1.html", "x": 0, "y": 0, "width": 1280, "height": 800 }
] }] }
```

A canvas opens full screen with two tools: select (V) to drag artboards, and comment (C) to point at an element and leave a comment on it. Pan by scrolling or dragging the empty board, zoom with ctrl/cmd-scroll or the zoom menu (Shift+1 fits, Shift+0 is 100%), and double-click an artboard to use it. Moving an artboard saves a new version, credited to you.

### Comments and feedback

Every exhibit has a Comments panel. Comment threads are stored with the exhibit, versioned like everything else, and can be pinned to a specific element. Press C (or the comment button) on any HTML, Markdown or SVG exhibit or canvas artboard, hover to highlight an element, and click it to comment. The thread keeps the element's file, CSS selector, text and HTML, and the agent gets all of that with the comment, so it knows exactly what to change. Agents pick feedback up with `exhibit_feedback_list`, and answer or mark it addressed with `exhibit_feedback_reply`, so feedback waits for the agent even if it was offline when you left it. The viewer shows whether an agent is connected: each running `arteffect mcp` keeps a small presence file in the home store while it runs.

#### Getting comments to the agent while it works

`arteffect mcp` watches for new comments and pushes them to the connected client two ways:

- **Standard MCP.** Open feedback is the resource `arteffect://feedback` (and each exhibit is `arteffect://exhibit/{id}`). A client that subscribes gets `notifications/resources/updated` when someone comments. MCP leaves it to the client what to do next, and today clients don't start a new turn on their own.
- **Claude Code channels** (research preview). The server declares the `claude/channel` capability and sends each new comment as a channel event, so Claude sees it in the running session and can act on it right away. Start Claude with the arteffect channel enabled:

  ```sh
  claude --dangerously-load-development-channels server:arteffect
  ```

  `arteffect` is the name the server was added under (`claude mcp add arteffect ...`). The flag is needed while arteffect is not on the approved channel list, and Claude asks you to confirm it at startup. It works with a claude.ai login (on Team or Enterprise, an admin has to turn channels on). Comments left while no agent is connected wait for `exhibit_feedback_list`.

## How it works

**An exhibit is a folder.** It holds an `exhibit.json` manifest and its files. Any tool can read or write one; see [`schema/exhibit.schema.json`](schema/exhibit.schema.json) and [`examples/`](examples).

```
launch-dashboard-3fa91c/
  exhibit.json
  index.html
  data/weekly.json
```

| Field | Purpose |
| --- | --- |
| `id`, `name`, `description` | Identity and display |
| `type` | `html`, `markdown`, `svg`, `data` or `canvas` |
| `entry` | The file to render |
| `data` | Named static data files the page reads |
| `permissions.network` | Hosts the page may load from; empty by default |
| `tags` | For search and grouping |
| `provenance` | Which agent and model created and last updated it |

**Two stores, one view.**

- The **home store** (`~/.arteffect`, or `$ARTEFFECT_HOME`) is the default. It's shared across every repo and agent, and every edit is a git commit in its own history.
- A **repo store** (`<repo>/.arteffect`) is opt-in, for exhibits that belong with the code. Run `arteffect init --repo`, then commit `.arteffect/` with your code. Its version history lives in `.arteffect/history/`, which is git-ignored, so agent edits never clutter your project's commits.

The MCP server and the CLI show both stores together. `arteffect move <id> --to repo|home` moves an exhibit between them.

## MCP tools

| Tool | What it does |
| --- | --- |
| `exhibit_create` | Make an exhibit from a name, a type and its files |
| `exhibit_patch` | Exact find-and-replace edits, whole-file writes, deletes and manifest changes, as one new version. Pass `baseVersion` and a stale patch fails with the latest version attached. |
| `exhibit_read` | Manifest and files, at the latest or any version |
| `exhibit_list` | Search across both stores |
| `exhibit_history` | Versions, with agent, model and task |
| `exhibit_diff` | Unified diff between versions |
| `exhibit_revert` | Restore an earlier version as a new one |
| `exhibit_move` | Move between the home and repo stores |
| `exhibit_feedback_list` | Open comment threads, across exhibits or for one |
| `exhibit_feedback_reply` | Reply to a thread, or mark it addressed or resolved |

Each exhibit is also an MCP resource at `arteffect://exhibit/{id}`. The server targets the 2026-07-28 MCP spec through the v2 TypeScript SDK and still serves 2025-era clients.

## CLI

```
arteffect init [--repo]            Set up the home store (and this repo's store with --repo)
arteffect mcp [--repo <path>]      Start the MCP server over stdio
arteffect dev [--port 4400]        Open the viewer: browse, preview and diff exhibits live
arteffect ls [query]               List exhibits
arteffect show <id> [--version v]  Print an exhibit's manifest and files
arteffect log <id>                 Show an exhibit's versions
arteffect diff <id> <from> [to]    Diff two versions
arteffect revert <id> <version>    Restore an earlier version as a new one
arteffect move <id> --to home|repo Move an exhibit between stores
```

## Development

```sh
npm install
npm test          # vitest
npm run build     # tsc -> dist/
UPDATE_SCHEMA=1 npx vitest run test/schema.test.ts   # regenerate the JSON Schema
```

## License

MIT
