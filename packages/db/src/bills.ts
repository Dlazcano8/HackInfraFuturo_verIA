import {
  billSchema,
  billSummarySchema,
  groupBillBallots,
  type Bill,
  type BillProfileVote,
  type BillVote,
} from '@veria/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from './client.js';
import { findEvidence, storeChileSource } from './news.js';
import { sources } from './schema.js';

const kb = { id: 'kb-proyectos-cl', nombre: 'Proyectos de ley de Chile' };

function voteText(vote: BillVote) {
  const { for: yes, against, abstentions, excused } = vote.totals;
  const result = vote.result.startsWith('Resultado no informado') ? vote.result : `Resultado: ${vote.result}`;
  return `${vote.chamber}, ${vote.date}. ${vote.label}. ${vote.subject}. ${result}. Detalle nominal publicado: ${yes} a favor, ${against} en contra, ${abstentions} abstenciones y ${excused} dispensados.`;
}

export function storeBill(db: Db, bill: Bill, refresh = false) {
  const summary = `Boletín ${bill.bulletin}. ${bill.title}. ${bill.summary} Estado: ${bill.status}. Último hito registrado: ${bill.activityAt}.`;
  return storeChileSource(
    db,
    {
      id: `proyecto-${bill.bulletin}`,
      kind: 'chamber_session',
      title: bill.title,
      url: bill.url,
      body: summary,
      authorityTier: 5,
      publishedAt: new Date(bill.activityAt),
      metadata: { bill },
    },
    [summary, ...bill.votes.map(voteText)],
    { kb, refresh },
  );
}

export async function readBill(db: Db, bulletin: string) {
  const [row] = await db
    .select({ metadata: sources.metadata })
    .from(sources)
    .where(and(eq(sources.kbId, kb.id), eq(sources.id, `proyecto-${bulletin}`)));
  return row ? billSchema.parse(row.metadata?.bill) : null;
}

export async function readBills(db: Db) {
  const rows = await db
    .select({ metadata: sources.metadata })
    .from(sources)
    .where(eq(sources.kbId, kb.id))
    .orderBy(desc(sources.publishedAt), sources.id);
  return rows.map(({ metadata }) => billSchema.parse(metadata?.bill));
}

export async function readBillSummaries(db: Db) {
  const rows = await db
    .select({
      bill: sql<unknown>`(${sources.metadata}->'bill') - ARRAY['timeline', 'votes', 'news', 'statements']`,
    })
    .from(sources)
    .where(eq(sources.kbId, kb.id))
    .orderBy(desc(sources.publishedAt), sources.id);
  return rows.map(({ bill }) => billSummarySchema.parse(bill));
}

export function profileBillVotes(
  bills: Bill[],
  match: (ballot: BillVote['ballots'][number]) => boolean,
): BillProfileVote[] {
  return bills
    .flatMap(({ bulletin, title, votes }) =>
      votes.flatMap(({ ballots, ...vote }) => {
        const matched = ballots.filter(match);
        return matched.length ? [{ bill: { bulletin, title }, vote, ballots: matched }] : [];
      }),
    )
    .sort((a, b) => b.vote.date.localeCompare(a.vote.date) || b.vote.id.localeCompare(a.vote.id))
    .slice(0, 40);
}

type Evidence = Awaited<ReturnType<typeof findEvidence>>[number];

const termsToIgnore = new Set(
  'para sobre tiene segun proyecto quienes votaron votacion votaciones votos partido favor contra boletin camara senado como donde leyes estado fecha quiere quedo numero ultima tramite aprobado rechazo rechazada discusion chile registro congreso modifica establece dicha algun cual cuales votado votaron legisladores diputado senadora senador'.split(
    ' ',
  ),
);
function keywords(value: string) {
  return [
    ...new Set(
      value
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .match(/[a-z]{4,}/g) ?? [],
    ),
  ].filter((word) => !termsToIgnore.has(word));
}

export function billEvidence(bills: Bill[], query: string, personIds: string[] = []): Evidence[] {
  const identifiers = [
    ...query.matchAll(/\b(\d{2})[.\s]?(\d{3})\s*-\s*(\d{2})\b|\b(\d{3,6})\s*-\s*(\d{2})\b/g),
  ].map(([, a, b, c, d, e]) => (a ? `${a}${b}-${c}` : `${d}-${e}`));
  const words = keywords(query);
  const asksParty =
    /partido|bancada|dividi[oó]|republican|frente amplio|\budi\b|\bpc\b|\bprep\b|\bppd\b|\brn\b/i.test(
      query,
    );
  const chamber = /\bsenado\b/i.test(query) && !/\bc[aá]mara\b/i.test(query) ? 'Senado' : null;
  const wantsList =
    !identifiers.length &&
    !personIds.length &&
    /(?:qu[eé]|cu[aá]les|lista|busca|mu[eé]strame).*proyectos de ley/i.test(query);
  const candidates = bills
    .map((bill) => {
      const title = keywords(`${bill.title} ${bill.summary}`);
      return { bill, score: words.filter((word) => title.includes(word)).length };
    })
    .filter(({ bill, score }) =>
      identifiers.length
        ? identifiers.includes(bill.bulletin)
        : score > 0 ||
          wantsList ||
          (personIds.length &&
            bill.votes.some((vote) =>
              vote.ballots.some((ballot) => ballot.personId && personIds.includes(ballot.personId)),
            )),
    )
    .sort((a, b) => b.score - a.score);

  const hits: Evidence[] = [];
  for (const { bill } of candidates.slice(0, wantsList ? 5 : 2)) {
    function add(
      id: string,
      title: string,
      url: string,
      date: string | undefined,
      content: string,
      kind: Evidence['kind'] = 'chamber_session',
    ) {
      hits.push({
        sourceId: id,
        chunkId: id,
        title,
        url,
        publishedAt: date ? new Date(date) : null,
        content,
        authorityTier: kind === 'news' ? 3 : url.startsWith('https://fichapublica.cl/') ? 4 : 5,
        references: null,
        kind,
        score: 1,
      });
    }
    const prefix = `Boletín ${bill.bulletin} · ${bill.title}`;
    add(
      `proyecto-${bill.bulletin}`,
      prefix,
      bill.url,
      bill.activityAt,
      `${prefix}. ${bill.summary} Estado: ${bill.status}. ${bill.timeline
        .slice(0, 6)
        .map((event) => `${event.date}: ${event.label}`)
        .join(
          ' | ',
        )}. ${bill.votes.length ? 'Votaciones registradas: ' + bill.votes.length : 'Sin votaciones nominales registradas en nuestra fuente'}.`,
    );
    if (wantsList) continue;
    const latest = bill.votes
      .filter((vote) => !chamber || vote.chamber === chamber)
      .sort((a, b) => b.date.localeCompare(a.date));
    const preferred = /\ben general\b|votaci[oó]n general/i.test(query)
      ? 'general'
      : /\ben particular\b|art[ií]culo/i.test(query)
        ? 'particular'
        : null;
    const votes = preferred
      ? [
          ...latest.filter(({ label }) => label.toLowerCase() === preferred),
          ...latest.filter(({ label }) => label.toLowerCase() !== preferred),
        ]
      : latest;
    for (const vote of votes.slice(0, 6)) {
      const totals = asksParty
        ? groupBillBallots(vote.ballots).map(
            ({ partyCode, partyName, counts }) =>
              `${partyName ? `${partyName} (${partyCode})` : (partyCode ?? 'Partido sin confirmar')}: ${counts
                .filter(({ count }) => count)
                .map(({ option, count }) => `${option} ${count}`)
                .join(', ')}`,
          )
        : [];
      const individual = vote.ballots
        .filter(({ personId }) => personId && personIds.includes(personId))
        .map(
          ({ name, officialOption, partyCode }) =>
            `${name}: ${officialOption}${partyCode ? `, ${partyCode}` : ''}`,
        );
      add(
        `votacion-${vote.id}`,
        `${vote.label} · ${prefix} · ${vote.date}`,
        vote.url,
        vote.date,
        [
          prefix,
          voteText(vote),
          vote.sourceLabel,
          ...individual,
          ...(totals.length ? ['Votos registrados agrupados por partido:', ...totals] : []),
          ...(personIds.length && !individual.length
            ? ['El registro no consigna voto para las personas consultadas.']
            : []),
        ]
          .filter(Boolean)
          .join('\n'),
      );
    }
    for (const [index, statement] of bill.statements.entries()) {
      add(
        `proyecto-${bill.bulletin}-debate-${index}`,
        statement.title,
        statement.url,
        statement.date,
        `${prefix}. Pronunciamiento de ${statement.name}. ${statement.summary}`,
        'statement',
      );
    }
    for (const [index, news] of bill.news.entries()) {
      add(
        `proyecto-${bill.bulletin}-noticia-${index}`,
        news.title,
        news.url,
        news.date,
        `${prefix}. ${news.summary}`,
        'news',
      );
    }
  }
  return hits;
}
