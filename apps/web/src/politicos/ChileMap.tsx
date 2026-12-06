import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  displaceMapDots,
  fillDotsInPath,
  pickSpacedPositions,
  placeBlackDots,
  placePeopleDots,
  regionGuideFromBox,
  type MapDot,
  type RegionGuide,
} from './mapDots';
import type { Politician } from './model';
import { REGIONS, regionKeyFromLabel, type RegionKey } from './regions';

const DOT_R = 6.2 / 3;
// Map is 2× wide; keep politician bubbles the same on-screen size.
const PHOTO_R = ((11.2 / 3) * 5) / 2;
const HOVER_SCALE = 1.55;
const HOVER_REACH = PHOTO_R * 4.5;

type RegionPath = {
  key: RegionKey;
  d: string;
  label: string;
};

type ViewBox = {
  x: number;
  y: number;
  w: number;
  h: number;
};

type Tip = {
  person: Politician;
  left: number;
  top: number;
  place: 'above' | 'below';
};

export function ChileMap({ people }: { people: Politician[] }) {
  const [paths, setPaths] = useState<RegionPath[]>([]);
  const [dots, setDots] = useState<MapDot[]>([]);
  const [guides, setGuides] = useState<RegionGuide[]>([]);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const hoverIdRef = useRef<string | null>(null);
  hoverIdRef.current = hoverId;

  const byId = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);
  const byRegion = useMemo(() => {
    const groups = new Map<RegionKey, string[]>();
    for (const person of people) {
      const key = regionKeyFromLabel(person.region);
      if (!key) continue;
      const list = groups.get(key) ?? [];
      list.push(person.id);
      groups.set(key, list);
    }
    return groups;
  }, [people]);

  useEffect(() => {
    let cancelled = false;
    fetch('/map-chile-regions.svg')
      .then((response) => {
        if (!response.ok) throw new Error('No se pudo cargar el mapa de Chile.');
        return response.text();
      })
      .then((text) => {
        if (cancelled) return;
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
        const next = REGIONS.flatMap((region) => {
          const node = doc.querySelector(`#${region.pathId}`);
          const d = node?.getAttribute('d');
          return d ? [{ key: region.key, d, label: region.label }] : [];
        });
        if (next.length === 0) throw new Error('El SVG no trae regiones reconocibles.');
        setPaths(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (paths.length === 0) return;
    const svgNS = 'http://www.w3.org/2000/svg';
    const probe = document.createElementNS(svgNS, 'svg');
    probe.setAttribute('viewBox', '0 0 1640 280');
    probe.setAttribute('width', '1640');
    probe.setAttribute('height', '280');
    probe.style.cssText = 'position:absolute;left:-10000px;top:0;width:1640px;height:280px;opacity:0;pointer-events:none';
    document.body.appendChild(probe);

    const nextDots: MapDot[] = [];
    const boxes: { key: RegionKey; label: string; box: DOMRect }[] = [];

    for (const region of paths) {
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', region.d);
      probe.appendChild(path);
      const box = path.getBBox();
      boxes.push({ key: region.key, label: region.label, box });

      const blackPositions = fillDotsInPath(path, DOT_R);
      nextDots.push(...placeBlackDots(region.key, blackPositions, DOT_R));

      const personIds = byRegion.get(region.key) ?? [];
      if (personIds.length > 0) {
        const peoplePool = fillDotsInPath(path, PHOTO_R * 0.55);
        const spaced = pickSpacedPositions(peoplePool, personIds.length, PHOTO_R * 2.6);
        nextDots.push(...placePeopleDots(region.key, spaced, personIds, PHOTO_R));
      }
      path.remove();
    }

    const midXs = boxes.map((entry) => regionGuideFromBox(entry.key, entry.label, entry.box, 140).midX);
    const mapMidX =
      midXs.length > 0 ? midXs.reduce((sum, value) => sum + value, 0) / midXs.length : 140;
    const nextGuides = boxes.map((entry) =>
      regionGuideFromBox(entry.key, entry.label, entry.box, mapMidX),
    );

    probe.remove();
    setDots(nextDots);
    setGuides(nextGuides);
  }, [paths, byRegion]);

  const placed = useMemo(() => displaceMapDots(dots, hoverId, HOVER_SCALE), [dots, hoverId]);
  const placedById = useMemo(() => new Map(placed.map((seat) => [seat.id, seat])), [placed]);
  const viewBox = useMemo<ViewBox>(() => {
    if (dots.length === 0) return { x: 0, y: 0, w: 280, h: 1640 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const dot of dots) {
      const pad = dot.photo / 2 + 8;
      minX = Math.min(minX, dot.x - pad);
      minY = Math.min(minY, dot.y - pad);
      maxX = Math.max(maxX, dot.x + pad);
      maxY = Math.max(maxY, dot.y + pad);
    }
    // Room for region labels on both sides.
    const labelPad = Math.max(28, (maxX - minX) * 0.55);
    return {
      x: minX - labelPad,
      y: minY,
      w: Math.max(1, maxX - minX + labelPad * 2),
      h: Math.max(1, maxY - minY),
    };
  }, [dots]);

  const blackDots = dots.filter((dot) => !dot.personId);
  const peopleDots = dots.filter((dot) => dot.personId);
  const dotsById = useMemo(() => new Map(dots.map((dot) => [dot.id, dot])), [dots]);

  useEffect(() => {
    const hide = () => {
      setHoverId(null);
      setTip(null);
    };
    window.addEventListener('scroll', hide, true);
    return () => window.removeEventListener('scroll', hide, true);
  }, []);

  useEffect(() => {
    if (!hoverId) {
      setTip(null);
      return;
    }
    const svg = svgRef.current;
    const dot = dotsById.get(hoverId);
    const person = dot?.personId ? byId.get(dot.personId) : undefined;
    const seat = placedById.get(hoverId);
    if (!svg || !person || !seat) {
      setTip(null);
      return;
    }
    setTip(tipFromSeat(svg, seat, person));
  }, [hoverId, placedById, dotsById, byId]);

  const updateNearestHover = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || dots.length === 0) return;
    const point = clientToSvgPoint(svg, clientX, clientY);
    if (!point) return;
    let bestId: string | null = null;
    let bestDist = HOVER_REACH;
    for (const dot of dots) {
      const dist = Math.hypot(dot.x - point.x, dot.y - point.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = dot.id;
      }
    }
    if (bestId !== hoverIdRef.current) setHoverId(bestId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    updateNearestHover(event.clientX, event.clientY);
  };

  const onPointerLeave = () => {
    if (hoverIdRef.current !== null) setHoverId(null);
    setTip(null);
  };

  return (
    <div className="chile-map-shell">
      {error ? <p className="politicos-status">{error}</p> : null}
      {paths.length === 0 && !error ? <p className="politicos-status">Cargando mapa…</p> : null}
      {paths.length > 0 ? (
        <div
          className="chile-map-frame"
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
        >
          <svg
            ref={svgRef}
            className="chile-map"
            viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
            role="img"
            aria-label="Mapa de Chile por región"
          >
            <rect
              className="chile-map-hit"
              x={viewBox.x}
              y={viewBox.y}
              width={viewBox.w}
              height={viewBox.h}
              fill="transparent"
            />
            <g className="chile-region-guides">
              {guides.map((guide) => {
                const labelX = guide.side === 'left' ? viewBox.x + 4 : viewBox.x + viewBox.w - 4;
                const anchor = guide.side === 'left' ? 'start' : 'end';
                return (
                  <g key={guide.key} className="chile-region-guide">
                    <line
                      className="chile-region-line"
                      x1={viewBox.x}
                      x2={viewBox.x + viewBox.w}
                      y1={guide.y}
                      y2={guide.y}
                    />
                    <text
                      className="chile-region-label"
                      x={labelX}
                      y={guide.y - 2.2}
                      textAnchor={anchor}
                    >
                      {truncateLabel(guide.label)}
                    </text>
                  </g>
                );
              })}
            </g>
            <g className="chile-map-dots">
              {blackDots.map((dot) => {
                const seat = placedById.get(dot.id);
                if (!seat) return null;
                const hot = hoverId === dot.id;
                return (
                  <circle
                    key={dot.id}
                    className={hot ? 'chile-dot is-hot' : 'chile-dot'}
                    cx={seat.x}
                    cy={seat.y}
                    r={DOT_R * seat.scale}
                  />
                );
              })}
            </g>
          </svg>
          <div className="chile-map-overlays">
            {peopleDots.map((dot) => {
              const seat = placedById.get(dot.id);
              const person = dot.personId ? byId.get(dot.personId) : undefined;
              if (!seat || !person) return null;
              const hot = hoverId === dot.id;
              const radius = (seat.photo / 2) * seat.scale;
              const size = (radius * 2) / viewBox.w;
              const left = (seat.x - viewBox.x - radius) / viewBox.w;
              const top = (seat.y - viewBox.y - radius) / viewBox.h;
              return (
                <Link
                  key={dot.id}
                  to={`/politicos/${person.id}`}
                  className={hot ? 'chile-seat-html is-hot' : 'chile-seat-html'}
                  style={{
                    left: `${left * 100}%`,
                    top: `${top * 100}%`,
                    width: `${size * 100}%`,
                    aspectRatio: '1',
                    borderColor: person.color,
                    zIndex: hot ? 6 : 2,
                  }}
                  onFocus={() => setHoverId(dot.id)}
                  onBlur={() => {
                    setHoverId(null);
                    setTip(null);
                  }}
                >
                  {person.foto ? (
                    <img src={person.foto} alt="" referrerPolicy="no-referrer" />
                  ) : (
                    <span>{person.label.slice(0, 1)}</span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      ) : null}
      {tip ? <TipCard tip={tip} /> : null}
    </div>
  );
}

function tipFromSeat(
  svg: SVGSVGElement,
  seat: { x: number; y: number; photo: number; scale: number },
  person: Politician,
): Tip | null {
  const ctm = svg.getScreenCTM();
  if (!ctm) return null;
  const radius = (seat.photo / 2) * seat.scale;
  const topPoint = svg.createSVGPoint();
  topPoint.x = seat.x;
  topPoint.y = seat.y - radius;
  const bottomPoint = svg.createSVGPoint();
  bottomPoint.x = seat.x;
  bottomPoint.y = seat.y + radius;
  const screenTop = topPoint.matrixTransform(ctm);
  const screenBottom = bottomPoint.matrixTransform(ctm);
  const place = screenTop.y > 120 ? 'above' : 'below';
  return {
    person,
    left: screenTop.x,
    top: place === 'above' ? screenTop.y - 10 : screenBottom.y + 10,
    place,
  };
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

function clientToSvgPoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const ctm = svg.getScreenCTM();
  if (!ctm) return null;
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  return point.matrixTransform(ctm.inverse());
}

function truncateLabel(label: string, max = 18): string {
  if (label.length <= max) return label;
  return `${label.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}
