import { sentenceSourceSchema, type SentenceScreen } from '@veria/shared';
import { chat, type ChatMessage, type ChatOptions } from '../llm/client.js';

const notCheckable: SentenceScreen = { checkable: false };

// Inkling spends the completion budget on hidden reasoning. A messy spoken
// sentence used 1024 tokens and returned no JSON; 4096 leaves room for it.
const screenMaxTokens = 4096;
const screenOptions: ChatOptions = { model: 'fast', maxTokens: screenMaxTokens, temperature: 0 };

const classifyPrompt =
  'Decidí si la oración es una afirmación factchecable: un hecho público comprobable, como una cifra, fecha, ley, cargo o resultado. También es factchecable afirmar o negar un dicho anterior, aunque esté en primera persona: «nunca he dicho», «yo dije», «no publiqué», «jamás tuiteé». Opiniones, saludos, preguntas y frases vagas no lo son. Devuelve solo JSON {"checkable": true} o {"checkable": false}.';

const pastSpeechClaim =
  /\b(?:nunca|jamas)\s+(?:he\s+)?(?:dicho|dije|publique|tuitee|afirme)\b|\bno\s+(?:he\s+)?(?:dicho|dije|publique|tuitee)\b|\b(?:yo\s+)?(?:he dicho|dije|publique|tuitee)\b/;

/** «Yo siempre» o «yo nunca»: hace falta un caso que lo niegue, no una fuente que lo confirme. */
const universalClaim = /\b(?:yo\s+)?(?:siempre|nunca|jamas)\s+he\b|\byo\s+(?:siempre|nunca|jamas)\b/;

const attendanceClaim =
  /\b(?:asist(?:i|ido|encia|encias)|inasist(?:i|ido|encia)|presente(?:s)? en (?:el )?congreso|sesiones de (?:la )?sala|sesiones de la camara)\b/;

export function claimsPastSpeech(text: string): boolean {
  const folded = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return pastSpeechClaim.test(folded);
}

export function claimsUniversal(text: string): boolean {
  const folded = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return universalClaim.test(folded);
}

export function claimsAttendance(text: string): boolean {
  const folded = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return attendanceClaim.test(folded);
}

const sourcePrompt =
  'La oración es una afirmación factchecable sobre Chile. Responde en una frase corta qué fuente debería contener el dato para verificarla. Elegí la más directa: ley, documento de ministerio, registro de cargo, sesión del Congreso, noticia, encuesta o wiki. Devuelve solo JSON {"source": "..."}.';

function parseJson(raw: string): unknown {
  const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('La respuesta no trae JSON.');
  return JSON.parse(cleaned.slice(start, end + 1));
}

export async function classifySentence(
  text: string,
  runChat: (messages: ChatMessage[], options?: ChatOptions) => Promise<string> = chat,
): Promise<boolean> {
  const sentence = text.trim();
  if (!sentence) return false;
  if (claimsPastSpeech(sentence) || claimsAttendance(sentence) || claimsUniversal(sentence)) return true;

  const verdict = await runChat(
    [
      { role: 'system', content: classifyPrompt },
      { role: 'user', content: sentence },
    ],
    screenOptions,
  );
  const checkable = parseJson(verdict);
  return (
    !!checkable &&
    typeof checkable === 'object' &&
    'checkable' in checkable &&
    checkable.checkable === true
  );
}

export async function suggestSentenceSource(
  text: string,
  runChat: (messages: ChatMessage[], options?: ChatOptions) => Promise<string> = chat,
): Promise<string> {
  const sentence = text.trim();
  const hint = await runChat(
    [
      { role: 'system', content: sourcePrompt },
      { role: 'user', content: sentence },
    ],
    screenOptions,
  );
  return sentenceSourceSchema.parse(parseJson(hint)).source;
}

export async function screenSentence(
  text: string,
  runChat: (messages: ChatMessage[], options?: ChatOptions) => Promise<string> = chat,
): Promise<SentenceScreen> {
  const checkable = await classifySentence(text, runChat);
  if (!checkable) return notCheckable;
  return { checkable: true, source: await suggestSentenceSource(text, runChat) };
}
