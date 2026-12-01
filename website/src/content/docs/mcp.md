---
title: MCP server
description: The tools and resources arteffect's MCP server gives agents.
---

`arteffect setup` registers the server with your agents. To add it by hand, run it over stdio:

```sh
arteffect mcp [--repo <path>]
```

The server targets the 2026-07-28 MCP spec via the v2 TypeScript SDK, and still serves 2025-era clients. Every tool has a [CLI equivalent](/docs/cli-reference).

## Tools

| Tool | What it does |
| --- | --- |
| `exhibit_kinds` | Look up what to make, by plain description |
| `exhibit_create` | Create an exhibit from a name and its files |
| `exhibit_patch` | Find-and-replace edits, file writes, deletes or manifest changes as one new version (pass `baseVersion` for conflict detection) |
| `exhibit_read` | Read the manifest and files at the latest or any version |
| `exhibit_check` | Render it headlessly and get back problems and screenshots |
| `exhibit_list` | Search across both stores |
| `exhibit_history` | List versions with agent, model and task |
| `exhibit_diff` | Unified diff between versions |
| `exhibit_revert` | Restore an earlier version as a new version |
| `exhibit_move` | Move an exhibit between the home store and the repo |
| `exhibit_comment` | Leave a comment for the person: a question, a proposal with an exact edit, or a request for sign-off |
| `exhibit_board` | Plan and land new artboards a comment asked for |
| `exhibit_feedback_list` | List open comment threads |
| `exhibit_feedback_working` | Show the person you're working on a thread, with a short note |
| `exhibit_feedback_reply` | Reply to a thread or mark it addressed or resolved |

## Resources

| Resource | Contents |
| --- | --- |
| `arteffect://exhibit/{id}` | One exhibit |
| `arteffect://feedback` | Open feedback; subscribed clients are notified when it changes |
| `arteffect://kinds/{id}` | One kind guide |

## Errors

Failures carry a stable `reason` an agent can branch on, and `next`, the ways out. See [Errors](/docs/errors).
