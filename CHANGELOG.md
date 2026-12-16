# Changelog

Every arteffect release, newest first. Made from `releases/<version>.json` by `npm run release-notes -- changelog`; edit those files, not this one.

## 0.3.0 (December 16, 2026)

### Write and comment on Markdown pages

Click anywhere on a Markdown page to edit it directly, and your changes save on their own. Select any text to leave a comment in the margin that stays with those words after edits.

### A GitHub dashboard for every project

Open a project's pull requests and issues in a tab using your gh sign-in. You can follow live CI checks and commit or push your branch without going to github.com.

### Open your running app on a live board

View routes from a project's dev server as live artboards that reload as you work. Comments capture before-and-after screenshots, and you can send a build error straight to an agent.

### The + opens a New tab page

Pressing + in the tab bar opens a New tab page with previews of the project's exhibits. Start a terminal, launch an agent, or create a new exhibit from the same view.

### Paste or drop pictures onto Boards

Drag images or paste screenshots onto a Board to keep references beside your artboards. Click or drag a box on any picture to comment, and the cropped area is sent to your agent.

### Give every project its own look and settings

Pick a color and icon for each repo in Settings > Projects so projects stand out in the sidebar and switcher. The same page holds each project's agent profiles, dev server, and library settings.

### Also in this release

- **Comment threads beside their pin.** Threads open beside their pin on every exhibit kind and stay alongside their element as you scroll.
- **Remote workspaces in top tabs.** SSH hosts appear on the New tab page, label remote tabs with @host, and run comment agents on the host.
- **Faster startup and canvas panning.** Startup, project switching, and panning large Boards are faster, with offscreen panes paused.
- **Safer unsaved edits.** Leaving an exhibit with unsaved changes now asks before discarding instead of silently blocking navigation.
- **Drag files over sidebar rows.** Hold a dragged file over any sidebar row to switch to that pane and drop it there.
- **Cleaner switcher and tabs.** Switcher rows show names only with matching icon tiles, and tab titles drop agent status symbols.
- **Terminals match the app theme.** New terminals use the app's light and dark background colors by default.
- **What's new after updates.** A What's new window summarizes major changes after an update and reopens any time from the tray menu.

### CLI

- `arteffect projects [add|set|remove|icons]` lists library projects, sets up new project folders, and configures each project's look, dev server, and agent profiles.
- `arteffect live new --at <route>` creates or opens a live board for a dev server route, with `save`, `check`, and `ls` to manage routes and replay click steps.
- `arteffect board image <id> <file>` adds, edits, or removes pictures on a Board, and `arteffect board images <id>` lists them.
- `arteffect whats-new [version]` prints release notes in the terminal (pass `--json` for machine-readable output).

### Fixes

- A shell opened in another window or on another computer now shows a Taken over notice with a Take back button instead of freezing or fighting over the connection.
- Host-key, server install, and update dialogs now appear above the New tab page instead of behind it.
- The text-selection comment bubble on Markdown pages appears below the text when the page title sits right above it.
- Clicking a new exhibit's progress row in the sidebar opens its progress view instead of showing an error.
- Sidebar order is preserved when another pane or Settings saves its own preferences.
- Settings > Health explains when the agents' checkout is on another branch and shows how to switch back instead of offering a Fix that cannot update it.
- Settings > Health runs a fresh check when opened and shows Checking until the latest result arrives.
- The exhibit width toolbar no longer stretches across the version picker.
- Terminal link hints flip above the pointer near the bottom edge of a pane so they stay in view.
- The project pane in Settings > Projects stays readable in narrow windows.
- Live boards load the comment picker under strict Content Security Policies and capture screenshots for apps with long-lived connections.
- Pasting a picture onto a Board places it beside an artboard rather than behind it and pans the view to bring it on screen.
- The workbench sidebar follows dark mode again, the New exhibit dialog centers over the panes, and switching exhibits no longer flashes an empty placeholder.
- Thumbnails and image or PDF exports no longer trigger macOS Keychain Not Found dialogs.
- Explicit terminal keyboard shortcuts take priority over defaults, and symlinked Git repos match their saved sessions.
- Open comment cards sit above wide elements near the bottom of a page instead of covering them.
