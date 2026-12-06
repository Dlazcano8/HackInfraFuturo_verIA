import { billProfileVoteSchema, groupBillBallots, type BillVote } from '@veria/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDay } from '../politicos/model';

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

export function BallotBreakdown({ ballots }: { ballots: BillVote['ballots'] }) {
  return groupBillBallots(ballots).map(({ partyCode, partyName, members, counts }) => (
    <details key={partyCode ?? 'sin-confirmar'} className="legislative-entry">
      <summary>
        {partyName ?? partyCode ?? 'Partido sin confirmar'} ·{' '}
        {counts
          .filter(({ count }) => count > 0)
          .map(({ option, count }) => `${count} ${option.toLowerCase()}`)
          .join(' · ')}
      </summary>
      {partyCode && partyCode !== 'IND' && (
        <p>
          <Link to={`/partidos/${partyCode}`}>Ver perfil del partido</Link>
        </p>
      )}
      <ul>
        {members.map((member) => (
          <li key={member.legislatorId}>
            {member.personId ? (
              <Link to={`/politicos/${member.personId}`}>{member.name}</Link>
            ) : (
              member.name
            )}
            {' · '}
            {member.officialOption}
          </li>
        ))}
      </ul>
    </details>
  ));
}

const profileVotes = billProfileVoteSchema.array();

export function ProfileVotes({ subject, id }: { subject: 'politicos' | 'partidos'; id: string }) {
  const state = useLegislation(`/${subject}/${encodeURIComponent(id)}/votaciones`, profileVotes);
  const party = subject === 'partidos';
  return (
    <section className="legislative-section">
      <h2>{party ? 'Actividad legislativa' : 'Votaciones'}</h2>
      {!state && <p role="status">Cargando votaciones…</p>}
      {state?.error && <p role="status">{state.error}</p>}
      {state?.data?.length === 0 && <p>Sin votos en los proyectos indexados para este perfil.</p>}
      {state?.data?.map(({ bill, vote, ballots }) => (
        <article className="legislative-entry" key={`${bill.bulletin}-${vote.id}`}>
          <h3>
            <Link to={`/proyectos/${bill.bulletin}#${vote.id}`}>{bill.title}</Link>
          </h3>
          <p>
            {vote.chamber} · {formatDay(vote.date)} · {vote.label}
          </p>
          {party ? (
            <BallotBreakdown ballots={ballots} />
          ) : (
            <p>
              <strong>{ballots[0]?.officialOption}</strong>
            </p>
          )}
          <a href={vote.url} target="_blank" rel="noreferrer">
            {vote.sourceLabel ?? 'Ver votación oficial'}
          </a>
        </article>
      ))}
    </section>
  );
}
