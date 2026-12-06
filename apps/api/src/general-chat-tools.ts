import {
  attendanceEvidence,
  createEmbeddingProvider,
  getAttendance,
  loadAttendanceRankingEvidence,
  searchKb,
  type GeneralToolCall,
  type SearchKbHit,
} from '@veria/agents';
import {
  POLLS_KB_ID,
  billEvidence,
  findPatrimonyEvidence,
  findPersonPosts,
  findStatements,
  readBills,
  type Db,
} from '@veria/db';
import { politicianMentions, profileEvidence, type PoliticianProfile } from './politician-chat.js';

function note(id: string, content: string): SearchKbHit {
  return {
    sourceId: id,
    chunkId: `${id}-0`,
    title: 'Nómina',
    kind: 'wiki',
    authorityTier: 3,
    url: null,
    references: null,
    publishedAt: null,
    content,
    score: 1,
  };
}

function resolvePeople(text: string, roster: PoliticianProfile[]) {
  const found = politicianMentions(text, roster);
  const notes = found.ambiguous.map((item, index) => {
    const names = roster.filter((person) => item.ids.includes(person.id)).map((person) => person.nombre);
    return note(
      `roster-ambiguous-${index}-${item.text}`,
      `«${item.text}» coincide con varias personas de la nómina: ${names.join(', ')}. Hay que preguntar a cuál se refiere antes de atribuirle datos.`,
    );
  });
  return { ids: found.ids, notes };
}

async function statements(db: Db, query: string, personIds: string[]) {
  if (!personIds.length) return [];
  let embedding: number[] | undefined;
  try {
    const [vector] = await createEmbeddingProvider().embed([query]);
    embedding = vector;
  } catch {
    embedding = undefined;
  }
  return findStatements(db, {
    query,
    personIds,
    ...(embedding ? { embedding } : {}),
    limit: 4,
  });
}

/** Ejecuta el plan de tools del chat general contra la nómina y las KB. */
export async function runGeneralTools(
  db: Db,
  calls: GeneralToolCall[],
  roster: PoliticianProfile[],
  message: string,
): Promise<SearchKbHit[]> {
  const batches = await Promise.all(
    calls.map(async (call, index) => {
      const named = call.personNames.length ? call.personNames.join(' ') : '';
      const resolved = resolvePeople(named || message, roster);
      const ids = resolved.ids;
      const notes = named ? resolved.notes : [];
      const query = call.query || message;
      if (call.tool === 'rank_attendance') {
        return loadAttendanceRankingEvidence(`${query}\n${message}`);
      }
      if (call.tool === 'lookup_person') {
        const people = roster.filter((person) => ids.includes(person.id));
        return [
          ...notes,
          ...people.map(profileEvidence),
          ...(!people.length && named
            ? [note(`roster-miss-${index}`, `«${named}» no aparece de forma única en la nómina indexada.`)]
            : []),
        ];
      }
      if (call.tool === 'get_attendance') {
        const rows = await Promise.all(
          ids.map(async (personId) => {
            const row = await getAttendance({ personId }, db);
            return row ? attendanceEvidence(row) : null;
          }),
        );
        return [...notes, ...rows.filter((row): row is SearchKbHit => row !== null)];
      }
      if (call.tool === 'search_bills') {
        return [...notes, ...billEvidence(await readBills(db), `${query} ${message}`, ids)];
      }
      if (call.tool === 'search_polls') {
        return [
          ...notes,
          ...(await searchKb(
            { query: `${query} ${message}`, kbId: POLLS_KB_ID, topK: 6, ...(ids.length ? { personIds: ids } : {}) },
            db,
          )),
        ];
      }
      if (call.tool === 'search_patrimony') {
        const hits = await Promise.all(ids.map((personId) => findPatrimonyEvidence(db, query, personId)));
        return [...notes, ...hits.flat()];
      }
      if (call.tool === 'search_statements') return [...notes, ...(await statements(db, query, ids))];
      if (call.tool === 'search_posts') {
        const posts = await Promise.all(
          ids.map((personId) => findPersonPosts(db, { query, personId, limit: 4 })),
        );
        return [...notes, ...posts.flat()];
      }
      return [
        ...notes,
        ...(await searchKb({ query, includeFirecrawl: true, topK: 6 }, db)),
      ];
    }),
  );

  const seen = new Set<string>();
  const hits: SearchKbHit[] = [];
  for (const hit of batches.flat()) {
    if (seen.has(hit.chunkId)) continue;
    seen.add(hit.chunkId);
    hits.push(hit);
    if (hits.length === 12) break;
  }
  return hits;
}
