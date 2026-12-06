import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatChange, readBudget } from './dipres.mjs';

const program = `<pi:LeyDePresupuesto partida="16" capitulo="02" programa="01">
  <pi:CuentasPresupuestos><pi:totalGastosCLP>14964254548</pi:totalGastosCLP></pi:CuentasPresupuestos>
</pi:LeyDePresupuesto>`;
const report = (programs) => `<pi:PresupuestoInicial xmlns:pi="urn:dipres">
  <pi:informe>PI</pi:informe><pi:periodo>00</pi:periodo><pi:ejercicio>2026</pi:ejercicio>
  ${programs}
</pi:PresupuestoInicial>`;

test('lee el total exacto del programa y valida año y unicidad', () => {
  assert.equal(readBudget(report(program), 2026, '16.02.01'), 14964254548n);
  assert.throws(() => readBudget(report(program), 2025, '16.02.01'));
  assert.throws(() => readBudget(report(program), 2026, '16.02.02'));
  assert.throws(() => readBudget(report(program + program), 2026, '16.02.01'));
});

test('calcula y redondea la variación con enteros', () => {
  assert.equal(formatChange(300n, 310n), '3,33 %');
  assert.equal(formatChange(300n, 290n), '-3,33 %');
  assert.equal(formatChange(20_000n, 20_001n), '0,01 %');
  assert.throws(() => formatChange(0n, 1n));
});
