import { execFile, spawn } from 'node:child_process';

export class GitError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
  ) {
    super(message);
  }
}

/** Who arteffect's own commits are by, and settings that keep its plumbing predictable. */
const IDENTITY = ['-c', 'user.name=arteffect', '-c', 'user.email=arteffect@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false'];

/**
 * Runs git against a store: a work tree whose history lives in a separate git
 * directory, so a store inside a project never touches the project's own git.
 */
export function git(gitDir: string, workTree: string, args: string[]): Promise<string> {
  return run(workTree, ['--git-dir', gitDir, '--work-tree', workTree, ...args], 'utf8') as Promise<string>;
}

/** Like git(), but returns stdout as bytes, for files that may be binary. */
export function gitBytes(gitDir: string, workTree: string, args: string[], opts: GitInOptions = {}): Promise<Buffer> {
  return run(workTree, ['--git-dir', gitDir, '--work-tree', workTree, ...args], 'buffer', opts) as Promise<Buffer>;
}

export interface GitInOptions {
  /** Extra environment, e.g. GIT_INDEX_FILE for a private index. */
  env?: Record<string, string>;
  /** Text written to git's stdin. */
  input?: string;
}

/** Runs git in a repository's own folder (its own git dir, worktrees included). */
export function gitIn(cwd: string, args: string[], opts: GitInOptions = {}): Promise<string> {
  return run(cwd, args, 'utf8', opts) as Promise<string>;
}

/** Like gitIn(), but returns stdout as bytes. */
export function gitInBytes(cwd: string, args: string[], opts: GitInOptions = {}): Promise<Buffer> {
  return run(cwd, args, 'buffer', opts) as Promise<Buffer>;
}

function run(cwd: string, args: string[], encoding: 'utf8' | 'buffer', opts: GitInOptions = {}): Promise<string | Buffer> {
  const fullArgs = [...IDENTITY, ...args];
  const name = args.find((a) => !a.startsWith('-') && !a.includes('/')) ?? args[0];
  return new Promise((resolve, reject) => {
    const child = spawn('git', fullArgs, { cwd, env: opts.env ? { ...process.env, ...opts.env } : process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => err.push(d));
    child.on('error', (e) => reject(new GitError(`git ${name} failed: ${e.message}`, '')));
    child.on('close', (code) => {
      const stderr = Buffer.concat(err).toString('utf8');
      if (code !== 0) return reject(new GitError(`git ${name} failed: ${stderr.trim() || `exit code ${code}`}`, stderr));
      const buf = Buffer.concat(out);
      resolve(encoding === 'utf8' ? buf.toString('utf8') : buf);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(opts.input ?? '');
  });
}

/** Finds the top level of the git repository containing `dir`, or undefined. */
export function findRepoRoot(dir: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile('git', ['rev-parse', '--show-toplevel'], { cwd: dir }, (err, stdout) => {
      resolve(err ? undefined : stdout.trim() || undefined);
    });
  });
}
