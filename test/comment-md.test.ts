import { describe, expect, it } from 'vitest';
import { COMMENT_MD_JS, commentMarkdown as md } from '../src/viewer/comment-md.js';

describe('comment bodies as Markdown', () => {
  it('renders paragraphs and keeps single line breaks', () => {
    expect(md('Done.\nChanged the header.\n\nNext para')).toBe('<p>Done.<br>Changed the header.</p><p>Next para</p>');
  });

  it('renders emphasis, inline code and strike', () => {
    expect(md('**bold** and *it* and _it_ and `a*b*c` and ~~gone~~')).toBe(
      '<p><strong>bold</strong> and <em>it</em> and <em>it</em> and <code>a*b*c</code> and <del>gone</del></p>',
    );
    expect(md('snake_case_name stays')).toBe('<p>snake_case_name stays</p>');
  });

  it('renders lists, nested lists, task items and headings', () => {
    expect(md('## Changes\n- one\n- two\n  - inner\n- three')).toBe(
      '<h2>Changes</h2><ul><li>one</li><li>two<ul><li>inner</li></ul></li><li>three</li></ul>',
    );
    expect(md('3. c\n4. d')).toBe('<ol start="3"><li>c</li><li>d</li></ol>');
    expect(md('- [x] done\n- [ ] todo')).toContain('<input type="checkbox" disabled checked> done');
  });

  it('renders fenced code verbatim and escaped', () => {
    expect(md('```js\nconst a = "<b>" && **x**;\n```')).toBe('<pre><code>const a = &quot;&lt;b&gt;&quot; &amp;&amp; **x**;</code></pre>');
  });

  it('renders block quotes and tables', () => {
    expect(md('> quoted *text*')).toBe('<blockquote><p>quoted <em>text</em></p></blockquote>');
    expect(md('| a | b |\n|---|--:|\n| 1 | 2 |')).toBe(
      '<div class="md-table"><table><thead><tr><th>a</th><th style="text-align:right">b</th></tr></thead><tbody><tr><td>1</td><td style="text-align:right">2</td></tr></tbody></table></div>',
    );
  });

  it('escapes raw HTML instead of rendering it', () => {
    const out = md('<script>alert(1)</script> <SCRIPT>alert(2)</SCRIPT> <img src=x onerror=alert(1)> <IMG SRC=x> **<b>hi</b>**');
    expect(out).not.toMatch(/<\s*(script|img|b)\b/i);
    expect(out).toContain('&lt;SCRIPT&gt;alert(2)&lt;/SCRIPT&gt;');
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(out).toContain('<strong>&lt;b&gt;hi&lt;/b&gt;</strong>');
  });

  it('links only http(s) and mailto, opening outside with noopener', () => {
    expect(md('[docs](https://example.com/a?b=1&c=2)')).toBe(
      '<p><a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">docs</a></p>',
    );
    expect(md('see https://example.com/x.')).toBe(
      '<p>see <a href="https://example.com/x" target="_blank" rel="noopener noreferrer">https://example.com/x</a>.</p>',
    );
    expect(md('[bad](javascript:alert(1)) [data](data:text/html,hi)')).not.toMatch(/href|<a/);
    expect(md('[x](https://e.com/"onmouseover="alert(1))')).not.toContain('"onmouseover');
  });

  it('shows images as links rather than loading them', () => {
    expect(md('![shot](https://example.com/a.png)')).toBe(
      '<p><a href="https://example.com/a.png" target="_blank" rel="noopener noreferrer">shot</a></p>',
    );
  });

  it('works as the page script copy too', () => {
    const fn = new Function(COMMENT_MD_JS + '\nreturn commentMarkdown;')() as typeof md;
    expect(fn('- **a**\n- <i>b</i>')).toBe('<ul><li><strong>a</strong></li><li>&lt;i&gt;b&lt;/i&gt;</li></ul>');
  });
});
