import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { Workspace } from '../src/workspace.js';
import { buildModel, buildCommand } from '../src/build.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { formatThread } from '../src/mcp.js';
import { tempHome } from './helpers.js';

// Stands in for a CadQuery script: writes a model to ARTEFFECT_OUTPUT, sized by a parameter.
const script = (size: number) =>
  `import { writeFileSync } from 'node:fs';\nconst size = ${size};\nwriteFileSync(process.env.ARTEFFECT_OUTPUT, 'solid box ' + size + '\\nendsolid box\\n');\nconsole.log('built', process.env.ARTEFFECT_ENTRY);\n`;

describe('models as code', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => {
    home = await tempHome();
  });
  afterEach(async () => {
    await home.cleanup();
  });

  it('picks the right tool for the script', () => {
    expect(buildCommand('model.py', 'model.step', { python: '/venv/bin/python' })).toEqual(['/venv/bin/python', ['model.py']]);
    expect(buildCommand('model.scad', 'model.stl', { openscad: 'openscad' })).toEqual(['openscad', ['-o', 'model.stl', 'model.scad']]);
    expect(() => buildCommand('model.rb', 'model.step')).toThrow(/Don't know how to build/);
  });

  it('runs the source and returns the exported model', async () => {
    const r = await buildModel({ 'model.mjs': script(10) }, 'model.mjs', 'model.stl');
    expect(r.content).toBe('solid box 10\nendsolid box\n');
    expect(r.log).toContain('built model.stl');
  });

  it('runs Python sources', async (ctx) => {
    try {
      execFileSync('python3', ['--version']);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ctx.skip('python3 is unavailable');
      throw error;
    }
    const py = 'import os\nopen(os.environ["ARTEFFECT_OUTPUT"], "w").write("solid py\\nendsolid py\\n")\n';
    expect((await buildModel({ 'model.py': py }, 'model.py', 'model.stl')).content).toBe('solid py\nendsolid py\n');
  });

  it('says what went wrong', async () => {
    await expect(buildModel({ 'model.mjs': 'throw new Error("bad fillet")' }, 'model.mjs', 'model.stl')).rejects.toThrow(/model\.mjs failed[\s\S]*bad fillet/);
    await expect(buildModel({ 'model.mjs': '' }, 'model.mjs', 'model.stl')).rejects.toThrow(/didn't write model\.stl/);
    await expect(buildModel({ 'model.py': '' }, 'model.py', 'model.stl', { python: '/nope/python' })).rejects.toThrow(/isn't installed/);
  });

  it('keeps the source with the model and shows it as code', async () => {
    const ws = await Workspace.open();
    const built = await buildModel({ 'model.mjs': script(10) }, 'model.mjs', 'model.stl');
    const a = await ws.create({ name: 'Box', type: 'cad', entry: 'model.stl', source: 'model.mjs', files: { 'model.mjs': script(10), 'model.stl': built.content } });
    expect(a.manifest.source).toBe('model.mjs');
    await expect(ws.create({ name: 'Bad', type: 'cad', source: 'model.py', files: { 'model.step': 'x' } })).rejects.toThrow(/Source file "model.py" is missing/);

    const viewer: Viewer = await startViewer(ws, { port: 0 });
    try {
      const base = `${viewer.contentOrigin}/a/${a.manifest.id}/latest/`;
      expect(await (await fetch(base + '?view=source')).text()).toContain('const size = 10;');
      expect(await (await fetch(base)).text()).toContain('model.stl');
    } finally {
      await viewer.close();
    }
  });

  it('tells agents how to change a model built from code', () => {
    const text = formatThread({
      id: 't1',
      status: 'open',
      version: 'abc',
      exhibit: { id: 'box-1', name: 'Box' },
      anchor: { model: { part: 'box', face: 2, point: [1, 2, 3] } },
      messages: [{ author: { name: 'Chase' }, body: 'Fillet this', date: '' }],
    } as unknown as Parameters<typeof formatThread>[0]);
    expect(text).toContain('arteffect build box-1');
  });
});
