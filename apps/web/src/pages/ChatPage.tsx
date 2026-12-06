import {
  VERIFICATION_MESSAGE_LIMIT,
  verificationChatResponseSchema,
  type VerificationChatResponse,
  type VerdictLabel,
} from '@veria/shared';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';

const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const example =
  '¿Es cierto que el presupuesto inicial del programa FONASA 16.02.01 subió un 10 % de 2025 a 2026?';
const verdictText: Record<VerdictLabel, string> = {
  true: 'Verdadero',
  mostly_true: 'Mayormente verdadero',
  mixture: 'Parcialmente verdadero',
  mostly_false: 'Mayormente falso',
  false: 'Falso',
  unverifiable: 'No verificable',
};

export function ChatPage() {
  const [params] = useSearchParams();
  const personParam = params.get('personId') ?? '';
  const personId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(personParam)
    ? personParam
    : undefined;
  const [turns, setTurns] = useState<{ message: string; answer: VerificationChatResponse }[]>([]);
  const [draft, setDraft] = useState('');
  const [previousClaim, setPreviousClaim] = useState<string>();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || pending) return;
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
          ...(personId ? { mode: 'politico', personId } : {}),
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const detail = data && typeof data === 'object' && 'error' in data ? data.error : null;
        throw new Error(typeof detail === 'string' ? detail : 'No se pudo completar la consulta.');
      }
      const answer = verificationChatResponseSchema.parse(data);
      if (answer.claim) setPreviousClaim(answer.claim);
      setTurns((current) => [...current, { message, answer }]);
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
    <section className="page">
      <h1>Chat</h1>
      <p className="muted">
        Pregunta por una afirmación y revisa las fuentes que respaldan la respuesta.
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
            <p role="status">Consultando la base de evidencia…</p>
          </>
        )}
      </div>
      <form className="chat-form" onSubmit={send}>
        <label htmlFor="chat-message">Tu pregunta</label>
        <textarea
          id="chat-message"
          rows={3}
          value={draft}
          disabled={pending !== null}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={VERIFICATION_MESSAGE_LIMIT}
          placeholder={example}
        />
        <div className="chat-actions">
          <button type="submit" disabled={pending !== null || !draft.trim()}>
            Verificar
          </button>
          {!turns.length && !pending && !draft && (
            <button type="button" onClick={() => setDraft(example)}>
              Usar ejemplo de FONASA
            </button>
          )}
          {turns.length > 0 && (
            <button
              type="button"
              disabled={pending !== null}
              onClick={() => {
                setTurns([]);
                setPreviousClaim(undefined);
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
    </section>
  );
}
