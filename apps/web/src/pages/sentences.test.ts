import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { noteCommit, notePartial, readySentences, splitSentences, type LiveTranscript } from './sentences.js';

const empty: LiveTranscript = { lines: [], partial: '', segment: [], held: [], committed: '' };

describe('splitSentences', () => {
  it('keeps one unpunctuated commit as a single sentence', () => {
    assert.deepEqual(splitSentences('el presupuesto subió un diez por ciento'), [
      'el presupuesto subió un diez por ciento',
    ]);
  });

  it('splits on sentence punctuation and keeps abbreviations intact', () => {
    assert.deepEqual(splitSentences('Sr. Pérez dijo que subió. Después bajó.'), [
      'Sr. Pérez dijo que subió.',
      'Después bajó.',
    ]);
  });

  it('returns nothing for blank text', () => {
    assert.deepEqual(splitSentences('   '), []);
  });

  it('keeps each closed line when the commit has no punctuation', () => {
    assert.deepEqual(splitSentences('Hola, soy el Diego.\nEso sigue abierto'), [
      'Hola, soy el Diego.',
      'Eso sigue abierto',
    ]);
  });
});

describe('readySentences', () => {
  it('releases a finished sentence and keeps the live tail', () => {
    assert.deepEqual(readySentences('Hola, soy el Diego. Mañana seguimos'), {
      ready: ['Hola, soy el Diego.'],
      rest: 'Mañana seguimos',
    });
  });

  it('does not cut an abbreviation', () => {
    assert.deepEqual(readySentences('Sr. Pérez dijo que sí. Luego'), {
      ready: ['Sr. Pérez dijo que sí.'],
      rest: 'Luego',
    });
  });

  it('treats a line break as a closed sentence', () => {
    assert.deepEqual(readySentences('Hola, soy el Diego.\nMañana'), {
      ready: ['Hola, soy el Diego.'],
      rest: 'Mañana',
    });
  });

  it('holds an unfinished line', () => {
    assert.deepEqual(readySentences('todavía estoy hablando'), {
      ready: [],
      rest: 'todavía estoy hablando',
    });
  });
});

describe('live transcript', () => {
  it('waits until a sentence stays put and the speaker continues', () => {
    const first = notePartial(empty, 'Hola, soy el Diego. Mañana redujimos');
    assert.deepEqual(first.fresh, []);
    assert.equal(first.state.partial, 'Hola, soy el Diego. Mañana redujimos');

    const second = notePartial(first.state, 'Hola, soy el Diego. Mañana redujimos la Isapre');
    assert.deepEqual(second.fresh, ['Hola, soy el Diego.']);
    assert.equal(second.state.partial, 'Mañana redujimos la Isapre');

    const closed = notePartial(second.state, 'Hola, soy el Diego. Mañana redujimos la Isapre.');
    assert.deepEqual(closed.fresh, []);

    const continued = notePartial(closed.state, 'Hola, soy el Diego. Mañana redujimos la Isapre. Y sigue');
    assert.deepEqual(continued.fresh, ['Mañana redujimos la Isapre.']);
    assert.equal(continued.state.partial, 'Y sigue');
  });

  it('drops a partial that the next update rewrites', () => {
    const first = notePartial(empty, 'Yo soy el encargado de, de .');
    const rewritten = notePartial(first.state, 'Yo soy el encargado de, de mi selección.');
    assert.deepEqual(first.fresh, []);
    assert.deepEqual(rewritten.fresh, []);

    const committed = noteCommit(rewritten.state, 'Yo soy el encargado de envíos y selección.');
    assert.deepEqual(committed.fresh, ['Yo soy el encargado de envíos y selección.']);
  });

  it('does not screen the same sentence again when the turn commits', () => {
    const live = notePartial(empty, 'Hola, soy el Diego. Eso');
    const grown = notePartial(live.state, 'Hola, soy el Diego. Eso sigue');
    const committed = noteCommit(grown.state, 'Hola, soy el Diego. Eso sigue');
    assert.deepEqual(grown.fresh, ['Hola, soy el Diego.']);
    assert.deepEqual(committed.fresh, ['Eso sigue']);
    assert.deepEqual(committed.state.segment, []);

    const replay = notePartial(committed.state, 'Hola, soy el Diego. Eso sigue');
    assert.deepEqual(replay.fresh, []);
  });

  it('collapses a sentence the recognizer split early and then rephrased', () => {
    const cut = 'Eh, en la Convención se prohibió la bandera cristiana evangélica.';
    const tail = 'Y se discriminó.';
    const joined = 'Eh, en la Convención se prohibió la bandera cristiana evangélica y se discriminó.';
    const comma = 'Eh, en la Convención se prohibió la bandera cristiana evangélica, y se discriminó.';

    const held = notePartial(empty, cut);
    assert.deepEqual(held.fresh, []);

    const split = notePartial(held.state, `${cut} ${tail}`);
    assert.deepEqual(split.fresh, [cut]);

    const committed = noteCommit(split.state, `${cut} ${tail}`);
    assert.deepEqual(committed.fresh, [tail]);
    assert.deepEqual(committed.state.lines, [cut, tail]);

    const growing = notePartial(committed.state, `${joined} Y yo creo que siguen`);
    assert.deepEqual(growing.fresh, []);

    const revised = notePartial(growing.state, `${joined} Y yo creo que siguen todas`);
    assert.deepEqual(revised.fresh, []);
    assert.deepEqual(revised.removed, [1]);
    assert.deepEqual(revised.state.lines, [joined]);
    assert.equal(revised.state.partial, 'Y yo creo que siguen todas');

    const edited = noteCommit(revised.state, comma);
    assert.deepEqual(edited.fresh, []);
    assert.deepEqual(edited.removed, []);
    assert.deepEqual(edited.state.lines, [comma]);

    const again = noteCommit(edited.state, comma);
    assert.deepEqual(again.fresh, []);
    assert.deepEqual(again.state.lines, [comma]);
  });

  it('holds a sentence that only repeats the previous commit until the next one closes', () => {
    const committed = noteCommit(empty, 'Hola, soy el Diego.');
    const next = notePartial(committed.state, 'Hola, soy el Diego. Otra frase cerrada.');
    assert.deepEqual(next.fresh, []);

    const done = noteCommit(next.state, 'Otra frase cerrada.');
    assert.deepEqual(done.fresh, ['Otra frase cerrada.']);
  });
});
