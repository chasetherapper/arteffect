import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Agent worktrees (.claude/worktrees/) hold whole copies of the repo, tests included.
    exclude: [...configDefaults.exclude, '.claude/**'],
    // Tests run in cloud sessions and GitHub Actions, where comments would otherwise also be
    // written to exhibits/.comments/. Tests that cover that turn it on themselves.
    env: { ARTEFFECT_COMMENTS_ON_BRANCH: '0' },
  },
});
