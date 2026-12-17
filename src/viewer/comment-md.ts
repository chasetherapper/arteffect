/**
 * Comment and reply bodies as Markdown: agents often answer with lists, code and links, and
 * showing the raw syntax was hard to read. A small, escape-first renderer rather than a full
 * Markdown library, because the viewer's page script can't load scripts (its CSP allows inline
 * script only) and a comment needs only the everyday subset: paragraphs and line breaks,
 * headings, lists, block quotes, fenced code, tables, rules, `code`, **bold**, *italic*,
 * ~~strike~~ and links.
 *
 * Safe by construction: every bit of the text is HTML-escaped before any tag is added, so raw
 * HTML in a comment shows as text. Links keep only http(s) and mailto targets and open outside
 * the viewer with rel="noopener noreferrer". Images render as links, so a comment never loads
 * anything by itself.
 *
 * Written as plain JavaScript (types aside) because the viewer inlines its source into its page
 * script; the page editor imports it.
 */
export function commentMarkdown(src: string): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
  const safeUrl = (u: string) => (/^(https?:\/\/|mailto:)/i.test(u) ? u : '');
  const link = (href: string, label: string) => '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';

  // Inline spans. Code, links and bare URLs are pulled out into numbered stand-ins first, so
  // emphasis never reaches inside them; then the rest is escaped and emphasis applied.
  function inline(text: string): string {
    const held: string[] = [];
    const hold = (html: string) => '\u0000' + (held.push(html) - 1) + '\u0000';
    let s = text.replace(/\u0000/g, '');
    s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_m, _t, code: string) => hold('<code>' + esc(code.replace(/^ (.*) $/, '$1')) + '</code>'));
    s = s.replace(/(!?)\[([^\[\]]*)\]\(\s*<?([^\s()<>]+(?:\([^\s()<>]*\))?)>?(?:\s+"[^"]*")?\s*\)/g, (m, bang: string, label: string, url: string) => {
      const href = safeUrl(url);
      const shown = bang ? esc(label || url) : inline(label);
      return href ? hold(link(href, shown || esc(href))) : hold(shown);
    });
    s = s.replace(/<((?:https?:\/\/|mailto:)[^\s<>]+)>/gi, (_m, url: string) => hold(link(url, esc(url))));
    s = s.replace(/\bhttps?:\/\/[^\s<>]*[^\s<>.,;:!?)\]'"*_~]/gi, (url) => hold(link(url, esc(url))));
    s = esc(s)
      .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '<strong>$2</strong>')
      .replace(/(^|[^\w*])\*(?=[^\s*])([\s\S]*?[^\s*])\*(?![\w*])/g, '$1<em>$2</em>')
      .replace(/(^|[^\w])_(?=[^\s_])([\s\S]*?[^\s_])_(?!\w)/g, '$1<em>$2</em>')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
      .replace(/\n/g, '<br>');
    return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => held[Number(i)]);
  }

  const cells = (row: string) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) out.push('<p>' + inline(para.join('\n')) + '</p>'); para = []; };
  const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m: RegExpMatchArray | null;
    if (!line.trim()) { flush(); continue; }
    if ((m = line.match(/^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/))) {
      flush();
      const fence = m[1], body: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence); i++) body.push(lines[i]);
      out.push('<pre><code>' + esc(body.join('\n')) + '</code></pre>');
      continue;
    }
    if ((m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/))) { flush(); out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }
    if (/^\s{0,3}>/.test(line)) {
      flush();
      const quoted: string[] = [];
      for (; i < lines.length && /^\s{0,3}>/.test(lines[i]); i++) quoted.push(lines[i].replace(/^\s{0,3}>\s?/, ''));
      i--;
      out.push('<blockquote>' + commentMarkdown(quoted.join('\n')) + '</blockquote>');
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      flush();
      const head = cells(line);
      const align = cells(lines[i + 1]).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : ''));
      const td = (tag: string, c: string, k: number) => '<' + tag + (align[k] ? ' style="text-align:' + align[k] + '"' : '') + '>' + inline(c) + '</' + tag + '>';
      let h = '<div class="md-table"><table><thead><tr>' + head.map((c, k) => td('th', c, k)).join('') + '</tr></thead><tbody>';
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|'); i++) {
        const row = cells(lines[i]);
        h += '<tr>' + head.map((_c, k) => td('td', row[k] || '', k)).join('') + '</tr>';
      }
      i--;
      out.push(h + '</tbody></table></div>');
      continue;
    }
    if (LIST.test(line)) {
      flush();
      // Items nest by indent; a line under an item that isn't one continues it.
      const stack: { indent: number; tag: string }[] = [];
      let h = '';
      for (; i < lines.length; i++) {
        const l = lines[i];
        const item = l.match(LIST);
        if (!item) {
          if (!l.trim() || !stack.length || !/^\s/.test(l)) break;
          h += '<br>' + inline(l.trim());
          continue;
        }
        const indent = item[1].replace(/\t/g, '    ').length, tag = /\d/.test(item[2]) ? 'ol' : 'ul';
        while (stack.length && indent < stack[stack.length - 1].indent) h += '</li></' + stack.pop()!.tag + '>';
        const top = stack[stack.length - 1];
        if (!top || indent > top.indent) {
          const start = tag === 'ol' && parseInt(item[2], 10) !== 1 ? ' start="' + parseInt(item[2], 10) + '"' : '';
          stack.push({ indent, tag });
          h += '<' + tag + start + '>';
        } else if (top.tag !== tag) {
          h += '</li></' + stack.pop()!.tag + '><' + tag + '>';
          stack.push({ indent, tag });
        } else h += '</li>';
        const task = item[3].match(/^\[([ xX])\]\s+(.*)$/);
        h += '<li>' + (task ? '<input type="checkbox" disabled' + (task[1] === ' ' ? '' : ' checked') + '> ' + inline(task[2]) : inline(item[3]));
      }
      i--;
      while (stack.length) h += '</li></' + stack.pop()!.tag + '>';
      out.push(h);
      continue;
    }
    para.push(line.replace(/^\s+/, ''));
  }
  flush();
  return out.join('');
}

/** The page script's copy of the renderer. */
export const COMMENT_MD_JS = commentMarkdown.toString();
