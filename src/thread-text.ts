/**
 * Plain text an agent reads: a comment thread, a hand edit notice. Kept apart from mcp.ts so
 * `arteffect hook ...`, which runs on every agent turn, doesn't load the MCP server to say it.
 */
import { agentDisplayName } from './agent-names.js';
import type { FeedbackItem } from './comments.js';
import { regionText } from './regions.js';
import { commentType, type HandEditNotice } from './store.js';

export function short(v: string) {
  return v.slice(0, 12);
}

/** One feedback thread as plain text for an agent: where it is pinned and what was said. */
export function formatThread(t: FeedbackItem): string {
  const where = [t.anchor?.page && `page ${t.anchor.page}`, t.anchor?.artboard && `artboard ${t.anchor.artboard}`, t.anchor?.image && `image ${t.anchor.image}`].filter(Boolean).join(', ');
  const el = t.anchor?.element;
  const target = el
    ? `\n    On ${el.tag}${el.text ? ` "${el.text}"` : ''}${el.url ? ` on the running app at ${el.url} (a live board: change the app's source, its hot reload updates the board)` : el.file ? ` in ${el.file}` : ''}\n    Selector: ${el.selector}${el.html ? `\n    HTML: ${el.html}` : ''}`
    : '';
  const sp = t.anchor?.at;
  const onImage = t.anchor?.image
    ? `\n    On picture ${t.anchor.image}, a screenshot or reference image on the board${t.anchor.region?.file ? ` (${t.anchor.region.file} in the exhibit)` : ''}. Open the snapshot (and the whole picture if you need more) to see it.`
    : '';
  const space = sp
    ? (onImage || `\n    On empty canvas space at (${sp.x}, ${sp.y})${t.anchor?.near ? `, near artboard ${t.anchor.near} ("this" means that artboard)` : ''}.`) +
      `\n    To make new artboards here, plan them first so the person sees placeholders at their final size:` +
      `\n      arteffect board plan ${t.exhibit.id} --thread ${t.id}${t.anchor?.page ? ` --page ${t.anchor.page}` : ''} --near ${t.anchor?.near ?? '<artboard>'} --count <n> [--size WxH] [--name "Variation {n}"]` +
      `\n    then land each one as soon as it is done: arteffect board ready ${t.exhibit.id} <frame> --file boards/<frame>.html` +
      `\n    (MCP: exhibit_board with action "plan", then "ready"). Reply with --status addressed when they are all in.`
    : '';
  const md = t.anchor?.model;
  const xyz = (v: number[]) => `(${v.join(', ')})`;
  const on3d = md
    ? `\n    On ${md.edge ? 'an edge' : md.face ? `face ${md.face}` : 'the surface'} of part "${md.part}"${md.file ? ` in ${md.file}` : ''}` +
      `\n    Point: ${xyz(md.point)}${md.normal ? `, normal ${xyz(md.normal)}` : ''}${md.edge ? `\n    Edge: ${xyz(md.edge[0])} to ${xyz(md.edge[1])}` : ''}` +
      `\n    If the model is built from a script (its manifest has a "source"), change the script and run: arteffect build ${t.exhibit.id}`
    : '';
  const rg = t.anchor?.region;
  const onRegion = rg ? `\n    ${regionText(rg)}` : '';
  const thread = t.messages.map((m) => `    ${m.author.kind === 'agent' ? agentDisplayName(m.author.name) : m.author.name}: ${m.body}`).join('\n');
  const type = commentType(t);
  const kind = t.anchor?.refresh ? ' · data refresh request' : type !== 'comment' ? ` · ${type}` : '';
  const sev = t.severity ? ` · ${t.severity} severity` : '';
  const about = t.target ? `\n    About: ${t.target}` : '';
  const p = t.proposal;
  const edit = p ? `\n    Proposed edit to ${p.path}${p.replaceAll ? ' (every match)' : ''}:\n      find: ${JSON.stringify(p.oldText)}\n      replace with: ${JSON.stringify(p.newText)}` : '';
  const d = t.decision;
  const decided = d ? `\n    ${d.outcome === 'approved' ? 'Approved' : 'Rejected'} by ${d.by.name}${d.version ? `, applied as ${short(d.version)}` : ''}` : '';
  const by = t.messages[0]?.author.kind === 'agent' ? ' · started by an agent' : '';
  const last = t.messages.length ? ` · last message ${t.messages[t.messages.length - 1].id}` : '';
  return `${t.exhibit.id} · thread ${t.id} · ${t.status}${kind}${sev}${by}${where ? ` · ${where}` : ''} · on ${short(t.version)}${last}${about}${target}${space}${sp ? '' : onImage}${on3d}${onRegion}${edit}${decided}\n${thread}`;
}

/** A short element name from a selector: "main > h1.title" -> "h1.title". */
export function tagOf(selector: string): string {
  const last = selector.trim().split(/\s*[>+~\s]\s*/).filter(Boolean).pop() ?? selector;
  return last.slice(0, 60);
}

/**
 * Tells the agent that people changed an exhibit by hand since its last save: who, which
 * files, and how to see the change. Empty when there were no hand edits.
 */
export function formatHandEdits(id: string, notice: HandEditNotice | undefined, diffHint?: string): string {
  if (!notice) return '';
  const lines = notice.edits.map((e) => `- ${short(e.version)} by ${e.by}: ${e.files.length ? e.files.join(', ') : 'no file changes'} ("${e.summary}")`);
  return (
    `Edited by hand: since your last save (${short(notice.since)}), ${notice.edits.length === 1 ? 'a person changed' : 'people changed'} exhibit ${id}:\n${lines.join('\n')}\n` +
    `${diffHint ?? `Call exhibit_diff with id "${id}" and from "${notice.since}"`} to see what they changed, and keep their changes when you edit.`
  );
}
