import { execFile } from 'node:child_process';

export class GitError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
  ) {
    super(message);
  }
}

/**
 * Runs git against a store: a work tree whose history lives in a separate git
 * directory, so a store inside a project never touches the project's own git.
 */
export function git(gitDir: string, workTree: string, args: string[]): Promise<string> {
  const fullArgs = [
    '--git-dir',
    gitDir,
    '--work-tree',
    workTree,
    '-c',
    'user.name=arteffect',
    '-c',
    'user.email=arteffect@localhost',
    '-c',
    'commit.gpgsign=false',
    '-c',
    'core.autocrlf=false',
    ...args,
  ];
  return new Promise((resolve, reject) => {
    execFile('git', fullArgs, { maxBuffer: 64 * 1024 * 1024, cwd: workTree }, (err, stdout, stderr) => {
      if (err) reject(new GitError(`git ${args[0]} failed: ${stderr.trim() || err.message}`, stderr));
      else resolve(stdout);
    });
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
