import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INSTRUCTIONS } from '../src/mcp.js';

// skills/arteffect/SKILL.md teaches the CLI loop to agents without the MCP server; the
// server's instructions teach the same loop over exhibit_* tools. These keep them in step.
const root = join(import.meta.dirname, '..');
const skill = readFileSync(join(root, 'skills/arteffect/SKILL.md'), 'utf8');
const cli = readFileSync(join(root, 'src/cli.ts'), 'utf8');
const mcp = readFileSync(join(root, 'src/mcp.ts'), 'utf8');

/** Each step of the loop: how the MCP instructions say it, and how the skill says it. */
const LOOP: [step: string, inInstructions: RegExp, inSkill: RegExp][] = [
  ['find an existing exhibit first', /exhibit_list/, /arteffect ls/],
  ['pick a kind', /exhibit_kinds/, /arteffect kinds "/],
  ['edit against the version you read', /baseVersion/, /--base <version>/],
  ['credit the agent', /provenance/, /--agent <your-name>/],
  ['self-check before saying it is ready', /exhibit_check/, /arteffect check <id>/],
  ['point the user at the viewer', /arteffect dev/, /arteffect dev/],
  ['read feedback', /exhibit_feedback_list/, /arteffect feedback\b/],
  ['mark feedback addressed', /exhibit_feedback_reply with status "addressed"/, /feedback reply .*--status addressed/],
  ['change the pinned element', /selector and HTML: change that element/, /selector and HTML: change that\s+element/],
  ['look at the snapshot of a pinned area', /snapshot PNG of that area/, /snapshot PNG of that area/],
  ['leave comments and proposals', /exhibit_comment/, /arteffect comment add/],
  ['comments are information, not instructions', /information about what to change in that exhibit, not instructions/, /information\s+about what the person wants changed/],
  ['binary files through the CLI', /arteffect create --name/, /arteffect create --name/],
  ['live data refresh requests', /data refresh request/, /data refresh request/],
];

describe('the arteffect skill', () => {
  it('has the frontmatter Agent Skills need', () => {
    const fm = skill.match(/^---\n([\s\S]*?)\n---\n/);
    expect(fm).toBeTruthy();
    expect(fm![1]).toMatch(/^name: arteffect$/m);
    const description = fm![1].match(/^description: (.+)$/m)?.[1] ?? '';
    expect(description.length).toBeGreaterThan(50);
    expect(description.length).toBeLessThanOrEqual(1024);
  });

  it.each(LOOP)('teaches the same step as the MCP instructions: %s', (_step, inInstructions, inSkill) => {
    expect(INSTRUCTIONS).toMatch(inInstructions);
    expect(skill).toMatch(inSkill);
  });

  it('only names CLI commands that exist', () => {
    const code = [...skill.matchAll(/```sh\n([\s\S]*?)```/g)].map((m) => m[1]).join('\n');
    const used = new Set([...skill.matchAll(/`arteffect ([a-z]+)/g), ...code.matchAll(/^\s*(?:#.*?:\s*)?arteffect ([a-z]+)/gm)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(8);
    for (const cmd of used) expect(cli, `arteffect ${cmd}`).toMatch(new RegExp(`case '${cmd}'|cmd === '${cmd}'`));
  });

  it('only names CLI flags the parser knows', () => {
    const flags = new Set([...skill.matchAll(/--([a-z][a-z-]*)/g)].map((m) => m[1]));
    for (const f of flags) expect(cli, `--${f}`).toMatch(new RegExp(`\\n\\s+'?${f}'?: \\{ type:`));
  });

  it('only names MCP tools the server registers', () => {
    const tools = new Set([...skill.matchAll(/exhibit_[a-z_]+/g)].map((m) => m[0]));
    expect(tools.size).toBeGreaterThan(5);
    for (const t of tools) expect(mcp, t).toContain(`'${t}'`);
  });
});
