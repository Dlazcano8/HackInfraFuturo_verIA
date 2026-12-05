export function DemoPage() {
  return (
    <section className="page">
      <h1>Demo en vivo</h1>
      <p>Placeholder: streaming SSE de fact-checking (`POST /factcheck`).</p>
      <p className="muted">API: {import.meta.env.VITE_API_URL ?? '(sin VITE_API_URL)'}</p>
    </section>
  );
}
