export { createDb, type Db } from './client.js';
export { runMigrations } from './migrate.js';
export { seedIfEmpty, ensureMigratedAndSeeded } from './seed.js';
export { CHILE_NEWS_KB_ID, findEvidence, hasNews, storeChileSource, storeNews } from './news.js';
export {
  DECLARATIONS_KB_ID,
  findStatements,
  mergeHits,
  recentStatements,
  saveDeclaration,
  type DeclarationDraft,
  type StatementHit,
} from './statements.js';
export * from './schema.js';
