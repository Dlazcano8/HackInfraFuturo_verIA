import { createDb, storeChileSource } from '../../packages/db/dist/index.js';
import { formatChange, readBudget } from './dipres.mjs';

const programCode = '16.02.01';
const sources = [
  { year: 2025, url: 'https://www.dipres.gob.cl/597/articles-354806_doc_xml.xml' },
  { year: 2026, url: 'https://www.dipres.gob.cl/597/articles-397499_doc_xml.xml' },
];
const { DATABASE_URL } = process.env;
if (!DATABASE_URL) throw new Error('Configura DATABASE_URL.');

const [previous, current] = await Promise.all(
  sources.map(async (source) => {
    const response = await fetch(source.url, {
      redirect: 'error',
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) throw new Error(`DIPRES ${source.year} HTTP ${response.status}`);
    const amount = readBudget(await response.text(), source.year, programCode);
    return { ...source, amount };
  }),
);

const change = formatChange(previous.amount, current.amount);
const formatted = new Intl.NumberFormat('es-CL');
const title = 'DIPRES — presupuesto inicial de FONASA, programa 16.02.01, 2025 y 2026';
const body = [
  'Comparación del total de gastos del presupuesto inicial aprobado del programa Fondo Nacional de Salud (FONASA), partida 16, capítulo 02, programa 01, Ministerio de Salud.',
  ...[previous, current].map(
    (row) =>
      `${row.year}: ${formatted.format(row.amount)} miles de pesos chilenos nominales. XML oficial: ${row.url}`,
  ),
  `Variación nominal de 2025 a 2026: ${change}. Cálculo: (monto 2026 − monto 2025) ÷ monto 2025 × 100. La comparación corresponde al programa 16.02.01 y al presupuesto inicial.`,
].join('\n');

const { db, sql } = createDb(DATABASE_URL);
try {
  const changed = await storeChileSource(
    db,
    {
      id: 'cl-dipres-pi-16-02-01-2025-2026',
      kind: 'ministry_doc',
      title,
      body,
      url: current.url,
      authorityTier: 5,
      metadata: {
        publisher: 'Dirección de Presupuestos',
        ministry: 'Ministerio de Hacienda',
        locator: `Programa ${programCode}, totalGastosCLP`,
        budgetType: 'initial',
        unit: 'CLP_thousands_nominal',
        figures: [previous, current].map((row) => ({ ...row, amount: row.amount.toString() })),
        change,
      },
    },
    [body],
    { refresh: true },
  );
  console.log(`${changed ? 'Importación aplicada' : 'Sin cambios'}: FONASA 2025–2026, ${change}.`);
} finally {
  await sql.end({ timeout: 5 });
}
