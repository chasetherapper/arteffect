# arteffect

A local workspace for the pages, dashboards, mockups, and docs your AI agents build. Works with Claude Code, Codex, Cursor, OpenCode, and any agent that speaks [MCP](https://modelcontextprotocol.io) or can run a shell.

Instead of losing agent outputs in chat threads, or watching the next prompt overwrite the version you liked, arteffect gives them a home next to your code with live preview, version history, and visual commenting that goes back to the agent.

![The arteffect viewer showing a launch metrics dashboard, with the exhibit list in the sidebar](docs/images/hero.png)

## Quick start

1. Set up arteffect and connect your agents:

   ```sh
   npx arteffect setup
   ```

   `setup` finds the coding agents on your machine (Claude Code, including extra profiles like `~/.claude-personal`, Codex, Cursor and OpenCode). For each one you pick, it adds arteffect's MCP server and the hooks that bring your comments to the agent, then checks that it works. It keeps a backup of any config it changes (`<file>.arteffect.bak`) and is safe to run again. `arteffect doctor` re-checks later.

2. Ask your agent to build something, for example:
   > *"Turn this CSV into an interactive dashboard as an exhibit."*

3. Open the viewer:

   ```sh
   npx arteffect dev
   ```

   Visit `http://127.0.0.1:4400`. It updates live as your agent works. The first time, it walks you through the same setup on screen.

**Prefer a skill to MCP?** Any agent that reads [Agent Skills](https://agentskills.io) can learn the CLI loop (pick a kind, create, edit against a version, `arteffect check`, act on feedback) without the MCP server:

```sh
npx skills add chasetherapper/arteffect --skill arteffect
```

The skill is [`skills/arteffect/SKILL.md`](skills/arteffect/SKILL.md).

## What you can do

### Preview, diff, and roll back

Every edit your agent makes is saved as a version with who made it, which model ran, and why. Open the version menu → **Compare and restore versions** to see the diff between any two versions and restore an earlier one with a click (or `arteffect revert`).

![Version history: each version lists the agent, model and task, with a diff against the version before](docs/images/history-diff.png)

### Iterate side by side on a canvas

For UI work, a **board** lays out HTML artboards on an infinite canvas. Instead of overwriting your favorite pass, your agent adds a new artboard next to the last one so you can compare them. Artboards can be static (to compare) or interactive (to click through like a prototype).

- `V` selects and drags artboards (moving one saves a new version), `C` comments, `P` clicks through.
- Scroll or drag empty space to pan; `Cmd/Ctrl + scroll` to zoom (`Shift+1` fits, `Shift+0` resets to 100%). Hold `Z` and drag a box to zoom to it.
- Double-click any artboard to use just that one. `⇧⌘E` or `arteffect export` saves a board or page as a PNG.

![A canvas with three passes at a pricing page laid out side by side](docs/images/canvas.png)

### Leave point-and-click feedback

Press `C` (or the comment button) on any page, picture or board, hover over an element, and click to leave a note.

Your comment is pinned to that exact element (file, selector, text, and HTML), so your agent knows precisely what to change. Each open comment shows where the agent is with it, live: waiting, picked up, working (with the agent's own note), or saved a change.

![A comment pinned to a price on one artboard, with the agent working on it](docs/images/pinned-comment.png)

Comments go both ways and can carry a type: question, fix, proposal, approval, or data change. An agent can ask you something or propose an exact edit; **Approve** saves it as a new version, **Reject** leaves the file alone, and either answer goes back to the agent.

### Comments reach the agent on their own

The hooks `setup` installs hand new comments to a running agent when it would otherwise stop, or wake an idle session the moment you comment. Nothing waits on you to copy and paste. If no agent is running, the comment waits for the next one.

- **Send it to the right agent.** Type `@` in the comment box to pick an agent (`@OpenCode make it blue`), and the comment goes only to them. While the desktop app is open with **The comment agent** on (the default), a dedicated comment shell per project runs the mentioned agent, the exhibit's picked owner, or the default comment agent (Claude Code, Codex, or OpenCode), keeping separate sessions per exhibit and agent. Without the comment agent, comments go to the exhibit's owner and then to whichever running agent looks first.
- **See who's on it.** The agents chip beside Comments shows which agents are working on the exhibit's project right now, the active comment agent, or the last one that did. **Reconnect** reopens that exact session in a terminal, in its project folder, so you can watch it pick up. Each running session also has **Show session**, **Stop** (it takes no more comments here), and **Quit**.
- **Wake stopped agents (opt-in).** Turn on **Wake on new comments** for an exhibit (or run `arteffect watch enable`), and a comment with no agent connected resumes the session of the mentioned agent or the owner (Claude Code, Codex, or OpenCode), in the background or in a terminal window you can watch.
- **Follow along from a script.** `arteffect tail` prints comments, replies, saves, and decisions as they happen; `arteffect feedback wait --after <cursor>` lets a turn-based agent pick up exactly where it left off.

### Keep exhibits with your code

- **Inside a git repo**, new exhibits go to its **`exhibits/` folder**, one folder per exhibit, like `docs/`. Commit them with your code and review them in pull requests. Every save and comment is also recorded on `refs/exhibits/history` without touching your index, branches, or `git status`.
- **Outside a repo**, exhibits go to the **home store** (`~/.arteffect`, or `$ARTEFFECT_HOME`), shared across every project and agent.

The viewer, CLI, and MCP server show both together, grouped by repo, and `arteffect move <id> --to repo|home` moves an exhibit between them.

---

## Reference

<details>
<summary><strong>Exhibit kinds</strong></summary>

You never pick a file type: the format comes from the entry file's name, and the viewer gives each kind the same tools.

| Kind | You | Formats |
| --- | --- | --- |
| Page | scroll | HTML, React components (`.jsx`, `.tsx`), Markdown, tables (`.json`, `.csv`, `.tsv`) |
| Picture | zoom, pan, and pin comments | SVG, Mermaid (`.mmd`), images, PDF |
| 3D | orbit | STEP, STL, OBJ, glTF/GLB, 3MF, PLY, IGES, BREP, optionally built from a CadQuery or OpenSCAD script |
| Board | arrange and compare | `canvas.json`: pages of artboards, each an HTML file |

Agents look up what to make instead of memorizing it: `arteffect kinds "compare three pricing page options"` (or the `exhibit_kinds` tool) returns the best-fitting guide with the files to write, the rules, and a working example.

</details>

<details>
<summary><strong>Exhibit format & security model</strong></summary>

An exhibit is a plain folder with an `exhibit.json` manifest and its files (see [`schema/exhibit.schema.json`](schema/exhibit.schema.json), [`examples/`](examples) and the open [`exhibits/` folder convention](docs/exhibits-folder.md)):

```
exhibits/launch-dashboard/
  exhibit.json
  index.html
  data/weekly.json
```

| Field | Purpose |
| --- | --- |
| `id`, `name`, `description` | Identity and display |
| `type` | Optional: the entry's format (`html`, `react`, `markdown`, `data`, `svg`, `mermaid`, `image`, `pdf`, `cad` or `canvas`). Left out, it comes from the entry file's name |
| `entry` | The file to render |
| `source` | For a CAD model made from code: the script that exports the entry (`arteffect build <id>` reruns it) |
| `data` | Named static data files the page reads |
| `dataSources` | Live data: the MCP server, tool, and arguments that fill each data file. Without `every`, an agent refreshes it when asked (the viewer's Refresh button) and each refresh is a new version. With `every` (`"30s"`, `"1m"`, `"5m"`, or `"open"`), it's a live dashboard: arteffect calls the tool itself while it's open, through **Settings > Connections**, and the page reads each answer with `window.arteffect.live(file, fn)`. **Save snapshot** keeps the numbers as a version |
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

Add `"mode": "static"` to an artboard to show it as a picture of a screen (its scripts don't run), which suits comparing options.

**Sandboxing:** Exhibits render in a sandboxed iframe on a separate origin (the next port up) with a strict Content Security Policy. Nothing external loads unless listed in `permissions.network`. Markdown is rendered safely, and SVGs are shown as images so embedded scripts never run. React exhibits are bundled locally with esbuild, so they need no network.

**Version history:** In a repo, every save (agent, model, task, and branch) and every comment is recorded on `refs/exhibits/history`, built with git plumbing. It stays local unless you run `arteffect history share`. The home store keeps its own git history. Repos with the older `.arteffect/` store keep working; `arteffect migrate` moves them to `exhibits/` with their history.

</details>

<details>
<summary><strong>Render check</strong></summary>

Agents look at their own exhibit before they show it to you. `exhibit_check` (or `arteffect check <id>`) opens it in a headless browser exactly as the viewer shows it and reports script errors, missing files, loads the content security policy blocked, blank pages, and content that overflows. Pages are checked at 1280px and 390px, and each artboard at its own size. The agent gets a screenshot of each view, so it sees what you'll see.

</details>

<details>
<summary><strong>How comments reach each agent</strong></summary>

| Agent | While it works | While it's idle |
| --- | --- | --- |
| Claude Code | A Stop hook hands new comments over when Claude would stop | A background hook (`asyncRewake`) wakes the session the moment someone comments |
| Codex | A Stop hook continues the turn with the comments | A background hook queues the comments with `codex queue` (run `/hooks` once to trust them) |
| OpenCode | A plugin sends the comments in when the session goes idle | The same plugin checks every few seconds |
| Cursor | A stop hook sends the comments as a follow-up | Waits for your next message |
| Anything that reads AGENTS.md | Runs `arteffect feedback check` before it finishes | Runs `arteffect feedback wait` when asked to wait for review |

`setup` installs these at the user level. To install them per repo instead: `npx arteffect hooks install` (`--agent <id>` for one agent, `--user` for every repo, `--remove` to take them out).

Each comment is handed to one agent once, on a 15-minute lease the agent renews while it works, so a crashed session's comment goes to the next agent that asks. Comments go to agents working on the exhibit's project: first an agent the comment @mentions, else the agent that already has the thread, else the exhibit's owner (picked under **Owner** in the agents menu), and after a minute, or when that agent isn't running, whichever agent looks first. `arteffect feedback check --all` picks up exhibits with no project.

**Waking stopped agents** (`arteffect watch enable`, or per exhibit in the viewer) resumes the last session with `claude --resume {session} -p {prompt}`, `codex exec resume {session} {prompt}`, or `opencode run -s {session} {prompt}`. Set your own command with `arteffect watch enable --agent <agent> --command "..."`. The prompt only points the agent at the thread; no comment text ever reaches the command line. Turn on **Open a window when a comment wakes an agent** in Settings to watch it work, and pick your terminal (Terminal, iTerm, Ghostty, WezTerm, kitty, or Alacritty; on Linux also foot, Konsole, GNOME Terminal, and xterm) under Reconnecting agents. On Linux the default is `xdg-terminal-exec` if you have it, then `$TERMINAL`, then `x-terminal-emulator`, then the first of those that is installed.

**MCP push:** `arteffect mcp` also exposes open feedback as `arteffect://feedback` and notifies subscribed clients. With Claude Code channels (research preview), start Claude with `claude --dangerously-load-development-channels server:arteffect` to get each comment as a channel event. The hooks do the same job without the flag.

</details>

<details>
<summary><strong>MCP tools & resources</strong></summary>

| Tool | What it does |
| --- | --- |
| `exhibit_kinds` | Look up what to make, by plain description |
| `exhibit_create` | Create an exhibit from a name and its files |
| `exhibit_patch` | Find-and-replace edits, file writes, deletes, or manifest changes as one new version (pass `baseVersion` for conflict detection) |
| `exhibit_read` | Read manifest and files at the latest or any version |
| `exhibit_check` | Render it headlessly and get back problems and screenshots |
| `exhibit_list` | Search across both stores |
| `exhibit_history` | List versions with agent, model, and task |
| `exhibit_diff` | Unified diff between versions |
| `exhibit_revert` | Restore an earlier version as a new version |
| `exhibit_move` | Move an exhibit between the home store and the repo |
| `exhibit_comment` | Leave a comment for the person: a question, a proposal with an exact edit, or a request for sign-off |
| `exhibit_feedback_list` | List open comment threads |
| `exhibit_feedback_working` | Show the person you're working on a thread, with a short note |
| `exhibit_feedback_reply` | Reply to a thread or mark it addressed/resolved |

Each exhibit is also an MCP resource at `arteffect://exhibit/{id}`. The server targets the 2026-07-28 MCP spec via the v2 TypeScript SDK and still serves 2025-era clients.

</details>

<details>
<summary><strong>CLI commands</strong></summary>

The CLI covers everything the MCP tools do, so any agent with a shell can make exhibits and answer comments. [docs/cli.md](docs/cli.md) maps each tool to its command, and `arteffect --help` lists every flag.

```sh
arteffect setup | doctor                # Connect your agents and check them
arteffect dev [--port 4400]             # Open the viewer
arteffect dev --tailscale               # ...and reach it from your other devices over your tailnet
arteffect kinds ["what you're making"]  # Find the right kind of exhibit
arteffect create --name <n> <files>...  # Make an exhibit from local files
arteffect edit | write | set <id> ...   # Edit, replace files, or change the manifest (--base v for conflicts)
arteffect check <id>                    # Render it headlessly and report problems
arteffect ls | show | log | diff | revert | move   # Browse, inspect, and restore versions
arteffect comment add <id> "message"    # Leave the person a comment (agents)
arteffect feedback check | wait | working | reply  # Pick up and answer comments (agents)
arteffect tail                          # Print comments, replies, and saves as they happen
arteffect watch enable | disable | status   # Wake stopped agents on new comments
arteffect comment-agent status | on | off | use <agent>  # Pick who takes comments and the default comment agent
arteffect hooks install                 # Add comment hooks to this repo's agents
arteffect history share | unshare       # Push the repo's exhibit history with the repo
arteffect perf dump | clear             # Board load timings, kept on this machine only
```

Opening the viewer in a browser loads the desktop workbench (with project switching, splits, and tabs on top; phones and `/?view=classic` keep the single-page viewer). Turn on **Settings > Sharing > Share on your tailnet** (or start with `arteffect dev --tailscale`) and the viewer runs `tailscale serve` so the viewer answers at `https://<this-computer>.<tailnet>.ts.net` (exhibits on port 8443). It only lets in your own tailnet login, from the `Tailscale-User-Login` header Serve adds; name others with `--allow login` or `"tailscale": {"allow": [...]}` in the config. On this computer or as the tailnet owner over Sharing, you can also open terminal shells in the browser workbench, view live dashboards, and open the GitHub Dashboard. The switch takes effect without a restart and is remembered for the port that turned it on (`"tailscale": {"enabled": true}`); it can only be changed from the computer running the viewer. Stopping the viewer stops the serve. The tailnet needs MagicDNS and HTTPS certificates turned on.

Errors say what went wrong and the commands that fix it; with `--json` they're one JSON line on stderr. Reason codes are in [docs/errors.md](docs/errors.md).

</details>

<details>
<summary><strong>Desktop app</strong></summary>

[`desktop/`](desktop/README.md) is a native app (Rust, Tauri) around the same viewer. It starts the viewer for you, shows connected agents in the menu bar, and notifies you when an agent replies while you're in another window. `cd desktop && cargo run`.

</details>

<details>
<summary><strong>PR previews</strong></summary>

A GitHub Action in this repo draws every exhibit a pull request changes, before and after, with a visual diff, in one comment updated on every push.

```yaml
# .github/workflows/exhibit-preview.yml
name: Exhibit preview
on: pull_request
permissions:
  contents: write       # preview images are committed to the arteffect-previews branch
  pull-requests: write  # to post the comment
jobs:
  preview:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: chasetherapper/arteffect@main
```

Inputs: `github-token`, `preview-branch` (default `arteffect-previews`), `width` and `height` (default 1280x800), `browser`. PRs from forks get no preview.

</details>

<details>
<summary><strong>Development</strong></summary>

```sh
npm install
npm test                                             # vitest
npm run build                                        # tsc -> dist/, plus the viewer's vendored libraries
npm run dev                                          # build, rebuild on save, restart the viewer and open the desktop app
npm run dev -- --no-desktop                          # same, without the app (open :4400 in a browser)
npm run dev -- --no-dmabuf                           # Linux: try a WebKitGTK rendering path (also --no-compositing, --x11)
UPDATE_SCHEMA=1 npx vitest run test/schema.test.ts   # regenerate the JSON Schema
npm pack && npm run smoke:pack -- arteffect-*.tgz    # install the tarball in an empty folder and check it
```

The website and docs live in [`website/`](website/README.md) (Astro, static).

</details>

## License

MIT. Vendored third-party code under [`third_party/`](third_party/) keeps its own license (tty7-core is Apache-2.0); see [NOTICE](NOTICE).
