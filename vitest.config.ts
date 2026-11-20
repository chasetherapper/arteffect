import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Tests run in cloud sessions and GitHub Actions, where comments would otherwise also be
    // written to exhibits/.comments/. Tests that cover that turn it on themselves.
    env: { ARTEFFECT_COMMENTS_ON_BRANCH: '0' },
  },
});
