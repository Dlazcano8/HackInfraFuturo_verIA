export type DeployInfo = {
  branch: string;
  commit: string | null;
  deployedAt: string;
  service: string;
};

/** Approximate deploy/boot time of this API process. */
const processStartedAt = new Date().toISOString();

/**
 * Render injects RENDER_GIT_BRANCH / RENDER_GIT_COMMIT on git-connected services.
 * Locally falls back to VERIA_* overrides or "local".
 */
export function getDeployInfo(): DeployInfo {
  const branch =
    process.env.RENDER_GIT_BRANCH ??
    process.env.VERIA_GIT_BRANCH ??
    'local';

  const commit =
    process.env.RENDER_GIT_COMMIT ?? process.env.VERIA_GIT_COMMIT ?? null;

  const deployedAt = process.env.VERIA_DEPLOYED_AT ?? processStartedAt;

  const service = process.env.RENDER_SERVICE_NAME ?? 'veria-api';

  return {
    branch,
    commit: commit ? commit.slice(0, 7) : null,
    deployedAt,
    service,
  };
}
