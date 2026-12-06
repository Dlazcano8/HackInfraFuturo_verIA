import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { coMentionEdges, layoutConstellation } from './graph.js';

describe('coMentionEdges', () => {
  it('dibuja una arista si dos personas comparten al menos una noticia', () => {
    const edges = coMentionEdges([
      ['kast', 'rabat'],
      ['kast'],
    ]);
    assert.deepEqual(edges, [{ a: 'kast', b: 'rabat', weight: 1 }]);
  });

  it('suma el peso cuando la pareja se repite y no duplica nombres dentro de la misma nota', () => {
    const edges = coMentionEdges([
      ['b', 'a', 'a'],
      ['b', 'a'],
    ]);
    assert.deepEqual(edges, [{ a: 'a', b: 'b', weight: 2 }]);
  });

  it('conecta a todos los pares de una nota con varias personas', () => {
    const edges = coMentionEdges([['c', 'a', 'b']]);
    assert.deepEqual(
      edges.map((edge) => `${edge.a}-${edge.b}`),
      ['a-b', 'a-c', 'b-c'],
    );
    assert.ok(edges.every((edge) => edge.weight === 1));
  });

  it('no crea aristas cuando nadie coincide con otro', () => {
    assert.deepEqual(coMentionEdges([['solo'], [], [' ']]), []);
  });
});

describe('layoutConstellation', () => {
  it('ocupa el lienzo sin apilar los nodos y es determinista', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const edges = coMentionEdges([
      ['a', 'b', 'c'],
      ['c', 'd'],
      ['d', 'e', 'f'],
      ['b', 'f'],
    ]);
    const size = { width: 900, height: 640 };
    const first = layoutConstellation(ids, edges, size);
    const second = layoutConstellation(ids, edges, size);
    assert.deepEqual(first, second);
    assert.deepEqual(
      first.map((point) => point.id),
      [...ids].sort(),
    );
    const xs = first.map((point) => point.x);
    const ys = first.map((point) => point.y);
    assert.ok(Math.max(...xs) - Math.min(...xs) > size.width * 0.8);
    assert.ok(Math.max(...ys) - Math.min(...ys) > size.height * 0.8);
    for (let i = 0; i < first.length; i += 1) {
      for (let j = i + 1; j < first.length; j += 1) {
        const left = first[i];
        const right = first[j];
        if (!left || !right) continue;
        assert.ok(Math.hypot(left.x - right.x, left.y - right.y) > 8);
      }
    }
  });

  it('deja una sola persona en el centro', () => {
    assert.deepEqual(layoutConstellation(['solo'], [], { width: 400, height: 300 }), [
      { id: 'solo', x: 200, y: 150 },
    ]);
  });

  it('distribuye la carga semanal de noticias dentro del marco', () => {
    const news = JSON.parse(
      readFileSync(new URL('../../../../data/processed/noticias-semana-cl.json', import.meta.url), 'utf8'),
    ) as { articles: { personIds?: string[] }[] };
    const edges = coMentionEdges(news.articles.map((article) => article.personIds ?? []));
    assert.ok(edges.length > 100);
    assert.ok(edges.every((edge) => edge.weight >= 1 && edge.a < edge.b));
    const ids = [...new Set(edges.flatMap((edge) => [edge.a, edge.b]))];
    const points = layoutConstellation(ids, edges, { width: 1440, height: 900 });
    assert.equal(points.length, ids.length);
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    assert.ok(Math.max(...xs) - Math.min(...xs) > 1200);
    assert.ok(Math.max(...ys) - Math.min(...ys) > 740);
    let nearest = Infinity;
    for (let i = 0; i < points.length; i += 1) {
      for (let j = i + 1; j < points.length; j += 1) {
        const left = points[i];
        const right = points[j];
        if (!left || !right) continue;
        nearest = Math.min(nearest, Math.hypot(left.x - right.x, left.y - right.y));
      }
    }
    assert.ok(nearest > 34, `los nodos se pisan: ${nearest.toFixed(1)}px`);
  });
});
