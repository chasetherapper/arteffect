# arteffect

Open source, agent-agnostic tools for creating, versioning and reviewing the exhibits agents make: pages, dashboards, documents, diagrams and data. Chat apps call these artifacts; arteffect calls them exhibits so agents never confuse its tools with a host's built-in artifact feature.

Any agent that speaks [MCP](https://modelcontextprotocol.io) (Claude Code, Cursor, Codex and others) can create an exhibit, edit it, see its history and roll it back. Every edit is a version you can diff, with a record of which agent made it and why.

> Status: early. This has the exhibit format, the stores, the MCP server, the CLI, a live local viewer with comments, hooks that bring comments to agents, and a render check agents run before they show you an exhibit. PR previews come next.

## Quick start

```sh
npx arteffect setup                   # pick where exhibits live, connect your agents, check them
npx arteffect dev                     # open the viewer: http://127.0.0.1:4400
```

`setup` finds the coding agents on your machine (Claude Code, including extra profiles like `~/.claude-personal`, Codex, Cursor and OpenCode), and for each one you pick it adds arteffect's MCP server and the hooks that bring your comments to the agent, at the user level so every repo gets them. Then it checks that each one works. Before it first changes a config file it keeps a copy next to it (`<file>.arteffect.bak`). It's safe to run again; `--agent <id>` connects one agent, `--remove` takes arteffect out, and `arteffect doctor` re-checks later.

The first time you open the viewer (or the desktop app) it walks you through the same setup on screen, and Settings → Open setup brings it back.

Then ask your agent to make something, for example "make an exhibit that explains this repo".

### Agent skill

Any agent that reads [Agent Skills](https://agentskills.io) can learn the CLI loop (find, pick a kind, create, edit against a version, `arteffect check`, act on feedback) without the MCP server:

```sh
npx skills add chasetherapper/arteffect --skill arteffect
```

The skill is [`skills/arteffect/SKILL.md`](skills/arteffect/SKILL.md). It and this repo's `docs/` also ship in the npm package, so an agent can read them from `node_modules/arteffect/`. `test/skill.test.ts` keeps the skill and the MCP server's instructions teaching the same steps.

Settings live in `~/.config/arteffect/config.json` (`home`: where exhibits outside a repo live; `scanRoots`: the folders that hold your code). `ARTEFFECT_HOME` still overrides the home folder.

## Viewer

`arteffect dev` opens a local canvas that lists every exhibit in both stores, previews it, and updates live as agents edit it. The Changes tab shows each version with the agent, model and task behind it, and a diff against the version before.

Exhibits run in a sandboxed iframe on a separate origin (the next port up) with a strict content security policy: nothing outside the exhibit loads unless its manifest lists the host under `permissions.network`. Markdown is rendered, and SVGs are shown as images so their scripts never run. A React exhibit (an `App.jsx` or `App.tsx` whose default export is the component) is bundled locally with esbuild into one page with React and React DOM inline, so it needs no network; it can import only `react`, `react-dom` and its own files, and a compile error is shown in place of the page and in the agent's tool result.

### Desktop app

[`desktop/`](desktop/README.md) is a native app (Rust, Tauri) around the same viewer. It starts the viewer for you, shows which agents are connected in the menu bar, and sends a notification when an agent replies to your comment while you're in another window. `cd desktop && cargo run`.

### Canvases

A `canvas` exhibit is a set of pages, each holding artboards laid out on an infinite board. Each artboard is an HTML file in the exhibit, so an agent iterates by adding a new artboard next to the last one instead of overwriting it.

```json
{ "pages": [{ "id": "home", "name": "Home", "artboards": [
  { "id": "v1", "name": "First pass", "file": "boards/v1.html", "x": 0, "y": 0, "width": 1280, "height": 800 }
] }] }
```

A canvas opens full screen with three tools: select (V) to drag artboards, comment (C) to point at an element and leave a comment on it, and interact (P) to click through the boards like a prototype. For a click-through prototype, one page that switches screens itself (an `html` exhibit, or that page on one board) feels most like the real app; separate boards suit side-by-side review, and in interact mode a link to another board's file (`href="next.html"`) or to `#board:<id>` moves the canvas to that board. Pan by scrolling or dragging the empty board, zoom with ctrl/cmd-scroll or the zoom menu (Shift+1 fits, Shift+0 is 100%), and double-click an artboard to use just that one. An artboard with `"mode": "static"` is a picture of a screen: its own scripts don't run and it never takes clicks, even in interact mode, so it suits comparing options; comments still point at elements. Artboards are interactive by default. Moving an artboard saves a new version, credited to you; the other boards keep their state. The download button (⇧⌘E) saves a board or a whole page as a PNG, as does `arteffect export <id>`.

### Comments and feedback

Every exhibit has a Comments panel. Comment threads are stored with the exhibit, versioned like everything else, and can be pinned to a specific element. Press C (or the comment button) on any HTML, Markdown or SVG exhibit or canvas artboard, hover to highlight an element, and click it to comment. The thread keeps the element's file, CSS selector, text and HTML, and the agent gets all of that with the comment, so it knows exactly what to change. Agents pick feedback up with `exhibit_feedback_list` (or `arteffect feedback check`), and answer or mark it addressed with `exhibit_feedback_reply` (or `arteffect feedback reply`), so feedback waits for the agent even if it was offline when you left it. The viewer shows whether an agent is connected: each running `arteffect mcp` keeps a small presence file in the home store while it runs.

Each open comment also shows where an agent is with it, live: **waiting** for an agent, **picked up** by one (from `delivered.json`), **working** on it, with the agent's own note, or **saved a change**, when a new version lands after the hand-over and the reply is still coming. "Working" is a heartbeat the agent sends with `exhibit_feedback_working` or `arteffect feedback working <id> <thread> "what I'm doing"`. It lasts three minutes unless renewed, and the agent's reply clears it. The hooks and channel messages ask agents to send it. A hand-over is a 15-minute lease: the working heartbeat renews it and the agent's reply or status change settles it. If the agent crashes or its session ends first, the lease runs out and the comment goes to the next agent that asks. The agent that lost it can still add a message but can't change the thread's status. Replies can pass `afterMessage` (`--after-message <id>`) to be refused, with the newer message named, if the thread moved on since the agent read it.

Comments can carry a type: comment (the default), question, fix, proposal, approval or data change, picked from the small menu next to the comment box (never required). They go both ways: an agent leaves one with the `exhibit_comment` MCP tool or `arteffect comment add <id> "message"`, shown with the agent's logo and name. A proposal can carry an exact find-and-replace edit (`--file <path> --find <old> --replace <new>`); Approve saves it as a new version, Reject leaves the file alone, and either one, or a reply, reaches the agent the same way your comments do. The panel counts open and done threads and filters by type, or by what needs you. The format is in [docs/exhibits-folder.md](docs/exhibits-folder.md#comment-threads-commentsidjson).

#### Getting comments to the agent while it works

Hooks bring comments to the agent on their own, with no special flags. Install them once per repo:

```sh
npx arteffect hooks install          # Claude Code, Codex, Cursor, OpenCode and AGENTS.md, in this repo
npx arteffect hooks install --agent claude-code --user   # or just one agent, for every repo
```

| Agent | While it works | While it's idle |
| --- | --- | --- |
| Claude Code | A Stop hook hands new comments over when Claude would stop, and it keeps going | A background hook (`asyncRewake`) wakes the session the moment someone comments |
| Codex | A Stop hook continues the turn with the comments as the next prompt | A background hook queues the comments into the thread with `codex queue`. Run `/hooks` once to trust the hooks |
| OpenCode | A plugin (`.opencode/plugin/arteffect.js`) sends the comments in when the session goes idle | The same plugin checks every few seconds while the session is idle |
| Cursor | A stop hook sends the comments as a follow-up message | Waits for your next message |
| Anything that reads AGENTS.md | The agent runs `arteffect feedback check` before it finishes, as AGENTS.md tells it | The agent runs `arteffect feedback wait` when you ask it to wait for your review |

Each comment is handed to one agent once, by a hook, the CLI or `exhibit_feedback_list`. (The MCP server's channel push is extra: it can't tell whether the client shows it, so it never counts as delivery, and with both the channel flag and hooks on, Claude may see a comment twice.) The home store keeps that record in `delivered.json`, so a comment left while no agent is running waits for the next one.

#### Event log and cursors

Every store also keeps an append-only event log of what happens to its exhibits, in order: `comment.posted`, `comment.replied`, `thread.status`, `exhibit.saved` and `proposal.decided`. Events are pointers (exhibit, thread, message, version, and whether a person or an agent did it), never the comment text. The log lives next to the store's history (`history/arteffect-events.jsonl` in the home store, `.git/arteffect-events.jsonl` in a repo) and is never committed. Positions in it are cursors like `home:12,repo-1a2b3c4d:5`.

`arteffect tail [--id <exhibit>] [--by person|agent] [--type <event>] [--after <cursor>] [--json]` prints events as they happen until Ctrl-C, each with the cursor that resumes right after it. A turn-based agent instead runs `arteffect feedback wait --after <cursor>`, which prints the first matching event after the cursor (by a person, unless `--by` says otherwise) and the next cursor; passing that back next turn misses nothing and repeats nothing. `arteffect tail --cursor` prints where the log is now, to start from. This is separate from the hand-overs above: `feedback check` and plain `feedback wait` work as before.

Comments go to an agent working on the exhibit's project: exhibits in the repo's own store, and home-store exhibits that were made or edited from that repo (or folder, outside git). arteffect records that in the home store's `exhibit-repos.json` whenever an agent creates or edits one. An exhibit with no record, such as one made before this existed, goes to no agent on its own: `arteffect feedback check --all` picks those up.

#### Which agent gets a comment

Several agents can run on one project at once (Claude Code in one terminal, OpenCode in another), and each comment goes to one of them:

1. **@mentions.** A comment that names agents (`@OpenCode make it blue`, `@Claude Code`) goes only to them, and replies in that thread follow it. Type `@` in the comment box to pick one. The thread shows "Waiting for OpenCode" until it takes it.
2. **The owner.** Otherwise the comment goes first to the agent that already has the thread, else to the exhibit's owner: the agent you picked under **Owner** in the agents menu, or by default the agent that made the exhibit (the oldest version an agent saved), so a session that edits it later doesn't take over. While that agent is running, others leave the comment for a minute.
3. **Anyone.** After that, or when the preferred agent isn't running, the first agent to look takes it. If none is running and waking is on, the watcher wakes the mentioned agent or the owner.

Every agent still sees every thread (`exhibit_feedback_list`, `arteffect feedback list`); only one is handed each comment to act on, and the thread shows who picked it up. The MCP server's comment push only pushes comments routed to its agent. `arteffect feedback check` works out which agent runs it (from the environment or its parent processes), or takes `--agent`.

In the agents menu, each running session has **Show session** (brings its Terminal or iTerm tab to the front, or opens its terminal app, and says where it runs: folder, pid, tty, or that it has no window), **Stop** (it takes no more comments here, and its listening hook ends; **Resume** undoes it) and **Quit** (ends the agent process, after a second click to confirm). Stops are kept in the home store's `stopped.json`; owners in `owners.json`.

Hooks see the environment the agent gives them. Codex runs hooks from its background app-server, so set `ARTEFFECT_HOME` where that starts if you use a custom home store. `--user` writes to the user-level config (`$CLAUDE_CONFIG_DIR` or `~/.claude`, `$CODEX_HOME` or `~/.codex`, `~/.cursor`, `~/.config/opencode`); `--remove` takes arteffect's hooks out again and leaves your other hooks alone. Hooks run the arteffect you installed them with; pass `--command "npx -y arteffect"` for a config you share with your team.

#### Waking an agent that has stopped (opt-in)

Hooks only reach an agent that is still running. To have a stopped session pick up a comment, turn on the watcher:

```sh
npx arteffect watch enable     # or answer yes in arteffect setup, or pass --watch
```

While the viewer is open (or `arteffect watch` runs in a terminal), when someone comments on an exhibit and no agent on its project is connected, it resumes the last Claude Code or Codex session that took comments on that exhibit, in that session's project folder:

| Agent | Default resume command |
| --- | --- |
| Claude Code | `claude --resume {session} -p {prompt}` |
| Codex | `codex exec resume {session} {prompt}` |

Set your own, for these or another agent whose hooks record a session, with `arteffect watch enable --agent <agent> --command "..."` (stored under `watch.resume` in `~/.config/arteffect/config.json`). The prompt only points the agent at the thread (`New feedback on arteffect exhibit X (thread Y). Run arteffect feedback check ...`); the agent reads the comment itself. No comment text ever reaches the command line: the command comes from your config, the session id from `delivered.json` (written by the agent's own hook, and checked against a strict pattern), and it runs without a shell. A comment waits 15 seconds first, so a live hook can take it. A failed resume is retried after 1, 2, 4 and 8 seconds, then given up; `arteffect watch status` (and the viewer's `/api/watch`) shows what happened. `arteffect watch disable` turns it off.

To watch just one exhibit, use its **Wake on new comments** switch in the viewer (or `arteffect watch enable --exhibit <id>`; `disable --exhibit <id>` leaves one out while the rest are watched). It is stored under `watch.exhibits`.

#### Seeing who is on an exhibit, and reconnecting

The viewer shows, beside Comments, the agents working on an exhibit's project right now (a live dot), including idle Claude Code or Codex sessions whose hook is waiting for the next comment. When none is there, it shows the last agent that worked on the exhibit, greyed, with how long ago. Its menu has **Reconnect**, which opens that session again in a new terminal window, in its project folder, so you can watch it pick up:

Reconnect only offers a session that worked on this exhibit and that the agent still has: one that took its comments (its hook records the session id and folder), or, for Claude Code, a session in the exhibit's project folder whose log mentions the exhibit. It resumes that exact session from the folder it ran in:

| Agent | Resume | When the session is gone: Start a new session |
| --- | --- | --- |
| Claude Code | `claude --resume {session} {prompt}` | `claude {prompt}` in the exhibit's folder |
| Codex | `codex resume {session}` | `codex {prompt}` in the exhibit's folder |

`{prompt}` is added only when comments are waiting, and only points at them. Pick the terminal in the viewer's Settings (Reconnecting agents): Terminal (the macOS default), iTerm, Ghostty, WezTerm, kitty or Alacritty, whichever are installed; on Linux the default is `x-terminal-emulator`. It is saved as `reconnect.terminal` in the config, which also takes an argv with `{command}` for any other terminal.

By default a comment wakes an agent in the background. Turn on **Open a window when a comment wakes an agent** in Settings (`watch.visible`) to have the watcher open the session in that terminal instead, with the pointer prompt, so you can watch it work. Claude Code and Codex support this; other agents still wake in the background. Where no terminal can open, the viewer offers to copy the command instead. Override the commands under `reconnect.resume` and `reconnect.fresh`.

`arteffect mcp` also watches for new comments and pushes them to the connected client:

- **Standard MCP.** Open feedback is the resource `arteffect://feedback` (and each exhibit is `arteffect://exhibit/{id}`). A client that subscribes gets `notifications/resources/updated` when someone comments. MCP leaves it to the client what to do next, and today clients don't start a new turn on their own.
- **Claude Code channels** (research preview). The server declares the `claude/channel` capability and sends each new comment as a channel event when Claude was started with `claude --dangerously-load-development-channels server:arteffect`. The hooks above do the same job without the flag.

### Live data

A dashboard can show fresh numbers from another tool your agent reaches through MCP, such as Linear's hosted MCP server. The exhibit keeps the numbers in an ordinary data file, and its manifest says which tool fills it:

```json
"dataSources": [
  { "file": "data/issues.json", "server": "linear", "tool": "list_issues", "arguments": { "limit": 250 },
    "instructions": "Keep the open issues only, counted by state and by assignee." }
]
```

The agent does the fetching; the viewer never calls an MCP server or holds a token. Ask your agent to "refresh the dashboard" and it calls the tool, writes the new numbers into the file and saves it as a new version, so every refresh is in the history and can be diffed or rolled back. The viewer shows when the data was last saved and has a Refresh button, which sends the agent a refresh request the same way a comment reaches it (hooks, `arteffect feedback check`, the channel push). See [`examples/linear-issues`](examples/linear-issues). Exhibits without `dataSources` look and work as before. Scheduled refreshes aren't there yet.

## Render check

Agents look at their own exhibit before they show it to you. `exhibit_check` (or `arteffect check <id>`) opens the exhibit in a headless browser exactly as the viewer shows it, through the same content server, sandbox and content security policy, and reports:

- uncaught script errors and `console.error` / `console.warn` output, with the file and line
- files the page asks for that aren't in the exhibit (404s)
- loads the content security policy blocked, with the host to add to `permissions.network`
- a blank page: no text, images, SVG or canvas drawn
- content wider than the viewport (it scrolls sideways), naming the elements that stick out, and for artboards, content taller than the board

Pages are checked at 1280px and at 390px (a phone); SVG, data and Mermaid exhibits at 1280px; each canvas artboard at its own size. The MCP tool returns a screenshot of each view as an image, so the agent sees what you'll see; the CLI saves them as PNGs and prints their paths (`--out dir` picks the folder, `--json` prints the report as JSON, and it exits 1 when there are errors). The server instructions and AGENTS.md ask agents to run it after every change. It uses the same Chrome, Chromium, Edge or Brave as `arteffect export` (or `$ARTEFFECT_BROWSER`); 3D models are not checked yet.

## How it works

**Four kinds, named for what you do with them.** You never pick a file type: the format comes from the entry file's name, and the viewer gives each kind the same tools.

| Kind | You | Formats |
| --- | --- | --- |
| Page | scroll | HTML (`.html`), React components (`.jsx`, `.tsx`), Markdown (`.md`), tables (`.json`, `.csv`, `.tsv`) |
| Picture | zoom, pan and pin comments | SVG, Mermaid (`.mmd`), images (`.png`, `.jpg`, `.gif`, `.webp`, `.avif`), PDF |
| 3D | orbit | STEP, STL, OBJ, glTF/GLB, 3MF, PLY, IGES, BREP, optionally built from a CadQuery or OpenSCAD script |
| Board | arrange and compare | `canvas.json`: pages of artboards, each an HTML file, static (to compare) or interactive (to click through) |

What a format adds on top (a Source view, editing by hand, clicking through, pages) is listed once in [`src/kinds.ts`](src/kinds.ts).

**Agents look up what to make.** Instead of memorizing every kind, an agent asks: `arteffect kinds "compare three pricing page options"` (or the `exhibit_kinds` tool) returns the best-fitting guide, such as a document, web page, table, drawing, diagram, image, PDF, CAD model, mockups to compare or a click-through prototype. Each guide says when to use it, when to pick something else, the files to write, the rules and a working example. `arteffect kinds` lists them all and `arteffect kinds show <id>` prints one. The catalog lives in [`src/catalog.ts`](src/catalog.ts) and reads formats and capabilities from `src/kinds.ts`.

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
| `type` | Optional: the entry's format (`html`, `react`, `markdown`, `data`, `svg`, `mermaid`, `image`, `pdf`, `cad` or `canvas`). Left out, it is worked out from the entry file's name. arteffect always writes it |
| `source` | For a CAD model made from code: the script (`model.py` for CadQuery or build123d, `model.scad` for OpenSCAD) that exports the entry. `arteffect build <id>` reruns it and saves the new model; `arteffect write` of a changed script rebuilds in the same version |
| `entry` | The file to render |
| `data` | Named static data files the page reads |
| `dataSources` | Live data: for each data file, the MCP server, tool and arguments an agent calls to refresh it (see [Live data](#live-data)) |
| `permissions.network` | Hosts the page may load from; empty by default |
| `tags` | For search and grouping |
| `provenance` | Which agent and model created and last updated it |

**Exhibits live with the code.**

- Inside a git repo, new exhibits go to its **`exhibits/` folder**, one folder per exhibit with an `exhibit.json`, like `docs/`. Commit it with your code and review exhibits in pull requests. The format is an open convention any agent can follow: see [docs/exhibits-folder.md](docs/exhibits-folder.md).
- Every save (each agent edit, with agent, model, task and branch) and every comment is also recorded on `refs/exhibits/history` in the same repo, built with git plumbing so your index, branches and `git status` are never touched. It stays local unless you run `arteffect history share`.
- Outside a repo, exhibits go to the **home store** (`~/.arteffect`, or `$ARTEFFECT_HOME`), shared across every repo and agent with its own git history. Set `"defaultStore": "home"` in `~/.config/arteffect/config.json` to keep everything there.

The MCP server and the CLI show the current repo's exhibits and the home store together. `arteffect move <id> --to repo|home` moves an exhibit between them. The viewer groups its library by repo: every repo with exhibits under the code folders you picked in setup, plus any repo an agent made an exhibit from. Repos with the older `.arteffect/` store keep working; `arteffect migrate` moves them to `exhibits/` with their history.

## MCP tools

| Tool | What it does |
| --- | --- |
| `exhibit_kinds` | Look up what to make: search guides by a plain description, or read one kind or guide in full with an example |
| `exhibit_create` | Make an exhibit from a name and its files (the format comes from the file names) |
| `exhibit_patch` | Exact find-and-replace edits, whole-file writes, deletes and manifest changes, as one new version. Pass `baseVersion` and a stale patch fails with the latest version attached. |
| `exhibit_read` | Manifest and files, at the latest or any version |
| `exhibit_check` | Render it in a headless browser as the viewer would, and get back errors, missing files, blocked loads, blank pages and overflow, with screenshots |
| `exhibit_list` | Search across both stores |
| `exhibit_history` | Versions, with agent, model and task |
| `exhibit_diff` | Unified diff between versions |
| `exhibit_revert` | Restore an earlier version as a new one |
| `exhibit_move` | Move between the home and repo stores |
| `exhibit_feedback_list` | Open comment threads, across exhibits or for one |
| `exhibit_feedback_working` | Show the person you're working on a thread, with a short note (a heartbeat) |
| `exhibit_feedback_reply` | Reply to a thread, or mark it addressed or resolved |

Each exhibit is also an MCP resource at `arteffect://exhibit/{id}`, and each catalog entry at `arteffect://kinds/{id}`. The server targets the 2026-07-28 MCP spec through the v2 TypeScript SDK and still serves 2025-era clients.

## CLI

The CLI covers what the MCP tools do, so any agent that can run a shell can make exhibits and answer comments. [docs/cli.md](docs/cli.md) maps each MCP tool to its command.

```
  arteffect kinds ["what you're making"] [--json]
                                     List exhibit kinds and guides, or find the best fit for a description
  arteffect kinds show <id> [--json] Print one guide or kind in full: when to use it, files, rules, example
  arteffect init [--repo]            Set up the home store (and this repo's exhibits/ folder with --repo)
  arteffect mcp [--repo <path>]      Start the MCP server over stdio
  arteffect dev [--port 4400]        Open the viewer: browse, preview and diff exhibits live
  arteffect ls [query] [--tag t] [--kind page|picture|3d|board] [--type t] [--store home|repo]
                                     List exhibits, newest first
  arteffect show <id> [--version v] [--out dir]
                                     Print an exhibit's manifest and files, or write its files to a folder
  arteffect create --name <n> <file|dir>... [--type t] [--entry f] [--store home|repo] [--summary s]
                   [--description d] [--tag t]... [--network host]... [--data name=path]... [--data-sources f.json]
                   [--idempotency-key k]
                                     Make an exhibit from local files (a folder adds its files)
  arteffect write <id> <file|dir>... [--delete path] [--base v] [--summary s]
                                     Save local files into an exhibit as a new version
  arteffect edit <id> --file <path> --find <old> --replace <new> [--replace-all] [--find .. --replace ..]...
                 [--edits edits.json|-] [--base v] [--summary s]
                                     Exact find-and-replace edits, all saved as one version
  arteffect set <id> [--name n] [--description d] [--tag t]... [--entry f] [--source f] [--network host]...
                [--data name=path]... [--data-sources f.json] [--base v] [--summary s]
                                     Change an exhibit's manifest
  arteffect check <id> [--width 1280,390] [--board b | --page p] [--out dir] [--json]
                                     Render an exhibit headlessly as the viewer shows it, report what's broken,
                                     and save a screenshot of each view
  arteffect log <id> [--limit n]     Show an exhibit's versions
  arteffect diff <id> <from> [to]    Diff two versions
  arteffect revert <id> <version>    Restore an earlier version as a new one
  arteffect move <id> --to home|repo Move an exhibit between the home store and this repo's exhibits/ folder

Repo history (every save and comment, on refs/exhibits/history in the repo):
  arteffect history status|share|unshare [--remote origin]
                                     Check, start or stop pushing and fetching it with the repo
  arteffect migrate                  Move this repo's old .arteffect/ store to exhibits/ (history kept)

Feedback (comments people leave in the viewer):
  arteffect feedback [list] [--status open|addressed|resolved|all] [--id <exhibit>]
                                     List comment threads (default: open)
  arteffect feedback check           Print comments no agent has picked up yet, and mark them picked up
  arteffect feedback wait [--timeout 540]
                                     Wait until someone comments, then print it (seconds; 0 waits forever;
                                     exits 1 if no one does in time)
  arteffect feedback wait --after <cursor> [--id <exhibit>] [--by person|agent|any] [--type <event>] [--json]
                                     Print the first event after the cursor and the cursor to pass next time
                                     (exits 1 with the cursor reached if nothing matches in time)
  arteffect tail [--id <exhibit>] [--by person|agent] [--type <event>] [--after <cursor>] [--json]
                                     Print events as they happen until Ctrl-C (--cursor: print "now" and exit)
  arteffect feedback working <id> <thread> ["what you're doing"] [--agent name] [--epoch n]
                                     Show the person you're on it (repeat every minute or two)
  arteffect feedback reply <id> <thread> [message] [--status addressed] [--agent name] [--after-message <id>] [--epoch n]
                                     Reply to a thread and/or change its status

Agent hooks (comments reach the agent on their own):
  arteffect hooks install [--agent claude-code|codex|cursor|opencode|agents-md|all] [--user] [--remove]
                                     Add arteffect's hooks to an agent's config (default: all, in this repo)
  arteffect hook stop|check|wake --agent <agent>
                                     Run as a hook: reads the agent's hook input on stdin

Waking stopped agents (off by default):
  arteffect watch enable [--agent <agent> --command "<resume command>"] [--exhibit <id>]
  arteffect watch disable [--exhibit <id>] | status [--json]
  arteffect watch                    Watch in this terminal instead of the viewer
```

Errors say what went wrong and the commands that fix it. With `--json` they're one JSON line on stderr, `{status, reason, message, next}`; MCP tool errors carry the same object. Exit codes: 0 ok, 1 failed (including `feedback wait` timing out), 2 misuse, 130 Ctrl-C. The reason codes are in [docs/errors.md](docs/errors.md).

## PR previews

A GitHub Action in this repo draws every exhibit a pull request changes, as it was on the
base and as it is on the PR, with a visual diff (changed pixels in magenta), in one comment
that is updated on every push. A PR that changes no exhibit gets no comment.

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

Exhibits are drawn the way the viewer shows them (same content server, sandbox and content
security policy) by the Chrome on the runner. The images live on a branch that is never
checked out (`preview-branch`, default `arteffect-previews`), so the comment can show them.
Inputs: `github-token`, `preview-branch`, `width` and `height` (viewport for pages, default
1280x800), `browser`. PRs from forks get no preview, since their token can't push or
comment. To preview locally: `npm run build && node dist/pr-preview-action.js --base main
--head HEAD --out previews/`.

## Development

```sh
npm install
npm test          # vitest
npm run build     # tsc -> dist/, then copies the viewer's browser libraries into dist/vendor/
UPDATE_SCHEMA=1 npx vitest run test/schema.test.ts   # regenerate the JSON Schema
npm pack && npm run smoke:pack -- arteffect-*.tgz    # install the tarball in an empty folder and check it
```

The npm package carries the viewer's three.js, OpenCascade (occt-import-js), mermaid and marked files, with their licenses, in `dist/vendor/`, so those libraries are build-time dependencies only. Publishing runs from the "Publish to npm" workflow (manual, dry run by default).

## License

MIT
