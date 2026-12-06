const NAMED = {
  nbsp: ' ',
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  Ntilde: 'Ñ',
  ordm: 'º',
  ordf: 'ª',
  deg: '°',
};

const MONTHS = {
  enero: '01',
  febrero: '02',
  marzo: '03',
  abril: '04',
  mayo: '05',
  junio: '06',
  julio: '07',
  agosto: '08',
  septiembre: '09',
  setiembre: '09',
  octubre: '10',
  noviembre: '11',
  diciembre: '12',
};

const SPEAKER =
  /^(.*?)(?:El señor|La señora|El senador|La senadora|El diputado|La diputada)\s+([A-ZÁÉÍÓÚÜÑ][A-ZÁÉÍÓÚÜÑ ]*?)\s*(?:,\s*(?:don|doña)\s+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+(?:\s+[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+)*))?\s*(?:\(([^)]{1,80})\))?\s*\.-\s*(.*)$/u;

const CONNECTORS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);

const FILLER =
  /\b(buenos dias|buenas tardes|buenas noches|muchas gracias|muchisimas gracias|con su venia|senora presidenta|senor presidente|senora presidente|senor presidenta|tiene la palabra|pido la palabra|cedo la palabra|puede intervenir|se abre la sesion|se levanta la sesion|se suspende la sesion|se reanuda la sesion|dara lectura a la cuenta|se declara aprobada|queda a disposicion|en el nombre de dios y de la patria)\b/g;

const PROCEDURE =
  /^(aprobad[oa]|rechazad[oa]|en votacion|se abre la sesion|se levanta la sesion|se suspende la sesion|se reanuda la sesion|continuamos|punto de reglamento)$/;

export function fold(value) {
  return String(value)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

function words(value) {
  return fold(value).match(/\p{L}+/gu) ?? [];
}

function decode(value) {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&([a-zA-Z]+);/g, (entity, name) => NAMED[name] ?? entity);
}

function plain(value) {
  return decode(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function sessionUrlsToImport(urls, indexedDocumentIds) {
  const indexed = new Set(indexedDocumentIds);
  return urls.filter((url) => !indexed.has(laborParlamentariaUrl(url).documentId));
}

export function laborParlamentariaUrl(value) {
  const url = new URL(value);
  if (!/^(www\.)?bcn\.cl$/.test(url.hostname) || !url.pathname.includes('/laborparlamentaria/')) {
    throw new Error('La URL tiene que ser un documento de Labor Parlamentaria en bcn.cl.');
  }
  const documentId = url.searchParams.get('id');
  if (!/^\d+$/.test(documentId ?? '')) throw new Error('La URL no trae el id del documento.');
  return { href: url.toString(), documentId };
}

function looksLikeHeading(value) {
  const letters = value.replace(/[^\p{L}]/gu, '');
  if (letters.length < 8) return false;
  const upper = letters.replace(/[^\p{Lu}]/gu, '');
  return upper.length / letters.length > 0.8;
}

function isNarration(value) {
  const text = value.trim();
  return text.startsWith('-') || text.split(';').length > 4;
}

function bulletinsIn(value) {
  return [
    ...new Set([...value.matchAll(/bolet[ií]n\s*n?[°ºo.]?\s*(\d{3,6}-\d{2})/gi)].map((match) => match[1])),
  ];
}

function speakerLine(text) {
  const match = text.match(SPEAKER);
  if (!match) return null;
  const heading = match[1].replace(/\s+/g, ' ').trim();
  if (heading && !looksLikeHeading(heading) && !/^[IVXLC]+\./.test(heading)) return null;
  let given = (match[3] ?? '').replace(/\s+/g, ' ').trim();
  let role = (match[4] ?? '').replace(/\s+/g, ' ').trim();
  const named = role.match(/^(?:don|doña)\s+(.+)$/i);
  if (named) {
    given = given || named[1].trim();
    role = '';
  }
  if (/^de pie$/i.test(role)) role = '';
  return {
    heading,
    surname: match[2].replace(/\s+/g, ' ').trim(),
    given,
    role,
    rest: match[5].trim(),
  };
}

function coverOf(paragraphs) {
  const cover = paragraphs
    .slice(0, 20)
    .map((paragraph) => paragraph.text)
    .join('\n');
  const chamber = /\bSENADO\b/.test(cover) ? 'Senado' : /C[ÁA]MARA DE DIPUTADOS/.test(cover) ? 'Cámara' : null;
  const legislature = cover.match(/LEGISLATURA\s+(\d+)/i)?.[1] ?? null;
  const number = cover.match(/Sesi[oó]n\s+(?:N[°º.]?\s*)?(\d+)/i)?.[1] ?? null;
  const dated = cover.match(
    /(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+de\s+(\d{4})/i,
  );
  const date = dated ? `${dated[3]}-${MONTHS[dated[2].toLowerCase()]}-${dated[1].padStart(2, '0')}` : null;
  return { chamber, legislature, number, date };
}

export function parseLaborParlamentaria(html, pageUrl) {
  const { href, documentId } = laborParlamentariaUrl(pageUrl);
  const paragraphs = [...html.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)]
    .map((match, index) => ({
      id: match[1].match(/\bid="([^"]+)"/)?.[1] ?? `p${index}`,
      text: plain(match[2]),
    }))
    .filter((paragraph) => paragraph.text);
  if (!paragraphs.length) throw new Error('El documento no tiene párrafos de transcripción.');
  const cover = coverOf(paragraphs);
  if (!cover.chamber) throw new Error('No reconocí si la sesión es de la Cámara o del Senado.');
  let heading = null;
  let current = null;
  const turns = [];
  const flush = () => {
    if (!current) return;
    const text = current.parts.join(' ').replace(/\s+/g, ' ').trim();
    if (text) {
      turns.push({
        id: current.id,
        surname: current.surname,
        given: current.given,
        role: current.role,
        heading: current.heading,
        text,
        bulletins: bulletinsIn(`${current.heading ?? ''} ${text}`),
      });
    }
    current = null;
  };
  for (const paragraph of paragraphs) {
    const speaker = speakerLine(paragraph.text);
    if (speaker) {
      flush();
      if (speaker.heading && (looksLikeHeading(speaker.heading) || /^[IVXLC]+\./.test(speaker.heading))) {
        heading = speaker.heading;
      }
      current = { ...speaker, id: paragraph.id, heading, parts: speaker.rest ? [speaker.rest] : [] };
      continue;
    }
    if (isNarration(paragraph.text)) continue;
    if (!current && (looksLikeHeading(paragraph.text) || /^[IVXLC]+\./.test(paragraph.text))) {
      heading = paragraph.text;
      continue;
    }
    if (current) current.parts.push(paragraph.text);
  }
  flush();
  return { session: { ...cover, documentId, url: href }, turns };
}

function nameParts(nombre) {
  const tokens = words(nombre);
  if (tokens.length < 2) return { given: tokens, paternal: tokens };
  if (tokens.length === 2) return { given: [tokens[0]], paternal: [tokens[1]] };
  let maternalStart = tokens.length - 1;
  while (maternalStart > 1 && CONNECTORS.has(tokens[maternalStart - 1])) maternalStart -= 2;
  let paternalStart = maternalStart - 1;
  while (paternalStart > 0 && CONNECTORS.has(tokens[paternalStart - 1])) paternalStart -= 2;
  return {
    given: tokens.slice(0, Math.max(paternalStart, 0)),
    paternal: tokens.slice(Math.max(paternalStart, 0), maternalStart),
  };
}

function givenMatches(nombre, given) {
  const names = nameParts(nombre).given.join(' ');
  const needle = words(given).join(' ');
  return Boolean(needle) && (names === needle || names.startsWith(`${needle} `));
}

function surnameMatches(nombre, surname) {
  const needle = words(surname).join(' ');
  return Boolean(needle) && nameParts(nombre).paternal.join(' ') === needle;
}

function preferredRole(chamber, transcriptRole) {
  const role = fold(transcriptRole);
  if (role.includes('republica')) return 'presidente';
  if (role.includes('ministr')) return 'ministro';
  if (chamber === 'Senado') return 'senador';
  if (chamber === 'Cámara') return 'diputado';
  return null;
}

export function matchSpeaker(roster, turn, chamber) {
  if (/secretari/.test(fold(turn.role ?? ''))) return null;
  const named = roster.filter(
    (person) =>
      surnameMatches(person.nombre, turn.surname) && (!turn.given || givenMatches(person.nombre, turn.given)),
  );
  const role = preferredRole(chamber, turn.role);
  const sameRole = role ? named.filter((person) => person.external_ids?.rol === role) : [];
  const pool = sameRole.length === 1 ? sameRole : sameRole.length > 1 ? [] : named;
  return pool.length === 1 ? pool[0] : null;
}

export function isPassingRemark(text) {
  const folded = fold(text)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (folded.length < 12 || PROCEDURE.test(folded)) return true;
  if (/acta de la sesion/.test(folded) && /aprobad|disposicion/.test(folded)) return true;
  const rest = folded.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  return rest.length < 40;
}

export function parseDecisions(raw) {
  const match = String(raw).match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Velum no devolvió JSON de decisiones.');
  let data;
  try {
    data = JSON.parse(match[0]);
  } catch {
    throw new Error('Velum no devolvió JSON de decisiones.');
  }
  if (!Array.isArray(data.decisions)) throw new Error('Velum no devolvió la lista de decisiones.');
  const decisions = new Map();
  for (const item of data.decisions) {
    if (!item || typeof item.id !== 'string') continue;
    decisions.set(item.id, {
      keep: item.keep === true,
      excerpt: typeof item.excerpt === 'string' ? item.excerpt.trim() : '',
    });
  }
  return decisions;
}

export function acceptedText(text, decision) {
  if (!decision?.keep) return null;
  const excerpt = decision.excerpt.trim();
  if (!excerpt) return text;
  const foldedText = fold(text).replace(/\s+/g, ' ');
  const foldedExcerpt = fold(excerpt).replace(/\s+/g, ' ');
  if (foldedExcerpt.length >= 40 && foldedText.includes(foldedExcerpt)) return excerpt;
  return text;
}

function cargoOf(person, turn) {
  const base = person.external_ids?.rol || 'parlamentario';
  return turn.role ? `${base}, ${turn.role}` : base;
}

function statementRecord(session, turn, person, text, index) {
  const where = [
    session.number ? `sesión ${session.number}` : 'sesión',
    session.chamber === 'Cámara' ? 'de la Cámara de Diputados' : session.chamber === 'Senado' ? 'del Senado' : '',
    session.date ? `del ${session.date}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const about = [
    turn.heading ? `sobre «${turn.heading}»` : '',
    turn.bulletins.length ? `(boletín ${turn.bulletins.join(', ')})` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const nombre = person.nombre;
  return {
    id: `sesion-${session.documentId}-${String(index).padStart(4, '0')}`,
    personId: person.id,
    nombre,
    cargo: cargoOf(person, turn),
    title: `Intervención de ${nombre}${session.number ? ` · sesión ${session.number}` : ''}`,
    body: `${nombre}, en la ${where}${about ? `, ${about}` : ''}: ${text}`,
    url: session.url,
    date: session.date,
    documentId: session.documentId,
    session: {
      documentId: session.documentId,
      url: session.url,
      chamber: session.chamber,
      date: session.date,
      legislature: session.legislature,
      number: session.number,
      heading: turn.heading,
    },
    bulletins: turn.bulletins,
  };
}

const classificationSystem = `Revisás intervenciones literales de una sesión del Congreso de Chile.
Para cada una decidí si vale la pena guardarla como declaración de esa persona.
Guardá opiniones, argumentos, críticas, propuestas y solicitudes sustantivas sobre un proyecto, una política o un hecho.
No guardes saludos, agradecimientos, cesiones de palabra, anuncios de resultado ni fórmulas de trámite.
excerpt queda vacío si se guarda el texto completo. Llenalo solo para quitar un saludo o una fórmula inicial, copiando el resto literal. Si no la guardás, excerpt es "".
Devuelve solo JSON {"decisions":[{"id":"...","keep":true,"excerpt":""}]}`;

export function classificationMessages(turns) {
  const body = turns
    .map(
      (turn) =>
        `id: ${turn.id}\nepígrafe: ${turn.heading ?? ''}\norador: ${turn.surname}${turn.given ? `, ${turn.given}` : ''}\ntexto: ${turn.text.slice(0, 1800)}`,
    )
    .join('\n\n');
  return [
    { role: 'system', content: classificationSystem },
    { role: 'user', content: body },
  ];
}

function batches(items, size) {
  const groups = [];
  for (let index = 0; index < items.length; index += size) groups.push(items.slice(index, index + size));
  return groups;
}

export async function reviewSessionTranscript({ html, url, roster, chat, batchSize = 6 }) {
  const parsed = parseLaborParlamentaria(html, url);
  const attributed = parsed.turns.map((turn) => ({
    ...turn,
    person: matchSpeaker(roster, turn, parsed.session.chamber),
  }));
  const pending = attributed.filter((turn) => turn.person && !isPassingRemark(turn.text));
  const decisions = new Map();
  for (const group of batches(pending, batchSize)) {
    console.log(`Revisando intervenciones ${group[0].id}–${group.at(-1).id}.`);
    for (const [id, decision] of parseDecisions(await chat(classificationMessages(group)))) {
      decisions.set(id, decision);
    }
  }
  const statements = [];
  let passing = 0;
  let unmatched = 0;
  let dropped = 0;
  for (const [index, turn] of attributed.entries()) {
    if (!turn.person) {
      unmatched += 1;
      continue;
    }
    if (isPassingRemark(turn.text)) {
      passing += 1;
      continue;
    }
    const text = acceptedText(turn.text, decisions.get(turn.id));
    if (!text) {
      dropped += 1;
      continue;
    }
    statements.push(statementRecord(parsed.session, turn, turn.person, text, index));
  }
  return {
    session: parsed.session,
    statements,
    counts: { turns: attributed.length, passing, unmatched, kept: statements.length, dropped },
  };
}
