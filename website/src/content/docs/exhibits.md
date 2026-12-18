---
title: The exhibit format
description: An exhibit is a plain folder with an exhibit.json manifest. Fields, boards, sandboxing and history.
---

An exhibit is a plain folder with an `exhibit.json` manifest and its files:

```text
exhibits/launch-dashboard/
  exhibit.json
  index.html
  data/weekly.json
```

The manifest is validated by [`schema/exhibit.schema.json`](https://github.com/chasetherapper/arteffect/blob/main/schema/exhibit.schema.json). The full, tool-neutral convention is the [`exhibits/` folder spec](/docs/exhibits-folder), and the repo has [examples](https://github.com/chasetherapper/arteffect/tree/main/examples).

## `exhibit.json`

| Field | Purpose |
| --- | --- |
| `id`, `name`, `description` | Identity and display |
| `type` | Optional: the entry's format (`html`, `react`, `markdown`, `data`, `svg`, `mermaid`, `image`, `pdf`, `cad`, `canvas` or `slides`). Left out, it comes from the entry file's name |
| `entry` | The file to render |
| `source` | For a CAD model made from code: the script that exports the entry (`arteffect build <id>` reruns it) |
| `data` | Named static data files the page reads |
| `dataSources` | Live data: the MCP server, tool and arguments that fill each data file. Without `every`, an agent refreshes it when asked (the viewer's Refresh button) and each refresh is a new version. With `every` (`"30s"`, `"1m"`, `"5m"`, or `"open"`), it's a live dashboard: arteffect calls the tool itself while it's open, through Settings › Connections, and the page reads each answer with `window.arteffect.live(file, fn)`. Save snapshot keeps the numbers as a version |
| `permissions.network` | Hosts the page may load from (empty by default) |
| `tags` | Search and grouping |
| `provenance` | Agent and model that created and last updated it |

A minimal manifest:

```json
{ "specVersion": "0.1", "id": "launch-dashboard-3f2a1c", "name": "Launch dashboard", "type": "html", "entry": "index.html" }
```

## Canvas format

A board's entry is a `canvas.json`: pages of artboards, each an HTML file placed on the canvas.

```json
{
  "pages": [
    {
      "id": "home",
      "name": "Home",
      "artboards": [
        { "id": "v1", "name": "First pass", "file": "boards/v1.html", "x": 0, "y": 0, "width": 1280, "height": 800 }
      ]
    }
  ]
}
```

Add `"mode": "static"` to an artboard to show it as a picture of a screen (its scripts don't run), which suits comparing options. Use `"mode": "interactive"` for any artboard that animates or has working buttons.

## Live dashboards

A dashboard is a Page whose data files arteffect keeps live. Give each data source an interval:

```json
"dataSources": [
  { "file": "data/issues.json", "server": "linear", "tool": "list_issues", "arguments": { "state": "open" }, "every": "1m" }
]
```

While the dashboard is open, arteffect calls the tool itself through the servers in **Settings › Connections** (add one by URL or command, or copy the ones Claude Code and Codex already use). The page reads each answer without reloading:

```html
<script>arteffect.live('data/issues.json', (issues) => render(issues));</script>
```

The file holds the tool's answer as is: its structured content, or its text parsed as JSON. The first time a dashboard opens, the viewer asks before it calls anything, and only tools a server marks read-only are called unless you turn one on. Sign-ins and keys stay on your computer (the Keychain on a Mac). Live answers aren't versions; **Save snapshot** keeps the current numbers as one. Opened from your phone over Sharing, a dashboard stays live and its servers can be switched on or off; adding a server and signing in happen on the computer running arteffect.

## Sandboxing

Exhibits render in a sandboxed iframe on a separate origin (the next port up) with a strict Content Security Policy. Nothing external loads unless it is listed in `permissions.network`. Markdown is rendered safely, and SVGs are shown as images so embedded scripts never run. React exhibits are bundled locally with esbuild, so they need no network. Fonts must sit next to the exhibit, since only same-origin and `data:` fonts load.

## Where exhibits live

- **Inside a git repo**, new exhibits go to the repo's **`exhibits/` folder**, one folder per exhibit, like `docs/`. Commit them with your code and review them in pull requests.
- **Outside a repo**, they go to the **home store** (`~/.arteffect`, or `$ARTEFFECT_HOME`), shared across every project and agent.

`"defaultStore": "home"` in `~/.config/arteffect/config.json` keeps new exhibits home unless an agent asks for the repo. `arteffect move <id> --to repo|home` moves one either way.

## Version history

In a repo, every save (agent, model, task and branch) and every comment is recorded on `refs/exhibits/history`, built with git plumbing, so your index, branches and `git status` are never touched. It stays local unless you run `arteffect history share`. The home store keeps its own git history.

Repos with the older `.arteffect/` store keep working; `arteffect migrate` moves them to `exhibits/` with their history. The details are in the [spec](/docs/exhibits-folder#history-and-comments-refsexhibitshistory).
