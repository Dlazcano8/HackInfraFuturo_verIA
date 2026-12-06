import { foldName, type NamedPerson, type SearchKbHit } from '@veria/agents';

type RosterName = NamedPerson & { externalIds?: Record<string, string> | null };

export function politicianMentions(
  message: string,
  people: RosterName[],
  preferredIds: string[] = [],
) {
  const aliases = new Map<string, Set<string>>();
  for (const person of people) {
    const parts = foldName(person.nombre).match(/[\p{L}]+/gu) ?? [];
    const surnames = parts.slice(-2).filter((part) => part.length >= 3);
    const role = person.externalIds?.rol;
    for (const alias of [
      parts.join(' '),
      parts.slice(0, -1).join(' '),
      surnames.join(' '),
      ...surnames.flatMap((surname) => [surname, `${parts[0]} ${surname}`]),
      ...(role ? [...surnames, parts.join(' '), parts.slice(0, -1).join(' ')]
        .map((name) => `${foldName(role)} ${name}`) : []),
    ]) {
      if (!alias || (parts.length > 1 && alias === parts[0])) continue;
      const matches = aliases.get(alias) ?? new Set<string>();
      matches.add(person.id);
      aliases.set(alias, matches);
    }
  }

  const words = message.match(/[\p{L}\p{M}]+/gu) ?? [];
  const normalized = words.map(foldName);
  const ids = new Set<string>();
  const ambiguous = new Map<string, string[]>();
  const maxNameLength = Math.max(0, ...[...aliases.keys()].map((alias) => alias.split(' ').length));
  for (let index = 0; index < words.length; index++) {
    for (let length = Math.min(maxNameLength, words.length - index); length > 0; length--) {
      const matches = aliases.get(normalized.slice(index, index + length).join(' '));
      if (!matches) continue;
      const preferred = preferredIds.filter((id) => matches.has(id));
      if (matches.size === 1) ids.add([...matches][0]!);
      else if (preferred.length === 1) ids.add(preferred[0]!);
      else ambiguous.set(words.slice(index, index + length).join(' '), [...matches]);
      index += length - 1;
      break;
    }
  }
  return {
    ids: [...ids],
    ambiguous: [...ambiguous].map(([text, ids]) => ({ text, ids })),
  };
}

export type PoliticianProfile = NamedPerson & {
  externalIds: Record<string, string> | null;
  party: string | null;
  offices: string | null;
};

export function profileEvidence(person: PoliticianProfile): SearchKbHit {
  const data = person.externalIds ?? {};
  const id = `ficha-${person.id}`;
  const fields = [
    ['Cargo según la nómina', person.offices ?? data.rol],
    ['Partido', person.party ?? data.partido],
    ['Distrito', data.distrito],
    ['Circunscripción', data.circunscripcion],
    ['Región', data.region],
    ['Período', data.periodo],
    ['Fecha de corte', data.corte],
    ['Nota de la ficha', data.nota],
  ];
  return {
    sourceId: id,
    chunkId: id,
    title: `Ficha pública · ${person.nombre}`,
    kind: 'serve_record',
    authorityTier: 3,
    url: data.ficha_url ?? data.fuente ?? null,
    references: null,
    publishedAt: null,
    content: [
      person.nombre,
      ...fields.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`),
    ].join('\n'),
    score: 0,
  };
}
