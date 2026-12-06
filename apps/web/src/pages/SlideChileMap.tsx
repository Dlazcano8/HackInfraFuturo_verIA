import { useEffect, useState } from 'react';
import { fillDotsInPath, placeBlackDots, type MapDot } from '../politicos/mapDots';
import { REGIONS, type RegionKey } from '../politicos/regions';
import { DOT_R, SlideDotCanvas } from './SlideDotCanvas';

type RegionPath = {
  key: RegionKey;
  d: string;
};

export function loadChileDots(): Promise<MapDot[]> {
  return fetch('/map-chile-regions.svg')
      .then((response) => {
        if (!response.ok) throw new Error('No se pudo cargar el mapa de Chile.');
        return response.text();
      })
      .then((text) => {
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
        const next = REGIONS.flatMap((region) => {
          const node = doc.querySelector(`#${region.pathId}`);
          const d = node?.getAttribute('d');
          return d ? [{ key: region.key, d }] : [];
        });
        if (next.length === 0) throw new Error('El SVG no trae regiones reconocibles.');

        const svgNS = 'http://www.w3.org/2000/svg';
    const probe = document.createElementNS(svgNS, 'svg');
    probe.setAttribute('viewBox', '0 0 1640 280');
    probe.setAttribute('width', '1640');
    probe.setAttribute('height', '280');
    probe.style.cssText =
      'position:absolute;left:-10000px;top:0;width:1640px;height:280px;opacity:0;pointer-events:none';
    document.body.appendChild(probe);

    const nextDots: MapDot[] = [];
    for (const region of next) {
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', region.d);
      probe.appendChild(path);
      nextDots.push(...placeBlackDots(region.key, fillDotsInPath(path, DOT_R, Math.SQRT2), DOT_R));
      path.remove();
    }

        probe.remove();
        return nextDots;
      });
}

export function SlideChileMap() {
  const [dots, setDots] = useState<MapDot[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadChileDots()
      .then((next) => {
        if (!cancelled) setDots(next);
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
      <div className="slide-map-sheet">
        <p className="slide-map-status">{error}</p>
      </div>
    );
  }

  return <SlideDotCanvas dots={dots} label="Mapa de Chile en puntos" enter />;
}
