import { useEffect, useMemo, useRef, useState } from 'react';
import { displaceMapDots, type MapDot } from '../politicos/mapDots';
import { loadChileDots } from './SlideChileMap';
import { DOT_R, HOVER_PHOTO, HOVER_REACH, HOVER_SCALE } from './SlideDotCanvas';
import { ELEPHANT_DOT_SCALE, loadElephantDots } from './SlideElephant';

type Pt = { x: number; y: number };

type Ghost = {
  id: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  extra: boolean;
};

type Fit = { scale: number; ox: number; oy: number };

type Box = { x: number; y: number; w: number; h: number };

const MORPH_MS = 1000;
const ZOOM_IN = 1.42;
const ZOOM_IN_MS = Math.round((14000 / 3) * 2);

export function SlideMorph({ index, instant = false }: { index: number; instant?: boolean }) {
  const [elephant, setElephant] = useState<Pt[] | null>(null);
  const [chile, setChile] = useState<Pt[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [pose, setPose] = useState<'elephant' | 'map' | 'title'>(index >= 3 ? 'title' : index >= 2 ? 'map' : 'elephant');
  const [settled, setSettled] = useState(true);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [zoomMs, setZoomMs] = useState(0);
  const [fontsReady, setFontsReady] = useState(false);
  const poseRef = useRef(pose);
  const hoverIdRef = useRef<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const targetPose = index >= 3 ? 'title' : index >= 2 ? 'map' : 'elephant';
  if (instant && (pose !== targetPose || zoomMs !== 0 || !settled || zoom !== (index < 2 ? ZOOM_IN : 1))) {
    poseRef.current = targetPose;
    setPose(targetPose);
    setSettled(true);
    setZoomMs(0);
    setZoom(index < 2 ? ZOOM_IN : 1);
  }
  poseRef.current = pose;
  hoverIdRef.current = hoverId;

  useEffect(() => {
    let cancelled = false;
    loadElephantDots()
      .then((points) => {
        if (!cancelled) setElephant(points);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    loadChileDots()
      .then((dots) => {
        if (!cancelled) setChile(dots.map((dot) => ({ x: dot.x, y: dot.y })));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    document.fonts
      .load(`400 ${titleFontSize(window.innerWidth)}px Anton`)
      .then(() => {
        if (!cancelled) setFontsReady(true);
      })
      .catch(() => {
        if (!cancelled) setFontsReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const elephantReady = elephant !== null && chile !== null && index < 2;

  useEffect(() => {
    if (instant || !elephantReady || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setZoom(1);
    setZoomMs(0);
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        if (!svgRef.current) return;
        setZoomMs(ZOOM_IN_MS);
        setZoom(ZOOM_IN);
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [elephantReady, instant]);

  useEffect(() => {
    if (instant || index !== 2 || poseRef.current !== 'elephant') return;
    setHoverId(null);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setSettled(false);
    setZoomMs(reduce ? 0 : MORPH_MS);
    setZoom(1);
    let frame = 0;
    const first = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        poseRef.current = 'map';
        setPose('map');
      });
    });
    const timer = window.setTimeout(() => setSettled(true), MORPH_MS + 40);
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [index, instant]);

  useEffect(() => {
    if (instant || index < 3 || poseRef.current === 'title') return;
    setHoverId(null);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setSettled(false);
    let frame = 0;
    const first = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        poseRef.current = 'title';
        setPose('title');
      });
    });
    const timer = window.setTimeout(() => setSettled(true), (reduce ? 0 : MORPH_MS) + 40);
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [index, instant]);

  const layout = useMemo(() => {
    if (!elephant || !chile || size.w < 2 || size.h < 2) return null;
    const side = 0.5 * Math.min(size.w, size.h);
    const elephantBox: Box = {
      x: (size.w - side) / 2,
      y: (size.h - side) / 2,
      w: side,
      h: side,
    };
    const pad = 28;
    const chileBox: Box = { x: pad, y: pad, w: size.w - pad * 2, h: size.h - pad * 2 };
    const from = fitBox(elephant, elephantBox);
    const to = fitBox(chile, chileBox);
    const under = underlineFit(size.w, size.h, chile);
    return {
      ghosts: pairDots(from.pts, to.pts).map((ghost) => {
        const spot = rescale(ghost.x1, ghost.y1, to, under);
        const turned = turnRight(spot, under.cx, under.cy);
        return { ...ghost, x2: turned.x, y2: turned.y };
      }),
      elephantRadius: DOT_R * ELEPHANT_DOT_SCALE * from.scale,
      chileRadius: DOT_R * to.scale,
      underlineRadius: DOT_R * under.scale,
      elephantScale: from.scale,
      chileScale: to.scale,
      underlineScale: under.scale,
    };
  }, [chile, elephant, fontsReady, size.h, size.w]);

  const onMap = pose === 'map';
  const onTitle = pose === 'title';
  const radius = onTitle ? (layout?.underlineRadius ?? DOT_R) : onMap ? (layout?.chileRadius ?? DOT_R) : (layout?.elephantRadius ?? DOT_R);
  const scale = onTitle ? (layout?.underlineScale ?? 1) : onMap ? (layout?.chileScale ?? 1) : (layout?.elephantScale ?? 1);
  const grow = radius / Math.max(DOT_R * scale, 0.001);

  const hoverDots = useMemo<MapDot[]>(() => {
    if (!layout || !settled) return [];
    return layout.ghosts
      .filter((ghost) => onTitle || onMap || !ghost.extra)
      .map((ghost) => ({
        id: ghost.id,
        regionKey: 'morph',
        x: onTitle ? ghost.x2 : onMap ? ghost.x1 : ghost.x0,
        y: onTitle ? ghost.y2 : onMap ? ghost.y1 : ghost.y0,
        photo: HOVER_PHOTO * grow * scale,
      }));
  }, [grow, layout, onMap, onTitle, scale, settled]);

  const placed = useMemo(() => {
    if (!hoverId) return null;
    return new Map(displaceMapDots(hoverDots, hoverId, HOVER_SCALE).map((seat) => [seat.id, seat]));
  }, [hoverDots, hoverId]);

  const updateNearestHover = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || !settled || hoverDots.length === 0) return;
    const point = clientToSvgPoint(svg, clientX, clientY);
    if (!point) return;
    let bestId: string | null = null;
    let bestDist = HOVER_REACH * grow * scale;
    for (const dot of hoverDots) {
      const dist = Math.hypot(dot.x - point.x, dot.y - point.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = dot.id;
      }
    }
    if (bestId !== hoverIdRef.current) setHoverId(bestId);
  };

  if (error) {
    return (
      <div className="slide-map-sheet is-still">
        <p className="slide-map-status">{error}</p>
      </div>
    );
  }

  if (!layout) return null;

  const ready = index >= 2 ? chile : elephant;
  if (!ready) return null;

  return (
    <div
      className={[
        'slide-map-sheet is-still slide-morph',
        settled ? 'is-settled' : '',
        index >= 4 ? 'is-falling' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onPointerMove={(event) => updateNearestHover(event.clientX, event.clientY)}
      onPointerLeave={() => {
        if (hoverIdRef.current !== null) setHoverId(null);
      }}
    >
      <svg
        ref={svgRef}
        className="slide-map-svg"
        viewBox={`0 0 ${size.w} ${size.h}`}
        preserveAspectRatio="none"
        style={
          index >= 2 && pose === 'map' && settled
            ? undefined
            : {
                transform: `scale(${zoom})`,
                transformOrigin: 'center center',
                transition:
                  zoomMs === ZOOM_IN_MS
                    ? `transform ${ZOOM_IN_MS}ms linear`
                    : zoomMs > 0
                      ? `transform ${zoomMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
                      : 'none',
              }
        }
        role="img"
        aria-label={onTitle ? 'Política' : onMap ? 'Mapa de Chile en puntos' : 'Elefante en puntos'}
      >
        <g className="chile-map-dots">
          {[...layout.ghosts.filter((ghost) => ghost.extra), ...layout.ghosts.filter((ghost) => !ghost.extra)].map((ghost) => {
            const seat = placed?.get(ghost.id);
            const spot = onTitle ? { x: ghost.x2, y: ghost.y2 } : onMap ? { x: ghost.x1, y: ghost.y1 } : { x: ghost.x0, y: ghost.y0 };
            const shown = onTitle || onMap || !ghost.extra;
            const dotRadius = onTitle ? layout.underlineRadius : onMap ? layout.chileRadius : layout.elephantRadius;
            return (
              <circle
                key={ghost.id}
                className={hoverId === ghost.id ? 'chile-dot is-hot' : 'chile-dot'}
                cx={seat?.x ?? spot.x}
                cy={seat?.y ?? spot.y}
                r={(seat?.scale ?? 1) * dotRadius}
                style={{ opacity: shown ? 1 : 0 }}
              />
            );
          })}
        </g>
      </svg>
      <p className={onTitle ? 'slide-title is-in' : 'slide-title'}>POLÍTICA</p>
    </div>
  );
}

const TITLE = 'POLÍTICA';
const TITLE_TRACKING = 0.04;

function titleFontSize(width: number) {
  return Math.min(Math.max(width * 0.13, 72), 168);
}

function titleWidth(fontSize: number) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return fontSize * 6.2;
  ctx.font = `400 ${fontSize}px Anton, Impact, "Arial Black", sans-serif`;
  return ctx.measureText(TITLE).width + fontSize * TITLE_TRACKING * (TITLE.length - 1);
}

function underlineFit(width: number, height: number, chile: Pt[]): Fit & { cx: number; cy: number } {
  const fontSize = titleFontSize(width);
  const longSide = titleWidth(fontSize);
  const textBottom = height / 2 + fontSize * 0.4;
  const gap = Math.max(10, fontSize * 0.06);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of chile) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const rawW = Math.max(1, maxX - minX);
  const rawH = Math.max(1, maxY - minY);
  const scale = longSide / rawH;
  const drawnW = rawW * scale;
  const drawnH = rawH * scale;
  const cx = width / 2;
  const cy = textBottom + gap + drawnW / 2;
  return { scale, ox: cx - drawnW / 2, oy: cy - drawnH / 2, cx, cy };
}

function turnRight(spot: Pt, cx: number, cy: number): Pt {
  return { x: cx - (spot.y - cy), y: cy + (spot.x - cx) };
}

function rescale(x: number, y: number, from: Fit, to: Fit): Pt {
  const k = to.scale / Math.max(from.scale, 0.0001);
  return { x: to.ox + (x - from.ox) * k, y: to.oy + (y - from.oy) * k };
}

function fitBox(points: Pt[], box: Box): Fit & { pts: Pt[] } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const scale = Math.min(box.w / width, box.h / height);
  const drawnW = width * scale;
  const drawnH = height * scale;
  const ox = box.x + (box.w - drawnW) / 2;
  const oy = box.y + (box.h - drawnH) / 2;
  return {
    scale,
    ox,
    oy,
    pts: points.map((point) => ({
      x: ox + (point.x - minX) * scale,
      y: oy + (point.y - minY) * scale,
    })),
  };
}

function pairDots(from: Pt[], to: Pt[]): Ghost[] {
  const used = new Uint8Array(to.length);
  const ghosts: Ghost[] = [];
  for (let source = 0; source < from.length; source += 1) {
    const start = from[source];
    if (!start || to.length === 0) continue;
    let best = 0;
    let bestDist = Infinity;
    for (let index = 0; index < to.length; index += 1) {
      if (used[index]) continue;
      const end = to[index];
      if (!end) continue;
      const dist = (start.x - end.x) ** 2 + (start.y - end.y) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        best = index;
      }
    }
    const end = to[best];
    if (!end) continue;
    used[best] = 1;
    ghosts.push({ id: `m-${source}`, x0: start.x, y0: start.y, x1: end.x, y1: end.y, x2: end.x, y2: end.y, extra: false });
  }
  let originX = 0;
  let originY = 0;
  for (const point of from) {
    originX += point.x;
    originY += point.y;
  }
  originX /= Math.max(from.length, 1);
  originY /= Math.max(from.length, 1);
  let extra = 0;
  for (let index = 0; index < to.length; index += 1) {
    if (used[index]) continue;
    const end = to[index];
    if (!end) continue;
    ghosts.push({
      id: `e-${extra}`,
      x0: originX,
      y0: originY,
      x1: end.x,
      y1: end.y,
      x2: end.x,
      y2: end.y,
      extra: true,
    });
    extra += 1;
  }
  return ghosts;
}

function clientToSvgPoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const ctm = svg.getScreenCTM();
  if (!ctm) return null;
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  return point.matrixTransform(ctm.inverse());
}
