import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { GarageProvider } from './lib/garage';
import { Shell } from './components/Shell';
import AuthPage from './pages/AuthPage';
import GaragePage from './pages/GaragePage';
import NotesPage from './pages/NotesPage';
import AddBikePage from './pages/AddBikePage';
import AccountPage from './pages/AccountPage';

const TITLES: [RegExp, string][] = [
  [/^\/dang-nhap/, 'Đăng nhập'],
  [/^\/ghi-chu\/.+/, 'Ghi chú độ'],
  [/^\/ghi-chu/, 'Tất cả ghi chú'],
  [/^\/them-xe/, 'Thêm xe'],
  [/^\/tai-khoan/, 'Tài khoản'],
];

function useDocTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const t = TITLES.find(([r]) => r.test(pathname))?.[1];
    document.title = t ? `${t} · Garage Độ` : 'Garage Độ';
    window.scrollTo(0, 0);
  }, [pathname]);
}

export default function App() {
  const { signedIn } = useAuth();
  useDocTitle();

  if (!signedIn) {
    return (
      <Routes>
        <Route path="/dang-nhap" element={<AuthPage />} />
        <Route path="*" element={<Navigate to="/dang-nhap" replace />} />
      </Routes>
    );
  }

  return (
    <GarageProvider>
      <Routes>
        <Route path="/dang-nhap" element={<Navigate to="/" replace />} />
        <Route element={<Shell />}>
          <Route index element={<GaragePage />} />
          <Route path="ghi-chu" element={<NotesPage />} />
          <Route path="ghi-chu/:id" element={<NotesPage />} />
          <Route path="them-xe" element={<AddBikePage />} />
          <Route path="tai-khoan" element={<AccountPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </GarageProvider>
  );
}
