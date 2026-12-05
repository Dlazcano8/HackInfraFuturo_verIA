const slides = [
  {
    title: 'Fact-checking en vivo',
    body: 'VerIA escucha afirmaciones políticas y las verifica contra fuentes estructuradas.',
  },
  {
    title: 'Evidencia con peso',
    body: 'Leyes, documentos, sesiones, noticias, encuestas y wiki — con tiers de autoridad.',
  },
  {
    title: 'Demo hackathon',
    body: 'HackInfraFuturo · 24h. Pipeline listo para cablear agentes (Mistral / Anthropic).',
  },
];

export function LandingPage() {
  return (
    <section className="page landing">
      <p className="hello">Hello World</p>
      <h1>VerIA</h1>
      <p className="lede">Fact-checking político en vivo con IA. Deploy OK desde main.</p>
      <div className="slides">
        {slides.map((slide) => (
          <article key={slide.title} className="slide">
            <h2>{slide.title}</h2>
            <p>{slide.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
