import { open, readFile, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';

/**
 * The store's cross-process lock: a file made with O_EXCL that names its holder.
 *
 * - A holder that crashed (killed mid-save, a viewer restarted while it wrote) leaves the file
 *   behind. Its process is gone, so the next writer takes the lock at once instead of failing
 *   for as long as the file still looks fresh.
 * - A holder that is alive keeps the file's time fresh while it works, so a long save (a big
 *   exhibit, git on a busy machine) is never taken for a dead one and written over.
 * - Releasing removes the file only while it is still this holder's, so a holder that lost
 *   the lock (the machine slept mid-save) never removes the next one's.
 */

export interface LockOptions {
  /** A lock whose file hasn't been touched for this long is taken as abandoned. */
  staleMs?: number;
  /** How long to wait for the lock before giving up. */
  timeoutMs?: number;
  /** How often the holder touches its lock. */
  beatMs?: number;
}

const STALE_MS = 30_000;
const TIMEOUT_MS = 10_000;
const BEAT_MS = 5_000;
/** How long a stale-looking lock of a live process must stay untouched before it's taken. */
const SETTLE_MS = 1_500;

const HOST = hostname();

function gone(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

/** Whether the lock's text names a process on this machine that no longer runs. Older builds wrote the pid alone. */
export function holderGone(text: string): boolean {
  const [pid, host] = text.trim().split(' ');
  if (!/^\d+$/.test(pid) || Number(pid) <= 1) return false;
  if (host !== undefined && host !== HOST) return false;
  return gone(Number(pid));
}

/** Takes the lock at `path`, waiting for its holder. Returns the function that releases it. */
export async function acquireFileLock(path: string, opts: LockOptions = {}): Promise<() => Promise<void>> {
  const staleMs = opts.staleMs ?? STALE_MS;
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  const beatMs = opts.beatMs ?? BEAT_MS;
  const token = `${process.pid} ${HOST} ${randomBytes(6).toString('hex')}`;
  const started = Date.now();
  /** A live holder's lock that looked stale: its time then, and when that was seen. */
  let stale: { mtimeMs: number; at: number } | undefined;
  for (;;) {
    try {
      const handle = await open(path, 'wx');
      await handle.writeFile(token);
      await handle.close();
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      const [info, text] = await Promise.all([stat(path).catch(() => undefined), readFile(path, 'utf8').catch(() => undefined)]);
      if (!info || text === undefined) continue; // Released just now.
      // An empty file is a holder between making it and writing its name: not a dead one.
      const dead = text !== '' && holderGone(text);
      const old = Date.now() - info.mtimeMs > staleMs;
      if (dead) {
        if (await takeAbandoned(path, (now) => now.text === text)) continue;
      } else if (old) {
        // The holder may only have been held up (the machine slept): give it a moment to touch
        // its lock again before taking it.
        if (!stale || stale.mtimeMs !== info.mtimeMs) stale = { mtimeMs: info.mtimeMs, at: Date.now() };
        else if (Date.now() - stale.at >= Math.min(SETTLE_MS, staleMs)) {
          const was = stale.mtimeMs;
          stale = undefined;
          if (await takeAbandoned(path, (now) => now.mtimeMs === was)) continue;
        }
      } else stale = undefined;
      if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for the store lock at ${path}`);
      await new Promise((r) => setTimeout(r, 25 + Math.random() * 50));
    }
  }
  const mine = async () => (await readFile(path, 'utf8').catch(() => '')) === token;
  const beat = setInterval(() => {
    void mine().then((ok) => {
      if (!ok) return clearInterval(beat);
      const now = new Date();
      return utimes(path, now, now).catch(() => undefined);
    });
  }, beatMs);
  beat.unref();
  return async () => {
    clearInterval(beat);
    if (await mine()) await unlink(path).catch(() => undefined);
  };
}

/**
 * Removes an abandoned lock, one remover at a time: without that, two waiters could both
 * remove "the dead one" and the second would remove the lock the first had just taken.
 * `still` says whether the file is the same abandoned lock that was seen.
 */
async function takeAbandoned(path: string, still: (now: { text: string; mtimeMs: number }) => boolean): Promise<boolean> {
  const guard = `${path}.steal`;
  try {
    const h = await open(guard, 'wx');
    await h.close();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') return false;
    // A remover that crashed in these few lines: clear its guard and try again next round.
    const g = await stat(guard).catch(() => undefined);
    if (g && Date.now() - g.mtimeMs > 5_000) await unlink(guard).catch(() => undefined);
    return false;
  }
  try {
    const [info, text] = await Promise.all([stat(path).catch(() => undefined), readFile(path, 'utf8').catch(() => undefined)]);
    if (!info || text === undefined) return true;
    if (!still({ text, mtimeMs: info.mtimeMs })) return false;
    await unlink(path).catch(() => undefined);
    return true;
  } finally {
    await unlink(guard).catch(() => undefined);
  }
}

/** Writes a file through a temp name in the same folder, so a reader never sees half of it. */
export async function writeFileAtomic(file: string, content: string | Uint8Array): Promise<void> {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, content);
    await rename(tmp, file);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}

const chains = new Map<string, Promise<unknown>>();

/**
 * Runs `fn` after every earlier `serial` call with the same key in this process has finished:
 * for read-change-write on one file, so two requests at once don't each write over the other's change.
 */
export function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => undefined);
  chains.set(key, tail);
  void tail.then(() => {
    if (chains.get(key) === tail) chains.delete(key);
  });
  return run;
}
