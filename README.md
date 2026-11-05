# arteffect

Open source, agent-agnostic tools for creating, versioning and reviewing the artifacts agents make: pages, dashboards, documents, diagrams and data.

Any agent that speaks [MCP](https://modelcontextprotocol.io) (Claude Code, Cursor, Codex and others) can create an artifact, edit it, see its history and roll it back. Every edit is a version you can diff, with a record of which agent made it and why.

> Status: early. This is the v1 core: the artifact format, the stores, the MCP server and the CLI. The review workspace, render check and PR previews come next.

## Quick start

```sh
npx arteffect init                    # set up the home store and print MCP config
claude mcp add arteffect -- npx -y arteffect mcp
```

Then ask your agent to make something, for example "make a dashboard of this CSV as an artifact".

## How it works

**An artifact is a folder.** It holds an `artifact.json` manifest and its files. Any tool can read or write one; see [`schema/artifact.schema.json`](schema/artifact.schema.json) and [`examples/`](examples).

```
launch-dashboard-3fa91c/
  artifact.json
  index.html
  data/weekly.json
```

| Field | Purpose |
| --- | --- |
| `id`, `name`, `description` | Identity and display |
| `type` | `html`, `markdown`, `svg` or `data` |
| `entry` | The file to render |
| `data` | Named static data files the page reads |
| `permissions.network` | Hosts the page may load from; empty by default |
| `tags` | For search and grouping |
| `provenance` | Which agent and model created and last updated it |

**Two stores, one view.**

- The **home store** (`~/.arteffect`, or `$ARTEFFECT_HOME`) is the default. It's shared across every repo and agent, and every edit is a git commit in its own history.
- A **repo store** (`<repo>/.arteffect`) is opt-in, for artifacts that belong with the code. Run `arteffect init --repo`, then commit `.arteffect/` with your code. Its version history lives in `.arteffect/history/`, which is git-ignored, so agent edits never clutter your project's commits.

The MCP server and the CLI show both stores together. `arteffect move <id> --to repo|home` moves an artifact between them.

## MCP tools

| Tool | What it does |
| --- | --- |
| `artifact_create` | Make an artifact from a name, a type and its files |
| `artifact_patch` | Exact find-and-replace edits, whole-file writes, deletes and manifest changes, as one new version. Pass `baseVersion` and a stale patch fails with the latest version attached. |
| `artifact_read` | Manifest and files, at the latest or any version |
| `artifact_list` | Search across both stores |
| `artifact_history` | Versions, with agent, model and task |
| `artifact_diff` | Unified diff between versions |
| `artifact_revert` | Restore an earlier version as a new one |
| `artifact_move` | Move between the home and repo stores |

Each artifact is also an MCP resource at `arteffect://artifact/{id}`. The server targets the 2026-07-28 MCP spec through the v2 TypeScript SDK and still serves 2025-era clients.

## CLI

```
arteffect init [--repo]            Set up the home store (and this repo's store with --repo)
arteffect mcp [--repo <path>]      Start the MCP server over stdio
arteffect ls [query]               List artifacts
arteffect show <id> [--version v]  Print an artifact's manifest and files
arteffect log <id>                 Show an artifact's versions
arteffect diff <id> <from> [to]    Diff two versions
arteffect revert <id> <version>    Restore an earlier version as a new one
arteffect move <id> --to home|repo Move an artifact between stores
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
