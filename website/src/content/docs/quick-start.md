---
title: Quick start
description: Install arteffect, connect your coding agents, and open the viewer.
---

You need Node.js 22 or later. arteffect runs on your machine; nothing is uploaded anywhere.

## 1. Set up and connect your agents

```sh
npx arteffect setup
```

`setup` finds the coding agents on your machine: Claude Code (including extra profiles like `~/.claude-personal`), Codex, Cursor and OpenCode. For each one you pick, it adds arteffect's MCP server and the hooks that bring your comments to the agent, then checks that it works.

It keeps a backup of any config it changes (`<file>.arteffect.bak`) and is safe to run again.

| Flag | What it does |
| --- | --- |
| `--yes` | Connect every agent it finds without asking |
| `--agent <id>` | Connect one agent only |
| `--remove` | Take arteffect back out of your agents' config |
| `--watch` | Also turn on waking stopped agents when you comment |
| `--json` | Print the result as JSON |

Run `arteffect doctor` any time to re-check each agent's tools, hooks and build. `arteffect doctor --fix` runs the fix for each problem it finds.

## 2. Ask your agent for something

For example:

> Turn this CSV into an interactive dashboard as an exhibit.

The agent looks up the right [kind of exhibit](/docs/kinds), writes it, runs a [render check](/docs/render-check) to see it the way you will, and saves it. Inside a git repo the exhibit lands in `exhibits/`; outside one it goes to your home store, `~/.arteffect`.

## 3. Open the viewer

```sh
npx arteffect dev
```

Visit `http://127.0.0.1:4400`. It updates live as your agent works. The first time, it walks you through the same setup on screen.

From here, press `C` and click any element to leave a comment. It reaches the agent on its own; see [Comments](/docs/comments).

## Prefer a skill to MCP?

Any agent that reads [Agent Skills](https://agentskills.io) can learn the CLI loop (pick a kind, create, edit against a version, `arteffect check`, act on feedback) without the MCP server:

```sh
npx skills add chasetherapper/arteffect --skill arteffect
```

The skill lives at [`skills/arteffect/SKILL.md`](https://github.com/chasetherapper/arteffect/blob/main/skills/arteffect/SKILL.md).
