import { useParams } from 'react-router-dom';

export function PoliticoPage() {
  const { id } = useParams();
  return (
    <section className="page">
      <h1>Perfil político</h1>
      <p>Placeholder para `GET /politicos/:id`.</p>
      <p className="muted">id: {id}</p>
    </section>
  );
}
