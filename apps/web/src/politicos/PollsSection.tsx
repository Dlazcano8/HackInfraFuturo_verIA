import { POLL_SERIES, personPollSchema, type PersonPoll } from '@veria/shared';
import { useEffect, useState } from 'react';
import { formatDay } from './model';

const percent = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 });

export function PollsSection({
  apiBase,
  personId,
  heading = 'Encuestas',
}: {
  apiBase: string;
  personId: string;
  heading?: string;
}) {
  const [state, setState] = useState<{ personId: string; polls: PersonPoll[] | null }>();
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${apiBase}/politicos/${encodeURIComponent(personId)}/encuestas`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('No se pudieron cargar las encuestas.');
        return personPollSchema.array().parse(await response.json());
      })
      .then((polls) => {
        if (!controller.signal.aborted) setState({ personId, polls });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ personId, polls: null });
      });
    return () => controller.abort();
  }, [apiBase, personId]);

  const polls = state?.personId === personId ? state.polls : undefined;

  return (
    <section className="profile-polls" aria-labelledby="profile-polls-title">
      <h2 id="profile-polls-title">{heading}</h2>
      {polls === undefined && <p role="status">Cargando encuestas…</p>}
      {polls === null && <p role="status">No se pudieron cargar las encuestas.</p>}
      {polls?.length === 0 && <p>Este perfil aún no tiene mediciones indexadas.</p>}
      {polls?.map((poll, index) => (
        <details
          className="profile-poll"
          open={index === 0}
          key={`${poll.series}-${poll.publishedAt}`}
        >
          <summary>
            {POLL_SERIES[poll.series]} · {formatDay(poll.publishedAt)}
          </summary>
          {poll.fieldwork && (
            <p>
              Trabajo de campo <time>{formatDay(poll.fieldwork.from)}</time>
              {poll.fieldwork.from !== poll.fieldwork.to && (
                <>
                  {' '}
                  a <time>{formatDay(poll.fieldwork.to)}</time>
                </>
              )}
            </p>
          )}
          {poll.sampleSize && (
            <p>Muestra del estudio {poll.sampleSize.toLocaleString('es-CL')} personas</p>
          )}
          {poll.methodology && <p>{poll.methodology}</p>}
          {poll.person.results.map((result) => (
            <div className="profile-poll-result" key={`${result.indicator}-${result.base}`}>
              <h3>{result.indicator}</h3>
              <p>Base del indicador · {result.base}</p>
              <dl>
                {result.values.map(({ label, percent: value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{percent.format(value)}%</dd>
                  </div>
                ))}
              </dl>
              {result.note && <p>{result.note}</p>}
              {result.page && poll.reportUrl && (
                <a href={`${poll.reportUrl}#page=${result.page}`} target="_blank" rel="noreferrer">
                  Ver página {result.page}
                </a>
              )}
            </div>
          ))}
          <p>
            <a href={poll.url} target="_blank" rel="noreferrer">
              Ver publicación de la encuestadora
            </a>
          </p>
        </details>
      ))}
    </section>
  );
}
