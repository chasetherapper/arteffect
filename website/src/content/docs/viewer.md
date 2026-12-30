---
title: The viewer
description: Browse, preview, compare and restore exhibits in the arteffect viewer.
---

```sh
npx arteffect dev            # http://127.0.0.1:4400
npx arteffect dev --port 5000
```

The viewer shows every exhibit from your repos and your home store together, grouped by repo, and updates live as agents save. Opening `http://127.0.0.1:4400` in a browser loads the workbench with the project switcher, repo groups, tabs on top, splits, the New tab page and Settings. Phones (700px wide or less) and `/?view=classic` open the single-page viewer. Each exhibit renders in a sandboxed frame on a separate origin (the next port up); see [Sandboxing](/docs/exhibits#sandboxing).

On the computer running arteffect (or as the tailnet owner over Sharing), you can also open and use terminal shells in the browser workbench when the desktop app is installed on that computer.

Projects in the sidebar stay in place instead of resorting on their own; drag a project's name to reorder it. Sidebar order and pins are saved in `~/.arteffect/sidebar.json`. Linked git worktrees are skipped during the project scan so they do not appear alongside their main checkout.

## Creating exhibits

- **Start blank.** Choosing **New page** or **New board** from `+` (or pressing Create in the New exhibit composer with Page or Board picked and nothing typed) opens an empty exhibit right away without starting an agent. A blank Markdown page puts the caret in the title and takes its first heading as its name when saved.
- **Attach screenshots.** When asking an agent to create an exhibit in the New exhibit composer (dialog or New tab page), paste, drop or pick up to 8 screenshots. They are saved under `<home store>/attachments/<key>/` and their paths are passed with your prompt so the agent can inspect them or place them on a Board with `arteffect board image`.

## Versions

Every edit an agent makes is saved as a version, with who made it, which model ran, and why. Open the version menu, then **Compare and restore versions**, to see the diff between any two versions and restore an earlier one with a click. Restoring saves a new version, so nothing is lost. From a shell, `arteffect log`, `arteffect diff` and `arteffect revert` do the same.

## Boards

For UI work, a **board** lays out HTML artboards on an infinite canvas. Instead of overwriting your favourite pass, the agent adds a new artboard next to the last one so you can compare them. Artboards can be static, to compare, or interactive, to click through like a prototype.

| Key | Action |
| --- | --- |
| `V` | Select and drag artboards (moving one saves a new version) |
| `C` | Comment |
| `P` | Click through |
| Scroll, or drag empty space | Pan |
| `Cmd/Ctrl` + scroll | Zoom |
| `Shift+1` / `Shift+0` | Fit everything / reset to 100% |
| Hold `Z` and drag | Zoom to the box (click to zoom in, `Alt`-click to zoom out, `Esc` cancels) |
| Double-click an artboard | Focus on just that one |
| `⇧⌘E` | Export a board or page as a PNG (or `arteffect export`) |

## Decks

A deck is slides you step through and present full screen. `arteffect export <id>` saves a deck as a PDF, one page per slide. See [Exhibit kinds](/docs/kinds#deck).

## Comments

Press `C` (or the comment button) on any page, picture, board or deck, hover over an element, and click to leave a note. See [Comments](/docs/comments) for how it reaches the agent.

The agents chip beside Comments shows which agents are working on the exhibit's project right now, or the last one that did. While comments go to the comment agent, the chip names the agent that answers comments on the exhibit. **Reconnect** reopens that exact session in a terminal, in its project folder, so you can watch it pick up. Each running session also has **Show session**, **Stop** (it takes no more comments here), and **Quit**.

## GitHub Dashboard

Repositories on GitHub have a **GitHub Dashboard** in the `+` menu (requires the GitHub CLI, `gh`). For a repository on an SSH host, the dashboard runs on that host, so `gh` must be installed and signed in there.

- **Labels.** Click **Edit** (or **Labels**) on an issue or pull request to add or remove repository labels, or pick labels when opening a new issue. Click a label in the detail view to filter the list by it, or filter with `label:name` or `label:"two words"`.
- **Merge and switch.** When merging a pull request, **Delete the branch** is checked by default. If the deleted branch is checked out locally, the dashboard offers to switch to the repository's default branch and pull fast-forward only, refusing if there are uncommitted changes to tracked files.

## Reach it from your other devices

Turn on **Settings > Sharing > Share on your tailnet**, or start with:

```sh
arteffect dev --tailscale
```

The viewer runs `tailscale serve`, so it answers at `https://<this-computer>.<tailnet>.ts.net` (exhibits on port 8443). It only lets in your own tailnet login, from the `Tailscale-User-Login` header Serve adds; name others with `--allow login` or `"tailscale": {"allow": [...]}` in the config. The switch takes effect without a restart and is remembered for the port that turned it on (`"tailscale": {"enabled": true}`); it can only be changed from the computer running the viewer. Stopping the viewer stops the serve. The tailnet needs MagicDNS and HTTPS certificates turned on.

As the tailnet owner on another device (including a phone), you can also use terminal shells in the browser workbench, view [live dashboards](/docs/exhibits#live-dashboards) and toggle their servers on or off, and open the GitHub Dashboard. Other allowed Sharing logins can view exhibits only.
