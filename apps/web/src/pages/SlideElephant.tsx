import { useEffect, useState } from 'react';
import type { MapDot } from '../politicos/mapDots';
import { DOT_R, SlideDotCanvas } from './SlideDotCanvas';

// Wide step so the silhouette stays readable without thousands of circles on hover.
const STEP = 28;
export const ELEPHANT_DOT_SCALE = 2;

export function loadElephantDots(): Promise<{ x: number; y: number }[]> {
  return fetch('/slide-elephant.svg')
      .then((response) => {
        if (!response.ok) throw new Error('No se pudo cargar el elefante.');
        return response.text();
      })
      .then((text) => {
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
        const source = doc.querySelector('#elephant');
        const d = source?.getAttribute('d');
        if (!d) throw new Error('El SVG del elefante no tiene silueta.');

        const svgNS = 'http://www.w3.org/2000/svg';
        const probe = document.createElementNS(svgNS, 'svg');
        probe.setAttribute('viewBox', '0 0 1662 1662');
        probe.setAttribute('width', '1662');
        probe.setAttribute('height', '1662');
        probe.style.cssText =
          'position:absolute;left:-10000px;top:0;width:1662px;height:1662px;opacity:0;pointer-events:none';
        const path = document.createElementNS(svgNS, 'path');
        path.setAttribute('d', d);
        path.setAttribute('fill-rule', 'evenodd');
        probe.appendChild(path);
        document.body.appendChild(probe);
        const positions = dotsInside(path, STEP);
        probe.remove();
        return positions;
      });
}

export function SlideElephant() {
  const [dots, setDots] = useState<MapDot[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadElephantDots()
      .then((positions) => {
        if (cancelled) return;
        setDots(
          positions.map((point, index) => ({
            id: `elephant-dot-${index}`,
            regionKey: 'elephant',
            x: point.x,
            y: point.y,
            photo: DOT_R * 2,
          })),
        );
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <div className="slide-map-sheet is-still">
        <p className="slide-map-status">{error}</p>
      </div>
    );
  }

  return (
    <SlideDotCanvas dots={dots} label="Elefante en puntos" radius={DOT_R * ELEPHANT_DOT_SCALE} fit={0.5} />
  );
}

function dotsInside(path: SVGGeometryElement, step: number): { x: number; y: number }[] {
  const box = path.getBBox();
  const points: { x: number; y: number }[] = [];
  let row = 0;
  for (let y = box.y + step / 2; y <= box.y + box.height; y += step) {
    const offset = row % 2 === 0 ? 0 : step * 0.5;
    for (let x = box.x + step / 2 + offset; x <= box.x + box.width; x += step) {
      if (path.isPointInFill(new DOMPoint(x, y))) points.push({ x, y });
    }
    row += 1;
  }
  return points;
}
