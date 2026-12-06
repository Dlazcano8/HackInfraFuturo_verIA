import {
  VERIFICATION_MESSAGE_LIMIT,
  verificationChatResponseSchema,
  type VerdictLabel,
} from '@veria/shared';
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');

const suggestions = [
  'Basado en lo ocurrido el último mes y la caracterización de cada uno de los políticos del pais, cuál es un tema de convergencia en opiniones que se estima debiese ser tramitado con urgencia y no tendrá dificultades políticas en ser aprobado.',
  '¿Quién tuvo más inasistencias en la Cámara de Diputados en septiembre?',
  '¿Qué se vota en el boletín 18912-07?',
  '¿Cómo viene la aprobación presidencial en las encuestas?',
];

const verdictText: Record<VerdictLabel, string> = {
  true: 'Verdadero',
  mostly_true: 'Mayormente verdadero',
  mixture: 'Parcialmente verdadero',
  mostly_false: 'Mayormente falso',
  false: 'Falso',
  unverifiable: 'No verificable',
};

type Source = { title: string; url: string | null };
type Bubble = {
  role: 'user' | 'assistant';
  content: string;
  sources?: Source[];
  verdict?: VerdictLabel | null;
  webSearch?: 'searched' | 'unavailable';
};

export function GeneralChat() {
  const messageId = useId();
  const endRef = useRef<HTMLDivElement>(null);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [allowWebSearch, setAllowWebSearch] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [bubbles, pending, error]);

  async function submit(text: string) {
    const message = text.trim();
    if (!message || pending) return;
    const history = bubbles
      .slice(-8)
      .map((bubble) => ({ role: bubble.role, content: bubble.content }));
    setBubbles((current) => [...current, { role: 'user', content: message }]);
    setDraft('');
    setPending(true);
    setError('');
    try {
      const response = await fetch(`${apiBase}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history, allowWebSearch, mode: 'general' }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const detail = data && typeof data === 'object' && 'error' in data ? data.error : null;
        throw new Error(typeof detail === 'string' ? detail : 'No se pudo completar la consulta.');
      }
      const answer = verificationChatResponseSchema.parse(data);
      setBubbles((current) => [
        ...current,
        {
          role: 'assistant',
          content: answer.reply,
          sources: answer.sources,
          verdict: answer.verdict,
          webSearch: answer.webSearch,
        },
      ]);
    } catch (cause) {
      setDraft(message);
      setBubbles((current) => current.slice(0, -1));
      setError(
        cause instanceof Error && cause.name === 'Error'
          ? cause.message
          : 'No se pudo conectar con VerIA. Intenta de nuevo.',
      );
    } finally {
      setPending(false);
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(draft);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit(draft);
    }
  }

  return (
    <div className="bot">
      <header className="bot-head">
        <div>
          <p className="fc-kicker">VerIA</p>
          <h1>Chat</h1>
        </div>
        <p className="bot-lede">
          Preguntá lo que necesites. Primero reviso la base; si no alcanza, busco en la web.
        </p>
      </header>
      <div className="bot-log" role="log" aria-live="polite" aria-label="Conversación" aria-relevant="additions">
        {!bubbles.length && !pending && (
          <div className="bot-empty">
            <p>Puedo buscar en leyes, proyectos, encuestas, patrimonio, asistencia y noticias.</p>
            <div className="bot-suggestions">
              {suggestions.map((suggestion) => (
                <button key={suggestion} type="button" onClick={() => void submit(suggestion)}>
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}
        {bubbles.map((bubble, index) => (
          <div className={bubble.role === 'user' ? 'bot-row user' : 'bot-row assistant'} key={index}>
            <div className="bot-bubble">
              {bubble.verdict ? <p className="bot-verdict">{verdictText[bubble.verdict]}</p> : null}
              <p>{bubble.content}</p>
              {bubble.webSearch === 'searched' ? <p className="bot-note">También consulté la web.</p> : null}
              {bubble.webSearch === 'unavailable' ? (
                <p className="bot-note">La búsqueda web no estuvo disponible.</p>
              ) : null}
              {bubble.sources && bubble.sources.length > 0 ? (
                <ul className="bot-sources" aria-label="Fuentes">
                  {bubble.sources.map((source, sourceIndex) => (
                    <li key={`${source.title}-${sourceIndex}`}>
                      {source.url ? (
                        <a href={source.url} target="_blank" rel="noreferrer">
                          {source.title}
                        </a>
                      ) : (
                        source.title
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
        ))}
        {pending ? (
          <div className="bot-row assistant">
            <p className="bot-bubble bot-pending" role="status">
              {allowWebSearch ? 'Revisando la base y, si hace falta, la web…' : 'Revisando la base de evidencia…'}
            </p>
          </div>
        ) : null}
        <div ref={endRef} />
      </div>
      <form className="bot-compose" onSubmit={send}>
        {error ? <p role="alert">{error}</p> : null}
        <label className="visually-hidden" htmlFor={messageId}>
          Mensaje
        </label>
        <textarea
          id={messageId}
          rows={2}
          value={draft}
          disabled={pending}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          maxLength={VERIFICATION_MESSAGE_LIMIT}
          placeholder="Escribí tu pregunta"
        />
        <div className="bot-bar">
          <label className="voice-web-toggle">
            <input
              type="checkbox"
              role="switch"
              checked={allowWebSearch}
              disabled={pending}
              onChange={(event) => setAllowWebSearch(event.target.checked)}
              aria-checked={allowWebSearch}
            />
            <span className="voice-web-slider" aria-hidden="true" />
            Buscar en la web
          </label>
          {bubbles.length > 0 ? (
            <button
              type="button"
              className="bot-quiet"
              disabled={pending}
              onClick={() => {
                setBubbles([]);
                setDraft('');
                setError('');
              }}
            >
              Nueva conversación
            </button>
          ) : null}
          <button type="submit" disabled={pending || !draft.trim()}>
            Enviar
          </button>
        </div>
      </form>
    </div>
  );
}
