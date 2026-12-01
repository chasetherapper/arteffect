---
title: Desktop app
description: A native app around the same viewer, with agents in the menu bar and reply notifications.
---

The desktop app is a native app (Rust, Tauri) around the same viewer. It starts the viewer for you, shows connected agents in the menu bar, and notifies you when an agent replies while you're in another window.

To run it from a checkout:

```sh
cd desktop && cargo run
```

See [`desktop/README.md`](https://github.com/chasetherapper/arteffect/blob/main/desktop/README.md) for building and packaging.
