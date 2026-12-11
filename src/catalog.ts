/**
 * The kind catalog: what an agent can make, when to make it, and how.
 *
 * Agents used to learn every exhibit kind from one long block of server instructions. This
 * catalog holds that knowledge as entries an agent looks up when it needs them, the way it
 * would read a man page: `arteffect kinds "<what you're making>"` or the exhibit_kinds tool
 * finds the best entry, and `arteffect kinds show <id>` prints it with a working example.
 *
 * There are two sorts of entry. A kind (Page, Picture, 3D, Board) says what people can do
 * with it; its formats and capabilities come from src/kinds.ts, so nothing is listed twice.
 * A guide is one thing to make (a document, a diagram, mockups to compare, a click-through
 * prototype): when to pick it, the files to write, the rules, and an example that passes
 * validation (test/catalog.test.ts creates every one).
 */
import { FORMAT_INFO, KINDS, KIND_INFO, formatsOf, type Capabilities, type ExhibitFormat, type ExhibitKind } from './kinds.js';

export interface Guide {
  id: string;
  title: string;
  kind: ExhibitKind;
  format: ExhibitFormat;
  /** One line: what it is. */
  summary: string;
  /** Words and phrases people and agents use when they want this. Search weighs these most. */
  intents: string[];
  useWhen: string[];
  avoidWhen: string[];
  /** How to make it, in order. */
  steps: string[];
  /** Rules the viewer or validation enforce, and habits that make review go well. */
  rules: string[];
  /** Files for exhibit_create (text formats), or a CLI command for binary ones. */
  example: { files: Record<string, string>; entry?: string } | { command: string };
  related: string[];
}

export interface KindEntry {
  id: ExhibitKind;
  title: string;
  summary: string;
  gesture: string;
  intents: string[];
  useWhen: string[];
  avoidWhen: string[];
  formats: { format: ExhibitFormat; label: string; files: string; can: string[] }[];
  guides: string[];
}

const CAN: Record<keyof Capabilities, string> = {
  source: 'switch to its source',
  handEdit: 'edit it by hand in the viewer',
  interactive: 'click through it (scripts run)',
  elementComments: 'comment on one element',
  regionComments: 'pin a comment to a spot or a box (with a snapshot of it for agents)',
  pages: 'move between pages',
  text: 'be written as text with the exhibit tools',
  present: 'present it full screen',
};

const KIND_TEXT: Record<ExhibitKind, Pick<KindEntry, 'intents' | 'useWhen' | 'avoidWhen'>> = {
  page: {
    intents: ['read', 'scroll', 'document', 'doc', 'report', 'page', 'website', 'dashboard', 'table', 'app'],
    useWhen: ['People read it top to bottom', 'It is a document, a web page, a React component, a dashboard, a small app or a table'],
    avoidWhen: ['People need to zoom in on a drawing (Picture)', 'People compare several screens side by side (Board)'],
  },
  picture: {
    intents: ['zoom', 'pan', 'drawing', 'diagram', 'chart', 'image', 'picture', 'pdf', 'illustration', 'flowchart'],
    useWhen: ['It is flat and people zoom, pan and pin comments on a spot', 'A drawing, a diagram, a screenshot, a photo or a PDF'],
    avoidWhen: ['It has a lot of text to read (Page)', 'People should click around in it (Page in HTML, or a Board)'],
  },
  '3d': {
    intents: ['3d', 'cad', 'model', 'part', 'mesh', 'assembly', 'print', 'orbit', 'mechanical'],
    useWhen: ['It is a physical part, an assembly or a 3D scene people orbit'],
    avoidWhen: ['A flat drawing of a part is enough (Picture)'],
  },
  board: {
    intents: ['compare', 'options', 'variations', 'mockup', 'screens', 'artboard', 'board', 'canvas', 'prototype', 'flow', 'ui', 'design'],
    useWhen: ['People compare several screens or options side by side', 'People click through a flow of screens'],
    avoidWhen: ['There is one screen and nothing to compare (Page)'],
  },
  deck: {
    intents: ['slides', 'slide', 'deck', 'slide deck', 'presentation', 'present', 'presenting', 'keynote', 'powerpoint', 'pitch', 'talk', 'readout'],
    useWhen: ['People step through it one slide at a time, or present it to a room', 'A review, plan, readout or pitch in a few big points'],
    avoidWhen: ['People read it top to bottom at their own pace (Page)', 'People compare screens side by side (Board)'],
  },
};

const kindEntry = (k: ExhibitKind): KindEntry => ({
  id: k,
  title: KIND_INFO[k].label,
  summary: KIND_INFO[k].summary,
  gesture: KIND_INFO[k].gesture,
  ...KIND_TEXT[k],
  formats: formatsOf(k).map((f) => ({
    format: f,
    label: FORMAT_INFO[f].label,
    files: f === 'canvas' ? 'canvas.json' : f === 'slides' ? 'slides.md slides.html' : FORMAT_INFO[f].extensions.map((e) => '.' + e).join(' '),
    can: (Object.keys(CAN) as (keyof Capabilities)[]).filter((c) => FORMAT_INFO[f].capabilities[c]).map((c) => CAN[c]),
  })),
  guides: GUIDES.filter((g) => g.kind === k).map((g) => g.id),
});

const board = (id: string, name: string, file: string, x: number, mode?: 'static' | 'interactive') => ({ id, name, file, x, y: 0, width: 640, height: 480, ...(mode ? { mode } : {}) });

export const GUIDES: Guide[] = [
  {
    id: 'document',
    title: 'Document',
    kind: 'page',
    format: 'markdown',
    summary: 'A written doc in Markdown: a plan, spec, report, notes or a README.',
    intents: ['document', 'doc', 'write', 'writeup', 'plan', 'spec', 'proposal', 'report', 'notes', 'memo', 'readme', 'summary', 'markdown', 'md', 'rfc'],
    useWhen: ['The content is mostly words, headings, lists and tables', 'People will comment on paragraphs or edit the text by hand'],
    avoidWhen: ['It needs layout, styling or interaction (web-page)', 'It is mostly one diagram (diagram)'],
    steps: ['Write index.md (or any one .md file).', 'Create it with exhibit_create, or `arteffect create --name <n> plan.md`.'],
    rules: ['People can edit Markdown by hand in the viewer; read the latest version before you patch it.', '```mermaid code blocks draw as diagrams inside the page.'],
    example: { files: { 'index.md': '# Launch plan\n\n## Goals\n\n- Ship the beta to 50 teams\n\n## Timeline\n\n```mermaid\nflowchart LR\n  Beta --> Feedback --> GA\n```\n' } },
    related: ['web-page', 'diagram'],
  },
  {
    id: 'web-page',
    title: 'Web page',
    kind: 'page',
    format: 'html',
    summary: 'A self-contained HTML page: a dashboard, a styled report, a landing page, or a small app or one-page prototype.',
    intents: ['html', 'web', 'page', 'website', 'landing', 'dashboard', 'app', 'tool', 'calculator', 'interactive', 'game', 'widget', 'styled', 'single page', 'prototype'],
    useWhen: ['It needs layout, styling, charts or scripts', 'One screen, or a small app that switches screens with state'],
    avoidWhen: ['People compare several versions side by side (mockups)', 'It is plain text (document)'],
    steps: ['Write index.html with its CSS and JS inline, or in files next to it.', 'List any host it loads from in network, e.g. ["cdn.jsdelivr.net"]; nothing else loads.', 'Create it with exhibit_create.'],
    rules: ['The page runs sandboxed with no network unless hosts are listed.', 'Put named data in data files (data: {"sales": "data/sales.json"}) so updates are small diffs.', 'People can comment on any element; comments carry its selector and HTML.'],
    example: { files: { 'index.html': '<!doctype html>\n<html><head><meta charset="utf-8"><title>Signups</title>\n<style>body{font:16px system-ui;margin:2rem}.n{font-size:3rem;font-weight:700}</style></head>\n<body><h1>Signups this week</h1><p class="n" id="n">0</p>\n<script>document.getElementById("n").textContent = (1234).toLocaleString()</script>\n</body></html>\n' } },
    related: ['prototype', 'document', 'table'],
  },
  {
    id: 'react',
    title: 'React component',
    kind: 'page',
    format: 'react',
    summary: 'A React component in App.jsx or App.tsx, bundled with React into one page that runs offline.',
    intents: ['react', 'react component', 'component', 'jsx', 'tsx', 'hooks', 'usestate', 'react app', 'ui component', 'stateful ui'],
    useWhen: ['The UI has state that is easier to write as components and hooks', 'You are prototyping a component that will live in a React codebase'],
    avoidWhen: ['Static content or a little script is enough (web-page)', 'It needs npm packages other than react and react-dom', 'People compare several screens side by side (mockups)'],
    steps: [
      'Write App.jsx (or App.tsx) with `export default function App()`; it is mounted into #root for you.',
      'Split it into more .jsx/.tsx/.js/.ts files and import them with relative paths; import .css files for styles.',
      'Create it with exhibit_create. If it doesn\'t compile, the result says where; fix it with exhibit_patch.',
    ],
    rules: [
      'Only react and react-dom can be imported from outside the exhibit (React 19). No other npm packages, CDNs, Tailwind or frameworks.',
      'The viewer bundles it locally with React inline, so it needs no network; it runs sandboxed like an HTML page.',
      'People can switch to the source, and comment on any element.',
    ],
    example: {
      files: {
        'App.jsx': "import { useState } from 'react';\nimport './App.css';\n\nexport default function App() {\n  const [count, setCount] = useState(0);\n  return (\n    <main>\n      <h1>Counter</h1>\n      <button onClick={() => setCount(count + 1)}>Clicked {count} times</button>\n    </main>\n  );\n}\n",
        'App.css': 'main { font: 16px system-ui; padding: 2rem; }\nbutton { font: inherit; padding: 0.5rem 1rem; }\n',
      },
    },
    related: ['web-page', 'prototype'],
  },
  {
    id: 'table',
    title: 'Table',
    kind: 'page',
    format: 'data',
    summary: 'Rows and columns in CSV, TSV or JSON, shown as a table with a raw view.',
    intents: ['table', 'data', 'csv', 'tsv', 'json', 'rows', 'spreadsheet', 'dataset', 'list', 'records', 'results'],
    useWhen: ['The content is records people scan and compare', 'The data feeds other exhibits'],
    avoidWhen: ['People need charts or formatting (web-page with a data file)'],
    steps: ['Write data.csv (or .tsv, or data.json as an array of objects).', 'Create it with exhibit_create.'],
    rules: ['Keep one record per row so diffs between versions read cleanly.'],
    example: { files: { 'data.csv': 'team,seats,plan\nAcme,40,Pro\nGlobex,12,Team\n' } },
    related: ['web-page'],
  },
  {
    id: 'drawing',
    title: 'Drawing',
    kind: 'picture',
    format: 'svg',
    summary: 'A vector drawing in SVG: an illustration, an icon, a chart or a custom diagram.',
    intents: ['svg', 'drawing', 'draw', 'illustration', 'icon', 'logo', 'vector', 'chart', 'graphic', 'architecture', 'sketch', 'figure'],
    useWhen: ['You need exact positions and styling that Mermaid can\'t lay out', 'People zoom in and comment on one shape'],
    avoidWhen: ['A flowchart or sequence Mermaid can lay out for you (diagram)'],
    steps: ['Write index.svg with a viewBox.', 'Give shapes ids so comments on them are easy to act on.', 'Create it with exhibit_create.'],
    rules: ['Scripts don\'t run in a Picture; keep it static SVG.', 'Comments pin to a spot or to one element.'],
    example: { files: { 'index.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120"><rect id="api" x="10" y="30" width="90" height="60" rx="8" fill="#4A1FFF"/><rect id="db" x="140" y="30" width="90" height="60" rx="8" fill="#FFD21F"/><path d="M100 60H140" stroke="#333" stroke-width="3"/></svg>\n' } },
    related: ['diagram', 'image'],
  },
  {
    id: 'diagram',
    title: 'Diagram',
    kind: 'picture',
    format: 'mermaid',
    summary: 'A Mermaid diagram laid out for you: flowchart, sequence, state, ER, class, Gantt or mind map.',
    intents: ['diagram', 'mermaid', 'mmd', 'flowchart', 'flow chart', 'sequence', 'state machine', 'erd', 'er diagram', 'class diagram', 'gantt', 'timeline', 'mindmap', 'graph', 'architecture', 'process'],
    useWhen: ['Boxes and arrows where the layout can be automatic', 'People may want to edit the diagram text by hand'],
    avoidWhen: ['Exact positions or custom styling matter (drawing)', 'The diagram belongs inside a doc (a ```mermaid block in a document)'],
    steps: ['Write diagram.mmd (any .mmd file).', 'Create it with exhibit_create.'],
    rules: ['People can switch to the source and edit it by hand.', 'Comments can point at one node.'],
    example: { files: { 'diagram.mmd': 'sequenceDiagram\n  Agent->>arteffect: exhibit_create\n  arteffect-->>Person: shows it in the viewer\n  Person->>Agent: comment\n' } },
    related: ['drawing', 'document'],
  },
  {
    id: 'image',
    title: 'Image',
    kind: 'picture',
    format: 'image',
    summary: 'A PNG, JPG, GIF, WebP or AVIF: a screenshot, render, photo or chart image.',
    intents: ['image', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'screenshot', 'photo', 'render', 'picture', 'plot'],
    useWhen: ['You already have the image (a screenshot, a plot your code saved)'],
    avoidWhen: ['You are drawing it yourself (drawing or diagram, which people can comment on by element)'],
    steps: ['Save the image to a file.', 'Create it from the CLI, since images are binary.'],
    rules: ['Binary files go through `arteffect create`, not exhibit_create.'],
    example: { command: 'arteffect create --name "Checkout screenshot" checkout.png' },
    related: ['drawing', 'pdf'],
  },
  {
    id: 'pdf',
    title: 'PDF',
    kind: 'picture',
    format: 'pdf',
    summary: 'A PDF with page arrows and comments pinned to a spot on a page.',
    intents: ['pdf', 'paper', 'slides export', 'printout', 'contract', 'invoice', 'scan'],
    useWhen: ['The thing already exists as a PDF and people review it page by page'],
    avoidWhen: ['You are writing it yourself (document or web-page, which people can edit and diff)'],
    steps: ['Create it from the CLI, since PDFs are binary.'],
    rules: ['Binary files go through `arteffect create`, not exhibit_create.'],
    example: { command: 'arteffect create --name "Signed contract" contract.pdf' },
    related: ['image', 'document'],
  },
  {
    id: 'cad-model',
    title: 'CAD model',
    kind: '3d',
    format: 'cad',
    summary: 'A 3D part made from a CadQuery or OpenSCAD script, rebuilt to STEP on every change.',
    intents: ['cad', '3d', 'model', 'part', 'bracket', 'enclosure', 'case', 'mount', 'assembly', 'step', 'stl', 'mesh', 'print', '3d print', 'cadquery', 'openscad', 'mechanical'],
    useWhen: ['A physical part or assembly people orbit and comment on by face or edge'],
    avoidWhen: ['A flat dimensioned drawing is enough (drawing)'],
    steps: [
      'Write model.py (CadQuery or build123d) that exports STEP to the path in ARTEFFECT_OUTPUT, or an OpenSCAD model.scad.',
      'Put dimensions as named parameters at the top, and name the part so face comments say which part they are on.',
      'Create it with `arteffect create --name <n> model.py --source model.py`, which runs the script and saves model.step.',
      'To change it, edit model.py and run `arteffect write <id> model.py` (rebuilds into the same version).',
    ],
    rules: [
      'Make models in code whenever you can, so every change (including one for a comment on a face or edge) is a reviewable script edit.',
      'Export the part with a name, e.g. cq.exporters.export(cq.Assembly().add(part, name="bracket"), os.environ["ARTEFFECT_OUTPUT"]).',
      'You can also edit model.py with exhibit_patch, then run `arteffect build <id>`; or `arteffect show <id> --out dir`, edit, `arteffect write <id> dir/model.py`.',
      'An existing CAD exhibit gets a script with `arteffect write <id> model.py`, then `arteffect build <id> --source model.py`.',
      'Pass --python <path> or set ARTEFFECT_PYTHON when CadQuery lives in its own environment.', 'A mesh or STEP file you already have can go in directly: `arteffect create --name <n> part.stl`.'],
    example: { command: 'arteffect create --name "Wall bracket" model.py --source model.py' },
    related: ['drawing'],
  },
  {
    id: 'mockups',
    title: 'Mockups to compare',
    kind: 'board',
    format: 'canvas',
    summary: 'Static artboards side by side: options, variations or iterations of a screen to compare and comment on.',
    intents: ['mockup', 'mockups', 'mock up', 'compare', 'comparison', 'options', 'variations', 'alternatives', 'iterations', 'versions side by side', 'design review', 'explore', 'wireframe', 'screens', 'static', 'artboard'],
    useWhen: ['People pick between options, or see how a design changed', 'Several screens reviewed at a glance'],
    avoidWhen: ['People should click through the screens (prototype)', 'One screen only (web-page)'],
    steps: [
      'Write each option as its own HTML file under boards/.',
      'List them in canvas.json as artboards in a row, each with "mode": "static".',
      'To iterate, add a new artboard and file at x + width + 80 instead of overwriting, so people can compare.',
      'To let people see a static board in light and dark, add "controls": ["theme"] to it instead of drawing both.',
    ],
    rules: [
      'A static artboard is a picture of a screen: its own scripts don\'t run, and clicks pin comments instead of pressing buttons.',
      'Every artboard file must exist; artboard ids are unique across the board.',
    ],
    example: {
      files: {
        'canvas.json': JSON.stringify({ pages: [{ id: 'main', name: 'Pricing', artboards: [board('a', 'Option A', 'boards/a.html', 0, 'static'), board('b', 'Option B', 'boards/b.html', 720, 'static')] }] }, null, 2) + '\n',
        'boards/a.html': '<!doctype html><body style="font:16px system-ui;padding:2rem"><h1>Pro $12</h1><button>Start trial</button></body>\n',
        'boards/b.html': '<!doctype html><body style="font:16px system-ui;padding:2rem;background:#f5f3ff"><h1>Pro $12/mo</h1><p>Billed yearly</p><button>Start free</button></body>\n',
      },
    },
    related: ['prototype', 'web-page'],
  },
  {
    id: 'prototype',
    title: 'Click-through prototype',
    kind: 'board',
    format: 'canvas',
    summary: 'Interactive artboards people click through: a flow of live screens that link to each other.',
    intents: ['prototype', 'click through', 'clickable', 'flow', 'user flow', 'onboarding', 'signup', 'checkout', 'journey', 'interactive', 'live', 'navigate', 'wizard', 'screens', 'animation', 'animated', 'replay', 'dark mode', 'controls'],
    useWhen: ['People walk through a flow screen by screen', 'Hover, state or animation matters'],
    avoidWhen: ['One screen that changes with state (web-page: a small app)', 'Options to compare, not a flow (mockups)'],
    steps: [
      'Write one HTML file per screen under boards/.',
      'List them in canvas.json as artboards; "mode": "interactive" is the default.',
      'Whether a board counts as interactive (the pointer mark, the Interact button, the Interact tool) depends on its content: the viewer looks for buttons, fields and links people can use. Don\'t set "interactive" by default. Set "interactive": true only when clicks are handled from script with nothing button-like on screen (a canvas game), and false for a board whose links are incidental. Controls alone don\'t make a board interactive: a chart with Replay and Shuffle is not.',
      'Link screens with <a href="b.html"> (another board\'s file) or href="#board:<id>"; in the Play tool the canvas moves there.',
      'Don\'t build Replay, Pause or dark mode buttons into a board. Declare them: "controls": ["replay", "pause", "theme"] on the artboard (or on the page for all its boards). The viewer draws them above the board and they need no code: replay reloads it, pause freezes CSS animations and video, theme flips its prefers-color-scheme styles and sets data-theme on <html>.',
      'For the board\'s own helpers, add {"id": "next", "label": "Next step", "icon": "arrow-right"} (a button), with "toggle": true (on/off) or "options": ["Monthly", "Yearly"] (a choice), and handle them in the board: window.arteffectControls = { next() {...}, billing(v) {...} }. window.arteffect.set("next", { disabled: true }) greys one out.',
    ],
    rules: [
      'Scripts run inside each board, sandboxed, with no network unless listed.',
      'Every artboard file must exist; artboard ids are unique across the board.',
      'Give inline <svg> icons a width and height (or CSS size): unsized, they fill the whole width.',
      'Control icons: replay, play, pause, sun, moon, arrow-right, arrow-left, arrow-up, arrow-down, shuffle, grid, eye, layers, maximize, reset, plus, minus, check, star, refresh, list, type, image, zap. Without an icon the label shows. Up to 5 show; the rest fold into More. Expand is added to every board on its own, and Interact to boards whose content people use.',
    ],
    example: {
      files: {
        'canvas.json': JSON.stringify({ pages: [{ id: 'main', name: 'Signup', artboards: [{ ...board('start', 'Start', 'boards/start.html', 0, 'interactive'), controls: ['replay', 'theme'] }, board('done', 'Done', 'boards/done.html', 720, 'interactive')] }] }, null, 2) + '\n',
        'boards/start.html': '<!doctype html><body style="font:16px system-ui;padding:2rem"><h1>Create account</h1><a href="#board:done">Continue</a></body>\n',
        'boards/done.html': '<!doctype html><body style="font:16px system-ui;padding:2rem"><h1>You\'re in</h1><a href="start.html">Back</a></body>\n',
      },
    },
    related: ['mockups', 'web-page'],
  },
  {
    id: 'live-board',
    title: 'Live board (the running app)',
    kind: 'board',
    format: 'canvas',
    summary: 'Artboards that show routes of the repo\'s own running dev server, so people comment on the real app and see each change land through its hot reload.',
    intents: ['live board', 'live app', 'running app', 'dev server', 'localhost', 'the app itself', 'real app', 'hot reload', 'iterate on the app', 'review the app', 'breakpoints', 'responsive', 'phone and desktop'],
    useWhen: ['The thing to review is the repo\'s own app, not a mockup of it', 'The same screen at several widths or themes, kept current as the code changes'],
    avoidWhen: ['An idea that doesn\'t exist in the code yet (mockups or prototype)', 'Something to keep as it looks today: live boards always show the app as it is now'],
    steps: [
      'Quickest: `arteffect live new --at /settings` (or `--at "the new invoice dialog"`) makes the board, with the dev server from package.json, or opens the one already there for that route. A page said in words opens at "/": work out its route from the code, save it with `arteffect live save <id> --path <route> [--step "<button text>"]...`, then `arteffect live check <id>` and look at the picture.',
      'By hand: in canvas.json, add "app": {"url": "http://localhost:5173", "start": "npm run dev"}: the dev server on this machine, and the command that starts it from the repo root.',
      'Give each live artboard "path" (a route, e.g. "/settings") instead of "file", and the size to show it at (e.g. 1280 x 800, or 390 x 844 for a phone). Name boards by what differs between them (e.g. "Desktop", "Phone, dark"): the route already shows under the name.',
      'The viewer shows the app through a proxy that adds the comment picker. When the app isn\'t running, the board says so and offers Start dev server, which runs "start".',
      'A comment on a live board names the element and the app url. Change the app\'s source: its hot reload updates every board showing it. Don\'t edit the exhibit to show a change.',
    ],
    rules: [
      '"app.url" is a dev server on this machine (http://localhost:<port> or 127.0.0.1). A board has "file" or "path", never both; file boards (mockups) can sit beside live ones.',
      'A page that needs clicks after load (a tab, a dialog) gets "steps": [{"click": "<visible text of the button or link>"}] on its live artboards, replayed each time the page loads. Prefer a route that reaches the page directly; never click something that changes data.',
      'Live boards open only on the machine running arteffect (not over the tailnet), and `arteffect check` and PR previews skip them.',
    ],
    example: {
      files: {
        'canvas.json': JSON.stringify({ app: { url: 'http://localhost:5173', start: 'npm run dev' }, pages: [{ id: 'settings', name: 'Settings', artboards: [{ id: 'desktop', name: 'Desktop', path: '/settings', x: 0, y: 0, width: 1280, height: 800 }, { id: 'phone', name: 'Phone', path: '/settings', x: 1360, y: 0, width: 390, height: 844 }] }] }, null, 2) + '\n',
      },
    },
    related: ['prototype', 'mockups'],
  },
  {
    id: 'deck',
    title: 'Slide deck',
    kind: 'deck',
    format: 'slides',
    summary: 'Slides in one file (slides.md or slides.html) that people step through, present full screen and export to PDF.',
    intents: ['slides', 'slide deck', 'deck', 'presentation', 'present', 'keynote', 'powerpoint', 'pitch', 'talk', 'readout', 'review deck', 'all hands'],
    useWhen: ['A review, plan, readout or pitch shown one point at a time', 'Someone will present it to people'],
    avoidWhen: ['A long text people read at their own pace (document)', 'Several screens to compare (mockups)'],
    steps: [
      'Write slides.md: Markdown, with a line of --- between slides. A line starting "Note:" begins that slide\'s speaker notes.',
      'Or write slides.html when you want your own design: one top-level <section> per slide, notes in <aside class="notes">.',
      'Create it with exhibit_create, or `arteffect create --name <n> slides.md`.',
    ],
    rules: [
      'Every slide is laid out at 1920 x 1080 and scaled to fit, so size text for that: 40-64px headings, 28-36px body. Never let a slide scroll.',
      'Keep a slide to one idea: a title and up to five short points, one big number, one chart, or one quote.',
      'In Markdown, put layout hints in a comment at the top of a slide: <!-- .title --> (cover), <!-- .ink --> (dark), <!-- .big --> (one big number), <!-- .center -->. Images and charts are files next to the entry.',
      'A theme.css next to slides.md loads after the default theme, so it only needs what you change (section, h1, h2, .ink, --accent).',
      'In slides.html style section, not body > section, and give each slide its own layout; scripts run sandboxed.',
      'Comments carry the slide number (anchor page "3" is the third slide) and, when pinned, the element\'s selector.',
    ],
    example: {
      files: {
        'slides.md': '<!-- .title .ink -->\n# Launch review\n\nWhat shipped, what we learned\n\n---\n\n## Four things today\n\n1. What shipped\n2. Load time\n3. Usage\n4. What\'s next\n\nNote: Keep this quick.\n\n---\n\n<!-- .big -->\n## Boards open 33x faster\n\n**1.8s**\n\nwas 59s for 36 boards\n',
      },
    },
    related: ['document', 'web-page'],
  },
];

export const KIND_ENTRIES: KindEntry[] = KINDS.map(kindEntry);

export type CatalogEntry = ({ type: 'kind' } & KindEntry) | ({ type: 'guide' } & Guide);

/** Finds an entry by id, title, or a format name ("mermaid" finds the diagram guide). */
export function lookupEntry(id: string): CatalogEntry | undefined {
  const q = id.trim().toLowerCase();
  const kind = KIND_ENTRIES.find((k) => k.id === q || k.title.toLowerCase() === q);
  if (kind) return { type: 'kind', ...kind };
  const guide = GUIDES.find((g) => g.id === q || g.title.toLowerCase() === q) ?? GUIDES.find((g) => g.format === q || FORMAT_INFO[g.format].label.toLowerCase() === q);
  return guide ? { type: 'guide', ...guide } : undefined;
}

// ---- search -------------------------------------------------------------------

const STOP = new Set('a an and are as at be but by can do for from have how i in into is it its let make me my of on or our please should show so some that the their them then there this to up us want we what when where which with would you your need create build put'.split(' '));

/** Lowercase words with simple plural and -ing/-ed endings dropped, so "comparing" meets "compare". */
function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w)).map(stem);
}

function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('es') && !w.endsWith('ses')) return w.slice(0, -1);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

const near = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));

export interface SearchHit {
  id: string;
  type: 'kind' | 'guide';
  title: string;
  kind: ExhibitKind;
  summary: string;
  /** The query words that matched, for the agent to judge the pick. */
  matched: string[];
  score: number;
}

/**
 * Ranks catalog entries against a plain description of what the agent is making. Intent
 * phrases weigh most, then the title, then the "use it when" lines. Guides rank above kinds
 * on a tie, since a guide says exactly what to write. Runs offline and needs no model.
 */
export function searchCatalog(query: string, limit = 3): SearchHit[] {
  const q = words(query);
  const phrase = ' ' + q.join(' ') + ' ';
  if (!q.length) return [];
  const score = (e: { title: string; intents: string[]; useWhen: string[]; summary: string }) => {
    const matched = new Set<string>();
    let s = 0;
    for (const intent of e.intents) {
      const iw = words(intent);
      if (iw.length > 1 && phrase.includes(' ' + iw.join(' ') + ' ')) { s += 4; iw.forEach((w) => matched.add(w)); continue; }
      for (const w of q) if (iw.length === 1 && near(w, iw[0])) { s += 3; matched.add(w); }
    }
    for (const w of q) {
      if (words(e.title).some((t) => near(w, t))) { s += 2; matched.add(w); }
      if (words(e.useWhen.join(' ') + ' ' + e.summary).some((t) => near(w, t))) { s += 1; matched.add(w); }
    }
    return { s, matched: [...matched] };
  };
  const hits: SearchHit[] = [];
  for (const g of GUIDES) {
    const { s, matched } = score(g);
    if (s > 0) hits.push({ id: g.id, type: 'guide', title: g.title, kind: g.kind, summary: g.summary, matched, score: s + 0.5 });
  }
  for (const k of KIND_ENTRIES) {
    const { s, matched } = score(k);
    if (s > 0) hits.push({ id: k.id, type: 'kind', title: k.title, kind: k.id, summary: k.summary, matched, score: s });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ---- text for agents ------------------------------------------------------------

const list = (items: string[]) => items.map((i) => `- ${i}`).join('\n');

/** The catalog at a glance: each kind, its formats and its guides. */
export function catalogOverview(): string {
  const lines = ['Exhibit kinds. Look one up with `arteffect kinds show <id>` (or exhibit_kinds with id), or search with `arteffect kinds "<what you are making>"`.', ''];
  for (const k of KIND_ENTRIES) {
    lines.push(`${k.title} (${k.id}): ${k.summary}`);
    for (const id of k.guides) {
      const g = GUIDES.find((x) => x.id === id)!;
      lines.push(`  ${g.id.padEnd(12)} ${g.summary}`);
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

/** One entry in full, as Markdown, ready to follow. */
export function formatEntry(e: CatalogEntry): string {
  if (e.type === 'kind') {
    const formats = e.formats.map((f) => `- ${f.label} (${f.files}): people can ${f.can.length ? f.can.join(', ') : 'view and comment on it'}`);
    return [
      `# ${e.title}`,
      e.summary,
      `People ${e.gesture} it.`,
      `## Use it when\n${list(e.useWhen)}`,
      `## Pick something else when\n${list(e.avoidWhen)}`,
      `## Formats (worked out from the entry file's name)\n${formats.join('\n')}`,
      `## Guides\n${list(e.guides.map((id) => `${id}: ${GUIDES.find((g) => g.id === id)!.summary}`))}`,
    ].join('\n\n');
  }
  const kind = KIND_INFO[e.kind].label;
  const example = 'command' in e.example
    ? '```sh\n' + e.example.command + '\n```'
    : Object.entries(e.example.files).map(([path, body]) => `${path}\n\`\`\`\n${body.trimEnd()}\n\`\`\``).join('\n\n');
  return [
    `# ${e.title} (${kind}, ${FORMAT_INFO[e.format].label})`,
    e.summary,
    `## Use it when\n${list(e.useWhen)}`,
    `## Pick something else when\n${list(e.avoidWhen)}`,
    `## How\n${e.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
    `## Rules\n${list(e.rules)}`,
    `## Example\n${example}`,
    `Related: ${e.related.join(', ')}`,
  ].join('\n\n');
}

/** Search results as text, with the best entry printed in full so one call is usually enough. */
export function formatSearch(query: string, hits: SearchHit[]): string {
  if (!hits.length) return `Nothing in the catalog matches "${query}".\n\n${catalogOverview()}`;
  const [best, ...others] = hits;
  const entry = lookupEntry(best.id)!;
  const more = others.length ? `\n\nAlso close: ${others.map((h) => `${h.id} (${h.summary})`).join('; ')}` : '';
  return `Best match for "${query}": ${best.id} (matched ${best.matched.join(', ')})\n\n${formatEntry(entry)}${more}`;
}
