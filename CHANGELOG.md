# Changelog

Every arteffect release, newest first. Made from `releases/<version>.json` by `npm run release-notes -- changelog`; edit those files, not this one.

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
