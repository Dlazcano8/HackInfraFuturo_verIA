import { billSchema, billSummarySchema, type BillVote } from '@veria/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { BillProgress } from '../components/BillProgress';
import { BillTimeline } from '../components/BillTimeline';
import {
  BallotBreakdown,
  useLegislation,
  useLegislativeParties,
} from '../components/LegislativeVotes';
import { formatDay } from '../politicos/model';
import '../legislation.css';

const listing = billSummarySchema.array();
const sentences = new Intl.Segmenter('es-CL', { granularity: 'sentence' });
function firstSentence(text: string) {
  return sentences.segment(text)[Symbol.iterator]().next().value?.segment.trim() ?? text;
}

function projectHeadline(text: string) {
  const first = firstSentence(text);
  if (first.length <= 140) return first;
  return first.slice(0, 140).replace(/\s+\S*$/, '') + '…';
}
const normalized = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const symbols = {
  timeline: 'M6 5v14m0-12h3m-3 5h3m-3 5h3m3-10h6m-6 5h6m-6 5h6',
  vote: 'M5 12h14l2 4v4H3v-4l2-4Zm-2 4h18M8 7l3 3 6-6',
  debate:
    'M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 5h10m-10 3h7',
  news: 'M5 4h14v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7h2m0-3v14a2 2 0 0 1-2 2m6-12h6m-6 4h6m-6 4h4',
  external: 'M13 5h6v6m0-6-9 9m6-1v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h5',
  back: 'm10 6-6 6 6 6m-6-6h16',
  chevron: 'm6 9 6 6 6-6',
} as const;

function BillIcon({ name }: { name: keyof typeof symbols }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={symbols[name]} />
    </svg>
  );
}

const sections = [
  { id: 'tramitacion', title: 'Tramitación', icon: 'timeline' },
  { id: 'votaciones', title: 'Votaciones', icon: 'vote' },
  { id: 'debate', title: 'Pronunciamientos', icon: 'debate' },
  { id: 'noticias', title: 'Noticias', icon: 'news' },
] as const;

function BillSection({
  section,
  children,
}: {
  section: (typeof sections)[number];
  children: ReactNode;
}) {
  return (
    <section
      id={section.id}
      className="bill-detail-section"
      aria-labelledby={`${section.id}-titulo`}
    >
      <header className="bill-section-heading">
        <span className="bill-section-icon">
          <BillIcon name={section.icon} />
        </span>
        <h2 id={`${section.id}-titulo`}>{section.title}</h2>
      </header>
      {children}
    </section>
  );
}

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
        <article className="bill-card" key={bill.bulletin}>
          <h2>
            <Link to={`/proyectos/${bill.bulletin}`}>{projectHeadline(bill.summary)}</Link>
          </h2>
          <BillProgress
            status={bill.status}
            activityAt={bill.activityAt}
            bulletin={bill.bulletin}
          />
        </article>
      ))}
    </section>
  );
}

export function ProjectPage() {
  const { bulletin = '' } = useParams();
  const { hash, key } = useLocation();
  const state = useLegislation(`/proyectos/${encodeURIComponent(bulletin)}`, billSchema);
  const bill = state?.data;
  const parties = useLegislativeParties();

  useEffect(() => {
    if (bill && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [bill, hash, key]);

  const sectionCounts = bill && {
    tramitacion: new Set(bill.timeline.map(({ date }) => date)).size,
    votaciones: bill.votes.length,
    debate: bill.statements.length,
    noticias: bill.news.length,
  };
  const activeSection = bill?.votes.some(({ id }) => hash === `#${id}`) ? '#votaciones' : hash;
  const headline =
    bill &&
    (bill.title === bill.summary ? projectHeadline(bill.title) : firstSentence(bill.summary));
  const introduction =
    bill && bill.title !== bill.summary && headline
      ? bill.summary.slice(headline.length).trim()
      : '';

  return (
    <article className="legislative-page bill-detail">
      <Link to="/proyectos" className="bill-back">
        <BillIcon name="back" /> Proyectos de ley
      </Link>
      {!state && <p role="status">Cargando proyecto…</p>}
      {state?.error && <p role="status">{state.error}</p>}
      {bill && (
        <>
          <header className="bill-heading">
            <p className="bill-heading-reference">Boletín {bill.bulletin}</p>
            <h1>{headline}</h1>
            {introduction && <p className="bill-introduction">{introduction}</p>}
            <dl className="bill-facts">
              <div>
                <dt>Estado informado</dt>
                <dd>{bill.status}</dd>
              </div>
              <div>
                <dt>Cámara de origen</dt>
                <dd>{bill.origin}</dd>
              </div>
              <div>
                <dt>Último hito</dt>
                <dd>
                  <time dateTime={bill.activityAt}>{formatDay(bill.activityAt)}</time>
                </dd>
              </div>
            </dl>
            <div className="bill-heading-actions">
              <a className="bill-source-link" href={bill.url} target="_blank" rel="noreferrer">
                Ver datos oficiales del proyecto <BillIcon name="external" />
              </a>
              {(bill.title !== bill.summary || projectHeadline(bill.title) !== bill.title) && (
                <details className="bill-official-title">
                  <summary>
                    Ver título oficial <BillIcon name="chevron" />
                  </summary>
                  <p>{bill.title}</p>
                </details>
              )}
            </div>
          </header>
          <div className="bill-detail-layout">
            <nav aria-label="Contenido del proyecto" className="bill-section-nav">
              {sections.map(({ id, icon, title }) => (
                <Link
                  key={id}
                  to={`#${id}`}
                  aria-current={activeSection === `#${id}` ? 'location' : undefined}
                >
                  <BillIcon name={icon} />
                  <span>{title}</span>
                  <span className="bill-section-count">{sectionCounts?.[id]}</span>
                </Link>
              ))}
            </nav>
            <div className="bill-detail-content">
              <BillSection section={sections[0]}>
                <BillTimeline key={bill.bulletin} events={bill.timeline} />
              </BillSection>
              <BillSection section={sections[1]}>
                {bill.votes.length === 0 && (
                  <p className="bill-empty">Sin votaciones nominales en el registro consultado.</p>
                )}
                {bill.votes.map((vote) => (
                  <article id={vote.id} key={vote.id} className="bill-vote">
                    <p className="bill-item-meta">
                      {vote.chamber} <span aria-hidden="true">·</span>{' '}
                      <time dateTime={vote.date}>{formatDay(vote.date)}</time>
                    </p>
                    <VoteHeading vote={vote} />
                    <VoteTotals vote={vote} />
                    <details className="bill-party-details" open={hash === `#${vote.id}`}>
                      <summary>
                        <BillIcon name="vote" /> Votos por partido <BillIcon name="chevron" />
                      </summary>
                      {vote.sourceLabel && (
                        <p>Agrupación según la afiliación publicada por la fuente.</p>
                      )}
                      <BallotBreakdown ballots={vote.ballots} parties={parties} />
                    </details>
                    <a
                      className="bill-source-link"
                      href={vote.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {vote.sourceLabel ?? 'Ver votación oficial'} <BillIcon name="external" />
                    </a>
                  </article>
                ))}
              </BillSection>
              <BillSection section={sections[2]}>
                {bill.statements.length === 0 && (
                  <p className="bill-empty">Sin pronunciamientos vinculados.</p>
                )}
                {bill.statements.map((statement) => (
                  <article key={`${statement.url}-${statement.name}`} className="bill-reference">
                    <h3>
                      {statement.personId ? (
                        <Link to={`/politicos/${statement.personId}`}>{statement.name}</Link>
                      ) : (
                        statement.name
                      )}
                    </h3>
                    {statement.date && (
                      <time className="bill-item-meta" dateTime={statement.date}>
                        {formatDay(statement.date)}
                      </time>
                    )}
                    <p>{statement.summary}</p>
                    <a
                      className="bill-source-link"
                      href={statement.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {statement.title} <BillIcon name="external" />
                    </a>
                  </article>
                ))}
              </BillSection>
              <BillSection section={sections[3]}>
                {bill.news.length === 0 && <p className="bill-empty">Sin noticias vinculadas.</p>}
                {bill.news.map((item) => (
                  <article className="bill-reference" key={item.url}>
                    <h3>
                      <a
                        className="bill-source-link"
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {item.title} <BillIcon name="external" />
                      </a>
                    </h3>
                    {item.date && (
                      <time className="bill-item-meta" dateTime={item.date}>
                        {formatDay(item.date)}
                      </time>
                    )}
                    <p>{item.summary}</p>
                  </article>
                ))}
              </BillSection>
            </div>
          </div>
        </>
      )}
    </article>
  );
}

function VoteTotals({ vote }: { vote: BillVote }) {
  const totals = [
    { label: 'A favor', key: 'support', count: vote.totals.for },
    { label: 'En contra', key: 'oppose', count: vote.totals.against },
    { label: 'Abstenciones', key: 'abstain', count: vote.totals.abstentions },
    { label: 'Dispensados', key: 'other', count: vote.totals.excused },
  ];
  return (
    <div className="bill-vote-results">
      <div className="vote-distribution-bar" aria-hidden="true">
        {totals
          .filter(({ count }) => count > 0)
          .map(({ key, count }) => (
            <span key={key} data-tone={key} style={{ flexGrow: count }} />
          ))}
      </div>
      <dl className="bill-vote-totals">
        {totals.map(({ label, key, count }) => (
          <div key={key} data-tone={key}>
            <dt>{label}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function VoteHeading({ vote }: { vote: BillVote }) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = `vote-guide-${vote.id}`;
  const explanation =
    vote.label.toLowerCase() === 'general'
      ? 'En general se vota si se acepta la idea de legislar sobre el tema.'
      : vote.label.toLowerCase() === 'particular'
        ? 'En particular se vota el contenido concreto, como un artículo o una modificación.'
        : undefined;

  return (
    <>
      <div className="vote-section-heading">
        <h3>{vote.label}</h3>
        <button
          type="button"
          className="vote-guide-toggle"
          aria-label="Qué se votó en esta votación"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => setExpanded(!expanded)}
        >
          ?
        </button>
        <p className="bill-vote-outcome" data-result={normalized(vote.result)}>
          {vote.result}
        </p>
      </div>
      <div id={detailsId} className="vote-guide" hidden={!expanded}>
        {explanation && <p>{explanation}</p>}
        {vote.subject !== vote.label ? (
          <p>{vote.subject}</p>
        ) : (
          !explanation && <p>El registro solo indica el tipo de votación.</p>
        )}
      </div>
    </>
  );
}
