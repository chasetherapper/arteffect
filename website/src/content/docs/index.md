---
title: Introduction
description: arteffect is a local workspace for the pages, dashboards, mockups, decks and docs your coding agents build.
---

It works with Claude Code, Codex, Cursor, OpenCode, and any agent that speaks [MCP](https://modelcontextprotocol.io) or can run a shell.

Agent output usually ends up lost in a chat thread, or overwritten by the next prompt. arteffect gives each piece a home next to your code, called an **exhibit**, with live preview, version history, and visual comments that go back to the agent that made it.

```sh
npx arteffect setup
```

## What you get

- **Preview, diff and roll back.** Every edit an agent makes is saved as a version, with who made it, which model ran, and why. Compare any two versions and restore one with a click.
- **Compare passes side by side.** For UI work, a board lays out artboards on a canvas, so a new pass sits next to the last one instead of replacing it.
- **Point and ask.** Click any element and leave a comment. It is pinned to that element, and it reaches the agent on its own, which edits the file and saves a new version.
- **Keep exhibits with your code.** Inside a git repo, exhibits live in an `exhibits/` folder and ride along with pull requests. Every save is also recorded on `refs/exhibits/history`, without touching your branches or `git status`.
- **An open format.** An exhibit is a plain folder with an `exhibit.json` manifest. Any agent or tool can read and write one without arteffect.

## How it fits together

arteffect is one npm package with three faces over the same store:

| Part | What it is for |
| --- | --- |
| [The viewer](/docs/viewer) | `arteffect dev` opens it at `http://127.0.0.1:4400`. You browse, review, comment and restore here. A [desktop app](/docs/desktop) wraps the same viewer. |
| [The CLI](/docs/cli) | Everything an agent can do, from a shell: create, edit, check, and answer comments. |
| [The MCP server](/docs/mcp) | The same tools for agents that prefer MCP, plus inline display in clients that support MCP Apps. |

Agents that read [Agent Skills](https://agentskills.io) can also learn the CLI loop from the arteffect skill, with no MCP server at all. See [Agents](/docs/agents).

## Next steps

- [Quick start](/docs/quick-start): install, connect your agents, and open the viewer.
- [Exhibit kinds](/docs/kinds): what an agent can make, and how you move around each kind.
- [The exhibit format](/docs/exhibits): `exhibit.json`, boards, sandboxing and history.
