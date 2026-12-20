import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errMsg } from '../lib/api';
import { useGarage } from '../lib/garage';
import { relative, STYLES } from '../lib/format';
import type { BikeModel, BikeStatus, BikeStyle, Brand, CatalogStatus, StyleCount } from '../lib/types';
import { BikeStatusFields, toStatusPatch } from '../components/BikeStatus';
import { IconBack, IconBike, IconCamera, IconGlobe, IconRefresh, IconSearch } from '../components/Icons';
import { MemberCredit, SampleThumbButton, UploadBar, modelHasImage, useModelImage } from '../components/ModelImage';
import { ExtImage, StyleChips, StyleTag } from '../components/BikeStyle';
import { ActiveFilters, FilterSelect } from '../components/FilterSelect';
import { useToast } from '../components/Toast';
import { EmptyBox, ErrorBox, Spinner } from '../components/ui';

const THIS_YEAR = new Date().getFullYear();

function yearOptions(years: string | null | undefined): number[] {
  let from = THIS_YEAR - 30;
  let to = THIS_YEAR + 1;
  const m = years?.match(/(\d{4})\s*[–-]\s*(\d{4}|nay)?/i);
  if (m) {
    from = parseInt(m[1], 10);
    if (m[2] && /^\d{4}$/.test(m[2])) to = parseInt(m[2], 10);
  }
  const out: number[] = [];
  for (let y = to; y >= from; y--) out.push(y);
  return out;
}

export default function AddBikePage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { reloadBikes, selectBike, reloadStats, bikes } = useGarage();

  const [status, setStatus] = useState<CatalogStatus | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [brands, setBrands] = useState<Brand[] | null>(null);
  const [brandId, setBrandId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [styles, setStyles] = useState<StyleCount[] | null>(null);
  const [style, setStyle] = useState<BikeStyle | null>(null);
  const [mStyle, setMStyle] = useState<BikeStyle>('other');
  const [models, setModels] = useState<BikeModel[] | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [selected, setSelected] = useState<BikeModel | null>(null);
  const [manual, setManual] = useState(false);
  const [mBrand, setMBrand] = useState('');
  const [mModel, setMModel] = useState('');
  const [year, setYear] = useState<string>('');
  const [color, setColor] = useState('');
  const [nickname, setNickname] = useState('');
  // v1.8: "Xe đang về" when adding (default Đang dùng); "Đã bán" is set later from the garage menu.
  const [bikeStatus, setBikeStatus] = useState<BikeStatus>('owned');
  const [expectedAt, setExpectedAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const panelRef = useRef<HTMLElement>(null);

  // v1.6: a member photo just set/removed → update the list and the hero in place (no refetch).
  const onModelChanged = useCallback(
    (m: BikeModel) => {
      setModels((list) => list?.map((x) => (x.id === m.id ? m : x)) ?? list);
      setSelected((s) => (s?.id === m.id ? m : s));
      void reloadBikes(); // garage cards of bikes on this model
    },
    [reloadBikes],
  );
  const sample = useModelImage(onModelChanged);

  useEffect(() => {
    api.catalogStatus().then(setStatus).catch(() => undefined);
    api.brands().then(setBrands).catch((e) => setModelsError(errMsg(e)));
    api.styles().then(setStyles).catch(() => setStyles(null));
  }, [tick]);

  useEffect(() => {
    let alive = true;
    const t = window.setTimeout(() => {
      setModels(null);
      api
        .models(brandId ?? undefined, query.trim() || undefined, style ?? undefined)
        .then((m) => {
          if (!alive) return;
          setModels(m);
          setModelsError(null);
        })
        .catch((e) => alive && setModelsError(errMsg(e)));
    }, query ? 300 : 0);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [brandId, query, style, tick]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const s = await api.refreshCatalog();
      setStatus(s);
      toast(`Đã cập nhật: ${s.brandCount} hãng, ${s.modelCount} model`);
      setTick((t) => t + 1);
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setRefreshing(false);
    }
  };

  const pick = (m: BikeModel) => {
    setSelected(m);
    setManual(false);
    setYear('');
    setFormError(null);
    window.setTimeout(() => {
      if (window.matchMedia('(max-width: 1023px)').matches) panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  };

  const startManual = () => {
    setManual(true);
    setSelected(null);
    setFormError(null);
    const b = brands?.find((x) => x.id === brandId);
    if (b && !mBrand) setMBrand(b.name);
    window.setTimeout(() => panelRef.current?.querySelector<HTMLInputElement>('input')?.focus(), 50);
  };

  const years = useMemo(() => yearOptions(selected?.years), [selected]);
  const styleOptions = (styles ?? [])
    .filter((x) => x.count > 0 || x.key === style)
    .map((x) => ({ key: x.key, label: STYLES.find((d) => d.key === x.key)?.label ?? x.label, count: x.count }));
  const hasSelection = manual || !!selected;
  const selName = manual ? `${mBrand} ${mModel}`.trim() : selected ? `${selected.brandName} ${selected.name}` : '';

  const submit = async () => {
    setFormError(null);
    const brandName = manual ? mBrand.trim() : selected?.brandName ?? '';
    const modelName = manual ? mModel.trim() : selected?.name ?? '';
    if (!brandName || !modelName) {
      setFormError(manual ? 'Nhập hãng và tên xe.' : 'Chọn một model trong danh sách hoặc nhập tay.');
      return;
    }
    const st = toStatusPatch(bikeStatus, expectedAt, '', '');
    if (typeof st === 'string') {
      setFormError(st);
      return;
    }
    setSaving(true);
    try {
      const b = await api.createBike({
        brandName,
        modelName,
        modelId: manual ? null : selected?.id ?? null,
        year: year ? parseInt(year, 10) : null,
        color: color.trim() || null,
        nickname: nickname.trim() || null,
        ...(manual ? { style: mStyle } : {}),
        ...(st.status === 'incoming' ? { status: 'incoming' as const, expectedAt: st.expectedAt } : {}),
      });
      await reloadBikes();
      reloadStats();
      selectBike(b.id);
      toast(`Đã thêm ${brandName} ${modelName} vào garage${st.status === 'incoming' ? ' · xe đang về' : ''}`);
      navigate('/');
    } catch (e) {
      setFormError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page page-narrow add-bike">
      <header className="row gap-s align-center">
        {bikes && bikes.length > 0 && (
          <button type="button" className="icon-btn" aria-label="Quay lại" onClick={() => navigate(-1)}>
            <IconBack />
          </button>
        )}
        <h1 className="h1-sm">THÊM XE VÀO GARAGE</h1>
      </header>

      <label className="search">
        <span className="sr-only">Tìm model xe</span>
        <IconSearch size={20} />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm: Exciter, Winner, SH, Z900…" />
      </label>

      <div className="catalog-status">
        <IconGlobe size={14} className="c-bought" />
        <span className="grow">
          Hãng &amp; model cập nhật từ internet · {status ? (status.updatedAt ? relative(status.updatedAt) : 'chưa cập nhật') : '…'}
          {status && <span className="muted"> · {status.brandCount} hãng, {status.modelCount} model</span>}
        </span>
        <button type="button" className={`icon-btn bordered${refreshing ? ' spinning' : ''}`} aria-label="Cập nhật danh sách" onClick={refresh} disabled={refreshing}>
          <IconRefresh size={18} />
        </button>
      </div>

      {/* v1.8: compact filter bar (was two wrapping rows of chips) */}
      <div className="fs-bar" role="group" aria-label="Bộ lọc model">
        <FilterSelect
          label="Kiểu xe"
          options={styleOptions}
          value={style}
          onChange={setStyle}
          allCount={styles ? styles.reduce((a, x) => a + x.count, 0) : undefined}
        />
        <FilterSelect
          label="Hãng"
          options={(brands ?? []).map((b) => ({ key: b.id, label: b.name }))}
          value={brandId}
          onChange={setBrandId}
        />
      </div>
      <ActiveFilters
        items={[
          ...(style ? [{ key: 'style', label: styleOptions.find((o) => o.key === style)?.label ?? 'Kiểu xe', onRemove: () => setStyle(null) }] : []),
          ...(brandId ? [{ key: 'brand', label: brands?.find((b) => b.id === brandId)?.name ?? 'Hãng', onRemove: () => setBrandId(null) }] : []),
        ]}
        onClearAll={() => {
          setStyle(null);
          setBrandId(null);
        }}
      />

      <div className="model-list" role="list">
        {modelsError && <ErrorBox message={modelsError} onRetry={() => setTick((t) => t + 1)} />}
        {!models && !modelsError && <Spinner />}
        {models && models.length === 0 && <EmptyBox>Không thấy model phù hợp. Thử từ khoá khác hoặc nhập tay bên dưới.</EmptyBox>}
        {models?.map((m) => {
          const on = selected?.id === m.id;
          const meta = [brandId ? null : m.brandName, m.years].filter(Boolean).join(' · ');
          const noImage = !modelHasImage(m);
          return (
            <div role="listitem" key={m.id} className="model-item">
              <button type="button" className={`model-row${on ? ' active' : ''}`} aria-pressed={on} onClick={() => pick(m)}>
                <span className="model-thumb">
                  <ExtImage
                    src={m.imageUrl}
                    apiSrc={m.imageApiUrl}
                    alt={`${m.brandName} ${m.name}`}
                    sizes="96px"
                    fallback={<IconBike size={24} />}
                  />
                </span>
                <div className="grow min0">
                  <div className="strong ellipsis">{m.name}</div>
                  <div className="model-meta">
                    <StyleTag style={m.style} />
                    {meta && <span className="muted small ellipsis">{meta}</span>}
                  </div>
                </div>
                {m.cc != null && <span className="mono muted small">{m.cc}cc</span>}
              </button>
              {noImage && (
                <SampleThumbButton
                  name={`${m.brandName} ${m.name}`}
                  busy={sample.busyId === m.id}
                  pct={sample.pct}
                  onClick={() => sample.upload(m.id)}
                />
              )}
            </div>
          );
        })}
      </div>

      {hasSelection && (
        <section className="card stack gap-m select-panel" ref={panelRef} aria-label="Thông tin xe">
          <div className="eyebrow c-primary">{manual ? 'NHẬP TAY' : 'ĐÃ CHỌN'}{selName ? ` · ${selName.toUpperCase()}` : ''}</div>
          {selected && !manual && (
            <figure className="model-hero">
              <div className="model-hero-img">
                <ExtImage
                  key={selected.id}
                  src={selected.imageUrl}
                  apiSrc={selected.imageApiUrl}
                  alt={`${selected.brandName} ${selected.name}`}
                  sizes="(max-width: 600px) 100vw, 560px"
                  eager
                  fallback={<BikeArtBig />}
                />
                <StyleTag style={selected.style} className="model-hero-tag" />
                {!modelHasImage(selected) && (
                  <div className="hero-sample">
                    {sample.busyId === selected.id ? (
                      <>
                        <span className="small">Đang tải ảnh… {sample.pct}%</span>
                        <UploadBar pct={sample.pct} />
                      </>
                    ) : (
                      <>
                        <span className="small muted">Mẫu này chưa có ảnh</span>
                        <button type="button" className="btn btn-sm btn-secondary sample-cta" onClick={() => sample.upload(selected.id)}>
                          <IconCamera size={16} /> Thêm ảnh mẫu
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
              {!modelHasImage(selected) && (
                <p className="muted xsmall hero-hint">Ảnh bạn đặt sẽ hiện cho mọi thành viên Garage Độ. Ảnh được nén và xoá thông tin vị trí (GPS) trước khi lưu.</p>
              )}
              {selected.imageKind === 'user' && modelHasImage(selected) && (
                <figcaption className="muted xsmall">
                  <MemberCredit
                    credit={selected.imageCredit}
                    mine={selected.imageUploadedByMe}
                    onRemove={() => sample.askRemove(selected.id, `${selected.brandName} ${selected.name}`)}
                  />
                </figcaption>
              )}
              {selected.imageUrl && selected.imageKind !== 'user' && (
                <figcaption className="muted xsmall">
                  {selected.imageKind === 'official' ? (
                    <>
                      <span className="official-badge">Chính hãng</span>{' '}
                      {selected.imageSourceUrl ? (
                        <a href={selected.imageSourceUrl} target="_blank" rel="noopener noreferrer" className="credit-link">
                          Ảnh: {selected.imageCredit ?? 'trang chính hãng'}
                        </a>
                      ) : (
                        `Ảnh: ${selected.imageCredit ?? 'trang chính hãng'}`
                      )}
                    </>
                  ) : (
                    <>
                      {selected.imageSourceUrl ? (
                        <a href={selected.imageSourceUrl} target="_blank" rel="noopener noreferrer" className="credit-link">
                          Ảnh: Wikipedia / Wikimedia Commons
                        </a>
                      ) : (
                        'Ảnh: Wikipedia / Wikimedia Commons'
                      )}
                      {licenseOf(selected.imageCredit) && <span> · {licenseOf(selected.imageCredit)}</span>}
                    </>
                  )}
                </figcaption>
              )}
            </figure>
          )}
          {manual && (
            <div className="grid-2">
              <label className="field">
                Hãng
                <input type="text" list="brand-list" value={mBrand} onChange={(e) => setMBrand(e.target.value)} placeholder="VD: Honda" maxLength={60} />
                <datalist id="brand-list">{brands?.map((b) => <option key={b.id} value={b.name} />)}</datalist>
              </label>
              <label className="field">
                Tên xe / model
                <input type="text" value={mModel} onChange={(e) => setMModel(e.target.value)} placeholder="VD: Winner X" maxLength={80} />
              </label>
            </div>
          )}
          {manual && (
            <div className="field">
              <span>Kiểu xe</span>
              <StyleChips options={STYLES} value={mStyle} onChange={(v) => v && setMStyle(v)} label="Kiểu xe" showAll={false} />
            </div>
          )}
          <div className="grid-2">
            <label className="field">
              Đời xe
              <select value={year} onChange={(e) => setYear(e.target.value)} className="mono-input dark-input">
                <option value="">Không rõ</option>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label className="field">
              Màu gốc
              <input type="text" className="dark-input" value={color} onChange={(e) => setColor(e.target.value)} placeholder="VD: Xanh GP" maxLength={40} />
            </label>
          </div>
          <label className="field">
            Tên gọi riêng (tuỳ chọn)
            <input type="text" className="dark-input" value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="VD: Bé Xanh" maxLength={40} />
          </label>
          <fieldset className="field-set add-status">
            <legend>Tình trạng xe</legend>
            <BikeStatusFields
              status={bikeStatus}
              expectedAt={expectedAt}
              soldPrice=""
              soldAt=""
              options={['owned', 'incoming']}
              labels={{ owned: 'Đang dùng', incoming: 'Xe đang về', sold: 'Đã bán' }}
              onStatus={setBikeStatus}
              onExpectedAt={setExpectedAt}
              onSoldPrice={() => undefined}
              onSoldAt={() => undefined}
            />
          </fieldset>
        </section>
      )}

      {formError && <ErrorBox message={formError} />}
      <button type="button" className="btn btn-primary btn-xl" onClick={submit} disabled={saving || !hasSelection}>
        {saving ? 'ĐANG THÊM…' : 'THÊM VÀO GARAGE'}
      </button>
      <p className="center muted small-plus">
        Không thấy model?{' '}
        <button type="button" className="btn-link strong" onClick={startManual}>Nhập tay tên xe</button>
      </p>
      {sample.dialog}
    </div>
  );
}

function BikeArtBig() {
  return (
    <span className="model-hero-fallback">
      <IconBike size={56} strokeWidth={1.5} />
    </span>
  );
}

/** "Wikimedia Commons · CC BY-SA 4.0" -> "CC BY-SA 4.0" (the source is already in the link text). */
function licenseOf(credit: string | null): string {
  return (credit ?? '').replace(/^\s*(wikipedia|wikimedia commons)\s*[·\-–|]\s*/i, '').trim();
}
