/** Small HTTP helpers shared by the Wikimedia and official-site clients. */

export type BodyRes = {
  body?: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null;
  arrayBuffer?(): Promise<ArrayBuffer>;
  text?(): Promise<string>;
};

/** Body bytes, at most `max` held in memory (stream cancelled past the cap). */
export async function readCappedBytes(res: BodyRes, max: number): Promise<{ bytes: Buffer; over: boolean }> {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const b = res.arrayBuffer ? Buffer.from(await res.arrayBuffer()) : Buffer.from((await res.text?.()) ?? '', 'utf8');
    return b.length > max ? { bytes: Buffer.alloc(0), over: true } : { bytes: b, over: false };
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return { bytes: Buffer.alloc(0), over: true };
    }
    chunks.push(value);
  }
  return { bytes: Buffer.concat(chunks), over: false };
}

