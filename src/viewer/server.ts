import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { unwatchFile, watch, watchFile, type FSWatcher } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { marked } from 'marked';
import { editDeckText, htmlDeckHtml, markdownDeckHtml } from './deck.js';
import { userInfo } from 'node:os';
import { execFile, execFileSync } from 'node:child_process';
import { addComment, checkType, decideThread, ProposalConflictError, requestRefresh, updateThread } from '../comments.js';
import { parseCanvas, textOf, type LiveApp, type Manifest } from '../manifest.js';
import { saveNotes, type NoteOp } from '../notes.js';
import { MAX_IMAGE_BYTES, saveImages, sniffImage, type ImageOp } from '../images.js';
import { ArteffectError } from '../errors.js';
import { CAD_PAGE, vendorFile } from './cad.js';
import { renderReact } from '../react.js';
import { FORMAT_INFO, capabilitiesOf, isHtmlDeck, kindOf } from '../kinds.js';
import { NotFoundError, VersionConflictError, type ElementAnchor, type ModelAnchor, type Vec3 } from '../store.js';
import { livePresence, liveWaiters } from '../presence.js';
import { buildInfo, fixIssue, healthCheck, type Issue } from '../health.js';
import { compareVersions, listReleases, opensWindow, readRelease, RELEASES_DIR, renderWindow } from '../releases.js';
import { packSelf, selfWithNpm } from '../self-package.js';
import { setExperiment, listExperiments } from '../experiments.js';
import { agentModels, DEFAULTS_AGENTS, openCodeMajor, readAgentDefaults, setAgentDefaults } from '../agent-defaults.js';
import { claudeSessionsMentioning, freshPrompt, isScratchFolder, installedTerminals, reconnect, RECONNECT_FRESH, reconnectConfig, reconnectPrompt, sessionResumable, setTerminal, shellLine, specLine, launchSpec, summarizeAgents, terminalId, terminalName, type LaunchSpec } from '../reconnect.js';
import { expectedProfile, mismatchMode, PROFILE_ENV, ruleFor, profileChoices, profileEnv, profileLabel, profileMismatch, readProfileRules, setProfileRule, tildePath } from '../profiles.js';
import { reachesAgent } from '../comments.js';
import { isWatched, readWatchConfig, setExhibitWatch, setWakeVisible, startWatcher, watchStatus } from '../watch.js';
import { isFresh, readActivity } from '../activity.js';
import { deliveries, exhibitRepos, isHeld, notedRepos, noteRepo } from '../delivery.js';
import { detectApp, findPrompt, projectApp, isLiveSize, liveBoards, newLiveBoard, routesOf, routeName, type LiveSize } from '../live-boards.js';
import { agentOfArgs, commentAgentFor, forCommentAgent, isStopped, mentionsIn, MENTIONABLE, OWNER_HISTORY, ownerOf, readOwners, placeOf, procTable, readStopped, resumeSession, setOwner, stopSession, focusSession } from '../routing.js';
import { agentDisplayName, agentKey } from '../agent-names.js';
import { canonical, libraryRepos, repoHasExhibits } from '../repos.js';
import { PROJECT_HUES, PROJECT_ICONS, projectKey, projectSettings, updateProject } from '../projects.js';
import { findRepoRoot, gitIn } from '../git.js';
import { appendPerf, cleanRecord, ContentTimings } from '../perf.js';
import type { Store } from '../store.js';
import { readSettings, updateSettings } from '../settings.js';
import type { CommentMessage, CommentThread, HistoryEntry } from '../store.js';
import type { Workspace } from '../workspace.js';
import { APP_HTML } from './app.js';
import { TermBridge, TERM_PATH, type ShellAccess } from '../term-bridge.js';
import { INSPECT_JS } from './inspect.js';
import { LiveApps } from '../live.js';
import { readShot, saveShot, shotsOf, withShots } from '../shots.js';
import { cleanRegion, saveSnapshot, snapshotBytes } from '../regions.js';
import { AGENT_LOGOS } from './logos.js';
import { editorPage, PAGE_STYLE } from './page-style.js';
import { pageTitle, splitFrontMatter, UNTITLED } from './page-splice.js';
import { editTable, tableRows } from './table.js';
import { configPath, expandHome, readConfig, tildify, updateConfig } from '../config.js';
import { canPickFolder, connectAgent, detectAgents, doctor, isConnected, pickFolder, scanRoot, suggestRoots } from '../setup.js';
import { defaultHomeStorePath, homeStorePath } from '../workspace.js';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { exportCanvas, exportDeckPdf, findBrowser, screenshotLive } from '../export.js';
import { EventReader } from '../events.js';
import { isRequestKey, MAX_ATTACHMENTS, newRequestKey, NEW_KINDS, saveAttachments, readRequest, readRequests, removeRequest, requestPrompt, requestStatuses, saveRequest, type NewKind } from '../requests.js';
import { cliArgv, cliCommand, sessionBin } from '../hooks.js';
import { COMMENT_AGENTS, commentAgentOn, commentSettings, liveRunners, looseFolder, setCommentHost, setCommentSettings, type CommentRunner } from '../comment-agent.js';
import { commentFolderFor, commentQueue } from '../comment-queue.js';
import { KINDS } from '../kinds.js';
import { listPlans, removeFrame, reshapeFrame, resumePlan, retryFrame, stopPlan } from '../plans.js';

import { TailnetShare, tailnetAccess, type ShareDeps, type Tailnet } from '../tailscale.js';
import { paneOf, publicPanes, readPanes, remoteReportFile, savePanes, type WorkbenchPane } from '../workbench.js';
import { paneTouches } from '../pane-env.js';
import { readRemoteRefs, remoteId, RemoteViewers, splitPanes } from '../remote-viewer.js';
import { Thumbs } from '../thumbs.js';
import { ConnectionPool } from '../mcp-client.js';
import { Dashboards, isDashboard } from '../dashboards.js';
import { connectionsState, connectionDetail, foundState, addConnection, signInDone } from '../connections-api.js';
import { readConnections, removeServer, setDashboardPrefs, updateServer } from '../connections.js';
import { readSidebar, writeSidebar } from '../sidebar.js';
import { act as githubAct, currentBranch, syncDefaultBranch, syncOffer, ghPath, addDashboard, branchAndCommit, localState, suggestText, writerAvailable, createIssue, createPr, newPrState, dashboardFor, dashboardId, dashboardSummary, GhError, githubRepoOf, isDashboardId, listItems, listLabels, readAction, readLabels, readDashboards, removeDashboard, viewItem } from '../github.js';

const INSPECT_VERSION = createHash('sha256').update(INSPECT_JS).digest('hex').slice(0, 12);
/** The viewer's page as sent, and a tag that changes when a build changes it. */
const APP_BYTES = Buffer.from(APP_HTML);
const APP_TAG = createHash('sha256').update(APP_BYTES).digest('hex').slice(0, 16);
const INSPECT_TAG = `<script src="/__arteffect/inspect.js?v=${INSPECT_VERSION}"></script>`;

/**
 * In a live dashboard's page: window.arteffect.live(file, fn) reads a data file now and again
 * each time arteffect has a new answer for it (the viewer says so). A page that doesn't use it
 * is reloaded instead.
 */
const LIVE_TAG = `<script>(function(){if(window.arteffect&&window.arteffect.live)return;var subs=[];window.arteffect=window.arteffect||{};` +
  `function load(s){fetch(s.file,{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return /\\.json$/i.test(s.file)?r.json():r.text()}).then(function(v){s.fn(v)}).catch(function(){})}` +
  `window.arteffect.live=function(file,fn){var s={file:file,fn:fn};subs.push(s);load(s);return function(){subs=subs.filter(function(x){return x!==s})}};` +
  `addEventListener('message',function(e){var d=e.data;if(!d||d.arteffect!==1||d.type!=='live')return;` +
  `if(!subs.length){location.reload();return}subs.forEach(function(s){if(!d.files||d.files.indexOf(s.file)>=0)load(s)});` +
  `dispatchEvent(new CustomEvent('arteffect:live',{detail:{files:d.files}}))})})();</script>`;
/** Puts the live helper first in the page's head, so the page's own scripts can use it. */
function withLiveTag(html: string): string {
  const head = /<head[^>]*>/i.exec(html) ?? /<html[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + LIVE_TAG + html.slice(head.index + head[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  return doctype ? doctype[0] + LIVE_TAG + html.slice(doctype[0].length) : LIVE_TAG + html;
}
export interface ViewerOptions {
  /** Port for the app. The sandboxed content is served on its own port. 0 picks free ports. */
  port?: number;
  contentPort?: number;
  host?: string;
  /**
   * Watch the stores and rescan repos so open tabs update live (default true). Off for
   * one-shot use, like a render check, that only needs the content server.
   */
  live?: boolean;
  /** Run the comment watcher here when the config turns it on (default: when live). See watch.ts. */
  watch?: boolean;
  /**
   * Also answer through `tailscale serve` at these HTTPS origins, for these tailnet logins
   * only (see tailscale.ts). Requests from this computer are let in as before.
   */
  tailnet?: Tailnet;
  /**
   * Let Settings turn sharing on the tailnet on and off (default: when live). It starts on
   * when `share` is true or the config says `tailscale.enabled`. See TailnetShare.
   */
  tailscale?: { share?: boolean; allow?: string[]; deps?: ShareDeps };
  /**
   * Answer on one port, for clients that reach this viewer through a port forward: the
   * desktop app showing another machine's exhibits (remote exhibits, TTY7 D75). The app is
   * at http://127.0.0.1:<p> and the sandboxed content at http://localhost:<p>, two origins
   * on one port, where <p> is the port the request was sent to (its Host header): each
   * client's forward may have its own local port, so nothing here is fixed to a number.
   * Other host names are refused (DNS rebinding).
   */
  forwarded?: boolean;
}

/** In forwarded mode: the port a request was sent to, and whether it's for the content origin. */
export function forwardedTarget(host: string | undefined): { port: number; content: boolean } | null {
  const m = /^(127\.0\.0\.1|localhost):(\d{1,5})$/i.exec(host ?? '');
  if (!m) return null;
  const port = Number(m[2]);
  return port > 0 && port < 65536 ? { port, content: m[1].toLowerCase() === 'localhost' } : null;
}

export interface Viewer {
  url: string;
  contentOrigin: string;
  appPort: number;
  contentPort: number;
  /** Sharing on the tailnet, when this viewer can do it. */
  share?: TailnetShare;
  close(): Promise<void>;
}

/** How long a health answer is shared between panes, and how long a live board's app is remembered without a change event. */
const HEALTH_KEEP_MS = 60_000;
const LIVE_APP_KEEP_MS = 15_000;
/** Changes every time the viewer starts, so open tabs can tell they are running old page code. */
const BOOT_ID = `${process.pid}-${Date.now()}`;

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  mmd: 'text/plain; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  pdf: 'application/pdf',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  bin: 'application/octet-stream',
  stl: 'model/stl',
  obj: 'model/obj',
  '3mf': 'model/3mf',
  ply: 'application/octet-stream',
  step: 'model/step',
  stp: 'model/step',
  iges: 'model/iges',
  igs: 'model/iges',
  brep: 'application/octet-stream',
};

function mimeFor(path: string): string {
  return MIME[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'text/plain; charset=utf-8';
}

/**
 * The content security policy for one exhibit: nothing outside the exhibit
 * loads unless its manifest lists the host under permissions.network.
 */
export function contentSecurityPolicy(manifest: Manifest, origin?: string): string {
  const hosts = (manifest.permissions?.network ?? []).filter((h) => /^[a-z0-9.-]+(:\d+)?$/i.test(h)).map((h) => `https://${h}`);
  // Exhibit frames are sandboxed with an opaque origin, and WebKit (Safari, the macOS app)
  // does not match 'self' there, so the content origin is also named outright.
  const src = ["'self'", ...(origin ? [origin] : []), ...hosts].join(' ');
  return [
    "default-src 'none'",
    `script-src ${src} 'unsafe-inline'`,
    `style-src ${src} 'unsafe-inline'`,
    `img-src ${src} data: blob:`,
    `font-src ${src} data:`,
    `connect-src ${src}`,
    `media-src ${src} data: blob:`,
    "form-action 'none'",
    "base-uri 'none'",
    // `*` matches only network schemes, and the desktop workbench (D27) frames the viewer from
    // its own tauri:// page (Linux, macOS), which is an ancestor of every exhibit frame.
    'frame-ancestors * tauri:',
  ].join('; ');
}

/**
 * The CAD viewer reads STEP, IGES and BREP with OpenCascade compiled to WebAssembly, whose
 * bindings build functions at runtime. The page is arteffect's own (the exhibit supplies only
 * the model file), so it alone may run wasm and eval.
 */
function cadPolicy(csp: string): string {
  return csp.replace(/script-src ([^;]*)/, "script-src $1 'wasm-unsafe-eval' 'unsafe-eval'");
}

/** Only inspect.js runs: named by its full URL, since WebKit doesn't match 'self' in opaque-origin frames. */
export function staticPolicy(csp: string, origin?: string): string {
  return csp.replace(/script-src [^;]*/, `script-src ${origin ? origin + '/__arteffect/inspect.js' : "'none'"}`);
}

/** Mermaid draws in the page from text, using the vendored build on the content origin. */
const mermaidScript = (theme: 'auto' | 'light' | 'dark') => {
  const t = theme === 'auto' ? "matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'default'" : theme === 'dark' ? "'dark'" : "'default'";
  return `<script src="/__arteffect/vendor/mermaid/mermaid.min.js"></script><script>mermaid.initialize({ startOnLoad: true, securityLevel: 'strict', theme: ${t} });</script>`;
};

/**
 * Every Picture (SVG, Mermaid, image, PDF) sits on the same stage: it fills the frame,
 * scroll or pinch zooms toward the pointer, drag pans, double-click (or the toolbar's Fit)
 * fits it again, and the toolbar's 100% shows it at its own size. Only how the picture is
 * drawn and measured differs, in the script before this one, which calls ready().
 */
const STAGE = String.raw`
const stage = document.getElementById('stage');
const pic = stage.querySelector('.pic');
let x = 0, y = 0, k = 1, w = 0, h = 0;
const listeners = [];
const apply = () => { pic.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + k + ')'; listeners.forEach((f) => f(k)); };
function fit() {
  if (!w) return;
  if (window.fitPicture) return window.fitPicture();
  // Leave room for the viewer's floating toolbars above and below.
  const padX = 32, top = 64, bottom = 80, W = stage.clientWidth - padX * 2, H = stage.clientHeight - top - bottom;
  k = Math.min(W / w, H / h, 4);
  x = (stage.clientWidth - w * k) / 2;
  y = top + (H - h * k) / 2;
  apply();
}
function actual() {
  if (!w) return;
  k = 1;
  x = (stage.clientWidth - w) / 2;
  y = Math.max(64, (stage.clientHeight - h) / 2);
  apply();
}
function zoomAt(f, cx, cy) {
  const nk = Math.min(Math.max(k * f, 0.05), 40);
  x = cx - (cx - x) * (nk / k);
  y = cy - (cy - y) * (nk / k);
  k = nk;
  apply();
}
/** The drawing reports its size; the first time (or when asked) it is fitted. */
function ready(width, height, refit) {
  const grew = Math.abs(width - w) > 1 || Math.abs(height - h) > 1;
  w = width; h = height;
  if (refit || grew) fit();
  pic.style.visibility = 'visible';
  if (window.onPictureReady) window.onPictureReady();
}
/** Fits one part of the picture (a PDF page) between the toolbars, keeping its column centered. */
function show(el) {
  const W = stage.clientWidth - 64, H = stage.clientHeight - 144;
  k = Math.min(W / el.offsetWidth, H / el.offsetHeight, 4);
  x = (stage.clientWidth - w * k) / 2;
  y = 64 - el.offsetTop * k;
  apply();
}
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = stage.getBoundingClientRect();
  // Pinch and ctrl-wheel zoom faster; a plain wheel or two-finger scroll zooms gently.
  zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });
let drag = null;
stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  drag = { px: e.clientX, py: e.clientY, x, y };
  stage.setPointerCapture(e.pointerId);
  stage.classList.add('dragging');
});
stage.addEventListener('pointermove', (e) => {
  if (!drag) return;
  x = drag.x + e.clientX - drag.px;
  y = drag.y + e.clientY - drag.py;
  apply();
});
const end = () => { drag = null; stage.classList.remove('dragging'); };
stage.addEventListener('pointerup', end);
stage.addEventListener('pointercancel', end);
stage.addEventListener('dblclick', fit);
window.addEventListener('resize', fit);
const center = (f) => zoomAt(f, stage.clientWidth / 2, stage.clientHeight / 2);
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '+' || e.key === '=') center(1.25);
  else if (e.key === '-') center(0.8);
  else if (e.key === '0' || e.key === 'f' || e.key === '!') fit();
  else if (e.key === ')') actual();
});
window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.type !== 'view') return;
  if (m.fit) fit();
  if (m.actual) actual();
  if (m.zoom) center(m.zoom > 0 ? 1.25 : 0.8);
  if (m.page && window.showPage) window.showPage(m.page);
});
`;

const STAGE_STYLE = `html,body{margin:0;height:100%;overflow:hidden}#stage{position:fixed;inset:0;overflow:hidden;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}#stage.dragging{cursor:grabbing}.pic{position:absolute;left:0;top:0;margin:0;transform-origin:0 0;visibility:hidden}.pic svg,.pic img{display:block}`;

/**
 * Comments on an image or a PDF page: there are no elements to point at, so a comment pins
 * to a spot (click) or an area (drag a box), stored as fractions of the image or page. The
 * pins and boxes are drawn inside the zoomed picture, so they stay put at any zoom and pan.
 * The drawing script lists its surfaces (window.surfaces: the image, or each PDF page, in
 * picture units); this script does the rest. In comment mode, hold Space to pan.
 *
 * With a pick it sends a PNG of the area and a little around it, which the server keeps on
 * disk for agents (see regions.ts). It replaces inspect.js on these pages, so it also
 * forwards the viewer's keys.
 */
const REGION = String.raw`
const post = (m) => parent.postMessage(Object.assign({ arteffect: 1 }, m), '*');
const layer = document.createElement('div');
layer.className = 'rgn';
pic.append(layer);
const hint = document.createElement('div');
hint.id = 'rhint';
hint.textContent = 'Click to pin a comment, or drag to mark an area';
document.body.append(hint);
let commenting = false, space = false, pins = [], ghost = null, sel = null;
const list = () => (window.surfaces ? window.surfaces() : []);
const surfaceOf = (n) => list().find((s) => (s.page || 0) === (n || 0));
const toPic = (e) => { const r = stage.getBoundingClientRect(); return { x: (e.clientX - r.left - x) / k, y: (e.clientY - r.top - y) / k }; };
const under = (pt) => list().find((s) => pt.x >= s.left && pt.x <= s.left + s.width && pt.y >= s.top && pt.y <= s.top + s.height);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** A region's box in picture units (a pin is a point). */
function rect(rg) {
  const s = surfaceOf(rg.page);
  if (!s) return null;
  return { s, x: s.left + rg.x * s.width, y: s.top + rg.y * s.height, w: (rg.w || 0) * s.width, h: (rg.h || 0) * s.height };
}
function scaleUi() { pic.style.setProperty('--inv', String(1 / k)); }
listeners.push(scaleUi);
function mark(cls, rg, label, title) {
  const r = rect(rg);
  if (!r) return null;
  const g = document.createElement('div');
  g.className = 'rg ' + cls;
  g.style.left = r.x + 'px'; g.style.top = r.y + 'px';
  if (rg.w !== undefined) {
    const b = document.createElement('div');
    b.className = 'rbox';
    b.style.width = r.w + 'px'; b.style.height = r.h + 'px';
    g.append(b);
  }
  if (label !== undefined) {
    const pin = document.createElement('button');
    pin.className = 'rpin';
    pin.textContent = label;
    pin.title = title || '';
    g.append(pin);
  }
  layer.append(g);
  return g;
}
function paint() {
  scaleUi();
  layer.innerHTML = '';
  for (const p of pins) {
    const g = mark((p.on ? 'on' : '') + (p.done ? ' done' : ''), p.region, p.label, p.title);
    if (g) g.querySelector('.rpin').onclick = (e) => { e.stopPropagation(); post({ type: 'thread', id: p.id }); };
  }
  if (ghost) mark('ghost', ghost, '');
  reportOn();
}
/** Where the open thread's pin is on screen (its tip), so the viewer can open the thread beside it. */
let lastOn = '';
function reportOn() {
  const el = layer.querySelector('.rg.on .rpin');
  const r = el && el.getBoundingClientRect();
  const at = r ? { x: r.left / innerWidth, y: r.bottom / innerHeight } : null;
  const key = JSON.stringify(at);
  if (key === lastOn) return;
  lastOn = key;
  post({ type: 'pinat', at });
}
listeners.push(reportOn);
window.onPictureReady = paint;
/** Zooms to a region with room around it, never closer than a fifth of its page. */
function focusRegion(rg) {
  const r = rect(rg);
  if (!r) return;
  const fw = Math.max(r.w, r.s.width / 5), fh = Math.max(r.h, r.s.height / 5);
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const W = stage.clientWidth - 64, H = stage.clientHeight - 144;
  k = Math.min(W / (fw * 1.4), H / (fh * 1.4), 8);
  x = stage.clientWidth / 2 - cx * k;
  y = 64 + H / 2 - cy * k;
  apply();
}
/** A PNG of the area and a margin around it, with the area outlined. */
async function snapshot(rg) {
  const r = rect(rg);
  if (!r) return undefined;
  // A box gets a quarter of its size around it; a pin, enough of the picture to see what is there.
  const s = r.s, m = Math.max(Math.max(r.w, r.h) * 0.25, Math.min(s.width, s.height) * (rg.w !== undefined ? 0.04 : 0.15));
  const c = { x: clamp(r.x - s.left - m, 0, s.width), y: clamp(r.y - s.top - m, 0, s.height) };
  c.w = clamp(r.x - s.left + r.w + m, 0, s.width) - c.x;
  c.h = clamp(r.y - s.top + r.h + m, 0, s.height) - c.y;
  if (c.w < 1 || c.h < 1) return undefined;
  // Sharp enough to read, small enough to send: 400 to 1600 pixels on the long side.
  const src = s.el.naturalWidth ? s.el.naturalWidth / s.width : 2;
  const scale = Math.min(Math.max(src, 1, 400 / Math.max(c.w, c.h)), 1600 / Math.max(c.w, c.h));
  let out;
  try {
    if (s.crop) out = await s.crop(c, scale);
    else {
      out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(c.w * scale)); out.height = Math.max(1, Math.round(c.h * scale));
      const fx = (s.el.naturalWidth || s.el.width) / s.width, fy = (s.el.naturalHeight || s.el.height) / s.height;
      out.getContext('2d').drawImage(s.el, c.x * fx, c.y * fy, c.w * fx, c.h * fy, 0, 0, out.width, out.height);
    }
    const g = out.getContext('2d');
    g.strokeStyle = '#4f5bd5';
    g.lineWidth = Math.max(2, out.width / 300);
    const bx = (r.x - s.left - c.x) * scale, by = (r.y - s.top - c.y) * scale;
    if (rg.w !== undefined) g.strokeRect(bx - g.lineWidth, by - g.lineWidth, r.w * scale + g.lineWidth * 2, r.h * scale + g.lineWidth * 2);
    else { g.beginPath(); g.arc(bx, by, Math.max(10, out.width / 40), 0, Math.PI * 2); g.stroke(); }
    return out.toDataURL('image/png');
  } catch (e) {
    return undefined;
  }
}
/** A pin at a (no b), or the box from a to b, as fractions of the surface. */
function toRegion(s, a, b) {
  const fx = (v) => clamp((v - s.left) / s.width, 0, 1), fy = (v) => clamp((v - s.top) / s.height, 0, 1);
  const rg = { x: fx(b ? Math.min(a.x, b.x) : a.x), y: fy(b ? Math.min(a.y, b.y) : a.y), size: s.size, file: s.file };
  if (s.page) rg.page = s.page;
  if (b) { rg.w = fx(Math.max(a.x, b.x)) - rg.x; rg.h = fy(Math.max(a.y, b.y)) - rg.y; }
  return rg;
}
window.addEventListener('pointerdown', (e) => {
  if (!commenting || space || e.button !== 0 || (e.target.closest && e.target.closest('.rpin'))) return;
  const at = toPic(e), s = under(at);
  e.stopPropagation();
  if (!s) return;
  sel = { s, at, cx: e.clientX, cy: e.clientY };
  stage.setPointerCapture(e.pointerId);
}, true);
window.addEventListener('pointermove', (e) => {
  if (!sel) return;
  e.stopPropagation();
  if (Math.hypot(e.clientX - sel.cx, e.clientY - sel.cy) < 4) return;
  ghost = toRegion(sel.s, sel.at, toPic(e));
  paint();
}, true);
window.addEventListener('pointerup', async (e) => {
  if (!sel) return;
  e.stopPropagation();
  const { s, at, cx, cy } = sel;
  sel = null;
  const moved = Math.hypot(e.clientX - cx, e.clientY - cy) >= 4;
  const rg = moved ? toRegion(s, at, toPic(e)) : toRegion(s, at);
  ghost = rg;
  paint();
  post({ type: 'pick', x: e.clientX / innerWidth, y: e.clientY / innerHeight, region: rg, snapshot: await snapshot(rg) });
}, true);
window.addEventListener('keydown', (e) => {
  if (e.key === ' ' && commenting) { space = true; document.body.classList.add('panning'); e.preventDefault(); }
  if (e.key === 'Backspace') e.preventDefault();
  const kk = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); post({ type: 'key', key: 'tab' + e.key }); }
  else if (kk === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey) { e.preventDefault(); post({ type: 'key', key: 'find' }); }
  else if (kk === 'escape' || ((kk === 'c' || (kk === 'v' && commenting)) && !e.metaKey && !e.ctrlKey && !e.altKey)) { e.preventDefault(); post({ type: 'key', key: kk }); }
}, true);
window.addEventListener('keyup', (e) => { if (e.key === ' ') { space = false; document.body.classList.remove('panning'); } });
window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.arteffect !== 1 || e.source !== parent) return;
  if (m.type === 'mode') { commenting = !!m.comment; document.body.classList.toggle('commenting', commenting); if (!commenting && ghost) { ghost = null; paint(); } }
  if (m.type === 'pins' && Array.isArray(m.pins)) { pins = m.pins.filter((p) => p && p.region && typeof p.region.x === 'number' && typeof p.region.y === 'number'); ghost = null; paint(); }
  if (m.type === 'unpick' && ghost) { ghost = null; paint(); }
  if (m.type === 'focus' && m.region && typeof m.region.x === 'number') focusRegion(m.region);
});
post({ type: 'ready' });
`;

/** Pins (counter-scaled so they keep their size), boxes with a line that stays thin, and comment mode's cursor. */
const REGION_STYLE = `.rgn{position:absolute;left:0;top:0;width:0;height:0;z-index:1}.rg{position:absolute;width:0;height:0}.rbox{position:absolute;left:0;top:0;box-sizing:border-box;border:calc(2px * var(--inv, 1)) solid #4f5bd5;background:rgba(79,91,213,.08);border-radius:calc(3px * var(--inv, 1))}.rg.done .rbox{border-color:#8a8f98;background:rgba(138,143,152,.06)}.rg.ghost .rbox{border-style:dashed}.rpin{position:absolute;left:0;top:-26px;width:26px;height:26px;margin:0;padding:0;border:2px solid #fff;border-radius:50% 50% 50% 0;background:#4f5bd5;color:#fff;font:600 12px/22px system-ui,sans-serif;text-align:center;cursor:pointer;transform:scale(var(--inv, 1));transform-origin:0 100%;box-shadow:0 2px 6px rgba(0,0,0,.25)}.rg.on .rpin{transform:scale(calc(var(--inv, 1) * 1.15))}.rg.done .rpin{background:#8a8f98}.rg.ghost .rpin{opacity:.6;pointer-events:none}body.commenting #stage{cursor:crosshair}body.commenting.panning #stage{cursor:grab}#rhint{position:fixed;left:50%;bottom:88px;transform:translateX(-50%);padding:6px 10px;border-radius:8px;background:rgba(20,20,24,.82);color:#fff;font:12px/1.3 system-ui,sans-serif;pointer-events:none;display:none}body.commenting #rhint{display:block}`;
const REGION_TAG = `<script>${REGION}</script>`;

/** The stage page for a Picture: its body inside the stage, then the script that draws it. */
function picturePage(title: string, body: string, script: string, bg: string, extra = '', head = '', tail = ''): string {
  const style = STAGE_STYLE + `body{${PICTURE_BG[bg] ?? PICTURE_BG.checker}}` + extra;
  return page(title, `<div id="stage"><div class="pic">${body}</div></div>${head}<script>${STAGE}</script>${tail}<script${script.trimStart().startsWith('import') ? ' type="module"' : ''}>${script}</script>`, style);
}

/** An SVG drawn inline, so each shape, group and label can be picked for a comment. */
function svgPicture(title: string, source: string, bg: string): string {
  return picturePage(title, inlineSvg(source), String.raw`
const svg = pic.querySelector('svg');
const vb = svg.viewBox && svg.viewBox.baseVal;
const r = svg.getBoundingClientRect();
const W = vb && vb.width ? vb.width : r.width || 300, H = vb && vb.height ? vb.height : r.height || 150;
svg.setAttribute('width', W); svg.setAttribute('height', H); svg.style.maxWidth = 'none';
ready(W, H, true);`, bg);
}

/**
 * An image. Loaded with CORS (the content origin allows any origin) so a comment's
 * snapshot can be cut from it without tainting the canvas.
 */
function imagePicture(title: string, entry: string, bg: string): string {
  return picturePage(title, `<img alt="${escapeHtml(title)}" crossorigin="anonymous" src="${escapeHtml(entry.split('/').map(encodeURIComponent).join('/'))}" draggable="false">`, String.raw`
const img = pic.querySelector('img');
const FILE = ${JSON.stringify(entry)};
window.surfaces = () => (w ? [{ left: 0, top: 0, width: w, height: h, size: [img.naturalWidth || w, img.naturalHeight || h], el: img, file: FILE }] : []);
const go = () => ready(img.naturalWidth || 300, img.naturalHeight || 150, true);
img.complete ? go() : img.addEventListener('load', go);`, bg, REGION_STYLE, '', REGION_TAG);
}

/** A Mermaid diagram: drawn from its text, redrawn from drafts while a person edits it. */
function mermaidPicture(title: string, source: string, bg: string): string {
  const theme = bg === 'dark' ? "'dark'" : "'default'";
  return picturePage(title, `<pre class="mermaid">${escapeHtml(source)}</pre>`, String.raw`
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: ${theme} });
const pre = pic.querySelector('pre.mermaid');
function measure(refit) {
  const svg = pre.querySelector('svg');
  if (!svg) return;
  const vb = svg.viewBox.baseVal;
  const W = vb && vb.width ? vb.width : svg.getBoundingClientRect().width;
  const H = vb && vb.height ? vb.height : svg.getBoundingClientRect().height;
  svg.style.maxWidth = 'none';
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  ready(W, H, refit);
}
mermaid.run({ nodes: [pre] }).then(() => measure(true));
// While a person edits the source, the viewer sends drafts to redraw. A draft that doesn't
// parse keeps the last good drawing and shows the error.
let drafts = 0;
const err = document.createElement('div');
err.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;padding:8px 10px;border-radius:6px;background:#fdecea;color:#8a1c12;font:12px/1.4 ui-monospace,Menlo,monospace;white-space:pre-wrap;display:none';
document.body.append(err);
window.addEventListener('message', async (e) => {
  const m = e.data;
  if (!m || m.arteffect !== 1 || m.type !== 'draft' || typeof m.text !== 'string') return;
  const n = ++drafts;
  try {
    const out = await mermaid.render('draft' + n, m.text);
    if (n !== drafts) return;
    pre.innerHTML = out.svg;
    err.style.display = 'none';
    // Keep the person's zoom while the drawing keeps its size; refit when it grows or shrinks.
    measure(false);
  } catch (ex) {
    if (n !== drafts) return;
    err.textContent = String(ex && ex.message || ex).split('\n').slice(0, 4).join('\n');
    err.style.display = 'block';
    document.querySelectorAll('body > [id^="ddraft"]').forEach((el) => el.remove());
  }
});`, bg, 'pre.mermaid{background:none}', '<script src="/__arteffect/vendor/mermaid/mermaid.min.js"></script>');
}

/**
 * A PDF: each page drawn by pdf.js onto its own canvas, stacked with a gap, so a comment
 * can point at a page. Pages redraw sharper as people zoom in. The page count and the page
 * in view go to the viewer for its page menu.
 */
function pdfPicture(title: string, entry: string, bg: string): string {
  const src = JSON.stringify(entry.split('/').map(encodeURIComponent).join('/'));
  return picturePage(title, '', String.raw`
import * as pdfjs from '/__arteffect/vendor/pdfjs/build/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('/__arteffect/vendor/pdfjs/build/pdf.worker.min.mjs', location.href).href;
const GAP = 24;
const say = (m) => parent.postMessage(Object.assign({ arteffect: 1 }, m), '*');
const doc = await pdfjs.getDocument({ url: ${src}, isEvalSupported: false, disableFontFace: false }).promise;
const pages = [];
let top = 0, width = 0;
for (let n = 1; n <= doc.numPages; n++) {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale: 1 });
  const c = document.createElement('canvas');
  c.dataset.page = String(n);
  c.setAttribute('aria-label', 'Page ' + n);
  c.style.cssText = 'position:absolute;left:0;top:' + top + 'px;width:' + vp.width + 'px;height:' + vp.height + 'px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.18)';
  pic.append(c);
  pages.push({ page, c, vp, scale: 0, top });
  top += vp.height + GAP;
  width = Math.max(width, vp.width);
}
for (const p of pages) { p.left = (width - p.vp.width) / 2; p.c.style.left = p.left + 'px'; }
// Comments pin to a spot or box on a page (see REGION). A snapshot is drawn fresh from the
// page at a sharp scale, not cut from the canvas at whatever zoom it was last drawn.
const FILE = ${JSON.stringify(entry)};
window.surfaces = () => pages.map((p, i) => ({
  page: i + 1, left: p.left, top: p.top, width: p.vp.width, height: p.vp.height, size: [Math.round(p.vp.width), Math.round(p.vp.height)], el: p.c, file: FILE,
  async crop(r, scale) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(r.w * scale)); c.height = Math.max(1, Math.round(r.h * scale));
    const vp = p.page.getViewport({ scale, offsetX: -r.x * scale, offsetY: -r.y * scale });
    await p.page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp }).promise;
    return c;
  },
}));
pic.style.width = width + 'px';
pic.style.height = top - GAP + 'px';
// Fit shows the page in view whole; the first view is page 1.
let current = 1;
window.fitPicture = () => show(pages[current - 1].c);
ready(width, top - GAP, true);
// Draw the pages in view at the zoom shown, a little ahead, and again when zoom settles.
let busy = false, again = false, timer = 0;
async function draw() {
  if (busy) { again = true; return; }
  busy = true;
  const dpr = window.devicePixelRatio || 1;
  const want = Math.min(Math.max(k, 0.25) * dpr, 6);
  const view = stage.getBoundingClientRect();
  current = 1;
  for (const p of pages) {
    const r = p.c.getBoundingClientRect();
    if (r.top < view.height / 2) current = Number(p.c.dataset.page);
    const near = r.bottom > -view.height && r.top < view.height * 2;
    if (!near || Math.abs(p.scale - want) < want * 0.15) continue;
    const vp = p.page.getViewport({ scale: want });
    const c = p.c;
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await p.page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp }).promise.catch(() => {});
    p.scale = want;
  }
  say({ type: 'pages', count: pages.length, current });
  busy = false;
  if (again) { again = false; draw(); }
}
listeners.push(() => { clearTimeout(timer); timer = setTimeout(draw, 120); });
window.showPage = (n) => { const p = pages[Math.min(Math.max(n, 1), pages.length) - 1]; if (p) show(p.c); };
draw();`, bg, REGION_STYLE, '', REGION_TAG);
}

/** ==Highlights==, as Obsidian writes them (and the page editor reads them). */
const HIGHLIGHT_RE = /^==(?!\s)([^=]*[^=\s])==/;
marked.use({
  extensions: [{
    name: 'highlight',
    level: 'inline',
    start: (src: string) => src.indexOf('=='),
    tokenizer(src: string) {
      const m = HIGHLIGHT_RE.exec(src);
      if (m) return { type: 'highlight', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) };
      return undefined;
    },
    renderer(token) {
      return '<mark>' + this.parser.parseInline(token.tokens ?? []) + '</mark>';
    },
  }],
});

/** In edit mode, a Markdown page re-renders drafts the viewer sends while a person types. */
const MARKDOWN_DRAFTS = `<script src="/__arteffect/vendor/marked/marked.umd.js"></script><script src="/__arteffect/vendor/mermaid/mermaid.min.js"></script><script>
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'default' });
marked.use({ extensions: [{ name: 'highlight', level: 'inline', start: (src) => src.indexOf('=='),
  tokenizer(src) { const m = /^==(?!\\s)([^=]*[^=\\s])==/.exec(src); if (m) return { type: 'highlight', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) }; },
  renderer(t) { return '<mark>' + this.parser.parseInline(t.tokens) + '</mark>'; } }] });
let drafts = 0;
window.addEventListener('message', async (e) => {
  const m = e.data;
  if (!m || m.arteffect !== 1 || m.type !== 'draft' || typeof m.text !== 'string') return;
  const n = ++drafts;
  const html = await marked.parse(m.text, { async: true });
  if (n !== drafts) return;
  let main = document.getElementById('draft');
  if (!main) {
    main = document.createElement('main');
    main.id = 'draft';
    Array.from(document.body.childNodes).forEach((c) => { if (!(c.nodeType === 1 && (c.tagName === 'SCRIPT' || c.hasAttribute('data-arteffect-ui')))) c.remove(); });
    document.body.prepend(main);
  }
  main.innerHTML = html;
  main.querySelectorAll('pre > code.language-mermaid').forEach((c) => { const p = c.parentNode; p.className = 'mermaid'; p.textContent = c.textContent; });
  const nodes = main.querySelectorAll('pre.mermaid');
  if (nodes.length) { try { await mermaid.run({ nodes }); } catch {} }
});
</script>`;

/** Turns mermaid code fences in rendered Markdown into diagrams. */
export function withMermaid(html: string): string {
  let found = false;
  const out = html.replace(/<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g, (_, code: string) => {
    found = true;
    return `<pre class="mermaid">${code}</pre>`;
  });
  return found ? out + mermaidScript('auto') : out;
}

const MARKDOWN_STYLE = PAGE_STYLE;

/** A deck's first slide alone at 1920x1080, with no deck controls: what a card's preview shows. */
const DECK_THUMB_STYLE = '<style>#af-ui,#af-spacer{display:none!important}.af-slide{transform:none!important;border-radius:0!important;box-shadow:none!important}html.af-deck,html.af-deck body{background:#fff!important}</style>';

const SOURCE_STYLE = `
  :root { color-scheme: light dark; --fg:#1f2328; --bg:#ffffff; --muted:#59636e; --line:#d1d9e0; --head:#f6f8fa; }
  @media (prefers-color-scheme: dark) { :root { --fg:#e6edf3; --bg:#0d1117; --muted:#9198a1; --line:#3d444d; --head:#151b23; } }
  body { margin: 0; color: var(--fg); background: var(--bg); font: 13px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  pre { margin: 0; padding: 20px 24px; font: 13px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; }
  table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
  th, td { padding: 7px 14px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; white-space: nowrap; }
  th { position: sticky; top: 0; background: var(--head); font-weight: 600; }
  td.n, th.n { text-align: right; }`;

function tableHtml(t: { head: string[]; rows: string[][] }): string {
  const num = (v: string) => v !== '' && !Number.isNaN(Number(v));
  const numeric = t.head.map((_, i) => t.rows.length > 0 && t.rows.every((r) => (r[i] ?? '') === '' || num(r[i])));
  return `<table><thead><tr>${t.head.map((h, i) => `<th${numeric[i] ? ' class="n"' : ''}>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${t.rows
    .map((r) => `<tr>${t.head.map((_, i) => `<td${num(r[i] ?? '') ? ' class="n"' : ''}>${escapeHtml(r[i] ?? '')}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

const PICTURE_BG: Record<string, string> = {
  checker: 'background-color:#fff;background-image:linear-gradient(45deg,#eee 25%,transparent 25%,transparent 75%,#eee 75%),linear-gradient(45deg,#eee 25%,transparent 25%,transparent 75%,#eee 75%);background-size:20px 20px;background-position:0 0,10px 10px',
  light: 'background:#fff',
  dark: 'background:#1b1b1a',
};

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function page(title: string, body: string, style = MARKDOWN_STYLE): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>${style}</style></head><body>${body}</body></html>`;
}

async function drainBody(req: IncomingMessage): Promise<void> {
  for await (const _ of req) void _;
}

/** All the screenshots one New exhibit request may carry, together. */
const MAX_ATTACHMENT_BYTES = 40 * 1024 * 1024;

/** Screenshots attached to a New exhibit prompt (data URLs), checked; a string says what's wrong. */
function attachedImages(raw: unknown): { bytes: Uint8Array; ext: string }[] | string {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return 'Attached screenshots must be a list';
  if (raw.length > MAX_ATTACHMENTS) return `Attach at most ${MAX_ATTACHMENTS} screenshots`;
  const out: { bytes: Uint8Array; ext: string }[] = [];
  let total = 0;
  for (const it of raw) {
    const url = typeof it === 'string' ? it : it && typeof it === 'object' && typeof (it as { data?: unknown }).data === 'string' ? (it as { data: string }).data : '';
    const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=\s]+)$/.exec(url);
    if (!m) return 'An attachment isn’t a picture';
    const bytes = Buffer.from(m[1]!, 'base64');
    const kind = sniffImage(bytes);
    if (!kind) return 'Only PNG, JPEG, GIF and WebP pictures can be attached';
    if (bytes.length > MAX_IMAGE_BYTES) return `A picture is ${(bytes.length / 1048576).toFixed(1)} MB; the limit is ${MAX_IMAGE_BYTES / 1048576} MB`;
    total += bytes.length;
    if (total > MAX_ATTACHMENT_BYTES) return `The pictures come to more than ${MAX_ATTACHMENT_BYTES / 1048576} MB together`;
    out.push({ bytes, ext: kind.ext });
  }
  return out;
}

async function readBody(req: IncomingMessage, limit = 1_000_000): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** Keeps only the element fields a comment stores, at sane sizes. The frame that sent them is untrusted. */
function cleanElement(e: unknown): ElementAnchor | undefined {
  if (!e || typeof e !== 'object') return undefined;
  const o = e as Record<string, unknown>;
  const selector = str(o.selector, 500);
  if (!selector) return undefined;
  const url = str(o.url, 2000);
  // A run of text picked inside the element: kept exactly (spaces included), with its context.
  const q = o.quote && typeof o.quote === 'object' ? (o.quote as Record<string, unknown>) : undefined;
  const raw = (v: unknown, max: number) => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
  const exact = q && raw(q.exact, 2000);
  const quote = exact && exact.trim() ? { exact, ...(raw(q.prefix, 64) ? { prefix: raw(q.prefix, 64) } : {}), ...(raw(q.suffix, 64) ? { suffix: raw(q.suffix, 64) } : {}) } : undefined;
  return { selector, tag: str(o.tag, 120) ?? 'element', text: str(o.text, 300), html: str(o.html, 2000), file: str(o.file, 300), ...(url && /^https?:\/\//.test(url) ? { url } : {}), ...(quote ? { quote } : {}) };
}

/**
 * An SVG file made ready to sit inline in a page: no XML prolog or doctype, the root marked
 * so comment selectors start at it, and a viewBox so it can scale to fit.
 */
export function inlineSvg(text: string, actual = false): string {
  const body = text.replace(/^\uFEFF?\s*(<\?xml[\s\S]*?\?>\s*)?(<!DOCTYPE[^>]*>\s*)?/i, '');
  return body.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
    const get = (n: string) => attrs.match(new RegExp(`\\s${n}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
    const w = parseFloat(get('width') ?? ''), h = parseFloat(get('height') ?? '');
    let out = attrs;
    let vb = get('viewBox');
    if (!vb && w > 0 && h > 0) {
      vb = `0 0 ${w} ${h}`;
      out += ` viewBox="${vb}"`;
    }
    if (actual && !(w > 0) && vb) {
      const [, , vw, vh] = vb.split(/[\s,]+/).map(Number);
      if (vw > 0 && vh > 0) out = out.replace(/\s(width|height)\s*=\s*["'][^"']*["']/gi, '') + ` width="${vw}" height="${vh}"`;
    }
    return `<svg data-arteffect-root${out}>`;
  });
}


function vec3(v: unknown): Vec3 | undefined {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  return [v[0], v[1], v[2]].map((n) => Math.round(n * 1000) / 1000) as Vec3;
}

function cleanModel(m: unknown): ModelAnchor | undefined {
  if (!m || typeof m !== 'object') return undefined;
  const o = m as Record<string, unknown>;
  const point = vec3(o.point);
  if (!point) return undefined;
  const face = Number.isInteger(o.face) && (o.face as number) > 0 ? (o.face as number) : undefined;
  const ends = Array.isArray(o.edge) ? o.edge.map(vec3) : [];
  const edge = ends.length === 2 && ends[0] && ends[1] ? ([ends[0], ends[1]] as [Vec3, Vec3]) : undefined;
  return { part: str(o.part, 200) ?? 'part', face, point, normal: vec3(o.normal), edge, file: str(o.file, 300) };
}

let cachedName: string | undefined;
/** The person's display name: git's user.name, then the macOS full name, then the login. */
function userName(): string {
  if (cachedName) return cachedName;
  const run = (cmd: string, args: string[]) => {
    try {
      return execFileSync(cmd, args, { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return '';
    }
  };
  let login = '';
  try {
    login = userInfo().username;
  } catch {}
  const full = run('git', ['config', '--global', 'user.name']) || (process.platform === 'darwin' ? run('id', ['-F']) : '');
  cachedName = (full && full !== login ? full : login).slice(0, 100) || 'you';
  return cachedName;
}

/** Every name this person has gone by here: login, git's user.name, the macOS full name. */
let cachedSelf: Set<string> | undefined;
function selfNames(): Set<string> {
  if (cachedSelf) return cachedSelf;
  const run = (cmd: string, args: string[]) => {
    try {
      return execFileSync(cmd, args, { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return '';
    }
  };
  let login = '';
  try {
    login = userInfo().username;
  } catch {}
  const names = [login, run('git', ['config', '--global', 'user.name']), process.platform === 'darwin' ? run('id', ['-F']) : '', userName()];
  cachedSelf = new Set(names.filter(Boolean).map((n) => n.toLowerCase()));
  return cachedSelf;
}

/** Shows this person's older comments, saved under another of their names, under today's name. */
export function asMe(threads: CommentThread[], self = selfNames(), name = userName()): CommentThread[] {
  const fix = (a: CommentMessage['author']) => (a.kind === 'person' && a.name !== name && self.has(a.name.toLowerCase()) ? { ...a, name } : a);
  return threads.map((t) => ({ ...t, messages: t.messages.map((m) => ({ ...m, author: fix(m.author) })), ...(t.decision ? { decision: { ...t.decision, by: fix(t.decision.by) } } : {}), ...(t.resolved ? { resolved: { ...t.resolved, by: fix(t.resolved.by) } } : {}) }));
}

/** What a failed request tells the page: an error's message, never its stack or whatever else was thrown. */
function errorText(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong';
}

/** The workbench page's files: dist/workbench (scripts/vendor.mjs copies them from desktop/dist),
 * or desktop/dist itself when running from src in a checkout; null if missing. */
const HERE = dirname(fileURLToPath(import.meta.url));
const WORKBENCH_DIR = [join(HERE, '..', 'workbench'), join(HERE, '..', '..', 'desktop', 'dist')].find((d) => existsSync(join(d, 'terminal.html'))) ?? join(HERE, '..', 'workbench');
const WORKBENCH_ASSETS: Record<string, string> = { 'terminal.js': 'text/javascript; charset=utf-8', 'xterm.css': 'text/css; charset=utf-8', 'terminal.js.LEGAL.txt': 'text/plain; charset=utf-8' };
function workbenchFile(rel: string): Buffer | null {
  try {
    return readFileSync(join(WORKBENCH_DIR, rel));
  } catch {
    return null;
  }
}

function send(res: ServerResponse, status: number, body: string | Uint8Array, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'cache-control': 'no-store', ...headers });
  res.end(body);
}

function json(res: ServerResponse, status: number, value: unknown) {
  send(res, status, JSON.stringify(value), { 'content-type': 'application/json; charset=utf-8' });
}

/** An exhibit's live data as the viewer shows it: each source and when its file last changed. */
export interface LiveData {
  sources: { file: string; server: string; tool: string; updatedAt?: string; version?: string; agent?: string }[];
  /** The oldest of the files' update times: how fresh the page's data is as a whole. */
  updatedAt?: string;
}

/** Undefined for an exhibit with no data sources, so those look exactly as before. */
export async function liveData(store: Store, id: string, manifest: Manifest): Promise<LiveData | undefined> {
  const sources = manifest.dataSources ?? [];
  if (!sources.length) return undefined;
  const updates = await store.fileUpdates(id, sources.map((s) => s.file));
  const rows = sources.map((s) => ({ file: s.file, server: s.server, tool: s.tool, ...(updates[s.file] ? { updatedAt: updates[s.file].date, version: updates[s.file].version, agent: updates[s.file].agent } : {}) }));
  const dates = rows.map((r) => r.updatedAt).filter((d): d is string => !!d).sort();
  return { sources: rows, ...(dates.length ? { updatedAt: dates[0] } : {}) };
}

/** Where an agent is with a thread whose last word is the person's, as the comments panel shows it. */
export type Progress =
  | { state: 'waiting'; for?: string[]; commentAgent?: CommentAgentWait }
  | { state: 'picked'; agent: string; at: string; pane?: number }
  | { state: 'working'; agent: string; note?: string; at: string; pane?: number }
  | { state: 'changed'; agent: string; at: string; version: string; pane?: number };

/**
 * A comment waiting for the comment agent (comment-agent.ts): its shell is starting, the
 * agent is on this exhibit (its shell named), or it's busy with another exhibit's comments.
 */
export type CommentAgentWait =
  | { state: 'starting' }
  | { state: 'on'; pane?: number; asking?: string }
  | { state: 'queued'; after: string; pane?: number; asking?: string };

/** For withProgress: which waiting comments go to the comment agent, and its shell for this exhibit's group. */
export interface CommentAgentView {
  forIt: (t: CommentThread, messageId: string) => boolean;
  /** The agent a comment goes to, when known: one for another agent waits behind the running one. */
  agentFor?: (t: CommentThread, messageId: string) => string | undefined;
  exhibit: string;
  runner?: CommentRunner;
  /** The running agent's shell says "Needs you": comments wait until the person answers it there. */
  asking?: boolean;
}

export function commentAgentWait(v: CommentAgentView, want?: string): CommentAgentWait {
  const r = v.runner;
  const pane = r?.pane !== undefined ? { pane: r.pane } : {};
  if (!r) return { state: 'starting' };
  const running = r.agent ? agentDisplayName(agentKey(r.agent) ?? r.agent) || r.agent : undefined;
  // The agent stopped at a question: nothing moves until the person answers it in its shell.
  const asking = v.asking && r.childPid && running ? { asking: running } : {};
  // This exhibit, but another agent is on it (an @Claude Code while Codex runs): it waits its turn.
  const other = !!want && !!r.agent && !!r.childPid && (agentKey(r.agent) ?? r.agent) !== want;
  if (r.exhibit === v.exhibit && !other) return { state: 'on', ...pane, ...asking };
  if (r.exhibit === v.exhibit && running) return { state: 'queued', after: running, ...pane, ...asking };
  if (r.exhibit && r.childPid) return { state: 'queued', after: r.exhibitName ?? r.exhibit, ...pane, ...asking };
  return { state: 'starting', ...pane };
}

/**
 * Adds `progress` to each open thread still waiting on an agent: not picked up yet,
 * handed to an agent (delivered.json), being worked on (a fresh activity.json heartbeat),
 * or changed by a new agent version since it was handed over.
 */
export async function withProgress(home: string, threads: CommentThread[], history: HistoryEntry[], ca?: CommentAgentView): Promise<(CommentThread & { progress?: Progress })[]> {
  const [ledger, activity] = await Promise.all([deliveries(home), readActivity(home)]);
  const now = Date.now();
  return threads.map((t) => {
    const last = t.messages[t.messages.length - 1];
    if (t.status === 'resolved' || !last || last.author.kind === 'agent') return t;
    const act = activity[t.id];
    const rec = ledger[last.id];
    // The app's shell the agent works in, so the comment can show it (and the agent's question, if it asks one).
    const pane = act?.pane ?? (isHeld(rec, now) ? rec.pane : undefined);
    const inPane = pane !== undefined ? { pane } : {};
    if (isFresh(act, now)) return { ...t, progress: { state: 'working', agent: act.agent, ...(act.note ? { note: act.note } : {}), at: act.at, ...inPane } };
    // A hand-over that ran out is waiting for the next agent again.
    if (!isHeld(rec, now)) {
      // Who it waits for, when the comment (or the one that started the thread) @mentions agents.
      const first = t.messages.find((m) => m.author.kind === 'person');
      const want = mentionsIn(last.body).length ? mentionsIn(last.body) : first ? mentionsIn(first.body) : [];
      if (ca?.forIt(t, last.id)) return { ...t, progress: { state: 'waiting', commentAgent: commentAgentWait(ca, ca.agentFor?.(t, last.id)) } };
      return { ...t, progress: want.length ? { state: 'waiting', for: want } : { state: 'waiting' } };
    }
    // Git dates have one-second precision, so allow a second of slack.
    const since = Date.parse(rec.at) - 1000;
    const edit = history.find((h) => h.agent && !h.agent.startsWith('person:') && Date.parse(h.date) >= since);
    if (edit) return { ...t, progress: { state: 'changed', agent: edit.agent!, at: edit.date, version: edit.version, ...inPane } };
    return { ...t, progress: { state: 'picked', agent: rec.to, at: rec.at, ...inPane } };
  });
}

/** Built React pages, keyed by a hash of the exhibit's files, so each version bundles once. */
const reactCache = new Map<string, string>();
async function reactHtml(title: string, files: Record<string, string | Uint8Array>, entry: string): Promise<string> {
  const h = createHash('sha256').update(title).update('\0').update(entry);
  for (const [path, body] of Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) h.update('\0' + path + '\0').update(body);
  const key = h.digest('hex');
  const hit = reactCache.get(key);
  if (hit) return hit;
  const { html } = await renderReact(title, files, entry);
  reactCache.set(key, html);
  if (reactCache.size > 32) reactCache.delete(reactCache.keys().next().value!);
  return html;
}

export { editTable, tableRows };

/** Starts the local viewer: the app on one origin and exhibit content on another. */
export async function startViewer(workspace: Workspace, opts: ViewerOptions = {}): Promise<Viewer> {
  const host = opts.host ?? '127.0.0.1';
  const liveApps = new LiveApps({ host, inspectJs: INSPECT_JS, inspectTag: INSPECT_TAG });
  // Live dashboards: arteffect calls MCP servers itself (Settings › Connections). Sign-ins come
  // back to this viewer, at the port it ends up on.
  let callbackPort = opts.port ?? 4400;
  const pool = new ConnectionPool({ callbackUrl: () => `http://localhost:${callbackPort}/api/connections/callback` });
  const dashboards = new Dashboards(pool, (id) => workspace.read(id));
  /** Every live dashboard in the library, for Settings › Connections' "Dashboards" list. */
  const liveDashboards = async () => {
    const out: { id: string; name: string; manifest: Manifest }[] = [];
    for (const a of (await workspace.list()).filter((x) => x.live)) {
      try { out.push({ id: a.id, name: a.name, manifest: (await workspace.read(a.id)).manifest }); } catch {}
    }
    return out;
  };
  /** The canvas "app" of an exhibit's latest version, if it has live boards. */
  // An open live board asks for its app's state every two seconds. Which app that is comes
  // from the exhibit's files, and reading those starts several git processes, so the answer is
  // kept until something changes (changed() drops it) or a few seconds pass.
  const liveAppsKnown = new Map<string, { at: number; app: Promise<LiveApp | undefined> }>();
  const liveAppOf = (id: string): Promise<LiveApp | undefined> => {
    const hit = liveAppsKnown.get(id);
    if (hit && Date.now() - hit.at < LIVE_APP_KEEP_MS) return hit.app;
    const app = workspace.read(id).then((snap) => (snap.manifest.type !== 'canvas' ? undefined : parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files).app));
    liveAppsKnown.set(id, { at: Date.now(), app });
    // A failed read (the exhibit went away) is asked again next time.
    app.catch(() => liveAppsKnown.get(id)?.app === app && liveAppsKnown.delete(id));
    return app;
  };
  let healthSaid: { at: number; issues: Promise<Issue[]> } | undefined;
  const healthIssues = (fresh: boolean): Promise<Issue[]> => {
    if (!fresh && healthSaid && Date.now() - healthSaid.at < HEALTH_KEEP_MS) return healthSaid.issues;
    const issues = healthCheck().then((all) => all.filter((i) => i.level === 'problem'));
    const said = (healthSaid = { at: Date.now(), issues });
    issues.catch(() => healthSaid === said && (healthSaid = undefined));
    return issues;
  };
  const clients = new Set<ServerResponse>();
  /** Event streams from desktop workbenches (the sidebar, ?workbench=1), newest last: an
   * in-app wake opens in the newest (D38). */
  const workbenches: ServerResponse[] = [];
  /** Whether this viewer starts comment shells (comment-agent.ts): a live one, like the watcher. */
  const commentShells = (opts.watch ?? opts.live !== false) !== false;
  /** The workbench's shells and the processes in each, from its sidebar (D41); none while no workbench is connected. */
  let workbenchPanes: WorkbenchPane[] = [];
  /** Remote exhibits (D75–D77): the hosts' forwarded viewers the workbench shows, followed from here. Not in a forwarded viewer itself. */
  const remotes = opts.forwarded
    ? undefined
    : new RemoteViewers(
        (ids) => {
          for (const id of ids) pending.add(id);
          schedule();
        },
        undefined,
        undefined,
        // A host's viewer asks for a shell there (its comment agent's shell, a wake, D99): the
        // app opens it on that host, never on this computer.
        (alias, l) => {
          const w = workbenches.at(-1);
          if (!w) return;
          w.write(`event: launch\ndata: ${JSON.stringify({ cwd: l.cwd, command: l.command, title: l.title, ...(l.background ? { background: true } : {}), host: alias })}\n\n`);
        },
      );
  /** The workbench's shells and their agents' states as last sent out (the status bridge, D47). */
  let panesSaid = JSON.stringify({ panes: [] });
  const tellPanes = () => {
    const said = JSON.stringify({ panes: publicPanes(workbenchPanes) });
    if (said === panesSaid) return;
    panesSaid = said;
    for (const c of clients) c.write(`event: workbench\ndata: ${said}\n\n`);
  };
  const launchInApp = (spec: LaunchSpec, line: string, o?: { background?: boolean }): boolean => {
    const w = workbenches.at(-1);
    if (!w) return false;
    w.write(`event: launch\ndata: ${JSON.stringify({ cwd: spec.cwd, command: line, title: spec.title, ...(o?.background ? { background: true } : {}) })}\n\n`);
    return true;
  };
  // Other viewer windows learn about a new or cleared request right away (they poll only while one is working).
  const requestsChanged = () => {
    for (const c of clients) c.write('event: requests\ndata: {}\n\n');
  };
  /** How long exhibit file requests take, for the load timings the page posts (see perf.ts). */
  const perf = new ContentTimings();
  /** Connected agents, as the viewer shows them. */
  // With the workbench shell each one runs in, if any (the tray opens it).
  const agents = () =>
    livePresence(workspace.home.root).map((a) => {
      const pane = paneOf(workbenchPanes, [a.pid])?.pane;
      return { agent: a.agent ?? 'agent', repo: a.repo ?? null, since: a.startedAt, ...(pane !== undefined ? { pane } : {}) };
    });

  /** The terminal Reconnect opens and whether comment wakes open one too, for Settings. */
  const agentSettings = () => {
    const t = reconnectConfig().terminal;
    return {
      terminal: Array.isArray(t) ? 'custom' : (terminalId(t) ?? null),
      terminalName: Array.isArray(t) || !t ? null : terminalName(t),
      terminals: installedTerminals(),
      wakeVisible: !!readWatchConfig().visible,
      // Who takes comments, and the agent the comment agent runs (comment-agent.ts).
      comments: commentSettings(),
      // Model and effort per agent, for the agents that take them.
      defaults: Object.fromEntries(DEFAULTS_AGENTS.map((a) => [a, readAgentDefaults()[a] ?? {}])),
    };
  };

  /** Settings: this build, the config file, and the settings that used to be config-only. */
  const appConfig = () => {
    const c = readConfig();
    const b = buildInfo();
    return {
      version: b.version,
      commit: b.commit ? b.commit.slice(0, 7) : null,
      configPath: tildify(configPath()),
      home: tildify(workspace.home.root),
      defaultStore: c.defaultStore === 'home' ? 'home' : 'repo',
      commentsOnBranch: typeof c.commentsOnBranch === 'boolean' ? c.commentsOnBranch : null,
      // What Automatic means on this machine (on in cloud sessions, Actions and Codespaces).
      commentsOnBranchAuto: process.env.CLAUDE_CODE_REMOTE === 'true' || process.env.GITHUB_ACTIONS === 'true' || process.env.CODESPACES === 'true',
      experiments: listExperiments(c),
    };
  };

  /**
   * A comment shell's pane as the app names it. On a host the app reaches over SSH, the runner
   * knows its pane by that host's session server, while the app's report (and the page) use
   * the app's ids: find it there by the runner's process.
   */
  const withAppPane = <R extends { pid: number; pane?: number }>(r: R | undefined): R | undefined => {
    const pane = r && paneOf(workbenchPanes, [r.pid])?.pane;
    return r && pane !== undefined ? { ...r, pane } : r;
  };

  /** While comments go to the comment agent: which of this exhibit's do, and its group's comment shell. */
  async function commentAgentView(id: string, storeKind: string): Promise<CommentAgentView | undefined> {
    const home = workspace.home.root;
    if (!commentAgentOn(home)) return undefined;
    const [ledger, repos] = await Promise.all([deliveries(), exhibitRepos()]);
    const owners = readOwners();
    const commentAgent = commentSettings().agent;
    const folder = commentFolderFor(workspace, id, storeKind, repos);
    const ctx = { commentAgent, ownerOf: (x: string) => owners[x]?.agent, ownerPickedAt: (x: string) => owners[x]?.at, ledger };
    const runner = withAppPane(liveRunners(home).find((r) => r.folder === folder));
    return {
      exhibit: id,
      forIt: (t, mid) => forCommentAgent({ ...t, exhibit: { id, name: '', store: storeKind } }, mid, ctx),
      agentFor: (t, mid) => commentAgentFor({ ...t, exhibit: { id, name: '', store: storeKind } }, mid, ctx),
      runner,
      asking: runner?.pane !== undefined && workbenchPanes.find((p) => p.pane === runner.pane)?.status?.state === 'waiting',
    };
  }

  /**
   * While the comment agent takes comments: the agent this exhibit's comments go to (the one
   * working on it now, else its picked owner, else the default), and its shell while it runs.
   * So the exhibit never says "No agent" while one is about to answer, or is answering.
   */
  function commentsGoTo(id: string, storeKind: string, repos: Record<string, string[]>) {
    const home = workspace.home.root;
    if (!commentAgentOn(home)) return undefined;
    const folder = commentFolderFor(workspace, id, storeKind, repos);
    const runner = withAppPane(liveRunners(home).find((r) => r.folder === folder));
    const running = !!runner && runner.exhibit === id && !!runner.childPid && !!runner.agent;
    const own = readOwners()[id];
    const picked = own?.at ? agentKey(own.agent) : undefined;
    // An owner the comment agent can't be (Cursor) gets its comments the old way.
    if (!running && picked && !(COMMENT_AGENTS as readonly string[]).includes(picked)) return undefined;
    const agent = running ? agentKey(runner!.agent) ?? runner!.agent! : picked ?? commentSettings().agent;
    return { agent, name: agentDisplayName(agent) || agent, running, ...(running && runner!.pane !== undefined ? { pane: runner!.pane } : {}) };
  }

  /** Who is on one exhibit now, or who was last, plus its waiting comments and Watch state. */
  async function exhibitAgents(id: string) {
    const store = workspace.storeFor(id);
    const [threads, history, ledger, repos] = await Promise.all([store.comments(id), store.history(id, 200), deliveries(), exhibitRepos()]);
    const folders = store.repoRoot ? [store.repoRoot] : (repos[id] ?? []);
    const now = Date.now();
    const cfg = reconnectConfig();
    const presence = livePresence(workspace.home.root);
    const waiters = liveWaiters(workspace.home.root);
    const table = presence.length || waiters.length ? procTable() : new Map();
    // One row per agent process: each MCP server or hook is grouped under the agent it runs in.
    const agentPidOf = new Map<number, number | undefined>();
    const sessionOf = (pid: number) => {
      if (!agentPidOf.has(pid)) agentPidOf.set(pid, placeOf(pid, table).agentPid);
      const ap = agentPidOf.get(pid);
      return ap ? `pid:${ap}` : undefined;
    };
    const freshFolder = store.repoRoot ?? folders.find((f) => existsSync(f) && !isScratchFolder(f));
    const summary = summarizeAgents({
      presence,
      waiters,
      sessionOf,
      folders,
      deliveries: threads.flatMap((t) => t.messages.map((m) => ledger[m.id]).filter((r) => !!r)),
      history,
      // Sessions that opened, edited or talked about this exhibit, from Claude Code's own logs.
      sessions: folders.flatMap((f) => claudeSessionsMentioning(f, id)),
      resumable: sessionResumable,
      freshFolder,
      resume: cfg.resume,
      fresh: cfg.fresh,
    });
    // Comments from people that no agent holds yet.
    const waiting = threads.filter(reachesAgent).filter((t) => {
      const m = t.messages[t.messages.length - 1];
      return m && m.author.kind === 'person' && !isHeld(ledger[m.id], now);
    }).length;
    // Where each running session is (terminal, tty), and whether the person stopped it.
    const stopped = readStopped();
    const agents = summary.agents.map((a) => {
      const pid = a.pids?.[0];
      const place = pid ? placeOf(pid, table, a.folder) : {};
      const off = isStopped(stopped, { session: a.session }) || (a.pids ?? []).some((p) => isStopped(stopped, { pid: p }));
      // In one of the workbench's own shells (D34): shown and ended there.
      const pane = paneOf(workbenchPanes, [place.agentPid, ...(a.pids ?? [])]);
      return { ...a, ...(off ? { stopped: true } : {}), ...wrongProfile(a), place: { terminal: place.terminal, tty: place.tty, pid: place.agentPid, canQuit: !!place.agent && !place.viaFolder && !place.shared, shared: !!place.shared, ...(pane ? { pane: pane.pane, paneTitle: pane.title } : {}) } };
    });
    const owner = ownerOf(id, readOwners()[id] ? [] : await store.history(id, OWNER_HISTORY));
    const live = new Set(agents.filter((a) => !a.stopped).map((a) => a.agent));
    const inApp = new Set(agents.filter((a) => !a.stopped && a.place.pane !== undefined).map((a) => a.agent));
    // A new session starts on the profile the folder's rule names, else the one the last session used.
    const last = summary.last && { ...summary.last, ...wrongProfile(summary.last), ...freshProfile(summary.last) };
    return {
      ...summary,
      ...(summary.agents.length || summary.last ? {} : { start: startOptions(id, freshFolder, waiting) }),
      last: last as (typeof last & { freshProfile?: string }) | undefined,
      agents,
      waiting,
      watching: isWatched(readWatchConfig(), id),
      comments: commentsGoTo(id, store.kind, repos),
      owner: owner ? { agent: owner.agent, name: agentDisplayName(owner.agent), picked: owner.picked } : null,
      // inApp: running in one of the workbench's shells, which comments go to first (D43).
      mentionable: MENTIONABLE.map((m) => ({ ...m, live: live.has(m.key), ...(inApp.has(m.key) ? { inApp: true } : {}) })),
    };
  }

  /** For a session on another profile than its folder's rule: which one the rule asks for, and whether comments are held from it. */
  function wrongProfile(a: { agent: string; profile?: string; folder?: string }) {
    const m = profileMismatch(a.agent, a.profile, a.folder);
    if (!m) return {};
    const name = (dir: string) => profileLabel(m.agent, dir) ?? 'default';
    return { wrongProfile: { expected: tildePath(m.expected), expectedName: name(m.expected), actualName: name(m.actual), rule: tildePath(m.rule), held: mismatchMode() === 'hold', command: shellLine((RECONNECT_FRESH[m.agent] ?? [m.agent]).filter((x) => x !== '{prompt}'), a.folder ?? m.folder, profileEnv(m.agent, m.expected)) } };
  }
  /**
   * No agent has been on this exhibit: how to get one here. Agents that are installed, connected
   * to arteffect and have a start command can be opened in the exhibit's folder; any other agent
   * can be handed the prompt.
   */
  function startOptions(id: string, folder: string | undefined, waiting: number) {
    const fresh = reconnectConfig().fresh;
    const seen = new Set<string>();
    const agents = folder
      ? detectAgents().filter((a) => a.installed && isConnected(a) && fresh[a.kind] && !seen.has(a.kind) && seen.add(a.kind)).map((a) => ({ agent: a.kind, name: agentDisplayName(a.kind) }))
      : [];
    return { ...(folder ? { folder: tildePath(folder) } : {}), agents, prompt: freshPrompt(id, waiting) };
  }
  function freshProfile(l: { agent: string; folder?: string; profile?: string }) {
    const p = expectedProfile(l.agent, l.folder);
    return p ? { freshProfile: p } : {};
  }

  function creationFolders() {
    const folders = workspace.repoStores().flatMap(({ repoRoot }) => repoRoot ? [{ path: repoRoot, name: basename(repoRoot), display: tildify(repoRoot) }] : []);
    folders.push({ path: '', name: 'Loose', display: '' });
    // The repos of the app's shells too, exhibits or not, so New exhibit can make the first one
    // there (forwarded, D89: a repo@host's).
    for (const r of shellRepos.filter((r) => !projectSettings(r).removed)) if (!folders.some((f) => f.path === r)) folders.splice(folders.length - 1, 0, { path: r, name: basename(r), display: tildePath(r) });
    return folders;
  }

  /** Composer choices need only the open folders. Look up exhibit versions
   * for progress tracking only while there are requests to match. */
  async function newExhibitState() {
    const folders = creationFolders();
    const fresh = reconnectConfig().fresh;
    const seen = new Set<string>();
    const agents = detectAgents()
      .filter((a) => a.installed && isConnected(a) && fresh[a.kind] && !seen.has(a.kind) && seen.add(a.kind))
      .map((a) => ({
        agent: a.kind,
        name: agentDisplayName(a.kind),
        profiles: Object.fromEntries(folders.map((f) => [f.path, profileLabel(a.kind, expectedProfile(a.kind, f.path || homedir())) ?? null])),
      }));
    const kinds = [...NEW_KINDS, ...((KINDS as readonly string[]).includes('deck') ? (['deck'] as const) : [])];
    const home = workspace.home.root;
    const requests = readRequests(home).length ? requestStatuses(home, await workspace.list(), livePresence(home)) : [];
    return { kinds, folders, agents, requests };
  }

  /** A library repo's store, by its folder as the New tab page names it (opened if it has no exhibits yet). */
  async function liveStore(folder: unknown) {
    if (typeof folder !== 'string' || !folder) throw Object.assign(new Error('Live boards live in a repo: pick one'), { status: 400 });
    if (!creationFolders().some((f) => f.path === folder)) throw Object.assign(new Error('That folder isn’t in your library'), { status: 400 });
    const want = canonical(folder);
    const store = workspace.repoStores().find((s) => s.repoRoot && canonical(s.repoRoot) === want) ?? (await workspace.addRepos([folder]))[0];
    if (!store?.repoRoot) throw Object.assign(new Error('That folder isn’t a git repo'), { status: 400 });
    return { store, root: store.repoRoot };
  }

  /** The agents the workbench's + menu can start a session of: installed, with a start command, by name. */
  function startableAgents() {
    const fresh = reconnectConfig().fresh;
    const seen = new Set<string>();
    return detectAgents()
      .filter((a) => a.installed && fresh[a.kind] && !seen.has(a.kind) && seen.add(a.kind))
      .map((a) => ({ agent: a.kind, name: agentDisplayName(a.kind) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Settings > Agents > Profiles: the folder rules, and every profile folder per agent to pick from. */
  /** A project's look for the library list: only what was chosen. */
  function projectLook(root: string) {
    const p = projectSettings(root);
    return { ...(p.hue !== undefined ? { hue: p.hue } : {}), ...(p.icon ? { icon: p.icon } : {}), ...(p.hidden ? { hidden: true } : {}) };
  }

  /**
   * Settings › Projects: every repo in the library with its settings, the profile each agent
   * starts on there (and the parent folder's rule it comes from, if not its own), and the dev
   * server live boards use (set here, or found in package.json).
   */
  async function projectsState() {
    const lib = await library();
    const rules = readProfileRules();
    const projects = await Promise.all(lib.repos.map(async (r) => {
      const key = projectKey(r.path);
      const own = projectSettings(r.path);
      const profiles: Record<string, { dir: string | null; from: string | null }> = {};
      for (const k of Object.keys(PROFILE_ENV)) {
        const rule = ruleFor(k, r.path, rules);
        const mine = !!rule && projectKey(rule.folder) === key;
        profiles[k] = { dir: rule ? tildePath(rule.agents[k]) : null, from: rule && !mine ? tildePath(rule.folder) : null };
      }
      const found = own.dev ? null : await detectApp(r.path).catch(() => null);
      const devUrl = own.dev?.url ?? found?.url;
      const running = devUrl ? await liveApps.status(devUrl).catch(() => null) : null;
      return {
        path: r.path,
        name: r.name,
        display: r.display,
        exhibits: lib.exhibits.filter((a) => (a.repo ?? (a as { madeIn?: string }).madeIn) === r.path).length,
        hue: own.hue ?? null,
        icon: own.icon ?? null,
        hidden: !!own.hidden,
        commentsOnBranch: own.commentsOnBranch ?? null,
        dev: own.dev ? { url: own.dev.url, start: own.dev.start ?? '', from: 'project', status: running } : found ? { url: found.url, start: found.start, from: found.from, status: running } : null,
        profiles,
      };
    }));
    return { projects, hues: PROJECT_HUES, icons: PROJECT_ICONS, commentsOnBranch: typeof readConfig().commentsOnBranch === 'boolean' ? readConfig().commentsOnBranch : null, commentsOnBranchAuto: process.env.CLAUDE_CODE_REMOTE === 'true' || process.env.GITHUB_ACTIONS === 'true' || process.env.CODESPACES === 'true' };
  }

  function profileSettings() {
    const choices = profileChoices();
    const rules = readProfileRules();
    // A rule may name a folder that isn't on this computer (yet): still offer it.
    for (const r of rules) for (const [k, dir] of Object.entries(r.agents)) if (choices[k] && !choices[k].some((c) => c.dir === dir)) choices[k].push({ dir, name: profileLabel(k, dir) ?? 'default' });
    const tilde = (list: { dir: string; name: string }[]) => list.map((c) => ({ dir: tildePath(c.dir), name: c.name }));
    return {
      mode: mismatchMode(),
      rules: rules.map((r) => ({ folder: tildePath(r.folder), agents: Object.fromEntries(Object.entries(r.agents).map(([k, d]) => [k, tildePath(d)])) })),
      choices: Object.fromEntries(Object.entries(choices).map(([k, v]) => [k, tilde(v)])),
    };
  }

  /** One running session on an exhibit, found by one of its process ids; never a pid the page made up. */
  async function sessionOn(id: string, pid: unknown) {
    if (typeof pid !== 'number' || !Number.isInteger(pid)) return undefined;
    const { agents } = await exhibitAgents(id);
    return agents.find((a) => a.pids?.includes(pid));
  }

  /** Who may in: everyone local; over the tailnet, only allowed logins. */
  let share: TailnetShare | undefined;
  const tailnet = () => share?.tailnet ?? opts.tailnet;
  const gate = (req: IncomingMessage): ReturnType<typeof tailnetAccess> => {
    const t = tailnet();
    return t ? tailnetAccess(req, t) : { ok: true, remote: false };
  };

  // ---- sandboxed content origin ---------------------------------------------
  const content = createServer(async (req, res) => {
    try {
      await drainBody(req);
      const access = gate(req);
      if (!access.ok) return send(res, 403, access.reason);
      const contentOrigin = access.remote ? tailnet()!.contentOrigin : contentOriginFor(req);
      const url = new URL(req.url ?? '/', 'http://x');
      if (url.pathname.startsWith('/__arteffect/vendor/')) {
        const file = await vendorFile(url.pathname.slice('/__arteffect/vendor/'.length));
        if (!file) return send(res, 404, 'Not found');
        return send(res, 200, file.body, { 'content-type': file.type, 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin', 'cache-control': 'max-age=86400' });
      }
      // Agents' marks, for comment threads drawn inside a page (the Markdown editor's margin).
      const logo = url.pathname.match(/^\/__arteffect\/logos\/([a-z-]+)\.svg$/);
      if (logo && AGENT_LOGOS[logo[1]]) return send(res, 200, AGENT_LOGOS[logo[1]], { 'content-type': 'image/svg+xml', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'cross-origin', 'cache-control': 'max-age=86400' });
      if (url.pathname === '/__arteffect/inspect.js') {
        // Every artboard loads it; the ?v= in INSPECT_TAG changes with its content, so it can be kept.
        return send(res, 200, INSPECT_JS, { 'content-type': MIME.js, 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'cross-origin', ...(url.searchParams.get('v') === INSPECT_VERSION ? { 'cache-control': 'max-age=86400, immutable' } : {}) });
      }
      const match = url.pathname.match(/^\/a\/([a-z0-9-]+)\/([0-9a-f]{4,64}|latest)(?:\/(.*))?$/);
      if (!match) return send(res, 404, 'Not found');
      const [, id, versionParam, rawPath] = match;
      const started = performance.now();
      // A board's artboards ask for many files of one version: read it from git once.
      const snap = versionParam === 'latest' ? await workspace.read(id) : await workspace.readVersion(id, versionParam);
      perf.content(id, performance.now() - started);
      // A static artboard (?static=1) is a picture of a screen: only arteffect's own inspect.js
      // may run in it, so the page's scripts don't, and people comment instead of clicking.
      const csp = url.searchParams.has('static') ? staticPolicy(contentSecurityPolicy(snap.manifest, contentOrigin), contentOrigin) : contentSecurityPolicy(snap.manifest, contentOrigin);
      const headers = {
        'content-security-policy': csp,
        'x-content-type-options': 'nosniff',
        'access-control-allow-origin': '*',
        'cross-origin-resource-policy': 'cross-origin',
        'referrer-policy': 'no-referrer',
        // A full version id always names the same files, so the browser can keep them.
        ...(/^[0-9a-f]{40}$/.test(versionParam) ? { 'cache-control': 'private, max-age=3600' } : {}),
      };
      // The viewer asks for ?inspect=1 so people can point comments at elements.
      const inspect = url.searchParams.has('inspect');
      const html = (body: string) => (inspect ? body + INSPECT_TAG : body);
      const path = rawPath ? decodeURIComponent(rawPath) : '';
      const isEntry = path === '' || path === snap.manifest.entry;
      // The viewer's exhibit bar picks how the entry is shown: ?view= for Markdown and data,
      // ?zoom= and ?bg= for SVG.
      const view = url.searchParams.get('view');
      const source = textOf(snap.files[snap.manifest.entry]);
      if (isEntry && snap.manifest.type === 'markdown') {
        if (view === 'source') return send(res, 200, html(page(snap.manifest.name, `<pre>${escapeHtml(source)}</pre>`, SOURCE_STYLE)), { ...headers, 'content-type': MIME.html });
        // ?write=1: the page you type into (the latest version, for people who can edit it).
        if (url.searchParams.has('write')) {
          const preview = await marked.parse(splitFrontMatter(source).body, { async: true });
          return send(res, 200, html(editorPage(snap.manifest.name, source, snap.manifest.entry, preview, url.searchParams.get('write') === '1')), { ...headers, 'content-type': MIME.html });
        }
        const md = withMermaid(await marked.parse(splitFrontMatter(source).body, { async: true }));
        const drafts = url.searchParams.has('edit') ? MARKDOWN_DRAFTS : '';
        return send(res, 200, html(page(snap.manifest.name, md + drafts)), { ...headers, 'content-type': MIME.html });
      }
      // A deck: one slide at a time, a grid of all of them, or presented (see deck.ts).
      if (isEntry && snap.manifest.type === 'slides') {
        if (view === 'source') return send(res, 200, html(page(snap.manifest.name, `<pre>${escapeHtml(source)}</pre>`, SOURCE_STYLE)), { ...headers, 'content-type': MIME.html });
        const deck = isHtmlDeck(snap.manifest.entry) ? htmlDeckHtml(source) : markdownDeckHtml(snap.manifest.name, source, 'theme.css' in snap.files);
        // ?thumb=1: the first slide alone, edge to edge, for a card's preview (see thumbs.ts).
        if (url.searchParams.has('thumb')) return send(res, 200, deck + DECK_THUMB_STYLE, { ...headers, 'content-type': MIME.html });
        return send(res, 200, html(deck), { ...headers, 'content-type': MIME.html });
      }
      // A React component: its source, or the page it bundles into (React inline, no network).
      if (isEntry && snap.manifest.type === 'react') {
        if (view === 'source') return send(res, 200, html(page(snap.manifest.name, `<pre>${escapeHtml(source)}</pre>`, SOURCE_STYLE)), { ...headers, 'content-type': MIME.html });
        return send(res, 200, html(await reactHtml(snap.manifest.name, snap.files, snap.manifest.entry)), { ...headers, 'content-type': MIME.html });
      }
      if (isEntry && snap.manifest.type === 'data') {
        const table = view === 'raw' ? null : tableRows(snap.manifest.entry, source);
        const body = table ? tableHtml(table) : `<pre>${escapeHtml(source)}</pre>`;
        return send(res, 200, html(page(snap.manifest.name, body, SOURCE_STYLE)), { ...headers, 'content-type': MIME.html });
      }
      // Pictures share one stage (see STAGE). A Mermaid diagram also has its source to show.
      // (Each entry file is still served as is at its own path below.)
      const bg = url.searchParams.get('bg') ?? 'checker';
      if (path === '' && snap.manifest.type === 'mermaid' && view === 'source') return send(res, 200, html(page(snap.manifest.name, `<pre>${escapeHtml(source)}</pre>`, SOURCE_STYLE)), { ...headers, 'content-type': MIME.html });
      if (path === '' && snap.manifest.type === 'mermaid') return send(res, 200, html(mermaidPicture(snap.manifest.name, source, bg)), { ...headers, 'content-type': MIME.html });
      if (path === '' && snap.manifest.type === 'svg') return send(res, 200, html(svgPicture(snap.manifest.name, source, bg)), { ...headers, 'content-type': MIME.html });
      // Images and PDFs pin comments to a spot or box themselves (see REGION), so inspect.js isn't added.
      if (path === '' && snap.manifest.type === 'image') return send(res, 200, (imagePicture(snap.manifest.name, snap.manifest.entry, bg)), { ...headers, 'content-type': MIME.html });
      if (path === '' && snap.manifest.type === 'pdf') return send(res, 200, (pdfPicture(snap.manifest.name, snap.manifest.entry, bg)), { ...headers, 'content-type': MIME.html });
      // A 3D model: a viewer page that fetches the model file from next to it. It does its
      // own picking (faces and edges), so inspect.js isn't added.
      // A model made from code shows its script with ?view=source.
      if (path === '' && snap.manifest.type === 'cad' && view === 'source' && snap.manifest.source) {
        const code = textOf(snap.files[snap.manifest.source]);
        return send(res, 200, html(page(snap.manifest.name, `<pre>${escapeHtml(code)}</pre>`, SOURCE_STYLE)), { ...headers, 'content-type': MIME.html });
      }
      if (path === '' && snap.manifest.type === 'cad') {
        return send(res, 200, CAD_PAGE(snap.manifest.name, snap.manifest.entry), { ...headers, 'content-security-policy': cadPolicy(csp), 'content-type': MIME.html });
      }
      const file = isEntry ? snap.manifest.entry : path;
      if (!(file in snap.files)) return send(res, 404, 'Not found', headers);
      const type = mimeFor(file);
      // A live dashboard's data file, as arteffect last read it from the MCP server (latest version only).
      // A version by id gets it only while that version is still the latest.
      let liveBody = !isEntry ? dashboards.fileFor(id, file) : undefined;
      if (liveBody !== undefined && versionParam !== 'latest' && (await workspace.read(id)).version !== snap.version) liveBody = undefined;
      if (liveBody !== undefined) return send(res, 200, liveBody, { ...headers, 'cache-control': 'no-store', 'content-type': type });
      const body = snap.files[file];
      if (type === MIME.html && isEntry && isDashboard(snap.manifest)) return send(res, 200, html(withLiveTag(textOf(body))), { ...headers, 'cache-control': 'no-store', 'content-type': type });
      return send(res, 200, type === MIME.html ? html(textOf(body)) : body, { ...headers, 'content-type': type });
    } catch (err) {
      return send(res, err instanceof NotFoundError ? 404 : 500, err instanceof Error ? err.message : 'Error');
    }
  });

  /** What the onboarding screens show: the folders, the code roots and every known agent. */
  function setupState() {
    const config = readConfig();
    const chosen = config.scanRoots?.map(expandHome);
    const roots = [...new Set([...(chosen ?? []), ...suggestRoots()])].map((r) => {
      const s = scanRoot(r);
      return { ...s, path: tildify(r), selected: chosen ? chosen.includes(r) : s.repos > 0 };
    });
    return {
      onboarded: !!config.onboarded,
      home: tildify(workspace.home.root),
      homeFromEnv: !!process.env.ARTEFFECT_HOME,
      canPick: canPickFolder(),
      roots,
      agents: detectAgents().map((a) => ({
        id: a.id, kind: a.kind, name: a.name, profile: a.profile ?? null,
        configDir: tildify(a.configDir), installed: a.installed, connected: isConnected(a), partial: (a.mcp || a.hooks) && !isConnected(a),
        status: a.status ?? null,
      })),
    };
  }

  /**
   * The library: every exhibit, each repo shown (with its branch), and for home-store
   * exhibits made from one of those repos, which one (`madeIn`), so the app can group them.
   */
  async function library() {
    const [all, noted] = await Promise.all([workspace.list(), exhibitRepos()]);
    // A project removed in Settings › Projects is left out, with its exhibits (they stay in the repo).
    const gone = (root: string | undefined) => !!root && !!projectSettings(root).removed;
    const stores = workspace.repoStores().filter((s) => s.repoRoot && !gone(s.repoRoot));
    const exhibits = all.filter((a) => !gone(a.repo));
    const known = new Map(stores.map((s) => [canonical(s.repoRoot!), s.repoRoot!]));
    // The app's shell whose agent last saved it or took its comments (D46): its row shows that agent's state.
    const touched = paneTouches(workspace.home.root);
    const out = exhibits.map((a) => {
      const pane = touched[a.id] ? { pane: touched[a.id].pane } : {};
      if (a.repo) return { ...a, ...pane };
      const made = (noted[a.id] ?? []).map(canonical).find((r) => known.has(r));
      return made ? { ...a, madeIn: known.get(made), ...pane } : { ...a, ...pane };
    });
    const repos = await Promise.all(
      stores.map(async (s) => ({
        path: s.repoRoot!,
        name: projectSettings(s.repoRoot!).name ?? basename(s.repoRoot!),
        display: tildify(s.repoRoot!),
        branch: (await gitIn(s.repoRoot!, ['symbolic-ref', '--short', '-q', 'HEAD']).catch(() => '')).trim() || null,
        legacy: s.layout !== 'repo',
        // Settings › Projects: its colour and icon (unset ones the viewer picks), and whether the switcher shows it.
        ...projectLook(s.repoRoot!),
      })),
    );
    // GitHub Dashboards opened in the projects listed here (github.ts), listed as exhibits of their project.
    const listed = new Set(stores.map((s) => s.repoRoot!));
    // Forwarded, also in repos without exhibits: the app shows those as repo@host from their shells.
    const dashboards = readDashboards(workspace.home.root)
      .filter((d) => listed.has(d.repo) || (opts.forwarded && existsSync(d.repo) && !projectSettings(d.repo).removed))
      .map(dashboardSummary);
    return { repos, exhibits: [...out, ...dashboards] };
  }

  /** A GitHub Dashboard's repo and its owner/name on GitHub, from its id (github.ts). */
  async function dashboardRepo(id: string | null): Promise<{ repo: string; slug: string }> {
    const d = id && isDashboardId(id) ? readDashboards(workspace.home.root).find((x) => dashboardId(x.repo) === id) : undefined;
    if (!d) throw new GhError('This GitHub Dashboard is gone', 404);
    const slug = await githubRepoOf(d.repo);
    if (!slug) throw new GhError('This project has no GitHub remote', 404);
    return { repo: d.repo, slug };
  }
  const ghFail = (res: ServerResponse, e: unknown) => json(res, e instanceof GhError ? e.status : 500, { error: errorText(e) });
  const isLibraryRepo = (repo: unknown): repo is string => typeof repo === 'string' && workspace.repoStores().some((s) => s.repoRoot === repo && !projectSettings(repo).removed);

  /**
   * A repo that can have a GitHub Dashboard: one in the library or, forwarded, any git repo's top
   * level here (the app knows it as repo@host from a shell, with or without exhibits, as D93).
   */
  const isDashboardRepo = async (repo: unknown): Promise<boolean> =>
    isLibraryRepo(repo) ||
    (!!opts.forwarded && typeof repo === 'string' && repo.startsWith('/') && !projectSettings(repo).removed && (await findRepoRoot(repo).catch(() => undefined)) === canonical(repo));

  /** Finds repos with exhibits under the scan roots (and ones agents worked in) and adds them. */
  /** Also drops repos that are gone (deleted, or their folder was removed from the library). */
  /**
   * Forwarded (D77): the repos the other computer's shells here are in, from its pane report.
   * Their exhibits show at once (an agent in that shell just made one), not at the next rescan.
   */
  let shellRepos: string[] = [];
  const shellReposWithExhibits = () => shellRepos.filter((r) => repoHasExhibits(r));
  async function addShellRepos() {
    const added = await workspace.addRepos([...shellReposWithExhibits(), ...(await notedRepos()).filter((r) => repoHasExhibits(r))].filter((r) => !projectSettings(r).removed));
    for (const s of added) watchStore(s);
    if (added.length) schedule();
  }
  async function refreshRepos(): Promise<{ added: number; removed: number }> {
    const found = [...(await libraryRepos(workspace.home.root)).map((r) => r.path), ...shellReposWithExhibits().filter((r) => !projectSettings(r).removed)];
    const removed = workspace.dropRepos(found);
    for (const s of removed) unwatchStore(s);
    const added = await workspace.addRepos(found);
    for (const s of added) watchStore(s);
    if (added.length || removed.length) schedule();
    return { added: added.length, removed: removed.length };
  }

  // ---- app origin ---------------------------------------------------------
  let localContentOrigin = '';
  const thumbs = new Thumbs(workspace.home.root, (id, version) => workspace.storeFor(id).read(id, version), () => localContentOrigin);
  let appOrigins: string[] = [];
  /** The content origin a page loaded by this request should frame exhibits from. */
  const contentOriginFor = (req: IncomingMessage): string => {
    if (!opts.forwarded) return localContentOrigin;
    const t = forwardedTarget(req.headers.host);
    return t ? `http://localhost:${t.port}` : localContentOrigin;
  };
  /** Whether a browser's Origin may write: the app's own origin (in forwarded mode, the one the request was sent to). */
  const appOriginOk = (req: IncomingMessage, origin: string): boolean => {
    if (!opts.forwarded) return appOrigins.includes(origin);
    const t = forwardedTarget(req.headers.host);
    return !!t && !t.content && origin === `http://127.0.0.1:${t.port}`;
  };
  /**
   * The tailnet's owner on another device (their phone over Sharing), never another Sharing login.
   * The GitHub Dashboard acts through this computer's gh, as its owner, so it opens for them alone,
   * like their shells do.
   */
  const ownerAway = (access: ReturnType<typeof gate>): boolean => {
    const owner = tailnet()?.owner;
    return access.ok && access.remote && !!owner && access.login?.toLowerCase() === owner;
  };
  const GH_AWAY = 'Only this computer’s owner can open its GitHub Dashboard from another device';
  /** Who may open shells (term-bridge.ts): this computer's own browser, or the tailnet's owner. */
  const shellAccess = (req: IncomingMessage, upgrade: boolean): ShellAccess => {
    if (opts.forwarded) return { ok: false, reason: 'Shells aren’t offered through a forwarded viewer.' };
    const access = gate(req);
    if (!access.ok) return { ok: false, reason: access.reason };
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (access.remote) {
      const t = tailnet();
      if (!t?.owner || access.login?.toLowerCase() !== t.owner) return { ok: false, reason: 'Only this computer’s owner can open its shells from another device.' };
      if ((upgrade || origin) && origin !== t.origin) return { ok: false, reason: 'Not from this viewer’s page.' };
      return { ok: true };
    }
    if ((upgrade || origin) && !(origin && appOrigins.includes(origin))) return { ok: false, reason: 'Not from this viewer’s page.' };
    return { ok: true };
  };
  const terms = new TermBridge({ bin: () => sessionBin(), access: shellAccess });
  const app = createServer(async (req, res) => {
    try {
      const access = gate(req);
      if (!access.ok) return send(res, 403, access.reason);
      // Pages opened over the tailnet frame exhibits from the tailnet content origin.
      const contentOrigin = access.remote ? tailnet()!.contentOrigin : contentOriginFor(req);
      const url = new URL(req.url ?? '/', 'http://x');
      const p = url.pathname;
      if (req.method === 'POST') return await handlePost(req, res, p);
      if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
      // A browser gets the desktop app's own window, the workbench page (exhibits only, for now),
      // so the two stay alike. Its frames, and ?view=classic, get the single-page viewer.
      if (p === '/' && !url.searchParams.has('app') && url.searchParams.get('view') !== 'classic') {
        const page = workbenchFile('terminal.html');
        if (page) {
          return send(res, 200, page, {
            'content-type': MIME.html,
            'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; frame-src 'self'; connect-src 'self'; frame-ancestors 'none'",
          });
        }
      }
      if (p === TERM_PATH + '/status') return json(res, 200, terms.status(req));
      if (p.startsWith('/terminal/')) {
        const name = p.slice('/terminal/'.length);
        const type = WORKBENCH_ASSETS[name] ?? (/^fonts\/Hack-[A-Za-z]+\.ttf$/.test(name) ? 'font/ttf' : null);
        const file = type ? workbenchFile('terminal/' + name) : null;
        if (!file || !type) return send(res, 404, 'Not found');
        return send(res, 200, file, { 'content-type': type, 'cache-control': 'no-cache' });
      }
      if (p === '/') {
        // Live boards frame the repo's running app through a proxy on a port of its own (see live.ts).
        const csp = `default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src ${contentOrigin}${access.remote ? '' : ' http://localhost:* http://127.0.0.1:*'}; img-src 'self' data: blob: ${contentOrigin}${access.remote && !ownerAway(access) ? '' : ' https://*.githubusercontent.com https://github.com'}`;
        // Every pane, the sidebar, the switcher and Settings load this same page, about a megabyte.
        // The browser keeps it and asks only whether it changed: the tag names this build's page
        // and the policy it came with, so a rebuilt viewer or another content origin sends it anew.
        const tag = `"${APP_TAG}-${createHash('sha256').update(csp).digest('hex').slice(0, 12)}"`;
        const headers = { 'content-type': MIME.html, 'content-security-policy': csp, 'cache-control': 'no-cache', etag: tag };
        if (req.headers['if-none-match'] === tag) {
          res.writeHead(304, headers);
          return res.end();
        }
        return send(res, 200, APP_BYTES, headers);
      }
      if (p === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(`event: hello\ndata: ${JSON.stringify({ boot: BOOT_ID })}\n\n`);
        res.write(`event: presence\ndata: ${JSON.stringify({ agents: agents() })}\n\n`);
        if (workbenchPanes.length) res.write(`event: workbench\ndata: ${panesSaid}\n\n`);
        clients.add(res);
        if (url.searchParams.get('workbench') === '1') {
          workbenches.push(res);
          // A workbench can run comment shells: comments go to the comment agent (comment-agent.ts).
          // Forwarded, the workbench is the app on another computer, through its viewer, which
          // relays the launches to it as shells on this machine (D99).
          if (commentShells) setCommentHost(workspace.home.root, true, opts.forwarded);
          remotes?.present(true);
        }
        req.on('close', () => {
          clients.delete(res);
          const i = workbenches.indexOf(res);
          if (i >= 0) workbenches.splice(i, 1);
          if (!workbenches.length) {
            // The other computer's report stays (its shells here outlive its link, D77).
            if (!opts.forwarded) {
              savePanes((workbenchPanes = []));
              tellPanes();
            }
            setCommentHost(workspace.home.root, false, opts.forwarded);
            remotes?.present(false);
          }
        });
        return;
      }
      // Release notes (src/releases.ts): which releases have them, and the What's new window the
      // desktop app shows over the workbench after an update (?v=X.Y.Z, newest by default).
      if (p === '/api/releases') {
        return json(res, 200, { releases: listReleases().map((v) => ({ version: v, date: readRelease(v)!.date, opens: opensWindow(readRelease(v)!) })) });
      }
      // A release's pictures (screenshots of the app), for the window below.
      const pic = p.match(/^\/whats-new\/files\/(\d+\.\d+\.\d+\/[a-z0-9.-]+\.(png|jpg|jpeg|webp|gif|mp4))$/);
      if (pic && !pic[1].includes('..')) {
        const file = join(RELEASES_DIR, pic[1]);
        if (!existsSync(file)) return send(res, 404, 'Not found');
        return send(res, 200, readFileSync(file), { 'content-type': MIME[pic[2]] ?? (pic[2] === 'mp4' ? 'video/mp4' : 'application/octet-stream'), 'cache-control': 'max-age=3600' });
      }
      if (p === '/whats-new') {
        const want = url.searchParams.get('v') ?? '';
        // After an update (?auto=1) only that release's own notes, and only if it has major
        // changes; otherwise a page that asks the app to close the frame at once. Help > What's
        // new shows the newest notes up to the version asked for.
        const auto = url.searchParams.get('auto') === '1';
        const r = auto ? readRelease(want) : (readRelease(want) ?? readRelease(listReleases().find((v) => !want || compareVersions(v, want) <= 0) ?? listReleases()[0] ?? ''));
        if (!r || (auto && !opensWindow(r))) {
          return send(res, 200, `<!doctype html><meta charset="utf-8"><script>parent.postMessage({arteffectEmbed:1,type:'closewhatsnew',nothing:true},'*')</script>`, { 'content-type': MIME.html, 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'" });
        }
        return send(res, 200, renderWindow(r, { onlyMajor: url.searchParams.get('onlyMajor') === '1', pictureUrl: (rel) => `/whats-new/files/${rel}` }), {
          'content-type': MIME.html,
          'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; media-src 'self' data:",
        });
      }
      // The startup health check: only problems, each with a one-line fix. Empty when all is well.
      // Every pane asks as it opens (and again every ten minutes), and one check reads each
      // agent's config and runs their CLIs: a recent answer is shared unless ?fresh=1 asks anew
      // (Settings, Check again, after a fix or a connect).
      if (p === '/api/health') return json(res, 200, { issues: await healthIssues(url.searchParams.get('fresh') === '1') });
      if (p === '/api/presence') return json(res, 200, { agents: agents() });
      // This build, for the desktop app to install it on an SSH host (D83-D86). Not over the tailnet.
      if (p === '/api/self') return access.remote ? json(res, 403, { error: 'Forbidden' }) : json(res, 200, await selfWithNpm());
      if (p === '/api/new') return json(res, 200, await newExhibitState());
      // The New tab page's Live board kind: the repo's dev server, its routes and the live boards it has.
      if (p === '/api/live/setup') {
        if (access.remote) return json(res, 403, { error: 'Live boards show an app on the machine running arteffect, so they open only there' });
        try {
          const { store, root } = await liveStore(url.searchParams.get('folder'));
          const [boards, routes] = await Promise.all([liveBoards(store), routesOf(root)]);
          const app = projectSettings(root).dev ? await projectApp(root) : boards[0] ? { ...boards[0].app, from: 'board' } : await detectApp(root);
          return json(res, 200, {
            app: app ? { url: app.url, start: app.start ?? null, from: app.from } : null,
            routes: routes.map((r) => ({ path: r, title: routeName(r) })),
            boards: boards.map((b) => ({ id: b.id, name: b.name, path: b.path, steps: b.steps })),
          });
        } catch (e) {
          return json(res, (e as { status?: number }).status ?? 500, { error: (e as Error).message });
        }
      }
      // New exhibit in a repo@host (D89): what that host's viewer offers (its agents and folders).
      if (p === '/api/remote/new') {
        const alias = url.searchParams.get('alias') ?? '';
        if (!remotes || access.remote) return json(res, 403, { error: 'Forbidden' });
        const r = await remotes.ask(alias, '/api/new');
        return json(res, r.status, r.json);
      }
      if (p === '/api/workbench/agents') {
        // On a host the workbench watches: the ones its viewer can start there.
        const alias = url.searchParams.get('alias');
        if (!alias) return json(res, 200, { agents: startableAgents() });
        if (!remotes || access.remote) return json(res, 403, { error: 'Forbidden' });
        const r = await remotes.ask(alias, '/api/workbench/agents');
        return json(res, r.status, r.json);
      }
      // The GitHub Dashboard (github.ts): through this computer's gh, so over the tailnet only for its owner.
      if (p.startsWith('/api/github/')) {
        if (access.remote && !ownerAway(access)) return json(res, 403, { error: GH_AWAY });
        try {
          if (p === '/api/github/status') {
            // Without a repo, only whether gh is installed (Settings > GitHub), looked up afresh.
            const repo = url.searchParams.get('repo');
            // A repo@host's: that host's viewer says, from its own gh and checkout.
            const alias = url.searchParams.get('alias');
            if (alias) {
              if (!remotes || access.remote) return json(res, 403, { error: 'Forbidden' });
              const r = await remotes.ask(alias, `/api/github/status?repo=${encodeURIComponent(repo ?? '')}`);
              return json(res, r.status, r.json);
            }
            const installed = !!ghPath(!repo);
            return json(res, 200, { installed, ...(repo && (await isDashboardRepo(repo)) ? await dashboardFor(repo) : { available: false, slug: null, id: null }) });
          }
          const { slug, repo } = await dashboardRepo(url.searchParams.get('id'));
          const kind = url.searchParams.get('kind') === 'issue' ? 'issue' : 'pr';
          if (p === '/api/github/newpr') return json(res, 200, { ...(await newPrState(repo, url.searchParams.get('base'))), writer: writerAvailable() });
          if (p === '/api/github/local') return json(res, 200, await localState(repo));
          if (p === '/api/github/list') return json(res, 200, { repo, ...(await listItems(slug, kind, url.searchParams.get('state') ?? 'open')) });
          if (p === '/api/github/labels') return json(res, 200, await listLabels(slug));
          const n = Number(url.searchParams.get('n'));
          if (p === '/api/github/item' && Number.isInteger(n) && n > 0) return json(res, 200, await viewItem(slug, kind, n));
          return json(res, 404, { error: 'Not found' });
        } catch (e) {
          return ghFail(res, e);
        }
      }
      if (p === '/api/watch') return json(res, 200, { enabled: !!readConfig().watch?.enabled, wakes: await watchStatus(workspace.home.root) });
      const ag = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/agents$/);
      if (ag) {
        const out = await exhibitAgents(ag[1]);
        // A short name for the folder (its last part); the whole path, from ~, on hover.
        const show = <T extends { folder?: string }>(a: T) => ({ ...a, folder: a.folder ? tildify(a.folder) : undefined, folderName: a.folder ? basename(a.folder) : undefined });
        return json(res, 200, { ...out, agents: out.agents.map(show), last: out.last ? show(out.last) : undefined });
      }
      if (p === '/api/settings') return json(res, 200, await readSettings(workspace.home.root));
      // The sidebar's dragged order and pins (sidebar.ts).
      if (p === '/api/sidebar') return json(res, 200, await readSidebar(workspace.home.root));
      if (p === '/api/agent-settings') return json(res, 200, agentSettings());
      if (p === '/api/profiles') return json(res, 200, profileSettings());
      if (p === '/api/projects') return json(res, 200, await projectsState());
      // Live dashboards: how one is (and, asked every few seconds by an open viewer, keep it live).
      const dash = p.match(/^\/api\/dashboards\/([a-z0-9-]+)$/);
      // Also from a phone over Sharing: the tools were allowed on this computer, and only read.
      if (dash) {
        const st = await dashboards.touch(dash[1]);
        return json(res, 200, st ? { ...st, ...(access.remote ? { away: true } : {}) } : { live: false });
      }
      // Settings › Connections.
      // Seen and managed from a phone too; adding servers and signing in stay on this computer.
      if (p === '/api/connections') {
        const away = access.remote ? { away: true } : {};
        const name = url.searchParams.get('server');
        if (name) return json(res, 200, { ...(await connectionDetail(pool, name, liveDashboards)), ...away });
        return json(res, 200, { ...connectionsState(pool), ...(access.remote ? { found: 0, away: true } : {}) });
      }
      if (p === '/api/connections/found') {
        if (access.remote) return json(res, 403, { error: 'Connections are set up on the computer running arteffect' });
        return json(res, 200, foundState());
      }
      // A server's sign-in page sends the browser back here.
      if (p === '/api/connections/callback') {
        if (access.remote) return send(res, 403, 'Forbidden');
        const code = url.searchParams.get('code');
        const st = url.searchParams.get('state');
        const err = url.searchParams.get('error_description') ?? url.searchParams.get('error');
        if (err || !code || !st) return send(res, 400, signInDone(undefined, err ?? 'The sign-in page sent no code back.'), { 'content-type': MIME.html });
        try {
          const server = await pool.finish(st, code);
          return send(res, 200, signInDone(server), { 'content-type': MIME.html });
        } catch (e) {
          return send(res, 400, signInDone(undefined, e instanceof Error ? e.message : String(e)), { 'content-type': MIME.html });
        }
      }
      const am = p.match(/^\/api\/agent-models\/([a-z-]+)$/);
      if (am) return json(res, 200, DEFAULTS_AGENTS.includes(am[1]) ? { models: await agentModels(am[1]), version: am[1] === 'opencode' ? (openCodeMajor() ?? null) : null } : { models: [], version: null });
      // The folder picker opens on this computer, so not for a page opened over the tailnet.
      if (p === '/api/setup') {
        // Returning viewers only need the flag. Scanning suggested code roots is for setup.
        if (url.searchParams.has('initial') && readConfig().onboarded) return json(res, 200, { onboarded: true });
        return json(res, 200, { ...setupState(), canPick: canPickFolder() && !access.remote });
      }
      if (p === '/api/app-config') return json(res, 200, appConfig());
      if (p === '/api/tailscale') return json(res, 200, { ...(share ? share.status() : { state: 'off', installed: false, wanted: false, unavailable: true }), remote: access.remote });
      const logo = p.match(/^\/__arteffect\/logos\/([a-z-]+)\.svg$/);
      if (logo && AGENT_LOGOS[logo[1]]) return send(res, 200, AGENT_LOGOS[logo[1]], { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=86400' });
      if (p === '/api/exhibits') return json(res, 200, { contentOrigin, me: userName(), repo: workspace.repo ? workspace.repoPath : null, ...(await library()), remote: access.remote ? [] : (remotes?.libraries() ?? []) });
      const src = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/source$/);
      if (src) {
        const snap = await workspace.storeFor(src[1]).read(src[1]);
        const content = textOf(snap.files[snap.manifest.entry]);
        // A data exhibit that reads as a table is edited cell by cell; anything else as text.
        const table = snap.manifest.type === 'data' ? tableRows(snap.manifest.entry, content) : null;
        return json(res, 200, { path: snap.manifest.entry, version: snap.version, content, ...(table ? { table } : {}) });
      }
      // A card's preview of one version (New tab page). 404 when it can't be drawn: the card keeps its drawn placeholder.
      const th = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/thumb$/);
      if (th) {
        const v = url.searchParams.get('v') ?? '';
        const t = await thumbs.get(th[1], v);
        if (!t) return send(res, 404, 'Not found', { 'cache-control': 'no-store' });
        return send(res, 200, t.body, { 'content-type': t.type, 'cache-control': v === 'latest' ? 'no-cache' : 'private, max-age=604800, immutable', 'x-content-type-options': 'nosniff' });
      }
      const shot = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/shots\/([A-Za-z0-9_-]+\.png)$/);
      if (shot) {
        const png = await readShot(workspace.home.root, shot[1], shot[2]);
        if (!png) return send(res, 404, 'Not found');
        return send(res, 200, png, { 'content-type': 'image/png', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' });
      }
      const lv = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/live$/);
      if (lv) {
        if (access.remote) return json(res, 403, { error: 'Live boards show an app on the machine running arteffect, so they open only there' });
        const app = await liveAppOf(lv[1]);
        if (!app) return json(res, 404, { error: 'This exhibit has no live app' });
        const hostname = (req.headers.host ?? 'localhost').replace(/:\d+$/, '');
        return json(res, 200, { ...(await liveApps.state(app.url, hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost')), start: app.start ?? null, repo: workspace.storeFor(lv[1]).repoRoot ?? null });
      }
      const one = p.match(/^\/api\/exhibits\/([a-z0-9-]+)$/);
      if (one) {
        const id = one[1];
        const store = workspace.storeFor(id);
        const latest = await store.read(id);
        const version = url.searchParams.get('version');
        const snap = version ? await store.read(id, version) : latest;
        const history = await store.history(id, 200);
        const canvas = snap.manifest.type === 'canvas' ? parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files) : undefined;
        return json(res, 200, {
          manifest: snap.manifest,
          kind: kindOf(snap.manifest.type),
          capabilities: capabilitiesOf(snap.manifest),
          version: latest.version,
          shownVersion: snap.version,
          store: snap.store,
          repo: store.repoRoot ?? null,
          files: Object.keys(snap.files),
          history,
          canvas,
          // Changes when anything but canvas.json changes, so moving a board doesn't reload the others.
          boardsKey: canvas ? boardsKey(snap.files, snap.manifest.entry) : undefined,
          // Live boards' before/after pictures, kept on this machine (see shots.ts).
          comments: withShots(await withProgress(workspace.home.root, asMe(await store.comments(id)), history, await commentAgentView(id, snap.store)), await shotsOf(workspace.home.root, id), (n) => `/api/exhibits/${id}/shots/${n}`),
          liveData: await liveData(store, id, snap.manifest),
          // Open plans of new artboards, plus ones stopped or closed in the last minute (for Undo and the toast).
          plans: canvas ? (await listPlans(workspace, id, { all: true })).filter((pl) => pl.status === 'open' || Date.now() - Date.parse(pl.updatedAt) < 60_000) : [],
        });
      }
      const diff = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/diff$/);
      if (diff) {
        const from = url.searchParams.get('from');
        const to = url.searchParams.get('to') ?? undefined;
        if (!from) return json(res, 400, { error: 'from is required' });
        return json(res, 200, { diff: await workspace.storeFor(diff[1]).diff(diff[1], from, to) });
      }
      return send(res, 404, 'Not found');
    } catch (err) {
      return json(res, err instanceof NotFoundError ? 404 : 500, { error: errorText(err) });
    }
  });


  /**
   * Writes from the viewer. The server only listens on localhost, but any web
   * page can send requests there, so writes need a JSON body, a custom header
   * (which forces a CORS preflight that this server never approves) and, when
   * the browser sends one, an Origin matching the app.
   */
  async function handlePost(req: IncomingMessage, res: ServerResponse, p: string) {
    const origin = req.headers.origin;
    if (req.headers['x-arteffect'] !== '1' || !String(req.headers['content-type'] ?? '').startsWith('application/json') || (origin && !appOriginOk(req, origin) && origin !== tailnet()?.origin)) {
      return json(res, 403, { error: 'Forbidden' });
    }
    let body: any;
    try {
      // A new comment may carry a PNG snapshot of the area it points at.
      // A new picture on a Board carries the picture itself.
      body = JSON.parse(await readBody(req, /^\/api\/exhibits\/[a-z0-9-]+\/comments$/.test(p) ? 8_000_000 : /^\/api\/exhibits\/[a-z0-9-]+\/images$/.test(p) ? Math.ceil(MAX_IMAGE_BYTES * 1.4) + 100_000 : p === '/api/new' || p === '/api/remote/new' ? Math.ceil(MAX_ATTACHMENT_BYTES * 1.4) + 100_000 : 1_000_000));
    } catch {
      return json(res, 400, { error: 'Invalid JSON' });
    }
    // Pack this build for an SSH host (D83-D86): only from this machine, never a forwarded viewer.
    if (p === '/api/self/pack') {
      const g = gate(req);
      if (!g.ok || g.remote || opts.forwarded) return json(res, 403, { error: 'Forbidden' });
      try {
        return json(res, 200, await packSelf());
      } catch (e) {
        return json(res, 500, { error: errorText(e) });
      }
    }
    // The workbench sidebar's shells and their processes (D41). Only from this machine.
    if (p === '/api/workbench/panes') {
      const g = gate(req);
      if (!g.ok || g.remote) return json(res, 403, { error: 'Forbidden' });
      // Shells on SSH hosts (M5) come with that host's process ids: they go to that host's
      // viewer for its routing (D77), and count here without them.
      const { local, byHost } = splitPanes(body);
      const panes = readPanes(Array.isArray(body?.panes) ? { panes: local } : body);
      if (!panes) return json(res, 400, { error: 'panes is required' });
      workbenchPanes = panes;
      // The repos the shells are in: New exhibit offers them before they have exhibits. Here,
      // only this machine's shells (an SSH host's repo is over there).
      if (Array.isArray(body.panes)) {
        const list = (body.panes as { repo?: unknown; host?: unknown }[]).filter((x) => opts.forwarded || !x?.host);
        shellRepos = [...new Set(list.map((x) => x?.repo).filter((r): r is string => typeof r === 'string' && r.startsWith('/')))];
        void addShellRepos().catch(() => null);
      }
      // For comment routing in agents' own processes (D43). A forwarded viewer keeps the
      // other computer's report in a file of its own (D77).
      savePanes(panes, undefined, opts.forwarded ? remoteReportFile() : undefined);
      if (remotes) {
        if ('remotes' in body) remotes.set(readRemoteRefs(body.remotes));
        remotes.setPanes(new Map([...byHost].map(([h, list]) => [h, readPanes({ panes: list }) ?? []])));
      }
      tellPanes();
      return json(res, 200, { ok: true });
    }
    // The workbench's + menu: a new session of an agent in a folder (the home folder for none),
    // with the profile a folder rule picks. The workbench opens the returned command in a shell.
    if (p === '/api/workbench/agent') {
      const g = gate(req);
      if (!g.ok || g.remote) return json(res, 403, { error: 'Forbidden' });
      // On a host: its viewer answers with the command, which the app runs in a new shell there.
      if (typeof body.alias === 'string') {
        if (!remotes) return json(res, 403, { error: 'Forbidden' });
        const r = await remotes.ask(body.alias, '/api/workbench/agent', { agent: body.agent, folder: body.folder });
        return json(res, r.status, { ...r.json, host: body.alias });
      }
      const pick = startableAgents().find((a) => a.agent === body.agent);
      if (!pick) return json(res, 409, { error: 'That agent can’t be started from here' });
      const folder = typeof body.folder === 'string' && body.folder ? body.folder : homedir();
      const out = await reconnect({ agent: pick.agent, folder, profile: expectedProfile(pick.agent, folder) }, '', { fresh: true, inApp: true, appOnly: !!opts.forwarded });
      return json(res, out.ok ? 200 : 400, out);
    }
    // Load timings for a Board, kept on this machine only (`arteffect perf dump`).
    if (p === '/api/perf') {
      const record = cleanRecord(body);
      if (!record) return json(res, 400, { error: 'Invalid timing record' });
      const started = typeof body.startedAt === 'number' ? body.startedAt : Date.now() - (record.allMs ?? 0);
      record.server = perf.since(record.exhibit, started - 1000);
      appendPerf(workspace.home.root, record);
      return json(res, 200, { ok: true });
    }
    const person = { kind: 'person' as const, name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 100) : userName() };

    // New exhibit in a repo@host (D89): the host's viewer starts the request and answers with the
    // command, which the workbench runs in a new shell on that host.
    if (p === '/api/remote/new') {
      const g = gate(req);
      if (!remotes || !g.ok || g.remote) return json(res, 403, { error: 'Forbidden' });
      const alias = typeof body.alias === 'string' ? body.alias : '';
      const r = await remotes.ask(alias, '/api/new', { prompt: body.prompt, kind: body.kind, folder: body.folder, agent: body.agent, images: body.images, inApp: true });
      return json(res, r.status, { ...r.json, host: alias });
    }
    // "What do you want to create?": start the picked agent in the picked folder with the prompt.
    if (p === '/api/new') {
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 4000) : '';
      if (!prompt) return json(res, 400, { error: 'Say what you want made' });
      const st = await newExhibitState();
      let place = st.folders.find((f) => f.path === (typeof body.folder === 'string' ? body.folder : ''));
      // A repo the app knows only from a shell (forwarded, D93: shown as repo@host): take any
      // folder that is a git repo's top level on this machine, and keep it in the library.
      if (!place && typeof body.folder === 'string' && body.folder.startsWith('/') && (await findRepoRoot(body.folder).catch(() => undefined)) === canonical(body.folder)) {
        place = { path: body.folder, name: basename(body.folder), display: tildePath(body.folder) };
        if (!shellRepos.includes(body.folder)) shellRepos = [...shellRepos, body.folder];
      }
      if (!place) return json(res, 400, { error: 'That folder isn’t in your library' });
      const pick = st.agents.find((a) => a.agent === body.agent);
      if (!pick) return json(res, 409, { error: 'That agent can’t be started from here. Connect it in Settings › Agents' });
      const kind = typeof body.kind === 'string' && (st.kinds as string[]).includes(body.kind) ? (body.kind as NewKind) : undefined;
      const shots = attachedImages(body.images);
      if (typeof shots === 'string') return json(res, 400, { error: shots });
      const folder = place.path || homedir();
      const key = newRequestKey();
      const images = saveAttachments(workspace.home.root, key, shots);
      const r = { key, prompt, ...(kind ? { kind } : {}), ...(images.length ? { images } : {}), folder, store: place.path ? ('repo' as const) : ('home' as const), agent: pick.agent, startedAt: new Date().toISOString() };
      // A forwarded viewer serves the app on another computer: it never opens a terminal window
      // over here, the app runs the command in a shell of its own (D89).
      const out = await reconnect({ agent: pick.agent, folder, profile: expectedProfile(pick.agent, folder) }, requestPrompt(r, cliCommand()), { fresh: true, inApp: body.inApp === true || !!opts.forwarded, appOnly: !!opts.forwarded });
      if (!out.ok) return json(res, out.command ? 200 : 400, { ...out, request: null });
      saveRequest(workspace.home.root, r);
      requestsChanged();
      schedule();
      return json(res, 200, { ...out, ok: true, key: r.key, requests: (await newExhibitState()).requests });
    }
    // + › Page or Board: a blank one to work in now, no agent. A page is called Untitled until it
    // gets a title (the /source save below names it after its first heading).
    if (p === '/api/blank') {
      const g = gate(req);
      if (!g.ok || g.remote) return json(res, 403, { error: 'Forbidden' });
      // In a repo@host: made there by its viewer, and opened here as that host's exhibit.
      if (typeof body.alias === 'string') {
        if (!remotes) return json(res, 403, { error: 'Forbidden' });
        const r = await remotes.ask(body.alias, '/api/blank', { kind: body.kind, folder: body.folder, name: body.name });
        // An older arteffect there refuses these in a forwarded viewer.
        if (r.status === 403) return json(res, 409, { error: `Needs a newer arteffect on ${body.alias}` });
        if (r.status !== 200 || typeof r.json.id !== 'string') return json(res, r.status === 200 ? 502 : r.status, r.json);
        await remotes.refresh(body.alias);
        return json(res, 200, { id: remoteId(r.json.id, body.alias) });
      }
      if (body.kind !== 'page' && body.kind !== 'board') return json(res, 400, { error: 'Only pages and boards can start blank' });
      const folder = typeof body.folder === 'string' ? body.folder : '';
      let store = workspace.home;
      let root: string | null = null;
      if (folder) {
        try { ({ store, root } = await liveStore(folder)); }
        catch (e) { return json(res, (e as { status?: number }).status ?? 400, { error: (e as Error).message }); }
      }
      const board = body.kind === 'board';
      const snap = await store.create({
        name: board ? 'Untitled board' : UNTITLED,
        ...(board
          ? { type: 'canvas' as const, entry: 'canvas.json', files: { 'canvas.json': JSON.stringify({ pages: [{ id: 'page-1', name: 'Page 1', artboards: [] }] }, null, 2) + '\n' } }
          : { type: 'markdown' as const, entry: 'index.md', files: { 'index.md': '#\n' } }),
        summary: board ? 'New board' : 'New page',
        provenance: { agent: `person:${person.name}`, task: `Blank ${board ? 'board' : 'page'} from the arteffect viewer` },
      });
      if (root) await noteRepo(snap.manifest.id, root).catch(() => undefined);
      pending.add(snap.manifest.id);
      schedule();
      return json(res, 200, { id: snap.manifest.id });
    }
    // The New tab page's Live board kind: a board of a route opens now; a page said in words
    // opens at "/" and the picked agent finds the page and saves the path (and clicks) once.
    if (p === '/api/live/new') {
      const g = gate(req);
      if (!g.ok || g.remote || opts.forwarded) return json(res, 403, { error: 'Live boards show an app on this machine, so they’re made only here' });
      const at = typeof body.at === 'string' ? body.at.trim().slice(0, 1000) : '';
      if (!at) return json(res, 400, { error: 'Say which page: a route like /settings, or the page in words' });
      const sizes = Array.isArray(body.sizes) ? (body.sizes.filter(isLiveSize) as LiveSize[]) : undefined;
      let made;
      try {
        const { store, root } = await liveStore(body.folder);
        made = { root, ...(await newLiveBoard(store, root, { at, sizes, provenance: { agent: `person:${userName()}`, task: 'Live board from the arteffect viewer' } })) };
      } catch (e) {
        return json(res, (e as { status?: number }).status ?? 400, { error: (e as Error).message });
      }
      await noteRepo(made.id, made.root).catch(() => undefined);
      // Start the dev server now, if it isn't answering and we know how.
      const st = await liveApps.state(made.app.url, 'localhost').catch(() => null);
      if (st?.status !== 'live' && made.app.start) liveApps.start(made.app.url, made.app.start, made.root);
      pending.add(made.id);
      schedule();
      if (!made.find) return json(res, 200, { id: made.id, reused: made.reused });
      const agents = (await newExhibitState()).agents;
      const pick = agents.find((a) => a.agent === body.agent) ?? (typeof body.agent === 'string' ? undefined : agents[0]);
      if (!pick) return json(res, 200, { id: made.id, reused: false, finding: false, error: 'No agent to find the page: the board opens at / for now' });
      const out = await reconnect({ agent: pick.agent, folder: made.root, profile: expectedProfile(pick.agent, made.root) }, findPrompt(made.id, at, cliCommand()), { fresh: true, exhibit: made.id, inApp: body.inApp === true });
      return json(res, 200, { ...out, id: made.id, reused: false, finding: !!out.ok });
    }
    const nr = p.match(/^\/api\/new\/(r_[0-9a-f]{12})\/(seen|dismiss)$/);
    if (nr) {
      if (isRequestKey(nr[1]) && readRequest(workspace.home.root, nr[1])) removeRequest(workspace.home.root, nr[1]);
      requestsChanged();
      return json(res, 200, { requests: (await newExhibitState()).requests });
    }
    if (p === '/api/settings') return json(res, 200, await updateSettings(workspace.home.root, body));
    if (p === '/api/sidebar') return json(res, 200, await writeSidebar(workspace.home.root, body));
    // Settings › Projects › Add project: a repo by hand, with its name and look, in the library even with no exhibits yet.
    if (p === '/api/projects/add') {
      const g = gate(req);
      if (!g.ok || g.remote) return json(res, 403, { error: 'Add projects on the computer running arteffect' });
      const given = typeof body.path === 'string' ? body.path.trim() : '';
      if (!given) return json(res, 400, { error: 'Pick the project’s folder' });
      const top = await findRepoRoot(expandHome(given)).catch(() => null);
      if (!top) return json(res, 400, { error: `${given} isn’t in a git repo` });
      const { path: _p, ...look } = body;
      try {
        updateProject(top, { ...look, added: true, removed: null });
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
      await refreshRepos();
      schedule();
      return json(res, 200, { ...(await projectsState()), path: canonical(top) });
    }
    // The switcher's New project: a new folder under a parent, `git init` in it, then added like
    // Add project. An existing empty folder is used; one that already holds a repo is just added.
    if (p === '/api/projects/create') {
      const g = gate(req);
      if (!g.ok || g.remote) return json(res, 403, { error: 'Make projects on the computer running arteffect' });
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) return json(res, 400, { error: 'Name the project' });
      if (/[/\\:\0]/.test(name) || name === '.' || name === '..' || name.startsWith('.')) return json(res, 400, { error: 'A project’s name can’t have / or : in it, or start with a dot' });
      const parent = expandHome(typeof body.parent === 'string' && body.parent.trim() ? body.parent.trim() : '~');
      const dir = join(parent, name);
      const st = existsSync(dir) ? statSync(dir) : null;
      if (st && !st.isDirectory()) return json(res, 400, { error: `${tildify(dir)} is a file` });
      if (st && !existsSync(join(dir, '.git')) && readdirSync(dir).some((f) => f !== '.DS_Store')) {
        return json(res, 400, { error: `${tildify(dir)} already exists and isn’t empty. Use Settings › Projects › Add project for a folder that’s already there` });
      }
      try {
        await mkdir(dir, { recursive: true });
        if (!existsSync(join(dir, '.git'))) await gitIn(dir, ['init', '-q']);
      } catch (e) {
        return json(res, 400, { error: `Could not make ${tildify(dir)}: ${errorText(e)}` });
      }
      const top = (await findRepoRoot(dir).catch(() => null)) ?? dir;
      try {
        updateProject(top, { ...(body.hue != null ? { hue: body.hue } : {}), ...(body.icon ? { icon: body.icon } : {}), added: true, removed: null });
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
      await refreshRepos();
      schedule();
      return json(res, 200, { path: canonical(top), repos: (await library()).repos });
    }
    // Remove project: out of the library (its exhibits stay in the repo) until it's added again.
    if (p === '/api/projects/remove') {
      const g = gate(req);
      if (!g.ok || g.remote) return json(res, 403, { error: 'Remove projects on the computer running arteffect' });
      const path = typeof body.path === 'string' ? body.path : '';
      if (!(await library()).repos.some((r) => r.path === path)) return json(res, 404, { error: 'No such project' });
      updateProject(path, { removed: true, added: null });
      await refreshRepos();
      schedule();
      return json(res, 200, await projectsState());
    }
    // Live dashboards: allow the tools, pause, pick the interval, update now, save a snapshot.
    const dact = p.match(/^\/api\/dashboards\/([a-z0-9-]+)\/(allow|pause|every|fetch|snapshot)$/);
    if (dact) {
      const g = gate(req);
      if (!g.ok) return json(res, 403, { error: 'Forbidden' });
      const [, id, what] = dact;
      if (what === 'allow') return json(res, 200, (await dashboards.allowAll(id)) ?? { live: false });
      if (what === 'pause') { dashboards.setPaused(id, body.paused !== false); return json(res, 200, (await dashboards.touch(id)) ?? { live: false }); }
      if (what === 'every') {
        try { dashboards.setEvery(id, typeof body.every === 'string' ? body.every : null); } catch (e) { return json(res, 400, { error: e instanceof Error ? e.message : String(e) }); }
        return json(res, 200, (await dashboards.touch(id)) ?? { live: false });
      }
      if (what === 'fetch') return json(res, 200, (await dashboards.fetchNow(id)) ?? { live: false });
      const writes = dashboards.answers(id);
      if (!writes.length) return json(res, 409, { error: 'No live data yet to save' });
      const store = workspace.storeFor(id);
      const before = await store.read(id);
      const changed = writes.filter((w) => textOf(before.files[w.path]) !== w.content);
      if (!changed.length) return json(res, 200, { version: before.version, unchanged: true });
      const r = await store.patch(id, { writes: changed, provenance: { agent: `person:${person.name}`, task: 'Snapshot of live data in the arteffect viewer' }, summary: 'Snapshot of live data' });
      return json(res, 200, { version: r.version });
    }
    // Settings › Connections: add (typed or found in the agents' settings), change, remove, sign in.
    if (p.startsWith('/api/connections')) {
      const g = gate(req);
      if (!g.ok) return json(res, 403, { error: 'Forbidden' });
      // From a phone: turn servers and tools on or off, and sign out. Adding one (which can run a
      // command here), signing in (the browser opens here) and removing one stay on this computer.
      if (g.remote && p !== '/api/connections/update' && p !== '/api/connections/signout') return json(res, 403, { error: 'Do this on the computer running arteffect' });
      const name = typeof body.name === 'string' ? body.name : '';
      try {
        if (p === '/api/connections') {
          const added = addConnection(body);
          return json(res, 200, { ...connectionsState(pool), added });
        }
        if (p === '/api/connections/update') {
          if (typeof body.off === 'boolean') updateServer(name, { off: body.off });
          if (typeof body.tool === 'string' && typeof body.on === 'boolean') updateServer(name, { tools: { [body.tool]: body.on } });
          await pool.forget(name);
          return json(res, 200, await connectionDetail(pool, name, liveDashboards));
        }
        if (p === '/api/connections/remove') {
          await pool.forget(name);
          removeServer(name);
          return json(res, 200, connectionsState(pool));
        }
        if (p === '/api/connections/signin') {
          const out = await pool.signIn(name);
          // The browser on this computer opens the server's page; it comes back to /api/connections/callback.
          if (out.url) {
            const [cmd, args] = process.platform === 'darwin' ? ['open', [out.url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', out.url]] : ['xdg-open', [out.url]];
            if (body.open !== false) execFile(cmd, args as string[], { timeout: 10_000 }, () => undefined);
          }
          return json(res, 200, out);
        }
        if (p === '/api/connections/signout') {
          pool.signOut(name);
          return json(res, 200, await connectionDetail(pool, name, liveDashboards));
        }
      } catch (e) {
        return json(res, 400, { error: e instanceof Error ? e.message : String(e) });
      }
    }
    // Show in Finder (or the file manager elsewhere).
    if (p === '/api/projects/reveal') {
      const g = gate(req);
      if (!g.ok || g.remote) return json(res, 403, { error: 'Only on the computer running arteffect' });
      const path = typeof body.path === 'string' ? body.path : '';
      if (!(await library()).repos.some((r) => r.path === path)) return json(res, 404, { error: 'No such project' });
      const [cmd, args] = process.platform === 'darwin' ? ['open', [path]] : process.platform === 'win32' ? ['explorer', [path]] : ['xdg-open', [path]];
      execFile(cmd, args as string[], { timeout: 10_000 }, () => undefined);
      return json(res, 200, { ok: true });
    }
    // Settings › Projects: one project's look, switcher visibility, dev server or comments-on-branch.
    if (p === '/api/projects') {
      const g = gate(req);
      if (!g.ok || g.remote) return json(res, 403, { error: 'Change projects on the computer running arteffect' });
      const path = typeof body.path === 'string' ? body.path : '';
      const lib = await library();
      if (!lib.repos.some((r) => r.path === path)) return json(res, 404, { error: 'No such project' });
      const { path: _p, ...patch } = body;
      try {
        updateProject(path, patch);
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
      schedule();
      return json(res, 200, await projectsState());
    }
    if (p === '/api/profiles') {
      if ('mode' in body) {
        if (body.mode !== 'hold' && body.mode !== 'warn') return json(res, 400, { error: 'mode is hold or warn' });
        updateConfig({ profileMismatch: body.mode === 'warn' ? 'warn' : undefined });
      }
      if ('folder' in body) {
        const folder = typeof body.folder === 'string' ? body.folder.trim() : '';
        if (!folder || !(folder.startsWith('/') || folder.startsWith('~'))) return json(res, 400, { error: 'Pick a folder' });
        if (typeof body.agent !== 'string' || !PROFILE_ENV[body.agent]) return json(res, 400, { error: 'Unknown agent' });
        if (body.profile !== null && typeof body.profile !== 'string') return json(res, 400, { error: 'Pick a profile' });
        setProfileRule(folder, body.agent, body.profile ? tildePath(expandHome(body.profile)) : undefined);
      }
      if ('remove' in body) {
        if (typeof body.remove !== 'string') return json(res, 400, { error: 'Which folder?' });
        for (const k of Object.keys(PROFILE_ENV)) setProfileRule(body.remove, k, undefined);
      }
      return json(res, 200, profileSettings());
    }
    if (p === '/api/agent-settings') {
      if ('terminal' in body) {
        if (body.terminal !== null && (typeof body.terminal !== 'string' || !terminalId(body.terminal))) return json(res, 400, { error: 'Unknown terminal' });
        setTerminal(body.terminal ?? undefined);
      }
      if (typeof body.wakeVisible === 'boolean') setWakeVisible(body.wakeVisible);
      const c = body.comments;
      if (c && typeof c === 'object') {
        const { taker, agent } = c as Record<string, unknown>;
        try {
          setCommentSettings({ ...(taker === 'any' || taker === 'comment-agent' ? { taker } : {}), ...(typeof agent === 'string' ? { agent } : {}) });
        } catch (e) {
          return json(res, 400, { error: (e as Error).message });
        }
      }
      const d = body.defaults;
      if (d && typeof d === 'object') {
        const { agent, model, effort } = d as Record<string, unknown>;
        const field = (v: unknown) => (v === null || typeof v === 'string' ? v : undefined);
        if (typeof agent !== 'string' || !DEFAULTS_AGENTS.includes(agent)) return json(res, 400, { error: 'Unknown agent' });
        try {
          setAgentDefaults(agent, { model: field(model), effort: field(effort) });
        } catch (e) {
          return json(res, 400, { error: (e as Error).message });
        }
      }
      return json(res, 200, agentSettings());
    }
    // Start or stop a live board's app (its canvas "app.start"), only from this machine.
    const lvs = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/live\/(start|stop)$/);
    if (lvs) {
      const g = gate(req);
      if (!g.ok || g.remote || opts.forwarded) return json(res, 403, { error: 'Forbidden' });
      const app = await liveAppOf(lvs[1]);
      if (!app) return json(res, 404, { error: 'This exhibit has no live app' });
      if (lvs[2] === 'stop') return json(res, 200, { stopped: liveApps.stop(app.url) });
      const cwd = workspace.storeFor(lvs[1]).repoRoot;
      if (!app.start) return json(res, 400, { error: 'canvas.json has no app.start command; start the app yourself' });
      if (!cwd) return json(res, 400, { error: 'Only an exhibit in a git repo can start its app' });
      liveApps.start(app.url, app.start, cwd);
      return json(res, 200, { started: true });
    }
    const rc = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/reconnect$/);
    if (rc) {
      // Recomputed here, never taken from the request: the page only says which exhibit.
      const { last, waiting } = await exhibitAgents(rc[1]);
      const fresh = body.fresh === true;
      // From the desktop app's workbench, which can open the session in a pane (D38).
      const inApp = body.inApp === true;
      if (fresh && typeof body.agent === 'string' && !last) {
        // Nobody has been here: start the agent the person picked, in the exhibit's folder.
        const ex = await exhibitAgents(rc[1]);
        const pick = ex.start?.agents.find((a) => a.agent === body.agent);
        if (!pick || !ex.start?.folder) return json(res, 409, { error: 'Can’t start that agent here' });
        const folder = expandHome(ex.start.folder);
        const r = await reconnect({ agent: pick.agent, folder, profile: expectedProfile(pick.agent, folder) }, freshPrompt(rc[1], waiting), { fresh: true, exhibit: rc[1], inApp });
        return json(res, r.ok ? 200 : r.command ? 200 : 400, r);
      }
      if (!last || !(fresh ? last.canStartFresh : last.canReconnect)) return json(res, 409, { error: fresh ? 'No agent to start on this exhibit' : 'No session to reconnect on this exhibit' });
      const r = fresh
        ? await reconnect({ agent: last.agent, folder: last.folder, profile: last.freshProfile ?? last.profile }, freshPrompt(rc[1], waiting), { fresh: true, exhibit: rc[1], inApp })
        : await reconnect(last, reconnectPrompt(rc[1], waiting), { exhibit: rc[1], inApp });
      return json(res, r.ok ? 200 : r.command ? 200 : 400, r);
    }
    const own = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/owner$/);
    if (own) {
      if (body.agent !== null && !agentKey(body.agent)) return json(res, 400, { error: 'Unknown agent' });
      setOwner(own[1], body.agent ?? undefined);
      return json(res, 200, await exhibitAgents(own[1]));
    }
    const ses = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/session\/(show|stop|resume|quit)$/);
    if (ses) {
      const a = await sessionOn(ses[1], body.pid);
      if (!a) return json(res, 404, { error: 'That session isn’t running on this exhibit any more' });
      const pids = a.pids ?? [];
      if (ses[2] === 'show') return json(res, 200, { ...(await focusSession({ terminal: a.place.terminal, tty: a.place.tty })), place: a.place, folder: a.folder ? tildify(a.folder) : undefined });
      if (ses[2] === 'resume') {
        for (const pid of pids) resumeSession({ pid, ...(a.session ? { session: a.session } : {}) });
        if (a.place.pid) resumeSession({ pid: a.place.pid });
        return json(res, 200, await exhibitAgents(ses[1]));
      }
      // Stop: it takes no more comments. Its listening hook (an arteffect process) ends now.
      const waiters = new Set(liveWaiters(workspace.home.root).map((w) => w.pid));
      for (const pid of pids) {
        stopSession({ agent: a.agent, pid, ...(a.place.pid && !a.place.shared ? { agentPid: a.place.pid } : {}), ...(a.session ? { session: a.session } : {}) });
        if (waiters.has(pid)) {
          try {
            process.kill(pid, 'SIGTERM');
          } catch {
            // Already gone.
          }
        }
      }
      // Quit: end the agent itself, only when it is a known agent program.
      if (ses[2] === 'quit') {
        // Checked again against the process as it is now: only an agent CLI, never an app.
        const proc = a.place.pid ? procTable().get(a.place.pid) : undefined;
        if (!a.place.pid || !a.place.canQuit || !proc || !agentOfArgs(proc.args)) return json(res, 409, { error: 'Couldn’t tell which process is the agent, so it was only stopped' });
        try {
          process.kill(a.place.pid, 'SIGTERM');
        } catch (err) {
          return json(res, 409, { error: `Couldn’t end it: ${errorText(err)}` });
        }
      }
      return json(res, 200, await exhibitAgents(ses[1]));
    }
    const wt = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/watch$/);
    if (wt) {
      if (typeof body.on !== 'boolean') return json(res, 400, { error: 'on is required' });
      setExhibitWatch(wt[1], body.on);
      return json(res, 200, { watching: isWatched(readWatchConfig(), wt[1]) });
    }
    // Settings > Exhibits: where new exhibits go, and whether comments travel with the branch.
    if (p === '/api/app-config') {
      const patch: Record<string, unknown> = {};
      if ('defaultStore' in body) {
        if (body.defaultStore !== 'repo' && body.defaultStore !== 'home') return json(res, 400, { error: 'defaultStore is "repo" or "home"' });
        // "repo" is the default, so it's stored as no setting.
        patch.defaultStore = body.defaultStore === 'home' ? 'home' : undefined;
      }
      if ('commentsOnBranch' in body) {
        if (body.commentsOnBranch !== null && typeof body.commentsOnBranch !== 'boolean') return json(res, 400, { error: 'commentsOnBranch is true, false or null (automatic)' });
        patch.commentsOnBranch = body.commentsOnBranch ?? undefined;
      }
      if (Object.keys(patch).length) updateConfig(patch);
      return json(res, 200, appConfig());
    }
    // Settings > Sharing: put this viewer on the tailnet, or take it off. Saved, so it comes
    // back at the next start. Only from this computer: someone on the tailnet can't change it.
    if (p === '/api/tailscale') {
      if (!share) return json(res, 409, { error: "This viewer can't share on the tailnet." });
      const g = gate(req);
      if (g.ok && g.remote) return json(res, 403, { error: 'Change this on the computer running arteffect.' });
      if (typeof body.on !== 'boolean') return json(res, 400, { error: 'on is required' });
      const { enabled: _, port: __, ...rest } = readConfig().tailscale ?? {};
      updateConfig({ tailscale: body.on ? { ...rest, enabled: true, port: appPort } : Object.keys(rest).length ? rest : undefined });
      return json(res, 200, await share.set(body.on));
    }
    if (p === '/api/experiments') {
      if (typeof body.id !== 'string' || typeof body.on !== 'boolean') return json(res, 400, { error: 'id and on are required' });
      try {
        setExperiment(body.id, body.on);
      } catch (e) {
        return json(res, 404, { error: (e as Error).message });
      }
      return json(res, 200, appConfig());
    }
    if (p === '/api/repos/rescan') {
      const changed = await refreshRepos();
      return json(res, 200, { ...changed, ...(await library()) });
    }
    const mv = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/move$/);
    if (mv) {
      // Into a repo in the library ({ repo }), or out to the home store, Loose ({ to: 'home' }).
      const home = body.to === 'home';
      if (!home && typeof body.repo !== 'string') return json(res, 400, { error: 'repo is required' });
      try {
        const by = { agent: `person:${person.name}`, task: 'Moved in the arteffect viewer' };
        const snap = home ? await workspace.move(mv[1], 'home', by) : await workspace.move(mv[1], 'repo', by, body.repo as string);
        return json(res, 200, { version: snap.version, store: snap.store });
      } catch (err) {
        return json(res, err instanceof NotFoundError ? 404 : 400, { error: errorText(err) });
      }
    }

    // The GitHub Dashboard (github.ts): open one, and act on a pull request or issue through gh.
    if (p.startsWith('/api/github/')) {
      const g = gate(req);
      if (!g.ok || (g.remote && !ownerAway(g))) return json(res, 403, { error: GH_AWAY });
      try {
        if (p === '/api/github/open') {
          // A repo@host's opens on that host, whose viewer shows it.
          if (typeof body?.alias === 'string') {
            if (!remotes || g.remote) return json(res, 403, { error: 'Forbidden' });
            const r = await remotes.ask(body.alias, '/api/github/open', { repo: body.repo });
            if (r.status !== 200 || typeof r.json.id !== 'string') return json(res, r.status === 200 ? 502 : r.status, r.json);
            await remotes.refresh(body.alias);
            return json(res, 200, { ...r.json, id: remoteId(r.json.id, body.alias) });
          }
          if (!(await isDashboardRepo(body?.repo))) return json(res, 404, { error: 'Unknown project' });
          const st = await dashboardFor(body.repo);
          if (!st.available) return json(res, 404, { error: 'This project has no GitHub remote, or gh is not installed' });
          addDashboard(workspace.home.root, body.repo);
          schedule();
          return json(res, 200, { id: st.id, slug: st.slug });
        }
        const { slug, repo } = await dashboardRepo(typeof body?.id === 'string' ? body.id : null);
        // New pull request: a branch from here and/or a commit of the changes, in the person's own name.
        if (p === '/api/github/branch') {
          const branch = typeof body.branch === 'string' ? body.branch.trim().slice(0, 200) : '';
          const message = typeof body.message === 'string' ? body.message.trim().slice(0, 10_000) : '';
          if (!branch && !message && body.push !== true) return json(res, 400, { error: 'Name the branch or write a commit message' });
const skip = Array.isArray(body.skip) ? body.skip.filter((x: unknown): x is string => typeof x === 'string').slice(0, 10_000) : [];
          await branchAndCommit(repo, { branch: branch || undefined, message: message || undefined, skip, push: body.push === true });
          return json(res, 200, { ok: true });
        }
        // ❇️: an agent writes the commit message (and branch name) or the pull request's text.
        if (p === '/api/github/suggest') {
const skip = Array.isArray(body.skip) ? body.skip.filter((x: unknown): x is string => typeof x === 'string').slice(0, 10_000) : [];
          return json(res, 200, await suggestText(repo, body.what === 'pr' ? 'pr' : 'commit', typeof body.base === 'string' ? body.base : null, skip, (await readSettings(workspace.home.root)).github));
        }
        if (p === '/api/github/pr') {
          const title = typeof body.title === 'string' ? body.title.trim().slice(0, 256) : '';
          if (!title) return json(res, 400, { error: 'The pull request needs a title' });
          if (typeof body.base !== 'string' || !body.base) return json(res, 400, { error: 'Choose a base branch' });
          return json(res, 200, await createPr(repo, { base: body.base, title, body: typeof body.body === 'string' ? body.body.slice(0, 65_000) : '', draft: body.draft === true, push: body.push === true }));
        }
        if (p === '/api/github/issue') {
          const title = typeof body.title === 'string' ? body.title.trim().slice(0, 256) : '';
          if (!title) return json(res, 400, { error: 'The issue needs a title' });
          return json(res, 200, await createIssue(slug, title, typeof body.body === 'string' ? body.body.slice(0, 65_000) : '', readLabels(body.labels)));
        }
        if (p === '/api/github/act') {
          const kind = body.kind === 'issue' ? 'issue' : 'pr';
          const n = Number(body.n);
          if (!Number.isInteger(n) || n <= 0) return json(res, 400, { error: 'Which one?' });
          const a = readAction(kind, body);
          if (typeof a === 'string') return json(res, 400, { error: a });
          const done = await githubAct(slug, kind, n, a);
          // Merged and its branch deleted while it's checked out here: offer to go to the default branch.
          const sync = a.action === 'merge' ? syncOffer(done, await currentBranch(repo)) : null;
          return json(res, 200, { ok: true, ...(sync ? { sync } : {}) });
        }
        // After that offer, the person's yes: switch to the default branch and pull it.
        if (p === '/api/github/sync') {
          if (typeof body.branch !== 'string' || !body.branch) return json(res, 400, { error: 'Which branch?' });
          return json(res, 200, await syncDefaultBranch(repo, body.branch));
        }
        return json(res, 404, { error: 'Not found' });
      } catch (e) {
        return ghFail(res, e);
      }
    }

    // A host's GitHub Dashboard (<id>@<alias>), out of the sidebar: that host keeps the list.
    const farDash = p.match(/^\/api\/exhibits\/(gh-dash-[0-9a-f]{12})(?:@|%40)([A-Za-z0-9._-]+)\/delete$/);
    if (farDash) {
      const g = gate(req);
      if (!remotes || !g.ok || g.remote) return json(res, 403, { error: 'Forbidden' });
      const r = await remotes.ask(farDash[2], `/api/exhibits/${farDash[1]}/delete`, {});
      if (r.status === 200) await remotes.refresh(farDash[2]);
      return json(res, r.status, r.json);
    }
    const del = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/delete$/);
    // A GitHub Dashboard isn't kept in a store: deleting it takes it out of the sidebar.
    if (del && isDashboardId(del[1])) {
      removeDashboard(workspace.home.root, del[1]);
      schedule();
      return json(res, 200, { ok: true });
    }
    if (del) {
      try {
        await workspace.remove(del[1], { agent: `person:${person.name}`, task: 'Deleted in the arteffect viewer' });
        return json(res, 200, { ok: true });
      } catch (err) {
        return json(res, err instanceof NotFoundError ? 404 : 400, { error: errorText(err) });
      }
    }

    // First-run setup (the onboarding screens): connect agents, pick folders, finish.
    if (p === '/api/setup/agent') {
      const a = detectAgents().find((x) => x.id === body.id);
      if (!a) return json(res, 404, { error: 'Unknown agent' });
      try {
        const r = await connectAgent(a, { remove: body.connect === false });
        return json(res, 200, { result: r, state: setupState() });
      } catch (err) {
        return json(res, 400, { error: errorText(err) });
      }
    }
    if (p === '/api/setup/root') {
      const path = typeof body.path === 'string' ? expandHome(body.path.trim()) : '';
      if (!path || !isFolder(path)) return json(res, 400, { error: 'No such folder' });
      return json(res, 200, { ...scanRoot(path), path: tildify(path) });
    }
    if (p === '/api/setup/pick') {
      try {
        const picked = await pickFolder(String(body.prompt ?? 'Choose a folder'), typeof body.start === 'string' ? expandHome(body.start) : undefined);
        return json(res, 200, { path: picked ? tildify(picked) : null });
      } catch (err) {
        return json(res, 501, { error: errorText(err) });
      }
    }
    // Settings > Exhibits, after setup: the library's code folders, and the home folder.
    if (p === '/api/setup/roots') {
      if (!Array.isArray(body.roots) || body.roots.some((r: unknown) => typeof r !== 'string')) return json(res, 400, { error: 'roots is a list of folders' });
      const roots = [...new Set((body.roots as string[]).map((r) => tildify(expandHome(r.trim()))).filter(Boolean))];
      const bad = roots.find((r) => !(readConfig().scanRoots ?? []).includes(r) && !isFolder(expandHome(r)));
      if (bad) return json(res, 400, { error: `${bad}: no such folder` });
      updateConfig({ scanRoots: roots });
      const changed = await refreshRepos();
      return json(res, 200, { ...changed, setup: setupState(), library: await library() });
    }
    if (p === '/api/setup/home') {
      const path = typeof body.path === 'string' ? expandHome(body.path.trim()) : '';
      if (process.env.ARTEFFECT_HOME) return json(res, 400, { error: 'ARTEFFECT_HOME sets the home folder for this session' });
      if (!path) return json(res, 400, { error: 'Which folder?' });
      if (existsSync(path) && !isFolder(path)) return json(res, 400, { error: `${tildify(path)} is a file` });
      updateConfig({ home: path === defaultHomeStorePath() ? undefined : tildify(path) });
      return json(res, 200, { ...appConfig(), restart: homeStorePath() !== workspace.home.root, newHome: tildify(homeStorePath()) });
    }
    if (p === '/api/setup/doctor') return json(res, 200, { checks: await doctor() });
    // Runs one fix from the health check, then checks again.
    if (p === '/api/health/fix') {
      if (typeof body.id !== 'string') return json(res, 400, { error: 'Which fix? Pass an id' });
      healthSaid = undefined;
      const r = await fixIssue(body.id);
      healthSaid = undefined;
      return json(res, 200, { ...r, issues: r.issues.filter((i) => i.level === 'problem') });
    }
    if (p === '/api/setup/finish') {
      const patch: Record<string, unknown> = { onboarded: new Date().toISOString() };
      if (typeof body.home === 'string' && body.home.trim()) {
        const abs = expandHome(body.home.trim());
        patch.home = abs === defaultHomeStorePath() ? undefined : tildify(abs);
      }
      if (Array.isArray(body.scanRoots)) patch.scanRoots = body.scanRoots.filter((r: unknown) => typeof r === 'string').map((r: string) => tildify(expandHome(r)));
      updateConfig(patch);
      return json(res, 200, { ...setupState(), restart: homeStorePath() !== workspace.home.root, newHome: tildify(homeStorePath()) });
    }

    // A person editing an exhibit's source in the viewer. Saved like an agent's patch: a new
    // version credited to them, refused if someone saved since the version they started from.
    const edit = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/source$/);
    if (edit) {
      const id = edit[1];
      const store = workspace.storeFor(id);
      const snap = await store.read(id);
      if (!FORMAT_INFO[snap.manifest.type].capabilities.handEdit) return json(res, 400, { error: `${FORMAT_INFO[snap.manifest.type].label} exhibits can't be edited here yet` });
      if (typeof body.content !== 'string' || typeof body.baseVersion !== 'string') return json(res, 400, { error: 'content and baseVersion are required' });
      const path = snap.manifest.entry;
      try {
        // A page is named after its title, like a doc: an Untitled page (or one whose name was
        // its old title) takes its new first heading as its name.
        const title = snap.manifest.type === 'markdown' ? pageTitle(body.content) : null;
        const was = snap.manifest.type === 'markdown' ? pageTitle(textOf(snap.files[path])) : null;
        const rename = title && title !== snap.manifest.name && (snap.manifest.name === UNTITLED || snap.manifest.name === was) ? { manifest: { name: title } } : {};
        const next = await store.patch(id, {
          ...rename,
          baseVersion: body.baseVersion,
          writes: [{ path, content: body.content }],
          summary: typeof body.summary === 'string' && body.summary.trim() ? body.summary.trim().slice(0, 200) : `Edit ${path} by hand`,
          provenance: { agent: `person:${person.name}`, task: 'Edited in the arteffect viewer' },
          // Typing on a page saves as you go: one version per sitting, a new one after 5 quiet minutes.
          ...(body.sitting === true ? { foldWithinMs: 5 * 60_000 } : {}),
        });
        return json(res, 200, { version: next.version, changed: next.version !== snap.version });
      } catch (err) {
        if (err instanceof VersionConflictError) return json(res, 409, { error: 'conflict', latest: err.current.version, content: textOf(err.current.files[path]) });
        throw err;
      }
    }

    // A person typing on a Markdown deck's slides: each change is written back into slides.md
    // where that text came from, and saved like a source edit.
    const slideText = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/slide-text$/);
    if (slideText) {
      const id = slideText[1];
      const store = workspace.storeFor(id);
      const snap = await store.read(id);
      const path = snap.manifest.entry;
      if (snap.manifest.type !== 'slides' || !/\.(md|markdown)$/i.test(path)) return json(res, 400, { error: `${id} is not a Markdown deck` });
      const edits = body.edits;
      const valid = Array.isArray(edits) && edits.every((e: any) => e && Number.isInteger(e.slide) && e.slide > 0 && typeof e.old === 'string' && typeof e.text === 'string' && (e.nth === undefined || Number.isInteger(e.nth)));
      if (!valid || typeof body.baseVersion !== 'string') return json(res, 400, { error: 'edits ([{ slide, old, nth?, text }]) and baseVersion are required' });
      const current = body.baseVersion === snap.version ? snap : await store.read(id, body.baseVersion).catch(() => snap);
      let content: string;
      try { content = editDeckText(textOf(current.files[path]), edits); } catch (err) { return json(res, 400, { error: (err as Error).message }); }
      try {
        const next = await store.patch(id, {
          baseVersion: body.baseVersion,
          writes: [{ path, content }],
          summary: typeof body.summary === 'string' && body.summary.trim() ? body.summary.trim().slice(0, 200) : `Edit ${path} by hand`,
          provenance: { agent: `person:${person.name}`, task: 'Edited in the arteffect viewer' },
        });
        return json(res, 200, { version: next.version, changed: next.version !== snap.version });
      } catch (err) {
        if (err instanceof VersionConflictError) return json(res, 409, { error: 'conflict', latest: err.current.version, content: textOf(err.current.files[path]) });
        throw err;
      }
    }

    // A person editing a data exhibit's table: cells changed, rows added or removed. Written
    // back into the same file (CSV quoting and JSON key order kept) and saved like a source edit.
    const tbl = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/table$/);
    if (tbl) {
      const id = tbl[1];
      const store = workspace.storeFor(id);
      const snap = await store.read(id);
      if (snap.manifest.type !== 'data') return json(res, 400, { error: `${id} is not a table` });
      const rows = body.rows;
      const valid = Array.isArray(rows) && rows.every((r: any) => r && typeof r === 'object' && Array.isArray(r.cells) && r.cells.every((c: unknown) => typeof c === 'string') && (r.from === undefined || Number.isInteger(r.from)));
      if (!valid || typeof body.baseVersion !== 'string') return json(res, 400, { error: 'rows ([{ from?, cells }]) and baseVersion are required' });
      const path = snap.manifest.entry;
      let content: string;
      try { content = editTable(path, textOf(snap.files[path]), rows); } catch (err) { return json(res, 400, { error: (err as Error).message }); }
      try {
        const next = await store.patch(id, {
          baseVersion: body.baseVersion,
          writes: [{ path, content }],
          summary: typeof body.summary === 'string' && body.summary.trim() ? body.summary.trim().slice(0, 200) : `Edit ${path} by hand`,
          provenance: { agent: `person:${person.name}`, task: 'Edited in the arteffect viewer' },
        });
        return json(res, 200, { version: next.version, changed: next.version !== snap.version });
      } catch (err) {
        if (err instanceof VersionConflictError) {
          const latest = textOf(err.current.files[path]);
          return json(res, 409, { error: 'conflict', latest: err.current.version, content: latest, table: tableRows(path, latest) });
        }
        throw err;
      }
    }

    const layout = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/layout$/);
    if (layout) {
      const id = layout[1];
      const store = workspace.storeFor(id);
      const snap = await store.read(id);
      if (snap.manifest.type !== 'canvas') return json(res, 400, { error: `${id} is not a canvas` });
      const canvas = parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files);
      const moves: { artboard: string; x: number; y: number }[] = Array.isArray(body.moves) ? body.moves : [];
      const moved: string[] = [];
      for (const m of moves) {
        const board = canvas.pages.flatMap((pg) => pg.artboards).find((b) => b.id === m.artboard);
        if (!board || !Number.isFinite(m.x) || !Number.isFinite(m.y)) return json(res, 400, { error: `Bad move for ${m.artboard}` });
        board.x = Math.round(m.x);
        board.y = Math.round(m.y);
        moved.push(board.name);
      }
      if (!moved.length) return json(res, 400, { error: 'No moves' });
      const next = await store.patch(id, {
        writes: [{ path: snap.manifest.entry, content: JSON.stringify(canvas, null, 2) + '\n' }],
        summary: `Move ${moved.join(', ')}`,
        provenance: { agent: `person:${person.name}`, task: 'Moved in the arteffect viewer' },
      });
      return json(res, 200, { version: next.version });
    }

    // Sticky notes on a Board: the viewer sends a batch of changes; they save as one version.
    const notesM = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/notes$/);
    if (notesM) {
      const ops: NoteOp[] = Array.isArray(body.ops) ? body.ops.filter((o: unknown): o is NoteOp => !!o && typeof o === 'object' && ((o as NoteOp).op === 'put' || (o as NoteOp).op === 'remove')) : [];
      if (!ops.length) return json(res, 400, { error: 'No note changes' });
      try {
        const r = await saveNotes(workspace, notesM[1], { page: typeof body.page === 'string' ? body.page : undefined, ops, by: { kind: 'person', name: person.name }, provenance: { agent: `person:${person.name}`, task: 'Notes in the arteffect viewer' } });
        return json(res, 200, r ? { version: r.snap.version, added: r.added, changed: r.changed, removed: r.removed } : { version: null });
      } catch (e) {
        if (e instanceof ArteffectError) return json(res, 400, { error: e.message });
        throw e;
      }
    }

    // Pictures on a Board: dropped or pasted in the viewer (with the picture as a data URL), moved, resized, removed.
    const imagesM = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/images$/);
    if (imagesM) {
      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
      const ops: ImageOp[] = [];
      for (const o of Array.isArray(body.ops) ? body.ops : []) {
        if (!o || typeof o !== 'object') continue;
        if (o.op === 'remove' && typeof o.id === 'string') ops.push({ op: 'remove', id: o.id });
        if (o.op !== 'put') continue;
        let bytes: Uint8Array | undefined;
        if (typeof o.data === 'string') {
          const m = o.data.match(/^data:image\/(?:png|jpeg|gif|webp);base64,([A-Za-z0-9+/=]+)$/);
          if (!m) return json(res, 400, { error: 'Only PNG, JPEG, GIF and WebP pictures can go on a board' });
          bytes = Buffer.from(m[1], 'base64');
        }
        ops.push({ op: 'put', id: typeof o.id === 'string' ? o.id : undefined, bytes, name: typeof o.name === 'string' ? o.name : undefined, source: typeof o.source === 'string' && /^https?:\/\//.test(o.source) ? o.source : undefined, x: num(o.x), y: num(o.y), width: num(o.width) });
      }
      if (!ops.length) return json(res, 400, { error: 'No image changes' });
      try {
        const r = await saveImages(workspace, imagesM[1], { page: typeof body.page === 'string' ? body.page : undefined, ops, by: { kind: 'person', name: person.name }, provenance: { agent: `person:${person.name}`, task: 'Images in the arteffect viewer' } });
        return json(res, 200, r ? { version: r.snap.version, added: r.added, changed: r.changed, removed: r.removed, images: r.images } : { version: null });
      } catch (e) {
        if (e instanceof ArteffectError) return json(res, 400, { error: e.message });
        throw e;
      }
    }

    // The Refresh button: asks an agent for fresh live data, the way a comment does.
    const refresh = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/refresh$/);
    if (refresh) {
      const files = Array.isArray(body.files) ? body.files.filter((f: unknown): f is string => typeof f === 'string') : undefined;
      try {
        return json(res, 200, await requestRefresh(workspace, refresh[1], person, files));
      } catch (e) {
        if (e instanceof NotFoundError) throw e;
        return json(res, 400, { error: (e as Error).message });
      }
    }

    // A person acting on an agent's plan of new artboards: stop it, undo the stop, retry or remove a frame, resize one.
    const pl = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/plans\/([A-Za-z0-9_-]+)\/(stop|resume)$/);
    if (pl) {
      try {
        const plan = pl[3] === 'stop' ? await stopPlan(workspace, pl[1], { plan: pl[2] }, person) : await resumePlan(workspace, pl[1], pl[2], person);
        return json(res, 200, { plan });
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
    }
    const fr = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/frames\/([A-Za-z0-9_-]+)\/(retry|remove|reshape)$/);
    if (fr) {
      try {
        const [, id, frame, act] = fr;
        const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
        const plan = act === 'retry' ? await retryFrame(workspace, id, frame, person) : act === 'remove' ? await removeFrame(workspace, id, frame, person) : await reshapeFrame(workspace, id, frame, { x: num(body.x), y: num(body.y), width: num(body.width), height: num(body.height) }, person);
        return json(res, 200, { plan });
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
    }

    const add = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/comments$/);
    if (add) {
      const a = body.anchor ?? {};
      const anchor = {
        page: typeof a.page === 'string' ? a.page : undefined,
        artboard: typeof a.artboard === 'string' ? a.artboard : undefined,
        x: Number.isFinite(a.x) ? Math.min(1, Math.max(0, a.x)) : undefined,
        y: Number.isFinite(a.y) ? Math.min(1, Math.max(0, a.y)) : undefined,
        element: cleanElement(a.element),
        model: cleanModel(a.model),
        // A point on a canvas page's empty space, in canvas units, and the artboard nearest it.
        at: a.at && Number.isFinite(a.at.x) && Number.isFinite(a.at.y) && typeof a.page === 'string' ? { x: Math.round(a.at.x), y: Math.round(a.at.y) } : undefined,
        near: typeof a.near === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(a.near) ? a.near : undefined,
        // A pin or box on an image or PDF page. Its snapshot (a PNG of the area) is kept on
        // disk for agents; the path, never the picture, goes in the comment.
        region: cleanRegion(a.region),
        // A pin or box on a picture on a Board page (its id); region says where on it.
        image: typeof a.image === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(a.image) && typeof a.page === 'string' ? a.image : undefined,
      };
      let type;
      try { type = checkType(body.type); } catch (e) { return json(res, 400, { error: (e as Error).message }); }
      const shot = anchor.region && snapshotBytes(body.snapshot);
      if (anchor.region && shot) {
        try { anchor.region.snapshot = await saveSnapshot(workspace.home.root, add[1], shot); } catch { /* the comment still goes in without it */ }
      }
      const thread = await addComment(workspace, add[1], { body: String(body.body ?? ''), author: person, anchor, type });
      return json(res, 200, { thread });
    }

    // Saves a canvas artboard (or a whole page of them) as a PNG in the person's Downloads.
    const exp = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/export$/);
    if (exp) {
      const version = typeof body.version === 'string' && /^[0-9a-f]{4,64}$/.test(body.version) ? body.version : undefined;
      const snap = await workspace.read(exp[1], version);
      if (snap.manifest.type === 'slides') {
        try {
          const out = await exportDeckPdf(snap);
          const path = await freePath(out.name);
          await writeFile(path, out.pdf);
          return json(res, 200, { path, file: tildify(path) });
        } catch (e) {
          return json(res, 422, { error: (e as Error).message });
        }
      }
      try {
        const img = await exportCanvas(snap, {
          page: typeof body.page === 'string' ? body.page : undefined,
          board: typeof body.board === 'string' ? body.board : undefined,
        });
        const path = await freePath(img.name);
        await writeFile(path, img.png);
        return json(res, 200, { path, file: tildify(path), width: img.width, height: img.height, boards: img.boards });
      } catch (e) {
        return json(res, 422, { error: (e as Error).message });
      }
    }

    // Approve or reject an agent's proposal, question or sign-off request. Approving an edit
    // saves it as a new version; the outcome reaches the agent like any reply.
    const decide = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/comments\/([0-9a-f]+)\/decide$/);
    if (decide) {
      if (body.outcome !== 'approve' && body.outcome !== 'reject') return json(res, 400, { error: 'outcome must be approve or reject' });
      try {
        const out = await decideThread(workspace, decide[1], decide[2], { outcome: body.outcome, author: person, body: typeof body.body === 'string' ? body.body : undefined });
        return json(res, 200, out);
      } catch (e) {
        if (e instanceof NotFoundError) throw e;
        if (e instanceof ProposalConflictError || e instanceof VersionConflictError) return json(res, 409, { error: (e as Error).message });
        return json(res, 400, { error: (e as Error).message });
      }
    }

    const upd = p.match(/^\/api\/exhibits\/([a-z0-9-]+)\/comments\/([0-9a-f]+)$/);
    if (upd) {
      const status = ['open', 'addressed', 'resolved'].includes(body.status) ? body.status : undefined;
      const thread = await updateThread(workspace, upd[1], upd[2], {
        author: person,
        body: typeof body.body === 'string' ? body.body : undefined,
        status,
      });
      return json(res, 200, { thread });
    }
    return send(res, 404, 'Not found');
  }

  // ---- live updates -------------------------------------------------------
  const pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  const flush = () => {
    const ids = [...pending];
    pending.clear();
    liveAppsKnown.clear();
    const msg = `event: changed\ndata: ${JSON.stringify({ ids })}\n\n`;
    for (const c of clients) c.write(msg);
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(flush, 150);
  };
  // Fast path: file events from the exhibit folders. Recursive watching is
  // unreliable on some platforms, so each store's history ref is also polled:
  // every write through arteffect moves it, and an empty id list means "refresh".
  const watchers: FSWatcher[] = [];
  const refs: string[] = [];
  const storeWatchers = new Map<string, FSWatcher>();
  // The event log names exactly which exhibit changed, without re-scanning any files.
  // Each new event is also sent on as a "log" event, cursor-free (a reader resumes with `tail`).
  const log = opts.live !== false ? await EventReader.atEnd(() => workspace.stores().map((s) => ({ key: s.key, file: s.eventsFile }))) : undefined;
  let reading: Promise<void> = Promise.resolve();
  const readLog = () => {
    reading = reading.then(async () => {
      if (!log) return;
      const events = await log.read().catch(() => []);
      for (const e of events) {
        log.advance(e);
        pending.add(e.exhibit);
        if ((e.type === 'comment.posted' || e.type === 'comment.replied') && e.thread && e.message) queueShot(e.exhibit, e.thread, e.message, e.author?.kind === 'agent' ? 'after' : 'before');
        for (const c of clients) c.write(`event: log\ndata: ${JSON.stringify(e)}\n\n`);
      }
      if (events.length) schedule();
    });
  };
  // Live boards: draw the board's page when a person comments (before) and when an agent
  // replies (after), one at a time, a moment after a reply so its hot reload has landed.
  let shooting: Promise<void> = Promise.resolve();
  const shotBrowser = findBrowser();
  function queueShot(exhibit: string, thread: string, message: string, kind: 'before' | 'after') {
    if (!shotBrowser) return;
    shooting = shooting.then(async () => {
      try {
        const snap = await workspace.read(exhibit);
        if (snap.manifest.type !== 'canvas') return;
        const canvas = parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files);
        if (!canvas.app) return;
        const t = (await workspace.storeFor(exhibit).comments(exhibit)).find((x) => x.id === thread);
        const board = t?.anchor?.artboard && canvas.pages.flatMap((pg) => pg.artboards).find((b) => b.id === t.anchor!.artboard);
        if (!board || !board.path) return;
        const st = await liveApps.state(canvas.app.url, 'localhost');
        if (st.status !== 'live') return;
        if (kind === 'after') await new Promise((r) => setTimeout(r, 2500));
        const url = canvas.app.url.replace(/\/+$/, '') + board.path;
        try {
          const png = await screenshotLive(url, { width: Math.round(board.width), height: Math.round(board.height), browser: shotBrowser, wait: 2500, ...(board.steps?.length ? { steps: board.steps } : { deadline: 20_000 }) });
          await saveShot(workspace.home.root, exhibit, thread, message, kind, png);
        } catch (e) {
          // A picture is a nicety, so the comment goes on without it, but say why it's missing.
          const why = `No ${kind} picture of ${board.name}: ${(e as Error).message}`;
          liveApps.note(canvas.app.url, `[arteffect] ${why}`);
          console.warn(`arteffect: ${exhibit}: ${why}`);
          return;
        }
        pending.add(exhibit);
        schedule();
      } catch {
        // The exhibit or thread went away; nothing to draw.
      }
    });
  }
  function watchStore(s: Store) {
    try {
      // A repo's exhibits/ folder may not exist until its first exhibit; the ref poll covers that.
      if (existsSync(s.exhibitsDir)) {
        const w = watch(s.exhibitsDir, { recursive: true }, (_event, filename) => {
          const folder = filename?.toString().split(/[\\/]/)[0];
          const id = folder && s.idForFolder(folder);
          if (id) pending.add(id);
          schedule();
        });
        // Node's recursive watcher (Linux) emits 'error' when a folder vanishes while it scans
        // it, e.g. an exhibit deleted right after it was made. With no listener that error
        // crashes the process; the ref poll still notices the change, so it's safe to ignore.
        w.on('error', () => {});
        watchers.push(w);
        storeWatchers.set(s.key, w);
      }
    } catch {
      // Watching is a fast path only.
    }
    // A repo added later starts from now, not from its whole past.
    if (log && !(s.key in log.cursor)) reading = reading.then(() => log.seekEnd({ key: s.key, file: s.eventsFile }));
    refs.push(s.eventsFile);
    watchFile(s.eventsFile, { interval: 500 }, (cur, prev) => {
      if (cur.mtimeMs !== prev.mtimeMs || cur.size !== prev.size) readLog();
    });
    refs.push(s.refFile);
    watchFile(s.refFile, { interval: 1000 }, (cur, prev) => {
      if (cur.mtimeMs !== prev.mtimeMs) schedule();
    });
  }
  function unwatchStore(s: Store) {
    const w = storeWatchers.get(s.key);
    if (w) {
      w.close();
      watchers.splice(watchers.indexOf(w), 1);
      storeWatchers.delete(s.key);
    }
    for (const f of [s.eventsFile, s.refFile]) {
      unwatchFile(f);
      const i = refs.indexOf(f);
      if (i >= 0) refs.splice(i, 1);
    }
  }
  const live = opts.live !== false;
  if (live) for (const s of workspace.stores()) watchStore(s);
  if (live) await refreshRepos().catch(() => null);
  // Repos gain exhibits (and new repos appear) while the viewer runs.
  const rescan = live ? setInterval(() => void refreshRepos().catch(() => null), 5 * 60_000) : undefined;
  // Forwarded: repos an agent here just made a first exhibit in (noted) or the other computer's shells are in.
  const quickRepos = live && opts.forwarded ? setInterval(() => void addShellRepos().catch(() => null), 5000) : undefined;
  // Hand-overs and "working" heartbeats live outside the exhibits; a change refreshes the open one.
  const signals = live ? ['delivered.json', 'activity.json'].map((f) => join(workspace.home.root, f)) : [];
  for (const f of signals) {
    watchFile(f, { interval: 1000 }, (cur, prev) => {
      if (cur.mtimeMs !== prev.mtimeMs) schedule();
    });
  }
  // Resumes stopped agent sessions when someone comments, if the person turned it on
  // (it checks the config on every tick, so enabling it later needs no restart).
  const watcher = (opts.watch ?? opts.live !== false) === false ? undefined : startWatcher(workspace, { launch: launchInApp });
  // The comment agent (comment-agent.ts): while a workbench is open, a comment that goes to it
  // starts its project's comment shell (in the sidebar, not on screen), unless one runs.
  const shellStarted = new Map<string, number>();
  const startCommentShells = async () => {
    const home = workspace.home.root;
    if (!workbenches.length || !commentAgentOn(home)) return;
    const queue = await commentQueue(workspace);
    if (!queue.length) return;
    const running = new Set(liveRunners(home).map((r) => r.folder));
    const now = Date.now();
    for (const folder of new Set(queue.map((w) => w.folder))) {
      // One start a minute per group, in case its shell fails to come up.
      if (running.has(folder) || now - (shellStarted.get(folder) ?? 0) < 60_000) continue;
      if (folder && !existsSync(folder)) continue;
      const spec = launchSpec([...cliArgv(), 'comment-agent', ...(folder ? ['--folder', folder] : ['--loose'])], folder || looseFolder());
      spec.title = `Comments · ${folder ? basename(folder) : 'Loose'}`;
      if (launchInApp(spec, specLine(spec), { background: true })) shellStarted.set(folder, now);
    }
  };
  let shellsBusy = false;
  // A comment shell starting or switching exhibits changes what waiting comments say.
  let runnersSaid = '';
  const commentPoll = commentShells
    ? setInterval(() => {
        const said = JSON.stringify(liveRunners(workspace.home.root).map((r) => [r.folder, r.pane, r.exhibit, r.childPid]));
        if (said !== runnersSaid) {
          runnersSaid = said;
          schedule();
        }
        if (shellsBusy) return;
        shellsBusy = true;
        startCommentShells().catch(() => {}).finally(() => (shellsBusy = false));
      }, 3000)
    : undefined;
  // Agents come and go without touching any exhibit, so presence is polled.
  // Idle sessions listening for comments count too: they change who the header shows.
  const listening = () => liveWaiters(workspace.home.root).map((w) => [w.agent, w.repo, w.session]);
  let lastPresence = JSON.stringify([agents(), listening()]);
  const presencePoll = setInterval(() => {
    const list = agents();
    const now = JSON.stringify([list, listening()]);
    if (now === lastPresence) return;
    lastPresence = now;
    for (const c of clients) c.write(`event: presence\ndata: ${JSON.stringify({ agents: list })}\n\n`);
  }, 3000);
  const heartbeat = setInterval(() => {
    for (const c of clients) c.write(': ping\n\n');
  }, 25_000);

  const listen = (server: Server, port: number) =>
    new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => resolve((server.address() as AddressInfo).port));
    });
  // Forwarded (remote exhibits, D75): one port, the app and the content told apart by Host.
  const front = opts.forwarded
    ? createServer((req, res) => {
        const t = forwardedTarget(req.headers.host);
        if (!t) {
          req.resume();
          return send(res, 421, 'This viewer answers only at 127.0.0.1 and localhost.');
        }
        (t.content ? content : app).emit('request', req, res);
      })
    : undefined;
  // Shells for the workbench page in a browser (term-bridge.ts): never through a forwarded
  // viewer (that one is the app's, on another machine).
  if (!opts.forwarded) terms.attach(app);
  const appPort = await listen(front ?? app, opts.port ?? 4400);
  callbackPort = appPort;
  const contentPort = front ? appPort : await listen(content, opts.contentPort ?? (opts.port === 0 ? 0 : appPort + 1));
  localContentOrigin = front ? `http://localhost:${appPort}` : `http://${host}:${contentPort}`;
  appOrigins = [`http://${host}:${appPort}`, `http://localhost:${appPort}`, `http://127.0.0.1:${appPort}`];
  if (!opts.forwarded && (opts.tailscale ?? opts.live !== false)) {
    const t = opts.tailscale ?? {};
    share = new TailnetShare({ app: appPort, content: contentPort }, () => [...(t.allow ?? []), ...(readConfig().tailscale?.allow ?? [])], t.deps);
    // Saved on: only the viewer that turned it on (by port) comes back shared. Another viewer
    // (a throwaway one on another port, say) would otherwise fight it for :443 and :8443.
    const saved = readConfig().tailscale;
    if (t.share || (saved?.enabled && (saved.port ?? 4400) === appPort)) await share.set(true);
  }

  return {
    url: `http://${host}:${appPort}`,
    contentOrigin: localContentOrigin,
    appPort,
    contentPort,
    share,
    async close() {
      dashboards.close();
      await pool.close();
      await share?.set(false);
      terms.close();
      await liveApps.close();
      clearInterval(heartbeat);
      clearInterval(presencePoll);
      if (commentPoll) clearInterval(commentPoll);
      remotes?.close();
      if (opts.forwarded) savePanes([], undefined, remoteReportFile());
      setCommentHost(workspace.home.root, false);
      watcher?.stop();
      clearInterval(rescan);
      clearInterval(quickRepos);
      clearTimeout(timer);
      for (const w of watchers) w.close();
      for (const f of [...refs, ...signals]) unwatchFile(f);
      for (const c of clients) c.end();
      await Promise.all((front ? [front] : [app, content]).map((s) => new Promise((r) => s.close(r))));
    },
  };
}

/** A path in ~/Downloads (or home) for this file name that doesn't overwrite anything. */
async function freePath(name: string): Promise<string> {
  const dl = join(homedir(), 'Downloads');
  const dir = existsSync(dl) ? dl : homedir();
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 1; ; n++) {
    const path = join(dir, n === 1 ? name : `${stem} ${n}${ext}`);
    if (!existsSync(path)) return path;
  }
}

/** A hash of every file except the canvas layout. */
function boardsKey(files: Record<string, string | Uint8Array>, entry: string): string {
  const h = createHash('sha1');
  for (const path of Object.keys(files).sort()) {
    if (path === entry) continue;
    h.update(path + '\0');
    h.update(files[path]);
    h.update('\0');
  }
  return h.digest('hex').slice(0, 16);
}

function isFolder(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}
