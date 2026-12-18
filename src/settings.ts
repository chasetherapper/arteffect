import { mkdir, readFile } from 'node:fs/promises';
import { serial, writeFileAtomic } from './file-lock.js';
import { join } from 'node:path';

/** App settings shared by every viewer of a home store, and read by the desktop app. */
export interface Settings {
  notify: {
    /** Notify when an agent replies to a comment. */
    replies: boolean;
    /** Notify when an agent makes a new exhibit. */
    exhibits: boolean;
    /** Show a count on the dock icon. */
    badge: boolean;
    /** Notify when an agent in one of the workbench's shells needs you or finishes a turn (D49). */
    agents: boolean;
  };
  /** The desktop app's terminals (the workbench, D37). */
  terminal: TerminalSettings;
  /** The GitHub Dashboard's ❇️: what the agent is asked to write (src/github.ts adds the answer's format). */
  github: GithubSettings;
}

export interface GithubSettings {
  commitPrompt: string;
  prPrompt: string;
}

export const DEFAULT_GITHUB: GithubSettings = {
  commitPrompt: 'Write a git commit message for these changes: a subject line under 72 characters in the imperative mood, then (only if it helps) a blank line and a short body explaining why. Also suggest a short kebab-case branch name for them.',
  prPrompt: 'Write the pull request for this branch: a clear title under 72 characters, and a Markdown description with a short summary of what changed and why, then a brief "How it was checked" if the changes show it. No headings bigger than ###.',
};

export interface TerminalSettings {
  /** A CSS font-family list; empty for the default (Hack, then symbol and emoji fonts). */
  fontFamily: string;
  /** In px, 8 to 40. Ctrl+= and Ctrl+- change it for the window; Ctrl+0 comes back here. */
  fontSize: number;
  /** Row height as a multiple of the font's own, 1 to 2. */
  lineHeight: number;
  theme: 'system' | 'light' | 'dark';
  cursorStyle: 'block' | 'bar' | 'underline';
  cursorBlink: boolean;
  /** Linux: selecting text copies it to the primary selection, for a middle-click paste. */
  copyOnSelect: boolean;
  /** Keyboard shortcuts that differ from the defaults: an action's name and its keys, such as
   * "newTab": "ctrl+shift+t" (several keys separated by commas; empty to unbind it). */
  keys: Record<string, string>;
  /** Colours that differ from the app's, per theme, as #rrggbb: such as
   * "colors": { "dark": { "background": "#000000" } }. Null or empty for the app's again. */
  colors: { light: TerminalColors; dark: TerminalColors };
  /** The shell new panes start, as a path (a leading ~/ is the home folder). Empty for the
   * automatic one: $SHELL when the app has it, else the login shell (#237). */
  shell: string;
  /** Its arguments, separated by spaces: "-l" for a login shell. Only with `shell`. */
  shellArgs: string;
}

export interface TerminalColors {
  background?: string;
  foreground?: string;
}

export const DEFAULT_TERMINAL: TerminalSettings = {
  fontFamily: '',
  fontSize: 15,
  lineHeight: 1.17,
  theme: 'system',
  cursorStyle: 'block',
  cursorBlink: true,
  copyOnSelect: true,
  keys: {},
  colors: { light: {}, dark: {} },
  shell: '',
  shellArgs: '-l',
};

export const DEFAULT_SETTINGS: Settings = { notify: { replies: true, exhibits: true, badge: true, agents: true }, terminal: DEFAULT_TERMINAL, github: DEFAULT_GITHUB };

const file = (home: string) => join(home, 'settings.json');

export async function readSettings(home: string): Promise<Settings> {
  let raw: unknown = {};
  try {
    raw = JSON.parse(await readFile(file(home), 'utf8'));
  } catch {}
  return mergeSettings(DEFAULT_SETTINGS, raw);
}

/** Applies the known keys of `patch` onto `base`, ignoring anything else. */
export function mergeSettings(base: Settings, patch: unknown): Settings {
  const out: Settings = { notify: { ...base.notify }, terminal: mergeTerminal(base.terminal ?? DEFAULT_TERMINAL, undefined), github: { ...DEFAULT_GITHUB, ...base.github } };
  const n = patch && typeof patch === 'object' ? (patch as { notify?: unknown }).notify : undefined;
  if (n && typeof n === 'object') {
    for (const k of Object.keys(out.notify) as (keyof Settings['notify'])[]) {
      const v = (n as Record<string, unknown>)[k];
      if (typeof v === 'boolean') out.notify[k] = v;
    }
  }
  const t = patch && typeof patch === 'object' ? (patch as { terminal?: unknown }).terminal : undefined;
  out.terminal = mergeTerminal(out.terminal, t);
  // A prompt set to null or left empty goes back to the default.
  const g = patch && typeof patch === 'object' ? (patch as { github?: unknown }).github : undefined;
  if (g && typeof g === 'object') {
    for (const k of ['commitPrompt', 'prPrompt'] as const) {
      const v = (g as Record<string, unknown>)[k];
      if (v === null || (typeof v === 'string' && !v.trim())) out.github[k] = DEFAULT_GITHUB[k];
      else if (typeof v === 'string') out.github[k] = v.trim().slice(0, 10_000);
    }
  }
  return out;
}

const oneOf = <T extends string>(v: unknown, ok: readonly T[]): v is T => typeof v === 'string' && (ok as readonly string[]).includes(v);
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);

/** Terminal settings from `patch` onto `base`; a bad value keeps the old one. `keys` merges
 * by action, and an action set to null goes back to its default. */
function mergeTerminal(base: TerminalSettings, patch: unknown): TerminalSettings {
  const bc = base.colors ?? DEFAULT_TERMINAL.colors;
  const out: TerminalSettings = { ...base, keys: { ...base.keys }, colors: { light: { ...bc.light }, dark: { ...bc.dark } } };
  if (!patch || typeof patch !== 'object') return out;
  const p = patch as Record<string, unknown>;
  if (typeof p.fontFamily === 'string' && p.fontFamily.length <= 200 && !/[;{}<>]/.test(p.fontFamily)) out.fontFamily = p.fontFamily.trim();
  out.fontSize = num(p.fontSize, 8, 40) ?? out.fontSize;
  out.lineHeight = num(p.lineHeight, 1, 2) ?? out.lineHeight;
  if (oneOf(p.theme, ['system', 'light', 'dark'] as const)) out.theme = p.theme;
  if (oneOf(p.cursorStyle, ['block', 'bar', 'underline'] as const)) out.cursorStyle = p.cursorStyle;
  if (typeof p.cursorBlink === 'boolean') out.cursorBlink = p.cursorBlink;
  if (typeof p.copyOnSelect === 'boolean') out.copyOnSelect = p.copyOnSelect;
  if (typeof p.shell === 'string' && p.shell.length <= 1000 && !/[\0\n\r]/.test(p.shell)) out.shell = p.shell.trim();
  if (typeof p.shellArgs === 'string' && p.shellArgs.length <= 1000 && !/[\0\n\r]/.test(p.shellArgs)) out.shellArgs = p.shellArgs.trim();
  if (p.keys && typeof p.keys === 'object' && !Array.isArray(p.keys)) {
    for (const [k, v] of Object.entries(p.keys as Record<string, unknown>)) {
      if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(k)) continue;
      if (v === null) delete out.keys[k];
      else if (typeof v === 'string' && v.length <= 120) out.keys[k] = v.trim().toLowerCase();
    }
  }
  if (p.colors && typeof p.colors === 'object') {
    for (const scheme of ['light', 'dark'] as const) {
      const c = (p.colors as Record<string, unknown>)[scheme];
      if (!c || typeof c !== 'object') continue;
      for (const k of ['background', 'foreground'] as const) {
        const v = (c as Record<string, unknown>)[k];
        if (v === null || v === '') delete out.colors[scheme][k];
        else if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim())) out.colors[scheme][k] = v.trim().toLowerCase();
      }
    }
  }
  return out;
}

export async function updateSettings(home: string, patch: unknown): Promise<Settings> {
  // One at a time: two frames saving at once would each start from the same file and the
  // second would write the first one's change away.
  return serial(file(home), async () => {
    const next = mergeSettings(await readSettings(home), patch);
    await mkdir(home, { recursive: true });
    await writeFileAtomic(file(home), JSON.stringify(next, null, 2) + '\n');
    return next;
  });
}
