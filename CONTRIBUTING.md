# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Setup

```sh
git clone https://github.com/chasetherapper/arteffect
cd arteffect
npm install
npm run build
npm run dev        # rebuilds on save and restarts the viewer
```

The desktop app lives in `desktop/` (Tauri, Rust) and the website in `website/` (Astro).

## Before you open a pull request

```sh
npm run typecheck
npm test
```

Keep a pull request to one change, and say in its description what it does and how you checked it.
Exhibits under `exhibits/` get a before/after preview comment from CI. Use made-up names and
data in mockups, never real projects or people.

By contributing, you agree that your work is released under the [MIT License](LICENSE).
