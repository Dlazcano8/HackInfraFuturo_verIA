import { Navigate, useSearchParams } from 'react-router-dom';
import { GeneralChat } from '../components/GeneralChat';

export function ChatPage() {
  const [params] = useSearchParams();
  const personId = params.get('personId');
  if (personId) return <Navigate to={`/politicos/${encodeURIComponent(personId)}#chat`} replace />;

  return (
    <section className="page landing-chat">
      <GeneralChat />
    </section>
  );
}
