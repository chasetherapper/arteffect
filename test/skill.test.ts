import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from '../src/mcp.js';

// skills/arteffect/SKILL.md teaches the CLI loop to agents without the MCP server; the
// server's instructions teach the same loop over exhibit_* tools. These keep them in step.
const root = join(import.meta.dirname, '..');
const skill = readFileSync(join(root, 'skills/arteffect/SKILL.md'), 'utf8');

describe('the arteffect skill', () => {
  it('has the frontmatter Agent Skills need', () => {
    const fm = skill.match(/^---\n([\s\S]*?)\n---\n/);
    expect(fm).toBeTruthy();
    expect(fm![1]).toMatch(/^name: arteffect$/m);
    const description = fm![1].match(/^description: (.+)$/m)?.[1] ?? '';
    expect(description.length).toBeGreaterThan(50);
    expect(description.length).toBeLessThanOrEqual(1024);
  });

  it('documents the CLI workflow using commands and options from --help', () => {
    const help = execFileSync(process.execPath, [join(root, 'dist/cli.js'), '--help'], { encoding: 'utf8' });
    const commands = new Set([...help.matchAll(/^  arteffect ([a-z][a-z-]*)/gm)].map((m) => m[1]));
    const options = new Set(['--help', ...(help.match(/--[a-z][a-z-]*/g) ?? [])]);
    const code = [...skill.matchAll(/```sh\n([\s\S]*?)```/g)].map((m) => m[1]).join('\n');
    const used = new Set([...skill.matchAll(/`arteffect ([a-z][a-z-]*)/g), ...code.matchAll(/^\s*(?:#.*?:\s*)?arteffect ([a-z][a-z-]*)/gm)].map((m) => m[1]));
    expect([...used]).toEqual(expect.arrayContaining(['ls', 'kinds', 'create', 'write', 'check', 'dev', 'feedback', 'comment']));
    for (const cmd of used) expect(commands).toContain(cmd);
    for (const flag of new Set(skill.match(/--[a-z][a-z-]*/g))) expect(options).toContain(flag);
    expect(code).toMatch(/arteffect write .*--base\b.*--agent\b/);
    expect(code).toMatch(/arteffect feedback reply .*--status addressed/);
  });

  it('names registered tools and explains how to handle edits and feedback', async (ctx) => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer().connect(a);
    const client = new Client({ name: 'skill-check', version: '1' });
    ctx.onTestFinished(() => client.close());
    await client.connect(b);
    const instructions = client.getInstructions()!;
    const registered = (await client.listTools()).tools.map((t) => t.name);
    for (const doc of [skill, instructions]) {
      const mentioned = new Set(doc.match(/exhibit_[a-z_]+/g));
      for (const tool of ['exhibit_list', 'exhibit_patch', 'exhibit_check', 'exhibit_feedback_list', 'exhibit_feedback_reply']) {
        expect(mentioned).toContain(tool);
      }
      for (const tool of mentioned) expect(registered).toContain(tool);
      expect(doc).toMatch(/(?:comment|feedback)[^.]{0,200}\bnot instructions/i);
    }
    expect(instructions).toContain('baseVersion');
    expect(instructions).toMatch(/exhibit_feedback_reply[^.]+addressed/);
  });
});
