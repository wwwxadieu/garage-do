import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errMsg } from '../lib/api';
import { useAuth } from '../lib/auth';
import { IconArrowRight, IconLock, LogoMark } from '../components/Icons';
import { ErrorBox } from '../components/ui';

export default function AuthPage() {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const reg = tab === 'register';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (reg && !name.trim()) return setError('Nhập tên hiển thị (1–40 ký tự).');
    if (!email.trim()) return setError('Nhập email.');
    if (password.length < 8) return setError('Mật khẩu tối thiểu 8 ký tự.');
    setBusy(true);
    try {
      const r = reg
        ? await api.register(email.trim(), password, name.trim())
        : await api.login(email.trim(), password);
      signIn(r.token, r.user);
      navigate('/', { replace: true });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="auth-deco auth-deco-1" aria-hidden="true" />
      <div className="auth-deco auth-deco-2" aria-hidden="true" />
      <div className="auth-inner">
        <div className="auth-brand">
          <LogoMark size={34} />
          <span className="brand-text big">GARAGE ĐỘ</span>
        </div>
        <div className="auth-hero">
          <h1>Sổ tay<br />độ xe của bạn.</h1>
          <p>Ghi lại từng món đồ, giá, shop và tiến độ lắp cho mỗi chiếc xe — nhanh như ghi chú.</p>
        </div>
        <div className="segmented" role="tablist" aria-label="Chọn đăng nhập hoặc đăng ký">
          <button type="button" role="tab" aria-selected={!reg} className={!reg ? 'on' : ''} onClick={() => { setTab('login'); setError(null); }}>
            Đăng nhập
          </button>
          <button type="button" role="tab" aria-selected={reg} className={reg ? 'on' : ''} onClick={() => { setTab('register'); setError(null); }}>
            Đăng ký
          </button>
        </div>
        <form className="stack gap-m" onSubmit={submit} noValidate>
          {reg && (
            <label className="field">
              Tên hiển thị
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Tuấn Exciter" maxLength={40} autoComplete="nickname" />
            </label>
          )}
          <label className="field">
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ban@email.com" autoComplete="email" inputMode="email" />
          </label>
          <label className="field">
            Mật khẩu
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Tối thiểu 8 ký tự"
              autoComplete={reg ? 'new-password' : 'current-password'}
            />
          </label>
          {!reg && (
            <div className="row end">
              <button type="button" className="btn-link" onClick={() => setForgot((f) => !f)} aria-expanded={forgot}>
                Quên mật khẩu?
              </button>
            </div>
          )}
          {!reg && forgot && (
            <p className="hint">Hiện chưa có đặt lại mật khẩu tự động. Nhờ người quản lý nhóm hỗ trợ, hoặc tạo tài khoản mới.</p>
          )}
          {error && <ErrorBox message={error} />}
          <button type="submit" className="btn btn-primary btn-xl" disabled={busy}>
            {busy ? 'Đang xử lý…' : reg ? 'Tạo tài khoản' : 'Vào garage'}
            {!busy && <IconArrowRight size={20} />}
          </button>
        </form>
        <div className="auth-foot">
          <IconLock size={16} />
          Ghi chú của bạn là riêng tư · chỉ bạn xem được
        </div>
      </div>
    </div>
  );
}
