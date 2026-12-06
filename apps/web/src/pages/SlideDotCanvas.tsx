import { useMemo, useRef, useState } from 'react';
import { displaceMapDots, type MapDot } from '../politicos/mapDots';

export const DOT_R = 6.2 / 3;
export const HOVER_SCALE = 25;
export const HOVER_REACH = 91;
export const HOVER_PHOTO = 102;

type ViewBox = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export function SlideDotCanvas({
  dots,
  label,
  enter = false,
  radius = DOT_R,
  fit = 1,
}: {
  dots: MapDot[];
  label: string;
  enter?: boolean;
  /** Circle radius in map units. Chile keeps the default. */
  radius?: number;
  /** Fraction of the frame the shape fills. 0.5 draws it at half size, centered. */
  fit?: number;
}) {
  const [hoverId, setHoverId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const hoverIdRef = useRef<string | null>(null);
  hoverIdRef.current = hoverId;

  const grow = radius / DOT_R;
  const placed = useMemo(
    () =>
      displaceMapDots(
        dots.map((dot) => ({ ...dot, photo: HOVER_PHOTO * grow })),
        hoverId,
        HOVER_SCALE,
      ),
    [dots, grow, hoverId],
  );
  const placedById = useMemo(() => new Map(placed.map((seat) => [seat.id, seat])), [placed]);
  const viewBox = useMemo<ViewBox>(() => {
    if (dots.length === 0) return { x: 0, y: 0, w: 280, h: 1640 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const dot of dots) {
      minX = Math.min(minX, dot.x);
      minY = Math.min(minY, dot.y);
      maxX = Math.max(maxX, dot.x);
      maxY = Math.max(maxY, dot.y);
    }
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    const frame = 1 / fit;
    const pad = fit === 1 ? DOT_R * HOVER_SCALE : radius * 2;
    return {
      x: minX - ((frame - 1) * width) / 2 - pad,
      y: minY - ((frame - 1) * height) / 2 - pad,
      w: width * frame + pad * 2,
      h: height * frame + pad * 2,
    };
  }, [dots, fit, radius]);

  const updateNearestHover = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || dots.length === 0) return;
    const point = clientToSvgPoint(svg, clientX, clientY);
    if (!point) return;
    let bestId: string | null = null;
    let bestDist = HOVER_REACH * grow;
    for (const dot of dots) {
      const dist = Math.hypot(dot.x - point.x, dot.y - point.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = dot.id;
      }
    }
    if (bestId !== hoverIdRef.current) setHoverId(bestId);
  };

  if (dots.length === 0) return null;

  return (
    <div
      className={enter ? 'slide-map-sheet' : 'slide-map-sheet is-still'}
      onPointerMove={(event) => updateNearestHover(event.clientX, event.clientY)}
      onPointerLeave={() => {
        if (hoverIdRef.current !== null) setHoverId(null);
      }}
    >
      <svg
        ref={svgRef}
        className="slide-map-svg"
        viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={label}
      >
        <g className="chile-map-dots">
          {dots.map((dot) => {
            const seat = placedById.get(dot.id);
            if (!seat) return null;
            const hot = hoverId === dot.id;
            return (
              <circle
                key={dot.id}
                className={hot ? 'chile-dot is-hot' : 'chile-dot'}
                cx={seat.x}
                cy={seat.y}
                r={radius * seat.scale}
              />
            );
          })}
        </g>
      </svg>
    </div>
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
