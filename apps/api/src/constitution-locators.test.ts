import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constitutionSourceIds } from '@veria/db';

test('pins the first constitution article when the question says primer artículo', () => {
  assert.deepEqual(constitutionSourceIds('¿Cuál es el primer artículo de la constitución?'), ['cpr-art-1']);
  assert.deepEqual(constitutionSourceIds('artículo primero'), ['cpr-art-1']);
});

test('pins an article numeral and a bis article', () => {
  assert.deepEqual(constitutionSourceIds('qué dice el artículo 19 Nº 11'), ['cpr-art-19-11']);
  assert.deepEqual(constitutionSourceIds('artículo 19 número 11'), ['cpr-art-19-11']);
  assert.deepEqual(constitutionSourceIds('artículo 86 bis'), ['cpr-art-86-bis']);
});

test('pins a transitory provision by ordinal', () => {
  assert.deepEqual(constitutionSourceIds('disposición transitoria quincuagésima'), ['cpr-dt-50']);
  assert.deepEqual(constitutionSourceIds('disposición transitoria cuadragésima tercera'), ['cpr-dt-43']);
  assert.deepEqual(constitutionSourceIds('primera disposición transitoria'), ['cpr-dt-01']);
});

test('pins a named law article instead of the constitution', () => {
  assert.deepEqual(constitutionSourceIds('artículo 1 de la ley 21.561'), ['ley-21561-art-1']);
  assert.deepEqual(constitutionSourceIds('ley 20.285 artículo 10'), ['ley-20285-art-10']);
  assert.deepEqual(constitutionSourceIds('ley 18.603 artículo 5'), ['ley-18603-art-5']);
  assert.deepEqual(constitutionSourceIds('20.880 artículo 4'), ['ley-20880-art-4']);
  assert.deepEqual(constitutionSourceIds('artículo primero transitorio de la ley 21.561'), ['ley-21561-dt-01']);
  assert.deepEqual(constitutionSourceIds('artículo segundo de la ley 20.285'), [
    'ley-20285-art-2',
    'ley-20285-art-segundo',
  ]);
});

test('returns every numeral of article 19 and ignores unrelated wording', () => {
  const ids = constitutionSourceIds('artículo 19 de la constitución');
  assert.equal(ids.length, 26);
  assert.equal(ids[0], 'cpr-art-19-1');
  assert.equal(ids[25], 'cpr-art-19-26');
  assert.deepEqual(constitutionSourceIds('la primera vez que habló'), []);
  assert.deepEqual(constitutionSourceIds('artículo primero transitorio de la ley 21561'), ['ley-21561-dt-01']);
});
