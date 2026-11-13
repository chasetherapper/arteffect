import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { decodeFile, type FileContent } from './manifest.js';

/**
 * Models as code: a CAD exhibit can keep the script that makes it (`source`, e.g. a
 * CadQuery model.py or an OpenSCAD model.scad) next to the exported file it shows
 * (`entry`, e.g. model.step). Building runs the script and returns the new entry.
 */
export interface BuildOptions {
  /** Python to run .py sources with (default: $ARTEFFECT_PYTHON, then python3). */
  python?: string;
  /** OpenSCAD binary for .scad sources (default: $ARTEFFECT_OPENSCAD, then openscad). */
  openscad?: string;
  timeoutMs?: number;
}

export interface BuildResult {
  content: FileContent;
  log: string;
}

export class BuildError extends Error {
  constructor(
    message: string,
    readonly log: string,
  ) {
    super(log.trim() ? `${message}\n${log.trim()}` : message);
  }
}

/** The command that turns `source` into `entry`, run inside the exhibit's folder. */
export function buildCommand(source: string, entry: string, opts: BuildOptions = {}): [string, string[]] {
  if (/\.py$/i.test(source)) return [opts.python ?? process.env.ARTEFFECT_PYTHON ?? 'python3', [source]];
  if (/\.scad$/i.test(source)) return [opts.openscad ?? process.env.ARTEFFECT_OPENSCAD ?? 'openscad', ['-o', entry, source]];
  if (/\.(m?js|cjs)$/i.test(source)) return [process.execPath, [source]];
  throw new Error(`Don't know how to build ${source}: use a .py (CadQuery, build123d) or .scad (OpenSCAD) script`);
}

/**
 * Write the exhibit's files to a scratch folder, run the source there, and read back the entry.
 * The script gets ARTEFFECT_OUTPUT (the absolute path to write) and ARTEFFECT_ENTRY (its name).
 */
export async function buildModel(files: Record<string, FileContent>, source: string, entry: string, opts: BuildOptions = {}): Promise<BuildResult> {
  if (!(source in files)) throw new Error(`Source file "${source}" is missing`);
  const dir = await mkdtemp(join(tmpdir(), 'arteffect-build-'));
  try {
    for (const [path, content] of Object.entries(files)) {
      const dest = resolve(dir, path);
      if (relative(dir, dest).startsWith('..')) continue;
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, content);
    }
    const out = resolve(dir, entry);
    await mkdir(dirname(out), { recursive: true });
    await rm(out, { force: true });
    const [cmd, args] = buildCommand(source, entry, opts);
    const log = await new Promise<string>((done, fail) => {
      execFile(
        cmd,
        args,
        {
          cwd: dir,
          timeout: opts.timeoutMs ?? 120_000,
          maxBuffer: 16 * 1024 * 1024,
          env: { ...process.env, ARTEFFECT_OUTPUT: out, ARTEFFECT_ENTRY: entry },
        },
        (err, stdout, stderr) => {
          const text = `${stdout}${stderr}`;
          if (!err) return done(text);
          const e = err as NodeJS.ErrnoException & { killed?: boolean };
          if (e.code === 'ENOENT') return fail(new BuildError(`${cmd} isn't installed. Pass --python <path> (or set ARTEFFECT_PYTHON) to use another one.`, ''));
          fail(new BuildError(e.killed ? `${source} took too long and was stopped.` : `${source} failed.`, text));
        },
      );
    });
    let content: Buffer;
    try {
      content = await readFile(out);
    } catch {
      throw new BuildError(`${source} ran but didn't write ${entry}. Export to the path in the ARTEFFECT_OUTPUT environment variable.`, log);
    }
    if (!content.length) throw new BuildError(`${source} wrote an empty ${entry}.`, log);
    return { content: decodeFile(content), log };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
