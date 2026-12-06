import { XMLParser, XMLValidator } from 'fast-xml-parser';

const base = 'https://opendata.camara.cl/camaradiputados/WServices';
export const affiliationUrl = `${base}/WSDiputado.asmx/retornarDiputadosPeriodoActual`;
const web = 'https://www.camara.cl/legislacion';
const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  parseTagValue: false,
});
const list = (value) => (value == null || value === '' ? [] : [value].flat());
const value = (node) => (typeof node === 'string' ? node.trim() : (node?.['#text']?.trim() ?? ''));
const day = (node) => value(node).slice(0, 10);
const nameKey = (name) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
const chamberUrl = (method, params) =>
  `${base}/WSLegislativo.asmx/${method}?${new URLSearchParams(params)}`;

function parse(xml, root) {
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true)
    throw new Error(`XML inválido: ${root}`);
  const data = parser.parse(xml);
  if (!(root in data)) throw new Error(`Falta elemento ${root}`);
  return data[root];
}

export function readAffiliations(xml) {
  const items = list(parse(xml, 'DiputadosPeriodoColeccion').DiputadoPeriodo);
  if (!items.length) throw new Error('La lista de militancias está vacía');
  const byId = new Map();
  for (const { Diputado: member } of items) {
    if (!value(member?.Id)) continue;
    const id = value(member.Id);
    const records = byId.get(id) ?? [];
    for (const item of list(member.Militancias?.Militancia)) {
      const code = value(item.Partido?.Id) || value(item.Partido?.Alias);
      const from = day(item.FechaInicio);
      const until = day(item.FechaTermino);
      if (code && from) records.push({ code, name: value(item.Partido?.Nombre), from, until });
    }
    byId.set(id, records);
  }
  return byId;
}

function affiliationAt(records, date) {
  const active = (records ?? []).filter(
    ({ from, until }) => from <= date && (!until || until === '0001-01-01' || until >= date),
  );
  const codes = new Set(active.map(({ code }) => code));
  return codes.size === 1 ? active[0] : undefined;
}

function officialTotal(node) {
  const text = value(node);
  if (!/^\d+$/.test(text)) throw new Error('Falta un total oficial de votos');
  return Number(text);
}

const options = {
  afirmativo: 'A favor',
  'a favor': 'A favor',
  'en contra': 'En contra',
  negativo: 'En contra',
  abstencion: 'Abstención',
  dispensado: 'Dispensado',
  'no vota': 'No votó',
  'no voto': 'No votó',
};

export function readVote(xml, vote, people, affiliations) {
  const raw = parse(xml, 'Votacion');
  const id = value(vote.Id);
  const date = day(vote.Fecha);
  if (value(raw.Id) !== id || day(raw.Fecha) !== date)
    throw new Error(`La votación ${id} no coincide con el proyecto`);
  const ballots = list(raw.Votos?.Voto).map(({ Diputado: member, OpcionVoto }) => {
    const memberId = value(member?.Id);
    const person = people.get(memberId);
    const officialOption = value(OpcionVoto);
    const key = officialOption.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const party = affiliationAt(affiliations.get(memberId), date);
    return {
      legislatorId: memberId,
      personId: person?.id,
      name:
        person?.nombre ??
        [member?.Nombre, member?.ApellidoPaterno, member?.ApellidoMaterno]
          .map(value)
          .filter(Boolean)
          .join(' '),
      ...(party
        ? {
            partyCode: party.code,
            partyName: party.name || undefined,
            affiliationSource: affiliationUrl,
          }
        : {}),
      option: options[key] ?? 'Otra opción',
      officialOption,
    };
  });
  const totals = {
    for: officialTotal(raw.TotalSi),
    against: officialTotal(raw.TotalNo),
    abstentions: officialTotal(raw.TotalAbstencion),
    excused: officialTotal(raw.TotalDispensado),
  };
  const counted = ['A favor', 'En contra', 'Abstención', 'Dispensado'].map(
    (option) => ballots.filter((ballot) => ballot.option === option).length,
  );
  if (
    new Set(ballots.map(({ legislatorId }) => legislatorId)).size !== ballots.length ||
    Object.values(totals).some((total, i) => total !== counted[i])
  ) {
    throw new Error(`Voto nominal incompleto o duplicado en ${id}`);
  }
  return {
    id: `camara-${id}`,
    chamber: 'Cámara',
    date,
    label: value(vote.TipoVotacionProyectoLey) || 'Votación en sala',
    subject: value(vote.Articulo) || value(vote.TipoVotacionProyectoLey) || value(vote.Descripcion),
    result: value(raw.Resultado),
    url: `${web}/sala_sesiones/votacion_detalle.aspx?prmIdVotacion=${id}`,
    totals,
    ballots,
  };
}

function billPurpose(title) {
  const purpose = title
    .match(/,\s*(?:a fin de|con el objeto de|con la finalidad de|para)\s+(.+)$/i)?.[1]
    ?.trim();
  return purpose && purpose.length >= 15 && purpose.length <= 170
    ? `Busca ${purpose.replace(/\.$/, '')}.`
    : title;
}

function uniqueNames(entries, getName) {
  const names = new Map();
  for (const entry of entries) {
    const key = nameKey(getName(entry));
    names.set(key, names.has(key) ? null : entry);
  }
  return names;
}

export function linkChamberProfiles(bill, roster) {
  const byName = uniqueNames(roster, ({ nombre }) => nombre);
  const byChamberId = new Map(
    roster
      .filter((person) => person.external_ids?.camara_id)
      .map((person) => [String(person.external_ids.camara_id), person]),
  );
  for (const vote of bill.votes) {
    if (vote.chamber !== 'Cámara') continue;
    const byBallotName = uniqueNames(vote.ballots, ({ name }) => name);
    const linked = new Set(vote.ballots.map(({ personId }) => personId).filter(Boolean));
    for (const ballot of vote.ballots) {
      if (ballot.personId) continue;
      const key = nameKey(ballot.name);
      const exactName = byBallotName.get(key) ? byName.get(key) : undefined;
      const person =
        byChamberId.get(ballot.legislatorId) ??
        (exactName?.external_ids?.camara_id ? undefined : exactName);
      if (!person || linked.has(person.id)) continue;
      ballot.personId = person.id;
      ballot.name = person.nombre;
      linked.add(person.id);
    }
  }
}

export async function readChamberBill(
  bulletin,
  fetchXml,
  people,
  affiliations,
  editorial = {},
  previous = null,
) {
  const url = chamberUrl('retornarProyectoLey', { prmNumeroBoletin: bulletin });
  const raw = parse(await fetchXml(url), 'ProyectoLey');
  if (value(raw.NumeroBoletin) !== bulletin) throw new Error(`Boletín inesperado: ${bulletin}`);
  const title = value(raw.Nombre);
  const introducedAt = day(raw.FechaIngreso);
  const votesInProject = list(raw.Votaciones?.VotacionProyectoLey).sort(
    (a, b) =>
      value(b.Fecha).localeCompare(value(a.Fecha)) || Number(value(b.Id)) - Number(value(a.Id)),
  );
  const known = new Map((previous?.votes ?? []).map((vote) => [vote.id, vote]));
  for (const vote of votesInProject.slice(0, 8)) {
    const id = value(vote.Id);
    // Revalida los votos recientes y recupera los anteriores de forma incremental.
    const prior = known.get(`camara-${id}`);
    if (prior && prior.date !== day(votesInProject[0].Fecha)) continue;
    const xml = await fetchXml(chamberUrl('retornarVotacionDetalle', { prmVotacionId: id }));
    const current = readVote(xml, vote, people, affiliations);
    if (prior) {
      const verified = new Map(prior.ballots.map((ballot) => [ballot.legislatorId, ballot]));
      for (const ballot of current.ballots) {
        const old = verified.get(ballot.legislatorId);
        if (!ballot.partyCode && old?.partyCode) {
          ballot.partyCode = old.partyCode;
          ballot.partyName = old.partyName;
          ballot.affiliationSource = old.affiliationSource;
        }
      }
    }
    known.set(current.id, current);
  }
  const votes = [...known.values()].sort((a, b) => b.date.localeCompare(a.date));
  const timeline = [
    ...(editorial.timeline ?? []),
    ...(previous?.timeline ?? []).filter(
      (event) => event.url === `https://fichapublica.cl/proyectos/${bulletin}`,
    ),
    { date: introducedAt, label: 'Ingreso del proyecto', url },
    ...votes.map((vote) => ({
      date: vote.date,
      label: `${vote.chamber} · ${vote.label} · ${vote.result}`,
      url: vote.url,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const stage = value(votesInProject[0]?.TramiteConstitucional);
  return {
    bulletin,
    title,
    summary:
      editorial.summary ??
      (previous?.title === title && previous.summary !== title
        ? previous.summary
        : billPurpose(title)),
    status:
      previous && previous.activityAt > (votes[0]?.date ?? introducedAt)
        ? previous.status
        : editorial.status && (!votes[0] || votes[0].date <= editorial.asOf)
          ? editorial.status
          : stage
            ? `Última votación informada: ${stage}`
            : 'Ingreso registrado',
    origin: value(raw.CamaraOrigen),
    introducedAt,
    activityAt: timeline[0].date,
    url,
    timeline,
    votes,
    news: editorial.news ?? [],
    statements: editorial.statements ?? [],
  };
}

export async function discoverChamberBills(fetchXml, today) {
  const daysAgo = new Date(`${today}T00:00:00Z`);
  daysAgo.setUTCDate(daysAgo.getUTCDate() - 30);
  const cutoff = daysAgo.toISOString().slice(0, 10);
  const years = [...new Set([today.slice(0, 4), cutoff.slice(0, 4)])];
  const batches = await Promise.all(
    years.flatMap((year) =>
      [
        ['retornarVotacionesXAnno', 'VotacionesColeccion', 'Votacion'],
        ['retornarMocionesXAnno', 'ProyectosLeyColeccion', 'ProyectoLey'],
        ['retornarMensajesXAnno', 'ProyectosLeyColeccion', 'ProyectoLey'],
      ].map(async ([method, root, key]) => {
        const xml = await fetchXml(chamberUrl(method, { prmAnno: year }));
        return list(parse(xml, root)[key]);
      }),
    ),
  );
  const recent = batches
    .flat()
    .flatMap((row) => {
      const match = value(row.Descripcion).match(/^Bolet[ií]n\s*N[°º]?\s*(\d+-\d{2})\s*$/i);
      const bulletin = value(row.NumeroBoletin) || match?.[1];
      const date = day(row.FechaIngreso ?? row.Fecha);
      return bulletin && /^\d{3,6}-\d{2}$/.test(bulletin) && date >= cutoff && date <= today
        ? [{ bulletin, date }]
        : [];
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  return [...new Set(recent.map(({ bulletin }) => bulletin))];
}
