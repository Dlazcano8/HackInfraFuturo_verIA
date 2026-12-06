import { profileNewsSchema, type ProfileNews } from '@veria/shared';
import { useEffect, useState } from 'react';
const dateFormat = new Intl.DateTimeFormat('es-CL', {
  dateStyle: 'medium',
  timeZone: 'America/Santiago',
});

export function NewsSection({ apiBase, personId }: { apiBase: string; personId: string }) {
  const [news, setNews] = useState<ProfileNews[] | null>();
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${apiBase}/politicos/${encodeURIComponent(personId)}/noticias`, {
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error('Noticias no disponibles');
        return response.json();
      })
      .then((result) => {
        if (!controller.signal.aborted) setNews(profileNewsSchema.array().parse(result));
      })
      .catch(() => {
        if (!controller.signal.aborted) setNews(null);
      });
    return () => controller.abort();
  }, [apiBase, personId]);

  return (
    <section className="profile-publications" aria-label="Noticias">
      <h2>Noticias</h2>
      {news === undefined && <p role="status">Cargando noticias…</p>}
      {news === null && <p role="status">No pudimos cargar las noticias.</p>}
      {news?.length === 0 && <p>Sin noticias vinculadas a este perfil.</p>}
      {news && news.length > 0 && (
        <>
          <ul id="profile-news-list">
            {(showAll ? news : news.slice(0, 6)).map(({ id, title, url, publishedAt, outlet }) => (
              <li key={id}>
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer">
                    {title}
                  </a>
                ) : (
                  title
                )}
                <p>
                  {[outlet, publishedAt && dateFormat.format(new Date(publishedAt))]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </li>
            ))}
          </ul>
          {news.length > 6 && (
            <button
              type="button"
              aria-controls="profile-news-list"
              aria-expanded={showAll}
              onClick={() => setShowAll((value) => !value)}
            >
              {showAll ? 'Ver menos noticias' : `Ver las ${news.length} noticias`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
