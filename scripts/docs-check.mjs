#!/usr/bin/env node
// Checks the docs the website shows against the code, so a page can't name a command or flag
// that doesn't exist. Run by Prepare release after the agent updates the docs, and by CI.
//
//   node scripts/docs-check.mjs
//
// What it checks:
// - every page in website/src/content/docs has a title and a description, and is in the sidebar
//   (website/src/lib/docs-nav.ts), and every sidebar entry has a page;
// - in code (inline `code` and fenced blocks) of those pages, README.md and docs/*.md, every
//   `arteffect <command>` is a command src/cli.ts handles, and every --flag on that line is one
//   of its options.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const problems = [];

// What src/cli.ts knows: commands (top level and subcommands) and its parseArgs options.
const cli = read('src/cli.ts');
const commands = new Set([...cli.matchAll(/(?:cmd === |case )'([a-z][a-z-]*)'/g)].map((m) => m[1]));
const optionsBlock = cli.slice(cli.indexOf('const OPTIONS'), cli.indexOf('} as const satisfies'));
const flags = new Set([...optionsBlock.matchAll(/^\s+'?([a-z][a-z-]*)'?:\s*\{/gm)].map((m) => m[1]));
if (commands.size < 10 || flags.size < 10) {
  console.error('docs-check: could not read the commands and options in src/cli.ts; update this script.');
  process.exit(1);
}

// Pages and the sidebar.
const contentDir = 'website/src/content/docs';
const pages = readdirSync(join(root, contentDir)).filter((f) => f.endsWith('.md'));
const nav = read('website/src/lib/docs-nav.ts');
const navItems = [...nav.matchAll(/\{\s*slug:\s*'([^']*)'[^}]*?(?:repo:\s*'([^']+)')?\s*\}/g)].map((m) => ({ slug: m[1], repo: m[2] }));
for (const page of pages) {
  const text = read(join(contentDir, page));
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) problems.push(`${contentDir}/${page}: no frontmatter (needs title and description)`);
  else for (const key of ['title', 'description']) if (!new RegExp(`^${key}:\\s*\\S`, 'm').test(fm[1])) problems.push(`${contentDir}/${page}: frontmatter has no ${key}`);
  const slug = page === 'index.md' ? '' : page.replace(/\.md$/, '');
  if (!navItems.some((i) => i.slug === slug && !i.repo)) problems.push(`${contentDir}/${page}: not in the sidebar (website/src/lib/docs-nav.ts)`);
}
for (const item of navItems) {
  if (item.repo) {
    if (!existsSync(join(root, 'docs', item.repo))) problems.push(`docs-nav.ts: '${item.slug}' points at docs/${item.repo}, which doesn't exist`);
  } else if (!pages.includes(item.slug ? `${item.slug}.md` : 'index.md')) {
    problems.push(`docs-nav.ts: '${item.slug || '(index)'}' has no page in ${contentDir}`);
  }
}

// Commands and flags in code.
const files = [
  'README.md',
  ...readdirSync(join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`),
  ...pages.map((p) => `${contentDir}/${p}`),
];
for (const file of files) {
  const lines = read(file).split('\n');
  let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      return;
    }
    const code = fence ? [line] : [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    for (const c of code) {
      const m = c.match(/(?:^|[\s(|&;$])(?:npx\s+)?arteffect(?:-dev)?\s+([a-z][a-z-]*)/);
      if (!m) continue;
      const where = `${file}:${i + 1}`;
      if (!commands.has(m[1])) problems.push(`${where}: \`arteffect ${m[1]}\` isn't a command in src/cli.ts`);
      const rest = c.slice(m.index + m[0].length).split(/\s(?:#|\/\/)\s/)[0];
      for (const f of rest.matchAll(/(?:^|\s)--([a-z][a-z-]*)/g)) {
        if (!flags.has(f[1])) problems.push(`${where}: --${f[1]} isn't an option in src/cli.ts`);
      }
    }
  });
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'} in the docs.`);
  process.exit(1);
}
console.log(`docs ok: ${pages.length} site pages, ${files.length} files checked against ${commands.size} commands and ${flags.size} options.`);
