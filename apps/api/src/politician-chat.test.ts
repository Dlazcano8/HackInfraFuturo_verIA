import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { politicianMentions } from './politician-chat.js';

const meza = { id: 'meza', nombre: 'José Carlos Meza Pereira' };
const kast = { id: 'kast', nombre: 'José Antonio Kast Rist', externalIds: { rol: 'presidente' } };
const otherKast = {
  id: 'other-kast',
  nombre: 'José Antonio Kast Adriasola',
  externalIds: { rol: 'diputado' },
};
const otherMeza = { id: 'other', nombre: 'Daniel Meza Contreras' };

describe('politician mentions', () => {
  it('matches familiar names and punctuation without confusing shared given names', () => {
    assert.deepEqual(
      politicianMentions('¿Qué dijo José Carlos Meza sobre Kast?', [meza, kast, otherMeza]),
      {
        ids: ['meza', 'kast'],
        ambiguous: [],
      },
    );
    assert.deepEqual(politicianMentions(
      '¿Qué aprobación tiene el presidente José Antonio Kast según Cadem?',
      [kast, otherKast],
    ), { ids: ['kast'], ambiguous: [] });
    assert.deepEqual(politicianMentions('¿Y Kast?', [meza, kast]), {
      ids: ['kast'],
      ambiguous: [],
    });
  });

  it('keeps a shared surname ambiguous unless the text identifies the person', () => {
    assert.deepEqual(politicianMentions('¿Qué dijo Meza?', [meza, otherMeza]), {
      ids: [],
      ambiguous: [{ text: 'Meza', ids: ['meza', 'other'] }],
    });
    assert.deepEqual(politicianMentions('¿Qué dijo Daniel Meza?', [meza, otherMeza]), {
      ids: ['other'],
      ambiguous: [],
    });
  });

  it('resolves a shared surname using the role or a single candidate already in context', () => {
    assert.deepEqual(politicianMentions('¿Qué dijo el presidente Kast?', [kast, otherKast]), {
      ids: ['kast'],
      ambiguous: [],
    });
    assert.deepEqual(politicianMentions('¿Y Kast?', [kast, otherKast], [kast.id]), {
      ids: ['kast'],
      ambiguous: [],
    });
    assert.deepEqual(
      politicianMentions('¿Qué dijo Kast Adriasola?', [kast, otherKast], [kast.id]),
      {
        ids: ['other-kast'],
        ambiguous: [],
      },
    );
  });
});
