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
  };
}

export const DEFAULT_SETTINGS: Settings = { notify: { replies: true, exhibits: true, badge: true } };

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
  const out: Settings = { notify: { ...base.notify } };
  const n = patch && typeof patch === 'object' ? (patch as { notify?: unknown }).notify : undefined;
  if (n && typeof n === 'object') {
    for (const k of Object.keys(out.notify) as (keyof Settings['notify'])[]) {
      const v = (n as Record<string, unknown>)[k];
      if (typeof v === 'boolean') out.notify[k] = v;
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
