import { config as loadDotenv } from 'dotenv';
import { createDb, ensureMigratedAndSeeded, sanityCounters } from '@veria/db';
import { eq } from 'drizzle-orm';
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

const SESSION_IMPORT_ONCE = 'once-sesion-bcn';

function indexSessionsOnDeploy(repoRoot: string): void {
  const onRender = process.env.RENDER === 'true' || Boolean(process.env.RENDER_SERVICE_ID);
  if (!onRender) {
    console.log('Indexación de sesiones omitida: este proceso no está en Render.');
    return;
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !process.env.VELUM_API_KEY) {
    console.warn('WARN: deploy sin DATABASE_URL o VELUM_API_KEY; no se indexan las sesiones de la BCN.');
    return;
  }
  console.log('Indexación de sesiones de la BCN: una sola pasada en este deploy.');
  void runSessionImportOnce(repoRoot, databaseUrl);
}

async function runSessionImportOnce(repoRoot: string, databaseUrl: string): Promise<void> {
  try {
    if (await sessionImportAlreadyRan(databaseUrl)) {
      console.log('La indexación de sesiones de la BCN ya corrió. Este deploy no la repite.');
      return;
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`WARN: no pude leer la marca de la indexación (${message}). Se intenta igual.`);
  }
  const child = spawn(process.execPath, ['scripts/ingest/run-session.mjs', '--catalogo', '--si-falta'], {
    cwd: repoRoot,
    stdio: 'inherit',
    env: process.env,
  });
  child.on('error', (err) => console.warn(`WARN: no partió la indexación de sesiones (${err.message}).`));
  child.on('exit', (code) => {
    console.log(`Indexación de sesiones de la BCN terminó con código ${code ?? 'sin código'}.`);
    if (code !== 0) return;
    void markSessionImportDone(databaseUrl);
  });
}

async function sessionImportAlreadyRan(databaseUrl: string): Promise<boolean> {
  const { db, sql } = createDb(databaseUrl);
  try {
    const rows = await db
      .select({ id: sanityCounters.id })
      .from(sanityCounters)
      .where(eq(sanityCounters.id, SESSION_IMPORT_ONCE))
      .limit(1);
    return rows.length > 0;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function markSessionImportDone(databaseUrl: string): Promise<void> {
  const { db, sql } = createDb(databaseUrl);
  try {
    await db.insert(sanityCounters).values({ id: SESSION_IMPORT_ONCE, value: 1 }).onConflictDoNothing();
    console.log('Indexación de sesiones marcada como hecha. Los próximos deploys no la repiten.');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`WARN: la indexación terminó, pero no quedó marcada (${message}).`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('Fatal startup error:', message);
  process.exit(1);
});
