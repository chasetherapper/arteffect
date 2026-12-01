// Remark plugin for docs that live in the repo's own docs/ folder (cli.md, errors.md, ...).
// They link with repo-relative paths written for GitHub, so here:
//   - a link to another page under docs/ (cli.md, ../docs/errors.md) goes to its /docs page
//   - any other relative link (../schema/exhibit.schema.json, skills/...) goes to GitHub
// Absolute URLs and #anchors are left alone.

const REPO = 'https://github.com/chasetherapper/arteffect';

/** Pages of the site that come from docs/<name>.md in the repo. */
export const REPO_DOCS = { 'cli.md': 'cli-reference', 'errors.md': 'errors', 'exhibits-folder.md': 'exhibits-folder' };

const isRepoDoc = (file) => /[\\/]docs[\\/][^\\/]+\.md$/.test(file) && !/[\\/]src[\\/]content[\\/]/.test(file);

function rewrite(url, file) {
  if (!url || /^[a-z]+:|^\/|^#/i.test(url)) return url;
  const [path, hash = ''] = url.split('#');
  const anchor = hash ? `#${hash}` : '';
  const fromRepoDocs = isRepoDoc(file);
  // Resolve against the folder the link was written in: docs/ for repo docs, the repo root otherwise.
  const parts = (fromRepoDocs ? ['docs'] : []).concat(path.split('/'));
  const out = [];
  for (const p of parts) {
    if (p === '' || p === '.') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  const resolved = out.join('/');
  const m = /^docs\/([^/]+\.md)$/.exec(resolved);
  if (m && REPO_DOCS[m[1]]) return `/docs/${REPO_DOCS[m[1]]}${anchor}`;
  const isDir = !/\.[a-z0-9]+$/i.test(resolved);
  return `${REPO}/${isDir ? 'tree' : 'blob'}/main/${resolved}${anchor}`;
}

function walk(node, fn) {
  fn(node);
  if (node.children) for (const c of node.children) walk(c, fn);
}

export function repoLinks() {
  return (tree, file) => {
    const path = file?.path || file?.history?.[0] || '';
    // Repo docs open with their own "# Title"; the site prints the sidebar title instead.
    if (isRepoDoc(path)) tree.children = tree.children.filter((n) => !(n.type === 'heading' && n.depth === 1));
    walk(tree, (n) => {
      if (n.type === 'link' || n.type === 'definition') n.url = rewrite(n.url, path);
    });
  };
}
