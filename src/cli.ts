#!/usr/bin/env node
import { keepRunning } from './keep-running.js';
import { parseArgs } from 'node:util';
import { agentDisplayName, agentKey } from './agent-names.js';
import { commentAgentOn, commentSettings, setCommentSettings } from './comment-agent.js';
import { refreshStatusHooks } from './setup.js';
import { buildInfo } from './health.js';
import { profilesCommand } from './profiles-cli.js';
import { projectsCommand } from './projects-cli.js';
import { EXPERIMENT_STAGES, EXPERIMENTS, listExperiments, setExperiment } from './experiments.js';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { SERVER_VERSION } from './version.js';
import { watchFeedback } from './channel.js';
import { findRepoRoot } from './git.js';
import { homeStorePath, STORE_DIR, Workspace } from './workspace.js';
import { clearPerf, formatPerf, perfLogPath, readPerf } from './perf.js';
import { announce } from './presence.js';
import { detectAgent } from './routing.js';
import { HISTORY_REF, REPO_README } from './store.js';
import { migrateRepo, share, shareStatus, unshare } from './repo-history.js';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { FORWARDED_PROTOCOL, removeStateFile, writeStateFile } from './remote-viewer.js';
import { tailscaleBinary } from './tailscale.js';
import { readConfig } from './config.js';
import { DEFAULT_RESUME, readWatchConfig, setExhibitWatch, setWatch, startWatcher, watchActive, watchStatus } from './watch.js';
import { addComment, checkType, listFeedback, ThreadNotFoundError, updateThread } from './comments.js';
import { ArteffectError, closest, describeError, exitCodeFor, EXIT, formatError, step, usage } from './errors.js';
import { claimFeedback, isFor, noteRepo, personMessageIds, releaseFeedback, renewLease } from './delivery.js';
import { formatThread, tagOf } from './thread-text.js';
import { matchExisting } from './paths.js';
import { eventFilter, eventSources, formatEvent, tail } from './tail.js';
import { EventReader, formatCursor, parseCursor, waitForEvent } from './events.js';
import { markWorking } from './activity.js';
import { formatNotes, saveNotes, type NoteOp } from './notes.js';
import { formatImages, saveImages, type ImageOp } from './images.js';
import { failFrame, focusFrame, formatPlan, frameReady, listPlans, postPlan, stopPlan, type Plan } from './plans.js';
import { FORMATS, KIND_INFO, resolveFormat } from './kinds.js';
import { GUIDES, KIND_ENTRIES, catalogOverview, formatEntry, formatSearch, lookupEntry, searchCatalog } from './catalog.js';
import { DEFAULT_ENTRY, ExhibitTypeSchema, decodeFile, describeFiles, parseCanvas, slugify, textOf, type FileContent, type Provenance } from './manifest.js';
import {
  cliHandEdits,
  editsFromArgs,
  findByIdempotencyKey,
  idForKey,
  listFilterFrom,
  manifestFrom,
  parseEditsJson,
  patchWithNotice,
  provenanceFrom,
} from './cli-exhibits.js';
import {
  cliCommand,
  daemonBinToAdopt,
  handoverText,
  heldText,
  INSTALL_TARGETS,
  installHooks,
  parseAgent,
  parseHookInput,
  checkHook,
  queueIntoCodex,
  stopHook,
  wakeHook,
  type InstallTarget,
} from './hooks.js';

// Loaded when a command needs them, not at startup: every `arteffect hook ...` an agent runs
// (each turn, each tool call) pays for whatever this file imports up top. The MCP server, the
// viewer, the browser checks and esbuild are most of that (test/cli-startup.test.ts keeps them out).
const lazy = {
  mcp: () => import('./mcp.js'),
  stdio: () => import('@modelcontextprotocol/server/stdio'),
  viewer: () => import('./viewer/server.js'),
  setup: () => import('./setup-cli.js'),
  runner: () => import('./comment-runner.js'),
  build: () => import('./build.js'),
  exports: () => import('./export.js'),
  check: () => import('./check.js'),
  conformance: () => import('./conformance.js'),
  react: () => import('./react.js'),
};

const HELP = `arteffect ${SERVER_VERSION}: version and review exhibits made by any agent

Start here:
  arteffect setup [--yes] [--agent <id>] [--remove] [--json] [--watch]
                                     Pick where exhibits live, connect the agents on this machine
                                     (MCP server + hooks), and check that they work
  arteffect doctor [--fix [<id>]] [--json]
                                     Check each agent's tools, hooks and arteffect build, with a
                                     one-line fix for each problem; --fix runs them

What to make:
  arteffect kinds ["what you're making"] [--json]
                                     List exhibit kinds and guides, or find the best fit for a description
  arteffect kinds show <id> [--json] Print one guide or kind in full: when to use it, files, rules, example

Usage:
  arteffect init [--repo]            Set up the home store (and this repo's exhibits/ folder with --repo)
  arteffect mcp [--repo <path>]      Start the MCP server over stdio
  arteffect dev [--port 4400]        Open the viewer: browse, preview and diff exhibits live
  arteffect dev --tailscale [--allow login]...
                                     Also serve it over HTTPS at this computer's tailnet name (tailscale serve),
                                     for your own tailnet login only unless --allow (or "tailscale": {"allow": [...]}
                                     in the config) names others. Stopping the viewer stops the serve.
                                     Settings > Sharing turns it on and off while the viewer runs
  arteffect dev --forwarded [--port 0] [--state-file f]
                                     A viewer on one port for the desktop app on another computer, through an SSH forward
  arteffect whats-new [version] [--json]
                                     What changed in this release (or another): the notes the desktop app shows after an update
  arteffect self [--json]            This build: version, commit, and whether npm's arteffect is the same
  arteffect self pack [--out dir] [--json]
                                     Pack this build as an npm tarball, to install on another computer
  arteffect ls [query] [--tag t] [--kind page|picture|3d|board] [--type t] [--store home|repo]
                                     List exhibits, newest first
  arteffect show <id> [--version v] [--out dir]
                                     Print an exhibit's manifest and files, or write its files to a folder
  arteffect create --name <n> <file|dir>... [--type t] [--entry f] [--source f] [--store home|repo] [--summary s]
                   [--description d] [--tag t]... [--network host]... [--data name=path]... [--data-sources f.json]
                   [--idempotency-key k]
                                     Make an exhibit from local files (a folder adds its files). --source names
                                     the script a CAD model is built from; the model is built if it's missing.
                                     A retried create with the same --idempotency-key returns the first exhibit
  arteffect new title <key> "<title>"  Give a new exhibit someone asked for in the viewer a short title to show while you make it
  arteffect new done <key>             Say a new exhibit someone asked for in the viewer is finished (its key is in the request)
  arteffect build <id> [--source f] [--python p] [--summary s]
                                     Re-run a CAD exhibit's source script (CadQuery .py or OpenSCAD .scad) and
                                     save the model it exports as a new version
  arteffect write <id> <file|dir>... [--delete path] [--base v] [--summary s]
                                     Save local files into an exhibit as a new version (a CAD model's
                                     changed source script is rebuilt into the same version). --base is
                                     the version you edited (from show): if it changed since, nothing is saved
  arteffect edit <id> --file <path> --find <old> --replace <new> [--replace-all] [--find .. --replace ..]...
                 [--edits edits.json|-] [--base v] [--summary s]
                                     Exact find-and-replace edits, all saved as one version. Each --find must
                                     match once unless --replace-all follows its --replace. --file carries on
                                     to later pairs; --edits reads [{path, oldText, newText, replaceAll}] (- is stdin)
  arteffect set <id> [--name n] [--description d] [--tag t]... [--entry f] [--source f] [--network host]...
                [--data name=path]... [--data-sources f.json] [--base v] [--summary s]
                                     Change an exhibit's manifest. --tag, --network and --data replace the whole
                                     list; pass one empty value (--tag "") to clear it
  arteffect export <id> [--board b | --page p] [--scale 2] [--out file.png]
                                     Save a canvas exhibit's artboard, or a whole page of them, as a PNG;
                                     a deck as a PDF, one page per slide
                                     (uses Chrome, Chromium, Edge or Brave on this machine; or $ARTEFFECT_BROWSER)
  arteffect check <id> [--width 1280,390] [--board b | --page p] [--version v] [--out dir] [--json]
                                     Render an exhibit in a headless browser the way the viewer shows it and
                                     report script errors, missing files, blocked loads, blank pages and
                                     sideways overflow, with a screenshot of each view. Run it before showing
                                     the exhibit to anyone. Exits 1 when there are problems to fix
  arteffect conformance [dir|comments.json] [--json]
                                     Check a repo, store, exhibits/ folder or comment threads file against
                                     the exhibits/ format (docs/exhibits-folder.md): manifests, kinds,
                                     comment threads and history. Exits 1 when it doesn't conform
  arteffect log <id> [--limit n]     Show an exhibit's versions, with agent and model
  arteffect diff <id> <from> [to]    Diff two versions
  arteffect revert <id> <version>    Restore an earlier version as a new one
  arteffect move <id> --to home|repo Move an exhibit between the home store and this repo's exhibits/ folder

Repo history (every save and comment, on refs/exhibits/history in the repo):
  arteffect history status [--remote origin]
                                     Show whether this repo's exhibit history is shared, and how far apart
  arteffect history share [--remote origin]
                                     Push and fetch it with the repo (local until you do this)
  arteffect history unshare [--remote origin]
                                     Stop pushing and fetching it
  arteffect history export [id]      Write comments to exhibits/.comments/ so they travel with the branch
                                     (automatic in cloud and CI sessions, which can't push the history ref)
  arteffect migrate                  Move this repo's old .arteffect/ store to exhibits/ (history kept)

Feedback (comments people leave in the viewer):
  arteffect feedback [list] [--status open|addressed|resolved|all] [--id <exhibit>]
                                     List comment threads (default: open)
  arteffect feedback check [--all]   Print this project's comments no agent has picked up yet, and mark them
                                     picked up (--all: every project's)
  arteffect feedback wait [--timeout 540] [--all]
                                     Wait until someone comments, then print it (seconds; 0 waits forever;
                                     exits 1 if no one does in time)
  arteffect feedback wait --after <cursor> [--id <exhibit>] [--by person|agent|any] [--type <event>] [--timeout 540] [--json]
                                     Print the first event after the cursor (default: by a person) and the
                                     cursor to pass next time, so nothing between two calls is missed
                                     (exits 1 with the cursor reached if nothing matches in time)
  arteffect feedback working <id> <thread> ["what you are doing"] [--agent name] [--epoch n]
                                     Show the person you're on it (a heartbeat: repeat every minute or two;
                                     it also keeps the hand-over yours, which otherwise runs out in 15 minutes)
  arteffect feedback reply <id> <thread> [message] [--status addressed] [--agent name] [--after-message <message id>] [--epoch n]
                                     Reply to a thread and/or change its status

Event log (comments, replies, status changes, saves and decisions, in order):
  arteffect tail [--id <exhibit>] [--by person|agent] [--type <event>[,<event>]] [--after <cursor>] [--json]
                                     Print events as they happen until Ctrl-C (from --after, else from now).
                                     Types: comment.posted, comment.replied, thread.status, exhibit.saved,
                                     proposal.decided. Each line ends with the cursor that resumes after it
  arteffect tail --cursor            Print the cursor for "now" and exit

Load timings (kept on this machine; nothing is sent anywhere):
  arteffect perf dump [--limit 20] [--json]
                                     Print how long the viewer took to load each Board you opened:
                                     fetch, first and last artboard, and the slowest artboards
  arteffect perf clear               Delete the recorded timings

Agent comments (the person approves, rejects or replies in the viewer):
  arteffect comment add <id> "message" [--type question|fix|proposal|approve|data-change]
                        [--severity low|medium|high] [--target "what it is about"]
                        [--selector <css>] [--file <path>] [--page <id> --board <id>] [--x 0.5 --y 0.2]
                        [--agent name]
                        [--file <path> --find <old text> --replace <new text> [--replace-all]]
                                     Leave a comment; with --find/--replace it proposes that exact edit
                                     to --file, which the person can approve as a new version. --x/--y pin it
                                     to a point (fractions of the artboard or page). In a cloud or CI session
                                     the comment is also written to exhibits/.comments/: commit and push it.
                                     --at x,y [--near <artboard>] pins it to empty canvas space instead

New artboards (when someone comments on empty canvas space asking for them):
  arteffect board plan <id> [--thread t] [--page p] (--near <artboard> --count n [--size WxH] [--name "Variation {n}"]
                       | --frames frames.json) [--summary s] [--note "few words"] [--agent name]
                                     Show placeholder frames at their final size before drafting. --near lays
                                     them out in free space below that artboard; frames.json is
                                     [{id, name, x, y, width, height}]. Run it again on the thread to change the plan
  arteffect board focus <id> [frame] [--note "Switching to phone size"]
                                     Move your cursor to the frame you're on (also tells the viewer you're alive)
  arteffect board ready <id> <frame> --file <local.html | path in the exhibit> [--name n] [--summary s]
                                     Land a frame: save its board and add it to the canvas at the planned place.
                                     Land each one as soon as it's done. The plan closes when all have landed
  arteffect board fail <id> <frame> "why"
                                     Mark a frame that couldn't be made, in one sentence a person can act on
  arteffect board show <id> [--all] [--json]
                                     List open plans (--all: finished and stopped ones too)
  arteffect board stop <id> [--thread t]
                                     Stop a plan: frames still drafting go, landed ones stay
  arteffect board notes <id> [--page p] [--json]
                                     List the sticky notes on a Board
  arteffect board note <id> "text" [--page p] [--board b] [--at x,y] [--color c] [--width n]
                                     Leave a sticky note (stuck to --board b; colors butter, peach, rose, sage, sky, lilac)
  arteffect board note <id> --edit <note> ["text"] [--board b|none] [--at x,y] [--color c]
  arteffect board note <id> <note> --remove
                                     Change or remove a note. Notes never wake an agent; comments do
  arteffect board images <id> [--page p] [--json]
                                     List the pictures (screenshots, references) on a Board, with their file paths
  arteffect board image <id> <file.png> [--page p] [--at x,y] [--width n] [--name "..."]
                                     Put a picture on a Board (PNG, JPEG, GIF or WebP; copied into the exhibit's images/)
  arteffect board image <id> --edit <image> [--at x,y] [--width n] [--name "..."]
  arteffect board image <id> <image> --remove
                                     Move, resize, rename or remove a picture

Live boards (artboards showing this repo's running dev server):
  arteffect live new --at <route | "the page in words"> [--size desktop,tablet,narrow] [--name "..."] [--url http://localhost:5173 --start "npm run dev"]
                                     Make a live board of a page, or open the one already there for that route.
                                     The dev server comes from package.json unless given. A page in words opens
                                     at / and prints how to find it: work out the route, then live save it
  arteffect live save <id> --path <route> [--step "button text"]... [--board b]
                                     Where the board opens, and the clicks (a tab, a dialog) replayed after load
  arteffect live check <id> [--board b] [--out file.png]
                                     Open the page in a headless browser, replay the clicks, say how each went,
                                     and save a picture to look at
  arteffect live ls                  The live boards in this repo

Agent hooks (comments reach the agent on their own):
  arteffect hooks install [--agent claude-code|codex|cursor|opencode|agents-md|all] [--user] [--remove]
                                     Add arteffect's hooks to an agent's config (default: all, in this repo)
  arteffect hook stop|check|wake --agent <agent>
                                     Run as a hook: reads the agent's hook input on stdin

Waking stopped agents (off by default):
  arteffect watch enable [--agent <agent> --command "<resume command>"]
                                     When someone comments and no agent on that project is running, resume the
                                     last session that took comments on the exhibit. Defaults:
                                       claude-code: claude --resume {session} -p {prompt}
                                       codex:       codex exec resume {session} {prompt}
                                       opencode:    opencode run -s {session} {prompt}
                                     The model and effort picked in the viewer's Settings are added as the agent's flags
                                     The viewer (arteffect dev, the desktop app) watches while it is open
  arteffect watch enable|disable --exhibit <id>
                                     Watch one exhibit (or leave one out), like the viewer's Wake on new comments switch
  arteffect watch disable            Turn it off
  arteffect watch status [--json]    Show the resume commands and what the watcher last did
  arteffect watch                    Watch in this terminal instead of the viewer

The comment agent (comments go to an agent of their own, in the desktop app's workbench):
  arteffect comment-agent status     Who takes comments and which agent the comment agent runs
  arteffect comment-agent on|off     On (default): comments that name no agent go to the comment agent while
                                     the desktop app is open. Off: any running agent may take them, as before
  arteffect comment-agent use <agent>
                                     The agent it runs: claude-code (default) or codex
  arteffect comment-agent [--folder <path> | --loose]
                                     What a comment shell runs; the desktop app starts one per project

Projects (the repos in the library; also in the viewer's Settings > Projects):
  arteffect projects [--json]        List them, with each one's name, folder and look
  arteffect projects add [folder] [settings] [--git-init]
                                     Set up a project (default: this folder): makes the folder and runs git init
                                     if it's new, adds its exhibits/ folder, and puts it in the library before its
                                     first exhibit. --git-init also runs git init in a folder that isn't a repo yet
  arteffect projects set <folder> [settings]
                                     Change its settings; an empty value (or default) goes back to the default.
                                     Settings: --name n, --icon i, --hue h (its look), --url http://localhost:<port>
                                     --start cmd (the dev server live boards show), --hide|--show (in the switcher),
                                     --comments-on-branch on|off|default, --agent claude-code|codex --profile <dir>
  arteffect projects remove <folder> Take it out of the library. Its exhibits stay in the repo
  arteffect projects icons           The icons and hues a project can have

Agent profiles (which account each agent uses per folder; also in the viewer's Settings > Agents):
  arteffect profiles [--json]        List the folder rules and live sessions, flagging any on the wrong profile
  arteffect profiles set <folder> --agent claude-code|codex --profile <dir>
                                     Use that profile (e.g. ~/.claude-acme) for the folder and everything under it:
                                     wakes, Reconnect and new sessions start on it, and comments there go only to it
  arteffect profiles unset <folder> [--agent <agent>]
                                     Remove the rule (or one agent's profile from it)
  arteffect profiles mode hold|warn  A session on another profile gets no comments there (hold, the default) or only a warning

Experimental features (off by default; also in the viewer's Settings > Experimental):
  arteffect experiments [--json]     List them, with whether each is on
  arteffect experiments on|off <id>  Turn one on or off for this computer

Inside a git repo, new exhibits go to its exhibits/ folder (docs/exhibits-folder.md); elsewhere, to the home store.
Set "defaultStore": "home" in ~/.config/arteffect/config.json to keep them home unless --store repo is passed.
The home store is ~/${STORE_DIR}, or what setup saved in ~/.config/arteffect/config.json; ARTEFFECT_HOME overrides both.
--base <version> on write, edit and set refuses the save if the exhibit changed since that version.
Add --agent <name> (and --model, --task) to create, write, edit, set, revert, move and reply to credit the change to your agent.
Errors: exit 1 failed, 2 misuse, 130 Ctrl-C. Add --json for one JSON line on stderr: {status, reason, message, next}.`;

const OPTIONS = {
  repo: { type: 'string' },
  version: { type: 'string' },
  to: { type: 'string' },
  port: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  out: { type: 'string' },
  name: { type: 'string' },
  type: { type: 'string' },
  store: { type: 'string' },
  summary: { type: 'string' },
  description: { type: 'string' },
  delete: { type: 'string', multiple: true },
  status: { type: 'string' },
  id: { type: 'string' },
  timeout: { type: 'string' },
  agent: { type: 'string' },
  profile: { type: 'string' },
  user: { type: 'boolean' },
  remove: { type: 'boolean' },
  command: { type: 'string' },
  entry: { type: 'string' },
  source: { type: 'string' },
  python: { type: 'string' },
  all: { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  json: { type: 'boolean' },
  fix: { type: 'boolean' },
  home: { type: 'string' },
  page: { type: 'string' },
  board: { type: 'string' },
  scale: { type: 'string' },
  width: { type: 'string' },
  remote: { type: 'string' },
  severity: { type: 'string' },
  target: { type: 'string' },
  selector: { type: 'string' },
  x: { type: 'string' },
  y: { type: 'string' },
  at: { type: 'string' },
  near: { type: 'string' },
  color: { type: 'string' },
  edit: { type: 'string' },
  count: { type: 'string' },
  size: { type: 'string' },
  frames: { type: 'string' },
  thread: { type: 'string' },
  note: { type: 'string' },
  focus: { type: 'string' },
  file: { type: 'string' },
  find: { type: 'string' },
  replace: { type: 'string' },
  'replace-all': { type: 'boolean' },
  'after-message': { type: 'string' },
  epoch: { type: 'string' },
  tag: { type: 'string', multiple: true },
  kind: { type: 'string' },
  network: { type: 'string', multiple: true },
  data: { type: 'string', multiple: true },
  'data-sources': { type: 'string' },
  model: { type: 'string' },
  task: { type: 'string' },
  'idempotency-key': { type: 'string' },
  base: { type: 'string' },
  edits: { type: 'string' },
  limit: { type: 'string' },
  watch: { type: 'boolean' },
  exhibit: { type: 'string' },
  after: { type: 'string' },
  by: { type: 'string' },
  cursor: { type: 'boolean' },
  tailscale: { type: 'boolean' },
  allow: { type: 'string', multiple: true },
  folder: { type: 'string' },
  loose: { type: 'boolean' },
  forwarded: { type: 'boolean' },
  'state-file': { type: 'string' },
  step: { type: 'string', multiple: true },
  path: { type: 'string' },
  url: { type: 'string' },
  start: { type: 'string' },
  icon: { type: 'string' },
  hue: { type: 'string' },
  hide: { type: 'boolean' },
  show: { type: 'boolean' },
  'git-init': { type: 'boolean' },
  'comments-on-branch': { type: 'string' },
} as const satisfies NonNullable<Parameters<typeof parseArgs>[0]>['options'];

async function main(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: OPTIONS,
    strict: false,
  });
  const [cmd, ...rest] = positionals;
  if (!cmd || values.help) return console.log(HELP);

  const str = (k: keyof typeof values) => (typeof values[k] === 'string' ? (values[k] as string) : undefined);
  // Hooks read the agent's JSON on stdin and must answer in that agent's format, fast:
  // they run before anything here asks git where the repo is (the hook's input says).
  if (cmd === 'hook') {
    const event = rest[0];
    const agent = parseAgent(str('agent'));
    const input = parseHookInput(await readStdin());
    if (event === 'stop') return void process.stdout.write((await stopHook(agent, input)) + '\n');
    if (event === 'check') return void process.stdout.write(await checkHook(agent, input));
    if (event === 'wake') {
      if (agent !== 'claude-code' && agent !== 'codex') throw usage('hook wake is for Claude Code and Codex');
      const h = await wakeHook(agent, input, { timeoutMs: seconds(str('timeout'), 86_340) * 1000 });
      if (!h) return;
      const text = handoverText(h);
      if (agent === 'codex') {
        // Codex background hooks can't start a turn; queue the comments into the thread.
        const thread = input.session_id;
        if (!thread || !(await queueIntoCodex(thread, text))) await releaseFeedback(h.ids);
        return;
      }
      // Exit code 2 from an asyncRewake hook wakes Claude, with stderr as the message.
      process.stderr.write(text + '\n');
      process.exit(2);
    }
    throw usage('Usage: arteffect hook stop|check|wake --agent <agent>');
  }

  // Outside a git repo, the current folder stands in for the project (it routes comments).
  const repoPath = str('repo') ?? (await findRepoRoot(process.cwd())) ?? process.cwd();


  if (cmd === 'setup') return (await lazy.setup()).runSetup({ yes: !!values.yes, agent: str('agent'), remove: !!values.remove, json: !!values.json, home: str('home'), watch: !!values.watch });
  if (cmd === 'comment-agent') return commentAgentCommand(rest, { folder: values.loose ? '' : resolve(str('folder') ?? repoPath), json: !!values.json });
  if (cmd === 'watch' && rest[0]) return watchCommand(rest[0], { agent: str('agent'), command: str('command'), json: !!values.json, exhibit: str('exhibit') });
  if (cmd === 'doctor') {
    if (!(await (await lazy.setup()).runDoctor({ fix: values.fix ? (rest[0] ?? true) : undefined, json: !!values.json }))) process.exitCode = 1;
    return;
  }
  if (cmd === 'projects') return projectsCommand(rest, { name: str('name'), icon: str('icon'), hue: str('hue'), url: str('url'), start: str('start'), hide: !!values.hide, show: !!values.show, gitInit: !!values['git-init'], commentsOnBranch: str('comments-on-branch'), agent: str('agent'), profile: str('profile'), port: str('port'), json: !!values.json });
  if (cmd === 'profiles') return profilesCommand(rest, { agent: str('agent'), profile: str('profile'), json: !!values.json });
  if (cmd === 'experiments') {
    const [act, id] = rest;
    if (act && act !== 'on' && act !== 'off') throw usage('Usage: arteffect experiments [on|off <id>] [--json]');
    if (act && !id) throw usage(`Usage: arteffect experiments ${act} <id>. Ids: ${EXPERIMENTS.map((e) => e.id).join(', ')}`);
    const list = act ? setExperiment(id, act === 'on') : listExperiments();
    if (values.json) return console.log(JSON.stringify(list, null, 2));
    for (const e of list) console.log(`${e.on ? 'on ' : 'off'}  ${e.id.padEnd(16)} ${e.name} (${EXPERIMENT_STAGES[e.stage]})`);
    if (!act) console.log('\nTurn one on with: arteffect experiments on <id>');
    return;
  }
  if (cmd === 'version' || cmd === '--version') return console.log(values.json ? JSON.stringify(buildInfo()) : SERVER_VERSION);
  if (cmd === 'whats-new') {
    const { compareVersions, listReleases, readRelease, terminalText } = await import('./releases.js');
    const want = rest[0] ?? SERVER_VERSION;
    // A build between releases has no notes of its own: the newest release before it.
    const r = readRelease(want) ?? (rest[0] ? null : readRelease(listReleases().find((v) => compareVersions(v, want) <= 0) ?? listReleases()[0] ?? ''));
    if (!r) throw usage(rest[0] ? `No release notes for ${rest[0]}. Releases with notes: ${listReleases().join(', ') || 'none'}` : 'This build has no release notes');
    return console.log(values.json ? JSON.stringify(r, null, 2) : terminalText(r, process.stdout.isTTY === true));
  }
  if (cmd === 'self') {
    // This build as a package for another computer (remote exhibits, TTY7 D83-D86).
    const { packSelf, selfWithNpm } = await import('./self-package.js');
    if (rest[0] === 'pack') {
      const packed = await packSelf(str('out'));
      return console.log(values.json ? JSON.stringify(packed) : `${packed.file}\n  ${packed.size} bytes, sha256 ${packed.sha256}`);
    }
    const info = await selfWithNpm();
    if (values.json) return console.log(JSON.stringify(info));
    return console.log(`arteffect ${info.version}${info.commit ? ` (${info.commit.slice(0, 7)})` : ''}, forwarded viewer protocol ${info.forwarded}\n  ${info.checkout ? 'source build' : 'installed'} at ${info.root}\n  ${info.npm?.note ?? ''}`);
  }
  if (cmd === 'conformance') {
    // Reads files and git only: no store is opened or created.
    const report = await (await lazy.conformance()).checkConformance(rest[0] ?? '.');
    console.log(values.json ? JSON.stringify(report, null, 2) : (await lazy.conformance()).formatConformance(report));
    if (!report.ok) process.exitCode = 1;
    return;
  }
  if (cmd === 'kinds') {
    // The catalog needs no store: agents look things up before anything exists.
    if (rest[0] === 'show') {
      if (!rest[1]) throw usage('Usage: arteffect kinds show <id>');
      const entry = lookupEntry(rest[1]);
      if (!entry) throw usage(`No catalog entry "${rest[1]}"`, [step(['kinds'], 'to list every kind and guide'), step(['kinds', rest[1]], 'to search the catalog for it')]);
      return console.log(values.json ? JSON.stringify(entry, null, 2) : formatEntry(entry));
    }
    if (rest.length) {
      const query = rest.join(' ');
      const hits = searchCatalog(query);
      return console.log(values.json ? JSON.stringify({ query, hits }, null, 2) : formatSearch(query, hits));
    }
    return console.log(values.json ? JSON.stringify({ kinds: KIND_ENTRIES, guides: GUIDES }, null, 2) : catalogOverview());
  }

  if (cmd === 'hooks') {
    if (rest[0] !== 'install') throw usage('Usage: arteffect hooks install [--agent claude-code|codex|cursor|opencode|agents-md|all] [--user] [--remove]');
    const which = str('agent') ?? 'all';
    const targets: InstallTarget[] =
      which === 'all' ? (values.user ? INSTALL_TARGETS.filter((t) => t !== 'agents-md') : INSTALL_TARGETS) : [which === 'claude' ? 'claude-code' : (which as InstallTarget)];
    for (const t of targets) if (!INSTALL_TARGETS.includes(t)) throw usage(`--agent must be one of ${INSTALL_TARGETS.join(', ')} or all`);
    const project = repoPath ?? process.cwd();
    for (const t of targets) {
      const r = await installHooks(t, { project, user: !!values.user, command: str('command'), remove: !!values.remove });
      const what = values.remove ? (r.changed ? 'removed from' : 'not in') : r.changed ? 'added to' : 'already in';
      console.log(`${t.padEnd(12)} ${what} ${r.file}`);
      if (r.note) console.log(`${''.padEnd(12)} ${r.note}`);
    }
    if (!values.remove) console.log(`\nHooks run: ${str('command') ?? cliCommand()}`);
    return;
  }

  switch (cmd) {
    case 'init': {
      const withRepo = argv.includes('--repo');
      const root = withRepo ? await findRepoRoot(process.cwd()) : undefined;
      if (withRepo && !root) throw new Error('Not inside a git repository');
      const ws = await Workspace.open({ repoPath: root });
      console.log(`Home store: ${ws.home.root}`);
      if (ws.repo?.layout === 'repo') {
        await mkdir(ws.repo.exhibitsDir, { recursive: true });
        const readme = join(ws.repo.exhibitsDir, 'README.md');
        if (!existsSync(readme)) await writeFile(readme, REPO_README);
        console.log(`Repo exhibits: ${ws.repo.exhibitsDir} (commit it with your code; per-save history goes on ${HISTORY_REF})`);
      } else if (ws.repo) {
        console.log(`Repo store: ${ws.repo.root} (made before the exhibits/ folder standard; run "arteffect migrate" to move it)`);
      }
      console.log(`\nAdd the MCP server to your agent, for example in .mcp.json:\n`);
      console.log(JSON.stringify({ mcpServers: { arteffect: { command: 'npx', args: ['-y', 'arteffect', 'mcp'] } } }, null, 2));
      console.log(`\nClaude Code: claude mcp add arteffect -- npx -y arteffect mcp`);
      console.log(`\nSo agents get people's comments on their own: arteffect hooks install`);
      return;
    }
    case 'mcp': {
      // A plain stdio connection on the 2025 handshake, not serveStdio: Claude Code only
      // delivers channel events on that era, and serveStdio would accept a 2026 opening.
      const [{ createServer, notifyFeedback }, { StdioServerTransport }] = await Promise.all([lazy.mcp(), lazy.stdio()]);
      const current = createServer({ repoPath, channel: true });
      await current.connect(new StdioServerTransport());
      // Push new comments to the agent while it is connected (MCP resource updates, plus a
      // Claude Code channel event when Claude was started with the arteffect channel).
      // The push is best effort: the server can't tell whether the client shows channel
      // events, so it never marks a comment delivered. Hooks and `feedback check` do that.
      const feedbackWs = Workspace.open({ repoPath });
      // Only comments routed to this agent (its @mention, or it owns the exhibit) are pushed.
      const me = () => ({ agent: current.server.getClientVersion()?.name ?? 'mcp' });
      watchFeedback(() => feedbackWs, (e) => void feedbackWs.then((w) => isFor(w, me(), e.thread.id)).then((mine) => (mine ? notifyFeedback(current, e) : undefined), () => {}));
      // Let the viewer show that an agent is connected and can take feedback.
      announce(homeStorePath(), { agent: () => current.server.getClientVersion()?.name, repo: repoPath });
      return;
    }
  }

  if (cmd === 'perf') {
    const [sub] = rest;
    const home = homeStorePath();
    if (sub === 'clear') return (clearPerf(home), console.log('Cleared the load timings.'));
    if (sub !== 'dump' && sub !== undefined) throw usage('Usage: arteffect perf dump [--limit n] [--json] | arteffect perf clear');
    const limit = str('limit') ? Number(str('limit')) : 20;
    if (!Number.isInteger(limit) || limit < 1) throw usage('--limit takes a whole number, 1 or more');
    const records = readPerf(home).slice(-limit);
    if (values.json) return console.log(JSON.stringify(records, null, 2));
    console.log(formatPerf(records));
    return console.log(`\n(${perfLogPath(home)})`);
  }

  const ws = await Workspace.open({ repoPath });

  if (cmd === 'dev' && values.forwarded) {
    // Remote exhibits (TTY7 D75, D76): the desktop app on another computer started this in a
    // pane of the session server here and reaches it through an SSH port forward. One port,
    // no tailnet, no new hooks; where it listens goes in --state-file, which the app reads.
    // With no app on this machine, the session server here is what status hooks run (D98):
    // it's recorded, and status hooks already installed on a binary that's gone follow it.
    const adopt = daemonBinToAdopt();
    if (adopt) for (const id of await refreshStatusHooks(adopt).catch(() => [])) console.log(`Pointed ${id}'s status hooks at ${adopt}.`);
    const port = typeof values.port === 'string' ? Number(values.port) : 0;
    const stateFile = typeof values['state-file'] === 'string' ? values['state-file'] : undefined;
    const viewer = await (await lazy.viewer()).startViewer(ws, { port, forwarded: true });
    const build = buildInfo();
    const state = { pid: process.pid, port: viewer.appPort, version: SERVER_VERSION, forwarded: FORWARDED_PROTOCOL, commit: build.commit, committedAt: build.committedAt, startedAt: new Date().toISOString() };
    if (stateFile) await writeStateFile(stateFile, state);
    keepRunning('viewer');
    console.log(`arteffect viewer running at ${viewer.url} (for a forwarded port; content at ${viewer.contentOrigin})`);
    const stop = () => {
      if (stateFile) removeStateFile(stateFile, process.pid);
      process.exit(0);
    };
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(sig, stop);
    return;
  }

  if (cmd === 'dev') {
    const port = typeof values.port === 'string' ? Number(values.port) : 4400;
    // --tailscale: also reach it from the person's other devices, at this computer's tailnet name.
    // Settings > Sharing does the same while it runs, and remembers it for the next start.
    if (values.tailscale && !tailscaleBinary()) throw new Error('The Tailscale CLI was not found. Install Tailscale (https://tailscale.com/download), then try again.');
    for (const id of await refreshStatusHooks().catch(() => [])) console.log(`Pointed ${id}'s status hooks at this app's session binary.`);
    const viewer = await (await lazy.viewer()).startViewer(ws, { port, tailscale: { share: !!values.tailscale, allow: (values.allow as string[] | undefined) ?? [] } });
    keepRunning('viewer');
    console.log(`arteffect viewer running at ${viewer.url}`);
    console.log(`Exhibits are sandboxed on ${viewer.contentOrigin}. Press Ctrl+C to stop.`);
    const s = viewer.share?.status();
    if (s?.state === 'on') console.log(`On your tailnet at ${s.url}, for ${s.allow!.join(', ')} only.`);
    else if (s?.state === 'error') {
      if (values.tailscale) throw new Error(s.error + (s.link ? ` ${s.link}` : ''));
      console.error(`Not on your tailnet: ${s.error}${s.link ? ` ${s.link}` : ''}`);
    }
    // Stopping the viewer takes it off the tailnet, and takes back what it told other processes:
    // that it holds the comment watch, that a workbench is open, which shells it has. Left
    // behind, those name a process that is gone. Never held up by a connection that won't close.
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      process.once(sig, () => {
        setTimeout(() => process.exit(0), 2000).unref();
        void viewer.close().catch(() => undefined).finally(() => process.exit(0));
      });
    }
    return;
  }

  if (cmd === 'watch') {
    if (!watchActive(readWatchConfig())) throw new Error('The watcher is off. Turn it on with: arteffect watch enable');
    const w = startWatcher(ws);
    console.log('Watching for comments on exhibits with no running agent. Press Ctrl+C to stop.');
    for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => (w.stop(), process.exit(0)));
    // The watcher's own timer doesn't hold the process open (it also runs inside the viewer).
    setInterval(() => {}, 1 << 30);
    return;
  }

  // Saves and comments say which agent made them, as feedback already does, even without --agent.
  const provenance = () => {
    const p = provenanceFrom(values);
    const agent = p?.agent ?? detectAgent();
    return agent ? { ...p, agent } : p;
  };
  // After a save: tell the agent about edits people made by hand since its last one.
  const handNotice = (id: string, notice: Parameters<typeof cliHandEdits>[1]) => {
    if (notice) console.error(cliHandEdits(id, notice));
  };
  const need = (n: number, how: string) => {
    if (rest.length < n) throw usage(`Usage: arteffect ${how}`);
  };

  switch (cmd) {
    case 'new': {
      const sub = rest[0];
      if (!((sub === 'done' && rest[1]) || (sub === 'title' && rest[1] && rest[2])))
        throw usage('Usage: arteffect new title <key> "<short title>" | arteffect new done <key> (the key is in the prompt you were started with)');
      const { readRequest, saveRequest, cleanTitle } = await import('./requests.js');
      const r = readRequest(ws.home.root, rest[1]);
      if (!r) throw usage(`No new exhibit is waiting on ${rest[1]}. It may already be done and opened.`);
      if (sub === 'title') {
        const title = cleanTitle(rest.slice(2).join(' '));
        if (!title) throw usage('Give it a title of a few words.');
        saveRequest(ws.home.root, { ...r, title });
        return console.log(`Titled it "${title}". The viewer shows that while you work.`);
      }
      saveRequest(ws.home.root, { ...r, doneAt: new Date().toISOString() });
      return console.log('Marked it finished. The viewer shows it as ready.');
    }
    case 'ls': {
      const filter = listFilterFrom(values, rest.length ? rest.join(' ') : undefined);
      const items = await ws.list(filter);
      if (!items.length) return console.log(Object.values(filter).some((x) => x !== undefined) ? 'No exhibits match.' : 'No exhibits yet.');
      for (const a of items) console.log(`${a.id.padEnd(40)} ${KIND_INFO[a.kind].label.padEnd(8)} ${a.store.padEnd(4)} ${a.version.slice(0, 12)}  ${a.name}`);
      return;
    }
    case 'show': {
      need(1, 'show <id> [--version v] [--out dir]');
      const snap = await ws.read(rest[0], str('version'));
      const out = str('out');
      handNotice(rest[0], await ws.storeFor(rest[0]).handEdits(rest[0]));
      if (!out) return console.log(JSON.stringify({ version: snap.version, store: snap.store, manifest: snap.manifest, files: describeFiles(snap.files) }, null, 2));
      for (const [path, content] of Object.entries(snap.files)) {
        const dest = resolve(out, path);
        if (relative(resolve(out), dest).startsWith('..')) throw new Error(`Refusing to write outside ${out}: ${path}`);
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, content);
      }
      const n = Object.keys(snap.files).length;
      return console.log(`Wrote ${n} file${n === 1 ? '' : 's'} of ${rest[0]} (version ${snap.version.slice(0, 12)}) to ${out}. Edit them, then: arteffect write ${rest[0]} ${out} --base ${snap.version.slice(0, 12)}`);
    }
    case 'create': {
      const name = str('name');
      const typeArg = str('type');
      const type = typeArg === undefined ? undefined : ExhibitTypeSchema.safeParse(typeArg);
      if (type && !type.success) throw usage(`--type must be one of: ${FORMATS.join(', ')} (or leave it out: it's worked out from the file)`);
      if (!name || !rest.length) throw usage('Usage: arteffect create --name <name> <file|dir>... [--entry f] [--source f]');
      const store = str('store');
      if (store && store !== 'home' && store !== 'repo') throw usage('--store must be home or repo');
      // A retried create with the same key gets the exhibit the first one made.
      const key = str('idempotency-key');
      const earlier = key !== undefined ? await findByIdempotencyKey(ws, key) : undefined;
      if (earlier) {
        const snap = await ws.read(earlier);
        return console.log(`${earlier} was already created with this idempotency key; it is at version ${snap.version.slice(0, 12)} in the ${snap.store} store. Nothing new was created.`);
      }
      const meta = await manifestFrom({ tag: values.tag, network: values.network, data: values.data, 'data-sources': values['data-sources'] });
      const files = await readLocalFiles(rest);
      const only = Object.keys(files);
      const source = str('source');
      if (source && !(source in files)) throw usage(`--source ${source} isn't one of the files: ${only.join(', ')}`);
      // One file named anything (notes.md, not just index.md) is the entry.
      const given = str('entry') ?? (!source && only.length === 1 ? only[0] : undefined);
      const resolved = resolveFormat({ type: type?.data, entry: given, source, files });
      const entry = resolved.entry;
      if (source) {
        if (!(entry in files)) {
          console.log(`Building ${entry} from ${source}...`);
          files[entry] = (await (await lazy.build()).buildModel(files, source, entry, { python: str('python') })).content;
        }
      }
      const snap = await ws.create({
        id: key !== undefined ? idForKey(slugify(name), key) : undefined,
        source,
        name,
        tags: meta.tags,
        data: meta.data,
        dataSources: meta.dataSources,
        permissions: meta.permissions,
        type: resolved.type,
        entry,
        description: str('description'),
        files,
        store: store as 'home' | 'repo' | undefined,
        summary: str('summary'),
        provenance: provenance(),
      });
      await noteRepo(snap.manifest.id, ws.repoPath);
      const broken = snap.manifest.type === 'react' ? await (await lazy.react()).reactProblems(snap.files, snap.manifest.entry) : undefined;
      if (broken) console.error(broken.replace('with exhibit_patch', `and run "arteffect write ${snap.manifest.id} <dir>"`));
      return console.log(`Created ${snap.manifest.id} at version ${snap.version.slice(0, 12)} in the ${snap.store} store. View it with "arteffect dev".`);
    }
    case 'write': {
      need(1, 'write <id> <file|dir>... [--delete path] [--base v] [--summary s]');
      const [id, ...paths] = rest;
      const deletes = (values.delete as string[] | undefined) ?? [];
      if (!paths.length && !deletes.length) throw usage('Usage: arteffect write <id> <file|dir>... [--base version] [--delete path] [--summary s]');
      const current = await ws.storeFor(id).read(id);
      const existing = Object.keys(current.files);
      const files: Record<string, FileContent> = {};
      for (const p of paths) {
        const read = await readLocalFiles([p]);
        const isFile = !(await stat(p)).isDirectory();
        for (const [path, content] of Object.entries(read)) {
          const target = isFile ? matchExisting(path, existing) : path;
          if (target !== path) console.log(`Saving ${p} as ${target}, the exhibit's existing file.`);
          else if (!existing.includes(path)) console.log(`Adding new file ${path}.`);
          files[target] = content;
        }
      }
      // A changed model script is rebuilt into the same version, so the model always matches its code.
      const { source, entry } = current.manifest;
      let built = false;
      if (source && source in files && !(entry in files)) {
        console.log(`Building ${entry} from ${source}...`);
        const merged = { ...current.files, ...files };
        for (const d of deletes) delete merged[d];
        files[entry] = (await (await lazy.build()).buildModel(merged, source, entry, { python: str('python') })).content;
        built = true;
      }
      // --base: the version the files were based on; otherwise the one just read.
      const { snap, notice } = await patchWithNotice(ws, id, {
        writes: Object.entries(files).map(([path, content]) => ({ path, content })),
        baseVersion: str('base') ?? current.version,
        summary: str('summary') ?? (built ? `Change ${source} and rebuild ${entry}` : undefined),
        deletes,
        provenance: provenance(),
      });
      await noteRepo(id, ws.repoPath);
      handNotice(id, notice);
      return console.log(`${id} is now at version ${snap.version.slice(0, 12)}.`);
    }
    case 'edit': {
      const how = 'edit <id> --file <path> --find <old> --replace <new> [--replace-all] [--find ... --replace ...] [--edits edits.json|-] [--base v] [--summary s]';
      need(1, how);
      const id = rest[0];
      if (rest.length > 1) throw usage(`Unexpected argument "${rest[1]}". Usage: arteffect ${how}`);
      const valueFlags = new Set(Object.entries(OPTIONS).filter(([, o]) => o.type === 'string').map(([k]) => k));
      const edits = editsFromArgs(argv, valueFlags);
      const editsFrom = str('edits');
      if (editsFrom !== undefined) edits.push(...parseEditsJson(editsFrom === '-' ? await readStdin() : await readFile(editsFrom, 'utf8'), editsFrom === '-' ? 'stdin' : editsFrom));
      const changes = await manifestFrom(values);
      if (!edits.length && !Object.keys(changes).length) throw usage(`Give at least one edit. Usage: arteffect ${how}`);
      const { snap, notice } = await patchWithNotice(ws, id, {
        baseVersion: str('base'),
        edits,
        manifest: changes,
        summary: str('summary'),
        provenance: provenance(),
      });
      await noteRepo(id, ws.repoPath);
      handNotice(id, notice);
      const { source: src, entry: ent } = snap.manifest;
      const touched = new Set(edits.map((e) => e.path));
      if (src && touched.has(src) && !touched.has(ent)) console.log(`${ent} is now older than ${src}: run "arteffect build ${id}" to rebuild it.`);
      const n = edits.length;
      return console.log(`${n ? `Applied ${n} edit${n === 1 ? '' : 's'}; ` : ''}${id} is now at version ${snap.version.slice(0, 12)}.`);
    }
    case 'set': {
      const how = 'set <id> [--name n] [--description d] [--tag t]... [--entry f] [--source f] [--network host]... [--data name=path]... [--data-sources file.json] [--base v]';
      need(1, how);
      const id = rest[0];
      const changes = await manifestFrom(values);
      if (!Object.keys(changes).length) throw usage(`Nothing to change. Usage: arteffect ${how}`);
      const { snap, notice } = await patchWithNotice(ws, id, {
        baseVersion: str('base'),
        manifest: changes,
        summary: str('summary') ?? `Change ${Object.keys(changes).map((k) => (k === 'permissions' ? 'network' : k)).join(', ')}`,
        provenance: provenance(),
      });
      await noteRepo(id, ws.repoPath);
      handNotice(id, notice);
      return console.log(`${id} is now at version ${snap.version.slice(0, 12)}.`);
    }
    case 'build': {
      need(1, 'build <id> [--python p] [--summary s]');
      const id = rest[0];
      const store = ws.storeFor(id);
      const snap = await store.read(id);
      const { entry } = snap.manifest;
      // --source points an existing exhibit at a script already in it (arteffect write <id> model.py first).
      const source = str('source') ?? snap.manifest.source;
      if (!source) throw new Error(`${id} has no source script. Save one into it (arteffect write ${id} model.py), then run: arteffect build ${id} --source model.py`);
      const built = await (await lazy.build()).buildModel(snap.files, source, entry, { python: str('python') });
      if (built.log.trim()) process.stdout.write(built.log.endsWith('\n') ? built.log : built.log + '\n');
      const old = snap.files[entry];
      const same = old !== undefined && Buffer.from(old as string | Uint8Array).equals(Buffer.from(built.content as string | Uint8Array));
      const setSource = source !== snap.manifest.source ? { source } : undefined;
      if (same && !setSource) return console.log(`${entry} didn't change; ${id} stays at version ${snap.version.slice(0, 12)}.`);
      const next = await store.patch(id, {
        writes: same ? [] : [{ path: entry, content: built.content }],
        manifest: setSource,
        baseVersion: snap.version,
        summary: str('summary') ?? `Build ${entry} from ${source}`,
        provenance: provenance(),
      });
      await noteRepo(id, ws.repoPath);
      return console.log(`Built ${entry} from ${source}. ${id} is now at version ${next.version.slice(0, 12)}.`);
    }
    case 'feedback':
      return feedback(ws, rest, { str, provenance, all: !!values.all, json: !!values.json });
    case 'tail': {
      if (values.cursor) return console.log(formatCursor((await EventReader.atEnd(eventSources(ws))).cursor));
      const filter = asUsage(() => eventFilter({ id: str('id'), by: str('by'), type: str('type') }));
      const after = str('after');
      if (after !== undefined) asUsage(() => parseCursor(after));
      const stop = new AbortController();
      process.once('SIGINT', () => {
        stop.abort();
        process.exit(EXIT.interrupted);
      });
      await tail(ws, { after, filter, json: !!values.json, signal: stop.signal }, (line) => console.log(line));
      return;
    }
    case 'comment': {
      const [sub, id, body] = rest;
      if (sub !== 'add' || !id || body === undefined) throw usage('Usage: arteffect comment add <id> "message" [--type proposal --file <path> --find <old> --replace <new>]');
      const find = str('find'), replace = str('replace'), file = str('file'), selector = str('selector');
      if ((find === undefined) !== (replace === undefined)) throw usage('Give --find and --replace together');
      if (find !== undefined && !file) throw usage('Give --file with --find and --replace: the file to edit');
      const proposal = find !== undefined ? { path: file!, oldText: find, newText: replace!, replaceAll: !!values['replace-all'] } : undefined;
      const page = str('page'), board = str('board');
      const frac = (k: 'x' | 'y') => {
        const v = str(k);
        if (v === undefined) return undefined;
        const n = Number(v);
        if (!(n >= 0 && n <= 1)) throw usage(`--${k} is a fraction of the artboard (or page) ${k === 'x' ? 'width' : 'height'}, from 0 to 1`);
        return n;
      };
      const x = frac('x'), y = frac('y');
      if ((x === undefined) !== (y === undefined)) throw usage('Give --x and --y together');
      const element = selector ? { selector, tag: tagOf(selector), ...(file ? { file } : {}) } : undefined;
      // --at x,y: a point on a canvas page's empty space, in canvas units; --near names the artboard it is about.
      const atStr = str('at'), near = str('near');
      const at = atStr !== undefined ? atStr.split(',').map(Number) : undefined;
      if (at && (at.length !== 2 || !at.every(Number.isFinite))) throw usage('--at is a point on the canvas page, "x,y" in canvas units');
      if (at && (board || x !== undefined)) throw usage('--at pins a comment to empty canvas space; leave out --board, --x and --y');
      const anchor = element || page || board || x !== undefined || at
        ? { ...(page ? { page } : {}), ...(board ? { artboard: board } : {}), ...(x !== undefined ? { x, y } : {}), ...(element ? { element } : {}), ...(at ? { at: { x: at[0], y: at[1] }, ...(near ? { near } : {}) } : {}) }
        : undefined;
      const t = await addComment(ws, id, {
        author: { kind: 'agent', name: provenance()?.agent ?? 'agent' },
        body,
        type: checkType(str('type')),
        severity: str('severity') as never,
        target: str('target') ?? (!proposal && !selector ? file : undefined),
        proposal,
        anchor,
      });
      await noteRepo(id, ws.repoPath);
      console.log(`Left ${t.schema ?? 'comment'} thread ${t.id} on ${id}. The person's answer comes back as feedback ("arteffect feedback check" or "wait").`);
      const store = ws.storeFor(id);
      if (store.layout === 'repo' && store.commentsOnBranch) {
        console.log(`Also wrote ${relative(process.cwd(), store.branchCommentsFile(id)) || store.branchCommentsFile(id)}: commit and push it with your branch so the person sees this comment.`);
      }
      return;
    }
    case 'board': {
      const [sub, id, a3, a4] = rest;
      const agent = provenance()?.agent ?? detectAgent() ?? 'agent';
      if (!id || !['plan', 'focus', 'ready', 'fail', 'show', 'stop', 'note', 'notes', 'image', 'images'].includes(sub ?? '')) throw usage('Usage: arteffect board plan|focus|ready|fail|show|stop|note|notes|image|images <id> ...');
      if (sub === 'images') {
        const snap = await ws.read(id, str('version'));
        if (snap.manifest.type !== 'canvas') throw usage(`${id} is not a Board`);
        const canvas = parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files);
        const dir = ws.storeFor(id).folderOf(id);
        if (values.json) return console.log(JSON.stringify({ dir, pages: canvas.pages.map((p) => ({ id: p.id, images: p.images ?? [] })) }));
        return console.log(formatImages(canvas, str('page'), dir));
      }
      if (sub === 'image') {
        // board image <id> <file> | board image <id> --edit <image> | board image <id> <image> --remove
        const IMAGE_USAGE = 'Usage: arteffect board image <id> <file.png> [--page p] [--at x,y] [--width n] [--name "..."]\n       arteffect board image <id> --edit <image> [--at x,y] [--width n] [--name "..."]\n       arteffect board image <id> <image> --remove';
        let op: ImageOp;
        if (values.remove) {
          if (!a3) throw usage(IMAGE_USAGE);
          op = { op: 'remove', id: a3 };
        } else {
          const at = str('at');
          const xy = at ? at.split(',').map(Number) : undefined;
          if (xy && (xy.length !== 2 || !xy.every(Number.isFinite))) throw usage('--at is x,y in canvas units');
          const w = str('width') !== undefined ? Number(str('width')) : undefined;
          const edit = str('edit');
          if (!edit && !a3) throw usage(IMAGE_USAGE);
          const bytes = edit ? undefined : new Uint8Array(await readFile(resolve(a3!)));
          op = { op: 'put', id: edit, bytes, name: str('name') ?? (edit ? undefined : basename(a3!)), x: xy?.[0], y: xy?.[1], width: w };
        }
        const r = await saveImages(ws, id, { page: str('page'), ops: [op], by: { kind: 'agent', name: agent }, provenance: provenance() ?? { agent } });
        if (!r) return console.log(values.json ? JSON.stringify({ changed: false }) : 'Nothing changed.');
        if (values.json) return console.log(JSON.stringify({ version: r.snap.version, page: r.page, added: r.added, changed: r.changed, removed: r.removed, images: r.images }));
        const what = r.added.length ? `Added image ${r.added[0]} (${r.images.find((m) => m.id === r.added[0])?.file})` : r.removed.length ? `Removed image ${r.removed[0]}` : `Changed image ${r.changed[0]}`;
        return console.log(`${what} on ${id} (version ${r.snap.version.slice(0, 12)}).`);
      }
      if (sub === 'notes') {
        const snap = await ws.read(id, str('version'));
        if (snap.manifest.type !== 'canvas') throw usage(`${id} is not a Board`);
        const canvas = parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files);
        if (values.json) return console.log(JSON.stringify({ pages: canvas.pages.map((p) => ({ id: p.id, notes: p.notes ?? [] })) }));
        return console.log(formatNotes(canvas, str('page')));
      }
      if (sub === 'note') {
        // board note <id> "text" | board note <id> --edit <note> ["text"] | board note <id> <note> --remove
        const NOTE_USAGE = 'Usage: arteffect board note <id> "text" [--page p] [--board b] [--at x,y] [--color c] [--width n]\n       arteffect board note <id> --edit <note> ["text"] [--board b|--board none] [--at x,y] [--color c] [--width n]\n       arteffect board note <id> <note> --remove';
        const by = { kind: 'agent' as const, name: agent };
        let op: NoteOp;
        if (values.remove) {
          if (!a3) throw usage(NOTE_USAGE);
          op = { op: 'remove', id: a3 };
        } else {
          const at = str('at');
          const xy = at ? at.split(',').map(Number) : undefined;
          if (xy && (xy.length !== 2 || !xy.every(Number.isFinite))) throw usage('--at is x,y: canvas units, or from the board\'s top left with --board');
          const w = str('width') !== undefined ? Number(str('width')) : undefined;
          const on = str('board');
          op = { op: 'put', id: str('edit'), text: a3, color: str('color'), on: on === 'none' ? null : on, x: xy?.[0], y: xy?.[1], width: w };
          if (!op.id && !a3) throw usage(NOTE_USAGE);
        }
        const r = await saveNotes(ws, id, { page: str('page'), ops: [op], by, provenance: provenance() ?? { agent } });
        if (!r) return console.log(values.json ? JSON.stringify({ changed: false }) : 'Nothing changed.');
        if (values.json) return console.log(JSON.stringify({ version: r.snap.version, page: r.page, added: r.added, changed: r.changed, removed: r.removed }));
        const what = r.added.length ? `Added note ${r.added[0]}` : r.removed.length ? `Removed note ${r.removed[0]}` : `Changed note ${r.changed[0]}`;
        return console.log(`${what} on ${id} (version ${r.snap.version.slice(0, 12)}). Notes don't wake anyone; leave a comment to ask for something.`);
      }
      const print = (plan: Plan) => (values.json ? console.log(JSON.stringify({ plan })) : console.log(formatPlan(plan)));
      if (sub === 'show') {
        const plans = await listPlans(ws, id, { all: !!values.all });
        if (values.json) return console.log(JSON.stringify({ plans }));
        return console.log(plans.length ? plans.map(formatPlan).join('\n\n') : `No ${values.all ? '' : 'open '}plans on ${id}.`);
      }
      if (sub === 'plan') {
        const size = str('size');
        const wh = size ? size.toLowerCase().split(/[x×]/).map(Number) : undefined;
        if (wh && (wh.length !== 2 || !wh.every((n) => n > 0))) throw usage('--size is WIDTHxHEIGHT, e.g. 390x844');
        const framesFile = str('frames');
        const frames = framesFile ? JSON.parse(framesFile === '-' ? await readStdin() : await readFile(framesFile, 'utf8')) : undefined;
        if (frames !== undefined && !Array.isArray(frames)) throw usage('--frames is a JSON file holding a list of {id, name, x, y, width, height}');
        const count = str('count') !== undefined ? Number(str('count')) : undefined;
        if (count !== undefined && !(Number.isInteger(count) && count > 0)) throw usage('--count must be a whole number');
        return print(await postPlan(ws, id, { thread: str('thread'), page: str('page'), agent, summary: str('summary'), frames, near: str('near'), count, width: wh?.[0], height: wh?.[1], name: str('name'), note: str('note') }));
      }
      if (sub === 'focus') return print(await focusFrame(ws, id, a3, agent, str('note')));
      if (sub === 'fail') {
        if (!a3 || !a4) throw usage('Usage: arteffect board fail <id> <frame> "why"');
        return print(await failFrame(ws, id, a3, a4, agent));
      }
      if (sub === 'stop') return print(await stopPlan(ws, id, { thread: str('thread') }, { kind: 'agent', name: agent }));
      // ready: --file is a local file to save into the exhibit (as boards/<its name>), or a path already in it.
      const file = str('file');
      if (!a3 || !file) throw usage('Usage: arteffect board ready <id> <frame> --file <board.html>');
      let content: FileContent | undefined, path = file;
      if (existsSync(file) && (await stat(file)).isFile()) {
        content = decodeFile(await readFile(file));
        // A file already in the exhibit (edited in its folder) keeps its place; anything else goes under boards/.
        const snap = await ws.read(id);
        const abs = resolve(file).split('\\').join('/');
        path = Object.keys(snap.files).find((p) => abs.endsWith('/' + p)) ?? `boards/${basename(file)}`;
      }
      const r = await frameReady(ws, id, a3, { file: path, content, name: str('name'), summary: str('summary'), provenance: provenance() ?? { agent } });
      console.log(`Landed ${a3} as ${path} in version ${r.snap.version.slice(0, 12)}.`);
      return print(r.plan);
    }
    case 'live': {
      const sub = rest[0];
      const LIVE_USAGE = 'Usage: arteffect live new --at <route|"page in words"> [--size desktop,tablet,narrow] [--name n] [--url u --start "cmd"]\n       arteffect live save <id> --path <route> [--step "text"]... [--board b]\n       arteffect live check <id> [--board b] [--out file.png]\n       arteffect live ls';
      const lb = await import('./live-boards.js');
      const store = ws.repo;
      if (sub === 'ls') {
        if (!store) throw usage('Live boards live in a git repo: run this inside one');
        const boards = await lb.liveBoards(store);
        if (values.json) return console.log(JSON.stringify({ boards }));
        if (!boards.length) return console.log('No live boards here yet. Make one: arteffect live new --at /');
        for (const b of boards) console.log(`${b.id.padEnd(40)} ${(b.path + (b.steps ? ` +${b.steps} step${b.steps === 1 ? '' : 's'}` : '')).padEnd(28)} ${b.name}`);
        return;
      }
      if (sub === 'new') {
        const at = str('at');
        if (!at) throw usage(LIVE_USAGE);
        if (!store || !ws.repoPath) throw usage('Live boards show a repo\'s dev server: run this inside a git repo');
        const sizes = str('size')?.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
        const bad = sizes?.find((x) => !lb.isLiveSize(x));
        if (bad) throw usage(`--size is one or more of ${Object.keys(lb.LIVE_SIZES).join(', ')} (not "${bad}")`);
        const url = str('url');
        if (str('start') && !url) throw usage('--start goes with --url: the address the command serves');
        const r = await lb.newLiveBoard(store, ws.repoPath, { at, sizes: sizes as never, name: str('name'), app: url ? { url, ...(str('start') ? { start: str('start') } : {}) } : undefined, provenance: provenance() });
        await noteRepo(r.id, ws.repoPath);
        if (values.json) return console.log(JSON.stringify({ id: r.id, reused: r.reused, find: r.find, app: r.app, ...(r.find ? { instructions: lb.findPrompt(r.id, at, cliCommand()) } : {}) }));
        if (r.reused) return console.log(`${r.id} is already a live board of ${at}. Open it with "arteffect dev".`);
        console.log(`Made live board ${r.id} of ${r.app.url}${r.find ? ' (opens at / for now)' : at}. Open it with "arteffect dev".`);
        if (r.find) console.log('\n' + lb.findPrompt(r.id, at, cliCommand()));
        return;
      }
      if (sub === 'save') {
        const id = rest[1], path = str('path');
        if (!id || !path) throw usage(LIVE_USAGE);
        const steps = (values.step as string[] | undefined)?.map((click) => ({ click }));
        const r = await lb.saveLivePath(ws.storeFor(id), id, { path, steps, board: str('board'), provenance: provenance() });
        if (values.json) return console.log(JSON.stringify({ version: r.snap.version, boards: r.boards }));
        return console.log(`${id} opens at ${path}${steps?.length ? ` then clicks ${steps.map((x) => `"${x.click}"`).join(', ')}` : ''} (${r.boards.join(', ')}; version ${r.snap.version.slice(0, 12)}). Check it: arteffect live check ${id}`);
      }
      if (sub === 'check') {
        const id = rest[1];
        if (!id) throw usage(LIVE_USAGE);
        const snap = await ws.read(id);
        if (snap.manifest.type !== 'canvas') throw usage(`${id} is not a Board`);
        const canvas = parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files);
        const boards = canvas.pages.flatMap((pg) => pg.artboards).filter((b) => b.path);
        const board = str('board') ? boards.find((b) => b.id === str('board')) : boards[0];
        if (!canvas.app || !board?.path) throw usage(str('board') ? `${id} has no live artboard "${str('board')}"` : `${id} has no live artboards`);
        const url = canvas.app.url.replace(/\/+$/, '') + board.path;
        const up = await fetch(canvas.app.url, { signal: AbortSignal.timeout(4000) }).then(() => true, () => false);
        if (!up) throw usage(`The app isn't answering at ${canvas.app.url}.${canvas.app.start ? ` Start it (${canvas.app.start}) in another terminal, or press Start on the board, then check again.` : ' Start its dev server, then check again.'}`);
        const { screenshotLive } = await import('./export.js');
        let said: { ok: boolean; failed?: number; text?: string } | undefined;
        const png = await screenshotLive(url, { width: Math.round(board.width), height: Math.round(board.height), steps: board.steps, onSteps: (r) => { said = r; } });
        const out = resolve(str('out') ?? join(ws.home.root, 'shots', id, `check-${board.id}.png`));
        await mkdir(dirname(out), { recursive: true });
        await writeFile(out, png);
        const steps = board.steps ?? [];
        if (values.json) return console.log(JSON.stringify({ url, steps: steps.map((x, i) => ({ click: x.click, ok: !said || said.ok || (said.failed ?? 0) > i })), ok: !said || said.ok, picture: out }));
        console.log(`Opened ${url} at ${board.width}x${board.height}.`);
        steps.forEach((x, i) => {
          const ok = !said || said.ok || (said.failed ?? 0) > i;
          const skipped = said && !said.ok && (said.failed ?? 0) < i;
          console.log(`  ${skipped ? '–' : ok ? '✓' : '✗'} click "${x.click}"${skipped ? ' (not reached)' : ok ? '' : ': no visible button, link or tab with that text'}`);
        });
        console.log(`Picture: ${out}`);
        if (said && !said.ok) process.exitCode = 1;
        return;
      }
      throw usage(LIVE_USAGE);
    }
    case 'export': {
      need(1, 'export <id> [--board b | --page p] [--scale 2] [--out file.png|file.pdf]');
      const snap = await ws.read(rest[0], str('version'));
      const scale = str('scale') ? Number(str('scale')) : undefined;
      if (scale !== undefined && !(scale > 0)) throw usage('--scale must be a positive number');
      if (snap.manifest.type === 'slides') {
        const deck = await (await lazy.exports()).exportDeckPdf(snap);
        const out = resolve(str('out') ?? deck.name);
        await mkdir(dirname(out), { recursive: true });
        await writeFile(out, deck.pdf);
        return console.log(`Wrote ${out} (one page per slide).`);
      }
      const img = await (await lazy.exports()).exportCanvas(snap, { board: str('board'), page: str('page'), scale });
      const out = resolve(str('out') ?? img.name);
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, img.png);
      return console.log(`Wrote ${out} (${img.width}x${img.height}, ${img.boards} artboard${img.boards === 1 ? '' : 's'}).`);
    }
    case 'check': {
      need(1, 'check <id> [--width 1280,390] [--board b | --page p] [--version v] [--out dir] [--json]');
      const widths = str('width')?.split(',').map((w) => Number(w.trim()));
      if (widths?.some((w) => !Number.isFinite(w))) throw usage('--width takes pixel widths, e.g. --width 1280,390');
      const scale = str('scale') ? Number(str('scale')) : undefined;
      if (scale !== undefined && !(scale > 0 && scale <= 4)) throw usage('--scale must be a number from 0 to 4');
      const report = await (await lazy.check()).checkExhibit(ws, rest[0], { version: str('version'), widths, board: str('board'), page: str('page'), scale });
      // Screenshots go to files so an agent can open them with its image reader.
      const out = resolve(str('out') ?? join(tmpdir(), `arteffect-check-${report.id}`));
      const shots: string[] = [];
      if (report.views.some((v) => v.png)) await mkdir(out, { recursive: true });
      for (const [i, v] of report.views.entries()) {
        if (!v.png) continue;
        const file = join(out, `${String(i + 1).padStart(2, '0')}-${v.file.replace(/[^a-z0-9.-]+/gi, '_')}-${v.width}x${v.height}.png`);
        await writeFile(file, v.png);
        shots[i] = file;
      }
      if (values.json) console.log(JSON.stringify({ ...report, views: report.views.map(({ png: _, ...v }, i) => ({ ...v, screenshot: shots[i] })) }, null, 2));
      else console.log((await lazy.check()).formatReport(report, shots));
      if (!report.ok) process.exitCode = 1;
      return;
    }
    case 'log': {
      need(1, 'log <id> [--limit n]');
      const limit = str('limit') === undefined ? undefined : Number(str('limit'));
      if (limit !== undefined && !(Number.isInteger(limit) && limit >= 1)) throw usage('--limit must be a whole number, 1 or more');
      for (const v of await ws.storeFor(rest[0]).history(rest[0], limit)) {
        const who = [agentDisplayName(v.agent), v.model].filter(Boolean).join(', ');
        console.log(`${v.version.slice(0, 12)}  ${v.date}  ${v.summary}${who ? `  (${who})` : ''}${v.handEdit ? '  [hand edit]' : ''}`);
      }
      return;
    }
    case 'diff': {
      need(2, 'diff <id> <from> [to]');
      return process.stdout.write((await ws.storeFor(rest[0]).diff(rest[0], rest[1], rest[2])) || 'No differences.\n');
    }
    case 'revert': {
      need(2, 'revert <id> <version>');
      const snap = await ws.storeFor(rest[0]).revert(rest[0], rest[1], provenance() ?? { agent: 'arteffect-cli' });
      await noteRepo(rest[0], ws.repoPath);
      return console.log(`Reverted ${rest[0]}; new version ${snap.version.slice(0, 12)}`);
    }
    case 'move': {
      need(1, 'move <id> --to home|repo');
      const to = values.to;
      if (to !== 'home' && to !== 'repo') throw usage('Usage: arteffect move <id> --to home|repo');
      await ws.move(rest[0], to, provenance() ?? { agent: 'arteffect-cli' });
      return console.log(`Moved ${rest[0]} to the ${to} store`);
    }
    case 'history': {
      const root = ws.repo?.repoRoot;
      if (!root) throw new Error('Not inside a git repository');
      const remote = str('remote') ?? 'origin';
      const sub = rest[0] ?? 'status';
      if (sub === 'share') {
        const r = await share(root, remote);
        console.log(r.changed ? `Exhibit history in ${root} now goes to and from ${remote} with git push and fetch.` : `Already shared with ${remote}.`);
        if (r.addedHead) console.log(`(${remote} had no push refspecs, so HEAD was added too: plain "git push" still pushes your current branch.)`);
        return;
      }
      if (sub === 'unshare') {
        const r = await unshare(root, remote);
        return console.log(r.changed ? `Stopped sharing exhibit history with ${remote}. What was already pushed stays there.` : `Not shared with ${remote}.`);
      }
      if (sub === 'status') {
        const s = await shareStatus(root, remote);
        console.log(`${s.saves} saves on ${HISTORY_REF}; ${s.shared ? `shared with ${remote}` : 'local only (arteffect history share to push it)'}`);
        if (s.fetched && s.ahead !== undefined) console.log(`${s.ahead} not on ${remote} yet, ${s.behind} from ${remote} not folded in yet`);
        return;
      }
      if (sub === 'export') {
        const store = ws.repo!;
        const files = await store.exportBranchComments(rest[1]);
        if (!files.length) return console.log('No comments to export.');
        for (const f of files) console.log(`Wrote ${relative(process.cwd(), f) || f}`);
        return console.log('Commit and push these with your branch. Whoever opens the exhibits gets the comments.');
      }
      throw usage('Usage: arteffect history status|share|unshare|export [id] [--remote origin]');
    }
    case 'migrate': {
      const root = ws.repoPath && (await findRepoRoot(ws.repoPath));
      if (!root) throw new Error('Not inside a git repository');
      const r = await migrateRepo(root);
      console.log(`Moved ${r.moved.length} exhibit${r.moved.length === 1 ? '' : 's'} to ${join(root, 'exhibits')}${r.skipped.length ? ` (skipped, already there: ${r.skipped.join(', ')})` : ''}.`);
      console.log(`Their history and comments are on ${HISTORY_REF}. Check them in "arteffect dev", then delete ${STORE_DIR}/ and commit exhibits/.`);
      return;
    }
    default:
      throw unknownCommand(cmd);
  }
}

interface Flags {
  str: (k: any) => string | undefined;
  all: boolean;
  json?: boolean;
  provenance: () => Provenance | undefined;
}

async function feedback(ws: Workspace, args: string[], f: Flags) {
  const [sub = 'list', ...rest] = args;
  switch (sub) {
    case 'list': {
      const status = f.str('status') as 'open' | 'addressed' | 'resolved' | 'all' | undefined;
      const items = await listFeedback(ws, { id: f.str('id'), status });
      return console.log(items.length ? items.map(formatThread).join('\n\n') : 'No feedback.');
    }
    case 'check': {
      const h = await claimFeedback(ws, { agent: f.str('agent') ?? detectAgent() ?? 'cli' }, undefined, { scoped: !f.all });
      return console.log(h.count ? handoverText(h) : h.held?.waiting ? heldText(h.held) : 'No new feedback.');
    }
    case 'wait': {
      const after = f.str('after');
      if (after !== undefined) {
        const limit = seconds(f.str('timeout'), 540);
        const filter = asUsage(() => eventFilter({ id: f.str('id'), by: f.str('by'), type: f.str('type') }, { by: 'person' }));
        const r = await waitForEvent(eventSources(ws), asUsage(() => parseCursor(after)), filter, { timeoutMs: limit * 1000 });
        if (!r.event) {
          const again = ['feedback', 'wait', '--after', r.cursor, ...['id', 'by', 'type', 'timeout'].flatMap((k) => (f.str(k) ? [`--${k}`, f.str(k)!] : []))];
          throw new ArteffectError('timeout', `No matching event in ${limit}s. Next cursor: ${r.cursor}`, [step(again, 'to keep waiting from where this stopped')]);
        }
        if (f.json) return console.log(JSON.stringify({ event: r.event, cursor: r.cursor }));
        return console.log(`${formatEvent(r.event, r.cursor)}\nNext cursor: ${r.cursor}`);
      }
      // Agents' shells time out (Claude Code's default is 2 minutes, 10 at most), so
      // the default stays under 10 minutes; run it again to keep waiting.
      const limit = seconds(f.str('timeout'), 540);
      const until = limit ? Date.now() + limit * 1000 : Infinity;
      for (;;) {
        const h = await claimFeedback(ws, { agent: f.str('agent') ?? detectAgent() ?? 'cli' }, undefined, { scoped: !f.all });
        if (h.count) return console.log(handoverText(h));
        if (Date.now() >= until) {
          throw new ArteffectError('timeout', `No new feedback in ${limit}s.`, [
            step(['feedback', 'wait', ...(f.all ? ['--all'] : [])], 'to keep waiting for a comment'),
            step(['feedback', 'list'], 'to see the open threads, including ones already picked up'),
          ]);
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    case 'reply': {
      const [id, thread, body] = rest;
      const status = f.str('status');
      if (!id || !thread || (body === undefined && !status)) throw usage('Usage: arteffect feedback reply <id> <thread> [message] [--status open|addressed|resolved]');
      if (status && !['open', 'addressed', 'resolved'].includes(status)) throw usage('--status must be open, addressed or resolved');
      const t = await updateThread(ws, id, thread, {
        author: { kind: 'agent', name: f.provenance()?.agent ?? 'agent' },
        body,
        status: status as 'open' | 'addressed' | 'resolved' | undefined,
        afterMessage: f.str('after-message'),
        epoch: epochFlag(f.str('epoch')),
      });
      return console.log(`Thread ${t.id} on ${id} is ${t.status}.`);
    }
    case 'working': {
      const [id, thread, note] = rest;
      if (!id || !thread) throw usage('Usage: arteffect feedback working <id> <thread> ["what you are doing"] [--agent name] [--epoch n]');
      const t = (await ws.storeFor(id).comments(id)).find((x) => x.id === thread);
      if (!t) throw new ThreadNotFoundError(id, thread);
      const agent = f.provenance()?.agent ?? 'agent';
      await renewLease(personMessageIds(t), { agent, epoch: epochFlag(f.str('epoch')) });
      await markWorking(thread, agent, note);
      return console.log(`Showing that you're working on thread ${thread}. Run this again every minute or two while you work; your reply clears it.`);
    }
    default:
      throw usage('Usage: arteffect feedback [list|check|wait|working|reply]');
  }
}

/** Runs a parser of command-line input, turning what it throws into a usage error (exit 2). */
function asUsage<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    throw usage((err as Error).message);
  }
}

async function commentAgentCommand(rest: string[], f: { folder: string; json: boolean }) {
  const [sub, arg] = rest;
  if (!sub) return (await lazy.runner()).runCommentAgent({ folder: f.folder });
  if (sub === 'on' || sub === 'off') setCommentSettings({ taker: sub === 'on' ? 'comment-agent' : 'any' });
  else if (sub === 'use') {
    const k = agentKey(arg);
    if (!k) throw usage('Usage: arteffect comment-agent use claude-code|codex');
    setCommentSettings({ agent: k });
  } else if (sub !== 'status') throw usage('Usage: arteffect comment-agent [status|on|off|use <agent>] [--folder <path> | --loose]');
  const c = commentSettings();
  if (f.json) return console.log(JSON.stringify({ ...c, active: commentAgentOn(homeStorePath()) }, null, 2));
  console.log(c.taker === 'comment-agent' ? `Comments go to the comment agent (${agentDisplayName(c.agent) || c.agent}), in a shell per project, while the desktop app is open.` : 'Any running agent may take comments.');
  if (c.taker === 'comment-agent' && !commentAgentOn(homeStorePath())) console.log('The desktop app isn\'t open, so for now any running agent may take them.');
}

async function watchCommand(sub: string, f: { agent?: string; command?: string; json?: boolean; exhibit?: string }) {
  if (f.exhibit && (sub === 'enable' || sub === 'disable')) {
    setExhibitWatch(f.exhibit, sub === 'enable');
    return console.log(sub === 'enable' ? `Comments on ${f.exhibit} now wake its last agent when none is running. Keep the viewer open, or run "arteffect watch".` : `Comments on ${f.exhibit} won't wake anyone.`);
  }
  switch (sub) {
    case 'enable': {
      if (!!f.agent !== !!f.command) throw new Error('Pass --agent and --command together, e.g. --agent codex --command "codex exec resume {session} {prompt}"');
      if (f.command && !f.command.includes('{session}')) throw new Error('The resume command needs {session} where the session id goes');
      const agent = f.agent === 'claude' ? 'claude-code' : f.agent;
      const w = setWatch(true, agent && f.command ? { [agent]: f.command.trim().split(/\s+/) } : undefined);
      console.log('Watcher on. When someone comments and no agent on that project is running, the viewer resumes the last session:');
      for (const [a, argv] of Object.entries(w.resume ?? {})) console.log(`  ${a.padEnd(12)} ${argv.join(' ')}`);
      console.log('Keep the viewer open (arteffect dev or the desktop app), or run "arteffect watch" in a terminal.');
      return;
    }
    case 'disable':
      setWatch(false);
      return console.log('Watcher off.');
    case 'status': {
      const cfg = readWatchConfig();
      const wakes = await watchStatus();
      if (f.json) return console.log(JSON.stringify({ ...cfg, wakes }, null, 2));
      console.log(`Watcher ${cfg.enabled ? 'on' : 'off'}.`);
      for (const [a, argv] of Object.entries(cfg.resume ?? (cfg.enabled ? {} : DEFAULT_RESUME))) console.log(`  ${a.padEnd(12)} ${argv.join(' ')}`);
      for (const w of wakes) console.log(`${w.at}  ${w.exhibit} ${w.threads.join(',')}  ${w.agent} ${w.session}  ${w.state} (${w.attempts} tr${w.attempts === 1 ? 'y' : 'ies'})${w.error ? `: ${w.error}` : ''}`);
      return;
    }
    default:
      throw usage('Usage: arteffect watch [enable|disable|status]');
  }
}

function epochFlag(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw usage('--epoch must be a whole number, 1 or more');
  return n;
}

/** Reads local files for an exhibit. A file keeps its name; a folder adds its files, relative to it. */
async function readLocalFiles(paths: string[]): Promise<Record<string, FileContent>> {
  const files: Record<string, FileContent> = {};
  const walk = async (dir: string, base: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) await walk(p, base);
      else if (e.isFile()) files[relative(base, p).split('\\').join('/')] = decodeFile(await readFile(p));
    }
  };
  for (const p of paths) {
    if ((await stat(p)).isDirectory()) await walk(p, p);
    else {
      // Inside the current folder a file keeps its relative path; outside it, just its name.
      const rel = relative(process.cwd(), resolve(p));
      files[(rel.startsWith('..') || isAbsolute(rel) ? basename(p) : rel).split('\\').join('/')] = decodeFile(await readFile(p));
    }
  }
  return files;
}

function seconds(v: string | undefined, fallback: number): number {
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw usage(`Not a number of seconds: ${v}`);
  return n;
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  let s = '';
  for await (const chunk of process.stdin) s += chunk;
  return s;
}

const COMMANDS = ['new', 'setup', 'projects', 'profiles', 'experiments', 'doctor', 'version', 'kinds', 'init', 'mcp', 'dev', 'ls', 'show', 'create', 'build', 'write', 'edit', 'set', 'export', 'check', 'log', 'diff', 'revert', 'move', 'history', 'migrate', 'feedback', 'comment', 'board', 'hooks', 'hook', 'watch', 'comment-agent', 'tail', 'perf', 'self'];

function unknownCommand(cmd: string): ArteffectError {
  const near = closest(cmd, COMMANDS);
  return new ArteffectError('unknown_command', `Unknown command "${cmd}"`, [
    ...(near ? [step([near, '--help'], `if you meant ${near}`)] : []),
    step(['--help'], 'to see every command'),
  ]);
}

/**
 * Errors go to stderr: "error: <what and why>" and the ways out, or with --json one line
 * {status, reason, message, next} and nothing on stdout. Exit 1 when the command ran and
 * failed, 2 when it was misused, 130 on Ctrl-C.
 */
function fail(err: unknown, json: boolean): never {
  const report = describeError(err);
  process.stderr.write((json ? JSON.stringify(report) : formatError(report)) + '\n');
  process.exit(exitCodeFor(report.reason));
}

const args = process.argv.slice(2);
// mcp and hooks have their own signal handling (presence cleanup, hook protocols).
if (args[0] !== 'mcp' && args[0] !== 'hook') process.once('SIGINT', () => process.exit(EXIT.interrupted));
main(args).catch((err) => fail(err, args.includes('--json')));

