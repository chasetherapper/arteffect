import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Agent worktrees (.claude/worktrees/) hold whole copies of the repo, tests included.
    exclude: [...configDefaults.exclude, '.claude/**'],
  },
});
