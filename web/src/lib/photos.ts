import { useEffect, useState } from 'react';
import { api } from './api';

/** Small in-memory LRU of photo blobs (photos are immutable by id). */
const MAX = 60;
const blobs = new Map<string, Blob>();
const inflight = new Map<string, Promise<Blob>>();

function remember(id: string, b: Blob) {
  blobs.delete(id);
  blobs.set(id, b);
  while (blobs.size > MAX) {
    const first = blobs.keys().next().value as string;
    blobs.delete(first);
  }
}

export function loadPhotoBlob(id: string): Promise<Blob> {
  const hit = blobs.get(id);
  if (hit) {
    remember(id, hit);
    return Promise.resolve(hit);
  }
  let p = inflight.get(id);
  if (!p) {
    p = api.photoBlob(id).then((b) => {
      remember(id, b);
      return b;
    });
    p.finally(() => inflight.delete(id)).catch(() => undefined);
    inflight.set(id, p);
  }
  return p;
}

export function forgetPhoto(id: string) {
  blobs.delete(id);
}

/** Drop every cached photo (on sign-out, so the next account never sees them). */
export function clearPhotoCache() {
  blobs.clear();
  inflight.clear();
}

/** Returns an object URL for an authenticated photo; revoked on unmount / id change. */
export function usePhotoUrl(id: string | null | undefined): { url: string | null; failed: boolean } {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false });
  useEffect(() => {
    if (!id) {
      setState({ url: null, failed: false });
      return;
    }
    let alive = true;
    let url: string | null = null;
    setState({ url: null, failed: false });
    loadPhotoBlob(id)
      .then((b) => {
        if (!alive) return;
        url = URL.createObjectURL(b);
        setState({ url, failed: false });
      })
      .catch(() => alive && setState({ url: null, failed: true }));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return state;
}

/** Downscale to ≤1600px longest side, JPEG q0.85. */
export async function downscaleImage(file: File, maxSide = 1600, quality = 0.85): Promise<Blob> {
  let source: ImageBitmap | HTMLImageElement;
  let w: number;
  let h: number;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    source = bmp;
    w = bmp.width;
    h = bmp.height;
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      source = img;
      w = img.naturalWidth;
      h = img.naturalHeight;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(source, 0, 0, cw, ch);
  if ('close' in source) source.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('Không xử lý được ảnh này.');
  return blob;
}
