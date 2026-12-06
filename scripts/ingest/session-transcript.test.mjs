import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  acceptedText,
  isPassingRemark,
  laborParlamentariaUrl,
  matchSpeaker,
  sessionUrlsToImport,
  parseDecisions,
  parseLaborParlamentaria,
  reviewSessionTranscript,
} from './session-transcript.mjs';

const roster = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    nombre: 'Ximena Ossandón Irarrázabal',
    external_ids: { rol: 'diputado' },
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    nombre: 'Benjamín Moreno Bascur',
    external_ids: { rol: 'diputado' },
  },
  {
    id: '77777777-7777-4777-8777-777777777777',
    nombre: 'Boris Barrera Moreno',
    external_ids: { rol: 'diputado' },
  },
  {
    id: '88888888-8888-4888-8888-888888888888',
    nombre: 'Andrea Parra Sauterel',
    external_ids: { rol: 'diputado' },
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    nombre: 'Javier Olivares Avendaño',
    external_ids: { rol: 'diputado' },
  },
  {
    id: '44444444-4444-4444-8444-444444444444',
    nombre: 'Nathalie Castillo Rojas',
    external_ids: { rol: 'diputado' },
  },
  {
    id: '55555555-5555-4555-8555-555555555555',
    nombre: 'Carlos Castillo Fuentealba',
    external_ids: { rol: 'diputado' },
  },
  {
    id: '66666666-6666-4666-8666-666666666666',
    nombre: 'Pedro Moreno Soto',
    external_ids: { rol: 'senador' },
  },
];

const camaraHtml = `
<p id="c1">REPÚBLICA DE CHILE</p>
<p id="c2">CÁMARA DE DIPUTADOS</p>
<p id="c3">LEGISLATURA 374ª</p>
<p id="c4">Sesión 58ª, en martes 18 de agosto de 2026</p>
<p id="h1">ENVÍO DE PROYECTOS A COMISIONES La señora OSSANDÓN, doña Ximena (Vicepresidenta).- </p>
<p id="s1">Señora Presidente, solicito que el proyecto de ley, boletín N° 15025-24, pase a la Comisión de Medio Ambiente.</p>
<p id="n1">-Efectuada la votación en forma económica, dio el siguiente resultado: por la afirmativa, 54 votos.</p>
<p id="n2">Bassaletti Riess, Enrique ; Becerra Peña, Valentina ; Beltrán Silva, Juan Carlos ; Bobadilla Muñoz, Sergio ; Bustos Leal, Daniel</p>
<p id="p2">La señora OSSANDÓN, doña Ximena (Vicepresidenta).- </p>
<p id="s2">Aprobado.</p>
<p id="p3">El señor MORENO.- </p>
<p id="s3">Buenos días, señora Presidenta. Muchas gracias.</p>
<p id="p4">El señor OLIVARES.- </p>
<p id="s4">Buenos d&iacute;as. Este proyecto debilita la protecci&oacute;n de los monumentos nacionales y por eso votar&eacute; en contra.</p>
<p id="p5">El señor DESCONOCIDO.- </p>
<p id="s5">Considero que la reforma es indispensable para las regiones del país.</p>
`;

const url = 'https://www.bcn.cl/laborparlamentaria/documento?id=710893';

describe('labor parlamentaria transcript', () => {
  it('accepts only a BCN session document url', () => {
    assert.equal(laborParlamentariaUrl(url).documentId, '710893');
    assert.throws(() => laborParlamentariaUrl('https://example.com/laborparlamentaria/documento?id=1'));
  });

  it('imports a catalog url only when that document is missing', () => {
    assert.deepEqual(sessionUrlsToImport([url], []), [url]);
    assert.deepEqual(sessionUrlsToImport([url], ['710893']), []);
  });

  it('reads the session and keeps each speech apart from the vote roll', () => {
    const parsed = parseLaborParlamentaria(camaraHtml, url);
    assert.equal(parsed.session.chamber, 'Cámara');
    assert.equal(parsed.session.date, '2026-08-18');
    assert.equal(parsed.session.number, '58');
    assert.equal(parsed.session.legislature, '374');
    assert.equal(parsed.session.documentId, '710893');
    const ossandon = parsed.turns.find((turn) => turn.surname === 'OSSANDÓN' && turn.heading);
    assert.equal(ossandon.heading, 'ENVÍO DE PROYECTOS A COMISIONES');
    assert.deepEqual(ossandon.bulletins, ['15025-24']);
    assert.match(ossandon.text, /solicito que el proyecto/);
    assert.doesNotMatch(ossandon.text, /Efectuada la votación|Bassaletti/);
    const olivares = parsed.turns.find((turn) => turn.surname === 'OLIVARES');
    assert.match(olivares.text, /votaré en contra/);
  });

  it('attributes a unique surname inside the chamber and leaves collisions open', () => {
    const camara = parseLaborParlamentaria(camaraHtml, url).session.chamber;
    assert.equal(matchSpeaker(roster, { surname: 'MORENO', given: '', role: '' }, camara).nombre, 'Benjamín Moreno Bascur');
    assert.equal(matchSpeaker(roster, { surname: 'MORENO', given: '', role: '' }, 'Senado').nombre, 'Pedro Moreno Soto');
    assert.equal(matchSpeaker(roster, { surname: 'CASTILLO', given: 'Nathalie', role: '' }, camara).nombre, 'Nathalie Castillo Rojas');
    assert.equal(matchSpeaker(roster, { surname: 'CASTILLO', given: '', role: '' }, camara), null);
    assert.equal(matchSpeaker(roster, { surname: 'DESCONOCIDO', given: '', role: '' }, camara), null);
    assert.equal(
      matchSpeaker(roster, { surname: 'PARRA', given: 'Andrea', role: '' }, camara).nombre,
      'Andrea Parra Sauterel',
    );
    assert.equal(matchSpeaker(roster, { surname: 'GALLEGUILLOS', given: '', role: 'Prosecretario suplente' }, camara), null);
  });

  it('drops greetings and procedural formulas before asking the model', () => {
    assert.equal(isPassingRemark('Aprobado.'), true);
    assert.equal(isPassingRemark('Buenos días, señora Presidenta. Muchas gracias.'), true);
    assert.equal(isPassingRemark('En el nombre de Dios y de la Patria, se abre la sesión.'), true);
    assert.equal(isPassingRemark('Tiene la palabra el diputado Benjamín Moreno.'), true);
    assert.equal(
      isPassingRemark('Señora Presidente, solicito que el proyecto de ley pase a la Comisión de Medio Ambiente.'),
      false,
    );
    assert.equal(
      isPassingRemark('Buenos días. Este proyecto debilita la protección de los monumentos nacionales y por eso votaré en contra.'),
      false,
    );
  });

  it('keeps a literal excerpt and ignores a paraphrase', () => {
    const speech = 'Buenos días. Este proyecto debilita la protección de los monumentos nacionales y por eso votaré en contra.';
    assert.equal(
      acceptedText(speech, {
        keep: true,
        excerpt: 'Este proyecto debilita la protección de los monumentos nacionales y por eso votaré en contra.',
      }),
      'Este proyecto debilita la protección de los monumentos nacionales y por eso votaré en contra.',
    );
    assert.equal(acceptedText(speech, { keep: true, excerpt: 'El diputado rechaza la idea de legislar.' }), speech);
    assert.equal(acceptedText(speech, { keep: false, excerpt: '' }), null);
    assert.throws(() => parseDecisions('no es json'));
  });

  it('asks Velum only about substantive turns and stores them on the speaker', async () => {
    const calls = [];
    const result = await reviewSessionTranscript({
      html: camaraHtml,
      url,
      roster,
      chat: async (messages) => {
        calls.push(messages.map((message) => message.content).join('\n'));
        return JSON.stringify({
          decisions: [
            { id: 'h1', keep: true, excerpt: '' },
            {
              id: 'p4',
              keep: true,
              excerpt: 'Este proyecto debilita la protección de los monumentos nacionales y por eso votaré en contra.',
            },
          ],
        });
      },
    });
    assert.equal(calls.length, 1);
    assert.match(calls[0], /solicito que el proyecto/);
    assert.match(calls[0], /votaré en contra/);
    assert.doesNotMatch(calls[0], /Aprobado/);
    assert.doesNotMatch(calls[0], /Muchas gracias/);
    assert.equal(result.statements.length, 2);
    const ossandon = result.statements.find((row) => row.nombre === 'Ximena Ossandón Irarrázabal');
    assert.equal(ossandon.session.documentId, '710893');
    assert.deepEqual(ossandon.bulletins, ['15025-24']);
    assert.match(ossandon.body, /boletín 15025-24/);
    assert.match(ossandon.body, /sesión 58/);
    const olivares = result.statements.find((row) => row.nombre === 'Javier Olivares Avendaño');
    assert.match(olivares.body, /votaré en contra/);
    assert.doesNotMatch(olivares.body, /Buenos días/);
    assert.equal(result.counts.passing, 2);
    assert.equal(result.counts.unmatched, 1);
    assert.equal(result.counts.kept, 2);
  });

  it('uses the senate roster when the cover says Senado', () => {
    const parsed = parseLaborParlamentaria(
      `<p>SENADO</p><p>Sesión 12ª, en miércoles 4 de marzo de 2026</p><p id="s">El señor MORENO.- </p><p>Votaré a favor porque el proyecto reconoce la deuda con las regiones.</p>`,
      'https://www.bcn.cl/laborparlamentaria/documento?id=80',
    );
    assert.equal(parsed.session.chamber, 'Senado');
    assert.equal(parsed.session.date, '2026-03-04');
    assert.equal(matchSpeaker(roster, parsed.turns[0], 'Senado').nombre, 'Pedro Moreno Soto');
  });

  it('reads a given name written in parentheses', () => {
    const parsed = parseLaborParlamentaria(
      `<p>CÁMARA DE DIPUTADOS</p><p>Sesión 1ª, en lunes 2 de marzo de 2026</p><p id="p">La señora PARRA (doña Andrea).- </p><p>La ley de seguridad municipal fue un avance, pero dejó sin financiamiento a los municipios rurales.</p>`,
      'https://www.bcn.cl/laborparlamentaria/documento?id=81',
    );
    assert.equal(parsed.turns[0].given, 'Andrea');
    assert.equal(parsed.turns[0].role, '');
    assert.equal(matchSpeaker(roster, parsed.turns[0], 'Cámara').nombre, 'Andrea Parra Sauterel');
  });
});
