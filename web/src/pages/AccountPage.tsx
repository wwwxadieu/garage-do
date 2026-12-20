import { useEffect, useState, type FormEvent } from 'react';
import { api, API_BASE, errMsg } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useGarage } from '../lib/garage';
import { moneyShort } from '../lib/format';
import { IconLock, IconLogout, IconUser } from '../components/Icons';
import { useToast } from '../components/Toast';
import { Avatar, ConfirmDialog, ErrorBox } from '../components/ui';

export default function AccountPage() {
  const { user, setUser, signOut } = useAuth();
  const { stats } = useGarage();
  const toast = useToast();
  const [name, setName] = useState(user?.displayName ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);

  useEffect(() => {
    if (user) setName(user.displayName);
  }, [user]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setError('Tên hiển thị không được để trống.');
    setError(null);
    setSaving(true);
    try {
      const u = await api.updateMe(n);
      setUser(u);
      toast('Đã lưu tên hiển thị');
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const joined = user?.createdAt ? new Date(user.createdAt).toLocaleDateString('vi-VN') : '';

  return (
    <div className="page page-narrow">
      <h1 className="h1">TÀI KHOẢN</h1>

      <section className="card row gap-m align-center">
        <Avatar name={user?.displayName ?? ''} size={64} />
        <div className="min0">
          <div className="h3 ellipsis">{user?.displayName}</div>
          <div className="muted small-plus ellipsis">{user?.email}</div>
          {joined && <div className="muted xsmall">Tham gia {joined}</div>}
        </div>
      </section>

      {stats && (
        <div className="stats">
          <div className="stat"><div className="mono stat-v">{stats.bikes}</div><div className="muted small-plus">Xe</div></div>
          <div className="stat"><div className="mono stat-v">{stats.notes}</div><div className="muted small-plus">Ghi chú</div></div>
          <div className="stat"><div className="mono stat-v c-primary">{moneyShort(stats.spent)}</div><div className="muted small-plus">Đã chi</div></div>
          {(stats.bikesSold ?? 0) > 0 && (
            <div className="stat stat-wide">
              <div className="mono stat-v">{moneyShort(stats.bikeSoldRecovered ?? 0)}</div>
              <div className="muted small-plus">Thu từ bán xe · {stats.bikesSold} xe đã bán</div>
            </div>
          )}
        </div>
      )}

      <form className="card stack gap-m" onSubmit={save}>
        <div className="row gap-s align-center eyebrow muted"><IconUser size={16} /> HỒ SƠ</div>
        <label className="field">
          Tên hiển thị
          <input type="text" className="dark-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="nickname" />
        </label>
        {error && <ErrorBox message={error} />}
        <button type="submit" className="btn btn-primary" disabled={saving || name.trim() === user?.displayName}>
          {saving ? 'ĐANG LƯU…' : 'LƯU TÊN'}
        </button>
      </form>

      <section className="card stack gap-s">
        <div className="row gap-s align-center eyebrow muted"><IconLock size={16} /> RIÊNG TƯ</div>
        <p className="muted small-plus">Ghi chú, món đồ và ảnh của bạn chỉ mình bạn xem được. Máy chủ: <span className="mono xsmall">{API_BASE.replace(/^https?:\/\//, '')}</span></p>
      </section>

      <button type="button" className="btn btn-danger-outline btn-xl" onClick={() => setConfirmLogout(true)}>
        <IconLogout size={20} /> ĐĂNG XUẤT
      </button>

      <ConfirmDialog
        open={confirmLogout}
        title="Đăng xuất?"
        message="Ghi chú vẫn được lưu trên máy chủ, đăng nhập lại để xem."
        confirmLabel="Đăng xuất"
        danger
        onConfirm={() => {
          setConfirmLogout(false);
          signOut();
        }}
        onCancel={() => setConfirmLogout(false)}
      />
    </div>
  );
}
