import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readConfig } from '../src/config.js';
import { PROJECT_ICONS, projectSettings, readProjects, updateProject } from '../src/projects.js';
import { PROJECT_ICON_SVG } from '../src/viewer/project-icons.js';
import { commentsGoOnBranch } from '../src/workspace.js';
import { projectApp } from '../src/live-boards.js';
import { tempHome } from './helpers.js';

describe('project settings', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let repo: string;
  beforeEach(async () => {
    home = await tempHome();
    repo = join(home.dir, 'kite');
    mkdirSync(repo, { recursive: true });
  });
  afterEach(() => home.cleanup());

  it('saves a look and goes back to the default with null', () => {
    updateProject(repo, { hue: 225, icon: 'rocket' });
    expect(projectSettings(repo)).toEqual({ hue: 225, icon: 'rocket' });
    updateProject(repo, { icon: null });
    expect(projectSettings(repo)).toEqual({ hue: 225 });
    updateProject(repo, { hue: null });
    expect(readConfig().projects).toBeUndefined();
  });

  it('refuses values the picker never offers', () => {
    expect(() => updateProject(repo, { hue: 200 })).toThrow(/hue/);
    expect(() => updateProject(repo, { icon: 'unicorn' })).toThrow(/icon/);
    expect(() => updateProject(repo, { dev: { url: 'https://example.com' } })).toThrow(/dev server on this machine/);
    expect(() => updateProject(repo, { color: 'red' })).toThrow(/Unknown/);
    expect(readProjects()).toEqual({});
  });

  it('keeps only what differs from the default', () => {
    updateProject(repo, { hidden: true });
    expect(projectSettings(repo)).toEqual({ hidden: true });
    updateProject(repo, { hidden: false });
    expect(projectSettings(repo)).toEqual({});
  });

  it('has a drawing for every icon a project can pick', () => {
    for (const n of PROJECT_ICONS) expect(PROJECT_ICON_SVG[n], n).toBeTruthy();
    expect(PROJECT_ICONS).toHaveLength(160);
  });

  it("lets a repo's own setting decide whether comments go on the branch", () => {
    const env = {};
    expect(commentsGoOnBranch(env, repo)).toBe(false);
    updateProject(repo, { commentsOnBranch: true });
    expect(commentsGoOnBranch(env, repo)).toBe(true);
    expect(commentsGoOnBranch(env, join(home.dir, 'other'))).toBe(false);
    // The environment still wins, as before.
    expect(commentsGoOnBranch({ ARTEFFECT_COMMENTS_ON_BRANCH: '0' }, repo)).toBe(false);
  });

  it('uses the dev server set on the project before the one package.json names', async () => {
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '1' } }));
    expect((await projectApp(repo))?.url).toBe('http://localhost:5173');
    updateProject(repo, { dev: { url: 'http://localhost:4000/', start: 'make serve' } });
    expect(await projectApp(repo)).toEqual({ url: 'http://localhost:4000', start: 'make serve', from: 'project settings' });
  });
});
