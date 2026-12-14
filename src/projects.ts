// Per-project settings (Settings › Projects): a project's look (colour and icon), whether the
// switcher shows it, its dev server for live boards, and whether its comments go on the branch.
// Kept in the machine's config, keyed by the repo's canonical path, so every window agrees and
// teammates keep their own.

import { realpathSync } from 'node:fs';
import { expandHome, readConfig, updateConfig, type Config } from './config.js';

/** The hues a project's disc can take (OKLCH degrees). The viewer picks one from the name when none is set. */
export const PROJECT_HUES = [15, 45, 75, 105, 135, 165, 195, 225, 255, 285, 315, 345];

/** The icons a project can pick (Lucide names; the viewer has their drawings). */
export const PROJECT_ICONS = [
  'folder', 'box', 'rocket', 'zap', 'sparkles', 'star', 'heart', 'flame', 'leaf', 'sprout',
  'trees', 'mountain', 'sun', 'moon', 'cloud', 'droplet', 'snowflake', 'globe', 'compass', 'map-pin',
  'anchor', 'sailboat', 'plane', 'house', 'building-2', 'store', 'briefcase', 'book-open', 'notebook-pen', 'pen-tool',
  'palette', 'camera', 'clapperboard', 'music', 'headphones', 'gamepad-2', 'puzzle', 'flask-conical', 'atom', 'cpu',
  'terminal', 'code', 'database', 'server', 'shield', 'key', 'bell', 'message-circle', 'coffee', 'gem',
  'git-branch', 'bug', 'lock', 'calendar', 'clock', 'mail', 'phone', 'video', 'mic', 'image',
  'file-code', 'layout-grid', 'sliders', 'wrench', 'hammer', 'package', 'truck', 'credit-card', 'wallet', 'pie-chart',
  'bar-chart', 'trending-up', 'target', 'flag', 'award', 'cat', 'dog', 'bird', 'fish', 'rabbit',
  'turtle', 'paw-print', 'apple', 'cherry', 'carrot', 'pizza', 'cake-slice', 'wine', 'beer', 'utensils',
  'bike', 'car', 'bus', 'train-front', 'ship', 'tent', 'mountain-snow', 'waves', 'flower', 'tree-pine',
  'clover', 'feather', 'shell', 'rainbow', 'umbrella', 'sunrise', 'crown', 'trophy', 'medal', 'lightbulb',
  'wand-sparkles', 'brain', 'glasses', 'graduation-cap', 'library', 'brush', 'scissors', 'ruler', 'magnet', 'microscope',
  'telescope', 'dna', 'pill', 'stethoscope', 'heart-pulse', 'dumbbell', 'smile', 'ghost', 'skull', 'bot',
  'infinity', 'hexagon', 'shapes', 'blocks', 'gift', 'shopping-cart', 'coins', 'piggy-bank', 'chart-line', 'chart-pie',
  'hourglass', 'inbox', 'send', 'smartphone', 'laptop', 'monitor', 'wifi', 'radio', 'tv', 'guitar',
  'kanban', 'list-todo', 'file-text', 'fingerprint', 'eye', 'users', 'earth', 'map', 'languages', 'newspaper',
];

export interface ProjectSettings {
  /** The disc's hue, one of PROJECT_HUES. Unset: picked from the name. */
  hue?: number;
  /** One of PROJECT_ICONS. Unset: the name's first letter. */
  icon?: string;
  /** Left out of the project switcher. Its exhibits stay where they are. */
  hidden?: boolean;
  /** The dev server new live boards in this project show, instead of the one found in package.json. */
  dev?: { url: string; start?: string };
  /** Overrides the machine's "keep comments on the branch" for this repo. */
  commentsOnBranch?: boolean;
  /** The name the app shows, instead of the folder's. */
  name?: string;
  /** Added by hand (Add project): in the library even with no exhibits yet. */
  added?: boolean;
  /** Removed from the library. Its exhibits stay in the repo. */
  removed?: boolean;
}

const LOCAL_URL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d{2,5}\/?$/;

/** A repo path as the config keys it: absolute, symlinks resolved. */
export function projectKey(path: string): string {
  const p = expandHome(path);
  try {
    return realpathSync.native(p);
  } catch {
    return p;
  }
}

function clean(v: unknown): ProjectSettings | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  const out: ProjectSettings = {};
  if (typeof r.hue === 'number' && PROJECT_HUES.includes(r.hue)) out.hue = r.hue;
  if (typeof r.icon === 'string' && PROJECT_ICONS.includes(r.icon)) out.icon = r.icon;
  if (r.hidden === true) out.hidden = true;
  const d = r.dev as Record<string, unknown> | undefined;
  if (d && typeof d.url === 'string' && LOCAL_URL.test(d.url.trim())) {
    out.dev = { url: d.url.trim().replace(/\/$/, '') };
    if (typeof d.start === 'string' && d.start.trim()) out.dev.start = d.start.trim();
  }
  if (typeof r.commentsOnBranch === 'boolean') out.commentsOnBranch = r.commentsOnBranch;
  if (typeof r.name === 'string' && r.name.trim()) out.name = r.name.trim().slice(0, 60);
  if (r.added === true) out.added = true;
  if (r.removed === true) out.removed = true;
  return Object.keys(out).length ? out : undefined;
}

/** Every project's settings from the config file (or `cfg`), malformed values left out. */
export function readProjects(cfg: Config = readConfig()): Record<string, ProjectSettings> {
  const out: Record<string, ProjectSettings> = {};
  const all = cfg.projects;
  if (!all || typeof all !== 'object') return out;
  for (const [k, v] of Object.entries(all)) {
    const c = clean(v);
    if (c) out[k] = c;
  }
  return out;
}

/** One project's settings, found by its path (any spelling of it). */
export function projectSettings(path: string, cfg?: Config): ProjectSettings {
  const all = readProjects(cfg);
  return all[projectKey(path)] ?? all[expandHome(path)] ?? {};
}

/**
 * Changes one project's settings. A key set to null (or undefined) goes back to the default.
 * Throws on a value that isn't allowed, so the viewer can say why.
 */
export function updateProject(path: string, patch: Record<string, unknown>): ProjectSettings {
  const key = projectKey(path);
  const cur: Record<string, unknown> = { ...projectSettings(path) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) { delete cur[k]; continue; }
    if (k === 'hue' && !(typeof v === 'number' && PROJECT_HUES.includes(v))) throw new Error(`hue is one of ${PROJECT_HUES.join(', ')}`);
    if (k === 'icon' && !(typeof v === 'string' && PROJECT_ICONS.includes(v))) throw new Error('icon is one of the project icons');
    if ((k === 'hidden' || k === 'commentsOnBranch' || k === 'added' || k === 'removed') && typeof v !== 'boolean') throw new Error(`${k} is true or false`);
    if (k === 'name' && typeof v !== 'string') throw new Error('name is text');
    if (k === 'dev') {
      const d = v as Record<string, unknown>;
      const url = typeof d?.url === 'string' ? d.url.trim() : '';
      if (!LOCAL_URL.test(url)) throw new Error(`${url || 'The address'} isn't a dev server on this machine (http://localhost:<port>)`);
    }
    if (!['hue', 'icon', 'hidden', 'dev', 'commentsOnBranch', 'name', 'added', 'removed'].includes(k)) throw new Error(`Unknown project setting: ${k}`);
    cur[k] = v;
  }
  const next = clean(cur);
  const all: Record<string, unknown> = { ...(readConfig().projects ?? {}) };
  delete all[expandHome(path)];
  if (next) all[key] = next;
  else delete all[key];
  updateConfig({ projects: Object.keys(all).length ? all : undefined });
  return next ?? {};
}
