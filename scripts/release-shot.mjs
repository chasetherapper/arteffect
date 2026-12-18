#!/usr/bin/env node
/**
 * Pictures for the What's new window, taken from the REAL app (releases/skills/app-pictures/SKILL.md).
 *
 * A release picture must look like arteffect, not like a drawing of it. This runs the real
 * workbench page (desktop/dist/terminal.html, with only the native shell stubbed, as
 * scripts/check-workbench.mjs does) against a real viewer on a staged library of fictional
 * projects, follows a scene's steps, and saves a screenshot in light and in dark:
 *
 *   node scripts/release-shot.mjs releases/0.3.0/new-tab.shot.json
 *       -> releases/0.3.0/new-tab.png and releases/0.3.0/new-tab.dark.png
 *   node scripts/release-shot.mjs --all 0.3.0          every *.shot.json of the release
 *   node scripts/release-shot.mjs --dump sidebar [scene.json]
 *       print what a frame shows (text, ids, data- attributes) after the scene's steps, to find
 *       the selectors for the next step
 *
 * Needs a build (npm run build && node scripts/build-terminal.mjs) and Playwright's Chromium.
 *
 * A scene (<name>.shot.json):
 *   {
 *     "window": [860, 580],            // the app window, CSS px (screenshots are 2x)
 *     "layout": "tabs" | "sidebar",     // tabs on top (default) or the sidebar
 *     "project": "landing-page",        // scope to one staged project (or leave out: all)
 *     "open": "landing-page",           // an exhibit id to show first (see --dump stage)
 *     "steps": [                        // in order; "in" picks the frame (default "app")
 *       { "in": "bar", "click": "#wbPlus" },
 *       { "in": "pane", "fill": ["#ntq", "A pricing page"] },
 *       { "settings": "projects" },     // open Settings on a page
 *       { "press": "Escape" }, { "hover": "..." }, { "wait": 400 }, { "wait": "text=Saved" },
 *       { "in": "page", "select": "p >> nth=0" }   // drag across an element's text
 *     ],
 *     "clip": { "in": "settings", "selector": "#modalbg [role=dialog]", "pad": 24 }   // optional crop
 *   }
 * Frames: app (the window), bar (tabs on top) or sidebar (the same frame), pane (the exhibit on
 * screen), page (the exhibit's own document inside the pane), settings, switcher. Selectors are Playwright's (CSS, text=..., role=...).
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
for (const f of ['dist/viewer/server.js', 'desktop/dist/terminal/terminal.js']) {
  if (!existsSync(join(root, f))) fail(`Missing ${f}: run npm run build && node scripts/build-terminal.mjs`);
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const args = process.argv.slice(2);
let dump = null;
let scenes = [];
if (args[0] === '--dump') {
  dump = args[1] ?? 'app';
  if (args[2]) scenes = [resolve(args[2])];
} else if (args[0] === '--all') {
  const dir = join(root, 'releases', args[1] ?? fail('Usage: release-shot.mjs --all <version>'));
  scenes = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.shot.json')).map((f) => join(dir, f)) : [];
  if (!scenes.length) fail(`No *.shot.json in ${dir}`);
} else if (args.length) scenes = args.map((a) => resolve(a));
else fail(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(2, 36).map((l) => l.replace(/^ \* ?/, '')).join('\n'));

// ---- the stage: fictional projects with real exhibits (examples/), in a throwaway home -------
const stage = realpathSync(mkdtempSync(join(tmpdir(), 'arteffect-shot-')));
const home = join(stage, 'home');
const coding = join(stage, 'Coding');
mkdirSync(home, { recursive: true });
/** Project -> the examples/ exhibits in it. Fictional names only (releases/WRITING.md). */
const PROJECTS = {
  'landing-page': ['launch-dashboard', 'launch-deck', 'arteffect-ui', 'status-badge'],
  harbor: ['linear-issues', 'prototype-demo', 'release-notes'],
  migrate: ['board-controls', 'react-counter'],
};
const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 'Sam', GIT_AUTHOR_EMAIL: 'sam@example.com', GIT_COMMITTER_NAME: 'Sam', GIT_COMMITTER_EMAIL: 'sam@example.com' } });
// landing-page's "running app" (releases/kit/stage/app), for live boards: {{APP_URL}} in a staged
// file becomes its address.
const kit = join(root, 'releases/kit/stage');
const appServer = createServer((req, res) => {
  let path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (path.endsWith('/')) path += 'index.html';
  // Only files inside the staged app folder.
  const appDir = resolve(kit, 'app');
  const file = resolve(appDir, '.' + path);
  if (!file.startsWith(appDir + sep)) return res.writeHead(404).end();
  const type = { html: 'text/html', css: 'text/css', js: 'text/javascript', png: 'image/png', svg: 'image/svg+xml' }[file.split('.').pop()] ?? 'application/octet-stream';
  try {
    res.writeHead(200, { 'content-type': type }).end(readFileSync(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => appServer.listen(0, '127.0.0.1', done));
const appUrl = `http://localhost:${appServer.address().port}`;
const fillIn = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const f = join(dir, e.name);
    if (e.isDirectory()) fillIn(f);
    else if (/\.(json|md|html)$/.test(e.name)) writeFileSync(f, readFileSync(f, 'utf8').replaceAll('{{APP_URL}}', appUrl));
  }
};
for (const [name, exhibits] of Object.entries(PROJECTS)) {
  const repo = join(coding, name);
  mkdirSync(join(repo, 'exhibits'), { recursive: true });
  for (const ex of exhibits) cpSync(join(root, 'examples', ex), join(repo, 'exhibits', ex), { recursive: true });
  // The staged library's own exhibits (a Markdown plan, a Board with pictures and live artboards).
  if (existsSync(join(kit, name))) cpSync(join(kit, name), repo, { recursive: true });
  fillIn(join(repo, 'exhibits'));
  writeFileSync(join(repo, 'README.md'), `# ${name}\n`);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'Start');
}
const realEnv = { ...process.env }; // for the browser, which must not see the staged HOME
process.env.HOME = stage; // nothing of the person's own setup leaks into a picture
// The agents a person usually has (their config folders are what makes them "installed"), and
// none of CI's or a cloud session's own settings.
for (const d of ['.claude', '.codex', '.config/opencode']) mkdirSync(join(stage, d), { recursive: true });
process.env.USER = process.env.LOGNAME = 'sam';
writeFileSync(join(stage, '.gitconfig'), '[user]\n\tname = Sam Rivera\n\temail = sam@example.com\n');
for (const k of ['GITHUB_ACTIONS', 'CLAUDE_CODE_REMOTE', 'CODESPACES', 'CI']) delete process.env[k];
// Connected, as `arteffect setup` leaves them (the New tab page offers only connected agents).
try {
  execFileSync(process.execPath, [join(root, 'dist/cli.js'), 'setup', '--yes'], { cwd: stage, stdio: 'ignore', env: { ...process.env, ARTEFFECT_HOME: home, ARTEFFECT_CONFIG: join(home, 'config.json') } });
} catch {}
process.env.ARTEFFECT_HOME = home;
process.env.ARTEFFECT_CONFIG = join(home, 'config.json');
writeFileSync(process.env.ARTEFFECT_CONFIG, JSON.stringify({ onboarded: "0.3.0", scanRoots: [coding] }));

const { Workspace } = await import(join(root, 'dist/workspace.js'));
const { startViewer } = await import(join(root, 'dist/viewer/server.js'));
const { chromium } = createRequire(import.meta.url)('playwright');

const ws = await Workspace.open();
process.chdir(stage);
const viewer = await startViewer(ws, { port: 0 });
const desktop = createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  if (!/^\/(terminal\.html|terminal\/[\w./-]+)$/.test(path) || path.includes('..')) return res.writeHead(404).end();
  const type = { html: 'text/html', js: 'text/javascript', css: 'text/css', ttf: 'font/ttf', woff2: 'font/woff2' }[path.split('.').pop()] ?? 'application/octet-stream';
  try {
    res.writeHead(200, { 'content-type': type }).end(readFileSync(join(root, 'desktop/dist', path)));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => desktop.listen(0, '127.0.0.1', done));
const host = `http://127.0.0.1:${desktop.address().port}`;
// The browser keeps the real HOME and a mock keychain: on a Mac, Chromium with the staged HOME
// looks for a keychain there and macOS asks "Keychain Not Found" on every run.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, env: realEnv, args: ['--use-mock-keychain', '--password-store=basic'] });

/** Opens the workbench for a scene in one colour scheme and runs its steps. */
async function stageScene(scene, scheme) {
  // "{project:harbor}" anywhere in a scene is that staged project's folder.
  scene = JSON.parse(JSON.stringify(scene).replace(/\{project:([a-z0-9-]+)\}/g, (_, p) => join(coding, p)));
  const [w, h] = scene.window ?? [860, 580];
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dump ? 1 : 2, colorScheme: scheme });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Data the stage can't have (GitHub, SSH hosts): the real UI, fed made-up answers.
  // No setup problems ("Agents run an old arteffect build") in a picture, unless a scene asks.
  const api = { '/api/health': { issues: [] }, ...(scene.api ?? {}) };
  const dashboards = [];
  if (scene.github) {
    const g = scene.github;
    const repo = join(coding, g.project ?? 'landing-page');
    const id = 'gh-dash-' + createHash('sha1').update(repo).digest('hex').slice(0, 12);
    const slug = g.slug ?? `acme/${g.project ?? 'landing-page'}`;
    const prs = g.prs ?? [];
    const issues = g.issues ?? [];
    const now = Date.now();
    const item = (x, i) => ({ number: x.number ?? 200 - i, title: x.title, state: x.state ?? 'OPEN', draft: !!x.draft, stateReason: null, url: `https://github.com/${slug}/pull/${x.number ?? 200 - i}`, createdAt: new Date(now - (i + 2) * 3600e3).toISOString(), updatedAt: new Date(now - (x.minutesAgo ?? i * 47) * 60e3).toISOString(), author: x.author ?? 'sam', labels: x.labels ?? [], comments: x.comments ?? 0, review: x.review ?? null, branch: x.branch ?? null, checks: x.checks ?? 'SUCCESS' });
    api['/api/github/status'] = { available: true, slug, id };
    api['/api/github/list?id=' + encodeURIComponent(id) + '&kind=pr'] = { repo, slug, counts: { prs: prs.length, issues: issues.length }, total: prs.length, items: prs.map(item) };
    api['/api/github/list?id=' + encodeURIComponent(id) + '&kind=issue'] = { repo, slug, counts: { prs: prs.length, issues: issues.length }, total: issues.length, items: issues.map(item) };
    // A pull request's detail, for a scene that picks one: "checks" as [{name, workflow, result:
    // passed|failed|pending|skipped, seconds}], "files" as [{path, additions, deletions}], "body".
    prs.forEach((x, i) => {
      const n = x.number ?? 200 - i;
      const at = (min) => new Date(now - min * 60e3).toISOString();
      const runs = (x.ci ?? []).map((c, k) => ({ name: c.name, workflow: c.workflow ?? 'CI', result: c.result ?? 'passed', queued: false, url: `https://github.com/${slug}/actions/runs/${9000 + k}`, startedAt: at((x.minutesAgo ?? 5) - 0.2), completedAt: c.result === 'pending' ? null : new Date(now - (x.minutesAgo ?? 5) * 60e3 + (c.seconds ?? 60) * 1e3).toISOString() }));
      const files = (x.files ?? []).map((f) => ({ changeType: 'MODIFIED', additions: 0, deletions: 0, ...f }));
      api[`/api/github/item?id=${encodeURIComponent(id)}&kind=pr&n=${n}`] = {
        ...item(x, i), kind: 'pr', slug, html: x.body ?? '', closedAt: null, canUpdate: true, canWrite: true, canLabel: true, timeline: [],
        labels: x.labels ?? [], mergedAt: null, mergedBy: null, head: x.branch ?? 'feature', base: 'main', fork: false,
        additions: files.reduce((a, f) => a + f.additions, 0), deletions: files.reduce((a, f) => a + f.deletions, 0), changedFiles: files.length,
        commits: x.commits ?? 3, files, mergeable: 'MERGEABLE', mergeState: x.checks === 'FAILURE' ? 'UNSTABLE' : 'CLEAN', review: x.review ?? null,
        methods: ['squash', 'merge'], checkState: x.checks ?? 'SUCCESS', checks: runs,
      };
    });
    // The repo's labels, for the label picker: [{name, color, description}].
    api['/api/github/labels?id=' + encodeURIComponent(id)] = { labels: g.labels ?? [] };
    api['/api/github/local'] = { branch: 'main', uncommitted: 0, changes: [], pushed: true, unpushed: 0, writer: null, ...(g.local ?? {}) };
    dashboards.push({ repo, openedAt: new Date(now).toISOString() });
    scene = { ...scene, open: scene.open ?? id };
  }
  writeFileSync(join(home, 'github-dashboards.json'), JSON.stringify({ dashboards }));
  for (const [path, body] of Object.entries(api)) {
    await page.route((u) => u.href.startsWith(viewer.url + path), (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }));
  }
  const prefs = { tabs: scene.layout === 'sidebar' ? 'vertical' : 'horizontal', theme: scheme, ...(scene.project ? { scope: join(coding, scene.project) } : {}) };
  await page.addInitScript(
    ({ url, prefs, open, native, browser }) => {
      try {
        localStorage.setItem('arteffect.prefs', JSON.stringify(prefs));
        localStorage.setItem('arteffect.terminal.appTheme', prefs.theme);
        localStorage.setItem('arteffect.whatsnew.seen', '999.0.0'); // never the What's new window itself
      } catch {
        return; // an exhibit's sandboxed frame
      }
      if (window !== window.top) return;
      if (open) localStorage.setItem('arteffect.terminal.layout.v1:shot', JSON.stringify({ v: 2, current: { alone: { exhibit: open } } }));
      if (browser) return; // the browser workbench: the viewer serves it, no desktop shell
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWebview: { label: 'main' }, currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (cmd) => {
          if (native && cmd in native) return native[cmd];
          if (cmd === 'term_panes') return { dir: 'shot', panes: [] };
          if (cmd === 'viewer_url') return { url, workbench: true };
          if (cmd === 'term_hosts') return { config: [] };
          if (cmd === 'update_status') return { enabled: false, current: '999.0.0', state: 'idle' };
          return null;
        },
      };
    },
    { url: `${viewer.url}/?app=desktop&embed=1`, prefs, open: scene.open ?? firstExhibit(scene.project), native: scene.native ?? null, browser: !!scene.browser },
  );
  // "browser": true shows the workbench a browser gets from the viewer itself (no desktop shell).
  await page.goto(scene.browser ? `${viewer.url}/` : `${host}/terminal.html`);
  await page.frameLocator('#sidebar').locator('body').waitFor();
  await page.waitForTimeout(1200);
  for (const step of scene.steps ?? []) await runStep(page, step);
  await page.waitForTimeout(500);
  return { page, errors };
}

function firstExhibit(project) {
  return PROJECTS[project ?? 'landing-page']?.[0] && JSON.parse(readFileSync(join(root, 'examples', PROJECTS[project ?? 'landing-page'][0], 'exhibit.json'), 'utf8')).id;
}

function frame(page, name = 'app') {
  if (name === 'app') return page;
  const sel = { bar: '#sidebar', sidebar: '#sidebar', settings: '#settings', switcher: '#switcher', whatsnew: '#whatsnew', pane: '.exhibit-pane:not(.off):not(.booting) iframe', page: '.exhibit-pane:not(.off):not(.booting) iframe' }[name];
  if (!sel) throw new Error(`Unknown frame "${name}": app, bar, sidebar, pane, page, settings, switcher`);
  // page: the exhibit's own document inside the viewer's pane (a Markdown page, an HTML page).
  if (name === 'page') return page.frameLocator(sel).first().frameLocator('#frame').first();
  return page.frameLocator(sel).first();
}

async function runStep(page, s) {
  const f = frame(page, s.in);
  if (s.settings !== undefined) {
    // The host only takes this from the viewer's origin: the bar's frame asks, as its gear does.
    await frame(page, 'bar').locator('body').evaluate((_, p) => parent.postMessage({ arteffectEmbed: 1, type: 'settings', page: p || null }, '*'), s.settings);
    await page.locator('#settings:not(.loading):not([hidden])').waitFor();
    await page.waitForTimeout(600);
  }
  if (s.click) await f.locator(s.click).first().click();
  // select: drag across an element's text, as a person selecting words to comment on.
  if (s.select) {
    const box = await f.locator(s.select).first().boundingBox();
    if (!box) throw new Error(`select: ${s.select} isn't on screen`);
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  if (s.upload) {
    // Pick files in the file dialog a click opens: ["selector", ["path from the repo root", ...]].
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), f.locator(s.upload[0]).first().click()]);
    await chooser.setFiles(s.upload[1].map((p) => join(root, p)));
  }
  if (s.hover) await f.locator(s.hover).first().hover();
  if (s.fill) await f.locator(s.fill[0]).first().fill(s.fill[1]);
  if (s.type) await f.locator(s.type[0]).first().pressSequentially(s.type[1], { delay: 20 });
  if (s.press) await page.keyboard.press(s.press);
  if (typeof s.wait === 'number') await page.waitForTimeout(s.wait);
  else if (typeof s.wait === 'string') await f.locator(s.wait).first().waitFor();
  await page.waitForTimeout(250);
}

async function clipOf(page, clip) {
  if (!clip) return undefined;
  // A fixed part of the window, in CSS px: { x, y, width, height }.
  if (!clip.selector) return { x: clip.x ?? 0, y: clip.y ?? 0, width: clip.width, height: clip.height };
  const box = await frame(page, clip.in).locator(clip.selector).first().boundingBox();
  if (!box) throw new Error(`clip: ${clip.selector} isn't on screen`);
  const pad = clip.pad ?? 16;
  const vp = page.viewportSize();
  const x = Math.max(0, box.x - pad);
  const y = Math.max(0, box.y - pad);
  return { x, y, width: Math.min(vp.width - x, box.width + 2 * pad), height: Math.min(vp.height - y, box.height + 2 * pad) };
}

/** What a frame shows, for writing the next step. */
async function dumpFrame(page, name) {
  const el = name === 'app' ? page.locator('body') : frame(page, name).locator('body');
  const out = await el.evaluate((body) => {
    const lines = [];
    const walk = (n, depth) => {
      if (!(n instanceof Element) || depth > 30) return;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || n.hidden) return;
      const attrs = [...n.attributes].filter((a) => a.name === 'id' || a.name === 'class' || a.name.startsWith('data-') || a.name === 'aria-label' || a.name === 'role' || a.name === 'title').map((a) => `${a.name}="${a.value.slice(0, 40)}"`);
      const own = [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent.trim()).join(' ').trim();
      if (attrs.length || own) lines.push(`${'  '.repeat(Math.min(depth, 12))}<${n.tagName.toLowerCase()}${attrs.length ? ' ' + attrs.join(' ') : ''}>${own ? ' ' + own.slice(0, 80) : ''}`);
      for (const c of n.children) walk(c, depth + 1);
    };
    walk(body, 0);
    return lines.join('\n');
  });
  console.log(out);
}

let failed = 0;
try {
  if (dump) {
    if (dump === 'stage') {
      for (const [p, exs] of Object.entries(PROJECTS)) console.log(`${p}: ${exs.map((e) => `${JSON.parse(readFileSync(join(root, 'examples', e, 'exhibit.json'), 'utf8')).id} (${e})`).join(', ')}`);
    } else {
      const scene = scenes[0] ? JSON.parse(readFileSync(scenes[0], 'utf8')) : {};
      const { page, errors } = await stageScene(scene, 'light');
      await dumpFrame(page, dump);
      if (errors.length) console.error(`Page errors: ${errors.join('; ')}`);
    }
  }
  for (const file of dump ? [] : scenes) {
    const scene = JSON.parse(readFileSync(file, 'utf8'));
    const base = file.replace(/\.shot\.json$/, '');
    for (const scheme of ['light', 'dark']) {
      try {
        const { page, errors } = await stageScene(scene, scheme);
        const out = `${base}${scheme === 'dark' ? '.dark' : ''}.png`;
        await page.screenshot({ path: out, clip: await clipOf(page, scene.clip) });
        console.log(`${basename(out)}${errors.length ? `  (page errors: ${errors.join('; ').slice(0, 200)})` : ''}`);
        await page.close();
      } catch (e) {
        failed++;
        console.error(`${basename(file)} (${scheme}): ${e.message.split('\n')[0]}`);
      }
    }
  }
} finally {
  await browser.close();
  desktop.close();
  appServer.close();
  await viewer.close();
  rmSync(stage, { recursive: true, force: true });
}
if (failed) process.exit(1);
