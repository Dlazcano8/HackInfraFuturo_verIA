import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fetchFileTableRows, listFileTableTotals } from './dev-files.js';

describe('dev-files (data/processed fallback)', () => {
  it('lists tables with seed totals', async () => {
    const tables = await listFileTableTotals();
    const byName = Object.fromEntries(tables.map((t) => [t.name, t.total]));
    assert.ok((byName.kbs ?? 0) >= 1);
    assert.ok((byName.sources ?? 0) >= 1);
    assert.ok((byName.persons ?? 0) >= 1);
    assert.equal(byName.source_chunks, 0);
  });

  it('paginates rows', async () => {
    const page = await fetchFileTableRows('sources', 1, 0);
    assert.ok(page.total >= 1);
    assert.equal(page.rows.length, 1);
    const next = await fetchFileTableRows('sources', 1, 1);
    assert.equal(next.rows.length, Math.min(1, Math.max(0, page.total - 1)));
  });
});
