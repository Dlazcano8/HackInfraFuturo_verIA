import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchOfficialEvidence } from './firecrawl.js';

test('extracts at most two official pages and normalizes source URLs', async () => {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body));
    if (url.endsWith('/search')) {
      assert.match(body.query, /Persona de Prueba.*renunciar/);
      assert.doesNotMatch(body.query, /nunca/);
      assert.ok(body.includeDomains.includes('camara.cl'));
      return Response.json({
        success: true,
        data: {
          web: [
            { url: 'https://camara.cl.example.org/falso' },
            { url: 'https://www.camara.cl/sesiones/2?utm_source=feed' },
            { url: 'https://www.camara.cl/sesiones/2' },
            { url: 'https://www.senado.cl/sesion/5' },
            { url: 'https://www.gob.cl/presidencia/' },
          ],
        },
      });
    }
    calls.push(body.url);
    return Response.json({
      success: true,
      data: {
        markdown:
          'En el registro oficial de la sesión, Persona de Prueba explicó su decisión de renunciar al cargo al finalizar el mes.',
        metadata: {
          title: 'Registro oficial de la sesión',
          url: body.url.includes('senado.cl')
            ? 'https://publicidad.example.com/redireccion'
            : body.url,
          publishedTime: '2025-06-10',
        },
      },
    });
  };
  const claim = {
    sentence: 'Yo nunca he dicho que iba a renunciar.',
    speakerName: 'Persona de Prueba',
    pastSpeech: true,
  };
  const sources = await searchOfficialEvidence('test-key', claim, fetcher);
  assert.deepEqual(calls, ['https://www.camara.cl/sesiones/2', 'https://www.senado.cl/sesion/5']);
  assert.equal(sources.length, 1);
  assert.equal(sources[0]?.kind, 'chamber_session');
  assert.equal(sources[0]?.publishedAt?.toISOString(), '2025-06-10T00:00:00.000Z');
  assert.match(sources[0]?.content ?? '', /explicó su decisión/);
  const repeated = await searchOfficialEvidence('test-key', claim, fetcher);
  assert.equal(repeated[0]?.sourceId, sources[0]?.sourceId);
});
