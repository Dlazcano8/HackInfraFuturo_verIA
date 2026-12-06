import {
  billProfileVoteSchema,
  groupBillBallots,
  type BillProfileVote,
  type BillVote,
} from '@veria/shared';
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDay, loadRoster, partyChips, type PartyChip } from '../politicos/model';

const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');

export function useLegislation<T>(path: string, schema: { parse(input: unknown): T }) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${apiBase}${path}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(
            response.status === 404
              ? 'Proyecto sin registro en VerIA.'
              : 'No se pudo cargar el registro legislativo.',
          );
        return schema.parse(await response.json());
      })
      .then((data) => {
        if (!controller.signal.aborted) setState({ path, data });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setState({
            path,
            error: cause instanceof Error ? cause.message : 'Registro no disponible.',
          });
      });
    return () => controller.abort();
  }, [path, schema]);
  return state?.path === path ? state : undefined;
}

export function useLegislativeParties() {
  const [parties, setParties] = useState<ReadonlyMap<string, PartyChip>>(() => new Map());
  useEffect(() => {
    let active = true;
    loadRoster()
      .then((roster) => {
        if (active)
          setParties(
            new Map(partyChips([...roster.byId.values()]).map((party) => [party.code, party])),
          );
      })
      .catch(() => {
        // Names and abbreviations from the vote record remain available.
      });
    return () => {
      active = false;
    };
  }, []);
  return parties;
}

function VoteMembers({ members }: { members: BillVote['ballots'] }) {
  return (
    <ul className="vote-members">
      {members.map((member) => (
        <li key={member.legislatorId}>
          {member.personId ? (
            <Link to={`/politicos/${member.personId}`}>{member.name}</Link>
          ) : (
            member.name
          )}
          <span>{member.officialOption}</span>
        </li>
      ))}
    </ul>
  );
}

const voteTones = {
  'A favor': 'support',
  Abstención: 'abstain',
  'En contra': 'oppose',
} as const;

type VoteCount = ReturnType<typeof groupBillBallots>[number]['counts'][number];

function isVoteCast(entry: VoteCount): entry is VoteCount & { option: keyof typeof voteTones } {
  return Object.hasOwn(voteTones, entry.option);
}

function VoteDistribution({ counts }: { counts: VoteCount[] }) {
  const cast = counts.filter(isVoteCast);
  const castTotal = cast.reduce((sum, entry) => sum + entry.count, 0);
  const other = counts
    .filter((entry) => !isVoteCast(entry))
    .reduce((sum, entry) => sum + entry.count, 0);
  const majority = cast.find(({ count }) => count * 2 > castTotal);
  const segments = [
    ...cast.map(({ option, count }) => ({ tone: voteTones[option], count })),
    { tone: 'other', count: other },
  ].filter(({ count }) => count > 0);
  const description = counts
    .filter(({ count }) => count > 0)
    .map(({ option, count }) => `${option}: ${count}`)
    .join(', ');

  return (
    <span className="vote-distribution">
      <span className="vote-distribution-bar" aria-hidden="true" title={description}>
        {segments.map(({ tone, count }) => (
          <span key={tone} data-tone={tone} style={{ flexGrow: count }} aria-hidden="true" />
        ))}
      </span>
      <span className="sr-only">{description}.</span>
      <span className="vote-majority">
        {majority
          ? `Mayoría ${majority.option === 'Abstención' ? 'de abstenciones' : majority.option.toLowerCase()}`
          : castTotal
            ? 'Sin mayoría'
            : 'Sin votos en las tres opciones'}
      </span>
    </span>
  );
}

export function BallotBreakdown({
  ballots,
  parties,
}: {
  ballots: BillVote['ballots'];
  parties: ReadonlyMap<string, PartyChip>;
}) {
  const panelId = useId();
  const [selected, setSelected] = useState<string>();
  const groups = groupBillBallots(ballots);
  const active = groups.find(({ partyCode }) => (partyCode ?? '') === selected);

  return (
    <div className="vote-breakdown">
      <ul className="vote-color-legend" aria-label="Colores de la distribución">
        <li data-tone="support">A favor</li>
        <li data-tone="abstain">Abstención</li>
        <li data-tone="oppose">En contra</li>
        <li data-tone="other">Otros registros</li>
      </ul>
      <p className="legislative-meta">
        La barra incluye todos los registros. La mayoría se calcula entre los votos a favor, en
        contra y las abstenciones.
      </p>
      <div className="vote-party-grid" role="group" aria-label="Partidos en esta votación">
        {groups.map(({ partyCode, partyName, members, counts }) => {
          const key = partyCode ?? '';
          const party = partyCode ? parties.get(partyCode) : undefined;
          return (
            <button
              key={key}
              type="button"
              className="vote-party-card"
              aria-expanded={selected === key}
              aria-controls={panelId}
              onClick={() => setSelected((current) => (current === key ? undefined : key))}
            >
              <span className="party-logo" style={{ borderColor: party?.color }}>
                {party?.logo ? (
                  <img src={party.logo} alt="" loading="lazy" referrerPolicy="no-referrer" />
                ) : (
                  <span aria-hidden="true">{partyCode ?? '—'}</span>
                )}
              </span>
              <span className="vote-party-name">
                {party?.name ?? partyName ?? partyCode ?? 'Partido sin confirmar'}
              </span>
              <span className="vote-party-count">
                {members.length} {members.length === 1 ? 'registro' : 'registros'}
              </span>
              <VoteDistribution counts={counts} />
            </button>
          );
        })}
      </div>
      <div id={panelId} hidden={!active}>
        {active && (
          <div className="vote-party-panel">
            <h4>
              {(active.partyCode && parties.get(active.partyCode)?.name) ||
                active.partyName ||
                active.partyCode ||
                'Partido sin confirmar'}
            </h4>
            <p>
              {active.counts
                .filter(({ count }) => count > 0)
                .map(({ option, count }) => `${count} ${option.toLowerCase()}`)
                .join(' · ')}
            </p>
            {active.partyCode && active.partyCode !== 'IND' && parties.has(active.partyCode) && (
              <p>
                <Link to={`/partidos/${active.partyCode}`}>Ver perfil del partido</Link>
              </p>
            )}
            <VoteMembers members={active.members} />
          </div>
        )}
      </div>
    </div>
  );
}

const profileVotes = billProfileVoteSchema.array();

export function ProfileVotes({ subject, id }: { subject: 'politicos' | 'partidos'; id: string }) {
  const state = useLegislation(`/${subject}/${encodeURIComponent(id)}/votaciones`, profileVotes);
  const party = subject === 'partidos';
  const projects = new Map<string, BillProfileVote[]>();
  for (const entry of state?.data ?? []) {
    const group = projects.get(entry.bill.bulletin) ?? [];
    group.push(entry);
    projects.set(entry.bill.bulletin, group);
  }
  const voteCount = state?.data?.length ?? 0;
  return (
    <section className="legislative-section">
      <h2>{party ? 'Actividad legislativa' : 'Votaciones'}</h2>
      {!state && <p role="status">Cargando votaciones…</p>}
      {state?.error && <p role="status">{state.error}</p>}
      {state?.data?.length === 0 && <p>Sin votos en los proyectos indexados para este perfil.</p>}
      {voteCount > 0 && (
        <p className="legislative-meta">
          {voteCount} {voteCount === 1 ? 'votación registrada' : 'votaciones registradas'} en{' '}
          {projects.size} {projects.size === 1 ? 'proyecto' : 'proyectos'}
        </p>
      )}
      {[...projects].map(([bulletin, entries]) => (
        <article className="legislative-entry" key={bulletin}>
          <p className="legislative-meta">Boletín {bulletin}</p>
          <h3>
            <Link to={`/proyectos/${bulletin}`}>{entries[0]?.bill.title}</Link>
          </h3>
          <ul className="profile-vote-list">
            {entries.map(({ vote, ballots }) => (
              <li key={vote.id}>
                <Link to={`/proyectos/${bulletin}#${vote.id}`}>
                  {vote.label} · {formatDay(vote.date)}
                </Link>
                <p>
                  {vote.chamber}
                  {!party && (
                    <>
                      {' '}
                      · <strong>{ballots[0]?.officialOption}</strong>
                    </>
                  )}
                </p>
                {party && (
                  <details>
                    <summary>
                      {ballots.length}{' '}
                      {ballots.length === 1 ? 'registro del partido' : 'registros del partido'}
                    </summary>
                    <VoteMembers members={ballots} />
                  </details>
                )}
                <a href={vote.url} target="_blank" rel="noreferrer">
                  {vote.sourceLabel ?? 'Ver votación oficial'}
                </a>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  );
}
