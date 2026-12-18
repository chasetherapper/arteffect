import { realpathSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    // Agent worktrees (.claude/worktrees/) hold whole copies of the repo, tests included.
    exclude: [...configDefaults.exclude, '.claude/**'],
    // Many integration tests launch real git processes. On busy Macs, running
    // one worker per core makes even a single history check take over 5s.
    ...(process.platform === 'darwin' && { maxWorkers: Math.min(4, availableParallelism()) }),
    // Linux CI runners are slow too: a git-heavy test (two clones, a bare remote) has run past
    // the default 5s there and failed main for no reason.
    testTimeout: 15_000,
    env: {
      // Tests which cover branch comments explicitly turn them back on.
      ARTEFFECT_COMMENTS_ON_BRANCH: '0',
      // Set in every pane of an arteffect session daemon (TTY7 D98); tests that need it set it.
      ARTEFFECT_DAEMON_BIN: '',
      // Use the canonical path that git reports (/private/var on macOS).
      TMPDIR: realpathSync(tmpdir()),
    },
  },
});
