/**
 * Percepción de partidos, de más liberal a más conservador.
 * Sirve para ordenar y mostrar la distribución. No es una medición.
 */
export const PROGRAM_EMPHASES = [
  {
    key: 'mas_liberal',
    label: 'Más liberal',
    hint: 'El tramo más liberal',
    color: '#4d5f99',
  },
  {
    key: 'liberal',
    label: 'Liberal',
    hint: 'Liberal',
    color: '#2f8578',
  },
  {
    key: 'centro',
    label: 'Centro',
    hint: 'Centro',
    color: '#a6843d',
  },
  {
    key: 'conservador',
    label: 'Conservador',
    hint: 'Conservador',
    color: '#b85a48',
  },
  {
    key: 'mas_conservador',
    label: 'Más conservador',
    hint: 'El tramo más conservador',
    color: '#8a556f',
  },
] as const;

export type ProgramEmphasis = (typeof PROGRAM_EMPHASES)[number]['key'];

const EMPHASIS_KEYS = new Set<string>(PROGRAM_EMPHASES.map((item) => item.key));

export function isProgramEmphasis(value: string): value is ProgramEmphasis {
  return EMPHASIS_KEYS.has(value);
}
