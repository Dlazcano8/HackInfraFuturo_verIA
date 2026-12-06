import { config as loadDotenv } from 'dotenv';
import { ensureMigratedAndSeeded } from '@veria/db';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { loadEnv } from './env.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
loadDotenv({ path: path.join(rootDir, '.env') });

async function main(): Promise<void> {
  const env = loadEnv();

  if (env.NODE_ENV !== 'test' && env.DATABASE_URL) {
    try {
      console.log('Ensuring database migrations, seed (if empty), and Chile roster upsert...');
      await ensureMigratedAndSeeded(env.DATABASE_URL);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(
        `WARN: DB migrate/seed failed (${message}). API will still serve /health for deploy smoke.`,
      );
    }
  } else if (env.NODE_ENV !== 'test') {
    console.warn('WARN: DATABASE_URL not set; skipping migrate/seed.');
  }

  const app = await buildApp(env);
  await app.listen({ port: env.PORT, host: '0.0.0.0' });
  app.log.info(`VerIA API listening on :${env.PORT}`);
  indexSessionsOnDeploy(rootDir);
}

function indexSessionsOnDeploy(repoRoot: string): void {
  if (process.env.RENDER !== 'true') return;
  if (!process.env.DATABASE_URL || !process.env.VELUM_API_KEY) {
    console.warn('WARN: deploy sin DATABASE_URL o VELUM_API_KEY; no se indexan las sesiones de la BCN.');
    return;
  }
  const child = spawn(process.execPath, ['scripts/ingest/run-session.mjs', '--catalogo', '--si-falta'], {
    cwd: repoRoot,
    stdio: 'inherit',
    env: process.env,
  });
  child.on('error', (err) => console.warn(`WARN: no partió la indexación de sesiones (${err.message}).`));
  child.on('exit', (code) => console.log(`Indexación de sesiones de la BCN terminó con código ${code ?? 'sin código'}.`));
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('Fatal startup error:', message);
  process.exit(1);
});
