import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const personsPath = path.join(root, 'data/processed/cl-persons.json');
const outPath = path.join(root, 'data/processed/asistencias-congreso-cl.json');

const OPEN_DATA = {
  camara: 'https://api.congresovisible.cl/api/open-data/asistencia.json?chamber=camara',
  senado: 'https://api.congresovisible.cl/api/open-data/asistencia.json?chamber=senado',
};

export function foldName(value) {
  return String(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parsePercent(raw) {
  const match = String(raw).replace(/\./g, '').replace(',', '.').match(/(\d+(?:\.\d+)?)\s*%/);
  return match ? Number(match[1]) / 100 : null;
}

export function parseCountPair(raw) {
  const match = String(raw).match(/(\d+)\s+de\s+(\d+)/i);
  if (!match) return null;
  return { present: Number(match[1]), computable: Number(match[2]) };
}

export function parseFichaAttendanceHtml(html, { personId, nombre, role, sourceUrl }) {
  const presentBlock = html.match(
    /Presente<\/p>\s*<p[^>]*>\s*([\d.,]+%)\s*<\/p>\s*<p[^>]*>\s*([^<]*?)\s*<\/p>/i,
  );
  const justifiedBlock = html.match(
    /Ausente con justificación<\/p>\s*<p[^>]*>\s*([\d.,]+%)\s*<\/p>\s*<p[^>]*>\s*([^<]*?)\s*<\/p>/i,
  );
  const absentBlock = html.match(
    /Ausente sin justificación registrada<\/p>\s*<p[^>]*>\s*([\d.,]+%)\s*<\/p>\s*<p[^>]*>\s*([^<]*?)\s*<\/p>/i,
  );
  const pair = presentBlock ? parseCountPair(presentBlock[2]) : null;
  const justified = justifiedBlock ? Number((justifiedBlock[2].match(/\d+/) ?? [])[0] ?? 0) : 0;
  const absent = absentBlock ? Number((absentBlock[2].match(/\d+/) ?? [])[0] ?? 0) : 0;
  if (!pair) return null;

  const months = [];
  const monthRe =
    /<tr>\s*<th>([a-záéíóúñ]+)\s+(\d{4})<\/th>\s*<td>(\d+)<\/td>\s*<td>(\d+)<\/td>\s*<td>(\d+)<\/td>\s*<\/tr>/gi;
  const monthMap = {
    ene: '01',
    feb: '02',
    mar: '03',
    abr: '04',
    may: '05',
    jun: '06',
    jul: '07',
    ago: '08',
    sept: '09',
    sep: '09',
    oct: '10',
    nov: '11',
    dic: '12',
  };
  for (const match of html.matchAll(monthRe)) {
    const key = foldName(match[1]).slice(0, 4);
    const month = monthMap[key] ?? monthMap[key.slice(0, 3)];
    if (!month) continue;
    months.push({
      month: `${match[2]}-${month}`,
      present: Number(match[3]),
      justified: Number(match[4]),
      absent: Number(match[5]),
    });
  }

  const justifications = [];
  const justBody = html.match(
    /Justificaciones registradas[\s\S]*?<tbody[^>]*>([\s\S]*?)<\/tbody>/i,
  );
  if (justBody) {
    for (const row of justBody[1].matchAll(
      /<tr[^>]*>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>(\d+)<\/td>\s*<\/tr>/gi,
    )) {
      const reason = row[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (reason) justifications.push({ reason, sessions: Number(row[2]) });
    }
  }

  const asOfMatch = html.match(/actualizado el\s+(\d{2})-(\d{2})-(\d{4})/i);
  const asOf = asOfMatch
    ? new Date(Date.UTC(Number(asOfMatch[3]), Number(asOfMatch[2]) - 1, Number(asOfMatch[1]))).toISOString()
    : new Date().toISOString();

  const official =
    role === 'senador' ? 'Senado de la República de Chile' : 'Cámara de Diputadas y Diputados';

  return {
    personId,
    nombre,
    chamber: role === 'senador' ? 'senado' : 'camara',
    role,
    present: pair.present,
    justified,
    absent,
    computable: pair.computable,
    rate: Number((pair.present / Math.max(1, pair.computable)).toFixed(4)),
    months,
    justifications,
    sourceUrl,
    officialSource: official,
    asOf,
  };
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'VerIA/0.1 (+https://github.com/Dlazcano8/HackInfraFuturo_verIA)' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} para ${url}`);
  return response.text();
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'VerIA/0.1 (+https://github.com/Dlazcano8/HackInfraFuturo_verIA)' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} para ${url}`);
  return response.json();
}

async function mapLimit(items, limit, worker) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        out[index] = await worker(items[index], index);
      }
    }),
  );
  return out;
}

export async function buildAttendanceCatalog({
  persons,
  fetchOpenData = fetchJson,
  fetchPage = fetchText,
  concurrency = 8,
} = {}) {
  const legislators = persons.filter((person) => {
    const rol = person.external_ids?.rol;
    return (rol === 'diputado' || rol === 'senador') && person.external_ids?.ficha_url;
  });

  const openRows = new Map();
  for (const chamber of ['camara', 'senado']) {
    const payload = await fetchOpenData(OPEN_DATA[chamber]);
    for (const row of payload.registros ?? []) {
      openRows.set(foldName(row.nombre), {
        chamber,
        present: row.sesiones_presente,
        computable: row.sesiones_computables,
        rate: row.tasa_asistencia,
        asOf: payload.datosAl,
        officialSource: payload.fuente,
      });
    }
  }

  const records = [];
  const missing = [];
  await mapLimit(legislators, concurrency, async (person) => {
    const role = person.external_ids.rol;
    const sourceUrl = `${person.external_ids.ficha_url.replace(/\/$/, '')}/asistencia`;
    let parsed = null;
    try {
      parsed = parseFichaAttendanceHtml(await fetchPage(sourceUrl), {
        personId: person.id,
        nombre: person.nombre,
        role,
        sourceUrl,
      });
    } catch {
      parsed = null;
    }

    if (parsed) {
      records.push(parsed);
      return;
    }

    const fallback = openRows.get(foldName(person.nombre));
    if (!fallback) {
      missing.push(person.nombre);
      return;
    }
    records.push({
      personId: person.id,
      nombre: person.nombre,
      chamber: fallback.chamber,
      role,
      present: fallback.present,
      justified: 0,
      absent: Math.max(0, fallback.computable - fallback.present),
      computable: fallback.computable,
      rate: Number(Number(fallback.rate).toFixed(4)),
      months: [],
      justifications: [],
      sourceUrl,
      officialSource: fallback.officialSource,
      asOf: fallback.asOf ?? new Date().toISOString(),
    });
  });

  records.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { records, missing, expected: legislators.length };
}

export async function ingestAttendance() {
  const persons = JSON.parse(await readFile(personsPath, 'utf8'));
  const { records, missing, expected } = await buildAttendanceCatalog({ persons });
  await writeFile(outPath, `${JSON.stringify(records, null, 2)}\n`);
  return { path: outPath, count: records.length, expected, missing };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await ingestAttendance();
  console.log(
    `Asistencias: ${result.count}/${result.expected} en ${path.relative(root, result.path)}` +
      (result.missing.length ? `; sin dato: ${result.missing.length}` : ''),
  );
}
