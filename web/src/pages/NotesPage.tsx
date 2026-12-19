import { FEATURES } from '../lib/features';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errMsg } from '../lib/api';
import { useGarage } from '../lib/garage';
import { bikeLabel } from '../lib/format';
import { useNotes } from '../lib/useNotes';
import { BikeArt, IconPlus, IconSearch } from '../components/Icons';
import { NoteDetail } from '../components/NoteDetail';
import { useToast } from '../components/Toast';
import { StyleChips } from '../components/BikeStyle';
import { EmptyBox, ErrorBox, Legend, NoteCard, Spinner, useIsWide } from '../components/ui';

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

export default function NotesPage() {
  const { id } = useParams();
  const wide = useIsWide();
  const navigate = useNavigate();
  const toast = useToast();
  const { bikes, bikesError, selectedBikeId, bumpNotes, reloadBikes, visibleBikes, ownedStyles, styleFilter, setStyleFilter } = useGarage();
  const { notes, error, retry } = useNotes(bikes ? '*' : null);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const bikeName = useMemo(() => {
    const m = new Map<string, string>();
    bikes?.forEach((b) => m.set(b.id, b.nickname || bikeLabel(b)));
    return m;
  }, [bikes]);

  const filtered = useMemo(() => {
    if (!notes) return null;
    const ids = styleFilter && visibleBikes ? new Set(visibleBikes.map((b) => b.id)) : null;
    const byStyle = ids ? notes.filter((n) => ids.has(n.bikeId)) : notes;
    const q = fold(query.trim());
    if (!q) return byStyle;
    return byStyle.filter((n) => fold(`${n.title} ${n.snippet} ${bikeName.get(n.bikeId) ?? ''}`).includes(q));
  }, [notes, query, bikeName, styleFilter, visibleBikes]);

  // Narrow screens: /ghi-chu/:id is the full-screen note.
  if (id && !wide) return <NoteDetail key={id} noteId={id} />;

  const selectedId = wide ? id ?? filtered?.[0]?.id ?? null : null;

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
      navigate(`/ghi-chu/${n.id}`);
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setCreating(false);
    }
  };

  const list = (
    <div className="page">
      <header className="stack gap-xs">
        <h1 className="h1">TẤT CẢ GHI CHÚ</h1>
        <p className="muted small-plus">Mọi gói độ của bạn, mới sửa gần nhất lên đầu.</p>
      </header>
      <label className="search">
        <span className="sr-only">Tìm ghi chú</span>
        <IconSearch size={20} />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm theo tên ghi chú, xe…" />
      </label>
      {FEATURES.garageStyleFilter && ownedStyles.length > 1 && (
        <StyleChips className="scroll-chips" options={ownedStyles} value={styleFilter} onChange={setStyleFilter} label="Lọc ghi chú theo kiểu xe" />
      )}
      {!bikes && bikesError && <ErrorBox message={bikesError} onRetry={reloadBikes} />}
      {error && <ErrorBox message={error} onRetry={retry} />}
      {!filtered && !error && !(!bikes && bikesError) && <Spinner />}
      {bikes && bikes.length === 0 && (
        <EmptyBox>
          Chưa có xe nào. <Link to="/them-xe" className="link strong">Thêm xe</Link> rồi tạo ghi chú độ đầu tiên.
        </EmptyBox>
      )}
      {filtered && bikes && bikes.length > 0 && filtered.length === 0 && (
        <EmptyBox>{query || styleFilter ? 'Không tìm thấy ghi chú phù hợp.' : 'Chưa có ghi chú nào.'}</EmptyBox>
      )}
      <div className="stack gap-m">
        {filtered?.map((n) => (
          <NoteCard key={n.id} note={n} to={`/ghi-chu/${n.id}`} selected={n.id === selectedId} bikeName={bikeName.get(n.bikeId)} />
        ))}
      </div>
      {filtered && filtered.length > 0 && <Legend />}
      {bikes && bikes.length > 0 && (
        wide ? (
          <button type="button" className="btn btn-dashed" onClick={createNote} disabled={creating}>
            <IconPlus size={18} /> Ghi chú mới
          </button>
        ) : (
          <button type="button" className="fab" onClick={createNote} disabled={creating}>
            <IconPlus size={20} /> GHI CHÚ MỚI
          </button>
        )
      )}
    </div>
  );

  if (!wide) return list;
  return (
    <div className="split">
      <div className="split-list">{list}</div>
      <div className="split-detail">
        {selectedId ? (
          <NoteDetail
            key={selectedId}
            noteId={selectedId}
            embedded
            onDeleted={() => navigate('/ghi-chu', { replace: true })}
            onDuplicated={(nid) => navigate(`/ghi-chu/${nid}`)}
          />
        ) : (
          <div className="split-empty">
            <BikeArt />
            <p>Chọn một ghi chú để xem chi tiết.</p>
          </div>
        )}
      </div>
    </div>
  );
}
