import type { CSSProperties } from 'react';

const BALLS = [
  { x: 7, y: 30, sideX: 16, sideY: 34, spreadX: 8, spreadY: 29, floorX: 7, floorY: 72, rollX: 20, rollMs: 4800, delay: 0 },
  { x: 23, y: 57, sideX: 31, sideY: 44, spreadX: 27, spreadY: 40, floorX: 10, floorY: 85, rollX: 26, rollMs: 5500, delay: 90 },
  { x: 42, y: 35, sideX: 18, sideY: 58, spreadX: 9, spreadY: 57, floorX: 29, floorY: 72, rollX: 39, rollMs: 4300, delay: 180 },
  { x: 68, y: 67, sideX: 32, sideY: 69, spreadX: 27, spreadY: 72, floorX: 31, floorY: 85, rollX: 43, rollMs: 6100, delay: 70 },
  { x: 85, y: 42, sideX: 17, sideY: 81, spreadX: 9, spreadY: 86, floorX: 50, floorY: 72, rollX: 59, rollMs: 5200, delay: 250 },
  { x: 12, y: 78, sideX: 84, sideY: 34, spreadX: 92, spreadY: 29, floorX: 52, floorY: 85, rollX: 63, rollMs: 4600, delay: 320 },
  { x: 34, y: 72, sideX: 69, sideY: 44, spreadX: 73, spreadY: 40, floorX: 71, floorY: 72, rollX: 61, rollMs: 5800, delay: 420 },
  { x: 55, y: 51, sideX: 82, sideY: 58, spreadX: 91, spreadY: 57, floorX: 72, floorY: 85, rollX: 61, rollMs: 5000, delay: 290 },
  { x: 76, y: 82, sideX: 68, sideY: 69, spreadX: 73, spreadY: 72, floorX: 93, floorY: 72, rollX: 81, rollMs: 6300, delay: 500 },
  { x: 91, y: 69, sideX: 83, sideY: 81, spreadX: 91, spreadY: 86, floorX: 91, floorY: 85, rollX: 78, rollMs: 4400, delay: 390 },
] as const;

const PERSON_X = [14, 38, 62, 86] as const;

export function SlideFour({ index }: { index: number }) {
  const polarized = index >= 5;
  const trust = index >= 6;
  const fatigue = index >= 7;
  const community = index >= 8;
  const distrust = index >= 9;
  const parliament = index >= 10;
  const accountability = index >= 11;
  const collective = index >= 12;

  return (
    <section
      className={`slide-four${polarized ? ' is-polarized' : ''}${trust ? ' is-trust' : ''}${fatigue ? ' is-fatigue' : ''}${community ? ' is-community' : ''}${distrust ? ' is-distrust' : ''}${parliament ? ' is-parliament' : ''}${accountability ? ' is-accountability' : ''}${collective ? ' is-collective' : ''}`}
      aria-label={collective ? 'Queremos soluciones' : accountability ? 'Auditar promesas políticas' : parliament ? 'Información parlamentaria' : distrust ? 'La verdad se sospecha' : community ? 'Nos afecta a todos' : fatigue ? 'Difícil, frustrante, fome' : trust ? 'Es difícil confiar' : polarized ? 'Polarización' : 'Información dispersa'}
    >
      <header className={polarized ? 'slide-four-header is-out' : 'slide-four-header'}>
        <h1>Información Dispersa</h1>
        <h2>Muchas noticias, opiniones, declaraciones, leyes, proyectos, polémicas y más</h2>
      </header>

      {polarized ? (
        <header className={trust ? 'slide-five-header is-out' : 'slide-five-header'}>
          <h1>Polarización</h1>
          <h2>Muchas veces responde más a atacar a otros que encontrar soluciones</h2>
        </header>
      ) : null}

      {trust ? (
        <header className={fatigue ? 'slide-six-header is-out' : 'slide-six-header'}>
          <h1>Es difícil confiar</h1>
          <h2>¿Puedo confiar en esta información?</h2>
        </header>
      ) : null}

      {trust ? <div className={fatigue ? 'slide-six-question is-out' : 'slide-six-question'} aria-hidden="true">?</div> : null}

      {fatigue ? (
        <div className={community ? 'slide-seven-words is-out' : 'slide-seven-words'}>
          <h1>DIFICIL</h1>
          <h1>FRUSTRANTE</h1>
          <h1>FOME</h1>
        </div>
      ) : null}

      {community ? (
        <header className={distrust ? 'slide-eight-header is-out' : 'slide-eight-header'}>
          <h1>NOS AFECTA A TODOS</h1>
          <h2>
            <span>Queremos una sociedad con cultura política y un futuro unido.</span>
          </h2>
        </header>
      ) : null}

      {community ? (
        <p className={distrust ? 'slide-eight-conclusion is-out' : 'slide-eight-conclusion'}>
          <strong>PROBLEMAS</strong> &gt; soluciones
        </p>
      ) : null}

      {distrust ? (
        <h2 className={`slide-nine-statement${parliament ? ' is-parliament' : ''}${accountability ? ' is-accountability' : ''}${collective ? ' is-collective' : ''}`}>
          <span>
            {collective
              ? 'No deberíamos perder tanto tiempo enfocándonos en problemas'
              : accountability
              ? 'Un ciudadano no debería tener que auditar diez fuentes distintas'
              : parliament
              ? 'Un diputado o un ciudadano no debería gastar tiempo buscando información'
              : 'Un periodista o un ciudadano no debería tener que cuestionar'}
          </span>
          <span>
            {collective
              ? (
                  <>
                    cuando lo que queremos son <strong className="slide-twelve-solutions">SOLUCIONES</strong>
                  </>
                )
              : accountability
              ? 'para saber si los políticos están a nivel de sus promesas'
              : parliament
              ? 'de sesiones de la Cámara o el Parlamento en vez de buscar reales soluciones'
              : 'lo que dice un político en una rueda de prensa'}
          </span>
        </h2>
      ) : null}

      <div className="slide-four-balls" aria-hidden="true">
        {BALLS.map((ball, index) => (
          <span
            key={index}
            className={`slide-four-ball ${index < 5 ? 'is-left' : 'is-right'} ${index < 4 ? 'is-person' : 'is-extra'}`}
            style={
              {
                '--ball-x': `${ball.x}vw`,
                '--ball-y': `${ball.y}vh`,
                '--side-x': `${ball.sideX}vw`,
                '--side-y': `${ball.sideY}vh`,
                '--spread-x': `${ball.spreadX}vw`,
                '--spread-y': `${ball.spreadY}vh`,
                '--floor-x': `${ball.floorX}vw`,
                '--floor-y': `${ball.floorY}vh`,
                '--roll-x': `${ball.rollX}vw`,
                '--roll-duration': `${ball.rollMs}ms`,
                '--person-x': `${PERSON_X[index as 0 | 1 | 2 | 3] ?? 50}vw`,
                '--person-y': '47vh',
                '--person-scale': accountability
                  ? index === 1
                    ? 1.25
                    : 1
                  : parliament
                    ? index === 3
                      ? 1.25
                      : 1
                    : index === 0
                      ? 1.25
                      : 1,
                '--person-opacity': accountability
                  ? index === 1
                    ? 1
                    : 0.5
                  : parliament
                    ? index === 3
                      ? 1
                      : 0.5
                    : index === 0
                      ? 1
                      : 0.5,
                '--person-from-scale': accountability ? (index === 3 ? 1.25 : 1) : index === 0 ? 1.25 : 1,
                '--person-from-opacity': accountability ? (index === 3 ? 1 : 0.5) : index === 0 ? 1 : 0.5,
                '--cycle-delay': `${index * -2.4}s`,
                '--ball-delay': `${ball.delay}ms`,
              } as CSSProperties
            }
          />
        ))}
      </div>
    </section>
  );
}
