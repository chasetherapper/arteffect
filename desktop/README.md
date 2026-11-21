# arteffect desktop

A native app for reviewing exhibits and talking to agents through comments. It is a small Rust ([Tauri 2](https://tauri.app)) shell around the same viewer `arteffect dev` serves, so the library, previews, history, element comments and agent presence all look and behave the same as in the browser. What the app adds:

- **It runs the viewer for you.** On launch it uses a viewer already running on `:4400` (say, an `arteffect dev` you started in a repo, which also shows that repo's store), or starts `arteffect dev` itself and stops it when you quit.
- **Tabs in the title bar.** Exhibits open as tabs along the top, and the exhibit's actions (agent status, comment, Preview/History/Comments) sit in the same row. On macOS that row is the window's title bar. Prefer the sidebar? Settings (the gear) switches between horizontal and vertical tabs; the choice is kept per browser or app.
- **Notifications when an agent answers.** When an agent replies to a comment or makes a new exhibit while the window is in the background, you get a native notification and a dock badge. Coming back to the window opens that exhibit. Each of these can be turned off in Settings.
- **Agents in the menu bar.** The tray menu lists which agents are connected right now (from each `arteffect mcp`'s presence file), so you know whether a comment will be picked up live.
- **Links open in your browser.** "Open in a new tab" and links out of an exhibit go to your default browser; the window only ever shows the local viewer.
- **One window.** Launching again, or `arteffect-desktop <exhibit-id>`, focuses the open window and jumps to that exhibit. On macOS, closing the window keeps the app in the menu bar; quit with Cmd+Q.

The app doesn't read the store itself. The Node CLI owns the exhibit format, comments and the `delivered.json` bookkeeping that hooks and the MCP server share, so everything that writes comments goes through one implementation.

## Run it

You need the `arteffect` CLI (`npm i -g arteffect`, or a checkout) and Rust 1.80+. On Linux, also the WebKitGTK and appindicator libraries Tauri lists in its [prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
cd desktop
cargo run                                              # uses arteffect on your PATH
ARTEFFECT_BIN=../dist/cli.js cargo run                 # or a checkout (after npm run build)
ARTEFFECT_HOME=/tmp/scratch-home cargo run             # a throwaway home store
```

To build an installable app (`.app`/`.dmg` on macOS, `.deb`/AppImage on Linux, `.msi` on Windows):

```sh
cargo install tauri-cli --version "^2" --locked
cd desktop
cargo tauri build --config tauri.bundle.conf.json     # add --target <triple> to cross-build
```

`tauri.bundle.conf.json` adds the terminal's session daemon (`arteffect-session`, from `crates/session`) as a sidecar: its `beforeBuildCommand` runs `scripts/build-sidecar.mjs`, which builds the daemon in release mode and copies it to `desktop/binaries/arteffect-session-<target-triple>` (gitignored), and the bundle installs it next to `arteffect-desktop` (`usr/bin` in the `.deb`/AppImage, `Contents/MacOS` in the `.app`), where the app looks for it. It is a separate file because Tauri's build script requires every `externalBin` to exist on each `cargo build`, so plain `cargo run`/`cargo test` leave it out; without the flag the bundle has no daemon and the in-app terminal won't start. In development the app looks for the daemon next to itself in `target/debug/` (`npm run dev` builds it; by hand, `cargo build -p arteffect-session`), or wherever `ARTEFFECT_SESSION_BIN` points.

`desktop/` is a member of the cargo workspace at the repo root, so builds land in `target/` there (bundles in `target/release/bundle/`), not `desktop/target/`.

The app finds the CLI through your login shell's `PATH`, so a Homebrew, nvm or npm-global install works even when the app is opened from Finder or the Dock.

| Variable | Effect |
| --- | --- |
| `ARTEFFECT_BIN` | The CLI to run: a binary, or a `cli.js` (run with `node`) |
| `ARTEFFECT_URL` | Use the viewer at this URL instead of finding or starting one |
| `ARTEFFECT_HOME` | Passed through to the CLI: where the home store lives |

## How it fits together

```
arteffect-desktop (Rust)
 ├─ server.rs  attach to :4400, or spawn `arteffect dev` and read its URL
 ├─ watch.rs   follow /api/events; diff comments to spot new agent replies
 └─ main.rs    window, tray menu, notifications, badge, link handling
        │
        ▼
arteffect dev (Node): app on :4400, sandboxed exhibit content on :4401
        │
        ▼
home store (~/.arteffect): exhibits, comments, presence, delivered.json
```

## App icon

The icon is the arteffect Gallery mark: a 4x4 grid of tiles on violet with one yellow tile. Its sources are the SVGs in `icons/src/` (`icon.svg`, plus simpler 3x3 and 2x2 grids that are used at 64 px and below so the tiles stay readable). To regenerate the PNGs, `icon.icns` and `icon.ico` after changing them, run `node desktop/icons/src/render.mjs`. It needs Playwright (Chromium) and Python 3 with Pillow.
