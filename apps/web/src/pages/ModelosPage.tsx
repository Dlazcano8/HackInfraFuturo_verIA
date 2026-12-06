import { useEffect } from 'react';
import { PoliticianGraph } from '../modelos/PoliticianGraph';

export function ModelosPage() {
  useEffect(() => {
    document.body.classList.add('modelos-mode');
    return () => document.body.classList.remove('modelos-mode');
  }, []);

  return (
    <section className="modelos-page">
      <PoliticianGraph />
    </section>
  );
}
