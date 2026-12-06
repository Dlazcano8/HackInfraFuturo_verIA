import type { PlacedSeat, Seat } from './layout';

export type MapDot = Seat & {
  regionKey: string;
  personId?: string;
};

export type RegionGuide = {
  key: string;
  label: string;
  y: number;
  midX: number;
  side: 'left' | 'right';
};

/** Landscape SVG (x southward, y across) → upright map (north up, west left). */
export function toUpright(x: number, y: number): { x: number; y: number } {
  return { x: y, y: x };
}

export function fillDotsInPath(
  path: SVGGeometryElement,
  radius: number,
  spacing = 1,
): { x: number; y: number }[] {
  const box = path.getBBox();
  const area = Math.max(1, box.width * box.height);
  const target = Math.min(1800, Math.max(48, Math.round(area / (radius * radius * 7))));
  const step = Math.max(radius * 2.4, Math.sqrt(area / target)) * spacing;
  const candidates: { x: number; y: number }[] = [];
  const y0 = box.y + radius;
  const y1 = box.y + box.height - radius;
  const x0 = box.x + radius;
  const x1 = box.x + box.width - radius;
  if (y1 < y0 || x1 < x0) {
    return [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
  }
  for (let y = y0; y <= y1; y += step) {
    const row = Math.round((y - y0) / step);
    const offset = row % 2 === 0 ? 0 : step * 0.5;
    for (let x = x0 + offset; x <= x1; x += step) {
      if (path.isPointInFill(new DOMPoint(x, y))) candidates.push({ x, y });
    }
  }
  if (candidates.length > 0) return candidates;
  return [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
}

/** Spread politicians across the region instead of packing them on the first edge slots. */
export function pickSpacedPositions(
  candidates: { x: number; y: number }[],
  count: number,
  minDist: number,
): { x: number; y: number }[] {
  if (count <= 0) return [];
  if (candidates.length === 0) return [];
  if (candidates.length <= count) return candidates.slice();

  const picks: { x: number; y: number }[] = [];
  const stride = Math.max(1, Math.floor(candidates.length / count));
  for (let index = 0; index < count; index += 1) {
    const start = Math.min(candidates.length - 1, Math.floor(index * stride + stride / 2));
    let best = candidates[start]!;
    let bestScore = -1;
    const from = Math.max(0, start - stride);
    const to = Math.min(candidates.length - 1, start + stride);
    for (let i = from; i <= to; i += 1) {
      const point = candidates[i]!;
      let nearest = Infinity;
      for (const prev of picks) {
        nearest = Math.min(nearest, Math.hypot(point.x - prev.x, point.y - prev.y));
      }
      const score = picks.length === 0 ? 1 : nearest;
      if (score >= minDist && score > bestScore) {
        best = point;
        bestScore = score;
      }
    }
    if (bestScore < 0) {
      // Fall back to farthest from existing picks in the whole set.
      for (const point of candidates) {
        let nearest = Infinity;
        for (const prev of picks) {
          nearest = Math.min(nearest, Math.hypot(point.x - prev.x, point.y - prev.y));
        }
        if (nearest > bestScore) {
          best = point;
          bestScore = nearest;
        }
      }
    }
    picks.push(best);
  }
  return picks;
}

export function placeBlackDots(regionKey: string, positions: { x: number; y: number }[], radius: number): MapDot[] {
  return positions.map((point, index) => {
    const upright = toUpright(point.x, point.y);
    return {
      id: `${regionKey}-dot-${index}`,
      regionKey,
      x: upright.x,
      y: upright.y,
      photo: radius * 2,
    };
  });
}

export function placePeopleDots(
  regionKey: string,
  positions: { x: number; y: number }[],
  personIds: string[],
  radius: number,
): MapDot[] {
  return positions.map((point, index) => {
    const upright = toUpright(point.x, point.y);
    return {
      id: `${regionKey}-person-${personIds[index]}`,
      regionKey,
      x: upright.x,
      y: upright.y,
      photo: radius * 2,
      personId: personIds[index],
    };
  });
}

export function regionGuideFromBox(
  key: string,
  label: string,
  box: { x: number; y: number; width: number; height: number },
  mapMidX: number,
): RegionGuide {
  const center = toUpright(box.x + box.width / 2, box.y + box.height / 2);
  return {
    key,
    label,
    y: center.y,
    midX: center.x,
  side: center.x <= mapMidX ? 'left' : 'right',
};
}

/** Stronger, wider push than the chamber displace — for the territorial map. */
export function displaceMapDots(dots: MapDot[], hoverId: string | null, hoverScale: number): PlacedSeat[] {
  if (!hoverId) {
    return dots.map((seat) => ({ ...seat, scale: 1 }));
  }
  const hovered = dots.find((seat) => seat.id === hoverId);
  if (!hovered) {
    return dots.map((seat) => ({ ...seat, scale: 1 }));
  }
  const extra = hovered.photo * 0.55;
  const reach = hovered.photo * 3.2;
  return dots.map((seat) => {
    if (seat.id === hoverId) return { ...seat, scale: hoverScale };
    const dx = seat.x - hovered.x;
    const dy = (seat.y - hovered.y) * 0.7;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist > reach) return { ...seat, scale: 1 };
    const push = (1 - dist / reach) * extra;
    return {
      ...seat,
      x: seat.x + (dx / dist) * push,
      y: seat.y + (dy / dist) * push * 0.85,
      scale: 1,
    };
  });
}
