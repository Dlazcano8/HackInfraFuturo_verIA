import { indexCongressAttendance } from '../../packages/db/dist/index.js';
import { ingestAttendance } from './attendance.mjs';

const result = await ingestAttendance();
console.log(
  `Asistencias recolectadas: ${result.count}/${result.expected}` +
    (result.missing.length ? ` (sin dato: ${result.missing.length})` : ''),
);

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) {
  console.log('Sin DATABASE_URL: se guardó el JSON y no se indexó en Postgres.');
  process.exit(0);
}
await indexCongressAttendance(DATABASE_URL);
