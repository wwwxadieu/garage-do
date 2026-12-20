import { FEATURES } from '../lib/features';
import { useCallback, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errMsg } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useGarage } from '../lib/garage';
import { bikeLabel, moneyShort, styleOf } from '../lib/format';
import { downscaleImage, forgetPhoto } from '../lib/photos';
import { useNotes } from '../lib/useNotes';
import type { Bike, BikeStyle } from '../lib/types';
import { ExtImage, StyleChips, StyleModal, StyleTag } from '../components/BikeStyle';
import { BikeArt, IconCamera, IconMore, IconPlus, IconSettings } from '../components/Icons';
import { NoteDetail } from '../components/NoteDetail';
import { useToast } from '../components/Toast';
import { MemberCredit, UploadBar, useModelImage } from '../components/ModelImage';
import { BikeStatusBadge, BikeStatusModal, type BikeStatusPatch } from '../components/BikeStatus';
import { BIKE_FILTER_LABEL, BIKE_STATUSES, bikeStatusOf } from '../lib/bikes';
import { AuthImage, Avatar, ConfirmDialog, EmptyBox, ErrorBox, Legend, Menu, NoteCard, Spinner, useIsWide } from '../components/ui';

export default function GaragePage() {
  const { user } = useAuth();
  const {
    bikes, bikesError, stats, selectedBikeId, selectBike, reloadBikes, bumpNotes, reloadStats,
    visibleBikes, ownedStyles, styleFilter, setStyleFilter,
    statusFilter, setStatusFilter, statusCounts, hasStatusFilter,
  } = useGarage();
  const { notes, error, retry } = useNotes(selectedBikeId);
  const wide = useIsWide();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Bike | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [restyling, setRestyling] = useState<Bike | null>(null);
  const [busyStyle, setBusyStyle] = useState(false);
  const [statusOf, setStatusOf] = useState<Bike | null>(null);
  const [busyStatus, setBusyStatus] = useState(false);

  const bike = bikes?.find((b) => b.id === selectedBikeId) ?? null;

  // v1.6 member sample photos: after a change, reload bikes (all cards on that model update).
  const onModelChanged = useCallback(() => void reloadBikes(), [reloadBikes]);
  const sample = useModelImage(onModelChanged);
  const [usingPhoto, setUsingPhoto] = useState<string | null>(null);
  const useCoverAsSample = async (b: Bike) => {
    if (!b.coverPhotoId) return;
    setUsingPhoto(b.id);
    try {
      await api.useBikePhotoAsModelImage(b.id, b.coverPhotoId);
      await reloadBikes();
      toast('Đã dùng ảnh xe làm ảnh mẫu · mọi thành viên sẽ thấy ảnh này');
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setUsingPhoto(null);
    }
  };
  const modelLabel = (b: Bike) => `${b.brandName} ${b.modelName}`;
  /** Linked catalog model without any image (member photo possible). */
  const modelNoImage = (b: Bike) => !!b.modelId && !b.modelImageApiUrl && !b.modelImageUrl;
  const paramNote = params.get('note');
  const selectedNoteId = wide && notes && notes.length ? (notes.some((n) => n.id === paramNote) ? paramNote : notes[0].id) : null;

  const openNote = (id: string) => {
    if (wide) setParams({ note: id }, { replace: true });
    else navigate(`/ghi-chu/${id}`);
  };

  const createNote = async () => {
    if (!selectedBikeId) {
      navigate('/them-xe');
      return;
    }
    setCreating(true);
    try {
      const n = await api.createNote(selectedBikeId, 'Ghi chú mới');
      bumpNotes();
      reloadBikes();
      openNote(n.id);
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setCreating(false);
    }
  };

  const setCover = async (b: Bike, file: File) => {
    try {
      const blob = await downscaleImage(file);
      const old = b.coverPhotoId;
      await api.uploadPhoto(blob, 'bike', { bikeId: b.id });
      if (old) forgetPhoto(old);
      await reloadBikes();
      toast('Đã đổi ảnh xe');
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const saveStyle = async (style: BikeStyle) => {
    if (!restyling) return;
    setBusyStyle(true);
    try {
      await api.setBikeStyle(restyling.id, style);
      await reloadBikes();
      setRestyling(null);
      toast('Đã đổi kiểu xe');
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusyStyle(false);
    }
  };

  const saveStatus = async (patch: BikeStatusPatch) => {
    if (!statusOf) return;
    setBusyStatus(true);
    try {
      await api.updateBike(statusOf.id, patch);
      await reloadBikes();
      reloadStats();
      setStatusOf(null);
      toast(patch.status === 'sold' ? 'Đã đánh dấu xe đã bán · ghi chú vẫn được giữ' : patch.status === 'incoming' ? 'Đã đánh dấu xe đang về' : 'Xe đang dùng');
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusyStatus(false);
    }
  };

  const deleteBike = async () => {
    if (!deleting) return;
    setBusyDelete(true);
    try {
      await api.deleteBike(deleting.id);
      setDeleting(null);
      await reloadBikes();
      reloadStats();
      bumpNotes();
      toast('Đã xoá xe');
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusyDelete(false);
    }
  };

  const shortName = bike ? (bike.nickname || bike.modelName).toUpperCase() : '';

  const list = (
    <div className="page garage">
      <header className="garage-head">
        <Avatar name={user?.displayName ?? ''} />
        <div className="grow min0">
          <div className="muted small-plus">Garage của</div>
          <h1 className="h1 break">{(user?.displayName ?? '').toUpperCase()}</h1>
        </div>
        <Link to="/tai-khoan" className="icon-btn bordered" aria-label="Sửa hồ sơ">
          <IconSettings />
        </Link>
      </header>

      <div className="stats">
        {/* v1.8: sold bikes are not counted (owned + incoming); older servers → all bikes. */}
        <div className="stat"><div className="mono stat-v">{stats ? (stats.bikesOwned != null ? stats.bikesOwned + (stats.bikesIncoming ?? 0) : stats.bikes) : '–'}</div><div className="muted small-plus">Xe</div></div>
        <div className="stat"><div className="mono stat-v">{stats?.notes ?? '–'}</div><div className="muted small-plus">Ghi chú</div></div>
        <div className="stat"><div className="mono stat-v c-primary">{stats ? moneyShort(stats.spent) : '–'}</div><div className="muted small-plus">Đã chi</div></div>
      </div>

      <section className="stack gap-m">
        <div className="row between baseline">
          <h2 className="h2">XE CỦA TÔI</h2>
          <Link to="/them-xe" className="link strong">+ Thêm xe</Link>
        </div>
        {bikesError && <ErrorBox message={bikesError} onRetry={reloadBikes} />}
        {!bikes && !bikesError && <Spinner />}
        {bikes && bikes.length === 0 && (
          <EmptyBox>
            Garage còn trống. <Link to="/them-xe" className="link strong">Thêm chiếc xe đầu tiên</Link> để bắt đầu ghi chú độ.
          </EmptyBox>
        )}
        {FEATURES.garageStyleFilter && ownedStyles.length > 1 && (
          <StyleChips
            className="scroll-chips"
            options={ownedStyles}
            value={styleFilter}
            onChange={setStyleFilter}
            label="Lọc xe theo kiểu"
          />
        )}
        {hasStatusFilter && (() => {
          // v1.8: ≤ 4 short options → one segmented control (no dropdown needed).
          const keys = ([null, ...BIKE_STATUSES] as const).filter((k) => !k || statusCounts[k] > 0);
          return (
            <div className="segmented small bike-status-filter" role="group" aria-label="Lọc xe theo trạng thái" style={{ gridTemplateColumns: `repeat(${keys.length}, minmax(0, 1fr))` }}>
              {keys.map((k) => {
                const n = k ? statusCounts[k] : statusCounts.owned + statusCounts.incoming + statusCounts.sold;
                return (
                  <button key={k ?? 'all'} type="button" className={statusFilter === k ? 'on' : ''} aria-pressed={statusFilter === k} onClick={() => setStatusFilter(k)}>
                    {k === 'incoming' && <i className="dot d-ordered" aria-hidden="true" />}
                    {k === 'sold' && <i className="dot d-sold" aria-hidden="true" />}
                    {k ? BIKE_FILTER_LABEL[k] : 'Tất cả'}
                    <span className="chip-count">{n}</span>
                  </button>
                );
              })}
            </div>
          );
        })()}
        {visibleBikes && visibleBikes.length > 0 && (
          <div className="bike-row">
            {visibleBikes.map((b) => {
              const active = b.id === selectedBikeId;
              const showSampleAdd = !b.coverPhotoId && modelNoImage(b);
              const showMemberCredit = !b.coverPhotoId && b.modelImageKind === 'user' && !!b.modelImageApiUrl;
              const uploading = !!b.modelId && sample.busyId === b.modelId;
              const meta = [b.year, b.color, `${b.noteCount} ghi chú`].filter(Boolean).join(' · ');
              const st = bikeStatusOf(b.status);
              return (
                <div key={b.id} className={`bike-card${active ? ' active' : ''}${st === 'sold' ? ' is-sold' : ''}`}>
                  <button type="button" className="bike-select" aria-pressed={active} onClick={() => selectBike(b.id)}>
                    <div className={`bike-art${b.coverPhotoId ? '' : ' is-model'}`}>
                      {b.coverPhotoId ? (
                        <AuthImage id={b.coverPhotoId} alt="" className="bike-img" />
                      ) : (
                        <ExtImage
                          src={b.modelImageUrl}
                          apiSrc={b.modelImageApiUrl}
                          alt={bikeLabel(b)}
                          className="bike-img model-img"
                          sizes="(max-width: 600px) 90vw, 320px"
                          fallback={<BikeArt />}
                        />
                      )}
                      {showMemberCredit && (
                        <span className="bike-art-credit" title={b.modelImageCredit ?? undefined}>
                          Ảnh: {(b.modelImageCredit ?? 'thành viên').replace(/^Ảnh thành viên\s*·\s*/, '')}
                        </span>
                      )}
                      {uploading && (
                        <span className="bike-art-progress">
                          <UploadBar pct={sample.pct} />
                        </span>
                      )}
                    </div>
                    <div className="bike-text">
                      <div className="bike-tags">
                        <StyleTag style={b.style} className="bike-style" />
                        <BikeStatusBadge bike={b} />
                      </div>
                      <div className="bike-name">{b.nickname || bikeLabel(b)}</div>
                      <div className="muted small">{b.nickname ? `${bikeLabel(b)} · ${meta}` : meta}</div>
                    </div>
                  </button>
                  {showSampleAdd && !uploading && (
                    <button
                      type="button"
                      className="bike-sample-add"
                      onClick={() => sample.upload(b.modelId!)}
                      aria-label={`Thêm ảnh mẫu cho ${modelLabel(b)}`}
                    >
                      <IconCamera size={14} /> Thêm ảnh mẫu
                    </button>
                  )}
                  <div className="bike-menu">
                    <Menu
                      label={`Thao tác cho ${bikeLabel(b)}`}
                      icon={<IconMore size={18} />}
                      buttonClass="icon-btn small-btn"
                      fixed
                      items={[
                        {
                          label: 'Đổi ảnh xe',
                          onClick: () => {
                            const inp = document.createElement('input');
                            inp.type = 'file';
                            inp.accept = 'image/*';
                            inp.onchange = () => inp.files?.[0] && setCover(b, inp.files[0]);
                            inp.click();
                          },
                        },
                        ...(modelNoImage(b)
                          ? [{ label: 'Thêm ảnh mẫu', onClick: () => sample.upload(b.modelId!) }]
                          : []),
                        ...(modelNoImage(b) && b.coverPhotoId
                          ? [{ label: 'Dùng ảnh xe này làm ảnh mẫu', onClick: () => void useCoverAsSample(b) }]
                          : []),
                        ...(b.modelImageKind === 'user' && b.modelImageUploadedByMe
                          ? [{ label: 'Gỡ ảnh mẫu', danger: true, onClick: () => sample.askRemove(b.modelId!, modelLabel(b)) }]
                          : []),
                        { label: 'Trạng thái xe…', onClick: () => setStatusOf(b) },
                        { label: 'Đổi kiểu xe', onClick: () => setRestyling(b) },
                        { label: 'Xoá xe', danger: true, onClick: () => setDeleting(b) },
                      ]}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {bike && bike.modelId && (modelNoImage(bike) || (bike.modelImageKind === 'user' && bike.modelImageUploadedByMe)) && (
        <div className="sample-strip" role="region" aria-label="Ảnh mẫu của dòng xe">
          {modelNoImage(bike) ? (
            <>
              <div className="grow min0">
                <div className="strong small-plus">{modelLabel(bike)} chưa có ảnh mẫu</div>
                <div className="muted xsmall">Ảnh bạn đặt sẽ hiện cho mọi thành viên khi chọn dòng xe này.</div>
                {sample.busyId === bike.modelId && <UploadBar pct={sample.pct} />}
              </div>
              {bike.coverPhotoId ? (
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => void useCoverAsSample(bike)} disabled={usingPhoto === bike.id}>
                  <IconCamera size={16} /> {usingPhoto === bike.id ? 'Đang đặt…' : 'Dùng ảnh xe này làm ảnh mẫu'}
                </button>
              ) : (
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => sample.upload(bike.modelId!)} disabled={sample.busyId === bike.modelId}>
                  <IconCamera size={16} /> Thêm ảnh mẫu
                </button>
              )}
            </>
          ) : (
            <div className="grow min0 small">
              Ảnh mẫu của {modelLabel(bike)}:{' '}
              <MemberCredit credit={bike.modelImageCredit} mine onRemove={() => sample.askRemove(bike.modelId!, modelLabel(bike))} />
            </div>
          )}
        </div>
      )}

      {bike && (
        <section className="stack gap-m">
          <div className="row between baseline gap-s">
            <h2 className="h2 break min0">GHI CHÚ ĐỘ · {shortName}</h2>
            <span className="muted small nowrap">Mới sửa gần nhất</span>
          </div>
          {bikeStatusOf(bike.status) === 'sold' && (
            <p className="sold-hint">
              <span className="bike-sold-tag">Xe đã bán</span>
              Ghi chú cũ vẫn được giữ; bạn vẫn có thể thêm ghi chú mới.
            </p>
          )}
          {error && <ErrorBox message={error} onRetry={retry} />}
          {!notes && !error && <Spinner />}
          {notes && notes.length === 0 && <EmptyBox>Chưa có ghi chú độ nào cho xe này. Bấm “Ghi chú mới” để bắt đầu.</EmptyBox>}
          {notes?.map((n) => (
            <NoteCard
              key={n.id}
              note={n}
              to={`/ghi-chu/${n.id}`}
              selected={wide && n.id === selectedNoteId}
              onSelect={wide ? () => openNote(n.id) : undefined}
            />
          ))}
          {notes && notes.length > 0 && <Legend />}
          {wide && (
            <button type="button" className="btn btn-dashed" onClick={createNote} disabled={creating}>
              <IconPlus size={18} /> Ghi chú mới
            </button>
          )}
        </section>
      )}

      {!wide && bikes && (
        <button type="button" className="fab" onClick={createNote} disabled={creating}>
          <IconPlus size={20} /> {bikes.length ? 'GHI CHÚ MỚI' : 'THÊM XE'}
        </button>
      )}

      <StyleModal
        open={!!restyling}
        bikeName={restyling ? restyling.nickname || bikeLabel(restyling) : ''}
        current={styleOf(restyling?.style)}
        busy={busyStyle}
        onSave={saveStyle}
        onClose={() => setRestyling(null)}
      />

      <BikeStatusModal
        bike={statusOf}
        bikeName={statusOf ? statusOf.nickname || bikeLabel(statusOf) : ''}
        busy={busyStatus}
        onSave={saveStatus}
        onClose={() => setStatusOf(null)}
      />

      {sample.dialog}

      <ConfirmDialog
        open={!!deleting}
        title={`Xoá ${deleting ? deleting.nickname || bikeLabel(deleting) : ''}?`}
        message="Toàn bộ ghi chú, món đồ và ảnh của xe này sẽ bị xoá vĩnh viễn."
        confirmLabel="Xoá xe"
        danger
        busy={busyDelete}
        onConfirm={deleteBike}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );

  if (!wide) return list;
  return (
    <div className="split">
      <div className="split-list">{list}</div>
      <div className="split-detail">
        {selectedNoteId ? (
          <NoteDetail
            key={selectedNoteId}
            noteId={selectedNoteId}
            embedded
            onDeleted={() => setParams({}, { replace: true })}
            onDuplicated={(id) => setParams({ note: id }, { replace: true })}
          />
        ) : (
          <div className="split-empty">
            <BikeArt />
            <p>{bikes && bikes.length === 0 ? 'Thêm xe để bắt đầu ghi chú gói độ.' : 'Chọn hoặc tạo một ghi chú để xem chi tiết.'}</p>
          </div>
        )}
      </div>
    </div>
  );
}
