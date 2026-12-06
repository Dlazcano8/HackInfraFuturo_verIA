import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePatrimonyPage, patrimonyUrl } from './patrimony.mjs';

const person = {
  id: '92815eed-c1c2-5cbe-93d7-350a85f99018',
  nombre: 'Diputado de Prueba',
  role: 'diputado',
  ficha: 'https://fichapublica.cl/persona/diputado-de-prueba',
};

const page = `
  <h2>Última declaración publicada</h2>
  <p>Consejo para la Transparencia · <span>05-12-2026</span></p>
  <p>01-09-2026<!-- --> · RECTIFICACIÓN VOLUNTARIA · como diputado/da (CÁMARA DE DIPUTADOS) ·
    <a href="https://www.infoprobidad.cl/Declaracion/Declaracion?ID=42">ver declaración oficial</a>
  </p>
  <p>Inmuebles</p><p>0</p><p>Vehículos</p><p>0</p>
  <p>Participaciones en sociedades</p><p>1</p>
  <p>Pasivo global declarado</p><p>—</p>
  <h2>Evolución de lo declarado</h2><p>Dato de otra declaración</p>
  <h2>Contenido de la última declaración</h2>
  <section aria-labelledby="cat-ACCION_DERECHO">
    <h3>Acciones y derechos <span>(<!-- -->1<!-- -->)</span></h3>
    <ul><li><div><p>Sociedad A &amp; B</p><p>País: CHILE · Cantidad o porcentaje: 10 · Domicilio: omitido</p></div>
      <p>$1.200.000<span>Valor corriente o libro</span></p>
    </li></ul>
  </section>
  <h2>Historial de declaraciones</h2>
  <a href="https://www.infoprobidad.cl/Declaracion/Declaracion?ID=10">declaración anterior</a>
`;

test('extracts only the latest parliamentary rectification with its exact source and values', () => {
  const data = parsePatrimonyPage(page, person);
  assert.equal(data.personId, person.id);
  assert.equal(data.declarationId, '42');
  assert.equal(data.date, '2026-09-01');
  assert.equal(data.sourceDate, '2026-12-05');
  assert.equal(data.type, 'RECTIFICACIÓN VOLUNTARIA');
  assert.equal(data.declaredOffice, 'diputado/da (CÁMARA DE DIPUTADOS)');
  assert.equal(data.officialUrl, 'https://www.infoprobidad.cl/Declaracion/Declaracion?ID=42');
  assert.deepEqual(data.summary, { properties: 0, vehicles: 0, companies: 1, debt: null });
  assert.deepEqual(data.categories[0].items, [
    {
      title: 'Sociedad A & B',
      details: 'País: CHILE · Cantidad o porcentaje: 10',
      amount: { value: '$1.200.000', label: 'Valor corriente o libro' },
    },
  ]);
});

test('retains a published zero and distinguishes the profile role from the declared office', () => {
  const zero = page.replace('<p>—</p>', '<p>$ 0</p><p>$0</p>');
  assert.equal(parsePatrimonyPage(zero, person).summary.debt, '$0');
  const otherOffice = parsePatrimonyPage(page, { ...person, role: 'senador' });
  assert.equal(otherOffice.role, 'senador');
  assert.equal(otherOffice.declaredOffice, 'diputado/da (CÁMARA DE DIPUTADOS)');
});

test('keeps a published declaration without assets as a distinct state', () => {
  const empty = page
    .replace('<p>1</p>', '<p>0</p>')
    .replace(
      /<section[\s\S]*?<\/section>/,
      '<p>La declaración no informa bienes ni actividades.</p>',
    );
  const result = parsePatrimonyPage(empty, person);
  assert.equal(result.declarationId, '42');
  assert.deepEqual(result.categories, []);
});

test('rejects untrusted URLs and a partial page without discarding the last valid declaration', () => {
  assert.equal(patrimonyUrl(person.ficha), person.ficha + '/patrimonio');
  assert.throws(() => patrimonyUrl('https://fichapublica.cl.example.org/persona/diputado'));
  assert.throws(
    () => parsePatrimonyPage(page.replace('<p>1</p>', '<p>2</p>'), person),
    /no coincide/,
  );
  assert.throws(() => parsePatrimonyPage('<h1>Error en la web</h1>', person), /bloques/);
});
