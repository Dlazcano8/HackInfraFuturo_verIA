const catalogs = {
  activa: ['https://chile.activasite.com/pulso-ciudadano/', /^\/estudios\/[^/]+\/$/],
  criteria: [
    'https://www.criteria.cl/archivos-agenda-criteria/',
    /^\/agenda\/agenda-criteria-.*\/$/,
  ],
  cadem: ['https://cadem.cl/contenido/plaza-publica/', /^\/estudios\/[^/]+\/$/],
  cep: [
    'https://www.cepchile.cl/opinion-publica/encuesta-cep/',
    /^\/encuesta\/encuesta-cep-n-\d+.*\/$/,
  ],
};

const decimal = '(\\d{1,3}(?:[,.]\\d+)?)\\s*%';
const namedPresident = 'presidente ([\\p{L}]+(?: [\\p{L}]+){0,3}?)';
const patterns = {
  activa: new RegExp(
    `${decimal} de los encuestados aprueba la forma en que ([\\p{L} ]+?) (?:está conduciendo|conduce) su gobiern[o], (?:el )?${decimal} la desaprueba(?: y (?:el )?${decimal} no sabe)?`,
    'iu',
  ),
  criteria: new RegExp(
    `la aprobación d(?:el|e la) ${namedPresident} (?:sube|baja|se mantiene|se ubica|llega) [^%]{0,85}?${decimal}[^%]{0,65}?la desaprobación[^%]{0,65}?${decimal}(?:[^%]{0,45}?${decimal} declara no saber)?`,
    'iu',
  ),
  cadem: new RegExp(
    `${decimal}\\s*(?:\\([^)]{1,18}\\)\\s*)?aprueba y ${decimal}\\s*(?:\\([^)]{1,18}\\)\\s*)?desaprueba la gestión d(?:el|e la) presidente ([\\p{L}]+(?: [\\p{L}]+){0,3}?)(?=[,.;])`,
    'iu',
  ),
};

function pageLinks(html, base) {
  return [...html.matchAll(/\bhref=["']([^"'<>]+)["']/gi)].flatMap(([, href]) => {
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || url.username || url.password) return [];
      return [url];
    } catch {
      return [];
    }
  });
}

export function latestStudy(series, html) {
  const [index, path] = catalogs[series];
  const host = new URL(index).hostname;
  return pageLinks(html, index).find((link) => link.hostname === host && path.test(link.pathname))
    ?.href;
}

export function pollPublicationDate(html) {
  return html.match(/"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})/)?.[1];
}

function textContent(html) {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(x[0-9a-f]+|[0-9]{1,7});/gi, (entity, n) => {
      const code = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ');
}

function resolvePresident(label, roster) {
  const normalize = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const words = normalize(label).split(/\s+/);
  const matching = roster.filter(
    (p) =>
      p.external_ids?.rol === 'presidente' &&
      p.external_ids.pais === 'CL' &&
      words.every((word) => normalize(p.nombre).split(/\s+/).includes(word)),
  );
  return matching.length === 1 ? matching[0] : null;
}

export function extractPoll(series, url, html, roster) {
  const publishedAt = pollPublicationDate(html);
  const hit = patterns[series]?.exec(textContent(html));
  if (!publishedAt || !hit) return null;
  const [, first, second, third, noAnswer] = hit;
  const labels =
    series === 'criteria'
      ? [second, third, first]
      : [first, series === 'activa' ? third : second, series === 'activa' ? second : third];
  const [approval, disapproval, named] = labels;
  const person = resolvePresident(named, roster);
  if (!person) return null;

  const values = [
    { label: 'Aprueba', percent: Number(approval.replace(',', '.')) },
    { label: 'Desaprueba', percent: Number(disapproval.replace(',', '.')) },
  ];
  if (noAnswer) values.push({ label: 'No sabe', percent: Number(noAnswer.replace(',', '.')) });
  const sum = values.reduce((total, { percent }) => total + percent, 0);
  if (values.some(({ percent }) => percent > 100) || sum > 101 || (noAnswer && sum < 99))
    return null;

  const pdf = pageLinks(html, url).find(
    (link) =>
      link.hostname === new URL(url).hostname &&
      /(?:pulso|agenda[_-]criteria|track-pp).*\.pdf$/i.test(link.pathname),
  );
  return {
    series,
    publishedAt,
    url,
    reportUrl: pdf?.href,
    people: [
      {
        personId: person.id,
        name: person.nombre,
        results: [
          { indicator: 'Aprobación de la gestión presidencial', base: 'Muestra total', values },
        ],
      },
    ],
  };
}

export async function discoverPolls({ fetchPage, roster, reviewedUrls = new Set() }) {
  return Promise.allSettled(
    Object.entries(catalogs).map(async ([series, [index]]) => {
      const url = latestStudy(series, await fetchPage(index));
      if (!url) throw new Error(`${series}: no se encontró la última edición`);
      if (reviewedUrls.has(url)) return { series, url, status: 'revisada' };
      const edition = extractPoll(series, url, await fetchPage(url), roster);
      return edition
        ? { series, url, status: 'extraída', edition }
        : { series, url, status: 'requiere revisión' };
    }),
  );
}
