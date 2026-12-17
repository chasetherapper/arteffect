import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addDashboard, answerJson, checkResult, dashboardId, dashboardSummary, githubRepoOf, isDashboardId, parseGithubRemote, readAction, readDashboards, readLabels, removeDashboard } from '../src/github.js';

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
});
