---
title: The viewer
description: Browse, preview, compare and restore exhibits in the arteffect viewer.
---

```sh
npx arteffect dev            # http://127.0.0.1:4400
npx arteffect dev --port 5000
```

The viewer shows every exhibit from your repos and your home store together, grouped by repo, and updates live as agents save. Each exhibit renders in a sandboxed frame on a separate origin (the next port up); see [Sandboxing](/docs/exhibits#sandboxing).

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

The agents chip beside Comments shows which agents are working on the exhibit's project right now, or the last one that did. **Reconnect** reopens that exact session in a terminal, in its project folder, so you can watch it pick up. Each running session also has **Show session**, **Stop** (it takes no more comments here), and **Quit**.

## Reach it from your other devices

Turn on **Settings > Sharing > Share on your tailnet**, or start with:

```sh
arteffect dev --tailscale
```

The viewer runs `tailscale serve`, so it answers at `https://<this-computer>.<tailnet>.ts.net` (exhibits on port 8443). It only lets in your own tailnet login, from the `Tailscale-User-Login` header Serve adds; name others with `--allow login` or `"tailscale": {"allow": [...]}` in the config. The switch takes effect without a restart and is remembered (`"tailscale": {"enabled": true}`); it can only be changed from the computer running the viewer. Stopping the viewer stops the serve. The tailnet needs MagicDNS and HTTPS certificates turned on.
