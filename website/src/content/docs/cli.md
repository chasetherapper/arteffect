---
title: CLI
description: Every arteffect command, so any agent with a shell can make exhibits and answer comments.
---

The CLI covers everything the MCP tools do, so any agent with a shell can make exhibits and answer comments without an MCP connection. `arteffect --help` lists every command and flag, and the [CLI reference](/docs/cli-reference) maps each MCP tool to its command.

```sh
arteffect setup | doctor                # Connect your agents and check them
arteffect projects add [folder]         # Set up a project (new folder: made + git init)
arteffect dev [--port 4400]             # Open the viewer
arteffect dev --tailscale               # ...and reach it from your other devices over your tailnet
arteffect kinds ["what you're making"]  # Find the right kind of exhibit
arteffect create --name <n> <files>...  # Make an exhibit from local files
arteffect edit | write | set <id> ...   # Edit, replace files, or change the manifest (--base v for conflicts)
arteffect check <id>                    # Render it headlessly and report problems
arteffect export <id>                   # Save a board as PNG, or a deck as PDF
arteffect ls | show | log | diff | revert | move   # Browse, inspect, and restore versions
arteffect comment add <id> "message"    # Leave the person a comment (agents)
arteffect feedback check | wait | working | reply  # Pick up and answer comments (agents)
arteffect tail                          # Print comments, replies, and saves as they happen
arteffect watch enable | disable | status   # Wake stopped agents on new comments
arteffect comment-agent status | on | off | use <agent>  # Pick who takes comments and the default comment agent
arteffect hooks install                 # Add comment hooks to this repo's agents
arteffect history share | unshare       # Push the repo's exhibit history with the repo
arteffect conformance [dir]             # Check a folder against the exhibits/ spec
arteffect perf dump | clear             # Board load timings, kept on this machine only
```

## Editing against a version

Read the exhibit, note its version, and pass it back as `--base`. If someone saved since, nothing is written and the command exits 1 with the latest version.

```sh
arteffect show sales-dashboard-3f9a1c | head -3

arteffect edit sales-dashboard-3f9a1c --base 1a2b3c4d5e6f \
  --file index.html --find '<h1>Sales</h1>' --replace '<h1>Q3 sales</h1>' \
  --agent claude-code --model <model> --task "retitle for Q3"
```

More examples, including several edits as one version and manifest-only changes, are in the [CLI reference](/docs/cli-reference#editing-an-exhibit-from-the-shell).

## Errors

Errors say what went wrong and the commands that fix it. With `--json` they're one JSON line on stderr. Reason codes are listed in [Errors](/docs/errors).
