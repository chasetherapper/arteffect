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

The same file also ships the static Linux builds of `arteffect-session` that SSH remote workspaces install on a host (`servers/` as bundle resources: `Contents/Resources/servers` in the `.app`, `/usr/lib/arteffect/servers` in the `.deb`/AppImage). `build-sidecar.mjs` builds them with `scripts/build-session-release.mjs` (needs `cargo-zigbuild`, zig and the two `*-unknown-linux-musl` rust targets, on Linux or a Mac), or copies them from `$ARTEFFECT_PREBUILT_SERVERS`. A Mac host gets the app's own (universal) binary. The daemon prefers a static server over its own build, and installs its own build only on a host of the same OS and arch when no static one is there (the consent dialog says so). In development `npm run dev` builds them into `target/session-release/` in the background, where the dev daemon looks; `ARTEFFECT_SERVER_DIR` points it at another folder.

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

## Releases

Pushing a `vX.Y.Z` tag runs `.github/workflows/release.yml`. A Linux job builds the static `arteffect-session` servers for x86_64 and aarch64 Linux (`scripts/build-session-release.mjs`) and their `arteffect-session-checksums.txt`, once. One macOS runner then builds a universal `.dmg` (Apple silicon and Intel) with `tauri.bundle.conf.json`, so the `.app` carries the session daemon (`Contents/MacOS/arteffect-session`, signed and notarized with the app) and those same servers (`Contents/Resources/servers/`, passed in through `$ARTEFFECT_PREBUILT_SERVERS`). After `scripts/check-bundle.mjs` confirms the `.app` and the update bundle hold exactly those servers by sha256, it creates a draft GitHub Release and attaches the `.dmg`, a stable-named `arteffect-macos.dmg` for the website's download link, the update bundle and `latest.json`, the two servers and the checksums, and leaves the draft for a person to publish. The app never downloads servers: they are attached to install by hand or to check against. There are no Mac servers: a Mac host gets the `.app`'s own universal daemon. The tag must match `version` in `package.json`, `desktop/tauri.conf.json`, `desktop/Cargo.toml` and `crates/session/Cargo.toml`. To build a tag again without attaching anything, run the workflow by hand with `attach` off (`gh workflow run release.yml -f tag=vX.Y.Z -f attach=false`); the assets are kept as a workflow artifact. Until the Apple Developer ID secrets listed in that workflow are set, the app is ad-hoc signed and macOS shows an "unidentified developer" warning on first open.

### Automatic updates

Release builds update themselves (`src/update.rs`, Tauri's updater plugin). About 20 seconds after launch, and every six hours after that, the app reads `latest.json` from the newest published release (`releases/latest/download/latest.json`), downloads the universal `arteffect_universal.app.tar.gz` it points to, checks its signature against the public key built into the app, and installs it over the running app. The viewer then shows **Restart to update** in the top bar (or **Update ready** in the sidebar); quitting and reopening does the same. Settings > General > About shows the app's version and a **Check for updates** button, and the menu bar item has the same.

- Only builds made with `scripts/updater.mjs config` merged in (the release workflow and `scripts/release-mac.sh`) have the updater. `cargo run` and the arteffect-dev app never update.
- Drafts and prereleases are skipped: an update reaches people when its release is published.
- The app doesn't update the `arteffect` CLI it runs. When the CLI is older than the app, Settings says so and offers the `npm i -g arteffect` command.
- v0.1.0 was built before the updater, so people on it download the first updater-enabled release by hand once. Every release after that installs itself.

The update signing key is separate from the Apple certificate. Make it once on a Mac with `scripts/updater-key.sh`: it keeps the key in `~/.tauri/arteffect-updater.key` (password in the login Keychain) and sets the `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets and the `TAURI_UPDATER_PUBKEY` variable. Back the key and password up: installed apps accept only updates signed with it. A release fails without the key rather than ship an app that can't update.

If GitHub's macOS runners won't pick the job up, build the same draft on a Mac instead with `scripts/release-mac.sh vX.Y.Z`. It builds the Linux servers first (or takes them from `$ARTEFFECT_PREBUILT_SERVERS`, such as a CI run's `servers` artifact, and stops if it has neither), signs with the Developer ID in your keychain, notarizes with your App Store Connect key, signs the update with the updater key, checks the servers in the `.app` and the result with `spctl`, and uploads the same assets as the workflow to the draft release.

## Dev build

`scripts/install-dev-app.sh` builds this checkout as **arteffect-dev** (bundle id `dev.arteffect.desktop.dev`, from `tauri.dev.conf.json`) and installs it to `~/Applications/arteffect-dev.app`. It runs side by side with the released app. Like a release, the bundle carries the session daemon (`Contents/MacOS/arteffect-session`) so terminals work; the Linux servers for SSH hosts are only bundled when `$ARTEFFECT_PREBUILT_SERVERS` names a folder holding them.
