---
title: Comments
description: Point-and-click comments that are pinned to an element and reach the agent on their own.
---

A comment is pinned to the exact element you clicked: its file, selector, text and HTML. The agent knows precisely what to change, edits the file, and saves a new version. Each open comment shows where the agent is with it, live: waiting, picked up, working (with the agent's own note), or saved a change.

Comment and reply bodies render Markdown: headings, lists, task lists, block quotes, tables, fenced and inline code, bold, italic, strikethrough and `http(s)` or `mailto` links. Raw HTML stays text, and images render as links.

## Comments go both ways

A comment can carry a type: question, fix, proposal, approval, or data change. An agent can ask you something, or propose an exact edit. **Approve** saves the edit as a new version, credited to you. **Reject** leaves the file alone. Either answer goes back to the agent.

Agents leave comments with the `exhibit_comment` MCP tool or the CLI:

```sh
arteffect comment add <id> "Use the exact figure from the finance sheet." \
  --type proposal --find "Revenue grew 4%" --replace "Revenue grew 4.2%" --file index.html
```

The stored format of a thread, typed threads included, is part of the [`exhibits/` folder spec](/docs/exhibits-folder#comment-threads-commentsidjson).

## Which agent gets it

- **Mention one.** Type `@` in the comment box to pick an agent (`@OpenCode make it blue`), and the comment goes only to them.
- **The comment agent (default while the desktop app is open).** When **Settings > Agents > Who takes comments** is set to **The comment agent**, comments run in a dedicated comment shell per project. It runs the agent `@mentioned` in the comment, else the exhibit's picked **Owner**, else the default comment agent (`claude-code`, `codex`, or `opencode`, set in Settings or with `arteffect comment-agent use <agent>`). Separate sessions are kept per exhibit and agent, and resumed within 24 hours. If an agent stops at a prompt (such as a trust or approval question), the shell's Needs you mark shows the question it is asking, and waiting comments note which agent needs attention first.
- **Any running agent.** When the comment agent is off or the desktop app is closed, a comment with no mention goes to the agent that already has the thread, else the exhibit's **owner** (set under Owner in the agents menu), and after a minute, or when that agent isn't running, to whichever agent looks first.

Comments go to agents working on the exhibit's project. `arteffect feedback check --all` picks up exhibits with no project.

Each comment is handed to one agent once, on a 15-minute lease the agent renews while it works, so a crashed session's comment goes to the next agent that asks.

## Answering comments from a script

Any agent with a shell can pick up and answer comments:

```sh
arteffect feedback check                             # hand over new comments, as the hooks do
arteffect feedback wait --after <cursor>             # block until there is something new
arteffect feedback working <id> <thread> "Reading the pricing board"
arteffect feedback reply <id> <thread> "Done." --status addressed
```

`arteffect tail` prints comments, replies, saves and decisions as they happen.

## New artboards from a comment

On a board, a comment on empty canvas space can ask for new artboards ("build five variations of this"). The agent plans the frames so you see them at their final size, then lands each one as it's done. See [New artboards from a comment on empty space](/docs/cli-reference#new-artboards-from-a-comment-on-empty-space).
