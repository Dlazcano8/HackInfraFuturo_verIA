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

  return (
    <div className="voice-picker" ref={rootRef}>
      <div className="voice-picker-row">
        <div className="voice-picker-field">
          <span className="voice-picker-label">Político</span>
          <button
            type="button"
            className="voice-picker-toggle"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
          >
            {selected ? `${selected.nombre} · ${selected.cargo}` : 'Elegir político'}
          </button>
          {open ? (
            <div className="voice-picker-menu">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar"
                aria-label="Buscar político"
                autoFocus
              />
              {error ? <p className="muted">{error}</p> : null}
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
                      <strong>{person.nombre}</strong>
                      <span>
                        {person.cargo} · {person.partyName}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {!error && visible.length === 0 ? <p className="muted">Nadie coincide.</p> : null}
            </div>
          ) : null}
        </div>
        <label className="voice-picker-filter">
          Cargo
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
        </label>
        <label className="voice-picker-filter">
          Partido
          <select
            value={party}
            aria-label="Filtrar por partido"
            onChange={(event) => setParty(event.target.value)}
          >
            <option value="todos">Todos</option>
            {parties.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="voice-picker-clear"
          disabled={rol === 'todos' && party === 'todos'}
          onClick={() => {
            setRol('todos');
            setParty('todos');
          }}
        >
          Limpiar filtros
        </button>
      </div>
      {selected ? <SelectedBanner person={selected} /> : null}
    </div>
  );
}

function SelectedBanner({ person }: { person: Politician }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="voice-banner">
      <span className="voice-banner-photo" style={{ borderColor: person.color }}>
        {person.foto && !broken ? (
          <img src={person.foto} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        ) : (
          person.label.slice(0, 1)
        )}
      </span>
      <span className="voice-banner-text">
        {person.nombre} — {person.cargo}
      </span>
    </div>
  );
}
