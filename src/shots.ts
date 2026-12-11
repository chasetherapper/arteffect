// Before/after pictures for comments on live boards. A live board has no saved versions, so
// the viewer draws the board's page when a person comments (before) and when an agent replies
// (after). They are kept on this machine only, under the home store, never in git: the
// comments JSON doesn't name them; the viewer adds them to messages when it serves a thread.

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export type ShotKind = 'before' | 'after';
/** Per thread: message id to the file names of its pictures. */
export type ShotIndex = Record<string, Partial<Record<ShotKind, string>>>;

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_NAME = /^[A-Za-z0-9_-]{1,140}\.png$/;

export function shotsDir(home: string, exhibit: string): string {
  if (!SAFE_ID.test(exhibit)) throw new Error('Bad exhibit id');
  return join(home, 'shots', exhibit);
}

/** Saves one picture and notes it in the thread's index. Returns its file name. */
export async function saveShot(home: string, exhibit: string, thread: string, message: string, kind: ShotKind, png: Buffer): Promise<string> {
  if (!SAFE_ID.test(thread) || !SAFE_ID.test(message)) throw new Error('Bad thread or message id');
  const dir = shotsDir(home, exhibit);
  await mkdir(dir, { recursive: true });
  const name = `${thread}-${message}-${kind}.png`;
  await writeFile(join(dir, name), png);
  const indexFile = join(dir, `${thread}.json`);
  const index: ShotIndex = await readFile(indexFile, 'utf8').then((t) => JSON.parse(t) as ShotIndex, () => ({}));
  index[message] = { ...index[message], [kind]: name };
  await writeFile(indexFile, JSON.stringify(index, null, 2) + '\n');
  return name;
}

/** Every thread's index for an exhibit (thread id to its index). */
export async function shotsOf(home: string, exhibit: string): Promise<Record<string, ShotIndex>> {
  const dir = shotsDir(home, exhibit);
  const out: Record<string, ShotIndex> = {};
  const names = await readdir(dir).catch(() => [] as string[]);
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    const idx = await readFile(join(dir, n), 'utf8').then((t) => JSON.parse(t) as ShotIndex, () => null);
    if (idx && typeof idx === 'object') out[n.slice(0, -5)] = idx;
  }
  return out;
}

/** One picture's bytes, or null. */
export async function readShot(home: string, exhibit: string, name: string): Promise<Buffer | null> {
  if (!SAFE_NAME.test(name)) return null;
  return readFile(join(shotsDir(home, exhibit), name)).catch(() => null);
}

/** Adds `shots: { before?, after? }` (URLs the viewer serves) to the messages that have pictures. */
export function withShots<T extends { id: string; messages: { id: string }[] }>(threads: T[], index: Record<string, ShotIndex>, url: (name: string) => string): T[] {
  return threads.map((t) => {
    const idx = index[t.id];
    if (!idx) return t;
    return {
      ...t,
      messages: t.messages.map((m) => {
        const s = idx[m.id];
        if (!s) return m;
        const shots: Partial<Record<ShotKind, string>> = {};
        if (s.before) shots.before = url(s.before);
        if (s.after) shots.after = url(s.after);
        return { ...m, shots };
      }),
    };
  });
}
