import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { DataSourceSchema, ExhibitTypeSchema, type Provenance } from './manifest.js';
import { FORMATS, KINDS } from './kinds.js';
import { VersionConflictError, type Edit, type ExhibitSnapshot, type HandEditNotice, type PatchInput } from './store.js';
import type { ListFilter, Workspace } from './workspace.js';
import { formatHandEdits } from './mcp.js';

/**
 * The CLI side of what the MCP tools do: find-and-replace edits, manifest changes, list
 * filters, provenance and idempotent creates. Kept apart from cli.ts so it can be tested
 * without spawning the CLI.
 */

/** The shape of one edit in an --edits file: the same as exhibit_patch's edits. */
export const EditSchema = z.object({
  path: z.string().min(1),
  oldText: z.string(),
  newText: z.string(),
  replaceAll: z.boolean().optional(),
});
const EditsSchema = z.array(EditSchema);

/** Flag values the commands here read (parseArgs output). */
export type FlagValues = Record<string, string | boolean | (string | boolean)[] | undefined>;

function str(v: FlagValues, k: string): string | undefined {
  const x = v[k];
  if (Array.isArray(x)) {
    const last = x[x.length - 1];
    return typeof last === 'string' ? last : undefined;
  }
  return typeof x === 'string' ? x : undefined;
}

function list(v: FlagValues, k: string): string[] | undefined {
  const x = v[k];
  if (x === undefined) return undefined;
  return (Array.isArray(x) ? x : [x]).filter((s): s is string => typeof s === 'string');
}

/**
 * Reads --file/--find/--replace/--replace-all from the raw arguments, in order, so that
 * several edits can be given at once: `--file a.html --find x --replace y --find p --replace q`.
 * --file carries over to the edits after it until the next --file. --replace-all applies to
 * the edit it follows. `valueFlags` names the other options that take a value, so their
 * values are never read as edit flags.
 */
export function editsFromArgs(argv: string[], valueFlags: ReadonlySet<string> = new Set()): Edit[] {
  const edits: Edit[] = [];
  let file: string | undefined;
  let find: string | undefined;
  const value = (i: number, flag: string): [string, number] => {
    const tok = argv[i];
    const eq = tok.indexOf('=');
    if (eq > 0) return [tok.slice(eq + 1), i];
    if (i + 1 >= argv.length) throw new Error(`${flag} needs a value`);
    return [argv[i + 1], i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--') break;
    const flag = tok.split('=')[0];
    if (flag === '--file') [file, i] = value(i, '--file');
    else if (flag === '--find') {
      if (find !== undefined) throw new Error('Each --find needs its --replace before the next --find');
      [find, i] = value(i, '--find');
    } else if (flag === '--replace') {
      if (find === undefined) throw new Error('Give --find before --replace');
      if (!file) throw new Error('Give --file before --find and --replace: the file to edit');
      let newText: string;
      [newText, i] = value(i, '--replace');
      edits.push({ path: file, oldText: find, newText });
      find = undefined;
    } else if (tok === '--replace-all') {
      const last = edits[edits.length - 1];
      if (!last || find !== undefined) throw new Error('Put --replace-all after the --find and --replace it applies to');
      last.replaceAll = true;
    } else if (flag.startsWith('--') && valueFlags.has(flag.slice(2))) {
      // Other flags' values (a --summary that says "--find") are skipped whole.
      if (!tok.includes('=')) i++;
    }
  }
  if (find !== undefined) throw new Error('--find needs a --replace');
  return edits;
}

/** Parses an --edits file (or stdin): a JSON array of {path, oldText, newText, replaceAll}. */
export function parseEditsJson(text: string, from = '--edits'): Edit[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`${from} is not valid JSON: ${(err as Error).message}`);
  }
  const parsed = EditsSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`${from} must be a JSON array of {path, oldText, newText, replaceAll}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** Provenance from --agent, --model and --task. */
export function provenanceFrom(v: FlagValues): Provenance | undefined {
  const p = { agent: str(v, 'agent'), model: str(v, 'model'), task: str(v, 'task') };
  const set = Object.fromEntries(Object.entries(p).filter(([, x]) => x !== undefined));
  return Object.keys(set).length ? set : undefined;
}

/** A list flag where a single empty value (`--tag ""`) means "clear it". */
function clearable(v: FlagValues, k: string): string[] | undefined {
  const xs = list(v, k);
  return xs && xs.filter((x) => x !== '');
}

/**
 * Manifest changes from flags: --name, --description, --tag, --entry, --source, --network,
 * --data name=path and --data-sources file.json. Undefined fields are left alone.
 */
export async function manifestFrom(v: FlagValues, readText: (path: string) => Promise<string> = (p) => readFile(p, 'utf8')): Promise<NonNullable<PatchInput['manifest']>> {
  const data = list(v, 'data');
  let dataMap: Record<string, string> | undefined;
  if (data) {
    dataMap = {};
    for (const d of data) {
      if (d === '') continue;
      const eq = d.indexOf('=');
      if (eq <= 0 || eq === d.length - 1) throw new Error(`--data takes name=path, e.g. --data sales=data/sales.json (got "${d}")`);
      dataMap[d.slice(0, eq)] = d.slice(eq + 1);
    }
  }
  const dsFile = str(v, 'data-sources');
  let dataSources: z.infer<typeof DataSourceSchema>[] | undefined;
  if (dsFile !== undefined) {
    const text = await readText(dsFile);
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (err) {
      throw new Error(`--data-sources ${dsFile} is not valid JSON: ${(err as Error).message}`);
    }
    const parsed = z.array(DataSourceSchema).safeParse(raw);
    if (!parsed.success) throw new Error(`--data-sources ${dsFile} must be a JSON array of {file, server, tool, arguments, instructions}: ${z.prettifyError(parsed.error)}`);
    dataSources = parsed.data;
  }
  const network = clearable(v, 'network');
  const out: NonNullable<PatchInput['manifest']> = {
    name: str(v, 'name'),
    description: str(v, 'description'),
    tags: clearable(v, 'tag'),
    entry: str(v, 'entry'),
    source: str(v, 'source'),
    data: dataMap,
    dataSources,
    permissions: network ? { network } : undefined,
  };
  return Object.fromEntries(Object.entries(out).filter(([, x]) => x !== undefined));
}

/** Filters for `arteffect ls` from --tag, --kind, --type and --store, checked. */
export function listFilterFrom(v: FlagValues, query?: string): ListFilter {
  const kind = str(v, 'kind');
  if (kind !== undefined && !(KINDS as readonly string[]).includes(kind)) throw new Error(`--kind must be one of: ${KINDS.join(', ')}`);
  const type = str(v, 'type');
  if (type !== undefined && !ExhibitTypeSchema.safeParse(type).success) throw new Error(`--type must be one of: ${FORMATS.join(', ')}`);
  const store = str(v, 'store');
  if (store !== undefined && store !== 'home' && store !== 'repo') throw new Error('--store must be home or repo');
  return { query, tag: str(v, 'tag'), kind, type, store: store as ListFilter['store'] };
}

/**
 * The id suffix for an idempotency key. An exhibit made with a key gets this suffix, so a
 * retried create finds it again in any store, including one checked out from git, with no
 * extra state. It is 10 hex digits, so it can't be mistaken for a random 6-digit suffix.
 */
export function idempotencySuffix(key: string): string {
  if (!key.trim()) throw new Error('--idempotency-key must not be empty');
  return createHash('sha256').update(key).digest('hex').slice(0, 10);
}

/** The exhibit an earlier create with this idempotency key made, if any. */
export async function findByIdempotencyKey(ws: Workspace, key: string): Promise<string | undefined> {
  const suffix = `-${idempotencySuffix(key)}`;
  return (await ws.list()).find((a) => a.id.endsWith(suffix))?.id;
}

/** An exhibit id for a name and idempotency key: the name's slug plus the key's suffix. */
export function idForKey(slug: string, key: string): string {
  const suffix = idempotencySuffix(key);
  return `${slug.slice(0, 64 - suffix.length - 1).replace(/-+$/g, '') || 'exhibit'}-${suffix}`;
}

export interface PatchResult {
  snap: ExhibitSnapshot;
  /** Hand edits people made since the agent's last save, to tell the agent about. */
  notice?: HandEditNotice;
}

/**
 * Runs a patch the way exhibit_patch does: hand edits are read first, and a version
 * conflict's message gets the latest version and the hand edit notice.
 */
export async function patchWithNotice(ws: Workspace, id: string, input: PatchInput): Promise<PatchResult> {
  const store = ws.storeFor(id);
  const notice = await store.handEdits(id);
  try {
    return { snap: await store.patch(id, input), notice };
  } catch (err) {
    if (err instanceof VersionConflictError) {
      const hand = notice ? `\n\n${cliHandEdits(id, notice)}` : '';
      err.message += `\nRun "arteffect show ${id}" to read version ${err.current.version.slice(0, 12)}, then pass --base ${err.current.version.slice(0, 12)}.${hand}`;
    }
    throw err;
  }
}

/** The hand edit notice with the CLI's diff command instead of exhibit_diff. */
export function cliHandEdits(id: string, notice: HandEditNotice | undefined): string {
  return formatHandEdits(id, notice, `Run "arteffect diff ${id} ${notice?.since.slice(0, 12)}"`);
}
