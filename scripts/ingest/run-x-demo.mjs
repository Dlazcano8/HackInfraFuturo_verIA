import { indexCuratedXPosts } from '../../packages/db/dist/index.js';

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) throw new Error('Configura DATABASE_URL para cargar la muestra de X.');
await indexCuratedXPosts(DATABASE_URL);
