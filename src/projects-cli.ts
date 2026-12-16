// `arteffect projects`: the CLI side of Settings › Projects. Lists the library's projects,
// sets up a new one (a git repo with an exhibits/ folder, in the library even before its
// first exhibit), changes a project's name, look and dev server, and removes one.

import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { expandHome, tildify } from './config.js';
import { usage } from './errors.js';
import { findRepoRoot } from './git.js';
import { PROFILE_ENV, setProfileRule } from './profiles.js';
import { agentKey } from './agent-names.js';
import { PROJECT_HUES, PROJECT_ICONS, projectKey, projectSettings, readProjects, updateProject, type ProjectSettings } from './projects.js';
import { libraryRepos } from './repos.js';
import { REPO_README } from './store.js';
import { homeStorePath } from './workspace.js';

const run = promisify(execFile);

export interface ProjectsFlags {
  name?: string;
  icon?: string;
  hue?: string;
  url?: string;
  start?: string;
  hide?: boolean;
  show?: boolean;
  gitInit?: boolean;
  /** on, off or default: this repo's "keep comments on the branch". */
  commentsOnBranch?: string;
  /** With profile: the agent whose profile this repo uses. */
  agent?: string;
  /** An agent profile folder (e.g. ~/.claude-acme), or "" to drop it. */
  profile?: string;
  port?: string;
  json?: boolean;
}

export const PROJECTS_USAGE = `Usage:
  arteffect projects [--json]
  arteffect projects add [folder] [project settings] [--git-init]
  arteffect projects set <folder> [project settings]
Project settings: [--name n] [--icon i] [--hue h] [--url u] [--start cmd] [--hide|--show]
  [--comments-on-branch on|off|default] [--agent claude-code|codex --profile <dir>]
  arteffect projects remove <folder>
  arteffect projects icons`;

/** The changes the look flags ask for. "" (or "none"/"auto") puts a setting back to the default. */
export function lookPatch(f: ProjectsFlags): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const reset = (v: string) => v === '' || v === 'none' || v === 'auto';
  if (f.name !== undefined) patch.name = f.name.trim() ? f.name.trim() : null;
  if (f.icon !== undefined) {
    if (reset(f.icon)) patch.icon = null;
    else if (!PROJECT_ICONS.includes(f.icon)) throw usage(`--icon: "${f.icon}" isn't one of the project icons. See them with: arteffect projects icons`);
    else patch.icon = f.icon;
  }
  if (f.hue !== undefined) {
    if (reset(f.hue)) patch.hue = null;
    else if (!PROJECT_HUES.includes(Number(f.hue))) throw usage(`--hue is one of ${PROJECT_HUES.join(', ')} (degrees on the colour wheel)`);
    else patch.hue = Number(f.hue);
  }
  if (f.hide && f.show) throw usage('Give --hide or --show, not both');
  if (f.hide) patch.hidden = true;
  if (f.show) patch.hidden = null;
  if (f.commentsOnBranch !== undefined) {
    const v = f.commentsOnBranch;
    if (v !== 'on' && v !== 'off' && v !== 'default') throw usage('--comments-on-branch is on, off or default (follow the setting for every repo)');
    patch.commentsOnBranch = v === 'default' ? null : v === 'on';
  }
  if (f.url !== undefined) {
    if (!f.url.trim()) patch.dev = null;
    else if (!/^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d{2,5}\/?$/.test(f.url.trim())) throw usage(`--url: ${f.url} isn't a dev server on this machine (http://localhost:<port>)`);
    else patch.dev = { url: f.url.trim(), ...(f.start?.trim() ? { start: f.start.trim() } : {}) };
  } else if (f.start !== undefined) {
    patch.dev = { start: f.start.trim() || undefined };
  }
  return patch;
}

/** The agent profile flags, checked: [agent, profile dir or undefined to drop it]. */
export function profileFlags(f: ProjectsFlags): [string, string | undefined] | undefined {
  // --agent alone is the usual credit flag, not a profile.
  if (f.profile === undefined) return undefined;
  const k = agentKey(f.agent);
  const agents = Object.keys(PROFILE_ENV).join('|');
  if (!k || !PROFILE_ENV[k]) throw usage(`An agent profile takes both --agent ${agents} and --profile <dir> ("" drops it)`);
  return [k, f.profile.trim() || undefined];
}

/** A running viewer on this machine picks the change up now instead of at its next rescan. */
async function tellViewer(port: string | undefined): Promise<boolean> {
  const url = `http://127.0.0.1:${Number(port) || 4400}/api/repos/rescan`;
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: '{}', signal: AbortSignal.timeout(3000) });
    return r.ok;
  } catch {
    return false;
  }
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Sets up a project: the folder (made if it's missing, with git init), its exhibits/ folder,
 * and a place in the library with its name and look. Returns the repo's path.
 */
export async function addProject(folder: string, f: ProjectsFlags): Promise<{ path: string; made: string[] }> {
  const patch = lookPatch(f);
  const prof = profileFlags(f);
  if (patch.dev && !(patch.dev as { url?: string }).url) throw usage('--start goes with --url (the dev server it starts)');
  const dir = resolve(expandHome(folder));
  const made: string[] = [];
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
    made.push(`made ${tildify(dir)}`);
  } else if (!isDir(dir)) {
    throw usage(`${tildify(dir)} isn't a folder`);
  }
  let top = await findRepoRoot(dir);
  if (!top) {
    // Never git init a folder that was already there unless asked: it may be ~ or a parent of many repos.
    if (made.length === 0 && !f.gitInit) throw usage(`${tildify(dir)} isn't in a git repo. Run git init there first, or add --git-init`);
    await run('git', ['init', '--quiet', dir]);
    made.push('ran git init');
    top = dir;
  }
  const exhibits = join(top, 'exhibits');
  const readme = join(exhibits, 'README.md');
  if (!existsSync(readme)) {
    await mkdir(exhibits, { recursive: true });
    await writeFile(readme, REPO_README);
    made.push('made exhibits/ (commit it with your code)');
  }
  // The folder's own name needs no saving.
  if (patch.name === basename(top)) delete patch.name;
  updateProject(top, { ...patch, added: true, removed: null });
  if (prof) setProfileRule(top, prof[0], prof[1]);
  return { path: projectKey(top), made };
}

function describeProject(p: ProjectSettings): string {
  const bits: string[] = [];
  bits.push(`icon ${p.icon ?? 'first letter'}`);
  if (p.hue !== undefined) bits.push(`hue ${p.hue}`);
  if (p.hidden) bits.push('hidden from the switcher');
  if (p.dev) bits.push(`dev ${p.dev.url}`);
  if (p.commentsOnBranch !== undefined) bits.push(`comments on the branch ${p.commentsOnBranch ? 'on' : 'off'}`);
  return bits.join(', ');
}

export async function projectsCommand(args: string[], f: ProjectsFlags): Promise<void> {
  const [sub, folder] = args;
  if (sub === 'icons') {
    if (f.json) return console.log(JSON.stringify({ icons: PROJECT_ICONS, hues: PROJECT_HUES }));
    console.log(PROJECT_ICONS.join(' '));
    return console.log(`\nHues: ${PROJECT_HUES.join(' ')}`);
  }
  if (sub === 'add') {
    const r = await addProject(folder ?? process.cwd(), f);
    const told = await tellViewer(f.port);
    const s = projectSettings(r.path);
    if (f.json) return console.log(JSON.stringify({ path: r.path, name: s.name ?? basename(r.path), ...s, made: r.made, viewer: told }));
    console.log(`Added ${s.name ?? basename(r.path)} (${tildify(r.path)})`);
    for (const m of r.made) console.log(`  ${m}`);
    console.log(told ? '  It shows in the viewer now.' : '  The viewer shows it when it starts (or at its next rescan).');
    console.log(`\nNext:\n  Change its look in the viewer's Settings > Projects, or: arteffect projects set ${tildify(r.path)} --icon <icon> --hue <hue>`);
    if (!s.dev) console.log(`  Live boards of its dev server: arteffect projects set ${tildify(r.path)} --url http://localhost:<port> --start "<command>"`);
    console.log(`  Make its first exhibit from inside it: arteffect create --name <n> <file|dir>`);
    return;
  }
  if (sub === 'set') {
    if (!folder) throw usage(PROJECTS_USAGE);
    const top = await findRepoRoot(resolve(expandHome(folder)));
    if (!top) throw usage(`${folder} isn't in a git repo`);
    const patch = lookPatch(f);
    const prof = profileFlags(f);
    if (patch.dev && !(patch.dev as { url?: string }).url) {
      const cur = projectSettings(top).dev;
      if (!cur) throw usage('--start goes with --url (the dev server it starts)');
      patch.dev = { ...cur, start: (patch.dev as { start?: string }).start };
    }
    if (!Object.keys(patch).length && !prof) throw usage(PROJECTS_USAGE);
    try {
      if (Object.keys(patch).length) updateProject(top, patch);
      if (prof) setProfileRule(top, prof[0], prof[1]);
    } catch (e) {
      throw usage((e as Error).message);
    }
    await tellViewer(f.port);
    const s = projectSettings(top);
    if (f.json) return console.log(JSON.stringify({ path: projectKey(top), ...s }));
    return console.log(`${s.name ?? basename(top)}: ${describeProject(s)}`);
  }
  if (sub === 'remove') {
    if (!folder) throw usage(PROJECTS_USAGE);
    const top = (await findRepoRoot(resolve(expandHome(folder)))) ?? resolve(expandHome(folder));
    updateProject(top, { removed: true, added: null });
    await tellViewer(f.port);
    if (f.json) return console.log(JSON.stringify({ path: projectKey(top), removed: true }));
    return console.log(`Removed ${tildify(top)} from the library. Its exhibits stay in the repo; add it back with: arteffect projects add ${tildify(top)}`);
  }
  if (sub) throw usage(PROJECTS_USAGE);

  const repos = await libraryRepos(homeStorePath());
  const all = readProjects();
  const list = repos.map((r) => ({ path: r.path, name: all[r.path]?.name ?? r.name, ...(all[r.path] ?? {}) }));
  if (f.json) return console.log(JSON.stringify({ projects: list }, null, 2));
  if (!list.length) return console.log('No projects yet. Set one up with: arteffect projects add [folder]');
  const w = Math.max(...list.map((p) => p.name.length));
  for (const p of list) console.log(`${p.name.padEnd(w)}  ${tildify(p.path)}  (${describeProject(p)})`);
}
