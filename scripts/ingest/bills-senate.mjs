const base = 'https://fichapublica.cl';
const text = (html) =>
  html
    .replace(/<!--.*?-->/gs, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const fold = (name) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

const options = {
  'a favor': 'A favor',
  'en contra': 'En contra',
  abstencion: 'Abstención',
  pareo: 'Pareo',
  ausente: 'Ausente',
  inhabilitado: 'Inhabilitado',
  'no vota': 'No votó',
  'no voto': 'No votó',
  dispensado: 'Dispensado',
};

export function senateVoteLinks(html) {
  return [
    ...new Set(
      [...html.matchAll(/<a\b[^>]*\bhref="(\/votaciones\/\d+)"[^>]*>([\s\S]*?)<\/a>/gi)]
        .filter(([, , body]) => /^Senado\s*·\s*\d{2}-\d{2}-\d{4}\b/.test(text(body)))
        .map(([, href]) => base + href),
    ),
  ];
}

export function readSenateVote(html, url, bulletin, persons, parties) {
  const id = new URL(url).pathname.split('/').at(-1);
  const header = [...html.matchAll(/<header\b[^>]*>([\s\S]*?)<\/header>/gi)]
    .map(([, body]) => body)
    .find((body) => /Votación en sala/.test(body));
  const date =
    header && text(header).match(/Votación en sala\s*·\s*Senado\s*·\s*(\d{2})-(\d{2})-(\d{4})/);
  if (!date || !header.includes(`href="/proyectos/${bulletin}"`))
    throw new Error('Fecha, cámara o boletín de votación no coincide');
  const subject = text(header.match(/Qué se votó<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i)?.[1] ?? '');
  if (!subject) throw new Error('Falta el objeto de la votación del Senado');

  const ballots = [];
  const allowed = /<h3\b[^>]*>([\s\S]*?)<\/h3>\s*<ul\b[^>]*>([\s\S]*?)<\/ul>/gi;
  for (const [, group, body] of html.matchAll(allowed)) {
    const heading = text(group).match(/^(.+?)\s*\(\s*(\d+)\s*\)$/);
    if (!heading || !options[fold(heading[1])]) continue;
    const option = options[fold(heading[1])];
    const members = [...body.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map(([, row]) => {
      const link = row.match(/<a\b[^>]*\bhref="(\/persona\/[^"/]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!link) throw new Error('Fila nominal del Senado sin identificador');
      const [, path, label] = link;
      const affiliation = text(row.slice(link.index + link[0].length));
      const partyCode = parties.get(fold(affiliation));
      const person = persons.get(base + path);
      return {
        legislatorId: `senado-${path.split('/').at(-1)}`,
        personId: person?.id,
        name: person?.nombre ?? text(label),
        option,
        officialOption: heading[1],
        ...(partyCode ? { partyCode, partyName: affiliation, affiliationSource: url } : {}),
      };
    });
    if (members.length !== Number(heading[2])) throw new Error('Votación incompleta del Senado');
    ballots.push(...members);
  }
  const table = html.match(
    /<caption[^>]*>Votos por opción<\/caption>[\s\S]*?<tbody[^>]*>([\s\S]*?)<\/tbody>/i,
  );
  const reported = new Map(
    [...(table?.[1] ?? '').matchAll(/<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>(\d+)<\/td>/gi)].map(
      ([, label, count]) => [options[fold(text(label))], Number(count)],
    ),
  );
  if (
    !ballots.length ||
    new Set(ballots.map((item) => item.legislatorId)).size !== ballots.length ||
    [...reported].some(
      ([option, count]) => ballots.filter((ballot) => ballot.option === option).length !== count,
    ) ||
    [...reported.values()].reduce((sum, count) => sum + count, 0) !== ballots.length
  ) {
    throw new Error('El desglose nominal no coincide con el total publicado por Ficha Pública');
  }
  return {
    id: `senado-${id}`,
    chamber: 'Senado',
    date: `${date[3]}-${date[2]}-${date[1]}`,
    label: /en general/i.test(subject)
      ? 'General'
      : /en particular/i.test(subject)
        ? 'Particular'
        : 'Votación en sala',
    subject,
    result: 'Resultado no informado en el registro nominal',
    url,
    ballots,
    sourceLabel: 'Ficha Pública · datos del Senado',
    totals: {
      for: reported.get('A favor') ?? 0,
      against: reported.get('En contra') ?? 0,
      abstentions: reported.get('Abstención') ?? 0,
      excused: reported.get('Dispensado') ?? 0,
    },
  };
}

export function senateDirectory(roster, parties) {
  const persons = new Map(
    roster
      .filter((p) => p.external_ids?.rol === 'senador' && p.external_ids.ficha_url)
      .map((p) => [p.external_ids.ficha_url, p]),
  );
  const names = new Map(parties.map(({ nombre, abbreviation }) => [fold(nombre), abbreviation]));
  names.set('independientes', 'IND');
  return { persons, names };
}

export function readBillTimeline(html, projectUrl) {
  const raw = html.match(/>Tramitación<\/h2>[\s\S]*?<ol[^>]*>([\s\S]*?)<\/ol>/i);
  return [
    ...(raw?.[1] ?? '').matchAll(
      /<li[^>]*>\s*<p[^>]*>([\s\S]*?)<\/p>\s*<p[^>]*>([\s\S]*?)<\/p>\s*<\/li>/gi,
    ),
  ].flatMap(([, heading, description]) => {
    const date = text(heading).match(/^(\d{2})-(\d{2})-(\d{4})\s*·\s*(.+)$/);
    const label = text(description);
    return date && label
      ? [
          {
            date: `${date[3]}-${date[2]}-${date[1]}`,
            label: `${date[4]} · ${label}`,
            url: projectUrl,
          },
        ]
      : [];
  });
}

export async function refreshSenateVotes(bill, fetchPage, { persons, names }) {
  const projectUrl = `${base}/proyectos/${bill.bulletin}`;
  const html = await fetchPage(projectUrl);
  if (
    !html.includes(`boletin=${bill.bulletin.split('-')[0]}`) &&
    !html.includes(`https://fichapublica.cl/proyectos/${bill.bulletin}`)
  ) {
    throw new Error('La ficha de tramitación no coincide con el boletín');
  }
  const links = senateVoteLinks(html);
  const existing = new Map(bill.votes.map((vote) => [vote.id, vote]));
  const events = new Map(
    bill.timeline.filter((event) => event.url !== projectUrl).map((event) => [event.url, event]),
  );
  const milestones = readBillTimeline(html, projectUrl)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 30);
  const latestChamberVote = bill.votes.find((vote) => vote.chamber === 'Cámara');
  for (const url of links.slice(0, 6)) {
    const voteId = `senado-${new URL(url).pathname.split('/').at(-1)}`;
    if (existing.has(voteId)) continue;
    const vote = readSenateVote(await fetchPage(url), url, bill.bulletin, persons, names);
    existing.set(vote.id, vote);
    events.set(url, { date: vote.date, label: `Senado · ${vote.label}`, url });
  }
  bill.votes = [...existing.values()].sort((a, b) => b.date.localeCompare(a.date));
  bill.timeline = [...events.values(), ...milestones].sort((a, b) => b.date.localeCompare(a.date));
  bill.activityAt = bill.timeline[0].date;
  const stage = html.match(/>Etapa<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i)?.[1];
  if (
    stage &&
    text(stage) &&
    milestones[0] &&
    (!latestChamberVote || milestones[0].date > latestChamberVote.date)
  ) {
    bill.status = text(stage);
  }
}
