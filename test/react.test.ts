import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { checkExhibit, formatReport } from '../src/check.js';
import { findBrowser } from '../src/export.js';
import { bundleReact, reactProblems } from '../src/react.js';
import { formatFromPath, resolveFormat } from '../src/kinds.js';
import { searchCatalog } from '../src/catalog.js';
import { createServer } from '../src/mcp.js';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

const COUNTER = `import { useState } from 'react';\nimport './style.css';\nexport default function App() {\n  const [n, setN] = useState(0);\n  return <button onClick={() => setN(n + 1)}>Clicked {n}</button>;\n}\n`;
const BROKEN = 'export default function App() {\n  return <div>;\n}\n';

describe('react exhibits', () => {
  it('are worked out from a .jsx or .tsx entry', () => {
    expect(formatFromPath('App.jsx')).toBe('react');
    expect(formatFromPath('src/App.tsx')).toBe('react');
    expect(resolveFormat({ files: { 'App.jsx': '', 'Button.jsx': '' } })).toEqual({ type: 'react', entry: 'App.jsx' });
    expect(resolveFormat({ files: { 'index.html': '', 'App.jsx': '' } }).type).toBe('html');
  });

  it('bundle with react inline and their own files', async () => {
    const r = await bundleReact({ 'App.jsx': COUNTER, 'style.css': 'button{color:red}' }, 'App.jsx');
    expect(r.js).toContain('Clicked');
    expect(r.css).toContain('red');
    const ts = await bundleReact({ 'App.tsx': "import { label } from './lib';\nexport default function App(): JSX.Element { return <p>{label}</p>; }\n", 'lib.ts': "export const label: string = 'typed';\n" }, 'App.tsx');
    expect(ts.js).toContain('typed');
  });

  it('explain what is wrong', async () => {
    expect(await reactProblems({ 'App.jsx': BROKEN }, 'App.jsx')).toMatch(/App\.jsx:4:1: Unexpected end of file before a closing "div" tag/);
    const pkg = await reactProblems({ 'App.jsx': "import _ from 'lodash';\nexport default () => <p>{_}</p>;\n" }, 'App.jsx');
    expect(pkg).toMatch(/App\.jsx:1:15: Can't import "lodash": React exhibits can only import react, react-dom/);
    expect(pkg).toContain("import _ from 'lodash';");
    expect(await reactProblems({ 'App.jsx': "import B from './B';\nexport default () => <B/>;\n" }, 'App.jsx')).toMatch(/Can't find "\.\/B" in this exhibit/);
    expect(await reactProblems({ 'App.jsx': COUNTER, 'style.css': '' }, 'App.jsx')).toBeUndefined();
  });

  it('have a catalog guide', () => {
    expect(searchCatalog('react component')[0].id).toBe('react');
    expect(searchCatalog('a jsx counter with useState')[0].id).toBe('react');
  });

  it.skipIf(!findBrowser())('mount the counter in a browser', async (ctx) => {
    const home = await tempHome();
    ctx.onTestFinished(() => home.cleanup());
    const ws = await Workspace.open();
    const a = await ws.create({ name: 'Counter', files: { 'App.jsx': COUNTER, 'style.css': 'button{color:red}' } });
    const report = await checkExhibit(ws, a.manifest.id, { widths: [640], screenshot: false });
    expect(report.ok, formatReport(report)).toBe(true);
    expect(report.views[0].text).toBeGreaterThanOrEqual('Clicked 0'.length);
  }, 30_000);

  describe('in the viewer and the tools', () => {
    let home: Awaited<ReturnType<typeof tempHome>>;
    let ws: Workspace;
    let viewer: Viewer;
    beforeEach(async () => {
      home = await tempHome();
      ws = await Workspace.open();
      viewer = await startViewer(ws, { port: 0 });
    });
    afterEach(async () => {
      await viewer.close();
      await home.cleanup();
    });

    it('render as one self-contained page, with the JSX as source', async () => {
      const a = await ws.create({ name: 'Counter', files: { 'App.jsx': COUNTER, 'style.css': 'button{color:red}' } });
      expect(a.manifest).toMatchObject({ type: 'react', entry: 'App.jsx' });
      const base = `${viewer.contentOrigin}/a/${a.manifest.id}/latest/`;
      const res = await fetch(base);
      const page = await res.text();
      expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
      expect(page).toContain('<div id="root"></div>');
      expect(page).toContain('Clicked');
      expect(page).toContain('button{color:red}');
      expect(page).not.toMatch(/<script[^>]+src=/); // nothing to fetch
      const src = await (await fetch(base + '?view=source')).text();
      expect(src).toContain('useState(0)');
      expect(src).toContain('&lt;button onClick');
      const detail = await (await fetch(`${viewer.url}/api/exhibits/${a.manifest.id}`)).json();
      expect(detail.kind).toBe('page');
      expect(detail.capabilities).toMatchObject({ source: true, interactive: true });
    });

    it('show a readable error when they do not compile', async () => {
      const a = await ws.create({ name: 'Broken', files: { 'App.jsx': BROKEN } });
      const page = await (await fetch(`${viewer.contentOrigin}/a/${a.manifest.id}/latest/`)).text();
      expect(page).toContain("This React exhibit doesn't compile");
      expect(page).toContain('App.jsx:4:1: Unexpected end of file before a closing &quot;div&quot; tag');
      expect(page).toContain('console.error(');
    });

    it('tell the agent when they do not compile', async () => {
      const [x, y] = InMemoryTransport.createLinkedPair();
      await createServer().connect(x);
      const client = new Client({ name: 'test-agent', version: '1.0.0' });
      await client.connect(y);
      try {
        const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[]; structuredContent?: any };
        const bad = await call('exhibit_create', { name: 'Broken', files: { 'App.jsx': BROKEN }, store: 'home' });
        expect(bad.isError).toBeFalsy();
        expect(bad.content[0].text).toMatch(/Created .* App\.jsx doesn't compile[\s\S]*App\.jsx:4:1: Unexpected end of file/);
        const fixed = await call('exhibit_patch', { id: bad.structuredContent.id, writes: [{ path: 'App.jsx', content: COUNTER.replace("import './style.css';\n", '') }] });
        expect(fixed.content[0].text).toContain('Call exhibit_check');
        expect(fixed.content[0].text).not.toContain("doesn't compile");
      } finally {
        await client.close();
      }
    });
  });
});
