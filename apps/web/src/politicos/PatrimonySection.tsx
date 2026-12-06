import { patrimonyDeclarationSchema, type PatrimonyDeclaration } from '@veria/shared';
import { useEffect, useState } from 'react';
import { formatDay } from './model';

const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');

export function PatrimonySection({ personId }: { personId: string }) {
  const [declaration, setDeclaration] = useState<PatrimonyDeclaration | null>();
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setDeclaration(undefined);
    setError(false);
    fetch(`${apiBase}/politicos/${encodeURIComponent(personId)}/patrimonio`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 404) return null;
        if (!response.ok) throw new Error('Error al consultar el patrimonio.');
        return patrimonyDeclarationSchema.parse(await response.json());
      })
      .then((result) => {
        if (!controller.signal.aborted) setDeclaration(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [personId]);

  return (
    <section className="profile-patrimony" aria-labelledby="profile-patrimony-title">
      <h2 id="profile-patrimony-title">Patrimonio e intereses</h2>
      {error ? (
        <p className="profile-note" role="status">
          No se pudo consultar la declaración.
        </p>
      ) : declaration === undefined ? (
        <p className="profile-note" role="status">
          Cargando declaración…
        </p>
      ) : declaration ? (
        <DeclarationDetail declaration={declaration} />
      ) : (
        <p className="profile-note">Sin declaración patrimonial disponible.</p>
      )}
    </section>
  );
}

function DeclarationDetail({ declaration }: { declaration: PatrimonyDeclaration }) {
  const { summary, categories } = declaration;
  return (
    <>
      <p className="profile-note">
        Última declaración publicada · {formatDay(declaration.date)} · {declaration.type}
      </p>
      {declaration.declaredOffice && (
        <p className="profile-note">Cargo declarado · {declaration.declaredOffice}</p>
      )}
      <p className="profile-note">
        <a href={declaration.officialUrl} target="_blank" rel="noreferrer">
          Ver declaración en InfoProbidad
        </a>
        {' · '}
        <a href={declaration.sourceUrl} target="_blank" rel="noreferrer">
          Ficha Pública
        </a>
      </p>
      <dl className="facts">
        <div>
          <dt>Inmuebles</dt>
          <dd>{summary.properties}</dd>
        </div>
        <div>
          <dt>Vehículos</dt>
          <dd>{summary.vehicles}</dd>
        </div>
        <div>
          <dt>Participaciones en sociedades</dt>
          <dd>{summary.companies}</dd>
        </div>
        <div>
          <dt>Pasivo global declarado</dt>
          <dd>{summary.debt ?? 'Sin monto publicado'}</dd>
        </div>
      </dl>
      {categories.length ? (
        <div className="patrimony-categories">
          {categories.map(({ id, label, items }) => (
            <details key={id}>
              <summary>
                {label} ({items.length})
              </summary>
              <ul>
                {items.map(({ title, details, amount }, index) => (
                  <li key={index}>
                    <div>
                      <strong>{title}</strong>
                      {details && <span className="muted">{details}</span>}
                    </div>
                    {amount && (
                      <div>
                        {amount.value}
                        <span className="muted">{amount.label}</span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      ) : (
        <p className="profile-note">La ficha no muestra ítems para esta declaración.</p>
      )}
    </>
  );
}
