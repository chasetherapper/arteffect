# Changelog

Every arteffect release, newest first. Made from `releases/<version>.json` by `npm run release-notes -- changelog`; edit those files, not this one.

## 0.3.0 (December 16, 2026)

### A GitHub dashboard for every project

Open a project's pull requests and issues in a tab. You can see which checks passed, review your uncommitted changes and push your branch without going to github.com.

### The + opens a New tab page

With tabs on top, the + opens a page instead of a menu. From there you can describe a new exhibit, start a terminal or an agent, or open a recent exhibit from its preview.

### Each project, set up in one place

Settings › Projects has everything about a project: its colour and mark, agent profiles, dev server and where comments go. Each project gets its own colour, so you can tell its tabs apart.

### Agents on your other machines

The sidebar shows the status of agents running on an SSH host, and comments on that host's exhibits go to an agent there. If another window takes over a shell, you see it and can take it back.

### Set up a project from the terminal

Everything in Settings › Projects can also be set with a command, so an agent can set up a project for you. If a setting needs your decision, the agent asks you in the terminal.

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
