#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { join } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createServer, notifyFeedback, SERVER_VERSION } from './mcp.js';
import { watchFeedback } from './channel.js';
import { findRepoRoot } from './git.js';
import { homeStorePath, STORE_DIR, Workspace } from './workspace.js';
import { announce } from './presence.js';
import { Store } from './store.js';
import { startViewer } from './viewer/server.js';

const HELP = `arteffect ${SERVER_VERSION}: version and review exhibits made by any agent

Usage:
  arteffect init [--repo]            Set up the home store (and this repo's store with --repo)
  arteffect mcp [--repo <path>]      Start the MCP server over stdio
  arteffect dev [--port 4400]        Open the viewer: browse, preview and diff exhibits live
  arteffect ls [query]               List exhibits
  arteffect show <id> [--version v]  Print an exhibit's manifest and files
  arteffect log <id>                 Show an exhibit's versions
  arteffect diff <id> <from> [to]    Diff two versions
  arteffect revert <id> <version>    Restore an earlier version as a new one
  arteffect move <id> --to home|repo Move an exhibit between stores

The repo store is picked up from the current directory's git repo when it has a ${STORE_DIR}/ folder.
Set ARTEFFECT_HOME to move the home store (default ~/${STORE_DIR}).`;

async function main(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      repo: { type: 'string' },
      version: { type: 'string' },
      to: { type: 'string' },
      port: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: false,
  });
  const [cmd, ...rest] = positionals;
  if (!cmd || values.help) return console.log(HELP);

  const repoPath = typeof values.repo === 'string' ? values.repo : await findRepoRoot(process.cwd());

  switch (cmd) {
    case 'init': {
      const withRepo = argv.includes('--repo');
      const root = withRepo ? await findRepoRoot(process.cwd()) : undefined;
      if (withRepo && !root) throw new Error('Not inside a git repository');
      const ws = await Workspace.open({ repoPath: root, createRepoStore: withRepo });
      console.log(`Home store: ${ws.home.root}`);
      if (ws.repo) console.log(`Repo store: ${ws.repo.root} (commit it with your code; its history/ folder is ignored)`);
      console.log(`\nAdd the MCP server to your agent, for example in .mcp.json:\n`);
      console.log(JSON.stringify({ mcpServers: { arteffect: { command: 'npx', args: ['-y', 'arteffect', 'mcp'] } } }, null, 2));
      console.log(`\nClaude Code: claude mcp add arteffect -- npx -y arteffect mcp`);
      return;
    }
    case 'mcp': {
      // A plain stdio connection on the 2025 handshake, not serveStdio: Claude Code only
      // delivers channel events on that era, and serveStdio would accept a 2026 opening.
      const current = createServer({ repoPath, channel: true });
      await current.connect(new StdioServerTransport());
      // Push new comments to the agent while it is connected (MCP resource updates, plus a
      // Claude Code channel event when Claude was started with the arteffect channel).
      const feedbackWs = Workspace.open({ repoPath });
      watchFeedback(() => feedbackWs, (e) => void notifyFeedback(current, e));
      // Let the viewer show that an agent is connected and can take feedback.
      announce(homeStorePath(), { agent: () => current.server.getClientVersion()?.name, repo: repoPath });
      return;
    }
  }

  const ws = await Workspace.open({ repoPath });

  if (cmd === 'dev') {
    const port = typeof values.port === 'string' ? Number(values.port) : 4400;
    const viewer = await startViewer(ws, { port });
    console.log(`arteffect viewer running at ${viewer.url}`);
    console.log(`Exhibits are sandboxed on ${viewer.contentOrigin}. Press Ctrl+C to stop.`);
    return;
  }

  const need = (n: number, usage: string) => {
    if (rest.length < n) throw new Error(`Usage: arteffect ${usage}`);
  };

  switch (cmd) {
    case 'ls': {
      const items = await ws.list({ query: rest[0] });
      if (!items.length) return console.log('No exhibits yet.');
      for (const a of items) console.log(`${a.id.padEnd(40)} ${a.type.padEnd(8)} ${a.store.padEnd(4)} ${a.version.slice(0, 12)}  ${a.name}`);
      return;
    }
    case 'show': {
      need(1, 'show <id> [--version v]');
      const snap = await ws.read(rest[0], typeof values.version === 'string' ? values.version : undefined);
      return console.log(JSON.stringify({ version: snap.version, store: snap.store, manifest: snap.manifest, files: snap.files }, null, 2));
    }
    case 'log': {
      need(1, 'log <id>');
      for (const v of await ws.storeFor(rest[0]).history(rest[0])) {
        const who = [v.agent, v.model].filter(Boolean).join(', ');
        console.log(`${v.version.slice(0, 12)}  ${v.date}  ${v.summary}${who ? `  (${who})` : ''}`);
      }
      return;
    }
    case 'diff': {
      need(2, 'diff <id> <from> [to]');
      return process.stdout.write((await ws.storeFor(rest[0]).diff(rest[0], rest[1], rest[2])) || 'No differences.\n');
    }
    case 'revert': {
      need(2, 'revert <id> <version>');
      const snap = await ws.storeFor(rest[0]).revert(rest[0], rest[1], { agent: 'arteffect-cli' });
      return console.log(`Reverted ${rest[0]}; new version ${snap.version.slice(0, 12)}`);
    }
    case 'move': {
      need(1, 'move <id> --to home|repo');
      const to = values.to;
      if (to !== 'home' && to !== 'repo') throw new Error('Usage: arteffect move <id> --to home|repo');
      if (to === 'repo' && !ws.repo && ws.repoPath) {
        await Store.open(join(ws.repoPath, STORE_DIR), 'repo');
        return main(argv);
      }
      await ws.move(rest[0], to, { agent: 'arteffect-cli' });
      return console.log(`Moved ${rest[0]} to the ${to} store`);
    }
    default:
      throw new Error(`Unknown command "${cmd}"\n\n${HELP}`);
  }
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

