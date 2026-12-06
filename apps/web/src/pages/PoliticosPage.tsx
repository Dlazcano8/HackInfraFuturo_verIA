import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Diagram, usePoliticosMode } from '../politicos/Diagram';
import { cabinetCanvas, hemicycleCanvas } from '../politicos/layout';
import { VistaSwitch, type Vista } from '../politicos/VistaSwitch';
import {
  emphasisShare,
  loadRoster,
  partyChips,
  type EmphasisShare,
  type PartyChip,
  type Politician,
  type Roster,
} from '../politicos/model';
import '../politicos.css';

export function PoliticosPage() {
  usePoliticosMode(false);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>('clasica');

  useEffect(() => {
    let cancelled = false;
    loadRoster()
      .then((next) => {
        if (!cancelled) setRoster(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="politicos-page">
      <div className="vista-fab-anchor">
        <VistaSwitch value={vista} onChange={setVista} />
      </div>
      {error ? <p className="politicos-status">{error}</p> : null}
      {!roster && !error ? <p className="politicos-status">Cargando nómina…</p> : null}
      {roster ? (vista === 'clasica' ? <VistaClasica roster={roster} /> : <VistaTerritorial roster={roster} />) : null}
    </section>
  );
}

function VistaClasica({ roster }: { roster: Roster }) {
  return (
    <>
      <Block
        title="Poder Ejecutivo"
        meta="Presidente de la República y cartera de Ministros"
      >
        {roster.president ? (
          <Diagram
            canvas={cabinetCanvas(
              roster.president.id,
              roster.ministers.map((person) => person.id),
              { presidentPhoto: 118, photo: 84, label: 52 },
            )}
            people={indexPeople([roster.president, ...roster.ministers])}
            hoverScale={1.22}
          />
        ) : null}
        <PartyRow people={roster.president ? [roster.president, ...roster.ministers] : roster.ministers} />
      </Block>
      <Block title="Poder Legislativo" meta="155 integrantes de la Cámara de Diputados">
        <Diagram
          canvas={hemicycleCanvas(
            roster.deputies.map((person) => person.id),
            { rows: 8, sweepDeg: 180, photo: 42, gap: 54, label: 46, mesa: 'Mesa' },
          )}
          people={indexPeople(roster.deputies)}
          hoverScale={1.28}
        />
        <PartyRow people={roster.deputies} />
      </Block>
      <Block title="Poder Legislativo" meta="50 integrantes del Senado">
        <Diagram
          canvas={hemicycleCanvas(
            roster.senators.map((person) => person.id),
            { rows: 4, sweepDeg: 210, photo: 64, gap: 48, label: 48, mesa: 'Mesa' },
          )}
          people={indexPeople(roster.senators)}
          hoverScale={1.26}
        />
        <PartyRow people={roster.senators} />
      </Block>
    </>
  );
}

function VistaTerritorial({ roster }: { roster: Roster }) {
  return (
    <>
      <Block
        title="Poder Ejecutivo"
        meta="Presidente de la República y cartera de Ministros"
      >
        {roster.president ? (
          <Diagram
            canvas={cabinetCanvas(
              roster.president.id,
              roster.ministers.map((person) => person.id),
              { presidentPhoto: 118, photo: 84, label: 52 },
            )}
            people={indexPeople([roster.president, ...roster.ministers])}
            hoverScale={1.22}
          />
        ) : null}
        <PartyRow people={roster.president ? [roster.president, ...roster.ministers] : roster.ministers} />
      </Block>
      <Block title="Poder Legislativo" meta="155 integrantes de la Cámara de Diputados">
        <Diagram
          canvas={hemicycleCanvas(
            roster.deputies.map((person) => person.id),
            { rows: 8, sweepDeg: 180, photo: 42, gap: 54, label: 46, mesa: 'Mesa' },
          )}
          people={indexPeople(roster.deputies)}
          hoverScale={1.28}
        />
        <PartyRow people={roster.deputies} />
      </Block>
      <Block title="Poder Legislativo" meta="50 integrantes del Senado">
        <Diagram
          canvas={hemicycleCanvas(
            roster.senators.map((person) => person.id),
            { rows: 4, sweepDeg: 210, photo: 64, gap: 48, label: 48, mesa: 'Mesa' },
          )}
          people={indexPeople(roster.senators)}
          hoverScale={1.26}
        />
        <PartyRow people={roster.senators} />
      </Block>
    </>
  );
}

function Block({ title, meta, children }: { title: string; meta: string; children: ReactNode }) {
  return (
    <section className="bloc">
      <header className="bloc-heading">
        <h1>{title}</h1>
        <h2>{meta}</h2>
      </header>
      {children}
    </section>
  );
}

type PartyTip = {
  label: string;
  color: string;
  left: number;
  top: number;
  place: 'above' | 'below';
};

function PartyRow({ people }: { people: Politician[] }) {
  const chips = partyChips(people);
  const shares = emphasisShare(people);
  const [tip, setTip] = useState<PartyTip | null>(null);
  useEffect(() => {
    if (!tip) return;
    const clear = () => setTip(null);
    window.addEventListener('scroll', clear, true);
    return () => window.removeEventListener('scroll', clear, true);
  }, [tip]);
  if (chips.length === 0) return null;
  const byTendency = new Map<string, PartyChip[]>();
  for (const chip of chips) {
    const key = chip.emphasis ?? 'independiente';
    const list = byTendency.get(key) ?? [];
    list.push(chip);
    byTendency.set(key, list);
  }
  return (
    <div className="party-row">
      <div className="party-head">
        <p className="party-row-label">Partidos</p>
        <Spectrum shares={shares} />
      </div>
      <div className="party-groups">
        {shares.map((share) => (
          <section
            key={share.key}
            className="party-group"
            style={{ ['--band' as string]: share.color }}
          >
            <h3 className="party-group-label">
              <i />
              <span>{share.label}</span>
              <strong>{share.pct}%</strong>
            </h3>
            <div className="party-bubbles">
              {(byTendency.get(share.key) ?? []).map((chip) => (
                <Link
                  key={chip.code}
                  to={`/partidos/${chip.code}`}
                  className="party-pill"
                  onMouseEnter={(event) => setTip(partyTipAt(event.currentTarget, share))}
                  onFocus={(event) => setTip(partyTipAt(event.currentTarget, share))}
                  onMouseLeave={() => setTip(null)}
                  onBlur={() => setTip(null)}
                >
                  <span className="party-logo" style={{ borderColor: chip.color }}>
                    {chip.logo ? (
                      <img src={chip.logo} alt="" referrerPolicy="no-referrer" />
                    ) : (
                      <span>{chip.code}</span>
                    )}
                  </span>
                  <span className="party-name">{chip.name}</span>
                  <span className="party-count">{chip.count}</span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
      {tip ? <PartyTipCard tip={tip} /> : null}
    </div>
  );
}

function partyTipAt(node: HTMLElement, share: EmphasisShare): PartyTip {
  const bubble = node.querySelector('.party-logo') ?? node;
  const rect = bubble.getBoundingClientRect();
  const place = rect.top > 110 ? 'above' : 'below';
  return {
    label: share.label,
    color: share.color,
    left: rect.left + rect.width / 2,
    top: place === 'above' ? rect.top - 10 : rect.bottom + 10,
    place,
  };
}

function PartyTipCard({ tip }: { tip: PartyTip }) {
  return createPortal(
    <div className={`politico-tip party-tip ${tip.place}`} style={{ left: tip.left, top: tip.top }} role="tooltip">
      <span>Tendencia percibida</span>
      <strong style={{ color: tip.color }}>{tip.label}</strong>
    </div>,
    document.body,
  );
}

function Spectrum({ shares }: { shares: EmphasisShare[] }) {
  if (shares.length === 0) return null;
  const summary = shares.map((share) => `${share.label} ${share.pct}%`).join(', ');
  return (
    <div className="spectrum-wrap">
      <div className="spectrum" role="img" aria-label={summary}>
        {shares.map((share) => (
          <div
            key={share.key}
            className="spectrum-seg"
            style={{ flexGrow: share.count, background: share.color }}
            title={`${share.label} ${share.pct}%`}
          >
            {share.pct >= 9 ? <span>{share.pct}%</span> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function indexPeople(people: Politician[]): Map<string, Politician> {
  return new Map(people.map((person) => [person.id, person]));
}
