import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type DeployInfo = {
  branch: string;
  commit: string | null;
  commitMessage: string | null;
  deployedAt: string;
  service: string;
};

const processStartedAt = new Date().toISOString();
const here = path.dirname(fileURLToPath(import.meta.url));

function git(cmd: string): string | null {
  try {
    return execSync(cmd, { encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

function readGenerated(): Partial<DeployInfo> | null {
  try {
    const raw = readFileSync(path.join(here, 'deploy-info.generated.json'), 'utf8');
    return JSON.parse(raw) as Partial<DeployInfo>;
  } catch {
    return null;
  }
}

/**
 * Prefer build-time JSON (Render). Fall back to git + env for local `tsx` dev.
 */
export function getDeployInfo(): DeployInfo {
  const generated = readGenerated();

  const branch =
    generated?.branch ??
    process.env.RENDER_GIT_BRANCH ??
    process.env.VERIA_GIT_BRANCH ??
    git('git rev-parse --abbrev-ref HEAD') ??
    'local';

  const commit =
    generated?.commit ??
    process.env.RENDER_GIT_COMMIT ??
    process.env.VERIA_GIT_COMMIT ??
    git('git rev-parse HEAD') ??
    null;

  const commitMessage =
    generated?.commitMessage ??
    process.env.VERIA_GIT_COMMIT_MESSAGE ??
    git('git log -1 --pretty=%s') ??
    null;

  const deployedAt =
    generated?.deployedAt ?? process.env.VERIA_DEPLOYED_AT ?? processStartedAt;

  const service =
    generated?.service ?? process.env.RENDER_SERVICE_NAME ?? 'veria-api';

  return { branch, commit, commitMessage, deployedAt, service };
}
