import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { capabilitiesOf, formatFromPath, isSlidesPath, kindOf, resolveFormat } from '../src/kinds.js';
import { splitMarkdownDeck , editDeckText } from '../src/viewer/deck.js';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

describe('decks', () => {
  it('knows a deck by its file name', () => {
    expect(formatFromPath('slides.md')).toBe('slides');
    expect(formatFromPath('deck/Slides.HTML')).toBe('slides');
    expect(formatFromPath('q1-review.slides.md')).toBe('slides');
    expect(formatFromPath('notes.md')).toBe('markdown');
    expect(formatFromPath('myslides.md')).toBe('markdown');
    expect(isSlidesPath('slides.txt')).toBe(false);
    expect(kindOf('slides')).toBe('deck');
    expect(resolveFormat({ files: { 'slides.md': '# A', 'chart.svg': '<svg/>' } })).toEqual({ type: 'slides', entry: 'slides.md' });
    expect(resolveFormat({ files: { 'slides.html': '<section></section>' } })).toEqual({ type: 'slides', entry: 'slides.html' });
  });

  it('lets people hand edit Markdown decks, and click through HTML ones', () => {
    expect(capabilitiesOf({ type: 'slides', entry: 'slides.md' })).toMatchObject({ handEdit: true, present: true, interactive: false });
    expect(capabilitiesOf({ type: 'slides', entry: 'slides.html' })).toMatchObject({ handEdit: false, present: true, interactive: true });
  });

  it('splits Markdown into slides, notes and layout hints', () => {
    const slides = splitMarkdownDeck('---\ntitle: x\n---\n<!-- .title .ink -->\n# Hi\n\n---\n\n## Two\n\n```\n---\n```\n\nNote: say this\nand this\n---\nthree');
    expect(slides).toHaveLength(3);
    expect(slides[0]).toMatchObject({ classes: ['title', 'ink'] });
    expect(slides[0].body.trim()).toBe('# Hi');
    expect(slides[1].body).toContain('```\n---\n```');
    expect(slides[1].notes.trim()).toBe('say this\nand this');
    expect(slides[2].body.trim()).toBe('three');
  });

  describe('in the viewer', () => {
    let home: Awaited<ReturnType<typeof tempHome>>;
    let viewer: Viewer;
    let ws: Workspace;
    beforeEach(async () => {
      home = await tempHome();
      ws = await Workspace.open();
      viewer = await startViewer(ws, { port: 0 });
    });
    afterEach(async () => {
      await viewer.close();
      await home.cleanup();
    });

    it('serves a Markdown deck as sections with the runtime, and its source', async () => {
      const d = await ws.create({ name: 'Deck', files: { 'slides.md': '# One\n\n---\n\n## Two <b>\n\nNote: hi' } });
      expect(d.manifest.type).toBe('slides');
      const url = `${viewer.contentOrigin}/a/${d.manifest.id}/latest/`;
      const html = await (await fetch(url)).text();
      expect(html.match(/<section class="slide"/g)).toHaveLength(2);
      expect(html).toContain('<aside class="notes">');
      expect(html).toContain('__arteffectDeck');
      expect(await (await fetch(url + '?view=source')).text()).toContain('## Two &lt;b&gt;');
      const detail = await (await fetch(`${viewer.url}/api/exhibits/${d.manifest.id}`)).json();
      expect(detail.kind).toBe('deck');
      expect(detail.capabilities.present).toBe(true);
    });

    it('keeps an HTML deck as written and adds the runtime before </body>', async () => {
      const d = await ws.create({ name: 'Deck', files: { 'slides.html': '<!doctype html><html><body><section>A</section><section>B</section></body></html>' } });
      const html = await (await fetch(`${viewer.contentOrigin}/a/${d.manifest.id}/latest/`)).text();
      expect(html.indexOf('__arteffectDeck')).toBeLessThan(html.indexOf('</body>'));
      expect(html).toContain('<section>A</section>');
    });

    it('refuses a deck entry that is not Markdown or HTML', async () => {
      await expect(ws.create({ name: 'Deck', type: 'slides', entry: 'deck.txt', files: { 'deck.txt': 'x' } })).rejects.toThrow(/deck's entry/);
    });
  });
});

describe('editDeckText', () => {
  const deck = [
    '<!-- .title -->',
    '# Launch review',
    '',
    'arteffect 0.2: what **shipped**, and [what next](https://x.y)',
    '',
    'Note: Thanks all.',
    '',
    '---',
    '',
    '## Four things',
    '',
    '1. What shipped',
    '2. Board load time',
    '   - nested one',
    '',
    '> A quote that',
    '> spans two lines',
    '',
    '| Shipped | Next |',
    '| --- | --- |',
    '| Typed comments | Slide decks |',
    '| Wake agents | Slide decks |',
  ].join('\n');

  it('changes a heading and keeps the rest of the file', () => {
    const out = editDeckText(deck, [{ slide: 1, old: 'Launch review', text: 'Launch retro' }]);
    expect(out).toBe(deck.replace('# Launch review', '# Launch retro'));
  });
  it('keeps bold and links around the typed change', () => {
    const out = editDeckText(deck, [{ slide: 1, old: 'arteffect 0.2: what shipped, and what next', text: 'arteffect 0.3: what shipped today, and what comes next' }]);
    expect(out).toContain('arteffect 0.3: what **shipped today**, and [what comes next](https://x.y)');
  });
  it('edits list items, nested items, quotes and table cells', () => {
    let out = editDeckText(deck, [{ slide: 2, old: 'Board load time', text: 'Board load speed' }]);
    expect(out).toContain('2. Board load speed\n   - nested one');
    out = editDeckText(out, [{ slide: 2, old: 'nested one', text: 'nested two' }]);
    expect(out).toContain('   - nested two');
    out = editDeckText(out, [{ slide: 2, old: 'A quote that spans two lines', text: 'A quote that spans many lines' }]);
    expect(out).toContain('> spans many lines');
    out = editDeckText(out, [{ slide: 2, old: 'Slide decks', nth: 1, text: 'Brand | kit' }]);
    expect(out).toContain('| Typed comments | Slide decks |\n| Wake agents | Brand \\| kit |');
  });
  it('escapes typed Markdown characters and refuses text it cannot find', () => {
    const out = editDeckText(deck, [{ slide: 2, old: 'What shipped', text: 'What *shipped*' }]);
    expect(out).toContain('1. What \\*shipped\\*');
    expect(() => editDeckText(deck, [{ slide: 2, old: 'Not on the slide', text: 'x' }])).toThrow(/Source/);
  });
});
