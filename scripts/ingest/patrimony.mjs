const FICHA_HOST = 'fichapublica.cl';
const allowedDetail = new Set([
  'region',
  'comuna',
  'pais',
  'porcentaje',
  'forma de propiedad',
  'ano de inscripcion',
  'adquisicion',
  'gravamenes',
  'prohibiciones',
  'ano',
  'giro',
  'titulo',
  'controlador',
  'cantidad o porcentaje',
  'cantidad',
  'moneda',
  'rubro o cargo',
  'periodo',
  'entidad',
  'tipo',
  'inicio',
  'termino',
  'remunerada',
  'desde',
  'hasta',
  'cargo',
  'naturaleza',
]);

function fold(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

function text(html) {
  const entities = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: ' ' };
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, key) => {
      if (!key.startsWith('#')) return entities[key] ?? entity;
      const isHex = key[1]?.toLowerCase() === 'x';
      const code = Number.parseInt(key.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/\s+/gu, ' ')
    .trim();
}

function isoDate(label) {
  const match = /(\d{2})-(\d{2})-(\d{4})/.exec(label);
  return match ? [match[3], match[2], match[1]].join('-') : undefined;
}

function cleanDetails(value) {
  return value
    .split(' · ')
    .filter((part) => {
      const colon = part.indexOf(':');
      return colon > 0 && allowedDetail.has(fold(part.slice(0, colon).trim()));
    })
    .join(' · ');
}

function readCategory(section, id) {
  const heading = /<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(section);
  const label = heading && /^(.+?)\s*\(\s*(\d+)\s*\)$/.exec(text(heading[1]));
  if (!label) throw new Error('Rubro patrimonial sin título o conteo.');
  const items = [...section.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map(([, li]) => {
    const [title, details, amount] = [...li.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(
      ([, raw]) => raw,
    );
    if (!title || !text(title)) throw new Error('Ítem patrimonial sin título.');
    const item = { title: text(title) };
    const safe = details && cleanDetails(text(details));
    if (safe) item.details = safe;
    if (amount) {
      const labelled = /^([\s\S]*?)<span\b[^>]*>([\s\S]*?)<\/span>\s*$/i.exec(amount);
      if (!labelled || !text(labelled[1]) || !text(labelled[2])) {
        throw new Error('Monto patrimonial sin valor o etiqueta.');
      }
      item.amount = { value: text(labelled[1]), label: text(labelled[2]) };
    }
    return item;
  });
  if (items.length !== Number(label[2]) || items.length === 0) {
    throw new Error('El conteo del rubro no coincide con el detalle recibido.');
  }
  return { id, label: label[1], items };
}

export function patrimonyUrl(profileUrl) {
  const url = new URL(profileUrl);
  if (
    url.protocol !== 'https:' ||
    url.host !== FICHA_HOST ||
    url.username ||
    url.password ||
    !/^\/persona\/[a-z0-9-]+\/?$/.test(url.pathname)
  ) {
    throw new Error('La nómina no tiene un enlace de Ficha Pública válido.');
  }
  return new URL(url.pathname.replace(/\/$/, '') + '/patrimonio', url.origin).href;
}

export function parsePatrimonyPage(html, person) {
  const clean = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, '');
  const headings = [...clean.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
  const section = (label) => {
    const index = headings.findIndex(([, title]) => fold(text(title)) === label);
    if (index < 0) return null;
    const heading = headings[index];
    return clean.slice(heading.index + heading[0].length, headings[index + 1]?.index);
  };
  const header = section('ultima declaracion publicada');
  if (!header && /no (?:hay|se encontr[oó]|se encontr[ao]ron) declaraciones/i.test(text(clean)))
    return null;
  const detail = section('contenido de la ultima declaracion');
  if (!header || !detail)
    throw new Error('No se encontraron los bloques de la última declaración.');
  const paragraphs = [...header.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(([, raw]) => raw);
  const declaration = paragraphs.find((raw) =>
    /infoprobidad\.cl\/Declaracion\/Declaracion\?ID=/i.test(raw),
  );
  const link =
    declaration &&
    /href="(https:\/\/(?:www\.)?infoprobidad\.cl\/Declaracion\/Declaracion\?ID=(\d{1,12}))"/i.exec(
      declaration,
    );
  const fields = declaration
    ? text(declaration)
        .split('·')
        .map((field) => field.trim())
    : [];
  const date = isoDate(fields[0] ?? '');
  if (!link || !date || !fields[1] || !fields[2]) throw new Error('Cabecera oficial incompleta.');

  const summary = paragraphs.map(text);
  function count(label) {
    const index = summary.indexOf(label);
    const value = index < 0 ? undefined : summary[index + 1];
    if (!value || !/^\d+$/.test(value)) throw new Error('El resumen patrimonial está incompleto.');
    return Number(value);
  }
  const debtIndex = summary.indexOf('Pasivo global declarado');
  const debtLabel = summary[debtIndex + 1];
  if (debtIndex < 0 || !debtLabel)
    throw new Error('El resumen no incluye el estado del pasivo declarado.');
  const exact = summary[debtIndex + 2];
  const debt = debtLabel === '—' ? null : exact?.startsWith('$') ? exact : debtLabel;

  const categories = [
    ...detail.matchAll(
      /<section\b[^>]*aria-labelledby="cat-([A-Z0-9_]+)"[^>]*>([\s\S]*?)<\/section>/g,
    ),
  ].map(([, id, body]) => readCategory(body, id));
  const totals = {
    properties: count('Inmuebles'),
    vehicles: count('Vehículos'),
    companies: count('Participaciones en sociedades'),
    debt,
  };
  if (
    !categories.length &&
    !/no (?:hay|tiene|informa|se registran|se muestran)|sin (?:bienes|informaci[oó]n|detalle)/i.test(
      text(detail),
    )
  ) {
    throw new Error('La última declaración no trae rubros ni un estado vacío reconocible.');
  }
  for (const [key, id] of [
    ['properties', 'INMUEBLE'],
    ['vehicles', 'VEHICULO'],
    ['companies', 'ACCION_DERECHO'],
  ]) {
    if ((categories.find((category) => category.id === id)?.items.length ?? 0) !== totals[key]) {
      throw new Error('El resumen de la declaración no coincide con el detalle.');
    }
  }
  return {
    personId: person.id,
    nombre: person.nombre,
    role: person.role,
    declarationId: link[2],
    date,
    type: fields[1],
    declaredOffice: fields[2].replace(/^como\s+/i, ''),
    officialUrl: link[1],
    sourceUrl: patrimonyUrl(person.ficha),
    sourceDate: isoDate(
      summary.find((line) => line.includes('Consejo para la Transparencia')) ?? '',
    ),
    summary: totals,
    categories,
  };
}
