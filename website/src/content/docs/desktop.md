---
title: Desktop app
description: A native app around the same viewer, with agents in the menu bar and reply notifications.
---

The desktop app is a native app (Rust, Tauri) around the same viewer. It starts the viewer for you, shows connected agents in the menu bar, and notifies you when an agent replies while you're in another window. The tray menu and **Settings > General > About** include a **Documentation** link to the online docs.

## Terminals

New terminal panes start `$SHELL` (or the login shell) by default. Set a different shell program and arguments (default `-l`) under **Settings > Terminal > Shell**; changes apply to the next terminal opened without a restart.

Terminals lift text colours to at least a 4.5:1 contrast ratio against the background, and the light theme uses its own dark-on-light 16-colour palette.

To run it from a checkout:

```sh
cd desktop && cargo run
```

See [`desktop/README.md`](https://github.com/chasetherapper/arteffect/blob/main/desktop/README.md) for building and packaging.
