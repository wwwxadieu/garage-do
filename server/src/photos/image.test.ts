import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sniffMime, imageSize } from './image.js';
import { TINY_PNG, TINY_JPEG } from './fixtures.js';

test('png sniff + size', () => {
  assert.equal(sniffMime(TINY_PNG), 'image/png');
  assert.deepEqual(imageSize(TINY_PNG, 'image/png'), { width: 1, height: 1 });
});

test('jpeg sniff + size', () => {
  assert.equal(sniffMime(TINY_JPEG), 'image/jpeg');
  assert.deepEqual(imageSize(TINY_JPEG, 'image/jpeg'), { width: 1, height: 1 });
});

test('webp sniff + VP8X size', () => {
  const b = Buffer.alloc(30);
  b.write('RIFF', 0, 'ascii');
  b.write('WEBP', 8, 'ascii');
  b.write('VP8X', 12, 'ascii');
  b.writeUIntLE(799, 24, 3);
  b.writeUIntLE(599, 27, 3);
  assert.equal(sniffMime(b), 'image/webp');
  assert.deepEqual(imageSize(b, 'image/webp'), { width: 800, height: 600 });
});

test('rejects non-images', () => {
  assert.equal(sniffMime(Buffer.from('GIF89a......')), null);
  assert.equal(sniffMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  assert.equal(sniffMime(Buffer.alloc(0)), null);
});
