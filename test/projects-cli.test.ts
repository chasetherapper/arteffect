import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { readProfileRules } from '../src/profiles.js';
import { addProject, lookPatch, profileFlags } from '../src/projects-cli.js';
import { projectSettings } from '../src/projects.js';
import { libraryRepos } from '../src/repos.js';
import { tempHome, tempRepo } from './helpers.js';

describe('arteffect projects add', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => {
    home = await tempHome();
  });
  afterEach(() => home.cleanup());

  it('sets up a brand new folder as a project in the library', async () => {
    const dir = join(home.dir, 'code', 'kite');
    const r = await addProject(dir, { name: 'Kite', icon: 'rocket', hue: '225' });
    expect(existsSync(join(dir, '.git'))).toBe(true);
    expect(existsSync(join(dir, 'exhibits', 'README.md'))).toBe(true);
    expect(r.made).toHaveLength(3);
    expect(projectSettings(dir)).toEqual({ name: 'Kite', icon: 'rocket', hue: 225, added: true });
    expect((await libraryRepos(home.dir)).map((x) => x.path)).toContain(realpathSync(dir));
  });

  it('adds an existing repo from a folder inside it, and puts a removed one back', async () => {
    const repo = await tempRepo();
    try {
      const sub = join(repo.dir, 'src');
      mkdirSync(sub);
      const r = await addProject(sub, {});
      expect(r.path).toBe(realpathSync(repo.dir));
      expect(r.made).toEqual(['made exhibits/ (commit it with your code)']);
      expect(projectSettings(repo.dir)).toEqual({ added: true });
    } finally {
      await repo.cleanup();
    }
  });

  it("won't git init a folder that was already there unless asked", async () => {
    const dir = join(home.dir, 'plain');
    mkdirSync(dir);
    await expect(addProject(dir, {})).rejects.toThrow(/--git-init/);
    expect(existsSync(join(dir, '.git'))).toBe(false);
    await addProject(dir, { gitInit: true });
    expect(existsSync(join(dir, '.git'))).toBe(true);
  });

  it('checks the look before changing anything', async () => {
    expect(() => lookPatch({ icon: 'unicorn' })).toThrow(/projects icons/);
    expect(() => lookPatch({ hue: '200' })).toThrow(/--hue/);
    expect(lookPatch({ icon: '', hue: 'auto', name: '' })).toEqual({ icon: null, hue: null, name: null });
    const dir = join(home.dir, 'nope');
    await expect(addProject(dir, { icon: 'unicorn' })).rejects.toThrow();
    expect(existsSync(dir)).toBe(false);
  });

  it('saves the rest of the project config: dev server, comments on the branch, agent profile', async () => {
    const dir = join(home.dir, 'acme-app');
    await addProject(dir, { url: 'http://localhost:5173', start: 'npm run dev', commentsOnBranch: 'on', agent: 'claude-code', profile: join(home.dir, '.claude-acme') });
    expect(projectSettings(dir)).toEqual({ dev: { url: 'http://localhost:5173', start: 'npm run dev' }, commentsOnBranch: true, added: true });
    expect(readProfileRules().map((r) => r.agents['claude-code'])).toEqual([join(home.dir, '.claude-acme')]);
    expect(lookPatch({ commentsOnBranch: 'default', url: '' })).toEqual({ commentsOnBranch: null, dev: null });
    expect(() => lookPatch({ commentsOnBranch: 'yes' })).toThrow(/on, off or default/);
    expect(() => lookPatch({ url: 'https://example.com' })).toThrow(/dev server on this machine/);
    expect(profileFlags({ agent: 'claude-code' })).toBeUndefined();
    expect(() => profileFlags({ profile: '~/.x' })).toThrow(/--agent/);
    await expect(addProject(join(home.dir, 'b'), { start: 'npm run dev' })).rejects.toThrow(/--url/);
  });
});
