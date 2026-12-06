import { xPostUrl, type CuratedXPost } from '@veria/shared';
import { useEffect, useRef, useState } from 'react';
import { formatDay } from './model';

type XWidgets = {
  createTweet: (
    id: string,
    container: HTMLElement,
    options: {
      cards: 'hidden';
      conversation: 'none';
      lang: 'es';
      dnt: true;
      width: number;
    },
  ) => Promise<HTMLElement | undefined>;
};

let pendingWidgets: Promise<XWidgets | undefined> | undefined;

function loadXWidgets() {
  const readWidgets = () => (window as Window & { twttr?: { widgets?: XWidgets } }).twttr?.widgets;
  const ready = readWidgets();
  if (ready?.createTweet) return Promise.resolve(ready);
  pendingWidgets ??= new Promise<XWidgets | undefined>((resolve) => {
    const script = document.createElement('script');
    const finish = (widgets?: XWidgets) => {
      window.clearTimeout(timeout);
      if (!widgets) script.remove();
      resolve(widgets);
    };
    const timeout = window.setTimeout(() => finish(), 6000);
    script.src = 'https://platform.twitter.com/widgets.js';
    script.async = true;
    script.onload = () => finish(readWidgets());
    script.onerror = () => finish();
    document.head.append(script);
  });
  return pendingWidgets;
}

export function XPostCard({ post }: { post: CuratedXPost }) {
  const embed = useRef<HTMLDivElement>(null);
  const [embedded, setEmbedded] = useState(false);
  const url = xPostUrl(post);

  useEffect(() => {
    const container = embed.current;
    if (!container) return;
    const mount = document.createElement('div');
    container.append(mount);
    let active = true;
    loadXWidgets()
      .then(async (widgets) => {
        if (!active || !widgets) return;
        const element = await widgets.createTweet(post.postId, mount, {
          cards: 'hidden',
          conversation: 'none',
          lang: 'es',
          dnt: true,
          width: 550,
        });
        if (active && element) setEmbedded(true);
      })
      .catch(() => {
        // The text excerpt remains visible when the external embed is unavailable.
      });
    return () => {
      active = false;
      mount.remove();
    };
  }, [post.postId]);

  return (
    <article className="x-post" aria-label={post.title}>
      <div className="x-post-embed" ref={embed} aria-hidden={!embedded} />
      {!embedded && (
        <div className="x-post-preview">
          <header className="x-post-header">
            <div>
              <strong>{post.authorName}</strong>
              <div className="x-post-meta">
                <span>@{post.handle}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={post.publishedAt}>{formatDay(post.publishedAt)}</time>
              </div>
            </div>
            <span className="x-post-platform">X</span>
          </header>
          {post.excerpt ? (
            <>
              <blockquote cite={url}>{post.excerpt}…</blockquote>
              <small className="x-post-caption">Fragmento del original</small>
            </>
          ) : (
            <>
              <p>{post.summary}</p>
              <small className="x-post-caption">Resumen</small>
            </>
          )}
          <a href={url} target="_blank" rel="noreferrer">
            Ver publicación en X ↗
          </a>
        </div>
      )}
      <a className="x-post-context" href={post.verificationUrl} target="_blank" rel="noreferrer">
        Ver cobertura
      </a>
    </article>
  );
}
