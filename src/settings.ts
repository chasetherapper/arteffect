import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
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
}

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
};

export const DEFAULT_SETTINGS: Settings = { notify: { replies: true, exhibits: true, badge: true, agents: true }, terminal: DEFAULT_TERMINAL };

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
  const out: Settings = { notify: { ...base.notify }, terminal: mergeTerminal(base.terminal ?? DEFAULT_TERMINAL, undefined) };
  const n = patch && typeof patch === 'object' ? (patch as { notify?: unknown }).notify : undefined;
  if (n && typeof n === 'object') {
    for (const k of Object.keys(out.notify) as (keyof Settings['notify'])[]) {
      const v = (n as Record<string, unknown>)[k];
      if (typeof v === 'boolean') out.notify[k] = v;
    }
  }
  const t = patch && typeof patch === 'object' ? (patch as { terminal?: unknown }).terminal : undefined;
  out.terminal = mergeTerminal(out.terminal, t);
  return out;
}

const oneOf = <T extends string>(v: unknown, ok: readonly T[]): v is T => typeof v === 'string' && (ok as readonly string[]).includes(v);
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);

/** Terminal settings from `patch` onto `base`; a bad value keeps the old one. `keys` merges
 * by action, and an action set to null goes back to its default. */
function mergeTerminal(base: TerminalSettings, patch: unknown): TerminalSettings {
  const out: TerminalSettings = { ...base, keys: { ...base.keys } };
  if (!patch || typeof patch !== 'object') return out;
  const p = patch as Record<string, unknown>;
  if (typeof p.fontFamily === 'string' && p.fontFamily.length <= 200 && !/[;{}<>]/.test(p.fontFamily)) out.fontFamily = p.fontFamily.trim();
  out.fontSize = num(p.fontSize, 8, 40) ?? out.fontSize;
  out.lineHeight = num(p.lineHeight, 1, 2) ?? out.lineHeight;
  if (oneOf(p.theme, ['system', 'light', 'dark'] as const)) out.theme = p.theme;
  if (oneOf(p.cursorStyle, ['block', 'bar', 'underline'] as const)) out.cursorStyle = p.cursorStyle;
  if (typeof p.cursorBlink === 'boolean') out.cursorBlink = p.cursorBlink;
  if (typeof p.copyOnSelect === 'boolean') out.copyOnSelect = p.copyOnSelect;
  if (p.keys && typeof p.keys === 'object' && !Array.isArray(p.keys)) {
    for (const [k, v] of Object.entries(p.keys as Record<string, unknown>)) {
      if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(k)) continue;
      if (v === null) delete out.keys[k];
      else if (typeof v === 'string' && v.length <= 120) out.keys[k] = v.trim().toLowerCase();
    }
  }
  return out;
}

export async function updateSettings(home: string, patch: unknown): Promise<Settings> {
  const next = mergeSettings(await readSettings(home), patch);
  await mkdir(home, { recursive: true });
  const tmp = file(home) + '.' + process.pid + '.tmp';
  await writeFile(tmp, JSON.stringify(next, null, 2) + '\n');
  await rename(tmp, file(home));
  return next;
}
