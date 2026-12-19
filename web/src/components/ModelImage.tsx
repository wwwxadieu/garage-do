/**
 * v1.6 — "Ảnh mẫu do thành viên đặt": any member can set a sample photo for a catalog model that has
 * no image; everyone then sees it. Shared pieces for AddBike (list + hero) and the Garage cards.
 */
import { useCallback, useState } from 'react';
import { api, errMsg } from '../lib/api';
import { downscaleImage } from '../lib/photos';
import type { BikeModel } from '../lib/types';
import { IconCamera } from './Icons';
import { useToast } from './Toast';
import { ConfirmDialog } from './ui';

export const MAX_MODEL_IMAGE_BYTES = 10 * 1024 * 1024;

export const modelHasImage = (m: { imageApiUrl?: string | null; imageUrl?: string | null } | null | undefined) =>
  !!(m && (m.imageApiUrl || m.imageUrl));

/** Opens the system picker (gallery or camera on phones). Must be called from a click handler. */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.style.display = 'none';
    const done = (f: File | null) => {
      inp.remove();
      resolve(f);
    };
    inp.addEventListener('change', () => done(inp.files?.[0] ?? null));
    inp.addEventListener('cancel', () => done(null));
    document.body.appendChild(inp);
    inp.click();
  });
}

/**
 * Compress on the phone before sending (≤ 1600 px JPEG ≈ 200–500 KB instead of a 3–8 MB camera file):
 * faster upload on mobile data, and EXIF (GPS) is already dropped by the canvas. The server strips
 * metadata again and stores WebP. If the browser cannot decode the file (e.g. HEIC outside Safari),
 * the original is sent as-is (server limit 10 MB).
 */
async function prepare(file: File): Promise<Blob> {
  try {
    const small = await downscaleImage(file, 1600, 0.85);
    return small.size < file.size || file.size > MAX_MODEL_IMAGE_BYTES ? small : file;
  } catch {
    if (file.size > MAX_MODEL_IMAGE_BYTES) throw new Error('Ảnh quá lớn (tối đa 10 MB).');
    return file;
  }
}

export interface ModelImageState {
  /** Model id being uploaded/removed, and upload progress 0–100. */
  busyId: string | null;
  pct: number;
}

/**
 * Upload / remove a member photo, with progress, toasts and a confirm dialog for "Gỡ ảnh".
 * `onChanged` receives the fresh model DTO from the server (so the image appears immediately).
 */
export function useModelImage(onChanged: (m: BikeModel) => void) {
  const toast = useToast();
  const [state, setState] = useState<ModelImageState>({ busyId: null, pct: 0 });
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);

  const upload = useCallback(
    (modelId: string) => {
      // Picker first, synchronously inside the click.
      void pickImageFile().then(async (file) => {
        if (!file) return;
        setState({ busyId: modelId, pct: 0 });
        try {
          const blob = await prepare(file);
          const m = await api.uploadModelImage(modelId, blob, (pct) => setState({ busyId: modelId, pct }));
          onChanged(m);
          toast('Đã đặt ảnh mẫu · mọi thành viên sẽ thấy ảnh này');
        } catch (e) {
          toast(errMsg(e));
        } finally {
          setState({ busyId: null, pct: 0 });
        }
      });
    },
    [onChanged, toast],
  );

  const remove = async () => {
    if (!removing) return;
    const { id } = removing;
    setState({ busyId: id, pct: 0 });
    try {
      const m = await api.removeModelImage(id);
      onChanged(m);
      toast('Đã gỡ ảnh mẫu');
      setRemoving(null);
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setState({ busyId: null, pct: 0 });
    }
  };

  const dialog = (
    <ConfirmDialog
      open={!!removing}
      title="Gỡ ảnh mẫu?"
      message={`Ảnh bạn đặt cho ${removing?.name ?? 'mẫu xe này'} sẽ bị gỡ với mọi thành viên. Bạn có thể đặt ảnh khác sau.`}
      confirmLabel="Gỡ ảnh"
      danger
      busy={!!state.busyId}
      onConfirm={remove}
      onCancel={() => setRemoving(null)}
    />
  );

  return {
    ...state,
    upload,
    askRemove: (id: string, name: string) => setRemoving({ id, name }),
    dialog,
  };
}

/** Dashed "+ Ảnh mẫu" tile placed over a model thumbnail (sibling of the row button, not nested). */
export function SampleThumbButton({ name, busy, pct, onClick }: { name: string; busy: boolean; pct: number; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`sample-thumb-btn${busy ? ' busy' : ''}`}
      onClick={onClick}
      disabled={busy}
      aria-label={`Thêm ảnh mẫu cho ${name}`}
      title="Thêm ảnh mẫu"
    >
      {busy ? (
        <span className="mono">{pct}%</span>
      ) : (
        <>
          <IconCamera size={16} />
          <span>Ảnh mẫu</span>
        </>
      )}
    </button>
  );
}

/** Progress bar shown while uploading. */
export function UploadBar({ pct }: { pct: number }) {
  return (
    <span className="upload-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Đang tải ảnh">
      <span style={{ width: `${Math.max(4, pct)}%` }} />
    </span>
  );
}

/** "Ảnh thành viên · Tên" + "Gỡ ảnh" when I set it. */
export function MemberCredit({ credit, mine, onRemove }: { credit: string | null | undefined; mine?: boolean; onRemove?: () => void }) {
  return (
    <span className="member-credit">
      <span>{credit || 'Ảnh thành viên'}</span>
      {mine && onRemove && (
        <>
          <span aria-hidden="true"> · </span>
          <button type="button" className="btn-link credit-remove" onClick={onRemove}>
            Gỡ ảnh
          </button>
        </>
      )}
    </span>
  );
}
