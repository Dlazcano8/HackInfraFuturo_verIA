import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBoxParser, pushBytes } from './fmp4.js';

function box(type: string, payload = new Uint8Array()): Uint8Array {
  const out = new Uint8Array(8 + payload.length);
  const size = out.length;
  out[0] = (size >>> 24) & 0xff;
  out[1] = (size >>> 16) & 0xff;
  out[2] = (size >>> 8) & 0xff;
  out[3] = size & 0xff;
  out.set(new TextEncoder().encode(type), 4);
  out.set(payload, 8);
  return out;
}

describe('fragmented mp4 parser', () => {
  it('holds an incomplete box and emits init plus media once mdat arrives', () => {
    const parser = createBoxParser();
    const ftyp = box('ftyp', new Uint8Array([1, 2]));
    const moov = box('moov', new Uint8Array([3]));
    const sidx = box('sidx', new Uint8Array([9]));
    const moof = box('moof', new Uint8Array([4]));
    const mdat = box('mdat', new Uint8Array([5, 6]));
    const stream = new Uint8Array(ftyp.length + moov.length + sidx.length + moof.length + mdat.length);
    let offset = 0;
    for (const part of [ftyp, moov, sidx, moof, mdat]) {
      stream.set(part, offset);
      offset += part.length;
    }

    const head = pushBytes(parser, stream.slice(0, ftyp.length + 3));
    assert.deepEqual(head, []);

    const tail = pushBytes(parser, stream.slice(ftyp.length + 3), true);
    assert.equal(tail.length, 2);
    assert.equal(tail[0]?.kind, 'init');
    assert.equal(tail[1]?.kind, 'media');
    assert.equal(tail[0]?.data.length, ftyp.length + moov.length);
    assert.equal(tail[1]?.data.length, moof.length + mdat.length);
  });
});
