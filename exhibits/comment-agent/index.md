# Comment agent

A comment on an exhibit should never land in an agent that is busy with something else. Today it can: on Comment Testbed, a Claude Code session working on the + menu took the comment at the end of its turn, made the change in the middle of that conversation, and nothing in the sidebar said where it went.

## Why it happens today

- **Routing picks an agent type, not a session.** An exhibit's owner is "Claude Code" (whoever made it), so *any* Claude Code session in that repo qualifies. Workbench shells go first, then whoever asks first (`src/routing.ts`).
- **Every session's hooks ask.** The Stop hook runs at the end of every turn in every connected session and takes waiting comments (`src/hooks.ts`, `src/delivery.ts`).
- **Where a comment went isn't shown.** The thread shows that an agent is working, not which shell.

## What changes

### 1. Comments go to the comment agent

- New default rule: a comment is handed only to the **comment agent** for that exhibit.
- Still honoured, and they win: an `@mention` in the comment, and an owner the person *picked* in the agents menu. Then that agent gets it, as now.
- Other sessions' hooks stop taking comments that aren't meant for them. They can still *list* threads (`feedback list`), as now.
- A setting keeps today's behaviour ("Any running agent may take comments") for people who want it.

### 2. The comment agent runs in a workbench shell

- One **comment shell per repo**, plus one for Loose, named **Comments · ‹repo›**. It shows in the sidebar under its project with the agent's icon and status, like any shell, and you can switch to it and watch.
- Started the first time a comment needs it; reused after that. Ending the shell is fine: the next comment starts it again.
- Outside the desktop app (the plain browser viewer), it opens in a terminal window, as `arteffect watch` does now.

### 3. One agent session per exhibit, so contexts don't mix

- The first comment on an exhibit starts a **fresh session** in the comment shell, pointed at that exhibit.
- A later comment on the **same exhibit within a day resumes that exhibit's session** (`claude --resume <id>`, `codex resume <id>`), so it remembers the comments and edits from that round. After a day, or when the agent's session file is gone, it **starts fresh**: an old session mostly holds stale copies of files, costs more to resume, and the thread itself carries the earlier conversation.
- A comment on a **different exhibit** ends the shell's current agent and resumes (or starts) that exhibit's session.
- No typing `/clear` into a running agent: it races with a turn in progress or an open prompt. Autocompaction would still mix exhibits in one context.
- This builds on what exists: the delivery ledger already records the session that took each exhibit's comments, and `arteffect watch` already resumes it by id.

### 4. One comment at a time per shell

- While the comment agent is mid-turn, new comments wait in order. A comment on the same exhibit goes in at the end of the current turn (its Stop hook takes it, as now). A comment on another exhibit waits until the turn ends, then the shell switches session.

### 5. Visibility, for every agent that takes a comment

Whoever takes it (the comment agent, a picked owner, a mentioned agent):

- **On the comment:** "Claude Code is on it · Comments · arteffect" with a **Show** link that switches the workbench to that shell. Waiting comments say what they wait for ("after the current comment").
- **In the sidebar:** the exhibit's row shows the agent's mark and working state while a comment is being worked on, and clicking the mark goes to the shell. The shell's row names the exhibit it's on.
- **The comment agent can ask.** Because it runs in a visible shell, a question or a permission prompt shows as that shell's *waiting* state in the sidebar (the hooks already report it), and the comment shows "Claude Code has a question · Show". It can ask rather than guess when a comment is unclear, and answer in the shell, not only in the thread.
- The pieces exist: presence already maps an agent's process to its workbench pane (the tray menu uses it), and the sidebar already reports each pane's pids.

## Settings

Under **Settings › Agents › Comments**:

- **Comment agent**: which agent and model (default: the default agent; a cheaper model is a reasonable pick for small edits).
- **Who takes comments**: "The comment agent" (default) or "Any running agent" (today's behaviour).

## Decided

1. One comment shell **per repo** (plus one for Loose).
2. An exhibit's comment session is **resumed within a day**, started fresh after that.
3. Permissions: since a prompt shows as *waiting* in the sidebar, the comment agent can run with the agent's normal permissions and ask. Worth auto-approving only edits to the exhibit itself, if the asking gets tedious.

## Order of work

1. **Visibility first** (part 5): useful on its own with today's routing, and it shows the rest working.
2. Routing to the comment agent, with the setting (part 1).
3. The comment shell and per-exhibit sessions (parts 2–4).
4. Settings page.
