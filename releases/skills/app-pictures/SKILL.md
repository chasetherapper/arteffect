---
name: app-pictures
description: Take the pictures for a release's What's new window as screenshots of the real arteffect app (scripts/release-shot.mjs), never drawn mockups. Use for every change that has a picture.
---

# Pictures of the real app

A picture in the What's new window has to look like arteffect. Someone who opens the app right
after reading it should recognise the same screen: the same sidebar, tabs, Settings, buttons and
words. A drawing of the app ("a window with some cards") is too far from the real thing to be
understood, so the check refuses it. You don't draw pictures: you **stage the app and screenshot
it** with `scripts/release-shot.mjs`.

## How it works

`release-shot.mjs` builds a throwaway home folder with three fictional projects in `~/Coding`
(**landing-page**, **harbor**, **migrate**, each a git repo with real exhibits from `examples/`),
starts the real viewer on it, loads the real workbench page (`desktop/dist/terminal.html`, with only
the native shell stubbed) in Chromium, follows the steps of a **scene**, and saves the picture at 2x
in light (`name.png`) and dark (`name.dark.png`). Nothing on your machine or in the repo is touched.

Before the first shot: `npm run build && node scripts/build-terminal.mjs` (and, once,
`npx playwright install chromium`).

## Steps for each change

1. **Find the screen.** Read the change's pull requests and the code it touched. Which screen
   shows it: a New tab, the sidebar, Settings › a page, a project's GitHub dashboard, an exhibit,
   the ⌘K switcher? Show the screen the person will land on, in the state that shows the change
   working (the list filled in, the menu open, the setting on), not an empty or loading state.
2. **Write the scene** `releases/X.Y.Z/<name>.shot.json` (format below). Start from an earlier
   release's scenes; `releases/0.3.0/*.shot.json` has one of each kind.
3. **Find selectors** with `node scripts/release-shot.mjs --dump <frame> releases/X.Y.Z/<name>.shot.json`.
   It runs the scene and prints what the frame shows (text, ids, classes, data- attributes).
   `--dump stage` lists the staged projects and their exhibit ids (use these in "open").
4. **Take it**: `node scripts/release-shot.mjs releases/X.Y.Z/<name>.shot.json`.
5. **Look at both pictures** (open the PNGs) and fix the scene until every answer is yes:
   - Is the change the first thing you see, filling most of the picture? If half of it is empty
     page or blank panel, put content there (a longer exhibit, more rows) or clip to the part
     that matters.
   - Can you read the words at about a third of the PNG's size (how big the window shows it)?
   - Does anything cover what the picture is about? A comment pin, popover or menu must sit
     beside the thing it points at, not on top of its words: pick another target or move it.
   - Nothing cut off mid-word, loading, empty, an error or "Not found"?
   - Would someone who uses the app recognise this exact screen?
   **Budget:** take each scene at most 3 times. After the third, keep the best one and move on;
   a good-enough picture of the real screen beats an hour of retakes. Write the release text
   before the pictures, so the words are done even if a picture is hard.
6. On the release pull request, commit the scenes and pictures, then put them in its description
   so Chase can review them there (he approves the release from it):
   `node scripts/release-notes.mjs review X.Y.Z --ref release/vX.Y.Z` prints the section; replace
   the PR's "What's new pictures" section with it.
7. Point the change at it: `"picture": "X.Y.Z/<name>.png"`.

## The scene

```json
{
  "window": [860, 580],
  "layout": "tabs",
  "project": "landing-page",
  "open": "launch-dashboard-3fa91c",
  "steps": [
    { "in": "bar", "click": "#wbPlus" },
    { "wait": 800 }
  ],
  "clip": { "in": "settings", "selector": "#modalbg [role=dialog]", "pad": 20 }
}
```

- **window**: the app window in CSS px. Use about 860 × 580: the window shows the picture about
  630 px wide, so a bigger window shrinks the app's words below what anyone can read (the check
  refuses pictures wider than 1800 px, that is 900 CSS px).
- **layout**: `"tabs"` (tabs on top, the default) or `"sidebar"`.
- **project**: show one staged project (leave out for All projects). **open**: an exhibit id.
- **steps**, in order. `"in"` picks the frame: `app` (the window), `bar`/`sidebar` (the workbench
  chrome), `pane` (the exhibit on screen), `settings`, `switcher`, `whatsnew`. Actions: `click`, `upload: [selector, [files from the repo root]]` (the file dialog its click opens),
  `hover`, `fill: [selector, text]`, `type`, `press` (a key), `wait` (ms or a selector such as
  `"text=Saved"`), and `{ "settings": "<page>" }` to open Settings on a page (general, terminal,
  projects, github, agents, exhibits, sharing, notifications, health, experimental). Selectors are
  Playwright's (CSS, `text=...`, `role=...`).
- **clip**: crop to one element (a dialog, a panel) with some padding, or to a fixed part of the
  window with `{ "x", "y", "width", "height" }`, when the whole window would make the change
  small. Leave it out to show the whole window.
- **Data the stage can't make for real** is mocked, so the screen still looks lived in:
  - `"github"`: a project's GitHub dashboard: `{ "project", "prs": [{title, branch, checks:
    SUCCESS|FAILURE|PENDING, review, minutesAgo, body, ci: [{name, workflow, result:
    passed|failed|pending, seconds}], files: [{path, additions, deletions}]}], "issues": [{title}],
    "local": {branch, uncommitted, changes: [{path, status}]} }`. It opens that dashboard; click a
    pull request in a step to show its detail (fill in `ci`, `files` and `body` for that one).
  - `"native"`: answers for the desktop shell, by command, such as `term_panes` for terminals and
    agents in the sidebar (agents on another machine have `"host"`). `{project:landing-page}` in
    any string becomes that project's staged folder.
  - `"api"`: `{ "/api/some/path": <json> }` to answer a viewer API call with fixed data.

## Rules

- **Real screens only.** Never an HTML mockup of the app. The only HTML picture allowed is a
  **terminal transcript** (commands and their output, maybe an agent's question), drawn with the
  kit's `.cli` lines: start from `releases/kit/pictures/terminal-with-question.html`. Use it for a
  CLI-only change, and only then.
- **Fictional content.** Projects are landing-page, harbor and migrate (plus a host called
  gpu-box); the user is Sam Rivera. Agents keep their real names (Claude Code, Codex, OpenCode).
  Never a real private repo, person or company.
- **Believable content.** Pull request titles, issue names and terminal titles should read like a
  real small web project ("Pricing page: three plans side by side"), not "Test 1" or lorem ipsum.
- **Both themes.** The script always takes light and dark; commit both PNGs and the scene, so the
  next release can retake them when the app changes.
- **No action buttons in words or arrows drawn on top.** The picture is the screen, unmarked.
- If a screen can't be staged (it needs a real second computer, a crash, a sign-in), pick the
  nearest screen that shows the result, or mock its data with `api`/`native`. Don't fall back to
  drawing it.

`node scripts/release-notes.mjs check X.Y.Z` enforces the parts it can: a `.png` needs its
`.shot.json` and `.dark.png` and must be 1200 to 1800 px wide; an `.html` picture must be a `.cli`
transcript.
