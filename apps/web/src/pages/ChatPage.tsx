import { Navigate, useSearchParams } from 'react-router-dom';
import { ChatConversation } from '../components/ChatConversation';

export function ChatPage() {
  const [params] = useSearchParams();
  const personId = params.get('personId');
  if (personId) return <Navigate to={`/politicos/${encodeURIComponent(personId)}#chat`} replace />;

  return (
    <section className="page">
      <h1>Chat</h1>
      <ChatConversation />
    </section>
  );
}
