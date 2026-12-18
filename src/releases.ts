/**
 * Release notes: one file per release, releases/<version>.json (schema/release.schema.json),
 * and everything made from it. The desktop app's What's new window (design: exhibits/release-notes,
 * as Chase reviewed it on 2026-12-16), CHANGELOG.md, the GitHub Release text and
 * `arteffect whats-new` all come from that one file, so whoever writes a release (a person, or the
 * agent in .github/workflows/release-notes.yml) writes words and pictures only, never layout.
 *
 * The window is a template: releases/kit/whats-new.css plus the markup below. A change's picture
 * is a screenshot of the real app in light and dark (scripts/release-shot.mjs), a short video, or
 * for a CLI change a terminal transcript in HTML. How to write one: releases/WRITING.md.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Words that sell instead of explain (Chase, 2026-12-16: "this reads like AI slop ... we don't
 * need to sell anything, just simple explanations from where the user sits").
 */
const SALES_TALK = /\b(seamless(ly)?|effortless(ly)?|powerful|supercharg\w*|unlock\w*|elevat\w*|streamlin\w*|game[- ]chang\w*|revolution\w*|cutting[- ]edge|robust|delightful|intuitive|blazing(ly)?|lightning[- ]fast|empower\w*|leverag\w*|boost\w*|enhanc\w*|experience|effortless|at your fingertips|with ease|like never before|next level|say goodbye|no more|never again|whether you|out of the box|one click|a breeze|hassle|smarter|richer|better than ever|we('ve| have)|we're|excited|thrilled)\b/i;

export interface ReleaseChange {
  title: string;
  body: string;
  /** Relative to releases/: an HTML fragment, or an image or video. */
  picture: string;
}
export interface ReleaseItem {
  title: string;
  body: string;
}
export interface Release {
  version: string;
  date: string;
  changes: ReleaseChange[];
  also?: ReleaseItem[];
  cli?: string[];
  fixes?: string[];
}

/** The releases/ folder of this package (beside dist/ and src/). */
export const RELEASES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'releases');
/** Where Full changelog goes: the release's GitHub Release, which carries releaseMarkdown(). */
export const REPO_URL = 'https://github.com/chasetherapper/arteffect';
export const releaseUrl = (version: string) => `${REPO_URL}/releases/tag/v${version}`;

const VERSION = /^\d+\.\d+\.\d+$/;
const MEDIA: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4' };

/** Compares X.Y.Z versions: negative when a is older. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** Every release with a notes file, newest first. */
export function listReleases(dir = RELEASES_DIR): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json') && VERSION.test(f.slice(0, -5)))
    .map((f) => f.slice(0, -5))
    .sort((a, b) => compareVersions(b, a));
}

export function readRelease(version: string, dir = RELEASES_DIR): Release | null {
  if (!VERSION.test(version)) return null;
  const file = join(dir, `${version}.json`);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')) as Release;
}

/** Whether a release opens the window: it has major changes. Patch releases leave them out. */
export const opensWindow = (r: Release) => r.changes.length > 0;

/**
 * Everything wrong with a release file, as sentences an agent can act on. Empty when it's good.
 * Covers the schema and the house rules from the design review (releases/WRITING.md).
 */
export interface CheckOptions {
  /** false: check the words only, and that each picture has a well-formed name. The release agent
   * writes text only; the pictures are taken after it (releases/skills/app-pictures). */
  pictures?: boolean;
}

export function checkRelease(r: Release, dir = RELEASES_DIR, file = `${r?.version}.json`, opts: CheckOptions = {}): string[] {
  const out: string[] = [];
  if (!r || typeof r !== 'object') return ['The file must be a JSON object.'];
  const allowed = new Set(['$schema', 'version', 'date', 'changes', 'also', 'cli', 'fixes']);
  for (const k of Object.keys(r)) if (!allowed.has(k)) out.push(`Unknown field "${k}". Allowed: ${[...allowed].slice(1).join(', ')}.`);
  if (typeof r.version !== 'string' || !VERSION.test(r.version)) out.push('version must be X.Y.Z.');
  else if (file !== `${r.version}.json`) out.push(`version ${r.version} doesn't match the file name ${file}.`);
  if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) || Number.isNaN(Date.parse(r.date))) out.push('date must be YYYY-MM-DD.');
  if (!Array.isArray(r.changes)) out.push('changes must be a list (empty for a release that should not open the window).');
  const changes = Array.isArray(r.changes) ? r.changes : [];
  if (changes.length > 6) out.push(`${changes.length} changes: keep it to 6 at most. Fold the rest into "also".`);
  if (changes.length > 0 && changes.length < 3) out.push(`${changes.length} change${changes.length === 1 ? '' : 's'}: a release that opens the window has 3 to 6. Move small ones to "also", or leave "changes" empty for a patch.`);
  const words = (label: string, s: unknown, min: number, max: number) => {
    if (typeof s !== 'string' || !s.trim()) return out.push(`${label} is missing.`);
    if (s.length < min) out.push(`${label} is too short (${s.length} characters, at least ${min}).`);
    if (s.length > max) out.push(`${label} is too long (${s.length} characters, at most ${max}).`);
    // House rules: no PR or issue numbers, no internal design ids, no badges or emoji, no markup.
    if (/(^|[\s(])#\d+\b|\bPRs?\b/.test(s)) out.push(`${label}: no PR or issue numbers ("${s}").`);
    if (/\bD\d{2,3}\b|\bM\d\b|\bbead\b|arteffect-[a-z0-9]{3}\b/.test(s)) out.push(`${label}: no internal ids or design numbers ("${s}").`);
    if (/\b(new|improved|fixed|beta)\s*[:!]|^\s*\[(new|improved|fixed)\]/i.test(s)) out.push(`${label}: no New/Improved labels; say what changed.`);
    const sell = s.match(SALES_TALK);
    if (sell) out.push(`${label}: "${sell[0]}" is sales talk. Say plainly what the person can do now and what it gets them (releases/WRITING.md, Voice).`);
    if (/!|\u2014/.test(s.replace(/`[^`]*`/g, ''))) out.push(`${label}: no exclamation marks or em dashes; two plain sentences.`);
    // A sentence that lists more than three things reads as an inventory (Neon's dry run:
    // "a project's name, color, icon, agent profiles, dev server, and comment settings").
    const list = s.replace(/`[^`]*`/g, '').split(/[.;?](\s|$)/).find((x) => x && (x.match(/,/g) ?? []).length > 3);
    if (list && label.startsWith('changes[')) out.push(`${label}: "${list.trim().slice(0, 60)}…" lists too much. One idea per sentence, at most three things in a list; name the one that matters.`);
    if (/<[a-z/]/i.test(s)) out.push(`${label}: plain text only, no HTML.`);
    if (/\p{Extended_Pictographic}/u.test(s)) out.push(`${label}: no emoji.`);
    return 0;
  };
  changes.forEach((c, i) => {
    const at = `changes[${i}]`;
    if (!c || typeof c !== 'object') return out.push(`${at} must be an object with title, body, picture.`);
    for (const k of Object.keys(c)) if (!['title', 'body', 'picture'].includes(k)) out.push(`${at}: unknown field "${k}" (a change is title, body and picture; there are no action buttons).`);
    words(`${at}.title`, c.title, 3, 48);
    if (typeof c.title === 'string' && /[.!]$/.test(c.title.trim())) out.push(`${at}.title: no full stop at the end.`);
    words(`${at}.body`, c.body, 20, 280);
    if (typeof c.body === 'string' && (c.body.match(/[.!?](\s|$)/g) ?? []).length > 3) out.push(`${at}.body: keep it to two or three sentences.`);
    if (typeof c.picture !== 'string' || !/^\d+\.\d+\.\d+\/[a-z0-9-]+\.(html|png|jpg|jpeg|webp|gif|mp4)$/.test(c.picture)) {
      out.push(`${at}.picture must be "<version>/<name>.png" (a screenshot from release-shot.mjs; .mp4, or .html for a terminal transcript), relative to releases/.`);
    } else if (opts.pictures !== false) {
      const path = join(dir, c.picture);
      const ext = extname(c.picture);
      if (!existsSync(path)) out.push(`${at}.picture: ${c.picture} doesn't exist.`);
      else if (ext === '.html') {
        const html = readFileSync(path, 'utf8');
        // Pictures are the real app (releases/skills/app-pictures). HTML is only for a terminal
        // transcript, which the app can't be staged to show, drawn with the kit's .cli lines.
        if (!/class="[^"]*\bcli\b/.test(html)) out.push(`${c.picture}: pictures are screenshots of the real app, taken with scripts/release-shot.mjs from a ${c.picture.replace(/\.html$/, '.shot.json')} (releases/skills/app-pictures/SKILL.md). An HTML picture is only for a terminal transcript (the kit's .cli lines).`);
        if (/<script|\son[a-z]+\s*=|javascript:/i.test(html)) out.push(`${c.picture}: pictures are static, no scripts or event handlers.`);
        if (/<(html|head|body|link|style)\b/i.test(html)) out.push(`${c.picture}: a picture is a fragment (no <html>, <head>, <body>, <link> or <style>); style it with releases/kit classes and inline style="" only.`);
        if (/\b(src|href)\s*=\s*["']?(https?:|\/\/)/i.test(html)) out.push(`${c.picture}: nothing from the network; inline SVG or data: URLs only.`);
      } else if (ext !== '.mp4') {
        const shot = c.picture.replace(/\.[a-z]+$/, '.shot.json');
        if (!existsSync(join(dir, shot))) out.push(`${c.picture}: every screenshot comes from a scene, ${shot}, so it can be taken again (node scripts/release-shot.mjs ${'releases/' + shot}).`);
        if (!existsSync(join(dir, darkTwin(c.picture)))) out.push(`${c.picture}: no ${darkTwin(c.picture)}; release-shot.mjs takes both, light and dark.`);
        const w = ext === '.png' ? pngWidth(path) : 0;
        // The window shows a picture about 630 px wide. Wider than 900 CSS px (1800 at 2x) and the
        // app's words shrink below what anyone can read; narrower than 600 (1200) and it's blurry.
        if (w && w < 1200) out.push(`${c.picture} is ${w} px wide: take it at 2x (release-shot.mjs does) from at least 600 CSS px, 1200 px.`);
        if (w > 1800) out.push(`${c.picture} is ${w} px wide, so its words are too small to read in the window (about 630 px): use a window of about 860 × 580, or "clip" to the part that shows the change (at most 900 CSS px wide).`);
      }
    }
    return 0;
  });
  const titles = changes.map((c) => c?.title).filter(Boolean);
  if (new Set(titles).size !== titles.length) out.push('Two changes have the same title.');
  if (r.also !== undefined) {
    if (!Array.isArray(r.also)) out.push('also must be a list.');
    else {
      // The window's last step shows them all at once, with no scrolling (Chase: 8 was "too long and
      // gets cut off"), so 6 short lines at most.
      if (r.also.length > 6) out.push(`${r.also.length} items in also: keep it to 6, so the window's last step fits; the rest go in fixes.`);
      r.also.forEach((a, i) => {
        if (!a || typeof a !== 'object') return out.push(`also[${i}] must be an object with title and body.`);
        for (const k of Object.keys(a)) if (!['title', 'body'].includes(k)) out.push(`also[${i}]: unknown field "${k}".`);
        words(`also[${i}].title`, a.title, 3, 40);
        words(`also[${i}].body`, a.body, 10, 80);
        return 0;
      });
    }
  }
  for (const k of ['cli', 'fixes'] as const) {
    const v = r[k];
    if (v !== undefined && (!Array.isArray(v) || v.some((s) => typeof s !== 'string' || !s.trim()))) out.push(`${k} must be a list of one-line strings.`);
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Typographic apostrophes, as the design sets them. */
const typo = (s: string) => esc(s.replace(/(\w)'(\w)/g, '$1’$2'));

/** December 16, 2026. */
export function longDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** "faster startup, safer unsaved edits, and 4 more": the first two of also, lowercased where safe. */
export function alsoSummary(also: ReleaseItem[]): string {
  const low = (t: string) => (/^[A-Z][a-z]+\b/.test(t) && !/^[A-Z][a-z]*[A-Z]/.test(t.split(' ')[0]) ? t[0].toLowerCase() + t.slice(1) : t);
  const names = also.map((a) => low(a.title));
  if (names.length <= 2) return names.join(' and ');
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]}, and ${names.length - 2} more`;
}

const CHEV = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 3l5 5-5 5"/></svg>';
const CLOSE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';
/** The stage behind each picture: the viewer's Loom light with paper grain (as reviewed). */
const STAGE = '<div class="loom" aria-hidden="true"><i class="loom-orb o1"></i><i class="loom-orb o2"></i><i class="loom-orb o3"></i></div><div class="grain" aria-hidden="true"></div>';

/** A change's picture, for the stage: a screenshot (with its .dark twin, if any), a video, or
 * an HTML fragment (terminal pictures only). url() gives an image's address; without it the
 * file goes in as a data: URL, so the page stands alone. */
function picture(c: ReleaseChange, dir: string, url?: (rel: string) => string): string {
  const path = join(dir, c.picture);
  if (!existsSync(path)) return '';
  const ext = extname(path).toLowerCase();
  if (ext === '.html') return readFileSync(path, 'utf8');
  const type = MEDIA[ext];
  if (!type) return '';
  const src = (rel: string) => (url ? url(rel) : `data:${MEDIA[extname(rel).toLowerCase()]};base64,${readFileSync(join(dir, rel)).toString('base64')}`);
  if (type.startsWith('video/')) return `<video src="${esc(src(c.picture))}" autoplay loop muted playsinline></video>`;
  const dark = darkTwin(c.picture);
  const img = `<img src="${esc(src(c.picture))}" alt="${esc(c.title)}">`;
  // Both, and the stylesheet shows the one for the window's theme (data-theme can differ from the
  // system's, so <picture media> would pick wrong).
  return existsSync(join(dir, dark)) ? `<img class="lt" src="${esc(src(c.picture))}" alt="${esc(c.title)}"><img class="dk" src="${esc(src(dark))}" alt="">` : img;
}

/** A PNG's width, from its header. */
function pngWidth(path: string): number {
  const b = readFileSync(path).subarray(0, 24);
  return b.length >= 24 && b.toString('latin1', 1, 4) === 'PNG' ? b.readUInt32BE(16) : 0;
}

/** new-tab.png -> new-tab.dark.png: the same picture taken in dark mode. */
export const darkTwin = (rel: string) => rel.replace(/(\.[a-z0-9]+)$/i, '.dark$1');

export interface WindowOptions {
  dir?: string;
  /** The "Only show for major releases" box, as the person last left it. */
  onlyMajor?: boolean;
  /** Where the page loads a picture from (relative to releases/); data: URLs without it. */
  pictureUrl?: (rel: string) => string;
}

/**
 * The What's new window, as one self-contained page: the app shows it in a frame over the whole
 * workbench (desktop/web/terminal.ts). It tells its host what happens by postMessage:
 * {arteffectEmbed: 1, type: 'scheme'} once drawn, 'whatsnewpref' with onlyMajor, 'openurl' with
 * url, and 'closewhatsnew'. Opened on its own (a browser, a preview), the link opens normally.
 */
export function renderWindow(r: Release, opts: WindowOptions = {}): string {
  const dir = opts.dir ?? RELEASES_DIR;
  const css = readFileSync(join(dir, 'kit', 'whats-new.css'), 'utf8');
  const also = r.also ?? [];
  const items = r.changes
    .map(
      (c, i) =>
        `<div class="ch${i === 0 ? ' on' : ''}" role="button" tabindex="0"><span class="t">${typo(c.title)}</span><span class="chev">${CHEV}</span>\n<div class="body"><p>${typo(c.body)}</p></div></div>`,
    )
    .join('');
  const alsoRow = also.length ? `\n<div class="also" role="button" tabindex="0"><span><b>Also in this release:</b> ${typo(alsoSummary(also))}</span><span class="chev">${CHEV}</span></div>` : '';
  const shows = r.changes.map((c, i) => `<section class="show"${i === 0 ? '' : ' hidden'}>${STAGE}\n${picture(c, dir, opts.pictureUrl)}</section>`);
  if (also.length) {
    const rows = also.map((a) => `<div class="al-row"><span class="al-t">${typo(a.title)}</span><span class="al-d">${typo(a.body)}</span></div>`).join('');
    shows.push(`<section class="show" hidden>${STAGE}<div class="al-card"><div class="al-h">Also in this release</div>${rows}</div></section>`);
  }
  const title = `What’s new in ${r.version}`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>${esc(title)}</title>
<style>${css}</style></head>
<body>
<div class="scrim big"><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><span class="mx" role="button" tabindex="0" aria-label="Close">${CLOSE}</span><div class="grid"><section class="notes"><div class="notes-scroll">
<div class="eyebrow">${esc(longDate(r.date))}</div>
<h1>${esc(title)}</h1>
${items}${alsoRow}<a class="clog" href="${esc(releaseUrl(r.version))}" target="_blank" rel="noopener">Full changelog</a>
</div></section>${shows.join('\n')}</div><div class="acts2"><label class="chk" role="checkbox" tabindex="0" aria-checked="${opts.onlyMajor ? 'true' : 'false'}"><i></i>Only show for major releases</label><span class="grow"></span><span class="btn2 s" role="button" tabindex="0" id="back">Back</span><span class="btn2 p" role="button" tabindex="0" id="next">Next</span></div></div></div>
<script>${WINDOW_JS}</script>
</body></html>
`;
}

/** The window's steps (the reviewed prototype's script) and its talk with the app. */
const WINDOW_JS = `(()=>{const host=window.parent!==window?window.parent:null,say=(m)=>host&&host.postMessage({arteffectEmbed:1,...m},'*');
const chs=[...document.querySelectorAll('.ch'),...document.querySelectorAll('.also')],shows=[...document.querySelectorAll('.show')],n=chs.length;let cur=0;
const back=document.getElementById('back'),next=document.getElementById('next'),chk=document.querySelector('.chk');
function go(i){cur=Math.max(0,Math.min(n-1,i));chs.forEach((c,j)=>c.classList.toggle('on',j===cur));shows.forEach((s,j)=>s.hidden=j!==cur);
back.style.visibility=cur?'visible':'hidden';next.textContent=cur===n-1?'Done':'Next';}
function close(){say({type:'closewhatsnew'});}
const press=(el,f)=>{el.addEventListener('click',f);el.addEventListener('keydown',(e)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();f();}});};
chs.forEach((c,i)=>press(c,()=>go(i)));
press(back,()=>go(cur-1));press(next,()=>{if(cur<n-1)go(cur+1);else close();});
press(document.querySelector('.mx'),close);
press(chk,()=>{const on=chk.getAttribute('aria-checked')!=='true';chk.setAttribute('aria-checked',String(on));say({type:'whatsnewpref',onlyMajor:on});});
const clog=document.querySelector('.clog');clog.addEventListener('click',(e)=>{if(!host)return;e.preventDefault();say({type:'openurl',url:clog.href});});
document.querySelector('.scrim').addEventListener('click',(e)=>{if(e.target===e.currentTarget)close();});
addEventListener('keydown',e=>{if(e.key==='Escape'){close();e.preventDefault();return;}if(e.target&&e.target.closest&&e.target.closest('.chk'))return;if(/Arrow(Down|Right)/.test(e.key)){go(cur+1);e.preventDefault()}if(/Arrow(Up|Left)/.test(e.key)){go(cur-1);e.preventDefault()}});
go(0);say({type:'scheme'});})();`;

/** Puts a bare @word in code, so GitHub doesn't read it as a mention (the release would list that user as a contributor). */
export function noMentions(s: string): string {
  return s.replace(/(^|[^\w`/.@-])@([A-Za-z0-9][\w-]*)/g, '$1`@$2`');
}

/** The release's notes in Markdown: the GitHub Release text, and its section of CHANGELOG.md. */
export function releaseMarkdown(r: Release, level = 2): string {
  const h = (n: number) => '#'.repeat(level + n);
  const out: string[] = [];
  for (const c of r.changes) out.push(`${h(0)} ${c.title}\n\n${c.body}`);
  if (r.also?.length) out.push(`${h(0)} Also in this release\n\n${r.also.map((a) => `- **${a.title}.** ${a.body}`).join('\n')}`);
  if (r.cli?.length) out.push(`${h(0)} CLI\n\n${r.cli.map((s) => `- ${s}`).join('\n')}`);
  if (r.fixes?.length) out.push(`${h(0)} Fixes\n\n${r.fixes.map((s) => `- ${s}`).join('\n')}`);
  return noMentions(out.join('\n\n')) + '\n';
}

/** CHANGELOG.md: every release, newest first. Made, never edited by hand. */
export function changelogMarkdown(dir = RELEASES_DIR): string {
  const parts = ['# Changelog\n\nEvery arteffect release, newest first. Made from `releases/<version>.json` by `npm run release-notes -- changelog`; edit those files, not this one.'];
  for (const v of listReleases(dir)) {
    const r = readRelease(v, dir)!;
    parts.push(`## ${r.version} (${longDate(r.date)})\n\n${releaseMarkdown(r, 3).trim() || 'Maintenance release.'}`);
  }
  return parts.join('\n\n') + '\n';
}

/** `arteffect whats-new`: the notes for a terminal. */
export function terminalText(r: Release, color = false): string {
  const b = (s: string) => (color ? `\x1b[1m${s}\x1b[22m` : s);
  const d = (s: string) => (color ? `\x1b[2m${s}\x1b[22m` : s);
  const plain = (s: string) => s.replace(/`([^`]+)`/g, (_, c) => b(c)).replace(/\*\*([^*]+)\*\*/g, (_, c) => b(c));
  const lines = [b(`What’s new in ${r.version}`), d(longDate(r.date)), ''];
  for (const c of r.changes) lines.push(b(c.title), wrap(c.body, '  '), '');
  // Lists wrap like the bodies, with a hanging indent, so a long line doesn't run to column 0.
  const item = (text: string) => wrap(text, '    ', 80, '  - ');
  if (r.also?.length) lines.push(b('Also in this release'), ...r.also.map((a) => item(`${b(a.title)}: ${a.body}`)), '');
  if (r.cli?.length) lines.push(b('CLI'), ...r.cli.map((s) => item(plain(s))), '');
  if (r.fixes?.length) lines.push(b('Fixes'), ...r.fixes.map((s) => item(plain(s))), '');
  lines.push(d(`Full changelog: ${releaseUrl(r.version)}`));
  return lines.join('\n');
}

function wrap(text: string, indent: string, width = 80, first = indent): string {
  const seen = (x: string) => x.replace(/\x1b\[[0-9;]*m/g, '').length; // bold/dim codes take no room
  const out: string[] = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    const lead = out.length ? indent : first;
    if (line && seen(lead + line + ' ' + w) > width) {
      out.push(lead + line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push((out.length ? indent : first) + line);
  return out.join('\n');
}
