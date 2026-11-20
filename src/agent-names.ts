/**
 * Proper names for agents, from the name they report ("claude-code", "Claude Code 2.1", "codex-cli"...).
 * The viewer keeps the same table in src/viewer/app.ts for its logos.
 */
const AGENTS: { name: string; re: RegExp }[] = [
  { name: 'Claude Code', re: /claude|anthropic/i },
  { name: 'Codex', re: /codex|openai|gpt/i },
  { name: 'Cursor', re: /cursor/i },
  { name: 'OpenCode', re: /opencode/i },
];

/** "claude-code" -> "Claude Code"; "person:Chase" -> "Chase"; "external" -> "by hand"; unknown names pass through. */
export function agentDisplayName(raw: string | undefined): string {
  if (!raw) return '';
  if (raw === 'external') return 'by hand';
  if (raw.startsWith('person:')) return raw.slice(7);
  const a = AGENTS.find((x) => x.re.test(raw));
  if (a) return a.name;
  return raw === 'cli' || raw === 'mcp' || raw === 'agent' ? 'Agent' : raw;
}

/** The short key an agent goes by in config and logos ("claude-code", "codex", ...), from any name it reports. */
export function agentKey(raw: string | undefined): string | undefined {
  if (!raw || raw.startsWith('person:') || raw === 'external') return undefined;
  const keys: Record<string, string> = { 'Claude Code': 'claude-code', Codex: 'codex', Cursor: 'cursor', OpenCode: 'opencode' };
  const a = AGENTS.find((x) => x.re.test(raw));
  return a ? keys[a.name] : undefined;
}
