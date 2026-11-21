import { randomBytes } from 'node:crypto';
import type { Provenance } from './manifest.js';
import { parseCanvas, type Canvas } from './manifest.js';
import type { NewEvent } from './events.js';
import type { ExhibitSnapshot, FileContent } from './store.js';
import type { Workspace } from './workspace.js';
import { ArteffectError, step } from './errors.js';

/**
 * Plans: an agent's promise of new artboards on a canvas, before they exist.
 *
 * Someone comments on empty canvas space ("build 5 artboards with 10 variations of this").
 * The agent posts a plan: placeholder frames with a name, a place and a size. The viewer shows
 * them at their final size, working, with the agent's cursor on the frame it is drafting. Each
 * frame becomes a real artboard the moment its board is saved (`board ready`, or any save that
 * adds an artboard with the frame's id), and the plan closes when every frame has landed or the
 * agent marks the comment addressed.
 *
 * A plan is review state, not content: it lives next to the store's event log, never in
 * canvas.json, so an agent that stops halfway leaves no half-made frames in the exhibit.
 */

export type FrameStatus = 'drafting' | 'ready' | 'failed';

export interface PlanFrame {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  status: FrameStatus;
  /** For a failed frame: one sentence a person can act on. */
  reason?: string;
}

export interface Plan {
  id: string;
  /** The comment thread that asked for it. */
  thread?: string;
  page: string;
  /** The agent's name as it reports it ("claude-code"). The viewer shows its logo and proper name. */
  agent: string;
  summary?: string;
  frames: PlanFrame[];
  /** The frame the agent is on now (its cursor sits there). */
  focus?: string;
  /** A few words on what it's doing ("Switching to phone size"), shown in its cursor. */
  note?: string;
  status: 'open' | 'stopped' | 'closed';
  /** The exhibit's version when the plan was posted (Undo goes back to it). */
  baseVersion?: string;
  stoppedBy?: string;
  createdAt: string;
  updatedAt: string;
}

/** Gap between artboards when nothing else says (canvas units). */
export const GAP = 64;
/** An open plan with no word from its agent for this long shows as stalled. */
export const STALL_MS = 120_000;
const MAX_FRAMES = 50;

const now = () => new Date().toISOString();
const newId = () => 'p_' + randomBytes(4).toString('hex');
const FRAME_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const overlap = (a: Rect, b: Rect, pad = 0) => a.x < b.x + b.width + pad && a.x + a.width + pad > b.x && a.y < b.y + b.height + pad && a.y + a.height + pad > b.y;

export class PlanError extends ArteffectError {}

async function readCanvas(ws: Workspace, id: string): Promise<{ snap: ExhibitSnapshot; canvas: Canvas }> {
  const snap = await ws.read(id);
  if (snap.manifest.type !== 'canvas') {
    throw new PlanError('invalid_arguments', `Exhibit ${id} is not a canvas, so it has no artboards to plan`, [step(['kinds', 'show', 'canvas'], 'to see how a canvas exhibit is laid out')]);
  }
  const text = snap.files[snap.manifest.entry];
  return { snap, canvas: parseCanvas(typeof text === 'string' ? text : Buffer.from(text).toString('utf8'), snap.files) };
}

function pageOf(canvas: Canvas, page: string | undefined, id: string) {
  const p = page ? canvas.pages.find((x) => x.id === page) : canvas.pages[0];
  if (!p) throw new PlanError('plan_not_found', `Exhibit ${id} has no page "${page}" (pages: ${canvas.pages.map((x) => x.id).join(', ')})`);
  return p;
}

/** Marks frames whose artboard now exists as ready (any save can land a frame: board ready, exhibit_patch, a person). */
export function reconcile(plans: Plan[], canvas: Canvas): Plan[] {
  const boards = new Set(canvas.pages.flatMap((p) => p.artboards.map((b) => b.id)));
  for (const p of plans) for (const f of p.frames) if (f.status !== 'ready' && boards.has(f.id)) f.status = 'ready';
  return plans;
}

/** An exhibit's plans, with frames that have landed marked ready. Newest first. */
export async function listPlans(ws: Workspace, id: string, opts: { all?: boolean } = {}): Promise<Plan[]> {
  const store = ws.storeFor(id);
  const plans = await store.plans(id);
  if (!plans.length) return [];
  let canvas: Canvas | undefined;
  try {
    canvas = (await readCanvas(ws, id)).canvas;
  } catch {
    // Not a canvas any more: show the plans as stored.
  }
  const out = canvas ? reconcile(plans, canvas) : plans;
  return out.filter((p) => opts.all || p.status === 'open').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export interface FrameInput {
  id?: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export interface PlanInput {
  thread?: string;
  page?: string;
  agent: string;
  summary?: string;
  /** Frames with places and sizes. Leave out x and y (or the whole list) and give `near` to have them laid out. */
  frames?: FrameInput[];
  /** Lay frames out next to this artboard: a row in the free space below it. */
  near?: string;
  /** With near: how many frames, and their size (default: the near artboard's size). */
  count?: number;
  width?: number;
  height?: number;
  /** With near: name frames from this pattern, "{n}" for 1, 2, 3... Default "<near name> {n}". */
  name?: string;
  focus?: string;
  note?: string;
}

/**
 * Lays out `count` frames in the free space next to an artboard: a row starting one gap below
 * it, moved down a row at a time until it clears every artboard and every other open plan.
 */
export function layoutFrames(near: Rect, count: number, size: { width: number; height: number }, taken: Rect[], gap = GAP): Rect[] {
  for (let row = 0; row < 200; row++) {
    const y = near.y + near.height + gap + row * (size.height + gap);
    const frames = Array.from({ length: count }, (_, i) => ({ x: near.x + i * (size.width + gap), y, width: size.width, height: size.height }));
    if (!frames.some((f) => taken.some((t) => overlap(f, t, gap / 2 - 1)))) return frames;
  }
  throw new PlanError('invalid_arguments', 'Could not find free space for the frames; give them places with --frames');
}

/** Posts a plan for a comment, or replaces the frames of the agent's open plan on that thread. */
export async function postPlan(ws: Workspace, id: string, input: PlanInput): Promise<Plan> {
  const { snap, canvas } = await readCanvas(ws, id);
  const store = ws.storeFor(id);
  if (input.thread && !(await store.comments(id)).some((t) => t.id === input.thread)) {
    throw new PlanError('plan_not_found', `Exhibit ${id} has no comment thread ${input.thread}`, [step(['feedback', 'list', '--id', id], 'to see its threads')]);
  }
  const existing = (await store.plans(id)).find((p) => p.status === 'open' && ((input.thread && p.thread === input.thread) || (!input.thread && !p.thread && p.agent === input.agent)));
  const page = pageOf(canvas, input.page ?? existing?.page, id);
  const others = (await store.plans(id)).filter((p) => p.status === 'open' && p !== existing && p.id !== existing?.id && p.page === page.id);
  const takenBy = (frameIds: Set<string>): Rect[] => [
    ...page.artboards.filter((b) => !frameIds.has(b.id)),
    ...others.flatMap((p) => p.frames.filter((f) => f.status !== 'ready')),
  ];

  let frames: FrameInput[] = input.frames ?? [];
  const needsLayout = !frames.length || frames.some((f) => f.x === undefined || f.y === undefined);
  if (needsLayout) {
    if (!input.near) throw new PlanError('invalid_arguments', 'Give frames with x and y, or --near <artboard> (with --count) to have them laid out', [step(['board', 'plan', id, '--near', page.artboards[0]?.id ?? '<artboard>', '--count', '3'], 'to lay out 3 frames below an artboard')]);
    const near = page.artboards.find((b) => b.id === input.near);
    if (!near) throw new PlanError('plan_not_found', `Page "${page.id}" has no artboard "${input.near}" (artboards: ${page.artboards.map((b) => b.id).join(', ') || 'none'})`);
    const count = frames.length || input.count || 1;
    if (count > MAX_FRAMES) throw new PlanError('invalid_arguments', `At most ${MAX_FRAMES} frames in one plan`);
    const size = { width: input.width ?? frames[0]?.width ?? near.width, height: input.height ?? frames[0]?.height ?? near.height };
    const pattern = input.name ?? `${near.name} {n}`;
    const placed = layoutFrames(near, count, size, takenBy(new Set(frames.map((f) => f.id ?? ''))));
    frames = placed.map((r, i) => ({ ...frames[i], ...r, name: frames[i]?.name ?? pattern.replace('{n}', String(i + 1)) }));
  }
  if (frames.length > MAX_FRAMES) throw new PlanError('invalid_arguments', `At most ${MAX_FRAMES} frames in one plan`);

  const boardIds = new Set(canvas.pages.flatMap((p) => p.artboards.map((b) => b.id)));
  const prior = new Map((existing?.frames ?? []).map((f) => [f.id, f]));
  const used = new Set<string>();
  const out: PlanFrame[] = frames.map((f, i) => {
    let fid = f.id ?? '';
    if (!fid) {
      let n = i + 1;
      while (boardIds.has(`new-${n}`) || used.has(`new-${n}`) || others.some((p) => p.frames.some((x) => x.id === `new-${n}`))) n++;
      fid = `new-${n}`;
    }
    if (!FRAME_ID.test(fid)) throw new PlanError('invalid_arguments', `Frame id "${fid}" must be letters, digits, - or _ (it becomes the artboard's id)`);
    if (used.has(fid)) throw new PlanError('invalid_arguments', `Two frames have the id "${fid}"`);
    used.add(fid);
    const w = Number(f.width), h = Number(f.height), x = Number(f.x), y = Number(f.y);
    if (![x, y].every(Number.isFinite) || !(w >= 40 && w <= 10000) || !(h >= 40 && h <= 10000)) {
      throw new PlanError('invalid_arguments', `Frame "${fid}" needs x and y, and a width and height between 40 and 10000`);
    }
    const before = prior.get(fid);
    const status: FrameStatus = boardIds.has(fid) ? 'ready' : before?.status === 'failed' ? 'failed' : 'drafting';
    return { id: fid, name: String(f.name ?? before?.name ?? fid).slice(0, 200), x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h), status, ...(status === 'failed' && before?.reason ? { reason: before.reason } : {}) };
  });
  for (const f of out) {
    if (f.status === 'ready') continue;
    const hit = takenBy(used).find((t) => overlap(f, t));
    if (hit) {
      const name = 'file' in hit ? `artboard "${(hit as unknown as { id: string }).id}"` : 'a frame another agent planned';
      const free = layoutFrames({ x: f.x, y: f.y - GAP - f.height, width: f.width, height: f.height }, 1, f, takenBy(used));
      throw new PlanError('invalid_arguments', `Frame "${f.id}" overlaps ${name}. The nearest free spot for it is x ${free[0].x}, y ${free[0].y}.`, [
        step(['board', 'plan', id, ...(input.thread ? ['--thread', input.thread] : []), '--near', page.artboards[0]?.id ?? '<artboard>', '--count', String(out.length)], 'to have the frames laid out in free space'),
      ]);
    }
  }
  if (input.focus && !used.has(input.focus)) throw new PlanError('invalid_arguments', `No frame "${input.focus}" in the plan`);

  return store.updatePlans(id, (plans) => {
    const at = now();
    const author = { kind: 'agent' as const, name: input.agent };
    let plan = plans.find((p) => p.id === existing?.id);
    const events: NewEvent[] = [];
    if (plan) {
      plan.frames = out;
      plan.page = page.id;
      if (input.summary !== undefined) plan.summary = input.summary;
      if (input.focus !== undefined) plan.focus = input.focus;
      if (input.note !== undefined) plan.note = input.note;
      plan.updatedAt = at;
      events.push({ type: 'plan.changed', exhibit: id, thread: plan.thread, plan: plan.id, version: snap.version, author });
    } else {
      plan = {
        id: newId(),
        ...(input.thread ? { thread: input.thread } : {}),
        page: page.id,
        agent: input.agent,
        ...(input.summary ? { summary: input.summary } : {}),
        frames: out,
        ...(input.focus ? { focus: input.focus } : {}),
        ...(input.note ? { note: input.note } : {}),
        status: 'open',
        baseVersion: snap.version,
        createdAt: at,
        updatedAt: at,
      };
      plans.push(plan);
      events.push({ type: 'plan.posted', exhibit: id, thread: plan.thread, plan: plan.id, version: snap.version, author });
    }
    // Keep only recent finished plans.
    const done = plans.filter((p) => p.status !== 'open').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    for (const p of done.slice(20)) plans.splice(plans.indexOf(p), 1);
    return { result: structuredClone(plan), events };
  });
}

/** The open plan holding a frame (or with that id, or on that thread). */
function findOpen(plans: Plan[], id: string, ref: { frame?: string; plan?: string; thread?: string }): Plan {
  const open = plans.filter((p) => p.status === 'open');
  const hit = ref.plan ? plans.find((p) => p.id === ref.plan) : ref.frame ? open.find((p) => p.frames.some((f) => f.id === ref.frame)) : ref.thread ? open.find((p) => p.thread === ref.thread) : open[0];
  if (!hit) {
    const stopped = ref.frame ? plans.find((p) => p.status === 'stopped' && p.frames.some((f) => f.id === ref.frame)) : undefined;
    if (stopped) throw new PlanError('plan_stopped', `${stopped.stoppedBy ?? 'Someone'} stopped this plan. Stop drafting and end your turn; what already landed stays.`);
    throw new PlanError('plan_not_found', `Exhibit ${id} has no open plan${ref.frame ? ` with a frame "${ref.frame}"` : ref.thread ? ` for thread ${ref.thread}` : ''}`, [step(['board', 'show', id], 'to see its plans')]);
  }
  if (hit.status === 'stopped') throw new PlanError('plan_stopped', `${hit.stoppedBy ?? 'Someone'} stopped this plan. Stop drafting and end your turn; what already landed stays.`);
  return hit;
}

function frameIn(plan: Plan, frame: string): PlanFrame {
  const f = plan.frames.find((x) => x.id === frame);
  if (!f) throw new PlanError('plan_not_found', `Plan ${plan.id} has no frame "${frame}" (frames: ${plan.frames.map((x) => x.id).join(', ')})`);
  return f;
}

/** Moves the agent's cursor to a frame, with an optional few words on what it's doing. Also a heartbeat. */
export function focusFrame(ws: Workspace, id: string, frame: string | undefined, agent: string, note?: string): Promise<Plan> {
  return ws.storeFor(id).updatePlans(id, (plans) => {
    const plan = findOpen(plans, id, frame ? { frame } : {});
    if (frame) {
      frameIn(plan, frame);
      plan.focus = frame;
    }
    if (note !== undefined) plan.note = note;
    plan.updatedAt = now();
    // Focus is frequent and only moves a cursor: the plan file changing is enough for the viewer.
    return { result: structuredClone(plan), events: [{ type: 'plan.changed', exhibit: id, thread: plan.thread, plan: plan.id, frame, author: { kind: 'agent', name: agent } }] };
  });
}

/** Marks a frame failed, with one sentence on why. */
export function failFrame(ws: Workspace, id: string, frame: string, reason: string, agent: string): Promise<Plan> {
  return ws.storeFor(id).updatePlans(id, (plans) => {
    const plan = findOpen(plans, id, { frame });
    const f = frameIn(plan, frame);
    f.status = 'failed';
    f.reason = reason.trim().slice(0, 300) || 'It could not be drafted.';
    plan.updatedAt = now();
    return { result: structuredClone(plan), events: [{ type: 'frame.failed', exhibit: id, thread: plan.thread, plan: plan.id, frame, author: { kind: 'agent', name: agent } }] };
  });
}

/**
 * Lands a frame: saves its file and adds it to canvas.json as an artboard at the planned place
 * and size, as one version. Closes the plan when every frame has landed.
 */
export async function frameReady(ws: Workspace, id: string, frame: string, input: { file: string; content?: FileContent; name?: string; summary?: string; provenance?: Provenance }): Promise<{ plan: Plan; snap: ExhibitSnapshot }> {
  const store = ws.storeFor(id);
  const plan = findOpen(await store.plans(id), id, { frame });
  const f = frameIn(plan, frame);
  const { snap, canvas } = await readCanvas(ws, id);
  const page = pageOf(canvas, plan.page, id);
  const file = input.file.replace(/^\.?\//, '');
  if (input.content === undefined && !(file in snap.files)) {
    throw new PlanError('plan_not_found', `No file ${file} in ${id}. Give the board's HTML (--file with a local path) or save the file first.`);
  }
  const next = structuredClone(canvas);
  const np = next.pages.find((p) => p.id === page.id)!;
  const board = { id: f.id, name: input.name ?? f.name, file, x: f.x, y: f.y, width: f.width, height: f.height };
  const at = np.artboards.findIndex((b) => b.id === f.id);
  if (at >= 0) np.artboards[at] = { ...np.artboards[at], ...board };
  else np.artboards.push(board);
  const saved = await store.patch(id, {
    writes: [...(input.content !== undefined ? [{ path: file, content: input.content }] : []), { path: snap.manifest.entry, content: JSON.stringify(next, null, 2) + '\n' }],
    summary: input.summary ?? `Add ${board.name}`,
    provenance: input.provenance,
  });
  const result = await store.updatePlans(id, (plans) => {
    const p = plans.find((x) => x.id === plan.id)!;
    const pf = p.frames.find((x) => x.id === frame)!;
    pf.status = 'ready';
    delete pf.reason;
    if (input.name) pf.name = input.name;
    p.updatedAt = now();
    const author = { kind: 'agent' as const, name: plan.agent };
    const events: NewEvent[] = [{ type: 'frame.ready', exhibit: id, thread: p.thread, plan: p.id, frame, version: saved.version, author }];
    if (p.frames.every((x) => x.status === 'ready')) {
      p.status = 'closed';
      events.push({ type: 'plan.closed', exhibit: id, thread: p.thread, plan: p.id, version: saved.version, author });
    }
    return { result: structuredClone(p), events };
  });
  return { plan: result, snap: saved };
}

/** A person stops a plan: frames still drafting go; frames that landed stay. */
export function stopPlan(ws: Workspace, id: string, ref: { plan?: string; thread?: string }, by: { kind: 'person' | 'agent'; name: string }): Promise<Plan> {
  return ws.storeFor(id).updatePlans(id, (plans) => {
    const plan = findOpen(plans, id, ref);
    plan.status = 'stopped';
    plan.stoppedBy = by.name;
    plan.updatedAt = now();
    return { result: structuredClone(plan), events: [{ type: 'plan.stopped', exhibit: id, thread: plan.thread, plan: plan.id, author: by }] };
  });
}

/** Undoes a stop: the plan opens again with its frames as they were. */
export function resumePlan(ws: Workspace, id: string, planId: string, by: { kind: 'person' | 'agent'; name: string }): Promise<Plan> {
  return ws.storeFor(id).updatePlans(id, (plans) => {
    const plan = plans.find((p) => p.id === planId);
    if (!plan) throw new PlanError('plan_not_found', `Exhibit ${id} has no plan ${planId}`);
    plan.status = 'open';
    delete plan.stoppedBy;
    plan.updatedAt = now();
    return { result: structuredClone(plan), events: [{ type: 'plan.changed', exhibit: id, thread: plan.thread, plan: plan.id, author: by }] };
  });
}

/** A person asks for a failed frame again. */
export function retryFrame(ws: Workspace, id: string, frame: string, by: { kind: 'person'; name: string }): Promise<Plan> {
  return ws.storeFor(id).updatePlans(id, (plans) => {
    const plan = findOpen(plans, id, { frame });
    const f = frameIn(plan, frame);
    f.status = 'drafting';
    delete f.reason;
    plan.updatedAt = now();
    return { result: structuredClone(plan), events: [{ type: 'frame.retry', exhibit: id, thread: plan.thread, plan: plan.id, frame, author: by }] };
  });
}

/** A person removes a frame (a failed one, usually). */
export function removeFrame(ws: Workspace, id: string, frame: string, by: { kind: 'person'; name: string }): Promise<Plan> {
  return ws.storeFor(id).updatePlans(id, (plans) => {
    const plan = findOpen(plans, id, { frame });
    plan.frames = plan.frames.filter((f) => f.id !== frame);
    if (plan.focus === frame) delete plan.focus;
    plan.updatedAt = now();
    const events: NewEvent[] = [{ type: 'plan.changed', exhibit: id, thread: plan.thread, plan: plan.id, frame, author: by }];
    if (plan.frames.every((f) => f.status === 'ready')) {
      plan.status = 'closed';
      events.push({ type: 'plan.closed', exhibit: id, thread: plan.thread, plan: plan.id, author: by });
    }
    return { result: structuredClone(plan), events };
  });
}

/** A person resizes or moves a frame still drafting; the agent gets it as plan.changed. */
export function reshapeFrame(ws: Workspace, id: string, frame: string, r: Partial<Rect>, by: { kind: 'person'; name: string }): Promise<Plan> {
  return ws.storeFor(id).updatePlans(id, (plans) => {
    const plan = findOpen(plans, id, { frame });
    const f = frameIn(plan, frame);
    for (const k of ['x', 'y', 'width', 'height'] as const) {
      const v = r[k];
      if (v === undefined) continue;
      if (!Number.isFinite(v) || ((k === 'width' || k === 'height') && (v < 40 || v > 10000))) throw new PlanError('invalid_arguments', `Bad ${k} for frame "${frame}"`);
      f[k] = Math.round(v);
    }
    plan.updatedAt = now();
    return { result: structuredClone(plan), events: [{ type: 'plan.changed', exhibit: id, thread: plan.thread, plan: plan.id, frame, author: by }] };
  });
}

/** When an agent marks a thread addressed, its open plan for that thread closes. Frames still drafting become failed. */
export async function closePlansFor(ws: Workspace, id: string, thread: string, agent: string): Promise<void> {
  const store = ws.storeFor(id);
  if (!(await store.plans(id)).some((p) => p.status === 'open' && p.thread === thread)) return;
  await store.updatePlans(id, (plans) => {
    const events: NewEvent[] = [];
    for (const p of plans) {
      if (p.status !== 'open' || p.thread !== thread) continue;
      for (const f of p.frames) if (f.status === 'drafting') Object.assign(f, { status: 'failed', reason: 'Not drafted.' });
      p.status = 'closed';
      p.updatedAt = now();
      events.push({ type: 'plan.closed', exhibit: id, thread, plan: p.id, author: { kind: 'agent', name: agent } });
    }
    return { result: undefined, events };
  });
}

/** One plan as text for an agent or a person at a terminal. */
export function formatPlan(p: Plan): string {
  const counts = { ready: 0, drafting: 0, failed: 0 };
  for (const f of p.frames) counts[f.status]++;
  const head = `plan ${p.id} · ${p.status}${p.thread ? ` · thread ${p.thread}` : ''} · page ${p.page} · ${counts.ready} of ${p.frames.length} ready${counts.failed ? `, ${counts.failed} failed` : ''}${p.focus ? ` · on ${p.focus}` : ''}`;
  const lines = p.frames.map((f) => `    ${f.id}  "${f.name}"  ${f.width}×${f.height} at ${f.x}, ${f.y}  ${f.status}${f.reason ? `: ${f.reason}` : ''}`);
  return [head, ...(p.summary ? [`    ${p.summary}`] : []), ...lines].join('\n');
}
