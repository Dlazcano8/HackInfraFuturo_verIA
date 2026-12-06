import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ProfileVotes } from '../components/LegislativeVotes';
import { usePoliticosMode } from '../politicos/Diagram';
import { emphasisOf, loadRoster, type Politician, type PoliticianRol } from '../politicos/model';
import '../politicos.css';

const GROUPS: { rol: PoliticianRol; title: string }[] = [
  { rol: 'presidente', title: 'Presidencia' },
  { rol: 'ministro', title: 'Presidencia' },
  { rol: 'diputado', title: 'Diputados' },
  { rol: 'senador', title: 'Senadores' },
];

export function PartidoPage() {
  usePoliticosMode(true);
  const { code = '' } = useParams();
  const [people, setPeople] = useState<Politician[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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
        setPeople(all.filter((person) => person.partyCode === code));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  const sample = people?.[0];
  const emphasis = emphasisOf(sample?.emphasis ?? null);

  return (
    <section className="politicos-page profile-page">
      <Link className="profile-back" to="/politicos">
        ← Políticos
      </Link>
      {error ? <p className="politicos-status">{error}</p> : null}
      {people === null && !error ? <p className="politicos-status">Cargando…</p> : null}
      {people && people.length === 0 ? (
        <p className="politicos-status">Ese partido no está en la nómina del 5 de diciembre de 2026.</p>
      ) : null}
      {sample && people ? (
        <>
          <header className="party-hero">
            <span className="party-logo party-logo-lg" style={{ borderColor: sample.color }}>
              {sample.partyLogo ? (
                <img src={sample.partyLogo} alt="" referrerPolicy="no-referrer" />
              ) : (
                <span>{sample.partyCode}</span>
              )}
            </span>
            <div>
              <p className="politicos-kicker">{sample.partyCode}</p>
              <h1>{sample.partyName}</h1>
              <p className="bloc-meta">
                {people.length} {people.length === 1 ? 'persona' : 'personas'} en la nómina
              </p>
              {emphasis ? (
                <p className="bloc-meta">
                  Percepción: {emphasis.label}
                </p>
              ) : null}
            </div>
          </header>
          {GROUPS.filter((group, index, all) => all.findIndex((item) => item.title === group.title) === index).map(
            (group) => {
              const members = people.filter((person) =>
                group.title === 'Presidencia'
                  ? person.rol === 'presidente' || person.rol === 'ministro'
                  : person.rol === group.rol,
              );
              if (members.length === 0) return null;
              return (
                <section key={group.title} className="bloc">
                  <h2>{group.title}</h2>
                  <p className="bloc-meta">{members.length}</p>
                  <div className="party-people">
                    {members.map((person) => (
                      <Link key={person.id} to={`/politicos/${person.id}`} className="party-person">
                        <PersonPhoto person={person} />
                        <span className="seat-name">{person.label}</span>
                        <span className="seat-role">{person.cargoShort}</span>
                      </Link>
                    ))}
                  </div>
                </section>
              );
            },
          )}
          <ProfileVotes subject="partidos" id={code} />
        </>
      ) : null}
    </section>
  );
}

function PersonPhoto({ person }: { person: Politician }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="bubble" style={{ width: 76, height: 76, borderColor: person.color }}>
      {person.foto && !broken ? (
        <img src={person.foto} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : (
        <span className="bubble-fallback">{person.label.slice(0, 1)}</span>
      )}
    </span>
  );
}
