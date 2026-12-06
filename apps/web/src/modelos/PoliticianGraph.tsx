import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import snapshot from '../../../../data/processed/noticias-semana-cl.json';
import { loadRoster, type Politician, type Roster } from '../politicos/model';
import '../politicos.css';
import { coMentionEdges, layoutConstellation, type GraphEdge, type GraphPoint } from './graph';
import './modelos.css';

const NODE = 36;

const articles = snapshot.articles;

type Tip = {
  person: Politician;
  links: number;
  left: number;
  top: number;
  place: 'above' | 'below';
};

export function PoliticianGraph() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const captionId = useId();
  const [roster, setRoster] = useState<Roster | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);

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

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const model = useMemo(() => {
    if (!roster || size.width < 80 || size.height < 80) return null;
    const groups = articles.map((article) => article.personIds.filter((id) => roster.byId.has(id)));
    const edges = coMentionEdges(groups);
    const ids = [...new Set(edges.flatMap((edge) => [edge.a, edge.b]))];
    const points = layoutConstellation(ids, edges, size);
    const neighbors = new Map<string, Set<string>>();
    for (const edge of edges) {
      const left = neighbors.get(edge.a) ?? new Set<string>();
      left.add(edge.b);
      neighbors.set(edge.a, left);
      const right = neighbors.get(edge.b) ?? new Set<string>();
      right.add(edge.a);
      neighbors.set(edge.b, right);
    }
    return { edges, points, neighbors };
  }, [roster, size]);

  const linked = useMemo(() => {
    const next = new Set<string>();
    if (!hoverId || !model) return next;
    next.add(hoverId);
    for (const id of model.neighbors.get(hoverId) ?? []) next.add(id);
    return next;
  }, [hoverId, model]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !model) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * ratio);
    canvas.height = Math.round(size.height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    context.lineCap = 'round';
    const byId = new Map(model.points.map((point) => [point.id, point]));
    const hot = hoverId ? model.edges.filter((edge) => edge.a === hoverId || edge.b === hoverId) : [];
    const rest = hoverId ? model.edges.filter((edge) => edge.a !== hoverId && edge.b !== hoverId) : model.edges;
    if (hoverId) {
      strokeEdges(context, rest, byId, 'rgba(15, 107, 76, 0.045)', 0.7);
      strokeEdges(context, hot, byId, 'rgba(15, 107, 76, 0.72)', 1.7);
      return;
    }
    strokeEdges(
      context,
      rest.filter((edge) => edge.weight === 1),
      byId,
      'rgba(15, 107, 76, 0.09)',
      0.65,
    );
    strokeEdges(
      context,
      rest.filter((edge) => edge.weight === 2),
      byId,
      'rgba(15, 107, 76, 0.2)',
      1,
    );
    strokeEdges(
      context,
      rest.filter((edge) => edge.weight >= 3),
      byId,
      'rgba(15, 107, 76, 0.38)',
      1.35,
    );
  }, [hoverId, model, size.height, size.width]);

  const clear = (target: EventTarget | null) => {
    if (target instanceof Element && target.closest('.graph-node')) return;
    setHoverId(null);
    setTip(null);
  };

  const show = (person: Politician, links: number, anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    const place = rect.top > 140 ? 'above' : 'below';
    setHoverId(person.id);
    setTip({
      person,
      links,
      left: rect.left + rect.width / 2,
      top: place === 'above' ? rect.top - 10 : rect.bottom + 10,
      place,
    });
  };

  return (
    <div className="modelos-stage" ref={stageRef}>
      <canvas ref={canvasRef} className="modelos-canvas" aria-hidden="true" />
      {error ? <p className="modelos-status">{error}</p> : null}
      {!roster && !error ? <p className="modelos-status">Cargando nómina…</p> : null}
      {model && roster
        ? model.points.map((point) => {
            const person = roster.byId.get(point.id);
            if (!person) return null;
            const links = model.neighbors.get(person.id)?.size ?? 0;
            const hot = hoverId === person.id;
            const dim = hoverId !== null && !linked.has(person.id);
            return (
              <Link
                key={person.id}
                to={`/politicos/${person.id}`}
                className={hot ? 'graph-node is-hot' : dim ? 'graph-node is-dim' : 'graph-node'}
                style={{ left: point.x, top: point.y }}
                aria-label={`${person.nombre}, ${person.cargo}. Comparte noticias con ${links} políticos.`}
                aria-describedby={captionId}
                onMouseEnter={(event) => show(person, links, event.currentTarget)}
                onMouseLeave={(event) => clear(event.relatedTarget)}
                onFocus={(event) => show(person, links, event.currentTarget)}
                onBlur={(event) => clear(event.relatedTarget)}
              >
                <Face person={person} />
              </Link>
            );
          })
        : null}
      <div className="modelos-caption" id={captionId}>
        <h1>Modelos</h1>
        <p>
          {model
            ? `${model.points.length} políticos · ${model.edges.length} vínculos. Una línea es al menos una noticia en común.`
            : 'Una línea une a dos políticos cuando comparten al menos una noticia.'}
        </p>
      </div>
      {tip ? <TipCard tip={tip} /> : null}
    </div>
  );
}

function Face({ person }: { person: Politician }) {
  const [broken, setBroken] = useState(false);
  const initials = person.label
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase();
  return (
    <span className="bubble" style={{ width: NODE, height: NODE, borderColor: person.color }}>
      {person.foto && !broken ? (
        <img src={person.foto} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : (
        <span className="bubble-fallback">{initials}</span>
      )}
    </span>
  );
}

function TipCard({ tip }: { tip: Tip }) {
  return createPortal(
    <div className={`politico-tip ${tip.place}`} style={{ left: tip.left, top: tip.top }} role="tooltip">
      <strong>{tip.person.nombre}</strong>
      <span>
        {tip.person.cargo} · {tip.person.partyName}
      </span>
      <span>Comparte noticias con {tip.links} políticos</span>
    </div>,
    document.body,
  );
}

function strokeEdges(
  context: CanvasRenderingContext2D,
  edges: readonly GraphEdge[],
  byId: Map<string, GraphPoint>,
  color: string,
  width: number,
) {
  context.beginPath();
  for (const edge of edges) {
    const left = byId.get(edge.a);
    const right = byId.get(edge.b);
    if (!left || !right) continue;
    const dx = right.x - left.x;
    const dy = right.y - left.y;
    const length = Math.hypot(dx, dy) || 1;
    const hash = hashPair(edge.a, edge.b);
    const sign = hash % 2 === 0 ? 1 : -1;
    const bow = (10 + (hash % 26)) * Math.min(1, length / 220) * sign;
    context.moveTo(left.x, left.y);
    context.quadraticCurveTo(
      (left.x + right.x) / 2 + (-dy / length) * bow,
      (left.y + right.y) / 2 + (dx / length) * bow,
      right.x,
      right.y,
    );
  }
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
}

function hashPair(left: string, right: string): number {
  const key = left < right ? `${left}|${right}` : `${right}|${left}`;
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (Math.imul(hash, 33) + key.charCodeAt(i)) >>> 0;
  return hash;
}
