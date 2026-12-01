---
title: Render check
description: Agents look at their own exhibit in a headless browser before they show it to you.
---

Agents look at their own exhibit before they show it to you.

```sh
arteffect check <id>
arteffect check <id> --width 1280,390 --out shots/
arteffect check <id> --board pricing --json
```

`arteffect check` (or the `exhibit_check` MCP tool) opens the exhibit in a headless browser exactly as the viewer shows it and reports:

- script errors
- missing files
- loads the Content Security Policy blocked
- blank pages
- content that overflows sideways

Pages are checked at 1280px and 390px, and each artboard at its own size. The agent gets a screenshot of each view, so it sees what you'll see. The command exits 1 when there are problems to fix.

It uses Chrome, Chromium, Edge or Brave on your machine, or the browser named in `$ARTEFFECT_BROWSER`.
