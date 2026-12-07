import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MenuLoginPage } from '../pages/MenuLoginPage';

export function AppRouter() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<MenuLoginPage />} />
        <Route path="/login" element={<MenuLoginPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}