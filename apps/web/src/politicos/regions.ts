export type RegionKey =
  | 'AricaParinacota'
  | 'Tarapaca'
  | 'Antofagasta'
  | 'Atacama'
  | 'Coquimbo'
  | 'Valparaiso'
  | 'Metropolitana'
  | 'OHiggins'
  | 'Maule'
  | 'Nuble'
  | 'Biobio'
  | 'Araucania'
  | 'Los_Rios'
  | 'Los_Lagos'
  | 'Aysen'
  | 'Magallanes';

export type RegionDef = {
  key: RegionKey;
  pathId: string;
  label: string;
  aliases: string[];
};

export const REGIONS: RegionDef[] = [
  {
    key: 'AricaParinacota',
    pathId: 'map_chile_AricaParinacota',
    label: 'Arica y Parinacota',
    aliases: ['Arica y Parinacota', 'Arica y Parinacota'],
  },
  {
    key: 'Tarapaca',
    pathId: 'map_chile_Tarapaca',
    label: 'Tarapacá',
    aliases: ['Tarapacá', 'Tarapaca'],
  },
  {
    key: 'Antofagasta',
    pathId: 'map_chile_Antofagasta',
    label: 'Antofagasta',
    aliases: ['Antofagasta'],
  },
  {
    key: 'Atacama',
    pathId: 'map_chile_Atacama',
    label: 'Atacama',
    aliases: ['Atacama'],
  },
  {
    key: 'Coquimbo',
    pathId: 'map_chile_Coquimbo',
    label: 'Coquimbo',
    aliases: ['Coquimbo'],
  },
  {
    key: 'Valparaiso',
    pathId: 'map_chile_Valparaiso',
    label: 'Valparaíso',
    aliases: ['Valparaíso', 'Valparaiso'],
  },
  {
    key: 'Metropolitana',
    pathId: 'map_chile_Metropolitana',
    label: 'Metropolitana',
    aliases: ['Metropolitana', 'Región Metropolitana', 'Metropolitana de Santiago'],
  },
  {
    key: 'OHiggins',
    pathId: 'map_chile_OHiggins',
    label: "O'Higgins",
    aliases: ["O'Higgins", 'OHiggins', 'Libertador General Bernardo O’Higgins', "Libertador Bernardo O'Higgins"],
  },
  {
    key: 'Maule',
    pathId: 'map_chile_Maule',
    label: 'Maule',
    aliases: ['Maule'],
  },
  {
    key: 'Nuble',
    pathId: 'map_chile_Nuble',
    label: 'Ñuble',
    aliases: ['Ñuble', 'Nuble'],
  },
  {
    key: 'Biobio',
    pathId: 'map_chile_Biobio',
    label: 'Biobío',
    aliases: ['Biobío', 'Biobio', 'Bío Bío', 'Bio Bio'],
  },
  {
    key: 'Araucania',
    pathId: 'map_chile_Araucania',
    label: 'La Araucanía',
    aliases: ['La Araucanía', 'Araucanía', 'Araucania'],
  },
  {
    key: 'Los_Rios',
    pathId: 'map_chile_Los_Rios',
    label: 'Los Ríos',
    aliases: ['Los Ríos', 'Los Rios'],
  },
  {
    key: 'Los_Lagos',
    pathId: 'map_chile_Los_Lagos',
    label: 'Los Lagos',
    aliases: ['Los Lagos'],
  },
  {
    key: 'Aysen',
    pathId: 'map_chile_Aysen',
    label: 'Aysén',
    aliases: ['Aysén', 'Aysen', 'Aisén'],
  },
  {
    key: 'Magallanes',
    pathId: 'map_chile_Magallanes',
    label: 'Magallanes',
    aliases: ['Magallanes', 'Magallanes y de la Antártica Chilena'],
  },
];

const aliasIndex = new Map<string, RegionKey>();
for (const region of REGIONS) {
  for (const alias of [region.label, region.key, ...region.aliases]) {
    aliasIndex.set(normalizeRegionName(alias), region.key);
  }
}

export function normalizeRegionName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/region( de| del)?\s+/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function regionKeyFromLabel(value: string | undefined): RegionKey | null {
  if (!value) return null;
  return aliasIndex.get(normalizeRegionName(value)) ?? null;
}
