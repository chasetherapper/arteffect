// The docs sidebar, in reading order. `repo` pages come from the repo's docs/ folder
// (see content.config.ts and lib/repo-links.mjs); the rest from src/content/docs.

export interface NavItem {
  slug: string; // URL under /docs ('' is /docs itself)
  title: string;
  repo?: string; // file name in ../docs
}

export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Get started',
    items: [
      { slug: '', title: 'Introduction' },
      { slug: 'quick-start', title: 'Quick start' },
      { slug: 'agents', title: 'Agents' },
    ],
  },
  {
    group: 'Using arteffect',
    items: [
      { slug: 'viewer', title: 'The viewer' },
      { slug: 'comments', title: 'Comments' },
      { slug: 'render-check', title: 'Render check' },
      { slug: 'pr-previews', title: 'PR previews' },
      { slug: 'desktop', title: 'Desktop app' },
    ],
  },
  {
    group: 'Exhibits',
    items: [
      { slug: 'kinds', title: 'Exhibit kinds' },
      { slug: 'exhibits', title: 'The exhibit format' },
      { slug: 'exhibits-folder', title: 'The exhibits/ folder spec', repo: 'exhibits-folder.md' },
    ],
  },
  {
    group: 'Reference',
    items: [
      { slug: 'cli', title: 'CLI' },
      { slug: 'cli-reference', title: 'CLI reference', repo: 'cli.md' },
      { slug: 'mcp', title: 'MCP server' },
      { slug: 'errors', title: 'Errors', repo: 'errors.md' },
    ],
  },
];

export const FLAT: NavItem[] = NAV.flatMap((g) => g.items);

export const href = (slug: string) => (slug ? `/docs/${slug}` : '/docs');
