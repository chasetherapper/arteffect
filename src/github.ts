// The GitHub Dashboard (a project's pull requests and issues, in a workbench pane), through the
// person's own `gh` CLI: its sign-in, its hosts. Without `gh` the feature doesn't show.
//
// A dashboard is listed with the project's exhibits as a pseudo-exhibit of type 'github' (its id
// dashboardId(repo)), so the sidebar, the tabs, split views and the switcher show it like any
// exhibit; the viewer draws it itself instead of framing a page. The ones opened are kept in
// github-dashboards.json in the home store, until removed from the sidebar.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { gitIn } from './git.js';

/** A dashboard's pseudo-exhibit id: 'gh-dash-' and a hash of its repo's path. */
export const DASHBOARD_PREFIX = 'gh-dash-';
export const isDashboardId = (id: string) => /^gh-dash-[0-9a-f]{12}$/.test(id);
export function dashboardId(repo: string): string {
  return DASHBOARD_PREFIX + createHash('sha1').update(repo).digest('hex').slice(0, 12);
}

// ---- gh -----------------------------------------------------------------------------------

let ghFound: { path: string | null; at: number } | null = null;
/** The gh executable: on PATH, or where Homebrew and friends put it (apps opened from the Dock get a bare PATH). Looked up again after a minute, or now when fresh (Settings' Check again). */
export function ghPath(fresh = false): string | null {
  if (!fresh && ghFound && Date.now() - ghFound.at < 60_000) return ghFound.path;
  const dirs = [...(process.env.PATH ?? '').split(delimiter), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', join(homedir(), '.local', 'bin'), join(homedir(), 'bin')];
  const exe = process.platform === 'win32' ? 'gh.exe' : 'gh';
  const path = dirs.filter(Boolean).map((d) => join(d, exe)).find((p) => existsSync(p)) ?? null;
  ghFound = { path, at: Date.now() };
  return path;
}

export class GhError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

/** Runs gh with args (never through a shell), from the home folder: every call names its repo with -R or owner/name. */
function gh(args: string[], input?: string): Promise<string> {
  const exe = ghPath();
  if (!exe) return Promise.reject(new GhError('The GitHub CLI (gh) is not installed', 404));
  return new Promise((resolve, reject) => {
    const child = execFile(exe, args, { cwd: homedir(), timeout: 30_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1', GH_NO_UPDATE_NOTIFIER: '1' } }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      const said = String(stderr || '').trim().split('\n').filter(Boolean).pop() || err.message;
      reject(new GhError(/auth login|not logged/i.test(said) ? 'gh is not signed in to GitHub. Run gh auth login in a terminal' : said.replace(/^(GraphQL|HTTP \d+): /, '')));
    });
    // gh may exit before reading stdin (a fast failure): its exit says what went wrong, and an
    // unhandled EPIPE here would take the whole viewer down.
    child.stdin?.on('error', () => undefined);
    if (input !== undefined) child.stdin?.end(input);
  });
}

async function graphql<T>(query: string, vars: Record<string, string | number>): Promise<T> {
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [k, v] of Object.entries(vars)) args.push(typeof v === 'number' ? '-F' : '-f', `${k}=${v}`);
  const out = JSON.parse(await gh(args));
  if (out.errors?.length) throw new GhError(out.errors.map((e: { message: string }) => e.message).join('; '));
  return out.data as T;
}

// ---- which repo ---------------------------------------------------------------------------

/** owner/name from a GitHub remote URL (https, ssh or scp-like), or null for any other host. */
export function parseGithubRemote(url: string): string | null {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|git:\/\/|[^@/:]+@)github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(url.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

const remotes = new Map<string, { slug: string | null; remote: string | null; at: number }>();
/** The repo's GitHub repository (owner/name) and the remote that points at it: origin, else the first remote on github.com. */
export async function githubRemoteOf(repo: string): Promise<{ slug: string; remote: string } | null> {
  const hit = remotes.get(repo);
  if (hit && Date.now() - hit.at < 30_000) return hit.slug && hit.remote ? { slug: hit.slug, remote: hit.remote } : null;
  let got: { slug: string; remote: string } | null = null;
  try {
    const lines = (await gitIn(repo, ['remote', '-v'])).split('\n').map((l) => l.split(/\s+/)).filter((p) => p.length >= 2);
    const found = lines.map(([name, url]) => ({ remote: name, slug: parseGithubRemote(url) })).filter((r): r is { remote: string; slug: string } => !!r.slug);
    got = found.find((r) => r.remote === 'origin') ?? found[0] ?? null;
  } catch {
    got = null;
  }
  remotes.set(repo, { slug: got?.slug ?? null, remote: got?.remote ?? null, at: Date.now() });
  return got;
}
export const githubRepoOf = async (repo: string): Promise<string | null> => (await githubRemoteOf(repo))?.slug ?? null;

/** Whether the + menu offers a GitHub Dashboard for this repo: gh is installed and the repo is on GitHub. */
export async function dashboardFor(repo: string): Promise<{ available: boolean; slug: string | null; id: string }> {
  const slug = ghPath() ? await githubRepoOf(repo) : null;
  return { available: !!slug, slug, id: dashboardId(repo) };
}

// ---- the dashboards opened ----------------------------------------------------------------

export interface Dashboard {
  repo: string;
  openedAt: string;
}

const file = (home: string) => join(home, 'github-dashboards.json');

export function readDashboards(home: string): Dashboard[] {
  try {
    const v = JSON.parse(readFileSync(file(home), 'utf8'));
    return Array.isArray(v?.dashboards) ? v.dashboards.filter((d: Dashboard) => d && typeof d.repo === 'string' && typeof d.openedAt === 'string') : [];
  } catch {
    return [];
  }
}

function writeDashboards(home: string, list: Dashboard[]) {
  mkdirSync(home, { recursive: true });
  const tmp = `${file(home)}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ dashboards: list }, null, 2) + '\n');
  renameSync(tmp, file(home));
}

/** Keeps a dashboard for repo (once). */
export function addDashboard(home: string, repo: string): Dashboard {
  const list = readDashboards(home);
  const had = list.find((d) => d.repo === repo);
  if (had) return had;
  const d = { repo, openedAt: new Date().toISOString() };
  writeDashboards(home, [...list, d]);
  return d;
}

/** Takes the dashboard with this id out of the sidebar; false when there was none. */
export function removeDashboard(home: string, id: string): boolean {
  const list = readDashboards(home);
  const rest = list.filter((d) => dashboardId(d.repo) !== id);
  if (rest.length === list.length) return false;
  writeDashboards(home, rest);
  return true;
}

/** The dashboard's entry in the exhibit list. */
export function dashboardSummary(d: Dashboard) {
  return { id: dashboardId(d.repo), name: 'GitHub Dashboard', type: 'github', kind: 'page', tags: [], version: '', updatedAt: d.openedAt, store: 'repo', repo: d.repo, github: true };
}

// ---- reading -------------------------------------------------------------------------------

const split = (slug: string) => {
  const [owner, name] = slug.split('/');
  return { owner, name };
};

type Label = { name: string; color: string };
const labels = (x: { nodes: Label[] } | null | undefined) => (x?.nodes ?? []).map((l) => ({ name: l.name, color: /^[0-9a-f]{6}$/i.test(l.color) ? l.color : '888888' }));
const who = (a: { login: string; avatarUrl?: string } | null) => (a ? { login: a.login, avatar: a.avatarUrl ?? null } : { login: 'ghost', avatar: null });

const PR_STATES: Record<string, string> = { open: '[OPEN]', closed: '[CLOSED, MERGED]', merged: '[MERGED]' };
const ISSUE_STATES: Record<string, string> = { open: '[OPEN]', closed: '[CLOSED]' };

/** One page of the repo's pull requests or issues, most recently updated first. */
export async function listItems(slug: string, kind: 'pr' | 'issue', state: string) {
  const states = (kind === 'pr' ? PR_STATES : ISSUE_STATES)[state] ?? '[OPEN]';
  const common = 'number title state url createdAt updatedAt author{login} labels(first:10){nodes{name color}} comments{totalCount}';
  const query = kind === 'pr'
    ? `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){open:pullRequests(states:[OPEN]){totalCount} items:pullRequests(states:${states},first:100,orderBy:{field:UPDATED_AT,direction:DESC}){totalCount nodes{${common} isDraft reviewDecision headRefName commits(last:1){nodes{commit{statusCheckRollup{state}}}}}} issues(states:[OPEN]){totalCount}}}`
    : `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){open:issues(states:[OPEN]){totalCount} items:issues(states:${states},first:100,orderBy:{field:UPDATED_AT,direction:DESC}){totalCount nodes{${common} stateReason}} pullRequests(states:[OPEN]){totalCount}}}`;
  const d = await graphql<any>(query, split(slug));
  const r = d.repository;
  if (!r) throw new GhError(`${slug} was not found on GitHub`, 404);
  return {
    slug,
    counts: kind === 'pr' ? { prs: r.open.totalCount, issues: r.issues.totalCount } : { prs: r.pullRequests.totalCount, issues: r.open.totalCount },
    total: r.items.totalCount,
    items: r.items.nodes.map((n: any) => ({
      number: n.number,
      title: n.title,
      state: n.state,
      draft: !!n.isDraft,
      stateReason: n.stateReason ?? null,
      url: n.url,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
      author: n.author?.login ?? 'ghost',
      labels: labels(n.labels),
      comments: n.comments.totalCount,
      review: n.reviewDecision ?? null,
      branch: n.headRefName ?? null,
      checks: n.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null,
    })),
  };
}

const COMMENTS = 'comments(last:100){nodes{author{login avatarUrl} bodyHTML createdAt url}}';

/** A pull request or issue in full: its text as GitHub renders it, its checks and files, and the conversation. */
export async function viewItem(slug: string, kind: 'pr' | 'issue', number: number) {
  const query = kind === 'pr'
    ? `query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerPermission item:pullRequest(number:$n){
        number title state isDraft url createdAt updatedAt mergedAt closedAt author{login avatarUrl} bodyHTML
        headRefName baseRefName isCrossRepository additions deletions changedFiles commits{totalCount}
        labels(first:20){nodes{name color}} mergeable mergeStateStatus reviewDecision viewerCanUpdate
        mergedBy{login}
        files(first:100){nodes{path additions deletions changeType}}
        last:commits(last:1){nodes{commit{oid statusCheckRollup{state contexts(first:100){nodes{__typename ... on CheckRun{name status conclusion detailsUrl startedAt completedAt checkSuite{workflowRun{workflow{name}}}} ... on StatusContext{context state targetUrl createdAt description}}}}}}}
        ${COMMENTS}
        reviews(last:50){nodes{author{login avatarUrl} state bodyHTML submittedAt url}}
      }}}`
    : `query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){viewerPermission item:issue(number:$n){
        number title state stateReason url createdAt updatedAt closedAt author{login avatarUrl} bodyHTML
        labels(first:20){nodes{name color}} assignees(first:10){nodes{login}} viewerCanUpdate
        ${COMMENTS}
      }}}`;
  const d = await graphql<any>(query, { ...split(slug), n: number });
  const r = d.repository;
  const it = r?.item;
  if (!it) throw new GhError(`#${number} was not found in ${slug}`, 404);
  const timeline = [
    ...it.comments.nodes.map((c: any) => ({ kind: 'comment', author: who(c.author), html: c.bodyHTML, at: c.createdAt, url: c.url })),
    ...(it.reviews?.nodes ?? [])
      .filter((v: any) => v.state !== 'PENDING' && (v.bodyHTML || v.state !== 'COMMENTED'))
      .map((v: any) => ({ kind: 'review', state: v.state, author: who(v.author), html: v.bodyHTML, at: v.submittedAt, url: v.url })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const base = {
    kind,
    slug,
    number: it.number,
    title: it.title,
    state: it.state,
    stateReason: it.stateReason ?? null,
    url: it.url,
    createdAt: it.createdAt,
    updatedAt: it.updatedAt,
    closedAt: it.closedAt ?? null,
    author: who(it.author),
    html: it.bodyHTML,
    labels: labels(it.labels),
    canUpdate: !!it.viewerCanUpdate,
    canWrite: ['ADMIN', 'MAINTAIN', 'WRITE'].includes(r.viewerPermission),
    canLabel: ['ADMIN', 'MAINTAIN', 'WRITE', 'TRIAGE'].includes(r.viewerPermission),
    timeline,
  };
  if (kind === 'issue') return { ...base, assignees: (it.assignees?.nodes ?? []).map((a: any) => a.login) };
  const commit = it.last.nodes[0]?.commit;
  const roll = commit?.statusCheckRollup;
  const checks = (roll?.contexts?.nodes ?? []).map((c: any) =>
    c.__typename === 'CheckRun'
      ? { name: c.name, workflow: c.checkSuite?.workflowRun?.workflow?.name ?? null, result: checkResult(c.status, c.conclusion), queued: c.status === 'QUEUED' || c.status === 'WAITING' || c.status === 'PENDING' || c.status === 'REQUESTED', url: c.detailsUrl ?? null, startedAt: c.startedAt ?? null, completedAt: c.completedAt ?? null }
      : { name: c.context, workflow: null, result: checkResult(c.state === 'PENDING' || c.state === 'EXPECTED' ? 'PENDING' : 'COMPLETED', c.state), queued: c.state === 'EXPECTED', url: c.targetUrl ?? null, startedAt: c.createdAt ?? null, completedAt: null, note: c.description ?? null },
  );
  return {
    ...base,
    draft: !!it.isDraft,
    mergedAt: it.mergedAt ?? null,
    mergedBy: it.mergedBy?.login ?? null,
    head: it.headRefName,
    base: it.baseRefName,
    fork: !!it.isCrossRepository,
    additions: it.additions,
    deletions: it.deletions,
    changedFiles: it.changedFiles,
    commits: it.commits.totalCount,
    files: it.files?.nodes ?? [],
    mergeable: it.mergeable,
    mergeState: it.mergeStateStatus,
    review: it.reviewDecision ?? null,
    methods: [r.mergeCommitAllowed && 'merge', r.squashMergeAllowed && 'squash', r.rebaseMergeAllowed && 'rebase'].filter(Boolean),
    checkState: roll?.state ?? null,
    checks,
  };
}

/** The repo's labels, by name: what can be put on an issue or pull request, and whether the person may. */
export async function listLabels(slug: string): Promise<{ labels: { name: string; color: string; description: string }[]; canLabel: boolean }> {
  const d = await graphql<any>('query($owner:String!,$name:String!){repository(owner:$owner,name:$name){viewerPermission labels(first:100,orderBy:{field:NAME,direction:ASC}){nodes{name color description}}}}', split(slug));
  const r = d.repository;
  if (!r) throw new GhError(`${slug} was not found`, 404);
  const nodes = r.labels?.nodes ?? [];
  return {
    labels: labels({ nodes }).map((l, i) => ({ ...l, description: nodes[i].description ?? '' })),
    canLabel: ['ADMIN', 'MAINTAIN', 'WRITE', 'TRIAGE'].includes(r.viewerPermission),
  };
}

/** Label names from a request body: strings, trimmed, at most 100 of them. */
export function readLabels(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter((x) => x && x.length <= 100))].slice(0, 100);
}

/** A check run or status as one word: passed, failed, skipped, pending or neutral. */
export function checkResult(status: string, conclusion: string | null): 'passed' | 'failed' | 'skipped' | 'pending' | 'neutral' {
  if (status !== 'COMPLETED') return 'pending';
  switch (conclusion) {
    case 'SUCCESS':
      return 'passed';
    case 'SKIPPED':
      return 'skipped';
    case 'NEUTRAL':
      return 'neutral';
    case 'FAILURE':
    case 'ERROR':
    case 'TIMED_OUT':
    case 'CANCELLED':
    case 'ACTION_REQUIRED':
    case 'STARTUP_FAILURE':
      return 'failed';
    default:
      return 'pending';
  }
}

// ---- changing -----------------------------------------------------------------------------

export type GithubAction =
  | { action: 'comment'; body: string }
  | { action: 'close'; reason?: 'completed' | 'not planned' }
  | { action: 'reopen' }
  | { action: 'merge'; method: 'merge' | 'squash' | 'rebase'; deleteBranch?: boolean }
  | { action: 'ready' }
  | { action: 'labels'; add: string[]; remove: string[] };

/** Reads an action from a request body, or says what's wrong with it. */
export function readAction(kind: 'pr' | 'issue', b: any): GithubAction | string {
  switch (b?.action) {
    case 'comment':
      return typeof b.body === 'string' && b.body.trim() ? { action: 'comment', body: b.body.slice(0, 65_000) } : 'The comment is empty';
    case 'close':
      return { action: 'close', ...(kind === 'issue' && (b.reason === 'completed' || b.reason === 'not planned') ? { reason: b.reason } : {}) };
    case 'reopen':
      return { action: 'reopen' };
    case 'merge':
      if (kind !== 'pr') return 'Only a pull request can be merged';
      return ['merge', 'squash', 'rebase'].includes(b.method) ? { action: 'merge', method: b.method, deleteBranch: b.deleteBranch === true } : 'Choose how to merge it';
    case 'ready':
      return kind === 'pr' ? { action: 'ready' } : 'Only a pull request can be marked ready';
    case 'labels': {
      const add = readLabels(b.add);
      const remove = readLabels(b.remove).filter((l) => !add.includes(l));
      return add.length || remove.length ? { action: 'labels', add, remove } : 'No labels to add or remove';
    }
    default:
      return 'Unknown action';
  }
}

/** What a merge did: the pull request's branch, whether it went on GitHub, and the repo's default branch. */
export interface Merged {
  head: string | null;
  deleted: boolean;
  defaultBranch: string | null;
}

/** Does it on GitHub, as the person signed in to gh. A merge says what it did. */
export async function act(slug: string, kind: 'pr' | 'issue', number: number, a: GithubAction): Promise<Merged | void> {
  const sub = kind === 'pr' ? 'pr' : 'issue';
  const n = String(number);
  switch (a.action) {
    case 'comment':
      await gh([sub, 'comment', n, '-R', slug, '--body-file', '-'], a.body);
      return;
    case 'close':
      await gh([sub, 'close', n, '-R', slug, ...(a.reason ? ['--reason', a.reason] : [])]);
      return;
    case 'reopen':
      await gh([sub, 'reopen', n, '-R', slug]);
      return;
    case 'ready':
      await gh(['pr', 'ready', n, '-R', slug]);
      return;
    case 'labels':
      // Through the issues API (pull requests are issues there too): gh's --add-label splits names at commas.
      if (a.add.length) await gh(['api', '-X', 'POST', `repos/${slug}/issues/${n}/labels`, '--input', '-'], JSON.stringify({ labels: a.add }));
      for (const l of a.remove) await gh(['api', '-X', 'DELETE', `repos/${slug}/issues/${n}/labels/${encodeURIComponent(l)}`]);
      return;
    case 'merge': {
      // Never gh's --delete-branch: from inside a checkout it also switches and deletes local branches.
      // The branch goes on GitHub only, through the API, and only one in this repository.
      const q = await graphql<any>('query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){defaultBranchRef{name} pullRequest(number:$n){headRefName isCrossRepository}}}', { ...split(slug), n: number }).catch(() => null);
      await gh(['pr', 'merge', n, '-R', slug, `--${a.method}`]);
      const pr = q?.repository?.pullRequest;
      const out: Merged = { head: pr && !pr.isCrossRepository ? pr.headRefName ?? null : null, deleted: false, defaultBranch: q?.repository?.defaultBranchRef?.name ?? null };
      if (a.deleteBranch && out.head) {
        out.deleted = await gh(['api', '-X', 'DELETE', `repos/${slug}/git/refs/heads/${out.head.split('/').map(encodeURIComponent).join('/')}`]).then(() => true, () => false);
      }
      return out;
    }
  }
}

/**
 * After a merge: whether to offer switching to the default branch and pulling it. Only when the
 * merged branch went on GitHub and is the one checked out here, and there is another branch to go to.
 */
export function syncOffer(m: Merged | void, local: string | null): { from: string; to: string } | null {
  if (!m || !m.deleted || !m.head || !m.defaultBranch || !local) return null;
  if (local !== m.head || local === m.defaultBranch) return null;
  return { from: m.head, to: m.defaultBranch };
}

/** The branch checked out in repo, or null (detached, or not a repo). */
export async function currentBranch(repo: string): Promise<string | null> {
  return (await git(repo, ['symbolic-ref', '--short', '-q', 'HEAD'])).trim() || null;
}

/**
 * Switches repo to branch and pulls it from remote, fast-forward only, as the person. Nothing local
 * is thrown away: with uncommitted changes to tracked files it doesn't start, and git itself refuses
 * to switch over untracked files it would overwrite, or to pull what isn't a fast-forward.
 */
export async function switchAndPull(repo: string, remote: string, branch: string): Promise<{ branch: string }> {
  if (!(await validBranch(repo, branch))) throw new GhError(`“${branch}” isn't a branch name git accepts`, 400);
  const dirty = (await changesOf(repo)).filter((c) => c.status !== '??');
  if (dirty.length) throw new GhError(`You have uncommitted changes (${dirty.length} file${dirty.length === 1 ? '' : 's'}). Commit or stash them, then switch to ${branch}.`, 409);
  const fail = (what: string) => (e: unknown) => {
    throw new GhError(`${what}: ${(e as Error).message}`, 409);
  };
  await userGit(repo, ['fetch', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`]).catch(fail(`Could not fetch ${branch}`));
  if ((await git(repo, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`])).trim()) {
    await userGit(repo, ['switch', branch]).catch(fail(`Could not switch to ${branch}`));
    await userGit(repo, ['merge', '--ff-only', `refs/remotes/${remote}/${branch}`]).catch(fail(`Switched to ${branch}, but could not pull it (not a fast-forward?)`));
  } else {
    await userGit(repo, ['switch', '-c', branch, '--track', `${remote}/${branch}`]).catch(fail(`Could not switch to ${branch}`));
  }
  return { branch };
}

/** switchAndPull with the repo's GitHub remote. */
export async function syncDefaultBranch(repo: string, branch: string): Promise<{ branch: string }> {
  const gr = await githubRemoteOf(repo);
  if (!gr) throw new GhError('This project has no GitHub remote', 404);
  return switchAndPull(repo, gr.remote, branch);
}

/** Opens a new issue, with the repo's labels picked; its number and address. */
export async function createIssue(slug: string, title: string, body: string, labelNames: string[] = []): Promise<{ number: number; url: string }> {
  if (labelNames.length) {
    // One call, so the issue is never made without its labels.
    const r = JSON.parse(await gh(['api', '-X', 'POST', `repos/${slug}/issues`, '--input', '-'], JSON.stringify({ title, body, labels: labelNames })));
    if (!Number.isInteger(r?.number)) throw new GhError('GitHub did not say which issue it made');
    return { number: r.number, url: String(r.html_url ?? '') };
  }
  const url = (await gh(['issue', 'create', '-R', slug, '--title', title, '--body-file', '-'], body)).trim().split('\n').pop() ?? '';
  const m = /\/issues\/(\d+)$/.exec(url);
  if (!m) throw new GhError('GitHub did not say which issue it made');
  return { number: Number(m[1]), url };
}

// ---- a new pull request from the local branch -----------------------------------------------

const git = (repo: string, args: string[]) => gitIn(repo, args).catch(() => '');

/**
 * git as the person runs it, for what they ask of their own repo (a branch, a commit, a push):
 * their name, signing and hooks, not the identity gitIn gives arteffect's own commits.
 */
function userGit(repo: string, args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile('git', args, { cwd: repo, timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1' } }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      reject(new GhError(String(stderr || '').trim().split('\n').filter(Boolean).slice(-2).join(' ') || err.message, 400));
    });
    // git may exit before reading stdin (a fast failure): that EPIPE is not an error of ours, its exit says what went wrong.
    child.stdin?.on('error', () => undefined);
    if (input !== undefined) child.stdin?.end(input);
    else child.stdin?.end();
  });
}

/** An uncommitted change, as git status says it: its two-letter status, its path, and a rename's old path. */
export interface Change {
  status: string;
  path: string;
  from?: string;
}

/** git status --porcelain -z, read: every uncommitted change, untracked files one by one. */
export function parseStatus(z: string): Change[] {
  const parts = z.split('\0');
  const out: Change[] = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (e.length < 4) continue;
    const status = e.slice(0, 2);
    const c: Change = { status: status.trim() || 'M', path: e.slice(3) };
    // A rename or copy is followed by its old path.
    if (status[0] === 'R' || status[0] === 'C') c.from = parts[++i];
    out.push(c);
  }
  return out;
}

export async function changesOf(repo: string): Promise<Change[]> {
  return parseStatus(await git(repo, ['status', '--porcelain', '-z', '-uall']));
}

/** The paths a commit of these changes names (a rename's old path too, so it goes as well). */
const pathsOf = (cs: Change[]) => [...new Set(cs.flatMap((c) => (c.from ? [c.path, c.from] : [c.path])))];

/** The changes to commit: all of them but the ones left out (by path). */
async function picked(repo: string, skip: string[] = []): Promise<{ all: Change[]; take: Change[] }> {
  const all = await changesOf(repo);
  const out = new Set(skip);
  return { all, take: all.filter((c) => !out.has(c.path)) };
}

/** Whether name is a branch name git accepts. */
export async function validBranch(repo: string, name: string): Promise<boolean> {
  if (!name || name.startsWith('-')) return false;
  return userGit(repo, ['check-ref-format', '--branch', name]).then(() => true, () => false);
}

/**
 * From the New pull request view: a new branch from here (taking the uncommitted changes along),
 * and/or a commit of every change (git add -A), as the person.
 */
/** Pushes the checked-out branch to the GitHub remote, setting it as the upstream. */
async function pushBranch(repo: string): Promise<string> {
  const gr = await githubRemoteOf(repo);
  if (!gr) throw new GhError('This project has no GitHub remote', 404);
  const branch = (await git(repo, ['symbolic-ref', '--short', '-q', 'HEAD'])).trim();
  if (!branch) throw new GhError('Check out a branch first', 400);
  try {
    await userGit(repo, ['push', '-u', gr.remote, `refs/heads/${branch}:refs/heads/${branch}`]);
  } catch (e) {
    throw new GhError(`Could not push ${branch}: ${(e as Error).message}`);
  }
  return branch;
}

/** The checked-out branch and what it has that GitHub doesn't: uncommitted changes, unpushed commits. */
export async function localState(repo: string) {
  const gr = await githubRemoteOf(repo);
  const branch = (await git(repo, ['symbolic-ref', '--short', '-q', 'HEAD'])).trim() || null;
  const all = await changesOf(repo);
  const uncommitted = all.length;
  const pushed = !!(gr && branch && (await git(repo, ['rev-parse', '--verify', '-q', `refs/remotes/${gr.remote}/${branch}`])).trim());
  const unpushed = pushed ? Number((await git(repo, ['rev-list', '--count', `${gr!.remote}/${branch}..HEAD`])).trim() || '0') : 0;
  return { branch, uncommitted, changes: all.slice(0, 500), pushed, unpushed, writer: writerAvailable() };
}

export async function branchAndCommit(repo: string, o: { branch?: string; message?: string; skip?: string[]; push?: boolean }) {
  if (o.branch) {
    if (!(await validBranch(repo, o.branch))) throw new GhError(`“${o.branch}” isn't a branch name git accepts`, 400);
    if ((await git(repo, ['rev-parse', '--verify', '-q', `refs/heads/${o.branch}`])).trim()) throw new GhError(`There is already a branch called ${o.branch}`, 400);
    await userGit(repo, ['switch', '-c', o.branch]);
  }
  if (o.message) {
    const { all, take } = await picked(repo, o.skip);
    if (!take.length) throw new GhError('Pick at least one change to commit', 400);
    if (take.length === all.length) {
      await userGit(repo, ['add', '-A']);
      await userGit(repo, ['commit', '-m', o.message]);
    } else {
      // Only the picked paths: staged, then committed by path, so nothing else staged comes along.
      const list = pathsOf(take).join('\0');
      await userGit(repo, ['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], list);
      await userGit(repo, ['commit', '-m', o.message, '--pathspec-from-file=-', '--pathspec-file-nul'], list);
    }
  }
  // Adding to a pull request that's open: its branch goes up with the new commits.
  if (o.push) await pushBranch(repo);
}
const MAX_DIFF = 600_000;

/**
 * What a new pull request from the checked-out branch would hold: its commits and files against
 * the base (the remote's copy when there is one), the diff itself, whether the branch still has
 * to be pushed, uncommitted changes left out, and the open pull request it already has, if any.
 */
export async function newPrState(repo: string, wantBase: string | null) {
  const gr = await githubRemoteOf(repo);
  if (!gr) throw new GhError('This project has no GitHub remote', 404);
  const { slug, remote } = gr;
  const branch = (await git(repo, ['symbolic-ref', '--short', '-q', 'HEAD'])).trim() || null;
  const q = await graphql<any>(
    'query($owner:String!,$name:String!,$head:String!){repository(owner:$owner,name:$name){defaultBranchRef{name} pullRequests(headRefName:$head,states:[OPEN],first:1){nodes{number url title}}}}',
    { ...split(slug), head: branch ?? '' },
  );
  const def = q.repository?.defaultBranchRef?.name ?? 'main';
  const existing = q.repository?.pullRequests?.nodes?.[0] ?? null;
  // The branches it could go into: the remote's, the default first.
  const remoteBranches = (await git(repo, ['for-each-ref', '--format=%(refname:strip=3)', '--sort=-committerdate', '--count=200', `refs/remotes/${remote}`])).split('\n').map((x) => x.trim()).filter((x) => x && x !== 'HEAD');
  const bases = [def, ...remoteBranches.filter((b) => b !== def && b !== branch)];
  const base = wantBase && /^[A-Za-z0-9._\/-]+$/.test(wantBase) && !wantBase.startsWith('-') ? wantBase : def;
  const all = await changesOf(repo);
  const uncommitted = all.length;
  const changes = all.slice(0, 500);
  // On the base branch: commits here that the remote's base doesn't have yet (they'd go in a new branch).
  const onBase = !!branch && branch === base;
  const unpushed = onBase && (await git(repo, ['rev-parse', '--verify', '-q', `refs/remotes/${remote}/${base}`])).trim() ? Number((await git(repo, ['rev-list', '--count', `${remote}/${base}..HEAD`])).trim() || '0') : 0;
  const out = { slug, remote, branch, base, bases, defaultBranch: def, existing, uncommitted, changes, unpushed, pushed: false, needsPush: true, unpushedHere: 0, ahead: 0, commits: [] as { sha: string; subject: string; body: string; at: string }[], files: [] as { path: string; additions: number; deletions: number; status: string }[], diff: '', diffCut: false };
  if (!branch || branch === base) return out;
  // Compare with the remote's base when it's there (what GitHub will compare with), else the local one.
  const baseRef = (await git(repo, ['rev-parse', '--verify', '-q', `refs/remotes/${remote}/${base}`])).trim() ? `${remote}/${base}` : (await git(repo, ['rev-parse', '--verify', '-q', `refs/heads/${base}`])).trim() ? base : null;
  if (!baseRef) return out;
  const log = await git(repo, ['log', '--format=%H%x1f%s%x1f%b%x1f%cI%x1e', '--max-count=250', `${baseRef}..HEAD`]);
  out.commits = log.split('\x1e').map((r) => r.trim()).filter(Boolean).map((r) => {
    const [sha, subject, body, at] = r.split('\x1f');
    return { sha, subject, body: (body ?? '').trim(), at };
  });
  out.ahead = out.commits.length;
  const range = `${baseRef}...HEAD`;
  const numstat = (await git(repo, ['diff', '--numstat', '-M', range])).split('\n').filter(Boolean);
  const kinds = new Map((await git(repo, ['diff', '--name-status', '-M', range])).split('\n').filter(Boolean).map((l) => {
    const p = l.split('\t');
    return [p[p.length - 1], p[0][0]];
  }));
  out.files = numstat.map((l) => {
    const [a, d, ...rest] = l.split('\t');
    // A rename reads "old => new" or "dir/{old => new}"; the new path is the one shown.
    const raw = rest.join('\t');
    const path = raw.includes(' => ') ? raw.replace(/\{([^}]*) => ([^}]*)\}/, '$2').replace(/^.* => /, '').replace(/\/\//g, '/') : raw;
    return { path, additions: a === '-' ? 0 : Number(a), deletions: d === '-' ? 0 : Number(d), status: kinds.get(path) ?? 'M' };
  });
  const diff = await git(repo, ['diff', '-M', '--no-color', '--no-ext-diff', range]);
  out.diffCut = diff.length > MAX_DIFF;
  out.diff = out.diffCut ? diff.slice(0, MAX_DIFF) : diff;
  // Pushed: the remote has the branch, and has every commit here.
  const up = (await git(repo, ['rev-parse', '--verify', '-q', `refs/remotes/${remote}/${branch}`])).trim();
  out.pushed = !!up;
  out.unpushedHere = up ? Number((await git(repo, ['rev-list', '--count', `${remote}/${branch}..HEAD`])).trim() || '0') : out.ahead;
  out.needsPush = !up || out.unpushedHere > 0;
  return out;
}

/** Pushes the checked-out branch (when asked) and opens its pull request; its number and address. */
export async function createPr(repo: string, o: { base: string; title: string; body: string; draft: boolean; push: boolean }): Promise<{ number: number; url: string }> {
  const gr = await githubRemoteOf(repo);
  if (!gr) throw new GhError('This project has no GitHub remote', 404);
  const branch = (await git(repo, ['symbolic-ref', '--short', '-q', 'HEAD'])).trim();
  if (!branch) throw new GhError('Check out a branch first', 400);
  if (branch === o.base) throw new GhError(`You're on ${o.base}: make a branch for the change first`, 400);
  if (!/^[A-Za-z0-9._\/-]+$/.test(o.base) || o.base.startsWith('-')) throw new GhError('That base branch name is not valid', 400);
  if (o.push) await pushBranch(repo);
  const url = (await gh(['pr', 'create', '-R', gr.slug, '--head', branch, '--base', o.base, '--title', o.title, '--body-file', '-', ...(o.draft ? ['--draft'] : [])], o.body)).trim().split('\n').pop() ?? '';
  const m = /\/pull\/(\d+)$/.exec(url);
  if (!m) throw new GhError('GitHub did not say which pull request it made');
  return { number: Number(m[1]), url };
}

// ---- ❇️: an agent writes the commit message, branch name or pull request text ---------------

/** An executable on PATH or where installers put them (apps opened from the Dock get a bare PATH). */
function findExe(name: string): string | null {
  const h = homedir();
  const dirs = [...(process.env.PATH ?? '').split(delimiter), '/opt/homebrew/bin', '/usr/local/bin', join(h, '.local', 'bin'), join(h, '.claude', 'local'), join(h, '.npm-global', 'bin'), join(h, '.bun', 'bin'), join(h, '.opencode', 'bin'), join(h, 'bin')];
  return dirs.filter(Boolean).map((d) => join(d, name)).find((p) => existsSync(p)) ?? null;
}

/**
 * The agents that can write it, headless, in order of preference: the prompt goes on stdin
 * (Codex reads it from "-"), the answer comes back on stdout. Claude uses its fast model.
 */
const WRITERS: { name: string; exe: string; args: (prompt: string) => string[]; stdin: boolean }[] = [
  // Without the person's hooks and MCP servers: it only writes text, and one of those can hold a
  // headless run open (status hooks, a server that waits).
  { name: 'Claude Code', exe: 'claude', args: () => ['-p', '--model', 'haiku', '--setting-sources', 'project', '--strict-mcp-config', '--output-format', 'text'], stdin: true },
  { name: 'Codex', exe: 'codex', args: () => ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '-'], stdin: true },
  { name: 'OpenCode', exe: 'opencode', args: (p) => ['run', p], stdin: false },
];

export function writerAvailable(): string | null {
  return WRITERS.find((w) => findExe(w.exe))?.name ?? null;
}

function runWriter(repo: string, prompt: string): Promise<{ text: string; agent: string }> {
  const w = WRITERS.find((x) => findExe(x.exe));
  if (!w) return Promise.reject(new GhError('No agent is installed to write it (Claude Code, Codex or OpenCode)', 404));
  return new Promise((resolve, reject) => {
    const child = execFile(findExe(w.exe)!, w.args(prompt), { cwd: repo, timeout: 180_000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1' } }, (err, stdout, stderr) => {
      if (err) return reject(new GhError(`${w.name} couldn't write it: ${String(stderr || err.message).trim().split('\n').filter(Boolean).pop() ?? 'it stopped'}`));
      resolve({ text: stdout, agent: w.name });
    });
    child.stdin?.on('error', () => undefined);
    if (w.stdin) child.stdin?.end(prompt);
    else child.stdin?.end();
  });
}

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + `\n[… ${s.length - n} more characters left out]` : s);

/** The JSON object in an agent's answer (it may wrap it in prose or a code fence). */
export function answerJson(text: string): Record<string, unknown> | null {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try {
    const v = JSON.parse(text.slice(s, e + 1));
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

/**
 * Has an agent write, from what changed: for 'commit', the uncommitted changes' commit message
 * (and a branch name); for 'pr', the branch's pull request title and description.
 */
export async function suggestText(repo: string, what: 'commit' | 'pr', base: string | null, skip: string[] = [], prompts: { commitPrompt: string; prPrompt: string }): Promise<{ agent: string; branch?: string; message?: string; title?: string; body?: string }> {
  let context: string;
  let ask: string;
  if (what === 'commit') {
    const { take } = await picked(repo, skip);
    if (!take.length) throw new GhError('Pick at least one change to describe', 400);
    // Only the picked changes: tracked ones as a diff, new files by their first lines.
    const untracked = take.filter((c) => c.status === '??').map((c) => c.path);
    const tracked = pathsOf(take.filter((c) => c.status !== '??'));
    const diff = tracked.length ? await userGit(repo, ['diff', 'HEAD', '--no-color', '--no-ext-diff', '-M', '--', ...tracked.slice(0, 2000)]).catch(() => '') : '';
    const stat = tracked.length ? await userGit(repo, ['diff', 'HEAD', '--stat', '--', ...tracked.slice(0, 2000)]).catch(() => '') : '';
    const heads = await Promise.all(untracked.slice(0, 20).map(async (f) => {
      const text = await readFile(join(repo, f), 'utf8').catch(() => null);
      return text === null || text.includes('\0') ? `+++ ${f} (binary or unreadable)` : `+++ ${f}\n${cut(text, 3000)}`;
    }));
    context = `Changed files:\n${stat}\n${untracked.length ? `New files:\n${untracked.slice(0, 100).join('\n')}\n` : ''}\nDiff:\n${cut(diff, 70_000)}${heads.length ? `\n\nNew files' contents:\n${heads.join('\n\n')}` : ''}`;
    // The person's instructions (Settings › GitHub), then the answer's format, which the app reads.
    ask = `${prompts.commitPrompt}\n\nAnswer with only JSON: {"message": "the commit message", "branch": "a-short-kebab-case-branch-name"}`;
  } else {
    const np = await newPrState(repo, base);
    if (!np.ahead) throw new GhError('The branch has no commits to describe yet', 400);
    context = `Branch ${np.branch} into ${np.base}.\nCommits:\n${np.commits.map((c) => `- ${c.subject}${c.body ? `\n  ${c.body.replace(/\n/g, '\n  ')}` : ''}`).join('\n')}\n\nDiff:\n${cut(np.diff, 80_000)}`;
    ask = `${prompts.prPrompt}\n\nAnswer with only JSON: {"title": "the pull request's title", "body": "its description, in Markdown"}`;
  }
  const prompt = `You are writing text for a developer, from the changes in a git repository below. Don't run commands or use tools: everything you need is here.\n\n${ask}\n\n${context}`;
  const { text, agent } = await runWriter(repo, prompt);
  const j = answerJson(text);
  const str = (k: string) => (j && typeof j[k] === 'string' ? (j[k] as string).trim() : undefined);
  if (what === 'commit') {
    const message = str('message') ?? text.trim();
    if (!message) throw new GhError(`${agent} didn't write anything`);
    const branch = str('branch')?.toLowerCase().replace(/[^a-z0-9._\/-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    return { agent, message, ...(branch ? { branch } : {}) };
  }
  const title = str('title');
  if (!title) throw new GhError(`${agent} didn't write a title`);
  return { agent, title, body: str('body') ?? '' };
}
