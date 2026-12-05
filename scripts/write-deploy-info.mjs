/**
 * Writes deploy metadata for the API (branch, commit, message, time).
 * Run from repo root or apps/api during `pnpm --filter @veria/api build`.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, '..');
const apiSrc = path.join(root, 'apps/api/src');
const apiDist = path.join(root, 'apps/api/dist');

function git(cmd) {
  try {
    return execSync(cmd, { cwd: root, encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

const info = {
  branch:
    process.env.RENDER_GIT_BRANCH ||
    process.env.VERIA_GIT_BRANCH ||
    git('git rev-parse --abbrev-ref HEAD') ||
    'unknown',
  commit:
    process.env.RENDER_GIT_COMMIT ||
    process.env.VERIA_GIT_COMMIT ||
    git('git rev-parse HEAD') ||
    null,
  commitMessage:
    process.env.VERIA_GIT_COMMIT_MESSAGE ||
    git('git log -1 --pretty=%s') ||
    null,
  deployedAt: process.env.VERIA_DEPLOYED_AT || new Date().toISOString(),
  service: process.env.RENDER_SERVICE_NAME || 'veria-api',
};

const payload = `${JSON.stringify(info, null, 2)}\n`;

for (const dir of [apiSrc, apiDist]) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'deploy-info.generated.json'), payload);
}

console.log(
  `Wrote deploy-info: ${info.branch} @ ${(info.commit || '').slice(0, 7)} — ${info.commitMessage}`,
);
