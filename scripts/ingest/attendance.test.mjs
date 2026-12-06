import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { foldName, parseCountPair, parseFichaAttendanceHtml, parsePercent } from './attendance.mjs';

const sampleHtml = `
<div><p class="x">Presente</p>
<p class="y">94,1%</p>
<p class="z">96 de 102 sesiones de sala</p></div>
<div><p>Ausente con justificación</p>
<p>5,9%</p>
<p>6 sesiones</p></div>
<div><p>Ausente sin justificación registrada</p>
<p>0%</p>
<p>0 sesiones</p></div>
<table><tbody>
<tr><th>mar 2026</th><td>8</td><td>0</td><td>0</td></tr>
<tr><th>oct 2026</th><td>8</td><td>4</td><td>0</td></tr>
</tbody></table>
<section><h2>Justificaciones registradas</h2>
<table><tbody>
<tr><td>Permiso especial Comités Parlamentarios</td><td>4</td></tr>
<tr><td>Permiso por motivos particulares sin goce de Dieta (Art. 42)</td><td>2</td></tr>
</tbody></table></section>
<p>actualizado el 29-11-2026, 03:30 p. m.</p>
`;

describe('attendance parser', () => {
  it('folds names without accents', () => {
    assert.equal(foldName('José Antonio Kast Rist'), 'jose antonio kast rist');
  });

  it('reads percentages and session counts', () => {
    assert.equal(parsePercent('94,1%'), 0.941);
    assert.deepEqual(parseCountPair('96 de 102 sesiones de sala'), { present: 96, computable: 102 });
  });

  it('extracts the ficha pública attendance summary', () => {
    const row = parseFichaAttendanceHtml(sampleHtml, {
      personId: '672c0819-ddcd-5c17-8947-3662f54eba7e',
      nombre: 'Agustín Romero Leiva',
      role: 'diputado',
      sourceUrl: 'https://fichapublica.cl/persona/agustin-romero-leiva/asistencia',
    });
    assert.equal(row.present, 96);
    assert.equal(row.justified, 6);
    assert.equal(row.absent, 0);
    assert.equal(row.computable, 102);
    assert.equal(row.rate, 0.9412);
    assert.deepEqual(row.months[0], { month: '2026-03', present: 8, justified: 0, absent: 0 });
    assert.equal(row.justifications[0].reason, 'Permiso especial Comités Parlamentarios');
    assert.equal(row.asOf, '2026-11-29T00:00:00.000Z');
  });
});
