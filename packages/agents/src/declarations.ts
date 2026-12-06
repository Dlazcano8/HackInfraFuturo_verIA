const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'san']);

export type NamedPerson = { id: string; nombre: string };

export type ChatEvidenceHit = { chunkId: string };

export function foldName(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Personas cuyo nombre o apellido aparece en el texto. */
export function personIdsNamed(message: string, people: NamedPerson[]): string[] {
  const haystack = ` ${foldName(message)} `;
  const ids: string[] = [];
  for (const person of people) {
    const tokens = foldName(person.nombre)
      .split(/\s+/)
      .filter((token) => token.length >= 4 && !PARTICLES.has(token));
    if (!tokens.length) continue;
    const full = tokens.join(' ');
    const mentioned =
      haystack.includes(` ${full} `) ||
      tokens.some((token) => haystack.includes(` ${token} `));
    if (mentioned) ids.push(person.id);
  }
  return ids;
}

export function declarationTitle(nombre: string, now: Date): string {
  const when = now.toLocaleString('es-CL', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Santiago',
  });
  return `Declaración de ${nombre} — ${when}`;
}

/** En el chat del político sus declaraciones van primero. En el general, después de las noticias. */
export function assembleChatEvidence<T extends ChatEvidenceHit>(input: {
  mode: 'general' | 'politico';
  statements: T[];
  news: T[];
}): T[] {
  const ordered = input.mode === 'politico' ? [...input.statements, ...input.news] : [...input.news, ...input.statements];
  const seen = new Set<string>();
  return ordered.filter((hit) => {
    if (seen.has(hit.chunkId)) return false;
    seen.add(hit.chunkId);
    return true;
  });
}
