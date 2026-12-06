import { useEffect } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { SlideFour } from './SlideFour';
import { SlideMorph } from './SlideMorph';

export const slides: Record<
  number,
  'elephant' | 'map' | 'title' | 'dispersed' | 'polarized' | 'trust' | 'fatigue' | 'community' | 'distrust' | 'parliament' | 'black' | 'reveal'
> = {
  1: 'elephant',
  2: 'map',
  3: 'title',
  4: 'dispersed',
  5: 'polarized',
  6: 'trust',
  7: 'fatigue',
  8: 'community',
  9: 'distrust',
  10: 'parliament',
  11: 'black',
  12: 'reveal',
};

export function nextSlidePath(current: number, known: Record<number, string | undefined> = slides): string {
  const next = current + 1;
  return known[next] ? `/slide-${next}` : '/';
}

export function previousSlidePath(current: number, known: Record<number, string | undefined> = slides): string | null {
  const previous = current - 1;
  return known[previous] ? `/slide-${previous}` : null;
}

export function SlidePage({ index }: { index: number }) {
  const navigate = useNavigate();
  const location = useLocation();
  const instant = Boolean((location.state as { instant?: boolean } | null)?.instant);
  const kind = slides[index];

  useEffect(() => {
    if (!kind) return;

    const advance = () => navigate(nextSlidePath(index));
    const back = () => {
      const path = previousSlidePath(index);
      if (path) navigate(path, { state: { instant: true } });
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        advance();
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        back();
      }
    };

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      advance();
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('contextmenu', onContextMenu);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('contextmenu', onContextMenu);
    };
  }, [index, kind, navigate]);

  if (!kind) return <Navigate to="/" replace />;
  if (kind === 'reveal') return <Navigate to="/?reveal=1" replace />;

  const displayIndex = kind === 'black' ? 10 : index;
  const hasPeople =
    kind === 'dispersed' ||
    kind === 'polarized' ||
    kind === 'trust' ||
    kind === 'fatigue' ||
    kind === 'community' ||
    kind === 'distrust' ||
    kind === 'parliament' ||
    kind === 'black';

  return (
    <div className={instant ? 'slide-stage is-instant' : 'slide-stage'} onClick={() => navigate(nextSlidePath(index))}>
      <SlideMorph index={displayIndex} instant={instant} />
      {hasPeople ? <SlideFour index={displayIndex} /> : null}
      {kind === 'black' ? <div className="slide-blackout" aria-label="Pantalla negra" /> : null}
    </div>
  );
}
