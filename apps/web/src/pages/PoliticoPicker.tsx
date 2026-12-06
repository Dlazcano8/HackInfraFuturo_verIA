import { useEffect, useMemo, useRef, useState } from 'react';
import { loadRoster, type Politician, type PoliticianRol } from '../politicos/model';

const FILTERS: { id: 'todos' | PoliticianRol; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'presidente', label: 'Presidente' },
  { id: 'ministro', label: 'Ministros' },
  { id: 'diputado', label: 'Diputados' },
  { id: 'senador', label: 'Senadores' },
];

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

export function PoliticoPicker({
  selected,
  onSelect,
}: {
  selected: Politician | null;
  onSelect: (person: Politician) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [rol, setRol] = useState<(typeof FILTERS)[number]['id']>('todos');
  const [party, setParty] = useState('todos');
  const [people, setPeople] = useState<Politician[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    loadRoster()
      .then((roster) => {
        if (cancelled) return;
        const all = [
          ...(roster.president ? [roster.president] : []),
          ...roster.ministers,
          ...roster.deputies,
          ...roster.senators,
        ];
        all.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
        setPeople(all);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const parties = useMemo(() => {
    const byCode = new Map<string, string>();
    for (const person of people) byCode.set(person.partyCode, person.partyName);
    return [...byCode.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [people]);

  const visible = useMemo(() => {
    const needle = fold(query.trim());
    return people.filter((person) => {
      if (rol !== 'todos' && person.rol !== rol) return false;
      if (party !== 'todos' && person.partyCode !== party) return false;
      if (!needle) return true;
      return fold(`${person.nombre} ${person.cargo} ${person.partyName}`).includes(needle);
    });
  }, [people, query, rol, party]);

  const filtersOn = rol !== 'todos' || party !== 'todos';

  return (
    <div className="fc-person-wrap" ref={rootRef}>
      <button
        type="button"
        className={selected ? 'fc-person' : 'fc-person is-empty'}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((current) => !current)}
      >
        {selected ? <PersonFace person={selected} /> : null}
        <span className="fc-person-text">
          {selected ? (
            <>
              <strong>{selected.nombre}</strong>
              <small>{selected.cargo}</small>
            </>
          ) : (
            'Elegir político'
          )}
        </span>
        <span className="fc-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open ? (
        <div className="fc-menu">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por nombre"
            aria-label="Buscar político"
            autoFocus
          />
          <div className="fc-menu-filters">
            <select
              value={rol}
              aria-label="Filtrar por cargo"
              onChange={(event) => setRol(event.target.value as (typeof FILTERS)[number]['id'])}
            >
              {FILTERS.map((filter) => (
                <option key={filter.id} value={filter.id}>
                  {filter.label}
                </option>
              ))}
            </select>
            <select value={party} aria-label="Filtrar por partido" onChange={(event) => setParty(event.target.value)}>
              <option value="todos">Todos los partidos</option>
              {parties.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          {filtersOn ? (
            <button
              type="button"
              className="fc-quiet"
              onClick={() => {
                setRol('todos');
                setParty('todos');
              }}
            >
              Limpiar filtros
            </button>
          ) : null}
          {error ? <p className="fc-empty">{error}</p> : null}
          <ul>
            {visible.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  aria-pressed={selected?.id === person.id}
                  onClick={() => {
                    onSelect(person);
                    setOpen(false);
                  }}
                >
                  <PersonFace person={person} />
                  <span>
                    <strong>{person.nombre}</strong>
                    <small>
                      {person.cargo} · {person.partyName}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!error && visible.length === 0 ? <p className="fc-empty">Nadie coincide.</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function PersonFace({ person }: { person: Politician }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="fc-face" style={{ borderColor: person.color }}>
      {person.foto && !broken ? (
        <img src={person.foto} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : (
        person.label.slice(0, 1)
      )}
    </span>
  );
}
