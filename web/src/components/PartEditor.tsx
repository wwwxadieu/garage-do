import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, errMsg } from '../lib/api';
import { CATEGORIES, parsePrice, PART_STATUS_LABEL, thousands } from '../lib/format';
import { downscaleImage, forgetPhoto } from '../lib/photos';
import type { Part, PartInput, PartStatus, Photo } from '../lib/types';
import { IconCamera, IconTrash } from './Icons';
import { AuthImage, ErrorBox, Modal } from './ui';

const STATUSES: PartStatus[] = ['planned', 'bought', 'installed'];

export function PartEditor({
  open, onClose, part, noteId, subtitle, shops, existingPhoto, onSaved, onDelete,
}: {
  open: boolean;
  onClose: () => void;
  part: Part | null;
  noteId: string;
  subtitle: string;
  shops: string[];
  existingPhoto: Photo | null;
  onSaved: (p: Part) => void;
  onDelete?: (p: Part) => void;
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('other');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [shop, setShop] = useState('');
  const [link, setLink] = useState('');
  const [status, setStatus] = useState<PartStatus>('planned');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(part?.name ?? '');
    setCategory(part?.category ?? 'other');
    setPrice(part && part.price > 0 ? thousands(part.price) : '');
    setQuantity(String(part?.quantity ?? 1));
    setShop(part?.shop ?? '');
    setLink(part?.link ?? '');
    setStatus(part?.status ?? 'planned');
    setNote(part?.note ?? '');
    setFile(null);
    setRemovePhoto(false);
    setError(null);
  }, [open, part]);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const shopSuggestions = useMemo(() => {
    const q = shop.trim().toLowerCase();
    return shops.filter((s) => s.toLowerCase() !== q && (!q || s.toLowerCase().includes(q))).slice(0, 6);
  }, [shops, shop]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    const n = name.trim();
    if (!n) return setError('Nhập tên món.');
    const p = parsePrice(price);
    if (p === null) return setError('Giá không hợp lệ. VD: 350000, 350k, 1tr2.');
    const q = parseInt(quantity, 10);
    if (!Number.isFinite(q) || q < 1 || q > 9999) return setError('Số lượng từ 1 đến 9999.');
    const l = link.trim();
    const body: PartInput = {
      name: n,
      category,
      price: p,
      quantity: q,
      shop: shop.trim() || null,
      link: l ? (/^https?:\/\//i.test(l) ? l : `https://${l}`) : null,
      status,
      note: note.trim() || null,
    };
    setBusy(true);
    try {
      const saved = part ? await api.updatePart(part.id, body) : await api.createPart(noteId, body);
      if (removePhoto && existingPhoto && !file) {
        await api.deletePhoto(existingPhoto.id).catch(() => undefined);
        forgetPhoto(existingPhoto.id);
      }
      if (file) {
        try {
          const blob = await downscaleImage(file);
          await api.uploadPhoto(blob, 'part', { partId: saved.id });
          if (existingPhoto) {
            await api.deletePhoto(existingPhoto.id).catch(() => undefined);
            forgetPhoto(existingPhoto.id);
          }
        } catch (err) {
          setError('Đã lưu món, nhưng tải ảnh lên lỗi: ' + errMsg(err));
          onSaved(saved);
          setBusy(false);
          return;
        }
      }
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  const showExisting = existingPhoto && !removePhoto && !file;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={part ? 'SỬA MÓN ĐỒ' : 'THÊM MÓN VÀO GHI CHÚ'}
      subtitle={subtitle}
      footer={
        <div className="editor-foot">
          {part && onDelete && (
            <button type="button" className="btn btn-ghost danger-text" onClick={() => onDelete(part)}>
              <IconTrash size={18} />
              Xoá món
            </button>
          )}
          <button type="submit" form="part-form" className="btn btn-primary btn-xl grow" disabled={busy}>
            {busy ? 'ĐANG LƯU…' : 'LƯU MÓN ĐỒ'}
          </button>
        </div>
      }
    >
      <form id="part-form" className="stack gap-l" onSubmit={submit} noValidate>
        <label className="field">
          Tên món
          <input data-autofocus type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Đĩa trước 267mm + heo 4 piston" maxLength={200} />
        </label>

        <fieldset className="field-set">
          <legend>Hạng mục</legend>
          <div className="chips">
            {CATEGORIES.map((c) => (
              <button key={c.key} type="button" className={`chip${category === c.key ? ' on' : ''}`} aria-pressed={category === c.key} onClick={() => setCategory(c.key)}>
                {c.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid-2">
          <label className="field">
            Giá (đ)
            <input
              type="text"
              inputMode="numeric"
              className="mono-input"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              onBlur={() => {
                const v = parsePrice(price);
                if (v !== null && v > 0) setPrice(thousands(v));
              }}
              placeholder="Bạn tự nhập"
            />
          </label>
          <label className="field">
            Số lượng
            <input type="number" min={1} max={9999} className="mono-input" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </label>
        </div>

        <div className="stack gap-s">
          <label className="field">
            Shop
            <input type="text" value={shop} onChange={(e) => setShop(e.target.value)} placeholder="Tên shop, tiệm hoặc người bán" maxLength={120} />
          </label>
          {shopSuggestions.length > 0 && (
            <div className="row wrap gap-xs align-center">
              <span className="muted xsmall">Shop bạn đã ghi:</span>
              {shopSuggestions.map((s) => (
                <button key={s} type="button" className="chip-suggest" onClick={() => setShop(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        <label className="field">
          Link mua
          <input type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Dán link Shopee, Lazada, Facebook…" maxLength={2000} />
        </label>

        <fieldset className="field-set">
          <legend>Trạng thái</legend>
          <div className="grid-3">
            {STATUSES.map((s) => (
              <button key={s} type="button" className={`status-opt s-${s}${status === s ? ' on' : ''}`} aria-pressed={status === s} onClick={() => setStatus(s)}>
                {PART_STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="field">
          Ghi chú thêm
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Size, mã hàng, bảo hành, thợ lắp…" maxLength={2000} />
        </label>

        <fieldset className="field-set">
          <legend>Ảnh món đồ / hoá đơn</legend>
          <div className="row gap-s">
            {preview && (
              <div className="thumb">
                <img src={preview} alt="Ảnh mới chọn" />
                <button type="button" className="thumb-x" aria-label="Bỏ ảnh mới chọn" onClick={() => setFile(null)}>
                  <IconTrash size={16} />
                </button>
              </div>
            )}
            {showExisting && (
              <div className="thumb">
                <AuthImage id={existingPhoto.id} alt={`Ảnh ${name}`} />
                <button type="button" className="thumb-x" aria-label="Xoá ảnh món đồ" onClick={() => setRemovePhoto(true)}>
                  <IconTrash size={16} />
                </button>
              </div>
            )}
            <label className="thumb-add">
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setFile(f);
                  e.target.value = '';
                }}
              />
              <IconCamera size={24} />
              <span className="sr-only">{showExisting || preview ? 'Đổi ảnh' : 'Thêm ảnh'}</span>
            </label>
          </div>
        </fieldset>

        {error && <ErrorBox message={error} />}
      </form>
    </Modal>
  );
}
