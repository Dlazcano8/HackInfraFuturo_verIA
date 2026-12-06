import {
  VERIFICATION_MESSAGE_LIMIT,
  verificationChatResponseSchema,
  type VerificationChatResponse,
  type VerdictLabel,
} from '@veria/shared';
import { useId, useState, type FormEvent } from 'react';

const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const generalExample =
  '¿Es cierto que el presupuesto inicial del programa FONASA 16.02.01 subió un 10 % de 2025 a 2026?';
const verdictText: Record<VerdictLabel, string> = {
  true: 'Verdadero',
  mostly_true: 'Mayormente verdadero',
  mixture: 'Parcialmente verdadero',
  mostly_false: 'Mayormente falso',
  false: 'Falso',
  unverifiable: 'No verificable',
};
type ChatTurn = { message: string; answer: VerificationChatResponse };
const profileChats = new Map<string, ChatTurn[]>();

export function ChatConversation({ personId }: { personId?: string }) {
  const messageId = useId();
  const [turns, setTurns] = useState(() => (personId ? (profileChats.get(personId) ?? []) : []));
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [allowWebSearch, setAllowWebSearch] = useState(false);
  const [error, setError] = useState('');
  const example = personId ? '¿Qué ha dicho públicamente y sobre qué temas?' : generalExample;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || pending) return;
    const previousClaim =
      [...turns].reverse().find(({ answer }) => answer.claim)?.answer.claim ?? undefined;
    setDraft('');
    setPending(message);
    setError('');
    try {
      const response = await fetch(`${apiBase}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          previousClaim,
          allowWebSearch,
          ...(personId ? { mode: 'politico', personId } : {}),
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const detail = data && typeof data === 'object' && 'error' in data ? data.error : null;
        throw new Error(typeof detail === 'string' ? detail : 'No se pudo completar la consulta.');
      }
      const answer = verificationChatResponseSchema.parse(data);
      const nextTurns = [...turns, { message, answer }];
      if (personId) profileChats.set(personId, nextTurns);
      setTurns(nextTurns);
    } catch (cause) {
      setDraft(message);
      setError(
        cause instanceof Error && cause.name === 'Error'
          ? cause.message
          : 'No se pudo conectar con VerIA. Intenta de nuevo.',
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <p className="muted">
        {personId
          ? 'Pregunta por su trayectoria, sus declaraciones o una afirmación que quieras verificar.'
          : 'Pregunta por una afirmación y revisa las fuentes que respaldan la respuesta.'}
      </p>
      <div className="chat-thread" role="log" aria-label="Conversación" aria-live="polite">
        {turns.map(({ message, answer }, index) => (
          <div className="chat-turn" key={index}>
            <p className="chat-user">
              <strong>Tú</strong> {message}
            </p>
            <div className="chat-reply">
              <strong>{answer.verdict ? verdictText[answer.verdict] : 'VerIA'}</strong>
              {answer.claim && <p className="muted">{answer.claim}</p>}
              <p>{answer.reply}</p>
              {answer.webSearch === 'unavailable' ? (
                <p className="muted">La búsqueda web no estuvo disponible.</p>
              ) : null}
              {answer.webSearch === 'searched' ? (
                <p className="muted">Se consultaron fuentes web.</p>
              ) : null}
              {answer.inference && (
                <div>
                  <strong>Inferencia</strong>
                  <p>{answer.inference.conclusion}</p>
                  <p>
                    <strong>Para confirmarla</strong> {answer.inference.missingEvidence}
                  </p>
                </div>
              )}
              {answer.sources.length > 0 && (
                <ul aria-label="Fuentes">
                  {answer.sources.map(({ title, url }, sourceIndex) => (
                    <li key={`${title}-${sourceIndex}`}>
                      {url ? (
                        <a href={url} target="_blank" rel="noreferrer">
                          {title}
                        </a>
                      ) : (
                        title
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ))}
        {pending && (
          <>
            <p className="chat-user">
              <strong>Tú</strong> {pending}
            </p>
            <p role="status">
              {allowWebSearch ? 'Consultando evidencias y la web…' : 'Consultando la base de evidencia…'}
            </p>
          </>
        )}
      </div>
      <form className="chat-form" onSubmit={send}>
        <label htmlFor={messageId}>Tu pregunta</label>
        <textarea
          id={messageId}
          rows={3}
          value={draft}
          disabled={pending !== null}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={VERIFICATION_MESSAGE_LIMIT}
          placeholder={example}
        />
        <div className="chat-actions">
          <button type="submit" disabled={pending !== null || !draft.trim()}>
            {personId ? 'Enviar' : 'Verificar'}
          </button>
          <label className="voice-web-toggle">
            <input
              type="checkbox"
              role="switch"
              checked={allowWebSearch}
              disabled={pending !== null}
              onChange={(event) => setAllowWebSearch(event.target.checked)}
              aria-checked={allowWebSearch}
            />
            <span className="voice-web-slider" aria-hidden="true" />
            Permite buscar en la web
          </label>
          {!turns.length && !pending && !draft && (
            <button type="button" onClick={() => setDraft(example)}>
              {personId ? 'Usar pregunta de ejemplo' : 'Usar ejemplo de FONASA'}
            </button>
          )}
          {turns.length > 0 && (
            <button
              type="button"
              disabled={pending !== null}
              onClick={() => {
                setTurns([]);
                if (personId) profileChats.delete(personId);
                setDraft('');
                setError('');
              }}
            >
              Nueva conversación
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
    </>
  );
}
