import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Resolves the configured git user.name for the given repository directory.
 * Returns undefined if git is unavailable or user.name is not configured.
 */
export async function resolveGitAuthor(repoRoot: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync('git', ['config', 'user.name'], {
      cwd: repoRoot,
    });
    const name = stdout.trim();
    return name || undefined;
  } catch {
    return undefined;
  }
}
