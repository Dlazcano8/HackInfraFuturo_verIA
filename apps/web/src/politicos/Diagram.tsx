import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { arcPolyline, displace, fanPolygon, type ChamberCanvas } from './layout';
import type { Politician } from './model';

type Tip = {
  person: Politician;
  left: number;
  top: number;
  place: 'above' | 'below';
};

export function Diagram({
  canvas,
  people,
  hoverScale,
}: {
  canvas: ChamberCanvas;
  people: Map<string, Politician>;
  hoverScale: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const placed = useMemo(() => displace(canvas.seats, hoverId, hoverScale), [canvas.seats, hoverId, hoverScale]);

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const fit = () => setScale(Math.min(1, node.clientWidth / canvas.width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [canvas.width]);

  useEffect(() => {
    const hide = () => {
      setHoverId(null);
      setTip(null);
    };
    window.addEventListener('scroll', hide, true);
    return () => window.removeEventListener('scroll', hide, true);
  }, []);

  const clear = (target: EventTarget | null) => {
    if (target instanceof Element && target.closest('.seat')) return;
    setHoverId(null);
    setTip(null);
  };

  const show = (person: Politician, anchor: HTMLElement) => {
    const bubble = anchor.querySelector('.bubble');
    const rect = (bubble instanceof HTMLElement ? bubble : anchor).getBoundingClientRect();
    const place = rect.top > 120 ? 'above' : 'below';
    setHoverId(person.id);
    setTip({
      person,
      left: rect.left + rect.width / 2,
      top: place === 'above' ? rect.top - 10 : rect.bottom + 10,
      place,
    });
  };

  return (
    <div className="diagram-wrap" ref={wrapRef}>
      <div className="diagram-scale" style={{ width: canvas.width * scale, height: canvas.height * scale }}>
        <div
          className="diagram"
          style={{ width: canvas.width, height: canvas.height, transform: `scale(${scale})` }}
        >
          <svg className="diagram-room" viewBox={`0 0 ${canvas.width} ${canvas.height}`} aria-hidden="true">
            {canvas.wall ? (
              <polygon className="diagram-floor" points={fanPolygon(canvas.wall)} />
            ) : null}
            {canvas.rings.map((ring) => (
              <polyline key={`${ring.r}-${ring.a0}`} className="diagram-row" points={arcPolyline(ring)} />
            ))}
            {canvas.wall ? (
              <polyline className="diagram-wall" points={arcPolyline(canvas.wall)} />
            ) : null}
            {canvas.mesa ? (
              <text className="diagram-mesa" x={canvas.mesa.x} y={canvas.mesa.y} textAnchor="middle">
                {canvas.mesa.label}
              </text>
            ) : null}
          </svg>
          {placed.map((seat) => {
            const person = people.get(seat.id);
            if (!person) return null;
            const hot = hoverId === person.id;
            return (
              <Link
                key={person.id}
                to={`/politicos/${person.id}`}
                className={hot ? `seat is-hot${canvas.wall ? ' seat-chamber' : ''}` : `seat${canvas.wall ? ' seat-chamber' : ''}`}
                style={{
                  left: seat.x,
                  top: seat.y,
                  width: canvas.captionWidth,
                  transform: `translate(-50%, ${-seat.photo / 2}px) scale(${seat.scale})`,
                  transformOrigin: `center ${seat.photo / 2}px`,
                  zIndex: hot ? 5 : 1,
                }}
                onMouseEnter={(event) => show(person, event.currentTarget)}
                onMouseLeave={(event) => clear(event.relatedTarget)}
                onFocus={(event) => show(person, event.currentTarget)}
                onBlur={(event) => clear(event.relatedTarget)}
              >
                <Photo person={person} size={seat.photo} />
                <span className="seat-caption">
                  <span className="seat-name">{person.label}</span>
                  <span className="seat-role">{person.cargoShort}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </div>
      {tip ? <TipCard tip={tip} /> : null}
    </div>
  );
}

function Photo({ person, size }: { person: Politician; size: number }) {
  const [broken, setBroken] = useState(false);
  const initials = person.label
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase();
  return (
    <span className="bubble" style={{ width: size, height: size, borderColor: person.color }}>
      {person.foto && !broken ? (
        <img
          src={person.foto}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="bubble-fallback">{initials}</span>
      )}
    </span>
  );
}

function TipCard({ tip }: { tip: Tip }) {
  const { person } = tip;
  return createPortal(
    <div
      className={`politico-tip ${tip.place}`}
      style={{ left: tip.left, top: tip.top }}
      role="tooltip"
    >
      <strong>{person.nombre}</strong>
      <span>
        {person.cargo} · {person.partyName}
      </span>
    </div>,
    document.body,
  );
}

export function usePoliticosMode(profile = false) {
  useEffect(() => {
    document.body.classList.add('politicos-mode');
    if (profile) document.body.classList.add('politicos-profile');
    return () => {
      document.body.classList.remove('politicos-mode', 'politicos-profile');
    };
  }, [profile]);
}
