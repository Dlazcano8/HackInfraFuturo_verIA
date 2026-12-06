export type GraphEdge = {
  a: string;
  b: string;
  weight: number;
};

export type GraphPoint = {
  id: string;
  x: number;
  y: number;
};

/** Une a dos personas si comparten al menos un grupo (una noticia). El peso es cuántos grupos. */
export function coMentionEdges(groups: readonly (readonly string[])[]): GraphEdge[] {
  const weights = new Map<string, number>();
  for (const group of groups) {
    const ids = [...new Set(group.filter((id) => id.length > 0))].sort();
    for (let i = 0; i < ids.length; i += 1) {
      const left = ids[i];
      if (!left) continue;
      for (let j = i + 1; j < ids.length; j += 1) {
        const right = ids[j];
        if (!right) continue;
        const key = `${left}\0${right}`;
        weights.set(key, (weights.get(key) ?? 0) + 1);
      }
    }
  }
  const edges: GraphEdge[] = [];
  for (const [key, weight] of weights) {
    const split = key.indexOf('\0');
    edges.push({ a: key.slice(0, split), b: key.slice(split + 1), weight });
  }
  edges.sort((left, right) => (left.a < right.a ? -1 : left.a > right.a ? 1 : left.b < right.b ? -1 : left.b > right.b ? 1 : 0));
  return edges;
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Coloca los nodos en el rectángulo. La forma sale de las aristas, no de una grilla:
 * quienes comparten noticias se acercan y el conjunto se estira hasta ocupar el lienzo.
 */
export function layoutConstellation(
  ids: readonly string[],
  edges: readonly GraphEdge[],
  size: { width: number; height: number },
): GraphPoint[] {
  const unique = [...new Set(ids)].sort();
  const width = size.width;
  const height = size.height;
  const pad = Math.max(28, Math.min(width, height) * 0.06);
  const count = unique.length;
  if (count === 0 || width <= pad * 2 || height <= pad * 2) return [];
  if (count === 1) {
    const only = unique[0];
    return only ? [{ id: only, x: width / 2, y: height / 2 }] : [];
  }

  const index = new Map(unique.map((id, position) => [id, position]));
  const pos = unique.map((id) => {
    const hx = hashString(id);
    const hy = hashString(`${id}#`);
    return {
      x: pad + ((hx % 10000) / 9999) * (width - pad * 2),
      y: pad + ((hy % 10000) / 9999) * (height - pad * 2),
    };
  });

  const links: { i: number; j: number; weight: number }[] = [];
  for (const edge of edges) {
    const i = index.get(edge.a);
    const j = index.get(edge.b);
    if (i === undefined || j === undefined || i === j) continue;
    links.push({ i, j, weight: edge.weight });
  }

  const area = (width - pad * 2) * (height - pad * 2);
  const ideal = Math.sqrt(area / count);
  const iterations = 220;
  const forceX = new Float64Array(count);
  const forceY = new Float64Array(count);

  for (let iter = 0; iter < iterations; iter += 1) {
    forceX.fill(0);
    forceY.fill(0);
    const cool = 1 - iter / iterations;
    for (let i = 0; i < count; i += 1) {
      const origin = pos[i];
      if (!origin) continue;
      for (let j = i + 1; j < count; j += 1) {
        const other = pos[j];
        if (!other) continue;
        const dx = origin.x - other.x;
        const dy = origin.y - other.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const push = (ideal * ideal) / dist;
        const ux = dx / dist;
        const uy = dy / dist;
        forceX[i] = (forceX[i] ?? 0) + ux * push;
        forceY[i] = (forceY[i] ?? 0) + uy * push;
        forceX[j] = (forceX[j] ?? 0) - ux * push;
        forceY[j] = (forceY[j] ?? 0) - uy * push;
      }
    }
    for (const link of links) {
      const left = pos[link.i];
      const right = pos[link.j];
      if (!left || !right) continue;
      const dx = left.x - right.x;
      const dy = left.y - right.y;
      const dist = Math.hypot(dx, dy) || 0.01;
      const pull = ((dist * dist) / ideal) * 0.004 * Math.min(link.weight, 3);
      const ux = dx / dist;
      const uy = dy / dist;
      forceX[link.i] = (forceX[link.i] ?? 0) - ux * pull;
      forceY[link.i] = (forceY[link.i] ?? 0) - uy * pull;
      forceX[link.j] = (forceX[link.j] ?? 0) + ux * pull;
      forceY[link.j] = (forceY[link.j] ?? 0) + uy * pull;
    }
    const step = ideal * (0.12 + 0.4 * cool);
    for (let i = 0; i < count; i += 1) {
      const point = pos[i];
      if (!point) continue;
      const fx = (forceX[i] ?? 0) + (width / 2 - point.x) * 0.03;
      const fy = (forceY[i] ?? 0) + (height / 2 - point.y) * 0.03;
      const mag = Math.hypot(fx, fy) || 1;
      const limited = Math.min(mag, step);
      point.x += (fx / mag) * limited;
      point.y += (fy / mag) * limited;
    }
  }

  separate(pos, ideal * 0.55);
  fit(pos, width, height);
  separateWithin(pos, 42, 40, width, height);
  return unique.flatMap((id, position) => {
    const point = pos[position];
    return point ? [{ id, x: point.x, y: point.y }] : [];
  });
}

function separate(pos: { x: number; y: number }[], minDist: number) {
  for (let pass = 0; pass < 18; pass += 1) {
    for (let i = 0; i < pos.length; i += 1) {
      const left = pos[i];
      if (!left) continue;
      for (let j = i + 1; j < pos.length; j += 1) {
        const right = pos[j];
        if (!right) continue;
        const dx = right.x - left.x;
        const dy = right.y - left.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        if (dist >= minDist) continue;
        const push = (minDist - dist) / 2;
        const ux = dx / dist;
        const uy = dy / dist;
        left.x -= ux * push;
        left.y -= uy * push;
        right.x += ux * push;
        right.y += uy * push;
      }
    }
  }
}

function fit(pos: { x: number; y: number }[], width: number, height: number) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of pos) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  const padX = 40;
  const padY = 36;
  for (const point of pos) {
    point.x = padX + ((point.x - minX) / spanX) * (width - padX * 2);
    point.y = padY + ((point.y - minY) / spanY) * (height - padY * 2);
  }
}

function separateWithin(
  pos: { x: number; y: number }[],
  minDist: number,
  pad: number,
  width: number,
  height: number,
) {
  for (let pass = 0; pass < 70; pass += 1) {
    for (let i = 0; i < pos.length; i += 1) {
      const left = pos[i];
      if (!left) continue;
      for (let j = i + 1; j < pos.length; j += 1) {
        const right = pos[j];
        if (!right) continue;
        const dx = right.x - left.x;
        const dy = right.y - left.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        if (dist >= minDist) continue;
        const push = (minDist - dist) / 2;
        const ux = dx / dist;
        const uy = dy / dist;
        left.x -= ux * push;
        left.y -= uy * push;
        right.x += ux * push;
        right.y += uy * push;
      }
    }
    for (const point of pos) {
      point.x = Math.min(width - pad, Math.max(pad, point.x));
      point.y = Math.min(height - pad, Math.max(pad, point.y));
    }
  }
}
