import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addDashboard, answerJson, checkResult, dashboardId, dashboardSummary, githubRepoOf, isDashboardId, parseGithubRemote, readAction, readDashboards, readLabels, removeDashboard, switchAndPull, syncOffer } from '../src/github.js';

describe('GitHub Dashboard', () => {
  it('reads owner/name from GitHub remotes only', () => {
    expect(parseGithubRemote('git@github.com:acme/widgets.git')).toBe('acme/widgets');
    expect(parseGithubRemote('https://github.com/acme/widgets')).toBe('acme/widgets');
    expect(parseGithubRemote('https://github.com/acme/widgets.git/')).toBe('acme/widgets');
    expect(parseGithubRemote('https://someone@github.com/acme/my.repo.git')).toBe('acme/my.repo');
    expect(parseGithubRemote('ssh://git@github.com/acme/widgets.git')).toBe('acme/widgets');
    expect(parseGithubRemote('git@gitlab.com:acme/widgets.git')).toBeNull();
    expect(parseGithubRemote('https://github.com.evil.example/acme/widgets')).toBeNull();
    expect(parseGithubRemote('https://github.com/acme')).toBeNull();
  });

  it('finds the repo on GitHub from origin first', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gh-remote-'));
    try {
      execFileSync('git', ['init', '-q', dir]);
      expect(await githubRepoOf(dir)).toBeNull();
      const other = mkdtempSync(join(tmpdir(), 'gh-remote-'));
      execFileSync('git', ['init', '-q', other]);
      execFileSync('git', ['-C', other, 'remote', 'add', 'upstream', 'https://github.com/acme/upstream.git']);
      execFileSync('git', ['-C', other, 'remote', 'add', 'origin', 'git@github.com:me/fork.git']);
      expect(await githubRepoOf(other)).toBe('me/fork');
      rmSync(other, { recursive: true, force: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the dashboards opened, one per repo, as exhibits of their project', () => {
    const home = mkdtempSync(join(tmpdir(), 'gh-home-'));
    try {
      expect(readDashboards(home)).toEqual([]);
      const d = addDashboard(home, '/code/widgets');
      expect(addDashboard(home, '/code/widgets')).toEqual(d);
      addDashboard(home, '/code/gears');
      expect(readDashboards(home).map((x) => x.repo)).toEqual(['/code/widgets', '/code/gears']);
      const id = dashboardId('/code/widgets');
      expect(isDashboardId(id)).toBe(true);
      expect(isDashboardId('gh-dash-nothex')).toBe(false);
      expect(dashboardSummary(d)).toMatchObject({ id, name: 'GitHub Dashboard', type: 'github', repo: '/code/widgets' });
      expect(removeDashboard(home, id)).toBe(true);
      expect(removeDashboard(home, id)).toBe(false);
      expect(readDashboards(home).map((x) => x.repo)).toEqual(['/code/gears']);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('checks what a page asks to do', () => {
    expect(readAction('pr', { action: 'merge', method: 'squash', deleteBranch: true })).toEqual({ action: 'merge', method: 'squash', deleteBranch: true });
    expect(readAction('pr', { action: 'merge', method: 'octopus' })).toBe('Choose how to merge it');
    expect(readAction('issue', { action: 'merge', method: 'merge' })).toBe('Only a pull request can be merged');
    expect(readAction('issue', { action: 'close', reason: 'not planned' })).toEqual({ action: 'close', reason: 'not planned' });
    expect(readAction('pr', { action: 'close', reason: 'not planned' })).toEqual({ action: 'close' });
    expect(readAction('pr', { action: 'comment', body: '  ' })).toBe('The comment is empty');
    expect(readAction('pr', { action: 'rm -rf' })).toBe('Unknown action');
  });

  it('checks the labels a page asks to add or remove', () => {
    expect(readAction('issue', { action: 'labels', add: ['bug', ' ui, polish '], remove: ['wontfix'] })).toEqual({ action: 'labels', add: ['bug', 'ui, polish'], remove: ['wontfix'] });
    expect(readAction('pr', { action: 'labels', add: ['bug'], remove: ['bug', 'docs'] })).toEqual({ action: 'labels', add: ['bug'], remove: ['docs'] });
    expect(readAction('issue', { action: 'labels', add: [], remove: [' '] })).toBe('No labels to add or remove');
    expect(readLabels(['a', 'a', 3, '', 'x'.repeat(101), 'b'])).toEqual(['a', 'b']);
    expect(readLabels('bug')).toEqual([]);
  });

  it('sums up checks the way GitHub does', () => {
    expect(checkResult('COMPLETED', 'SUCCESS')).toBe('passed');
    expect(checkResult('COMPLETED', 'SKIPPED')).toBe('skipped');
    expect(checkResult('COMPLETED', 'TIMED_OUT')).toBe('failed');
    expect(checkResult('IN_PROGRESS', null)).toBe('pending');
  });

  it('reads the JSON in an agent’s answer, fenced or not', () => {
    expect(answerJson('{"message":"Fix it"}')).toEqual({ message: 'Fix it' });
    expect(answerJson('Here you go:\n```json\n{"title":"T","body":"a {b}"}\n```')).toEqual({ title: 'T', body: 'a {b}' });
    expect(answerJson('no json here')).toBeNull();
  });

  it('offers the default branch only after deleting the branch checked out here', () => {
    const m = { head: 'feat/x', deleted: true, defaultBranch: 'trunk' };
    expect(syncOffer(m, 'feat/x')).toEqual({ from: 'feat/x', to: 'trunk' });
    expect(syncOffer(m, 'other')).toBeNull();
    expect(syncOffer(m, null)).toBeNull();
    expect(syncOffer({ ...m, deleted: false }, 'feat/x')).toBeNull();
    expect(syncOffer({ ...m, defaultBranch: null }, 'feat/x')).toBeNull();
    expect(syncOffer({ ...m, head: 'trunk' }, 'trunk')).toBeNull();
    expect(syncOffer(undefined, 'feat/x')).toBeNull();
  });

  describe('switching to the default branch and pulling it', () => {
    const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' } }).toString().trim();
    /** A bare remote with trunk, a clone on feat, and trunk moved on in the remote since. */
    function setup() {
      const root = mkdtempSync(join(tmpdir(), 'gh-sync-'));
      const remote = join(root, 'remote.git');
      const other = join(root, 'other');
      const here = join(root, 'here');
      execFileSync('git', ['init', '-q', '--bare', '-b', 'trunk', remote]);
      execFileSync('git', ['clone', '-q', remote, other], { stdio: 'ignore' });
      run(other, 'switch', '-q', '-c', 'trunk');
      writeFileSync(join(other, 'a.txt'), 'one\n');
      run(other, 'add', '-A');
      run(other, 'commit', '-q', '-m', 'one');
      run(other, 'push', '-q', 'origin', 'trunk');
      execFileSync('git', ['clone', '-q', remote, here]);
      run(here, 'switch', '-q', '-c', 'feat');
      writeFileSync(join(other, 'a.txt'), 'two\n');
      run(other, 'commit', '-q', '-am', 'two');
      run(other, 'push', '-q', 'origin', 'trunk');
      return { root, here };
    }

    it('switches and fast-forwards', async () => {
      const { root, here } = setup();
      try {
        await switchAndPull(here, 'origin', 'trunk');
        expect(run(here, 'symbolic-ref', '--short', 'HEAD')).toBe('trunk');
        expect(readFileSync(join(here, 'a.txt'), 'utf8')).toBe('two\n');
        // The merged branch stays: nothing local is deleted.
        expect(run(here, 'branch', '--list', 'feat')).toContain('feat');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('makes the local branch when there is none', async () => {
      const { root, here } = setup();
      try {
        run(here, 'branch', '-q', '-D', 'trunk');
        await switchAndPull(here, 'origin', 'trunk');
        expect(run(here, 'symbolic-ref', '--short', 'HEAD')).toBe('trunk');
        expect(readFileSync(join(here, 'a.txt'), 'utf8')).toBe('two\n');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('leaves uncommitted changes alone and says why', async () => {
      const { root, here } = setup();
      try {
        writeFileSync(join(here, 'a.txt'), 'mine\n');
        await expect(switchAndPull(here, 'origin', 'trunk')).rejects.toThrow(/uncommitted changes/);
        expect(run(here, 'symbolic-ref', '--short', 'HEAD')).toBe('feat');
        expect(readFileSync(join(here, 'a.txt'), 'utf8')).toBe('mine\n');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('stops at a pull that is not a fast-forward', async () => {
      const { root, here } = setup();
      try {
        run(here, 'switch', '-q', 'trunk');
        writeFileSync(join(here, 'b.txt'), 'local\n');
        run(here, 'add', '-A');
        run(here, 'commit', '-q', '-m', 'local');
        const before = run(here, 'rev-parse', 'HEAD');
        run(here, 'switch', '-q', 'feat');
        await expect(switchAndPull(here, 'origin', 'trunk')).rejects.toThrow(/could not pull/);
        expect(run(here, 'rev-parse', 'trunk')).toBe(before);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });
});
