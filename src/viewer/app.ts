/** The viewer's single-page app. Self-contained: no network access beyond its own API. */
import { ONBOARDING_CSS, ONBOARDING_HTML, ONBOARDING_JS } from './onboarding.js';
import { LAST_PAGE_JS } from './last-page.js';
import { COMMENT_MD_JS } from './comment-md.js';
import { ORDER_JS } from './order.js';
import { ZOOM_RECT_JS } from './zoom-rect.js';
import { NEW_CSS, NEW_JS } from './create.js';
import { NTP_CSS, NTP_JS } from './newtab.js';
import { GH_CSS, GH_JS } from './github-dash.js';
import { PROJECT_ICON_SVG } from './project-icons.js';
import { PROJECT_HUES, PROJECT_ICONS } from '../projects.js';

export const APP_HTML = /* html */ `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>arteffect</title>
<style>
  :root {
    color-scheme: light;
    /* Mist palette: cool slate surfaces (exhibits/nav-background-colors) */
    --bg: #edf0f4; --panel: #ffffff; --fg: #1f1f1e; --soft: #56606b; --muted: #5e6772; --faint: #87909c; --line: #e1e6ec;
    --hover: #f3f5f8; --sel: #dfe4eb; --ghost: #f9fafc; --bar: #e4e8ee;
    --accent: #4f5bd5; --accent-soft: #eef0fd; --warn: #b45309; --warn-soft: #fff4e5; --live: #1f9d55; --done: #b9b9b4;
    --add: #e7f5ea; --add-fg: #145c2c; --del: #fdecec; --del-fg: #a40e26;
    --ring: 0 0 0 1px rgb(0 0 0 / 6%); --float: 0 0 0 1px rgb(0 0 0 / 6%), 0 2px 8px rgb(0 0 0 / 6%); --pop: 0 0 0 1px rgb(0 0 0 / 6%), 0 8px 24px rgb(0 0 0 / 12%);
    /* nav: one raised surface means selected, a tint means hover */
    --tab-hover: rgb(255 255 255 / 55%); --row-hover: rgb(0 0 0 / 4.5%); --press: rgb(0 0 0 / 6%); --sep: rgb(0 0 0 / 10%); --hair: rgb(0 0 0 / 8%);
    --lift: 0 0 0 0.5px rgb(0 0 0 / 10%), 0 1px 1px rgb(0 0 0 / 4%), 0 2px 6px -1px rgb(0 0 0 / 8%);
    /* The selected tab in a top bar: a whole-pixel hairline drawn inside the tab and a short contact
       shadow. Not a 0.5px outer ring: WebKit snaps the tab's fractional edges over it, so it showed
       on one side and at the corners only. */
    --tab-on: inset 0 0 0 1px rgb(0 0 0 / 7%), 0 1px 2px rgb(0 0 0 / 8%); --tab-hov: rgb(0 0 0 / 4.5%);
    --drag: 0 0 0 0.5px rgb(0 0 0 / 10%), 0 8px 20px -6px rgb(0 0 0 / 25%);
    --tip: #1f1f1e; --tip-fg: #ffffff; --note-mix: 100%;
    /* floating toolbars */
    --isle-bg: #ffffff; --isle: 0 0 0 0.5px rgb(0 0 0 / 8%), 0 1px 2px rgb(0 0 0 / 4%), 0 6px 20px rgb(0 0 0 / 6%);
    --tint: rgb(0 0 0 / 4.5%); --tint2: rgb(0 0 0 / 8.5%); --track: rgb(0 0 0 / 5%); --hair2: rgb(0 0 0 / 9%);
    --thumb: #ffffff; --thumb-ring: 0 0 0 0.5px rgb(0 0 0 / 10%), 0 1px 2px rgb(0 0 0 / 8%);
    --ink: #1f1f1e; --on-ink: #ffffff; --on-accent: #ffffff; --old: #9a3412; --old-bg: #fff1e6;
    --pm-bg: .925 .045; --pm-fg: .47 .12;
    --move: cubic-bezier(.32, .72, 0, 1); --fade: cubic-bezier(.2, 0, 0, 1); --spring: cubic-bezier(.34, 1.36, .64, 1);
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      color-scheme: dark;
      --bg: #121419; --panel: #1a1d23; --fg: #ececea; --soft: #aeb5c1; --muted: #959cab; --faint: #727987; --line: #2a2e35;
      --hover: #22252c; --sel: #2a2e36; --ghost: #1e2127; --bar: #0d0e12;
      --accent: #8d96f0; --accent-soft: #262a4a; --warn: #fbbf24; --warn-soft: #3a2a10; --live: #3fbf75; --done: #5a5a56;
      --add: #12261a; --add-fg: #6fdd8b; --del: #2d1517; --del-fg: #ff8a8a;
      --ring: 0 0 0 1px rgb(255 255 255 / 7%); --float: 0 0 0 1px rgb(255 255 255 / 8%), 0 2px 8px rgb(0 0 0 / 40%); --pop: 0 0 0 1px rgb(255 255 255 / 8%), 0 8px 24px rgb(0 0 0 / 50%);
      --tab-hover: rgb(255 255 255 / 5%); --row-hover: rgb(255 255 255 / 5%); --press: rgb(255 255 255 / 9%); --sep: rgb(255 255 255 / 9%); --hair: rgb(255 255 255 / 7%);
      --lift: 0 0 0 0.5px rgb(255 255 255 / 10%), 0 1px 2px rgb(0 0 0 / 50%), 0 4px 10px -4px rgb(0 0 0 / 60%);
      --tab-on: inset 0 0 0 1px rgb(255 255 255 / 7%), 0 1px 2px rgb(0 0 0 / 50%); --tab-hov: rgb(255 255 255 / 4.5%);
      --drag: 0 0 0 0.5px rgb(255 255 255 / 12%), 0 10px 24px -6px rgb(0 0 0 / 70%);
      --tip: #ececea; --tip-fg: #141413; --note-mix: 86%;
      --isle-bg: #232322; --isle: 0 0 0 0.5px rgb(255 255 255 / 9%), 0 8px 24px rgb(0 0 0 / 50%);
      --tint: rgb(255 255 255 / 6%); --tint2: rgb(255 255 255 / 11%); --track: rgb(255 255 255 / 6%); --hair2: rgb(255 255 255 / 9%);
      --thumb: #3b3b39; --thumb-ring: 0 0 0 0.5px rgb(255 255 255 / 10%), 0 1px 2px rgb(0 0 0 / 50%);
      --ink: #ececea; --on-ink: #141413; --on-accent: #141413; --old: #fdba74; --old-bg: #3a2414; --pm-bg: .36 .065; --pm-fg: .87 .085;
    }
  }
  /* Settings > Theme > Dark: the same tokens, without the system asking for them */
  :root[data-theme="dark"] {
      color-scheme: dark;
      --bg: #121419; --panel: #1a1d23; --fg: #ececea; --soft: #aeb5c1; --muted: #959cab; --faint: #727987; --line: #2a2e35;
      --hover: #22252c; --sel: #2a2e36; --ghost: #1e2127; --bar: #0d0e12;
      --accent: #8d96f0; --accent-soft: #262a4a; --warn: #fbbf24; --warn-soft: #3a2a10; --live: #3fbf75; --done: #5a5a56;
      --add: #12261a; --add-fg: #6fdd8b; --del: #2d1517; --del-fg: #ff8a8a;
      --ring: 0 0 0 1px rgb(255 255 255 / 7%); --float: 0 0 0 1px rgb(255 255 255 / 8%), 0 2px 8px rgb(0 0 0 / 40%); --pop: 0 0 0 1px rgb(255 255 255 / 8%), 0 8px 24px rgb(0 0 0 / 50%);
      --tab-hover: rgb(255 255 255 / 5%); --row-hover: rgb(255 255 255 / 5%); --press: rgb(255 255 255 / 9%); --sep: rgb(255 255 255 / 9%); --hair: rgb(255 255 255 / 7%);
      --lift: 0 0 0 0.5px rgb(255 255 255 / 10%), 0 1px 2px rgb(0 0 0 / 50%), 0 4px 10px -4px rgb(0 0 0 / 60%);
      --tab-on: inset 0 0 0 1px rgb(255 255 255 / 7%), 0 1px 2px rgb(0 0 0 / 50%); --tab-hov: rgb(255 255 255 / 4.5%);
      --drag: 0 0 0 0.5px rgb(255 255 255 / 12%), 0 10px 24px -6px rgb(0 0 0 / 70%);
      --tip: #ececea; --tip-fg: #141413; --note-mix: 86%;
      --isle-bg: #232322; --isle: 0 0 0 0.5px rgb(255 255 255 / 9%), 0 8px 24px rgb(0 0 0 / 50%);
      --tint: rgb(255 255 255 / 6%); --tint2: rgb(255 255 255 / 11%); --track: rgb(255 255 255 / 6%); --hair2: rgb(255 255 255 / 9%);
      --thumb: #3b3b39; --thumb-ring: 0 0 0 0.5px rgb(255 255 255 / 10%), 0 1px 2px rgb(0 0 0 / 50%);
      --ink: #ececea; --on-ink: #141413; --on-accent: #141413; --old: #fdba74; --old-bg: #3a2414; --pm-bg: .36 .065; --pm-fg: .87 .085;
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body { font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg); background: var(--bg); display: grid; grid-template-columns: 272px minmax(0, 1fr); -webkit-font-smoothing: antialiased; }
  body.focus { grid-template-columns: minmax(0, 1fr); }
  body.focus #side { display: none; }
  button, input, textarea { font: inherit; color: inherit; }
  button { cursor: pointer; }
  svg { display: block; flex: none; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .ib { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 0; border-radius: 8px; background: none; color: var(--soft); text-decoration: none; transition: background-color 180ms var(--fade), color 180ms var(--fade); }
  .ib:hover { background: var(--hover); color: var(--fg); transition-duration: 70ms; }
  .ib:active { background: var(--press); }
  .ib:focus-visible { outline: none; box-shadow: 0 0 0 1.5px var(--accent); }
  #side .ib:hover { background: var(--row-hover); }
  .ib[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }
  .tb { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 9px; border: 0; border-radius: 8px; background: none; color: var(--soft); white-space: nowrap; }
  .tb:hover { background: var(--hover); }
  .tb[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--done); flex: none; }
  .dot.on { background: var(--live); box-shadow: 0 0 0 3px color-mix(in srgb, var(--live) 20%, transparent); }
  .dot.warn { background: var(--warn); box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 20%, transparent); }

  /* sidebar: a scope card and Search on top, the library in the middle, you and Settings at the bottom */
  #side { display: flex; flex-direction: column; min-height: 0; padding: 0 10px; font-size: 14px; letter-spacing: -0.005em; }
  .brand { flex: none; display: flex; align-items: center; height: 52px; user-select: none; -webkit-user-select: none; }
  .conn { display: none; }
  .scope { all: unset; box-sizing: border-box; cursor: default; flex: none; display: flex; align-items: center; gap: 11px; width: 100%; height: 34px; padding: 0 10px 0 12px; border-radius: 9px; color: var(--fg); transition: background-color 180ms var(--fade); user-select: none; -webkit-user-select: none; }
  .scope:hover, .scope[aria-expanded="true"] { background: var(--row-hover); transition-duration: 70ms; }
  .scope:focus-visible { box-shadow: 0 0 0 1.5px var(--accent); }
  .scope .rp { flex: none; display: flex; color: var(--soft); }
  .scope .st { flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px; }
  .scope .t { flex: none; max-width: 100%; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .scope .s { flex: 0 1 auto; display: flex; align-items: center; gap: 4px; min-width: 0; color: var(--muted); font-size: 12.5px; }
  .scope .s span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .scope .s svg { align-self: center; }
  .scope .ud { flex: none; display: flex; color: var(--faint); }
  .sscope { position: relative; flex: none; margin-bottom: 2px; }
  .sscope .menu { top: calc(100% + 4px); left: 0; right: 0; min-width: 0; padding: 5px; border-radius: 12px; z-index: 30; }
  .sscope .menu .mh { padding: 6px 10px 4px; font-size: 11.5px; color: var(--muted); }
  .sscope .menu button { height: 32px; gap: 10px; border-radius: 8px; font-size: 13.5px; }
  .sscope .menu button svg { color: var(--soft); }
  .sscope .menu button .k { margin-left: auto; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .sscope .menu .sepl { height: 1px; margin: 5px 8px; background: var(--sep); }
  .sact { all: unset; box-sizing: border-box; cursor: default; flex: none; display: flex; align-items: center; gap: 11px; height: 34px; padding: 0 12px; margin-bottom: 14px; border-radius: 9px; color: var(--fg); transition: background-color 180ms var(--fade); }
  .sact svg { color: var(--soft); }
  .sact:hover { background: var(--row-hover); transition-duration: 70ms; }
  .sact:active { background: var(--press); }
  .sact:focus-visible { box-shadow: 0 0 0 1.5px var(--accent); }
  ul.list { list-style: none; margin: 0 -10px; padding: 0 10px 12px; overflow: auto; flex: 1; display: flex; flex-direction: column; gap: 2px; scrollbar-width: none; -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 28px), transparent); mask-image: linear-gradient(to bottom, #000 calc(100% - 28px), transparent); }
  ul.list::-webkit-scrollbar { display: none; }
  ul.list a { display: flex; align-items: center; gap: 11px; height: 34px; padding: 0 0 0 12px; border-radius: 9px; color: var(--soft); text-decoration: none; transition: background-color 180ms var(--fade), box-shadow 220ms var(--fade), color 180ms var(--fade), opacity 180ms var(--fade); }
  ul.list a .ti { flex: none; display: flex; color: var(--faint); transition: color 180ms var(--fade); }
  ul.list a .ti svg { width: 16px; height: 16px; }
  /* A shell running an agent: the agent's mark on a badge of its colour (colours inline). */
  .ti.ag { width: 16px; height: 16px; border-radius: 4px; align-items: center; justify-content: center; box-shadow: inset 0 0 0 1px rgb(127 127 127 / 0.18); }
  .ti.ag svg { width: 12px !important; height: 12px !important; }
  .ti.ag, .ti.st { position: relative; }
  /* A shell's agent status (D44): a dot on its badge. */
  .ti .sd { position: absolute; right: -3px; bottom: -3px; width: 7px; height: 7px; border-radius: 50%; box-shadow: 0 0 0 2px var(--bg); }
  .ti .sd.working { background: var(--accent); animation: pg-wait 1.4s ease-in-out infinite; }
  .ti .sd.needs { background: var(--warn); }
  .ti .sd.done { background: var(--live); }
  /* The needs-you queue on top of the workbench sidebar (D48). */
  .grp.queue .qh { padding: 0 6px 0 12px; font-size: 12.5px; font-weight: 500; color: var(--warn); }
  ul.list a.qrow { height: 44px; }
  ul.list a.qrow .qt { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  ul.list a.qrow .qt .name { margin-right: 0; }
  ul.list a.qrow .qm { color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  ul.list a.qrow .qa { flex: none; margin: 0 10px 0 4px; align-self: flex-start; padding-top: 7px; color: var(--faint); font-size: 11.5px; font-variant-numeric: tabular-nums; }
  ul.list a .tneed { flex: none; margin-left: auto; padding: 0 5px; border-radius: 4px; background: var(--warn-soft); color: var(--warn); font-size: 11px; font-weight: 500; line-height: 16px; }
  /* The pin button takes the row's right end on hover; the dot still says it. */
  ul.list a:hover .tneed, ul.list a:focus-within .tneed { visibility: hidden; }
  @media (prefers-reduced-motion: reduce) { .ti .sd.working { animation: none; } }
  .ti.ag .agm { display: block; width: 11px; height: 11px; background: currentColor; -webkit-mask: var(--m) center / contain no-repeat; mask: var(--m) center / contain no-repeat; }
  ul.list a .name { flex: 0 1 auto; min-width: 0; margin-right: 12px; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  ul.list a:hover { background: var(--row-hover); color: var(--fg); transition-duration: 70ms; }
  ul.list a:hover .ti { color: var(--soft); }
  ul.list a[aria-current="true"] { background: var(--panel); color: var(--fg); box-shadow: var(--lift); }
  ul.list a[aria-current="true"] .ti { color: var(--fg); }
  ul.list a:focus-visible { outline: none; box-shadow: 0 0 0 1.5px var(--accent); }
  /* A file dragged over a row (screenshot, Finder): marked, and a row not on screen pulses
     twice before it shows (FD_DWELL in the script is the same 700ms). */
  ul.list a.fdrop, .wtab.fdrop, .wchip.fdrop { background: var(--accent-soft); color: var(--fg); box-shadow: inset 0 0 0 1.5px var(--accent); transition-duration: 70ms; }
  ul.list a.fd-arm, .wtab.fd-arm, .wchip.fd-arm { animation: fd-pulse 350ms var(--fade) 2; }
  @keyframes fd-pulse { 0%, 100% { background: var(--accent-soft); } 50% { background: color-mix(in srgb, var(--accent) 30%, var(--accent-soft)); box-shadow: inset 0 0 0 1.5px var(--accent), 0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent); } }
  @media (prefers-reduced-motion: reduce) { ul.list a.fd-arm, .wtab.fd-arm, .wchip.fd-arm { animation: none; } }
  .name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { color: var(--muted); font-size: 12px; }
  .side-empty { color: var(--muted); padding: 6px 12px; font-size: 13px; }
  .side-note { overflow-wrap: anywhere; }
  .side-note details { margin-top: 4px; font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
  .side-note summary { cursor: pointer; }
  .side-fix { display: block; margin-top: 6px; padding: 3px 10px; border: 1px solid var(--line); border-radius: 6px; background: transparent; color: var(--fg); font: inherit; font-size: 12px; cursor: pointer; }
  ul.list ul { list-style: none; margin: 0; padding: 2px 0 0; display: flex; flex-direction: column; gap: 2px; }
  ul.list a.away { opacity: .5; }
  ul.list a.away:hover, ul.list a.away[aria-current="true"] { opacity: .8; }
  ul.list a.more { color: var(--muted); font-size: 13px; }
  ul.list a.more .ti { width: 16px; justify-content: center; }
  .grp { padding-top: 4px; }
  .grp + .grp { margin-top: 18px; }
  .gh { display: flex; align-items: center; height: 30px; padding: 0 8px 0 0; border-radius: 8px; color: var(--muted); }
  .gh button { all: unset; box-sizing: border-box; cursor: default; display: flex; align-items: center; height: 30px; border-radius: 8px; }
  .gh button:focus-visible { box-shadow: 0 0 0 1.5px var(--accent); }
  .gh .gn { flex: 0 1 auto; min-width: 0; gap: 4px; padding: 0 6px 0 12px; font-size: 12.5px; letter-spacing: 0; transition: color 180ms var(--fade); }
  .gh .gn .name { font-weight: 500; }
  .gh:hover .gn { color: var(--soft); transition-duration: 70ms; }
  .gh .gn .chev { flex: none; display: flex; color: var(--faint); }
  .gh .gn .chev svg { transition: transform 280ms var(--move); }
  .gh .gn[aria-expanded="false"] .chev svg { transform: rotate(-90deg); }
  .gh .gm { position: relative; flex: 1; min-width: 24px; display: flex; justify-content: flex-end; align-items: center; height: 30px; overflow: hidden; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .gh .cnt { flex: none; color: var(--faint); transition: opacity 160ms var(--fade), transform 220ms var(--move); }
  .gh .br { position: absolute; right: 0; display: flex; align-items: center; gap: 5px; max-width: 100%; white-space: nowrap; opacity: 0; transform: translateX(4px); transition: opacity 160ms var(--fade), transform 220ms var(--move); }
  .gh .br span { overflow: hidden; text-overflow: ellipsis; }
  .gh:hover .gm:has(.br) .cnt { opacity: 0; transform: translateX(-4px); }
  .gh:hover .br { opacity: 1; transform: none; transition-delay: 120ms; }
  .gb { display: grid; grid-template-rows: 1fr; transition: grid-template-rows 280ms var(--move), opacity 200ms var(--fade); }
  .gb > ul { min-height: 0; overflow: hidden; }
  /* Room for the selected row's shadow, which the folding wrapper would otherwise clip. */
  ul.list .gb > ul { margin: 0 -10px -6px; padding: 2px 10px 6px; }
  .grp.shut .gb { grid-template-rows: 0fr; opacity: 0; }
  .sfoot { flex: none; display: flex; align-items: center; gap: 4px; margin: 0 -10px; padding: 4px 10px 10px; }
  .sfoot .who { all: unset; box-sizing: border-box; cursor: default; flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; height: 40px; padding: 0 8px; border-radius: 10px; }
  .sfoot .who[hidden] { display: none; }
  .sfoot .me { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 50%; background: #c96442; color: #fff; font-size: 12px; font-weight: 600; letter-spacing: 0; }
  .sfoot .who span:last-child { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sfoot .ib { flex: none; width: 30px; height: 30px; border-radius: 8px; }
  /* Pin a row from its end; it sits over the name, which gives it room on hover. */
  ul.list { position: relative; }
  ul.list li { position: relative; }
  ul.list a { position: relative; -webkit-user-drag: none; user-select: none; -webkit-user-select: none; }
  ul.list a .rpin { position: absolute; right: 6px; top: 6px; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted); opacity: 0; transform: scale(.8); transition: opacity 140ms var(--fade), transform 200ms var(--move), background-color 120ms var(--fade), color 120ms var(--fade); }
  ul.list a:hover .rpin, ul.list a .rpin:focus-visible { opacity: 1; transform: none; transition-duration: 70ms, 200ms, 70ms, 70ms; }
  ul.list a:hover .name, ul.list a:focus-within .name { margin-right: 34px; }
  ul.list a .rpin:hover { background: var(--press); color: var(--fg); }
  ul.list a .rpin:active { transform: scale(.9); }
  ul.list a .rpin:focus-visible { outline: none; box-shadow: 0 0 0 1.5px var(--accent); }
  [data-tip].tip-l::after { top: 50%; left: auto; right: calc(100% + 6px); transform: translate(3px, -50%); }
  [data-tip].tip-l:hover::after { transform: translate(0, -50%); }
  /* Drag a row to reorder: it lifts, the rows around it make room, and it settles where it's dropped. */
  ul.list.dragging li:not(.lifted) { transition: transform 320ms var(--move); }
  ul.list.dragging li:not(.lifted) > a { pointer-events: none; }
  ul.list.dragging .grp:not(.shut) .gb > ul { overflow: visible; }
  ul.list li.lifted, ul.list li.landing { z-index: 3; }
  ul.list li.lifted > a { background: var(--panel); color: var(--fg); box-shadow: var(--drag); transition: background-color 180ms var(--fade), box-shadow 180ms var(--fade); }
  ul.list li.lifted > a .rpin { opacity: 0; }
  ul.list.settle li { transition: none !important; }
  ul.list .dropline { position: absolute; left: 20px; right: 16px; height: 2px; margin-top: -1px; border-radius: 1px; background: var(--accent); pointer-events: none; opacity: 0; transition: opacity 120ms var(--fade); }
  ul.list .dropline.on { opacity: 1; }
  ul.list.dragging .grp.drop > .gh { background: var(--row-hover); }
  #side { position: relative; }
  .menu.ctx { top: 0; z-index: 30; max-width: calc(100% - 8px); box-sizing: border-box; }
  .menu.ctx button > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  /* Quiet tooltips with the shortcut; the label stays the accessible name. */
  [data-tip] { position: relative; }
  [data-tip]::after { content: attr(data-tip); position: absolute; top: calc(100% + 8px); left: 50%; margin-left: var(--tip-dx, 0px); transform: translate(-50%, -3px); padding: 5px 8px; border-radius: 7px; background: var(--tip); color: var(--tip-fg); font-size: 11.5px; font-weight: 500; line-height: 1.3; white-space: nowrap; opacity: 0; pointer-events: none; z-index: 60; transition: opacity 120ms var(--fade), transform 200ms var(--move); }
  [data-tip].tip-end::after { left: auto; right: 0; transform: translate(0, -3px); }
  [data-tip]:hover::after { opacity: 1; transform: translate(-50%, 0); transition-delay: 450ms; }
  [data-tip].tip-end:hover::after { transform: none; }

  /* card */
  #main { min-width: 0; min-height: 0; padding: 8px 8px 8px 0; display: flex; }
  body.focus #main { padding: 0; }
  .card { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--panel); border-radius: 10px; box-shadow: 0 0 0 0.5px var(--hair), 0 1px 2px rgb(0 0 0 / 4%); overflow: hidden; }
  .head { display: flex; align-items: center; gap: 8px; padding: 10px 12px 10px 20px; flex-wrap: wrap; }
  .head h1 { margin: 0; font-size: 14px; font-weight: 600; }
  .head .spacer { flex: 1; }
  .agent { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border-radius: 8px; color: var(--soft); font-size: 12px; white-space: nowrap; }
  .seg { display: flex; gap: 2px; padding: 3px; border-radius: 10px; background: var(--hover); }
  .seg button { height: 28px; padding: 0 10px; border: 0; border-radius: 7px; background: none; color: var(--soft); }
  .seg button[aria-selected="true"], .seg button[aria-pressed="true"] { background: var(--panel); color: var(--fg); font-weight: 500; box-shadow: 0 1px 2px rgb(0 0 0 / 8%); }
  .seg.sm { padding: 2px; border-radius: 8px; }
  .seg.sm button { height: 26px; padding: 0 8px; border-radius: 6px; }
  .note { display: inline-flex; align-items: center; gap: 8px; height: 28px; padding: 0 4px 0 10px; border-radius: 8px; background: var(--hover); color: var(--soft); font-size: 12px; white-space: nowrap; }
  .note button { height: 22px; padding: 0 8px; border: 0; border-radius: 6px; background: var(--panel); color: var(--fg); font-size: 12px; }
  .body { flex: 1; min-height: 0; display: flex; position: relative; border-top: 1px solid var(--bg); }
  .body iframe.page { flex: 1; min-width: 0; border: 0; background: #fff; }
  .empty { margin: auto; max-width: 440px; text-align: center; color: var(--muted); padding: 24px; }
  .empty h2 { color: var(--fg); font-size: 16px; font-weight: 600; margin: 0 0 6px; }
  .empty code { display: block; margin-top: 12px; padding: 10px 12px; border-radius: 8px; background: var(--hover); color: var(--fg); font-size: 12px; text-align: left; }

  /* history */
  .versions { flex: 0 0 280px; margin: 0; padding: 10px; list-style: none; overflow: auto; }
  .versions button { all: unset; box-sizing: border-box; display: flex; flex-direction: column; gap: 1px; width: 100%; padding: 8px 10px; border-radius: 8px; cursor: pointer; }
  .versions button:hover { background: var(--hover); }
  .versions button[aria-current="true"] { background: var(--bg); }
  .diffpane { flex: 1; min-width: 0; overflow: auto; padding: 18px 24px; border-left: 1px solid var(--bg); }
  .diffhead { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
  .diffhead .task { color: var(--muted); }
  .btn { height: 28px; padding: 0 10px; border: 0; border-radius: 7px; background: var(--hover); color: var(--fg); }
  .btn:hover { background: var(--sel); }
  pre.diff { margin: 0; padding: 10px 0; border-radius: 8px; background: var(--ghost); overflow: auto; font: 12px/1.8 ui-monospace, SFMono-Regular, Menlo, monospace; }
  pre.diff span { display: block; padding: 0 14px; white-space: pre-wrap; word-break: break-word; }
  pre.diff .a { background: var(--add); color: var(--add-fg); }
  pre.diff .d { background: var(--del); color: var(--del-fg); }
  pre.diff .h { color: var(--muted); }
  pre.diff .f { color: var(--fg); font-weight: 600; padding-top: 10px; }

  /* comments sidebar */
  .fb { width: 320px; flex: none; display: flex; flex-direction: column; min-height: 0; background: var(--panel); }
  /* The comments panel floats on the right at full height, on every type. */
  .body > .fb, .cv > .fb { position: absolute; right: 12px; top: 10px; bottom: 16px; border-radius: 14px; box-shadow: var(--pop); overflow: hidden; z-index: 9; animation: fb-in 340ms var(--move); }
  /* It slides in from the right edge as the exhibit makes room, and slips back out as the exhibit takes it back. */
  @keyframes fb-in { from { opacity: 0; transform: translateX(20px); } }
  .body > .fb.out, .cv > .fb.out { animation: fb-out 200ms var(--fade) forwards; pointer-events: none; }
  @keyframes fb-out { to { opacity: 0; transform: translateX(20px); } }
  .isl.enter { animation: isl-in 220ms var(--fade) 120ms both; }
  @keyframes isl-in { from { opacity: 0; } }
  .fb header { display: flex; align-items: center; gap: 8px; padding: 12px 12px 8px 16px; }
  .fb h2 { margin: 0; font-size: 14px; font-weight: 600; }
  .fb header .seg { margin-left: auto; }
  .fb ul { list-style: none; margin: 0; padding: 0 8px 8px; overflow: auto; flex: 1; }
  .fb .nothing { color: var(--muted); padding: 24px 8px; text-align: center; }
  .fb .compose { padding: 10px 12px 12px; border-top: 1px solid var(--bg); }
  /* Typed comments: a quiet tag per type, a type filter, a proposed edit, and Approve / Reject. */
  .fb .seg button .n { margin-left: 4px; color: var(--muted); font-weight: 400; font-variant-numeric: tabular-nums; }
  .fbf { display: flex; gap: 4px; padding: 0 16px 8px; overflow-x: auto; scrollbar-width: none; }
  .fbf::-webkit-scrollbar { display: none; }
  .fbf button { flex: none; height: 24px; padding: 0 8px; border: 0; border-radius: 12px; background: none; color: var(--soft); font-size: 12px; box-shadow: inset 0 0 0 1px var(--line); }
  .fbf button:hover { background: var(--hover); }
  .fbf button[aria-pressed="true"] { background: var(--fg); color: var(--panel); box-shadow: none; }
  .fbf button .n { margin-left: 4px; opacity: 0.7; font-variant-numeric: tabular-nums; }
  .tags { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
  .tag { display: inline-flex; align-items: center; gap: 4px; height: 18px; padding: 0 6px; border-radius: 5px; background: var(--hover); color: var(--soft); font-size: 11px; font-weight: 500; line-height: 18px; white-space: nowrap; }
  .tag.sev::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--done); }
  .tag.sev.medium::before { background: #d29922; }
  .tag.sev.high::before { background: #d1453b; }
  .tag.ask { background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--accent); }
  .tag.ok { background: var(--add); color: var(--add-fg); }
  .tag.no { background: var(--del); color: var(--del-fg); }
  .prop { margin: 0; border-radius: 8px; background: var(--ghost); overflow: hidden; font: 12px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace; }
  .prop .pf { padding: 5px 10px; color: var(--soft); font-family: inherit; border-bottom: 1px solid var(--bg); }
  .prop pre { margin: 0; padding: 2px 10px; white-space: pre-wrap; word-break: break-word; max-height: 140px; overflow: auto; font: inherit; }
  .prop pre.d { background: var(--del); color: var(--del-fg); }
  .prop pre.a { background: var(--add); color: var(--add-fg); }
  .decide { display: flex; align-items: center; gap: 6px; }
  .decide .sp { flex: 1; }
  .dq { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.4; }
  .cv-pop .dq { padding: 2px 4px 0; }
  .btn.pri { background: var(--fg); color: var(--panel); font-weight: 500; }
  .btn.pri:hover { background: var(--fg); opacity: 0.88; }
  .btn:disabled { opacity: 0.5; pointer-events: none; }
  .btn:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--panel), 0 0 0 3.5px var(--accent); }
  /* Type picker: an icon-sized control; a transparent native select on top keeps the menu and keyboard. */
  .say .ty { position: relative; flex: none; align-self: flex-end; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 50%; color: var(--faint); transition: color 140ms var(--fade), background-color 140ms var(--fade); }
  .say .ty select { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; border-radius: 50%; opacity: 0; -webkit-appearance: none; appearance: none; font-size: 16px; cursor: pointer; }
  .say .ty:hover { background-color: var(--sel); color: var(--soft); }
  .say .ty:focus-within { box-shadow: 0 0 0 1.5px var(--accent); }
  .say .ty.set { color: var(--accent); }
  .av { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 50%; background: var(--accent); color: #fff; font-size: 11px; font-weight: 600; }
  .av.addressed { background: var(--live); }
  .av.resolved { background: var(--done); }
  .av.av-person { width: 20px; height: 20px; background: var(--sel); color: var(--soft); font-size: 10px; }
  .av.av-agent { width: 20px; height: 20px; border-radius: 6px; background: #fff; color: #1f1f1e; box-shadow: 0 0 0 0.5px var(--hair), 0 1px 1px rgb(0 0 0 / 5%); }
  .av.av-agent img { width: 13px; height: 13px; display: block; }
  .av.av-agent svg { width: 12px; height: 12px; }
  .who { display: inline-flex; align-items: center; gap: 5px; vertical-align: bottom; }
  .av.av-agent.av-sm { width: 16px; height: 16px; border-radius: 5px; }
  .av.av-agent.av-sm img { width: 10px; height: 10px; }
  .msg { display: flex; gap: 8px; min-width: 0; }
  .msg .av { margin-top: 1px; }
  .msg .mb { flex: 1; min-width: 0; }
  .msg .mh { display: flex; align-items: baseline; gap: 6px; height: 20px; line-height: 20px; }
  .msg .mh b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .msg .mh time { flex: none; color: var(--faint); font-size: 12px; }
  .msg .mt { word-break: break-word; overflow-wrap: anywhere; color: var(--fg); }
  /* Comment bodies are Markdown (comment-md.ts): compact spacing to fit a thread. */
  .mt > :first-child { margin-top: 0; }
  .mt > :last-child { margin-bottom: 0; }
  .mt p, .mt ul, .mt ol, .mt pre, .mt blockquote, .mt .md-table { margin: 0 0 6px; }
  .mt h1, .mt h2, .mt h3, .mt h4, .mt h5, .mt h6 { margin: 8px 0 4px; font-size: 1em; font-weight: 600; line-height: inherit; }
  .mt ul, .mt ol { padding-left: 18px; }
  .mt li > ul, .mt li > ol { margin: 2px 0 0; }
  .mt li + li { margin-top: 2px; }
  .mt li > input[type=checkbox] { margin: 0 4px 0 0; vertical-align: -1px; }
  .mt code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.88em; padding: 1px 4px; border-radius: 4px; background: var(--tint); }
  .mt pre { padding: 7px 9px; border-radius: 7px; background: var(--tint); overflow-x: auto; white-space: pre; word-break: normal; overflow-wrap: normal; line-height: 1.4; }
  .mt pre code { padding: 0; background: none; font-size: 12px; }
  .mt blockquote { padding-left: 9px; border-left: 2px solid var(--line); color: var(--soft); }
  .mt hr { margin: 8px 0; border: 0; border-top: 1px solid var(--line); }
  .mt a { color: var(--accent); text-decoration: none; }
  .mt a:hover { text-decoration: underline; }
  .mt .md-table { overflow-x: auto; }
  .mt table { border-collapse: collapse; font-size: 0.93em; }
  .mt th, .mt td { padding: 3px 8px; border: 1px solid var(--line); text-align: left; vertical-align: top; }
  .mt th { font-weight: 600; background: var(--tint); }
  /* Follow-ups from the same author sit under one name. */
  .msg.cont { margin-top: -8px; }
  .msg.cont .av { visibility: hidden; height: 0; }
  .msg.cont .mh { display: none; }
  .msg.arrive { animation: msg-in 260ms var(--move); }
  @keyframes msg-in { from { opacity: 0; transform: translateY(4px); } }
  /* Long comments fold at six lines, with Show more. */
  /* max-height backs the clamp up when the body is blocks (lists, code) rather than one run of text. */
  .msg .mt.fold { max-height: 8.7em; display: -webkit-box; -webkit-line-clamp: 6; -webkit-box-orient: vertical; overflow: hidden; -webkit-mask-image: linear-gradient(180deg, #000 calc(100% - 20px), transparent); mask-image: linear-gradient(180deg, #000 calc(100% - 20px), transparent); }
  .msg .more { margin: 1px 0 0 -5px; padding: 1px 5px; border: 0; border-radius: 5px; background: none; color: var(--soft); font-size: 12px; font-weight: 500; transition: background-color 180ms var(--fade), color 180ms var(--fade); }
  .msg .more:hover { background: var(--hover); color: var(--fg); transition-duration: 70ms; }
  .msg .more:focus-visible { outline: none; box-shadow: 0 0 0 1.5px var(--accent); }
  /* Where the agent is, as a row in the thread: its mark, one word, and its note. */
  .pg { display: flex; gap: 8px; min-width: 0; padding: 0 4px 6px; animation: msg-in 260ms var(--move); }
  /* Waiting is a quiet line: a small hollow dot in the avatar column and muted words, nothing that reads as a button. */
  .pg .av.av-wait { width: 20px; height: 20px; background: none; position: relative; }
  .pg .av.av-wait::before { content: ''; width: 7px; height: 7px; border-radius: 50%; box-sizing: border-box; border: 1.5px solid var(--faint); animation: pg-wait 2.4s var(--fade) infinite; }
  @keyframes pg-wait { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
  .pg .pgb { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .pg .st { font-size: 12.5px; line-height: 20px; color: var(--soft); }
  .pg.waiting .st { color: var(--muted); font-size: 12px; }
  .pg .pg-note { font-size: 12px; line-height: 1.45; color: var(--muted); word-break: break-word; }
  .pg.working .st { background: linear-gradient(90deg, var(--muted) 0%, var(--muted) 38%, var(--fg) 50%, var(--muted) 62%, var(--muted) 100%); background-size: 260% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: pg-shine 1.9s linear infinite; }
  .pg.working .av-agent { animation: pg-beat 1.6s var(--fade) infinite; }
  @keyframes pg-shine { from { background-position: 100% 0; } to { background-position: 0% 0; } }
  @keyframes pg-beat { 0%, 100% { box-shadow: 0 0 0 0.5px var(--hair), 0 0 0 0 color-mix(in srgb, var(--accent) 35%, transparent); } 60% { box-shadow: 0 0 0 0.5px var(--hair), 0 0 0 5px transparent; } }
  @media (prefers-reduced-motion: reduce) { .pg, .msg.arrive, .pg .st, .pg .av-agent, .pg .av-wait::before { animation: none !important; } .pg.working .st { color: var(--soft); background: none; } }
  .prog { display: inline-flex; align-items: baseline; gap: 6px; font-size: 12px; color: var(--soft); min-width: 0; }
  .cv-pop > .prog { padding: 2px 4px 6px 32px; }
  .prog i { width: 7px; height: 7px; transform: translateY(-1px); border-radius: 50%; flex: none; background: var(--done); }
  .prog.waiting i { background: none; box-shadow: inset 0 0 0 1.5px var(--done); }
  .prog.picked i { background: #d29922; }
  .prog.working i { background: var(--accent); animation: beat 1.2s ease-in-out infinite; }
  .prog.changed i { background: var(--live); }
  .prog.asks i { background: var(--needs, #d29922); }
  .pg.asks .st { color: var(--fg); }
  .prog span { word-break: break-word; }
  @keyframes beat { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 45%, transparent); } 50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 0%, transparent); } }
  @media (prefers-reduced-motion: reduce) { .prog.working i { animation: none; } }
  .say { position: relative; display: flex; align-items: flex-end; gap: 6px; padding: 3px 3px 3px 10px; border-radius: 10px; background: var(--hover); }
  .say textarea { flex: 1; min-width: 0; box-sizing: border-box; margin: 0; padding: 4px 0; border: 0; background: none; outline: none; resize: none; font: inherit; color: var(--fg); line-height: 20px; height: 28px; max-height: 128px; overflow-y: auto; scrollbar-width: thin; }
  .say { transition: box-shadow 140ms var(--fade), background-color 140ms var(--fade); }
  .say:focus-within { background: var(--panel); box-shadow: 0 0 0 1px var(--line), 0 0 0 3px var(--accent-soft); }
  .say textarea::placeholder { color: var(--faint); }
  /* Send shows up only once there is something to send. */
  .say .send { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; border-radius: 50%; background: var(--fg); color: var(--panel); opacity: 0; transform: scale(0.6); pointer-events: none; transition: opacity 140ms var(--fade), transform 220ms var(--move); }
  .say .send.ready { opacity: 1; transform: none; pointer-events: auto; }
  .say .send.ready:disabled { opacity: .45; pointer-events: none; }
  .say .send.ready:active { transform: scale(0.9); }
  .say .send:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--panel), 0 0 0 3.5px var(--accent); }

  /* Floating toolbars. The exhibit fills the card and its tools float over it in fixed slots, chosen by the
     question each answers: top left which version, top center which form, top right who is talking, bottom
     center what the pointer does (the dock), bottom right how close. A slot with nothing for a type is not drawn. */
  .isles { position: absolute; inset: 0; z-index: 8; pointer-events: none; transition: right 320ms var(--move); }
  .isles.fbon { right: 344px; }
  .isles > * { pointer-events: auto; }
  .isl { position: absolute; display: flex; align-items: center; gap: 2px; height: 36px; padding: 0 4px; border-radius: 12px; background: var(--isle-bg); box-shadow: var(--isle); white-space: nowrap; transition: opacity 180ms var(--fade); }
  .isl.tl { top: 10px; left: 12px; }
  .isl.tc { top: 10px; left: 50%; transform: translateX(-50%); }
  .isl.tr { top: 10px; right: 12px; }
  .isl.br { bottom: 20px; right: 12px; }
  .isl.dim { opacity: .45; }
  .isl .sep { flex: none; width: 1px; height: 16px; margin: 0 4px; background: var(--hair2); }
  .isl .lbl { padding: 0 8px 0 4px; color: var(--muted); font-size: 12.5px; }
  .isl .pdfp { display: flex; align-items: center; }
  .isl .pdfp .lbl { padding: 0 4px; min-width: 44px; text-align: center; line-height: 1; }
  .isl .live { display: inline-flex; align-items: center; gap: 6px; padding-left: 6px; font-variant-numeric: tabular-nums; }
  .isl .live .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--live); }
  /* Live dashboards: the pill and buttons in the version island, the notice under it, the allow sheet. */
  .isles .ld-wrap { display: flex; align-items: center; gap: 2px; }
  .isles .ld-pill { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 9px 0 8px; border: 0; border-radius: 8px; background: transparent; color: var(--muted); font: inherit; font-size: 12.5px; font-variant-numeric: tabular-nums; cursor: pointer; }
  .isles .ld-pill:hover, .isles .ld-pill[aria-expanded="true"] { background: var(--hover); }
  .isles .ld-pill b { color: var(--fg); font-weight: 600; }
  .isles .ld-pill .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--live); box-shadow: 0 0 0 3px color-mix(in srgb, var(--live) 18%, transparent); }
  .isles .ld-pill.fetching .dot { animation: ld-pulse 1s var(--fade) infinite alternate; }
  @keyframes ld-pulse { to { opacity: .35; } }
  .isles .ld-pill.off .dot { background: var(--done); box-shadow: none; }
  .isles .ld-pill.warn .dot { background: var(--warn); box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 18%, transparent); }
  .isles .ld-pill.warn b { color: var(--warn); }
  .isles .ld-src .st { display: none; position: absolute; top: 5px; right: 5px; width: 6px; height: 6px; border-radius: 50%; background: var(--warn); box-shadow: 0 0 0 1.5px var(--isle-bg); }
  .isles .ld-src.warn .st { display: block; }
  @media (prefers-reduced-motion: reduce) { .isles .ld-pill.fetching .dot { animation: none; } }
  .ld-menu { width: min(380px, calc(100vw - 48px)); padding: 8px; white-space: normal; }
  .ld-narrow { display: none; }
  .ld-sh { display: flex; align-items: center; gap: 10px; padding: 4px 6px 8px; }
  .ld-sh > div { display: flex; flex-direction: column; min-width: 0; }
  .ld-sh b { font-size: 13.5px; font-weight: 600; }
  .ld-sh span:not(.srv-m) { color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ld-kv { display: grid; grid-template-columns: 86px 1fr; gap: 5px 10px; margin: 0; padding: 0 6px 6px; font-size: 12.5px; }
  .ld-kv dt { color: var(--muted); }
  .ld-kv dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .ld-kv .w, .ld-note .w { color: var(--warn); }
  .ld-menu .mono, .ld-sheet .mono { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .ld-ft { display: flex; justify-content: flex-end; gap: 8px; padding: 8px 6px 2px; border-top: 1px solid var(--line); margin-top: 4px; }
  .isles .ld-btn, .ld-btn { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 11px; border: 0; border-radius: 8px; background: var(--hover); color: var(--fg); font: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer; white-space: nowrap; }
  .ld-btn:hover { background: var(--tint2); }
  .ld-btn.pri { background: var(--accent); color: #fff; }
  .ld-btn.pri:hover { filter: brightness(1.06); }
  .ld-btn:disabled { opacity: .5; cursor: default; }
  .ld-btn svg { width: 13px; height: 13px; }
  .srv-m { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 7px; background: oklch(.56 .13 var(--ph)); color: #fff; font-size: 11.5px; font-weight: 700; }
  .srv-m.big { width: 52px; height: 52px; border-radius: 14px; font-size: 21px; }
  .srv-m.sm { width: 20px; height: 20px; border-radius: 6px; font-size: 10px; }
  .ld-note { position: absolute; top: 56px; left: 12px; max-width: min(560px, calc(100% - 24px)); display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 10px; border-radius: 12px; background: var(--isle-bg); box-shadow: var(--isle); font-size: 12.5px; }
  .ld-note .t { flex: 1; min-width: 0; line-height: 1.4; }
  .ld-note .t span { color: var(--muted); }
  .ld-scrim { position: absolute; inset: 0; display: flex; align-items: flex-start; justify-content: center; padding-top: 72px; background: rgb(0 0 0 / 14%); }
  .ld-sheet { width: min(440px, calc(100% - 32px)); padding: 20px; border-radius: 14px; background: var(--panel); box-shadow: var(--pop); white-space: normal; }
  .ld-sheet .hd .ic { display: flex; gap: 6px; margin-bottom: 12px; }
  .ld-sheet h4 { margin: 0 0 6px; font-size: 15.5px; font-weight: 600; }
  .ld-sheet p { margin: 0; color: var(--muted); font-size: 13px; line-height: 1.45; }
  .ld-sheet .calls { margin: 14px 0 0; border-radius: 10px; background: var(--hover); }
  .ld-sheet .call { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; font-size: 13px; }
  .ld-sheet .call + .call { border-top: 1px solid var(--line); }
  .ld-sheet .call .grow { flex: 1; min-width: 0; }
  .ld-sheet .call small { display: block; margin-top: 2px; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
  .ld-sheet .ft { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
  .isles .ib, .isles .tb, .isles .vm { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 28px; border: 0; border-radius: 8px; background: transparent; color: var(--soft); font-size: 13px; font-weight: 500; letter-spacing: -0.005em; white-space: nowrap; cursor: default; transition: background-color 180ms var(--fade), color 180ms var(--fade), transform 90ms var(--fade), opacity 160ms var(--fade); }
  .isles .ib { width: 28px; padding: 0; }
  .isles .tb, .isles .vm { padding: 0 10px; color: var(--fg); }
  .isles .vm { padding: 0 8px 0 9px; }
  .isles .vm > svg { color: var(--soft); }
  .isles .vm b { font-weight: 600; }
  .isles .vm .pc { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; margin-left: -1px; padding: 0 4.5px; box-sizing: border-box; border-radius: 8px; background: var(--tint2); color: var(--muted); font-size: 10.5px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; transition: background-color 180ms var(--fade); }
  .isles .vm[aria-expanded="true"] .pc { background: var(--panel); }
  .isles .vm[aria-expanded="true"] .pc::after { display: none; }
  .isles .vm .chev { display: flex; color: var(--faint); transition: transform 200ms var(--move); }
  .isles .vm[aria-expanded="true"] .chev { transform: rotate(180deg); }
  .isles .ib:hover, .isles .tb:hover, .isles .vm:hover { background: var(--tint); color: var(--fg); transition-duration: 70ms; }
  .isles .ib:active, .isles .tb:active, .isles .vm:active { background: var(--tint2); transform: scale(.96); }
  .isles .ib[aria-expanded="true"], .isles .vm[aria-expanded="true"] { background: var(--tint2); color: var(--fg); }
  .isles button:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--isle-bg), 0 0 0 3.5px var(--accent); }
  .isles .ib:disabled, .isles .tb:disabled { opacity: .35; background: transparent; transform: none; }
  .isles .segs { display: inline-flex; padding: 2px; border-radius: 9px; background: var(--track); }
  .isles .segs button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 24px; padding: 0 10px; border: 0; border-radius: 7px; background: transparent; color: var(--muted); font-size: 12.5px; font-weight: 500; white-space: nowrap; cursor: default; transition: background-color 200ms var(--move), color 160ms var(--fade), box-shadow 200ms var(--move); }
  .isles .segs button.i { width: 30px; padding: 0; }
  .isles .segs .swatch { width: 14px; height: 14px; border-radius: 4px; background: repeating-conic-gradient(currentColor 0 25%, transparent 0 50%) 0 0 / 7px 7px; box-shadow: inset 0 0 0 1px currentColor; opacity: .7; }
  .isles .segs button[aria-pressed="true"] .swatch, .isles .segs button:hover .swatch { opacity: 1; }
  .isles .segs button:hover { color: var(--fg); transition-duration: 70ms; }
  .isles .segs button[aria-pressed="true"] { background: var(--thumb); color: var(--fg); box-shadow: var(--thumb-ring); }
  .isles .segs button:focus-visible { box-shadow: var(--thumb-ring), 0 0 0 2px var(--isle-bg), 0 0 0 3.5px var(--accent); }
  .isles .zr { min-width: 48px; padding: 0 6px; font-variant-numeric: tabular-nums; }
  .isles .old { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 5px; background: var(--old-bg); color: var(--old); font-size: 11px; font-weight: 600; }
  /* Comments: the open count is quiet; an accent pill only for agent replies you have not seen. */
  .cbtn { gap: 7px !important; }
  .cbtn > svg { color: var(--soft); }
  .cbtn .n { color: var(--muted); font-weight: 500; font-variant-numeric: tabular-nums; }
  .cbtn .n.new { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 9px; background: var(--accent); color: var(--on-accent); font-size: 11px; font-weight: 600; }
  .cbtn .n[hidden] { display: none; }
  /* agents on this exhibit: logos and a live dot, or the last one greyed with when */
  #achip { display: inline-flex; align-items: center; }
  #achip .sep { flex: none; width: 1px; height: 16px; margin: 0 4px; background: var(--hair2); }
  .achip { gap: 6px !important; padding: 0 7px !important; }
  .achip .alogos { display: inline-flex; }
  .achip .alogos .av + .av { margin-left: -5px; box-shadow: 0 0 0 1.5px var(--isle-bg), 0 0 0 2px var(--hair); }
  .achip:not(.on) .alogos { filter: grayscale(1); opacity: 0.55; }
  .achip.none .alogos .av { background: transparent; box-shadow: none; color: var(--muted); }
  .achip .when { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .achip .dot { width: 6px; height: 6px; box-shadow: none; }
  .amenu { width: 300px; padding: 6px; }
  .amenu .arow { display: flex; align-items: center; gap: 10px; padding: 7px 8px; }
  .amenu .arow .at { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .amenu .arow .at b { font-weight: 600; }
  .amenu .arow .at span { color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .amenu .arow.gone .av { filter: grayscale(1); opacity: 0.6; }
  .amenu .arow .dot { width: 6px; height: 6px; box-shadow: none; }
  /* Reconnect reads as a menu action, not a primary button: an icon, the verb, and what it does. */
  .amenu .abtn { color: var(--accent); font-weight: 500; }
  .amenu .abtn svg { color: var(--accent); }
  .amenu .abtn .k { font-weight: 400; }
  .amenu .anote { margin-top: -4px; padding: 0 10px 6px 38px; color: var(--muted); font-size: 12px; line-height: 1.4; }
  .amenu .abtn:disabled, .amenu .astart:disabled { opacity: 0.5; cursor: default; }
  .amenu .astartnote { margin: 0; padding: 0 10px 8px; white-space: normal; }
  .amenu .astart .av { flex: none; }
  .amenu .astart > svg { flex: none; width: 16px; color: var(--soft); }
  .amenu .astart .al { flex: 1; }
  .amenu .awatch { height: auto !important; padding: 8px 10px !important; white-space: normal !important; align-items: center; }
  .amenu .awatch[aria-checked="true"] { background: none; }
  .amenu .awatch[aria-checked="true"]:hover { background: var(--hover); }
  .amenu .awatch > span:first-child { display: flex; flex-direction: column; gap: 1px; }
  .amenu .awatch b { font-weight: 500; }
  .amenu .awatch .sub { color: var(--muted); font-size: 12px; line-height: 1.35; }
  .achip[aria-expanded="true"]::after { display: none; }
  .amenu .tgl { flex: none; position: relative; width: 28px; height: 16px; border-radius: 8px; background: var(--track); box-shadow: inset 0 0 0 1px var(--hair2); transition: background-color 160ms var(--fade); }
  .amenu .tgl::after { content: ""; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgb(0 0 0 / 25%); transition: transform 180ms var(--move); }
  .amenu [aria-checked="true"] .tgl { background: var(--accent); box-shadow: none; }
  .amenu [aria-checked="true"] .tgl::after { transform: translateX(12px); }
  .amenu .arow { flex-wrap: wrap; }
  .amenu .arow.off .av { filter: grayscale(1); opacity: 0.6; }
  .amenu .arow .awrong { flex-basis: 100%; display: flex; gap: 8px; align-items: flex-start; margin: 6px 0 2px; padding: 8px 10px; border-radius: 8px; background: var(--warn-soft); font-size: 12px; line-height: 1.45; color: var(--fg); }
  .amenu .arow .awrong svg { flex: none; width: 14px; height: 14px; margin-top: 1px; color: var(--warn); }
  .amenu .arow .awrong b { font-weight: 600; }
  .amenu .arow .awrong { box-sizing: border-box; max-width: 100%; }
  .amenu .arow .awrong > span { flex: 1; min-width: 0; white-space: normal; }
  .amenu .arow .alink { border: 0; padding: 0; background: none; color: var(--accent); font: inherit; cursor: pointer; }
  .amenu .arow .aprof { margin-left: 6px; padding: 0 6px; border-radius: 99px; background: var(--accent-soft); color: var(--accent); font-size: 11px; font-weight: 600; }
  .amenu .arow .own { margin-left: 6px; padding: 0 5px; border-radius: 4px; background: var(--hover); color: var(--soft); font-size: 11px; font-weight: 500; }
  .amenu .aacts { flex-basis: 100%; display: flex; gap: 0; padding-left: 28px; margin-top: -2px; }
  .amenu .aacts button { height: 24px; padding: 0 6px; border-radius: 6px; color: var(--soft); font-size: 12px; font-weight: 500; }
  .amenu .aacts button:hover { color: var(--fg); }
  .amenu .aacts button.warn { color: var(--danger, #d1242f); }
  .amenu .aowner .k { display: inline-flex; align-items: center; gap: 6px; }
  .amenu .aown { position: relative; display: flex; flex-direction: column; }
  .amenu .aowner .chv { display: inline-flex; color: var(--muted); transition: transform 160ms var(--move); }
  .amenu .aowner[aria-expanded="true"] .chv { transform: rotate(180deg); }
  .amenu .opop { position: absolute; top: calc(100% + 2px); right: 0; width: 220px; padding: 4px; background: var(--panel); border-radius: 10px; box-shadow: var(--pop); display: flex; flex-direction: column; z-index: 8; }
  .amenu .opick { padding-left: 10px !important; }
  .amenu .opick > .av, .mention-pick button > .av, .amenu .aowner .av { flex: none !important; overflow: visible !important; }
  .amenu .opick > span:nth-child(2), .mention-pick button > span:nth-child(2) { flex: 1; }
  .amenu .opick > .dot, .mention-pick button > .dot { flex: none; width: 6px; height: 6px; margin-left: auto; }
  .amenu .opick > .k { flex: none; color: var(--muted); font-size: 11px; white-space: nowrap; }
  /* @mention picker above the comment box, and mentions in comments */
  .mention-pick { position: absolute; left: 0; bottom: calc(100% + 6px); min-width: 180px; padding: 4px; background: var(--panel); border-radius: 10px; box-shadow: var(--pop); display: flex; flex-direction: column; z-index: 8; }
  .mention-pick button { display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 8px; border: 0; border-radius: 6px; background: none; text-align: left; white-space: nowrap; }
  .mention-pick button[aria-selected="true"] { background: var(--hover); }
  .mention-pick .dot { margin-left: auto; width: 6px; height: 6px; box-shadow: none; }
  .mention-pick .k { margin-left: auto; color: var(--muted); font-size: 12px; }
  .mt .at-agent { color: var(--accent); font-weight: 500; }
  @keyframes live { 0% { transform: scale(.4); opacity: .35; } 70% { transform: scale(1); opacity: 0; } 100% { opacity: 0; } }
  /* The dock: what the pointer does, one mode at a time. One thumb glides to the active mode. */
  .dock { position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 2px; height: 44px; padding: 4px; border-radius: 16px; background: var(--isle-bg); box-shadow: var(--isle); white-space: nowrap; }
  .dock .m { position: relative; z-index: 1; display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 11px; background: transparent; color: var(--soft); cursor: default; transition: color 200ms var(--fade), background-color 180ms var(--fade), transform 90ms var(--fade); }
  .dock .m:hover { background: var(--tint); color: var(--fg); transition-duration: 70ms; }
  .dock .m:active { transform: scale(.94); }
  .dock .m[aria-pressed="true"], .dock .m[aria-pressed="true"]:hover { color: var(--on-ink); background: transparent; }
  .dock .m:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--isle-bg), 0 0 0 3.5px var(--accent); }
  .dock .thumb { position: absolute; left: 4px; top: 4px; width: 36px; height: 36px; border-radius: 11px; background: var(--ink); box-shadow: 0 1px 2px rgb(0 0 0 / 12%); transition: transform 320ms var(--move), background-color 240ms var(--fade), opacity 160ms var(--fade); }
  .dock .thumb.c { background: var(--accent); }
  .dock.bar { gap: 4px; padding: 4px 4px 4px 14px; }
  .dock .lbl { margin-right: 6px; color: var(--muted); font-size: 12.5px; }
  .dock .lbl.warn { color: var(--del-fg); }
  .dock .tb { display: inline-flex; align-items: center; height: 36px; padding: 0 12px; border: 0; border-radius: 11px; background: transparent; color: var(--fg); font-weight: 500; cursor: default; transition: background-color 180ms var(--fade), transform 90ms var(--fade); }
  .dock .tb:hover { background: var(--tint); transition-duration: 70ms; }
  .dock .tb:active { transform: scale(.96); }
  .pb { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 14px; border: 0; border-radius: 11px; background: var(--ink); color: var(--on-ink); font-weight: 600; white-space: nowrap; cursor: default; transition: opacity 160ms var(--fade), transform 90ms var(--fade); }
  .pb:hover { opacity: .88; }
  .pb:active { transform: scale(.97); }
  .pb:disabled { opacity: .28; transform: none; }
  .pb .k { opacity: .6; font-weight: 500; font-size: 12px; }
  .dock button:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--isle-bg), 0 0 0 3.5px var(--accent); }
  /* Tooltips on the bottom islands open upward. */
  [data-tip].tip-up::after { top: auto; bottom: calc(100% + 8px); transform: translate(-50%, 3px); }
  [data-tip].tip-up:hover::after { transform: translate(-50%, 0); }
  [data-tip].tip-up.tip-end::after { transform: translate(0, 3px); }
  [data-tip].tip-up.tip-end:hover::after { transform: none; }
  .isles .menu { top: 40px; }
  .isles .menu.up { top: auto; bottom: 40px; }
  /* Documents sit on a sheet under the top islands and scroll; diagrams and models run edge to edge. */
  .stage { flex: 1; min-width: 0; display: flex; justify-content: center; background: var(--bg); transition: padding-right 320ms var(--move); }
  .stage.sheet { padding: 56px 12px 0; }
  .stage.sheet iframe.page { border-radius: 12px 12px 0 0; box-shadow: 0 0 0 0.5px var(--hair); }
  .body.fbon > .stage { padding-right: 344px; }
  .body.hist { padding-top: 56px; background: var(--panel); }
  /* a Markdown page saving as you type */
  .pwstat { display: inline-flex; align-items: center; gap: 7px; padding: 0 8px; height: 28px; font-size: 12.5px; color: var(--muted); }
  .pwstat i { width: 6px; height: 6px; border-radius: 50%; background: var(--hair); box-shadow: inset 0 0 0 1px var(--muted); opacity: .6; }
  .pwstat.saving i { background: var(--pick); box-shadow: none; opacity: 1; animation: pwpulse 1s ease-in-out infinite; }
  .pwstat.error { color: var(--warn); }
  .pwstat[hidden] { display: none; }
  .isl:has(> .pwstat[hidden]:only-child) { display: none; }
  .pwstat.error i { background: var(--warn); box-shadow: none; opacity: 1; }
  @keyframes pwpulse { 50% { opacity: .35; } }
  /* editing an exhibit's source by hand */
  .editor { flex: 1; min-width: 0; display: flex; gap: 12px; padding: 56px 12px 0; background: var(--bg); }
  .editor textarea { flex: 0 0 46%; min-width: 0; box-sizing: border-box; margin: 0; padding: 16px 18px 88px; border: 0; border-radius: 12px 12px 0 0; box-shadow: 0 0 0 0.5px var(--hair); resize: none; outline: none; background: var(--panel); color: var(--fg); font: 13px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace; tab-size: 2; }
  .editor .stage { padding: 0; background: none; }
  .editor .grid { flex: 1; min-width: 0; overflow: auto; padding: 0 0 88px; border-radius: 12px 12px 0 0; box-shadow: 0 0 0 0.5px var(--hair); background: var(--panel); }
  .grid table { border-collapse: collapse; font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; font-variant-numeric: tabular-nums; }
  .grid th, .grid td { border-bottom: 1px solid var(--line); padding: 0; text-align: left; white-space: nowrap; }
  .grid thead th { position: sticky; top: 0; z-index: 1; background: var(--panel); padding: 8px 10px; font-weight: 600; box-shadow: inset 0 -1px 0 var(--line); }
  .grid th.rn { width: 1%; padding: 0 10px; color: var(--faint); font-weight: 400; text-align: right; }
  .grid td input { box-sizing: border-box; width: 100%; min-width: 9em; margin: 0; padding: 7px 10px; border: 0; outline: none; background: transparent; color: var(--fg); font: inherit; }
  .grid td input:focus { background: var(--accent-soft); box-shadow: inset 0 0 0 1.5px var(--accent); }
  .grid td.rx, .grid th.rx { width: 1%; padding: 0 4px; }
  .grid td.rx .ib { opacity: 0; }
  .grid tr:hover td.rx .ib, .grid td.rx .ib:focus-visible { opacity: 1; }
  .grid .addrow { margin: 10px; display: inline-flex; align-items: center; gap: 6px; }
  .editor .stage iframe.page { border-radius: 12px 12px 0 0; box-shadow: 0 0 0 0.5px var(--hair); }
  .stage iframe.page { flex: 1 1 auto; width: 100%; }
  .stage.w-tablet iframe.page { flex: 0 1 820px; box-shadow: var(--ring); }
  .stage.w-phone iframe.page { flex: 0 1 390px; box-shadow: var(--ring); }
  /* A deck being presented: its frame covers the window (full screen where allowed) and shows one slide on black. */
  body.presenting #frame { position: fixed !important; left: 0; top: 0; width: 100vw !important; height: 100vh !important; max-width: none !important; z-index: 2147483000; background: #000; border-radius: 0 !important; box-shadow: none !important; }
  .tb.present { background: var(--ink); color: var(--on-ink); font-weight: 500; padding-left: 8px; }
  .tb.present:hover, .isles .tb.present:hover { background: var(--ink); color: var(--on-ink); opacity: .88; }
  .tb.present svg { color: var(--on-ink); }

  /* canvas */
  .cv { position: relative; flex: 1; min-width: 0; overflow: hidden; background: var(--bg); touch-action: none; -webkit-user-select: none; user-select: none; outline: none; }
  .cv.space, .cv.panning { cursor: grabbing; }
  /* Hold Z: drag a box to zoom to it (a click zooms in, ⌥-click out). */
  .cv.zoomkey, .cv.zoomkey * { cursor: zoom-in !important; }
  .cv.zoomkey.zoomout, .cv.zoomkey.zoomout * { cursor: zoom-out !important; }
  .cv.zoomkey iframe, .cv.zooming iframe { pointer-events: none; }
  .cv .zmarq { position: absolute; z-index: 7; pointer-events: none; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
  .cv.tool-comment .ab-hit, .cv.tool-play .ab-hit { display: none; }
  .cv.tool-play .ab-label { cursor: default; }
  /* A board that a prototype link just jumped to. */
  .ab.arrive .ab-body { animation: ab-arrive 900ms ease-out; }
  @keyframes ab-arrive { 0% { box-shadow: 0 0 0 calc(3px * var(--inv, 1)) var(--accent); } 100% { box-shadow: 0 1px 3px rgb(0 0 0 / 8%); } }
  .pv-pop { position: absolute; z-index: 6; }
  .cv-world { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
  /* Move only the dot background when panning. Inherited variables would restyle the entire canvas. */
  .cv { background-image: radial-gradient(circle, color-mix(in srgb, var(--fg) 13%, transparent) 0.75px, transparent 1.25px); background-size: 16px 16px; }
  .ab { position: absolute; }
  /* The name row sits over sticky notes (z-index 2, notes are 1), so a note never hides it. */
  .ab-label { position: absolute; left: 0; bottom: 100%; z-index: 2; padding: 0 0 calc(5px * var(--inv, 1) * var(--lk, 1)); font-size: calc(12px * var(--inv, 1) * var(--lk, 1)); line-height: calc(22px * var(--inv, 1) * var(--lk, 1)); color: var(--muted); white-space: nowrap; cursor: grab; transform-origin: 0 100%; max-width: calc(100% - (var(--tw, 0px) * var(--tk, 1) + 8px) * var(--inv, 1)); overflow: hidden; text-overflow: ellipsis; }
  /* A note under the name: the name becomes a small island, like the controls beside it. It keeps the
     row's gap below it, so a selected board's outline stays whole. */
  .ab.crowded > .ab-label { padding: 0 calc(7px * var(--inv, 1) * var(--lk, 1)); margin-bottom: calc(5px * var(--inv, 1) * var(--lk, 1)); border-radius: calc(7px * var(--inv, 1) * var(--lk, 1)); background: var(--isle-bg); box-shadow: 0 0 0 calc(0.5px * var(--inv, 1)) var(--hair2), 0 calc(2px * var(--inv, 1)) calc(8px * var(--inv, 1)) rgb(0 0 0 / 8%); }
  /* An interactive board's mark, before its name. */
  .ab-lv { display: inline-flex; vertical-align: -0.18em; margin-right: 0.35em; color: var(--faint); }
  .ab-lv svg { width: 1.1em; height: 1.1em; }
  .ab.live .ab-lv { color: var(--accent); }
  /* Board controls: a small island on the right of the name row, always visible, never over the board, over any sticky note.
     Drawn at screen size at any zoom (scaled by --inv), like the name. */
  .ab-tools { position: absolute; right: 0; bottom: 100%; margin-bottom: calc((5px * var(--lk, 1) + 11px * (var(--lk, 1) - var(--tk, 1))) * var(--inv, 1)); transform: scale(calc(var(--inv, 1) * var(--tk, 1))); transform-origin: 100% 100%; display: flex; align-items: center; gap: 1px; padding: 1px; border-radius: 8px; background: var(--isle-bg); box-shadow: 0 0 0 0.5px var(--hair2); white-space: nowrap; z-index: 4; }
  .ab > .ab-tools .abt { height: 20px; min-width: 20px; padding: 0 4px; border-radius: 6px; font-size: 11.5px; }
  .ab > .ab-tools .abt.txt { padding: 0 6px; }
  .ab > .ab-tools .abt svg { width: 13px; height: 13px; }
  .ab > .ab-tools .abseg { height: 20px; border-radius: 6px; }
  .ab > .ab-tools .abseg button { height: 18px; padding: 0 6px; border-radius: 5px; font-size: 11px; }
  .ab > .ab-tools .sep { height: 12px; margin: 0 2px; }
  .ab > .ab-tools .out { display: none; }
  .ab-tools .abi { display: contents; }
  .ab-tools .sep { flex: none; width: 1px; height: 14px; margin: 0 3px; background: var(--hair2); }
  .abt { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 24px; min-width: 24px; padding: 0 5px; border: 0; border-radius: 7px; background: transparent; color: var(--soft); font-size: 12px; font-weight: 500; cursor: default; transition: background-color 180ms var(--fade), color 180ms var(--fade), transform 90ms var(--fade); }
  .abt.txt { padding: 0 8px; }
  .abt:hover { background: var(--tint); color: var(--fg); transition-duration: 70ms; }
  .abt:active { background: var(--tint2); transform: scale(.94); }
  .abt:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--accent); }
  .abt.on { color: var(--accent); background: var(--accent-soft); }
  .abt:disabled { opacity: .35; background: transparent; transform: none; }
  .abseg { display: inline-flex; height: 24px; padding: 1px; gap: 1px; border-radius: 7px; }
  .abseg button { height: 22px; padding: 0 7px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font-size: 11.5px; font-weight: 500; cursor: default; transition: background-color 180ms var(--fade), color 160ms var(--fade); }
  .abseg button:hover { color: var(--fg); }
  .abseg button[aria-pressed="true"] { background: var(--tint2); color: var(--fg); }
  .abseg button:disabled { opacity: .35; }
  .abmore { position: relative; display: none; }
  .abmore.has, .ab.tight .abmore { display: inline-flex; }
  .ab.tight .ab-tools .abi { display: none; }
  .abm { position: absolute; top: calc(100% + 6px); right: -2px; min-width: 180px; padding: 4px; border-radius: 10px; background: var(--isle-bg); box-shadow: var(--pop); z-index: 9; }
  .abm button { display: flex; width: 100%; align-items: center; gap: 8px; height: 30px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--fg); font-size: 13px; text-align: left; cursor: default; }
  .abm button:hover { background: var(--tint); }
  .abm button:disabled { opacity: .4; }
  .abm button svg, .abm button i { width: 14px; height: 14px; flex: none; color: var(--muted); }
  .abm button.on svg { color: var(--accent); }
  .abm .abm-h { padding: 6px 8px 2px; font-size: 11.5px; color: var(--faint); }
  .abm hr { border: 0; height: 1px; margin: 4px 6px; background: var(--hair2); }
  .abm .fit { display: none; }
  .ab.tight .abm .fit { display: flex; }
  .ab.tight .abm hr.fit, .ab.tight .abm .abm-grp.fit { display: block; }
  /* Expand: the canvas zooms to one board and hides the rest. */
  .cv.focusing .ab:not(.focus), .cv.focusing .pf, .cv.focusing .slot, .cv.focusing .acur, .cv.focusing #wpins, .cv.focusing .ab.focus .ab-label, .cv.focusing .ab.focus .ab-tools { visibility: hidden; }
  .cv.focusing .isl.tl, .cv.focusing .isl.tc { visibility: hidden; }
  /* Expand is a focus mode: no zoom, and the mode dock only for a board people use. */
  .cv.focusing .isl.br, .cv.focusing:not(.fx-int) .dock:not(.bar) { visibility: hidden; }
  .cv.focusing .ab.focus .ab-body { outline: none; box-shadow: 0 0 0 0.5px var(--hair2), 0 8px 30px rgb(0 0 0 / 10%); }
  .fxbar { position: absolute; inset: 0 0 auto 0; height: 0; z-index: 9; }
  .fxbar .isl { top: 10px; }
  .fxbar .fx-l { left: 12px; }
  .fxbar .fx-r { left: 50%; transform: translateX(-50%); }
  .fxbar .ib { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; border-radius: 8px; background: transparent; color: var(--soft); cursor: default; }
  .fxbar .ib:hover { background: var(--tint); color: var(--fg); }
  /* Fixed widths so prev/next stay put while stepping through boards; long names end in an ellipsis. */
  .fxbar .fx-name { flex: none; box-sizing: border-box; width: 208px; padding: 0 8px 0 4px; font-size: 13px; font-weight: 600; color: var(--fg); overflow: hidden; text-overflow: ellipsis; }
  .fxbar .fx-n { flex: none; width: 56px; text-align: center; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .fxbar .ab-tools.in { position: static; transform: none; margin: 0; padding: 0; box-shadow: none; background: transparent; }
  .fxbar .segs { display: inline-flex; padding: 2px; border-radius: 9px; background: var(--track); }
  .fxbar .segs button { display: inline-flex; align-items: center; height: 24px; line-height: 1; padding: 0 10px; border: 0; border-radius: 7px; background: transparent; color: var(--muted); font-size: 12.5px; font-weight: 500; cursor: default; }
  /* All three islands of the Expand bar share one shape: 36px tall, 28px controls, 4px inset. */
  .fxbar .isl { box-sizing: border-box; height: 36px; padding: 0 4px; border-radius: 12px; }
  .fxbar .ab-tools.in { display: inline-flex; align-items: center; height: 28px; gap: 2px; }
  .fxbar .abt { height: 28px; min-width: 28px; border-radius: 8px; }
  .fxbar .abseg { height: 28px; padding: 2px; border-radius: 9px; background: var(--track); }
  .fxbar .abseg button { display: inline-flex; align-items: center; height: 24px; line-height: 1; padding: 0 10px; border-radius: 7px; font-size: 12.5px; }
  .fxbar .abseg button[aria-pressed="true"] { background: var(--thumb); color: var(--fg); box-shadow: var(--thumb-ring); }
  .fxbar .segs button[aria-pressed="true"] { background: var(--thumb); color: var(--fg); box-shadow: var(--thumb-ring); }
  .cv.tool-comment .ab-label { cursor: default; }
  .ab.sel .ab-label, .ab.live .ab-label { color: var(--accent); font-weight: 600; }
  .ab-body { position: absolute; inset: 0; background: #fff; border-radius: 4px; box-shadow: 0 1px 3px rgb(0 0 0 / 8%); overflow: hidden; }
  /* Live boards (a route of the running app): a status dot before the name, the route after it, a word only when it isn't fine. */
  .lvb-dot { display: inline-block; width: 0.5em; height: 0.5em; border-radius: 50%; background: #1f9d55; margin-right: 0.5em; vertical-align: 0.08em; }
  .lvb-dot.s-starting { background: #d29a1c; animation: lvb-blink 1.1s ease-in-out infinite; }
  .lvb-dot.s-down, .lvb-dot.s-wait { background: var(--faint); }
  .lvb-dot.s-err { background: #d23c4f; }
  .lvb-word.err { color: #c0283c; }
  .lvb-fix { display: inline-flex; align-items: center; height: 1.6em; margin-left: 0.6em; padding: 0 0.6em; border: 0; border-radius: 0.5em; background: var(--fg); color: var(--bg); font: inherit; font-size: 0.92em; font-weight: 600; vertical-align: 0.05em; cursor: pointer; pointer-events: auto; }
  .lvb-route { color: var(--faint); margin-left: 0.6em; font-weight: 400; }
  .lvb-word { color: var(--muted); margin-left: 0.6em; font-weight: 500; }
  @keyframes lvb-blink { 50% { opacity: .35; } }
  .ab.lvb-off iframe { filter: grayscale(1); opacity: .35; }
  .lvb-ov { position: absolute; inset: 0; display: none; align-items: center; justify-content: center; pointer-events: none; container-type: size; }
  .ab.lvb-off .lvb-ov { display: flex; }
  .lvb-card { pointer-events: auto; transform: scale(var(--inv, 1)); display: flex; flex-direction: column; align-items: center; gap: 6px; box-sizing: border-box; max-width: min(360px, calc(100cqw / var(--inv, 1) - 24px)); max-height: calc(100cqh / var(--inv, 1) - 24px); overflow: hidden; padding: 22px 26px 20px; border-radius: 16px; background: var(--panel); color: var(--fg); box-shadow: 0 0 0 0.5px var(--line), 0 8px 24px rgb(0 0 0 / 12%); text-align: center; font-size: 13px; }
  .lvb-card b { font-size: 15px; font-weight: 600; }
  .lvb-card span { color: var(--muted); }
  .lvb-card code { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .lvb-card button { margin-top: 8px; height: 32px; padding: 0 14px; border: 0; border-radius: 9px; background: var(--fg); color: var(--bg); font: inherit; font-weight: 600; cursor: pointer; }
  .lvb-card pre { margin: 8px 0 0; max-width: 100%; max-height: 120px; overflow: hidden; text-align: left; font: 11px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--muted); white-space: pre-wrap; word-break: break-all; }
  .lvb-spin { width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--line); border-top-color: var(--accent); animation: lvb-spin .8s linear infinite; }
  @keyframes lvb-spin { to { transform: rotate(360deg); } }
  /* The selected (or live) board's ring is chrome: drawn over sticky notes on the board, like its name and controls. */
  .ab.sel::after, .ab.live::after { content: ''; position: absolute; inset: calc(-2px * var(--inv, 1)); z-index: 2; border: calc(2px * var(--inv, 1)) solid var(--accent); border-radius: calc(4px + 2px * var(--inv, 1)); pointer-events: none; }
  .ab.live::after { border-style: dashed; }
  .cv.focusing .ab.focus::after { display: none; }
  .ab iframe { border: 0; width: 100%; height: 100%; display: block; }
  .ab-hit { position: absolute; inset: 0; }
  /* Sticky notes: over the boards, under pins, board names and board controls. Text scales with the canvas; their island stays screen size. */
  .nlayer { position: absolute; left: 0; top: 0; z-index: 1; }
  .nlayer.hide { display: none; }
  /* The note being worked on comes over the board names (not the board controls, which stay on top). */
  .nlayer:has(.sn-sel, .sn-editing, .sn-lift) { z-index: 3; }
  .snote { --nbg: #fbe7a1; --nink: #3b3214; position: absolute; box-sizing: border-box; min-height: 150px; padding: 14px 16px 34px; border-radius: 6px; background: color-mix(in srgb, var(--nbg) var(--note-mix, 100%), #000); color: var(--nink); box-shadow: 0 0 0 0.5px rgb(0 0 0 / 6%), 0 1px 1px rgb(0 0 0 / 5%), 0 8px 18px -8px rgb(0 0 0 / 24%); font: 450 15px/1.42 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; letter-spacing: -0.003em; cursor: default; transition: box-shadow 180ms var(--fade), transform 220ms var(--move), opacity 180ms var(--fade); }
  .snote[data-c="peach"] { --nbg: #f9d4bd; --nink: #43261a; }
  .snote[data-c="rose"] { --nbg: #f6cfdb; --nink: #42202b; }
  .snote[data-c="sage"] { --nbg: #d2e7cf; --nink: #1f3320; }
  .snote[data-c="sky"] { --nbg: #cfe0f5; --nink: #1b2c42; }
  .snote[data-c="lilac"] { --nbg: #e0d7f5; --nink: #2b2244; }
  .snote .sn-tx { outline: none; white-space: pre-wrap; overflow-wrap: anywhere; min-height: 1.42em; }
  .snote.sn-editing { cursor: text; }
  .snote.sn-editing .sn-tx { -webkit-user-select: text; user-select: text; }
  .snote.sn-editing .sn-tx:empty::before { content: "Write a note"; color: color-mix(in srgb, var(--nink) 42%, transparent); }
  .snote .sn-by { position: absolute; left: 16px; right: 12px; bottom: 10px; display: flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 500; color: color-mix(in srgb, var(--nink) 58%, transparent); white-space: nowrap; overflow: hidden; }
  .snote .sn-by span:last-child { overflow: hidden; text-overflow: ellipsis; }
  .snote .sn-by .av { width: 15px; height: 15px; font-size: 8.5px; box-shadow: none; }
  .snote .sn-by .av.av-person { background: color-mix(in srgb, var(--nink) 14%, transparent); color: var(--nink); }
  .snote .sn-by .av.av-agent { background: transparent; border-radius: 4px; }
  .snote .sn-by .av img, .snote .sn-by .av svg { width: 13px; height: 13px; }
  .snote.sn-sel { box-shadow: 0 0 0 calc(1.5px * var(--inv, 1)) var(--accent), 0 0 0 calc(4px * var(--inv, 1)) color-mix(in srgb, var(--accent) 18%, transparent), 0 8px 18px -8px rgb(0 0 0 / 24%); }
  .snote.sn-lift { transform: rotate(-1.2deg) scale(1.02); box-shadow: 0 0 0 0.5px rgb(0 0 0 / 6%), 0 22px 40px -14px rgb(0 0 0 / 38%); transition-duration: 160ms; }
  .snote.sn-enter { animation: sn-in 260ms var(--spring); }
  @keyframes sn-in { from { transform: scale(.86); opacity: 0; } to { transform: none; opacity: 1; } }
  .snote .sn-rs { position: absolute; right: calc(-5px * var(--inv, 1)); bottom: calc(-5px * var(--inv, 1)); width: calc(10px * var(--inv, 1)); height: calc(10px * var(--inv, 1)); border-radius: 50%; background: #fff; box-shadow: 0 0 0 calc(1.5px * var(--inv, 1)) var(--accent); cursor: nwse-resize; display: none; }
  .snote.sn-sel:not(.editing) .sn-rs { display: block; }
  .cv.tool-play .snote { opacity: .35; pointer-events: none; }
  .cv.tool-comment .snote { pointer-events: none; }
  .cv.tool-note { cursor: crosshair; }
  .cv.tool-note .ab-label { cursor: crosshair; }
  .cv.dragging .snote { pointer-events: none; }
  .cv.focusing .nlayer { visibility: hidden; }
  .ab.ndrop .ab-body { box-shadow: 0 0 0 calc(2px * var(--inv, 1)) var(--accent), 0 1px 3px rgb(0 0 0 / 8%); }
  .ab-nc { display: inline-flex; align-items: center; gap: 0.3em; margin-left: 0.55em; color: var(--faint); font-weight: 400; font-variant-numeric: tabular-nums; }
  .ab-nc i { width: 0.7em; height: 0.7em; border-radius: 0.18em; background: #f1d77a; }
  /* The selected note's island: colors, where it lives, ask, delete. */
  .snbar { position: absolute; left: 50%; bottom: 100%; margin-bottom: calc(10px * var(--inv, 1)); transform: translateX(-50%) scale(var(--inv, 1)); transform-origin: 50% 100%; display: flex; align-items: center; gap: 2px; height: 36px; padding: 0 4px; border-radius: 12px; background: var(--isle-bg); box-shadow: var(--isle); white-space: nowrap; color: var(--soft); font: 500 13px/1 ui-sans-serif, system-ui, -apple-system, sans-serif; letter-spacing: normal; z-index: 2; cursor: default; }
  .snbar .sndot { width: 26px; height: 26px; padding: 0; border: 0; border-radius: 8px; background: transparent; display: inline-flex; align-items: center; justify-content: center; cursor: default; position: relative; }
  .snbar .sndot i { width: 16px; height: 16px; border-radius: 50%; box-shadow: inset 0 0 0 0.5px rgb(0 0 0 / 14%); transition: transform 160ms var(--spring); }
  .snbar .sndot:hover i { transform: scale(1.12); }
  .snbar .sndot[aria-pressed="true"] i { box-shadow: inset 0 0 0 0.5px rgb(0 0 0 / 14%), 0 0 0 2px var(--isle-bg), 0 0 0 3.5px var(--fg); }
  .snbar .sep { flex: none; width: 1px; height: 16px; margin: 0 4px; background: var(--hair2); }
  .snbar .ib { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--soft); cursor: default; transition: background-color 180ms var(--fade), color 180ms var(--fade); }
  .snbar .ib:hover { background: var(--tint); color: var(--fg); transition-duration: 70ms; }
  .snbar .sndel:hover { color: var(--del-fg); }
  .snbar .snon { position: relative; display: inline-flex; align-items: center; gap: 5px; padding: 0 6px 0 4px; color: var(--muted); font-size: 12px; font-weight: 400; }
  .snbar .snon b { color: var(--fg); font-weight: 600; }
  /* A note being dragged, or an old version: no island. */
  .snote.sn-lift .snbar { display: none; }
  /* Pictures on a Board (screenshots, references): under the boards' labels and the notes. Their island stays screen size. */
  .ilayer { position: absolute; left: 0; top: 0; z-index: 0; }
  .cimg { position: absolute; box-sizing: border-box; border-radius: 3px; background: transparent; box-shadow: 0 0 0 0.5px rgb(0 0 0 / 8%), 0 1px 3px rgb(0 0 0 / 8%); cursor: default; transition: box-shadow 160ms var(--fade), opacity 180ms var(--fade); }
  .cimg img { display: block; width: 100%; height: 100%; border-radius: inherit; -webkit-user-drag: none; user-select: none; -webkit-user-select: none; pointer-events: none; }
  .cimg.ci-sel { box-shadow: 0 0 0 calc(1.5px * var(--inv, 1)) var(--accent), 0 0 0 calc(4px * var(--inv, 1)) color-mix(in srgb, var(--accent) 18%, transparent); }
  .cimg.ci-sel, .cimg.ci-lift { z-index: 1; }
  .cimg.ci-lift { box-shadow: 0 0 0 0.5px rgb(0 0 0 / 8%), 0 22px 40px -14px rgb(0 0 0 / 38%); }
  /* Saving: the picture waits under frosted vellum with the drafting glow (the Loom) drifting over it, then clears. */
  .cimg img { transition: opacity 520ms var(--fade), filter 620ms var(--fade); }
  .cimg.ci-saving img { opacity: .5; filter: blur(calc(10px * var(--inv, 1))) saturate(.7); }
  .ci-glow { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; pointer-events: none; opacity: 0; transition: opacity 520ms var(--fade); background: color-mix(in srgb, var(--panel) 40%, transparent); }
  .ci-glow::before { content: ''; position: absolute; inset: 0; z-index: 2; border-radius: inherit; background: radial-gradient(120% 90% at 50% 0%, rgb(255 255 255 / 42%), transparent 60%); box-shadow: inset 0 0 0 calc(1px * var(--inv, 1)) rgb(255 255 255 / 55%); }
  .cimg.ci-saving .ci-glow { opacity: 1; transition-duration: 160ms; }
  .cimg.ci-saving { overflow: hidden; }
  .ci-glow .loom { opacity: 1; filter: blur(30px) saturate(1.5); }
  .cimg.ci-enter { animation: sn-in 260ms var(--spring); }
  .cimg.ci-broken { background: var(--tint); }
  .cimg.ci-broken img { visibility: hidden; }
  .cimg.ci-broken::before { content: "Picture missing"; position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: calc(12px * var(--inv, 1)); }
  .cimg .ci-rs { position: absolute; right: calc(-5px * var(--inv, 1)); bottom: calc(-5px * var(--inv, 1)); width: calc(10px * var(--inv, 1)); height: calc(10px * var(--inv, 1)); border-radius: 50%; background: #fff; box-shadow: 0 0 0 calc(1.5px * var(--inv, 1)) var(--accent); cursor: nwse-resize; display: none; }
  .cimg.ci-sel .ci-rs { display: block; }
  .cimg .ci-box { position: absolute; border: calc(1.5px * var(--inv, 1)) solid var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); border-radius: calc(2px * var(--inv, 1)); pointer-events: none; }
  .cv.tool-comment .cimg { cursor: crosshair; }
  .cv.tool-play .cimg { pointer-events: none; }
  .cv.focusing .ilayer { visibility: hidden; }
  .cimg.ci-lift .cibar { display: none; }
  .cibar { position: absolute; left: 50%; bottom: 100%; margin-bottom: calc(10px * var(--inv, 1)); transform: translateX(-50%) scale(var(--inv, 1)); transform-origin: 50% 100%; display: flex; align-items: center; gap: 2px; height: 36px; padding: 0 4px; border-radius: 12px; background: var(--isle-bg); box-shadow: var(--isle); white-space: nowrap; color: var(--soft); font: 500 13px/1 ui-sans-serif, system-ui, -apple-system, sans-serif; z-index: 2; cursor: default; }
  .cibar .ciname { max-width: 220px; overflow: hidden; text-overflow: ellipsis; padding: 0 8px 0 6px; color: var(--fg); font-size: 12.5px; }
  .cibar .ciname span { color: var(--muted); font-weight: 400; }
  .cibar .sep { flex: none; width: 1px; height: 16px; margin: 0 4px; background: var(--hair2); }
  .cibar .ib { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--soft); cursor: default; transition: background-color 180ms var(--fade), color 180ms var(--fade); }
  .cibar .ib:hover { background: var(--tint); color: var(--fg); transition-duration: 70ms; }
  .cibar .cidel:hover { color: var(--del-fg); }
  /* Files dragged over the canvas: it says where they will go. */
  .cv.idrop::after { content: "Drop to put it on the board"; position: absolute; left: 50%; top: 14px; transform: translateX(-50%); height: 32px; padding: 0 14px; display: flex; align-items: center; border-radius: 10px; background: var(--isle-bg); box-shadow: var(--isle); color: var(--fg); font-size: 12.5px; font-weight: 500; pointer-events: none; z-index: 6; }
  .cv.idrop { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--accent) 55%, transparent); }
  /* A new comment on a picture shows what the agent will get. */
  .cishot { margin: 2px 2px 8px; border-radius: 8px; overflow: hidden; background: var(--tint); }
  .cishot img { display: block; max-width: 100%; max-height: 140px; margin: 0 auto; }
  .cishot span { display: block; padding: 6px 8px; font-size: 11.5px; color: var(--muted); }
  /* Pins are UI, not board content: they sit outside .ab-body so its overflow clip can't cut them, and above every board. */
  .pins { position: absolute; inset: 0; z-index: 3; pointer-events: none; }
  .pins .pin { pointer-events: auto; }
  /* Comment mode's hover outline. The frame reports the element's box; it is drawn here so the line stays 1.5px on screen at any zoom. */
  .hl { position: absolute; box-sizing: border-box; pointer-events: none; z-index: 2; border: calc(1.5px * var(--inv, 1)) solid var(--accent); border-radius: calc(4px * var(--inv, 1)); background: rgb(79 91 213 / 6%); opacity: 0; transition: opacity 120ms, left 90ms ease-out, top 90ms ease-out, width 90ms ease-out, height 90ms ease-out; }
  .hl.on { opacity: 1; }
  .hl.snap { transition: opacity 120ms; }
  .ab.live .ab-hit { display: none; }
  /* A static artboard is a picture of a screen, and a board with nothing to press doesn't need
     clicks: neither takes them, even in Interact. */
  .cv.tool-play .ab.static .ab-hit, .cv.tool-play .ab.inert .ab-hit { display: block; cursor: default; }
  .cv.panning iframe, .cv.dragging iframe { pointer-events: none; }
  .pin { position: absolute; width: 28px; height: 28px; margin: -28px 0 0 0; padding: 0; border: 2px solid #fff; border-radius: 50% 50% 50% 0; background: var(--accent); color: #fff; font-size: 12px; font-weight: 600; line-height: 24px; text-align: center; transform: scale(var(--inv, 1)); transform-origin: 0 100%; box-shadow: 0 2px 6px rgb(0 0 0 / 18%); z-index: 2; }
  .pin.addressed { background: var(--live); }
  .pin.resolved { background: var(--done); }
  .pin.on { transform: scale(calc(var(--inv, 1) * 1.15)); }
  /* A done comment whose thread is open in the sidebar: shown faintly so you can see where it was. */
  .pin.ghost { opacity: 0.5; pointer-events: none; box-shadow: none; animation: pin-ghost 220ms var(--fade); }
  @keyframes pin-ghost { from { opacity: 0; } }
  /* ---- new artboards an agent is drafting (plans). Atmospheric Loom: light currents under frosted vellum, no fake progress. */
  .wpins { position: absolute; left: 0; top: 0; width: 0; height: 0; z-index: 4; }
  .wpins .pin { pointer-events: auto; }
  .pf { position: absolute; pointer-events: none; transition: left 440ms var(--move), top 440ms var(--move), width 440ms var(--move), height 440ms var(--move), opacity 220ms var(--fade), transform 220ms var(--fade); }
  .pf.enter { animation: pf-in 360ms var(--spring) both; animation-delay: var(--stagger, 0ms); }
  @keyframes pf-in { from { opacity: 0; transform: scale(.94); } }
  .pf.gone { opacity: 0; transform: scale(.98); }
  .pf-label { position: absolute; left: 0; bottom: 100%; padding-bottom: calc(6px * var(--inv, 1)); display: flex; align-items: center; gap: calc(6px * var(--inv, 1)); font-size: calc(12px * var(--inv, 1)); color: var(--faint); white-space: nowrap; }
  .pf-label .who { flex: none; display: inline-flex; align-items: center; justify-content: center; width: calc(14px * var(--inv, 1)); height: calc(14px * var(--inv, 1)); border-radius: calc(4px * var(--inv, 1)); background: #fff; box-shadow: 0 0 0 0.5px var(--hair); }
  .pf-label .who img { width: 70%; height: 70%; }
  .pf-body { position: absolute; inset: 0; overflow: hidden; border-radius: 4px; background: color-mix(in srgb, var(--panel) 88%, var(--bg)); box-shadow: inset 0 0 0 calc(1px * var(--inv, 1)) var(--hair); }
  .pf-body::before { content: ''; position: absolute; inset: 0; z-index: 2; pointer-events: none; border-radius: inherit; background: radial-gradient(120% 90% at 50% 0%, rgb(255 255 255 / 42%), transparent 60%), radial-gradient(100% 80% at 50% 100%, rgb(0 0 0 / 2%), transparent 65%); box-shadow: inset 0 0 0 calc(1px * var(--inv, 1)) rgb(255 255 255 / 55%); }
  .loom { position: absolute; inset: -32%; z-index: 1; filter: blur(34px) saturate(1.25); opacity: .92; pointer-events: none; }
  .loom-orb { position: absolute; border-radius: 50%; will-change: transform, opacity; animation-delay: var(--phase, 0ms); }
  .loom-orb.o1 { width: 66%; height: 60%; top: 4%; left: 4%; background: radial-gradient(circle at 45% 45%, color-mix(in srgb, #818cf8 38%, transparent) 0%, color-mix(in srgb, #c084fc 14%, transparent) 46%, transparent 72%); animation: loom-drift-1 6.4s cubic-bezier(.45, .05, .35, 1) infinite; }
  .loom-orb.o2 { width: 62%; height: 64%; bottom: 2%; right: 2%; background: radial-gradient(circle at 50% 50%, color-mix(in srgb, #f472b6 26%, transparent) 0%, color-mix(in srgb, #fbbf24 14%, transparent) 46%, transparent 70%); animation: loom-drift-2 8.2s cubic-bezier(.45, .05, .35, 1) infinite; }
  .loom-orb.o3 { width: 54%; height: 50%; top: 28%; left: 22%; background: radial-gradient(circle at 50% 50%, color-mix(in srgb, #2dd4bf 26%, transparent) 0%, color-mix(in srgb, #38bdf8 10%, transparent) 46%, transparent 70%); animation: loom-drift-3 9.7s cubic-bezier(.45, .05, .35, 1) infinite; }
  @keyframes loom-drift-1 { 0%, 100% { transform: translate(0%, 0%) scale(1, .94) rotate(0deg); opacity: .78; } 35% { transform: translate(34%, 18%) scale(1.16, 1.02) rotate(14deg); opacity: 1; } 70% { transform: translate(14%, 36%) scale(.92, 1.14) rotate(-8deg); opacity: .85; } }
  @keyframes loom-drift-2 { 0%, 100% { transform: translate(0%, 0%) scale(1.06, .96) rotate(0deg); opacity: .82; } 38% { transform: translate(-36%, -16%) scale(.9, 1.15) rotate(-16deg); opacity: 1; } 72% { transform: translate(-18%, -34%) scale(1.14, .94) rotate(10deg); opacity: .76; } }
  @keyframes loom-drift-3 { 0%, 100% { transform: translate(-6%, 8%) scale(.92, 1.08) rotate(0deg); opacity: .68; } 42% { transform: translate(24%, -26%) scale(1.18, .92) rotate(18deg); opacity: .98; } 76% { transform: translate(-22%, -8%) scale(1.04, 1.14) rotate(-12deg); opacity: .78; } }
  /* No word from the agent for a while: the light slows and greys. */
  .pf.stall .loom { filter: blur(34px) grayscale(1); opacity: .45; }
  .pf.stall .loom-orb { animation-duration: 18s; }
  /* A frame the agent couldn't draft keeps its place and offers Retry. */
  .pf.failed { pointer-events: auto; }
  .pf.failed .pf-body { background: var(--ghost); box-shadow: none; outline: calc(1px * var(--inv, 1)) dashed var(--done); outline-offset: calc(-1px * var(--inv, 1)); }
  .pf.failed .pf-body::before, .pf.failed .loom { display: none; }
  .pf-fail { position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(6px * var(--inv, 1)); padding: calc(12px * var(--inv, 1)); font-size: calc(12px * var(--inv, 1)); color: var(--muted); text-align: center; animation: pf-reveal 300ms var(--fade) both; }
  .pf-fail b { color: var(--fg); font-weight: 600; font-size: calc(13px * var(--inv, 1)); }
  .pf-fail .row { display: flex; gap: calc(6px * var(--inv, 1)); margin-top: calc(4px * var(--inv, 1)); }
  .pf-fail button { height: calc(26px * var(--inv, 1)); padding: 0 calc(10px * var(--inv, 1)); border: 0; border-radius: calc(7px * var(--inv, 1)); background: var(--panel); box-shadow: 0 0 0 0.5px var(--hair2), 0 1px 2px rgb(0 0 0 / 6%); color: var(--fg); font-size: calc(12px * var(--inv, 1)); }
  .pf-fail button.q { background: none; box-shadow: none; color: var(--muted); }
  .pf-fail button:hover { background: var(--hover); }
  /* An artboard that just landed: content clears from a soft blur, the frame settles, one accent ring fades. */
  .ab.landed .ab-body { animation: pf-settle 380ms var(--spring); }
  .ab.landed iframe { animation: pf-reveal 460ms var(--fade) both; }
  .ab-ring { position: absolute; inset: 0; z-index: 2; border-radius: 4px; pointer-events: none; animation: pf-ring 1000ms var(--fade) both; }
  @keyframes pf-reveal { from { opacity: 0; filter: blur(8px); transform: scale(1.015); } }
  @keyframes pf-settle { 0% { transform: scale(.985); } }
  @keyframes pf-ring { 0% { box-shadow: 0 0 0 calc(3px * var(--inv, 1)) var(--accent); } 100% { box-shadow: 0 0 0 calc(3px * var(--inv, 1)) transparent; } }
  /* The agent's cursor: its mark and proper name, on the frame it is drafting. Hover shows Stop. */
  .acur { position: absolute; left: 0; top: 0; z-index: 5; pointer-events: none; transition: transform 720ms var(--move), opacity 360ms var(--fade); will-change: transform; }
  .acur.enter { animation: acur-in 360ms var(--fade) both; }
  @keyframes acur-in { from { opacity: 0; } }
  .acur.gone { opacity: 0; }
  .acur > .in { transform: scale(var(--inv, 1)); transform-origin: 0 0; }
  .acur .bob { animation: acur-bob 3200ms ease-in-out infinite; }
  @keyframes acur-bob { 0%, 100% { transform: translate(0, 0); } 50% { transform: translate(1.5px, 2px); } }
  .acur.idle { opacity: .6; }
  .acur:has(.pill:hover) .bob { animation-play-state: paused; }
  .acur.idle .bob { animation: none; }
  .acur svg.arrow { display: block; width: 20px; height: 20px; filter: drop-shadow(0 1px 1.5px rgb(0 0 0 / 22%)); }
  .acur .pill { position: absolute; left: 16px; top: 18px; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px 0 4px; border-radius: 14px; background: var(--isle-bg); box-shadow: var(--isle); white-space: nowrap; font-size: 12px; pointer-events: auto; }
  .acur .pill .lg { flex: none; display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 10px; background: #fff; box-shadow: 0 0 0 0.5px var(--hair); }
  .acur .pill .lg img { width: 12px; height: 12px; }
  .acur .pill b { font-weight: 600; }
  .acur .pill .st { color: var(--soft); max-width: 260px; overflow: hidden; text-overflow: ellipsis; }
  .acur .pill .stop { display: none; margin-left: 2px; height: 20px; padding: 0 8px; border: 0; border-radius: 10px; background: var(--tint); color: var(--fg); font-size: 12px; }
  .acur .pill .stop:hover { background: var(--tint2); }
  .acur .pill:hover .stop, .acur .pill:focus-within .stop { display: inline-block; }
  /* Comment mode over empty space: where a new artboard would go. */
  .slot { position: absolute; z-index: 1; pointer-events: none; opacity: 0; transform: scale(.985); transition: opacity 220ms var(--fade), transform 260ms var(--move), left 260ms var(--move), top 260ms var(--move), width 260ms var(--move), height 260ms var(--move); }
  .slot.on { opacity: 1; transform: scale(1); }
  .slot-label { position: absolute; left: 0; bottom: calc(100% + 7px * var(--inv, 1)); font-size: calc(12px * var(--inv, 1)); font-weight: 500; letter-spacing: -0.005em; color: color-mix(in srgb, var(--accent) 55%, var(--muted)); white-space: nowrap; }
  .slot-body { position: absolute; inset: 0; overflow: hidden; border-radius: calc(10px * var(--inv, 1)); background: color-mix(in srgb, var(--panel) 54%, transparent); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); box-shadow: inset 0 0 0 calc(1px * var(--inv, 1)) rgb(255 255 255 / 68%), 0 0 0 calc(0.5px * var(--inv, 1)) color-mix(in srgb, var(--accent) 18%, var(--hair)), 0 calc(10px * var(--inv, 1)) calc(28px * var(--inv, 1)) color-mix(in srgb, var(--accent) 9%, transparent); }
  .slot .loom { inset: -34%; filter: blur(36px) saturate(1.2); opacity: .58; }
  /* The new-comment box on empty space names the artboard "this" means. */
  .nchip { display: inline-flex; align-items: center; gap: 5px; align-self: flex-start; height: 22px; margin: 2px 2px 0; padding: 0 8px; border-radius: 6px; background: var(--accent-soft); color: var(--accent); font-size: 12px; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .nchip::before { content: ''; flex: none; width: 9px; height: 9px; border-radius: 2px; box-shadow: inset 0 0 0 1.5px currentColor; }
  .pg .pf-x { margin-left: auto; align-self: center; height: 22px; padding: 0 8px; border: 0; border-radius: 6px; background: none; color: var(--muted); font-size: 12px; }
  .pg .pf-x:hover { background: var(--hover); color: var(--fg); }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) .loom { opacity: .68; }
    :root:not([data-theme="light"]) .slot .loom { opacity: .48; }
    :root:not([data-theme="light"]) .pf-body::before { background: radial-gradient(120% 90% at 50% 0%, rgb(255 255 255 / 6%), transparent 60%), radial-gradient(100% 80% at 50% 100%, rgb(0 0 0 / 22%), transparent 65%); box-shadow: inset 0 0 0 calc(1px * var(--inv, 1)) rgb(255 255 255 / 8%); }
    :root:not([data-theme="light"]) .slot-body { background: color-mix(in srgb, var(--panel) 48%, transparent); box-shadow: inset 0 0 0 calc(1px * var(--inv, 1)) rgb(255 255 255 / 12%), 0 0 0 calc(0.5px * var(--inv, 1)) color-mix(in srgb, var(--accent) 26%, transparent), 0 calc(10px * var(--inv, 1)) calc(32px * var(--inv, 1)) rgb(0 0 0 / 32%); }
  }
  :root[data-theme="dark"] .loom { opacity: .68; }
  :root[data-theme="dark"] .slot .loom { opacity: .48; }
  :root[data-theme="dark"] .pf-body::before { background: radial-gradient(120% 90% at 50% 0%, rgb(255 255 255 / 6%), transparent 60%), radial-gradient(100% 80% at 50% 100%, rgb(0 0 0 / 22%), transparent 65%); box-shadow: inset 0 0 0 calc(1px * var(--inv, 1)) rgb(255 255 255 / 8%); }
  :root[data-theme="dark"] .slot-body { background: color-mix(in srgb, var(--panel) 48%, transparent); box-shadow: inset 0 0 0 calc(1px * var(--inv, 1)) rgb(255 255 255 / 12%), 0 0 0 calc(0.5px * var(--inv, 1)) color-mix(in srgb, var(--accent) 26%, transparent), 0 calc(10px * var(--inv, 1)) calc(32px * var(--inv, 1)) rgb(0 0 0 / 32%); }
  @media (prefers-reduced-motion: reduce) {
    .loom-orb, .cimg img, .ci-glow, .acur .bob, .pf.enter, .acur.enter, .ab.landed .ab-body, .ab.landed iframe, .pf-fail, .ab-ring { animation: none !important; }
    .pf, .acur, .slot { transition: opacity 160ms var(--fade) !important; }
  }
  .float { position: absolute; top: 16px; display: flex; align-items: center; gap: 2px; padding: 4px; background: var(--panel); border-radius: 12px; box-shadow: var(--float); z-index: 5; }
  .float.left { left: 16px; }
  .float.right { right: 16px; }
  .float .title { padding: 0 6px; font-weight: 600; max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .float .sep { width: 1px; height: 18px; margin: 0 4px; background: var(--line); }
  .float .zoom { font-variant-numeric: tabular-nums; }
  .menuwrap { position: relative; }
  .menu { position: absolute; top: 40px; min-width: 180px; padding: 4px; background: var(--panel); border-radius: 10px; box-shadow: var(--pop); display: flex; flex-direction: column; z-index: 7; }
  .menu.l { left: 0; } .menu.r { right: 0; }
  .menu button { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 10px; border: 0; border-radius: 6px; background: none; text-align: left; white-space: nowrap; }
  .menu button:hover, .menu button[aria-checked="true"] { background: var(--hover); }
  .menu button span:first-child, .menu a span:first-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .menu a { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 10px; border-radius: 6px; color: inherit; text-decoration: none; white-space: nowrap; }
  .menu a:hover { background: var(--hover); }
  .menu.wide { width: 340px; }
  .menu .msep { height: 1px; margin: 4px 6px; background: var(--line); }
  .menu .k { color: var(--muted); font-size: 12px; }
  .menu.exp { max-height: 60vh; overflow-y: auto; min-width: 240px; }
  .menu .mhead { padding: 6px 10px 4px; color: var(--muted); font-size: 12px; }
  .cv-pop { position: absolute; width: 288px; padding: 8px; background: var(--panel); border-radius: 12px; box-shadow: var(--pop); display: flex; flex-direction: column; gap: 4px; z-index: 6; transform-origin: 0 24px; }
  .cv-pop.enter { animation: pop-in 160ms var(--move); }
  @keyframes pop-in { from { opacity: 0; transform: scale(0.97) translateY(2px); } }
  @media (prefers-reduced-motion: reduce) { .cv-pop { animation: none; } }
  .cv-pop .thread { display: flex; flex-direction: column; gap: 12px; padding: 6px 12px 8px 4px; margin-right: -8px; max-height: min(400px, calc(100vh - 240px)); overflow-y: auto; overscroll-behavior: contain; }
  /* The thread runs to the popover's right edge so a scrollbar sits in the corner, not over text.
     Text keeps the same 12px inset as the left: paintPop trims the right padding by however wide the
     scrollbar actually is (12px custom bar, thin Firefox bar, or 0 for overlay/hidden bars).
     scrollbar-gutter isn't relied on: WebKit (the Mac app) ignores it, which left text touching the right edge. */
  /* A real (non-overlay) scrollbar in its own reserved gutter, so it never sits over the text: a 4px pill inset in a 12px track.
     WebKit (the Mac app) and Chromium both take ::-webkit-scrollbar as long as scrollbar-width/-color aren't set; Firefox gets thin. */
  .cv-pop .thread::-webkit-scrollbar { width: 12px; background: transparent; }
  .cv-pop .thread::-webkit-scrollbar-track { background: transparent; }
  .cv-pop .thread::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--fg) 18%, transparent); background-clip: padding-box; border: 4px solid transparent; border-radius: 6px; min-height: 32px; }
  .cv-pop .thread::-webkit-scrollbar-thumb:hover { background-color: color-mix(in srgb, var(--fg) 34%, transparent); }
  @supports not selector(::-webkit-scrollbar) { .cv-pop .thread { scrollbar-width: thin; } }
  .cv-pop .thread > * { flex: none; }
  /* When the thread scrolls, its clipped edges fade so it's clear there's more above or below. */
  .cv-pop .thread.cvth-up { -webkit-mask-image: linear-gradient(180deg, transparent, #000 28px); mask-image: linear-gradient(180deg, transparent, #000 28px); }
  .cv-pop .thread.cvth-down { -webkit-mask-image: linear-gradient(0deg, transparent, #000 28px); mask-image: linear-gradient(0deg, transparent, #000 28px); }
  .cv-pop .thread.cvth-up.cvth-down { -webkit-mask-image: linear-gradient(180deg, transparent, #000 28px, #000 calc(100% - 28px), transparent); mask-image: linear-gradient(180deg, transparent, #000 28px, #000 calc(100% - 28px), transparent); }
  .cv-pop .say { margin-top: 2px; }
  /* Switching pins moves the open popover instead of closing and reopening it. */
  .cv-pop.glide { transition: left 320ms var(--move), top 320ms var(--move); }
  .cv-pop.glide .thread, .cv-pop.glide > .pg { animation: msg-in 260ms var(--move); }
  @media (prefers-reduced-motion: reduce) { .cv-pop.glide { transition: none; } }
  .cv-pop > .say:only-child { margin: 0; }
  /* ---- thread cards: one design on the page (popover) and in the comments list.
     Top to bottom: a quiet head (in the list: where; everywhere: one status word, then Resolve or
     Reopen as an icon), the ask as the headline, replies as ordinary messages, how it ended, Reply. */
  .cv-pop.tcp { width: 340px; padding: 6px 8px 8px; gap: 0; }
  .tc-h { display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 0 0 0 4px; font-size: 12px; color: var(--muted); }
  .tc-h .tc-wh { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
  .tc-h .tc-wh i { font-style: normal; font-weight: 400; color: var(--faint); margin-left: 6px; }
  .tc-pin { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 50% 50% 50% 2px; background: var(--accent); color: #fff; font-size: 10px; font-weight: 600; }
  .tc-pin img { width: 10px; height: 10px; filter: brightness(0) invert(1); }
  .tc-pin.addressed { background: var(--live); }
  .tc-pin.ask { background: #d29922; }
  .tc-pin.resolved { background: var(--tint2); color: var(--muted); }
  .tc-pin.resolved img { filter: none; opacity: .6; }
  .tc-sw { flex: none; font-size: 11.5px; font-weight: 500; color: var(--faint); }
  .tc-sw.work { color: var(--accent); }
  .tc-sw.ask { color: var(--warn); }
  .tc-sw.done { color: var(--live); }
  .tc-tools { margin-left: auto; flex: none; display: inline-flex; gap: 2px; }
  .tc-tools .ib { width: 26px; height: 26px; border-radius: 7px; color: var(--muted); }
  .tc-tools .ib svg { width: 14px; height: 14px; }
  .tc-tools .ib.tc-ok:not(:disabled):hover { background: color-mix(in srgb, var(--live) 14%, transparent); color: var(--live); }
  .tc-tools .ib:disabled { opacity: .4; }
  .tc-tags { padding: 2px 0 4px 4px; }
  /* Messages: the first one is the ask, the largest and darkest text on the card; replies read as
     ordinary messages with their avatar in the same column. Names are quiet, not bold. */
  .tc-th { display: flex; flex-direction: column; gap: 12px; }
  .tc-th .msg .mh b { font-weight: 500; color: var(--muted); font-size: 12px; }
  .tc-th .msg .mt { font-size: 13.5px; line-height: 1.45; }
  .tc-th .msg.lead .mt { font-size: 14px; letter-spacing: -0.003em; }
  .tc-end { display: flex; align-items: center; gap: 6px; padding: 10px 0 0 32px; font-size: 12px; font-weight: 500; color: var(--live); }
  .tc-end svg { flex: none; width: 13px; height: 13px; }
  .tc-end time { color: var(--faint); font-weight: 400; margin-left: 4px; }
  /* Reply: the full width of the card, with a round send icon that is quiet until there's text. */
  .tcp .say, .tcl .tc .say { margin-top: 10px; align-items: center; padding: 4px 4px 4px 12px; border-radius: 12px; }
  .say .send { opacity: 1; transform: none; pointer-events: none; width: 26px; height: 26px; background: var(--tint2); color: var(--faint); transition: background-color 140ms var(--fade), color 140ms var(--fade), transform 220ms var(--move); }
  .say .send.ready { background: var(--accent); color: #fff; pointer-events: auto; }
  .tc-cmp { position: relative; margin-top: 8px; border-radius: 8px; overflow: hidden; box-shadow: 0 0 0 0.5px var(--hair2); background: var(--ghost); cursor: ew-resize; user-select: none; -webkit-user-select: none; touch-action: none; }
  .tc-cmp img { display: block; width: 100%; height: auto; pointer-events: none; }
  .tc-cmp .tc-after { position: absolute; inset: 0; clip-path: inset(0 0 0 var(--cut, 50%)); }
  .tc-cmp .tc-after img { width: 100%; height: 100%; object-fit: cover; object-position: 0 0; }
  .tc-cmp .tc-bar { position: absolute; top: 0; bottom: 0; left: var(--cut, 50%); width: 2px; margin-left: -1px; background: var(--accent); pointer-events: none; }
  .tc-cmp .tc-bar::after { content: ""; position: absolute; top: 50%; left: 50%; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1.5px var(--accent), 0 1px 4px rgb(0 0 0 / 20%); }
  .tc-cmpl { display: flex; justify-content: space-between; margin-top: 4px; font-size: 11px; font-weight: 500; color: var(--faint); }
  .tc-shot { display: block; max-width: 100%; margin-top: 8px; border-radius: 8px; box-shadow: 0 0 0 0.5px var(--hair2); }
  /* The comments list: the same cards. A card open on the page is ringed; Resolve waits for a pointer. */
  .fb ul.tcl { padding: 2px 8px 8px; }
  .tcl > li { margin-bottom: 4px; }
  .tcl .tc { position: relative; padding: 8px 10px 10px 8px; border-radius: 12px; cursor: default; transition: background-color 140ms var(--fade), box-shadow 140ms var(--fade); }
  .tcl .tc:hover { background: var(--hover); }
  .tcl .tc.on { background: var(--panel); box-shadow: 0 0 0 1.5px var(--accent), 0 6px 18px -10px rgb(0 0 0 / 30%); }
  .tcl .tc .tc-th { padding-top: 6px; }
  .tcl .tc .tc-tools { opacity: 0; transition: opacity 120ms var(--fade); }
  .tcl .tc:hover .tc-tools, .tc.on .tc-tools, .tc .tc-tools:focus-within { opacity: 1; }
  @media (hover: none) { .tcl .tc .tc-tools { opacity: 1; } }
  .tcl .tc .pg { padding: 8px 0 0; }
  .tcl .tc .prop, .tc .decide, .tc .dq { margin-top: 8px; }
  /* A resolved card at rest folds to the ask, the last reply and how it ended. */
  .tcl .tc.res:not(.on) .msg.lead .mt { color: var(--soft); max-height: 2.9em; -webkit-line-clamp: 2; display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; }
  .tcl .tc.res:not(.on) .msg:not(.lead):not(.last), .tc.res:not(.on) .tc-cmp, .tc.res:not(.on) .tc-cmpl, .tc.res:not(.on) .prop, .tc.res:not(.on) .more { display: none; }
  /* Pins on a page (not a Board): drawn over the frame where the frame says each element is. */
  .ppins { position: absolute; inset: 0; pointer-events: none; z-index: 5; overflow: hidden; }
  .ppins .pin { pointer-events: auto; transform: none; cursor: pointer; }
  .ppins .pin.on { transform: scale(1.15); }
  .ppins .pmark { position: absolute; box-sizing: border-box; border: 1.5px solid var(--accent); border-radius: 4px; background: color-mix(in srgb, var(--accent) 5%, transparent); pointer-events: none; }
  .pin.ask { background: #d29922; }
  .banner { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 5; box-shadow: var(--float); background: var(--panel); }
  .toast { position: fixed; left: 20px; bottom: 24px; padding: 8px 14px; border-radius: 999px; background: var(--fg); color: var(--panel); font-size: 12px; box-shadow: 0 4px 16px rgb(0 0 0 / 18%); z-index: 20; opacity: 0; transition: opacity 160ms; pointer-events: none; }
  .toast.on { opacity: 1; }
  /* desktop app: an update is installed and a restart would start it */
  .updpill, .updrow { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 7px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); font-size: 12px; font-weight: 500; white-space: nowrap; cursor: default; transition: background-color 180ms var(--fade); }
  .updpill { flex: none; align-self: center; height: 26px; padding: 0 11px 0 9px; margin-right: 6px; }
  .updrow { flex: none; display: flex; height: 34px; margin: 6px 0 2px; padding: 0 12px; border-radius: 10px; font-size: 12.5px; }
  .updpill:hover, .updrow:hover { background: color-mix(in srgb, var(--accent) 14%, var(--accent-soft)); }
  .updpill:focus-visible, .updrow:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .updpill[hidden], .updrow[hidden] { display: none; }
  .updpill i, .updrow i { flex: none; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .updrow span { flex: 1; }
  .updrow b { font-weight: 600; }
  body:not(.h):not(.focus) .toast { left: 272px; }
  .toast.act { display: flex; align-items: center; gap: 4px; padding: 4px 4px 4px 14px; border-radius: 10px; }
  .toast.act.on { pointer-events: auto; }

  /* startup health check: one quiet card, bottom left, only when something is wrong */
  #health { position: fixed; left: 8px; bottom: 8px; z-index: 19; width: 236px; max-width: calc(100vw - 16px); display: flex; flex-direction: column; gap: 2px; padding: 4px; border-radius: 12px; background: var(--isle-bg); box-shadow: var(--isle); font-size: 12px; line-height: 1.4; }
  #health[hidden] { display: none; }
  body.h #health, body.focus #health { width: 320px; }
  .hc-row { display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 3px 4px 3px 10px; border-radius: 8px; }
  .hc-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--old); }
  .hc-ok .hc-dot { background: var(--live); }
  .hc-t { flex: 1; min-width: 0; color: var(--fg); overflow-wrap: anywhere; }
  .hc-b { flex: none; height: 24px; padding: 0 9px; border: 0; border-radius: 7px; background: var(--tint); color: var(--fg); font: inherit; font-weight: 600; cursor: default; transition: background-color 180ms var(--fade); }
  .hc-b:hover { background: var(--tint2); transition-duration: 70ms; }
  .hc-b.go { background: var(--ink); color: var(--on-ink); }
  .hc-b.go:hover { opacity: .88; }
  .hc-b:disabled { opacity: .45; }
  .hc-x { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: default; }
  .hc-x:hover { background: var(--tint); color: var(--fg); }
  .hc-more { all: unset; box-sizing: border-box; height: 24px; padding: 0 10px 0 24px; border-radius: 7px; color: var(--muted); cursor: default; }
  .hc-more:hover { background: var(--tint); color: var(--fg); }
  .hc-open { padding: 2px 10px 8px 24px; display: flex; flex-direction: column; gap: 8px; color: var(--muted); }
  .hc-open ul { margin: 0; padding: 0 0 0 14px; }
  .hc-open li { overflow-wrap: anywhere; }
  .hc-cmd { display: flex; align-items: center; gap: 4px; padding: 4px 4px 4px 8px; border-radius: 7px; background: var(--tint); }
  .hc-cmd { flex-direction: column; align-items: stretch; padding: 6px 4px 4px 8px; }
  .hc-cmd .hc-b { align-self: flex-end; }
  .hc-cmd code { flex: 1; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: 10.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--soft); user-select: all; -webkit-user-select: all; }
  /* keep the sidebar's last rows (Rescan) above the card */
  body.hc-on:not(.h):not(.focus) #side { padding-bottom: calc(var(--hc-h, 80px) + 16px); }
  .hc-acts { display: flex; justify-content: flex-end; gap: 6px; }
  .hc-err { color: var(--del-fg); }
  .toast button { padding: 4px 10px; border: 0; border-radius: 7px; background: none; color: inherit; font: inherit; font-weight: 600; opacity: .8; transition: background-color 180ms var(--fade), opacity 180ms var(--fade); }
  .toast button:hover { background: color-mix(in srgb, var(--panel) 18%, transparent); opacity: 1; transition-duration: 70ms; }

  /* horizontal tabs: one top bar holds the open exhibits and the exhibit's actions */
  #top { display: none; }
  #modal { display: contents; }
  body.h { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  body.h #side { display: none; }
  /* Embedded in a desktop pane (D28): its one exhibit's name, which opens the picker. */
  body.embed .xtab .num, body.embed .dragstrip, body.embed #addTab { display: none; }
  /* The desktop workbench's sidebar (D29): the list alone, with the app's terminals on top. */
  body.sidelist { grid-template-columns: minmax(0, 1fr); }
  body.sidelist #main, body.sidelist #top, body.sidelist .dragstrip { display: none; }
  body.sidelist #side { height: 100vh; max-height: none; }
  /* An embedded pane's one tab: its × closes the pane (the app does), so it always shows. */
  body.embed .xtab, body.embed .xtabs { max-width: 260px; }
  body.embed .xtab .x { opacity: .6; transform: none; }
  /* An exhibit in a workbench pane has no top bar: the sidebar names it, searches and holds
     settings, and the split view's menu closes it. A pane still choosing keeps it. */
  body.embed.h:not(.choosing) #top { display: none; }
  body.embed.h:not(.choosing) { grid-template-rows: minmax(0, 1fr); }
  body.embed .xtab:hover .x { opacity: 1; }
  /* A repo's +: a new shell there. It shows when the group is pointed at. */
  .gh .addterm { all: unset; box-sizing: border-box; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; margin: 0 -4px 0 8px; border-radius: 6px; color: var(--faint); transition: background-color 120ms var(--fade), color 120ms var(--fade); }
  .gh:hover .addterm, .gh .addterm:focus-visible { color: var(--muted); }
  .gh .addterm:hover, .gh .addterm[aria-expanded="true"] { background: var(--press); color: var(--fg); }
  .gh .addterm:focus-visible { box-shadow: 0 0 0 1.5px var(--accent); }
  .pmenu.at { position: fixed; }
  .gh .addterm svg { width: 14px; height: 14px; }
  /* A split view (D31): its panes as items side by side, like a browser's split tabs. */
  ul.list li.sv .svrow { display: flex; gap: 4px; }
  ul.list a.chip { flex: 1 1 0; min-width: 0; gap: 8px; padding: 0 4px 0 10px; }
  ul.list li.sv.cur a.chip { background: var(--panel); color: var(--fg); box-shadow: var(--lift); }
  ul.list li.sv.cur a.chip:not([aria-current="true"]) { color: var(--soft); }
  ul.list a.chip .name { flex: 1 1 auto; margin-right: 0; }
  ul.list a.chip:hover .name { margin-right: 0; }
  ul.list a.chip .cx { all: unset; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 6px; color: var(--muted); opacity: 0; transition: opacity 140ms var(--fade); }
  ul.list a.chip:hover .cx, ul.list a.chip .cx:focus-visible { opacity: 1; }
  ul.list a.chip .cx:hover { background: var(--press); color: var(--fg); }
  /* Drag one row onto another to split them. */
  ul.list.joining a { pointer-events: auto; }
  ul.list a.lifting { opacity: .45; }
  ul.list a.jointo { box-shadow: 0 0 0 1.5px var(--accent); background: var(--row-hover); }
  a.ghost { position: fixed; left: 0; top: 0; z-index: 80; display: flex; align-items: center; gap: 11px; height: 34px; padding: 0 12px; border-radius: 9px; background: var(--panel); color: var(--fg); box-shadow: var(--drag); pointer-events: none; text-decoration: none; opacity: .95; }
  a.ghost .ti { display: flex; color: var(--soft); }
  a.ghost .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  a.ghost .rpin, a.ghost .cx, a.ghost .num { display: none; }
  a.ghost.out { opacity: .7; }
  /* The workbench sidebar's top, as tty7 draws it: a row with the window's buttons (macOS) and
     + and the switch to tabs on top on the right, the project button, then a filter box. Its empty space drags the window. */
  .sact.sterm, .wtop, .sfind { display: none; }
  body.sidelist .brand, body.sidelist .sact[data-find] { display: none; }
  body.sidelist .wtop { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 2px; height: 44px; margin: 0 -4px 0 0; }
  body.sidelist .wtop .ib { width: 28px; height: 28px; color: var(--muted); }
  body.sidelist .sscope { margin: 2px 0 8px; }
  /* Its place is kept while the library loads, so the filter below doesn't jump down when it fills in. */
  body.sidelist:not(.tbar) .sscope[hidden] { display: block; visibility: hidden; height: 40px; }
  body.sidelist .scope { height: 40px; padding: 0 8px; }
  body.sidelist .scope .t { font-weight: 600; font-size: 15px; }
  .scope .av { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 50%; background: var(--row-hover); color: var(--soft); font-size: 11.5px; font-weight: 600; text-transform: uppercase; }
  .scope .av svg { width: 13px; height: 13px; }
  /* Project discs: each project gets its own colour (--ph, a hue), tinted for the theme. */
  :is(.av, .nt-av, .set-pm, .pjk-d, .swctx-d).pm[style] { background: oklch(var(--pm-bg) var(--ph)); color: oklch(var(--pm-fg) var(--ph)); }
  :is(.av, .nt-av).pm svg { width: 54%; height: 54%; }
  .pm-all { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5px; width: 46%; aspect-ratio: 1; }
  .pm-all i { border-radius: 2px; background: oklch(var(--pm-fg) var(--ph)); opacity: .85; }
  body.sidelist .sfind { flex: none; display: flex; align-items: center; gap: 9px; height: 34px; margin: 0 0 12px; padding: 0 12px; border-radius: 9px; background: var(--row-hover); color: var(--faint); cursor: text; }
  body.sidelist .sfind:focus-within { box-shadow: 0 0 0 1.5px var(--accent); }
  .sfind input { flex: 1; min-width: 0; height: 100%; border: 0; padding: 0; background: none; outline: none; color: var(--fg); font: inherit; }
  .sfind input::placeholder { color: var(--faint); }
  .sfind input::-webkit-search-cancel-button { display: none; }
  body.sidelist .sact.nx-newb { display: none; }
  /* The workbench's tabs on top (Settings > Exhibit list > Tabs on top): this page is a 44px
     bar over the panes instead of the sidebar. Shells, split views and the exhibits opened
     there are tabs; the project button opens the switcher. While a menu or dialog is open the
     app stretches this frame over the window (barpop), so the page is see-through below the bar. */
  #wbar { display: none; }
  body.tbar, html:has(body.tbar) { background: transparent; }
  body.tbar #side { display: none; }
  body.tbar #wbar { position: fixed; left: 0; right: 0; top: 0; display: flex; align-items: center; height: 44px; padding: 0 8px; background: var(--bar); box-shadow: 0 0.5px 0 var(--hair); user-select: none; -webkit-user-select: none; cursor: default; }
  body.tbar.wmac #wbar { padding-left: 88px; }
  body.tbar #wbSide { flex: none; margin-right: 4px; color: var(--muted); }
  body.tbar .toast { left: 50%; bottom: auto; top: 8px; transform: translateX(-50%); }
  /* A sidebar dialog over the window (sidePop): the list keeps its width, the rest shows the
     panes through the dialog's scrim, and the dialog centres over the panes. */
  html:has(body.sidepop), body.sidepop { background: transparent; }
  body.sidepop #side { position: fixed; left: 0; top: 0; bottom: 0; width: var(--sidew); box-sizing: border-box; background: var(--bg); box-shadow: 1px 0 0 var(--hair); }
  body.sidepop #modal > .nx-bg, body.sidepop #modal > .modal-bg { padding-left: calc(var(--sidew) + 16px); }
  body.sidewait #modal { visibility: hidden; }
  .wb-proj { all: unset; flex: none; display: inline-flex; align-items: center; gap: 7px; height: 30px; max-width: 220px; padding: 0 7px 0 5px; border-radius: 8px; color: var(--fg); font-weight: 600; letter-spacing: -0.006em; transition: background-color 180ms var(--fade); }
  .wb-proj:hover { background: var(--row-hover); transition-duration: 70ms; }
  .wb-proj:focus-visible { box-shadow: 0 0 0 1.5px var(--accent); }
  .wb-proj .av { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 50%; background: var(--row-hover); color: var(--soft); font-size: 10.5px; font-weight: 600; text-transform: uppercase; }
  .wb-proj .av svg { width: 12px; height: 12px; }
  .wb-proj .wpi { display: contents; }
  .wb-proj .wn { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wb-proj .pd { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--warn); }
  .wb-proj .ud { flex: none; display: flex; color: var(--faint); }
  .wb-sep { flex: none; width: 1px; height: 16px; margin: 0 8px 0 6px; background: var(--sep); }
  .wb-tabs { position: relative; display: flex; align-items: center; gap: 3px; min-width: 0; flex: 0 1 auto; overflow: hidden; }
  .wb-tabs.clip { -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 24px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 24px), transparent); }
  .wtab { position: relative; display: flex; align-items: center; gap: 7px; flex: 0 1 auto; max-width: 200px; min-width: 116px; height: 30px; padding: 0 30px 0 9px; box-sizing: border-box; border-radius: 8px; color: var(--soft); text-decoration: none; white-space: nowrap; letter-spacing: -0.003em; -webkit-user-drag: none; transition: background-color 180ms var(--fade), color 180ms var(--fade), box-shadow 180ms var(--fade); }
  .wtab:hover { background: var(--tab-hov); transition-duration: 70ms; }
  .wtab[aria-current="true"], .wtab.sv.cur { background: var(--panel); color: var(--fg); box-shadow: var(--tab-on); }
  .wtab:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--bar), 0 0 0 3.5px var(--accent); }
  .wtab::before { content: ""; position: absolute; left: -2px; top: 8px; width: 1px; height: 14px; background: var(--sep); transition: opacity 180ms var(--fade); }
  .wtab:first-child::before, .wtab[aria-current="true"]::before, .wtab[aria-current="true"] + .wtab::before, .wtab.cur::before, .wtab.cur + .wtab::before, .wtab:hover::before, .wtab:hover + .wtab::before { opacity: 0; }
  .wtab > .ti, .wchip > .ti { flex: none; display: flex; color: var(--faint); }
  .wtab > .ti svg, .wchip > .ti svg { width: 16px; height: 16px; }
  .wtab:hover > .ti, .wtab[aria-current="true"] > .ti { color: var(--soft); }
  .wtab .ti .sd, .wchip .ti .sd { box-shadow: 0 0 0 2px var(--bar); }
  .wtab[aria-current="true"] .ti .sd, .wtab.cur .ti .sd { box-shadow: 0 0 0 2px var(--panel); }
  .wtab .name, .wchip .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .wtab .wh, .wchip .wh, .wb-menu .wh { flex: none; margin-left: -3px; font-style: normal; color: var(--faint); font-size: 12px; }
  .wtab .sr, .wchip .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .wtab .wx, .wchip .wx { all: unset; position: absolute; right: 5px; top: 5px; display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; box-sizing: border-box; border-radius: 5px; color: var(--muted); opacity: 0; transform: scale(.8); transition: opacity 140ms var(--fade), transform 200ms var(--move), background-color 120ms var(--fade); }
  .wtab:hover .wx, .wtab .wx:focus-visible, .wchip:hover .wx { opacity: 1; transform: none; }
  .wtab[aria-current="true"] .wx { opacity: .5; transform: none; }
  .wtab[aria-current="true"]:hover .wx { opacity: 1; }
  .wtab .wx:hover, .wchip .wx:hover { background: var(--press); color: var(--fg); }
  .wtab .wx.sure { opacity: 1; transform: none; padding: 0 6px; background: var(--warn-soft); color: var(--warn); font-size: 11.5px; font-weight: 500; }
  .wtab.needs { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--warn) 65%, transparent); }
  .wtab.needs[aria-current="true"], .wtab.sv.cur.needs { box-shadow: var(--tab-on), inset 0 0 0 1.5px color-mix(in srgb, var(--warn) 75%, transparent); }
  /* A split view: one tab, its panes side by side inside it, the focused one brighter. */
  .wtab.sv { gap: 5px; padding: 0 3px; max-width: 380px; min-width: 200px; flex-shrink: .5; }
  .wchip { position: relative; display: flex; align-items: center; gap: 7px; flex: 0 1 auto; min-width: 0; height: 24px; padding: 0 24px 0 7px; box-sizing: border-box; border-radius: 6px; color: var(--soft); text-decoration: none; -webkit-user-drag: none; }
  .wchip + .wchip::before { content: ""; position: absolute; left: -3px; top: 5px; width: 1px; height: 14px; background: var(--sep); }
  .wchip:hover { background: var(--row-hover); }
  .wtab.sv.cur .wchip[aria-current="true"] { background: var(--row-hover); color: var(--fg); }
  .wchip .wx { right: 2px; top: 2px; }
  .wtab.lifting, .wchip.lifting { opacity: .4; }
  .wtab.jointo { background: var(--accent-soft); color: var(--fg); box-shadow: inset 0 0 0 1.5px var(--accent); }
  .wb-line { position: absolute; top: 7px; width: 2px; height: 30px; border-radius: 1px; background: var(--accent); pointer-events: none; opacity: 0; }
  .wb-line.on { opacity: 1; }
  .wtab.wghost { position: fixed; left: 0; top: 0; z-index: 80; background: var(--panel); color: var(--fg); box-shadow: var(--drag); pointer-events: none; }
  .wtab.wghost .wx { display: none; }
  .wb-more { all: unset; flex: none; display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 8px; margin-left: 2px; border-radius: 7px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .wb-more[hidden] { display: none; }
  /* The tab on screen is under it (⌘9, say): it looks selected, as that tab would. */
  .wb-more.cur { background: var(--panel); color: var(--fg); box-shadow: var(--tab-on); }
  .wb-more:hover, .wb-more[aria-expanded="true"] { background: var(--row-hover); color: var(--fg); }
  .wb-more .pd { width: 6px; height: 6px; border-radius: 50%; background: var(--warn); }
  #wbar .ib { flex: none; width: 28px; height: 28px; color: var(--muted); }
  #wbar .wb-plus { margin-left: 4px; }
  #wbar .grow { flex: 1 1 0; min-width: 8px; align-self: stretch; }
  .wb-menu { position: fixed; z-index: 40; min-width: 220px; max-width: 320px; padding: 5px; border-radius: 12px; }
  .wb-menu button { height: 32px; gap: 9px; border-radius: 8px; font-size: 13px; color: var(--fg); }
  .wb-menu button > .name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
  .menu.wb-menu button > span.ti { flex: none; width: 16px; height: 16px; display: flex; color: var(--soft); }
  .menu.wb-menu button > span.ti:not(.ag) svg { width: 16px; height: 16px; }
  .menu.wb-menu button > .name { flex: 1 1 auto; }
  /* The + menu: a new terminal or exhibit, or a session of each agent that can be started. */
  body.sidelist .wtop { position: relative; }
  .pmenu { top: 38px; right: 0; width: 232px; max-width: calc(100vw - 12px); box-sizing: border-box; padding: 5px; border-radius: 12px; z-index: 30; }
  /* Every item: the same padding, a 20px icon column (an empty .pi when it has no icon), and a
     label that ellipsizes inside the menu instead of pushing the item past its edge. */
  .pmenu button { min-width: 0; height: 34px; gap: 10px; border-radius: 8px; font-size: 13.5px; color: var(--fg); }
  .pmenu button > span:not(.pi):not(.k) { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .pmenu .mhead { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pmenu button.off { color: var(--muted); cursor: default; }
  .pmenu button.off:hover { background: none; }
  .pmenu button:focus-visible { outline: none; background: var(--hover); }
  .pmenu button > svg, .pmenu .pi { flex: none; display: inline-flex; width: 20px; justify-content: center; color: var(--soft); }
  .pmenu button .pi { flex: 0 0 20px !important; }
  .pmenu button .pi .av { flex: 0 0 20px; width: 20px !important; height: 20px; padding: 0; }
  .pmenu button .k { margin-left: auto; color: var(--muted); font-size: 12px; }
  .pmenu .mhead { padding: 8px 10px 4px; display: flex; align-items: baseline; gap: 10px; }
  .pmenu .mhead .k { margin-left: auto; font-size: 12px; }
  .pmenu button .pi svg { width: 16px; height: 16px; }
  .pmenu .sepl { height: 1px; margin: 5px 8px; background: var(--sep); }
  .pmenu .anote { padding: 4px 10px 8px; color: var(--muted); font-size: 12.5px; white-space: normal; }
  /* The project switcher (?embed=switcher): projects on the left, the picked one's items on the right. */
  html:has(body.swonly), body.swonly { background: transparent; }
  body.swonly > :not(#modal) { display: none !important; }
  /* The workbench page in a browser (&host=browser): no shells, so nothing that opens one. */
  body.noterm [data-newterm-top], body.noterm #swnew, body.noterm .swnp, body.noterm [data-a="term"], body.noterm .nt-hosts { display: none !important; }
  .modal-bg.sw-bg { padding-top: 9vh; align-items: flex-start; }
  .finder.sw { position: relative; width: clamp(720px, 76vw, 1000px); height: min(600px, 76vh); max-width: 100%; display: flex; flex-direction: column; }
  /* New project, under the projects: a sheet over the switcher names it and picks where it goes. */
  .swp.swnp { margin-top: 4px; color: var(--soft); }
  .swp.swnp .av { background: none; box-shadow: inset 0 0 0 1px var(--sep); color: var(--muted); }
  .swp.swnp:hover { background: var(--row-hover); color: var(--fg); }
  .sw .set-sheetbg { border-radius: inherit; padding-top: 72px; }
  .sw .set-sheet .set-fin { background: var(--row-hover); }
  .swnp-note { margin: -4px 0 0; color: var(--muted); font-size: 12.5px; line-height: 1.45; }
  .swnp-note code { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .swnp-err { margin: 10px 0 0; color: var(--del-fg); font-size: 12.5px; line-height: 1.45; }
  .sw .fq kbd { flex: none; padding: 3px 7px; border-radius: 6px; background: var(--row-hover); color: var(--muted); font: 500 12px ui-sans-serif, system-ui, sans-serif; }
  .swb { flex: 1; min-height: 0; display: flex; border-top: 0.5px solid var(--sep); }
  .swl, .swr { min-height: 0; overflow: auto; padding: 8px; scrollbar-width: thin; }
  .swl { flex: 0 0 44%; border-right: 0.5px solid var(--sep); }
  .swr { flex: 1; min-width: 0; }
  .swh { display: flex; justify-content: space-between; padding: 8px 12px 8px; color: var(--muted); font-size: 13px; }
  .swp, .swi { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 12px; border-radius: 10px; cursor: default; color: var(--fg); }
  .swp.on, .swi.on { background: var(--pick); }
  .sw:not(.right) .swp.on, .sw.right .swi.on { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent); }
  .swp .av { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 50%; background: var(--row-hover); color: var(--soft); font-size: 13px; font-weight: 600; text-transform: uppercase; }
  .swp .av svg { width: 15px; height: 15px; }
  .swt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .swt .n { display: flex; align-items: baseline; gap: 7px; font-size: 14.5px; overflow: hidden; white-space: nowrap; }
  .swt .n > span:first-child { overflow: hidden; text-overflow: ellipsis; }
  .swt .n i { font-style: normal; color: var(--muted); font-size: 12.5px; }
  .swt .m { color: var(--muted); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .swk { flex: none; color: var(--muted); font-size: 12.5px; text-align: right; }
  /* A project's disc changes its look; ⋯ takes the count's place on hover. */
  .swd { flex: none; display: inline-flex; border-radius: 50%; cursor: pointer; }
  .swd:hover .av.pm { box-shadow: 0 0 0 2px var(--panel), 0 0 0 3.5px oklch(var(--pm-fg) var(--ph) / .5); }
  .swm { flex: none; display: none; width: 24px; height: 24px; margin: -3px -4px -3px 0; border-radius: 6px; align-items: center; justify-content: center; color: var(--muted); cursor: pointer; }
  .swm svg { width: 16px; height: 16px; }
  .swm:hover { background: var(--row-hover); color: var(--fg); }
  .swp:hover .swm, .swp.menu .swm { display: inline-flex; }
  .swp:hover .swk.more, .swp.menu .swk.more { display: none; }
  .swctx { position: fixed; z-index: 1000; min-width: 200px; padding: 5px; border-radius: 10px; background: var(--panel); box-shadow: var(--pop); }
  .swctx button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 10px; border: 0; border-radius: 6px; background: none; color: var(--fg); font: inherit; font-size: 13.5px; text-align: left; cursor: pointer; }
  .swctx button:hover { background: var(--row-hover); }
  .swctx button > svg { width: 16px; height: 16px; color: var(--muted); }
  .swctx-d { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 50%; font-size: 9px; font-weight: 600; text-transform: uppercase; }
  .swctx-d svg { width: 11px; height: 11px; }
  .swctx-sep { height: 1px; margin: 4px 6px; background: var(--sep); }
  .swi .ti, .swi .ti.ag { flex: none; display: flex; width: 20px; height: 20px; border-radius: 4px; align-items: center; justify-content: center; color: var(--soft); box-shadow: inset 0 0 0 1px rgb(127 127 127 / 0.18); position: relative; }
  .swi .ti svg { width: 13px; height: 13px; }
  .swe { padding: 28px 12px; text-align: center; color: var(--faint); font-size: 14px; }
  .swf { flex: none; display: flex; align-items: center; gap: 16px; height: 46px; padding: 0 16px; border-top: 0.5px solid var(--sep); color: var(--muted); font-size: 13px; }
  .swf .grow { flex: 1; }
  .swf button { all: unset; display: inline-flex; align-items: center; gap: 8px; padding: 5px 8px; margin-left: -8px; border-radius: 7px; color: var(--soft); cursor: default; }
  .swf button:hover { background: var(--row-hover); color: var(--fg); }
  .swf kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; margin-right: 3px; border-radius: 5px; background: var(--row-hover); font: 500 11.5px ui-sans-serif, system-ui, sans-serif; color: var(--soft); }
  /* A split view's right-click menu, like a browser's. */
  .menu.ctx .sepl { height: 1px; margin: 4px 8px; background: var(--sep); }
  .menu.ctx button svg { flex: none; color: var(--soft); }
  .menu.ctx button.warn, .menu.ctx button.warn svg { color: var(--danger, #d1242f); }
  /* Dropping between rows puts it there, on its own. */
  ul.list .dropline.on { opacity: 1; }
  body.h #top { display: flex; align-items: center; gap: 0; height: 44px; padding: 0 8px 0 14px; background: var(--bar); min-width: 0; user-select: none; -webkit-user-select: none; cursor: default; }
  body.h #main { padding: 0; }
  body.h .card { border-radius: 0; box-shadow: 0 -0.5px 0 var(--hair); }
  body.h .card > .head { display: none; }
  /* One surface slides between tabs; the tabs themselves only change color. */
  .xstrip { position: relative; display: flex; min-width: 0; }
  .xind { position: absolute; left: 0; top: 0; width: 0; height: 30px; border-radius: 8px; background: var(--panel); box-shadow: var(--tab-on); opacity: 0; pointer-events: none; transition: transform 320ms var(--move), width 320ms var(--move), opacity 200ms var(--fade); }
  .xind.still { transition: none; }
  .xtabs { display: flex; align-items: center; gap: 3px; min-width: 0; overflow: hidden; }
  /* Tabs fit their names up to 196px. Not a flex-basis: the bar sizes itself from its tabs, so a long name can't leave a gap before +. */
  .xtab { position: relative; display: flex; align-items: center; gap: 7px; flex: 0 1 auto; max-width: 196px; min-width: 72px; height: 30px; padding: 0 32px 0 10px; border-radius: 8px; color: var(--soft); text-decoration: none; letter-spacing: -0.003em; -webkit-user-drag: none; transition: background-color 180ms var(--fade), color 180ms var(--fade), transform 320ms var(--move); }
  .xtab:hover { background: var(--tab-hov); transition-duration: 70ms, 70ms, 320ms; }
  .xtab[aria-current="true"] { color: var(--fg); }
  .xtab[aria-current="true"]:hover { background: transparent; }
  .xtab:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--bar), 0 0 0 3.5px var(--accent); }
  .xtab::before { content: ""; position: absolute; left: -2px; top: 8px; width: 1px; height: 14px; background: var(--sep); transition: opacity 180ms var(--fade); }
  .xtab:first-child::before, .xtab[aria-current="true"]::before, .xtab[aria-current="true"] + .xtab::before, .xtab:hover::before, .xtab:hover + .xtab::before, .xtab.lifted::before, .xtab.lifted + .xtab::before { opacity: 0; }
  .xtab .ti { flex: none; display: flex; color: var(--faint); transition: color 180ms var(--fade); }
  .xtab:hover .ti { color: var(--soft); }
  .xtab[aria-current="true"] .ti { color: var(--fg); }
  /* Long names end in an ellipsis with a clear gap before the close button (a mask fade clipped mid-letter in WKWebView). */
  .xtab .n { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .xtab .x { position: absolute; right: 5px; top: 5px; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 5px; background: none; color: var(--muted); opacity: 0; transform: scale(.8); transition: opacity 140ms var(--fade), transform 200ms var(--move), background-color 120ms var(--fade), color 120ms var(--fade); }
  .xtab:hover .x, .xtab .x:focus-visible { opacity: 1; transform: none; }
  .xtab[aria-current="true"] .x { opacity: .5; transform: none; }
  .xtab[aria-current="true"]:hover .x { opacity: 1; }
  .xtab .x:hover { background: var(--press); color: var(--fg); }
  .xtab .x:active { transform: scale(.9); }
  .xtab .x:focus-visible { outline: none; box-shadow: 0 0 0 1.5px var(--accent); }
  .xtab.new { animation: tabin 260ms var(--move); }
  .xtab.closing { min-width: 0; max-width: 0; padding: 0; margin-right: -3px; opacity: 0; overflow: hidden; transition: max-width 320ms var(--move) 60ms, padding 320ms var(--move) 60ms, margin 320ms var(--move) 60ms, opacity 140ms var(--fade); }
  .xtab.lifted { z-index: 2; background: var(--panel); color: var(--fg); box-shadow: var(--drag); transition: background-color 180ms var(--fade), box-shadow 180ms var(--fade); }
  .xtab.lifted .x { opacity: 0; }
  .xtabs.dragging .xtab:not(.lifted) { pointer-events: none; }
  @keyframes tabin { from { opacity: 0; transform: translateY(3px) scale(.97); } to { opacity: 1; transform: none; } }
  /* Holding ⌘ shows each tab's ⌘-number in place of its type icon. */
  .xtab .num, ul.list .num { display: none; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 4px; background: var(--fg); color: var(--panel); font-size: 11px; font-weight: 600; line-height: 16px; text-align: center; box-sizing: border-box; }
  body.cmdnum .xtab .num, body.cmdnum ul.list .num { display: inline-block; flex: none; }
  body.cmdnum .xtab:has(.num) .ti, body.cmdnum ul.list a:has(.num) .ti { display: none; }
  #top > .menuwrap, #top > .ib { align-self: center; }
  #top .grow { flex: 1; align-self: stretch; min-width: 12px; }
  #top > .ib, #top > .menuwrap > .ib { width: 30px; height: 30px; }
  #top > .ib:hover { background: var(--tab-hover); }
  #top > #addTab { margin-left: 4px; }
  #top > .ib + .ib { margin-left: 2px; }
  /* ⌘K: find an exhibit, open it in a new tab or switch to its tab. Quiet: no chips, no footer, no copy. */
  .modal-bg.finder-bg { align-items: flex-start; padding-top: 13vh; background: rgb(0 0 0 / 16%); animation: fbg-in 160ms var(--fade); }
  .finder { --pick: rgb(0 0 0 / 5.5%); width: clamp(600px, 54vw, 780px); max-width: 100%; display: flex; flex-direction: column; background: var(--panel); border-radius: 16px; overflow: hidden;
    box-shadow: 0 0 0 0.5px rgb(0 0 0 / 12%), 0 2px 4px rgb(0 0 0 / 4%), 0 16px 40px -8px rgb(0 0 0 / 22%); animation: finder-in 200ms var(--move); transform-origin: 50% 0; }
  @keyframes finder-in { from { opacity: 0; transform: translateY(-4px) scale(.985); } }
  @keyframes fbg-in { from { background: transparent; } }
  .fq { display: flex; align-items: center; gap: 12px; padding: 0 22px; height: 62px; color: var(--faint); }
  .fq input { flex: 1; min-width: 0; height: 100%; border: 0; background: none; outline: none; font-size: 17px; letter-spacing: -0.01em; color: var(--fg); }
  .fq input::placeholder { color: var(--faint); }
  .fq input::-webkit-search-cancel-button { display: none; }
  .flist { position: relative; overflow: auto; max-height: min(540px, 62vh); padding: 8px; border-top: 0.5px solid var(--sep); scrollbar-width: thin; }
  .flist:empty, .finder.blank .flist { display: none; }
  .flist ul { list-style: none; margin: 0; padding: 0; }
  .flist .fh { padding: 12px 12px 5px; color: var(--faint); font-size: 12px; font-weight: 500; }
  .flist .fh:first-child { padding-top: 4px; }
  .fpick { position: absolute; left: 8px; right: 8px; top: 0; height: 40px; border-radius: 9px; background: var(--pick); pointer-events: none; transition: transform 140ms var(--move); }
  .fpick.still { transition: none; }
  .fi { all: unset; position: relative; box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 100%; height: 40px; padding: 0 12px; border-radius: 9px; cursor: default; color: var(--fg); }
  .fi .ti { flex: none; display: flex; color: var(--faint); transition: color 120ms var(--fade); }
  .fi.on .ti { color: var(--soft); }
  .fi .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14.5px; }
  .finder.q .fi .name { color: var(--soft); }
  .fi .name b { font-weight: 500; color: var(--fg); }
  .fi .dot { flex: none; width: 5px; height: 5px; border-radius: 50%; background: var(--faint); opacity: .7; }
  .fi .ret { flex: none; display: flex; color: var(--faint); opacity: 0; transition: opacity 120ms var(--fade); }
  .fi.on .ret { opacity: 1; }
  .fi.on .dot { display: none; }
  .fnone { padding: 28px 12px 30px; text-align: center; color: var(--faint); font-size: 14px; }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .finder { --pick: rgb(255 255 255 / 6.5%); background: #222220; box-shadow: 0 0 0 0.5px rgb(255 255 255 / 12%), 0 16px 48px -8px rgb(0 0 0 / 70%); } :root:not([data-theme="light"]) .finder-bg { background: rgb(0 0 0 / 36%); } }
  :root[data-theme="dark"] .finder { --pick: rgb(255 255 255 / 6.5%); background: #222220; box-shadow: 0 0 0 0.5px rgb(255 255 255 / 12%), 0 16px 48px -8px rgb(0 0 0 / 70%); }
  :root[data-theme="dark"] .finder-bg { background: rgb(0 0 0 / 36%); }
  @media (prefers-reduced-motion: reduce) { .finder, .finder-bg { animation: none; } .fpick { transition: none; } }
  /* desktop app on macOS: the page draws under the window's title bar, next to its buttons */
  .dragstrip { display: none; }
  body.overlay:not(.h) .brand { padding-left: 76px; }
  body.overlay:not(.h) .dragstrip { display: block; position: fixed; left: 252px; right: 0; top: 0; height: 8px; z-index: 40; }
  body.overlay.h #top { padding-left: 84px; }

  /* settings: a page per topic, nav on the left */
  html:has(body.setonly), body.setonly { background: transparent; }
  body.setonly > :not(#modal) { display: none !important; }
  .modal-bg { position: fixed; inset: 0; background: rgb(0 0 0 / 28%); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 50; }
  .set-dlg { --set-nav: #f5f7fa; --set-card: #f9fafc; --set-exp: #7a5af5; --set-exp-soft: #f1edfe; --set-warn: #b45309; position: relative; display: flex; width: clamp(780px, 72vw, 1040px); max-width: 100%; height: clamp(580px, 80vh, 760px); max-height: calc(100vh - 32px); background: var(--panel); border-radius: 16px; font-size: 14px; box-shadow: var(--pop); overflow: hidden; animation: set-in 160ms var(--fade); }
  @keyframes set-in { from { opacity: 0; transform: scale(.985); } }
  .set-nav { flex: none; width: 228px; display: flex; flex-direction: column; gap: 2px; padding: 18px 12px 14px; background: var(--set-nav); border-right: 1px solid var(--hair); }
  .set-nav h2 { margin: 0; padding: 2px 10px 14px; font-size: 16px; font-weight: 600; }
  .set-find { display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 10px; margin: 0 0 12px; border-radius: 8px; background: var(--panel); box-shadow: 0 0 0 0.5px var(--hair); color: var(--faint); }
  .set-find:focus-within { box-shadow: 0 0 0 2px var(--accent); }
  .set-find input { flex: 1; min-width: 0; height: 100%; border: 0; padding: 0; background: none; outline: none; font-size: 13.5px; color: var(--fg); -webkit-appearance: none; appearance: none; }
  .set-find input::placeholder { color: var(--faint); }
  .set-find input::-webkit-search-cancel-button { display: none; }
  .set-items { display: flex; flex-direction: column; gap: 2px; }
  .set-ni { display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 10px; border: 0; border-radius: 8px; background: none; color: var(--soft); font-size: 14px; text-align: left; }
  .set-ni svg { color: var(--muted); }
  .set-ni:hover { background: var(--row-hover); }
  .set-ni[aria-selected="true"] { background: var(--sel); color: var(--fg); font-weight: 500; }
  .set-ni[aria-selected="true"] svg { color: var(--fg); }
  .set-ni.dim { opacity: .45; }
  .set-ni:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .set-ni > span:first-of-type { flex: 1; }
  .set-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--set-warn); }
  .set-sep { height: 1px; margin: 8px 6px; background: var(--hair); }
  .set-ver { margin-top: auto; padding: 8px 10px 0; font-size: 12px; color: var(--faint); }
  .set-x { position: absolute; top: 14px; right: 14px; width: 28px; height: 28px; }
  .set-main { flex: 1; min-width: 0; overflow: auto; padding: 30px 40px 36px; }
  .set-main section[hidden] { display: none; }
  .set-main h3 { margin: 0 0 3px; font-size: 20px; font-weight: 600; letter-spacing: -.01em; }
  .set-sub { margin: 0 0 22px; color: var(--muted); font-size: 13.5px; }
  .set-main.searching h3 { font-size: 14px; margin-bottom: 8px; }
  .set-main.searching .set-sub { display: none; }
  .set-main.searching section + section { margin-top: 18px; }
  .set-none { color: var(--muted); }
  .set-g { margin: 0 0 22px; }
  .set-g[hidden], .set-row[hidden], .set-flag[hidden], .set-agrid[hidden] { display: none; }
  .set-g > h4 { margin: 0 0 8px; font-size: 12.5px; font-weight: 600; color: var(--muted); }
  .set-card { border-radius: 12px; background: var(--set-card); box-shadow: 0 0 0 0.5px var(--hair); }
  .set-row { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 10px 16px; border-top: 1px solid var(--sep); }
  .set-row:first-child, .set-card > [hidden] + .set-row { border-top: 0; }
  .set-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  /* A row's label keeps room to read; when the control doesn't fit beside it, the control goes under. */
  .set-row { flex-wrap: wrap; }
  .set-row > .set-t { min-width: 160px; }
  .set-t > span:first-child { display: flex; align-items: center; gap: 7px; }
  .set-m { color: var(--muted); font-size: 13px; line-height: 1.4; }
  .set-path { font: 12.5px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--soft); overflow-wrap: anywhere; }
  /* Settings › Projects: the projects on the left, the picked one on the right. */
  .set-pm { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 50%; font-size: 11px; font-weight: 600; text-transform: uppercase; }
  .set-pm svg { width: 54%; height: 54%; }
  .set-pm.big { width: 52px; height: 52px; font-size: 20px; }
  .set-pm.sm { width: 20px; height: 20px; font-size: 9.5px; }
  .set-pm.add { background: var(--row-hover); color: var(--muted); }
  .set-pm.add svg { width: 12px; height: 12px; }
  .set-main.pj-on { padding: 0; overflow: hidden; }
  .set-main.pj-on .set-pages, .set-main.pj-on section[data-setsec="projects"], .set-main.pj-on section[data-setsec="connections"] { position: relative; height: 100%; }
  .set-main.pj-on section[data-setsec="projects"] > h3, .set-main.pj-on section[data-setsec="projects"] > .set-sub,
  .set-main.pj-on section[data-setsec="connections"] > h3, .set-main.pj-on section[data-setsec="connections"] > .set-sub { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  /* Settings › Connections: the same layout, servers as squares (projects are circles). */
  .set-pjr .h.warn { color: var(--warn); }
  .set-pjr.off .n { color: var(--muted); }
  .set-stat.warn i { background: var(--warn); }
  .set-stat.warn { color: var(--warn); }
  .tool-n { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; }
  .cn-used { margin-left: 8px; padding: 1px 7px; border-radius: 9px; background: var(--hover); color: var(--muted); font-size: 11.5px; font-weight: 500; }
  .cn-every { color: var(--muted); font-size: 13px; white-space: nowrap; margin-right: 4px; }
  .cn-away { margin: 8px 10px 0; font-size: 12.5px; }
  .cn-found { display: flex; align-items: center; gap: 10px; padding: 9px 2px; font-size: 13.5px; }
  .cn-found + .cn-found { box-shadow: 0 -0.5px 0 var(--hair); }
  .cn-found .grow { flex: 1; min-width: 0; }
  .cn-found .set-m { display: block; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cn-found input { margin: 0; accent-color: var(--accent); }
  .cn-or { display: flex; align-items: center; gap: 10px; margin: 16px 0 14px; color: var(--faint); font-size: 12px; }
  .cn-or::before, .cn-or::after { content: ""; flex: 1; height: 0.5px; background: var(--sep); }
  .set-sheet.cn-sheet { width: 460px; max-height: calc(100% - 96px); overflow: auto; }
  .set-pj { display: flex; height: 100%; }
  .set-pjl { flex: 0 0 clamp(176px, 20vw, 240px); display: flex; flex-direction: column; gap: 2px; padding: 16px 10px; overflow: auto; border-right: 0.5px solid var(--sep); }
  .set-pjd { flex: 1; min-width: 0; overflow: auto; padding: 30px clamp(20px, 3vw, 36px) 36px; container-type: inline-size; }
  @container (max-width: 350px) {
    .set-pjd.set-pjd .set-row { flex-wrap: wrap; row-gap: 8px; }
    .set-pjd.set-pjd .set-row > .set-t { flex-basis: 100%; }
    .set-pjd.set-pjd .set-pinp.set-pjin { flex: 1 1 100%; }
    .set-pjtop { flex-wrap: wrap; }
  }
  .set-pjr { display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 10px; border: 0; border-radius: 8px; background: none; color: var(--fg); font: inherit; font-size: 13.5px; text-align: left; cursor: pointer; }
  .set-pjr:hover { background: var(--row-hover); }
  .set-pjr.on { background: var(--sel); }
  .set-pjr .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .set-pjr .h { flex: none; color: var(--faint); font-size: 12px; }
  .set-pjr.add { color: var(--muted); margin-top: 4px; }
  .set-pjtop { display: flex; align-items: center; gap: 14px; margin: 0 0 22px; }
  .set-pjtop > .set-t { gap: 3px; flex: 1 1 auto; min-width: 0; }
  .set-pjtop .set-pjn, .set-pjtop .set-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .set-pjtop > .set-btn { flex: none; }
  .set-pjn { font-size: 17px; font-weight: 600; }
  .set-pjdw { position: relative; flex: none; display: inline-flex; padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; }
  .set-pjdw:focus-visible { outline: none; }
  .set-pjdw:focus-visible .set-pm { box-shadow: 0 0 0 2px var(--panel), 0 0 0 3.5px var(--accent); }
  .set-pjed { position: absolute; right: -3px; bottom: -3px; width: 20px; height: 20px; display: grid; place-items: center; border-radius: 50%; background: var(--panel); color: var(--muted); box-shadow: 0 0 0 0.5px var(--hair), 0 1px 2px rgb(0 0 0 / 12%); transition: color .12s; }
  .set-pjed svg { width: 11px; height: 11px; }
  .set-pjdw:hover .set-pjed { color: var(--fg); }
  .set-pinp.set-pjin { flex: 0 0 200px; }
  .set-pjd .set-row { flex-wrap: nowrap; }
  .set-pjd .set-row > .set-t { flex: 1 1 auto; min-width: 96px; }
  .set-live { display: inline-block; width: 7px; height: 7px; margin-right: 6px; border-radius: 50%; background: var(--live); vertical-align: 1px; }
  .set-bad { color: var(--del-fg); }
  .set-sheetbg { position: absolute; inset: 0; z-index: 5; display: flex; align-items: flex-start; justify-content: center; padding-top: 56px; background: rgb(0 0 0 / 22%); border-radius: 0 16px 16px 0; }
  .set-sheet { width: 420px; padding: 20px; border-radius: 14px; background: var(--panel); box-shadow: var(--pop); }
  .set-sheet h4 { margin: 0 0 16px; font-size: 16px; font-weight: 600; }
  .set-fl { display: block; margin: 0 0 6px; color: var(--muted); font-size: 12.5px; font-weight: 500; }
  .set-fin { display: flex; align-items: center; gap: 8px; height: 34px; margin: 0 0 14px; padding: 0 10px; border-radius: 8px; background: var(--hover); box-shadow: 0 0 0 0.5px var(--hair); }
  .set-fin > svg { flex: none; width: 15px; height: 15px; color: var(--muted); }
  .set-fin input { flex: 1; min-width: 0; border: 0; background: none; color: var(--fg); font: inherit; font-size: 13.5px; outline: none; }
  .set-lnk { flex: none; border: 0; background: none; color: var(--muted); font: inherit; font-size: 13px; cursor: pointer; }
  .set-lnk:hover { color: var(--fg); }
  .set-sheetacts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
  /* The project look picker (Settings › Projects, the switcher, Add project) */
  .pjk { position: fixed; z-index: 1000; width: 372px; padding: 16px; border-radius: 14px; background: var(--panel); box-shadow: var(--pop); color: var(--fg); font-size: 14px; }
  .pjk:focus { outline: none; }
  .pjk-hd { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
  .pjk-d { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 50%; font-size: 18px; font-weight: 600; text-transform: uppercase; }
  .pjk-d svg { width: 54%; height: 54%; }
  .pjk-t { font-size: 15px; font-weight: 600; }
  .pjk-lab { margin: 0 0 8px; color: var(--muted); font-size: 12.5px; font-weight: 500; }
  .pjk-sws { display: grid; grid-template-columns: repeat(12, 1fr) auto; gap: 5px; align-items: center; margin-bottom: 18px; }
  .pjk-sw { justify-self: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 50%; background: oklch(.68 .15 var(--ph)); box-shadow: inset 0 0 0 0.5px rgb(0 0 0 / 12%); cursor: pointer; }
  .pjk-sw.on { box-shadow: 0 0 0 2px var(--panel), 0 0 0 3.5px oklch(.68 .15 var(--ph)); }
  .pjk-shuf { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 7px; background: none; color: var(--muted); cursor: pointer; }
  .pjk-shuf:hover { background: var(--row-hover); color: var(--fg); }
  .pjk-shuf svg { width: 16px; height: 16px; }
  .pjk-ics { display: grid; grid-template-columns: repeat(9, 1fr); grid-auto-rows: 36px; gap: 2px; height: 228px; align-content: start; overflow: auto; scrollbar-width: thin; margin: 0 -4px; padding: 0 4px; }
  .pjk-ic { display: flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--soft); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  .pjk-ic svg { width: 18px; height: 18px; stroke-width: 1.8; }
  .pjk-ic:hover { background: var(--row-hover); color: var(--fg); }
  .pjk-ic.on { background: oklch(var(--pm-bg) var(--ph)); color: oklch(var(--pm-fg) var(--ph)); }
  .pjk-ft { display: flex; align-items: center; justify-content: space-between; margin-top: 14px; padding-top: 12px; border-top: 0.5px solid var(--sep); }
  .pjk-lnk { padding: 0; border: 0; background: none; color: var(--muted); font: inherit; font-size: 13px; cursor: pointer; }
  .pjk-lnk:hover { color: var(--fg); }
  .pjk-done { padding: 6px 14px; border: 0; border-radius: 8px; background: var(--fg); color: var(--panel); font: inherit; font-size: 13.5px; font-weight: 500; cursor: pointer; }
  .set-sheet .pjk-ics { height: 196px; }
  .set-st { display: block; margin-top: 2px; font-size: 12.5px; color: var(--soft); }
  .set-ic { display: inline-flex; }
  .set-ic:empty { width: 14px; }
  .set-ok { color: var(--live); }
  .set-bad { color: var(--set-warn); }
  .set-acts { display: flex; gap: 8px; }
  .set-seg { flex: none; display: inline-flex; padding: 2px; border-radius: 8px; background: var(--hover); box-shadow: 0 0 0 0.5px var(--hair); }
  .set-seg button { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 12px; border: 0; border-radius: 6px; background: none; color: var(--soft); font-size: 13px; }
  .set-seg button[aria-checked="true"] { background: var(--panel); color: var(--fg); font-weight: 500; box-shadow: 0 0 0 0.5px var(--hair), 0 1px 2px rgb(0 0 0 / 8%); }
  .set-seg button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .set-btn { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 13px; border: 0; border-radius: 8px; background: var(--hover); box-shadow: 0 0 0 0.5px var(--hair); font-size: 13px; font-weight: 500; white-space: nowrap; }
  .set-btn:hover { background: var(--sel); }
  .set-btn:disabled { opacity: .6; cursor: default; }
  a.set-btn { color: inherit; text-decoration: none; }
  .set-sw:disabled { opacity: .5; cursor: default; }
  .set-ts-url { font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--ink); overflow-wrap: anywhere; }
  .set-ts-btns { display: flex; gap: 6px; flex: none; }
  .set-btn.pri { background: var(--ink); color: var(--on-ink); box-shadow: none; }
  .set-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .set-row > .set-t > span > .set-btn { margin-left: -13px; background: none; box-shadow: none; color: var(--accent); font-weight: 400; }
  .set-sw { appearance: none; -webkit-appearance: none; flex: none; position: relative; width: 34px; height: 20px; margin: 0; border-radius: 10px; background: var(--done); cursor: pointer; transition: background 120ms; }
  .set-sw::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgb(0 0 0 / 22%); transition: left 120ms var(--fade); }
  .set-sw:checked { background: var(--accent); }
  .set-sw.exp:checked { background: var(--set-exp); }
  .set-sw:checked::after { left: 16px; }
  .set-sw:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .set-agrid { display: grid; grid-template-columns: minmax(min-content, 1fr) minmax(128px, 224px) minmax(128px, 156px); }
  .set-aname .set-t > span:first-child { white-space: nowrap; }
  .set-aname .set-stat { white-space: normal; }
  /* Too narrow for name, model and effort side by side: each agent's controls go under its name. */
  /* A phone: the list of projects or servers runs across the top, the picked one below. */
  @media (max-width: 560px) {
    .set-pj { flex-direction: column; }
    .set-pjl { flex: none; flex-direction: row; gap: 4px; padding: 8px 10px; overflow-x: auto; overflow-y: hidden; border-right: 0; border-bottom: 0.5px solid var(--sep); }
    .set-pjr { width: auto; flex: none; }
    .set-pjr.add .n { white-space: nowrap; }
    .cn-away { flex: 1 0 150px; margin: 0 6px; align-self: center; font-size: 12px; }
    .set-pjd { padding: 20px 16px 28px; }
  }
  @media (max-width: 740px) {
    .set-agrid:not(.set-pfgrid) { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
    .set-agrid:not(.set-pfgrid) .set-hd:first-child { grid-column: span 2; }
    .set-agrid:not(.set-pfgrid) .set-hd:not(:first-child) { display: none; }
    .set-aname { grid-column: span 2; }
    .set-aname + .set-acell { padding-left: 14px; border-top: 0; }
    .set-aname + .set-acell + .set-acell { border-top: 0; }
  }
  .set-hd { padding: 11px 0 4px; font-size: 12px; color: var(--faint); }
  .set-hd:first-child { padding-left: 16px; }
  .set-acell { display: flex; align-items: center; min-width: 0; padding: 11px 12px 11px 0; border-top: 1px solid var(--sep); }
  .set-aname { gap: 10px; padding-left: 16px; }
  .set-acell .sel { width: 100%; max-width: 100%; min-width: 0; text-overflow: ellipsis; }
  .set-acell input.ad-inp { width: 100%; height: 32px; padding: 0 10px; border: 0; border-radius: 8px; background: var(--hover); color: var(--fg); font: inherit; }
  .set-acell input.ad-inp:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .set-afix { grid-column: span 2; color: var(--faint); font-size: 13px; }
  .set-agrid + .set-row { border-top: 1px solid var(--sep); min-height: 46px; }
  .set-dim { color: var(--muted); }
  .set-pform { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0; }
  .set-pinp { flex: 1; min-width: 0; height: 32px; padding: 0 11px; border: 0; border-radius: 8px; background: var(--hover); box-shadow: 0 0 0 0.5px var(--hair); color: var(--fg); font: 12.5px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .set-pinp:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .set-stat { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); white-space: nowrap; }
  /* Each folder on its own line, its Claude Code and Codex profiles side by side under it. */
  .set-agrid.set-pfgrid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .set-pfgrid > .set-hd:first-child { display: none; }
  .set-pfgrid > .set-hd:nth-child(2) { padding-left: 16px; }
  .set-pfgrid > .set-pff { grid-column: span 2; padding-bottom: 0; }
  .set-pfgrid > .set-pff + .set-acell { padding-left: 16px; border-top: 0; }
  .set-pfgrid > .set-pff + .set-acell + .set-acell { border-top: 0; }
  .set-pff { padding-left: 16px; gap: 4px; }
  .set-pff .set-path { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--fg); }
  .set-pfgrid > .set-acell .sel { width: 100%; }
  .set-pfx { flex: none; width: 24px; height: 24px; opacity: 0; }
  .set-pff:hover .set-pfx, .set-pfx:focus-visible { opacity: 1; }
  .set-pfx svg { width: 12px; height: 12px; }
  .set-stat i { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--live); }
  .set-stat.off i { background: var(--done); }
  .set-flag { display: flex; gap: 14px; align-items: flex-start; padding: 15px 16px; border-top: 1px solid var(--sep); }
  .set-flag:first-child { border-top: 0; }
  .set-flag .set-t { gap: 3px; }
  .set-fn { font-weight: 500; }
  .set-flag .set-sw { margin-top: 1px; }
  .set-badge { display: inline-flex; align-items: center; height: 18px; padding: 0 7px; border-radius: 99px; background: var(--set-exp-soft); color: var(--set-exp); font-size: 10.5px; font-weight: 600; letter-spacing: .02em; }
  .set-badge.beta { background: var(--accent-soft); color: var(--accent); }
  .set-badge.grad { background: color-mix(in srgb, var(--live) 14%, transparent); color: var(--live); }
  .set-badge.new { background: var(--old-bg); color: var(--old); }
  .set-banner { display: flex; gap: 10px; align-items: flex-start; margin: 0 0 18px; padding: 12px 14px; border-radius: 12px; background: var(--set-exp-soft); font-size: 13.5px; line-height: 1.45; }
  .set-banner svg { color: var(--set-exp); margin-top: 1px; }
  .sel { flex: none; height: 30px; padding: 0 26px 0 10px; border: 0; border-radius: 8px; background: var(--hover) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 9px center; color: var(--fg); appearance: none; -webkit-appearance: none; cursor: pointer; }
  .sel:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .sel:disabled { color: var(--faint); cursor: default; }
  .sel.ad-sel { max-width: 200px; text-overflow: ellipsis; }
  .set-acell .sel.ad-sel { max-width: 100%; }
  .set-dlg .sel { height: 32px; font-size: 13.5px; }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .set-dlg { --set-nav: #16181d; --set-card: #1e2127; --set-exp: #a995ff; --set-exp-soft: #2a2442; --set-warn: #fbbf24; } }
  :root[data-theme="dark"] .set-dlg { --set-nav: #16181d; --set-card: #1e2127; --set-exp: #a995ff; --set-exp-soft: #2a2442; --set-warn: #fbbf24; }
  @media (max-width: 700px) {
    .set-dlg { flex-direction: column; height: calc(100vh - 32px); }
    .set-nav { width: auto; border-right: 0; border-bottom: 1px solid var(--hair); padding: 12px 12px 8px; }
    .set-nav h2 { padding: 0 4px 10px; }
    .set-items { flex-direction: row; overflow-x: auto; }
    .set-ni { flex: none; }
    .set-sep, .set-ver { display: none; }
    .set-main { padding: 16px; }
    .set-acell .sel { width: 100%; }
    .set-row { flex-wrap: wrap; }
  }
  @media (prefers-reduced-motion: reduce) { .set-dlg { animation: none; } .set-sw, .set-sw::after { transition: none; } }

  @media (max-width: 760px) {
    body { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
    #side { max-height: 36vh; }
    #main { padding: 0 8px 8px; }
    .body { flex-direction: column; }
    .versions { flex: none; max-height: 30vh; }
    .diffpane { border-left: 0; border-top: 1px solid var(--bg); }
    .body > .fb, .cv > .fb { left: 8px; right: 8px; width: auto; top: auto; max-height: 55%; }
    .isles.fbon { right: 0; }
    .body.fbon > .stage { padding-right: 12px; }
    .body > .fb, .cv > .fb { animation-name: fb-up; }
    .body > .fb.out, .cv > .fb.out { animation-name: fb-down; }
    @keyframes fb-up { from { opacity: 0; transform: translateY(20px); } }
    @keyframes fb-down { to { opacity: 0; transform: translateY(20px); } }
    .isl.tc { top: 54px; }
    .stage.sheet, .editor, .body.hist { padding-top: 98px; }
    .isl .rs, .isl .rf span { display: none; }
    .isles .tb.rf { padding: 0 6px; }
    .isles .ld-wide, .isles .ld-src, .isles .ld-pill span { display: none; }
    .isles .ld-wrap { position: static; }
    .ld-narrow { display: block; }
    .ld-note { top: 98px; }
    .float .title, .float .agent { display: none; }
    body.h #top { flex-wrap: wrap; height: auto; row-gap: 6px; padding-top: 6px; }
    body.h #top .grow { display: none; }
    .xtabs { flex: 0 1 auto; max-width: calc(100% - 44px); }
    .xtab { max-width: 120px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .isles, .isl, .isl.enter, .dock .thumb, .dock .m, .stage, .body > .fb, .cv > .fb, .xind, .xtab, .xtab .x, .xtab .ti, ul.list a, .gh, .gh .gn .chev svg, .gh .gn, .gh .cnt, .gh .br, .gb, ul.list li, ul.list a .rpin, .scope, .sact, .conn, [data-tip]::after { transition: none !important; animation: none !important; }
  }
${ONBOARDING_CSS}
${NEW_CSS}
${NTP_CSS}
${GH_CSS}
</style>
</head>
<body>
<script>
// Before anything paints: which frame of the workbench this is, and the theme. The page's own
// script is long and comes last, so without this the browser can first draw the full viewer's
// chrome (and the system's theme) in a frame that is only a sidebar, a pane or a dialog.
(() => {
  const q = new URLSearchParams(location.search);
  const embed = q.get('app') === 'desktop' ? q.get('embed') : null;
  let p = {};
  try { p = JSON.parse(localStorage.getItem('arteffect.prefs') || '{}') || {}; } catch {}
  if (p.theme === 'light' || p.theme === 'dark') document.documentElement.dataset.theme = p.theme;
  const tabs = p.tabs === 'horizontal' || p.tabs === 'vertical' ? p.tabs : q.get('app') === 'desktop' && !embed ? 'horizontal' : 'vertical';
  const c = document.body.classList;
  c.toggle('h', embed === '1' || (embed !== 'list' && tabs === 'horizontal'));
  c.toggle('embed', embed === '1');
  c.toggle('sidelist', embed === 'list');
  c.toggle('setonly', embed === 'settings');
  c.toggle('swonly', embed === 'switcher');
  c.toggle('tbar', embed === 'list' && tabs === 'horizontal');
})();
</script>
<div class="dragstrip" data-tauri-drag-region></div>
<header id="top" data-tauri-drag-region>
  <div class="xstrip"><span class="xind" id="xind" aria-hidden="true"></span><nav class="xtabs" id="xtabs" aria-label="Open exhibits"></nav></div>
  <button class="ib" id="addTab" aria-label="Open an exhibit" data-tip="Open an exhibit" aria-haspopup="dialog"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
  <span class="grow" data-tauri-drag-region></span>
  <button class="updpill" data-updpill hidden><i></i>Restart to update</button>
  <button class="ib" data-find aria-label="Search exhibits" data-tip="Search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg></button>
  <button class="ib tip-end" data-settings aria-label="Settings" data-tip="Settings"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button>
</header>
<div id="wbar" role="toolbar" aria-label="Shells and exhibits"><button class="ib" id="wbSide" aria-label="Switch to the sidebar" title="Switch to the sidebar"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M9.5 4.5v15"/></svg></button><button class="wb-proj" id="wbProj" aria-haspopup="dialog"><span class="wpi" id="wbProjIcon"></span><span class="wn" id="wbProjName"></span><span class="pd" id="wbProjDot" hidden></span><span class="ud"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 9l4-4 4 4M8 15l4 4 4-4"/></svg></span></button><span class="wb-sep" aria-hidden="true"></span><div class="wb-tabs" id="wbTabs" role="tablist"></div><button class="wb-more" id="wbMore" aria-haspopup="menu" aria-expanded="false" hidden></button><button class="ib wb-plus" id="wbPlus" aria-label="New" aria-haspopup="menu" aria-expanded="false" title="New terminal, exhibit or agent"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button><span class="grow"></span><button class="ib" data-settings aria-label="Settings" title="Settings"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button></div>
<nav id="side" aria-label="Exhibits">
  <div class="brand" data-tauri-drag-region><span class="conn" id="conn" hidden></span></div>
  <div class="wtop"><button class="ib" data-wnew aria-label="New" aria-haspopup="menu" aria-expanded="false" data-tip="New"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button><button class="ib tip-end" data-wside aria-label="Switch to tabs on top" data-tip="Tabs on top"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M3 10h18"/></svg></button></div>
  <div class="sscope" id="sscope" hidden>
    <button class="scope" id="scopeBtn" aria-haspopup="menu" aria-expanded="false"><span class="rp" id="scopeIcon"></span><span class="st"><span class="t" id="scopeName">All exhibits</span><span class="s" id="scopeSub" hidden></span></span><span class="ud"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 9l4-4 4 4M8 15l4 4 4-4"/></svg></span></button>
  </div>
  <button class="sact nx-newb" data-new aria-label="New exhibit"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h8"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg><span>New exhibit</span></button>
  <div class="sact sterm" role="button" tabindex="0" data-newterm-top aria-label="New terminal" title="A new shell (Ctrl+Shift+T)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M7.5 10l2.5 2-2.5 2M12.5 14h4"/></svg><span>New terminal</span></div>
  <button class="sact" data-find aria-label="Search exhibits"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg><span>Search</span></button>
  <label class="sfind"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg><input id="sideq" type="search" placeholder="Filter" autocomplete="off" spellcheck="false" aria-label="Filter shells and exhibits"></label>
  <ul class="list" id="list"></ul>
  <button class="updrow" data-updpill hidden><i></i><span>Update ready</span><b>Restart</b></button>
  <div class="sfoot">
    <div class="who" id="meBtn"><span class="me" id="meInit" aria-hidden="true"></span><span id="meName"></span></div>
    <button class="ib tip-up tip-end" data-settings aria-label="Settings" data-tip="Settings"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button>
  </div>
</nav>
<main id="main"></main>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<div id="health" role="region" aria-label="Setup problems" hidden></div>
<div id="modal"></div>
${ONBOARDING_HTML}
<script>
${ORDER_JS}
${LAST_PAGE_JS}
${COMMENT_MD_JS}
${ZOOM_RECT_JS}
${NEW_JS}
const I = {
  back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  down: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  select: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 3l14 8-6 2-2 6z"/></svg>',
  comment: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  history: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
  check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  undo: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
  up: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  open: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  pencil: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/></svg>',
  clock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
  reload: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/></svg>',
  desktop: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  tablet: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/></svg>',
  phone: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/></svg>',
  hand: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11V5a1.5 1.5 0 0 1 3 0v5"/><path d="M12 10V4a1.5 1.5 0 0 1 3 0v6"/><path d="M15 10V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-4.6-2.2L4 15a1.6 1.6 0 0 1 2.4-2l2.6 2.4V11"/></svg>',
  download: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  spark: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg>',
  close: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  x: '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg>',
  folder: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  home: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/></svg>',
  stack: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>',
  tick: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  dots: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg>',
  hchev: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>',
  chev: '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4l2.5 2.5L7.5 4"/></svg>',
  popout: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-8 8"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>',
  pin: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 15v5"/></svg>',
  pinned: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 15v5" fill="none"/></svg>',
  branch: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10M18 10c0 4-5 4-11 7"/></svg>',
};
/** Toolbar icons: 16px at a 1.5 stroke (the dock draws them at 18). */
const sv = (d, n) => '<svg width="' + (n || 16) + '" height="' + (n || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const J = {
  reconnect: sv('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M7.5 10l2.5 2-2.5 2M12.5 14h4"/>', 15),
  copy: sv('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>', 15),
  clock: sv('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 15),
  chev: sv('<path d="M7 10l5 5 5-5"/>', 12),
  pointer: sv('<path d="M6 4l13 6.5-5.6 1.9L11.5 18z"/>', 18),
  comment: sv('<path d="M5 5.5h14a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1H10l-4.5 3.5V16H5a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1z"/>', 18),
  present: sv('<path d="M8.5 6.5v11l9-5.5z" fill="currentColor" stroke="none"/>', 15),
  commentSm: sv('<path d="M5 5.5h14a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1H10l-4.5 3.5V16H5a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1z"/>', 15),
  pencil: sv('<path d="M5 19l1-4L16 5l3 3L9 18z"/><path d="M14 7l3 3"/>', 18),
  note: sv('<path d="M5.5 4.5h13a1 1 0 0 1 1 1V14l-5.5 5.5h-8.5a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z"/><path d="M19.5 14h-4.5a1 1 0 0 0-1 1v4.5"/>', 18),
  hand: sv('<path d="M8.5 12.5V6a1.5 1.5 0 0 1 3 0v5"/><path d="M11.5 10.5V4.8a1.5 1.5 0 0 1 3 0v5.7"/><path d="M14.5 10.5V6.3a1.5 1.5 0 0 1 3 0v7.2a6.5 6.5 0 0 1-6.5 6.5h-.6a5 5 0 0 1-4.2-2.3l-2.4-3.8a1.4 1.4 0 0 1 2.2-1.7l2 2"/>', 18),
  click: sv('<path d="M9.5 9.5l10 3.8-4.4 1.5-1.5 4.4z"/><path d="M5.6 3.6l.7 2.5M3.6 5.6l2.5.7M10.6 4l-1.1 2.2M4 10.6l2.2-1.1"/>', 18),
  orbit: sv('<circle cx="12" cy="12" r="2.5"/><path d="M3.5 12c0-2.5 3.8-4.5 8.5-4.5s8.5 2 8.5 4.5-3.8 4.5-8.5 4.5"/><path d="M15 14.5l-3 2 3 2"/>', 18),
  more: sv('<circle cx="6" cy="12" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="18" cy="12" r="1.1" fill="currentColor"/>'),
  desktop: sv('<rect x="3.5" y="4.5" width="17" height="11.5" rx="1.5"/><path d="M9 20h6M12 16v4"/>', 15),
  tablet: sv('<rect x="5.5" y="3.5" width="13" height="17" rx="2"/><path d="M11 17.5h2"/>', 15),
  phone: sv('<rect x="7.5" y="3.5" width="9" height="17" rx="2"/><path d="M11 17.5h2"/>', 15),
  reload: sv('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>'),
  minus: sv('<path d="M7 12h10"/>'),
  prev: sv('<path d="M14 7l-5 5 5 5"/>'),
  next: sv('<path d="M10 7l5 5-5 5"/>'),
  plus: sv('<path d="M12 7v10M7 12h10"/>'),
  fit: sv('<path d="M4.5 9V4.5H9M19.5 9V4.5H15M4.5 15v4.5H9M19.5 15v4.5H15"/>'),
  reset: sv('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>'),
};
const TYPE = { html: 'HTML', markdown: 'Markdown', svg: 'SVG', data: 'Table', canvas: 'Board', cad: 'CAD', mermaid: 'Diagram', image: 'Image', pdf: 'PDF', slides: 'Deck', github: 'GitHub' };
/** What people can do with an exhibit, by kind (see src/kinds.ts). */
const KIND = { page: 'Page', picture: 'Picture', '3d': '3D', board: 'Board', deck: 'Deck' };
const KIND_OF = { html: 'page', markdown: 'page', data: 'page', svg: 'picture', mermaid: 'picture', image: 'picture', pdf: 'picture', cad: '3d', canvas: 'board', slides: 'deck' };
const kindOf = (a) => a.kind || KIND_OF[a.type] || 'page';
/** "Picture · PDF": the kind first, then the file format. */
/** A Page whose data arteffect keeps live (an interval on a data source) is a Dashboard. */
const isLiveEx = (a) => !!(a.live || (a.dataSources || []).some((s) => s.every));
const typeIcon = (a) => (a ? TYPE_ICON[isLiveEx(a) ? 'dashboard' : a.type] || '' : '');
const typeLabel = (a) => (isLiveEx(a) ? 'Dashboard' : KIND[kindOf(a)] || '') + (TYPE[a.type] && TYPE[a.type] !== KIND[kindOf(a)] ? ' · ' + TYPE[a.type] : '');
const ti = (d) => '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
/** Small type icons for the tabs. */
const TYPE_ICON = {
  html: ti('<path d="M8 8l-4 4 4 4M16 8l4 4-4 4"/>'),
  markdown: ti('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>'),
  svg: ti('<circle cx="7" cy="7" r="4"/><rect x="13" y="13" width="8" height="8" rx="1"/><path d="M10 10l3 3"/>'),
  data: ti('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>'),
  canvas: ti('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  mermaid: ti('<rect x="3" y="3" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/><path d="M6.5 8v8M6.5 12h11v4"/>'),
  cad: ti('<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>'),
  image: ti('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/>'),
  pdf: ti('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h1.5a1.5 1.5 0 0 1 0 3H9v-3zM9 16v2"/>'),
  slides: ti('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/>'),
  // A live dashboard (a Page whose data arteffect keeps live).
  dashboard: ti('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 15l3-3 3 2 4-5"/>'),
  // The GitHub Dashboard (github-dash.ts): a pull request's branches.
  github: ti('<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="19" r="2.2"/><path d="M6 7.2v9.6M18 16.8V10a3 3 0 0 0-3-3h-4M13 4.5 10.5 7 13 9.5"/>'),
};
const state = { exhibits: [], repos: [], repoFilter: null, agents: [], onEx: null,
  // The workbench's shells: from the app in its sidebar, from the status bridge elsewhere (D47).
  terms: [], machines: [], sshHosts: [], contentOrigin: '', q: '', current: null, detail: null, version: null, tab: 'preview', diffFor: null, fbShow: 'open', fbType: 'all', openThread: null, picking: false, pick: null,
  // How each type is shown, set from the exhibit bar.
  view: { width: 'desktop', md: 'rendered', bg: 'checker', data: 'table', cad: 'model', shade: 'solid', cbg: 'light', deck: 'slide' },
  // A deck being presented full screen.
  presenting: false,
  // A PDF's page count and the page in view, as its frame reports them.
  pdf: null };
const $ = (s) => document.querySelector(s);
// The desktop app loads the viewer with ?app=desktop, plus chrome=overlay on macOS,
// where the page draws under the window's title bar.
const QS = new URLSearchParams(location.search);
const APP = QS.get('app') === 'desktop';
const OVERLAY = APP && QS.get('chrome') === 'overlay';
// The desktop workbench (D28, D29) frames the viewer two ways. ?embed=1: one exhibit in a
// pane of the app's layout, with one tab, its exhibit (the picker swaps it in place).
// ?embed=list: the window's sidebar, the library list only, plus the app's terminals; a
// click asks the app to show that exhibit or terminal. Both pass on the app's layout keys.
const EMBED = APP && QS.get('embed') === '1';
const LIST = APP && QS.get('embed') === 'list';
// ?embed=settings: Settings over the whole workbench window (D37), opened by the sidebar or a
// pane, which are too small for it. Closing it tells the app to take it away.
const SETTINGS = APP && QS.get('embed') === 'settings';
// ?embed=switcher: the workbench's project switcher over the whole window (the sidebar's
// project button), like Settings: projects on the left, the picked one's shells and exhibits
// on the right. Picking tells the app, which takes it away.
const SWITCHER = APP && QS.get('embed') === 'switcher';
/** Framed by the workbench page: the desktop app's, or the same page in a browser. */
const FRAMED = (EMBED || LIST || SETTINGS || SWITCHER) && window.parent !== window;
// &host=browser: that page in a plain browser (the viewer serves it at /, e.g. over
// Tailscale), with no app around it: the same layout, but no shells to open or show.
const BROWSER = FRAMED && QS.get('host') === 'browser';
/** In a browser, the viewer may still offer this computer's shells (&shells=1, term-bridge.ts). */
const NOTERM = BROWSER && QS.get('shells') !== '1';
/** Framed by the desktop app's workbench, which can open agent sessions in its panes. */
const WORKBENCH = FRAMED && !BROWSER;
let paneVisible = true;
/** Agents put a status mark before their terminal title (Claude Code's ✳ when idle, a braille
 * spinner while working). The tab already shows the agent's logo and status, so drop the mark. */
function stripTitleMark(title) { return String(title).replace(/^[\\u2800-\\u28ff\\u2722-\\u273d\\u2217\\u00b7*·•\\s]+/u, ''); }
function cleanTermTitle(t) { return t && typeof t.title === 'string' ? Object.assign({}, t, { title: stripTitleMark(t.title) }) : t; }
/** Per-viewer preferences, kept in this browser (or the app's webview). */
// The workbench (any of its frames) starts with its sidebar; the app's old viewer window with tabs on top.
const prefs = { tabs: APP && !(EMBED || LIST || SETTINGS || SWITCHER) ? 'horizontal' : 'vertical', open: [] };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('arteffect.prefs') || '{}')); } catch {}
if (!Array.isArray(prefs.open)) prefs.open = [];
if (!Array.isArray(prefs.collapsed)) prefs.collapsed = [];
if (!Array.isArray(prefs.pinned)) prefs.pinned = [];
if (!prefs.order || typeof prefs.order !== 'object' || Array.isArray(prefs.order)) prefs.order = {};
if (!Array.isArray(prefs.more)) prefs.more = [];
if (typeof prefs.scope === 'string' && prefs.scope) state.repoFilter = prefs.scope;
// A pane's one exhibit isn't a tab, so an embedded viewer leaves the saved tabs as they are.
// A pane opened on an exhibit shows it from the start: an empty list would show the
// "Choose an exhibit" bar while it boots.
if (EMBED || LIST) prefs.open = EMBED && readHash().id ? [readHash().id] : [];
/** Remembers the board page in view as this exhibit's last page (prefs.lastPage), so it reopens there. */
function rememberPage(page) {
  if (!state.current || !page || (prefs.lastPage && prefs.lastPage[state.current] === page)) return;
  prefs.lastPage = notePage(prefs.lastPage, state.current, page);
  savePrefs();
}
// Every frame of the workbench (sidebar, panes, Settings) and every browser tab keeps its own
// copy of prefs. Saving writes only the settings this copy changed since it last read them and
// keeps the rest as stored, so a pane remembering a board page doesn't put back the sidebar
// order (or pins, or theme) it read when it opened.
let prefsSeen = prefsSnapshot(prefs);
function prefsSnapshot(p) { const o = {}; for (const k of Object.keys(p)) o[k] = JSON.stringify(p[k]); return o; }
function savePrefs() {
  try {
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem('arteffect.prefs') || '{}') || {}; } catch {}
    const out = Object.assign({}, stored);
    for (const k of new Set(Object.keys(prefs).concat(Object.keys(prefsSeen)))) {
      const mine = k in prefs ? JSON.stringify(prefs[k]) : undefined;
      if (mine === prefsSeen[k]) continue;
      if (mine === undefined) delete out[k];
      else out[k] = prefs[k];
    }
    // A pane's one exhibit isn't a tab: the saved tabs stay as they are.
    if (EMBED || LIST) { if (Array.isArray(stored.open)) out.open = stored.open; else delete out.open; }
    localStorage.setItem('arteffect.prefs', JSON.stringify(out));
    // Take up what other frames saved, so this copy is current too.
    for (const k of Object.keys(out)) if (k !== 'open' || !(EMBED || LIST)) prefs[k] = out[k];
    prefsSeen = prefsSnapshot(prefs);
    if (sidebarSync.loaded) pushSidebar();
  } catch {}
}
// The sidebar's order and pins also live in the home store (/api/sidebar): the Mac app's
// WKWebView can lose recent localStorage writes when the app quits, and a browser tab on another
// port has its own localStorage. A page starts from the server's copy and sends each change back.
const sidebarSync = { loaded: false, sent: '' };
const sidebarOf = (p) => JSON.stringify({ order: p.order || {}, pinned: p.pinned || [] });
function pushSidebar() {
  const now = sidebarOf(prefs);
  if (now === sidebarSync.sent) return;
  sidebarSync.sent = now;
  post('/api/sidebar', JSON.parse(now)).catch(() => { sidebarSync.sent = ''; });
}
let sidebarLoad = null;
function loadSidebar() {
  if (!sidebarLoad) sidebarLoad = api('/api/sidebar').then((s) => {
    sidebarSync.loaded = true;
    // Nothing kept there yet: hand over what this browser has.
    if (!s || !s.saved) return pushSidebar();
    const order = s.order && typeof s.order === 'object' && !Array.isArray(s.order) ? s.order : {};
    const pinned = Array.isArray(s.pinned) ? s.pinned : [];
    sidebarSync.sent = sidebarOf({ order, pinned });
    if (sidebarOf(prefs) === sidebarSync.sent) return;
    prefs.order = order;
    prefs.pinned = pinned;
    // As if another frame had saved them: kept in localStorage, not sent back.
    try {
      const stored = JSON.parse(localStorage.getItem('arteffect.prefs') || '{}') || {};
      localStorage.setItem('arteffect.prefs', JSON.stringify(Object.assign(stored, { order, pinned })));
    } catch {}
    prefsSeen.order = JSON.stringify(order);
    prefsSeen.pinned = JSON.stringify(pinned);
  }).catch(() => {});
  return sidebarLoad;
}
const horizontal = () => EMBED || (!LIST && prefs.tabs === 'horizontal');
/** To the app around an embedded viewer. */
// A comment's Show: the workbench switches to the shell its agent works in.
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest ? e.target.closest('[data-showpane]') : null;
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  toHost({ type: 'showpane', pane: Number(b.dataset.showpane) });
}, true);
function toHost(m) { if ((EMBED || LIST || SETTINGS || SWITCHER) && window.parent !== window) window.parent.postMessage(Object.assign({ arteffectEmbed: 1 }, m), '*'); }
function applyLayout() {
  document.body.classList.toggle('h', horizontal());
  document.body.classList.toggle('overlay', OVERLAY);
  document.body.classList.toggle('embed', EMBED);
  document.body.classList.toggle('sidelist', LIST);
  document.body.classList.toggle('setonly', SETTINGS);
  document.body.classList.toggle('swonly', SWITCHER);
  document.body.classList.toggle('noterm', NOTERM);
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const short = (v) => (v || '').slice(0, 7);
function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  if (s < 172800) return 'yesterday';
  return shortDate(iso);
}
function shortDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, d.getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}
async function api(path) {
  const r = await fetch(path);
  // Not JSON (a plain "Not found"): say what the server said, not WebKit's parse error.
  const body = await r.json().catch(() => { if (r.ok) throw new Error('The viewer sent something unexpected'); return {}; });
  if (!r.ok) throw Object.assign(new Error(body.error || r.statusText), { status: r.status });
  return body;
}
async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || r.statusText);
  return out;
}
let toastTimer = null;
function toast(text, action) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.toggle('act', !!action);
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { clearTimeout(toastTimer); t.classList.remove('on'); action.run(); };
    t.appendChild(b);
  }
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), action ? 4000 : 2400);
}

// ---- app updates ----------------------------------------------------------------
// The desktop app installs new releases in the background (desktop/src/update.rs) and
// reports its status here. Once one is installed, a pill offers the restart; quitting
// works too. Null outside the app, and in app builds that don't update themselves.
let appUpdate = null;
const appInvoke = (cmd) => window.__TAURI_INTERNALS__ ? window.__TAURI_INTERNALS__.invoke(cmd) : Promise.reject(new Error('Not in the app'));
function setAppUpdate(s) {
  appUpdate = s && s.enabled ? s : null;
  const ready = !!appUpdate && appUpdate.state === 'ready';
  document.querySelectorAll('[data-updpill]').forEach((b) => {
    b.hidden = !ready;
    if (ready) b.dataset.tip = 'arteffect ' + appUpdate.version + ' is installed. Restart to use it';
  });
  if (document.querySelector('#modalbg [data-setsec="general"]')) setPaint('general');
}
async function restartToUpdate() {
  try { await appInvoke('update_restart'); } catch (err) { toast('Could not restart: ' + err.message); }
}
async function checkAppUpdate() {
  try {
    const s = await appInvoke('update_check');
    setAppUpdate(s);
    if (s.state === 'idle') toast('arteffect ' + s.current + ' is the latest version');
  } catch (err) { toast('Could not check for updates: ' + err.message); }
}
if (APP) {
  window.addEventListener('arteffect:update', (e) => setAppUpdate(e.detail));
  appInvoke('update_status').then(setAppUpdate, () => {});
  document.querySelectorAll('[data-updpill]').forEach((b) => b.addEventListener('click', restartToUpdate));
}
/** Compares dotted versions numerically: negative when a is older than b. */
function cmpVersion(a, b) {
  const pa = String(a || '').split(/[.+-]/), pb = String(b || '').split(/[.+-]/);
  for (let i = 0; i < 3; i++) {
    const d = (parseInt(pa[i], 10) || 0) - (parseInt(pb[i], 10) || 0);
    if (d) return d;
  }
  return 0;
}

// ---- routing ------------------------------------------------------------------
function readHash() {
  const [raw, query] = location.hash.replace(/^#\\/?/, '').split('?');
  // The workbench encodes the id it puts here ("new:r_…" arrives as "new%3Ar_…").
  let id = raw;
  try { id = decodeURIComponent(raw); } catch {}
  const p = new URLSearchParams(query || '');
  return { id: id || null, version: p.get('v'), tab: p.get('tab') || 'preview' };
}
function writeHash() {
  const p = new URLSearchParams();
  if (state.version) p.set('v', state.version);
  if (state.tab !== 'preview') p.set('tab', state.tab);
  const h = state.current ? '#/' + state.current + (p.toString() ? '?' + p : '') : '#/';
  if (location.hash !== h) history.replaceState(null, '', h);
}

// ---- agents -------------------------------------------------------------------
// state.onEx: who is on the open exhibit (from /api/exhibits/:id/agents), or null until loaded.
/** Agents on the open exhibit that take comments (a stopped session doesn't). */
const onAgents = () => state.onEx ? state.onEx.agents.filter((a) => !a.stopped) : [];
function paintAgent() {
  const chip = $('#achip');
  if (chip) chip.outerHTML = agentsChipHtml();
  wireAgentsChip();
  if (cv.menu === 'agents') paintMenus();
}
let agentsSeq = 0;
/** Fetches who is on the open exhibit; cheap, so it runs on every presence or comment change. */
async function loadExAgents() {
  const id = state.current;
  const seq = ++agentsSeq;
  if (!id) { state.onEx = null; return; }
  try {
    const r = await api('/api/exhibits/' + encodeURIComponent(id) + '/agents');
    if (seq !== agentsSeq || id !== state.current) return;
    state.onEx = r;
    paintAgent();
  } catch {}
}
const agentMark = (key) => key && key !== 'agent' ? '<img src="' + LOGO(key) + '" alt="">' : I.spark;
/** Top right, before Comments: the agents on this exhibit with a live dot, or the last one, greyed. */
function agentsChipHtml() {
  const o = state.onEx;
  const live = o ? onAgents() : [];
  if (!o) return '<span id="achip" hidden></span>';
  // Comments here go to the comment agent and no session is on the exhibit: show who answers
  // (with a live dot while it does), never "No agent" or an old session.
  if (!live.length && o.comments) {
    const c = o.comments;
    const pst = c.running && Number.isInteger(c.pane) ? termStatus(termBy(c.pane)) : null;
    const tip = c.running ? c.name + (pst ? ': ' + pst.text : ' is on a comment here') : c.name + ' answers comments here';
    return '<span class="menuwrap" id="achip"><button class="tb achip tip-end' + (c.running ? ' on' : '') + '" data-menu="agents" aria-haspopup="menu" aria-expanded="' + (cv.menu === 'agents') + '" aria-label="' + esc(tip) + '" data-tip="' + esc(tip) + '">' +
      '<span class="alogos"><span class="av av-agent av-sm">' + agentMark(c.agent) + '</span></span>' + (c.running ? '<span class="dot ' + (pst && pst.cls === 'needs' ? 'warn' : 'on') + '" aria-hidden="true"></span>' : '') +
      '</button><div id="agentsmenu"></div><span class="sep"></span></span>';
  }
  if (!o.agents.length && !o.last) {
    const tip = 'No agent yet. Start one on this exhibit';
    return '<span class="menuwrap" id="achip"><button class="tb achip none tip-end" data-menu="agents" aria-haspopup="menu" aria-expanded="' + (cv.menu === 'agents') + '" aria-label="' + esc(tip) + '" data-tip="' + esc(tip) + '">' +
      '<span class="alogos"><span class="av av-agent av-sm">' + I.spark + '</span></span><span class="when">No agent</span>' +
      '</button><div id="agentsmenu"></div><span class="sep"></span></span>';
  }
  const list = live.length ? live : o.agents.length ? o.agents : [o.last];
  const keys = [...new Set(list.map((a) => a.agent))].slice(0, 3);
  const names = [...new Set(list.map((a) => a.name + (profileName(a) ? ' (' + profileName(a) + ')' : '')))];
  // Running, but every one of them failed to sign in: not someone who'll answer.
  const stuck = live.length > 0 && live.every((a) => a.problem);
  const tip = stuck
    ? names.join(', ') + (names.length > 1 ? ' aren’t' : ' isn’t') + ' signed in, so comments wait'
    : live.length
    ? names.join(', ') + (live.every((a) => a.state === 'listening') ? ' waiting for comments' : names.length > 1 ? ' are here' : ' is here')
    : !o.last ? 'Stopped: no agent takes comments here' : o.last.name + (profileName(o.last) ? ' (' + profileName(o.last) + ')' : '') + ' was here ' + agoLong(o.last.at);
  return '<span class="menuwrap" id="achip"><button class="tb achip tip-end' + (live.length && !stuck ? ' on' : '') + '" data-menu="agents" aria-haspopup="menu" aria-expanded="' + (cv.menu === 'agents') + '" aria-label="' + esc(tip) + '" data-tip="' + esc(tip) + '">' +
    '<span class="alogos">' + keys.map((k) => '<span class="av av-agent av-sm">' + agentMark(k) + '</span>').join('') + '</span>' +
    (live.length ? '<span class="dot ' + (stuck ? 'warn' : 'on') + '" aria-hidden="true"></span>' : o.last ? '<span class="when">' + esc(agoLong(o.last.at)) + '</span>' : '') +
    '</button><div id="agentsmenu"></div><span class="sep"></span></span>';
}
function wireAgentsChip() {
  const b = document.querySelector('#achip [data-menu]');
  if (b) b.onclick = () => { cv.menu = cv.menu === 'agents' ? null : 'agents'; paintMenus(); };
}
/** The workbench pane a running session is in (D34, D41): only in the workbench, which can show it. */
function inPane(a) { return WORKBENCH && a && a.state !== 'last' && a.place && Number.isInteger(a.place.pane) ? a.place.pane : null; }
/** Where a running session is: its folder and terminal, or that it has no window. */
function placeText(a) {
  const pl = a.place || {};
  const where = a.folder ? 'in ' + (a.folderName || a.folder) : '';
  const term = inPane(a) ? (pl.paneTitle ? '“' + pl.paneTitle + '”' : 'a shell here') : pl.terminal ? pl.terminal : pl.pid && !pl.tty ? 'no window' : '';
  return [where, term].filter(Boolean).join(' · ');
}
/** The account a session runs on, when it isn't the agent's default profile: "Acme" for ~/.claude-acme. */
function profileName(a) { return a && a.profileName ? a.profileName.charAt(0).toUpperCase() + a.profileName.slice(1) : ''; }
function profileChip(a) {
  const n = profileName(a);
  return n ? '<span class="aprof" title="' + esc('Runs on the ' + n + ' profile' + (a.profile ? ' (' + a.profile + ')' : '')) + '">' + esc(n) + '</span>' : '';
}
function agentRow(a) {
  const o = state.onEx || {};
  const owner = o.owner && o.owner.agent === a.agent;
  // In one of the app's shells, its hooks say best what it is doing (D44, D47).
  const pst = a.state !== 'last' && a.place && Number.isInteger(a.place.pane) ? termStatus(termBy(a.place.pane)) : null;
  const what = a.stopped ? 'Stopped, takes no comments' : a.problem && a.state !== 'last' ? 'Signed out' : pst ? pst.text : a.state === 'live' ? 'Working' : a.state === 'listening' ? 'Waiting for comments' : 'Last here ' + agoLong(a.at);
  const where = a.state === 'last' ? (a.folder ? ' in ' + (a.folderName || a.folder) : '') : (placeText(a) ? ' ' + placeText(a) : '');
  const pid = a.pids && a.pids[0];
  const tip = a.place && a.place.pid ? (a.folder || '') + ' · pid ' + a.place.pid + (a.place.tty ? ' · ' + a.place.tty : '') : a.folder || '';
  const pane = inPane(a);
  const acts = a.state === 'last' || !pid ? '' : '<div class="aacts">' +
    (a.stopped
      ? '<button role="menuitem" data-sess="resume" data-pid="' + pid + '">Resume</button>'
      : '<button role="menuitem" data-sess="show" data-pid="' + pid + '">Show session</button><button role="menuitem" data-sess="stop" data-pid="' + pid + '">Stop</button>') +
    (a.place && a.place.canQuit ? '<button role="menuitem" data-sess="quit" data-pid="' + pid + '" data-name="' + esc(a.name) + '">Quit</button>' : '') +
    (pane ? '<button role="menuitem" data-sess="endshell" data-pid="' + pid + '" data-name="' + esc(a.name) + '">End shell</button>' : '') + '</div>';
  return '<div class="arow' + (a.state === 'last' ? ' gone' : '') + (a.stopped ? ' off' : '') + '"><span class="av av-agent">' + agentMark(a.agent) + '</span>' +
    '<span class="at"><b>' + esc(a.name) + profileChip(a) + (owner ? '<span class="own" title="Comments without an @mention go to the owner first">Owner</span>' : '') + '</b><span' + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + esc(what) + esc(where) + '</span></span>' +
    (a.state === 'last' || a.stopped ? '' : '<span class="dot ' + (a.problem ? 'warn' : 'on') + '" aria-hidden="true"></span>') + acts + signInNote(a) + wrongProfileNote(a) + '</div>';
}
/** A session whose last turn failed to sign in: it takes no comments until it can. */
function signInNote(a) {
  if (!a.problem || a.state === 'last' || a.stopped) return '';
  const prof = profileName(a) ? 'the ' + profileName(a) + ' profile' : 'its default profile';
  return '<div class="awrong" role="note">' + SET_ICON.warn + '<span><b>It can’t take comments.</b> It said “' + esc(a.problem) + '”. Run /login in its window (' + esc(prof) + '), then send it any message. Comments wait for it, or for another agent.</span></div>';
}
/** A session on another profile than its folder's rule asks for: say so, and how to start one on the right profile. */
function wrongProfileNote(a) {
  const w = a.wrongProfile;
  if (!w || a.state === 'last') return '';
  const cap = (n) => n.charAt(0).toUpperCase() + n.slice(1);
  return '<div class="awrong" role="note">' + SET_ICON.warn + '<span>This session runs on <b>' + esc(cap(w.actualName)) + '</b>, but ' + esc(w.rule) + ' uses <b>' + esc(cap(w.expectedName)) + '</b>.' +
    (w.held ? ' It gets no comments here.' : '') + ' <button type="button" class="alink" data-copyline="' + esc(w.command) + '">Copy a command for ' + esc(cap(w.expectedName)) + '</button></span></div>';
}
/** The owner: who gets a comment without an @mention first. A person can pick one, or leave it to the agent that made the exhibit. */
function ownerHtml(o) {
  const cur = o.owner;
  const head = '<button role="menuitem" class="aowner" data-ownermenu aria-expanded="' + !!cv.ownerOpen + '"><span>Owner</span><span class="k">' +
    (cur ? '<span class="av av-agent av-sm">' + agentMark(cur.agent) + '</span>' + esc(cur.name) : 'None yet') + '<span class="chv">' + I.chev + '</span></span></button>';
  if (!cv.ownerOpen) return '<div class="aown">' + head + '</div>';
  // Agents in the workbench's shells first: comments go to them first anyway (D43).
  const ms = (o.mentionable || []).slice().sort((a, b) => (!!b.inApp - !!a.inApp) || (!!b.live - !!a.live));
  const opts = ms.map((m) => '<button role="menuitemradio" class="opick" aria-checked="' + !!(cur && cur.picked && cur.agent === m.key) + '" data-owner="' + m.key + '"><span class="av av-agent av-sm">' + agentMark(m.key) + '</span><span>' + esc(m.name) + '</span>' + (m.inApp ? '<span class="k">In the app</span>' : '') + (m.live ? '<span class="dot on" aria-hidden="true"></span>' : '') + '</button>').join('');
  return '<div class="aown">' + head + '<div class="opop" role="menu">' + opts + '<button role="menuitemradio" class="opick" aria-checked="' + !!(cur ? !cur.picked : true) + '" data-owner=""><span>Whoever made it</span></button></div></div>';
}
/** Running sessions: in the workbench, those in its own shells first, then the rest under "Elsewhere" (D34). */
function agentGroups(list) {
  if (!list.length) return '';
  const here = list.filter((a) => inPane(a) !== null);
  if (!here.length) return '<div class="mhead">On this exhibit</div>' + list.map(agentRow).join('');
  const away = list.filter((a) => inPane(a) === null);
  return '<div class="mhead">In the app</div>' + here.map(agentRow).join('') + (away.length ? '<div class="mhead">Elsewhere</div>' + away.map(agentRow).join('') : '');
}
function agentsMenu() {
  const o = state.onEx;
  if (!o) return '';
  if (!onAgents().length && o.comments) return commentsMenu(o);
  if (!o.agents.length && !o.last) return startMenu(o.start || { agents: [] });
  const last = o.last;
  const who = last ? last.name : 'the last agent';
  const on = onAgents();
  return '<div class="menu r amenu" role="menu">' +
    agentGroups(o.agents) +
    (last ? agentRow(last) +
      (last.canReconnect
        ? '<button class="abtn" role="menuitem" data-reconnect>' + J.reconnect + '<span>Reconnect</span></button>'
        : '<div class="anote">' + (last.why === 'gone' ? 'Its session is gone, so it can’t be resumed.' : 'No session was recorded to resume.') + '</div>' +
          (last.canStartFresh ? '<button class="abtn" role="menuitem" data-reconnect data-fresh>' + J.reconnect + '<span>Start a new ' + esc(last.name) + ' session</span></button>' : '')) : '') +
    '<div class="msep"></div>' + ownerHtml(o) +
    '<div class="msep"></div>' +
    '<button role="menuitemcheckbox" aria-checked="' + !!o.watching + '" data-watch class="awatch"><span><b>Wake on new comments</b><span class="sub">' +
      (on.length ? 'When no agent is here, a comment resumes ' + esc((o.owner && o.owner.name) || on[0].name) : last && !last.canReconnect ? 'Starts working once an agent takes a comment here' : 'A comment resumes ' + esc(who) + ' in the background') +
    '</span></span><span class="tgl" aria-hidden="true"></span></button>' +
    '</div>';
}
/** Comments here go to the comment agent: who that is, what it's doing, and its shell while it runs. */
function commentsMenu(o) {
  const c = o.comments;
  const pst = c.running && Number.isInteger(c.pane) ? termStatus(termBy(c.pane)) : null;
  const what = c.running ? (pst ? pst.text : 'On a comment here') : 'Starts in the app when you comment';
  return '<div class="menu r amenu" role="menu">' +
    '<div class="mhead">Comments here go to</div>' +
    '<div class="arow"><span class="av av-agent">' + agentMark(c.agent) + '</span><span class="at"><b>' + esc(c.name) + '</b><span>' + esc(what) + '</span></span>' +
    (c.running ? '<span class="dot ' + (pst && pst.cls === 'needs' ? 'warn' : 'on') + '" aria-hidden="true"></span>' : '') +
    (c.running && WORKBENCH && Number.isInteger(c.pane) ? '<div class="aacts"><button role="menuitem" data-showpane="' + Number(c.pane) + '">Show its shell</button></div>' : '') + '</div>' +
    '<div class="msep"></div>' + ownerHtml(o) +
    '<div class="msep"></div>' +
    '<button role="menuitem" data-setagents><span>Agent settings</span></button>' +
    '</div>';
}
/** No agent has been on this exhibit: start one in its folder, or hand any agent the prompt. */
function startMenu(st) {
  const where = st.folder ? st.folder.split('/').filter(Boolean).pop() : '';
  return '<div class="menu r amenu" role="menu">' +
    '<div class="mhead">No agent on this exhibit yet</div>' +
    '<div class="anote astartnote">Comments wait here until an agent picks them up.' + (st.agents.length ? ' Start one' + (where ? ' in ' + esc(where) : '') + ' and it opens in a new terminal window.' : '') + '</div>' +
    st.agents.map((a) => '<button class="astart" role="menuitem" data-start="' + esc(a.agent) + '"><span class="av av-agent av-sm">' + agentMark(a.agent) + '</span><span class="al">Start ' + esc(a.name) + '</span></button>').join('') +
    '<button class="astart" role="menuitem" data-copyline="' + esc(st.prompt || '') + '" data-copywhat="prompt">' + J.copy + '<span class="al">Copy a prompt for any agent</span></button>' +
    '<div class="msep"></div>' +
    '<button role="menuitem" data-setagents><span>Agent settings</span></button>' +
    '</div>';
}
async function startAgent(btn) {
  const key = btn.dataset.start;
  const a = ((state.onEx && state.onEx.start && state.onEx.start.agents) || []).find((x) => x.agent === key);
  btn.disabled = true;
  try {
    const r = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/reconnect', { fresh: true, agent: key, inApp: WORKBENCH });
    cv.menu = null; paintMenus();
    if (r.ok && r.inApp) launchInApp(r);
    else if (r.ok) toast(r.note ? 'Started ' + (a ? a.name : 'the agent') + '. ' + r.note + '.' : 'Started ' + (a ? a.name : 'the agent') + ' in a new terminal window');
    else toast((r.error || 'Could not open a terminal') + '.', r.command ? { label: 'Copy command', run: () => copyText(r.command) } : undefined);
    loadExAgents();
  } catch (e) {
    toast('Could not start it: ' + e.message);
  } finally {
    if (btn.isConnected) btn.disabled = false;
  }
}
/** Show, Stop, Resume or Quit one running session from the agents menu. Quit asks once more, in place. */
async function sessionAction(btn) {
  const what = btn.dataset.sess, pid = Number(btn.dataset.pid);
  if (what === 'quit' && !btn.dataset.sure) {
    btn.dataset.sure = '1';
    btn.classList.add('warn');
    btn.textContent = 'Quit ' + btn.dataset.name + '?';
    setTimeout(() => { if (btn.isConnected) { delete btn.dataset.sure; btn.classList.remove('warn'); btn.textContent = 'Quit'; } }, 4000);
    return;
  }
  if (what === 'endshell' && !btn.dataset.sure) {
    btn.dataset.sure = '1';
    btn.classList.add('warn');
    btn.textContent = 'End ' + btn.dataset.name + '’s shell?';
    setTimeout(() => { if (btn.isConnected) { delete btn.dataset.sure; btn.classList.remove('warn'); btn.textContent = 'End shell'; } }, 4000);
    return;
  }
  // In one of the workbench's shells: the app shows or ends that pane itself (D41).
  const mine = (state.onEx.agents || []).find((x) => x.pids && x.pids.includes(pid));
  const pane = inPane(mine);
  if (pane !== null && (what === 'show' || what === 'endshell')) {
    cv.menu = null; paintMenus();
    toHost({ type: what === 'show' ? 'showpane' : 'endpane', pane });
    if (what === 'endshell') setTimeout(loadExAgents, 800);
    return;
  }
  btn.disabled = true;
  try {
    const r = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/session/' + what, { pid });
    const a = (state.onEx.agents || []).find((x) => x.pids && x.pids.includes(pid));
    const name = a ? a.name : 'The agent';
    if (what === 'show') {
      const pl = r.place || {};
      const where = (r.folder ? ' in ' + r.folder : '') + (pl.pid ? ' (pid ' + pl.pid + (pl.tty ? ', ' + pl.tty : '') + ')' : '');
      if (r.how === 'tab') toast('Switched to ' + name + '’s tab in ' + pl.terminal);
      else if (r.how === 'app') toast('Opened ' + pl.terminal + '. ' + name + ' runs' + where);
      else if (pl.terminal) toast(name + ' runs in ' + pl.terminal + where);
      else toast(name + ' runs in the background with no window' + where);
      return;
    }
    state.onEx = Object.assign(state.onEx, r);
    toast(what === 'stop' ? name + ' stopped. It won’t take comments here' : what === 'quit' ? name + ' was asked to quit' : name + ' takes comments again');
    paintAgent();
  } catch (e) {
    toast(e.message);
  } finally {
    if (btn.isConnected) btn.disabled = false;
  }
}
async function pickOwner(key) {
  try {
    const r = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/owner', { agent: key || null });
    state.onEx = Object.assign(state.onEx, r);
    cv.ownerOpen = false;
    toast(key ? 'Comments without an @mention go to ' + r.owner.name + ' first' : r.owner ? 'The owner is ' + r.owner.name + ', who made it' : 'No owner: the first agent to look takes a comment');
    paintAgent();
  } catch (e) {
    toast('Could not change the owner: ' + e.message);
  }
}
function copyText(text, done = 'Copied. Paste it in a terminal') {
  const fallback = () => {
    const t = document.createElement('textarea');
    t.value = text; t.style.position = 'absolute'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch {}
    t.remove();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast(done), () => { fallback(); toast(done); });
  else { fallback(); toast(done); }
}
/** The workbench opens a session in a pane of its own ("In the app", D38): here, or on host (its cwd is that host's, D89). */
function launchInApp(r, host) {
  toHost({ type: 'launch', cwd: r.spec ? r.spec.cwd : null, command: r.command, title: r.spec ? r.spec.title : '', ...(host ? { host } : {}) });
}
async function reconnectAgent(btn, fresh) {
  const o = state.onEx;
  if (!o || !o.last) return;
  if (btn) btn.disabled = true;
  try {
    const r = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/reconnect', fresh ? { fresh: true, inApp: WORKBENCH } : { inApp: WORKBENCH });
    cv.menu = null; paintMenus();
    if (r.ok && r.inApp) launchInApp(r);
    else if (r.ok) toast(r.note ? (fresh ? 'Started ' : 'Opened ') + o.last.name + '. ' + r.note + '.' : (fresh ? 'Started ' : 'Opened ') + o.last.name + ' in a new terminal window');
    else toast((r.error || 'Could not open a terminal') + '.', r.command ? { label: 'Copy command', run: () => copyText(r.command) } : undefined);
  } catch (e) {
    toast('Could not reconnect: ' + e.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}
async function toggleWatch() {
  const o = state.onEx;
  if (!o) return;
  const on = !o.watching;
  o.watching = on;
  paintMenus();
  try {
    const r = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/watch', { on });
    o.watching = r.watching;
    toast(r.watching ? 'New comments here will wake ' + (o.last ? o.last.name : 'the last agent') : 'Comments here won’t wake anyone');
  } catch (e) {
    o.watching = !on;
    toast('Could not change it: ' + e.message);
  }
  paintMenus();
  paintAgent();
}

// ---- list ---------------------------------------------------------------------
let listSeq = 0;
async function loadList() {
  const seq = ++listSeq;
  const [data] = await Promise.all([api('/api/exhibits'), loadSidebar()]);
  if (seq !== listSeq) return;
  // Remote exhibits (M5, D74-D78): each watched SSH host's own, as <id>@<alias>, in the
  // workbench's sidebar and switcher only (the app shows them through that host's viewer).
  state.remote = LIST || SWITCHER ? (data.remote || []) : [];
  state.exhibits = data.exhibits.concat(state.remote.flatMap((r) => (r.exhibits || []).filter((a) => a && a.host)));
  state.repos = data.repos || [];
  nxRemoteLanded();
  state.contentOrigin = data.contentOrigin;
  if (data.me) state.me = data.me;
  if (state.repoFilter && state.repoFilter !== LOOSE && !parseMachineKey(state.repoFilter) && !state.repos.some((r) => r.path === state.repoFilter)) state.repoFilter = null;
  renderList();
  paintTabs();
}
function repoOf(a) { return a.repo || a.madeIn || null; }
/** A remote exhibit's group: repo@alias when its repo is one that host's viewer lists, else the host (D64's keys). A GitHub Dashboard is always its repo's, listed there or not. */
function remoteKey(a) {
  const lib = (state.remote || []).find((r) => r.alias === a.host);
  const r = repoOf(a);
  return machineKey(String(a.host), r && (a.type === 'github' || (lib && (lib.repos || []).some((x) => x.path === r))) ? r : null);
}
function repoName(path) { const r = state.repos.find((x) => x.path === path); return r ? r.name : ''; }
// A library refresh supplies new summary objects, so it also refreshes the search text.
const searchText = new WeakMap();
function searchable(a) {
  if (!searchText.has(a)) searchText.set(a, [a.id, a.name, a.description, a.type, TYPE[a.type], KIND[kindOf(a)], isLiveEx(a) ? 'dashboard live' : '', a.store, repoName(repoOf(a)), ...(a.tags || [])].join(' ').toLowerCase());
  return searchText.get(a);
}
function visible() {
  const q = state.q.toLowerCase();
  return q ? state.exhibits.filter((a) => searchable(a).includes(q)) : state.exhibits;
}
/**
 * The library, grouped by repo: one group per repo (most recent activity first), then
 * Loose for home-store exhibits made outside any repo. With no repos, a flat list.
 */
function groups(items) {
  const by = new Map(state.repos.map((r) => [r.path, { key: r.path, repo: r, items: [] }]));
  const loose = { key: '', repo: null, items: [] };
  for (const a of items) (by.get(repoOf(a)) || loose).items.push(a);
  const latest = (g) => g.items.reduce((m, a) => (a.updatedAt > m ? a.updatedAt : m), '');
  const out = inGroupOrder([...by.values()].filter((g) => g.items.length || (!state.q && g.repo && g.key === state.repoFilter)).sort((x, y) => latest(y).localeCompare(latest(x))));
  if (loose.items.length) out.push(loose);
  return out;
}
/** The groups' own order, kept with the rows' (prefs.order) under a key no group has. */
const GROUPS = '#groups';
/**
 * Groups stay where they are: nothing an agent or a comment does moves a project. One the
 * list hasn't shown before joins at the bottom (the first time, in the order given), and
 * dragging its name moves it.
 */
function inGroupOrder(gs) {
  const saved = Array.isArray(prefs.order[GROUPS]) ? prefs.order[GROUPS] : [];
  const next = keepOrder(saved, gs.map((g) => g.key));
  if (next.length !== saved.length) { prefs.order[GROUPS] = next; savePrefs(); }
  const at = new Map(next.map((k, i) => [k, i]));
  return gs.slice().sort((x, y) => at.get(x.key) - at.get(y.key));
}
/** Pinned exhibits get their own group, above the repos (repo groups are keyed by path, Loose and the flat list by ''). */
const PINNED = '#pinned';
function row(a) {
  const away = !a.repo && a.madeIn;
  const title = typeLabel(a) + (away ? ' · in your home folder, not in ' + repoName(a.madeIn) : '');
  const pinned = prefs.pinned.includes(a.id);
  // title="" keeps the row's own tooltip off the pin button, which has its own.
  const cls = [away ? 'away' : '', a.nx ? 'nx-pending' : ''].filter(Boolean).join(' ');
  // The agent in the app's shell that last worked on it (D46): its working / needs you / finished dot.
  const t = a.pane != null ? termBy(a.pane) : null;
  const s = t && t.agent ? termStatus(t) : null;
  const tip = s ? (t.agent.name || 'Agent') + ' in “' + (t.title || 'shell') + '”: ' + s.text : '';
  return '<li><a href="#/' + esc(a.id) + '" data-id="' + esc(a.id) + '" draggable="false" aria-current="' + (a.id === state.current) + '" title="' + esc(a.nx ? 'Being made by ' + nxAgentName(a.nx.agent) : tip ? title + ' · ' + tip : title) + '"' + (cls ? ' class="' + cls + '"' : '') + '><span class="ti' + (s ? ' st' : '') + '">' + typeIcon(a) + (s ? '<i class="sd ' + s.cls + '" aria-hidden="true"></i>' : '') + '</span><span class="name">' + esc(a.name) + (s ? '<span class="sr">, ' + esc(tip) + '</span>' : '') + '</span>' + nxMark(a.id) +
    '<button class="rpin tip-l" data-pin="' + esc(a.id) + '" aria-label="' + (pinned ? 'Unpin ' : 'Pin ') + esc(a.name) + '" data-tip="' + (pinned ? 'Unpin' : 'Pin') + '" title="">' + (pinned ? I.pinned : I.pin) + '</button></a></li>';
}
/** Long groups show their first rows and a "Show N more" row, until it's clicked (remembered per group). */
const MORE_AT = 8, MORE_SHOW = 6;
function groupHtml(g) {
  const open = state.q || !prefs.collapsed.includes(g.key);
  // Rows: an exhibit's is { id, a }; the workbench sidebar's shells and split views bring their own html.
  const rows = g.rows || g.items.map((a) => ({ id: a.id, a }));
  // The open exhibit is never hidden behind the cap: its group shows in full while it's open (not remembered).
  // Shells and split views never hide behind it either.
  const capped = g.key !== PINNED && !state.q && !state.repoFilter && rows.length >= MORE_AT && !prefs.more.includes(g.key) &&
    !rows.slice(MORE_SHOW).some((r) => r.a && r.a.id === state.current);
  const hidden = capped ? rows.slice(MORE_SHOW).filter((r) => r.a) : [];
  const shownRows = hidden.length ? rows.filter((r, i) => i < MORE_SHOW || !r.a) : rows;
  const more = hidden.length ? '<li><a class="more" href="#" role="button" data-more="' + esc(g.key) + '"><span class="ti">' + I.dots + '</span><span class="name">Show ' + hidden.length + ' more</span></a></li>' : '';
  const rest = hidden.length ? ' data-rest="' + esc(hidden.map((r) => r.id).join(' ')) + '"' : '';
  // A quiet label with a chevron folds the group; the branch slides in over the count on hover.
  return '<li class="grp' + (g.key === PINNED ? ' pinned' : '') + (open ? '' : ' shut') + '"><div class="gh">' +
    '<button class="gn" data-collapse="' + esc(g.key) + '" aria-expanded="' + !!open + '" title="' + esc(g.tip) + '"><span class="name">' + esc(g.name) + '</span><span class="chev">' + I.hchev + '</span></button>' +
    '<span class="gm">' + (g.machine ? machineBadge(g.machine) : '') + '<span class="cnt">' + rows.length + '</span>' + (g.repo && g.repo.branch ? '<span class="br" aria-hidden="true">' + I.branch + '<span>' + esc(g.repo.branch) + '</span></span>' : '') + '</span>' +
    (LIST && g.key !== PINNED ? '<button class="addterm" data-gnew="' + esc(g.key) + '" data-gname="' + esc(g.name) + '" aria-haspopup="menu" aria-expanded="false" aria-label="New in ' + esc(g.name) + '" title="New terminal, exhibit or agent ' + (g.key ? 'in ' + esc(g.name) : 'in your home folder') + '">' + J.plus + '</button>' : '') + '</div>' +
    '<div class="gb"' + (open ? '' : ' inert') + '><ul data-g="' + esc(g.key) + '"' + rest + '>' + (g.note || '') + (rows.length ? shownRows.map((r) => (r.a ? row(r.a) : r.html)).join('') + more : '<li class="side-empty">' + (g.machine ? 'No shells here yet' : 'No exhibits yet') + '</li>') + '</ul></div></li>';
}
function renderList() {
  // All viewer modes share this script. Only the vertical layout shows #side.
  if (horizontal() || SETTINGS || SWITCHER) return;
  // A drag holds the rows still; it repaints when it lands. So does an open row menu.
  if (rowDrag && rowDrag.on) { rowDrag.stale = true; return; }
  if (rowMenu) { menuStale = true; return; }
  if (BAR()) return paintBar();
  paintScope();
  paintMe();
  paintList();
  numberList();
}
/** Switching exhibits normally changes just two rows. Rebuild when a group
 * needs to expand or return to its "Show more" limit. */
function selectListRow(id) {
  if (horizontal()) return;
  const list = $('#list');
  const was = list.querySelector('a[aria-current="true"]');
  const next = id && list.querySelector('a[data-id="' + CSS.escape(id) + '"]');
  const group = was && was.closest('ul[data-g]');
  const recaps = group && group !== list && group.dataset.g !== PINNED && !state.q && !state.repoFilter &&
    !prefs.more.includes(group.dataset.g) && group.children.length >= MORE_AT && !group.dataset.rest;
  if (rowMenu || rowDrag || recaps || (id && !next)) renderList();
  else {
    if (was) was.setAttribute('aria-current', 'false');
    if (next) next.setAttribute('aria-current', 'true');
  }
}
/** Puts ⌘1–⌘9 badges on the sidebar rows in the order they show (groups, search and collapsing included). */
function numberList() {
  const rows = sideRows();
  $('#list').querySelectorAll('.num').forEach((n) => n.remove());
  rows.slice(0, 8).forEach((a, i) => a.insertAdjacentHTML('afterbegin', numBadge(i, rows.length)));
  if (rows.length > 8) rows.at(-1).insertAdjacentHTML('afterbegin', numBadge(rows.length - 1, rows.length));
}
function sideRows() {
  return Array.from(document.querySelectorAll('#list a[href^="#/"]')).filter((a) => !a.closest('.grp.shut'));
}
/** The workbench sidebar (?embed=list, D31): under each repo, its shells and split views,
 * then its exhibits. The app sends the shells and split views in 'terminals' messages. */
const TERM_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M7.5 10l2.5 2-2.5 2M12.5 14h4"/></svg>';
const termBy = (pane) => state.terms.find((t) => t.pane === pane);
const exBy = (id) => state.exhibits.find((a) => a.id === id);
const memberKey = (m) => (m.term != null ? 't' + m.term : m.exhibit ? 'e' + m.exhibit : null);
/** SSH hosts (M5): a machine's shells group under 'ssh:<alias>', and those in a git repo over
 * there under 'ssh:<alias>:<the repo's path there>', shown as repo@alias (D64). */
const MACHINE = 'ssh:';
// Function declarations with the prefix spelled out: the scope card and the switcher may use
// them before this part of the script has run.
function machineKey(alias, repo) { return 'ssh:' + alias + (repo ? ':' + repo : ''); }
function parseMachineKey(key) {
  if (!String(key || '').startsWith('ssh:')) return null;
  const rest = key.slice(4);
  const i = rest.indexOf(':');
  return i < 0 ? { alias: rest, repo: null } : { alias: rest.slice(0, i), repo: rest.slice(i + 1) };
}
function baseName(path) { return String(path).split('/').filter(Boolean).pop() || String(path); }
/** A machine group's label: repo@alias, or the alias for shells outside any repo. */
function machineLabel(k) { return k.repo ? baseName(k.repo) + '@' + k.alias : k.alias; }
const machineOf = (key) => { const k = parseMachineKey(key); return k ? state.machines.find((x) => x.alias === k.alias) || null : null; };
/** A machine's link as words: connected, connecting, reconnecting n, disconnected. */
function machineLink(mc) {
  const l = mc && mc.link ? mc.link : { state: 'connecting' };
  if (l.state === 'connected') return { cls: 'ok', text: 'Connected' };
  if (l.state === 'reconnecting') return { cls: 'warn', text: 'Reconnecting' + (l.n ? ' (' + l.n + ')' : '') };
  if (l.state === 'disconnected') return { cls: 'down', text: 'Disconnected' + (mc.error ? ': ' + mc.error : '') };
  return { cls: 'warn', text: 'Connecting' };
}
function machineBadge(mc) {
  const l = machineLink(mc);
  const color = l.cls === 'ok' ? '#3f9a52' : l.cls === 'down' ? '#c43c3c' : '#c27a12';
  return '<span class="mlink" title="' + esc(l.text) + '" style="display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:6px;background:' + color + '" aria-label="' + esc(l.text) + '"></span>';
}
/** A shell's icon: the mark of the agent running in it (from tty7, drawn as tty7 draws its
 * tabs: the mark in fg on a badge of the agent's colour), else the terminal glyph. */
function termIcon(t) {
  const ag = t && t.agent;
  if (!ag || typeof ag !== 'object') return '<span class="ti">' + TERM_ICON + '</span>';
  const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);
  const mark = typeof ag.icon === 'string' && ag.icon.startsWith('<svg')
    ? '<i class="agm" style="' + esc('--m: url("data:image/svg+xml,' + encodeURIComponent(ag.icon) + '")') + '"></i>'
    : TERM_ICON;
  return '<span class="ti ag" style="background:' + hex(ag.bg, '#6b6b66') + ';color:' + hex(ag.fg, '#ffffff') + '" title="' + esc(String(ag.name || 'Agent')) + '">' + mark + statusDot(t) + '</span>';
}
/** What a shell's agent is doing, from its hooks (D44): working, needs you (a permission or a
 * question), or a finished turn the person hasn't looked at yet. Idle and seen finishes say nothing. */
function termStatus(t) {
  const st = t && t.status;
  if (!st || typeof st !== 'object') return null;
  const since = typeof st.since === 'number' && st.since > 0 ? ago(new Date(st.since).toISOString()) : '';
  const msg = typeof st.message === 'string' && st.message ? st.message : '';
  if (st.state === 'working') return { cls: 'working', text: 'Working' + (since && since !== 'now' ? ' for ' + since : '') };
  if (st.state === 'waiting') return { cls: 'needs', text: 'Needs you' + (msg ? ': ' + msg : '') };
  if (st.state === 'done' && st.unseen) return { cls: 'done', text: 'Finished' + (since && since !== 'now' ? ' ' + since + ' ago' : '') };
  return null;
}
function statusDot(t) {
  const s = termStatus(t);
  return s ? '<i class="sd ' + s.cls + '" aria-hidden="true"></i>' : '';
}
const termTip = (t) => { const s = termStatus(t); return (t && t.agent && t.agent.name ? t.agent.name + ' · ' : '') + (s ? s.text + ' · ' : '') + ((t && t.cwd) || ''); };
function termRow(t) {
  const s = termStatus(t);
  return '<li data-row="#t' + Number(t.pane) + '"><a href="#" data-term="' + Number(t.pane) + '" data-key="t' + Number(t.pane) + '" draggable="false" aria-current="' + (state.alone === 't' + t.pane) + '" title="' + esc(termTip(t) + ' · drag onto another row to show them side by side') + '">' + termIcon(t) + '<span class="name">' + esc(t.title || 'shell') + (s ? '<span class="sr">, ' + esc(s.text) + '</span>' : '') + '</span>' + (s && s.cls === 'needs' ? '<span class="tneed">Needs you</span>' : '') + pinButton('#t' + t.pane, t.title || 'shell') + '</a></li>';
}
/** The needs-you queue (D48): shells whose agent waits on the person, longest waiting first,
 * then finished turns not seen yet. A row shows the shell, where you answer it. */
function queueHtml() {
  const at = (t) => (t.status && typeof t.status.since === 'number' ? t.status.since : 0);
  const waiting = state.terms.filter((t) => t.agent && t.status && t.status.state === 'waiting').sort((a, b) => at(a) - at(b));
  const done = state.terms.filter((t) => t.agent && t.status && t.status.state === 'done' && t.status.unseen).sort((a, b) => at(a) - at(b));
  if (!waiting.length && !done.length) return '';
  const where = (t) => { const r = t.host ? machineLabel({ alias: String(t.host), repo: t.repo }) : t.repo ? baseName(t.repo) : ''; return [t.agent.name, r].filter(Boolean).join(' · '); };
  const qrow = (t) => {
    const s = termStatus(t);
    const need = t.status.state === 'waiting';
    const line = need ? (t.status.message || 'Waiting for you') : s.text;
    const age = at(t) ? ago(new Date(at(t)).toISOString()) : '';
    return '<li><a href="#" class="qrow" data-term="' + Number(t.pane) + '" draggable="false" title="' + esc(termTip(t) + ' · show the shell') + '">' + termIcon(t) +
      '<span class="qt"><span class="name">' + esc(t.title || 'shell') + '<span class="sr">, ' + esc(s.text) + '</span></span><span class="qm">' + esc(line) + '</span></span>' +
      '<span class="qa" title="' + esc(where(t)) + '">' + esc(age && age !== 'now' ? age : 'now') + '</span></a></li>';
  };
  const n = waiting.length;
  const head = n ? 'Needs you' : 'Finished';
  return '<li class="grp queue" aria-label="' + esc(n ? n + (n === 1 ? ' shell needs' : ' shells need') + ' you' : done.length + ' finished') + '"><div class="gh"><span class="qh">' + head + '</span><span class="gm"><span class="cnt">' + (n || done.length) + '</span></span></div>' +
    '<div class="gb"><ul data-q="1">' + waiting.concat(done).map(qrow).join('') + '</ul></div></li>';
}
function pinButton(id, name) {
  const pinned = prefs.pinned.includes(id);
  return '<button class="rpin tip-l" data-pin="' + esc(id) + '" aria-label="' + (pinned ? 'Unpin ' : 'Pin ') + esc(name) + '" data-tip="' + (pinned ? 'Unpin' : 'Pin') + '" title="">' + (pinned ? I.pinned : I.pin) + '</button>';
}
/** A row's key in a group's saved order (prefs.order) and in prefs.pinned: an exhibit's id,
 * '#t<pane>' for a shell, '#s' and its panes' keys (sorted) for a split view. */
const splitRowKey = (v) => '#s' + (v.members.map(memberKey).filter(Boolean).sort().join('+') || v.id);
const rowKeyOfMember = (k) => (k[0] === 't' ? '#' + k : k.slice(1));
/** A split view: one row, a chip per pane; a chip's pop-out button shows it on its own again. */
function splitRow(v) {
  const chip = (m, i) => {
    const k = memberKey(m);
    const t = m.term != null ? termBy(m.term) : null;
    const a = m.exhibit ? exBy(m.exhibit) : null;
    const name = m.term != null ? (t ? t.title || 'shell' : 'shell') : a ? a.name : m.exhibit || 'Choose an exhibit';
    const icon = m.term != null ? termIcon(t) : '<span class="ti">' + typeIcon(a) + '</span>';
    const st = t ? termStatus(t) : null;
    return '<a href="#" class="chip" data-split="' + Number(v.id) + '" data-at="' + i + '"' + (k ? ' data-key="' + esc(k) + '"' : '') + ' draggable="false" aria-current="' + !!(v.current && m.active) + '" title="' + esc(t && t.agent ? termTip(t) : name) + '">' + icon + '<span class="name">' + esc(name) + (st ? '<span class="sr">, ' + esc(st.text) + '</span>' : '') + '</span>' +
      (k ? '<button class="cx" data-unsplit="' + esc(k) + '" aria-label="Show ' + esc(name) + ' on its own" title="Show on its own">' + I.popout + '</button>' : '') + '</a>';
  };
  return '<li class="sv' + (v.current ? ' cur' : '') + '" data-row="' + esc(splitRowKey(v)) + '"><div class="svrow">' + v.members.map(chip).join('') + '</div></li>';
}
function paintSide(items, list) {
  const q = state.q.toLowerCase();
  const inSplit = new Set(state.splits.flatMap((v) => v.members.map(memberKey)).filter(Boolean));
  const termHit = (t) => !q || (t.title + ' ' + (t.cwd || '')).toLowerCase().includes(q);
  const known = new Set(state.repos.map((r) => r.path));
  const exKey = (a) => { if (a && a.host) return remoteKey(a); const r = a && repoOf(a); return r && known.has(r) ? r : ''; };
  const termKey = (t) => (t && t.host ? machineKey(t.host, t.repo) : (t && t.repo) || '');
  // Every group: the library's repos, any repo only a shell is in, each watched SSH host's
  // repos and its shells outside them (M5, D64), and '' (not in a repo).
  const by = new Map();
  const grp = (key) => {
    const mk = !by.has(key) && parseMachineKey(key);
    if (mk) {
      const mc = machineOf(key);
      by.set(key, { key, repo: null, items: [], lead: [], machine: mc, name: machineLabel(mk), tip: (mk.repo ? mk.repo + ' on ' : '') + (mc ? mc.label + ' · ' : '') + machineLink(mc).text });
    }
    if (!by.has(key)) {
      const repo = state.repos.find((r) => r.path === key) || (key ? { path: key, name: key.split('/').filter(Boolean).pop() || key, display: key } : null);
      by.set(key, { key, repo, items: [], lead: [], name: repo ? repo.name : 'Loose', tip: repo ? (repo.display || key) + (repo.branch ? ' · ' + repo.branch : '') : 'Shells and home-store exhibits not in a repo' });
    }
    return by.get(key);
  };
  for (const r of state.repos) grp(r.path);
  // Pinned rows of any kind (exhibits, shells, split views) leave their group for Pinned.
  const pinnedIds = new Set(prefs.pinned);
  const pinRows = [];
  // A split view sits under its first pane's repo.
  for (const v of state.splits) {
    const hit = !q || v.members.some((m) => (m.term != null ? termHit(termBy(m.term) || { title: '' }) : (exBy(m.exhibit) || { name: '' }).name.toLowerCase().includes(q)));
    if (!hit) continue;
    const m = v.members[0];
    const r = { id: splitRowKey(v), html: splitRow(v) };
    if (pinnedIds.has(r.id)) pinRows.push(r);
    else grp(m.term != null ? termKey(termBy(m.term)) : exKey(exBy(m.exhibit))).lead.push(r);
  }
  for (const t of state.terms) {
    if (inSplit.has('t' + t.pane) || !termHit(t)) continue;
    const r = { id: '#t' + t.pane, html: termRow(t) };
    if (pinnedIds.has(r.id)) pinRows.push(r);
    else grp(termKey(t)).lead.push(r);
  }
  // A watched machine with no shells yet (connecting, or its first shell starting) still shows.
  for (const mc of state.machines) if (![...by.keys()].some((k) => parseMachineKey(k)?.alias === mc.alias)) grp(machineKey(mc.alias));
  const free = items.filter((a) => !inSplit.has('e' + a.id));
  for (const a of free) if (pinnedIds.has(a.id) && inScope(a)) pinRows.push({ id: a.id, a });
  const pins = arrange(pinRows, prefs.pinned);
  for (const a of free) if (!pinnedIds.has(a.id)) grp(exKey(a)).items.push(a);
  const latest = (g) => g.items.reduce((m, a) => (a.updatedAt > m ? a.updatedAt : m), '');
  // Each repo where it was last seen or dragged to (inGroupOrder); Loose last. The first time,
  // repos with shells come first, then by their latest exhibit.
  let gs = inGroupOrder([...by.values()].filter((g) => g.key && (g.items.length || g.lead.length || g.machine || (!state.q && g.key === state.repoFilter)))
    .sort((x, y) => (y.lead.length ? 1 : 0) - (x.lead.length ? 1 : 0) || latest(y).localeCompare(latest(x))));
  const loose = by.get('');
  if (loose && (loose.items.length || loose.lead.length)) gs.push(loose);
  // Shells and split views first, then exhibits, unless rows were dragged into another order.
  gs = gs.map((g) => Object.assign(g, { rows: arrange(g.lead.concat(g.items.map((a) => ({ id: a.id, a }))), prefs.order[g.key]) }));
  if (state.repoFilter) { const fk = state.repoFilter === LOOSE ? '' : state.repoFilter; gs = gs.filter((g) => g.key === fk); }
  // A host whose exhibits can't be shown (no arteffect there, too old a Node...) says why, once, atop its first group (D76).
  for (const mc of state.machines) {
    const v = mc.viewer;
    const top = v && gs.find((x) => parseMachineKey(x.key)?.alias === mc.alias);
    // Starting, or running with nothing to list yet: say so, so an install or Retry is seen to
    // have taken (the user's "maybe I need to reconnect", D90).
    if (top && v.state === 'starting') { top.note = '<li class="side-empty side-note">' + esc('Starting arteffect on ' + mc.alias + '…') + '</li>'; continue; }
    const lib = (state.remote || []).find((r) => r.alias === mc.alias);
    if (top && v.state === 'ready' && lib && lib.state === 'ok' && !(lib.exhibits || []).length) {
      top.note = '<li class="side-empty side-note">' + esc('No exhibits on ' + mc.alias + ' yet.' + (parseMachineKey(top.key).repo ? ' New exhibit in this group’s + menu makes one there.' : '')) + '</li>';
      continue;
    }
    const g = v && v.state === 'failed' && top;
    if (!g) continue;
    // The first sentence; what's needed and how to get it under a fold; Install / Update arteffect there when the app can (D84).
    const text = v.error || 'its viewer isn’t running';
    const first = text.split(/(?<=\\.) /)[0];
    const rest = text.slice(first.length).trim();
    const fix = v.fix === 'install' || v.fix === 'update' ? '<button type="button" class="side-fix" data-hostfix="' + esc(mc.alias) + '" data-mode="' + v.fix + '">' + (v.fix === 'update' ? 'Update' : 'Install') + ' arteffect on ' + esc(mc.alias) + '…</button>' : '';
    g.note = '<li class="side-empty side-note">' + esc(mc.alias + '’s exhibits: ' + first) + (rest ? '<details><summary>What’s needed</summary>' + esc(rest) + '</details>' : '') + fix + '</li>';
  }
  const pinGroup = pins.length ? groupHtml({ key: PINNED, repo: null, name: 'Pinned', tip: 'Shells, split views and exhibits you pinned', items: [], rows: pins }) : '';
  const body = queueHtml() + pinGroup + gs.map(groupHtml).join('');
  list.innerHTML = body || '<li class="side-empty">' + (q ? 'Nothing matches.' : 'No shells or exhibits yet.') + '</li>';
}
function paintList() {
  const q = state.q.toLowerCase();
  const items = nxRows().filter((a) => !q || a.name.toLowerCase().includes(q)).concat(visible());
  const list = $('#list');
  closeRowMenu();
  delete list.dataset.g;
  if (LIST) { paintSide(items, list); wireGroups(list); return; }
  if (!items.length) {
    list.innerHTML = '<li class="side-empty">' + (state.exhibits.length ? 'No exhibits match.' : 'No exhibits yet.') + '</li>';
    return;
  }
  // Pinned exhibits leave their group for Pinned, in the order they were pinned or dragged to.
  const pinnedIds = new Set(prefs.pinned);
  const pins = arrange(items.filter((a) => pinnedIds.has(a.id) && inScope(a)), prefs.pinned);
  const rest = items.filter((a) => !pinnedIds.has(a.id));
  const pinGroup = pins.length ? groupHtml({ key: PINNED, repo: null, name: 'Pinned', tip: 'Exhibits you pinned', items: pins }) : '';
  if (!state.repos.length) {
    // Nothing to group by: keep the plain list.
    const flat = arrange(rest, prefs.order['']);
    if (!pins.length && !LIST) { list.dataset.g = ''; list.innerHTML = flat.map(row).join(''); }
    else list.innerHTML = pinGroup + (flat.length ? '<li class="grp"><ul data-g="">' + flat.map(row).join('') + '</ul></li>' : '');
  } else {
    const gs = groups(rest).map((g) => Object.assign({}, g, {
      items: arrange(g.items, prefs.order[g.key]),
      name: g.repo ? g.repo.name : 'Loose',
      tip: g.repo ? g.repo.display + (g.repo.branch ? ' · ' + g.repo.branch : '') : 'Home-store exhibits not made from a repo',
    }));
    const fk = state.repoFilter === LOOSE ? '' : state.repoFilter;
    const shown = state.repoFilter ? gs.filter((g) => g.key === fk) : gs;
    list.innerHTML = pinGroup + shown.map(groupHtml).join('') || '<li class="side-empty">No exhibits here yet.</li>';
  }
  wireGroups(list);
}
/** A group's fold button and its "Show N more". */
function wireGroups(list) {
  list.querySelectorAll('[data-hostfix]').forEach((b) => (b.onclick = () => toHost({ type: 'hostfix', alias: b.dataset.hostfix, mode: b.dataset.mode })));
  // Fold in place so the height can animate; a full repaint would jump.
  list.querySelectorAll('[data-collapse]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.collapse;
    const i = prefs.collapsed.indexOf(k);
    const shut = i < 0;
    if (shut) prefs.collapsed.push(k); else prefs.collapsed.splice(i, 1);
    savePrefs();
    const grp = b.closest('.grp');
    grp.classList.toggle('shut', shut);
    grp.querySelector('.gb').inert = shut;
    b.setAttribute('aria-expanded', String(!shut));
    numberList();
  }));
  list.querySelectorAll('[data-more]').forEach((b) => (b.onclick = (e) => {
    e.preventDefault();
    if (!prefs.more.includes(b.dataset.more)) prefs.more.push(b.dataset.more);
    savePrefs();
    renderList();
  }));
}

// ---- scope: the card on top picks which exhibits the sidebar shows (all, one repo, or Loose)
const LOOSE = '#loose';
function inScope(a) {
  const f = state.repoFilter;
  if (!f) return true;
  if (a && a.host) return f === remoteKey(a);
  const r = repoOf(a);
  const known = !!r && state.repos.some((x) => x.path === r);
  return f === LOOSE ? !known : known && r === f;
}
/** Hues a project's disc can take (OKLCH degrees), evenly 30 degrees apart. */
const PROJECT_HUES = [15, 45, 75, 105, 135, 165, 195, 225, 255, 285, 315, 345];
/** A project's hue: picked from its name by a stable hash, so it looks random but never changes. */
function projectHue(name) {
  let h = 2166136261;
  for (const c of String(name || '').trim().toLowerCase()) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return PROJECT_HUES[(h >>> 0) % PROJECT_HUES.length];
}
/** The mark for All projects: four project-coloured tiles, a little mosaic of everything. */
const ALL_PROJECTS_MARK = '<span class="pm-all">' + [250, 160, 55, 340].map((h) => '<i style="--ph:' + h + '"></i>').join('') + '</span>';
/** The 50 icons a project can pick (Settings › Projects), by name, and the shuffle die. */
const PROJECT_ICON = ${JSON.stringify(PROJECT_ICON_SVG)};
const projectIcon = (n) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + PROJECT_ICON[n] + '</svg>';
const repoAt = (path) => (path && state.repos.find((r) => r.path === path)) || null;
/** A project's disc: its chosen icon, else its initial, in its chosen colour, else one picked from its name. */
function projectDisc(name, repo, cls) {
  const hue = repo && repo.hue != null ? repo.hue : projectHue(name);
  const inner = repo && repo.icon && PROJECT_ICON[repo.icon] ? projectIcon(repo.icon) : esc((name || '?').trim().charAt(0) || '?');
  return '<span class="' + cls + ' pm" style="--ph:' + hue + '" aria-hidden="true">' + inner + '</span>';
}
/** A project's mark in the workbench: its disc, as tty7 marks a workspace. */
const projectMark = (name, all, path) => all ? '<span class="av" aria-hidden="true">' + ALL_PROJECTS_MARK + '</span>' : projectDisc(name, repoAt(path), 'av');
function paintScope() {
  const box = $('#sscope');
  box.hidden = !LIST && !state.repos.length;
  const f = state.repoFilter;
  const repo = f && f !== LOOSE ? state.repos.find((r) => r.path === f) : null;
  if (LIST) {
    // The workbench: the project the sidebar shows; the button opens the switcher.
    const mk = f && parseMachineKey(f);
    const name = repo ? repo.name : mk ? machineLabel(mk) : f === LOOSE ? 'Loose' : f ? f.split('/').filter(Boolean).pop() : 'All projects';
    $('#scopeIcon').innerHTML = projectMark(name, !f, f);
    $('#scopeName').textContent = name;
    $('#scopeSub').hidden = true;
    $('#scopeBtn').title = 'Switch project (' + MOD + 'K)';
    $('#scopeBtn').setAttribute('aria-haspopup', 'dialog');
    return;
  }
  $('#scopeIcon').innerHTML = f === LOOSE ? I.home : I.folder;
  $('#scopeName').textContent = repo ? repo.name : f === LOOSE ? 'Loose' : 'All exhibits';
  const sub = $('#scopeSub');
  sub.hidden = !(repo && repo.branch);
  sub.innerHTML = repo && repo.branch ? I.branch + '<span>' + esc(repo.branch) + '</span>' : '';
  $('#scopeBtn').title = repo ? repo.display + (repo.branch ? ' · ' + repo.branch : '') : f === LOOSE ? 'Exhibits in your home folder, not made from a repo' : 'Every exhibit, grouped by repo';
}
let scopeMenu = null;
function closeScope(focus) {
  if (!scopeMenu) return;
  scopeMenu.remove();
  scopeMenu = null;
  $('#scopeBtn').setAttribute('aria-expanded', 'false');
  if (focus) $('#scopeBtn').focus();
}
function setScope(f) {
  state.repoFilter = f || null;
  prefs.scope = state.repoFilter;
  savePrefs();
  renderList();
  ntFollow(state.repoFilter || '');
}
// The sidebar and the exhibit panes are separate frames: a project picked in one (the switcher
// scopes the sidebar, a pane's New tab picks one) reaches the others through storage.
window.addEventListener('storage', (e) => {
  if (e.key !== 'arteffect.prefs' || !(LIST || EMBED)) return;
  let s;
  try { s = JSON.parse(e.newValue || '{}').scope; } catch { return; }
  const next = typeof s === 'string' && s ? s : null;
  if (next === (state.repoFilter || null)) return;
  state.repoFilter = prefs.scope = next;
  prefsSeen.scope = JSON.stringify(next);
  renderList();
  ntFollow(next || '');
});
function openScope() {
  closeScope();
  const count = (key) => state.exhibits.filter((a) => { const r = repoOf(a); const known = !!r && state.repos.some((x) => x.path === r); return key === LOOSE ? !known : known && r === key; }).length;
  const cur = state.repoFilter || '';
  const item = (key, icon, name, n) => '<button role="menuitemradio" aria-checked="' + (cur === key) + '" data-scope="' + esc(key) + '">' + icon + '<span>' + esc(name) + '</span><span class="k">' + (cur === key ? I.tick : n) + '</span></button>';
  const loose = count(LOOSE);
  const m = document.createElement('div');
  m.className = 'menu';
  m.setAttribute('role', 'menu');
  m.innerHTML = '<div class="mh">Show exhibits from</div>' + item('', I.stack, 'All exhibits', state.exhibits.length) + '<div class="sepl" role="separator"></div>' +
    state.repos.map((r) => item(r.path, I.folder, r.name, count(r.path))).join('') + (loose ? item(LOOSE, I.home, 'Loose', loose) : '') +
    '<div class="sepl" role="separator"></div><button role="menuitem" data-rescan>' + I.reload + '<span>Rescan code folders</span></button>';
  $('#sscope').appendChild(m);
  scopeMenu = m;
  $('#scopeBtn').setAttribute('aria-expanded', 'true');
  m.onclick = (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.rescan != null) return rescan(b);
    closeScope(true);
    setScope(b.dataset.scope);
  };
  m.onkeydown = (ev) => {
    const bs = [...m.querySelectorAll('button')];
    const i = bs.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); bs[(i + (ev.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); }
    if (ev.key === 'Tab') closeScope();
  };
  (m.querySelector('[aria-checked="true"]') || m.querySelector('button')).focus({ preventScroll: true });
}
async function rescan(b) {
  b.disabled = true;
  b.querySelector('span').textContent = 'Looking…';
  try {
    const out = await post('/api/repos/rescan', {});
    state.exhibits = out.exhibits; state.repos = out.repos || [];
    if (state.repoFilter && state.repoFilter !== LOOSE && !parseMachineKey(state.repoFilter) && !state.repos.some((r) => r.path === state.repoFilter)) state.repoFilter = null;
    toast(out.added ? 'Found ' + out.added + ' more repo' + (out.added === 1 ? '' : 's') + ' with exhibits' : 'No new repos with exhibits');
  } catch (e) { toast('Could not rescan: ' + e.message); }
  closeScope(true);
  renderList();
}
$('#scopeBtn').onclick = (e) => {
  if (!LIST) return scopeMenu ? closeScope() : openScope();
  // The disc of a project of this computer opens the switcher on its icon and color.
  const f = state.repoFilter, mine = f && f !== LOOSE && !parseMachineKey(f) && repoAt(f);
  toHost(e.target.closest('#scopeIcon') && mine ? { type: 'switcher', look: true } : { type: 'switcher' });
};
/** Keeps a tooltip inside the window and any clipping panel: nudges it sideways before it shows. */
let tipRuler = null;
function fitTip(e) {
  const el = e.target && e.target.closest && e.target.closest('[data-tip]');
  if (!el || !el.dataset.tip) return;
  if (!tipRuler) { tipRuler = document.createElement('span'); tipRuler.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden;white-space:nowrap;padding:0 8px;font-size:11.5px;font-weight:500;'; document.body.appendChild(tipRuler); }
  tipRuler.textContent = el.dataset.tip;
  const w = tipRuler.getBoundingClientRect().width, r = el.getBoundingClientRect();
  let lo = 0, hi = window.innerWidth;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX !== 'visible') { const pr = p.getBoundingClientRect(); lo = Math.max(lo, pr.left); hi = Math.min(hi, pr.right); }
  }
  const left = el.classList.contains('tip-end') ? r.right - w : r.left + r.width / 2 - w / 2;
  const pad = 8, dx = left < lo + pad ? lo + pad - left : left + w > hi - pad ? hi - pad - (left + w) : 0;
  el.style.setProperty('--tip-dx', Math.round(dx) + 'px');
}
document.addEventListener('pointerover', fitTip, true);
document.addEventListener('focusin', fitTip, true);
document.addEventListener('pointerdown', (e) => { if (scopeMenu && !$('#sscope').contains(e.target)) closeScope(); }, true);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !scopeMenu) return;
  e.stopImmediatePropagation();
  closeScope(true);
}, true);
function paintMe() {
  const n = state.me || '';
  $('#meName').textContent = n;
  $('#meInit').textContent = (n.trim().charAt(0) || '·').toUpperCase();
  $('#meBtn').hidden = !n;
}

// Settings over the workbench: the app sends its terminal shortcuts once this page is ready.
if (SETTINGS) {
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window.parent || !m || m.arteffectHost !== 1) return;
    if (m.type === 'termKeys' && Array.isArray(m.actions)) {
      set.termKeys = m.actions.filter((a) => a && typeof a.name === 'string' && typeof a.label === 'string' && typeof a.keys === 'string');
      setPaint('terminal');
    }
    // The shell new panes start when Settings > Terminal's is empty, and whether the one picked is missing.
    if (m.type === 'termShell' && typeof m.auto === 'string') {
      set.termShell = { auto: m.auto, missing: m.missing === true };
      setPaint('terminal');
    }
  });
}
if (LIST) {
  $('[data-wnew]').onclick = () => (plusMenu ? closePlus() : openPlus());
  // The sidebar's layout button and the top bar's (#wbSide) switch between the two layouts.
  $('[data-wside]').onclick = () => { prefs.tabs = 'horizontal'; savePrefs(); applyBar(); renderList(); };
  // The filter box narrows the shells and exhibits shown as you type; Esc clears it.
  const sq = $('#sideq');
  sq.oninput = () => { state.q = sq.value.trim(); renderList(); };
  sq.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); sq.value = ''; state.q = ''; renderList(); sq.blur(); }
    else if (e.key === 'ArrowDown') { const a = sideRows()[0] || document.querySelector('#list a'); if (a) { e.preventDefault(); a.focus(); } }
    else if (e.key === 'Enter') { const a = document.querySelector('#list a[data-term], #list a[data-id], #list a[data-split]'); if (a) { e.preventDefault(); a.click(); } }
  };
  // Empty space (not a row, button, field or menu) drags the window, as a browser's tab strip
  // does; a double click zooms it. The app does it: this page is a frame of its window.
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('a, button, input, textarea, select, label, [role="button"], [role="menu"], .menu, .gh, li, #meBtn, [draggable="true"]')) return;
    if (BAR() && !e.target.closest('#wbar')) return;
    e.preventDefault();
    toHost({ type: 'drag', zoom: e.detail === 2 });
  });
}
if (LIST) {
  const top = $('[data-newterm-top]');
  top.onclick = () => toHost({ type: 'newterm', cwd: null });
  top.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === top) { e.preventDefault(); top.click(); } };
}
// The sidebar asks the app to show what was clicked rather than showing it itself.
if (LIST) {
  state.terms = [];
  state.splits = [];
  state.alone = null;
  $('#list').addEventListener('click', (e) => {
    if (e.target.closest('[data-pin]')) return;
    const x = e.target.closest('[data-unsplit]');
    if (x) { e.preventDefault(); e.stopPropagation(); toHost({ type: 'unsplit', key: x.dataset.unsplit }); return; }
    const n = e.target.closest('[data-gnew]');
    if (n) {
      e.preventDefault(); e.stopPropagation();
      if (plusMenu && plusAnchor === n) closePlus();
      else openPlus(n, { path: n.dataset.gnew, name: n.dataset.gnew ? n.dataset.gname : 'home folder' });
      return;
    }
    const a = e.target.closest('a[data-split], a[data-term], a[data-id]');
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (a.dataset.split) toHost({ type: 'view', split: Number(a.dataset.split), at: Number(a.dataset.at) });
    else if (a.dataset.term) toHost({ type: 'terminal', pane: Number(a.dataset.term) });
    else toHost({ type: 'open', id: a.dataset.id });
  }, true);
  /** Tell the viewer server which processes run in which shell, so exhibits can show an agent's pane (D41). Only on change. */
  let panesSaid = '';
  const reportPanes = (items) => {
    // A remote shell's pids are its host's: the server sends them on to that host's viewer
    // (D77), with its repo there so that viewer shows the repo's exhibits at once.
    const panes = items.map((t) => ({ pane: t.pane, title: t.title || '', pids: Array.isArray(t.pids) ? t.pids : [], agent: t.agent && t.agent.name ? t.agent.name : undefined, status: t.status || undefined, repo: t.repo || undefined, ...(t.host ? { host: String(t.host) } : {}) }));
    const remotes = (state.machines || []).filter((m) => m.viewer && m.viewer.state === 'ready' && m.viewer.url).map((m) => ({ alias: m.alias, url: m.viewer.url }));
    const said = JSON.stringify([panes, remotes]);
    if (said === panesSaid) return;
    panesSaid = said;
    post('/api/workbench/panes', { panes, remotes }).catch(() => { panesSaid = ''; });
  };
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window.parent || !m || m.arteffectHost !== 1) return;
    if (m.type === 'scope' && typeof m.key === 'string') { setScope(m.key); return; }
    if (m.type === 'newexhibit') { closePlus(); nxOpen(); return; }
    if (m.type === 'bartab' && BAR()) { barKey(m); return; }
    if (m.type === 'newagent' && Number.isInteger(m.index)) { startAgentAt(m.index); return; }
    if (m.type === 'github') { closePlus(); ghOpenHere(); return; }
    if (m.type === 'terminals') {
      state.terms = Array.isArray(m.items) ? m.items.map(cleanTermTitle) : [];
      // SSH hosts (M5): the watched machines with their link, and ~/.ssh/config's for the + menu.
      state.machines = Array.isArray(m.machines) ? m.machines.filter((x) => x && typeof x.alias === 'string') : [];
      state.sshHosts = Array.isArray(m.sshHosts) ? m.sshHosts.filter((x) => x && typeof x.alias === 'string') : [];
      reportPanes(state.terms);
      state.splits = Array.isArray(m.splits) ? m.splits.filter((v) => v && Array.isArray(v.members)) : [];
      state.alone = typeof m.alone === 'string' ? m.alone : null;
      state.current = state.alone && state.alone[0] === 'e' ? state.alone.slice(1) : null;
      if (m.keys && typeof m.keys === 'object') plusKeys = m.keys;
      if (!sideDrag && !grpDrag) renderList();
    }
  });
  // A file dragged in from outside (a screenshot's thumbnail, a file from Finder): held over a
  // row that isn't on screen, the row pulses and then shows, so the drag can carry on into its
  // pane and drop there. The sidebar itself takes no drop. On macOS the page sees the drag
  // itself; elsewhere the app forwards Tauri's (filedrag).
  const FD_DWELL = 700;
  const fd = { key: null, a: null, t: 0, armed: false };
  const fdKey = (a) => (a.dataset.split ? 's' + a.dataset.split + ':' + a.dataset.at : a.dataset.term ? 't' + a.dataset.term : 'e' + a.dataset.id);
  const fdShowing = (a) => a.getAttribute('aria-current') === 'true' || !!a.closest('li.sv.cur');
  const fdRowAt = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.closest('a[data-term], a[data-split], a[data-id]'); };
  const fdShow = (a) => {
    if (a.dataset.split) toHost({ type: 'view', split: Number(a.dataset.split), at: Number(a.dataset.at) });
    else if (a.dataset.term) toHost({ type: 'terminal', pane: Number(a.dataset.term) });
    else toHost({ type: 'open', id: a.dataset.id });
  };
  const fdHover = (a) => {
    const key = a ? fdKey(a) : null;
    if (key !== fd.key) {
      clearTimeout(fd.t);
      fd.key = key;
      fd.armed = !!a && !fdShowing(a);
      if (fd.armed) fd.t = setTimeout(() => { fd.armed = false; if (fd.a) { fd.a.classList.remove('fd-arm'); fdShow(fd.a); } }, FD_DWELL);
    }
    // The list repaints as shells change: keep the marks on the row's new element.
    if (fd.a && fd.a !== a) fd.a.classList.remove('fdrop', 'fd-arm');
    fd.a = a;
    if (a) { a.classList.add('fdrop'); a.classList.toggle('fd-arm', fd.armed); }
  };
  const hasFiles = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); // Ours to answer: no drop here, rather than WebKit opening the file.
    e.dataTransfer.dropEffect = 'none';
    fdHover(fdRowAt(e.clientX, e.clientY));
  });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) fdHover(null); });
  document.addEventListener('drop', (e) => { if (hasFiles(e)) { e.preventDefault(); fdHover(null); } });
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window.parent || !m || m.arteffectHost !== 1 || m.type !== 'filedrag') return;
    fdHover(Number.isFinite(m.x) && Number.isFinite(m.y) ? fdRowAt(m.x, m.y) : null);
  });
  // Drag a row (a shell, an exhibit, or a split view's chip) onto another to show them side
  // by side, or between two rows of its group to put it there on its own (a chip leaves its
  // split view); a chip dropped anywhere else shows on its own too.
  const rowKey = (li) => li.dataset.row || (li.firstElementChild && li.firstElementChild.dataset.id) || null;
  const keyOfA = (a) => a.dataset.key || 'e' + a.dataset.id;
  $('#list').addEventListener('pointerdown', (e) => {
    const a = e.target.closest('a[data-key], a[data-id]');
    if (!a || e.button !== 0 || e.target.closest('.rpin, [data-unsplit]') || sideDrag) return;
    const li = a.closest('.gb > ul > li');
    sideDrag = { a, li, ul: li && li.parentElement, key: keyOfA(a), x0: e.clientX, y0: e.clientY, on: false, over: null, slot: null };
  });
  document.addEventListener('pointermove', (e) => {
    const d = sideDrag;
    if (!d) return;
    const list = $('#list');
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
      d.on = true;
      closeRowMenu();
      const r = d.a.getBoundingClientRect();
      d.ghost = d.a.cloneNode(true);
      d.ghost.className = (d.a.className + ' ghost').trim();
      d.ghost.style.width = r.width + 'px';
      d.dx = e.clientX - r.left; d.dy = e.clientY - r.top;
      document.body.appendChild(d.ghost);
      d.a.classList.add('lifting');
      list.classList.add('joining');
      d.line = document.createElement('li');
      d.line.className = 'dropline';
      d.line.setAttribute('aria-hidden', 'true');
      list.appendChild(d.line);
    }
    d.ghost.style.transform = 'translate(' + (e.clientX - d.dx) + 'px,' + (e.clientY - d.dy) + 'px)';
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const y = e.clientY;
    let over = null, slot = null;
    // The row under the pointer, or in a gap, the nearest row of that group.
    let li = el && el.closest('#list .gb > ul > li');
    if (!li && el && el.matches('#list .gb > ul')) li = [...el.children].reduce((best, x) => { const r = x.getBoundingClientRect(); const dd = Math.abs(y - (r.top + r.bottom) / 2); return !best || dd < best.d ? { x, d: dd } : best; }, null)?.x || null;
    if (li && !li.classList.contains('dropline')) {
      const r = li.getBoundingClientRect();
      const edge = Math.min(10, r.height * 0.3);
      const onRow = y >= r.top + edge && y <= r.bottom - edge;
      const t = onRow && el && el.closest('#list a[data-key], #list a[data-id]');
      if (t && t !== d.a && keyOfA(t) !== d.key) over = t;
      else if (!onRow && li.parentElement === d.ul && rowKey(li)) {
        const after = y > (r.top + r.bottom) / 2;
        const next = after ? li.nextElementSibling : li;
        // Just above or below itself is where it already is (a chip leaving its split view
        // may land there).
        const own = li === d.li || (after ? li.nextElementSibling === d.li : li.previousElementSibling === d.li);
        if (!own || d.a.classList.contains('chip')) slot = { before: next && rowKey(next) ? rowKey(next) : null, y: after ? r.bottom + 1 : r.top - 1 };
      }
    }
    if (d.over !== over) { if (d.over) d.over.classList.remove('jointo'); d.over = over; if (over) over.classList.add('jointo'); }
    d.slot = slot;
    if (slot) d.line.style.top = (slot.y - list.getBoundingClientRect().top + list.scrollTop) + 'px';
    d.line.classList.toggle('on', !!slot);
    // A chip off its own row goes back on its own.
    d.out = !over && !slot && d.a.classList.contains('chip') && !(el && el.closest('.svrow') === d.a.closest('.svrow'));
    d.ghost.classList.toggle('out', !!(d.out || slot));
  });
  const end = (e) => {
    const d = sideDrag;
    if (!d) return;
    sideDrag = null;
    if (!d.on) return;
    const list = $('#list');
    const stop = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    list.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => list.removeEventListener('click', stop, { capture: true }), 0);
    d.ghost.remove();
    d.line.remove();
    d.a.classList.remove('lifting');
    list.classList.remove('joining');
    if (d.over) d.over.classList.remove('jointo');
    if (e.type !== 'pointercancel') {
      const chip = d.a.classList.contains('chip');
      if (d.over) toHost({ type: 'split', a: d.key, b: keyOfA(d.over) });
      else if (d.slot) {
        // Its place in the group's order (rows behind "Show N more" keep theirs after).
        const me = chip ? rowKeyOfMember(d.key) : rowKey(d.li);
        const keys = [...d.ul.children].map(rowKey).filter(Boolean).concat((d.ul.dataset.rest || '').split(' ').filter(Boolean));
        const g = d.ul.dataset.g;
        if (g === PINNED) prefs.pinned = putBefore(prefs.pinned, me, d.slot.before);
        else prefs.order[g] = putBefore(keys, me, d.slot.before);
        savePrefs();
        if (chip) toHost({ type: 'unsplit', key: d.key });
      } else if (d.out) toHost({ type: 'unsplit', key: d.key });
    }
    renderList();
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  // Drag a group's name to move the whole project up or down. It stays where it's put.
  const grpKey = (li) => { const b = li.querySelector(':scope > .gh > .gn'); return (b && b.dataset.collapse) || ''; };
  const grpLis = () => [...$('#list').children].filter((li) => li.classList.contains('grp') && !li.classList.contains('pinned') && !li.classList.contains('queue') && grpKey(li));
  $('#list').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.gh > .gn');
    if (!b || e.button !== 0 || !b.dataset.collapse || b.dataset.collapse === PINNED || state.q || state.repoFilter || grpDrag) return;
    grpDrag = { key: b.dataset.collapse, li: b.closest('li.grp'), y0: e.clientY, on: false, before: null };
  });
  document.addEventListener('pointermove', (e) => {
    const d = grpDrag;
    if (!d) return;
    const list = $('#list');
    if (!d.on) {
      if (Math.abs(e.clientY - d.y0) < 5) return;
      d.on = true;
      closeRowMenu();
      d.line = document.createElement('li');
      d.line.className = 'dropline on';
      d.line.setAttribute('aria-hidden', 'true');
      list.appendChild(d.line);
    }
    if (d.li.isConnected) d.li.style.opacity = '.45';
    // The gap it would land in: above the first group whose middle is below the pointer, else after the last.
    const lis = grpLis();
    const next = lis.find((li) => { const r = li.getBoundingClientRect(); return e.clientY < (r.top + r.bottom) / 2; });
    const last = lis[lis.length - 1];
    d.before = next ? grpKey(next) : null;
    const y = next ? next.getBoundingClientRect().top - 1 : last ? last.getBoundingClientRect().bottom + 1 : 0;
    if (!d.line.isConnected) list.appendChild(d.line);
    d.line.style.top = (y - list.getBoundingClientRect().top + list.scrollTop) + 'px';
  });
  const grpEnd = (e) => {
    const d = grpDrag;
    if (!d) return;
    grpDrag = null;
    if (!d.on) return;
    const list = $('#list');
    // The drag isn't a click on the name (which folds the group).
    const stop = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    list.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => list.removeEventListener('click', stop, { capture: true }), 0);
    d.line.remove();
    d.li.style.opacity = '';
    if (e.type !== 'pointercancel' && d.before !== d.key) {
      prefs.order[GROUPS] = putBefore(keepOrder(prefs.order[GROUPS], grpLis().map(grpKey)), d.key, d.before);
      savePrefs();
    }
    renderList();
  };
  document.addEventListener('pointerup', grpEnd);
  document.addEventListener('pointercancel', grpEnd);
}
let sideDrag = null;
let grpDrag = null;

// ---- pinning: the pin at a row's end, or the row's context menu
function togglePin(id) {
  const had = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.pin === id;
  const i = prefs.pinned.indexOf(id);
  if (i < 0) prefs.pinned.push(id); else prefs.pinned.splice(i, 1);
  savePrefs();
  renderList();
  // Keep a keyboard user on the row they just pinned or unpinned.
  if (had) { const b = [...document.querySelectorAll('#list [data-pin]')].find((x) => x.dataset.pin === id); if (b) b.focus(); }
}
$('#list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pin]');
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  togglePin(b.dataset.pin);
});
let rowMenu = null;
let menuStale = false;
function closeRowMenu() {
  if (!rowMenu) return;
  rowMenu.remove();
  rowMenu = null;
  if (menuStale) { menuStale = false; renderList(); }
}
/** Opens a menu of html buttons at the pointer (or under a from the keyboard); act gets the clicked one. */
function popMenu(e, a, html, act) {
  closeRowMenu();
  const m = document.createElement('div');
  m.className = 'menu ctx';
  m.setAttribute('role', 'menu');
  m.innerHTML = html;
  const side = $('#side');
  side.appendChild(m);
  const r = side.getBoundingClientRect();
  const at = e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : (() => { const b = a.getBoundingClientRect(); return { x: b.left + 12, y: b.bottom + 2 }; })();
  // Kept inside the sidebar (in the workbench it's its own frame, so past its edge is cut off),
  // and placed again when an item's label changes, like a delete asking to be sure.
  const place = () => {
    m.style.left = Math.max(4, Math.min(at.x - r.left, r.width - m.offsetWidth - 4)) + 'px';
    m.style.top = Math.max(4, Math.min(at.y - r.top, r.height - m.offsetHeight - 4)) + 'px';
  };
  place();
  m.onclick = (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    // An item with data-confirm asks once more, in place, before it acts.
    if (b.dataset.confirm && !b.dataset.sure) { b.dataset.sure = '1'; b.classList.add('warn'); b.querySelector('span').textContent = b.dataset.confirm; b.title = b.dataset.confirm; place(); return; }
    closeRowMenu();
    act(b);
  };
  m.onkeydown = (ev) => {
    const bs = [...m.querySelectorAll('button')];
    const i = bs.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); bs[(i + (ev.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); }
    if (ev.key === 'Tab') closeRowMenu();
  };
  rowMenu = m;
  m.querySelector('button').focus({ preventScroll: true });
}
const SPLIT_ICON = {
  separate: sv('<path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5"/>'),
  left: sv('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M9.5 5v14"/>'),
  right: sv('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M14.5 5v14"/>'),
  top: sv('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 10h17"/>'),
  bottom: sv('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 14h17"/>'),
  stack: sv('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 12h17"/>'),
  side: sv('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M12 5v14"/>'),
  reverse: sv('<path d="M7 8h12l-3-3M17 16H5l3 3"/>'),
};
/** A split view's menu (right-click a chip): separate, close one, stacked or side by side, reverse. */
function splitMenu(e, a) {
  const v = state.splits.find((x) => x.id === Number(a.dataset.split));
  if (!v) return;
  const n = v.members.length;
  const where = n === 2 ? (v.dir === 'column' ? ['top', 'bottom'] : ['left', 'right']) : null;
  const name = (m) => (m.term != null ? (termBy(m.term) || {}).title || 'shell' : (exBy(m.exhibit) || {}).name || 'exhibit');
  // Closing an exhibit's view takes it out (it stays in the library); a shell's ends the shell.
  const close = v.members.map((m, i) => '<button role="menuitem" data-act="close" data-at="' + i + '">' + (where ? SPLIT_ICON[where[i]] : SPLIT_ICON.left) + '<span>' +
    esc(m.term != null ? 'End ' + (where ? where[i] + ' shell' : name(m)) : 'Close ' + (where ? where[i] + ' view' : name(m))) + '</span></button>').join('');
  const html = '<button role="menuitem" data-act="separate">' + SPLIT_ICON.separate + '<span>Separate views</span></button><div class="sepl" role="separator"></div>' + close +
    '<div class="sepl" role="separator"></div>' +
    (n === 2 ? '<button role="menuitem" data-act="stack">' + (v.dir === 'column' ? SPLIT_ICON.side + '<span>Show side by side' : SPLIT_ICON.stack + '<span>Show stacked') + '</span></button>' : '') +
    '<button role="menuitem" data-act="reverse">' + SPLIT_ICON.reverse + '<span>Reverse views</span></button>' +
    '<div class="sepl" role="separator"></div><button role="menuitem" data-act="pin">' + sv('<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 15v5"/>') + '<span>' + (prefs.pinned.includes(splitRowKey(v)) ? 'Unpin split view' : 'Pin split view') + '</span></button>';
  popMenu(e, a, html, (b) => b.dataset.act === 'pin' ? togglePin(splitRowKey(v)) : toHost({ type: 'splitop', split: v.id, op: b.dataset.act, at: b.dataset.at != null ? Number(b.dataset.at) : null }));
}
$('#list').addEventListener('contextmenu', (e) => {
  const chip = LIST && e.target.closest('a.chip[data-split]');
  if (chip) { e.preventDefault(); return splitMenu(e, chip); }
  const term = LIST && e.target.closest('a[data-term]');
  if (term) {
    e.preventDefault();
    const id = '#t' + term.dataset.term;
    const pane = Number(term.dataset.term);
    const PIN = sv('<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 15v5"/>');
    const END = sv('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M9.5 10l5 5M14.5 10l-5 5"/>');
    return popMenu(e, term, '<button role="menuitem" data-act="pin">' + PIN + '<span>' + (prefs.pinned.includes(id) ? 'Unpin' : 'Pin') + '</span></button>' +
      '<div class="sepl" role="separator"></div><button role="menuitem" data-act="end">' + END + '<span>End shell</span></button>',
      (b) => (b.dataset.act === 'end' ? toHost({ type: 'endshell', pane }) : togglePin(id)));
  }
  const a = e.target.closest('a[data-id]');
  if (!a) return;
  e.preventDefault();
  exhibitMenu(e, a);
});
/** An exhibit row's menu (right-click): pin, reset the group's order, move it to another repo or Loose, delete it. */
function exhibitMenu(e, a) {
  const id = a.dataset.id;
  const key = a.closest('[data-g]').dataset.g;
  const ex = exBy(id);
  const PIN = sv('<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 15v5"/>');
  const MOVE = sv('<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M10 13.5h6M13.5 11l2.5 2.5-2.5 2.5"/>');
  const DEL = sv('<path d="M4.5 7h15M10 4h4M6.5 7l1 12.5h9l1-12.5M10.5 10.5v6M13.5 10.5v6"/>');
  const item = (act, icon, label, extra = '') => '<button role="menuitem" data-act="' + act + '"' + extra + '>' + icon + '<span>' + esc(label) + '</span></button>';
  const sep = '<div class="sepl" role="separator"></div>';
  // Where it can go: each other repo in the library (the one it was made from first), or Loose.
  // Another machine's exhibit is moved or deleted over there (its own viewer, or the agent), not from here.
  const far = !!(ex && ex.host);
  // A GitHub Dashboard belongs to its project: it isn't moved, and "deleting" it takes it out of the sidebar.
  const ghd = !!(ex && ex.type === 'github');
  const here = ex ? ex.repo || null : null;
  const made = ex && !ex.repo ? ex.madeIn : null;
  const repos = far || ghd ? [] : state.repos.filter((r) => r.path !== here).sort((x, y) => (y.path === made) - (x.path === made));
  const moves = (ex && !far ? repos.map((r) => item('move', MOVE, 'Move to ' + r.name, ' data-repo="' + esc(r.path) + '"')).join('') : '') +
    (ex && ex.repo && !far && !ghd ? item('move', MOVE, 'Move to Loose', ' data-home="1"') : '');
  const name = ex ? ex.name || id : id;
  const html = item('pin', PIN, prefs.pinned.includes(id) ? 'Unpin' : 'Pin') +
    (key !== PINNED && prefs.order[key] ? item('reset', '', 'Reset order') : '') +
    (moves ? sep + moves : '') +
    (ghd ? sep + item('delete', DEL, 'Remove from the sidebar') : ex && !far ? sep + item('delete', DEL, 'Delete', ' data-confirm="Click again to delete"') : '');
  popMenu(e, a, html, (b) => {
    if (b.dataset.act === 'pin') return togglePin(id);
    if (b.dataset.act === 'reset') { delete prefs.order[key]; savePrefs(); return renderList(); }
    if (b.dataset.act === 'move') return moveExhibit(id, b.dataset.home ? { to: 'home' } : { repo: b.dataset.repo });
    if (b.dataset.act === 'delete') return deleteExhibit(id, name);
  });
}
async function moveExhibit(id, where) {
  if (state.current === id && !leaveEditor()) return;
  try {
    await post('/api/exhibits/' + encodeURIComponent(id) + '/move', where);
    toast(where.to === 'home' ? 'Moved to Loose' : 'Moved into ' + repoName(where.repo) + '/exhibits. Commit it with your code.');
    await loadList();
    if (state.current === id) await select(id);
  } catch (err) { toast('Could not move it: ' + err.message); }
}
async function deleteExhibit(id, name) {
  if (state.current === id && !leaveEditor()) return;
  try {
    await post('/api/exhibits/' + encodeURIComponent(id) + '/delete', {});
    toast(isGhDash(String(id).split('@')[0]) ? 'Removed the GitHub Dashboard. The + menu opens it again' : 'Deleted ' + name + '. Its history is kept.');
    if (state.current === id) location.hash = '#/';
    await loadList();
  } catch (err) { toast('Could not delete it: ' + err.message); }
}
document.addEventListener('pointerdown', (e) => { if (rowMenu && !rowMenu.contains(e.target)) closeRowMenu(); }, true);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !rowMenu) return;
  e.stopImmediatePropagation();
  const a = [...document.querySelectorAll('#list a[data-id]')].find((x) => x.contains(document.activeElement) || x === document.activeElement);
  closeRowMenu();
  if (a) a.focus();
}, true);
window.addEventListener('blur', closeRowMenu);
$('#list').addEventListener('scroll', closeRowMenu);

// ---- drag a row to reorder its group, or into Pinned to pin it. Off while searching, where the list is partial.
let rowDrag = null;
$('#list').addEventListener('pointerdown', (e) => {
  const a = e.target.closest('a[data-id]');
  if (LIST || !a || e.button !== 0 || e.ctrlKey || e.target.closest('.rpin') || state.q || rowDrag) return;
  const ul = a.closest('[data-g]');
  const lis = [...ul.children].filter((x) => x.firstElementChild && x.firstElementChild.matches('a[data-id]'));
  rowDrag = { li: a.parentElement, a, ul, key: ul.dataset.g, lis, from: lis.indexOf(a.parentElement), to: lis.indexOf(a.parentElement), y0: e.clientY, on: false, pin: null };
  document.addEventListener('pointermove', rowMove);
  document.addEventListener('pointerup', rowUp);
  document.addEventListener('pointercancel', rowUp);
});
function rowMove(e) {
  const d = rowDrag;
  if (!d) return;
  const dy0 = e.clientY - d.y0;
  if (!d.on) {
    if (Math.abs(dy0) < 4) return;
    d.on = true;
    closeRowMenu();
    d.list = $('#list');
    d.box = d.list.getBoundingClientRect();
    d.rects = d.lis.map((x) => x.getBoundingClientRect());
    d.home = d.rects[d.from];
    d.step = d.li.offsetHeight + 1;
    // Pinned takes rows from the other groups.
    const pg = d.key !== PINNED && d.list.querySelector('.grp.pinned');
    if (pg) {
      d.pg = pg;
      d.pgBox = pg.getBoundingClientRect();
      d.pinShut = pg.classList.contains('shut');
      const rows = [...pg.querySelectorAll('a[data-id]')];
      d.pinIds = rows.map((x) => x.dataset.id);
      d.pinRects = rows.map((x) => x.parentElement.getBoundingClientRect());
    }
    d.line = document.createElement('li');
    d.line.className = 'dropline';
    d.line.setAttribute('aria-hidden', 'true');
    d.list.appendChild(d.line);
    d.li.classList.add('lifted');
    d.list.classList.add('dragging');
  }
  const y = e.clientY;
  const first = d.rects[0], last = d.rects[d.rects.length - 1];
  const lo = (d.pg ? d.box.top : first.top) - d.home.top, hi = last.bottom - d.home.bottom;
  const dy = Math.max(lo, Math.min(hi, dy0));
  if (d.pg && y < d.pgBox.bottom + 4) {
    // Over Pinned: the rows here go back, and a line shows where it will be pinned.
    const n = d.pinRects.length;
    d.pin = d.pinShut ? n : d.pinRects.filter((r) => y > r.top + r.height / 2).length;
    d.pinY = d.pinShut || !n ? d.pgBox.bottom : d.pin < n ? d.pinRects[d.pin].top : d.pinRects[n - 1].bottom + 1;
    d.line.style.top = (d.pinY - d.box.top + d.list.scrollTop) + 'px';
    d.line.classList.add('on');
    d.pg.classList.add('drop');
    d.to = d.from;
    d.lis.forEach((x) => { if (x !== d.li) x.style.transform = ''; });
  } else {
    d.pin = null;
    d.line.classList.remove('on');
    if (d.pg) d.pg.classList.remove('drop');
    const mid = d.home.top + d.home.height / 2 + dy;
    let to = d.from;
    // Past a row's middle takes its place; at the clamped ends that's exactly the middle.
    d.rects.forEach((r, i) => { const m = r.top + r.height / 2; if (i < d.from && mid <= m) to = Math.min(to, i); if (i > d.from && mid >= m) to = i; });
    d.to = to;
    d.lis.forEach((x, i) => {
      if (x === d.li) return;
      const s = i > d.from && i <= to ? -d.step : i < d.from && i >= to ? d.step : 0;
      x.style.transform = s ? 'translateY(' + s + 'px)' : '';
    });
  }
  d.li.style.transform = 'translateY(' + dy + 'px)';
}
function rowUp(e) {
  const d = rowDrag;
  document.removeEventListener('pointermove', rowMove);
  document.removeEventListener('pointerup', rowUp);
  document.removeEventListener('pointercancel', rowUp);
  if (!d || !d.on) { rowDrag = null; return; }
  if (e.type === 'pointercancel') { d.pin = null; d.to = d.from; }
  // Swallow the click that ends a drag so it doesn't open the row.
  const stop = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
  d.list.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => d.list.removeEventListener('click', stop, { capture: true }), 0);
  d.line.classList.remove('on');
  if (d.pg) d.pg.classList.remove('drop');
  if (d.to === d.from) d.lis.forEach((x) => { if (x !== d.li) x.style.transform = ''; });
  // Settle into the slot it was dropped in, then commit the order.
  const slot = d.pin !== null ? d.pinY - d.home.top : (d.to - d.from) * d.step;
  d.li.style.transition = 'transform 200ms var(--move)';
  d.li.style.transform = slot ? 'translateY(' + slot + 'px)' : '';
  d.li.classList.remove('lifted');
  d.li.classList.add('landing');
  setTimeout(() => {
    d.li.classList.remove('landing');
    const id = d.a.dataset.id;
    d.line.remove();
    if (d.pin !== null) {
      prefs.pinned = putBefore(prefs.pinned, id, d.pin < d.pinIds.length ? d.pinIds[d.pin] : null);
      savePrefs();
    } else if (d.to !== d.from) {
      // Rows behind "Show N more" keep their place after the ones in view.
      const hidden = (d.ul.dataset.rest || '').split(' ').filter(Boolean);
      const ids = d.lis.map((x) => x.firstElementChild.dataset.id).concat(hidden);
      const rest = d.lis.map((x) => x.firstElementChild.dataset.id).filter((x) => x !== id);
      const before = d.to < rest.length ? rest[d.to] : hidden[0] || null;
      if (d.key === PINNED) prefs.pinned = putBefore(prefs.pinned, id, before);
      else prefs.order[d.key] = putBefore(ids, id, before);
      savePrefs();
      // Move the row itself so nothing repaints: drop the shifts and put it in its new place in one frame.
      if (d.li.isConnected) { const more = d.ul.querySelector('a.more'); d.ul.insertBefore(d.li, (before && d.lis.find((x) => x.firstElementChild.dataset.id === before)) || (more ? more.parentElement : null)); }
    }
    d.list.classList.add('settle');
    d.lis.forEach((x) => { x.style.transform = ''; x.style.transition = ''; });
    void d.list.offsetHeight;
    d.list.classList.remove('settle', 'dragging');
    rowDrag = null;
    if (d.pin !== null || d.stale) renderList(); else numberList();
  }, 200);
}

// ---- horizontal tabs -------------------------------------------------------------
let paintedTabs = null;
function paintTabs() {
  if (!horizontal()) return;
  const known = new Map(state.exhibits.map((a) => [a.id, a]));
  if (state.exhibits.length) prefs.open = prefs.open.filter((id) => known.has(id));
  // Tabs that weren't there last time rise in; nothing animates on first paint.
  const fresh = paintedTabs ? (id) => !paintedTabs.has(id) : () => false;
  $('#xtabs').innerHTML = prefs.open.map((id, i) => {
    const a = known.get(id);
    const name = a ? a.name : id;
    return '<a class="xtab' + (fresh(id) ? ' new' : '') + '" href="#/' + esc(id) + '" data-id="' + esc(id) + '" draggable="false" aria-current="' + (id === state.current) + '" title="' + esc(name) + '">' + numBadge(i, prefs.open.length) + '<span class="ti" aria-hidden="true">' + typeIcon(a) + '</span><span class="n">' + esc(name) + '</span><button class="x" data-close="' + esc(id) + '" aria-label="Close ' + esc(name) + '" title="Close">' + I.x + '</button></a>';
  }).join('') + (EMBED && !prefs.open.length ? '<a class="xtab" href="#/" data-id="" draggable="false" aria-current="true"><span class="n">Choose an exhibit</span><button class="x" data-close="" aria-label="Close this pane" title="Close this pane">' + I.x + '</button></a>' : '');
  if (state.exhibits.length) paintedTabs = new Set(prefs.open);
  if (EMBED) document.body.classList.toggle('choosing', !prefs.open.length);
  $('#xtabs').querySelectorAll('[data-close]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (EMBED) toHost({ type: 'close' }); else closeTab(b.dataset.close); }));
  $('#xtabs').querySelectorAll('.xtab').forEach((t) => {
    if (EMBED) t.onclick = (e) => { e.preventDefault(); togglePicker(true); };
    else t.onpointerdown = (e) => tabDown(e, t);
  });
  placeInd(!indPlaced);
}
/** Moves the shared active-tab surface under the current tab (its layout spot plus any drag shift). */
let indPlaced = false;
function placeInd(still) {
  const ind = $('#xind');
  const tabs = $('#xtabs');
  const t = tabs.querySelector('.xtab[aria-current="true"]:not(.closing)');
  if (!t || !horizontal()) { ind.style.opacity = '0'; return; }
  ind.classList.toggle('still', !!still);
  const x = tabs.offsetLeft + t.offsetLeft - tabs.scrollLeft + (t._shift || 0);
  ind.style.transform = 'translateX(' + x + 'px)';
  ind.style.width = t.offsetWidth + 'px';
  ind.style.opacity = t.classList.contains('lifted') ? '0' : '1';
  if (still) { void ind.offsetWidth; ind.classList.remove('still'); }
  indPlaced = true;
}
/** Follows the tabs while their widths animate (a tab closing, the window resizing). */
function trackInd(ms) {
  const end = performance.now() + ms;
  const step = () => { placeInd(true); if (performance.now() < end) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
window.addEventListener('resize', () => placeInd(true));
// ---- drag a tab to reorder: it lifts, the others make room, and it settles where you drop it
let tabDrag = null;
function tabDown(e, t) {
  if (e.button !== 0 || e.target.closest('.x')) return;
  const tabs = [...$('#xtabs').querySelectorAll('.xtab')];
  tabDrag = { t, x0: e.clientX, dx: 0, on: false, from: tabs.indexOf(t), to: tabs.indexOf(t), tabs, id: e.pointerId };
  document.addEventListener('pointermove', tabMove);
  document.addEventListener('pointerup', tabUp);
  document.addEventListener('pointercancel', tabUp);
}
function tabMove(e) {
  const d = tabDrag;
  if (!d) return;
  d.dx = e.clientX - d.x0;
  if (!d.on) {
    if (Math.abs(d.dx) < 4) return;
    d.on = true;
    d.t.classList.add('lifted');
    $('#xtabs').classList.add('dragging');
    d.mids = d.tabs.map((x) => x.offsetLeft + x.offsetWidth / 2);
  }
  const w = d.t.offsetWidth + 3;
  const first = d.tabs[0].offsetLeft, last = d.tabs[d.tabs.length - 1];
  const dx = Math.max(first - d.t.offsetLeft, Math.min(last.offsetLeft + last.offsetWidth - d.t.offsetLeft - d.t.offsetWidth, d.dx));
  const mid = d.t.offsetLeft + d.t.offsetWidth / 2 + dx;
  let to = d.from;
  d.mids.forEach((m, i) => { if (i < d.from && mid < m) to = Math.min(to, i); if (i > d.from && mid > m) to = i; });
  d.to = to;
  d.t.style.transition = 'background-color 180ms var(--fade), box-shadow 180ms var(--fade)';
  d.t.style.transform = 'translateX(' + dx + 'px) translateY(-1px) scale(1.03)';
  d.tabs.forEach((x, i) => {
    if (x === d.t) return;
    x._shift = i > d.from && i <= to ? -w : i < d.from && i >= to ? w : 0;
    x.style.transform = x._shift ? 'translateX(' + x._shift + 'px)' : '';
  });
  placeInd(false);
}
function tabUp() {
  const d = tabDrag;
  tabDrag = null;
  document.removeEventListener('pointermove', tabMove);
  document.removeEventListener('pointerup', tabUp);
  document.removeEventListener('pointercancel', tabUp);
  if (!d || !d.on) return;
  // Swallow the click that ends a drag so it doesn't switch tabs.
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  d.t.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => d.t.removeEventListener('click', stop, { capture: true }), 0);
  // Settle into the slot it was dropped in, then commit the new order.
  const slot = d.tabs.slice(Math.min(d.from, d.to), Math.max(d.from, d.to) + 1).filter((x) => x !== d.t).reduce((sum, x) => sum + x.offsetWidth + 3, 0) * (d.to > d.from ? 1 : -1);
  d.t.style.transition = 'transform 180ms var(--move), background-color 180ms var(--fade), box-shadow 180ms var(--fade)';
  d.t.style.transform = 'translateX(' + slot + 'px)';
  d.t.classList.remove('lifted');
  if (d.t.getAttribute('aria-current') === 'true') d.t._shift = slot;
  placeInd(false);
  setTimeout(() => {
    $('#xtabs').classList.remove('dragging');
    if (d.to !== d.from) {
      const [id] = prefs.open.splice(d.from, 1);
      prefs.open.splice(d.to, 0, id);
      savePrefs();
    }
    paintTabs();
    placeInd(true);
  }, 190);
}
/** ⌘1–⌘8 are the first eight tabs (or sidebar exhibits) and ⌘9 the last, as in browsers. */
function numBadge(i, count) {
  const n = i < 8 ? i + 1 : i === count - 1 ? 9 : 0;
  return n ? '<span class="num" aria-hidden="true">' + n + '</span>' : '';
}
function goTab(n) {
  const ids = horizontal() ? prefs.open : sideRows().map((a) => decodeURIComponent(a.getAttribute('href').slice(2)));
  if (!ids.length) return false;
  const id = n === 9 ? ids[ids.length - 1] : ids[n - 1];
  if (!id) return false;
  if (id !== state.current) location.hash = '#/' + id;
  return true;
}
// Show the numbers only once ⌘ has been held a moment, so quick shortcuts don't flash them.
let cmdTimer = null;
function cmdHeld(on) {
  clearTimeout(cmdTimer);
  if (!on) return document.body.classList.remove('cmdnum');
  cmdTimer = setTimeout(() => document.body.classList.add('cmdnum'), 350);
}
window.addEventListener('blur', () => cmdHeld(false));
document.addEventListener('keyup', (e) => { if (e.key === 'Meta' || e.key === 'Control' || !(e.metaKey || e.ctrlKey)) cmdHeld(false); });
function closeTab(id) {
  const i = prefs.open.indexOf(id);
  if (i < 0) return;
  if (id === state.current && !leaveEditor()) return;
  prefs.open.splice(i, 1);
  savePrefs();
  // The tab fades, then its neighbours close the gap; the active surface follows.
  const el = [...$('#xtabs').querySelectorAll('.xtab')].find((t) => t.dataset.id === id);
  if (el && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.classList.add('closing');
    trackInd(400);
    if (id !== state.current) return setTimeout(() => { if (el.isConnected) paintTabs(); }, 380);
    return setTimeout(() => { if (id === state.current) openNext(i); else paintTabs(); }, 160);
  }
  if (id !== state.current) return paintTabs();
  openNext(i);
}
function openNext(i) {
  const next = prefs.open[Math.min(i, prefs.open.length - 1)];
  if (next) location.hash = '#/' + next;
  else select(null);
}
const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
const finder = { sel: 0, items: [] };
/** Wraps each place a search word matches in <b>, on the escaped name. */
function markMatch(name, words) {
  if (!words.length) return esc(name);
  const lower = name.toLowerCase(), hit = new Array(name.length).fill(false);
  for (const w of words) { let i = lower.indexOf(w); while (i >= 0) { for (let j = i; j < i + w.length; j++) hit[j] = true; i = lower.indexOf(w, i + w.length); } }
  let out = '', on = false;
  for (let i = 0; i < name.length; i++) { if (hit[i] !== on) { out += on ? '</b>' : '<b>'; on = hit[i]; } out += esc(name[i]); }
  return out + (on ? '</b>' : '');
}
const RET = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 6v5a3 3 0 0 1-3 3H6"/><path d="M9.5 10.5L6 14l3.5 3.5"/></svg>';
/** ⌘K: search every exhibit; Enter opens it in a new tab, or switches to its tab if it's open. */
function togglePicker(on) {
  const open = !!$('#finder');
  if (on === false || (on === undefined && open)) { if (open) closeSettings(); return; }
  if (open) return $('#fq').focus();
  $('#modal').innerHTML = '<div class="modal-bg finder-bg" id="modalbg"><div class="finder" id="finder" role="dialog" aria-modal="true" aria-label="Open an exhibit">' +
    '<div class="fq"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>' +
    '<input id="fq" type="search" placeholder="Search exhibits" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="flist" aria-autocomplete="list"></div>' +
    '<div class="flist" id="flist" role="listbox" aria-label="Exhibits"></div></div></div>';
  const bg = $('#modalbg');
  bg.onclick = (e) => { if (e.target === bg) closeSettings(); };
  const q = $('#fq'), box = $('#finder'), list = $('#flist');
  finder.sel = 0;
  const tip = (a) => EMBED ? (a.id === state.current ? 'Shown here' : 'Show here') : !horizontal() ? 'Open' : a.id === state.current ? 'Current tab' : prefs.open.includes(a.id) ? 'Switch to tab' : 'Open in a new tab';
  const row = (a, i, words, dot) => '<li role="option" id="fo' + i + '" aria-selected="' + (i === finder.sel) + '"><button class="fi' + (i === finder.sel ? ' on' : '') + '" data-i="' + i + '" tabindex="-1" title="' + esc(tip(a)) + '">' +
    '<span class="ti" aria-label="' + esc(typeLabel(a)) + '">' + typeIcon(a) + '</span><span class="name">' + markMatch(a.name, words) + '</span>' +
    (dot ? '<span class="dot" aria-hidden="true"></span>' : '') + '<span class="ret">' + RET + '</span></button></li>';
  const pick = (still) => {
    const el = list.querySelector('.fi.on'), hl = list.querySelector('.fpick');
    if (!hl) return;
    hl.style.display = el ? '' : 'none';
    if (!el) return;
    hl.classList.toggle('still', !!still);
    hl.style.transform = 'translateY(' + el.offsetTop + 'px)';
    q.setAttribute('aria-activedescendant', el.parentNode.id);
  };
  const paint = () => {
    const s = q.value.toLowerCase().trim();
    const words = s.split(/ +/).filter(Boolean);
    box.classList.toggle('q', !!s);
    let items = words.length ? state.exhibits.filter((a) => words.every((w) => searchable(a).includes(w))) : state.exhibits;
    // Best name matches first: exact, then prefix, then every word in the name.
    const rank = (a) => { const n = a.name.toLowerCase(); return n === s ? 0 : n.startsWith(s) ? 1 : words.every((w) => n.includes(w)) ? 2 : 3; };
    if (s) items.sort((x, y) => rank(x) - rank(y));
    // With nothing typed, open tabs come first in tab order, under their own heading.
    const tabs = !s && horizontal() ? prefs.open.map((id) => items.find((a) => a.id === id)).filter(Boolean) : [];
    if (tabs.length) items = tabs.concat(items.filter((a) => !tabs.includes(a)));
    finder.items = items;
    finder.sel = Math.min(finder.sel, Math.max(0, items.length - 1));
    const rows = (from, to, dots) => '<ul role="presentation">' + items.slice(from, to).map((a, k) => row(a, from + k, words, dots && horizontal() && prefs.open.includes(a.id))).join('') + '</ul>';
    list.innerHTML = !items.length
      ? '<div class="fnone">' + (state.exhibits.length ? 'No matches' : 'No exhibits yet') + '</div>'
      : '<div class="fpick still" aria-hidden="true"></div>' + (tabs.length && tabs.length < items.length
        ? '<div class="fh" role="presentation">Tabs</div>' + rows(0, tabs.length) + '<div class="fh" role="presentation">Library</div>' + rows(tabs.length, items.length)
        : rows(0, items.length, true));
    list.insertAdjacentHTML('beforeend', nxFinderRows(q.value.trim()));
    list.scrollTop = 0;
    pick(true);
  };
  const move = (by, wrap = true) => {
    if (!finder.items.length) return;
    const prev = $('#fo' + finder.sel);
    const n = finder.items.length, to = finder.sel + by;
    finder.sel = wrap ? (to + n) % n : Math.max(0, Math.min(n - 1, to));
    const next = $('#fo' + finder.sel);
    prev.setAttribute('aria-selected', 'false');
    prev.firstElementChild.classList.remove('on');
    next.setAttribute('aria-selected', 'true');
    next.firstElementChild.classList.add('on');
    pick(Math.abs(by) > 1 && wrap);
    const on = next.firstElementChild;
    // Keep the selected row in view, with its heading when it is the first under one.
    const top = on.offsetTop - (on.parentNode.previousElementSibling ? 0 : 30), bottom = on.offsetTop + on.offsetHeight + 6;
    if (top < list.scrollTop + 6) list.scrollTop = Math.max(0, top - 6);
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  };
  const choose = (i) => {
    const a = finder.items[i];
    if (!a) return;
    closeSettings();
    // An exhibit from another repo (or Loose) moves the scope card to where it lives, so the sidebar shows it.
    if (!inScope(a)) { const r = repoOf(a); setScope(r && state.repos.some((x) => x.path === r) ? r : LOOSE); }
    if (a.id !== state.current) location.hash = '#/' + a.id;
  };
  // Hover selects only when the pointer really moves, not when rows scroll under a still pointer.
  let last = '';
  list.onmousemove = (e) => {
    const at = e.clientX + ',' + e.clientY;
    if (at === last) return;
    last = at;
    const b = e.target.closest('.fi:not(.nxf)');
    if (b && Number(b.dataset.i) !== finder.sel) move(Number(b.dataset.i) - finder.sel, false);
  };
  list.onclick = (e) => { const n = e.target.closest('.nxf'); if (n) return nxFinderPick(n, q.value.trim()); const b = e.target.closest('.fi'); if (b) choose(Number(b.dataset.i)); };
  q.oninput = () => { finder.sel = 0; paint(); };
  q.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!finder.items.length && q.value.trim()) { const n = list.querySelector('[data-nx-ask]') || list.querySelector('[data-nx-new]'); if (n) nxFinderPick(n, q.value.trim()); } else choose(finder.sel); }
  };
  paint();
  q.focus();
}

// ---- settings ---------------------------------------------------------------------
// One dialog, a page per topic: General, Agents, Exhibits, Notifications, Health, and
// Experimental below a divider. Every page is drawn once; the nav shows one at a time, and
// search shows the matching rows from all of them.
let appSettings = null;
const SV = (p, s) => '<svg width="' + (s || 15) + '" height="' + (s || 15) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
const SET_ICON = {
  general: SV('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>'),
  agents: SV('<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19c.8-3 3-4.6 5.5-4.6s4.7 1.6 5.5 4.6"/><path d="M16 6.2a3 3 0 0 1 0 5.6M17.5 14.6c1.6.6 2.6 2 3 4.4"/>'),
  exhibits: SV('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  github: SV('<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="19" r="2.2"/><path d="M6 7.2v9.6M18 16.8V10a3 3 0 0 0-3-3h-4M13 4.5 10.5 7 13 9.5"/>'),
  projects: SV('<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>'),
  terminal: SV('<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7 9.5l3 2.5-3 2.5M12.5 15h4.5"/>'),
  notify: SV('<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
  health: SV('<path d="M3 12h4l2.5-6 5 12 2.5-6h4"/>'),
  share: SV('<rect x="2.5" y="5" width="12" height="9" rx="1.6"/><path d="M5.5 17.5h6"/><rect x="16.5" y="8" width="5" height="10.5" rx="1.3"/><path d="M14.5 9.5h2"/>'),
  connections: SV('<path d="M9 2.5v4.5M15 2.5v4.5M6.5 7h11v4a5.5 5.5 0 0 1-11 0z"/><path d="M12 16.5V21.5"/>'),
  labs: SV('<path d="M9 3h6M10 3v6.5L4.6 18.4A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.4-2.6L14 9.5V3"/><path d="M7.5 14h9"/>'),
  search: SV('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>', 13),
  ok: SV('<path d="M5 12l5 5 9-10"/>', 14),
  warn: SV('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>', 14),
  system: SV('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', 13),
  light: SV('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', 13),
  dark: SV('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>', 13),
};
const SET_PAGES = [['general', 'General', 'How the viewer looks.'], ...(WORKBENCH || (BROWSER && !NOTERM) ? [['terminal', 'Terminal', 'The app’s terminals: text, colors, cursor and keyboard shortcuts.']] : []), ['projects', 'Projects', 'Each repo’s icon and color, the agent profiles it starts on, its dev server and where its comments go.'], ['github', 'GitHub', 'The GitHub Dashboard: what ❇️ asks an agent to write.'], ['agents', 'Agents', 'Who arteffect works with, and how it starts them when a comment wakes one or you reconnect.'], ['connections', 'Connections', 'MCP servers that live dashboards read from.'], ['exhibits', 'Exhibits', 'Where exhibits are saved and found.'], ['share', 'Sharing', 'Open this viewer on your phone or another computer, over Tailscale.'], ['notify', 'Notifications', 'While the window is in the background.'], ['health', 'Health', 'Checks that your agents can reach arteffect. Same as arteffect doctor.'], ['labs', 'Experimental', 'Early features. Try them, and they may change or go away.']];
const SET_STAGE = { new: ['New', 'new'], experimental: ['Experimental', ''], beta: ['Beta', 'beta'], graduating: ['Graduating', 'grad'] };
// What the health check looks at, for the all-clear list (src/health.ts).
const SET_CHECKS = [['Agent hooks and MCP', 'Each connected agent has arteffect’s tools and hooks'], ['OpenCode plugin', 'Loads in OpenCode’s latest session'], ['arteffect build', 'Hooks call a build that starts and is up to date'], ['Comment leases', 'No comment stuck with an agent that went away']];
const set = { page: 'general', q: '', ag: null, cfg: null, setup: null, busy: null, ts: null, edit: null, pf: null, pfAdd: false, termKeys: null, termShell: null };

// Theme: System follows the computer; Light or Dark pins the viewer (not the exhibits).
function applyTheme() {
  const t = prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : null;
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  tellScheme();
}
/** In the Mac app's workbench: Settings and the switcher give the frame their colour scheme
 * (WebKit paints a frame opaque when its scheme differs from its page's), and the sidebar tells
 * the window the theme, which its own bars and terminals follow. Again on every change. */
function tellScheme() {
  // The sidebar's frame too: as the tabs-on-top bar it covers the window while a menu is open.
  if (SETTINGS || SWITCHER || LIST) toHost({ type: 'scheme', dark: getComputedStyle(document.documentElement).colorScheme.includes('dark') });
  if (LIST) toHost({ type: 'theme', theme: prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : 'system' });
}
applyTheme();
// The workbench's frames are separate pages on one origin: a theme picked in Settings reaches
// the sidebar and every exhibit pane through storage, not only the frame it was picked in.
window.addEventListener('storage', (e) => {
  if (e.key !== 'arteffect.prefs') return;
  let t;
  try { t = JSON.parse(e.newValue || '{}').theme; } catch { return; }
  const next = t === 'light' || t === 'dark' ? t : undefined;
  if (next === prefs.theme) return;
  prefs.theme = next;
  applyTheme();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (SETTINGS || SWITCHER || LIST) tellScheme(); });

const setRow = (title, meta, ctl, attrs) => '<div class="set-row"' + (attrs || '') + '><span class="set-t"><span>' + title + '</span>' + (meta ? '<span class="set-m">' + meta + '</span>' : '') + '</span>' + (ctl || '') + '</div>';
const setGroup = (h, inner) => '<div class="set-g">' + (h ? '<h4>' + h + '</h4>' : '') + '<div class="set-card">' + inner + '</div></div>';
const setSeg = (name, opts, cur, label) => '<span class="set-seg" role="radiogroup" aria-label="' + label + '">' + opts.map(([v, l]) => '<button type="button" role="radio" data-' + name + '="' + v + '" aria-checked="' + (v === cur) + '">' + l + '</button>').join('') + '</span>';
const setSwitch = (attr, on, label, exp) => '<input type="checkbox" role="switch" class="set-sw' + (exp ? ' exp' : '') + '" ' + attr + (on ? ' checked' : '') + ' aria-label="' + esc(label) + '">';
const setBtn = (attr, text, pri) => '<button type="button" class="set-btn' + (pri ? ' pri' : '') + '" ' + attr + '>' + text + '</button>';

function setPageGeneral() {
  const cfg = set.cfg;
  return setGroup('Appearance',
    setRow('Theme', 'Exhibits keep their own colors', setSeg('settheme', [['system', SET_ICON.system + 'System'], ['light', SET_ICON.light + 'Light'], ['dark', SET_ICON.dark + 'Dark']], prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : 'system', 'Theme')) +
    setRow('Exhibit list', 'Where open exhibits sit', setSeg('settabs', [['vertical', 'Sidebar'], ['horizontal', 'Tabs on top']], prefs.tabs, 'Exhibit list'))) +
    setGroup('About',
      (cfg ? setAppRow() + setCliRow(cfg) +
        setRow('Config file', '<span class="set-path">' + esc(cfg.configPath) + '</span>', setBtn('data-setcopy="' + esc(cfg.configPath) + '"', 'Copy path')) : '') +
      setRow('Documentation', 'Guides and reference at arteffect.dev', '<a class="set-btn" href="' + DOCS_URL + '" target="_blank" rel="noopener">Open docs</a>'));
}
/** The online documentation (website/, served at arteffect.dev). Opened with target=_blank, so the app sends it to the default browser. */
const DOCS_URL = 'https://arteffect.dev/docs';

/** The desktop app's version and updates, in app builds that update themselves. */
function setAppRow() {
  const u = appUpdate;
  if (!u) return '';
  const pct = u.progress != null ? ' · ' + Math.round(u.progress * 100) + '%' : '';
  const [meta, btn] =
    u.state === 'ready' ? [esc(u.version) + ' is installed. Restart to use it', setBtn('data-setupd="restart"', 'Restart', true)]
    : u.state === 'downloading' ? ['Downloading ' + esc(u.version) + pct, setBtn('disabled', 'Updating…')]
    : u.state === 'checking' ? ['Updates install automatically', setBtn('disabled', 'Checking…')]
    : u.state === 'error' ? ['Couldn’t check for updates', setBtn('data-setupd="check"', 'Try again')]
    : [u.checkedAt ? 'Up to date. Updates install automatically' : 'Updates install automatically', setBtn('data-setupd="check"', 'Check for updates')];
  return setRow('arteffect app ' + esc(u.current), meta, btn);
}
/** The CLI the viewer runs on. The app doesn't update it, so say when it falls behind. */
function setCliRow(cfg) {
  const build = cfg.commit ? 'Build ' + esc(cfg.commit) : '';
  if (!appUpdate) return setRow('arteffect ' + esc(cfg.version), build);
  if (cmpVersion(cfg.version, appUpdate.current) < 0) return setRow('arteffect CLI ' + esc(cfg.version), 'Older than the app. Update it with npm i -g arteffect', setBtn('data-setcopy="npm i -g arteffect"', 'Copy command'));
  return setRow('arteffect CLI ' + esc(cfg.version), build);
}

function setPageAgents() {
  const ag = set.ag, s = set.setup;
  // One row per agent kind found on this computer; its profiles share the row.
  const kinds = [];
  for (const a of (s && s.agents) || []) {
    if (!a.installed) continue;
    let k = kinds.find((x) => x.kind === a.kind);
    if (!k) kinds.push((k = { kind: a.kind, name: a.name, profiles: 0, connected: 0 }));
    k.profiles++;
    if (a.connected) k.connected++;
  }
  // An agent that isn't on this computer still shows if it has defaults saved, so they can be cleared.
  for (const [key, d] of Object.entries((ag && ag.defaults) || {})) if ((d.model || d.effort) && !kinds.some((k) => k.kind === key)) kinds.push({ kind: key, name: adName(key), profiles: 0, connected: 0 });
  const status = (k) => !k.profiles ? '<span class="set-stat off"><i></i>Not found</span>' : k.connected ? '<span class="set-stat"><i></i>Connected' + (k.connected > 1 ? ' · ' + k.connected + ' profiles' : '') + '</span>' : '<span class="set-stat off"><i></i>Not connected</span>';
  const rows = kinds.map((k) => {
    const name = '<span class="set-acell set-aname"><span class="av av-agent">' + agentMark(k.kind) + '</span><span class="set-t"><span>' + esc(k.name || adName(k.kind)) + '</span>' + status(k) + '</span></span>';
    if (ag && ag.defaults && k.kind in ag.defaults) return name + '<span class="set-acell" data-admodel="' + esc(k.kind) + '"></span><span class="set-acell" data-adeffort="' + esc(k.kind) + '"></span>';
    if (k.kind === 'cursor') return name + '<span class="set-acell set-afix">Uses the model picked in Cursor</span>';
    return name + '<span class="set-acell set-afix">Starts with its own defaults</span>';
  }).join('');
  const none = kinds.length ? '' : setRow('No agents found on this computer', 'arteffect works with Claude Code, Codex, Cursor and OpenCode');
  return (kinds.length ? '<div class="set-g"><div class="set-card"><div class="set-agrid" role="group" aria-label="Agents"><span class="set-hd">Agent</span><span class="set-hd">Model</span><span class="set-hd">Effort</span>' + rows + '</div></div></div>' : '') +
    setConnections(none) +
    setComments() +
    setProfiles() +
    (ag && ag.terminals.length ? setGroup('Reconnect', setRow('Terminal', setTermWhy(ag), '<select class="sel" data-terminal aria-label="Terminal">' +
      (ag.terminal === 'custom' ? '<option value="custom" selected>Custom (from config)</option>' : '') +
      setTermOptions(ag) +
      '</select>')) : '');
}

/** Comments: who takes the ones that name no agent, and which agent the comment agent runs. */
function setComments() {
  const c = set.ag && set.ag.comments;
  if (!c) return '';
  const on = c.taker === 'comment-agent';
  return setGroup('Comments',
    setRow('Who takes comments', on ? 'An agent of its own, in a shell per project in the app’s sidebar, so a busy session never gets sidetracked. A comment that @mentions an agent, or an exhibit whose owner you picked, gets that agent there instead.' : 'Whichever agent on the project asks first, at the end of its turn.',
      setSeg('cmtaker', [['comment-agent', 'The comment agent'], ['any', 'Any running agent']], c.taker, 'Who takes comments')) +
    (on ? setRow('Comment agent', 'The agent for exhibits with no owner picked. Its model and effort are the agent’s, above. Each exhibit gets its own session, resumed for a day.', setSeg('cmagent', [['claude-code', 'Claude Code'], ['codex', 'Codex'], ['opencode', 'OpenCode']], c.agent, 'Comment agent')) : ''));
}

// In the workbench, sessions open in its panes unless another terminal is picked (D39);
// anywhere else the first terminal is the default and "In the app" shows only once picked.
function setTermPicked(ag) {
  if (ag.terminal === 'custom') return 'custom';
  if (!ag.terminal) return WORKBENCH ? 'app' : (ag.terminals[0] && ag.terminals[0].id);
  // "default" is the Linux system default, picked on purpose; elsewhere the first one.
  return ag.terminal === 'default' && !ag.terminals.some((t) => t.id === 'default') ? (ag.terminals[0] && ag.terminals[0].id) : ag.terminal;
}
function setTermWhy(ag) {
  if (setTermPicked(ag) !== 'app') return 'Where Reconnect opens an agent’s session';
  return 'Reconnect and visible wakes open in the app’s terminal panes; ' + (ag.terminals[0] ? esc(ag.terminals[0].name) : 'the system terminal') + ' when the app’s terminals aren’t open';
}
function setTermOptions(ag) {
  const picked = setTermPicked(ag);
  const opt = (id, name) => '<option value="' + esc(id) + '"' + (picked === id ? ' selected' : '') + '>' + esc(name) + '</option>';
  // The desktop app's own terminals (D38), first where they are the default.
  const app = WORKBENCH || ag.terminal === 'app' ? opt('app', 'In the app') : '';
  const others = ag.terminals.map((t) => opt(t.id, t.name)).join('');
  const odd = ag.terminal && ag.terminal !== 'custom' && ag.terminal !== 'app' && ag.terminal !== 'default' && !ag.terminals.some((t) => t.id === ag.terminal) ? opt(ag.terminal, (ag.terminalName || ag.terminal) + ' (not installed)') : '';
  return (WORKBENCH ? app + others : others + app) + odd;
}

// Connect or disconnect each agent (and each of its profiles) right here: the same as the
// onboarding's agents step and arteffect setup, one switch per config folder.
function setConnections(none) {
  const s = set.setup;
  if (!s) return '';
  const here = s.agents.filter((a) => a.installed);
  const missing = [...new Set(s.agents.filter((a) => !a.installed && !here.some((x) => x.kind === a.kind)).map((a) => a.name))];
  const rows = here.map((a) => {
    const busy = set.busy === 'conn:' + a.id;
    const meta = busy ? (a.connected ? 'Disconnecting…' : 'Connecting…') : a.partial ? 'Half set up. Turn on to finish.' : a.kind === 'codex' && a.connected ? 'Run /hooks in Codex once to trust the hooks' : '<span class="set-path">' + esc(a.configDir) + '</span>';
    // Its status in the app's shells (D45): the sidebar's working / needs you / finished dots.
    const st = a.connected && a.status;
    const fixing = set.busy === a.id + ':status';
    const status = !st ? '' : '<span class="set-st">' + (st === 'on' ? 'Shows its status in the app’s shells' : st === 'tty7' ? 'Shows its status in the app’s shells through tty7’s hooks' : st === 'off' ? 'No status in the app’s shells yet' : 'Status hooks point at another app build') + '</span>';
    const fix = st === 'off' || st === 'outdated' ? setBtn('data-setfix="' + esc(a.id + ':status') + '"' + (fixing ? ' disabled' : ''), fixing ? 'Updating…' : st === 'off' ? 'Add' : 'Update') : '';
    return setRow('<span class="av av-agent">' + agentMark(a.kind) + '</span>' + esc(a.name) + (a.profile ? '<span class="set-m">' + esc(a.profile) + '</span>' : ''), meta + status, fix +
      setSwitch('data-setconn="' + esc(a.id) + '"' + (busy ? ' disabled' : ''), a.connected, 'Connect ' + a.name + (a.profile ? ' (' + a.profile + ')' : '')));
  }).join('');
  return setGroup('Connected to arteffect', (none || '') + rows +
    (missing.length ? setRow('Not on this computer', esc(missing.join(', ')) + '. Install one, then turn it on here.') : ''));
}

// Which profile (account) each agent uses per folder. The most specific folder wins; see profiles.ts.
const PF_AGENTS = [['claude-code', 'Claude Code'], ['codex', 'Codex']];
function setProfiles() {
  const pf = set.pf;
  if (!pf) return '';
  const pick = (folder, k, cur) => {
    const list = (pf.choices[k] || []);
    const name = (c) => c.name === 'default' ? 'Default' : c.name.charAt(0).toUpperCase() + c.name.slice(1);
    return '<select class="sel" data-pfpick="' + esc(k) + '" data-pffolder="' + esc(folder) + '" aria-label="' + esc(adName(k) + ' profile for ' + folder) + '">' +
      '<option value=""' + (cur ? '' : ' selected') + '>Not set</option>' + list.map((c) => '<option value="' + esc(c.dir) + '" title="' + esc(c.dir) + '"' + (c.dir === cur ? ' selected' : '') + '>' + esc(name(c)) + '</option>').join('') + '</select>';
  };
  // A rule for a project's own folder is set on that project (Settings › Projects); folders
  // that hold several repos, like a client's, stay here.
  const own = new Set(((set.pj && set.pj.projects) || []).map((p) => p.display));
  const listed = pf.rules.filter((r) => !own.has(r.folder));
  const rows = listed.map((r) =>
    '<span class="set-acell set-pff"><span class="set-path" title="' + esc(r.folder) + '">' + esc(r.folder).split('/').join('/<wbr>') + '</span><button type="button" class="ib set-pfx" data-pfremove="' + esc(r.folder) + '" aria-label="Remove ' + esc(r.folder) + '" data-tip="Remove">' + I.close + '</button></span>' +
    PF_AGENTS.map(([k]) => '<span class="set-acell">' + pick(r.folder, k, r.agents[k]) + '</span>').join('')).join('');
  const grid = listed.length ? '<div class="set-agrid set-pfgrid" role="group" aria-label="Profiles by folder"><span class="set-hd">Folder</span>' + PF_AGENTS.map(([, n]) => '<span class="set-hd">' + n + '</span>').join('') + rows + '</div>' : '';
  const add = set.pfAdd
    ? setRow('<input class="set-pinp" data-pfnew placeholder="~/Clients/acme" aria-label="Folder" spellcheck="false" autocomplete="off">', '', '<span class="set-ts-btns">' + setBtn('data-pfaddok', 'Add', true) + setBtn('data-pfaddno', 'Cancel') + '</span>')
    : setRow(setBtn('data-pfadd', 'Add a folder…'), listed.length ? '' : 'Tie a folder that holds several repos, like a client’s, to an agent profile. A single repo’s profile is set in Projects.');
  return setGroup('Profiles', grid + add) +
    (pf.rules.length ? setGroup('', setRow('A session on another profile', 'In a folder with a profile set', setSeg('pfmode', [['warn', 'Warn only'], ['hold', 'Warn and hold comments']], pf.mode, 'A session on another profile'))) : '');
}

// Settings › Projects: the projects on the left, the picked one's settings on the right
// (exhibits/project-look, board "Settings › Projects").
const PJ_AGENTS = [['claude-code', 'Claude Code'], ['codex', 'Codex']];
const pjAt = (path) => ((set.pj && set.pj.projects) || []).find((p) => p.path === path) || null;
function setPageProjects() {
  const pj = set.pj;
  if (!pj) return '<p class="set-m">Could not load your projects.</p>';
  if (!pjAt(set.proj)) set.proj = pj.projects.length ? pj.projects[0].path : null;
  const p = pjAt(set.proj);
  const list = pj.projects.map((q) => '<button type="button" class="set-pjr' + (p && q.path === p.path ? ' on' : '') + '" data-setproj="' + esc(q.path) + '"' + (p && q.path === p.path ? ' aria-current="true"' : '') + '>' +
    projectDisc(q.name, q, 'set-pm') + '<span class="n">' + esc(q.name) + '</span>' + (q.hidden ? '<span class="h">Hidden</span>' : '') + '</button>').join('') +
    '<button type="button" class="set-pjr add" data-pjadd><span class="set-pm add" aria-hidden="true">' + J.plus + '</span><span class="n">Add project…</span></button>';
  return '<div class="set-pj"><div class="set-pjl" role="list">' + list + '</div><div class="set-pjd">' +
    (p ? setProject(p) : '<p class="set-m">No projects yet. Add one, or add the folder that holds your repos in Exhibits.</p>') + '</div></div>' +
    (set.pjAdd ? setProjectAdd() : '');
}
function setProject(p) {
  const choices = (set.pf && set.pf.choices) || {};
  const pname = (dir) => { const c = Object.values(choices).flat().find((x) => x.dir === dir); const n = c ? c.name : (dir || '').split('/').pop(); return n === 'default' ? 'Default' : n.charAt(0).toUpperCase() + n.slice(1); };
  const prof = PJ_AGENTS.map(([k, n]) => {
    const cur = p.profiles[k] || {};
    const mine = cur.dir && !cur.from ? cur.dir : '';
    const first = cur.from ? 'From ' + cur.from.split('/').pop() + ' (' + pname(cur.dir) + ')' : 'Not set';
    const opts = '<option value=""' + (mine ? '' : ' selected') + '>' + esc(first) + '</option>' + (choices[k] || []).map((c) => '<option value="' + esc(c.dir) + '"' + (c.dir === mine ? ' selected' : '') + '>' + esc(pname(c.dir)) + '</option>').join('');
    return setRow(n, '', '<select class="sel" data-pjprof="' + k + '" aria-label="' + esc(n + ' profile') + '"' + (cur.from ? ' title="' + esc('From the rule for ' + cur.from) + '"' : '') + '>' + opts + '</select>');
  }).join('');
  const dev = p.dev || (set.pjDev === p.path ? { url: '', start: '', status: null } : null);
  const status = !dev ? '' : dev.status === 'live' ? '<span class="set-live"></span>Running' : dev.status === 'starting' ? 'Starting…' : 'Stopped · starts when a live board opens';
  const live = dev
    ? setRow('Dev server', status, '<input class="set-pinp set-pjin" data-pjdev="url" value="' + esc(dev.url) + '" placeholder="http://localhost:3000" spellcheck="false" autocomplete="off" aria-label="Dev server address">') +
      setRow('Start command', 'Runs in the project folder', '<input class="set-pinp set-pjin" data-pjdev="start" value="' + esc(dev.start) + '" placeholder="npm run dev" spellcheck="false" autocomplete="off" aria-label="Start command">')
    : setRow('No dev server configured', 'No script found in package.json. Add one to use live boards.', setBtn('data-pjdevadd', 'Add…'));
  const auto = set.pj.commentsOnBranch != null ? set.pj.commentsOnBranch : set.pj.commentsOnBranchAuto;
  const cob = p.commentsOnBranch == null ? 'same' : p.commentsOnBranch ? 'on' : 'off';
  const removing = set.pjRemove === p.path;
  return '<div class="set-pjtop"><button type="button" class="set-pjdw" data-pjlook aria-label="Change icon and color" data-tip="Change icon and color">' + projectDisc(p.name, p, 'set-pm big') + '<span class="set-pjed" aria-hidden="true">' + projectIcon('pencil') + '</span></button>' +
      '<span class="set-t"><span class="set-pjn">' + esc(p.name) + '</span><span class="set-path">' + esc(p.display) + '</span></span>' + setBtn('data-pjreveal', 'Show in Finder') + '</div>' +
    setGroup('Agent profiles', prof) +
    setGroup('Live boards', live) +
    setGroup('Exhibits', setRow('Keep comments on the branch', 'Writes comments to exhibits/.comments/ for cloud agents', '<select class="sel" data-pjcob aria-label="Keep comments on the branch">' +
      [['same', 'Automatic (' + (auto ? 'on' : 'off') + ')'], ['on', 'On'], ['off', 'Off']].map(([v, l]) => '<option value="' + v + '"' + (v === cob ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>')) +
    setGroup('Visibility',
      setRow('Show in switcher', 'Hidden projects keep their exhibits', setSwitch('data-pjshow', !p.hidden, 'Show in switcher')) +
      (removing
        ? setRow('<span class="set-bad">Remove ' + esc(p.name) + '?</span>', 'Removes it from this list. Its exhibits stay in the repo.', '<span class="set-ts-btns">' + setBtn('data-pjremoveno', 'Cancel') + setBtn('data-pjremoveok', 'Remove', true) + '</span>')
        : setRow('<span class="set-bad">Remove project</span>', 'Removes from this list. Exhibits stay in the repo.', setBtn('data-pjremove', 'Remove…'))));
}
// ---- Settings › Connections: the MCP servers live dashboards read from. Laid out like Projects:
// the servers down the left, the picked one on the right. Servers are added by hand or copied from
// Claude Code's and Codex's own settings (read only). Secrets stay out of config.json.
async function setLoadConns() {
  try { set.cn = await api('/api/connections'); } catch (err) { set.cn = { error: err.message, servers: [], found: 0 }; }
  setPaint('connections');
}
async function setLoadConn(name, quiet) {
  if (!name) return;
  set.cnLoading = name;
  if (!quiet) setPaint('connections');
  try { set.cnd[name] = await api('/api/connections?server=' + encodeURIComponent(name)); }
  catch (err) { set.cnd[name] = { name, error: err.message }; }
  if (set.cnLoading === name) set.cnLoading = null;
  // The list shows what connecting found (signed out, not answering).
  const d = set.cnd[name], r = set.cn && set.cn.servers.find((x) => x.name === name);
  if (r && d && d.status) r.status = d.status;
  setPaint('connections');
}
function cnWhere(s) {
  return s.url ? s.url : [s.command].concat(s.args || []).join(' ');
}
function cnStat(st, off) {
  if (off || (st && st.state === 'off')) return '<span class="set-stat off"><i></i>Off</span>';
  if (!st) return '<span class="set-stat off"><i></i>Checking…</span>';
  if (st.state === 'signin') return '<span class="set-stat warn"><i></i>Needs sign-in</span>';
  if (st.state === 'down') return '<span class="set-stat warn" title="' + esc(st.error || '') + '"><i></i>Not answering</span>';
  return '<span class="set-stat"><i></i>Connected' + (st.ms != null ? ' · ' + st.ms + ' ms' : '') + '</span>';
}
function setPageConnections() {
  const cn = set.cn;
  if (!cn) return '<p class="set-m">Loading…</p>';
  if (cn.error) return '<p class="set-m">Could not load your connections: ' + esc(cn.error) + '</p>';
  if (!cn.servers.some((x) => x.name === set.conn)) set.conn = cn.servers.length ? cn.servers[0].name : null;
  const pick = cn.servers.find((x) => x.name === set.conn);
  if (pick && !set.cnd[pick.name] && set.cnLoading !== pick.name) setTimeout(() => setLoadConn(pick.name, true));
  const tag = (s) => s.off ? '<span class="h">Off</span>' : s.status && s.status.state === 'signin' ? '<span class="h warn">Sign in</span>' : s.status && s.status.state === 'down' ? '<span class="h warn">Not answering</span>' : '';
  const list = cn.servers.map((s) => '<button type="button" class="set-pjr' + (pick && s.name === pick.name ? ' on' : '') + (s.off ? ' off' : '') + '" data-setconn="' + esc(s.name) + '"' + (pick && s.name === pick.name ? ' aria-current="true"' : '') + '>' +
    srvMark(s.name) + '<span class="n">' + esc(s.name) + '</span>' + tag(s) + '</button>').join('') +
    (cn.away ? '<p class="set-m cn-away">Add servers on the computer running arteffect.</p>' : '<button type="button" class="set-pjr add" data-cnadd><span class="set-pm add" aria-hidden="true">' + J.plus + '</span><span class="n">Add server…</span>' + (cn.found ? '<span class="h">' + cn.found + ' found</span>' : '') + '</button>');
  return '<div class="set-pj"><div class="set-pjl" role="list">' + list + '</div><div class="set-pjd">' +
    (pick ? setConn(pick) : '<p class="set-m">No servers yet. Add one, or copy the ones your agents already use. Dashboards read from them.</p>') + '</div></div>' +
    (set.cnAdd ? setConnAdd() : '');
}
function setConn(s) {
  const d = set.cnd[s.name];
  const st = d && d.status ? d.status : s.off ? { state: 'off' } : null;
  const top = '<div class="set-pjtop"><span class="set-pjdw" style="cursor:default">' + srvMark(s.name, 'big') + '</span><span class="set-t"><span class="set-pjn">' + esc(s.name) + '</span><span class="set-path">' + esc(cnWhere(s)) + '</span></span>' +
    (st && st.state === 'signin' && !set.cn.away ? setBtn('data-cnsignin', 'Sign in…', true) : '') + '</div>';
  if (d && d.error) return top + '<p class="set-m">' + esc(d.error) + '</p>';
  const keep = /Mac/.test(navigator.platform || '') ? 'this Mac’s Keychain' : 'arteffect’s settings folder, readable only by you';
  let conn = setRow('Status', st && st.state === 'down' && st.error ? esc(st.error.slice(0, 200)) : '', cnStat(st, s.off) + (st && st.state === 'down' ? setBtn('data-cnretry', 'Try again') : ''));
  if (s.remote && d) {
    conn += d.signedIn
      ? setRow('Account', 'Signed in. The token is kept in ' + keep + '.', setBtn('data-cnsignout', 'Sign out'))
      : st && st.state === 'signin'
      ? setRow('Account', set.cn.away ? 'Sign in on the computer running arteffect: its browser gets the sign-in page.' : 'Sign in once. Sign-ins aren’t copied from your agents.', set.cn.away ? '' : setBtn('data-cnsignin', 'Sign in…'))
      : '';
  }
  if (d && (d.env.length || d.headers.length)) conn += setRow(d.env.length ? 'Environment' : 'Headers', '<span class="tool-n">' + esc(d.env.concat(d.headers).join(', ')) + '</span>. Kept in ' + keep + '.', '');
  if (s.from) conn += setRow('Copied from', esc(s.from) + '. Changes there don’t carry over.', '');
  conn += setRow('On', 'Off stops every dashboard reading from it.', setSwitch('data-cnon', !s.off, 'On'));
  let tools;
  if (!d) tools = setRow('Checking its tools…', '', '');
  else if (!d.tools) tools = setRow('Its tools show here once it connects.', '', '');
  else if (!d.tools.length) tools = setRow('This server has no tools.', '', '');
  else {
    const sorted = d.tools.slice().sort((a, b) => (b.readOnly ? 1 : 0) - (a.readOnly ? 1 : 0) || a.name.localeCompare(b.name));
    tools = sorted.map((t) => setRow('<span class="tool-n">' + esc(t.name) + '</span>' + (t.usedBy ? '<span class="cn-used">' + t.usedBy + (t.usedBy === 1 ? ' dashboard' : ' dashboards') + '</span>' : ''),
      esc((t.description || '').split('. ')[0].slice(0, 140)) + (t.readOnly ? '' : (t.description ? '. ' : '') + 'Not marked read-only, so it stays off unless you turn it on.'),
      setSwitch('data-cntool="' + esc(t.name) + '"', t.allowed, t.name))).join('');
  }
  const used = d && d.dashboards.length
    ? d.dashboards.map((u) => setRow(esc(u.name), '<span class="tool-n">' + esc(u.tools.join(', ')) + '</span>', '<span class="cn-every">' + esc(dashEveryLabel(u.every)) + '</span>' + setBtn('data-cnopen="' + esc(u.id) + '"', 'Open'))).join('')
    : setRow('No dashboards yet', 'Ask an agent for one, like “a live dashboard of my open issues”.', '');
  const removing = set.cnRemove === s.name;
  return top +
    setGroup('Connection', conn) +
    setGroup('Tools dashboards can use', tools) +
    setGroup('Dashboards', used) +
    setGroup('', removing
      ? setRow('<span class="set-bad">Remove ' + esc(s.name) + '?</span>', 'Its dashboards keep their last numbers.', '<span class="set-ts-btns">' + setBtn('data-cnremoveno', 'Cancel') + setBtn('data-cnremoveok', 'Remove', true) + '</span>')
      : set.cn.away ? '' : setRow('<span class="set-bad">Remove server</span>', 'Its dashboards keep their last numbers.', setBtn('data-cnremove', 'Remove…')));
}
function setConnAdd() {
  const a = set.cnAdd;
  const found = a.found || [];
  const n = found.filter((f) => a.picked[f.name] && !f.added).length;
  return '<div class="set-sheetbg" data-cnaddbg><div class="set-sheet cn-sheet" role="dialog" aria-modal="true" aria-label="Add server"><h4>Add server</h4>' +
    (a.found === null ? '<p class="set-m">Looking in your agents’ settings…</p>' : found.length
      ? '<label class="set-fl">Found in your agents</label>' + found.map((f) => '<label class="cn-found"><input type="checkbox" ' + (f.added ? 'disabled checked' : (a.picked[f.name] ? 'checked ' : '') + 'data-cnpick="' + esc(f.name) + '"') + '>' + srvMark(f.name, 'sm') +
        '<span class="grow">' + esc(f.name) + '<span class="set-m">' + (f.added ? 'Already added' : 'From ' + esc(f.from) + ' · ' + esc(cnWhere(f))) + '</span></span></label>').join('') + '<div class="cn-or">or</div>'
      : '') +
    '<label class="set-fl">URL or command</label><div class="set-fin">' + DJ.plug + '<input data-cnline value="' + esc(a.line) + '" placeholder="https://… or npx -y some-mcp-server" spellcheck="false" autocomplete="off" aria-label="URL or command"></div>' +
    (a.error ? '<p class="set-m set-bad">' + esc(a.error) + '</p>' : '') +
    '<div class="set-sheetacts">' + setBtn('data-cnaddno', 'Cancel') + setBtn('data-cnaddok' + (a.busy ? ' disabled' : ''), a.busy ? 'Adding…' : a.line.trim() ? 'Add' : n ? 'Add ' + n + (n === 1 ? ' server' : ' servers') : 'Add', true) + '</div></div></div>';
}
async function setConnAddOpen() {
  set.cnAdd = { found: null, picked: {}, line: '', busy: false, error: '' };
  setPaint('connections');
  let found = [];
  try { found = (await api('/api/connections/found')).found; } catch {}
  if (!set.cnAdd) return;
  set.cnAdd.found = found;
  for (const f of found) if (!f.added) set.cnAdd.picked[f.name] = true;
  setPaint('connections');
}
async function setConnAddSave() {
  const a = set.cnAdd;
  if (!a || a.busy) return;
  const pick = (a.found || []).filter((f) => a.picked[f.name] && !f.added).map((f) => f.name);
  a.busy = true; a.error = '';
  setPaint('connections');
  try {
    const out = await post('/api/connections', a.line.trim() ? { line: a.line.trim(), import: pick } : { import: pick });
    set.cn = out;
    set.cnAdd = null;
    set.conn = out.added[out.added.length - 1] || set.conn;
    toast(out.added.length === 1 ? 'Added ' + out.added[0] : 'Added ' + out.added.length + ' servers');
  } catch (err) { a.busy = false; a.error = err.message; }
  setPaint('connections');
}
async function setConnPost(path, body) {
  const name = set.conn;
  try {
    const out = await post('/api/connections/' + path, Object.assign({ name }, body || {}));
    if (out && out.status) { set.cnd[name] = out; const r = set.cn.servers.find((x) => x.name === name); if (r) { r.status = out.status; r.off = out.off; } }
    return out;
  } catch (err) { toast('Could not save: ' + err.message); }
  finally { setPaint('connections'); }
}
async function setConnSignIn() {
  const name = set.conn;
  try {
    const out = await post('/api/connections/signin', { name });
    if (!out.url) { toast('Signed in to ' + name); return setLoadConn(name); }
    toast('Finish signing in to ' + name + ' in your browser');
    // The browser comes back to arteffect; check until the sign-in lands (two minutes at most).
    for (let i = 0; i < 60 && $('#modalbg'); i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const d = await api('/api/connections?server=' + encodeURIComponent(name)).catch(() => null);
      if (d && d.signedIn) { set.cnd[name] = d; toast('Signed in to ' + name); return setLoadConns(); }
    }
  } catch (err) { toast('Could not sign in: ' + err.message); }
}
/** Clicks on the Connections page; true when it was one of them. */
function setConnClick(b) {
  const d = b.dataset;
  if ('setconn' in d) { set.conn = d.setconn; set.cnRemove = null; setPaint('connections'); return true; }
  if ('cnadd' in d) { setConnAddOpen(); return true; }
  if ('cnaddno' in d) { set.cnAdd = null; setPaint('connections'); return true; }
  if ('cnaddok' in d) { setConnAddSave(); return true; }
  if ('cnretry' in d) { delete set.cnd[set.conn]; setLoadConn(set.conn); return true; }
  if ('cnsignin' in d) { setConnSignIn(); return true; }
  if ('cnsignout' in d) { setConnPost('signout'); return true; }
  if ('cnremove' in d) { set.cnRemove = set.conn; setPaint('connections'); return true; }
  if ('cnremoveno' in d) { set.cnRemove = null; setPaint('connections'); return true; }
  if ('cnremoveok' in d) {
    const name = set.conn;
    post('/api/connections/remove', { name }).then((out) => { set.cn = out; set.cnRemove = null; delete set.cnd[name]; set.conn = null; toast('Removed ' + name); setPaint('connections'); }, (err) => toast('Could not remove: ' + err.message));
    return true;
  }
  if ('cnopen' in d) {
    const id = d.cnopen;
    closeSettings();
    if (EMBED || SETTINGS) toHost({ type: 'open', id }); else select(id);
    return true;
  }
  return false;
}
function setConnChange(t) {
  const d = t.dataset;
  if ('cnpick' in d) { set.cnAdd.picked[d.cnpick] = t.checked; setPaint('connections'); return true; }
  if ('cnon' in d) { setConnPost('update', { off: !t.checked }); return true; }
  if ('cntool' in d) { setConnPost('update', { tool: d.cntool, on: t.checked }); return true; }
  return false;
}
function setConnInput(t) {
  if (!('cnline' in t.dataset) || !set.cnAdd) return false;
  set.cnAdd.line = t.value;
  const ok = t.closest('.set-sheet').querySelector('[data-cnaddok]');
  const n = (set.cnAdd.found || []).filter((f) => set.cnAdd.picked[f.name] && !f.added).length;
  if (ok && !set.cnAdd.busy) ok.textContent = t.value.trim() ? 'Add' : n ? 'Add ' + n + (n === 1 ? ' server' : ' servers') : 'Add';
  return true;
}
/** Add project: pick a folder; the name comes from it and the look is already the random one. */
function setProjectAdd() {
  const a = set.pjAdd;
  const look = { hue: a.hue != null ? a.hue : (a.name ? projectHue(a.name) : 225), icon: a.icon };
  return '<div class="set-sheetbg" data-pjaddbg><div class="set-sheet" role="dialog" aria-modal="true" aria-label="Add project"><h4>Add project</h4>' +
    '<label class="set-fl">Folder</label><div class="set-fin">' + SET_ICON.exhibits + '<input data-pjaddpath value="' + esc(a.path) + '" placeholder="~/Code/my-app" spellcheck="false" autocomplete="off" aria-label="Folder">' + (set.setup && set.setup.canPick ? '<button type="button" class="set-lnk" data-pjaddpick>Choose…</button>' : '') + '</div>' +
    '<label class="set-fl">Name</label><div class="set-fin">' + projectDisc(a.name || '?', look, 'set-pm sm') + '<input data-pjaddname value="' + esc(a.name) + '" placeholder="Name" spellcheck="false" autocomplete="off" aria-label="Name"></div>' +
    '<div class="set-pjkin" data-pjaddpk>' + pjkBody({ name: a.name || '?', hue: look.hue, icon: a.icon }, false) + '</div>' +
    '<div class="set-sheetacts">' + setBtn('data-pjaddno', 'Cancel') + setBtn('data-pjaddok' + (a.busy ? ' disabled' : ''), a.busy ? 'Adding…' : 'Add project', true) + '</div></div></div>';
}
function setPjRefresh(r) {
  if (r) set.pj = r;
  for (const q of (set.pj && set.pj.projects) || []) {
    const s = state.repos.find((x) => x.path === q.path);
    if (s) { s.hue = q.hue; s.icon = q.icon; s.hidden = q.hidden; s.name = q.name; }
  }
  if (typeof paintBar === 'function' && BAR()) paintBar();
  else if (typeof paintScope === 'function') paintScope();
  setPaint('projects');
}
async function setSaveProject(patch) {
  const path = set.proj;
  try { setPjRefresh(await post('/api/projects', Object.assign({ path: path }, patch))); } catch (err) { toast('Could not save: ' + err.message); setPaint('projects'); }
}
async function setProjectProfile(agent, dir) {
  const p = pjAt(set.proj);
  if (!p) return;
  try { set.pf = await post('/api/profiles', { folder: p.display, agent: agent, profile: dir || null }); set.pj = await api('/api/projects'); } catch (err) { toast('Could not save: ' + err.message); }
  setPaint('projects'); setPaint('agents');
}

// ---- The project look picker: Settings › Projects (the disc), the switcher (a project's disc,
// or ⋯ › Icon and color…) and Add project. Colours and shuffle, then the letter or an icon.
// Each pick saves at once; Esc puts back what was there; Done or a click outside keeps it.
const PJ_HUES = ${JSON.stringify(PROJECT_HUES)};
const PJ_ICONS = ${JSON.stringify(PROJECT_ICONS)};
function pjkBody(p, full) {
  const hue = p.hue != null ? p.hue : projectHue(p.name);
  return (full ? '<div class="pjk-hd">' + projectDisc(p.name, { hue: hue, icon: p.icon }, 'pjk-d') + '<span class="pjk-t">' + esc(p.name) + '</span></div>' : '') +
    '<div class="pjk-lab">Color</div><div class="pjk-sws">' +
    PJ_HUES.map((h) => '<button type="button" class="pjk-sw' + (h === hue ? ' on' : '') + '" data-pkhue="' + h + '" style="--ph:' + h + '" aria-label="Color ' + (PJ_HUES.indexOf(h) + 1) + '" aria-pressed="' + (h === hue) + '"></button>').join('') +
    '<button type="button" class="pjk-shuf" data-pkshuffle aria-label="Shuffle color and icon" title="Shuffle color and icon">' + projectIcon('dices') + '</button></div>' +
    '<div class="pjk-lab">Icon</div><div class="pjk-ics">' +
    '<button type="button" class="pjk-ic' + (p.icon ? '' : ' on') + '" data-pkicon="" style="--ph:' + hue + '" title="Letter" aria-pressed="' + !p.icon + '">' + esc((p.name || '?').trim().charAt(0).toUpperCase() || '?') + '</button>' +
    PJ_ICONS.map((n) => '<button type="button" class="pjk-ic' + (p.icon === n ? ' on' : '') + '" data-pkicon="' + n + '" style="--ph:' + hue + '" title="' + esc(n.replace(/-\\d$/, '').replace(/-/g, ' ')) + '" aria-pressed="' + (p.icon === n) + '">' + projectIcon(n) + '</button>').join('') + '</div>' +
    (full ? '<div class="pjk-ft"><button type="button" class="pjk-lnk" data-pkreset>Use random</button><button type="button" class="pjk-done" data-pkdone>Done</button></div>' : '');
}
/** What a click in a picker asks for: { hue }, { icon }, both (shuffle), 'reset' or 'done'; null for anything else. */
function pjkPick(e) {
  const b = e.target.closest('button');
  if (!b) return null;
  const d = b.dataset;
  if (d.pkhue) return { hue: Number(d.pkhue) };
  if ('pkicon' in d) return { icon: d.pkicon || null };
  if ('pkshuffle' in d) return { hue: PJ_HUES[Math.floor(Math.random() * PJ_HUES.length)], icon: Math.random() < 0.25 ? null : PJ_ICONS[Math.floor(Math.random() * PJ_ICONS.length)] };
  if ('pkreset' in d) return 'reset';
  if ('pkdone' in d) return 'done';
  return null;
}
let pjk = null;
function closeProjectPicker() {
  if (!pjk) return;
  const k = pjk;
  pjk = null;
  k.el.remove();
  document.removeEventListener('mousedown', k.out, true);
  if (k.onClose) k.onClose();
}
/**
 * Opens the picker beside the anchor for a project ({ path, name, hue, icon } as saved). onSaved
 * gets the server's Settings › Projects state after each change.
 */
function openProjectPicker(anchor, proj, opts) {
  closeProjectPicker();
  const o = opts || {};
  const start = { hue: proj.hue != null ? proj.hue : null, icon: proj.icon || null };
  const cur = { name: proj.name, hue: start.hue, icon: start.icon };
  const el = document.createElement('div');
  el.className = 'pjk';
  el.tabIndex = -1;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Icon and color for ' + proj.name);
  const paint = () => { const s = el.querySelector('.pjk-ics'); const top = s ? s.scrollTop : 0; el.innerHTML = pjkBody(cur, true); el.querySelector('.pjk-ics').scrollTop = top; };
  let saving = Promise.resolve();
  const save = (patch) => {
    Object.assign(cur, patch);
    paint();
    saving = saving.then(() => post('/api/projects', Object.assign({ path: proj.path }, patch))).then((r) => { if (o.onSaved) o.onSaved(r); }, (err) => toast('Could not save: ' + err.message));
  };
  el.onclick = (e) => {
    const k = pjkPick(e);
    if (!k) return;
    if (k === 'done') return closeProjectPicker();
    if (k === 'reset') return save({ hue: null, icon: null });
    save(k);
  };
  el.onkeydown = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    if (cur.hue !== start.hue || cur.icon !== start.icon) save({ hue: start.hue, icon: start.icon });
    closeProjectPicker();
  };
  paint();
  // In #modal: the switcher's and Settings' frames show nothing else of the page.
  $('#modal').appendChild(el);
  // Beside the anchor (o.side 'right'), else under it; kept inside the window.
  const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  let x = o.side === 'right' ? r.right + 10 : r.left, y = o.side === 'right' ? r.top - 12 : r.bottom + 8;
  x = Math.max(8, Math.min(x, innerWidth - w - 8));
  y = Math.max(8, Math.min(y, innerHeight - h - 8));
  el.style.left = x + 'px'; el.style.top = y + 'px';
  const out = (e) => { if (!el.contains(e.target)) { e.stopPropagation(); closeProjectPicker(); } };
  document.addEventListener('mousedown', out, true);
  pjk = { el, out, onClose: o.onClose };
  el.focus({ preventScroll: true });
}

function setPageExhibits() {
  const cfg = set.cfg, s = set.setup;
  if (!cfg) return '<p class="set-m">Could not load these settings.</p>';
  const roots = ((s && s.roots) || []).filter((r) => r.selected);
  const cob = cfg.commentsOnBranch === null ? 'auto' : cfg.commentsOnBranch ? 'on' : 'off';
  return setGroup('Saving',
    setRow('New exhibits go to', 'When an agent doesn’t say. Outside a repo they always go home.', setSeg('setstore', [['repo', 'The repo'], ['home', 'Home']], cfg.defaultStore, 'New exhibits go to')) +
    (set.edit === 'home' ? setPathForm('home', 'Folder for exhibits outside a repo', cfg.home) :
      setRow('Home folder', '<span class="set-path">' + esc(cfg.home) + '</span> · for work outside a repo', s && s.homeFromEnv ? '<span class="set-m">Set by ARTEFFECT_HOME</span>' : setBtn('data-sethome', 'Change…')))) +
    setGroup('Library', setLibrary(roots)) +
    setGroup('Comments',
      setRow('Keep comments on the branch', 'Also writes them to exhibits/.comments/ so cloud agents see them', '<select class="sel" data-setcob aria-label="Keep comments on the branch">' +
        [['auto', 'Automatic (' + (cfg.commentsOnBranchAuto ? 'on' : 'off') + ' here)'], ['on', 'On'], ['off', 'Off']].map(([v, l]) => '<option value="' + v + '"' + (v === cob ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>'));
}

// Sharing: tailscale serve from inside the viewer, so nobody has to restart it with --tailscale.
function setPageShare() {
  const t = set.ts;
  if (!t || t.unavailable) return setGroup('', setRow('Sharing isn’t available here', 'Start the viewer with arteffect dev to share it on your tailnet.'));
  const wanted = t.state !== 'off';
  const stat = t.state === 'on' ? '<span class="set-stat"><i></i>On</span>' : t.state === 'starting' ? '<span class="set-stat off"><i></i>Connecting…</span>' : t.state === 'error' ? '<span class="set-stat off"><i></i>Not shared</span>' : '';
  const meta = t.remote ? 'Change this on the computer running arteffect' : stat || 'Anyone signed in to your Tailscale account can open it, over HTTPS';
  const lock = t.remote || t.state === 'starting' || (!t.installed && !wanted);
  let out = setGroup('', setRow('Share on your tailnet', meta, setSwitch('data-setts' + (lock ? ' disabled' : ''), wanted, 'Share on your tailnet')));
  if (!t.installed && !wanted) {
    out += setGroup('', setRow('<span class="set-ic set-bad">' + SET_ICON.warn + '</span>Tailscale isn’t installed', 'Install it and sign in, then turn this on.',
      '<a class="set-btn" href="https://tailscale.com/download" target="_blank" rel="noopener">Get Tailscale</a>'));
  } else if (t.state === 'error') {
    out += setGroup('', setRow('<span class="set-ic set-bad">' + SET_ICON.warn + '</span>' + esc(t.error || 'Couldn’t share on the tailnet'), '',
      '<span class="set-ts-btns">' + (t.link ? '<a class="set-btn pri" href="' + esc(t.link) + '" target="_blank" rel="noopener">Open Tailscale</a>' : '') + setBtn('data-settsretry', 'Try again') + '</span>'));
  } else if (t.state === 'on') {
    out += setGroup('Link',
      setRow('<span class="set-ts-url">' + esc(t.url) + '</span>', 'Works on any device signed in to your tailnet',
        '<span class="set-ts-btns">' + setBtn('data-setcopy="' + esc(t.url) + '"', 'Copy link') + '<a class="set-btn" href="' + esc(t.url) + '" target="_blank" rel="noopener">Open</a></span>') +
      setRow('Who can open it', esc((t.allow || []).join(', ')) + ' · add others under "tailscale": {"allow": [...]} in the config file'));
  }
  return out;
}

async function setRefreshShare() {
  const t = await api('/api/tailscale').catch(() => null);
  if (!document.querySelector('#modalbg [data-setsec="share"]')) return false;
  if (JSON.stringify(t) !== JSON.stringify(set.ts)) { set.ts = t; setPaint('share'); }
  return true;
}

function setPageNotify() {
  const n = (appSettings && appSettings.notify) || {};
  if (!(APP && appSettings)) return setGroup('', setRow('Notifications are in the Mac app', 'Open arteffect from the app to get a notification when an agent replies or makes an exhibit.'));
  const sw = (key, label, hint) => setRow(label, hint, setSwitch('data-notify="' + key + '"', n[key] !== false, label));
  return setGroup('', sw('replies', 'When an agent replies to a comment', '') + sw('exhibits', 'When an agent makes a new exhibit', 'Opens it when you come back') + sw('badge', 'Show a count on the dock icon', 'Clears when you focus the window') +
    // The workbench's shells (D49): it alone has them.
    (WORKBENCH ? sw('agents', 'When an agent in a shell needs you or finishes', 'Shows that shell when you come back') : ''));
}

/** The GitHub Dashboard's ❇️ prompts (settings.json github). Empty or Default goes back to the built-in one. */
function setPageGithub() {
  const g = appSettings && appSettings.github;
  // Without the GitHub CLI none of it shows (the + menu has no GitHub Dashboard): say how to get it.
  const gh = set.gh;
  const need = gh && gh.installed === false
    ? setGroup('', setRow('<span class="set-ic set-bad">' + SET_ICON.warn + '</span>Install the GitHub CLI (gh)',
        'With gh installed and signed in (gh auth login), each project on GitHub gets a GitHub Dashboard in the + menu: its pull requests and issues, and new pull requests written with an agent.' + (/Mac/.test(navigator.platform) ? ' With Homebrew: brew install gh' : ''),
        '<span class="set-ts-btns"><a class="set-btn pri" href="https://cli.github.com" target="_blank" rel="noopener">Get gh</a>' + setBtn('data-setghretry', 'Check again') + '</span>'))
    : '';
  if (!g) return need + setGroup('', setRow('Loading…', ''));
  return need + setPageGithubPrompts(g);
}
function setPageGithubPrompts(g) {
  const box = (key, title, meta) => setRow(title, meta, '', ' style="flex-wrap:wrap"') +
    '<div class="set-row" style="display:block"><textarea class="set-pinp" data-ghprompt="' + key + '" aria-label="' + esc(title) + '" spellcheck="true" style="width:100%;box-sizing:border-box;min-height:96px;height:auto;padding:8px 10px;line-height:1.45;resize:vertical;font:inherit">' + esc(g[key]) + '</textarea>' +
    '<div style="display:flex;justify-content:flex-end;margin-top:6px">' + setBtn('data-ghpromptreset="' + key + '"', 'Default') + '</div></div>';
  return setGroup('Writing with an agent',
    setRow('', 'The ❇️ buttons in a New pull request send these to Claude Code, Codex or OpenCode with the changes. Ask for a style, or tell it what to leave out (like an attribution line). Saved when you click away.') +
    box('commitPrompt', 'Commit message and branch name', 'For the changes you picked') +
    box('prPrompt', 'Pull request title and description', 'For the branch’s commits and diff'));
}

/** The app's terminals (settings.json terminal, D37). The shortcuts come from the app
 * (set.termKeys: each action's name, label and default keys), when Settings is open over it. */
function setPageTerminal() {
  const t = appSettings && appSettings.terminal;
  if (!t) return setGroup('', setRow('Terminals are in the desktop app', ''));
  const inp = (key, v, extra, label) => '<input class="set-pinp" data-tset="' + key + '" value="' + esc(String(v)) + '" aria-label="' + label + '" spellcheck="false" autocomplete="off" ' + extra + '>';
  const keys = set.termKeys;
  const sh = set.termShell;
  const keyRows = keys
    ? keys.map((a) => {
        const own = Object.prototype.hasOwnProperty.call(t.keys, a.name);
        const v = own ? t.keys[a.name] : a.keys;
        return setRow(esc(a.label), own ? 'Default: ' + esc(a.keys || 'none') : '',
          inp('', v, 'data-tkey="' + esc(a.name) + '" placeholder="Unbound" style="width:170px"', esc(a.label) + ' keys') +
          (own ? setBtn('data-tkeyreset="' + esc(a.name) + '"', 'Default') : ''));
      }).join('')
    : setRow('Change a shortcut', 'Open Settings from the terminal window to list them here');
  return setGroup('Text',
      setRow('Font', 'Tried first; Hack and symbol fonts fill in', inp('fontFamily', t.fontFamily, 'placeholder="Hack" style="width:170px"', 'Font')) +
      setRow('Size', 'Ctrl+= and Ctrl+- change it for the window', inp('fontSize', t.fontSize, 'type="number" min="8" max="40" step="1" style="width:70px"', 'Size')) +
      setRow('Line spacing', 'Row height, as a multiple of the font’s', inp('lineHeight', t.lineHeight, 'type="number" min="1" max="2" step="0.01" style="width:70px"', 'Line spacing'))) +
    setGroup('Look',
      setRow('Colors', '', setSeg('tsettheme', [['system', SET_ICON.system + 'Match app'], ['light', SET_ICON.light + 'Light'], ['dark', SET_ICON.dark + 'Dark']], t.theme, 'Terminal colors')) +
      setRow('Cursor', '', setSeg('tsetcursor', [['block', 'Block'], ['bar', 'Bar'], ['underline', 'Underline']], t.cursorStyle, 'Cursor')) +
      setRow('Blinking cursor', '', setSwitch('data-tset="cursorBlink"', t.cursorBlink, 'Blinking cursor'))) +
    setGroup('Shell',
      setRow('Program', sh && sh.missing && t.shell ? '<span class="set-bad">Not found: new shells start ' + esc(sh.auto) + '</span>' : 'For new shells, here and on SSH hosts that have it; empty for ' + (sh ? esc(sh.auto) : 'your login shell'),
        inp('shell', t.shell, 'placeholder="' + esc(sh ? sh.auto : '/bin/zsh') + '" style="width:220px"', 'Shell program')) +
      setRow('Arguments', 'Separated by spaces; -l starts a login shell', inp('shellArgs', t.shellArgs, 'placeholder="None" style="width:220px"', 'Shell arguments'))) +
    (/Linux/.test(navigator.platform) ? setGroup('Selection', setRow('Copy on select', 'Selected text pastes with a middle click', setSwitch('data-tset="copyOnSelect"', t.copyOnSelect, 'Copy on select'))) : '') +
    setGroup('Keyboard shortcuts', (keys ? setRow('', 'Keys like ctrl+shift+t, several separated by commas; empty to turn one off') : '') + keyRows);
}

/** Save terminal settings and pass them to the app's terminals. */
async function saveTerm(patch) {
  try {
    appSettings = await post('/api/settings', { terminal: patch });
    toHost({ type: 'termSettings', terminal: appSettings.terminal });
  } catch (err) { toast('Could not save: ' + err.message); }
  setPaint('terminal');
}

function setPageHealth() {
  const issues = health.issues || [];
  const recheck = '<div class="set-acts">' + setBtn('data-setrecheck' + (health.checking ? ' disabled' : ''), I.reload + '<span>' + (health.checking ? 'Checking…' : 'Check again') + '</span>') + '</div>';
  // Until a result is in, say so: an empty list isn't "All good".
  if (!health.checked) return setGroup('Checking…', SET_CHECKS.map(([t, m]) => setRow('<span class="set-ic"></span>' + t, m)).join('')) + recheck;
  const bad = issues.map((i) => setRow('<span class="set-ic set-bad">' + SET_ICON.warn + '</span>' + esc(i.title), esc(i.detail || ''),
    i.fixable ? setBtn('data-setfix="' + esc(i.id) + '"' + (set.busy === i.id ? ' disabled' : ''), set.busy === i.id ? 'Fixing…' : 'Fix', true) : setBtn('data-setcopy="' + esc(i.command) + '"', 'Copy fix'))).join('');
  const ok = issues.length ? '' : SET_CHECKS.map(([t, m]) => setRow('<span class="set-ic set-ok">' + SET_ICON.ok + '</span>' + t, m)).join('');
  return setGroup(issues.length ? issues.length + ' problem' + (issues.length === 1 ? '' : 's') : 'All good', bad + ok) + recheck;
}

function setPageLabs() {
  const list = (set.cfg && set.cfg.experiments) || [];
  const on = list.filter((e) => e.on).length;
  return '<div class="set-banner">' + SET_ICON.labs + '<span>Off by default, and only for this computer. Agents can see which are on with <span class="set-path">arteffect experiments</span>.</span></div>' +
    (list.length ? setGroup('', list.map((e) => '<div class="set-flag"><span class="set-t"><span class="set-fn">' + esc(e.name) + '<span class="set-badge ' + SET_STAGE[e.stage][1] + '">' + SET_STAGE[e.stage][0] + '</span></span><span class="set-m">' + esc(e.description) + '</span></span>' + setSwitch('data-setexp="' + esc(e.id) + '"', e.on, e.name, true) + '</div>').join('')) : setGroup('', setRow('Nothing to try right now', 'New experiments show up here.'))) +
    (on ? '<div class="set-acts">' + setBtn('data-setexpoff', 'Turn all off') + '</div>' : '');
}

const plural = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');
// The code folders the library looks in. Add with the system's folder picker (or by typing
// a path where there is none, like a page opened over the tailnet); remove in place.
function setLibrary(roots) {
  const s = set.setup;
  const busy = set.busy === 'roots';
  const offer = ((s && s.roots) || []).filter((r) => !r.selected && r.repos > 0);
  const count = (r) => plural(r.repos, 'repo') + (r.withExhibits ? ' · ' + r.withExhibits + ' with exhibits' : '');
  return (roots.length ? roots.map((r) => setRow('<span class="set-path">' + esc(r.path) + '</span>', count(r), setBtn('data-setrmroot="' + esc(r.path) + '"' + (busy ? ' disabled' : ''), 'Remove'))).join('')
    : setRow('No code folders yet', 'Add the folder that holds your repos to see their exhibits')) +
    offer.map((r) => setRow('<span class="set-path set-dim">' + esc(r.path) + '</span>', 'Not in your library · ' + count(r), setBtn('data-setaddroot="' + esc(r.path) + '"' + (busy ? ' disabled' : ''), 'Add'))).join('') +
    (set.edit === 'root' ? setPathForm('root', 'Folder that holds your repos', '')
      : setRow(setBtn('data-setpickroot' + (busy ? ' disabled' : ''), 'Add folder…'), '', setBtn('data-setrescan', I.reload + '<span>Rescan</span>')));
}
// A path typed by hand, where the system's folder picker isn't available.
function setPathForm(which, label, value) {
  return '<div class="set-row"><form class="set-pform" data-setform="' + which + '"><input class="set-pinp" name="path" value="' + esc(value) + '" placeholder="~/Code" spellcheck="false" autocomplete="off" aria-label="' + esc(label) + '">' +
    '<button type="submit" class="set-btn pri">' + (which === 'home' ? 'Save' : 'Add') + '</button>' + setBtn('data-setcancel', 'Cancel') + '</form></div>';
}
const setRoots = () => ((set.setup && set.setup.roots) || []).filter((r) => r.selected).map((r) => r.path);
async function setSaveRoots(roots, done) {
  set.busy = 'roots'; set.edit = null; setPaint('exhibits');
  try {
    const r = await post('/api/setup/roots', { roots: roots });
    set.setup = r.setup;
    state.exhibits = r.library.exhibits; state.repos = r.library.repos || [];
    renderList();
    toast(done);
    set.pj = await api('/api/projects').catch(() => set.pj);
  } catch (err) { toast('Could not save: ' + err.message); }
  set.busy = null; setPaint('exhibits'); setPaint('projects');
}
async function setAddRoot(path) {
  if (setRoots().includes(path)) return toast(path + ' is already in your library');
  let scanned;
  try { scanned = await post('/api/setup/root', { path: path }); } catch (err) { return toast(path + ': ' + err.message); }
  await setSaveRoots(setRoots().concat(scanned.path), 'Added ' + scanned.path + (scanned.repos ? ' · ' + plural(scanned.repos, 'repo') : ''));
}
async function setSaveHome(path) {
  try {
    const r = await post('/api/setup/home', { path: path });
    set.edit = null; set.cfg = Object.assign({}, set.cfg, r);
    if (r.restart) toast('Restart arteffect to use ' + r.newHome + ' for exhibits outside a repo');
    setPaint('exhibits');
  } catch (err) { toast('Could not save: ' + err.message); }
}
/** Opens the system's folder picker; with none, shows a path field in its place. */
async function setPick(which) {
  const pg = 'exhibits';
  if (!(set.setup && set.setup.canPick)) { set.edit = which; setPaint(pg); const i = document.querySelector('#modalbg [data-setform] input'); if (i) i.focus(); return; }
  let r;
  try { r = await post('/api/setup/pick', which === 'home' ? { prompt: 'Choose where to keep exhibits that aren’t in a repo', start: set.cfg.home } : { prompt: 'Choose a folder that holds your code', start: '~' }); }
  catch (err) { set.edit = which; setPaint(pg); return toast('Could not open the folder picker: ' + err.message); }
  if (!r.path) return;
  if (which === 'home') await setSaveHome(r.path); else await setAddRoot(r.path);
}

const SET_BODY = { general: setPageGeneral, terminal: setPageTerminal, projects: setPageProjects, agents: setPageAgents, connections: setPageConnections, exhibits: setPageExhibits, share: setPageShare, notify: setPageNotify, github: setPageGithub, health: setPageHealth, labs: setPageLabs };

async function openSettings(page) {
  // In the workbench, Settings opens over the whole window (the host makes a SETTINGS frame).
  if ((EMBED || LIST) && window.parent !== window) return toHost({ type: 'settings', page: page || null });
  // connections/<server> opens that server's page.
  if (page && page.startsWith('connections/')) { set.conn = page.slice(12); page = 'connections'; }
  if (page && !SET_PAGES.some(([k]) => k === page)) page = null;
  if (page) set.page = page;
  const [as, ag, cfg, setup, ts, pf, pj, gh] = await Promise.all([
    APP && !appSettings ? api('/api/settings').catch(() => null) : Promise.resolve(appSettings),
    api('/api/agent-settings').catch(() => null), api('/api/app-config').catch(() => null), api('/api/setup').catch(() => null), api('/api/tailscale').catch(() => null),
    api('/api/profiles').catch(() => null), api('/api/projects').catch(() => null), api('/api/github/status').catch(() => null),
  ]);
  set.gh = gh;
  set.cn = null; set.cnd = {}; set.cnAdd = null; set.cnRemove = null; set.cnLoading = null;
  setLoadConns();
  appSettings = as; set.ag = ag; set.cfg = cfg; set.setup = setup; set.ts = ts; set.pf = pf; set.pj = pj; set.proj = null; set.pjAdd = null; set.pjRemove = null; set.pjDev = null; set.pfAdd = false; set.q = ''; set.edit = null;
  $('#modal').innerHTML = '<div class="modal-bg" id="modalbg"><div class="set-dlg" role="dialog" aria-modal="true" aria-labelledby="set-h">' +
    '<nav class="set-nav"><h2 id="set-h">Settings</h2><label class="set-find">' + SET_ICON.search + '<input type="search" data-setq placeholder="Search settings" aria-label="Search settings" autocomplete="off" spellcheck="false"></label>' +
    '<div class="set-items" role="tablist" aria-orientation="vertical"></div><span class="set-ver">' + (cfg ? 'arteffect ' + esc(cfg.version) : '') + '</span></nav>' +
    '<div class="set-main"><div class="set-pages"></div><p class="set-none" hidden>No settings match.</p></div>' +
    '<button class="ib set-x" data-closemodal aria-label="Close" data-tip="Close">' + I.close + '</button></div></div>';
  const bg = $('#modalbg');
  SET_PAGES.forEach(([k]) => setPaint(k));
  setNav();
  setShow();
  // A result from startup or the 10-minute timer can be stale: check again on every open.
  checkHealth().catch(() => {});
  bg.onclick = (e) => { if (e.target === bg || e.target.closest('[data-closemodal]')) closeSettings(); };
  bg.querySelector('[data-setq]').oninput = (e) => { set.q = e.target.value.trim().toLowerCase(); setShow(); };
  bg.querySelector('.set-items').onclick = (e) => {
    const b = e.target.closest('[data-setpage]');
    if (!b) return;
    set.page = b.dataset.setpage;
    const q = bg.querySelector('[data-setq]');
    if (set.q) { q.value = ''; set.q = ''; }
    setNav(); setShow();
  };
  bg.querySelector('.set-items').onkeydown = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = SET_PAGES.findIndex(([k]) => k === set.page);
    set.page = SET_PAGES[(i + (e.key === 'ArrowDown' ? 1 : SET_PAGES.length - 1)) % SET_PAGES.length][0];
    setNav(); setShow();
    bg.querySelector('[data-setpage="' + set.page + '"]').focus();
  };
  bg.querySelector('.set-pages').addEventListener('click', setClick);
  bg.querySelector('.set-pages').addEventListener('change', setChange);
  bg.querySelector('.set-pages').addEventListener('submit', (e) => {
    const f = e.target.closest('[data-setform]');
    if (!f) return;
    e.preventDefault();
    const path = f.path.value.trim();
    if (!path) return;
    if (f.dataset.setform === 'home') setSaveHome(path); else setAddRoot(path);
  });
  bg.querySelector('.set-pages').addEventListener('input', setInput);
  bg.querySelector('.set-pages').addEventListener('keydown', (e) => {
    if (set.pjAdd && e.target.closest('[data-pjaddbg]')) {
      if (e.key === 'Escape') { e.stopPropagation(); set.pjAdd = null; setPaint('projects'); return; }
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); const ok = document.querySelector('#modalbg [data-pjaddok]'); if (ok) ok.click(); return; }
    }
    if (e.key === 'Escape' && e.target.closest('[data-setform]')) { e.stopPropagation(); set.edit = null; setPaint('exhibits'); }
  });
  bg.querySelector('[data-setpage="' + set.page + '"]').focus();
  // Tailscale can finish connecting, or the person can fix it elsewhere, while this is open.
  const poll = setInterval(async () => { if (set.page === 'share' && !(await setRefreshShare())) clearInterval(poll); else if (!$('#modalbg')) clearInterval(poll); }, 3000);
}

function setNav() {
  const box = document.querySelector('#modalbg .set-items');
  if (!box) return;
  const item = ([k, name]) => '<button type="button" role="tab" class="set-ni" data-setpage="' + k + '" aria-selected="' + (k === set.page && !set.q) + '" tabindex="' + (k === set.page ? 0 : -1) + '">' + SET_ICON[k] + '<span>' + name + '</span>' +
    (k === 'health' && health.issues.length ? '<span class="set-dot" aria-label="Needs attention"></span>' : '') + '</button>';
  box.innerHTML = SET_PAGES.slice(0, -1).map(item).join('') + '<span class="set-sep"></span>' + item(SET_PAGES[SET_PAGES.length - 1]);
}

// Draws one page into its section (kept between page switches, so selects keep their state).
function setPaint(k) {
  const host = document.querySelector('#modalbg .set-pages');
  if (!host) return;
  const [, name, sub] = SET_PAGES.find(([x]) => x === k);
  let sec = host.querySelector('[data-setsec="' + k + '"]');
  if (!sec) { sec = document.createElement('section'); sec.dataset.setsec = k; sec.setAttribute('role', 'tabpanel'); host.appendChild(sec); }
  const pjd = sec.querySelector('.set-pjd'), keep = pjd && pjd.dataset.p === set.proj ? pjd.scrollTop : 0;
  sec.innerHTML = '<h3>' + name + '</h3><p class="set-sub">' + sub + '</p>' + SET_BODY[k]();
  const pjd2 = sec.querySelector('.set-pjd'); if (pjd2) { pjd2.dataset.p = set.proj || ''; pjd2.scrollTop = keep; }
  if (k === 'agents' && set.ag && set.ag.defaults) for (const key of Object.keys(set.ag.defaults)) wireAgentDefaults(sec, key, set.ag);
  if (set.q) setShow();
}

// One page, or with a search, every row that matches on any page.
function setShow() {
  const bg = $('#modalbg');
  if (!bg) return;
  const q = set.q;
  let any = false;
  bg.querySelectorAll('[data-setsec]').forEach((sec) => {
    if (!q) {
      sec.hidden = sec.dataset.setsec !== set.page;
      sec.querySelectorAll('[data-setmiss]').forEach((r) => { r.hidden = false; delete r.dataset.setmiss; });
      return;
    }
    const title = sec.querySelector('h3').textContent.toLowerCase();
    let hits = 0;
    sec.querySelectorAll('.set-row, .set-flag, .set-agrid').forEach((r) => {
      const hit = title.includes(q) || r.textContent.toLowerCase().includes(q);
      r.hidden = !hit;
      if (hit) { hits++; delete r.dataset.setmiss; } else r.dataset.setmiss = '1';
    });
    sec.querySelectorAll('.set-g').forEach((g) => { g.hidden = !g.querySelector('.set-row:not([hidden]), .set-flag:not([hidden]), .set-agrid:not([hidden])'); });
    sec.hidden = !hits;
    if (hits) any = true;
  });
  if (!q) bg.querySelectorAll('.set-g[hidden]').forEach((g) => (g.hidden = false));
  bg.querySelector('.set-main').classList.toggle('searching', !!q);
  // Projects fills the pane: its list down the left, as a column of its own.
  bg.querySelector('.set-main').classList.toggle('pj-on', !q && (set.page === 'projects' || set.page === 'connections'));
  bg.querySelector('.set-none').hidden = !q || any;
  bg.querySelectorAll('.set-ni').forEach((b) => {
    const k = b.dataset.setpage;
    b.setAttribute('aria-selected', String(!q && k === set.page));
    b.classList.toggle('dim', !!q && bg.querySelector('[data-setsec="' + k + '"]').hidden);
  });
  bg.querySelector('.set-main').scrollTop = 0;
}

async function setClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (setConnClick(b)) return;
  // Settings › Projects
  if ('setproj' in d) { set.proj = d.setproj || null; set.pjRemove = null; set.pjDev = null; setPaint('projects'); return; }
  if ('pjlook' in d) {
    const p = pjAt(set.proj);
    if (p) openProjectPicker(b, p, { onSaved: (r) => setPjRefresh(r) });
    return;
  }
  if ('pjreveal' in d) { post('/api/projects/reveal', { path: set.proj }).catch((err) => toast('Could not open it: ' + err.message)); return; }
  if ('pjdevadd' in d) { set.pjDev = set.proj; setPaint('projects'); const i = document.querySelector('#modalbg [data-pjdev="url"]'); if (i) i.focus(); return; }
  if ('pjremove' in d) { set.pjRemove = set.proj; setPaint('projects'); return; }
  if ('pjremoveno' in d) { set.pjRemove = null; setPaint('projects'); return; }
  if ('pjremoveok' in d) {
    const path = set.proj;
    try { set.pjRemove = null; set.proj = null; setPjRefresh(await post('/api/projects/remove', { path: path })); toast('Removed. Its exhibits are still in the repo.'); } catch (err) { toast('Could not remove: ' + err.message); }
    return;
  }
  if ('pjadd' in d) { set.pjAdd = { path: '', name: '', hue: null, icon: null }; setPaint('projects'); const i = document.querySelector('#modalbg [data-pjaddpath]'); if (i) i.focus(); return; }
  if ('pjaddno' in d) { set.pjAdd = null; setPaint('projects'); return; }
  if ('pjaddpick' in d) {
    try {
      const r = await post('/api/setup/pick', { prompt: 'Choose the project’s folder', start: '~' });
      if (r.path) { set.pjAdd.path = r.path; set.pjAdd.name = r.path.split('/').filter(Boolean).pop() || ''; setPaint('projects'); }
    } catch (err) { toast('Could not open the folder picker: ' + err.message); }
    return;
  }
  if ('pjaddok' in d) {
    const a = set.pjAdd;
    if (!a.path.trim()) { toast('Choose the project’s folder'); return; }
    const folderName = a.path.split('/').filter(Boolean).pop() || '';
    const body = { path: a.path.trim() };
    if (a.name.trim() && a.name.trim() !== folderName) body.name = a.name.trim();
    // The look the sheet showed is the name's random one unless it was changed: only a change is kept.
    if (a.hue != null && a.hue !== projectHue(a.name || folderName)) body.hue = a.hue;
    if (a.icon) body.icon = a.icon;
    a.busy = true; setPaint('projects');
    try {
      const r = await post('/api/projects/add', body);
      set.pjAdd = null; set.proj = r.path;
      state.repos = (await api('/api/exhibits').catch(() => ({ repos: state.repos }))).repos || state.repos;
      setPjRefresh(r);
    } catch (err) { a.busy = false; setPaint('projects'); toast('Could not add it: ' + err.message); }
    return;
  }
  if (b.closest('[data-pjaddpk]')) {
    const k = pjkPick(e);
    if (k && typeof k === 'object') { Object.assign(set.pjAdd, k); setPaint('projects'); }
    return;
  }
  if ('pfadd' in d || 'pfaddok' in d || 'pfaddno' in d) {
    let folder = null;
    if ('pfaddok' in d) {
      folder = (document.querySelector('#modalbg [data-pfnew]') || {}).value;
      folder = folder && folder.trim();
      if (!folder || !/^[~/]/.test(folder)) return toast('Type a folder path, like ~/Clients/acme');
    } else if ('pfadd' in d) {
      // The Mac's folder chooser; elsewhere (or if it fails), type the path.
      try { const r = await post('/api/setup/pick', { prompt: 'Choose a folder to tie to an agent profile', start: '~' }); if (!r.path) return; folder = r.path; } catch { set.pfAdd = true; setPaint('agents'); const i = document.querySelector('#modalbg [data-pfnew]'); if (i) i.focus(); return; }
    }
    set.pfAdd = false;
    if (folder && !set.pf.rules.some((r) => r.folder === folder)) set.pf.rules.push({ folder, agents: {} });
    setPaint('agents');
    return;
  }
  if (d.pfremove) {
    try { set.pf = await post('/api/profiles', { remove: d.pfremove }); } catch (err) { toast('Could not save: ' + err.message); }
    setPaint('agents');
    return;
  }
  if (d.pfmode) {
    try { set.pf = await post('/api/profiles', { mode: d.pfmode }); } catch (err) { toast('Could not save: ' + err.message); }
    setPaint('agents');
    return;
  }
  if (d.cmtaker || d.cmagent) {
    try { set.ag = await post('/api/agent-settings', { comments: d.cmtaker ? { taker: d.cmtaker } : { agent: d.cmagent } }); } catch (err) { toast('Could not save: ' + err.message); }
    setPaint('agents');
    return;
  }
  if (d.tsettheme || d.tsetcursor) {
    await saveTerm(d.tsettheme ? { theme: d.tsettheme } : { cursorStyle: d.tsetcursor });
    return;
  }
  if (d.ghpromptreset) {
    try { appSettings = await post('/api/settings', { github: { [d.ghpromptreset]: null } }); } catch (err) { toast('Could not save: ' + err.message); }
    return setPaint('github');
  }
  if (d.tkeyreset) {
    await saveTerm({ keys: { [d.tkeyreset]: null } });
    return;
  }
  if (d.settheme) {
    prefs.theme = d.settheme === 'system' ? undefined : d.settheme;
    savePrefs(); applyTheme(); setPaint('general');
  } else if (d.settabs) {
    prefs.tabs = d.settabs;
    savePrefs(); relayout(); setPaint('general');
  } else if (d.setupd) {
    if (d.setupd === 'restart') await restartToUpdate(); else await checkAppUpdate();
  } else if (d.setcopy) {
    try { await navigator.clipboard.writeText(d.setcopy); toast('Copied'); } catch { toast('Could not copy'); }
  } else if ('sethome' in d) {
    await setPick('home');
  } else if ('setpickroot' in d) {
    await setPick('root');
  } else if (d.setaddroot) {
    await setAddRoot(d.setaddroot);
  } else if (d.setrmroot) {
    await setSaveRoots(setRoots().filter((x) => x !== d.setrmroot), 'Removed ' + d.setrmroot + ' from your library');
  } else if ('setcancel' in d) {
    set.edit = null; setPaint('exhibits');
  } else if (d.setstore) {
    try { set.cfg = await post('/api/app-config', { defaultStore: d.setstore }); } catch (err) { toast('Could not save: ' + err.message); }
    setPaint('exhibits');
  } else if ('setrescan' in d) {
    b.disabled = true;
    b.lastChild.textContent = 'Looking…';
    try {
      const out = await post('/api/repos/rescan', {});
      state.exhibits = out.exhibits; state.repos = out.repos || [];
      renderList();
      const said = [out.added ? 'Found ' + plural(out.added, 'more repo') + ' with exhibits' : '', out.removed ? 'Dropped ' + plural(out.removed, 'repo') + ' that ' + (out.removed === 1 ? 'is' : 'are') + ' gone' : ''].filter(Boolean);
      toast(said.length ? said.join('. ') : 'No new repos with exhibits');
      set.setup = await api('/api/setup').catch(() => set.setup);
    } catch (err) { toast('Could not rescan: ' + err.message); }
    setPaint('exhibits');
  } else if (d.setfix) {
    set.busy = d.setfix; setPaint('health'); setPaint('agents');
    try {
      const r = await post('/api/health/fix', { id: d.setfix });
      health.issues = r.issues || []; health.checked = true;
      if (!(r.ok && r.fixed)) toast(r.error || 'Still not right after the fix. Try the command in a terminal.');
    } catch (err) { toast('Could not run the fix: ' + err.message); }
    if (d.setfix.endsWith(':status')) set.setup = await api('/api/setup').catch(() => set.setup);
    set.busy = null; paintHealth(); setPaint('health'); setPaint('agents'); setNav();
  } else if ('setrecheck' in d) {
    await checkHealth();
  } else if ('setghretry' in d) {
    set.gh = await api('/api/github/status').catch(() => set.gh);
    if (set.gh && set.gh.installed) toast('Found gh. Sign in with gh auth login if you haven’t');
    setPaint('github');
  } else if ('settsretry' in d) {
    await setShare(true);
  } else if ('setexpoff' in d) {
    for (const x of set.cfg.experiments.filter((x) => x.on)) {
      try { set.cfg = await post('/api/experiments', { id: x.id, on: false }); } catch (err) { toast('Could not save: ' + err.message); }
    }
    setPaint('labs'); setNav();
  }
}

async function setShare(on) {
  set.ts = Object.assign({}, set.ts, { state: on ? 'starting' : 'off' });
  setPaint('share');
  try { set.ts = await post('/api/tailscale', { on }); } catch (err) { toast('Could not save: ' + err.message); await setRefreshShare(); return; }
  setPaint('share');
  if (set.ts.state === 'on') toast('Shared on your tailnet');
}

// Add project: typing the folder names the project after it (until a name is typed); the disc follows.
function setInput(e) {
  if (setConnInput(e.target)) return;
  const t = e.target, a = set.pjAdd;
  if (!a || !('pjaddpath' in t.dataset || 'pjaddname' in t.dataset)) return;
  const base = (v) => v.split('/').filter(Boolean).pop() || '';
  if ('pjaddpath' in t.dataset) {
    const auto = !a.name || a.name === base(a.path);
    a.path = t.value;
    if (auto) { a.name = base(a.path); const n = document.querySelector('#modalbg [data-pjaddname]'); if (n) n.value = a.name; }
  } else a.name = t.value;
  const sheet = t.closest('.set-sheet');
  const look = { hue: a.hue != null ? a.hue : (a.name ? projectHue(a.name) : 225), icon: a.icon };
  const d = sheet.querySelector('.set-fin .set-pm');
  if (d) d.outerHTML = projectDisc(a.name || '?', look, 'set-pm sm');
  sheet.querySelector('[data-pjaddpk]').innerHTML = pjkBody({ name: a.name || '?', hue: look.hue, icon: a.icon }, false);
}
async function setChange(e) {
  const t = e.target;
  const d = t.dataset;
  if ('pjaddpath' in d || 'pjaddname' in d) return;
  if (setConnChange(t)) return;
  if (d.pjprof) return setProjectProfile(d.pjprof, t.value);
  if ('pjcob' in d) return setSaveProject({ commentsOnBranch: t.value === 'same' ? null : t.value === 'on' });
  if ('pjshow' in d) return setSaveProject({ hidden: !t.checked });
  if (d.pjdev) {
    const sec = t.closest('section');
    set.pjDev = null;
    const url = sec.querySelector('[data-pjdev="url"]').value.trim();
    const start = sec.querySelector('[data-pjdev="start"]').value.trim();
    return setSaveProject({ dev: url ? { url: url, start: start } : null });
  }
  if (d.pfpick) {
    try { set.pf = await post('/api/profiles', { folder: d.pffolder, agent: d.pfpick, profile: t.value || null }); } catch (err) { toast('Could not save: ' + err.message); }
    setPaint('agents');
  } else if (d.tkey) {
    const a = (set.termKeys || []).find((x) => x.name === d.tkey);
    const v = t.value.trim().toLowerCase();
    await saveTerm({ keys: { [d.tkey]: a && v === a.keys ? null : v } });
  } else if (d.tset) {
    const k = d.tset;
    const v = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
    await saveTerm({ [k]: v });
  } else if (d.ghprompt) {
    try { appSettings = await post('/api/settings', { github: { [d.ghprompt]: t.value } }); toast('Saved'); } catch (err) { toast('Could not save: ' + err.message); }
    setPaint('github');
  } else if (d.notify) {
    const next = { notify: Object.assign({}, appSettings.notify, { [d.notify]: t.checked }) };
    try { appSettings = await post('/api/settings', next); } catch (err) { t.checked = !t.checked; toast('Could not save: ' + err.message); }
  } else if ('terminal' in d) {
    if (t.value === 'custom') return;
    // The default choice clears the setting: In the app in the workbench (D39), else the
    // first terminal. In the workbench, any other terminal is saved by name.
    const def = WORKBENCH ? 'app' : set.ag.terminals[0] && set.ag.terminals[0].id;
    try { set.ag = await post('/api/agent-settings', { terminal: t.value === def ? null : t.value }); } catch (err) { toast('Could not save: ' + err.message); }
    // The row says what the pick does.
    const why = t.closest('.set-row') && t.closest('.set-row').querySelector('.set-m');
    if (why) why.innerHTML = setTermWhy(set.ag);
  } else if ('setcob' in d) {
    try { set.cfg = await post('/api/app-config', { commentsOnBranch: t.value === 'auto' ? null : t.value === 'on' }); } catch (err) { toast('Could not save: ' + err.message); }
  } else if (d.setconn) {
    const a = set.setup.agents.find((x) => x.id === d.setconn);
    const want = t.checked, label = a.name + (a.profile ? ' (' + a.profile + ')' : '');
    set.busy = 'conn:' + a.id; setPaint('agents');
    try {
      const r = await post('/api/setup/agent', { id: a.id, connect: want });
      set.setup = r.state;
      let problem = '';
      if (want) {
        const c = ((await post('/api/setup/doctor', {}).catch(() => ({ checks: [] }))).checks || []).find((x) => x.id === a.id);
        if (c && !c.ok) problem = c.problem;
      }
      toast(problem ? label + ': ' + problem : want ? 'Connected ' + label + (a.kind === 'codex' ? '. Run /hooks in Codex once to trust the hooks' : '. Restart its open sessions to load arteffect') : 'Disconnected ' + label);
      checkHealth().catch(() => {});
    } catch (err) { toast('Could not ' + (want ? 'connect ' : 'disconnect ') + label + ': ' + err.message); }
    set.busy = null; setPaint('agents');
  } else if ('setts' in d) {
    await setShare(t.checked);
  } else if (d.setexp) {
    try { set.cfg = await post('/api/experiments', { id: d.setexp, on: t.checked }); } catch (err) { t.checked = !t.checked; toast('Could not save: ' + err.message); }
    setNav();
  }
}

// Agent defaults: the model and effort arteffect starts an agent with. Models come from the
// agent itself (its signed-in providers), so they load after the dialog opens.
const AD_NAMES = { opencode: 'OpenCode', 'claude-code': 'Claude Code', codex: 'Codex' };
const adName = (key) => AD_NAMES[key] || key;
function wireAgentDefaults(bg, key, ag) {
  const mBox = bg.querySelector('[data-admodel="' + key + '"]');
  const eBox = bg.querySelector('[data-adeffort="' + key + '"]');
  if (!mBox || !eBox) return;
  let cur = Object.assign({}, ag.defaults[key]);
  let models = null; // null: loading; []: the agent didn't list any
  let version = null; // the agent's major version, when it changes how effort works
  const meta = bg.querySelector('[data-admeta="' + key + '"]');
  const opt = (v, label, sel) => '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(label) + '</option>';
  const save = async (patch) => {
    try {
      const r = await post('/api/agent-settings', { defaults: Object.assign({ agent: key }, patch) });
      cur = Object.assign({}, r.defaults[key]);
      return true;
    } catch (e) { toast('Could not save: ' + e.message); return false; }
  };
  // Efforts the chosen model offers; with the agent's own default model, any model's.
  const efforts = () => {
    if (!models) return [];
    const m = cur.model && models.find((x) => x.id === cur.model);
    if (m) return m.efforts;
    const all = [];
    for (const x of models) for (const e of x.efforts) if (!all.includes(e)) all.push(e);
    return all;
  };
  const textInput = (box, field, ph) => {
    box.innerHTML = '<input class="ad-inp" type="text" spellcheck="false" autocomplete="off" placeholder="' + ph + '" aria-label="' + (field === 'model' ? 'Model' : 'Effort') + '" value="' + esc(cur[field] || '') + '">';
    const inp = box.firstChild;
    inp.onchange = async () => { const v = inp.value.trim(); if (!(await save({ [field]: v || null }))) inp.value = cur[field] || ''; };
  };
  const paint = () => {
    // OpenCode 2 takes the effort on the model (provider/model#effort); OpenCode 1 only on background wakes.
    const onModel = key === 'opencode' && version >= 2;
    const mmeta = bg.querySelector('[data-admodelmeta="' + key + '"]');
    // OpenCode 2's window (Reconnect, visible wakes) takes no model: it opens on OpenCode's own default.
    if (mmeta) mmeta.textContent = onModel ? 'Used when a comment wakes it in the background' : 'Used when a comment wakes it or you reconnect';
    if (meta) meta.textContent = key !== 'opencode' || version === null ? 'How hard it thinks' : onModel ? 'Goes with the model, for background wakes.' : 'For background wakes. A reopened window keeps ' + adName(key) + '’s last pick.';
    if (models && !models.length) {
      textInput(mBox, 'model', 'provider/model');
      textInput(eBox, 'effort', 'Default');
      return;
    }
    const byProvider = {};
    for (const m of models || []) (byProvider[m.provider] = byProvider[m.provider] || []).push(m);
    const known = models && cur.model && models.some((m) => m.id === cur.model);
    mBox.innerHTML = '<select class="sel ad-sel" aria-label="' + esc(adName(key)) + ' model">' +
      opt('', 'Default', !cur.model) +
      (cur.model && !known ? opt(cur.model, cur.model, true) : '') +
      (models ? Object.keys(byProvider).map((p) => '<optgroup label="' + esc(p) + '">' + byProvider[p].map((m) => opt(m.id, m.name, m.id === cur.model)).join('') + '</optgroup>').join('') + opt('__other', 'Other…', false) : '<option disabled>Loading models…</option>') +
      '</select>';
    const ef = efforts();
    if (models && onModel && !cur.model) {
      eBox.innerHTML = '<select class="sel ad-sel" disabled aria-label="' + esc(adName(key)) + ' effort"><option>Pick a model first</option></select>';
    } else if (models && !ef.length) {
      // The agent doesn't say which efforts a model has: type one, as the agent names it.
      textInput(eBox, 'effort', 'e.g. high');
    } else eBox.innerHTML = '<select class="sel ad-sel" aria-label="' + esc(adName(key)) + ' effort">' +
      opt('', 'Model default', !cur.effort) +
      (cur.effort && !ef.includes(cur.effort) ? opt(cur.effort, cur.effort, true) : '') +
      ef.map((e) => opt(e, e === 'xhigh' ? 'Extra high' : e.charAt(0).toUpperCase() + e.slice(1), e === cur.effort)).join('') +
      '</select>';
    const ms = mBox.firstChild, es = eBox.querySelector('select:not([disabled])');
    ms.onchange = async () => {
      // A model the agent didn't list, by its full name.
      if (ms.value === '__other') { textInput(mBox, 'model', key === 'opencode' ? 'provider/model' : 'Model name'); mBox.firstChild.focus(); return; }
      const patch = { model: ms.value || null };
      // An effort the new model doesn't have would be ignored or refused; drop it.
      const m = models && models.find((x) => x.id === ms.value);
      if (cur.effort && m && m.efforts.length && !m.efforts.includes(cur.effort)) patch.effort = null;
      await save(patch);
      paint();
    };
    if (es) es.onchange = async () => { await save({ effort: es.value || null }); paint(); };
  };
  paint();
  api('/api/agent-models/' + encodeURIComponent(key)).then((r) => { models = (r && r.models) || []; version = r && typeof r.version === 'number' ? r.version : null; }, () => { models = []; }).then(() => { if (mBox.isConnected) paint(); });
}
function closeSettings() { closeProjectPicker(); $('#modal').innerHTML = ''; if (SETTINGS) toHost({ type: 'closesettings' }); if (SWITCHER) toHost({ type: 'closeswitcher' }); }
function relayout() {
  applyLayout();
  if (!horizontal()) renderList();
  if (horizontal() && state.current && !prefs.open.includes(state.current)) { prefs.open.push(state.current); savePrefs(); }
  if (state.detail) render(); else renderEmpty();
  paintTabs();
}

// ---- detail -------------------------------------------------------------------
const READY_FRAME_WAIT = 400;
/** How long a New tab page stays before "Loading…" takes its place, when an exhibit is slow to come. */
const LOADING_AFTER = 250;
/** Resolves when the exhibit's frame (#frame) has loaded and had a frame to paint, or after ms milliseconds. */
function frameLoaded(ms) {
  const f = $('#frame');
  if (!f) return Promise.resolve();
  return new Promise((done) => {
    const t = setTimeout(done, ms);
    f.addEventListener('load', () => requestAnimationFrame(() => { clearTimeout(t); done(); }), { once: true });
  });
}
function detailUrl() { return '/api/exhibits/' + encodeURIComponent(state.current) + (state.version ? '?version=' + encodeURIComponent(state.version) : ''); }
function isCanvas() { return !!state.detail && state.detail.manifest.type === 'canvas'; }
function readOnly() { return !!state.version && state.version !== state.detail.version; }

// A visit can change even when the id ends up the same (Back, or a different version).
let visit = 0;
let opening = null;
/** A pane's exhibit, asked for as the page starts rather than after the library list arrives:
 * the two requests don't depend on each other, and the list is the slower to matter. */
let early = null;
function fetchEarly() {
  const h = readHash();
  if (!EMBED || !h.id || !/^[a-z0-9-]+$/.test(h.id) || isGhDash(h.id)) return;
  const url = '/api/exhibits/' + encodeURIComponent(h.id) + (h.version ? '?version=' + encodeURIComponent(h.version) : '');
  early = { url, p: api(url) };
  early.p.catch(() => {});
}
async function select(id, version, tab) {
  flushPage();
  if (!leaveEditor(false)) {
    writeHash();
    toHost({ type: 'exhibit', id: state.current, name: state.detail.manifest.name });
    return;
  }
  const here = ++visit;
  opening = null;
  const from = state.current;
  if (id !== state.current) { if (state.presenting) { state.presenting = false; document.body.classList.remove('presenting'); } state.deckAt = 0; state.openThread = null; cv.pop = null; pp.thread = null; pp.at = null; pp.els = {}; state.pick = null; state.pdf = null; state.onEx = null; if (cv.menu === 'agents') cv.menu = null; }
  if (id && id.startsWith('new:')) { const r = nxReqFor(id); if (r && r.exhibit) { id = r.exhibit.id; history.replaceState(null, '', '#/' + id); } }
  state.current = id;
  // A pane's New tab page stays on screen (taking no input) while the exhibit picked on it is
  // asked for: closing it first showed a white "Loading…" for a moment before every exhibit.
  const keepNtp = EMBED && !!id && ntp.on && /^[a-z0-9-]+$/.test(id) && !isGhDash(id) && !nxReqFor(id);
  const ntpEl = $('#ntp');
  if (ntpEl) ntpEl.inert = false;
  if (EMBED) { prefs.open = id ? [id] : []; if (id && $('#finder')) closeSettings(); if (id && ntp.on && !keepNtp) ntpClose(); }
  else if (id && !id.startsWith('new:') && !prefs.open.includes(id)) {
    const at = prefs.open.indexOf(from);
    prefs.open.splice(at < 0 ? prefs.open.length : at + 1, 0, id);
    savePrefs();
  }
  state.version = version || null;
  state.tab = tab || 'preview';
  writeHash();
  selectListRow(id);
  // A newly opened exhibit's row scrolls into the sidebar's view (search can open one far down the list).
  if (!horizontal() && id && id !== from) { const r = document.querySelector('#list a[aria-current="true"]'); if (r) r.scrollIntoView({ block: 'nearest' }); }
  if (!id) { state.detail = null; toHost({ type: 'exhibit', id: null, name: null }); return renderEmpty(); }
  // A GitHub Dashboard isn't a page in a store: it draws itself (github-dash.ts).
  if (isGhDash(id)) return ghShow(id);
  if (nxPaint()) return;
  // Never leave the previous exhibit's controls active under a new id.
  state.detail = null;
  const showLoading = () => { $('#main').innerHTML = '<div class="card"><div class="empty" role="status">Loading…</div></div>'; };
  let slow = 0;
  const ntpDone = () => { clearTimeout(slow); if (here !== visit) return; if (ntpEl) ntpEl.inert = false; if (ntp.on) ntpClose(); };
  if (keepNtp) {
    // The app marks the row in its sidebar now, not when the answer is back.
    const known = exBy(id);
    if (known) toHost({ type: 'exhibit', id, name: known.name });
    ntpEl.inert = true;
    slow = setTimeout(() => { if (here === visit && !state.detail) { ntpDone(); showLoading(); } }, LOADING_AFTER);
  } else showLoading();
  paintTabs();
  try {
    const t = performance.now();
    const url = detailUrl();
    opening = early && early.url === url ? early.p : api(url);
    early = null;
    const detail = await opening;
    if (here !== visit) return;
    ntpDone();
    state.detail = detail;
    toHost({ type: 'exhibit', id, name: state.detail.manifest.name });
    state.fetched = { id, ms: performance.now() - t };
  } catch (e) {
    if (here !== visit) return;
    ntpDone();
    state.detail = null;
    toHost({ type: 'exhibit', id, name: null, missing: true });
    paintTabs();
    $('#main').innerHTML = '<div class="card"><div class="empty"><h2>' + (e.status === 404 ? 'Not found' : 'Could not open exhibit') + '</h2><p>' + esc(e.message) + '</p><button class="btn" data-retryopen>Try again</button></div></div>';
    $('[data-retryopen]').onclick = () => select(id, version, tab);
    return;
  } finally {
    if (here === visit) opening = null;
  }
  state.diffFor = state.version || state.detail.version;
  // A finished exhibit asked for from here, opened for the first time: reveal it, and its dot goes.
  const nr = nxReqFor(id);
  if (nr && nr.done) { NX.revealed.add(id); post('/api/new/' + nr.key + '/seen', {}).then((o) => nxTake(o.requests || [])).catch(() => {}); }
  render();
  nxReveal();
  loadExAgents();
}

/** Settings for someone who finished setup; the onboarding only for someone who hasn't. */
async function openSetup(page) {
  let s = null;
  try { s = await api('/api/setup'); } catch {}
  if (s && !s.onboarded) openOnboarding(page === 'agents' ? 2 : 1, s, true);
  else openSettings(page);
}

function renderEmpty() {
  paintTabs();
  writeHash();
  // A workbench pane with nothing in it: the New tab page, not a "Choose an exhibit" tab, even
  // before there are any exhibits (the page has its own composer).
  if (EMBED) { $('#main').innerHTML = ''; return ntpPane(); }
  if (nxEmpty()) return;
  $('#main').innerHTML = '<div class="card">' + (state.exhibits.length
    ? (EMBED ? '<div class="empty"><h2>Pick an exhibit</h2><p>Choose what this pane shows.</p><button class="ob-btn2" type="button" data-emptypick>Choose an exhibit</button></div>' : '<div class="empty"><h2>Pick an exhibit</h2><p>Choose one from the list to see it, its history and its comments.</p></div>')
    : '<div class="empty"><h2>No exhibits yet</h2><p>Ask a connected agent to make something, like "make an exhibit that explains this repo". It shows up here as soon as it exists.</p><button class="ob-btn2" type="button" data-emptysetup>Connect agents</button></div>') + '</div>';
  const b = $('#main [data-emptysetup]');
  if (b) b.onclick = () => openSetup('agents');
  const pk = $('#main [data-emptypick]');
  if (pk) pk.onclick = () => togglePicker(true);
}

function frameSrc() {
  return state.contentOrigin + '/a/' + encodeURIComponent(state.current) + '/' + (state.version || state.detail.version) + '/';
}
function openCount() { return (state.detail.comments || []).filter((t) => t.status !== 'resolved').length; }

function whoMade(h) {
  return h.agent === 'external' ? 'by hand' : h.agent && h.agent.indexOf('person:') === 0 ? h.agent.slice(7) : h.agent ? agentLabel(h.agent) : '';
}
/** whoMade as HTML: an agent gets its logo before its name. */
function whoHtml(h) {
  const who = whoMade(h);
  if (!who) return '';
  const a = h.agent && h.agent !== 'external' && h.agent.indexOf('person:') !== 0 ? agentOf(h.agent) : null;
  return '<span class="who">' + (a ? '<span class="av av-agent av-sm" aria-hidden="true"><img src="' + LOGO(a.kind) + '" alt=""></span>' : '') + esc(who) + '</span>';
}
function agoLong(iso) {
  const a = ago(iso);
  if (a === 'now') return 'just now';
  if (/[mh]$/.test(a)) return a + ' ago';
  return a;
}
/** The shown version as "v12", plus its history entry. */
function shownVersion() {
  const d = state.detail;
  const shown = state.version || d.version;
  const i = d.history.findIndex((h) => h.version === shown);
  return { label: i < 0 ? short(shown) : 'v' + (d.history.length - i), h: d.history[i] };
}
function frameQuery() {
  const t = state.detail.manifest.type, v = state.view;
  const q = new URLSearchParams({ inspect: '1' });
  if (writing()) q.set('write', '1');
  else if (t === 'markdown' && v.md === 'source') q.set('view', 'source');
  if (t === 'data' && v.data === 'raw') q.set('view', 'raw');
  if ((t === 'mermaid' || t === 'react') && v.md === 'source') q.set('view', 'source');
  if (t === 'slides') {
    if (v.deck === 'source') q.set('view', 'source');
    else { q.set('deck', state.presenting ? 'present' : v.deck); if (state.pdf && state.pdf.current > 1) q.set('slide', String(state.pdf.current)); }
  }
  if (isPicture()) q.set('bg', pictureBg());
  if (t === 'cad') { if (codeShown()) q.set('view', 'source'); q.set('shade', v.shade); q.set('bg', v.cbg); }
  return '?' + q;
}
function segHtml(key, label, opts, up) {
  return '<div class="segs" role="group" aria-label="' + label + '">' + opts.map((o) => '<button class="' + (o[2] ? 'i' : '') + (up && o[2] ? ' tip-up' : '') + '" data-opt="' + key + '" data-val="' + o[0] + '" aria-pressed="' + (state.view[key] === o[0]) + '"' + (o[2] ? ' aria-label="' + o[2] + '" data-tip="' + o[2] + '"' : '') + '>' + o[1] + '</button>').join('') + '</div>';
}
/** An icon button in an island, its label and key in the tooltip. */
function ibtn(icon, label, key, attrs, cls) {
  return '<button class="ib' + (cls ? ' ' + cls : '') + '" ' + (attrs || '') + ' aria-label="' + label + '" data-tip="' + label + (key ? '   ' + key : '') + '">' + icon + '</button>';
}
const SEP = '<span class="sep" aria-hidden="true"></span>';
/** Is a CAD exhibit showing the script it's built from instead of the model? */
function codeShown() {
  return state.detail.manifest.type === 'cad' && !!state.detail.manifest.source && state.view.cad === 'code';
}
/** What this format lets people do, from the server (src/kinds.ts). */
function caps() { return state.detail.capabilities || {}; }
/**
 * A Picture's background: checkerboard for SVGs and images (so transparency shows), light
 * for diagrams and PDFs, until a person picks one.
 */
function pictureBg() {
  if (!state.bgChosen) state.view.bg = ['svg', 'image'].includes(state.detail.manifest.type) ? 'checker' : 'light';
  return state.view.bg;
}
/** Is a Mermaid diagram showing its text instead of the drawing? */
function mermaidSource() { return state.detail.manifest.type === 'mermaid' && state.view.md === 'source'; }
/** A Picture on its zoomable stage (not its source). */
function isPicture() { return kindOf(state.detail.manifest) === 'picture' && !mermaidSource(); }
/** A deck shown as slides (not its source). */
function isDeck() { return !!state.detail && state.detail.manifest.type === 'slides' && state.view.deck !== 'source'; }
/** Presents a deck: the frame fills the window (full screen where the browser allows) and shows one slide on black. */
function setPresenting(on) {
  if (!isDeck() || state.presenting === on) return;
  state.presenting = on;
  document.body.classList.toggle('presenting', on);
  if (on) {
    const el = document.documentElement;
    try { const p = el.requestFullscreen && el.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch {}
  } else if (document.fullscreenElement) {
    try { document.exitFullscreen(); } catch {}
  }
  toFrame({ type: 'deck', mode: on ? 'present' : state.view.deck });
  const f = $('#frame');
  if (f) f.focus();
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && state.presenting) setPresenting(false); });
/** Open comments per slide, for the deck's filmstrip and grid. */
function deckCounts() {
  const c = {};
  for (const t of state.detail.comments || []) if (t.status === 'open' && t.anchor && t.anchor.page && /^[0-9]+$/.test(t.anchor.page)) c[t.anchor.page] = (c[t.anchor.page] || 0) + 1;
  return c;
}
/** Pages (and any source view) sit on a sheet that scrolls; pictures, 3D and boards fill the card. */
/** A Markdown deck shown as slides, where the pencil edits text on the slide itself. */
function deckText() {
  return isDeck() && /[.](md|markdown)$/i.test(state.detail.manifest.entry);
}
/** A deck showing its slides.md / slides.html text. */
function deckSource() {
  return !!state.detail && state.detail.manifest.type === 'slides' && state.view.deck === 'source';
}
function onSheet() {
  return kindOf(state.detail.manifest) === 'page' || mermaidSource() || codeShown() || deckSource();
}
// 1, top left: which version (and which page of a canvas).
function whereHtml() {
  const v = shownVersion();
  if (state.edit) return '<span class="tb" style="cursor:default">' + J.clock + '<b>' + esc(v.label) + '</b></span><span class="lbl">Editing ' + esc(state.detail.manifest.entry) + '</span>';
  const when = v.h ? agoLong(v.h.date) + (whoMade(v.h) ? ' by ' + whoMade(v.h) : '') : '';
  let out = '<div class="menuwrap"><button class="vm" data-menu="versions" aria-haspopup="menu" aria-expanded="false" aria-label="' + esc(v.label + (when ? ', ' + when : '') + '. Versions and history') + '">' + J.clock + '<b>' + esc(v.label) + '</b>' + (readOnly() ? '<span class="old">Old</span>' : '') + '<span class="chev">' + J.chev + '</span></button><div id="versionsmenu"></div></div>';
  if (state.tab !== 'history') out += liveHtml();
  if ((state.detail.manifest.type === 'pdf' || (isDeck() && state.view.deck === 'slide')) && state.tab !== 'history') out += SEP + '<span id="pdfpages" class="pdfp">' + pdfPagesHtml() + '</span>';
  if (isCanvas() && state.tab !== 'history' && state.detail.canvas.pages.length > 1) out += SEP + '<div class="menuwrap"><button class="vm" data-menu="pages" aria-haspopup="menu" aria-expanded="false"><span id="pagename"></span><span class="pc" id="pagecount"></span><span class="chev">' + J.chev + '</span></button><div id="pagesmenu"></div></div>';
  return out;
}
/** An open refresh request (the Refresh button's comment thread), if there is one. */
function openRefresh() {
  return (state.detail.comments || []).find((t) => t.status === 'open' && t.anchor && t.anchor.refresh) || null;
}
/** Live data: when the numbers were last saved, and a Refresh button that asks an agent for new ones. */
function liveHtml() {
  if (liveDash()) return dashHtml();
  const live = state.detail.liveData;
  if (!live) return '';
  const files = live.sources.map((s) => s.file + ' from ' + s.server + ' ' + s.tool + (s.updatedAt ? ', ' + new Date(s.updatedAt).toLocaleString() : '')).join('; ');
  const when = live.updatedAt ? 'Data ' + agoLong(live.updatedAt) : 'Data never refreshed';
  const req = openRefresh();
  const p = req && req.progress;
  const status = !req ? '' : p && p.state === 'working' ? agentLabel(p.agent) + ' is refreshing' : p && p.state === 'picked' ? agentLabel(p.agent) + ' picked it up' : p && p.state === 'changed' ? 'Saved new data' : 'Refresh requested';
  return SEP + '<span class="lbl live" id="livedata" data-tip="' + esc(files) + '"><i class="dot" aria-hidden="true"></i>' + esc(when) + '</span>' +
    (readOnly() ? '' : req
      ? '<span class="lbl rs" role="status">' + esc(status) + '</span>'
      : '<button class="tb rf" data-refresh aria-label="Ask an agent to refresh the data">' + J.reload + '<span>Refresh</span></button>');
}
async function requestRefresh(b) {
  const here = visit;
  if (b) b.disabled = true;
  try {
    const out = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/refresh', {});
    if (here !== visit) return;
    toast(out.existing ? 'A refresh is already waiting for an agent' : 'Asked an agent to refresh the data');
    if (!state.detail.comments.some((t) => t.id === out.thread.id)) state.detail.comments.push(out.thread);
    repaintBar();
  } catch (e) {
    toast('Could not ask for a refresh: ' + e.message);
    if (b) b.disabled = false;
  }
}
// ---- Live dashboards: arteffect calls each data source's MCP tool on a timer while the
// dashboard is open (dashboards.ts). Asking /api/dashboards/<id> every few seconds keeps it
// live; a new answer is sent to the page, which reads its data file again.
const sv16 = (d, n) => '<svg width="' + (n || 15) + '" height="' + (n || 15) + '" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const DJ = {
  plug: sv16('<path d="M6 1.75v3M10 1.75v3M4.25 4.75h7.5V7.5a3.75 3.75 0 0 1-7.5 0zM8 11.25v3"/>'),
  pause: sv16('<path d="M5.5 3.5v9M10.5 3.5v9"/>'),
  snapshot: sv16('<path d="M4 2.25h8v11.5L8 10.9l-4 2.85z"/><path d="M8 4.6v3.6M6.2 6.4h3.6"/>'),
  eye: sv16('<path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>', 12),
};
const DASH_EVERY = [['10s', 'Every 10 seconds'], ['30s', 'Every 30 seconds'], ['1m', 'Every minute'], ['5m', 'Every 5 minutes'], ['open', 'Only when opened']];
const dash = { id: null, st: null, timer: 0, seqs: null, notNow: {}, busy: false };
/** An open dashboard's latest version: the one arteffect keeps live. */
function liveDash() {
  const d = state.detail;
  return !!(d && !readOnly() && state.tab !== 'history' && (d.manifest.dataSources || []).some((s) => s.every));
}
/** Starts or stops asking about the open dashboard, as the exhibit shown changes. */
function dashSync() {
  const want = liveDash() ? state.current : null;
  if (want === dash.id) return;
  clearTimeout(dash.timer);
  Object.assign(dash, { id: want, st: null, seqs: null, busy: false });
  if (want) dashPoll();
}
async function dashPoll() {
  const id = dash.id;
  clearTimeout(dash.timer);
  let st = dash.st;
  try { st = await api('/api/dashboards/' + encodeURIComponent(id)); } catch {}
  if (dash.id !== id) return;
  if (state.current !== id || !liveDash()) return dashSync();
  dashTake(st);
  dash.timer = setTimeout(dashPoll, document.hidden ? 15000 : 3000);
}
function dashTake(st) {
  if (!st || !st.live) {
    const had = !!dash.st;
    dash.st = null;
    if (had && liveDash()) repaintBar();
    return;
  }
  // A new answer: the page reads its file again (or reloads, if it doesn't use arteffect.live).
  const seqs = {};
  for (const s of st.sources) seqs[s.file] = s.seq;
  if (dash.seqs) {
    const files = st.sources.filter((s) => s.seq && s.seq !== dash.seqs[s.file]).map((s) => s.file);
    if (files.length) toFrame({ arteffect: 1, type: 'live', files });
  }
  dash.seqs = seqs;
  const first = !dash.st;
  dash.st = st;
  if (!liveDash()) return;
  if (first) repaintBar(); else dashPaint();
}
/** How the dashboard is as a whole, for the pill: the most pressing source first. */
function dashSum(st) {
  const one = (k) => st.sources.find((s) => s.state === k);
  const from = st.updatedAt || (state.detail.liveData && state.detail.liveData.updatedAt);
  const old = from ? 'data from ' + dashWhen(from) : '';
  if (st.paused) return { cls: 'off', label: 'Paused', sub: old };
  if (one('allow')) return { cls: 'off', label: 'Not connected', sub: '' };
  if (one('signin')) return { cls: 'warn', label: 'Sign in', sub: old, src: one('signin') };
  if (one('missing')) return { cls: 'warn', label: 'Not set up', sub: old, src: one('missing') };
  if (one('off')) return { cls: 'off', label: 'Server off', sub: old, src: one('off') };
  if (one('down')) return { cls: 'warn', label: 'Not answering', sub: old, src: one('down') };
  if (one('blocked')) return { cls: 'warn', label: 'Can’t read', sub: old, src: one('blocked') };
  if (st.fetching) return { cls: 'fetching', label: 'Live', sub: st.updatedAt ? 'updating…' : 'connecting…' };
  return { cls: '', label: 'Live', sub: st.updatedAt ? 'updated ' + dashAgo(st.updatedAt) : 'connecting…' };
}
function dashAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  return s < 5 ? 'just now' : s < 60 ? Math.floor(s) + 's ago' : agoLong(iso);
}
function dashWhen(iso) {
  const d = new Date(iso);
  return Date.now() - d.getTime() < 86400000 ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : agoLong(iso);
}
const dashEveryLabel = (e) => { const x = DASH_EVERY.find((i) => i[0] === e); return x ? x[1] : 'Every ' + e; };
/** A server's mark: a square in a color of its own (projects are circles). */
function srvMark(name, cls) {
  return '<span class="srv-m' + (cls ? ' ' + cls : '') + '" style="--ph:' + projectHue(name) + '" aria-hidden="true">' + esc((String(name || '?').trim().charAt(0) || '?').toUpperCase()) + '</span>';
}
/** The pill and the dashboard's buttons, in the version island. */
function dashHtml() {
  const st = dash.st;
  if (!st) return '';
  const sum = dashSum(st);
  const warn = sum.cls === 'warn', off = sum.cls === 'off';
  const saved = st.sources.some((s) => s.updatedAt);
  return SEP + '<div class="menuwrap ld-wrap"><button class="ld-pill ' + sum.cls + '" id="dashpill" data-menu="dsrc" aria-haspopup="menu" aria-expanded="false">' + dashPillInner(sum) + '</button>' +
    '<button class="ib ld-src' + (warn ? ' warn' : off ? ' off' : '') + '" id="dashsrc" data-menu="dsrc" aria-haspopup="menu" aria-expanded="false" aria-label="Sources" data-tip="Sources">' + DJ.plug + '<span class="st"></span></button><div id="dsrcmenu"></div></div>' +
    '<div class="menuwrap ld-wide"><button class="ib" id="dashevery" data-menu="devery" aria-haspopup="menu" aria-expanded="false" aria-label="Update interval" data-tip="' + esc(st.paused ? 'Paused' : 'Updates ' + dashEveryLabel(st.every).toLowerCase()) + '">' + (st.paused ? DJ.pause : J.clock) + '</button><div id="deverymenu"></div></div>' +
    '<button class="ib ld-wide" data-dashsnap aria-label="Save snapshot" data-tip="Save snapshot"' + (saved ? '' : ' disabled') + '>' + DJ.snapshot + '</button>';
}
function dashPillInner(sum) {
  return '<i class="dot" aria-hidden="true"></i><b>' + esc(sum.label) + '</b>' + (sum.sub ? '<span> · ' + esc(sum.sub) + '</span>' : '');
}
/** Updates the pill, buttons, notice and sheet in place, so focus and open menus stay put. */
function dashPaint() {
  const st = dash.st;
  if (!st || !liveDash()) return;
  const sum = dashSum(st);
  const pill = $('#dashpill');
  if (!pill) return repaintBar();
  pill.className = 'ld-pill ' + sum.cls;
  pill.innerHTML = dashPillInner(sum);
  const src = $('#dashsrc');
  if (src) src.className = 'ib ld-src' + (sum.cls === 'warn' ? ' warn' : sum.cls === 'off' ? ' off' : '');
  const ev = $('#dashevery');
  if (ev) { ev.innerHTML = st.paused ? DJ.pause : J.clock; ev.dataset.tip = st.paused ? 'Paused' : 'Updates ' + dashEveryLabel(st.every).toLowerCase(); }
  const snap = $('[data-dashsnap]');
  if (snap) snap.disabled = !st.sources.some((s) => s.updatedAt);
  const note = $('#dashnote'), sheet = $('#dashsheet');
  if (note) { note.outerHTML = dashNoteHtml(); }
  if (sheet) { sheet.outerHTML = dashSheetHtml(); }
  wireDash();
  if (cv.menu === 'dsrc' || cv.menu === 'devery') paintMenus();
}
/** A server that needs something from you, under the islands. */
function dashNoteHtml() {
  const st = dash.st;
  const sum = st && dashSum(st);
  const s = sum && sum.src;
  if (!s || st.paused) return '<div id="dashnote" hidden></div>';
  const n = esc(s.server);
  const [msg, btn] = s.state === 'signin' ? ['<b>' + n + ' needs you to sign in.</b> <span>' + (st.away ? 'Sign in on the computer running arteffect.' : 'Showing the last numbers until then.') + '</span>', st.away ? '' : '<button class="ld-btn pri" data-dashsignin="' + esc(s.server) + '">Sign in to ' + n + '</button>']
    : s.state === 'down' ? ['<b>' + n + ' isn’t answering.</b> <span>' + esc((s.error || 'Trying again soon.').slice(0, 140)) + '</span>', '<button class="ld-btn" data-dashfetch>Try now</button>']
    : s.state === 'missing' ? ['<b>No server named “' + n + '” in Connections.</b> <span>Add it to keep this dashboard live.</span>', '<button class="ld-btn pri" data-dashset>Open Connections</button>']
    : s.state === 'off' ? ['<b>' + n + ' is turned off.</b> <span>Turn it on in Connections.</span>', '<button class="ld-btn" data-dashset="' + esc(s.server) + '">Open Connections</button>']
    : ['<b>' + n + ' won’t let dashboards call ' + esc(s.tool) + '.</b> <span>' + esc((s.error || 'It isn’t marked read-only, or it’s turned off.').slice(0, 140)) + '</span>', '<button class="ld-btn" data-dashset="' + esc(s.server) + '">Open Connections</button>'];
  return '<div id="dashnote" class="ld-note" role="status">' + srvMark(s.server, 'sm') + '<span class="t">' + msg + '</span>' + btn + '</div>';
}
/** Asked once per dashboard: may arteffect call these tools? */
function dashSheetHtml() {
  const st = dash.st;
  const ask = st && !st.paused && !dash.notNow[dash.id] ? st.sources.filter((s) => s.state === 'allow') : [];
  if (!ask.length) return '<div id="dashsheet" hidden></div>';
  const servers = [...new Set(ask.map((s) => s.server))];
  const args = (a) => a && Object.keys(a).length ? Object.entries(a).map(([k, v]) => k + ': ' + JSON.stringify(v)).join(', ') : '';
  return '<div id="dashsheet" class="ld-scrim"><div class="ld-sheet" role="dialog" aria-modal="true" aria-labelledby="ld-sh"><div class="hd"><span class="ic">' + servers.slice(0, 3).map((n) => srvMark(n)).join('') + '</span>' +
    '<h4 id="ld-sh">Let “' + esc(state.detail.manifest.name) + '” read live data?</h4><p>arteffect calls ' + (ask.length > 1 ? 'these tools' : 'this tool') + ' ' + esc(dashEveryLabel(st.every).toLowerCase()) + ' while it’s open. It only calls tools that read.</p></div>' +
    '<div class="calls">' + ask.map((s) => '<div class="call">' + srvMark(s.server, 'sm') + '<div class="grow"><span>' + esc(s.server) + '</span> <span class="mono">' + esc(s.tool) + '</span>' + (args(s.arguments) ? '<small>' + esc(args(s.arguments).slice(0, 160)) + '</small>' : '') + '</div></div>').join('') + '</div>' +
    '<div class="ft"><button class="ld-btn" data-dashnotnow>Not now</button><button class="ld-btn pri" data-dashallow>Allow</button></div></div></div>';
}
/** The pill's menu: each source, how its last call went, and what you can do. */
function dashSrcMenu() {
  const st = dash.st;
  if (!st) return '';
  const last = (s) => s.state === 'live' ? (s.updatedAt ? dashAgo(s.updatedAt) : '') + (s.ms != null ? ' · ' + s.ms + ' ms' : '') + (s.count != null ? ' · ' + s.count + ' items' : '')
    : s.state === 'waiting' ? 'Not called yet' : s.state === 'allow' ? 'Waiting for you to allow it' : s.state === 'signin' ? '<span class="w">Needs sign-in</span>'
    : s.state === 'missing' ? '<span class="w">No server by this name</span>' : s.state === 'off' ? 'Server turned off' : '<span class="w">' + esc((s.error || (s.state === 'blocked' ? 'Not allowed' : 'No answer')).slice(0, 120)) + '</span>';
  const blocks = st.sources.map((s) => '<div class="ld-sh">' + srvMark(s.server) + '<div><b>' + esc(s.server) + '</b><span>' + esc(s.where ? (s.remote ? 'Remote · ' + s.where.replace(/^https?:[/][/]/, '') : 'On this computer · ' + s.where) : 'Not in Connections') + '</span></div></div>' +
    '<dl class="ld-kv"><dt>Tool</dt><dd class="mono">' + esc(s.tool) + '</dd>' +
    (s.arguments && Object.keys(s.arguments).length ? '<dt>Arguments</dt><dd class="mono">' + esc(JSON.stringify(s.arguments).slice(0, 200)) + '</dd>' : '') +
    '<dt>Fills</dt><dd class="mono">' + esc(s.file) + '</dd><dt>Last call</dt><dd>' + (last(s) || '—') + '</dd></dl>').join('<div class="msep"></div>');
  const signin = st.sources.find((s) => s.state === 'signin');
  const allow = st.sources.some((s) => s.state === 'allow');
  // On a narrow screen the interval and snapshot buttons fold into this menu.
  const narrow = '<div class="ld-narrow"><div class="msep"></div><div class="mhead">Updates</div>' + dashEveryItems(st) +
    '<div class="msep"></div><button role="menuitem" data-dashsnap' + (st.sources.some((s) => s.updatedAt) ? '' : ' disabled') + '><span>Save snapshot</span></button></div>';
  return '<div class="menu l ld-menu" role="menu">' + blocks + narrow + '<div class="ld-ft"><button class="ld-btn" data-dashset="' + esc((st.sources[0] || {}).server || '') + '">Manage in Settings</button>' +
    (signin && !st.away ? '<button class="ld-btn pri" data-dashsignin="' + esc(signin.server) + '">Sign in to ' + esc(signin.server) + '</button>' : allow ? '<button class="ld-btn pri" data-dashallow>Allow…</button>' : '<button class="ld-btn" data-dashfetch' + (st.paused ? ' disabled' : '') + '>' + J.reload + 'Update now</button>') + '</div></div>';
}
function dashEveryMenu() {
  const st = dash.st;
  if (!st) return '';
  return '<div class="menu l" role="menu">' + dashEveryItems(st) + '</div>';
}
function dashEveryItems(st) {
  const list = DASH_EVERY.some((i) => i[0] === st.every) ? DASH_EVERY : [[st.every, dashEveryLabel(st.every)]].concat(DASH_EVERY);
  return list.map((i) => '<button role="menuitemradio" aria-checked="' + (!st.paused && st.every === i[0]) + '" data-dashevery="' + esc(i[0]) + '"><span>' + esc(i[1]) + '</span>' + (i[0] === st.defaultEvery ? '<span class="k">Default</span>' : '') + '</button>').join('') +
    '<div class="msep"></div><button role="menuitem" data-dashpause><span>' + (st.paused ? 'Resume' : 'Pause') + '</span></button>';
}
async function dashAct(what, body, quiet) {
  const id = dash.id;
  if (!id) return;
  try {
    const st = await post('/api/dashboards/' + encodeURIComponent(id) + '/' + what, body || {});
    if (dash.id !== id) return st;
    if (st && st.live) dashTake(st);
    return st;
  } catch (e) {
    if (!quiet) toast('Could not ' + (what === 'snapshot' ? 'save the snapshot' : 'update the dashboard') + ': ' + e.message);
  }
}
async function dashSignIn(name) {
  cv.menu = null; paintMenus();
  try {
    const out = await post('/api/connections/signin', { name });
    if (out.url) toast('Finish signing in to ' + name + ' in your browser');
    else { toast('Signed in to ' + name); dashAct('fetch', {}, true); }
  } catch (e) { toast('Could not sign in: ' + e.message); }
}
function dashSettings(server) {
  cv.menu = null; paintMenus();
  openSettings('connections' + (server ? '/' + server : ''));
}
function wireDash() {
  const root = $('#isles');
  if (!root) return;
  root.querySelectorAll('[data-dashallow]').forEach((b) => (b.onclick = async () => { cv.menu = null; paintMenus(); b.disabled = true; await dashAct('allow'); dashAct('fetch', {}, true); }));
  root.querySelectorAll('[data-dashnotnow]').forEach((b) => (b.onclick = () => { dash.notNow[dash.id] = true; dashPaint(); toast('Showing the numbers saved with it. Open the pill to connect.'); }));
  root.querySelectorAll('[data-dashfetch]').forEach((b) => (b.onclick = () => { cv.menu = null; paintMenus(); dashAct('fetch'); }));
  root.querySelectorAll('[data-dashsignin]').forEach((b) => (b.onclick = () => dashSignIn(b.dataset.dashsignin)));
  root.querySelectorAll('[data-dashset]').forEach((b) => (b.onclick = () => dashSettings(b.dataset.dashset)));
  root.querySelectorAll('[data-dashsnap]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    const out = await dashAct('snapshot');
    b.disabled = false;
    if (out) toast(out.unchanged ? 'The saved version already has these numbers' : 'Saved the live data as a new version');
  }));
}
function paintDashMenus() {
  const sm = $('#dsrcmenu');
  if (sm) {
    // Not connected yet: the pill brings the question back instead.
    if (cv.menu === 'dsrc' && dash.st && dash.notNow[dash.id] && dash.st.sources.some((s) => s.state === 'allow')) { cv.menu = null; dash.notNow[dash.id] = false; dashPaint(); }
    sm.innerHTML = cv.menu === 'dsrc' ? dashSrcMenu() : '';
  }
  const em = $('#deverymenu');
  if (em) em.innerHTML = cv.menu === 'devery' ? dashEveryMenu() : '';
  for (const box of [sm, em]) {
    if (!box) continue;
    box.querySelectorAll('[data-dashevery]').forEach((b) => (b.onclick = () => { cv.menu = null; paintMenus(); dashAct('every', { every: b.dataset.dashevery }).then((st) => st && toast('Updates ' + dashEveryLabel(st.every).toLowerCase())); }));
    box.querySelectorAll('[data-dashpause]').forEach((b) => (b.onclick = () => { cv.menu = null; paintMenus(); dashAct('pause', { paused: !dash.st.paused }); }));
  }
  wireDash();
}
/** A PDF's page arrows and "3 of 12", once the frame has counted its pages. */
function pdfPagesHtml() {
  const p = state.pdf;
  if (!p || p.count < 2) return '';
  const what = isDeck() ? 'slide' : 'page';
  return ibtn(J.prev, 'Previous ' + what, isDeck() ? '←' : '', 'data-pg="-1"' + (p.current <= 1 ? ' disabled' : '')) +
    '<span class="lbl" style="font-variant-numeric:tabular-nums">' + p.current + ' of ' + p.count + '</span>' +
    ibtn(J.next, 'Next ' + what, isDeck() ? '→' : '', 'data-pg="1"' + (p.current >= p.count ? ' disabled' : ''));
}
function paintPdfPages() {
  const el = $('#pdfpages');
  if (!el) return;
  el.innerHTML = pdfPagesHtml();
  el.querySelectorAll('[data-pg]').forEach((b) => (b.onclick = () => { const p = state.pdf; if (p) toFrame({ type: 'view', page: p.current + Number(b.dataset.pg) }); }));
}
// 2, top center: which form of the exhibit is shown.
function showHtml() {
  if (state.tab === 'history') return '<button class="tb" data-tab="preview">Back to the exhibit</button>';
  if (state.edit) return '';
  const t = state.detail.manifest.type;
  if (t === 'html') return segHtml('width', 'Width', [['desktop', J.desktop, 'Desktop width'], ['tablet', J.tablet, 'Tablet width'], ['phone', J.phone, 'Phone width']]);
  if (t === 'react') return (state.view.md === 'source' ? '' : segHtml('width', 'Width', [['desktop', J.desktop, 'Desktop width'], ['tablet', J.tablet, 'Tablet width'], ['phone', J.phone, 'Phone width']]) + SEP) + segHtml('md', 'Show', [['rendered', 'Preview'], ['source', 'Source']]);
  if (t === 'markdown') return writing() ? pwStatusHtml() : segHtml('md', 'Show', [['rendered', 'Rendered'], ['source', 'Source']]);
  if (t === 'data') return segHtml('data', 'Show', [['table', 'Table'], ['raw', 'Raw']]);
  if (t === 'mermaid') return segHtml('md', 'Show', [['rendered', 'Diagram'], ['source', 'Source']]);
  if (t === 'slides') return segHtml('deck', 'Show', [['slide', 'Slide'], ['grid', 'Grid']].concat(caps().source ? [['source', 'Source']] : []));
  if (t === 'cad' && state.detail.manifest.source) return segHtml('cad', 'Show', [['model', 'Model'], ['code', 'Code']]);
  return '';
}
// 3, top right: who is talking about it, plus everything else in the more menu.
function talkHtml() {
  const n = openCount(), fresh = newCount();
  const cnt = fresh ? '<span class="n new">' + fresh + ' new</span>' : '<span class="n"' + (n ? '' : ' hidden') + '>' + n + '</span>';
  const pres = isDeck() && state.tab !== 'history' && !state.edit ? '<button class="tb present" data-present aria-label="Present" data-tip="Full screen">' + J.present + '<span>Present</span></button>' + SEP : '';
  return pres + agentsChipHtml() + '<button class="tb cbtn tip-end" data-tab="comments"' + (state.edit ? ' disabled' : '') + ' aria-label="Comments, ' + n + ' open" data-tip="Comments">' + J.commentSm + cnt + '</button>' + SEP +
    '<div class="menuwrap"><button class="ib tip-end" data-menu="more" aria-haspopup="menu" aria-expanded="false" aria-label="More" data-tip="More">' + J.more + '</button><div id="moremenu"></div></div>';
}
// 5, bottom right: how close, on what background. Documents scroll instead.
function viewHtml() {
  if (state.tab === 'history' || state.edit) return '';
  const t = state.detail.manifest.type, v = state.view;
  if (t === 'canvas') return '<button class="ib tip-up" data-nhide style="display:none" aria-label="Hide notes" data-tip="Hide notes">' + NJ.eye + '</button><span class="sep" aria-hidden="true" style="display:none"></span>' + ibtn(J.minus, 'Zoom out', '−', 'data-zc="out"', 'tip-up') +
    '<div class="menuwrap"><button class="ib zr tip-up" data-menu="zoom" aria-haspopup="menu" aria-expanded="false" aria-label="Zoom" data-tip="Zoom"><span id="zoom"></span></button><div id="zoommenu"></div></div>' +
    ibtn(J.plus, 'Zoom in', '+', 'data-zc="in"', 'tip-up') + ibtn(J.fit, 'Fit', '⇧1', 'data-zc="fit"', 'tip-up tip-end');
  if (t === 'html' || (t === 'react' && v.md !== 'source')) return ibtn(J.reload, 'Reload', '', 'data-reload', 'tip-up tip-end');
  // Every Picture (SVG, diagram, image, PDF) has the same view tools.
  if (isPicture() && pictureBg()) return segHtml('bg', 'Background', [['checker', '<span class="swatch"></span>', 'Checkerboard background'], ['light', 'Light'], ['dark', 'Dark']], true) + SEP +
    ibtn(J.minus, 'Zoom out', '−', 'data-zoom="-1"', 'tip-up') + ibtn(J.plus, 'Zoom in', '+', 'data-zoom="1"', 'tip-up') +
    '<button class="tb tip-up" data-actual aria-label="Actual size" data-tip="Actual size   ⇧0">100%</button>' + ibtn(J.fit, 'Fit', '⇧1', 'data-fitview', 'tip-up tip-end');
  if (t === 'cad' && !codeShown()) return segHtml('shade', 'Shading', [['solid', 'Solid'], ['edges', 'Edges'], ['wire', 'Wire']], true) + SEP + segHtml('cbg', 'Background', [['light', 'Light'], ['dark', 'Dark']], true) + ibtn(J.reset, 'Reset view', '⇧1', 'data-fit', 'tip-up tip-end');
  return '';
}
// 4, bottom center: the dock. The pointer modes this type has, in a fixed order.
function modes() {
  const t = state.detail.manifest.type;
  if (t === 'canvas') return [['select', J.pointer, 'Select and move', 'V'], ['play', J.click, 'Interact: click through like a prototype', 'P'], ['note', J.note, 'Sticky note', 'N'], ['comment', J.comment, 'Comment', 'C']];
  const model = t === 'cad' && !codeShown();
  const p = isPicture() ? [J.hand, 'Pan'] : model ? [J.orbit, 'Orbit'] : [J.pointer, 'Pointer'];
  const out = [['pointer', p[0], p[1], 'V'], ['comment', J.comment, model ? 'Comment on a face or edge' : codeShown() ? 'Comment on a line' : 'Comment', 'C']];
  if (caps().handEdit) out.push(['edit', J.pencil, state.detail.manifest.type === 'data' && state.view.data !== 'raw' ? 'Edit table' : deckText() ? 'Edit text' : 'Edit source', 'E']);
  return out;
}
/** A board put in use from its own Interact button moves the dock to Interact too: the dock always shows the one mode you're in. */
function activeMode() { return isCanvas() ? (cv.tool === 'select' && cv.live ? 'play' : cv.tool) : state.picking ? 'comment' : 'pointer'; }
function dockHtml() {
  if (state.tab === 'history') return '';
  if (state.edit) return editDockHtml();
  // A page you type into needs no modes: you write, and drag across text to comment.
  if (writing()) return '';
  if (readOnly()) return '<div class="dock bar" role="toolbar" aria-label="Old version"><span class="lbl">You are looking at ' + esc(shownVersion().label) + ' of ' + state.detail.history.length + '</span><button class="pb" data-latest>Back to latest</button></div>';
  const ms = modes(), a = activeMode();
  const i = ms.findIndex((m) => m[0] === a);
  return '<div class="dock" role="toolbar" aria-label="Mode"><span class="thumb' + (a === 'comment' ? ' c' : '') + '" aria-hidden="true" style="transform:translateX(' + Math.max(i, 0) * 38 + 'px)' + (i < 0 ? ';opacity:0' : '') + '"></span>' +
    ms.map((m) => '<button class="m tip-up" data-mode="' + m[0] + '" aria-pressed="' + (m[0] === a) + '" aria-label="' + m[2] + '" data-tip="' + m[2] + '   ' + m[3] + '">' + m[1] + '</button>').join('') + '</div>';
}
function editDockHtml() {
  const e = state.edit;
  const dirty = editDirty(e);
  if (e.saving) return '<div class="dock bar" role="status"><span class="lbl">Saving…</span></div>';
  if (e.conflict) return '<div class="dock bar" role="toolbar" aria-label="Editing"><span class="lbl warn">Someone saved a newer version while you were editing.</span><button class="tb" data-edtheirs>Take theirs</button><button class="pb" data-edkeep>Save mine over it</button></div>';
  // Trying to leave with unsaved changes says so here, where the next step is (no toast over the dock).
  const lbl = dirty && e.discard === 'leave' ? '<span class="lbl warn" role="status">Unsaved changes. Save, or try again to discard.</span>' : '<span class="lbl">' + (dirty ? 'Unsaved changes' : 'No changes yet') + '</span>';
  return '<div class="dock bar" role="toolbar" aria-label="Editing">' + lbl +
    '<button class="tb" data-edcancel>' + (dirty ? (e.discard ? 'Discard changes?' : 'Cancel') : 'Done') + '</button>' +
    '<button class="pb" data-edsave' + (dirty ? '' : ' disabled') + '>Save<span class="k">' + MOD + 'S</span></button></div>';
}
/** Moves the dock's thumb to the active mode in place, so it glides. */
function paintDock() {
  const dock = document.querySelector('#isles .dock:not(.bar)');
  if (!dock) return;
  const a = activeMode();
  const btns = Array.from(dock.querySelectorAll('[data-mode]'));
  const i = btns.findIndex((b) => b.dataset.mode === a);
  btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === a)));
  const th = dock.querySelector('.thumb');
  th.style.transform = 'translateX(' + Math.max(i, 0) * 38 + 'px)';
  th.style.opacity = i < 0 ? '0' : '';
  th.classList.toggle('c', a === 'comment');
}
function setMode(m) {
  if (isCanvas()) return setTool(m);
  if (m === 'edit') return startEdit();
  setPicking(m === 'comment');
}
/** The exhibit's tools, floating over it. */
function barHtml() {
  const isle = (cls, inner, label) => inner ? '<div class="isl ' + cls + '" role="toolbar" aria-label="' + label + '">' + inner + '</div>' : '';
  const fb = state.tab === 'comments';
  return '<div class="isles cv-ui' + (fb ? ' fbon' : '') + '" id="isles">' +
    isle('tl', whereHtml(), 'Version') + isle('tc', showHtml(), 'Show') + (fb ? '' : isle('tr' + (state.edit ? ' dim' : ''), talkHtml(), 'Comments')) + isle('br', viewHtml(), 'View') +
    dockHtml() + (liveDash() && dash.st && !state.edit ? dashNoteHtml() + dashSheetHtml() : '') + '</div>';
}
/** Agent replies in open threads that came in since you last had the comments open. */
let seen = {};
try { seen = JSON.parse(localStorage.getItem('arteffect.seen') || '{}') || {}; } catch {}
function markSeen() {
  if (!state.detail) return;
  const m = {};
  for (const t of state.detail.comments || []) m[t.id] = t.updatedAt || '';
  seen[state.current] = m;
  try { localStorage.setItem('arteffect.seen', JSON.stringify(seen)); } catch {}
}
function newCount() {
  const s = seen[state.current];
  if (!s) { markSeen(); return 0; }
  return (state.detail.comments || []).filter((t) => t.status !== 'resolved' && (s[t.id] || '') < (t.updatedAt || '') && t.messages.length && t.messages[t.messages.length - 1].author.kind === 'agent').length;
}
async function startEdit() {
  if (state.edit || readOnly() || !caps().handEdit) return;
  const here = visit;
  let src;
  try { src = await api('/api/exhibits/' + encodeURIComponent(state.current) + '/source'); }
  catch (err) { if (here === visit) toast('Could not open the source: ' + err.message); return; }
  if (here !== visit || state.edit || state.tab === 'history') return;
  setPicking(false);
  state.edit = { text: src.content, orig: src.content, base: src.version, conflict: null, saving: false, discard: false };
  // A Markdown deck is edited on its slides: typed changes are written back into slides.md.
  if (deckText()) {
    Object.assign(state.edit, { slides: true, edits: {} });
    if (state.view.deck === 'grid') state.view.deck = 'slide';
  }
  // A data exhibit that reads as a table is edited cell by cell (unless Raw is shown).
  if (src.table && state.view.data !== 'raw') initTableEdit(state.edit, src.table);
  if (state.view.md === 'source') state.view.md = 'rendered';
  state.tab = 'preview';
  render();
}
function stopEdit(repaint = true) {
  clearTimeout(draftTimer);
  state.edit = null;
  if (repaint) render();
}
function leaveEditor(repaint = true) {
  const e = state.edit;
  if (!e) return true;
  if (e.saving) { toast('Wait for the save to finish.'); return false; }
  // No native confirm(): the Mac app's WKWebView answers it with false and shows nothing.
  // Like the dock's Cancel, the first try arms "Discard changes?" and a second one discards.
  if (editDirty(e) && !e.discard) {
    e.discard = 'leave';
    repaintBar();
    return false;
  }
  stopEdit(repaint);
  return true;
}
window.addEventListener('beforeunload', (event) => {
  if (!state.edit || !editDirty(state.edit)) return;
  event.preventDefault();
  event.returnValue = true;
});
let draftTimer = null;
function sendDraft() {
  clearTimeout(draftTimer);
  const edit = state.edit;
  draftTimer = setTimeout(() => { if (edit && edit === state.edit) toFrame({ arteffect: 1, type: 'draft', text: edit.text }); }, 250);
}
async function saveEdit(force) {
  const e = state.edit;
  if (!e || e.saving || (!editDirty(e) && !force)) return;
  const baseVersion = force ? e.conflict.latest : e.base;
  const path = e.slides ? 'slide-text' : e.rows ? 'table' : 'source';
  const changes = e.slides ? { edits: Object.values(e.edits).filter((x) => x.text !== x.old) } : e.rows ? { rows: e.rows } : { content: e.text };
  e.saving = true;
  // The request contains a snapshot. Don't let later keystrokes vanish when it completes.
  const surface = $('#grid') || $('#src') || $('#frame');
  surface.inert = true;
  repaintBar();
  try {
    const r = await fetch('/api/exhibits/' + encodeURIComponent(state.current) + '/' + path, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' },
      body: JSON.stringify({ ...changes, baseVersion }),
    });
    const out = await r.json().catch(() => ({}));
    if (state.edit !== e) return;
    if (r.status === 409 && out.latest) {
      e.conflict = { latest: out.latest, content: out.content, table: out.table || null };
      return;
    }
    if (!r.ok || !out.version) throw new Error(out.error || (r.ok ? 'Missing saved version' : r.statusText));
    stopEdit(false);
  } catch (err) {
    if (state.edit === e) toast('Could not save: ' + err.message);
    return;
  } finally {
    e.saving = false;
    surface.inert = false;
    if (state.edit === e) repaintBar();
  }
  toast('Saved as a new version');
  loadList().catch(() => {});
  return select(state.current);
}
// Original row numbers are stable even after a deletion. Count changed cells
// against those originals so typing never has to serialize the entire table.
function initTableEdit(e, table) {
  e.head = table.head;
  e.orig = table.rows.map((cells) => e.head.map((_, c) => cells[c] == null ? '' : String(cells[c])));
  e.rows = e.orig.map((cells, from) => ({ from, cells: cells.slice() }));
  e.changedCells = 0;
  e.removedOriginal = false;
}
function editDirty(e) {
  if (e.slides) return Object.values(e.edits).some((x) => x.text !== x.old);
  if (e.rows) return e.removedOriginal || e.rows.length !== e.orig.length || e.changedCells > 0;
  return e.text !== e.orig;
}
function gridRowHtml(r, i) {
  return '<tr><th scope="row" class="rn">' + (i + 1) + '</th>' + r.cells.map((v, c) =>
    '<td><input data-r="' + i + '" data-c="' + c + '" value="' + esc(v) + '" aria-label="' + esc(state.edit.head[c]) + ', row ' + (i + 1) + '" spellcheck="false"></td>').join('') +
    '<td class="rx"><button class="ib" data-delrow="' + i + '" aria-label="Remove row ' + (i + 1) + '" data-tip="Remove row">' + I.close + '</button></td></tr>';
}
function gridHtml() {
  const e = state.edit;
  const th = e.head.map((h) => '<th scope="col">' + esc(h) + '</th>').join('');
  return '<table><thead><tr><th class="rn"></th>' + th + '<th class="rx"></th></tr></thead><tbody>' + e.rows.map(gridRowHtml).join('') + '</tbody></table>' +
    '<button class="tb addrow" data-addrow>' + J.plus + '<span>Add row</span></button>';
}
function wireGrid() {
  const g = $('#grid');
  const e = state.edit;
  if (!g || !e || !e.rows) return;
  const changed = (was) => {
    const discard = e.discard;
    e.discard = false;
    if (discard || was !== editDirty(e)) repaintBar();
  };
  g.oninput = (ev) => {
    const inp = ev.target;
    if (!inp.matches('input[data-r]')) return;
    const was = editDirty(e);
    const row = e.rows[Number(inp.dataset.r)], c = Number(inp.dataset.c);
    if (row.from != null) {
      const original = e.orig[row.from][c];
      e.changedCells += Number(inp.value !== original) - Number(row.cells[c] !== original);
    }
    row.cells[c] = inp.value;
    changed(was);
  };
  g.onkeydown = (ev) => {
    const inp = ev.target;
    if (!inp.matches('input[data-r]') || ev.key !== 'Enter' || ev.metaKey || ev.ctrlKey) return;
    ev.preventDefault();
    const r = Number(inp.dataset.r) + (ev.shiftKey ? -1 : 1), c = Number(inp.dataset.c);
    const next = g.querySelector('input[data-r="' + r + '"][data-c="' + c + '"]');
    if (next) next.focus();
  };
  g.onclick = (ev) => {
    const b = ev.target.closest('[data-delrow], [data-addrow]');
    if (!b) return;
    const was = editDirty(e), body = g.querySelector('tbody');
    if (b.hasAttribute('data-addrow')) {
      const row = { cells: e.head.map(() => '') };
      e.rows.push(row);
      body.insertAdjacentHTML('beforeend', gridRowHtml(row, e.rows.length - 1));
      body.lastElementChild.querySelector('input')?.focus();
    } else {
      const i = Number(b.dataset.delrow);
      const [removed] = e.rows.splice(i, 1);
      if (removed.from != null) e.removedOriginal = true;
      body.deleteRow(i);
      // Only the following rows' displayed positions changed.
      for (let j = i; j < body.rows.length; j++) {
        const tr = body.rows[j];
        tr.firstElementChild.textContent = j + 1;
        tr.querySelectorAll('input').forEach((inp, c) => {
          inp.dataset.r = j;
          inp.setAttribute('aria-label', e.head[c] + ', row ' + (j + 1));
        });
        const del = tr.querySelector('[data-delrow]');
        del.dataset.delrow = j;
        del.setAttribute('aria-label', 'Remove row ' + (j + 1));
      }
    }
    changed(was);
  };
}
function wireEditor() {
  if (state.edit && state.edit.rows) return wireGrid();
  if (state.edit && state.edit.slides) return;
  const ta = $('#src');
  if (!ta || !state.edit) return;
  ta.value = state.edit.text;
  ta.oninput = () => {
    const was = state.edit.text !== state.edit.orig;
    state.edit.text = ta.value;
    const armed = state.edit.discard;
    state.edit.discard = false;
    // Typing disarms "Discard changes?": the dock has to say so too.
    if (armed || was !== (state.edit.text !== state.edit.orig)) repaintBar();
    sendDraft();
  };
  ta.onkeydown = (e) => {
    if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.oninput(); }
  };
  const f = $('#frame');
  if (f) f.onload = () => { if (state.edit && state.edit.text !== state.edit.orig) sendDraft(); };
  ta.focus();
}
function versionsMenu() {
  const d = state.detail;
  const shown = state.version || d.version;
  return '<div class="menu l wide" role="menu">' + d.history.slice(0, 8).map((h, i) => '<button role="menuitemradio" aria-checked="' + (h.version === shown) + '" data-ver="' + h.version + '"><span>v' + (d.history.length - i) + ' · ' + esc(h.summary) + '</span><span class="k">' + [esc(ago(h.date)), whoHtml(h)].filter(Boolean).join(' · ') + '</span></button>').join('') +
    '<div class="msep"></div><button role="menuitem" data-history><span>' + (state.tab === 'history' ? 'Back to the exhibit' : 'Compare and restore versions') + '</span></button>' +
    (madeIn() ? '<div class="msep"></div><button role="menuitem" data-moverepo><span>Move into ' + esc(repoName(madeIn())) + '</span><span class="k">exhibits/</span></button>' : '') + '</div>';
}
/** For a home-store exhibit made from a repo in the library: that repo. */
function madeIn() {
  const a = state.exhibits.find((x) => x.id === state.current);
  return a && !a.repo && a.madeIn ? a.madeIn : null;
}
async function moveIntoRepo() {
  const repo = madeIn();
  if (!repo) return;
  try {
    await post('/api/exhibits/' + encodeURIComponent(state.current) + '/move', { repo });
    toast('Moved into ' + repoName(repo) + '/exhibits. Commit it with your code.');
    await loadList();
    await select(state.current);
  } catch (e) { toast('Could not move it: ' + e.message); }
}
function wireBar() {
  const bar = $('#isles');
  if (!bar) return;
  bar.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
  bar.querySelectorAll('[data-zc]').forEach((b) => (b.onclick = () => zoomCmd(b.dataset.zc)));
  bar.querySelectorAll('[data-nhide]').forEach((b) => (b.onclick = () => { cv.nhide = !cv.nhide; if (cv.nhide) { commitNote(); cv.nsel = null; } paintNotes(); }));
  if (isCanvas() && state.detail.canvas) paintNoteEye(cv.nl && cv.nl.ex === state.current ? cv.nl.local.length : (currentPage().notes || []).length);
  bar.querySelectorAll('[data-menu]').forEach((b) => (b.onclick = () => { cv.menu = cv.menu === b.dataset.menu ? null : b.dataset.menu; paintMenus(); }));
  bar.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  bar.querySelectorAll('[data-opt]').forEach((b) => (b.onclick = () => setView(b.dataset.opt, b.dataset.val)));
  bar.querySelectorAll('[data-refresh]').forEach((b) => (b.onclick = () => requestRefresh(b)));
  bar.querySelectorAll('[data-present]').forEach((b) => (b.onclick = () => setPresenting(true)));
  bar.querySelectorAll('[data-reload]').forEach((b) => (b.onclick = () => { const f = $('#frame'); if (f) f.src = f.src; }));
  bar.querySelectorAll('[data-fit]').forEach((b) => (b.onclick = () => toFrame({ type: 'cad', fit: true })));
  bar.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = startEdit));
  bar.querySelectorAll('[data-edsave]').forEach((b) => (b.onclick = () => saveEdit(false)));
  bar.querySelectorAll('[data-edkeep]').forEach((b) => (b.onclick = () => saveEdit(true)));
  bar.querySelectorAll('[data-edtheirs]').forEach((b) => (b.onclick = () => {
    const e = state.edit;
    if (e.slides) { stopEdit(false); return select(state.current); }
    if (e.rows && e.conflict.table) initTableEdit(e, e.conflict.table);
    else { e.rows = null; e.text = e.orig = e.conflict.content; }
    e.base = e.conflict.latest; e.conflict = null; render();
  }));
  bar.querySelectorAll('[data-edcancel]').forEach((b) => (b.onclick = () => {
    const e = state.edit;
    if (editDirty(e) && !e.discard) { e.discard = true; return repaintBar(); }
    stopEdit();
  }));
  bar.querySelectorAll('[data-fitview]').forEach((b) => (b.onclick = () => toFrame({ type: 'view', fit: true })));
  bar.querySelectorAll('[data-actual]').forEach((b) => (b.onclick = () => toFrame({ type: 'view', actual: true })));
  paintPdfPages();
  bar.querySelectorAll('[data-zoom]').forEach((b) => (b.onclick = () => toFrame({ type: 'view', zoom: Number(b.dataset.zoom) })));
}
function toFrame(msg) {
  const f = $('#frame');
  if (f && f.contentWindow) f.contentWindow.postMessage(msg, '*');
}
function setView(key, val) {
  if (key === 'bg') state.bgChosen = true;
  if (state.view[key] === val) return;
  state.view[key] = val;
  if ((key === 'shade' || key === 'cbg') && state.detail.manifest.type === 'cad' && !codeShown()) {
    document.querySelectorAll('[data-opt="' + key + '"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.val === val)));
    return toFrame({ type: 'cad', shade: state.view.shade, bg: state.view.cbg });
  }
  if (key === 'deck' && val !== 'source' && state.detail.manifest.type === 'slides' && $('#frame') && !/view=source/.test($('#frame').src)) {
    if (state.tab !== 'preview') return render();
    toFrame({ type: 'deck', mode: val });
    return repaintBar();
  }
  if (key !== 'width') return render();
  document.querySelectorAll('[data-opt="width"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.val === val)));
  const stage = $('.stage');
  if (stage) stage.className = 'stage sheet w-' + val;
  if (state.pick) paintPick();
}
/** Repaints the bar in place, leaving the exhibit frame alone. */
function repaintBar() {
  dashSync();
  const bar = $('#isles');
  if (!bar) return;
  bar.outerHTML = barHtml();
  wireBar();
  wireCommon();
  paintMenus();
  if ($('#cv')) applyTransform();
}

function render() {
  const d = state.detail;
  const m = d.manifest;
  const canvas = isCanvas() && state.tab !== 'history';
  if (canvas) {
    $('#main').innerHTML = '<div class="card">' + canvasHtml() + '</div>';
    mountCanvas();
  } else {
    if (state.tab === 'history') state.picking = false;
    if (writing()) { pwReset(); state.picking = false; }
    $('#main').innerHTML = '<div class="card">' +
      '<div class="body' + (state.tab === 'history' ? ' hist' : '') + (state.tab === 'comments' ? ' fbon' : '') + '" id="body">' + (state.tab === 'history'
        ? '<ul class="versions" id="versions"></ul><div class="diffpane" id="diffpane"></div>'
        : state.edit && state.edit.slides
        ? '<div class="stage w-desktop"><iframe class="page" id="frame" title="' + esc(m.name) + '" sandbox="allow-scripts allow-popups allow-forms" src="' + frameSrc() + frameQuery() + '&textedit=1"></iframe></div>'
        : state.edit && state.edit.rows
        ? '<div class="editor"><div class="grid" id="grid">' + gridHtml() + '</div></div>'
        : state.edit
        ? '<div class="editor"><textarea id="src" spellcheck="false" aria-label="' + esc(m.entry) + ' source"></textarea><div class="stage w-desktop"><iframe class="page" id="frame" title="Preview" sandbox="allow-scripts allow-popups allow-forms" src="' + frameSrc() + frameQuery() + '&edit=1"></iframe></div></div>'
        : '<div class="stage' + (onSheet() ? ' sheet' : '') + ' w-' + (m.type === 'html' || (m.type === 'react' && state.view.md !== 'source') ? state.view.width : 'desktop') + '"><iframe class="page" id="frame" title="' + esc(m.name) + '" sandbox="allow-scripts allow-popups allow-forms" src="' + frameSrc() + frameQuery() + '"></iframe></div><div id="ppop"></div>' + (state.tab === 'comments' ? fbHtml() : '')) +
      barHtml() + '</div></div>';
    dashSync();
    wireEditor();
    if (state.tab === 'history') renderHistory();
    if (state.tab === 'comments') paintFeedback();
    paintMenus();
  }
  wireBar();
  paintTabs();
  wireCommon();
  writeHash();
}

function wireCommon() {
  document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => go(b.dataset.tab)));
  document.querySelectorAll('[data-latest]').forEach((b) => (b.onclick = () => viewVersion(null)));
}
function setPicking(on) {
  // On a page you type into, you comment by dragging across text instead.
  if (on && writing()) return;
  state.picking = on;
  if (!on) closePick();
  paintDock();
  syncInspect();
}
function closePick() {
  const had = state.pick;
  state.pick = null;
  const f = $('#frame');
  if (had && had.anchor && had.anchor.region && f && f.contentWindow) f.contentWindow.postMessage({ arteffect: 1, type: 'unpick' }, '*');
  const host = $('#ppop');
  if (host) host.innerHTML = '';
}
function focusRegion(rg) {
  const f = $('#frame');
  if (f && f.contentWindow) f.contentWindow.postMessage({ arteffect: 1, type: 'focus', region: rg }, '*');
}
function paintPick() {
  const host = $('#ppop');
  const frame = $('#frame');
  if (!host || !frame || !state.pick) return;
  const body = $('#body').getBoundingClientRect();
  const r = frame.getBoundingClientRect();
  // A pin or box on an image or PDF says where on screen it was made; other picks are at their anchor.
  const at = state.pick.at || state.pick.anchor;
  const x = r.left - body.left + at.x * r.width;
  const y = r.top - body.top + at.y * r.height;
  host.innerHTML = '<div class="cv-pop pv-pop" role="dialog" aria-label="Comment">' + sayHtml('pick', 'Add a comment') + '</div>';
  const pop = host.firstChild;
  pop.style.left = Math.max(8, Math.min(body.width - 272, x + 12)) + 'px';
  pop.style.top = Math.max(8, Math.min(body.height - pop.offsetHeight - 8, y + 12)) + 'px';
  wireSay(host);
  host.querySelector('[data-say]').focus({ preventScroll: true });
}
function go(tab) {
  if (tab === 'history') flushPage();
  const was = state.tab;
  state.tab = tab;
  if (tab !== 'comments' && cv.pop && cv.pop.thread) cv.pop = null;
  // Opening or closing the comments panel happens in place: rebuilding the page would reload the exhibit.
  const panel = (was === 'preview' && tab === 'comments') || (was === 'comments' && tab === 'preview');
  if (panel && swapComments(tab === 'comments')) return;
  render();
}
/** Slides the comments panel in or out over the exhibit, leaving its frame (and its scroll, state and boards) alone. */
function swapComments(open) {
  const host = isCanvas() ? $('#cv') : !state.edit && $('#body');
  if (!host || !$('#isles') || (!isCanvas() && !$('#ppop'))) return false;
  const stale = $('#fb');
  if (stale) stale.remove();
  host.querySelectorAll('.fb.out').forEach((n) => n.remove());
  if (open) {
    if (isCanvas()) host.insertAdjacentHTML('beforeend', fbHtml());
    else $('#ppop').insertAdjacentHTML('afterend', fbHtml());
  } else if (stale) {
    // Keep the closing panel on screen just long enough to slip out, under a name nothing else looks for.
    stale.removeAttribute('id');
    stale.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    stale.classList.add('out');
    host.appendChild(stale);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => stale.remove(), still ? 0 : 220);
  }
  if (!isCanvas()) host.classList.toggle('fbon', open);
  repaintBar();
  // The new bar starts where the old one was, then glides to its new edge with the exhibit.
  const isles = $('#isles');
  isles.classList.toggle('fbon', !open);
  void isles.offsetWidth;
  isles.classList.toggle('fbon', open);
  if (!open) { const tr = isles.querySelector('.isl.tr'); if (tr) tr.classList.add('enter'); }
  if (open) paintFeedback();
  else sendPins();
  if (isCanvas()) { paintPins(); paintPop(); }
  writeHash();
  return true;
}
async function viewVersion(v) {
  return select(state.current, v && v !== state.detail.version ? v : null);
}

async function renderHistory() {
  const d = state.detail;
  $('#versions').innerHTML = d.history.map((h, i) => {
    return '<li><button data-v="' + h.version + '" aria-current="' + (h.version === state.diffFor) + '"><span class="name">' + esc(h.summary) + '</span><span class="meta">' + [whoHtml(h), i === 0 ? 'latest' : '', esc(ago(h.date))].filter(Boolean).join(' · ') + '</span></button></li>';
  }).join('');
  $('#versions').querySelectorAll('button').forEach((b) => (b.onclick = () => { state.diffFor = b.dataset.v; renderHistory(); }));
  const i = d.history.findIndex((h) => h.version === state.diffFor);
  const h = d.history[i];
  const prev = d.history[i + 1];
  const pane = $('#diffpane');
  const shown = state.version || d.version;
  pane.innerHTML = '<div class="diffhead"><span class="name">' + esc(h ? h.summary : '') + '</span>' + (h && (h.model || h.task) ? '<span class="task">' + esc([h.model, h.task].filter(Boolean).join(' · ')) + '</span>' : '') +
    '<span style="flex:1"></span>' + (h && h.version !== shown ? '<button class="btn" data-view="' + h.version + '">' + (h.version === d.version ? 'View latest' : 'View this version') + '</button>' : '') + '</div><pre class="diff" id="diff"></pre>';
  pane.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => viewVersion(b.dataset.view)));
  const out = $('#diff');
  if (!prev) { out.innerHTML = '<span class="h">First version: nothing to compare against.</span>'; return; }
  out.textContent = 'Loading…';
  const { diff } = await api('/api/exhibits/' + encodeURIComponent(state.current) + '/diff?from=' + prev.version + '&to=' + state.diffFor);
  out.innerHTML = diff.split('\\n').filter((l) => !/^(index |--- |\\+\\+\\+ |new file mode|deleted file mode)/.test(l)).map((l) => {
    const cls = l.startsWith('diff --git') ? 'f' : l.startsWith('@@') ? 'h' : l.startsWith('+') ? 'a' : l.startsWith('-') ? 'd' : '';
    const text = l.startsWith('diff --git') ? l.replace(/^diff --git a\\/exhibits\\/[^/]+\\/(\\S+).*$/, '$1') : l;
    return '<span class="' + cls + '">' + (esc(text) || ' ') + '</span>';
  }).join('') || '<span>No differences.</span>';
}

// ---- comments (all types) ---------------------------------------------------------
function threads(which) {
  const all = state.detail.comments || [];
  return which === 'done' ? all.filter((t) => t.status === 'resolved') : all.filter((t) => t.status !== 'resolved');
}
/** Comment types: a plain comment (the default, and every older thread) shows no tag. */
const CTYPES = [['comment', 'Comment'], ['question', 'Question'], ['fix', 'Fix'], ['proposal', 'Proposal'], ['approve', 'Approval'], ['data-change', 'Data change']];
/** The thread's type when it is known and versioned ("proposal@1"); anything else is a plain comment, never a guess. */
/** One small icon per comment type, for the icon-only type picker. */
const TYICON = {
  comment: sv('<path d="M5 5.5h14a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1H10l-4.5 3.5V16H5a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1z"/>', 15),
  question: sv('<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2-2.4 3.5"/><path d="M12 17h.01"/>', 15),
  fix: sv('<path d="M14.5 5.5a4 4 0 0 0-5 5L4.5 15.5a1.4 1.4 0 0 0 2 2l5-5a4 4 0 0 0 5-5l-2.3 2.3-2-.5-.5-2z"/>', 15),
  proposal: sv('<path d="M5 8h6M8 5v6"/><path d="M13 16h6"/><path d="M17 5L7 19"/>', 15),
  approve: sv('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 15),
  'data-change': sv('<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 10h16M10 10v9"/>', 15),
};
function ctype(t) { return t.type && t.schema === t.type + '@1' && CTYPES.some((x) => x[0] === t.type) ? t.type : 'comment'; }
function ctypeLabel(t) { const x = CTYPES.find((y) => y[0] === ctype(t)); return x ? x[1] : 'Comment'; }
function byAgent(t) { return t.messages[0].author.kind === 'agent'; }
/** An agent's proposal, question or sign-off request that a person still has to approve or reject. */
function askingYou(t) { const k = ctype(t); return byAgent(t) && !t.decision && t.status !== 'resolved' && (['proposal', 'question', 'approve', 'data-change'].includes(k) || (k === 'fix' && !!t.proposal)); }
function tagsHtml(t) {
  const out = [];
  if (ctype(t) !== 'comment') out.push('<span class="tag">' + esc(ctypeLabel(t)) + '</span>');
  if (t.severity) out.push('<span class="tag sev ' + esc(t.severity) + '">' + esc(t.severity.charAt(0).toUpperCase() + t.severity.slice(1)) + '</span>');
  if (t.decision) out.push('<span class="tag ' + (t.decision.outcome === 'approved' ? 'ok' : 'no') + '">' + (t.decision.outcome === 'approved' ? 'Approved' : 'Rejected') + '</span>');
  else if (askingYou(t)) out.push('<span class="tag ask">Needs you</span>');
  return out.length ? '<span class="tags">' + out.join('') + '</span>' : '';
}
/** The exact edit a proposal would make: the file, the text it replaces and the new text. */
function proposalHtml(t) {
  const p = t.proposal;
  if (!p || ctype(t) === 'comment') return '';
  return '<div class="prop" aria-label="Proposed edit"><div class="pf">' + esc(p.path) + (p.replaceAll ? ' · every match' : '') + (t.target ? ' · ' + esc(t.target) : '') + '</div>' +
    '<pre class="d" aria-label="Removes">' + esc(p.oldText) + '</pre><pre class="a" aria-label="Adds">' + esc(p.newText) + '</pre></div>';
}
function decideHtml(t, left) {
  if (readOnly() || !askingYou(t)) return '';
  const q = t.proposal ? 'Approving saves this edit as a new version.' : ctype(t) === 'question' ? 'Approve or reject, or reply with an answer.' : '';
  return (q ? '<p class="dq">' + q + '</p>' : '') + '<div class="decide">' + (left || '') + '<span class="sp"></span>' +
    '<button class="btn" data-decide="reject" data-t="' + t.id + '">Reject</button><button class="btn pri" data-decide="approve" data-t="' + t.id + '">Approve</button></div>';
}
function wireDecide(root) {
  root.querySelectorAll('[data-decide]').forEach((b) => (b.onclick = () => decide(b.dataset.t, b.dataset.decide, b)));
}
async function decide(id, outcome, btn) {
  const box = document.querySelector('[data-say="' + id + '"]');
  const note = box && box.value.trim() ? box.value.trim() : undefined;
  if (btn) btn.closest('.decide').querySelectorAll('button').forEach((x) => (x.disabled = true));
  try {
    const out = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/comments/' + id + '/decide', note ? { outcome, body: note } : { outcome });
    if (box) { box.value = ''; box.oninput && box.oninput(); }
    toast(outcome === 'reject' ? 'Rejected. The agent has been told.' : out.version ? 'Approved and saved as a new version' : 'Approved. The agent has been told.');
  } catch (e) {
    if (btn) btn.closest('.decide').querySelectorAll('button').forEach((x) => (x.disabled = false));
    return toast(e.message);
  }
  refresh([]);
}
/** Which agent wrote this, from its provenance name ("claude-code", "Claude Code 2.1", "codex-cli"...). */
const AGENTS = [
  { kind: 'claude-code', name: 'Claude Code', re: /claude|anthropic/i },
  { kind: 'codex', name: 'Codex', re: /codex|openai|gpt/i },
  { kind: 'cursor', name: 'Cursor', re: /cursor/i },
  { kind: 'opencode', name: 'OpenCode', re: /opencode/i },
];
function agentOf(name) { return AGENTS.find((a) => a.re.test(name || '')) || null; }
function agentLabel(n) { const a = agentOf(n); return a ? a.name : !n || n === 'cli' || n === 'mcp' || n === 'agent' ? 'Agent' : n; }
function authorName(au) { return au.kind === 'agent' ? agentLabel(au.name) : au.name; }
/** A person gets their initial; an agent gets its own mark, or a generic one when it is unknown. */
function avatarHtml(au) {
  if (au.kind === 'agent') {
    const a = agentOf(au.name);
    return '<span class="av av-agent" title="' + esc(au.name) + '">' + (a ? '<img src="' + LOGO(a.kind) + '" alt="">' : I.spark) + '</span>';
  }
  return '<span class="av av-person">' + esc((au.name || '?').charAt(0).toUpperCase()) + '</span>';
}
function boardName(id) {
  for (const p of (state.detail.canvas || { pages: [] }).pages) for (const b of p.artboards) if (b.id === id) return b.name;
  return id;
}
/** Where a thread stands, in one word, when it needs saying: the agent asks you something,
 * is working on it, or says it's done and it's yours to check. Resolved threads say nothing. */
const TC_WORD = { ask: 'Needs you', work: 'Working', done: 'Ready to check' };
function threadState(t) {
  if (t.status === 'resolved') return '';
  const p = t.progress, sh = p && progressShell(p);
  if (askingYou(t) || shellAsks(p, sh)) return 'ask';
  if ((isCanvas() && planFor(t.id)) || (p && ['picked', 'working', 'replying'].includes(p.state))) return 'work';
  if (t.status === 'addressed') return 'done';
  // An agent's last word on an open thread is a question back to you.
  const last = t.messages[t.messages.length - 1];
  return t.messages.length > 1 && last.author.kind === 'agent' && !(p && p.state === 'waiting') ? 'ask' : '';
}
/** Where a thread is, for the list (on the page the outline already says it): the element, then the board or page. */
function threadWhere(t) {
  const a = t.anchor || {};
  const el = a.element && a.element.quote && a.element.quote.exact ? '“' + a.element.quote.exact.replace(/\\s+/g, ' ').trim().slice(0, 46) + '”' : a.element ? (a.element.text ? a.element.text.replace(/\\s+/g, ' ').trim().slice(0, 48) : a.element.tag) : '';
  const board = a.image ? 'On ' + imageLabel(a.image) : a.at ? (a.near ? 'Near ' + boardName(a.near) : 'On the canvas') : a.artboard ? boardName(a.artboard) : a.model ? modelPlace(a.model) : a.region ? regionPlace(a.region) : a.page && isDeck() ? 'Slide ' + a.page : '';
  return el ? { main: el, sub: board } : { main: board, sub: '' };
}
/** The pin a thread has on the page, small: the author's initial or the agent's mark, in the thread's color. */
function miniPin(t) {
  const au = t.messages[0].author, ag = au.kind === 'agent' ? agentOf(au.name) : null;
  const st = threadState(t);
  return '<span class="tc-pin ' + (st === 'ask' ? 'ask' : t.status) + '" aria-hidden="true">' + (ag ? '<img src="' + LOGO(ag.kind) + '" alt="">' : esc(authorName(au).charAt(0).toUpperCase())) + '</span>';
}
/** Resolve as a check mark, top right; a resolved thread gets Reopen there instead. Quiet while the agent works. */
function stateButton(t) {
  if (readOnly()) return '';
  return t.status === 'resolved'
    ? '<button class="ib" data-status="open" data-t="' + t.id + '" aria-label="Reopen" title="Reopen">' + I.undo + '</button>'
    : '<button class="ib tc-ok" data-status="resolved" data-t="' + t.id + '" aria-label="Resolve" title="Resolve"' + (threadState(t) === 'work' ? ' disabled' : '') + '>' + I.check + '</button>';
}
function cardHead(t, onPage) {
  const st = threadState(t);
  return '<div class="tc-h">' + (onPage ? '' : miniPin(t) + '<span class="tc-wh">' + esc(threadWhere(t).main || ctypeLabel(t)) + (threadWhere(t).sub ? '<i>' + esc(threadWhere(t).sub) + '</i>' : '') + '</span>') +
    (st ? '<span class="tc-sw ' + st + '">' + TC_WORD[st] + '</span>' : '') +
    '<span class="tc-tools">' + stateButton(t) + (onPage ? '<button class="ib" data-closepop aria-label="Close" title="Close (Esc)">' + I.close + '</button>' : '') + '</span></div>';
}
/** Type, severity and decision tags; "Needs you" is already the status word. */
function cardTags(t) {
  const h = tagsHtml(t).replace('<span class="tag ask">Needs you</span>', '');
  return h === '<span class="tags"></span>' || !h ? '' : '<div class="tc-tags">' + h + '</div>';
}
/** How a resolved thread ended, in a calm green line. */
function cardEnd(t) {
  if (t.status !== 'resolved') return '';
  const r = t.resolved;
  const who = r && r.by ? (r.by.kind === 'agent' ? agentLabel(r.by.name) : r.by.name === state.me ? 'you' : r.by.name) : '';
  const at = (r && r.at) || t.updatedAt;
  return '<div class="tc-end">' + I.check + 'Resolved' + (who ? ' by ' + esc(who) : '') + (at ? '<time datetime="' + esc(at) + '" title="' + esc(new Date(at).toLocaleString()) + '">' + ago(at) + '</time>' : '') + '</div>';
}
/** One thread as a card. On the page it drops the where line (the outline already says it) and adds Close. */
function cardHtml(t, o) {
  const reply = !readOnly() && t.status !== 'resolved' && o.reply;
  return cardHead(t, o.onPage) + cardTags(t) + '<div class="tc-th thread">' + msgsHtml(t, 0, o.seen) + proposalHtml(t) + '</div>' + planRow(t) + cardEnd(t) +
    (reply ? sayHtml(t.id, threadState(t) === 'ask' ? 'Answer ' + answerWho(t) : 'Reply, or ask for another change') : '') + (o.decide === false ? '' : decideHtml(t));
}
/** Who a reply answers: the agent that spoke last, else the one asking in its shell. */
function answerWho(t) {
  const last = lastAgent(t);
  if (last) return agentLabel(last);
  const p = t.progress, sh = p && progressShell(p);
  return shellAsks(p, sh) ? askerName(p, sh) : 'the agent';
}
function lastAgent(t) { for (let i = t.messages.length - 1; i >= 0; i--) if (t.messages[i].author.kind === 'agent') return t.messages[i].author.name; return ''; }
/** Where an agent is with this comment: waiting, picked up, working (a live heartbeat), or changed. */
function progressHtml(t) {
  const p = t.progress;
  if (!p) return '';
  // The latest agent reply already says what changed, so a stale "changed" line adds nothing.
  const last = t.messages[t.messages.length - 1];
  if (p.state === 'changed' && last.author.kind === 'agent' && p.at && last.at >= p.at) return '';
  const who = agentLabel(p.agent);
  const sh = progressShell(p);
  const asks = shellAsks(p, sh);
  const word = asks ? 'Has a question' : progressWord(p.state);
  const text = p.state === 'waiting' && !asks ? waitingWord(p) + (sh ? ' · in “' + sh.title + '”' : '') : (asks ? askerName(p, sh) : who) + ' · ' + word + (p.state === 'working' && p.note && !asks ? ': ' + p.note : '') + (sh ? ' · in “' + sh.title + '”' : '');
  return '<span class="prog ' + (asks ? 'asks' : p.state) + '" title="' + esc(text) + '"><i></i><span>' + esc(text) + '</span></span>';
}
/** Who asks, by name: the agent on the comment, else the one in its shell. */
function askerName(p, sh) { return p.agent ? agentLabel(p.agent) : sh && sh.agent ? agentLabel(sh.agent) : 'The comment agent'; }
/** The agent waits on the person in its shell, about this comment: one that took it, or the
 * comment agent on this exhibit, stopped at a question before it could take it (its shell's
 * "Needs you", e.g. Claude Code's "Do you trust this folder?"). */
function shellAsks(p, sh) {
  return !!(sh && sh.asks) && (p.state !== 'waiting' || !!(p.commentAgent && p.commentAgent.state === 'on'));
}
/** The app's shell the agent works in, while it's open: its name, and whether the agent waits on the person there. */
function progressShell(p) {
  // A comment waiting for the comment agent shows its shell too, so you can watch it get there.
  const pane = p && p.state === 'waiting' ? (p.commentAgent ? p.commentAgent.pane : null) : p ? p.pane : null;
  if (!Number.isInteger(pane)) return null;
  const t = termBy(pane);
  if (!t) return null;
  return { pane: t.pane, title: t.title || 'shell', agent: (t.agent && t.agent.name) || '', asks: !!(t.agent && t.status && t.status.state === 'waiting'), canShow: WORKBENCH };
}
/** Show: the workbench switches to the agent's shell. */
function showShellButton(sh) {
  return sh && sh.canShow ? '<button class="pf-x" type="button" data-showpane="' + Number(sh.pane) + '" title="Show “' + esc(sh.title) + '”">Show</button>' : '';
}
/** "Waiting for OpenCode" when the comment @mentions agents, else "Waiting for an agent". */
function waitingWord(p) {
  const ca = p.commentAgent;
  // The running agent stopped at a question: say that, it is what the comment waits on.
  if (ca && ca.asking) return ca.state === 'on' ? ca.asking + ' needs you in its shell first' : 'Waiting: ' + ca.asking + ' needs you in its shell first';
  if (ca) return ca.state === 'on' ? 'With the comment agent' : ca.state === 'queued' ? 'Next for the comment agent, after “' + ca.after + '”' : 'Starting the comment agent';
  return p.for && p.for.length ? 'Waiting for ' + p.for.map(agentLabel).join(' or ') : progressWord('waiting');
}
function progressWord(state) {
  return state === 'waiting' ? 'Waiting for an agent' : state === 'picked' ? 'Picked up' : state === 'working' ? 'Working' : 'Replying';
}
/** The popover's progress row: the agent's mark, one word, and the agent's note under it. */
function progressRow(t) {
  if (!progressHtml(t)) return '';
  const p = t.progress;
  const sh = progressShell(p);
  const asks = shellAsks(p, sh);
  const av = p.state === 'waiting' && !asks ? '<span class="av av-wait" aria-hidden="true"></span>' : avatarHtml({ kind: 'agent', name: p.agent || (sh && sh.agent) || '' });
  const where = sh ? 'In “' + sh.title + '”' + (asks ? ': answer it there' : '') : '';
  const lines = [p.state === 'working' && p.note && !asks ? p.note : '', where].filter(Boolean);
  const note = lines.map((l) => '<span class="pg-note">' + esc(l) + '</span>').join('');
  const word = asks ? askerName(p, sh) + ' has a question' : p.state === 'waiting' ? waitingWord(p) : progressWord(p.state);
  return '<div class="pg ' + (asks ? 'asks' : p.state) + '" role="status">' + av + '<div class="pgb"><span class="st">' + esc(word) + '</span>' + note + '</div>' + showShellButton(sh) + '</div>';
}
/** The progress row, plus the plan's count and Stop while an agent is drafting new artboards for this comment. */
function planRow(t) {
  const pl = isCanvas() ? lastPlanFor(t.id) : null;
  if (pl && pl.status === 'stopped' && !(t.progress && t.progress.at && t.progress.at > pl.updatedAt)) {
    const kept = pl.frames.filter((f) => f.status === 'ready').length;
    return '<div class="pg" role="status">' + avatarHtml({ kind: 'agent', name: pl.agent }) + '<div class="pgb"><span class="st">Stopped</span><span class="pg-note">Kept ' + kept + ' of ' + pl.frames.length + '</span></div>' + (readOnly() ? '' : '<button class="pf-x" type="button" data-resumeplan="' + esc(pl.id) + '">Undo</button>') + '</div>';
  }
  if (!pl || pl.status !== 'open') return progressRow(t);
  const s = planStatus(pl);
  const stop = readOnly() ? '' : '<button class="pf-x" type="button" data-stopplan="' + esc(pl.id) + '">Stop</button>';
  return '<div class="pg working" role="status">' + avatarHtml({ kind: 'agent', name: pl.agent }) + '<div class="pgb"><span class="st">' + esc(s.text) + '</span>' + (pl.summary ? '<span class="pg-note">' + esc(pl.summary) + '</span>' : '') + '</div>' + stop + '</div>';
}
/** Long comments the person unfolded, by thread id + message index. */
const unfolded = new Set();
/** Any long comment folds, a person's or an agent's, and always with Show more. */
function isLong(m) { return m.body.length > 280 || m.body.split('\\n').length > 6; }
function msgsHtml(t, from, arriveFrom) {
  const last = t.messages.length - 1;
  return t.messages.slice(from).map((m, j) => {
    const i = from + j, prev = t.messages[i - 1];
    const cont = prev && prev.author.kind === m.author.kind && prev.author.name === m.author.name;
    const key = t.id + ':' + i, long = isLong(m), open = unfolded.has(key);
    return '<div class="msg by-' + m.author.kind + (i === 0 ? ' lead' : '') + (i === last && i > 0 ? ' last' : '') + (cont ? ' cont' : '') + (arriveFrom != null && i >= arriveFrom ? ' arrive' : '') + '">' + avatarHtml(m.author) +
      '<div class="mb"><div class="mh"><b>' + esc(authorName(m.author)) + '</b><time datetime="' + esc(m.at) + '" title="' + esc(new Date(m.at).toLocaleString()) + '">' + ago(m.at) + '</time></div>' +
      '<div class="mt' + (long && !open ? ' fold' : '') + '">' + withMentions(commentMarkdown(m.body)) + '</div>' +
      (long ? '<button class="more" data-more="' + esc(key) + '" aria-expanded="' + open + '">' + (open ? 'Show less' : 'Show more') + '</button>' : '') + shotsHtml(t, i) + '</div></div>';
  }).join('');
}
/** Pictures a message carries (shots: {before, after}, served by the viewer). A reply with an
 * after shows it against the last before in the thread, as a compare you drag; Before and
 * After sit under the picture so the small crop stays clear. */
const shotUrl = (u) => typeof u === 'string' && /^\\/api\\/exhibits\\/[a-z0-9-]+\\/shots\\/[\\w.-]+$/.test(u) ? u : '';
function shotsHtml(t, i) {
  const sh = t.messages[i].shots;
  if (!sh) return '';
  const after = shotUrl(sh.after);
  if (!after) return '';
  let before = '';
  for (let k = i; k >= 0 && !before; k--) before = shotUrl(t.messages[k].shots && t.messages[k].shots.before);
  if (!before) return '<img class="tc-shot" src="' + esc(after) + '" alt="After">';
  return '<div class="tc-cmp" data-cmp><img src="' + esc(before) + '" alt="Before"><div class="tc-after"><img src="' + esc(after) + '" alt="After"></div><div class="tc-bar"></div></div><div class="tc-cmpl"><span>Before</span><span>After</span></div>';
}
/** Drag across a compare to move the line between before and after. */
function wireCompare(root) {
  root.querySelectorAll('[data-cmp]').forEach((c) => (c.onpointerdown = (e) => {
    e.preventDefault();
    const cut = (ev) => { const r = c.getBoundingClientRect(); c.style.setProperty('--cut', Math.max(0, Math.min(100, ((ev.clientX - r.left) / r.width) * 100)) + '%'); };
    cut(e);
    try { c.setPointerCapture(e.pointerId); } catch {}
    c.onpointermove = cut;
    c.onpointerup = c.onpointercancel = () => { c.onpointermove = null; };
  }));
}
const MENTION_RE = /(^|[^\\w@])@(claude[ -]?code|claude|codex|cursor|open[ -]?code)(?![\\w-])/gi;
/** Marks @mentions of agents in escaped comment text. */
function withMentions(html) { return html.replace(MENTION_RE, (_, pre, name) => pre + '<span class="at-agent">@' + name + '</span>'); }
function wireMore(root, repaint) {
  root.querySelectorAll('[data-more]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.more;
    if (unfolded.has(k)) unfolded.delete(k); else unfolded.add(k);
    repaint();
  }));
}
function sayHtml(id, placeholder) {
  // New comments can carry a type; it defaults to a plain comment and never has to be picked.
  const typed = id === 'new' || id === 'pick';
  const picker = typed ? '<span class="ty" title="Type: Comment">' + TYICON.comment + '<select data-ty="' + id + '" aria-label="Comment type: Comment">' + CTYPES.map((x) => '<option value="' + x[0] + '">' + x[1] + '</option>').join('') + '</select></span>' : '';
  return '<div class="say"><label class="sr" for="say-' + id + '">' + placeholder + '</label><textarea id="say-' + id + '" rows="1" data-say="' + id + '" placeholder="' + placeholder + '" autocomplete="off"></textarea>' + picker + '<button class="send" data-send="' + id + '" aria-label="Send" title="Send (Enter)" disabled>' + I.up + '</button></div>';
}
function fbHtml() {
  return '<aside class="fb" id="fb" aria-label="Comments"><header><h2>Comments</h2><div class="seg sm" role="group"><button data-show="open" aria-pressed="' + (state.fbShow === 'open') + '">Open<span class="n"></span></button><button data-show="done" aria-pressed="' + (state.fbShow === 'done') + '">Resolved<span class="n"></span></button></div>' +
    '<button class="ib" data-closefb aria-label="Close comments" title="Close" style="width:28px;height:28px">' + I.close + '</button>' +
    '</header><div class="fbf" id="fbf" role="group" aria-label="Filter by type" hidden></div><ul id="fblist"></ul>' + (isCanvas() || readOnly() ? '' : '<div class="compose">' + sayHtml('new', 'Comment for the agent') + '</div>') + '</aside>';
}
function paintFeedback() {
  sendPins();
  const list = $('#fblist');
  if (!list) return;
  markSeen();
  paintFilter();
  const ts = threads(state.fbShow).filter((t) => state.fbType === 'all' || (state.fbType === 'ask' ? askingYou(t) : ctype(t) === state.fbType));
  // Newest first, with anything waiting on you on top.
  ts.sort((x, y) => (threadState(y) === 'ask') - (threadState(x) === 'ask') || (x.createdAt < y.createdAt ? 1 : x.createdAt > y.createdAt ? -1 : 0));
  // The list is the list: a thread opens on the page by its element. One that has no place on the
  // page (or whose place can't be found) opens right here, with its Reply box.
  const top = list.scrollTop;
  const draft = list.querySelector('[data-say]:focus');
  const keep = draft ? { id: draft.dataset.say, v: draft.value } : null;
  list.classList.add('tcl');
  list.innerHTML = ts.length ? ts.map((t) => {
    const on = state.openThread === t.id;
    const here = on && !openOnPage(t.id);
    return '<li><div class="tc' + (t.status === 'resolved' ? ' res' : '') + (on ? ' on' : '') + '" data-card="' + t.id + '">' + cardHtml(t, { onPage: false, reply: here, decide: here }) + '</div></li>';
  }).join('') : '<li class="nothing">' + (state.fbType !== 'all' ? 'None of this type' : state.fbShow === 'open' ? 'Nothing open' : 'Nothing resolved yet') + '</li>';
  list.scrollTop = top;
  list.querySelectorAll('[data-card]').forEach((c) => (c.onclick = (e) => {
    if (e.target.closest('button, a, textarea, input, select, [data-cmp], .say, .prop')) return;
    openThread(c.dataset.card);
  }));
  if (keep) { const box = list.querySelector('[data-say="' + keep.id + '"]'); if (box) { box.value = keep.v; box.focus({ preventScroll: true }); } }
  const fb = $('#fb');
  fb.querySelectorAll('[data-show]').forEach((b) => (b.onclick = () => { state.fbShow = b.dataset.show; fb.querySelectorAll('[data-show]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); paintFeedback(); if (isCanvas()) paintPins(); }));
  fb.querySelectorAll('[data-closefb]').forEach((b) => (b.onclick = () => go('preview')));
  wireSay(fb);
  wireDecide(fb);
  wireMore(fb, paintFeedback);
  wireCompare(fb);
  if (keep) { const box = list.querySelector('[data-say="' + keep.id + '"]'); if (box && box.oninput) box.oninput(); }
  fb.querySelectorAll('[data-status]').forEach((b) => (b.onclick = async () => {
    const id = b.dataset.t, reopen = b.dataset.status === 'open';
    await setStatus(id, b.dataset.status);
    // Reopening moves the thread back to Open and shows it where it lives.
    if (reopen && state.fbShow === 'done') {
      state.fbShow = 'open';
      fb.querySelectorAll('[data-show]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.show === 'open')));
      state.openThread = null;
      openThread(id);
    }
  }));
}
/** Counts on Open / Done, and type chips when the threads are of more than one type. */
function paintFilter() {
  const fb = $('#fb');
  const bar = $('#fbf');
  if (!fb || !bar) return;
  const all = state.detail.comments || [];
  fb.querySelectorAll('[data-show]').forEach((b) => { const n = threads(b.dataset.show).length; b.querySelector('.n').textContent = n ? String(n) : ''; });
  const types = new Set(all.map(ctype));
  const asks = all.some(askingYou);
  if (types.size < 2 && !asks) { bar.hidden = true; state.fbType = 'all'; return; }
  const here = threads(state.fbShow);
  const chips = [['all', 'All', here.length]];
  if (asks) chips.push(['ask', 'Needs you', here.filter(askingYou).length]);
  for (const x of CTYPES) if (types.has(x[0])) chips.push([x[0], x[1], here.filter((t) => ctype(t) === x[0]).length]);
  for (let i = chips.length - 1; i > 0; i--) if (!chips[i][2] && chips[i][0] !== state.fbType) chips.splice(i, 1);
  if (!chips.some((c) => c[0] === state.fbType)) state.fbType = 'all';
  bar.hidden = false;
  bar.innerHTML = chips.map((c) => '<button type="button" data-ftype="' + c[0] + '" aria-pressed="' + (state.fbType === c[0]) + '">' + esc(c[1]) + '<span class="n">' + c[2] + '</span></button>').join('');
  bar.querySelectorAll('[data-ftype]').forEach((b) => (b.onclick = () => { state.fbType = b.dataset.ftype; paintFeedback(); }));
}
/** Whether a thread is open beside its pin on the page right now (so the list doesn't show a second Reply box). */
function openOnPage(id) {
  if (isCanvas()) return !!(cv.pop && cv.pop.thread === id && popTarget());
  return pp.thread === id && !pp.miss;
}
/** Opens a thread where it lives: on the page beside its pin, else in the list. Opening it again closes it. */
function openThread(id) {
  const t = state.detail.comments.find((x) => x.id === id);
  if (!t) return;
  const again = state.openThread === id;
  if (!isCanvas()) {
    state.openThread = again ? null : id;
    closePagePop(true);
    if (state.openThread) {
      if (isDeck() && t.anchor && /^[0-9]+$/.test(t.anchor.page || '')) toFrame({ type: 'deck', page: Number(t.anchor.page) });
      // A comment on an image or PDF page zooms the picture to the spot it points at.
      if (t.anchor && t.anchor.region) focusRegion(t.anchor.region);
      // On a page you type into, the thread is in the page's own margin.
      if (writing()) toFrame({ arteffect: 1, type: 'page-show', id });
      else if (placeable(t)) openPagePop(t);
    }
    paintFeedback();
    paintPageThreads();
    return;
  }
  if (again) {
    state.openThread = null;
    closePop();
    paintFeedback();
    return;
  }
  state.openThread = id;
  if (t.anchor && t.anchor.page && t.anchor.page !== cv.page) { cv.page = t.anchor.page; paintCanvas(); paintMenus(); }
  cv.pop = { thread: id };
  paintFeedback();
  paintPins();
  paintPop();
  if (popTarget()) revealPin(t);
}
function wireSay(root) {
  root.querySelectorAll('[data-ty]').forEach((sel) => (sel.onchange = () => {
    const box = sel.parentNode, x = CTYPES.find((y) => y[0] === sel.value) || CTYPES[0];
    box.classList.toggle('set', x[0] !== 'comment');
    box.title = 'Type: ' + x[1];
    sel.setAttribute('aria-label', 'Comment type: ' + x[1]);
    box.querySelector('svg').outerHTML = TYICON[x[0]];
  }));
  if (root.id !== 'fb') wireDecide(root);
  root.querySelectorAll('[data-say]').forEach((inp) => {
    const btn = root.querySelector('[data-send="' + inp.dataset.say + '"]');
    inp.oninput = () => {
      const ok = !!inp.value.trim(); btn.classList.toggle('ready', ok); btn.disabled = !ok || !!inp.dataset.sending;
      // Grow with the text up to six lines, then scroll.
      inp.style.height = 'auto';
      inp.style.height = Math.min(inp.scrollHeight, 128) + 'px';
      mentionPick(inp);
    };
    inp.onblur = () => setTimeout(() => closeMention(inp), 120);
    inp.onkeydown = (e) => {
      if (mentionKey(inp, e)) return;
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        const open = isCanvas() ? cv.pop && cv.pop.thread : pp.thread;
        const t = open && inp.closest('#pop, #ppop') ? state.detail.comments.find((x) => x.id === open) : null;
        if (t && !readOnly()) setStatus(t.id, t.status === 'resolved' ? 'open' : 'resolved');
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); say(inp); }
      if (e.key === 'Escape') { inp.blur(); if (isCanvas()) closePop(); else if (inp.closest('#ppop') && inp.dataset.say !== 'pick') closeAnyPop(); }
    };
    btn.onclick = () => say(inp);
  });
}
// ---- @mentions in the comment box: type @ and pick an agent; the comment then goes only to it.
const MENTION_AGENTS = [['claude-code', 'Claude Code'], ['codex', 'Codex'], ['cursor', 'Cursor'], ['opencode', 'OpenCode']];
function mentionQuery(inp) {
  const before = inp.value.slice(0, inp.selectionStart);
  const m = before.match(/(^|\\s)@([A-Za-z]*(?: [A-Za-z]*)?)$/);
  return m ? { q: m[2], start: before.length - m[2].length - 1 } : null;
}
function mentionOptions(q) {
  const ms = (state.onEx && state.onEx.mentionable) || [];
  const live = new Set(ms.filter((m) => m.live).map((m) => m.key));
  const inApp = new Set(ms.filter((m) => m.inApp).map((m) => m.key));
  const owner = state.onEx && state.onEx.owner ? state.onEx.owner.agent : null;
  const n = q.toLowerCase().replace(/[ -]/g, '');
  return MENTION_AGENTS.filter(([k, name]) => name.toLowerCase().replace(/ /g, '').startsWith(n) || k.startsWith(n))
    .map(([k, name]) => ({ key: k, name, live: live.has(k), inApp: inApp.has(k), owner: owner === k }))
    .sort((a, b) => (b.inApp - a.inApp) || (b.live - a.live) || (b.owner - a.owner));
}
function closeMention(inp) {
  const box = inp.parentNode.querySelector('.mention-pick');
  if (box) box.remove();
  inp.removeAttribute('aria-activedescendant');
}
function mentionPick(inp) {
  const mq = mentionQuery(inp);
  const opts = mq ? mentionOptions(mq.q) : [];
  // A finished name followed by a space ("@Codex ") closes the list.
  const done = mq && mq.q.endsWith(' ') && MENTION_AGENTS.some((x) => x[1].toLowerCase() === mq.q.trim().toLowerCase());
  if (!mq || !opts.length || done) return closeMention(inp);
  let box = inp.parentNode.querySelector('.mention-pick');
  const sel = box ? Number(box.dataset.sel || 0) : 0;
  if (!box) { box = document.createElement('div'); box.className = 'mention-pick'; box.setAttribute('role', 'listbox'); inp.parentNode.appendChild(box); }
  const i = Math.min(sel, opts.length - 1);
  box.dataset.sel = String(i);
  box.innerHTML = opts.map((o, j) => '<button type="button" role="option" aria-selected="' + (j === i) + '" data-mention="' + o.key + '"><span class="av av-agent av-sm">' + agentMark(o.key) + '</span><span>' + esc(o.name) + '</span>' +
    (o.live ? '<span class="dot on" aria-hidden="true" title="' + (o.inApp ? 'Running in the app' : 'Running') + '"></span>' : o.owner ? '<span class="k">Owner</span>' : '') + '</button>').join('');
  box.querySelectorAll('[data-mention]').forEach((b) => {
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => insertMention(inp, b.dataset.mention);
  });
}
function insertMention(inp, key) {
  const mq = mentionQuery(inp);
  const name = (MENTION_AGENTS.find((x) => x[0] === key) || [key, key])[1];
  if (!mq) return;
  const after = inp.value.slice(inp.selectionStart);
  inp.value = inp.value.slice(0, mq.start) + '@' + name + ' ' + after.replace(/^ /, '');
  const at = mq.start + name.length + 2;
  inp.setSelectionRange(at, at);
  closeMention(inp);
  inp.dispatchEvent(new Event('input'));
  closeMention(inp);
  inp.focus();
}
/** Arrow keys, Enter, Tab and Escape while the @mention list is open. */
function mentionKey(inp, e) {
  const box = inp.parentNode.querySelector('.mention-pick');
  if (!box) return false;
  const items = [...box.querySelectorAll('[data-mention]')];
  let i = Number(box.dataset.sel || 0);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    i = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    box.dataset.sel = String(i);
    items.forEach((b, j) => b.setAttribute('aria-selected', String(j === i)));
    return true;
  }
  if ((e.key === 'Enter' && !e.shiftKey && !e.isComposing) || e.key === 'Tab') {
    e.preventDefault();
    insertMention(inp, items[i].dataset.mention);
    return true;
  }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMention(inp); return true; }
  return false;
}
async function say(inp) {
  const here = visit, id = inp.dataset.say, text = inp.value, body = text.trim();
  if (!body || inp.dataset.sending) return;
  const composer = inp.closest('.say');
  const pickType = composer.querySelector('[data-ty]');
  const type = pickType && pickType.value !== 'comment' ? pickType.value : undefined;
  const base = '/api/exhibits/' + encodeURIComponent(state.current) + '/comments';
  inp.dataset.sending = '1';
  composer.querySelector('[data-send]').disabled = true;
  try {
    if (id === 'pick') {
      const pick = state.pick;
      const out = await post(base, Object.assign({ body, anchor: pick.anchor }, type ? { type } : {}, pick.snapshot ? { snapshot: pick.snapshot } : {}));
      if (here !== visit || state.pick !== pick || inp.value !== text) return;
      state.openThread = out.thread.id;
      closePick();
      setPicking(false);
      // The new thread opens on the page, beside what it is about; the list doesn't take over.
      if (placeable(out.thread)) { (state.detail.comments = state.detail.comments || []).push(out.thread); openPagePop(out.thread); }
      else if (state.tab !== 'comments') go('comments');
    } else if (id === 'new') {
      const anchor = isCanvas() && cv.pop && cv.pop.anchor ? cv.pop.anchor : null;
      const shot = anchor && cv.pop && cv.pop.snapshot;
      const out = await post(base, Object.assign(anchor ? { body, anchor } : { body }, type ? { type } : {}, shot ? { snapshot: shot } : {}));
      if (here !== visit || (anchor && cv.pop?.anchor !== anchor) || inp.value !== text) return;
      state.openThread = out.thread.id;
      if (anchor) cv.pop = { thread: out.thread.id };
      else if (inp.isConnected) {
        inp.value = '';
        if (pickType) { pickType.value = 'comment'; pickType.onchange(); }
      }
    } else {
      await post(base + '/' + id, { body });
      if (here === visit && inp.value === text) inp.value = '';
    }
  } catch (e) {
    toast('Could not save: ' + e.message);
  } finally {
    delete inp.dataset.sending;
    if (inp.isConnected) inp.oninput();
    if (here === visit) refresh([]);
  }
}
async function setStatus(id, status) {
  const here = visit;
  const t = (state.detail.comments || []).find((x) => x.id === id);
  const was = t ? t.status : 'open';
  try { await post('/api/exhibits/' + encodeURIComponent(state.current) + '/comments/' + id, { status }); } catch (e) { return toast('Could not save: ' + e.message); }
  if (here !== visit) return;
  if (t) t.status = status;
  if (status === 'resolved' && cv.pop && cv.pop.thread === id) closePop();
  if (status === 'resolved' && pp.thread === id) closePagePop();
  if (status === 'resolved') {
    const exhibit = state.current;
    toast('Resolved', { label: 'Undo', run: async () => {
      if (state.current !== exhibit) return;
      await setStatus(id, was === 'resolved' ? 'open' : was);
      if (isCanvas()) openThread(id);
    } });
  }
  refresh([]);
}

// ---- canvas -------------------------------------------------------------------
const cv = { id: null, page: null, z: 1, tx: 0, ty: 0, tool: 'select', fitted: {}, act: null, stale: false, space: false, zkey: false, sel: null, live: null, pop: null, menu: null, located: {}, asked: {}, plans: {}, ctl: {}, inter: {}, ctlMenu: null, focus: null };
/** Where a pin sits on its artboard: its stored point, else where its element was found in the board (see locatePins). */
function pinAt(a) {
  if (typeof a.x === 'number' && typeof a.y === 'number') return { x: a.x, y: a.y };
  const l = a.element && a.artboard && (cv.located[state.current + '|' + a.artboard] || {})[a.element.selector];
  return l || { x: 0, y: 0 };
}
/**
 * Comments pinned to an element without a point (an agent's \`comment add --selector\`): asks each
 * board's frame where its elements are, once per frame load. Answers come back as "located".
 */
function locatePins() {
  const world = $('#world');
  if (!world || !state.detail || !state.detail.comments) return;
  const want = {};
  for (const t of state.detail.comments) {
    const a = t.anchor || {};
    if (!a.artboard || !a.element || !a.element.selector || (typeof a.x === 'number' && typeof a.y === 'number')) continue;
    const key = state.current + '|' + a.artboard;
    if ((cv.located[key] || {})[a.element.selector]) continue;
    const asked = cv.asked[key] || (cv.asked[key] = {});
    if (asked[a.element.selector]) continue;
    asked[a.element.selector] = true;
    (want[a.artboard] = want[a.artboard] || []).push(a.element.selector);
  }
  for (const [board, selectors] of Object.entries(want)) {
    const f = world.querySelector('[data-board="' + CSS.escape(board) + '"] iframe');
    if (f && f.contentWindow) f.contentWindow.postMessage({ arteffect: 1, type: 'locate', selectors }, '*');
  }
}

function currentPage() {
  const pages = state.detail.canvas.pages;
  return pages.find((p) => p.id === cv.page) || pages[0];
}
function canvasHtml() {
  return '<div class="cv tool-' + cv.tool + '" id="cv" tabindex="0" aria-label="Canvas"><div class="cv-world" id="world"><div class="wpins" id="wpins"></div></div>' +
    '<div id="pop"></div>' + barHtml() + (state.tab === 'comments' ? fbHtml() : '') + '</div>';
}

function mountCanvas() {
  const el = $('#cv');
  if (cv.id !== state.current) { cv.id = state.current; cv.page = (prefs.lastPage || {})[state.current] || null; cv.fitted = {}; cv.sel = null; cv.live = null; cv.pop = null; cv.plans = {}; cv.ctl = {}; cv.inter = {}; cv.ctlMenu = null; cv.focus = null; cv.nsel = null; cv.nedit = null; cv.nhide = false; cv.isel = null; }
  cv.page = pickPage(state.detail.canvas.pages, cv.page);
  cv.menu = null;
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('pointerleave', () => { clearHovers(null); paintSlot(null); });
  // Moving straight from empty space into a board's frame sends the canvas no more moves.
  el.addEventListener('pointerover', (e) => { if (e.target.tagName === 'IFRAME') paintSlot(null); });
  el.addEventListener('dblclick', onDouble);
  wireImageDrop(el);
  $('#world').addEventListener('click', onToolsClick);
  $('#world').addEventListener('click', (e) => {
    if (e.target.closest('[data-lvstart]')) { e.stopPropagation(); liveStart(); }
    const fx = e.target.closest('[data-lvfix]');
    if (fx) { e.stopPropagation(); liveAskFix(fx.dataset.lvfix); }
  });
  if (cv.id === state.current && lvb.ex !== state.current) { lvb.ex = null; lvb.st = null; lvb.seen = {}; lvb.err = {}; lvb.stepErr = {}; }
  paintCanvas();
  paintMenus();
  if (state.tab === 'comments') paintFeedback();
  if (!cv.fitted[cv.page]) requestAnimationFrame(() => { fit(); paintPop(); });
  else paintPop();
}

function paintMenus() {
  const vm = $('#versionsmenu');
  if (vm && state.detail) {
    vm.innerHTML = cv.menu === 'versions' ? versionsMenu() : '';
    vm.querySelectorAll('[data-ver]').forEach((b) => (b.onclick = () => { cv.menu = null; viewVersion(b.dataset.ver); }));
    vm.querySelectorAll('[data-history]').forEach((b) => (b.onclick = () => { cv.menu = null; go(state.tab === 'history' ? 'preview' : 'history'); }));
    vm.querySelectorAll('[data-openext]').forEach((a) => (a.onclick = () => { cv.menu = null; paintMenus(); }));
    vm.querySelectorAll('[data-moverepo]').forEach((b) => (b.onclick = () => { cv.menu = null; paintMenus(); moveIntoRepo(); }));
  }
  const mm = $('#moremenu');
  if (mm && state.detail) {
    const canvas = !!$('#cv') && isCanvas();
    const boards = canvas ? currentPage().artboards : [];
    mm.innerHTML = cv.menu === 'more' ? '<div class="menu r exp" role="menu"><a role="menuitem" href="' + frameSrc() + '" target="_blank" rel="noopener" data-openext><span>' + (APP ? 'Open in your browser' : 'Open in a new tab') + '</span></a>' +
      (canvas ? '<div class="msep"></div><div class="mhead">Export PNG</div><button role="menuitem" data-export=""><span>All boards on this page</span><span class="k">⇧' + MOD + 'E</span></button>' +
        boards.map((b) => '<button role="menuitem" data-export="' + esc(b.id) + '"' + (cv.sel === b.id ? ' aria-checked="true"' : '') + '><span>' + esc(b.name) + '</span><span class="k">' + b.width + '×' + b.height + '</span></button>').join('') : '') +
      (writing() ? '<div class="msep"></div><button role="menuitem" data-editmd><span>Edit as Markdown</span></button>' : '') +
      (state.detail.manifest.type === 'slides' ? '<div class="msep"></div><button role="menuitem" data-exportpdf><span>Export PDF</span><span class="k">1 page per slide</span></button>' : '') + '</div>' : '';
    mm.querySelectorAll('[data-openext]').forEach((a) => (a.onclick = () => { cv.menu = null; paintMenus(); }));
    mm.querySelectorAll('[data-export]').forEach((b) => (b.onclick = () => { cv.menu = null; paintMenus(); exportPng(b.dataset.export || undefined); }));
    mm.querySelectorAll('[data-exportpdf]').forEach((b) => (b.onclick = () => { cv.menu = null; paintMenus(); exportPdf(); }));
    mm.querySelectorAll('[data-editmd]').forEach((b) => (b.onclick = async () => { cv.menu = null; paintMenus(); flushPage(); await savePage(); startEdit(); }));
  }
  const am = $('#agentsmenu');
  if (am) {
    am.innerHTML = cv.menu === 'agents' ? agentsMenu() : '';
    am.querySelectorAll('[data-reconnect]').forEach((b) => (b.onclick = () => reconnectAgent(b, b.hasAttribute('data-fresh'))));
    am.querySelectorAll('[data-watch]').forEach((b) => (b.onclick = () => toggleWatch()));
    am.querySelectorAll('[data-sess]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); sessionAction(b); }));
    am.querySelectorAll('[data-copyline]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); copyText(b.dataset.copyline, b.dataset.copywhat === 'prompt' ? 'Copied. Paste it into any agent' : undefined); }));
    am.querySelectorAll('[data-start]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); startAgent(b); }));
    am.querySelectorAll('[data-setagents]').forEach((b) => (b.onclick = () => { cv.menu = null; paintMenus(); openSettings('agents'); }));
    am.querySelectorAll('[data-ownermenu]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); cv.ownerOpen = !cv.ownerOpen; paintMenus(); }));
    am.querySelectorAll('[data-owner]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); pickOwner(b.dataset.owner); }));
  }
  paintDashMenus();
  document.querySelectorAll('[data-menu]').forEach((b) => b.setAttribute('aria-expanded', String(cv.menu === b.dataset.menu)));
  if (!$('#cv')) return;
  const pages = state.detail.canvas.pages;
  const pn = $('#pagename');
  if (pn) pn.textContent = currentPage().name;
  const pc = $('#pagecount');
  if (pc) {
    pc.textContent = String(pages.length);
    pc.dataset.tip = pages.length + ' pages';
    pc.closest('button').setAttribute('aria-label', currentPage().name + ', page ' + (pages.findIndex((p) => p.id === cv.page) + 1) + ' of ' + pages.length);
  }
  const pm = $('#pagesmenu');
  if (pm) {
    pm.innerHTML = cv.menu === 'pages' ? '<div class="menu l" role="menu">' + pages.map((p) => '<button role="menuitemradio" aria-checked="' + (p.id === cv.page) + '" data-page="' + esc(p.id) + '"><span>' + esc(p.name) + '</span><span class="k">' + p.artboards.length + '</span></button>').join('') + '</div>' : '';
    pm.querySelectorAll('[data-page]').forEach((b) => (b.onclick = () => { cv.page = b.dataset.page; cv.sel = null; cv.live = null; cv.menu = null; closePop(); paintCanvas(); paintMenus(); if (!cv.fitted[cv.page]) fit(); }));
  }
  const zm = $('#zoommenu');
  if (zm) {
    const items = [['in', 'Zoom in', '+'], ['out', 'Zoom out', '−'], ['100', 'Zoom to 100%', '⇧0'], ['fit', 'Zoom to fit', '⇧1']];
    zm.innerHTML = cv.menu === 'zoom' ? '<div class="menu up" role="menu" style="left:-40px">' + items.map((i) => '<button role="menuitem" data-z="' + i[0] + '"><span>' + i[1] + '</span><span class="k">' + i[2] + '</span></button>').join('') + '</div>' : '';
    zm.querySelectorAll('[data-z]').forEach((b) => (b.onclick = () => { cv.menu = null; zoomCmd(b.dataset.z); paintMenus(); }));
  }
  document.querySelectorAll('[data-menu]').forEach((b) => b.setAttribute('aria-expanded', String(cv.menu === b.dataset.menu)));
}
let exporting = false;
/** Saves one board, or every board on the current page, as a PNG in Downloads. */
async function exportPng(board) {
  if (exporting) return toast('Already exporting');
  exporting = true;
  const page = currentPage();
  const name = board ? (page.artboards.find((b) => b.id === board) || {}).name : page.name;
  toast('Exporting ' + name + '…');
  try {
    const out = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/export', { version: state.detail.shownVersion || state.detail.version, page: page.id, board });
    toast('Saved to ' + out.file);
  } catch (e) {
    toast('Could not export: ' + e.message);
  } finally {
    exporting = false;
  }
}
/** Saves a deck as a PDF in Downloads, one page per slide. */
async function exportPdf() {
  if (exporting) return toast('Already exporting');
  exporting = true;
  toast('Exporting ' + state.detail.manifest.name + '…');
  try {
    const out = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/export', { version: state.detail.shownVersion || state.detail.version });
    toast('Saved to ' + out.file);
  } catch (e) {
    toast('Could not export: ' + e.message);
  } finally {
    exporting = false;
  }
}
function zoomCmd(k) {
  const el = $('#cv');
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (k === 'fit') return fit();
  if (k === '100') return zoomAt(1 / cv.z, r.width / 2, r.height / 2);
  zoomAt(k === 'in' ? 1.25 : 0.8, r.width / 2, r.height / 2);
}

function paintCanvas() {
  const el = $('#cv');
  if (!el || !state.detail.canvas) return;
  const world = $('#world');
  const page = currentPage();
  rememberPage(page.id);
  const previous = world._boards || new Map();
  const boards = world._boards = new Map();
  const measure = [];
  const base = state.contentOrigin + '/a/' + encodeURIComponent(state.current) + '/' + (state.detail.shownVersion || state.detail.version) + '/';
  for (const b of page.artboards) {
    let node = previous.get(b.id);
    // A live board's frame needs a real origin (the proxy's) for the app's logins and storage.
    const isLive = !!(b.path && liveApp());
    if (node && node.dataset.lv !== String(isLive)) { node.remove(); node = null; }
    if (!node) {
      node = document.createElement('div');
      node.className = 'ab';
      node.dataset.board = b.id;
      node.dataset.lv = String(isLive);
      node.innerHTML = '<div class="ab-label"></div><div class="ab-tools cv-ui" role="toolbar" aria-label="Board controls"></div><div class="ab-body"><iframe sandbox="allow-scripts allow-popups allow-forms' + (isLive ? ' allow-same-origin allow-modals' : '') + '"></iframe><div class="ab-hit"></div>' + (isLive ? '<div class="lvb-ov cv-ui"></div>' : '') + '</div><div class="hl"></div><div class="pins"></div>';
      world.appendChild(node);
    }
    boards.set(b.id, node);
    const lst = isLive ? (lvb.ex === state.current && lvb.st ? (lvb.st.origin ? lvb.st.status : 'down') : 'wait') : null;
    if (isLive && lvb.ex !== state.current) syncLive();
    // A live board's frame loads once the app answers; after that it keeps its last page while the app is down.
    const src = isLive ? (lvb.st && lvb.st.origin && (lst === 'live' || node.querySelector('iframe').dataset.src) ? lvb.st.origin + b.path : '') : base + b.file.split('/').map(encodeURIComponent).join('/') + '?inspect=1' + (b.mode === 'static' ? '&static=1' : '');
    const frame = node.querySelector('iframe');
    // Keep a board's page when only the layout changed (a move saves a new version, but the
    // board's files are the same), so moving one board doesn't reload every other one.
    const same = !isLive && frame.dataset.file === b.file && frame.dataset.key && frame.dataset.key === state.detail.boardsKey;
    // The frame loads when its turn comes (see loadFrames), not here.
    if (isLive) {
      // Hot reload changes the page itself: the frame loads once, and again only when the app comes back.
      const back = lvb.seen[b.id] && lvb.seen[b.id] !== 'live' && lst === 'live';
      if (src && (frame.dataset.src !== src || back)) { frame.dataset.src = src; frame.dataset.set = ''; perfMark(frame, 'queued'); }
      lvb.seen[b.id] = lst;
      node.classList.toggle('lvb-off', lst !== 'live');
      const ov = node.querySelector('.lvb-ov');
      const ovKey = lst + '|' + (lvb.st && lvb.st.log ? lvb.st.log.length : 0) + '|' + (lvb.st && lvb.st.error || '');
      if (ov.dataset.k !== ovKey) { ov.dataset.k = ovKey; ov.innerHTML = lst === 'live' ? '' : liveOverlay(b, lst); }
    } else if (frame.dataset.src !== src && !same) { frame.dataset.src = src; perfMark(frame, 'queued'); }
    frame.dataset.file = b.file || '';
    frame.dataset.key = state.detail.boardsKey || '';
    frame.title = b.name;
    if (!(cv.act && cv.act.kind === 'drag' && cv.act.board === b.id)) { node.style.left = b.x + 'px'; node.style.top = b.y + 'px'; }
    node.style.width = b.width + 'px';
    node.style.height = b.height + 'px';
    node.classList.toggle('sel', cv.sel === b.id && cv.live !== b.id);
    node.classList.toggle('live', cv.live === b.id);
    node.classList.toggle('static', b.mode === 'static');
    node.classList.toggle('inert', !isInteractive(b));
    node.classList.toggle('focus', !!cv.focus && cv.focus.board === b.id);
    // Interactive boards say so by their name, at rest too.
    const lerr = isLive && lst === 'live' && lvb.err[b.id];
    const label = isLive
      ? '<span class="lvb-dot s-' + (lerr ? 'err' : lst) + '" title="' + (lerr ? 'The app shows a build error' : ({ live: 'The app is running: this is the live page', starting: 'Starting the app', down: 'The app isn’t running', wait: 'Connecting' })[lst]) + '"></span>' + esc(b.name) +
        // A word only when the app needs attention, before the route so a long route never hides it.
        (lerr ? '<span class="lvb-word err">Build error</span>' + (readOnly() ? '' : '<button class="lvb-fix cv-ui" data-lvfix="' + esc(b.id) + '">' + esc(fixLabel()) + '</button>') : lst === 'live' && lvb.stepErr[b.id] ? '<span class="lvb-word err" title="' + esc(lvb.stepErr[b.id]) + '">Can’t reach the page</span>' : lst === 'starting' ? '<span class="lvb-word">Starting</span>' : lst === 'down' ? '<span class="lvb-word">Stopped</span>' : '') +
        '<span class="lvb-route" title="' + esc(liveApp().url + b.path) + '">' + esc(b.path) + (b.steps && b.steps.length ? ' + ' + b.steps.length + (b.steps.length === 1 ? ' step' : ' steps') : '') + '</span>'
      : (!isInteractive(b) ? '' : '<span class="ab-lv" title="Interactive: press Interact or double-click to use it">' + CTL_ICON.click + '</span>') + esc(b.name);
    if (node._label !== label) { node.querySelector('.ab-label').innerHTML = label; node._label = label; }
    if (prepareTools(node, b)) measure.push(node);
  }
  for (const [id, node] of previous) if (!boards.has(id)) node.remove();
  // Insert every toolbar first so their width reads share one layout pass.
  for (const node of measure) measureTools(node);
  world._toolZoom = null;
  paintImages();
  paintNotes();
  paintPins();
  paintPlans();
  paintFocus();
  paintDock();
  applyTransform();
}

// ---- sticky notes ------------------------------------------------------------------------
// Notes live in canvas.json on the page (pages[].notes). The viewer keeps a working copy of the
// page's notes, changes it in place, and saves the difference as one batch a moment after the
// last change, so typing and dragging make one version, not dozens. A note stuck to a board
// ("on") keeps x/y from that board's top left and moves with it. Notes never wake an agent.
const NOTE_COLORS = [['butter', '#fbe7a1', 'Butter'], ['peach', '#f9d4bd', 'Peach'], ['rose', '#f6cfdb', 'Rose'], ['sage', '#d2e7cf', 'Sage'], ['sky', '#cfe0f5', 'Sky'], ['lilac', '#e0d7f5', 'Lilac']];
const NOTE_W = 200;
const NJ = {
  trash: sv('<path d="M5 7h14M10 7V5.5h4V7M7 7l.8 11.2a1 1 0 0 0 1 .8h6.4a1 1 0 0 0 1-.8L17 7"/>', 15),
  ask: sv('<path d="M5 5.5h14a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1H10l-4.5 3.5V16H5a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1z"/>', 15),
  attach: sv('<path d="M14.5 6.5l-6 6a2.1 2.1 0 0 0 3 3l6.5-6.5a3.5 3.5 0 0 0-5-5L6.5 10.5a5 5 0 0 0 7 7l5-5"/>', 12),
  eye: sv('<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/>'),
  eyeOff: sv('<path d="M2.5 12s3.5-6 9.5-6c1.6 0 3 .4 4.2 1M21.5 12s-3.5 6-9.5 6c-1.6 0-3-.4-4.2-1M4 20L20 4"/>'),
};
const clone = (x) => JSON.parse(JSON.stringify(x));
/** The page's notes as the viewer shows them: the working copy, synced from the server when nothing is pending. */
function pageNotes() {
  if (!state.detail || !state.detail.canvas) return [];
  const page = currentPage();
  const server = page.notes || [];
  const nl = cv.nl;
  if (!nl || nl.ex !== state.current || nl.page !== page.id) {
    if (nl && nl.dirty) flushNotes();
    cv.nl = { ex: state.current, page: page.id, base: clone(server), local: clone(server), dirty: false, flight: false, undo: [] };
    cv.nsel = null; cv.nedit = null;
  } else if (!nl.dirty && !nl.flight && !cv.nedit && !(cv.act && cv.act.kind === 'note') && JSON.stringify(server) !== JSON.stringify(nl.base)) {
    nl.base = clone(server); nl.local = clone(server);
    if (cv.nsel && !nl.local.some((n) => n.id === cv.nsel)) cv.nsel = null;
  }
  return cv.nl.local;
}
function noteById(id) { return pageNotes().find((n) => n.id === id) || null; }
function noteBoard(n) { return n.on ? currentPage().artboards.find((b) => b.id === n.on) || null : null; }
/** Where a note is on the canvas, in canvas units. */
function noteAbs(n) { const b = noteBoard(n); return b ? { x: b.x + n.x, y: b.y + n.y } : { x: n.x, y: n.y }; }
function boardUnder(x, y) { return currentPage().artboards.find((b) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height) || null; }
/** Sticks a note to the board under its middle, or frees it, keeping it where it is. */
function restick(n) {
  const a = noteAbs(n), w = n.width || NOTE_W;
  const b = boardUnder(a.x + w / 2, a.y + 60);
  if (b) { n.on = b.id; n.x = Math.round(a.x - b.x); n.y = Math.round(a.y - b.y); }
  else { delete n.on; n.x = Math.round(a.x); n.y = Math.round(a.y); }
}
function noteSnapshot() { const nl = cv.nl; if (!nl) return; nl.undo.push(clone(nl.local)); if (nl.undo.length > 50) nl.undo.shift(); }
function notesChanged() {
  const nl = cv.nl;
  if (!nl) return;
  nl.dirty = true;
  clearTimeout(cv.ntimer);
  cv.ntimer = setTimeout(flushNotes, 900);
  paintNotes();
}
/** The changes between what the server has and the working copy, as note ops. */
function noteOps(base, local) {
  const ops = [];
  const keys = ['text', 'color', 'x', 'y', 'width'];
  for (const n of local) {
    const b = base.find((x) => x.id === n.id);
    if (!n.text || !n.text.trim()) { if (b) ops.push({ op: 'remove', id: n.id }); continue; }
    const op = { op: 'put', id: n.id };
    let any = !b;
    for (const k of keys) if (n[k] !== undefined && (!b || b[k] !== n[k])) { op[k] = n[k]; any = true; }
    if (!b || (b.on || null) !== (n.on || null)) { op.on = n.on || null; any = true; if (b) { op.x = n.x; op.y = n.y; } }
    if (!b) { op.x = n.x; op.y = n.y; }
    if (any) ops.push(op);
  }
  for (const b of base) if (!local.some((n) => n.id === b.id)) ops.push({ op: 'remove', id: b.id });
  return ops;
}
async function flushNotes() {
  clearTimeout(cv.ntimer);
  const nl = cv.nl;
  if (!nl || !nl.dirty || nl.flight) return;
  // A note being typed saves when it's done.
  if (cv.nedit && nl.ex === state.current) { cv.ntimer = setTimeout(flushNotes, 900); return; }
  const ops = noteOps(nl.base, nl.local);
  nl.dirty = false;
  if (!ops.length) return;
  nl.flight = true;
  const sent = clone(nl.local);
  try {
    await post('/api/exhibits/' + encodeURIComponent(nl.ex) + '/notes', { page: nl.page, ops });
    nl.base = sent.filter((n) => n.text && n.text.trim());
  } catch (err) {
    toast('Could not save notes: ' + err.message);
    // Go back to what the server has.
    nl.base = []; nl.local = []; nl.dirty = false; cv.nl = null;
  } finally {
    nl.flight = false;
  }
  if (nl.dirty) cv.ntimer = setTimeout(flushNotes, 400);
  else refresh([]);
}
function newNoteId() { return 'n-' + Math.random().toString(16).slice(2, 8); }
function addNoteAt(wx, wy) {
  if (readOnly()) return toast('Old versions are read only');
  // Back to Select first: a tool change ends typing in a note.
  if (cv.tool === 'note') setTool('select');
  pageNotes();
  noteSnapshot();
  const n = { id: newNoteId(), text: '', color: cv.ncolor || 'butter', x: Math.round(wx - 20), y: Math.round(wy - 20), width: NOTE_W, by: { kind: 'person', name: 'You' }, at: new Date().toISOString(), fresh: true };
  restick(n);
  cv.nl.local.push(n);
  cv.nsel = n.id; cv.nedit = n.id; cv.ndraft = '';
  cv.nenter = n.id;
  paintNotes();
}
function deleteNote(id) {
  const nl = cv.nl;
  if (!nl || readOnly()) return;
  noteSnapshot();
  nl.local = nl.local.filter((n) => n.id !== id);
  if (cv.nsel === id) cv.nsel = null;
  if (cv.nedit === id) cv.nedit = null;
  notesChanged();
  toast('Note deleted', { label: 'Undo', run: undoNotes });
}
function undoNotes() {
  const nl = cv.nl;
  if (!nl || !nl.undo.length) return false;
  nl.local = nl.undo.pop();
  cv.nedit = null;
  if (cv.nsel && !nl.local.some((n) => n.id === cv.nsel)) cv.nsel = null;
  notesChanged();
  return true;
}
/** Ends typing in a note: keeps the text, or drops a note left empty. */
function commitNote() {
  const id = cv.nedit;
  if (!id) return;
  cv.nedit = null;
  const n = noteById(id);
  const el = $('#nlayer [data-note="' + CSS.escape(id) + '"] .sn-tx');
  const text = (el ? el.innerText : cv.ndraft || '').replace(/[ ]+$/gm, '').trim();
  cv.ndraft = null;
  if (!n) return paintNotes();
  if (!text) { cv.nl.local = cv.nl.local.filter((x) => x.id !== id); if (cv.nsel === id) cv.nsel = null; if (n.fresh) { cv.nl.undo.pop(); return paintNotes(); } return notesChanged(); }
  if (text !== n.text) { if (!n.fresh) noteSnapshot(); n.text = text; n.at = new Date().toISOString(); delete n.fresh; notesChanged(); }
  else paintNotes();
}
function editNote(id) {
  if (readOnly()) return;
  const n = noteById(id);
  if (!n) return;
  cv.nsel = id; cv.nedit = id; cv.ndraft = n.text;
  paintNotes();
}
function noteBarHtml(n) {
  const b = noteBoard(n);
  return '<div class="snbar cv-ui" role="toolbar" aria-label="Note">' +
    NOTE_COLORS.map((c) => '<button class="sndot tip-up" data-ncolor="' + c[0] + '" aria-pressed="' + ((n.color || 'butter') === c[0]) + '" aria-label="' + c[2] + '" data-tip="' + c[2] + '"><i style="background:' + c[1] + '"></i></button>').join('') +
    '<span class="sep" aria-hidden="true"></span>' +
    (b ? '<span class="snon tip-up" data-tip="Moves with the board. Drag it off to free it.">' + NJ.attach + 'On <b>' + esc(b.name) + '</b></span><span class="sep" aria-hidden="true"></span>' : '') +
    '<button class="ib tip-up" data-nask aria-label="Ask an agent about this note" data-tip="Ask an agent about this note">' + NJ.ask + '</button>' +
    '<button class="ib tip-up sndel" data-ndel aria-label="Delete" data-tip="Delete   ⌫">' + NJ.trash + '</button></div>';
}
/** Draws the page's notes over the boards, keyed by id, leaving a note being typed alone. */
function paintNotes() {
  const world = $('#world');
  if (!world || !state.detail || !state.detail.canvas) return;
  const notes = pageNotes();
  let layer = $('#nlayer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'nlayer';
    layer.className = 'nlayer';
    world.appendChild(layer);
    layer.addEventListener('input', (e) => { const t = e.target.closest('.sn-tx'); if (t) { cv.ndraft = t.innerText; crowdSoon(); } });
    layer.addEventListener('keydown', noteKey);
    layer.addEventListener('click', noteBarClick);
  }
  layer.classList.toggle('hide', !!cv.nhide);
  const seen = new Set();
  for (const n of notes) {
    seen.add(n.id);
    let el = layer.querySelector('[data-note="' + CSS.escape(n.id) + '"]');
    const editing = cv.nedit === n.id;
    if (!el) {
      el = document.createElement('div');
      el.className = 'snote';
      el.dataset.note = n.id;
      el.innerHTML = '<div class="sn-tx"></div><div class="sn-by"></div><span class="sn-rs" data-nrs></span>';
      layer.appendChild(el);
      if (cv.nenter === n.id) { el.classList.add('sn-enter'); cv.nenter = null; }
    }
    const a = noteAbs(n);
    if (!(cv.act && cv.act.kind === 'note' && cv.act.id === n.id && cv.act.moved)) { el.style.left = a.x + 'px'; el.style.top = a.y + 'px'; }
    el.style.width = (n.width || NOTE_W) + 'px';
    el.dataset.c = n.color || 'butter';
    el.classList.toggle('sn-sel', cv.nsel === n.id);
    el.classList.toggle('sn-editing', editing);
    const tx = el.querySelector('.sn-tx');
    if (editing) {
      if (tx.getAttribute('contenteditable') == null) {
        tx.setAttribute('contenteditable', 'plaintext-only');
        if (tx.contentEditable !== 'plaintext-only') tx.setAttribute('contenteditable', 'true');
        tx.textContent = cv.ndraft != null ? cv.ndraft : n.text;
      }
      if (document.activeElement !== tx) {
        const go = () => { if (!tx.isConnected || cv.nedit !== n.id) return; tx.focus({ preventScroll: true }); const r = document.createRange(); r.selectNodeContents(tx); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); };
        go(); setTimeout(go, 0);
      }
    } else {
      if (tx.getAttribute('contenteditable') != null) tx.removeAttribute('contenteditable');
      if (tx.textContent !== n.text) tx.textContent = n.text;
    }
    const au = n.by || { kind: 'person', name: '?' };
    const who = n.fresh || !n.by ? 'You' : authorName(au);
    const by = avatarHtml(n.fresh ? { kind: 'person', name: 'You' } : au) + '<span>' + esc(who) + (n.at ? ' · ' + ago(n.at) : '') + '</span>';
    const byEl = el.querySelector('.sn-by');
    if (byEl.dataset.h !== by) { byEl.dataset.h = by; byEl.innerHTML = by; }
    // The note's island: above the selected note, at screen size.
    const bar = el.querySelector('.snbar');
    const wantBar = cv.nsel === n.id && !(cv.act && cv.act.kind === 'note' && cv.act.moved) && !readOnly();
    const html = wantBar ? noteBarHtml(n) : '';
    if (!wantBar && bar) bar.remove();
    else if (wantBar && (!bar || bar.dataset.h !== html)) { if (bar) bar.remove(); el.insertAdjacentHTML('afterbegin', html); el.querySelector('.snbar').dataset.h = html; }
  }
  layer.querySelectorAll('.snote').forEach((el) => { if (!seen.has(el.dataset.note)) el.remove(); });
  // How many notes each board has, by its name.
  world.querySelectorAll('.ab').forEach((node) => {
    const c = notes.filter((n) => n.on === node.dataset.board).length;
    const lab = node.querySelector('.ab-label');
    let nc = lab && lab.querySelector('.ab-nc');
    if (c && lab && !nc) { nc = document.createElement('span'); nc.className = 'ab-nc'; lab.appendChild(nc); }
    if (nc) { if (c) { nc.innerHTML = '<i></i>' + c; nc.title = c + (c === 1 ? ' note' : ' notes') + ' on this board'; } else nc.remove(); }
  });
  paintNoteEye(notes.length);
  crowdSoon();
}
/** Marks each board whose name has a note under it, so the name shows as an island over the note. Screen rects, so it holds at any zoom. */
let crowdFrame = 0;
function crowdSoon() {
  if (!crowdFrame) crowdFrame = requestAnimationFrame(() => { crowdFrame = 0; markCrowded(); });
}
function markCrowded() {
  const world = $('#world');
  if (!world) return;
  const layer = $('#nlayer');
  const notes = layer && !layer.classList.contains('hide') ? [...layer.querySelectorAll('.snote')].map((el) => el.getBoundingClientRect()) : [];
  world.querySelectorAll('.ab').forEach((node) => {
    const lab = node.querySelector('.ab-label');
    if (!lab) return;
    // The name's row as drawn without the island, plus the island's few pixels, so it doesn't flicker at the edge.
    const r = lab.getBoundingClientRect(), pad = 8;
    const hit = notes.some((n) => n.left < r.right + pad && n.right > r.left - pad && n.top < r.bottom && n.bottom > r.top);
    node.classList.toggle('crowded', hit);
  });
}
/** The eye in the zoom island: shown when the page has notes (or they're hidden), and saying what a press does. */
function paintNoteEye(count) {
  const eye = $('#isles [data-nhide]');
  if (!eye) return;
  const show = count > 0 || !!cv.nhide;
  const lbl = cv.nhide ? 'Show notes' : 'Hide notes';
  eye.style.display = show ? '' : 'none';
  eye.innerHTML = cv.nhide ? NJ.eyeOff : NJ.eye;
  eye.dataset.tip = lbl;
  eye.setAttribute('aria-label', lbl);
  eye.setAttribute('aria-pressed', String(!!cv.nhide));
  const sep = eye.nextElementSibling;
  if (sep && sep.classList.contains('sep')) sep.style.display = show ? '' : 'none';
}
/** Moves the notes stuck to a board along with it while the board is dragged. */
function positionNotes(boardId) {
  const layer = $('#nlayer');
  if (!layer || !cv.nl) return;
  for (const n of cv.nl.local) {
    if (n.on !== boardId) continue;
    const el = layer.querySelector('[data-note="' + CSS.escape(n.id) + '"]');
    if (el) { const a = noteAbs(n); el.style.left = a.x + 'px'; el.style.top = a.y + 'px'; }
  }
  crowdSoon();
}
function noteKey(e) {
  if (!e.target.closest('.sn-tx')) return;
  if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
    e.preventDefault(); e.stopPropagation();
    commitNote();
    $('#cv').focus({ preventScroll: true });
    return;
  }
  // Typing belongs to the note, not to the canvas's tool keys.
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'a') e.stopPropagation();
}
function noteBarClick(e) {
  const note = e.target.closest('.snote');
  if (!note || !e.target.closest('.snbar')) return;
  const n = noteById(note.dataset.note);
  if (!n) return;
  const c = e.target.closest('[data-ncolor]');
  if (c) {
    if (cv.nedit) { cv.ndraft = (note.querySelector('.sn-tx') || {}).innerText; }
    noteSnapshot(); n.color = c.dataset.ncolor; cv.ncolor = n.color; return notesChanged();
  }
  if (e.target.closest('[data-ndel]')) return deleteNote(n.id);
  if (e.target.closest('[data-nask]')) return askAboutNote(n);
}
/** Turns a note into a question for the agent: a comment pinned where the note is, quoting it. */
function askAboutNote(n) {
  commitNote();
  const a = noteAbs(n);
  const b = noteBoard(n);
  cv.nsel = null; paintNotes();
  if (b) cv.pop = { anchor: { page: cv.page, artboard: b.id, x: Math.max(0, Math.min(1, (a.x - b.x) / b.width)), y: Math.max(0, Math.min(1, (a.y - b.y) / b.height)) } };
  else cv.pop = { anchor: { page: cv.page, at: { x: Math.round(a.x), y: Math.round(a.y) } } };
  paintPins(); paintPop();
  const ta = $('#pop [data-say]');
  if (ta) { ta.value = 'About the note "' + n.text.slice(0, 160) + '": '; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
}
/** A press on the canvas that belongs to notes: the Note tool, or a note. True when handled. */
function noteDown(e) {
  if (e.button !== 0 || cv.space || cv.focus) return false;
  const el = e.target.closest('.snote');
  const cvEl = $('#cv');
  if (cv.tool === 'note' && !el) {
    const r = cvEl.getBoundingClientRect();
    if (cv.nedit) commitNote();
    closePop();
    e.preventDefault();
    addNoteAt((e.clientX - r.left - cv.tx) / cv.z, (e.clientY - r.top - cv.ty) / cv.z);
    return true;
  }
  if (!el) {
    if (cv.nedit || cv.nsel) { commitNote(); cv.nsel = null; paintNotes(); }
    return false;
  }
  const id = el.dataset.note;
  if (cv.nedit === id) return true;
  if (cv.nedit) commitNote();
  closePop();
  if (cv.sel || cv.live) { cv.sel = null; cv.live = null; paintCanvas(); }
  const n = noteById(id);
  if (!n) return true;
  if (readOnly()) { cv.nsel = id; paintNotes(); return true; }
  e.preventDefault();
  const a = noteAbs(n);
  cv.act = e.target.closest('[data-nrs]') ? { kind: 'nres', id, sx: e.clientX, w0: n.width || NOTE_W, moved: false } : { kind: 'note', id, sx: e.clientX, sy: e.clientY, ax: a.x, ay: a.y, moved: false };
  if (cv.nsel !== id) { cv.nsel = id; paintNotes(); }
  cvEl.setPointerCapture(e.pointerId);
  return true;
}
function noteMove(e, a) {
  const n = noteById(a.id);
  const el = $('#nlayer [data-note="' + CSS.escape(a.id) + '"]');
  if (!n || !el) return;
  const dx = (e.clientX - a.sx) / cv.z, dy = (e.clientY - (a.sy || 0)) / cv.z;
  if (!a.moved && Math.abs(e.clientX - a.sx) + Math.abs(e.clientY - (a.sy == null ? e.clientY : a.sy)) < 4) return;
  if (!a.moved) {
    a.moved = true; noteSnapshot();
    if (a.kind === 'note') { el.classList.add('sn-lift'); const bar = el.querySelector('.snbar'); if (bar) bar.remove(); $('#cv').classList.add('dragging'); }
  }
  crowdSoon();
  if (a.kind === 'nres') { n.width = Math.round(Math.max(140, Math.min(600, a.w0 + dx))); el.style.width = n.width + 'px'; return; }
  const x = a.ax + dx, y = a.ay + dy;
  el.style.left = x + 'px'; el.style.top = y + 'px';
  a.x = x; a.y = y;
  const b = boardUnder(x + (n.width || NOTE_W) / 2, y + 60);
  $('#world').querySelectorAll('.ab').forEach((node) => node.classList.toggle('ndrop', !!b && node.dataset.board === b.id));
}
function noteUp(a) {
  $('#world').querySelectorAll('.ab.ndrop').forEach((node) => node.classList.remove('ndrop'));
  const el = $('#nlayer [data-note="' + CSS.escape(a.id) + '"]');
  if (el) el.classList.remove('sn-lift');
  $('#cv').classList.remove('dragging');
  const n = noteById(a.id);
  if (!n || !a.moved) return;
  if (a.kind === 'note') {
    const was = n.on || null;
    delete n.on; n.x = Math.round(a.x); n.y = Math.round(a.y);
    restick(n);
    const now = n.on || null;
    if (now !== was) toast(now ? 'Stuck to ' + noteBoard(n).name + '. It moves with the board now.' : 'Unstuck. The note is free on the canvas.');
  }
  notesChanged();
}

// ---- pictures on a Board ---------------------------------------------------------------
// Screenshots and references dropped or pasted onto the canvas. The picture is saved in the
// exhibit (images/...) and listed on the page in canvas.json (pages[].images), so agents can
// open it. A comment on a picture (a pin, or a box dragged in Comment mode) sends the agent a
// crop of that area along with the picture's path. Pictures never wake an agent; comments do.
const IMG_LAND_W = 640;
const IMG_MAX_BYTES = 20 * 1024 * 1024;
const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const IJ = {
  open: sv('<path d="M13.5 5.5h5v5M18.5 5.5l-7 7M10 6.5H6.5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V14"/>', 15),
};
function pageImages() {
  if (!state.detail || !state.detail.canvas) return [];
  const page = currentPage();
  return page.images || (page.images = []);
}
function imageById(id) { return pageImages().find((m) => m.id === id) || null; }
function imageUrl(m) {
  if (m._local) return m._local;
  return state.contentOrigin + '/a/' + encodeURIComponent(state.current) + '/' + (state.detail.shownVersion || state.detail.version) + '/' + m.file.split('/').map(encodeURIComponent).join('/');
}
function imageBarHtml(m) {
  const px = m.size ? m.size[0] + ' × ' + m.size[1] : '';
  return '<div class="cibar cv-ui" role="toolbar" aria-label="Picture">' +
    '<span class="ciname" title="' + esc(m.file) + '">' + esc(m.name || 'Picture') + (px ? ' <span>' + px + '</span>' : '') + '</span><span class="sep" aria-hidden="true"></span>' +
    '<button class="ib tip-up" data-iask aria-label="Ask an agent about this picture" data-tip="Ask an agent about this picture">' + NJ.ask + '</button>' +
    '<button class="ib tip-up" data-iopen aria-label="Open full size" data-tip="Open full size">' + IJ.open + '</button>' +
    '<button class="ib tip-up cidel" data-idel aria-label="Delete" data-tip="Delete   ⌫">' + NJ.trash + '</button></div>';
}
/** Draws the page's pictures under the boards, keyed by id, so a picture loads once. */
function paintImages() {
  const world = $('#world');
  if (!world || !state.detail || !state.detail.canvas) return;
  const images = pageImages();
  let layer = $('#ilayer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'ilayer';
    layer.className = 'ilayer';
    world.insertBefore(layer, world.firstChild);
    layer.addEventListener('click', imageBarClick);
  }
  const seen = new Set();
  const popA = cv.pop && (cv.pop.anchor || (cv.pop.thread && ((state.detail.comments || []).find((t) => t.id === cv.pop.thread) || {}).anchor));
  for (const m of images) {
    seen.add(m.id);
    let el = layer.querySelector('[data-img="' + CSS.escape(m.id) + '"]');
    if (!el) {
      el = document.createElement('div');
      el.className = 'cimg';
      el.dataset.img = m.id;
      el.innerHTML = '<img alt="" draggable="false" crossorigin="anonymous"><div class="ci-glow" aria-hidden="true">' + LOOM + '</div><span class="ci-rs" data-irs></span>';
      const img = el.querySelector('img');
      img.onerror = () => el.classList.add('ci-broken');
      img.onload = () => el.classList.remove('ci-broken');
      layer.appendChild(el);
      if (cv.ienter === m.id) { el.classList.add('ci-enter'); cv.ienter = null; }
    }
    const img = el.querySelector('img');
    // A picture's file never changes under its name, so keep what's loaded; swap a local preview for the saved file once it's in.
    const key = m._local ? 'local:' + m.id : m.file;
    if (img.dataset.key !== key && !(img.dataset.key === 'local:' + m.id && el.classList.contains('ci-hold'))) { img.dataset.key = key; img.src = imageUrl(m); }
    if (!(cv.act && (cv.act.kind === 'img' || cv.act.kind === 'ires') && cv.act.id === m.id && cv.act.moved)) {
      el.style.left = m.x + 'px'; el.style.top = m.y + 'px'; el.style.width = m.width + 'px'; el.style.height = m.height + 'px';
    }
    el.title = m.name || '';
    el.classList.toggle('ci-sel', cv.isel === m.id);
    el.classList.toggle('ci-saving', !!m._saving);
    // The area a comment points at, while its popover is open.
    let box = el.querySelector('.ci-box');
    const rg = popA && popA.image === m.id && popA.region && popA.region.w !== undefined ? popA.region : (cv.act && cv.act.kind === 'ibox' && cv.act.id === m.id ? cv.act.rg : null);
    if (rg) {
      if (!box) { box = document.createElement('div'); box.className = 'ci-box'; el.appendChild(box); }
      box.style.left = (rg.x * 100) + '%'; box.style.top = (rg.y * 100) + '%'; box.style.width = ((rg.w || 0) * 100) + '%'; box.style.height = ((rg.h || 0) * 100) + '%';
    } else if (box) box.remove();
    const bar = el.querySelector('.cibar');
    const wantBar = cv.isel === m.id && !m._saving && !(cv.act && cv.act.kind === 'img' && cv.act.moved) && !readOnly() && cv.tool === 'select';
    const html = wantBar ? imageBarHtml(m) : '';
    if (!wantBar && bar) bar.remove();
    else if (wantBar && (!bar || bar.dataset.h !== html)) { if (bar) bar.remove(); el.insertAdjacentHTML('afterbegin', html); el.querySelector('.cibar').dataset.h = html; }
  }
  layer.querySelectorAll('.cimg').forEach((el) => { if (!seen.has(el.dataset.img)) el.remove(); });
  if (cv.isel && !images.some((m) => m.id === cv.isel)) cv.isel = null;
}
async function saveImageOps(ops) {
  const ex = state.current, page = currentPage().id;
  try {
    const out = await post('/api/exhibits/' + encodeURIComponent(ex) + '/images', { page, ops });
    return out;
  } catch (err) {
    toast('Could not save the picture: ' + err.message);
    return null;
  } finally {
    if (state.current === ex) refresh([]);
  }
}
function newImageId() { return 'img-' + Math.random().toString(16).slice(2, 8); }
function readAsDataUrl(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}
function naturalSize(url) {
  return new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.onerror = () => res(null); i.src = url; });
}
/** Moves a picture that would land on an artboard to the nearest side of it that is clear. */
function clearOfBoards(m) {
  const boards = currentPage().artboards;
  const hits = () => boards.filter((b) => m.x < b.x + b.width && m.x + m.width > b.x && m.y < b.y + b.height && m.y + m.height > b.y);
  for (let i = 0; i < 8 && hits().length; i++) {
    const b = hits()[0], gap = 40;
    const opts = [
      { x: b.x - m.width - gap, y: m.y }, { x: b.x + b.width + gap, y: m.y },
      { x: m.x, y: b.y - m.height - gap }, { x: m.x, y: b.y + b.height + gap },
    ];
    opts.sort((p, q) => Math.hypot(p.x - m.x, p.y - m.y) - Math.hypot(q.x - m.x, q.y - m.y));
    m.x = Math.round(opts[0].x); m.y = Math.round(opts[0].y);
  }
}
/** Pans (keeping the zoom) so a picture that landed out of view can be seen. */
function revealImage(m) {
  const el = $('#cv');
  if (!el) return;
  const r = el.getBoundingClientRect();
  const x0 = cv.tx + m.x * cv.z, y0 = cv.ty + m.y * cv.z, x1 = x0 + m.width * cv.z, y1 = y0 + m.height * cv.z;
  if (x0 >= 24 && y0 >= 64 && x1 <= r.width - 24 && y1 <= r.height - 72) return;
  animateView({ z: cv.z, tx: r.width / 2 - (m.x + m.width / 2) * cv.z, ty: r.height / 2 - (m.y + m.height / 2) * cv.z });
}
/** Puts picture files on the board, the first centered on (wx, wy) and the rest in a row after it. */
async function addImages(files, wx, wy, source, avoid) {
  if (readOnly()) return toast('Old versions are read only');
  const list = files.filter((f) => IMG_TYPES.includes(f.type));
  if (!list.length) return toast(files.length ? 'Only PNG, JPEG, GIF and WebP pictures can go on a board' : 'Nothing to put on the board');
  if (cv.tool !== 'select') setTool('select');
  cv.sel = null; cv.nsel = null;
  let x = wx;
  for (const f of list) {
    if (f.size > IMG_MAX_BYTES) { toast((f.name || 'That picture') + ' is over 20 MB'); continue; }
    const local = URL.createObjectURL(f);
    const size = await naturalSize(local);
    if (!size) { toast('Could not read ' + (f.name || 'that picture')); continue; }
    // Retina screenshots are twice their on-screen size: land them at about the size they were taken.
    const scale = size[0] > 1600 && (window.devicePixelRatio || 1) > 1 ? 1 / 2 : 1;
    // Land it no bigger than 640 wide or 720 tall, so a tall phone screenshot doesn't cover the board.
    const fitK = Math.min(1, IMG_LAND_W / (size[0] * scale), 720 / (size[1] * scale));
    const w = Math.round(size[0] * scale * fitK), h = Math.round(w * size[1] / size[0]);
    const name = f.name && !/^image[.](png|jpe?g|gif|webp)$/i.test(f.name) ? f.name : 'Pasted ' + new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const m = { id: newImageId(), file: '', name, x: Math.round(x - (x === wx ? w / 2 : 0)), y: Math.round(wy - h / 2), width: w, height: h, size, _local: local, _saving: true };
    if (avoid) { clearOfBoards(m); revealImage(m); }
    pageImages().push(m);
    cv.isel = m.id; cv.ienter = m.id;
    x = m.x + w + 40;
    paintImages();
    const data = await readAsDataUrl(f);
    const out = await saveImageOps([{ op: 'put', id: m.id, data, name, source, x: m.x, y: m.y, width: w }]);
    if (!out) { const at = pageImages().indexOf(m); if (at >= 0) pageImages().splice(at, 1); paintImages(); }
  }
}
function deleteImage(id) {
  const m = imageById(id);
  if (!m || readOnly()) return;
  const url = imageUrl(m), keep = Object.assign({}, m);
  const arr = pageImages();
  arr.splice(arr.indexOf(m), 1);
  if (cv.isel === id) cv.isel = null;
  paintImages();
  saveImageOps([{ op: 'remove', id }]);
  toast('Picture deleted', { label: 'Undo', run: async () => {
    // The old version still serves the file: put it back from there.
    try {
      const blob = await (await fetch(url)).blob();
      const data = await readAsDataUrl(blob);
      await saveImageOps([{ op: 'put', id: keep.id, data, name: keep.name, source: keep.source, x: keep.x, y: keep.y, width: keep.width }]);
    } catch (err) { toast('Could not bring it back: ' + err.message); }
  } });
}
function openImage(m) {
  window.open(imageUrl(m), '_blank', 'noopener');
}
/** A PNG of an area of a picture (fractions), at most 1600px wide, for the agent to look at. */
function cropImage(id, rg) {
  const el = $('#ilayer [data-img="' + CSS.escape(id) + '"] img');
  if (!el || !el.complete || !el.naturalWidth) return null;
  const W = el.naturalWidth, H = el.naturalHeight;
  const box = rg.w !== undefined ? rg : { x: Math.max(0, rg.x - 0.1), y: Math.max(0, rg.y - 0.1), w: 0.2, h: 0.2 };
  const sx = Math.round(box.x * W), sy = Math.round(box.y * H);
  const sw = Math.max(1, Math.min(W - sx, Math.round(box.w * W))), sh = Math.max(1, Math.min(H - sy, Math.round(box.h * H)));
  const k = Math.min(1, 1600 / sw, 1600 / sh);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  try {
    c.getContext('2d').drawImage(el, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } catch { return null; }
}
/** Opens a new comment on a picture: a pin, a box, or the whole picture. */
function commentOnImage(m, rg) {
  if (readOnly()) return toast('Old versions are read only');
  const region = Object.assign({}, rg, m.size ? { size: m.size } : {}, { file: m.file });
  const at = { x: Math.round(m.x + rg.x * m.width), y: Math.round(m.y + rg.y * m.height) };
  cv.isel = null;
  cv.pop = { anchor: { page: cv.page, at, image: m.id, region }, snapshot: cropImage(m.id, rg) };
  paintImages(); paintPins(); paintPop();
}
/** Where a comment on a picture sits now: it follows the picture when that moves. */
function imageLabel(id) {
  const m = state.detail && state.detail.canvas ? state.detail.canvas.pages.flatMap((p) => p.images || []).find((x) => x.id === id) : null;
  return m && m.name ? m.name : 'a picture';
}
function imageAnchorAt(a) {
  if (!a || !a.image || !a.region) return null;
  const m = imageById(a.image);
  return m ? { x: m.x + a.region.x * m.width, y: m.y + a.region.y * m.height } : null;
}
function imageBarClick(e) {
  const el = e.target.closest('.cimg');
  if (!el || !e.target.closest('.cibar')) return;
  const m = imageById(el.dataset.img);
  if (!m) return;
  if (e.target.closest('[data-idel]')) return deleteImage(m.id);
  if (e.target.closest('[data-iopen]')) return openImage(m);
  if (e.target.closest('[data-iask]')) return commentOnImage(m, { x: 0, y: 0, w: 1, h: 1 });
}
/** A press on a picture: select and move it, resize it, or (Comment mode) pin or box an area. True when handled. */
function imageDown(e) {
  if (e.button !== 0 || cv.space || cv.focus) return false;
  const el = e.target.closest('.cimg');
  if (!el) {
    if (cv.isel && !e.target.closest('.cibar')) { cv.isel = null; paintImages(); }
    return false;
  }
  if (e.target.closest('.cibar')) return true;
  const m = imageById(el.dataset.img);
  if (!m || m._saving) return true;
  const cvEl = $('#cv');
  e.preventDefault();
  if (cv.nedit) commitNote();
  if (cv.nsel) { cv.nsel = null; paintNotes(); }
  if (cv.sel || cv.live) { cv.sel = null; cv.live = null; paintCanvas(); }
  if (cv.tool === 'comment') {
    closePop();
    const r = el.getBoundingClientRect();
    const fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), fy = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    cv.act = { kind: 'ibox', id: m.id, fx, fy, r, sx: e.clientX, sy: e.clientY, rg: null, moved: false };
    cvEl.setPointerCapture(e.pointerId);
    return true;
  }
  closePop();
  if (cv.isel !== m.id) { cv.isel = m.id; paintImages(); }
  if (readOnly()) return true;
  cv.act = e.target.closest('[data-irs]') ? { kind: 'ires', id: m.id, sx: e.clientX, w0: m.width, moved: false } : { kind: 'img', id: m.id, sx: e.clientX, sy: e.clientY, ax: m.x, ay: m.y, moved: false };
  cvEl.setPointerCapture(e.pointerId);
  return true;
}
function imageMove(e, a) {
  const m = imageById(a.id);
  const el = $('#ilayer [data-img="' + CSS.escape(a.id) + '"]');
  if (!m || !el) return;
  if (!a.moved && Math.abs(e.clientX - a.sx) + Math.abs(e.clientY - (a.sy == null ? e.clientY : a.sy)) < 4) return;
  if (a.kind === 'ibox') {
    a.moved = true;
    const fx = Math.max(0, Math.min(1, (e.clientX - a.r.left) / a.r.width)), fy = Math.max(0, Math.min(1, (e.clientY - a.r.top) / a.r.height));
    a.rg = { x: Math.min(a.fx, fx), y: Math.min(a.fy, fy), w: Math.abs(fx - a.fx), h: Math.abs(fy - a.fy) };
    return paintImages();
  }
  if (!a.moved) {
    a.moved = true;
    if (a.kind === 'img') { el.classList.add('ci-lift'); const bar = el.querySelector('.cibar'); if (bar) bar.remove(); $('#cv').classList.add('dragging'); }
  }
  if (a.kind === 'ires') {
    const ratio = m.height / m.width;
    a.w = Math.round(Math.max(40, a.w0 + (e.clientX - a.sx) / cv.z));
    el.style.width = a.w + 'px'; el.style.height = Math.round(a.w * ratio) + 'px';
    return;
  }
  a.x = Math.round(a.ax + (e.clientX - a.sx) / cv.z); a.y = Math.round(a.ay + (e.clientY - a.sy) / cv.z);
  el.style.left = a.x + 'px'; el.style.top = a.y + 'px';
}
function imageUp(a) {
  const el = $('#ilayer [data-img="' + CSS.escape(a.id) + '"]');
  if (el) el.classList.remove('ci-lift');
  $('#cv').classList.remove('dragging');
  const m = imageById(a.id);
  if (!m) return;
  if (a.kind === 'ibox') {
    // A click is a pin; a drag is a box.
    const rg = a.rg && (a.rg.w > 0.01 || a.rg.h > 0.01) ? a.rg : { x: a.fx, y: a.fy };
    return commentOnImage(m, rg);
  }
  if (!a.moved) return paintImages();
  if (a.kind === 'ires') {
    const ratio = m.height / m.width;
    m.width = a.w; m.height = Math.round(a.w * ratio);
    paintImages(); paintPins();
    return saveImageOps([{ op: 'put', id: m.id, width: m.width }]);
  }
  m.x = a.x; m.y = a.y;
  paintImages(); paintPins();
  saveImageOps([{ op: 'put', id: m.id, x: m.x, y: m.y }]);
}
/** Files dragged in from Finder or a browser, and pictures pasted from the clipboard. */
function hasFiles(dt) { return !!dt && Array.from(dt.types || []).includes('Files'); }
function wireImageDrop(el) {
  el.addEventListener('dragover', (e) => {
    if (!hasFiles(e.dataTransfer) || !isCanvas() || readOnly() || cv.tool === 'play') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    el.classList.add('idrop');
  });
  el.addEventListener('dragleave', (e) => { if (!e.relatedTarget || !el.contains(e.relatedTarget)) el.classList.remove('idrop'); });
  el.addEventListener('drop', (e) => {
    el.classList.remove('idrop');
    if (!hasFiles(e.dataTransfer) || !isCanvas() || cv.tool === 'play') return;
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files || []);
    const uri = (e.dataTransfer.getData('text/uri-list') || '').split(String.fromCharCode(10)).find((l) => /^https?:/.test(l.trim()));
    const p = toWorld(e.clientX, e.clientY);
    addImages(files, p.x, p.y, uri ? uri.trim() : undefined);
  });
}
document.addEventListener('paste', (e) => {
  if (!isCanvas() || !$('#cv') || editable(e.target) || state.tab === 'history' || state.edit) return;
  const files = Array.from((e.clipboardData && e.clipboardData.files) || []).filter((f) => IMG_TYPES.includes(f.type));
  if (!files.length) return;
  e.preventDefault();
  const r = $('#cv').getBoundingClientRect();
  const p = toWorld(r.left + r.width / 2, r.top + r.height / 2);
  // A paste lands near the middle of the view, beside any artboard there rather than behind it.
  addImages(files, p.x, p.y, undefined, true);
});

// ---- artboard controls -----------------------------------------------------------------
// canvas.json lists controls per board (or per page). The viewer draws them in a small island
// on the right of the board's name row, always visible. Stock ones (replay, pause, theme) are
// done by inspect.js inside the board with no code there; custom ones are sent to the board.
// Interact and Expand are added to every board. Their state lives here, for this session only.
const STOCK_CTL = {
  replay: { id: 'replay', label: 'Replay', icon: 'replay' },
  pause: { id: 'pause', label: 'Pause', icon: 'pause', toggle: true },
  theme: { id: 'theme', label: 'Dark', icon: 'moon', toggle: true },
};
const CI = (d) => sv(d, 14);
const CTL_ICON = {
  replay: CI('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>'),
  play: CI('<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>'),
  pause: CI('<path d="M9 5.5v13M15 5.5v13"/>'),
  sun: CI('<circle cx="12" cy="12" r="3.8"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>'),
  moon: CI('<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>'),
  'arrow-right': CI('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  'arrow-left': CI('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  'arrow-up': CI('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  'arrow-down': CI('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  shuffle: CI('<path d="M3.5 7h3c4.5 0 6.5 10 11 10H20M3.5 17h3c1.7 0 3-1.4 4-3.2M13.5 10.2c1-1.8 2.3-3.2 4-3.2H20"/><path d="M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5"/>'),
  grid: CI('<rect x="4" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2"/>'),
  eye: CI('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.7"/>'),
  layers: CI('<path d="M12 3.5 21 8.5l-9 5-9-5z"/><path d="M3 12.5l9 5 9-5"/>'),
  maximize: CI('<path d="M14.5 4.5h5v5M9.5 19.5h-5v-5M19.5 4.5l-6 6M4.5 19.5l6-6"/>'),
  minimize: CI('<path d="M19.5 4.5l-6 6M13.5 5.5v5h5M4.5 19.5l6-6M5.5 13.5h5v5"/>'),
  reset: CI('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>'),
  refresh: CI('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>'),
  plus: CI('<path d="M12 6v12M6 12h12"/>'),
  minus: CI('<path d="M6 12h12"/>'),
  check: CI('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  star: CI('<path d="M12 4l2.5 5.2 5.5.8-4 3.9.9 5.6L12 16.9 7.1 19.5l.9-5.6-4-3.9 5.5-.8z"/>'),
  list: CI('<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.8" cy="6.5" r=".9" fill="currentColor"/><circle cx="4.8" cy="12" r=".9" fill="currentColor"/><circle cx="4.8" cy="17.5" r=".9" fill="currentColor"/>'),
  type: CI('<path d="M5 6.5V5h14v1.5M12 5v14M9 19h6"/>'),
  image: CI('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-9 8.5"/>'),
  zap: CI('<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>'),
  hand: sv('<path d="M8.5 12.5V6a1.5 1.5 0 0 1 3 0v5"/><path d="M11.5 10.5V4.8a1.5 1.5 0 0 1 3 0v5.7"/><path d="M14.5 10.5V6.3a1.5 1.5 0 0 1 3 0v7.2a6.5 6.5 0 0 1-6.5 6.5h-.6a5 5 0 0 1-4.2-2.3l-2.4-3.8a1.4 1.4 0 0 1 2.2-1.7l2 2"/>', 14),
  // A cursor clicking: "you can use this", for interactive boards and the Interact control.
  click: CI('<path d="M9.5 9.5l10 3.8-4.4 1.5-1.5 4.4z"/><path d="M5.6 3.6l.7 2.5M3.6 5.6l2.5.7M10.6 4l-1.1 2.2M4 10.6l2.2-1.1"/>'),
  more: CI('<circle cx="6" cy="12" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="18" cy="12" r="1.1" fill="currentColor"/>'),
};
/** Declared controls that fit before the rest fold into More. */
const CTL_SHOWN = 5;

/** Does this board's content take clicks or typing? Declared in canvas.json, else what the board's
 *  page showed (buttons, fields, links), else no. Controls alone don't make a board interactive. */
function isInteractive(b) {
  if (!b || b.mode === 'static') return false;
  if (typeof b.interactive === 'boolean') return b.interactive;
  return !!cv.inter[b.id];
}
function boardControls(b) {
  const list = b.controls || currentPage().controls || [];
  return list.map((c) => (typeof c === 'string' ? STOCK_CTL[c] : c)).filter(Boolean);
}
function ctlState(id) {
  return (cv.ctl[id] = cv.ctl[id] || { paused: false, theme: null, dark: false, choice: {}, toggles: {}, disabled: {} });
}
/** A control's icon, label and whether it is on, right now. */
function ctlLook(c, s, boardId) {
  let icon = c.icon, label = c.label, on = false;
  if (c.id === 'pause') { on = s.paused; icon = on ? 'play' : 'pause'; label = on ? 'Play' : 'Pause'; }
  else if (c.id === 'theme') { const dark = s.theme ? s.theme === 'dark' : s.dark; on = !!s.theme; icon = dark ? 'sun' : 'moon'; label = dark ? 'Light' : 'Dark'; }
  else if (c.id === 'interact') { on = cv.live === boardId || cv.tool === 'play'; label = on ? 'Stop interacting' : 'Interact'; }
  else if (c.toggle) on = !!s.toggles[c.id];
  return { icon, label, on };
}
/** One control as a button (or a small choice), as it looks right now. */
function ctlHtml(c, s, boardId) {
  const dis = s.disabled[c.id] ? ' disabled' : '';
  const at = ' data-ctl="' + esc(c.id) + '" data-for="' + esc(boardId) + '"';
  if (c.options) {
    const val = s.choice[c.id] || c.options[0];
    return '<span class="abseg" role="group" aria-label="' + esc(c.label) + '">' + c.options.map((o) => '<button' + at + ' data-v="' + esc(o) + '" aria-pressed="' + (o === val) + '"' + dis + '>' + esc(o) + '</button>').join('') + '</span>';
  }
  const { icon, label, on } = ctlLook(c, s, boardId);
  const svg = icon && CTL_ICON[icon];
  return '<button class="abt' + (on ? ' on' : '') + (svg ? '' : ' txt') + '"' + at + (svg ? ' data-tip="' + esc(label) + '" aria-label="' + esc(label) + '"' : '') + (c.toggle ? ' aria-pressed="' + on + '"' : '') + dis + '>' + (svg || '<span>' + esc(label) + '</span>') + '</button>';
}
function menuRow(c, s, boardId, cls) {
  const at = ' data-ctl="' + esc(c.id) + '" data-for="' + esc(boardId) + '"' + (s.disabled[c.id] ? ' disabled' : '');
  if (c.options) {
    const val = s.choice[c.id] || c.options[0];
    return '<div class="abm-grp ' + cls + '"><div class="abm-h">' + esc(c.label) + '</div>' + c.options.map((o) => '<button role="menuitemradio" aria-checked="' + (o === val) + '"' + at + ' data-v="' + esc(o) + '">' + (o === val ? CTL_ICON.check : '<i></i>') + esc(o) + '</button>').join('') + '</div>';
  }
  const { icon, label, on } = ctlLook(c, s, boardId);
  return '<button role="menuitem" class="' + cls + (on ? ' on' : '') + '"' + at + '>' + ((icon && CTL_ICON[icon]) || '<i></i>') + esc(label) + '</button>';
}
/** The island above a board: its declared controls, then Interact and Expand. */
function toolsHtml(b, fit) {
  const s = ctlState(b.id);
  const ctls = boardControls(b);
  const cut = ctls.length > CTL_SHOWN ? CTL_SHOWN - 1 : ctls.length;
  const n = Math.min(cut, fit == null ? cut : fit);
  const view = (!isInteractive(b) ? [] : [{ id: 'interact', label: 'Interact', icon: 'click', toggle: true }]).concat([{ id: 'expand', label: 'Expand', icon: 'maximize' }]);
  let html = '', stock = null;
  ctls.slice(0, cut).forEach((c, i) => {
    const isStock = !!STOCK_CTL[c.id];
    const out = i >= n ? ' out' : '';
    if (stock === true && !isStock) html += '<span class="sep abi' + out + '"></span>';
    stock = isStock;
    html += '<span class="abi' + out + '" data-i="' + i + '">' + ctlHtml(c, s, b.id) + '</span>';
  });
  if (n) html += '<span class="sep abi"></span>';
  html += view.map((c) => '<span class="abi">' + ctlHtml(c, s, b.id) + '</span>').join('');
  // More holds what didn't fit; when the board is too small on screen it holds everything.
  const rows = ctls.map((c, i) => menuRow(c, s, b.id, i < n ? 'fit' : 'over')).join('') + '<hr class="fit">' + view.map((c) => menuRow(c, s, b.id, 'fit')).join('');
  const open = cv.ctlMenu === b.id;
  html += '<span class="abmore' + (n < ctls.length ? ' has' : '') + '"><button class="abt" data-ctl-more="' + esc(b.id) + '" data-tip="More" aria-label="More" aria-expanded="' + open + '">' + CTL_ICON.more + '</button>' +
    (open ? '<div class="abm" role="menu">' + rows + '</div>' : '') + '</span>';
  return html;
}
function prepareTools(node, b) {
  const full = toolsHtml(b);
  if (node._tools === full) return false;
  node._tools = full;
  const tools = node.querySelector('.ab-tools');
  tools.innerHTML = full;
  node.classList.remove('tight');
  tools.querySelector('.abmore').classList.add('has');
  node._fit = null;
  return true;
}
function measureTools(node) {
  const tools = node.querySelector('.ab-tools');
  const ow = (x) => (x ? x.offsetWidth : 0);
  const items = [...tools.querySelectorAll('.abi[data-i]')];
  node._tw = {
    items: items.map((x) => ow(x.firstElementChild) + 1 + (x.previousElementSibling && x.previousElementSibling.classList.contains('sep') ? 7 : 0)),
    view: [...tools.querySelectorAll('.abi:not([data-i]):not(.sep)')].reduce((t, x) => t + ow(x.firstElementChild) + 1, 0),
    more: ow(tools.querySelector('.abmore')) + 1,
  };
}
/** The island's size on screen: a little smaller below 100% zoom, about 12% larger at 100% and growing above it
 *  (up to 1.4x), so it stays in proportion with the board without ever getting huge. */
function toolsScale() { return Math.max(0.78, Math.min(1.4, 0.6 + 0.52 * cv.z)); }
/** Declared controls fold into More one at a time as the board gets small on screen, and
 *  come back as you zoom in. Too small for even Interact and Expand: everything folds. */
function fitTools(node, b) {
  const m = node._tw;
  if (!m) return;
  const k = toolsScale();
  const room = Math.min(b.width * cv.z - 88, b.width * cv.z * 0.6) / k; // the name keeps at least 40%
  const all = boardControls(b).length;
  const width = (n) => 2 + m.view + m.items.slice(0, n).reduce((t, x) => t + x, 0) + (n ? 7 : 0) + (n < all ? m.more : 0);
  let n = m.items.length;
  while (n > 0 && width(n) > room) n--;
  const tight = width(n) > room;
  node.classList.toggle('tight', tight);
  node.style.setProperty('--tk', k);
  node.style.setProperty('--lk', Math.max(1, k)); // the name grows with the island, never shrinks
  node.style.setProperty('--tw', (tight ? 2 + m.more : width(n)) + 'px');
  if (node._fit !== n) { node._fit = n; node.querySelector('.ab-tools').innerHTML = toolsHtml(b, n); }
}
function sendControl(boardId, id, value) {
  const f = $('#world [data-board="' + CSS.escape(boardId) + '"] iframe');
  if (f && f.contentWindow) f.contentWindow.postMessage({ arteffect: 1, type: 'control', id, value }, '*');
}
/** After a board (re)loads, put back what its controls had set. */
function restoreControls(boardId) {
  const s = cv.ctl[boardId];
  if (!s) return;
  if (s.theme) sendControl(boardId, 'theme', s.theme);
  if (s.paused) sendControl(boardId, 'pause', true);
  for (const [id, v] of Object.entries(s.choice)) sendControl(boardId, id, v);
  for (const [id, v] of Object.entries(s.toggles)) if (v) sendControl(boardId, id, true);
}
function pressControl(boardId, id, v, all) {
  const b = currentPage().artboards.find((x) => x.id === boardId);
  if (!b) return;
  if (id === 'interact') {
    // With the dock's Interact on, every interactive board is in use: stopping one stops them all.
    if (cv.tool === 'play') return setTool('select');
    cv.live = cv.live === boardId ? null : boardId; cv.sel = boardId;
    // From Comment, using a board means leaving Comment: the dock moves to Interact with it.
    if (cv.live && cv.tool === 'comment') return setTool('select', true);
    return paintCanvas();
  }
  if (id === 'expand') return expandBoard(boardId);
  const s = ctlState(boardId);
  const c = boardControls(b).find((x) => x.id === id);
  if (!c) return;
  // ⌥-click a stock control: the same on every board on the page that has it.
  const others = all && STOCK_CTL[id] ? currentPage().artboards.filter((x) => x.id !== boardId && boardControls(x).some((y) => y.id === id)) : [];
  if (id === 'replay') { s.paused = false; sendControl(boardId, 'replay'); for (const o of others) { ctlState(o.id).paused = false; sendControl(o.id, 'replay'); } }
  else if (id === 'pause') { s.paused = !s.paused; sendControl(boardId, 'pause', s.paused); for (const o of others) { ctlState(o.id).paused = s.paused; sendControl(o.id, 'pause', s.paused); } }
  else if (id === 'theme') {
    const to = s.theme ? null : s.dark ? 'light' : 'dark';
    s.theme = to;
    sendControl(boardId, 'theme', to);
    // Every other board ends up showing the same theme as this one.
    for (const o of others) { const os = ctlState(o.id); const want = to || (s.dark ? 'dark' : 'light'); os.theme = (want === 'dark') === os.dark ? null : want; sendControl(o.id, 'theme', os.theme); }
  } else if (c.options) { s.choice[id] = v; sendControl(boardId, id, v); }
  else if (c.toggle) { s.toggles[id] = !s.toggles[id]; sendControl(boardId, id, s.toggles[id]); }
  else sendControl(boardId, id);
  cv.ctlMenu = null;
  paintCanvas();
}
function onToolsClick(e) {
  const more = e.target.closest('[data-ctl-more]');
  if (more) { cv.ctlMenu = cv.ctlMenu === more.dataset.ctlMore ? null : more.dataset.ctlMore; return paintCanvas(); }
  const t = e.target.closest('[data-ctl]');
  if (!t || t.disabled) return;
  e.stopPropagation();
  pressControl(t.dataset.for, t.dataset.ctl, t.dataset.v, e.altKey);
}

// ---- Expand: one board fills the canvas, ready to use ---------------------------------------
// The board keeps its frame (and whatever state it is in): the canvas zooms to it and hides
// the rest, so nothing reloads. Esc or the collapse button puts the canvas back.
function expandBoard(id, fill) {
  const b = currentPage().artboards.find((x) => x.id === id);
  if (!b) return;
  if (!cv.focus) cv.focus = { prev: { z: cv.z, tx: cv.tx, ty: cv.ty } };
  cv.focus.board = id;
  cv.focus.fill = fill === undefined ? !!cv.focus.fill : fill;
  cv.sel = id;
  cv.live = isInteractive(b) ? id : null;
  cv.ctlMenu = null;
  paintCanvas();
  animateView(focusView(b));
}
function focusView(b) {
  const r = $('#cv').getBoundingClientRect();
  // Clear of the bar on top, and of the mode dock at the bottom when the board shows it.
  const top = 60, pad = 24, bottom = isInteractive(b) ? 76 : 24;
  const z = Math.min(4, cv.focus.fill ? (r.width - pad * 2) / b.width : Math.min((r.width - pad * 2) / b.width, (r.height - top - bottom) / b.height));
  return { z, tx: (r.width - b.width * z) / 2 - b.x * z, ty: (cv.focus.fill ? top : top + (r.height - top - bottom - b.height * z) / 2) - b.y * z };
}
/** Expand pins the board: in Fill, the wheel scrolls through a board taller than the screen,
 *  and that's the only way it moves. Returns the allowed range for cv.ty. */
function focusScroll() {
  const b = cv.focus && currentPage().artboards.find((x) => x.id === cv.focus.board);
  if (!b || !cv.focus.fill) return null;
  const r = $('#cv').getBoundingClientRect();
  const top = 60, bottom = isInteractive(b) ? 76 : 24;
  const max = top - b.y * cv.z, min = Math.min(max, r.height - bottom - (b.y + b.height) * cv.z);
  return { min, max };
}
function collapseBoard(quiet) {
  if (!cv.focus) return;
  const prev = cv.focus.prev;
  cv.focus = null;
  cv.live = null;
  paintCanvas();
  if (!quiet) animateView(prev);
}
function paintFocus() {
  const el = $('#cv');
  if (!el) return;
  const page = currentPage();
  const b = cv.focus && page.artboards.find((x) => x.id === cv.focus.board);
  if (cv.focus && !b) { cv.focus = null; cv.live = null; }
  el.classList.toggle('focusing', !!b);
  el.classList.toggle('fx-int', !!b && isInteractive(b));
  let bar = $('#fxbar');
  if (!b) { if (bar) bar.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'fxbar'; bar.className = 'fxbar cv-ui'; el.appendChild(bar); bar.addEventListener('click', onFocusClick); }
  const i = page.artboards.indexOf(b), n = page.artboards.length, s = ctlState(b.id);
  const ctls = boardControls(b);
  const html = '<div class="isl fx-l" role="toolbar" aria-label="Expanded board">' +
    '<button class="ib" data-fx="close" data-tip="Back to the canvas   Esc" aria-label="Back to the canvas">' + CTL_ICON.minimize + '</button>' +
    '<span class="fx-name" title="' + esc(b.name) + '">' + esc(b.name) + '</span>' +
    (n > 1 ? '<span class="sep"></span><button class="ib" data-fx="prev" data-tip="Previous board" aria-label="Previous board">' + J.prev + '</button><span class="fx-n">' + (i + 1) + ' of ' + n + '</span><button class="ib" data-fx="next" data-tip="Next board" aria-label="Next board">' + J.next + '</button>' : '') +
    '</div><div class="isl fx-r" role="toolbar" aria-label="Board controls">' +
    (ctls.length ? '<span class="ab-tools in">' + ctls.map((c) => ctlHtml(c, s, b.id)).join('') + '</span><span class="sep"></span>' : '') +
    '<span class="segs">' + ['Fit', 'Fill'].map((o) => '<button data-fx="fit" data-v="' + o + '" aria-pressed="' + ((o === 'Fill') === !!cv.focus.fill) + '" data-tip="' + (o === 'Fit' ? 'Whole board in view' : 'Full width, scroll for the rest') + '">' + o + '</button>').join('') + '</span></div>';
  if (bar.dataset.html !== html) { bar.innerHTML = html; bar.dataset.html = html; }
}
function onFocusClick(e) {
  const t = e.target.closest('[data-fx]');
  if (t) {
    const page = currentPage(), i = page.artboards.findIndex((x) => x.id === cv.focus.board), n = page.artboards.length;
    if (t.dataset.fx === 'close') return collapseBoard();
    if (t.dataset.fx === 'prev' || t.dataset.fx === 'next') return expandBoard(page.artboards[(i + (t.dataset.fx === 'next' ? 1 : n - 1)) % n].id);
    if (t.dataset.fx === 'fit') return expandBoard(cv.focus.board, t.dataset.v === 'Fill');
  }
  onToolsClick(e);
}

// ---- loading artboards ----------------------------------------------------------------
// A board with many artboards would start every frame at once, and the ones on screen would
// wait behind the rest. Frames load a few at a time instead, nearest the middle of the screen
// first, and only once they are on screen or close to it; one that has loaded stays loaded.
const FRAME_SLOTS = 4;
const ld = { busy: new Set(), raf: 0 };

// ---- live boards ------------------------------------------------------------------------
// A live board shows a route of the repo's running app (canvas "app" + artboard "path"),
// through a proxy on its own port that adds the comment picker (see src/live.ts). The app's
// own hot reload updates the board; the viewer only watches whether the app answers.
const lvb = { ex: null, st: null, busy: false, timer: 0, seen: {}, err: {}, stepErr: {} };
function liveApp() { return state.detail && state.detail.canvas && state.detail.canvas.app || null; }
function liveOrigins() { return lvb.st && lvb.st.origin ? [lvb.st.origin] : []; }
async function syncLive() {
  const app = liveApp();
  if (!app || !state.current) { lvb.ex = null; lvb.st = null; return; }
  if (lvb.busy) return;
  lvb.busy = true;
  const ex = state.current;
  try {
    const st = await api('/api/exhibits/' + encodeURIComponent(ex) + '/live');
    if (state.current !== ex) return;
    const was = lvb.ex === ex && lvb.st ? lvb.st.status + '|' + lvb.st.origin + '|' + lvb.st.log.length : '';
    lvb.ex = ex; lvb.st = st;
    if (was !== st.status + '|' + st.origin + '|' + st.log.length && $('#cv')) paintCanvas();
  } catch (e) {
    if (state.current === ex) { lvb.ex = ex; lvb.st = { status: 'down', origin: '', log: [], error: e.message || String(e) }; }
  } finally { lvb.busy = false; }
}
setInterval(() => { if (paneVisible && liveApp() && $('#cv')) syncLive(); }, 2000);
/** Posts a comment on a live board with the app's build error, for the agent to fix. */
async function liveAskFix(boardId) {
  const text = lvb.err[boardId];
  if (!text || readOnly()) return;
  try {
    const out = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/comments', { body: 'The app shows a build error. Please fix it.' + String.fromCharCode(10, 10) + text, anchor: { page: cv.page, artboard: boardId, x: 0.5, y: 0.05 } });
    state.openThread = out.thread.id;
    cv.pop = { thread: out.thread.id };
  } catch (e) { return toast('Could not save: ' + e.message); }
  refresh([]);
}
function fixLabel() { const o = state.onEx && state.onEx.owner; return 'Ask ' + (o && o.name ? o.name : 'an agent') + ' to fix'; }
async function liveStart() {
  try { await post('/api/exhibits/' + encodeURIComponent(state.current) + '/live/start', {}); }
  catch (e) { return toast(e.message || String(e)); }
  if (lvb.st) lvb.st.status = 'starting';
  paintCanvas();
  syncLive();
}
function liveOverlay(b, st) {
  const app = liveApp();
  if (st === 'starting') {
    const log = lvb.st && lvb.st.log ? lvb.st.log.slice(-8).join(String.fromCharCode(10)) : '';
    return '<div class="lvb-card"><div class="lvb-spin"></div><b>Starting</b><span>Waiting for <code>' + esc(app.url.replace('http://', '')) + '</code></span>' + (log ? '<pre>' + esc(log) + '</pre>' : '') + '</div>';
  }
  if (st === 'wait') return '<div class="lvb-card"><div class="lvb-spin"></div><span>Connecting to <code>' + esc(app.url.replace('http://', '')) + '</code></span></div>';
  const why = lvb.st && lvb.st.error ? esc(lvb.st.error) : '<code>' + esc(app.url.replace('http://', '')) + '</code> isn’t answering';
  const log = lvb.st && lvb.st.log && lvb.st.log.length > 1 ? '<pre>' + esc(lvb.st.log.slice(-6).join(String.fromCharCode(10))) + '</pre>' : '';
  return '<div class="lvb-card"><b>The app isn’t running</b><span>' + why + '</span>' +
    (app.start && !readOnly() ? '<button data-lvstart>Start dev server</button><span style="font-size:12px">Runs <code>' + esc(app.start) + '</code> from the repo</span>' : '<span style="font-size:12px">Start it, and the board connects by itself</span>') + log + '</div>';
}

function scheduleFrames() {
  if (!ld.raf) ld.raf = requestAnimationFrame(() => { ld.raf = 0; loadFrames(); });
}

/** The screen in canvas units, grown by half a screen on every side. */
function nearView() {
  const el = $('#cv');
  const r = el.getBoundingClientRect();
  const w = (r.width || innerWidth) / cv.z, h = (r.height || innerHeight) / cv.z;
  const x = -cv.tx / cv.z, y = -cv.ty / cv.z;
  return { x0: x - w / 2, y0: y - h / 2, x1: x + w * 1.5, y1: y + h * 1.5, cx: x + w / 2, cy: y + h / 2 };
}

function loadFrames() {
  const world = $('#world');
  if (!paneVisible || !world || !$('#cv') || !state.detail || !state.detail.canvas) return;
  // Wait for the first Fit, so "on screen" means what the person will see.
  if (!cv.fitted[cv.page]) return;
  for (const f of ld.busy) if (!f.isConnected) ld.busy.delete(f);
  if (ld.busy.size >= FRAME_SLOTS) return;
  const v = nearView();
  const want = [];
  for (const b of currentPage().artboards) {
    if (b.x + b.width < v.x0 || b.x > v.x1 || b.y + b.height < v.y0 || b.y > v.y1) continue;
    const node = world._boards.get(b.id);
    const f = node && node.querySelector('iframe');
    if (!f || !f.dataset.src || f.dataset.set === f.dataset.src || ld.busy.has(f)) continue;
    want.push({ f, d: Math.hypot(b.x + b.width / 2 - v.cx, b.y + b.height / 2 - v.cy) });
  }
  want.sort((a, b) => a.d - b.d);
  for (const { f } of want) {
    if (ld.busy.size >= FRAME_SLOTS) break;
    startFrame(f);
  }
  perfMaybeSend();
}

function startFrame(f) {
  ld.busy.add(f);
  f.dataset.set = f.dataset.src;
  perfMark(f, 'started');
  let timer = 0;
  const done = (loaded) => {
    clearTimeout(timer);
    f.removeEventListener('load', onLoad);
    perfMark(f, loaded ? 'loaded' : 'gaveUp');
    ld.busy.delete(f);
    scheduleFrames();
  };
  const onLoad = () => done(true);
  // A page that never finishes loading gives its slot to the next one after a while.
  timer = setTimeout(() => done(false), 8000);
  f.addEventListener('load', onLoad);
  f.src = f.dataset.src;
}

// ---- load timings (local only: posted to this viewer's server, see "arteffect perf dump") ----
let perfRec = null;

function perfBrowser() {
  const ua = navigator.userAgent;
  return ua.includes('Chrome/') ? 'chromium' : ua.includes('Firefox/') ? 'firefox' : ua.includes('AppleWebKit/') ? 'webkit' : 'other';
}

/** Notes when an artboard frame was queued, started or loaded, for the current board load. */
function perfMark(frame, what) {
  const ab = frame.closest('.ab');
  if (!ab || !state.detail) return;
  const page = cv.page, version = state.detail.shownVersion || state.detail.version;
  if (what === 'queued' && (!perfRec || perfRec.exhibit !== state.current || perfRec.page !== page || perfRec.version !== version)) {
    perfSend();
    const f = state.fetched && state.fetched.id === state.current ? state.fetched.ms : undefined;
    state.fetched = null;
    perfRec = { exhibit: state.current, page, version, t0: performance.now(), startedAt: Date.now(), fetchMs: f, timings: {}, sent: false };
  }
  if (!perfRec || perfRec.sent || perfRec.exhibit !== state.current) return;
  const t = perfRec.timings[ab.dataset.board] || (perfRec.timings[ab.dataset.board] = { id: ab.dataset.board });
  t[what] = performance.now() - perfRec.t0;
  if (what === 'started' && ab.classList.contains('static')) t.static = true;
  if (what === 'loaded') perfMaybeSend();
}

/** Sends the record once every artboard on or near the screen has loaded. */
function perfMaybeSend() {
  if (!perfRec || perfRec.sent || ld.busy.size) return;
  const ts = Object.values(perfRec.timings);
  if (!ts.some((t) => t.loaded !== undefined)) return;
  // Something near the screen still waiting means more loads are coming.
  if (ts.some((t) => t.started !== undefined && t.loaded === undefined && t.gaveUp === undefined)) return;
  perfSend();
}

function perfSend() {
  if (!perfRec || perfRec.sent) return;
  perfRec.sent = true;
  const ts = Object.values(perfRec.timings);
  const loaded = ts.map((t) => t.loaded).filter((n) => n !== undefined);
  if (!loaded.length) return;
  post('/api/perf', {
    exhibit: perfRec.exhibit, page: perfRec.page, version: perfRec.version, browser: perfBrowser(), startedAt: perfRec.startedAt,
    fetchMs: perfRec.fetchMs, firstMs: Math.min(...loaded), allMs: Math.max(...loaded), boards: ts.length, loadedBoards: loaded.length, zoom: cv.z, timings: ts,
  }).catch(() => {});
}

// ---- new artboards from a comment on empty space ------------------------------------
// A comment on empty canvas space can ask an agent for new artboards. The agent posts a plan
// (frames with a name, a place and a size); they show here at that size with the Loom light,
// its cursor sits on the one it is drafting, and each one becomes a real artboard when it lands.
const LOOM = '<div class="loom" aria-hidden="true"><i class="loom-orb o1"></i><i class="loom-orb o2"></i><i class="loom-orb o3"></i></div>';
const CURSOR_TINT = { 'claude-code': '#D97757', codex: '#5b5fe6', cursor: '#3a3a38', opencode: '#6b6b66' };
const PLAN_STALL_MS = 120000;
/** A point in canvas units for a comment anchor: its spot on empty space, or its spot on its artboard. */
function anchorPoint(a) {
  if (!a) return null;
  const onImg = imageAnchorAt(a);
  if (onImg) return onImg;
  if (a.at) return { x: a.at.x, y: a.at.y };
  const b = a.artboard && currentPage().artboards.find((x) => x.id === a.artboard);
  if (!b) return null;
  const pt = pinAt(a);
  return { x: b.x + pt.x * b.width, y: b.y + pt.y * b.height };
}
function toWorld(clientX, clientY) {
  const r = $('#cv').getBoundingClientRect();
  return { x: (clientX - r.left - cv.tx) / cv.z, y: (clientY - r.top - cv.ty) / cv.z };
}
function rectGap(b, p) {
  const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.width)), dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.height));
  return Math.hypot(dx, dy);
}
/** The artboard nearest a point on empty space, if it is close enough to be what "this" means. */
function nearBoard(p) {
  let best = null, bestD = Infinity;
  for (const b of currentPage().artboards) {
    const d = rectGap(b, p);
    if (d < bestD) { best = b; bestD = d; }
  }
  return best && bestD <= Math.max(480, Math.max(best.width, best.height) * 0.75) ? best : null;
}
function openPlans() { return ((state.detail && state.detail.plans) || []).filter((pl) => pl.status === 'open' && pl.page === cv.page); }
function planFor(threadId) { return ((state.detail && state.detail.plans) || []).find((pl) => pl.thread === threadId && pl.status === 'open') || null; }
/** The thread's newest plan in any state (stopped and closed ones stay in the detail for a minute). */
function lastPlanFor(threadId) { return ((state.detail && state.detail.plans) || []).filter((pl) => pl.thread === threadId).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))[0] || null; }
/** Where a new artboard would go next to the nearest one: below it or to its right, whichever side the pointer is on, clear of anything already there. */
function slotFor(p) {
  const b = nearBoard(p);
  if (!b) return null;
  const gap = 64;
  const right = p.x > b.x + b.width && p.y < b.y + b.height;
  const taken = currentPage().artboards.concat(...openPlans().map((pl) => pl.frames.filter((f) => f.status !== 'ready')));
  const hit = (r) => taken.some((t) => r.x < t.x + t.width + 8 && r.x + r.width + 8 > t.x && r.y < t.y + t.height + 8 && r.y + r.height + 8 > t.y);
  let r = { x: right ? b.x + b.width + gap : b.x, y: right ? b.y : b.y + b.height + gap, width: b.width, height: b.height };
  for (let i = 0; i < 24 && hit(r); i++) {
    if (right) r.y += b.height + gap; else r.x += b.width + gap;
  }
  return { rect: r, near: b };
}
function paintSlot(e) {
  const world = $('#world');
  if (!world) return;
  let g = world.querySelector('.slot');
  const show = e && cv.tool === 'comment' && !cv.act && !cv.space && !cv.pop && !readOnly() && !e.target.closest('.ab, .pf, .cv-ui, .fb, .pin, .acur');
  const s = show ? slotFor(toWorld(e.clientX, e.clientY)) : null;
  if (!s) { if (g) g.classList.remove('on'); return; }
  if (!g) {
    g = document.createElement('div');
    g.className = 'slot';
    g.setAttribute('aria-hidden', 'true');
    g.innerHTML = '<div class="slot-label">New artboard</div><div class="slot-body">' + LOOM + '</div>';
    world.appendChild(g);
  }
  // Appear in place the first time; glide between spots after that.
  if (!g.classList.contains('on')) g.style.transition = 'none';
  g.style.left = s.rect.x + 'px'; g.style.top = s.rect.y + 'px';
  g.style.width = s.rect.width + 'px'; g.style.height = s.rect.height + 'px';
  void g.offsetWidth;
  g.style.transition = '';
  g.classList.add('on');
}
/** A click on empty space in comment mode: a new comment there, naming the artboard nearest it. */
function commentAt(clientX, clientY) {
  if (readOnly()) return toast('Old versions are read only');
  const p = toWorld(clientX, clientY);
  const near = nearBoard(p);
  cv.pop = { anchor: Object.assign({ page: cv.page, at: { x: Math.round(p.x), y: Math.round(p.y) } }, near ? { near: near.id } : {}) };
  paintSlot(null);
  paintPins();
  paintPop();
}
function planStatus(pl) {
  const n = pl.frames.length;
  const ready = pl.frames.filter((f) => f.status === 'ready').length;
  const failed = pl.frames.filter((f) => f.status === 'failed').length;
  const drafting = n - ready - failed;
  const quiet = Date.now() - Date.parse(pl.updatedAt);
  if (quiet > PLAN_STALL_MS && drafting) return { text: 'No word for ' + Math.round(quiet / 60000) + ' min', idle: true };
  if (pl.note) return { text: pl.note };
  if (!drafting && failed) return { text: failed === 1 ? '1 couldn\\u2019t be drafted' : failed + ' couldn\\u2019t be drafted' };
  if (ready) return { text: ready + ' of ' + n + ' ready' };
  return { text: 'Drafting ' + n + (n === 1 ? ' artboard' : ' artboards') };
}
function cursorNode(world, key, au) {
  let c = world.querySelector('.acur[data-cur="' + CSS.escape(key) + '"]');
  if (c) { c.classList.remove('gone'); return c; }
  const ag = agentOf(au);
  c = document.createElement('div');
  c.className = 'acur enter';
  c.dataset.cur = key;
  c.innerHTML = '<div class="in"><div class="bob"><svg class="arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 2.5 16.5 9.2 10.3 10.6 7.4 16.6Z" fill="' + ((ag && CURSOR_TINT[ag.kind]) || '#4f5bd5') + '" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>' +
    '<div class="pill" role="status"><span class="lg">' + (ag ? '<img src="' + LOGO(ag.kind) + '" alt="">' : I.spark) + '</span><b>' + esc(agentLabel(au)) + '</b><span class="st"></span><button class="stop" type="button">Stop</button></div></div></div>';
  world.appendChild(c);
  return c;
}
function placeCursor(c, x, y, text, idle, plan) {
  c.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  const st = c.querySelector('.st');
  if (st.textContent !== text) st.textContent = text;
  c.classList.toggle('idle', !!idle);
  const stop = c.querySelector('.stop');
  stop.style.display = plan && !readOnly() ? '' : 'none';
  stop.onclick = plan ? () => stopPlanNow(plan) : null;
  stop.setAttribute('aria-label', 'Stop ' + c.querySelector('b').textContent);
}
/** Paints every plan on this page: placeholders, failed frames, cursors, and the moment a board lands. */
function paintPlans() {
  const world = $('#world');
  if (!world || !state.detail || !state.detail.canvas) return;
  const plans = (state.detail.plans || []).filter((pl) => pl.page === cv.page);
  const seen = cv.plans || (cv.plans = {});
  const keepF = new Set(), keepC = new Set();
  for (const pl of plans) {
    const was = seen[pl.id];
    if (pl.status === 'open') {
      const quiet = Date.now() - Date.parse(pl.updatedAt) > PLAN_STALL_MS;
      let i = 0;
      for (const f of pl.frames) {
        if (f.status === 'ready') continue;
        const key = pl.id + '/' + f.id;
        keepF.add(key);
        let node = world.querySelector('.pf[data-pf="' + CSS.escape(key) + '"]');
        if (!node) {
          node = document.createElement('div');
          node.className = 'pf enter';
          node.dataset.pf = key;
          node.style.setProperty('--stagger', (i * 60) + 'ms');
          node.style.setProperty('--phase', (-(i * 1700) % 9000) + 'ms');
          world.appendChild(node);
        }
        i++;
        const k = f.status + '|' + f.name + '|' + (f.reason || '');
        if (node.dataset.k !== k) {
          node.dataset.k = k;
          const ag = agentOf(pl.agent);
          const label = '<div class="pf-label">' + (ag ? '<span class="who"><img src="' + LOGO(ag.kind) + '" alt=""></span>' : '') + '<span>' + esc(f.name) + '</span></div>';
          node.innerHTML = label + '<div class="pf-body">' + (f.status === 'failed'
            ? '<div class="pf-fail"><b>Couldn\\u2019t draft this one</b><span>' + esc(f.reason || 'The agent gave up on it.') + '</span>' + (readOnly() ? '' : '<div class="row"><button type="button" data-retry="' + esc(f.id) + '">Retry</button><button type="button" class="q" data-remove="' + esc(f.id) + '">Remove</button></div>') + '</div>'
            : LOOM) + '</div>';
          node.querySelectorAll('[data-retry]').forEach((b) => (b.onclick = () => frameAct(b.dataset.retry, 'retry')));
          node.querySelectorAll('[data-remove]').forEach((b) => (b.onclick = () => frameAct(b.dataset.remove, 'remove')));
          node.setAttribute('aria-label', f.status === 'failed' ? f.name + ': could not be drafted' : f.name + ': ' + agentLabel(pl.agent) + ' is drafting it');
        }
        node.classList.toggle('failed', f.status === 'failed');
        node.classList.toggle('stall', quiet);
        node.style.left = f.x + 'px'; node.style.top = f.y + 'px';
        node.style.width = f.width + 'px'; node.style.height = f.height + 'px';
      }
      // The cursor sits on the frame it is drafting, else the next one still drafting, else the last to land.
      const on = pl.frames.find((f) => f.id === pl.focus && f.status === 'drafting') || pl.frames.find((f) => f.status === 'drafting') || pl.frames.find((f) => f.status === 'failed') || pl.frames[pl.frames.length - 1];
      if (on) {
        keepC.add('plan:' + pl.id);
        const s = planStatus(pl);
        placeCursor(cursorNode(world, 'plan:' + pl.id, pl.agent), on.x + on.width * 0.62, on.y + on.height * 0.42, s.text, s.idle, pl);
      }
    }
    // A board that was drafting a moment ago and now exists: reveal it.
    if (was) {
      for (const f of pl.frames) {
        if (f.status === 'ready' && was.frames[f.id] === 'drafting') {
          const ab = world.querySelector('[data-board="' + CSS.escape(f.id) + '"]');
          if (ab) landBoard(ab);
        }
      }
      if (was.status === 'open' && pl.status === 'stopped') {
        const kept = pl.frames.filter((f) => f.status === 'ready').length;
        toast('Stopped ' + agentLabel(pl.agent) + '. Kept ' + kept + ' of ' + pl.frames.length + '.', readOnly() ? null : { label: 'Undo', run: () => planAct('/plans/' + encodeURIComponent(pl.id) + '/resume') });
      } else if (was.status === 'open' && pl.status === 'closed') {
        const landed = pl.frames.filter((f) => f.status === 'ready');
        if (landed.length) toast(landed.length === 1 ? '1 new artboard' : landed.length + ' new artboards', { label: 'Show', run: () => showBoards(landed.map((f) => f.id)) });
      }
    }
    seen[pl.id] = { status: pl.status, frames: Object.fromEntries(pl.frames.map((f) => [f.id, f.status])) };
  }
  // An agent working on a comment on empty space, before it has posted a plan: its cursor waits at the pin.
  for (const t of threads('open')) {
    const a = t.anchor || {};
    const p = t.progress;
    const last = lastPlanFor(t.id);
    if (!a.at || (a.page && a.page !== cv.page) || !p || (p.state !== 'picked' && p.state !== 'working') || (last && (last.status === 'open' || !p.at || p.at <= last.updatedAt))) continue;
    keepC.add('thread:' + t.id);
    placeCursor(cursorNode(world, 'thread:' + t.id, p.agent || ''), a.at.x + 12, a.at.y + 6, p.note || 'Planning', false, null);
  }
  world.querySelectorAll('.pf').forEach((n) => {
    if (keepF.has(n.dataset.pf) || n.classList.contains('gone')) return;
    n.classList.remove('enter');
    n.classList.add('gone');
    setTimeout(() => n.remove(), 240);
  });
  world.querySelectorAll('.acur').forEach((n) => {
    if (keepC.has(n.dataset.cur) || n.classList.contains('gone')) return;
    n.classList.add('gone');
    setTimeout(() => { if (n.classList.contains('gone')) n.remove(); }, 380);
  });
}
function landBoard(ab) {
  ab.classList.remove('landed');
  void ab.offsetWidth;
  ab.classList.add('landed');
  const old = ab.querySelector('.ab-ring');
  if (old) old.remove();
  const ring = document.createElement('div');
  ring.className = 'ab-ring';
  ab.appendChild(ring);
  setTimeout(() => { ab.classList.remove('landed'); ring.remove(); }, 1100);
}
function showBoards(ids) {
  const el = $('#cv');
  const bs = currentPage().artboards.filter((b) => ids.includes(b.id));
  if (!el || !bs.length) return;
  const r = el.getBoundingClientRect();
  const minX = Math.min(...bs.map((b) => b.x)), minY = Math.min(...bs.map((b) => b.y));
  const maxX = Math.max(...bs.map((b) => b.x + b.width)), maxY = Math.max(...bs.map((b) => b.y + b.height));
  const top = 64, pad = 64;
  const z = Math.max(0.05, Math.min(1, (r.width - pad * 2) / (maxX - minX), (r.height - top - pad) / (maxY - minY)));
  animateView({ z, tx: (r.width - (maxX - minX) * z) / 2 - minX * z, ty: top + (r.height - top - pad - (maxY - minY) * z) / 2 - minY * z });
}
async function planAct(path, body) {
  try { await post('/api/exhibits/' + encodeURIComponent(state.current) + path, body || {}); } catch (e) { toast('Could not save: ' + e.message); }
  refresh([]);
}
function stopPlanNow(pl) { return planAct('/plans/' + encodeURIComponent(pl.id) + '/stop'); }
function frameAct(frame, act) { return planAct('/frames/' + encodeURIComponent(frame) + '/' + act); }
// A plan that goes quiet shows it: repaint now and then so "No word for N min" stays true.
setInterval(() => { if (paneVisible && isCanvas() && $('#world') && openPlans().length) paintPlans(); }, 15000);

function paintPins() {
  const world = $('#world');
  if (!world || !state.detail.canvas) return;
  world.querySelectorAll('.pins, .wpins').forEach((p) => (p.innerHTML = ''));
  const wpins = world.querySelector('.wpins');
  const shown = threads('open');
  // A resolved thread shows its pin only while it is open.
  const ghost = cv.pop && cv.pop.thread ? threads('done').find((t) => t.id === cv.pop.thread) : null;
  if (ghost) shown.push(ghost);
  for (const t of shown) {
    const a = t.anchor || {};
    if ((!a.artboard && !a.at) || (a.page && a.page !== cv.page)) continue;
    // A comment on empty space sits at its canvas point; one on an artboard rides with the board.
    const node = a.at ? wpins : world.querySelector('[data-board="' + CSS.escape(a.artboard) + '"] .pins');
    if (!node) continue;
    const pin = document.createElement('button');
    pin.className = 'pin ' + t.status + (threadState(t) === 'ask' ? ' ask' : '') + (cv.pop && cv.pop.thread === t.id ? ' on' : '');
    const onImg = imageAnchorAt(a);
    if (onImg) { pin.style.left = onImg.x + 'px'; pin.style.top = onImg.y + 'px'; }
    else if (a.at) { pin.style.left = a.at.x + 'px'; pin.style.top = a.at.y + 'px'; }
    else { const pt = pinAt(a); pin.style.left = (pt.x * 100) + '%'; pin.style.top = (pt.y * 100) + '%'; }
    const au = t.messages[0].author, ag = au.kind === 'agent' ? agentOf(au.name) : null;
    if (ag) pin.innerHTML = '<img src="' + LOGO(ag.kind) + '" alt="" style="width:13px;height:13px;vertical-align:-2px;filter:brightness(0) invert(1)">';
    else pin.textContent = authorName(au).charAt(0).toUpperCase();
    pin.title = t.messages[0].body;
    pin.setAttribute('aria-label', ctypeLabel(t) + ' from ' + authorName(au));
    pin.dataset.thread = t.id;
    node.appendChild(pin);
  }
  if (cv.pop && cv.pop.anchor) {
    const pa = cv.pop.anchor;
    const node = pa.at ? wpins : world.querySelector('[data-board="' + CSS.escape(pa.artboard) + '"] .pins');
    if (node) {
      const pin = document.createElement('span');
      pin.className = 'pin on';
      if (pa.image) paintImages();
      pin.style.left = pa.at ? pa.at.x + 'px' : (pa.x * 100) + '%';
      pin.style.top = pa.at ? pa.at.y + 'px' : (pa.y * 100) + '%';
      pin.textContent = '+';
      node.appendChild(pin);
    }
  }
  locatePins();
}

/** Pans the canvas, keeping the zoom, when a thread's pin is out of view. */
function revealPin(t) {
  const a = t.anchor || {};
  const w = anchorPoint(a);
  const el = $('#cv');
  if (!w || !el) return;
  const r = el.getBoundingClientRect();
  const fb = $('#cv > .fb');
  const right = fb ? fb.getBoundingClientRect().left - r.left : r.width;
  const wx = w.x, wy = w.y;
  const x = cv.tx + wx * cv.z, y = cv.ty + wy * cv.z;
  if (x > 48 && x < right - 48 && y > 72 && y < r.height - 48) return;
  animateView({ z: cv.z, tx: right / 2 - wx * cv.z, ty: r.height / 2 - wy * cv.z });
}
function popTarget() {
  const p = cv.pop;
  if (!p) return null;
  const t = p.thread ? state.detail.comments.find((x) => x.id === p.thread) : null;
  if (p.thread && !t) return null;
  const a = t ? t.anchor : p.anchor;
  if (!a || (!a.artboard && !a.at) || (a.page && a.page !== cv.page)) return null;
  const w = anchorPoint(a);
  if (!w) return null;
  return { t, at: { x: cv.tx + w.x * cv.z, y: cv.ty + w.y * cv.z } };
}
function placePop(node, at) {
  // On a Board the popover lives in the canvas; on any other exhibit, over the page.
  const box = isCanvas() ? $('#cv') : $('#body');
  if (!box) return;
  const r = box.getBoundingClientRect();
  // Sit right of the pin; flip to its left when that would run under the comments panel or off the canvas.
  const fb = box.querySelector(':scope > .fb:not(.out)');
  const right = fb ? fb.getBoundingClientRect().left - r.left - 8 : r.width - 8;
  const w = node.offsetWidth;
  // With the element's box (pages), sit beside the element, not over it: right of it, else left of
  // it, else (an element wider than the room) just under it.
  const el = at.box;
  let x = el ? el.r + 12 : at.x + 36, y = at.y - 34;
  if (x + w > right) x = el ? el.l - w - 12 : at.x - w - 10;
  const below = el && x < 8;
  if (below) { x = Math.max(8, el.l); y = el.b + 10; }
  const left = Math.max(8, Math.min(right - w, x));
  node.style.left = left + 'px';
  // Keep the Reply box clear of the tool dock along the bottom edge.
  const dock = $('#isles .dock');
  const dr = dock && dock.getBoundingClientRect();
  const under = dr && dr.height && dr.right > r.left + left && dr.left < r.left + left + w ? dr.top - r.top - 8 : r.height - 8;
  const h = node.offsetHeight;
  // No room under a wide element: go above it (and its pin) rather than slide up over it.
  if (below && y + h > under && el.t - h - 40 >= 8) y = el.t - h - 40;
  node.style.top = Math.max(8, Math.min(under - h, y)) + 'px';
}
function paintPop() {
  const host = $('#pop');
  if (!host) return;
  const target = popTarget();
  if (!target) { host.innerHTML = ''; return; }
  const t = target.t;
  mountPop(host, t ? t.id : 'new', t, (seen) => {
    if (t) return cardHtml(t, { onPage: true, reply: true, seen });
    if (cv.pop.anchor && cv.pop.anchor.image) {
      // On a picture: say the agent will see the area, with a look at it.
      const shot = cv.pop.snapshot;
      return (shot ? '<div class="cishot"><img src="' + shot + '" alt=""><span>The agent gets this ' + (cv.pop.anchor.region && cv.pop.anchor.region.w === 1 ? 'picture' : 'area') + '</span></div>' : '') + sayHtml('new', 'What about this?');
    }
    if (cv.pop.anchor && cv.pop.anchor.at) {
      // On empty space: say which artboard "this" means, and that new artboards are fair game.
      const near = cv.pop.anchor.near;
      return (near ? '<span class="nchip" title="Near ' + esc(boardName(near)) + '">' + esc(boardName(near)) + '</span>' : '') + sayHtml('new', 'Ask for new artboards, or anything else');
    }
    return sayHtml('new', 'Add a comment');
  }, target.at, paintPop);
}
/** Draws a popover (a thread, or a new comment's box) into host at a pin, keeping the draft, focus and scroll across live repaints. */
function mountPop(host, key, t, build, at, repaint) {
  const old = host.querySelector('[data-say]');
  const draft = old && old.dataset.say === key ? old.value : '';
  const hadFocus = old && document.activeElement === old;
  const prevKey = host.dataset.key, prevNode = host.firstChild;
  // Messages that came in since the last paint of this thread rise in.
  const seen = t && prevKey === key ? Number(host.dataset.count || t.messages.length) : null;
  const inner = build(seen);
  // Animate only when a different thread opens, not on every live repaint of the same one.
  const fresh = prevKey !== key || !prevNode;
  // Another thread was open: glide from where that popover sat.
  const glide = fresh && prevNode && prevKey && prevKey !== 'new' && prevKey !== 'pick' && key !== 'new';
  host.dataset.key = key;
  if (t) host.dataset.count = String(t.messages.length);
  const prevTh = !fresh && host.querySelector('.thread');
  const scroll = prevTh ? prevTh.scrollTop : 0;
  const pinned = prevTh ? prevTh.scrollHeight - prevTh.scrollTop - prevTh.clientHeight < 4 : true;
  const from = glide ? { left: prevNode.style.left, top: prevNode.style.top } : null;
  host.innerHTML = '<div class="cv-pop cv-ui' + (t ? ' tcp' : '') + (fresh && !glide ? ' enter' : '') + '" role="dialog" aria-label="Comment">' + inner + '</div>';
  const node = host.firstChild;
  if (glide) {
    node.style.left = from.left; node.style.top = from.top;
    void node.offsetWidth;
    node.classList.add('glide');
    clearTimeout(mountPop.glideTimer);
    mountPop.glideTimer = setTimeout(() => node.classList.remove('glide'), 360);
  }
  placePop(node, at);
  const th = host.querySelector('.thread');
  // A thread opens on its newest message, right above Reply. Live repaints keep the reader's place
  // and follow new messages when they were at the bottom.
  if (th) {
    th.style.paddingRight = Math.max(0, 12 - (th.offsetWidth - th.clientWidth)) + 'px';
    th.scrollTop = fresh ? th.scrollHeight : pinned && seen != null && t.messages.length > seen ? th.scrollHeight : scroll;
    const edges = () => {
      th.classList.toggle('cvth-up', th.scrollTop > 2);
      th.classList.toggle('cvth-down', th.scrollHeight - th.scrollTop - th.clientHeight > 2);
    };
    th.onscroll = edges;
    edges();
  }
  wireMore(host, repaint);
  wireCompare(host);
  wireSay(host);
  host.querySelectorAll('[data-status]').forEach((b) => (b.onclick = () => setStatus(b.dataset.t, b.dataset.status)));
  host.querySelectorAll('[data-closepop]').forEach((b) => (b.onclick = () => closeAnyPop()));
  host.querySelectorAll('[data-resumeplan]').forEach((b) => (b.onclick = () => planAct('/plans/' + encodeURIComponent(b.dataset.resumeplan) + '/resume')));
  host.querySelectorAll('[data-stopplan]').forEach((b) => (b.onclick = () => planAct('/plans/' + encodeURIComponent(b.dataset.stopplan) + '/stop')));
  const inp = host.querySelector('[data-say]');
  if (inp) { inp.value = draft; inp.oninput(); if (!t || hadFocus) inp.focus({ preventScroll: true }); }
}
/** Closes the open thread or new-comment box, wherever it is, and lets the list forget it. */
function closeAnyPop() {
  if (isCanvas()) { closePop(); if (state.openThread) { state.openThread = null; paintFeedback(); } return; }
  state.openThread = null;
  closePagePop();
  paintFeedback();
}
function closePop() {
  cv.pop = null;
  const host = $('#pop');
  if (host) { host.innerHTML = ''; delete host.dataset.key; delete host.dataset.count; }
  paintPins();
}

function applyTransform() {
  const el = $('#cv');
  const world = $('#world');
  if (!el || !world) return;
  world.style.transform = 'translate(' + cv.tx + 'px,' + cv.ty + 'px) scale(' + cv.z + ')';
  scheduleFrames();
  el.style.backgroundPosition = cv.tx + 'px ' + cv.ty + 'px';
  if (world._toolZoom !== cv.z) {
    world._toolZoom = cv.z;
    el.style.setProperty('--inv', 1 / cv.z);
    crowdSoon();
    for (const b of currentPage().artboards) {
      const node = world._boards.get(b.id);
      if (node) fitTools(node, b);
    }
  }
  const zoom = $('#zoom'), percent = Math.round(cv.z * 100) + '%';
  if (zoom && zoom.textContent !== percent) zoom.textContent = percent;
  const pop = $('#pop .cv-pop');
  const target = pop && popTarget();
  if (target) placePop(pop, target.at);
}

function fit() {
  const el = $('#cv');
  const page = currentPage();
  if (!el || !page) return;
  cv.fitted[cv.page] = true;
  const r = el.getBoundingClientRect();
  // Frames an agent is drafting count too, so Fit shows where new artboards are coming.
  const all = page.artboards.concat(...openPlans().map((pl) => pl.frames.filter((f) => f.status !== 'ready')), page.images || []);
  if (!all.length) { cv.z = 1; cv.tx = r.width / 2; cv.ty = r.height / 2; return applyTransform(); }
  const minX = Math.min(...all.map((b) => b.x)), minY = Math.min(...all.map((b) => b.y));
  const maxX = Math.max(...all.map((b) => b.x + b.width)), maxY = Math.max(...all.map((b) => b.y + b.height));
  const padX = 64, top = 64, bottom = 80;
  cv.z = Math.max(0.05, Math.min(1, Math.min((r.width - padX * 2) / (maxX - minX), (r.height - top - bottom) / (maxY - minY))));
  cv.tx = (r.width - (maxX - minX) * cv.z) / 2 - minX * cv.z;
  cv.ty = top + (r.height - top - bottom - (maxY - minY) * cv.z) / 2 - minY * cv.z;
  applyTransform();
}

function zoomAt(factor, cx, cy) {
  if (cv.focus) return;
  const z = Math.max(0.05, Math.min(4, cv.z * factor));
  const wx = (cx - cv.tx) / cv.z, wy = (cy - cv.ty) / cv.z;
  cv.z = z;
  cv.tx = cx - wx * z;
  cv.ty = cy - wy * z;
  applyTransform();
}

/** Zoom to selection: with Z held, a drag draws a box and letting go zooms the view to it.
 * A click without a drag zooms in there (out with ⌥). Esc while dragging cancels. */
function zoomBoxDown(e) {
  const el = $('#cv');
  e.preventDefault();
  closePop();
  const r = el.getBoundingClientRect();
  cv.act = { kind: 'zoom', x0: e.clientX - r.left, y0: e.clientY - r.top, x1: e.clientX - r.left, y1: e.clientY - r.top, out: e.altKey, moved: false };
  el.classList.add('zooming');
  el.setPointerCapture(e.pointerId);
}
function zoomBoxMove(e, a) {
  const el = $('#cv');
  const r = el.getBoundingClientRect();
  a.x1 = e.clientX - r.left; a.y1 = e.clientY - r.top;
  if (Math.abs(a.x1 - a.x0) + Math.abs(a.y1 - a.y0) > 4) a.moved = true;
  if (!a.moved) return;
  let m = el.querySelector(':scope > .zmarq');
  if (!m) { m = document.createElement('div'); m.className = 'zmarq'; el.appendChild(m); }
  m.style.left = Math.min(a.x0, a.x1) + 'px'; m.style.top = Math.min(a.y0, a.y1) + 'px';
  m.style.width = Math.abs(a.x1 - a.x0) + 'px'; m.style.height = Math.abs(a.y1 - a.y0) + 'px';
}
function zoomBoxEnd() {
  const el = $('#cv');
  if (!el) return;
  el.classList.remove('zooming');
  const m = el.querySelector(':scope > .zmarq');
  if (m) m.remove();
}
function zoomBoxUp(a) {
  zoomBoxEnd();
  if (cv.focus) return;
  if (!a.moved) return zoomAt(a.out ? 0.5 : 2, a.x0, a.y0);
  const r = $('#cv').getBoundingClientRect();
  animateView(zoomToRect(cv, a.x0, a.y0, a.x1, a.y1, r.width, r.height, 0.05, 4));
}
function zoomBoxCancel() {
  cv.act = null;
  zoomBoxEnd();
}
function setZoomKey(on) {
  cv.zkey = on;
  const el = $('#cv');
  if (el) el.classList.toggle('zoomkey', on);
}

/** Esc on a Board, innermost first: a menu, the comment popover, a control's menu, the comment
 * tool (back to select and move), an expanded board, Interact, then the selection. */
function canvasEscape() {
  if (cv.menu) { cv.menu = null; return paintMenus(); }
  if (cv.pop) return closePop();
  if (cv.ctlMenu) { cv.ctlMenu = null; return paintCanvas(); }
  if (cv.nedit) return commitNote();
  if (cv.tool === 'comment' || cv.tool === 'note') return setTool('select');
  if (cv.nsel) { cv.nsel = null; return paintNotes(); }
  if (cv.isel) { cv.isel = null; return paintImages(); }
  if (cv.focus) return collapseBoard();
  if (cv.tool === 'play') return setTool('select');
  if (cv.live) { cv.live = null; return paintCanvas(); }
  cv.sel = null;
  return paintCanvas();
}
function setTool(t, keepLive) {
  if (cv.nedit) commitNote();
  if (t !== 'select') cv.nsel = null;
  cv.tool = t;
  // An expanded board stays in use; anywhere else a tool change ends Interact.
  if (!cv.focus && !keepLive) cv.live = null;
  const el = $('#cv');
  if (!el) return;
  el.className = 'cv tool-' + t + (cv.space ? ' space' : '') + (cv.zkey ? ' zoomkey' : '');
  paintDock();
  syncInspect();
  if (cv.pop && !cv.pop.thread) closePop();
  paintSlot(null);
  paintCanvas();
}

function onWheel(e) {
  if (e.target.closest('.fb, .menu')) return;
  // The comment popover scrolls its own thread: leave the wheel to it. Pinch still must not zoom the page.
  if (e.target.closest('.cv-pop')) { if (e.ctrlKey || e.metaKey) e.preventDefault(); return; }
  e.preventDefault();
  if (cv.focus) {
    // Pinned: no zoom, no sideways; Fill scrolls a tall board.
    const sc = !(e.ctrlKey || e.metaKey) && focusScroll();
    if (sc) { cv.ty = Math.max(sc.min, Math.min(sc.max, cv.ty - e.deltaY)); applyTransform(); }
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    const r = $('#cv').getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
  } else { cv.tx -= e.deltaX; cv.ty -= e.deltaY; applyTransform(); }
}

/** Follows a prototype link: shows the target board (switching page if needed) and frames it. */
function gotoBoard(id) {
  const page = state.detail.canvas.pages.find((p) => p.artboards.some((b) => b.id === id));
  if (!page) return;
  if (page.id !== cv.page) { cv.page = page.id; cv.sel = null; closePop(); paintCanvas(); paintMenus(); }
  const b = page.artboards.find((x) => x.id === id);
  const el = $('#cv');
  const r = el.getBoundingClientRect();
  const top = 56, pad = 48;
  // Keep the zoom when the board fits; otherwise zoom out just enough.
  const z = Math.max(0.05, Math.min(cv.z, (r.width - pad * 2) / b.width, (r.height - top - pad) / b.height));
  const to = { z, tx: (r.width - b.width * z) / 2 - b.x * z, ty: top + (r.height - top - pad - b.height * z) / 2 - b.y * z };
  animateView(to);
  const node = $('#world').querySelector('[data-board="' + CSS.escape(id) + '"]');
  if (node) { node.classList.remove('arrive'); void node.offsetWidth; node.classList.add('arrive'); }
}
let viewAnim = 0;
function animateView(to) {
  const from = { z: cv.z, tx: cv.tx, ty: cv.ty };
  const start = performance.now(), dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420;
  const id = ++viewAnim;
  const step = (now) => {
    if (id !== viewAnim) return;
    const t = dur ? Math.min(1, (now - start) / dur) : 1;
    const k = 1 - Math.pow(1 - t, 3);
    cv.z = from.z + (to.z - from.z) * k; cv.tx = from.tx + (to.tx - from.tx) * k; cv.ty = from.ty + (to.ty - from.ty) * k;
    applyTransform();
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function boardAt(target) {
  const node = target.closest('.ab');
  if (!node) return null;
  return currentPage().artboards.find((b) => b.id === node.dataset.board) || null;
}

function onDown(e) {
  const el = $('#cv');
  if (e.target.closest('.cv-ui, .fb')) return;
  if (cv.zkey && !cv.focus && e.button === 0) return zoomBoxDown(e);
  if (cv.tool !== 'play' && cv.tool !== 'comment' && noteDown(e)) return;
  if (cv.tool !== 'play' && imageDown(e)) return;
  if (!e.target.closest('.snote.sn-editing')) el.focus({ preventScroll: true });
  const pin = e.target.closest('button.pin');
  if (pin) { openThread(pin.dataset.thread); return; }
  if (e.target.closest('.pf.failed button, .acur .pill')) return;
  const board = boardAt(e.target);
  // Expand pins the board: the space around it doesn't drag.
  if (cv.focus && (cv.space || e.button === 1 || !board)) { closePop(); return; }
  if (cv.space || e.button === 1 || !board) {
    // In comment mode a click (not a drag) on empty space places a comment there.
    const click = !board && !cv.space && e.button === 0 && cv.tool === 'comment' && !e.target.closest('.pf');
    const hadPop = !!cv.pop;
    closePop();
    if (!board && (cv.sel || cv.live)) { cv.sel = null; cv.live = null; paintCanvas(); }
    cv.act = { kind: 'pan', sx: e.clientX, sy: e.clientY, tx: cv.tx, ty: cv.ty, click: click && !hadPop, moved: false };
    paintSlot(null);
    el.classList.add('panning');
    el.setPointerCapture(e.pointerId);
    return;
  }
  if (cv.tool === 'play') { closePop(); return; }
  if (cv.tool === 'comment' && !e.target.closest('.ab-label')) {
    if (readOnly()) return toast('Old versions are read only');
    const rect = e.target.closest('.ab').querySelector('.ab-body').getBoundingClientRect();
    const fx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const fy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    e.preventDefault();
    cv.pop = { anchor: { page: cv.page, artboard: board.id, x: fx, y: fy } };
    paintPins();
    paintPop();
    return;
  }
  closePop();
  if (cv.sel !== board.id || cv.live) { cv.sel = board.id; if (cv.live !== board.id) cv.live = null; paintCanvas(); }
  if (readOnly() || cv.tool === 'comment') return;
  // No text selection while dragging (WebKit would tint every board label in the accent color).
  e.preventDefault();
  const selection = window.getSelection();
  if (selection) selection.removeAllRanges();
  cv.act = { kind: 'drag', board: board.id, sx: e.clientX, sy: e.clientY, bx: board.x, by: board.y, moved: false };
  el.classList.add('dragging');
  el.setPointerCapture(e.pointerId);
}

function onMove(e) {
  const a = cv.act;
  if (a && (a.kind === 'note' || a.kind === 'nres')) return noteMove(e, a);
  if (a && (a.kind === 'img' || a.kind === 'ires' || a.kind === 'ibox')) return imageMove(e, a);
  // The canvas only sees moves outside the boards' frames, so no board is under the pointer.
  if (!a) { if (cv.tool === 'comment') { clearHovers(null); paintSlot(e); } return; }
  if (a.kind === 'zoom') return zoomBoxMove(e, a);
  if (a.kind === 'pan') {
    if (Math.abs(e.clientX - a.sx) + Math.abs(e.clientY - a.sy) > 4) a.moved = true;
    cv.tx = a.tx + e.clientX - a.sx; cv.ty = a.ty + e.clientY - a.sy; applyTransform(); return;
  }
  const dx = (e.clientX - a.sx) / cv.z, dy = (e.clientY - a.sy) / cv.z;
  if (Math.abs(dx) + Math.abs(dy) > 3 / cv.z) a.moved = true;
  if (!a.moved) return;
  const b = currentPage().artboards.find((x) => x.id === a.board);
  b.x = Math.round(a.bx + dx);
  b.y = Math.round(a.by + dy);
  const node = $('#world').querySelector('[data-board="' + CSS.escape(a.board) + '"]');
  node.style.left = b.x + 'px';
  node.style.top = b.y + 'px';
  positionNotes(b.id);
}

async function onUp() {
  const a = cv.act;
  cv.act = null;
  const el = $('#cv');
  if (el) el.classList.remove('panning', 'dragging');
  if (a && a.kind === 'zoom') return zoomBoxUp(a);
  if (a && (a.kind === 'note' || a.kind === 'nres')) return noteUp(a);
  if (a && (a.kind === 'img' || a.kind === 'ires' || a.kind === 'ibox')) return imageUp(a);
  if (cv.stale) { cv.stale = false; if (!(a && a.kind === 'drag' && a.moved)) refresh([]); }
  if (a && a.kind === 'pan' && a.click && !a.moved) return commentAt(a.sx, a.sy);
  if (!a || a.kind !== 'drag' || !a.moved) return;
  const b = currentPage().artboards.find((x) => x.id === a.board);
  try {
    await post('/api/exhibits/' + encodeURIComponent(state.current) + '/layout', { moves: [{ artboard: b.id, x: b.x, y: b.y }] });
  } catch (err) { toast('Could not save the move: ' + err.message); }
  refresh([]);
}

function onDouble(e) {
  if (cv.tool !== 'select' || e.target.closest('.cv-ui, .fb, .pin, .ab-label')) return;
  const sn = e.target.closest('.snote');
  if (sn) { if (cv.nedit !== sn.dataset.note) editNote(sn.dataset.note); return; }
  const ci = e.target.closest('.cimg');
  if (ci) { const m = imageById(ci.dataset.img); if (m && !m._saving) openImage(m); return; }
  // A double-click on empty canvas leaves a note there.
  if (!e.target.closest('.ab') && !cv.focus) { const r = $('#cv').getBoundingClientRect(); return addNoteAt((e.clientX - r.left - cv.tx) / cv.z, (e.clientY - r.top - cv.ty) / cv.z); }
  const board = boardAt(e.target);
  if (!isInteractive(board)) return;
  cv.live = board.id;
  cv.sel = board.id;
  paintCanvas();
}

// ---- live updates ---------------------------------------------------------------
let refreshSeq = 0;
async function refresh(ids, catchUp = false) {
  const here = visit;
  const before = new Set(state.exhibits.map((a) => a.id));
  try { await loadList(); } catch { return; }
  if (catchUp || NX.reqs.some((r) => !r.done)) nxLoad();
  if (LIST || here !== visit) return;
  // An update may arrive while the initial request for this exhibit is still in flight.
  if (opening) await opening.catch(() => {});
  if (here !== visit) return;
  if (nxPaint()) return;
  const added = state.exhibits.find((a) => !before.has(a.id));
  if (!state.current && added) return select(added.id);
  if (!state.current) return renderEmpty();
  // A GitHub Dashboard keeps itself up to date; it only goes when it's taken out of the list.
  if (isGhDash(state.current)) { if (!exBy(state.current)) select(null); return; }
  if (ids.length && !ids.includes(state.current)) return;
  const seq = ++refreshSeq;
  let detail;
  try { detail = await api(detailUrl()); } catch (err) {
    // A transient refresh failure must not close a working editor or clear its draft.
    if (here === visit && seq === refreshSeq && err.status === 404 && !state.edit) return select(null);
    return;
  }
  if (here !== visit || seq !== refreshSeq) return;
  loadExAgents();
  const sig = (d) => d.version + '|' + (d.comments || []).map((t) => t.id + t.updatedAt + (t.progress ? t.progress.state + (t.progress.at || '') + (t.progress.note || '') + (t.progress.pane ?? '') + (t.progress.commentAgent ? JSON.stringify(t.progress.commentAgent) : '') : '')).join(',') +
    '|' + (d.plans || []).map((pl) => pl.id + pl.status + pl.updatedAt).join(',');
  if (state.detail && sig(detail) === sig(state.detail)) return;
  const sameVersion = state.detail && detail.version === state.detail.version;
  if (!state.version) state.diffFor = detail.version;
  if (isCanvas() && $('#cv') && detail.manifest.type === 'canvas') {
    // Repaint in place so artboards keep their loaded pages and the view keeps its zoom.
    // Mid pan or drag, hold the update and apply it on pointer up, so it is never dropped.
    if (cv.act) { cv.stale = true; return; }
    state.detail = detail;
    if (!state.detail.canvas.pages.some((p) => p.id === cv.page)) cv.page = state.detail.canvas.pages[0].id;
    paintCanvas();
    repaintBar();
    if (state.tab === 'comments') paintFeedback();
    paintPop();
    return;
  }
  // A page you're typing into: your own saves (and anything saved while you type) leave it alone.
  if (writing() && detail.manifest.type === 'markdown' && (pw.own.has(detail.version) || pw.text !== null || pw.saving)) {
    state.detail = detail;
    repaintBar();
    paintPwStatus();
    if (state.tab === 'comments') paintFeedback();
    sendPageThreads();
    return;
  }
  state.detail = detail;
  // While editing, leave the editor alone; a newer version shows up as a conflict on save.
  if (state.edit) return repaintBar();
  // Same version: only comments changed, so repaint them and leave the exhibit frame alone.
  if (sameVersion && (state.tab !== 'comments' || $('#fb'))) {
    paintFeedback();
    repaintBar();
    paintPageThreads();
    return;
  }
  render();
}

let stream = null, serverBoot = null;
/** Whether a reload now would lose something being typed here: an edit, a page, a note, a comment. */
function typingHere() {
  if (state.edit && (state.edit.saving || editDirty(state.edit))) return true;
  if (pw.text !== null || pw.saving) return true;
  if (cv.nedit || (cv.nl && (cv.nl.dirty || cv.nl.flight))) return true;
  // Any text box whose text isn't what it was made with (the source editor is state.edit's).
  for (const t of document.querySelectorAll('textarea')) if (t.id !== 'src' && t.value !== t.defaultValue && t.value.trim()) return true;
  return false;
}
let reloadDue = 0;
/** Reloads now, or as soon as nothing typed would be lost. */
function reloadWhenSafe() {
  if (reloadDue) return;
  if (!typingHere()) return location.reload();
  toast('arteffect was updated. This page reloads once what you are typing is sent or saved.');
  reloadDue = setInterval(() => { if (!typingHere()) { clearInterval(reloadDue); location.reload(); } }, 1000);
}
function connect(resuming = false) {
  if (!paneVisible || stream) return;
  const conn = $('#conn');
  // The workbench's sidebar is where in-app wakes arrive (D38).
  // Only the app's sidebar registers as a workbench: comment shells can run there, not in a browser.
  const es = stream = new EventSource('/api/events' + (WORKBENCH && LIST ? '?workbench=1' : ''));
  if (LIST) es.addEventListener('launch', (e) => { const d = JSON.parse(e.data); toHost({ type: 'launch', cwd: d.cwd, command: d.command, title: d.title, background: !!d.background, ...(typeof d.host === 'string' && d.host ? { host: d.host } : {}) }); });
  let dropped = resuming, firstPresence = true;
  es.onopen = () => {
    conn.className = 'conn on';
    conn.title = 'Live: updates appear as agents make them';
    firstPresence = true;
    if (dropped) refresh([], true);
    dropped = false;
  };
  es.onerror = () => { dropped = true; conn.className = 'conn'; conn.title = 'Reconnecting to the viewer'; };
  es.addEventListener('hello', (e) => {
    const id = JSON.parse(e.data).boot;
    // The viewer restarted, possibly with a newer build: reload to get its page code, but
    // never over something being typed (a restart follows every rebuild).
    if (serverBoot && serverBoot !== id) return reloadWhenSafe();
    serverBoot = id;
  });
  // Every connection starts with a presence snapshot. select/refresh already
  // requests this exhibit's agents, so only fetch again on subsequent changes.
  es.addEventListener('presence', (e) => {
    state.agents = JSON.parse(e.data).agents || [];
    if (!firstPresence && state.detail) loadExAgents();
    firstPresence = false;
  });
  es.addEventListener('changed', (e) => refresh(JSON.parse(e.data).ids));
  es.addEventListener('requests', () => nxLoad());
  // The workbench's shells and their agents' states (the status bridge, D47); the sidebar has them from the app.
  if (!LIST) es.addEventListener('workbench', (e) => {
    const panes = (JSON.parse(e.data).panes || []).filter((p) => p && Number.isInteger(p.pane));
    state.terms = panes.map((p) => ({ pane: p.pane, title: stripTitleMark(p.title || ''), agent: p.agent ? { name: p.agent } : null, status: p.status || null }));
    renderList();
    if (cv.menu === 'agents') paintMenus();
    // A comment's agent line names its shell and says when it asks something there.
    if (state.detail && (state.detail.comments || []).some((t) => t.progress && (Number.isInteger(t.progress.pane) || t.progress.commentAgent))) {
      if (state.tab === 'comments') paintFeedback();
      if (isCanvas() && cv.pop) paintPop();
    }
  });
}
document.addEventListener('visibilitychange', () => { if (stream && !document.hidden) refresh([]); });

// Keep warm panes and their drafts in memory, but release their HTTP connections.
// Otherwise a few offscreen event streams can block the next pane from loading.
if (EMBED && FRAMED) window.addEventListener('message', (e) => {
  const m = e.data;
  if (e.source !== window.parent || !m || m.arteffectHost !== 1 || m.type !== 'pane-visible' || typeof m.visible !== 'boolean' || m.visible === paneVisible) return;
  paneVisible = m.visible;
  if (!paneVisible) {
    if (ntp.on) ntStopShots();
    clearTimeout(NX.timer);
    if (stream) stream.close();
    stream = null;
    state.terms = [];
  } else {
    if (ntp.on) ntWatchShots($('#ntp'));
    connect(true);
    if ($('#cv')) { scheduleFrames(); if (liveApp()) syncLive(); }
  }
});

// ---- keys -----------------------------------------------------------------------
/** ⇧1 fits and ⇧0 shows 100% on every type that zooms. */
function fitView(actual) {
  const t = state.detail.manifest.type;
  if (isPicture()) return toFrame(actual ? { type: 'view', actual: true } : { type: 'view', fit: true });
  if (actual) return;
  if (t === 'cad' && !codeShown()) return toFrame({ type: 'cad', fit: true });
}
// WebKit (the macOS app) treats Backspace outside a text field as "go back", which would
// step through previously opened tabs.
const editable = (t) => t && t.closest && !!t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
// Embedded: the app's own layout keys (new tab, split, move between panes, close; its
// keymap is desktop/web/term/keys.ts) go to the app instead, so they work from any pane.
if (EMBED || LIST) {
  const layoutKey = (e) => {
    const sec = e.ctrlKey || e.metaKey;
    if (/^(Control|Shift|Alt|Meta)/.test(e.key)) return false;
    if (sec && e.shiftKey && !/^Key[ACVXZ]$/.test(e.code)) return true; // not copy, paste, cut, redo
    if (e.altKey && !sec && (/^Arrow/.test(e.code) || /^Digit[1-9]$/.test(e.code))) return true;
    if (e.ctrlKey && (e.code === 'Tab' || e.code === 'PageUp' || e.code === 'PageDown')) return true;
    if (e.metaKey && e.altKey && /^Arrow/.test(e.code)) return true;
    return /Mac/.test(navigator.platform) && e.metaKey && !e.altKey && /^(KeyT|KeyW|KeyD|KeyE|BracketLeft|BracketRight|Digit[1-9])$/.test(e.code);
  };
  window.addEventListener('keydown', (e) => {
    if (!layoutKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toHost({ type: 'key', key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey });
  }, true);
  window.addEventListener('focus', () => toHost({ type: 'focus' }));
  window.addEventListener('pointerdown', () => toHost({ type: 'focus' }), true);
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Backspace' && !editable(e.target)) e.preventDefault();
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return LIST ? toHost({ type: 'switcher' }) : SWITCHER ? undefined : togglePicker(); }
  if (e.key === 'Meta' || (e.key === 'Control' && !/Mac/.test(navigator.platform))) cmdHeld(true);
  else if (e.metaKey || e.ctrlKey) cmdHeld(false);
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key) && goTab(Number(e.key))) { e.preventDefault(); cmdHeld(false); return; }
  if (e.key === 'Escape' && $('#modal').firstChild) return closeSettings();
  if (state.edit) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); return saveEdit(false); }
    if (e.key === 'Escape') { const c = document.querySelector('[data-edcancel]'); if (c) c.click(); }
    return;
  }
  // A native select (the comment type picker) keeps focus after use; Esc still belongs to the viewer.
  if (e.key === 'Escape' && e.target.tagName === 'SELECT') e.target.blur();
  else if (e.target.closest('textarea, input, select')) return;
  if (e.key === 'Escape' && cv.menu === 'agents' && cv.ownerOpen) { cv.ownerOpen = false; return paintMenus(); }
  if (e.key === 'Escape' && cv.menu) { cv.menu = null; return paintMenus(); }
  const k = e.key.toLowerCase();
  if (k === '/' && horizontal()) { e.preventDefault(); togglePicker(true); return; }
  if (k === '/' && !$('#cv')) { e.preventDefault(); togglePicker(true); return; }
  if (!$('#cv')) {
    if (!$('#frame') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.shiftKey && (k === '!' || k === '1')) return fitView(false);
    if (e.shiftKey && (k === ')' || k === '0')) return fitView(true);
    if (isPicture() && (k === '=' || k === '+' || k === '-')) return toFrame({ type: 'view', zoom: k === '-' ? -1 : 1 });
    if (isDeck()) {
      if (k === 'escape' && state.presenting) return setPresenting(false);
      if (k === 'p' && !e.shiftKey) { e.preventDefault(); return setPresenting(true); }
      const step = { arrowright: 1, arrowdown: 1, pagedown: 1, ' ': 1, arrowleft: -1, arrowup: -1, pageup: -1 }[k];
      if (step && state.pdf && state.view.deck === 'slide') { e.preventDefault(); state.pdf.current = Math.min(Math.max(state.pdf.current + step, 1), state.pdf.count); paintPdfPages(); return toFrame({ type: 'view', page: state.pdf.current }); }
    }
    if (readOnly()) return;
    if (k === 'escape' && state.picking) { if (state.pick) closePick(); else setPicking(false); return; }
    if (k === 'v') setPicking(false);
    if (k === 'c') setPicking(!state.picking);
    if (k === 'e' && document.querySelector('[data-mode="edit"]')) { e.preventDefault(); startEdit(); }
    return;
  }
  // ⇧⌘E: export the selected board, or the whole page when none is selected.
  if (k === 'e' && e.shiftKey && (e.metaKey || e.ctrlKey)) { e.preventDefault(); return exportPng(cv.sel || undefined); }
  if (cv.focus && k !== 'escape' && (k === ' ' || k === '=' || k === '+' || k === '-' || (e.shiftKey && (k === ')' || k === '0')))) { e.preventDefault(); return; }
  if (cv.focus && e.shiftKey && (k === '!' || k === '1')) return expandBoard(cv.focus.board, false);
  if (k === ' ') { if (!cv.space) { cv.space = true; $('#cv').classList.add('space'); } e.preventDefault(); return; }
  if (k === 'escape' && cv.act && cv.act.kind === 'zoom') { e.preventDefault(); return zoomBoxCancel(); }
  if ((k === 'z' || e.code === 'KeyZ') && !e.metaKey && !e.ctrlKey && !cv.focus && !editable(e.target)) { e.preventDefault(); if (!cv.zkey) setZoomKey(true); return; }
  if (e.shiftKey && (k === '!' || k === '1')) return fit();
  if (e.shiftKey && (k === ')' || k === '0')) return zoomCmd('100');
  if (k === '=' || k === '+') return zoomCmd('in');
  if (k === '-') return zoomCmd('out');
  if (k === 'escape') return canvasEscape();
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && k === 'z' && cv.nl && cv.nl.undo.length && !readOnly()) { e.preventDefault(); undoNotes(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (k === 'v') setTool('select');
  if (k === 'c') setTool('comment');
  if (k === 'p') setTool('play');
  if (k === 'n' && !readOnly()) setTool('note');
  if ((k === 'backspace' || k === 'delete') && cv.nsel && !readOnly()) { e.preventDefault(); return deleteNote(cv.nsel); }
  if ((k === 'backspace' || k === 'delete') && cv.isel && !readOnly()) { e.preventDefault(); return deleteImage(cv.isel); }
  if (k === 'enter' && cv.nsel && !readOnly()) { e.preventDefault(); return editNote(cv.nsel); }
});
document.addEventListener('keyup', (e) => {
  if (e.key === ' ' && $('#cv')) { cv.space = false; $('#cv').classList.remove('space'); }
  if (((e.key || '').toLowerCase() === 'z' || e.code === 'KeyZ') && cv.zkey) setZoomKey(false);
  if (e.key === 'Alt' && $('#cv')) $('#cv').classList.remove('zoomout');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Alt' && cv.zkey && $('#cv')) $('#cv').classList.add('zoomout'); });
// Letting go of Z in another window would leave it held.
window.addEventListener('blur', () => { if (cv.zkey) setZoomKey(false); });
document.addEventListener('pointerdown', (e) => {
  if (cv.menu && !e.target.closest('.menuwrap')) { cv.menu = null; paintMenus(); }
});
$('#addTab').onclick = () => togglePicker(true);
$('#addTab').dataset.tip = 'Open an exhibit   ' + MOD + 'K';
document.querySelectorAll('#top [data-find]').forEach((b) => (b.dataset.tip = 'Search   ' + MOD + 'K'));
document.querySelectorAll('[data-find]').forEach((b) => (b.onclick = () => togglePicker(true)));
document.querySelectorAll('[data-new]').forEach((b) => (b.onclick = () => nxOpen()));
document.querySelectorAll('[data-settings]').forEach((b) => (b.onclick = () => openSettings()));

window.addEventListener('hashchange', () => { const h = readHash(); if (h.id !== state.current || h.version !== state.version || h.tab !== state.tab) select(h.id, h.version, h.tab); });
window.addEventListener('resize', () => {
  if ($('#cv')) {
    // An expanded board stays fitted to the window.
    const b = cv.focus && currentPage().artboards.find((x) => x.id === cv.focus.board);
    if (b) Object.assign(cv, focusView(b));
    applyTransform();
  }
  if (state.pick) paintPick();
});

// ---- element picking inside exhibit frames ------------------------------------------
function inspectMode(frame) {
  if (frame.id === 'frame') return { comment: state.picking && !readOnly(), wheel: false };
  return { comment: cv.tool === 'comment' && !readOnly(), wheel: true, overlay: true, play: cv.tool === 'play', boards: boardLinks() };
}
/** Board files (paths inside the exhibit) and #board:<id> names, for prototype links between boards. */
function boardLinks() {
  if (!state.detail || !state.detail.canvas) return {};
  const out = {};
  for (const p of state.detail.canvas.pages) for (const b of p.artboards) {
    if (b.file) out[b.file] = b.id;
    out['#board:' + b.id] = b.id;
  }
  return out;
}
function frames() {
  return Array.from(document.querySelectorAll('#frame, #world iframe'));
}
/** A comment's place on a 3D model, as the CAD frame sent it. */
function cleanModel(o) {
  if (!o || typeof o !== 'object') return null;
  const v = (a) => Array.isArray(a) && a.length === 3 && a.every((n) => typeof n === 'number' && isFinite(n)) ? a.slice() : null;
  const point = v(o.point);
  if (!point) return null;
  const edge = Array.isArray(o.edge) && o.edge.length === 2 && v(o.edge[0]) && v(o.edge[1]) ? [v(o.edge[0]), v(o.edge[1])] : undefined;
  return { part: String(o.part || 'part').slice(0, 200), face: Number.isInteger(o.face) && o.face > 0 ? o.face : undefined, point, normal: v(o.normal) || undefined, edge, file: state.detail.manifest.entry };
}
/** A pin or box from an image's or PDF's frame, checked: fractions of the image or page. */
function cleanRegion(o) {
  if (!o || typeof o !== 'object') return null;
  const f = (n) => typeof n === 'number' && isFinite(n) ? Math.max(0, Math.min(1, n)) : undefined;
  const x = f(o.x), y = f(o.y);
  if (x === undefined || y === undefined) return null;
  const rg = { x, y, file: state.detail.manifest.entry };
  if (Number.isInteger(o.page) && o.page > 0) rg.page = o.page;
  if (f(o.w) !== undefined && f(o.h) !== undefined) { rg.w = f(o.w); rg.h = f(o.h); }
  if (Array.isArray(o.size) && o.size.length === 2 && o.size.every((n) => typeof n === 'number' && isFinite(n) && n > 0)) rg.size = o.size.slice();
  return rg;
}
function modelPlace(md) {
  return (md.edge ? 'Edge' : md.face ? 'Face ' + md.face : 'Point') + ' of ' + md.part;
}
/** "Area on page 2", "Pin on the image": where a comment on an image or PDF points. */
function regionPlace(rg) {
  return (rg.w !== undefined ? 'Area' : 'Pin') + ' on ' + (rg.page ? 'page ' + rg.page : 'the image');
}
/** Images and PDFs take comments pinned to a spot or box (see REGION in server.ts). */
function hasRegions() {
  return !!state.detail && ['image', 'pdf'].includes(state.detail.manifest.type);
}
// ---- threads on a page (any exhibit but a Board) ---------------------------------
// A thread opens beside its pin on the page, like on a Board. Pages draw element pins here, over
// the frame, where the frame says each element is ("tracked"); pictures, PDFs and 3D models draw
// their own pins and say where the open one is ("pinat"). pp.at is that spot in #body pixels.
const pp = { thread: null, at: null, els: {}, miss: false, timer: 0 };
const elSel = (t) => { const a = t.anchor || {}; return a.element && a.element.selector && !a.model && !a.region && !a.artboard ? a.element.selector : ''; };
const ownPins = () => !!state.detail && (hasRegions() || state.detail.manifest.type === 'cad');
/** Whether a thread has a pin on this page to open beside. */
function placeable(t) {
  const a = t.anchor || {};
  if (ownPins()) return !!(a.region || a.model);
  return !!elSel(t) && !isDeck();
}
function pageThreads() {
  return ((state.detail && state.detail.comments) || []).filter((t) => (t.status !== 'resolved' || t.id === pp.thread) && elSel(t));
}
/** A point in the frame (fractions of it) in #body pixels. */
function framePt(fx, fy) {
  const body = $('#body'), f = $('#frame');
  if (!body || !f) return null;
  const b = body.getBoundingClientRect(), r = f.getBoundingClientRect();
  return { x: r.left - b.left + fx * r.width, y: r.top - b.top + fy * r.height, inside: fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1 };
}
function openPagePop(t) {
  pp.thread = t.id; pp.at = null; pp.miss = false;
  clearTimeout(pp.timer);
  // A pin the page can't find (the element is gone) leaves the thread open in the list instead.
  pp.timer = setTimeout(() => { if (pp.thread === t.id && !pp.at) { pp.miss = true; paintFeedback(); } }, 1600);
  if (state.tab === 'comments') paintFeedback();
  trackEls(elSel(t));
  sendPins();
}
function closePagePop(quiet) {
  const had = pp.thread;
  pp.thread = null; pp.at = null; pp.miss = false;
  clearTimeout(pp.timer);
  const host = $('#ppop');
  if (host && host.dataset.key && host.dataset.key !== 'pick') { host.innerHTML = ''; delete host.dataset.key; delete host.dataset.count; }
  if (had && !quiet) { sendPins(); paintPagePins(); }
  else if (had) trackEls();
}
/** Asks the page where the commented elements are; it answers now and again whenever it scrolls. */
function trackEls(reveal) {
  const f = $('#frame');
  if (!f || !f.contentWindow || !state.detail || isCanvas() || ownPins() || isDeck()) return;
  if (writing()) return sendPageThreads();
  const sels = [...new Set(pageThreads().map(elSel))];
  f.contentWindow.postMessage(Object.assign({ arteffect: 1, type: 'track', selectors: sels, watch: !!pp.thread }, reveal ? { reveal } : {}), '*');
}
function paintPageThreads() { trackEls(); paintPagePins(); paintPagePop(); }
function pinFace(t) {
  const au = t.messages[0].author, ag = au.kind === 'agent' ? agentOf(au.name) : null;
  return ag ? '<img src="' + LOGO(ag.kind) + '" alt="" style="width:13px;height:13px;vertical-align:-2px;filter:brightness(0) invert(1)">' : esc(authorName(au).charAt(0).toUpperCase());
}
/** Element pins over the page, and the open thread's element outlined. */
function paintPagePins() {
  const body = $('#body'), f = $('#frame');
  let layer = $('#ppins');
  if (!body || !f || isCanvas() || ownPins() || isDeck() || state.edit || writing()) { if (layer) layer.remove(); return; }
  if (!layer || layer.parentNode !== body) { if (layer) layer.remove(); layer = document.createElement('div'); layer.id = 'ppins'; layer.className = 'ppins'; body.appendChild(layer); }
  const b = body.getBoundingClientRect(), r = f.getBoundingClientRect();
  Object.assign(layer.style, { left: r.left - b.left + 'px', top: r.top - b.top + 'px', width: r.width + 'px', height: r.height + 'px', right: 'auto', bottom: 'auto' });
  let h = '';
  pp.at = null;
  for (const t of pageThreads()) {
    const e = pp.els[elSel(t)];
    if (!e) continue;
    const x = (e.x + Math.min(e.w / 2, 18 / r.width)) * r.width, y = (e.y + Math.min(e.h / 2, 18 / r.height)) * r.height;
    const on = pp.thread === t.id;
    if (on) {
      h += '<div class="pmark" style="left:' + (e.x * r.width - 2) + 'px;top:' + (e.y * r.height - 2) + 'px;width:' + (e.w * r.width + 4) + 'px;height:' + (e.h * r.height + 4) + 'px"></div>';
      const ox = r.left - b.left, oy = r.top - b.top;
      pp.at = { x: ox + x, y: oy + y, inside: y >= 0 && y <= r.height && x >= 0 && x <= r.width, box: { l: ox + e.x * r.width, r: ox + (e.x + e.w) * r.width, t: oy + e.y * r.height, b: oy + (e.y + e.h) * r.height } };
    }
    h += '<button class="pin ' + t.status + (threadState(t) === 'ask' ? ' ask' : '') + (on ? ' on' : '') + '" data-ppin="' + t.id + '" style="left:' + x + 'px;top:' + y + 'px" title="' + esc(t.messages[0].body.slice(0, 120)) + '" aria-label="' + esc(ctypeLabel(t) + ' from ' + authorName(t.messages[0].author)) + '">' + pinFace(t) + '</button>';
  }
  layer.innerHTML = h;
  layer.querySelectorAll('[data-ppin]').forEach((p) => (p.onclick = () => openThread(p.dataset.ppin)));
  if (pp.thread) placePagePop();
}
/** The open thread beside its pin; hidden (not dropped, so a draft survives) while its pin is out of view. */
function paintPagePop() {
  const host = $('#ppop');
  if (!host || isCanvas() || state.pick) return;
  const t = pp.thread && (state.detail.comments || []).find((x) => x.id === pp.thread);
  if (!t) { if (host.dataset.key && host.dataset.key !== 'pick') { host.innerHTML = ''; delete host.dataset.key; } return; }
  if (!pp.at) { if (host.firstChild && host.dataset.key === t.id) host.firstChild.style.visibility = 'hidden'; return; }
  if (pp.miss) { pp.miss = false; paintFeedback(); }
  mountPop(host, t.id, t, (seen) => cardHtml(t, { onPage: true, reply: true, seen }), pp.at, paintPagePop);
  host.firstChild.style.visibility = pp.at.inside === false ? 'hidden' : '';
}
function placePagePop() {
  const host = $('#ppop'), node = host && host.firstChild;
  if (!node || host.dataset.key !== pp.thread) return paintPagePop();
  if (!pp.at) { node.style.visibility = 'hidden'; return; }
  node.style.visibility = pp.at.inside === false ? 'hidden' : '';
  placePop(node, pp.at);
}
/** Shows comments pinned to a 3D model, an image or a PDF page as pins in its frame. */
function sendPins() {
  trackEls();
  const f = $('#frame');
  if (f && f.contentWindow && state.detail && isDeck()) f.contentWindow.postMessage({ arteffect: 1, type: 'deck', counts: deckCounts() }, '*');
  if (!f || !f.contentWindow || !state.detail) return;
  if (hasRegions()) {
    const pins = (state.detail.comments || [])
      .filter((t) => t.anchor && t.anchor.region && (state.fbShow === 'all' || t.status !== 'resolved' || state.openThread === t.id))
      .map((t) => ({ id: t.id, region: t.anchor.region, label: (authorName(t.messages[0].author) || '?').charAt(0).toUpperCase(), title: regionPlace(t.anchor.region) + ': ' + t.messages[0].body.slice(0, 80), on: state.openThread === t.id || pp.thread === t.id, done: t.status !== 'open' }));
    return f.contentWindow.postMessage({ arteffect: 1, type: 'pins', pins }, '*');
  }
  if (state.detail.manifest.type !== 'cad') return;
  const pins = (state.detail.comments || [])
    .filter((t) => t.anchor && t.anchor.model && (state.fbShow === 'all' || t.status !== 'resolved'))
    .map((t) => ({ id: t.id, point: t.anchor.model.point, label: (authorName(t.messages[0].author) || '?').charAt(0).toUpperCase(), title: modelPlace(t.anchor.model) + ': ' + t.messages[0].body.slice(0, 80), on: state.openThread === t.id || pp.thread === t.id, done: t.status !== 'open' }));
  f.contentWindow.postMessage({ arteffect: 1, type: 'pins', pins }, '*');
}
// ---- Markdown pages you type into ----------------------------------------------------
// The newest version of a Markdown page is always editable (see page-editor/editor.mjs, in
// the frame). Its text comes here as you type and is saved a moment later: one version per
// sitting, folded on the server. Comments are made by dragging across text, in the page.
const pw = { base: null, text: null, timer: 0, saving: false, status: 'saved', own: new Set(), forId: null };
/** Whether the exhibit shown is a Markdown page you can type into right now. */
function writing() {
  return !!state.detail && state.detail.manifest.type === 'markdown' && !!caps().handEdit && !readOnly() && state.tab !== 'history' && !state.edit && state.view.md !== 'source';
}
function pwReset() {
  clearTimeout(pw.timer);
  pw.base = state.detail ? state.detail.version : null;
  pw.forId = state.current;
  pw.text = null;
  pw.status = 'saved';
}
function paintPwStatus() {
  const el = $('#pwstat');
  if (!el) return;
  const st = pw.saving || pw.text !== null ? 'saving' : pw.status;
  // Like Google Docs: saving is silent. Only a save that keeps failing shows up.
  el.className = 'pwstat ' + st;
  el.hidden = st !== 'error';
}
function pwStatusHtml() {
  return '<span id="pwstat" class="pwstat" role="status" hidden data-tip="Your words are kept here and saved as soon as the connection is back"><i></i><span>Not saved yet</span></span>';
}
function pageText(text) {
  if (!writing() || pw.forId !== state.current) return;
  pw.text = text;
  clearTimeout(pw.timer);
  pw.timer = setTimeout(savePage, 700);
  paintPwStatus();
}
async function savePage(force) {
  clearTimeout(pw.timer);
  if (pw.saving || pw.text === null || !pw.forId) return;
  const id = pw.forId, text = pw.text, base = force || pw.base;
  pw.saving = true;
  paintPwStatus();
  try {
    const r = await fetch('/api/exhibits/' + encodeURIComponent(id) + '/source', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' },
      body: JSON.stringify({ content: text, baseVersion: base, sitting: true }),
    });
    const out = await r.json().catch(() => ({}));
    if (r.status === 409 && out.latest && !force) {
      // Someone (an agent, usually) saved while you typed. Yours goes on top; theirs stays in the history.
      pw.saving = false;
      toast('This page changed while you typed. Your words are the newest version; the other change is in its history.');
      return savePage(out.latest);
    }
    if (!r.ok || !out.version) throw new Error(out.error || r.statusText);
    if (pw.forId !== id) return;
    pw.base = out.version;
    pw.own.add(out.version);
    if (pw.text === text) pw.text = null;
    pw.status = 'saved';
  } catch (err) {
    if (pw.forId === id) { pw.status = 'error'; pw.timer = setTimeout(savePage, 4000); }
  } finally {
    pw.saving = false;
    paintPwStatus();
    if (pw.forId === id && pw.text !== null && !pw.timer) pw.timer = setTimeout(savePage, 300);
  }
}
/** Saves what's typed before leaving a page (another exhibit, a tab, the app). */
function flushPage() {
  if (pw.text === null || !pw.forId) return;
  const id = pw.forId, text = pw.text;
  pw.text = null;
  clearTimeout(pw.timer);
  fetch('/api/exhibits/' + encodeURIComponent(id) + '/source', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify({ content: text, baseVersion: pw.base, sitting: true }) }).catch(() => {});
}
window.addEventListener('pagehide', flushPage);
/** The page's comment threads, for its margin: what each one says and where it points. */
function sendPageThreads(opened) {
  const f = $('#frame');
  if (!f || !f.contentWindow || !writing()) return;
  const threads = (state.detail.comments || []).filter((t) => t.status !== 'resolved' && elSel(t)).map((t) => {
    const a = t.anchor.element, p = t.progress, st = threadState(t);
    const msgs = t.messages.map((m) => {
      const ag = m.author.kind === 'agent' ? agentOf(m.author.name) : null;
      const name = authorName(m.author) || '?';
      return { name, agent: m.author.kind === 'agent', logo: ag ? LOGO(ag.kind) : '', initial: name.charAt(0).toUpperCase(), color: m.author.kind === 'agent' ? '' : '#3d7be0', body: m.body, ago: ago(m.at) };
    });
    const worker = p && p.agent ? agentLabel(p.agent) : 'An agent';
    return { id: t.id, quote: a.quote || null, selector: a.selector, ask: st === 'ask', work: st === 'work' ? worker + ' is on it' : '', messages: msgs };
  });
  const owner = state.onEx && state.onEx.owner ? state.onEx.owner.name : '';
  f.contentWindow.postMessage({ arteffect: 1, type: 'page-threads', threads, agent: owner, me: state.me || '', opened: opened || null }, '*');
}
async function pageMessage(m) {
  const base = '/api/exhibits/' + encodeURIComponent(state.current) + '/comments';
  if (m.type === 'page-ready') {
    pwReset();
    // A blank page: put the caret in its title (the frame can't take focus itself).
    if (m.blank === true && writing() && $('#frame')) {
      toHost({ type: 'takefocus' });
      try { window.focus(); } catch (e) {}
      $('#frame').focus();
      toFrame({ arteffect: 1, type: 'page-focus' });
    }
    return sendPageThreads();
  }
  if (m.type === 'page-text' && typeof m.text === 'string') return pageText(m.text);
  if (m.type === 'page-flush') return savePage();
  if (m.type === 'page-open' && typeof m.id === 'string') { state.openThread = m.id; if (state.tab === 'comments') paintFeedback(); return; }
  if (readOnly()) return;
  try {
    if (m.type === 'page-comment' && m.anchor && typeof m.body === 'string' && m.body.trim()) {
      const out = await post(base, { body: m.body.trim(), anchor: { element: m.anchor } });
      state.openThread = out.thread.id;
      (state.detail.comments = state.detail.comments || []).push(out.thread);
      sendPageThreads(out.thread.id);
    } else if (m.type === 'page-reply' && typeof m.id === 'string' && typeof m.body === 'string' && m.body.trim()) {
      await post(base + '/' + m.id, { body: m.body.trim() });
    } else if (m.type === 'page-resolve' && typeof m.id === 'string') {
      return setStatus(m.id, 'resolved');
    } else return;
  } catch (e) {
    toast('Could not save: ' + e.message);
    sendPageThreads();
  }
  refresh([]);
}
/** Draws comment mode's hover outline over a board, a little outside the element. */
function showHover(frame, r) {
  const hl = frame.closest('.ab') && frame.closest('.ab').querySelector('.hl');
  if (!hl) return;
  const ok = r && [r.x, r.y, r.w, r.h].every((n) => typeof n === 'number' && isFinite(n));
  if (!ok || cv.tool !== 'comment') { hl.classList.remove('on'); return; }
  // Only the board under the pointer shows an outline, and the New artboard slot hides.
  clearHovers(frame);
  paintSlot(null);
  const pad = 3 / cv.z;
  // Slide from element to element, but appear in place.
  hl.classList.toggle('snap', !hl.classList.contains('on'));
  hl.style.left = (r.x - pad) + 'px';
  hl.style.top = (r.y - pad) + 'px';
  hl.style.width = (Math.max(r.w, 0) + pad * 2) + 'px';
  hl.style.height = (Math.max(r.h, 0) + pad * 2) + 'px';
  hl.classList.add('on');
}
/** Takes comment mode's hover outline off every board but the one holding keep, and tells
 * those frames, so they show it again when the pointer comes back to the same element. */
function clearHovers(keep) {
  for (const h of document.querySelectorAll('#world .hl.on')) {
    const f = h.closest('.ab') && h.closest('.ab').querySelector('iframe');
    if (f && f === keep) continue;
    h.classList.remove('on');
    if (f && f.contentWindow) f.contentWindow.postMessage({ arteffect: 1, type: 'unhover' }, '*');
  }
}
function syncInspect() {
  if (cv.tool !== 'comment') document.querySelectorAll('#world .hl').forEach((h) => h.classList.remove('on'));
  for (const f of frames()) if (f.contentWindow) f.contentWindow.postMessage(Object.assign({ arteffect: 1, type: 'mode' }, inspectMode(f)), '*');
}
window.addEventListener('message', (e) => {
  // Exhibit frames are sandboxed without allow-same-origin, so their origin is opaque
  // ("null"). Trust a message only when it comes from one of our own frame windows.
  // Live boards (see live.ts) have the proxy's real origin.
  if (!e.data || e.data.arteffect !== 1 || (e.origin !== 'null' && e.origin !== state.contentOrigin && !liveOrigins().includes(e.origin))) return;
  const frame = frames().find((f) => f.contentWindow === e.source);
  if (!frame) return;
  const m = e.data;
  if (frame.id === 'frame' && typeof m.type === 'string' && m.type.startsWith('page-')) return pageMessage(m);
  if (m.type === 'pages' && frame.id === 'frame') {
    const had = state.pdf && state.pdf.count;
    state.pdf = { count: Math.max(0, Number(m.count) || 0), current: Math.max(1, Number(m.current) || 1) };
    if (isDeck() && had !== state.pdf.count) return repaintBar();
    return paintPdfPages();
  }
  if (m.type === 'deck-exit' && frame.id === 'frame') return setPresenting(false);
  if (m.type === 'deck-text' && frame.id === 'frame' && state.edit && state.edit.slides && typeof m.old === 'string' && typeof m.text === 'string') {
    const e = state.edit, was = editDirty(e), key = m.slide + ':' + (m.nth || 0) + ':' + m.old;
    e.edits[key] = { slide: Number(m.slide), nth: Number(m.nth) || 0, old: m.old, text: m.text };
    const armed = e.discard;
    e.discard = false;
    if (armed || was !== editDirty(e)) repaintBar();
    return;
  }
  if (m.type === 'deck-save' && frame.id === 'frame' && state.edit) return saveEdit(false);
  if (m.type === 'deck-done' && frame.id === 'frame' && state.edit) { const c = document.querySelector('[data-edcancel]'); if (c) c.click(); return; }
  if (m.type === 'deck-at' && frame.id === 'frame') { state.deckAt = Number(m.slide) || 0; return; }
  if (m.type === 'deck-mode' && frame.id === 'frame' && isDeck() && (m.mode === 'slide' || m.mode === 'grid') && state.view.deck !== m.mode) {
    state.view.deck = m.mode;
    return repaintBar();
  }
  if (m.type === 'app-error' && frame.id !== 'frame') {
    const ab = frame.closest('.ab');
    if (!ab || ab.dataset.lv !== 'true') return;
    const t = String(m.text || '').slice(0, 1500);
    if ((lvb.err[ab.dataset.board] || '') !== t) { lvb.err[ab.dataset.board] = t; paintCanvas(); }
    return;
  }
  if (m.type === 'interactive') {
    const ab = frame.id !== 'frame' && frame.closest('.ab');
    if (ab && !!cv.inter[ab.dataset.board] !== !!m.value) { cv.inter[ab.dataset.board] = !!m.value; paintCanvas(); }
    return;
  }
  if (m.type === 'ready') {
    frame.contentWindow.postMessage(Object.assign({ arteffect: 1, type: 'mode' }, inspectMode(frame)), '*');
    // A board's page (re)loaded: ask it again where its pinned elements are.
    const ab = frame.id !== 'frame' && frame.closest('.ab');
    if (ab) {
      delete cv.asked[state.current + '|' + ab.dataset.board]; locatePins();
      const s = ctlState(ab.dataset.board);
      // A fresh page reports its own state again; forget what the last one said.
      const stale = Object.keys(s.disabled).length > 0;
      s.disabled = {};
      const id = ab.dataset.board, took = !!m.interactive;
      if (s.dark !== !!m.dark || stale || !!cv.inter[id] !== took) { s.dark = !!m.dark; cv.inter[id] = took; paintCanvas(); }
      restoreControls(ab.dataset.board);
      // A live board saved past its route: replay its clicks to get back to that page.
      const lb = ab.dataset.lv === 'true' && currentPage().artboards.find((x) => x.id === id);
      if (lb && lb.steps && lb.steps.length) frame.contentWindow.postMessage({ arteffect: 1, type: 'steps', path: lb.path, steps: lb.steps }, '*');
    }
    return sendPins();
  }
  if (m.type === 'steps-done' && frame.id !== 'frame') {
    const ab = frame.closest('.ab');
    if (!ab || ab.dataset.lv !== 'true') return;
    const was = lvb.stepErr[ab.dataset.board] || '';
    const now = m.ok ? '' : 'Could not click “' + String(m.text || '').slice(0, 120) + '”';
    if (was !== now) { if (now) lvb.stepErr[ab.dataset.board] = now; else delete lvb.stepErr[ab.dataset.board]; paintCanvas(); }
    return;
  }
  if (m.type === 'located' && frame.id !== 'frame' && m.at && typeof m.at === 'object') {
    const ab = frame.closest('.ab');
    if (!ab) return;
    const key = state.current + '|' + ab.dataset.board;
    const into = cv.located[key] || (cv.located[key] = {});
    for (const [sel, p] of Object.entries(m.at)) {
      const x = Number(p && p.x), y = Number(p && p.y);
      if (isFinite(x) && isFinite(y)) into[sel] = { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    }
    paintPins();
    if (cv.pop && cv.pop.thread) paintPop();
    return;
  }
  // A pin on a picture, PDF or 3D model: its thread opens beside it (pressing it again closes it).
  if (m.type === 'thread' && frame.id === 'frame') return openThread(String(m.id || ''));
  if (m.type === 'pinat' && frame.id === 'frame') {
    const at = m.at && isFinite(m.at.x) && isFinite(m.at.y) ? framePt(Number(m.at.x), Number(m.at.y)) : null;
    pp.at = pp.thread ? at : null;
    return placePagePop();
  }
  if (m.type === 'tracked' && frame.id === 'frame' && m.at && typeof m.at === 'object') {
    pp.els = {};
    for (const [sel, e] of Object.entries(m.at)) {
      const n = (k) => Number(e && e[k]);
      if (['x', 'y', 'w', 'h'].every((k) => isFinite(n(k)))) pp.els[sel] = { x: n('x'), y: n('y'), w: n('w'), h: n('h') };
    }
    return paintPagePins();
  }
  if (m.type === 'control-state' && frame.id !== 'frame' && typeof m.id === 'string') {
    const ab = frame.closest('.ab');
    const b = ab && currentPage().artboards.find((x) => x.id === ab.dataset.board);
    const c = b && boardControls(b).find((x) => x.id === m.id);
    if (!c) return;
    const s = ctlState(b.id);
    if ('disabled' in m && m.disabled !== undefined) s.disabled[c.id] = !!m.disabled;
    if (m.value !== undefined) { if (c.options && c.options.includes(m.value)) s.choice[c.id] = m.value; else if (c.toggle) s.toggles[c.id] = !!m.value; }
    return paintCanvas();
  }
  if (m.type === 'key') {
    if (m.key === 'find') return togglePicker();
    if (/^tab[1-9]$/.test(m.key)) return goTab(Number(m.key.slice(3)));
    // Esc inside a board the viewer is letting you use (Interact or Expand), that the board didn't take for itself.
    if (m.key === 'board-escape') { if (frame.id === 'frame') return; if (cv.focus) return collapseBoard(); if (cv.tool === 'play') return setTool('select'); if (cv.live) { cv.live = null; paintCanvas(); } return; }
    if (m.key === 'escape') { if (frame.id === 'frame') return state.pick ? closePick() : setPicking(false); return canvasEscape(); }
    if (frame.id === 'frame') return m.key === 'c' ? setPicking(!state.picking) : setPicking(false);
    return setTool(m.key === 'c' ? 'comment' : m.key === 'p' ? 'play' : 'select');
  }
  const fx = Math.max(0, Math.min(1, Number(m.x) || 0)), fy = Math.max(0, Math.min(1, Number(m.y) || 0));
  if (m.type === 'hover' && frame.id !== 'frame') return showHover(frame, m.r);
  if (m.type === 'goto' && frame.id !== 'frame' && cv.tool === 'play') return gotoBoard(String(m.board || ''));
  if (m.type === 'wheel' && frame.id !== 'frame') {
    const r = frame.getBoundingClientRect();
    onWheel({ target: frame, preventDefault() {}, ctrlKey: !!m.zoom, metaKey: false, deltaX: Number(m.dx) || 0, deltaY: Number(m.dy) || 0, clientX: r.left + fx * r.width, clientY: r.top + fy * r.height });
    return;
  }
  if (m.type !== 'pick' || readOnly()) return;
  const el = m.element && typeof m.element === 'object' ? m.element : null;
  const element = el ? { selector: String(el.selector || '').slice(0, 500), tag: String(el.tag || 'element').slice(0, 120), text: String(el.text || '').slice(0, 300), html: String(el.html || '').slice(0, 2000) } : undefined;
  if (frame.id === 'frame') {
    if (!state.picking) return;
    const rg = cleanRegion(m.region);
    if (rg) {
      const snap = typeof m.snapshot === 'string' && m.snapshot.startsWith('data:image/png;base64,') ? m.snapshot : undefined;
      state.pick = { anchor: { region: rg }, at: { x: fx, y: fy }, snapshot: snap };
      return paintPick();
    }
    if (element) element.file = state.detail.manifest.entry;
    const model = cleanModel(m.model);
    state.pick = { anchor: model ? { x: fx, y: fy, model } : { x: fx, y: fy, element } };
    // On a deck the comment belongs to the slide shown (the grid shows them all, so the element's slide).
    if (isDeck() && state.pdf) state.pick.anchor.page = String(state.view.deck === 'grid' && state.deckAt ? state.deckAt : state.pdf.current);
    return paintPick();
  }
  if (cv.tool !== 'comment') return;
  const node = frame.closest('.ab');
  const board = node && currentPage().artboards.find((b) => b.id === node.dataset.board);
  if (!board) return;
  if (element && board.path && liveApp()) element.url = liveApp().url.replace(/[/]+$/, '') + board.path;
  else if (element) element.file = board.file;
  cv.pop = { anchor: { page: cv.page, artboard: board.id, x: fx, y: fy, element } };
  paintPins();
  paintPop();
});


// ---- startup health check -------------------------------------------------------------
// The server checks each agent's install (tools, hooks, plugin, the arteffect build they
// run, stuck comments). Each problem gets one quiet row with a Fix button: it shows what
// will change and the command, runs the fix, then checks again. All well shows nothing.
// checked: a result has come back at least once; checking: a check is on its way.
const health = { issues: [], checked: false, checking: false, open: null, more: false, busy: null, done: null, error: null };
const healthHidden = (() => { try { return new Set(JSON.parse(sessionStorage.getItem('arteffect.healthHidden') || '[]')); } catch { return new Set(); } })();
function hideHealth(id) {
  healthHidden.add(id);
  try { sessionStorage.setItem('arteffect.healthHidden', JSON.stringify([...healthHidden])); } catch {}
  paintHealth();
}
// Every result repaints all that shows it: the card, and Settings' Health page and its dot.
let healthSeq = 0;
// soon: a pane opening or the ten-minute timer, where an answer the viewer worked out in the
// last minute will do. Anything the person did (Settings, Check again, a connect) asks anew.
async function checkHealth(soon) {
  const seq = ++healthSeq;
  health.checking = true; setPaint('health');
  let r = null;
  try { r = await api('/api/health' + (soon ? '' : '?fresh=1')); } catch {}
  if (seq !== healthSeq) return; // a newer check is on its way; its answer wins
  if (r) { health.issues = r.issues || []; health.checked = true; }
  health.checking = false;
  paintHealth(); setPaint('health'); setNav();
}
function paintHealth() {
  const el = $('#health');
  const list = health.issues.filter((i) => !healthHidden.has(i.id));
  const done = health.done;
  if (!list.length && !done) { el.hidden = true; el.innerHTML = ''; document.body.classList.remove('hc-on'); return; }
  const shown = health.more ? list : list.slice(0, 1);
  let h = '';
  if (done) {
    h += '<div class="hc-row hc-ok"><span class="hc-dot"></span><span class="hc-t" title="' + esc(done) + '">' + esc(done) + '</span><button class="hc-x" data-hc-done aria-label="Dismiss">' + I.x + '</button></div>';
  }
  for (const i of shown) {
    const open = health.open === i.id;
    h += '<div class="hc-row"><span class="hc-dot"></span><span class="hc-t" title="' + esc(i.title) + '">' + esc(i.title) + '</span>'
      + (open ? '' : '<button class="hc-b" data-hc-open="' + esc(i.id) + '">Fix</button>')
      + '<button class="hc-x" data-hc-hide="' + esc(i.id) + '" aria-label="Hide until next launch" data-tip="Hide">' + I.x + '</button></div>';
    if (!open) continue;
    const busy = health.busy === i.id;
    h += '<div class="hc-open">'
      + (i.detail ? '<div>' + esc(i.detail) + '</div>' : '')
      + (i.changes && i.changes.length ? '<div>Fix will:<ul>' + i.changes.map((c) => '<li>' + esc(c) + '</li>').join('') + '</ul></div>' : '')
      + (i.after ? '<div>Then: ' + esc(i.after) + '</div>' : '')
      + '<div class="hc-cmd"><code title="' + esc(i.command) + '">' + esc(i.command) + '</code><button class="hc-b" data-hc-copy="' + esc(i.id) + '">Copy</button></div>'
      + (health.error && health.error.id === i.id ? '<div class="hc-err">' + esc(health.error.text) + '</div>' : '')
      + '<div class="hc-acts"><button class="hc-b" data-hc-cancel>Cancel</button>'
      + (i.fixable ? '<button class="hc-b go" data-hc-run="' + esc(i.id) + '"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Fixing…' : 'Fix') + '</button>' : '')
      + '</div></div>';
  }
  if (list.length > 1) h += '<button class="hc-more" data-hc-more>' + (health.more ? 'Show less' : list.length - 1 + ' more') + '</button>';
  el.innerHTML = h;
  el.hidden = false;
  document.body.classList.add('hc-on');
  document.body.style.setProperty('--hc-h', el.offsetHeight + 'px');
}
async function runHealthFix(id) {
  health.busy = id; health.error = null; paintHealth();
  try {
    const r = await post('/api/health/fix', { id });
    health.issues = r.issues || []; health.checked = true;
    if (r.ok && r.fixed) {
      health.open = null;
      health.done = 'Fixed.' + (r.after ? ' ' + r.after : '');
      if (!r.after) setTimeout(() => { health.done = null; paintHealth(); }, 3000);
    } else {
      health.error = { id, text: r.error || 'Still not right after the fix. Try the command in a terminal.' };
    }
  } catch (e) {
    health.error = { id, text: 'Could not run the fix: ' + e.message };
  }
  health.busy = null;
  paintHealth();
}
$('#health').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  const find = (id) => health.issues.find((i) => i.id === id);
  if (d.hcOpen) { health.open = d.hcOpen; health.error = null; health.more = health.more || health.issues[0].id !== d.hcOpen; }
  else if (d.hcHide) { if (health.open === d.hcHide) health.open = null; return hideHealth(d.hcHide); }
  else if ('hcCancel' in d) health.open = null;
  else if ('hcMore' in d) health.more = !health.more;
  else if ('hcDone' in d) health.done = null;
  else if (d.hcCopy) { const i = find(d.hcCopy); if (i) copyText(i.command); return; }
  else if (d.hcRun) return runHealthFix(d.hcRun);
  paintHealth();
});
// The workbench sidebar's + menu: New exhibit, New terminal, and a session of each agent that
// can be started, in the project the sidebar shows (else the shell on screen's folder).
let plusMenu = null;
/** The button the + menu hangs from: the sidebar's top +, or a project's. */
let plusAnchor = null;
let plusAgents = null;
/** The same on each watched host, by alias. */
const plusHostAgents = new Map();
/** The agents to start here, or on host, asked afresh; the last answer when that fails. */
async function loadPlusAgents(host) {
  try {
    const got = (await api('/api/workbench/agents' + (host ? '?alias=' + encodeURIComponent(host) : ''))).agents || [];
    if (host) plusHostAgents.set(host, got); else plusAgents = got;
  } catch {
    if (host) { if (!plusHostAgents.has(host)) plusHostAgents.set(host, []); } else plusAgents = plusAgents || [];
  }
  return host ? plusHostAgents.get(host) : plusAgents;
}
/** The app's keys for the menu's items ({ newTab, newExhibit, agent1… }), as it binds them now. */
let plusKeys = {};
/** "ctrl+shift+e" as macOS writes it (⌃⇧E), or "Ctrl+Shift+N" elsewhere. */
function keyLabel(k) {
  if (!k) return '';
  const parts = String(k).toLowerCase().split('+').map((x) => x.trim()).filter(Boolean);
  const key = parts.pop() || '';
  const name = key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);
  if (MOD !== '⌘') return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).concat(name).join('+');
  const sym = { ctrl: '⌃', alt: '⌥', option: '⌥', shift: '⇧', cmd: '⌘', meta: '⌘', super: '⌘' };
  return ['ctrl', 'alt', 'option', 'shift', 'cmd', 'meta', 'super'].filter((p) => parts.includes(p)).map((p) => sym[p]).join('') + name;
}
const plusKey = (name) => (plusKeys[name] ? '<span class="k">' + esc(keyLabel(plusKeys[name])) + '</span>' : '');
/** Start a session of an agent in the + menu's folder; the app opens it in a new shell. */
async function startPlusAgent(key, where = plusFolder()) {
  const mk = where && parseMachineKey(where.path);
  try {
    const r = await post('/api/workbench/agent', mk ? { agent: key, folder: mk.repo || '', alias: mk.alias } : { agent: key, folder: where ? where.path : '' });
    if (r.ok && r.inApp) launchInApp(r, mk ? mk.alias : undefined);
    else if (r.ok) toast('Started it in a new terminal window');
    else toast((r.error || 'Could not start it') + '.', r.command ? { label: 'Copy command', run: () => copyText(r.command) } : undefined);
  } catch (e) {
    toast('Could not start it: ' + e.message);
  }
}
/** The index'th agent in the + menu (its keys, Ctrl+Shift+1…). */
async function startAgentAt(i) {
  const where = plusFolder();
  const mk = where && parseMachineKey(where.path);
  const ags = (mk ? plusHostAgents.get(mk.alias) : plusAgents) || (await loadPlusAgents(mk ? mk.alias : null));
  const a = ags[i];
  if (a) startPlusAgent(a.agent, where);
  else toast(ags.length ? 'There ' + (ags.length === 1 ? 'is one agent' : 'are ' + ags.length + ' agents') + ' in the + menu' : 'No agent is installed that can be started ' + (mk ? 'on ' + mk.alias : 'here'));
}
function closePlus(focus) {
  if (!plusMenu) return;
  plusMenu.remove();
  plusMenu = null;
  const a = plusAnchor && plusAnchor.isConnected ? plusAnchor : $('[data-wnew]');
  plusAnchor = null;
  a.setAttribute('aria-expanded', 'false');
  if (focus) a.focus();
}
/** Where a new shell or agent starts: the project in view, else the folder of the shell on screen. */
function plusFolder() {
  const f = state.repoFilter;
  if (f && f !== LOOSE) return { path: f, name: repoName(f) || f.split('/').filter(Boolean).pop() };
  const t = state.alone && state.alone[0] === 't' ? termBy(Number(state.alone.slice(1))) : null;
  // A remote shell's folder is on its machine, not here (M5).
  const at = t && !t.host && (t.repo || t.cwd);
  return at ? { path: at, name: at.split('/').filter(Boolean).pop() } : null;
}
const NEW_EXHIBIT_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h8"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
/**
 * A repo@host's New exhibit (D89): made on that host by its own viewer, so only while that
 * viewer runs. Otherwise the item stays, off, saying why, with the Install / Update action
 * when the app can do it (D83-D86). '' while it runs: the menu lists each kind.
 */
function remoteNewExhibit(host, mk) {
  const mc = machineOf(MACHINE + host);
  const v = mc && mc.link.state === 'connected' ? mc.viewer : null;
  if (v && v.state === 'ready') return '';
  const why = !v ? (mc && mc.link.state !== 'connected' ? host + ' isn’t connected' : 'arteffect isn’t running on ' + host + ' yet')
    : v.state === 'failed' ? (v.fix === 'install' ? 'Needs arteffect on ' + host : v.fix === 'update' ? 'Needs a newer arteffect on ' + host : 'arteffect can’t run on ' + host)
    : 'Starting arteffect on ' + host + '…';
  const off = '<button role="menuitem" aria-disabled="true" class="off" title="' + esc(why) + '">' + NEW_EXHIBIT_ICON + '<span>New exhibit</span><span class="k">' + esc(v && v.state === 'failed' ? (v.fix ? 'needs arteffect' : 'unavailable') : 'starting') + '</span></button>';
  const fix = v && v.state === 'failed' && (v.fix === 'install' || v.fix === 'update') ? '<button role="menuitem" data-pfix="' + v.fix + '"><span class="pi"></span><span>' + (v.fix === 'update' ? 'Update' : 'Install') + ' arteffect on ' + esc(host) + '…</span></button>' : '';
  return off + fix;
}
/** The + menu's New … items, where the kind's own name reads oddly after "New". */
const PLUS_KIND_NAME = { '3d': '3D model' };
const PLUS_TAB_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M12 9v6M9 12h6"/></svg>';
const PLUS_REMOVE_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
/** The + menu, from the top + (where: the project in view) or a project's + (where: that project). */
async function openPlus(anchor = $('[data-wnew]'), at = null) {
  closePlus();
  const where = at || plusFolder();
  const m = document.createElement('div');
  m.className = 'menu pmenu';
  m.setAttribute('role', 'menu');
  const mk = where && parseMachineKey(where.path);
  const host = mk ? mk.alias : null;
  // Shells on SSH hosts from ~/.ssh/config (M5), only in the top + menu (D66); a machine's
  // own + opens shells there.
  const remote = () => host
    ? '<div class="sepl" role="separator"></div>' +
      (machineOf(MACHINE + host) && machineOf(MACHINE + host).link.state !== 'connected' ? '<button role="menuitem" data-phost-retry="' + esc(host) + '">' + I.reload + '<span>Reconnect</span></button>' : '') +
      '<button role="menuitem" data-phost-forget="' + esc(host) + '" title="Remove ' + esc(host) + ' from the sidebar (its shells keep running there)">' + PLUS_REMOVE_ICON + '<span>Remove from the sidebar</span></button>'
    : !at && state.sshHosts.length
      ? '<div class="sepl" role="separator"></div><div class="mhead">Shell on another machine</div>' + state.sshHosts.map((h) => '<button role="menuitem" data-phost="' + esc(h.alias) + '" title="' + esc(h.label) + ' (from ~/.ssh/config)">' + TERM_ICON + '<span>' + esc(h.alias) + '</span></button>').join('')
      : '';
  // The project's GitHub Dashboard (github-dash.ts), when it's on GitHub and gh is installed.
  // A repo@host's is that host's, from its gh.
  const ghRepo = where && (!mk || mk.repo) ? where.path : null;
  let gh = ghRepo ? ghStatusCache.get(ghRepo) || null : null;
  const ghOk = () => !!(gh && gh.available && !(host && remoteNewExhibit(host, mk)));
  const ghItem = () => (ghOk() ? '<button role="menuitem" data-pnew="github" title="' + esc(gh.slug) + '’s pull requests and issues">' + GH_I.mark.replace('width="16" height="16"', 'width="15" height="15"') + '<span>GitHub Dashboard</span>' + plusKey('githubDashboard') + '</button>' : '');
  const paint = () => {
    const ags = (host ? plusHostAgents.get(host) : plusAgents) || null;
    // A host's exhibits and agents are its own viewer's to make and start, so only while it runs.
    const off = host ? remoteNewExhibit(host, mk) : '';
    // Three sections: an exhibit of each kind (the dialog opens with it picked; the New exhibit
    // key, shown on the heading, opens it with none), the agents, then shells and the dashboard.
    // The New tab page comes first; with tabs on top the key is its (it opens that page there).
    // Not in the sidebar layout for a host: a New tab there is a pane, which knows no other machine (D95).
    const newTab = !host || (BAR() && state.repoFilter === where.path);
    const kinds = host && !mk.repo ? '' : off || (nxKinds().filter((k) => k !== 'live').map((k) => '<button role="menuitem" data-pnew="exhibit" data-pkind="' + k + '"><span class="pi">' + nxKindIcon(k) + '</span><span>New ' + esc(PLUS_KIND_NAME[k] || NX_KINDS[k].name.toLowerCase()) + '</span></button>').join(''));
    const agents = NOTERM || BROWSER || off ? '' : '<div class="mhead">Agents' + (where ? (host && !mk.repo ? ' on ' : ' in ') + esc(host ? machineLabel(mk) : where.name) : '') + '</div>' +
      (ags === null ? '<div class="anote">Looking…</div>' : ags.length ? ags.map((a, i) => '<button role="menuitem" data-pagent="' + esc(a.agent) + '"><span class="pi"><span class="av av-agent av-sm">' + agentMark(a.agent) + '</span></span><span>' + esc(a.name) + '</span>' + (i < 9 ? plusKey('agent' + (i + 1)) : '') + '</button>').join('') : '<div class="anote">No agent is installed that can be started ' + (host ? 'on ' + esc(host) : 'here') + '.</div>');
    const term = NOTERM ? '' : '<button role="menuitem" data-pnew="term"' + (host ? ' title="New terminal ' + esc((mk.repo ? 'in ' : 'on ') + machineLabel(mk)) + '"' : '') + '>' + TERM_ICON + '<span>New terminal</span>' + plusKey('newTab') + '</button>';
    m.innerHTML = [
      newTab ? '<button role="menuitem" data-pnew="ntp">' + PLUS_TAB_ICON + '<span>New tab</span>' + (BAR() ? plusKey('newExhibit') : '') + '</button>' : '',
      kinds ? '<div class="mhead">Exhibits' + (BAR() ? '' : plusKey('newExhibit')) + '</div>' + kinds : '',
      agents,
      term || ghOk() ? '<div class="mhead">Workflow</div>' + term + ghItem() : '',
    ].filter(Boolean).join('<div class="sepl" role="separator"></div>') +
      remote();
  };
  paint();
  if (at || (BAR() && anchor === $('#wbPlus'))) {
    // Under the project's +, its right edge on the button's; above it when there's no room below.
    m.classList.add('at');
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    // Its right edge on the button's, shifted to stay inside the sidebar (6px from each side).
    m.style.right = 'auto';
    m.style.left = Math.max(6, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 6)) + 'px';
    const h = m.offsetHeight + 120;
    if (r.bottom + 4 + h > innerHeight && r.top > h) { m.style.top = 'auto'; m.style.bottom = innerHeight - r.top + 4 + 'px'; }
    else m.style.top = r.bottom + 4 + 'px';
  } else $('.wtop').appendChild(m);
  plusMenu = m;
  plusAnchor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  const first = m.querySelector('button');
  if (first) first.focus({ preventScroll: true });
  m.onclick = async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    // With the sidebar the New tab page is an empty exhibit pane, which the app opens.
    if (b.dataset.pnew === 'ntp') { closePlus(); if (BAR()) ntpShow(); else toHost({ type: 'newtab', at: at ? at.path : null }); return; }
    if (b.dataset.pnew === 'github') { closePlus(); ghOpenFor(ghRepo); return; }
    if (b.dataset.pnew === 'term') { closePlus(); toHost(host ? { type: 'newterm', cwd: mk.repo, host } : { type: 'newterm', cwd: where ? where.path : null }); return; }
    if (b.dataset.phost) { closePlus(); toHost({ type: 'hostconnect', alias: b.dataset.phost }); toHost({ type: 'newterm', cwd: null, host: b.dataset.phost }); return; }
    if (b.dataset.phostRetry) { closePlus(); toHost({ type: 'hostconnect', alias: b.dataset.phostRetry }); return; }
    if (b.dataset.phostForget) { closePlus(); toHost({ type: 'hostforget', alias: b.dataset.phostForget }); return; }
    if (b.dataset.pnew === 'exhibit' && host) { closePlus(); NX_BLANK.includes(b.dataset.pkind) ? nxBlank(b.dataset.pkind, mk.repo, host) : nxOpen(undefined, mk.repo, host, b.dataset.pkind); return; }
    if (b.dataset.pfix) { closePlus(); toHost({ type: 'hostfix', alias: host, mode: b.dataset.pfix }); return; }
    if (b.dataset.pnew === 'exhibit' && NX_BLANK.includes(b.dataset.pkind)) { closePlus(); nxBlank(b.dataset.pkind, at ? at.path : undefined); return; }
    if (b.dataset.pnew === 'exhibit') { closePlus(); nxOpen(undefined, at ? at.path : undefined, undefined, b.dataset.pkind); return; }
    const key = b.dataset.pagent;
    if (!key) return;
    closePlus();
    startPlusAgent(key, where);
  };
  m.onkeydown = (ev) => {
    const bs = [...m.querySelectorAll('button:not(:disabled)')];
    const i = bs.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); if (bs.length) bs[(i + (ev.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closePlus(true); }
    else if (ev.key === 'Tab') closePlus();
  };
  // The agents that can be started, fresh each time (one may have been installed since); and
  // whether the project is on GitHub.
  const ghAsk = ghRepo ? ghStatusOf(ghRepo) : null;
  await loadPlusAgents(host);
  if (ghAsk) gh = await ghAsk;
  if (plusMenu === m) { const f = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.pnew : null; paint(); const again = f && m.querySelector('[data-pnew="' + f + '"]'); if (again) again.focus({ preventScroll: true }); }
}
// The + menu goes on a click anywhere else, on Esc, and when this frame loses focus. In the
// bar the frame covers the window while the menu is open, so a click on the panes lands here;
// in the sidebar the panes are other frames, whose clicks this page never sees, but they take
// the focus from it (issue #230).
if (LIST) {
  document.addEventListener('mousedown', (e) => { if (plusMenu && !e.target.closest('.pmenu, [data-wnew], [data-gnew], #wbPlus')) closePlus(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && plusMenu) { e.preventDefault(); e.stopPropagation(); closePlus(true); } }, true);
  window.addEventListener('blur', () => closePlus());
}
if (LIST) document.addEventListener('scroll', (e) => { if (plusMenu && plusMenu.classList.contains('at') && !plusMenu.contains(e.target)) closePlus(); }, true);
// ---- The workbench's tabs on top -----------------------------------------------------
// Settings > Exhibit list > Tabs on top, in the workbench: this frame becomes a 44px bar over
// the panes (the app moves it, on 'layout'). The bar holds what the sidebar would, for the
// project in view: split views (one tab, their panes inside it), shells, and the exhibits
// opened here (prefs.barOpen; the switcher and the + still reach every exhibit). Clicking,
// dragging one onto another (a split view) and popping one out ask the app, as the sidebar does.
const BAR = () => LIST && prefs.tabs === 'horizontal';
const bar = { said: null, pop: false, more: null, drag: null, sure: null };
if (!Array.isArray(prefs.barOpen)) prefs.barOpen = [];
if (!Array.isArray(prefs.barOrder)) prefs.barOrder = [];
function applyBar() {
  if (!LIST) return;
  document.body.classList.toggle('tbar', BAR());
  // The traffic lights only exist in the Mac app's own window; a browser (even Safari on a Mac,
  // or an iPad, whose UA says Macintosh) has none, so it gets no space for them.
  document.body.classList.toggle('wmac', !BROWSER && /Mac/.test(navigator.userAgent));
  if (bar.said !== BAR()) { bar.said = BAR(); toHost({ type: 'layout', tabs: BAR() }); }
  if (BAR()) paintBar();
  else closeBarMore();
}
/** A shell's or exhibit's project key, as the sidebar groups them. */
function barKeyOfTerm(t) { return t && t.host ? machineKey(t.host, t.repo) : (t && t.repo) || ''; }
function barKeyOfEx(a) { if (a && a.host) return remoteKey(a); const r = a && repoOf(a); return r && state.repos.some((x) => x.path === r) ? r : ''; }
function barInScope(key) { const f = state.repoFilter; return !f || key === (f === LOOSE ? '' : f); }
/** A tab of another machine's shell or exhibit says which machine, unless the bar shows only that
 * machine's (the sidebar says it in the group's name, D95). */
function barHost(alias) {
  if (!alias) return '';
  const mk = parseMachineKey(state.repoFilter);
  return mk && mk.alias === alias ? '' : '<i class="wh">@' + esc(alias) + '</i>';
}
const barHostTip = (alias) => (alias ? ' · on ' + alias : '');
/** The bar's tabs, in order: { key, html } with key 's<id>', 't<pane>' or 'e<id>'. */
function barEntries() {
  const inSplit = new Set(state.splits.flatMap((v) => v.members.map(memberKey)).filter(Boolean));
  const out = [];
  for (const v of state.splits) {
    const m = v.members[0];
    if (!m || !barInScope(m.term != null ? barKeyOfTerm(termBy(m.term)) : barKeyOfEx(exBy(m.exhibit)))) continue;
    out.push({ key: splitRowKey(v), v });
  }
  for (const t of state.terms) if (!inSplit.has('t' + t.pane) && barInScope(barKeyOfTerm(t))) out.push({ key: 't' + t.pane, t });
  for (const id of prefs.barOpen) { const a = exBy(id); if (a && !inSplit.has('e' + id) && barInScope(barKeyOfEx(a))) out.push({ key: 'e' + id, a }); }
  const at = (k) => { const i = prefs.barOrder.indexOf(k); return i < 0 ? 1e6 : i; };
  return out.map((x, i) => Object.assign(x, { i })).sort((x, y) => at(x.key) - at(y.key) || x.i - y.i);
}
const BAR_X = '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2 2l6 6M8 2 2 8"/></svg>';
function barTab(x) {
  if (x.v) {
    const v = x.v;
    const needs = v.members.some((m) => m.term != null && termBy(m.term) && termStatus(termBy(m.term)) && termStatus(termBy(m.term)).cls === 'needs');
    const chip = (m, i) => {
      const k = memberKey(m);
      const t = m.term != null ? termBy(m.term) : null;
      const a = m.exhibit ? exBy(m.exhibit) : null;
      const name = m.term != null ? (t ? t.title || 'shell' : 'shell') : a ? a.name : m.exhibit || 'Choose an exhibit';
      const icon = m.term != null ? termIcon(t) : '<span class="ti">' + typeIcon(a) + '</span>';
      const st = t ? termStatus(t) : null;
      const far = t ? t.host : a ? a.host : null;
      return '<a href="#" class="wchip" data-split="' + Number(v.id) + '" data-at="' + i + '"' + (k ? ' data-key="' + esc(k) + '"' : '') + ' draggable="false" aria-current="' + !!(v.current && m.active) + '" title="' + esc((t && t.agent ? termTip(t) : name) + barHostTip(far)) + '">' + icon +
        '<span class="name">' + esc(name) + (st ? '<span class="sr">, ' + esc(st.text) + '</span>' : '') + '</span>' + barHost(far) +
        (k ? '<button class="wx" data-unsplit="' + esc(k) + '" aria-label="Show ' + esc(name) + ' on its own" title="Show on its own">' + BAR_X + '</button>' : '') + '</a>';
    };
    return '<div class="wtab sv' + (v.current ? ' cur' : '') + (needs ? ' needs' : '') + '" role="tab" aria-selected="' + !!v.current + '" data-bkey="' + esc(x.key) + '">' + v.members.map(chip).join('') + '</div>';
  }
  if (x.t) {
    const t = x.t;
    const s = termStatus(t);
    const sure = bar.sure === x.key;
    return '<a href="#" class="wtab' + (s && s.cls === 'needs' ? ' needs' : '') + '" role="tab" data-bkey="' + x.key + '" data-term="' + Number(t.pane) + '" data-key="' + x.key + '" draggable="false" aria-current="' + (state.alone === x.key) + '" title="' + esc(termTip(t) + barHostTip(t.host)) + '">' + termIcon(t) +
      '<span class="name">' + esc(t.title || 'shell') + (s ? '<span class="sr">, ' + esc(s.text) + '</span>' : '') + '</span>' + barHost(t.host) +
      '<button class="wx' + (sure ? ' sure' : '') + '" data-wend="' + Number(t.pane) + '" aria-label="End ' + esc(t.title || 'shell') + '" title="' + (sure ? 'Click again to end it' : 'End shell') + '">' + (sure ? 'End' : BAR_X) + '</button></a>';
  }
  const a = x.a;
  return '<a href="#" class="wtab" role="tab" data-bkey="' + x.key + '" data-id="' + esc(a.id) + '" data-key="' + x.key + '" draggable="false" aria-current="' + (state.alone === x.key) + '" title="' + esc(a.name + (a.host ? ' · ' + machineLabel(parseMachineKey(remoteKey(a))) : '')) + '"><span class="ti">' + typeIcon(a) + '</span>' +
    '<span class="name">' + esc(a.name) + '</span>' + barHost(a.host) + '<button class="wx" data-wclose="' + esc(a.id) + '" aria-label="Close ' + esc(a.name) + '" title="Close">' + BAR_X + '</button></a>';
}
function paintBar() {
  if (!BAR() || (bar.drag && bar.drag.on)) return;
  // An exhibit on screen on its own is a tab until its × closes it.
  if (state.alone && state.alone[0] === 'e' && !prefs.barOpen.includes(state.alone.slice(1))) { prefs.barOpen.push(state.alone.slice(1)); savePrefs(); }
  const f = state.repoFilter;
  const repo = f && f !== LOOSE ? state.repos.find((r) => r.path === f) : null;
  const mk = f && parseMachineKey(f);
  const name = repo ? repo.name : mk ? machineLabel(mk) : f === LOOSE ? 'Loose' : f ? f.split('/').filter(Boolean).pop() : 'All projects';
  // The project's own icon and colour (Settings › Projects), as the sidebar and switcher show it.
  $('#wbProjIcon').innerHTML = projectMark(name, !f, f);
  // Another machine's group: its link, as the sidebar's group shows it (D95).
  const mc = mk ? machineOf(f) : null;
  $('#wbProjName').innerHTML = (mc ? machineBadge(mc) : '') + esc(name);
  $('#wbProj').title = (mk ? (mk.repo ? mk.repo + ' on ' : '') + (mc ? mc.label + ' · ' + machineLink(mc).text : mk.alias + ' · not connected') + '. ' : '') + 'Switch project (' + MOD + 'K)';
  // A shell outside the project in view that needs you: a dot on the project button.
  const elsewhere = state.terms.some((t) => !barInScope(barKeyOfTerm(t)) && t.status && t.status.state === 'waiting');
  $('#wbProjDot').hidden = !elsewhere;
  if (elsewhere) $('#wbProj').title += ' · a shell in another project needs you';
  const xs = barEntries();
  bar.entries = xs;
  const tabs = $('#wbTabs');
  tabs.innerHTML = xs.map(barTab).join('') + (ntp.open ? '<a href="#" class="wtab wnt" role="tab" data-bkey="ntp" data-ntp draggable="false" aria-current="' + ntp.on + '" title="New tab"><span class="ti">' + NT_I.tab + '</span><span class="name">New tab</span><button class="wx" data-ntpx aria-label="Close New tab" title="Close">' + BAR_X + '</button></a>' : '');
  // The New tab on screen: it is the tab that looks selected.
  if (ntp.on) for (const el of tabs.querySelectorAll('.wtab:not(.wnt)')) { el.setAttribute('aria-current', 'false'); el.classList.remove('cur'); for (const c of el.querySelectorAll('[aria-current="true"]')) c.setAttribute('aria-current', 'false'); }
  barOverflow();
  if (ntp.on) $('#wbMore').classList.remove('cur');
  // The New tab on screen follows what changed (a host's link, its exhibits, new shells).
  ntRefresh();
}
/** Tabs past the bar's end go under "N more". */
function barOverflow() {
  const tabs = $('#wbTabs');
  const more = $('#wbMore');
  more.hidden = true;
  tabs.classList.remove('clip');
  more.classList.remove('cur');
  // Measure every tab afresh: the bar may have grown since some went under "more".
  for (const el of tabs.children) el.style.display = '';
  const lim = () => tabs.getBoundingClientRect().right + 1;
  const hidden = () => [...tabs.children].filter((el) => el.getBoundingClientRect().right > lim());
  if (!hidden().length) { bar.hidden = []; return; }
  more.hidden = false;
  // Tabs that don't fit whole leave the bar (no half tab peeking under "more").
  const hs = hidden();
  for (const el of hs) el.style.display = 'none';
  bar.hidden = hs.map((el) => el.dataset.bkey);
  const needs = hs.some((el) => el.classList.contains('needs'));
  const onUnder = hs.some((el) => el.getAttribute('aria-current') === 'true' || el.classList.contains('cur'));
  more.classList.toggle('cur', onUnder);
  more.innerHTML = (needs ? '<span class="pd" aria-hidden="true"></span>' : '') + hs.length + ' more' + I.hchev;
  more.title = hs.length + ' more' + (needs ? ', one needs you' : '') + (onUnder ? ', including the one on screen' : '');
}
function setBarPop(on) {
  if (bar.pop === on) return;
  bar.pop = on;
  if (!BAR()) sidePop(on);
  toHost({ type: 'barpop', open: on });
}
/** Whether something of this page reaches past its frame: in the bar a menu or a dialog, in
 * the sidebar a dialog (its menus fit). */
function barPopNow() {
  if (!LIST) return false;
  const modal = !!($('#modal') && $('#modal').children.length);
  return BAR() ? !!(plusMenu || bar.more || rowMenu || modal || ntp.on) : modal;
}
/* The sidebar's dialogs (New exhibit…): the app stretches this frame over the window while one
   is open, so it centres over the panes, not in the sidebar. The list stays pinned at its own
   width, the rest of the page is see-through, and the dialog waits until the frame has grown
   (side.wait) so it never shows squeezed. Closing keeps the list pinned until the frame shrinks. */
const side = { w: 0, timer: 0 };
function sidePop(on) {
  const b = document.body.classList;
  clearTimeout(side.timer);
  if (on) {
    if (!b.contains('sidepop')) { side.w = innerWidth; document.documentElement.style.setProperty('--sidew', side.w + 'px'); }
    b.add('sidepop');
    b.toggle('sidewait', innerWidth <= side.w);
    // An app that doesn't stretch the frame: show the dialog where it is.
    if (b.contains('sidewait')) side.timer = setTimeout(sideFlat, 400);
  } else {
    b.remove('sidewait');
    if (innerWidth <= side.w) sideFlat();
    else side.timer = setTimeout(sideFlat, 400);
  }
}
function sideFlat() { clearTimeout(side.timer); document.body.classList.remove('sidepop', 'sidewait'); }
if (LIST) addEventListener('resize', () => {
  const b = document.body.classList;
  if (!b.contains('sidepop')) return;
  if (bar.pop && innerWidth > side.w) { clearTimeout(side.timer); b.remove('sidewait'); }
  else if (!bar.pop && innerWidth <= side.w) sideFlat();
});
if (LIST) new MutationObserver(() => setBarPop(barPopNow())).observe(document.body, { childList: true, subtree: true });
function closeBarMore() {
  if (!bar.more) return;
  bar.more.remove();
  bar.more = null;
  $('#wbMore').setAttribute('aria-expanded', 'false');
}
function openBarMore() {
  closeBarMore();
  const m = document.createElement('div');
  m.className = 'menu wb-menu';
  m.setAttribute('role', 'menu');
  const by = new Map((bar.entries || []).map((x) => [x.key, x]));
  m.innerHTML = (bar.hidden || []).map((k) => {
    const x = by.get(k);
    if (!x) return '';
    const name = x.v ? x.v.members.map((mm) => (mm.term != null ? (termBy(mm.term) || {}).title || 'shell' : (exBy(mm.exhibit) || {}).name || 'exhibit')).join(' + ') : x.t ? x.t.title || 'shell' : x.a.name;
    const icon = x.v ? (x.v.members[0].term != null ? termIcon(termBy(x.v.members[0].term)) : '<span class="ti">' + typeIcon(exBy(x.v.members[0].exhibit)) + '</span>') : x.t ? termIcon(x.t) : '<span class="ti">' + typeIcon(x.a) + '</span>';
    const far = x.t ? x.t.host : x.a ? x.a.host : null;
    return '<button role="menuitem" data-bgo="' + esc(k) + '">' + icon + '<span class="name">' + esc(name) + '</span>' + barHost(far) + '</button>';
  }).join('');
  document.body.appendChild(m);
  const r = $('#wbMore').getBoundingClientRect();
  m.style.left = Math.max(6, Math.min(r.left, innerWidth - m.offsetWidth - 6)) + 'px';
  m.style.top = r.bottom + 4 + 'px';
  bar.more = m;
  $('#wbMore').setAttribute('aria-expanded', 'true');
  m.onclick = (e) => {
    const b = e.target.closest('[data-bgo]');
    if (!b) return;
    closeBarMore();
    // Picked from under "more": it moves to the front, where it can be seen.
    barMove(b.dataset.bgo, 0);
    barShow(b.dataset.bgo);
  };
  const first = m.querySelector('button');
  if (first) first.focus({ preventScroll: true });
}
/** Put tab key at position "to" among the tabs (prefs.barOrder keeps every key it has seen). */
function barMove(key, to) {
  const keys = (bar.entries || []).map((x) => x.key).filter((k) => k !== key);
  keys.splice(Math.max(0, Math.min(to, keys.length)), 0, key);
  prefs.barOrder = keys.concat(prefs.barOrder.filter((k) => !keys.includes(k))).slice(0, 400);
  savePrefs();
  paintBar();
}
/** ⌘1–⌘8 show the bar's first eight tabs and ⌘9 its last; ⌃Tab / ⌃⇧Tab the next or the
 * previous one. In the bar's order, tabs under "more" included. */
function barKey(m) {
  const xs = bar.entries || [];
  if (!xs.length) return;
  if (Number.isInteger(m.index)) {
    const x = m.index === 8 ? xs[xs.length - 1] : xs[m.index];
    if (x) barShow(x.key);
    return;
  }
  if (!Number.isInteger(m.delta)) return;
  const on = xs.findIndex((x) => (x.v ? x.v.current : state.alone === x.key));
  const i = on < 0 ? (m.delta > 0 ? 0 : xs.length - 1) : (on + m.delta + xs.length) % xs.length;
  barShow(xs[i].key);
}
/** Ask the app to show a tab: a shell, an exhibit or a split view. */
function barShow(key) {
  if (key === 'ntp') return ntpShow();
  const x = (bar.entries || []).find((e) => e.key === key);
  if (!x) return;
  ntpHide();
  if (x.v) toHost({ type: 'view', split: Number(x.v.id) });
  else if (x.t) toHost({ type: 'terminal', pane: Number(x.t.pane) });
  else toHost({ type: 'open', id: x.a.id });
}
if (LIST) {
  $('#wbProj').onclick = () => toHost({ type: 'switcher' });
  $('#wbSide').onclick = () => { prefs.tabs = 'vertical'; savePrefs(); applyBar(); renderList(); };
  // The + opens the same menu as the sidebar's, with the New tab page (src/viewer/newtab.ts) first.
  $('#wbPlus').onclick = () => (plusMenu ? closePlus() : openPlus($('#wbPlus')));
  $('#wbPlus').title = 'New tab, exhibit, agent or terminal';
  $('#wbMore').onclick = () => (bar.more ? closeBarMore() : openBarMore());
  // Settings (another frame of this origin) changes the layout through localStorage.
  window.addEventListener('storage', (e) => {
    if (e.key !== 'arteffect.prefs') return;
    let t = null;
    try { t = JSON.parse(e.newValue || '{}').tabs; } catch {}
    if ((t === 'horizontal' || t === 'vertical') && t !== prefs.tabs) { prefs.tabs = t; applyBar(); renderList(); }
  });
  document.addEventListener('mousedown', (e) => { if (bar.more && !e.target.closest('.wb-menu, #wbMore')) closeBarMore(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bar.more) { e.stopPropagation(); closeBarMore(); $('#wbMore').focus(); } }, true);
  // The frame grows to the window's height while a menu is open (barpop): only a change of
  // width moves the tabs, and only that closes "more".
  let barW = innerWidth;
  // Track the width in sidebar layout too: switching back to tabs paints the bar while the frame
  // is still the sidebar's width, and the resize to the window's width must measure it again.
  addEventListener('resize', () => { if (innerWidth === barW) return; barW = innerWidth; if (!BAR()) return; closeBarMore(); barOverflow(); });
  const tabs = $('#wbTabs');
  tabs.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-ntpx]')) { e.preventDefault(); e.stopPropagation(); ntpClose(); return; }
    if (t.closest('[data-ntp]')) { e.preventDefault(); ntpShow(); return; }
    // Any other tab: the New tab steps aside for it.
    if (t.closest('a.wchip, a.wtab') && !t.closest('.wx')) ntpHide();
    const un = t.closest('[data-unsplit]');
    if (un) { e.preventDefault(); e.stopPropagation(); toHost({ type: 'unsplit', key: un.dataset.unsplit }); return; }
    const end = t.closest('[data-wend]');
    if (end) {
      e.preventDefault(); e.stopPropagation();
      const pane = Number(end.dataset.wend);
      const tt = termBy(pane);
      // A shell with an agent in it asks once more: its × reads End for a moment.
      if (tt && tt.agent && bar.sure !== 't' + pane) { bar.sure = 't' + pane; paintBar(); setTimeout(() => { if (bar.sure === 't' + pane) { bar.sure = null; paintBar(); } }, 3000); return; }
      bar.sure = null;
      toHost({ type: 'endshell', pane });
      return;
    }
    const cl = t.closest('[data-wclose]');
    if (cl) {
      e.preventDefault(); e.stopPropagation();
      const id = cl.dataset.wclose;
      const xs = bar.entries || [];
      const i = xs.findIndex((x) => x.key === 'e' + id);
      prefs.barOpen = prefs.barOpen.filter((x) => x !== id);
      savePrefs();
      // Closing the tab on screen shows its neighbour, as a browser does.
      if (state.alone === 'e' + id) { const next = xs[i + 1] || xs[i - 1]; if (next) barShow(next.key); }
      paintBar();
      return;
    }
    const a = t.closest('a.wchip, a.wtab');
    if (!a) return;
    e.preventDefault();
    if (a.dataset.split) toHost({ type: 'view', split: Number(a.dataset.split), at: Number(a.dataset.at) });
    else if (a.dataset.term) toHost({ type: 'terminal', pane: Number(a.dataset.term) });
    else if (a.dataset.id) toHost({ type: 'open', id: a.dataset.id });
  });
  // Drag a tab onto another's middle to show them side by side; between two tabs to move it.
  // A split view's pane dragged off its tab shows on its own.
  tabs.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.wx')) return;
    const chip = e.target.closest('.wchip');
    const tab = e.target.closest('.wtab');
    if (!tab || tab.dataset.ntp != null) return;
    bar.drag = { tab, chip, key: chip ? chip.dataset.key : tab.dataset.bkey, x0: e.clientX, y0: e.clientY, on: false };
  });
  document.addEventListener('pointermove', (e) => {
    const d = bar.drag;
    if (!d) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
      if (!d.key) { bar.drag = null; return; }
      d.on = true;
      const src = d.chip || d.tab;
      const r = src.getBoundingClientRect();
      d.dx = e.clientX - r.left; d.dy = e.clientY - r.top;
      d.ghost = document.createElement('div');
      d.ghost.className = 'wtab wghost';
      d.ghost.innerHTML = src.innerHTML;
      d.ghost.style.width = r.width + 'px';
      document.body.appendChild(d.ghost);
      src.classList.add('lifting');
      d.line = document.createElement('div');
      d.line.className = 'wb-line';
      tabs.appendChild(d.line);
    }
    d.ghost.style.transform = 'translate(' + (e.clientX - d.dx) + 'px,' + (e.clientY - d.dy) + 'px)';
    const tr = tabs.getBoundingClientRect();
    const list = [...tabs.querySelectorAll(':scope > .wtab')];
    let over = null, slot = null;
    if (e.clientY < 44 + 16) {
      for (let i = 0; i < list.length; i++) {
        const el = list[i], r = el.getBoundingClientRect();
        if (e.clientX < r.left - 2 || e.clientX > r.right + 2) continue;
        const edge = Math.min(22, r.width * 0.25);
        if (e.clientX > r.left + edge && e.clientX < r.right - edge) { if (el !== d.tab && !el.classList.contains('sv') && !(d.tab.classList.contains('sv') && !d.chip)) over = el; }
        else slot = e.clientX < r.left + r.width / 2 ? i : i + 1;
        break;
      }
      if (!over && slot === null && list.length && e.clientX > list[list.length - 1].getBoundingClientRect().right) slot = list.length;
      const own = list.indexOf(d.tab);
      if (!d.chip && slot !== null && (slot === own || slot === own + 1)) slot = null;
    }
    if (d.over !== over) { if (d.over) d.over.classList.remove('jointo'); d.over = over; if (over) over.classList.add('jointo'); }
    d.slot = slot;
    if (slot !== null) d.line.style.left = (list[slot] ? list[slot].getBoundingClientRect().left - 2.5 : list[list.length - 1].getBoundingClientRect().right + 0.5) - tr.left + 'px';
    d.line.classList.toggle('on', slot !== null);
  });
  const barDrop = () => {
    const d = bar.drag;
    bar.drag = null;
    if (!d || !d.on) return;
    d.ghost.remove();
    d.line.remove();
    (d.chip || d.tab).classList.remove('lifting');
    if (d.over) {
      const b = d.over.dataset.key;
      if (b) toHost({ type: 'split', a: d.key, b });
    } else if (d.slot !== null) {
      if (d.chip) { toHost({ type: 'unsplit', key: d.key }); barMove(d.key, d.slot); }
      else { const own = (bar.entries || []).findIndex((x) => x.key === d.key); barMove(d.key, d.slot > own ? d.slot - 1 : d.slot); }
      return;
    } else if (d.chip) toHost({ type: 'unsplit', key: d.key });
    paintBar();
  };
  document.addEventListener('pointerup', barDrop);
  document.addEventListener('pointercancel', barDrop);
}
// The workbench's project switcher (?embed=switcher): every project (a repo with shells or
// exhibits, and Loose) on the left, the shells and exhibits of the one picked on the right,
// one search over both. Enter on a project scopes the sidebar to it; on an item, shows it.
const sw = { pi: 0, ii: 0, right: false, projects: [], items: [], menu: null };
function swProjects() {
  const known = new Set(state.repos.map((r) => r.path));
  const map = new Map();
  const get = (path) => {
    if (!map.has(path)) {
      const repo = state.repos.find((r) => r.path === path) || null;
      map.set(path, { key: path || LOOSE, path, repo, name: repo ? repo.name : path ? path.split('/').filter(Boolean).pop() || path : 'Loose', terms: [], exhibits: [], last: '' });
    }
    return map.get(path);
  };
  for (const r of state.repos) get(r.path);
  // A remote shell is filed under its host (repo@host, or the host outside a repo; D67), never
  // under a local project whose path happens to match the one it has over there.
  const remote = new Map();
  for (const t of state.terms) {
    if (!t.host) { get(t.repo || '').terms.push(t); continue; }
    const mk = { alias: String(t.host), repo: t.repo || null };
    const key = machineKey(mk.alias, mk.repo);
    if (!remote.has(key)) remote.set(key, { key, path: mk.repo, host: mk.alias, repo: null, name: machineLabel(mk), terms: [], exhibits: [], last: '' });
    remote.get(key).terms.push(t);
  }
  for (const a of state.exhibits) {
    if (a.host) {
      // Filed under its host like that host's shells, never under a local project.
      const key = remoteKey(a);
      const mk = parseMachineKey(key);
      if (!remote.has(key)) remote.set(key, { key, path: mk.repo, host: mk.alias, repo: null, name: machineLabel(mk), terms: [], exhibits: [], last: '' });
      const rp = remote.get(key);
      rp.exhibits.push(a);
      if ((a.updatedAt || '') > rp.last) rp.last = a.updatedAt;
      continue;
    }
    const r = repoOf(a);
    const p = get(r && known.has(r) ? r : '');
    p.exhibits.push(a);
    if ((a.updatedAt || '') > p.last) p.last = a.updatedAt;
  }
  for (const p of [...map.values(), ...remote.values()]) p.exhibits.sort((x, y) => (y.updatedAt || '').localeCompare(x.updatedAt || ''));
  // A project hidden in Settings › Projects stays out, unless it's the one showing.
  const ps = [...map.values()].filter((p) => p.path && (p.terms.length || p.exhibits.length) && !(p.repo && p.repo.hidden && !swCurrent(p.key))).concat([...remote.values()])
    .sort((x, y) => (y.terms.length ? 1 : 0) - (x.terms.length ? 1 : 0) || y.last.localeCompare(x.last));
  const loose = map.get('');
  if (loose && (loose.terms.length || loose.exhibits.length)) ps.push(loose);
  return ps;
}
const swHome = (p) => String(p || '').replace(/^\\/(Users|home)\\/[^/]+/, '~');
const swCurrent = (key) => (state.repoFilter || '') === key;
function swItemsOf(p, words, all) {
  const has = (hay) => words.every((w) => hay.toLowerCase().includes(w));
  const inName = !all && words.length && has([p.name, p.path, p.host, p.repo && p.repo.branch].join(' '));
  const pick = (hay) => !words.length || inName || has(hay);
  const out = [];
  for (const t of p.terms) if (pick([t.title, t.cwd, t.host, t.agent && t.agent.name].join(' '))) out.push({ t, p });
  for (const a of p.exhibits) if (pick([a.name, a.description, TYPE[a.type], ...(a.tags || [])].join(' '))) out.push({ a, p });
  return out;
}
function swPaint() {
  const box = $('#sw');
  if (!box) return;
  const words = $('#swq').value.toLowerCase().split(/ +/).filter(Boolean);
  const all = swProjects();
  const ofAll = { key: '', path: null, name: 'All projects', all: true, terms: all.flatMap((p) => p.terms), exhibits: all.flatMap((p) => p.exhibits) };
  const has = (p) => words.every((w) => [p.name, p.path, p.host, p.repo && p.repo.branch].join(' ').toLowerCase().includes(w));
  const projects = words.length ? all.filter((p) => has(p) || swItemsOf(p, words).length) : [ofAll].concat(all);
  sw.projects = projects;
  sw.pi = Math.min(sw.pi, Math.max(0, projects.length - 1));
  const count = (p) => { const n = p.terms.length + p.exhibits.length; return n + (n === 1 ? ' item' : ' items'); };
  const prow = (p, i) => {
    // A project of this computer: its disc changes its icon and color, and ⋯ has that and more.
    const mine = !!(p.repo && !p.host);
    const mark = projectMark(p.name, p.all, p.repo && p.repo.path);
    return '<button class="swp' + (i === sw.pi ? ' on' : '') + (sw.menu === i ? ' menu' : '') + '" data-p="' + i + '" tabindex="-1">' +
      (mine ? '<span class="swd" data-look title="Change icon and color">' + mark + '</span>' : mark) +
      '<span class="swt"><span class="n"><span>' + esc(p.name) + '</span></span></span>' +
      '<span class="swk' + (mine ? ' more' : '') + '">' + (swCurrent(p.key) ? 'Shown' : esc(count(p))) + '</span>' +
      (mine ? '<span class="swm" data-more role="button" aria-label="More for ' + esc(p.name) + '">' + projectIcon('ellipsis') + '</span>' : '') + '</button>';
  };
  // Last, after the projects (so their indexes stay the rows'): New project, named after the search if there is one.
  const typed = $('#swq').value.trim();
  const newRow = '<button class="swp swnp" data-newp tabindex="-1"><span class="av" aria-hidden="true">' + J.plus + '</span>' +
    '<span class="swt"><span class="n"><span>' + (typed ? 'New project “' + esc(typed) + '”' : 'New project…') + '</span></span></span></button>';
  $('#swl').innerHTML = (projects.length ? projects.map(prow).join('') : '<div class="swe">No project matches.</div>') + newRow;
  sw.all = all;
  sw.words = words;
  swPaintItems();
  swHighlight();
}
function swPaintItems() {
  const { all, projects, words } = sw;
  const cur = projects[sw.pi];
  sw.items = !cur ? [] : cur.all ? all.flatMap((p) => swItemsOf(p, words, true)) : swItemsOf(cur, words);
  sw.ii = Math.min(sw.ii, Math.max(0, sw.items.length - 1));
  if (!sw.items.length) sw.right = false;
  const irow = (x, i) => {
    const here = x.t ? state.alone === 't' + x.t.pane : state.alone === 'e' + x.a.id;
    let icon, name, sub;
    if (x.t) {
      icon = termIcon(x.t); name = x.t.title || 'shell';
      sub = '';
    } else {
      icon = '<span class="ti">' + typeIcon(x.a) + '</span>'; name = x.a.name;
      sub = '';
    }
    if (cur && cur.all) sub = [x.p.name, sub].filter(Boolean).join(' · ');
    return '<button class="swi' + (i === sw.ii ? ' on' : '') + '" data-i="' + i + '" tabindex="-1">' + icon +
      '<span class="swt"><span class="n"><span>' + esc(name) + '</span>' + (x.t && x.t.host ? '<i>@' + esc(x.t.host) + '</i>' : '') + '</span>' + (sub ? '<span class="m">' + esc(sub) + '</span>' : '') + '</span>' +
      (here ? '<span class="swk">Current</span>' : '') + '</button>';
  };
  $('#swr').innerHTML = !cur ? '' : '<div class="swh"><span>' + esc(cur.name) + '</span><span>' + sw.items.length + (sw.items.length === 1 ? ' item' : ' items') + '</span></div>' +
    (sw.items.length ? sw.items.map(irow).join('') : '<div class="swe">' + (words.length ? 'Nothing here matches.' : 'No shells or exhibits yet.') + '</div>');
  const nt = $('#swnew');
  nt.hidden = !cur;
  if (cur) nt.querySelector('span').textContent = cur.host ? (cur.path ? 'New terminal in ' + cur.name : 'New terminal on ' + cur.host) : cur.all || !cur.path ? 'New terminal' : 'New terminal in ' + cur.name;
}
/** Hover and keyboard navigation keep the rows under the pointer in place. */
function swHighlight(scroll = true) {
  $('#sw').classList.toggle('right', sw.right);
  if (!scroll) return;
  const on = sw.right ? $('#swr').children[sw.ii + 1] : sw.projects.length && $('#swl').children[sw.pi];
  if (on) on.scrollIntoView({ block: 'nearest' });
}
/** A project's icon and color, from its disc in the switcher (or ⋯ › Icon and color…). */
function swLook(row, p) {
  swMenuClose();
  openProjectPicker(row, { path: p.repo.path, name: p.name, hue: p.repo.hue, icon: p.repo.icon }, {
    side: 'right',
    onSaved: (r) => { for (const q of r.projects) { const x = state.repos.find((y) => y.path === q.path); if (x) { x.hue = q.hue; x.icon = q.icon; } } swPaint(); },
    onClose: () => { const q = $('#swq'); if (q) q.focus(); },
  });
}
function swMenuClose() {
  const m = document.getElementById('swctx');
  if (m) m.remove();
  if (sw.menu != null) { sw.menu = null; swPaint(); }
}
/** ⋯ on a project in the switcher: Icon and color…, Show in Finder, New terminal here. */
function swMenu(row, p, i) {
  swMenuClose();
  sw.menu = i;
  swPaint();
  const at = document.querySelector('#swl .swp[data-p="' + i + '"] [data-more]') || row;
  const m = document.createElement('div');
  m.id = 'swctx';
  m.className = 'swctx';
  m.setAttribute('role', 'menu');
  m.innerHTML = '<button type="button" role="menuitem" data-a="look">' + projectDisc(p.name, p.repo, 'swctx-d') + 'Icon and color…</button>' +
    '<button type="button" role="menuitem" data-a="reveal">' + SET_ICON.exhibits + 'Show in Finder</button><div class="swctx-sep"></div>' +
    '<button type="button" role="menuitem" data-a="term">' + J.plus + 'New terminal here</button>';
  $('#modal').appendChild(m);
  const r = at.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8) + 'px';
  m.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const a = b.dataset.a;
    m.remove();
    if (a === 'look') { const rowNow = document.querySelector('#swl .swp[data-p="' + i + '"]') || row; sw.menu = null; return swLook(rowNow, p); }
    swMenuClose();
    if (a === 'reveal') post('/api/projects/reveal', { path: p.repo.path }).catch((err) => toast('Could not open it: ' + err.message));
    if (a === 'term') toHost({ type: 'newterm', cwd: p.repo.path });
  };
  const out = (e) => { if (!m.contains(e.target) && !e.target.closest('[data-more]')) { document.removeEventListener('mousedown', out, true); swMenuClose(); } };
  document.addEventListener('mousedown', out, true);
}
function swMove(right, i, scroll = true) {
  sw.right = right;
  if (right && i !== sw.ii) {
    // The count heading is the first child.
    const rows = $('#swr').children;
    rows[sw.ii + 1].classList.remove('on');
    rows[i + 1].classList.add('on');
    sw.ii = i;
  } else if (!right && i !== sw.pi) {
    const rows = $('#swl').children;
    rows[sw.pi].classList.remove('on');
    rows[i].classList.add('on');
    sw.pi = i;
    sw.ii = 0;
    swPaintItems();
  }
  swHighlight(scroll);
}
/** Where a new project goes at first: the folder most of the projects are in, else home. */
function swNewParent() {
  const n = new Map();
  for (const r of state.repos) {
    const d = String(r.display || swHome(r.path) || '').replace(/\\/[^/]+\\/?$/, '');
    if (d) n.set(d, (n.get(d) || 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || '~';
}
/** New project: a name and a folder to put it in; the server makes the folder and runs git init. */
function swNewProject(name) {
  const box = $('#sw');
  if (!box || $('#swnp')) return;
  const np = { name: (name || '').trim(), parent: swNewParent(), busy: false };
  const el = document.createElement('div');
  el.className = 'set-sheetbg';
  el.id = 'swnp';
  el.innerHTML = '<div class="set-sheet" role="dialog" aria-modal="true" aria-label="New project"><h4>New project</h4>' +
    '<label class="set-fl" for="swnpName">Name</label><div class="set-fin"><span data-disc></span><input id="swnpName" placeholder="my-app" spellcheck="false" autocomplete="off"></div>' +
    '<label class="set-fl" for="swnpDir">Location</label><div class="set-fin">' + SET_ICON.exhibits + '<input id="swnpDir" placeholder="~/Code" spellcheck="false" autocomplete="off"><button type="button" class="set-lnk" data-pick>Choose…</button></div>' +
    '<p class="swnp-note" data-note></p><p class="swnp-err" data-err hidden></p>' +
    '<div class="set-sheetacts">' + setBtn('data-no', 'Cancel') + setBtn('data-ok', 'Create project', true) + '</div></div>';
  box.appendChild(el);
  const nameIn = el.querySelector('#swnpName'), dirIn = el.querySelector('#swnpDir');
  nameIn.value = np.name;
  dirIn.value = np.parent;
  const err = (m) => { const e = el.querySelector('[data-err]'); e.textContent = m || ''; e.hidden = !m; };
  const paint = () => {
    np.name = nameIn.value.trim(); np.parent = dirIn.value.trim();
    el.querySelector('[data-disc]').innerHTML = projectDisc(np.name || '?', null, 'set-pm sm');
    const where = (np.parent || '~').replace(/\\/+$/, '') + '/' + (np.name || '…');
    el.querySelector('[data-note]').innerHTML = 'Makes <code>' + esc(where) + '</code>, runs <code>git init</code> in it and opens a terminal there.';
    const ok = el.querySelector('[data-ok]');
    ok.disabled = np.busy || !np.name;
    ok.textContent = np.busy ? 'Creating…' : 'Create project';
  };
  const close = () => { el.remove(); const q = $('#swq'); if (q) q.focus(); };
  const create = async () => {
    paint();
    if (!np.name || np.busy) return;
    np.busy = true; err(''); paint();
    try {
      const r = await post('/api/projects/create', { name: np.name, parent: np.parent || '~' });
      if (Array.isArray(r.repos)) state.repos = r.repos;
      // The new shell is what puts it in the switcher (a project shows once it has shells or exhibits).
      toHost({ type: 'newterm', cwd: r.path, scope: r.path });
    } catch (e) { np.busy = false; paint(); err(e.message); nameIn.focus(); }
  };
  nameIn.oninput = dirIn.oninput = () => { err(''); paint(); };
  el.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); create(); }
  };
  el.onmousedown = (e) => { if (e.target === el) close(); };
  el.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('no' in b.dataset) close();
    else if ('ok' in b.dataset) create();
    else if ('pick' in b.dataset) {
      try {
        const r = await post('/api/setup/pick', { prompt: 'Choose where the new project goes', start: dirIn.value.trim() || '~' });
        if (r.path) { dirIn.value = r.path; err(''); paint(); }
      } catch (x) { err('Could not open the folder picker: ' + x.message); }
    }
  };
  paint();
  nameIn.focus();
  nameIn.select();
}
/** Show a project in the sidebar (and close). */
function swScope(p) { toHost({ type: 'scope', key: p.all ? '' : p.key }); }
/** Show a shell or exhibit; a sidebar scoped to another project follows it there. */
function swOpen(x) {
  const scope = state.repoFilter && state.repoFilter !== x.p.key ? x.p.key : undefined;
  if (x.t) toHost({ type: 'terminal', pane: Number(x.t.pane), scope });
  else toHost({ type: 'open', id: x.a.id, scope });
}
function openSwitcher() {
  $('#modal').innerHTML = '<div class="modal-bg finder-bg sw-bg" id="modalbg"><div class="finder sw" id="sw" role="dialog" aria-modal="true" aria-label="Switch project">' +
    '<div class="fq"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>' +
    '<input id="swq" type="search" placeholder="Search projects, shells and exhibits…" autocomplete="off" spellcheck="false" aria-label="Search projects, shells and exhibits"><kbd>esc</kbd></div>' +
    '<div class="swb"><div class="swl" id="swl" role="listbox" aria-label="Projects"></div><div class="swr" id="swr" role="listbox" aria-label="Shells and exhibits"></div></div>' +
    '<div class="swf"><button id="swnew" hidden>' + J.plus + '<span>New terminal</span></button><span class="grow"></span>' +
    '<span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>←</kbd><kbd>→</kbd> Projects, items</span><span><kbd>↵</kbd> Open</span></div></div></div>';
  const bg = $('#modalbg');
  bg.onmousedown = (e) => { if (e.target === bg) toHost({ type: 'closeswitcher' }); };
  const q = $('#swq');
  // Start on the project the sidebar shows.
  const start = swProjects().findIndex((p) => swCurrent(p.key));
  sw.pi = state.repoFilter && start >= 0 ? start + 1 : 0;
  sw.ii = 0; sw.right = false;
  q.oninput = () => { sw.pi = 0; sw.ii = 0; sw.right = false; swPaint(); };
  q.onkeydown = (e) => {
    const n = sw.right ? sw.items.length : sw.projects.length;
    if (e.key === 'Escape') { e.preventDefault(); if (q.value) { q.value = ''; q.oninput(); } else toHost({ type: 'closeswitcher' }); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!n) return;
      const d = e.key === 'ArrowDown' ? 1 : n - 1;
      swMove(sw.right, ((sw.right ? sw.ii : sw.pi) + d) % n);
    }
    else if ((e.key === 'ArrowRight' && q.selectionStart === q.value.length) || (e.key === 'Tab' && !e.shiftKey && !sw.right)) { if (sw.items.length) { e.preventDefault(); swMove(true, sw.ii); } }
    else if ((e.key === 'ArrowLeft' && q.selectionStart === 0) || (e.key === 'Tab' && e.shiftKey) || (e.key === 'Tab' && sw.right)) { e.preventDefault(); swMove(false, sw.pi); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (sw.right && sw.items[sw.ii]) swOpen(sw.items[sw.ii]);
      else if (sw.projects[sw.pi]) swScope(sw.projects[sw.pi]);
      // Nothing matches the search: Enter makes a project by that name.
      else if (q.value.trim()) swNewProject(q.value);
    }
  };
  $('#swl').onmousemove = (e) => {
    const b = e.target.closest('.swp[data-p]');
    if (!b || (Number(b.dataset.p) === sw.pi && !sw.right)) return;
    swMove(false, Number(b.dataset.p), false);
  };
  $('#swr').onmousemove = (e) => {
    const b = e.target.closest('.swi');
    if (!b || (Number(b.dataset.i) === sw.ii && sw.right)) return;
    swMove(true, Number(b.dataset.i), false);
  };
  $('#swl').onclick = (e) => {
    if (e.target.closest('[data-newp]')) return swNewProject($('#swq').value);
    const b = e.target.closest('.swp');
    const p = b && sw.projects[Number(b.dataset.p)];
    if (!p) return;
    if (e.target.closest('[data-look]')) return swLook(b, p);
    if (e.target.closest('[data-more]')) return swMenu(b, p, Number(b.dataset.p));
    swScope(p);
  };
  $('#swr').onclick = (e) => { const b = e.target.closest('.swi'); if (b && sw.items[Number(b.dataset.i)]) swOpen(sw.items[Number(b.dataset.i)]); };
  $('#swnew').onclick = () => { const p = sw.projects[sw.pi]; toHost(p && p.host ? { type: 'newterm', cwd: p.path || null, host: p.host } : { type: 'newterm', cwd: p && !p.all && p.path ? p.path : null }); };
  swPaint();
  q.focus();
}
if (SWITCHER) {
  state.terms = [];
  state.splits = [];
  state.alone = null;
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window.parent || !m || m.arteffectHost !== 1) return;
    if (m.type === 'switcher-open') return swWake(m.look === true);
    if (m.type !== 'terminals') return;
    state.terms = Array.isArray(m.items) ? m.items.map(cleanTermTitle) : [];
    state.splits = Array.isArray(m.splits) ? m.splits : [];
    state.alone = typeof m.alone === 'string' ? m.alone : null;
    swPaint();
  });
}
/** Opened from the disc on the sidebar's project button: straight to that project's look. */
function swLookShown() {
  const i = sw.projects.findIndex((p) => !p.all && swCurrent(p.key) && p.repo && !p.host);
  const row = i >= 0 && document.querySelector('#swl .swp[data-p="' + i + '"]');
  if (row) swLook(row, sw.projects[i]);
}
/** A switcher page loaded ahead (&standby=1) is asked to show. It paints at once from what it
 * has, takes up the settings other frames saved since it loaded (the sidebar's project, the
 * theme), and reads the library again: it paints again only if that changed. */
function swWake(look) {
  try {
    const st = JSON.parse(localStorage.getItem('arteffect.prefs') || '{}') || {};
    for (const k of Object.keys(st)) prefs[k] = st[k];
    if (typeof st.scope !== 'string') prefs.scope = null;
    if (st.theme !== 'light' && st.theme !== 'dark') delete prefs.theme;
    prefsSeen = prefsSnapshot(prefs);
  } catch {}
  state.repoFilter = typeof prefs.scope === 'string' && prefs.scope ? prefs.scope : null;
  applyTheme();
  window.focus();
  openSwitcher();
  if (look) swLookShown();
  const had = JSON.stringify([state.exhibits, state.repos]);
  loadList().then(() => { if (!look && JSON.stringify([state.exhibits, state.repos]) !== had) swPaint(); }).catch(() => {});
}
${ONBOARDING_JS}

${NTP_JS}
${GH_JS}
(async () => {
  applyLayout();
  // Settings and the switcher are frames over the app's window: it gives the frame this page's
  // colour scheme, or WebKit paints the frame opaque and hides the window behind it.
  tellScheme();
  applyBar();
  if (SWITCHER) {
    await loadList();
    // Loaded ahead by the workbench: wait, unseen, for its switcher-open (swWake).
    if (QS.get('standby') === '1') { toHost({ type: 'ready', standby: true }); return; }
    openSwitcher();
    toHost({ type: 'ready' });
    if (QS.get('look') === '1') swLookShown();
    return;
  }
  if (SETTINGS) {
    toHost({ type: 'ready' });
    await openSettings(QS.get('page') || undefined);
    return;
  }
  fetchEarly();
  const libraryReady = loadList();
  await Promise.all([libraryReady, nxLoad(libraryReady), !EMBED && !LIST && maybeOnboard()]);
  if (LIST) {
    toHost({ type: 'ready' });
    // The app's terminals draw with settings.json's terminal settings (D37).
    api('/api/settings').then((st) => { appSettings = st; toHost({ type: 'termSettings', terminal: st.terminal }); }).catch(() => {});
    return connect();
  }
  const h = readHash();
  // With tabs along the top, come back to the last open tab. A new pane shows the New tab page.
  const last = horizontal() && prefs.open.find((id) => state.exhibits.some((a) => a.id === id));
  await select(h.id || (EMBED ? null : last || (state.exhibits[0] && state.exhibits[0].id)) || null, h.version, h.tab);
  // The workbench keeps the pane this one replaces on screen until now: once the exhibit's own
  // frame has loaded too (or shortly after, for a slow one), so the swap goes from one exhibit
  // straight to the next and not through an empty page.
  if (EMBED) frameLoaded(READY_FRAME_WAIT).then(() => toHost({ type: 'ready' }));
  connect();
  checkHealth(true);
  setInterval(() => { if (paneVisible) checkHealth(true); }, 10 * 60_000);
})();
</script>
</body>
</html>`;
