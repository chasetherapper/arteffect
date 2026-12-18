# Changelog

Every arteffect release, newest first. Made from `releases/<version>.json` by `npm run release-notes -- changelog`; edit those files, not this one.

## 0.4.0 (December 18, 2026)

### Keep dashboards live with MCP servers

Add MCP servers in Settings › Connections, or copy the ones Claude Code and Codex already use, so dashboards update on a schedule without reloading. You approve read-only tools once, save snapshots as versions, and view live dashboards from your phone over Sharing.

### Use the workbench and shells in a browser

Opening arteffect in a browser now loads the desktop workbench with project switching, splits, and tabs on top. On your own computer or as the tailnet owner over Sharing, you can open and use terminal shells right in the browser.

### Route comments to OpenCode or mentioned agents

Mention an agent in a comment or pick an exhibit owner, and the comment shell runs that agent in its own session. OpenCode now answers comments alongside Claude Code and Codex, with separate sessions kept per exhibit and agent.

### Edit GitHub labels and switch after merges

Add, remove, or filter labels on issues and pull requests in the GitHub Dashboard, including when opening a new issue. Merging deletes the branch by default and offers to switch your local checkout to the default branch and pull.

### Attach screenshots when creating an exhibit

Paste, drop, or pick screenshots in the New exhibit composer when starting an exhibit. The images are saved and passed with your prompt so the agent can use them as references or place them on a Board.

### Open blank pages and boards right away

Starting a Page or Board from + now opens an empty exhibit right away instead of asking for an agent prompt. Blank pages place the cursor in the title and take their name from your first heading when saved.

### Also in this release

- **Faster panes and lower idle CPU.** Opening exhibits skips blank flashes, and idle agents stop polling git.
- **Readable light terminals.** Light terminals use an app palette with 4.5:1 text contrast.
- **Pick your shell in Settings › Terminal.** Set the shell program and arguments that new terminal panes start.
- **Markdown in comment threads.** Comments and agent replies render lists, code, and links in the margin.
- **Hold Z to zoom on Boards.** Hold Z and drag a box on a Board to zoom in, or click to zoom a point.
- **Sidebar projects stay in place.** Drag projects to reorder them, and sidebar order and pins persist on restart.

### CLI

- `arteffect comment-agent use opencode` sets OpenCode as the default comment agent.
- The CLI loads heavy subcommands on demand, cutting startup and `arteffect hook` times roughly in half, and idle `arteffect mcp` comment checks skip running `git` when nothing changed.

### Fixes

- The GitHub Dashboard opens from the tailnet owner's phone over Sharing instead of refusing remote requests.
- Linked git worktrees are skipped during the project scan so they do not appear as duplicate projects alongside their main checkout.
- Codex comment shells run arteffect commands inside the macOS sandbox without failing on boot time or asking for approval on every reply.
- Needs you marks show the exact question an agent is asking, waiting comments note which agent needs attention first, and sub-agent threads no longer reset a waiting shell back to working.
- Exhibits show the active comment agent on their agent chip, and comment shells keep accurate status for OpenCode, wrapped agents, and hidden windows without false Needs you marks.
- Unsaved comments, notes, and edits are kept across viewer restarts instead of reloading mid-typing, comment shells recover when an agent fails to start or arteffect is rebuilt, and failed background launches no longer crash the viewer.
- Interrupted saves no longer leave locks that block later saves or comments, and stale watcher or hook records recover cleanly after a crash or restart.
- Tailscale Sharing cleans up leftover listeners, stays enabled across viewer restarts, runs only from the viewer instance that turned it on, and starts reliably on macOS.
- Sticky notes stay below board controls and selection rings, and a board's name appears on a small island whenever a note sits underneath it.
- The project switcher preloads so keystrokes do not go to the focused terminal while it opens, the sidebar paints without layout jumps, and picking an exhibit on a New tab waits until it is ready before swapping.
- Creating an exhibit when a project has none yet uses the empty-state composer without attaching screenshots twice, and blank Markdown pages reliably focus the title field on macOS.
- The sidebar's + menu closes on Esc or clicks in the panes, Delete confirmation stays inside the sidebar, switching from the sidebar back to tabs on top recalculates the tab bar width, and browser windows no longer reserve space for macOS traffic lights.
- Failed git and GitHub CLI commands report their error instead of crashing the viewer.
- Settings › General › About and the desktop tray menu include a Documentation link to the online docs.

## 0.3.0 (December 16, 2026)

### Write and comment on Markdown pages

Click anywhere on a Markdown page to edit it directly, and your changes save on their own. Select any text to leave a comment in the margin that stays with those words after edits.

### A GitHub dashboard for every project

Open a project's pull requests and issues in a tab using your gh sign-in. You can follow live CI checks and commit or push your branch without going to github.com.

### Open your running app on a live board

View routes from a project's dev server as live artboards that reload as you work. Comments capture before-and-after screenshots, and you can send a build error straight to an agent.

### A New tab page with exhibit previews

Open a New tab to see previews of a project's exhibits and switch between projects. Start a terminal, launch an agent, or create a new exhibit from the same view.

### Paste or drop pictures onto Boards

Drag images or paste screenshots onto a Board to keep references beside your artboards. Click or drag a box on any picture to comment, and the cropped area is sent to your agent.

### Give every project its own look and settings

Pick a color and icon for each repo in Settings › Projects so projects stand out in the sidebar, top bar, and switcher. The same page holds each project's agent profiles, dev server, and library settings.

### Also in this release

- **Comment threads beside their pin.** Threads open next to their pin and stay beside it as you scroll.
- **Remote workspaces in top tabs.** Tabs on an SSH host show `@host`, and comments go to an agent there.
- **New projects from the switcher.** Create a new Git project from the switcher and open a terminal in it.
- **Faster startup and canvas panning.** The app opens sooner, and large Boards pan more smoothly.
- **Safer unsaved edits.** Leaving an exhibit with unsaved changes asks before discarding them.
- **What's new after updates.** The What's new window opens after an update, and the tray menu reopens it.

### CLI

- `arteffect projects [add|set|remove|icons]` lists library projects, sets up new project folders, and configures each project's look, dev server, and agent profiles.
- `arteffect live new --at <route>` creates or opens a live board for a dev server route, with `save`, `check`, and `ls` to manage routes and replay click steps.
- `arteffect board image <id> <file>` adds, edits, or removes pictures on a Board, and `arteffect board images <id>` lists them.
- `arteffect whats-new [version]` prints release notes in the terminal (pass `--json` for machine-readable output).

### Fixes

- Switcher rows show names only with matching icon tiles, and tab titles drop agent status symbols.
- The sidebar's layout button switches straight to tabs on top, and holding a dragged file over a sidebar row switches to that pane.
- New terminals use the app's light and dark background colors by default.
- A shell opened in another window or on another computer shows a Taken over notice with a Take back button that reattaches its output.
- Host-key, install, and update dialogs appear above the New tab page, and updating arteffect on an SSH host uses a single confirmation dialog.
- Hidden comment shells show Needs you when an agent stops at a trust prompt, sign-in, or expired login without answering, and comments left unfinished return to the queue.
- Agent status hooks on SSH hosts are recognized without adding duplicate entries, and home exhibits are listed once even when the home folder is a Git repository.
- Settings › GitHub checks whether the GitHub CLI (gh) is installed and explains how to set it up if it is missing.
- The text-selection comment bubble on Markdown pages appears below the text when the page title sits right above it.
- Clicking a new exhibit's progress row in the sidebar opens its progress view instead of showing an error.
- Sidebar order is preserved when another pane or Settings saves its own preferences.
- Settings › Health explains when the agents' checkout is on another branch and shows how to switch back instead of offering a Fix that cannot update it.
- Settings › Health runs a fresh check when opened and shows Checking until the latest result arrives.
- The exhibit width toolbar no longer stretches across the version picker.
- Terminal link hints flip above the pointer near the bottom edge of a pane so they stay in view.
- The project pane in Settings › Projects stays readable in narrow windows.
- Live boards load the comment picker under strict Content Security Policies and capture screenshots for apps with long-lived connections.
- Pasting a picture onto a Board places it beside an artboard rather than behind it and pans the view to bring it on screen.
- The workbench sidebar follows dark mode again, the New exhibit dialog centers over the panes, and switching exhibits no longer flashes an empty placeholder.
- Thumbnails and image or PDF exports no longer trigger macOS Keychain Not Found dialogs.
- Explicit terminal keyboard shortcuts take priority over defaults, and symlinked Git repos match their saved sessions.
- Open comment cards sit above wide elements near the bottom of a page instead of covering them.
