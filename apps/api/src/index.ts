import { config as loadDotenv } from 'dotenv';
import { ensureMigratedAndSeeded } from '@veria/db';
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
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('Fatal startup error:', message);
  process.exit(1);
});
