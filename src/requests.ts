import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { idempotencySuffix } from './cli-exhibits.js';
import { canonical } from './repos.js';
import type { Presence } from './presence.js';
import type { ExhibitSummary } from './store.js';

/**
 * New exhibits asked for from the viewer ("What do you want to create?").
 *
 * The person describes what they want; the viewer starts an agent in the chosen folder with that
 * prompt and an idempotency key. The agent makes the exhibit with `arteffect create
 * --idempotency-key <key>`, so the viewer can tell which exhibit answers which request without
 * guessing from names. A request is review state, not content: one small file per request in
 * `<home store>/requests/`, removed once the person has opened the finished exhibit.
 *
 * Progress comes from things that really happen, never from a timer:
 * - think: the agent was started.
 * - plan: an agent connected from that folder after the start.
 * - make: the exhibit exists.
 * - polish: the agent saved it again.
 * - done: the agent ran `arteffect new done <key>`, or it went quiet for a while after saving.
 */

export const NEW_KINDS = ['page', 'board', 'picture', '3d'] as const;
export type NewKind = (typeof NEW_KINDS)[number] | 'deck';

export interface ExhibitRequest {
  key: string;
  prompt: string;
  /** Picked by the person (an @mention or the Kind menu). Left out: the agent chooses. */
  kind?: NewKind;
  /** The repo it goes in, or the home folder for a Loose exhibit. */
  folder: string;
  store: 'repo' | 'home';
  agent: string;
  startedAt: string;
  /** The exhibit's first version once it exists, to tell a later save from the create. */
  firstVersion?: string;
  /** When the agent said it was finished. */
  doneAt?: string;
  /** A short title the agent gave it early (`arteffect new title`), shown while it's being made. */
  title?: string;
  /** Screenshots the person attached to the prompt: absolute paths under `<home store>/attachments/<key>/`. */
  images?: string[];
}

/** Longest title kept: it's a heading, not a second prompt. */
export const TITLE_MAX = 60;

/** A title as the viewer shows it: one line, trimmed, capped. Empty when there's nothing usable. */
export function cleanTitle(raw: string): string {
  const t = raw.replace(/\s+/g, ' ').trim().replace(/^["'“‘]+|["'”’]+$/g, '').trim();
  return t.length > TITLE_MAX ? t.slice(0, TITLE_MAX - 1).trimEnd() + '…' : t;
}

export type RequestStep = 0 | 1 | 2 | 3;

export interface RequestStatus extends ExhibitRequest {
  /** 0 think, 1 plan, 2 make, 3 polish. */
  step: RequestStep;
  done: boolean;
  exhibit?: { id: string; name: string; type: string; kind: string; repo?: string };
  /** Nothing came of it: no exhibit long after the start. */
  stalled: boolean;
}

/** Saved, and no save since for this long: treated as finished even if the agent never said so. */
export const QUIET_MS = 90_000;
/** No exhibit this long after the start: shown as stalled, so the person can dismiss it. */
export const STALL_MS = 15 * 60_000;
/** Requests nobody came back to are forgotten after a week. */
const FORGET_MS = 7 * 24 * 3600_000;

const KEY = /^r_[0-9a-f]{12}$/;
export const isRequestKey = (k: string) => KEY.test(k);

export function requestsDir(homeRoot: string): string {
  return join(homeRoot, 'requests');
}
const fileOf = (homeRoot: string, key: string) => join(requestsDir(homeRoot), key + '.json');

export function newRequestKey(): string {
  return 'r_' + randomBytes(6).toString('hex');
}

export function saveRequest(homeRoot: string, r: ExhibitRequest): void {
  if (!isRequestKey(r.key)) throw new Error('Bad request key');
  mkdirSync(requestsDir(homeRoot), { recursive: true });
  writeFileSync(fileOf(homeRoot, r.key), JSON.stringify(r, null, 2) + '\n');
}

/** Most screenshots one request takes. */
export const MAX_ATTACHMENTS = 8;

/**
 * Saves the screenshots attached to a request under `<home store>/attachments/<key>/` (kept like
 * comment snapshots, so the agent can look again later) and returns their paths, in order.
 */
export function saveAttachments(homeRoot: string, key: string, images: { bytes: Uint8Array; ext: string }[]): string[] {
  if (!isRequestKey(key)) throw new Error('Bad request key');
  if (!images.length) return [];
  const dir = join(homeRoot, 'attachments', key);
  mkdirSync(dir, { recursive: true });
  return images.slice(0, MAX_ATTACHMENTS).map((im, i) => {
    const path = join(dir, `${i + 1}.${im.ext}`);
    writeFileSync(path, im.bytes);
    return path;
  });
}

export function readRequest(homeRoot: string, key: string): ExhibitRequest | undefined {
  if (!isRequestKey(key)) return undefined;
  try {
    return JSON.parse(readFileSync(fileOf(homeRoot, key), 'utf8')) as ExhibitRequest;
  } catch {
    return undefined;
  }
}

export function removeRequest(homeRoot: string, key: string): void {
  if (isRequestKey(key)) rmSync(fileOf(homeRoot, key), { force: true });
}

export function readRequests(homeRoot: string, now = Date.now()): ExhibitRequest[] {
  let names: string[];
  try {
    names = readdirSync(requestsDir(homeRoot)).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  const out: ExhibitRequest[] = [];
  for (const n of names) {
    const r = readRequest(homeRoot, n.slice(0, -5));
    if (!r) continue;
    if (now - Date.parse(r.startedAt) > FORGET_MS) {
      removeRequest(homeRoot, r.key);
      continue;
    }
    out.push(r);
  }
  return out.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

/** The exhibit made for a request: its id ends in the key's idempotency suffix. */
export function exhibitFor(key: string, exhibits: ExhibitSummary[]): ExhibitSummary | undefined {
  const suffix = '-' + idempotencySuffix(key);
  return exhibits.find((a) => a.id.endsWith(suffix));
}

/**
 * Where each request is. Records the exhibit's first version the first time it is seen (that is
 * what tells a later save apart), so this writes to the request files as a side effect.
 */
export function requestStatuses(homeRoot: string, exhibits: ExhibitSummary[], presence: Presence[], now = Date.now()): RequestStatus[] {
  return readRequests(homeRoot, now).map((r) => {
    const ex = exhibitFor(r.key, exhibits);
    if (ex && !r.firstVersion) {
      r.firstVersion = ex.version;
      saveRequest(homeRoot, r);
    }
    const started = Date.parse(r.startedAt);
    const here = canonical(r.folder);
    const connected = presence.some((p) => p.repo && canonical(p.repo) === here && Date.parse(p.seenAt) >= started);
    const step: RequestStep = ex ? (ex.version !== r.firstVersion ? 3 : 2) : connected ? 1 : 0;
    const done = !!ex && (!!r.doneAt || now - Date.parse(ex.updatedAt) > QUIET_MS);
    return {
      ...r,
      step,
      done,
      stalled: !ex && now - started > STALL_MS,
      ...(ex ? { exhibit: { id: ex.id, name: ex.name, type: ex.type, kind: ex.kind, ...(ex.repo ? { repo: ex.repo } : {}) } } : {}),
    };
  });
}

const KIND_HINT: Record<NewKind, string> = {
  page: 'a Page (a document that scrolls: Markdown or HTML)',
  board: 'a Board (a canvas of artboards side by side)',
  deck: 'a Deck (slides to present)',
  picture: 'a Picture (a diagram, SVG or image to zoom into)',
  '3d': 'a 3D model (CAD)',
};

/** "@Board" in the prompt reads as "board" to the agent; the kind itself is spelled out separately. */
export function plainPrompt(prompt: string): string {
  return prompt.replace(/(^|\s)@(page|board|deck|picture|3d)(?=\s|$|[.,!?])/gi, (_, pre: string, k: string) => pre + k.toLowerCase()).trim();
}

/** What the started agent is told. */
/** POSIX shell quoting, only where needed. */
const quote = (arg: string) => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`);

/** The attached screenshots, for the agent to open before it starts. */
function attachedText(r: ExhibitRequest, cli: string): string {
  const ims = r.images ?? [];
  if (!ims.length) return '';
  const list = ims.map(quote).join(' ');
  return (
    (ims.length === 1 ? `They attached a screenshot: ${list}. Look at it` : `They attached ${ims.length} screenshots: ${list}. Look at each of them`) +
    ` before you start; it's what they mean. If you make a Board and the screenshots help as references, you can put them on it with \`${cli} board image <id> <file>\`. `
  );
}

export function requestPrompt(r: ExhibitRequest, cli: string): string {
  const what = r.kind ? `Make it ${KIND_HINT[r.kind]}.` : `Pick the kind that fits (run \`${cli} kinds\` to see them).`;
  // Named outright: the agent may run create from a scratch folder outside the repo, and the
  // CLI would take its store from that folder (the home store, outside any repo).
  const store = r.store === 'home' ? ' --store home' : ` --store repo --repo ${quote(r.folder)}`;
  return (
    `Make a new arteffect exhibit. The person asked for: "${plainPrompt(r.prompt)}". ${what} ` +
    attachedText(r, cli) +
    `First, before anything else, give it a short, plain title (2 to 5 words, like "Settings sidebar") and run \`${cli} new title ${r.key} "<title>"\` so the viewer can show it while you work. ` +
    `Create it with that title as its name with \`${cli} create --name "<name>" --idempotency-key ${r.key}${store} <files>\`, ` +
    `then keep working on it with \`${cli} write\` and check how it renders with \`${cli} check <id>\`. ` +
    `When it's finished, run \`${cli} new done ${r.key}\`.`
  );
}
