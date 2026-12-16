# Changelog

Every arteffect release, newest first. Made from `releases/<version>.json` by `npm run release-notes -- changelog`; edit those files, not this one.

## 0.3.0 (December 16, 2026)

### A GitHub dashboard for every project

See a project's pull requests and issues without leaving the app. Each pull request shows its CI checks with timings, your uncommitted changes sit at the top, and you can push a branch to its pull request in one click.

### The + opens a New tab page

With tabs on top, the + opens a page instead of a menu. Make an exhibit, start a terminal or an agent, or pick up a recent exhibit from a card that shows what it looks like.

### Each project, set up in one place

Settings › Projects now holds everything about a repo: its colour and mark, agent profiles, dev server and where comments go. Every project gets its own colour, so tabs are easy to tell apart.

### Agents on your other machines

Agents on an SSH host now show their status in the sidebar, and comments on that host's exhibits go to an agent there. If another window takes a shell over, you'll see it, with Take back.

### Set up a project from the terminal

Every Settings › Projects option is now a CLI command, so an agent can set up a repo without the app. When a setting needs your call, the agent asks you here instead of guessing.

### Also in this release

- **Faster startup.** The app opens and restores your tabs sooner.
- **Safer unsaved edits.** Nothing is lost if a window closes in the middle of an edit.
- **Drag a file onto the sidebar.** Hold a dragged file over a sidebar row to switch to it.
- **Terminals match the app.** New terminals use the app’s light and dark backgrounds.
- **Sidebar keeps its order.** Your order sticks when several windows are open.
- **Fewer shortcut conflicts.** Keyboard shortcuts no longer clash with each other.

### CLI

- `arteffect projects add|set|list` set up a project's colour, mark, dev server, agent profiles and comment routing from the terminal.
- `arteffect whats-new` prints these notes.
