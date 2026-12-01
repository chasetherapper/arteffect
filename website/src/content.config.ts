import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Pages written for the site, from the README and the code.
const docs = defineCollection({
  loader: glob({ base: './src/content/docs', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
  }),
});

// Reference pages that live in the repo's docs/ folder, so GitHub and the site show the same text.
// They have no frontmatter: the title is their first heading. See src/lib/docs-nav.ts for their slugs.
const repoDocs = defineCollection({
  loader: glob({ base: '../docs', pattern: ['cli.md', 'errors.md', 'exhibits-folder.md'] }),
});

export const collections = { docs, repoDocs };
