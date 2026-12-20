import { FEATURES } from '../lib/features';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useGarage } from '../lib/garage';
import { bikeLabel, styleLabel } from '../lib/format';
import { BIKE_STATUS_LABEL, bikeStatusOf } from '../lib/bikes';
import { IconBike, IconHome, IconUser, IconWrench, LogoMark } from './Icons';
import { Avatar } from './ui';
import { StyleChips } from './BikeStyle';

const NAV = [
  { to: '/', label: 'Garage', long: 'Garage của tôi', icon: IconHome, end: true },
  { to: '/ghi-chu', label: 'Ghi chú', long: 'Tất cả ghi chú', icon: IconWrench, end: false },
  { to: '/them-xe', label: 'Model xe', long: 'Danh mục model xe', icon: IconBike, end: false },
  { to: '/tai-khoan', label: 'Tài khoản', long: 'Tài khoản', icon: IconUser, end: false },
];

export function Shell() {
  const { user } = useAuth();
  const { visibleBikes, selectedBikeId, selectBike, ownedStyles, styleFilter, setStyleFilter } = useGarage();
  const navigate = useNavigate();
  const loc = useLocation();

  return (
    <div className="shell">
      <a href="#main" className="skip-link">Bỏ qua tới nội dung</a>
      <aside className="sidebar" aria-label="Thanh bên">
        <Link to="/" className="brand" aria-label="Garage Độ — trang chủ">
          <LogoMark size={30} />
          <span className="brand-text">GARAGE ĐỘ</span>
        </Link>
        <nav className="side-nav" aria-label="Điều hướng chính">
          {NAV.map(({ to, long, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
              <Icon size={20} />
              {long}
            </NavLink>
          ))}
        </nav>
        <div className="side-bikes">
          <div className="eyebrow muted">XE CỦA TÔI</div>
          {FEATURES.garageStyleFilter && ownedStyles.length > 1 && (
            <StyleChips className="side-chips" options={ownedStyles} value={styleFilter} onChange={setStyleFilter} label="Lọc xe theo kiểu" />
          )}
          {visibleBikes?.map((b) => {
            const active = b.id === selectedBikeId;
            return (
              <button
                key={b.id}
                type="button"
                className={`side-bike${active ? ' active' : ''}${bikeStatusOf(b.status) === 'sold' ? ' is-sold' : ''}`}
                aria-pressed={active}
                onClick={() => {
                  selectBike(b.id);
                  if (loc.pathname !== '/') navigate('/');
                }}
              >
                <span className="side-bike-name">{b.nickname || bikeLabel(b)}</span>
                <span className="muted small">
                  {[bikeStatusOf(b.status) !== 'owned' ? BIKE_STATUS_LABEL[bikeStatusOf(b.status)] : null, styleLabel(b.style), b.nickname ? bikeLabel(b) : null, b.year, `${b.noteCount} ghi chú`].filter(Boolean).join(' · ')}
                </span>
              </button>
            );
          })}
          <Link to="/them-xe" className="side-add">+ Thêm xe</Link>
        </div>
        <Link to="/tai-khoan" className="side-user">
          <Avatar name={user?.displayName ?? ''} size={40} />
          <div className="min0">
            <div className="strong small-plus ellipsis">{user?.displayName}</div>
            <div className="muted xsmall ellipsis">{user?.email}</div>
          </div>
        </Link>
      </aside>

      <main id="main" className="main" tabIndex={-1}>
        <Outlet />
      </main>

      <nav className="tabbar" aria-label="Điều hướng chính">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
            <Icon size={22} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
