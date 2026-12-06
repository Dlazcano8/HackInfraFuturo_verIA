import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billSchema } from '@veria/shared';
import {
  confirmsBillTitle,
  mentionedBulletins,
  officialBillCandidates,
  storeMissingWebBill,
  summarizeWebBill,
} from './bill-web.js';

const source =
  'https://opendata.camara.cl/camaradiputados/WServices/WSLegislativo.asmx/retornarProyectoLey?prmNumeroBoletin=17737-14';
const project = billSchema.parse({
  bulletin: '17737-14',
  title: 'Proyecto sobre certificados de residencia en condominios',
  summary: 'Faculta a los administradores de condominios para emitir certificados de residencia.',
  status: 'En tramitación',
  origin: 'Cámara de Diputadas y Diputados',
  introducedAt: '2026-08-10',
  activityAt: '2026-12-01',
  url: source,
  timeline: [],
  votes: [],
  news: [],
  statements: [],
});

test('normaliza el boletín y descarta fechas al seleccionar un proyecto', () => {
  assert.deepEqual(mentionedBulletins('17.737-14 y 17737 - 14 al 2026-12-01'), ['17737-14']);
  assert.deepEqual(mentionedBulletins('¿Qué ocurrió el 2026-12-01?'), []);
});

test('una consulta por título exige un boletín de una fuente legislativa y un título coincidente', () => {
  assert.deepEqual(
    officialBillCandidates([
      { url: source, title: 'Ficha', content: '' },
      { url: 'https://www.senado.cl/informacion', title: 'Boletín N° 17.737-14', content: '' },
      { url: 'https://camara.cl.example.org/', title: 'Boletín 12345-67', content: '' },
      { url: 'source is invalid', title: 'Boletín 12345-67', content: '' },
    ]),
    ['17737-14'],
  );
  assert(
    confirmsBillTitle(
      project,
      '¿En qué está el proyecto de certificados de residencia para condominios?',
    ),
  );
  assert(!confirmsBillTitle(project, '¿En qué está el proyecto de sanciones viales?'));
});

test('solo persiste el boletín verificado y reutiliza el proyecto después de la primera carga', async () => {
  let stored: typeof project | null = null;
  let loads = 0;
  const operations = {
    find: async () => stored,
    load: async () => {
      loads += 1;
      return project;
    },
    save: async (bill: typeof project) => {
      stored = bill;
      return true;
    },
  };

  assert.equal(await storeMissingWebBill('18888-13', operations), null);
  assert.equal(await storeMissingWebBill(project.bulletin, operations, () => false), null);
  assert.equal(stored, null);
  assert.deepEqual(await storeMissingWebBill(project.bulletin, operations), project);
  assert.deepEqual(await storeMissingWebBill(project.bulletin, operations), project);
  assert.equal(loads, 3);
});

test('guarda una explicación clara sin cambiar el título oficial ni los datos del proyecto', async () => {
  const original = { ...project, summary: project.title };
  const updated = await summarizeWebBill(
    original,
    async () =>
      '{"summary":"Propone que los administradores de condominios puedan emitir certificados de residencia."}',
  );
  assert.equal(
    updated.summary,
    'Propone que los administradores de condominios puedan emitir certificados de residencia.',
  );
  assert.deepEqual({ ...updated, summary: original.summary }, original);
  assert.deepEqual(
    await summarizeWebBill(
      original,
      async () => '{"summary":"Busca exigir certificados cada 90 días."}',
    ),
    original,
  );
});
