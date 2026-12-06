import { XMLParser, XMLValidator } from 'fast-xml-parser';

const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  parseTagValue: false,
  processEntities: false,
});

export function readBudget(xml, year, programCode) {
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('XML de DIPRES inválido');
  }
  const report = parser.parse(xml).PresupuestoInicial;
  if (report?.informe !== 'PI' || report.periodo !== '00' || report.ejercicio !== String(year)) {
    throw new Error(`El archivo no corresponde al presupuesto inicial de ${year}`);
  }
  const programs = [report.LeyDePresupuesto ?? []]
    .flat()
    .filter(
      (entry) =>
        [entry['@_partida'], entry['@_capitulo'], entry['@_programa']].join('.') === programCode,
    );
  const amount = programs[0]?.CuentasPresupuestos?.totalGastosCLP;
  if (programs.length !== 1 || typeof amount !== 'string' || !/^[0-9]+$/.test(amount)) {
    throw new Error(`Total de gastos ausente o ambiguo para ${programCode} en ${year}`);
  }
  return BigInt(amount);
}

export function formatChange(previous, current) {
  if (previous <= 0n || current < 0n)
    throw new Error('Montos incompatibles con una variación porcentual');
  const delta = current - previous;
  const absolute = delta < 0n ? -delta : delta;
  const hundredths = (absolute * 10_000n + previous / 2n) / previous;
  const sign = delta < 0n && hundredths > 0n ? '-' : '';
  return `${sign}${hundredths / 100n},${String(hundredths % 100n).padStart(2, '0')} %`;
}
