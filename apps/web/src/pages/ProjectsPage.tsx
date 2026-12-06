import { billSchema, billSummarySchema } from '@veria/shared';
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { BallotBreakdown, useLegislation } from '../components/LegislativeVotes';
import { formatDay } from '../politicos/model';
import '../legislation.css';

const listing = billSummarySchema.array();
const normalized = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function ProjectsPage() {
  const state = useLegislation('/proyectos', listing);
  const [query, setQuery] = useState('');
  const results = state?.data?.filter((bill) =>
    normalized(`${bill.bulletin} ${bill.title} ${bill.summary}`).includes(normalized(query.trim())),
  );
  return (
    <section className="legislative-page">
      <h1>Proyectos de ley</h1>
      <label htmlFor="bill-search">Buscar por título o boletín</label>
      <input
        type="search"
        id="bill-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {!state && <p role="status">Cargando proyectos…</p>}
      {state?.error && <p role="status">{state.error}</p>}
      {results?.length === 0 && <p>Sin proyectos para esta búsqueda.</p>}
      {results?.map((bill) => (
        <article className="legislative-entry" key={bill.bulletin}>
          <p>
            Boletín {bill.bulletin} · Último hito {formatDay(bill.activityAt)}
          </p>
          <h2>
            <Link to={`/proyectos/${bill.bulletin}`}>{bill.title}</Link>
          </h2>
          <p>{bill.status}</p>
        </article>
      ))}
    </section>
  );
}

export function ProjectPage() {
  const { bulletin = '' } = useParams();
  const { hash } = useLocation();
  const state = useLegislation(`/proyectos/${encodeURIComponent(bulletin)}`, billSchema);
  const bill = state?.data;

  useEffect(() => {
    if (bill && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [bill, hash]);

  return (
    <article className="legislative-page">
      <Link to="/proyectos">← Proyectos de ley</Link>
      {!state && <p role="status">Cargando proyecto…</p>}
      {state?.error && <p role="status">{state.error}</p>}
      {bill && (
        <>
          <header>
            <p>
              Boletín {bill.bulletin} · {bill.origin}
            </p>
            <h1>{bill.title}</h1>
            <p>{bill.summary}</p>
            <p>
              <strong>Estado informado</strong> · {bill.status}
            </p>
            <a href={bill.url} target="_blank" rel="noreferrer">
              Ver datos oficiales del proyecto
            </a>
          </header>
          <nav aria-label="Contenido del proyecto" className="legislative-links">
            <a href="#tramitacion">Tramitación</a>
            <a href="#votaciones">Votaciones</a>
            <a href="#debate">Debate</a>
            <a href="#noticias">Noticias</a>
          </nav>
          <section id="tramitacion" className="legislative-section">
            <h2>Tramitación</h2>
            <ol>
              {bill.timeline.map((event) => (
                <li key={`${event.date}-${event.url}-${event.label}`}>
                  {formatDay(event.date)} ·{' '}
                  <a href={event.url} target="_blank" rel="noreferrer">
                    {event.label}
                  </a>
                </li>
              ))}
            </ol>
          </section>
          <section id="votaciones" className="legislative-section">
            <h2>Votaciones</h2>
            {bill.votes.length === 0 && <p>Sin votaciones nominales en el registro consultado.</p>}
            {bill.votes.map((vote) => (
              <article id={vote.id} key={vote.id} className="legislative-entry">
                <p>
                  {vote.chamber} · {formatDay(vote.date)}
                </p>
                <h3>
                  {vote.label} · {vote.result}
                </h3>
                <p>{vote.subject}</p>
                <p>
                  {vote.totals.for} a favor · {vote.totals.against} en contra ·{' '}
                  {vote.totals.abstentions} abstenciones · {vote.totals.excused} dispensados
                </p>
                <details open={hash === `#${vote.id}`}>
                  <summary>Votos por partido</summary>
                  {vote.sourceLabel && (
                    <p>Agrupación según la afiliación publicada por la fuente.</p>
                  )}
                  <BallotBreakdown ballots={vote.ballots} />
                </details>
                <p>
                  <a href={vote.url} target="_blank" rel="noreferrer">
                    {vote.sourceLabel ?? 'Ver votación oficial'}
                  </a>
                </p>
              </article>
            ))}
          </section>
          <section id="debate" className="legislative-section">
            <h2>Pronunciamientos</h2>
            {bill.statements.length === 0 && <p>Sin pronunciamientos vinculados.</p>}
            {bill.statements.map((statement) => (
              <article key={`${statement.url}-${statement.name}`} className="legislative-entry">
                <h3>
                  {statement.personId ? (
                    <Link to={`/politicos/${statement.personId}`}>{statement.name}</Link>
                  ) : (
                    statement.name
                  )}
                </h3>
                {statement.date && <p>{formatDay(statement.date)}</p>}
                <p>{statement.summary}</p>
                <a href={statement.url} target="_blank" rel="noreferrer">
                  {statement.title}
                </a>
              </article>
            ))}
          </section>
          <section id="noticias" className="legislative-section">
            <h2>Noticias</h2>
            {bill.news.length === 0 && <p>Sin noticias vinculadas.</p>}
            {bill.news.map((item) => (
              <article className="legislative-entry" key={item.url}>
                <h3>
                  <a href={item.url} target="_blank" rel="noreferrer">
                    {item.title}
                  </a>
                </h3>
                {item.date && <p>{formatDay(item.date)}</p>}
                <p>{item.summary}</p>
              </article>
            ))}
          </section>
        </>
      )}
    </article>
  );
}
