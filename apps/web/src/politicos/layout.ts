export type Seat = {
  id: string;
  x: number;
  y: number;
  photo: number;
};

export type Arc = {
  cx: number;
  cy: number;
  r: number;
  a0: number;
  a1: number;
};

export type ChamberCanvas = {
  width: number;
  height: number;
  captionWidth: number;
  seats: Seat[];
  rings: Arc[];
  wall: Arc | null;
  mesa: { x: number; y: number; label: string } | null;
};

export type PlacedSeat = Seat & { scale: number };

const PAD = 28;

export function hemicycleCanvas(
  ids: string[],
  options: {
    rows: number;
    sweepDeg: number;
    photo: number;
    gap: number;
    label: number;
    mesa: string;
  },
): ChamberCanvas {
  const { rows, sweepDeg, photo, gap, label, mesa } = options;
  const sweep = (sweepDeg * Math.PI) / 180;
  const tangential = photo + gap;
  const radial = photo + label + 12;
  const mid = Math.PI / 2;

  let inner = Math.max(photo * 3.2, tangential * 2.6);
  let radii: number[] = [];
  let capacity: number[] = [];
  for (let guard = 0; guard < 80; guard += 1) {
    radii = Array.from({ length: rows }, (_, index) => inner + index * radial);
    capacity = radii.map((radius) => Math.max(1, Math.floor((radius * sweep) / tangential)));
    if (capacity.reduce((sum, value) => sum + value, 0) >= ids.length) break;
    inner += radial * 0.45;
  }

  const counts = allocate(ids.length, capacity);
  const cx = 0;
  const cy = 0;
  const raw: { id: string; x: number; y: number; angle: number; radius: number }[] = [];
  let cursor = 0;
  radii.forEach((radius, row) => {
    const count = counts[row] ?? 0;
    if (count === 0) return;
    const inset = Math.min(sweep * 0.04, tangential / (2 * radius));
    const a0 = mid + sweep / 2 - inset;
    const a1 = mid - sweep / 2 + inset;
    for (let index = 0; index < count; index += 1) {
      const t = count === 1 ? 0.5 : index / (count - 1);
      const angle = a0 + (a1 - a0) * t;
      const id = ids[cursor];
      cursor += 1;
      if (!id) continue;
      raw.push({
        id,
        angle,
        radius,
        x: cx + radius * Math.cos(angle),
        y: cy - radius * Math.sin(angle),
      });
    }
  });

  raw.sort((a, b) => b.angle - a.angle || a.radius - b.radius);
  const ordered = ids.map((id, index) => {
    const seat = raw[index];
    if (!seat) throw new Error('hemicycle seat missing');
    return { ...seat, id };
  });

  const outer = radii[radii.length - 1] ?? inner;
  const wallR = outer + photo * 0.95;
  const a0 = mid + sweep / 2;
  const a1 = mid - sweep / 2;
  const rings = radii
    .map((radius, row) => ({ cx, cy, r: radius, a0, a1, count: counts[row] ?? 0 }))
    .filter((ring) => ring.count > 0)
    .map(({ cx: ringX, cy: ringY, r, a0: start, a1: end }) => ({
      cx: ringX,
      cy: ringY,
      r,
      a0: start,
      a1: end,
    }));

  return {
    ...fit({
      seats: ordered.map((seat) => ({ id: seat.id, x: seat.x, y: seat.y, photo })),
      rings,
      wall: { cx, cy, r: wallR, a0, a1 },
      mesa: { x: cx, y: cy + 8, label: mesa },
      photo,
      label,
    }),
    captionWidth: Math.max(tangential - 10, photo + 8),
  };
}

export function cabinetCanvas(
  presidentId: string,
  ministerIds: string[],
  options: { presidentPhoto: number; photo: number; label: number; cols?: number },
): ChamberCanvas {
  const { presidentPhoto, photo, label } = options;
  const cols = Math.min(options.cols ?? 6, Math.max(ministerIds.length, 1));
  const cellW = Math.max(photo + (options.cols && options.cols <= 3 ? 64 : 88), options.cols && options.cols <= 3 ? 120 : 168);
  const cellH = photo + label + 36;
  const presidentBlock = presidentPhoto + label + 56;
  const rows = Math.ceil(ministerIds.length / cols);
  const width = cols * cellW + 48;
  const seats: Seat[] = [
    {
      id: presidentId,
      x: width / 2,
      y: presidentPhoto / 2 + 8,
      photo: presidentPhoto,
    },
  ];

  ministerIds.forEach((id, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    const inRow = Math.min(cols, ministerIds.length - row * cols);
    const rowWidth = inRow * cellW;
    const x0 = (width - rowWidth) / 2;
    seats.push({
      id,
      x: x0 + col * cellW + cellW / 2,
      y: presidentBlock + row * cellH + photo / 2,
      photo,
    });
  });

  const height = presidentBlock + rows * cellH + 12;
  return {
    width,
    height,
    captionWidth: cellW - 18,
    seats,
    rings: [],
    wall: null,
    mesa: null,
  };
}

export function displace(seats: Seat[], hoverId: string | null, hoverScale: number): PlacedSeat[] {
  if (!hoverId) {
    return seats.map((seat) => ({ ...seat, scale: 1 }));
  }
  const hovered = seats.find((seat) => seat.id === hoverId);
  if (!hovered) {
    return seats.map((seat) => ({ ...seat, scale: 1 }));
  }
  const extra = hovered.photo * 0.34;
  const reach = hovered.photo * 2.35;
  return seats.map((seat) => {
    if (seat.id === hoverId) return { ...seat, scale: hoverScale };
    const dx = seat.x - hovered.x;
    const dy = seat.y - hovered.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist > reach) return { ...seat, scale: 1 };
    const push = (1 - dist / reach) * extra;
    return {
      ...seat,
      x: seat.x + (dx / dist) * push,
      y: seat.y + (dy / dist) * push,
      scale: 1,
    };
  });
}

export function arcPolyline(arc: Arc, steps = 56): string {
  const points: string[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const angle = arc.a0 + ((arc.a1 - arc.a0) * index) / steps;
    const x = arc.cx + arc.r * Math.cos(angle);
    const y = arc.cy - arc.r * Math.sin(angle);
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}

export function fanPolygon(arc: Arc, steps = 64): string {
  const points = [`${arc.cx.toFixed(1)},${arc.cy.toFixed(1)}`];
  for (let index = 0; index <= steps; index += 1) {
    const angle = arc.a0 + ((arc.a1 - arc.a0) * index) / steps;
    const x = arc.cx + arc.r * Math.cos(angle);
    const y = arc.cy - arc.r * Math.sin(angle);
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}

function allocate(total: number, capacity: number[]): number[] {
  const capSum = capacity.reduce((sum, value) => sum + value, 0);
  if (capSum < total) {
    throw new Error(`hemicycle capacity ${capSum} < ${total}`);
  }
  const counts = capacity.map((value) => Math.floor((total * value) / capSum));
  let left = total - counts.reduce((sum, value) => sum + value, 0);
  let guard = 0;
  for (let index = counts.length - 1; left > 0 && guard < capSum * 2; guard += 1) {
    if ((counts[index] ?? 0) < (capacity[index] ?? 0)) {
      counts[index] = (counts[index] ?? 0) + 1;
      left -= 1;
    }
    index = index === 0 ? counts.length - 1 : index - 1;
  }
  if (left > 0) throw new Error('hemicycle allocate stalled');
  return counts;
}

function fit(input: {
  seats: Seat[];
  rings: Arc[];
  wall: Arc;
  mesa: { x: number; y: number; label: string };
  photo: number;
  label: number;
}): ChamberCanvas {
  const samples: { x: number; y: number }[] = [];
  for (const seat of input.seats) {
    samples.push({ x: seat.x - input.photo / 2 - 8, y: seat.y - input.photo / 2 - 8 });
    samples.push({
      x: seat.x + input.photo / 2 + 8,
      y: seat.y + input.photo / 2 + input.label + 8,
    });
  }
  for (const arc of [input.wall, ...input.rings]) {
    for (let index = 0; index <= 24; index += 1) {
      const angle = arc.a0 + ((arc.a1 - arc.a0) * index) / 24;
      samples.push({
        x: arc.cx + arc.r * Math.cos(angle),
        y: arc.cy - arc.r * Math.sin(angle),
      });
    }
    samples.push({ x: arc.cx, y: arc.cy + 28 });
  }

  const minX = Math.min(...samples.map((point) => point.x)) - PAD;
  const minY = Math.min(...samples.map((point) => point.y)) - PAD;
  const maxX = Math.max(...samples.map((point) => point.x)) + PAD;
  const maxY = Math.max(...samples.map((point) => point.y)) + PAD;
  const shift = (arc: Arc): Arc => ({
    ...arc,
    cx: arc.cx - minX,
    cy: arc.cy - minY,
  });

  return {
    width: maxX - minX,
    height: maxY - minY,
    captionWidth: input.photo,
    seats: input.seats.map((seat) => ({ ...seat, x: seat.x - minX, y: seat.y - minY })),
    rings: input.rings.map(shift),
    wall: shift(input.wall),
    mesa: { x: input.mesa.x - minX, y: input.mesa.y - minY, label: input.mesa.label },
  };
}
