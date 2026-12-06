const words = (text) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/\p{L}+/gu) ?? [];

const roles = {
  diputado: ['diputado', 'diputada'],
  senador: ['senador', 'senadora'],
  ministro: ['ministro', 'ministra'],
  presidente: ['presidente', 'presidenta', 'mandatario', 'mandataria'],
};
const connectors = new Set(['de', 'del', 'la', 'las', 'los', 'le', 'von', 'van', 'y']);

export function newsPeopleMatcher(roster) {
  const aliases = new Map();
  const add = (parts, id) => {
    if (parts.length < 2) return;
    const list = aliases.get(parts[0]) ?? new Map();
    const name = parts.join(' ');
    const ids = list.get(name) ?? new Set();
    ids.add(id);
    list.set(name, ids);
    aliases.set(parts[0], list);
  };
  for (const { id, nombre, external_ids: fields } of roster) {
    const parts = words(nombre);
    if (parts.length < 2) continue;
    let start = parts.length - (parts.length > 2 ? 2 : 1);
    while (start > 1 && connectors.has(parts[start - 1])) start--;
    const firstSurname = parts.slice(start, parts.length > 2 ? -1 : undefined);
    const short = [parts[0], ...firstSurname];
    add(parts, id);
    add(short, id);
    if (parts.length >= 3) add(parts.slice(0, -1), id);
    for (const role of roles[fields?.rol] ?? []) {
      add([role, ...firstSurname], id);
      add([role, ...short], id);
      add([role, ...parts.slice(0, -1)], id);
    }
  }
  const candidates = new Map(
    [...aliases].map(([first, list]) => [
      first,
      [...list]
        .map(([name, ids]) => ({ name, length: name.split(' ').length, ids }))
        .sort((a, b) => b.length - a.length),
    ]),
  );
  return ({ title, body }) => {
    const hits = new Set();
    for (const text of [title, body]) {
      const tokens = words(text);
      for (let index = 0; index < tokens.length; index++) {
        const match = candidates
          .get(tokens[index])
          ?.find(({ name, length }) => tokens.slice(index, index + length).join(' ') === name);
        if (!match) continue;
        if (match.ids.size === 1) hits.add([...match.ids][0]);
        index += match.length - 1;
      }
    }
    return [...hits].sort();
  };
}
