import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar.jsx';
import CinephileDrawer from './components/CinephileDrawer.jsx';
import HomePage from './pages/HomePage.jsx';
import MovieDetailPage from './pages/MovieDetailPage.jsx';
import MyReviewsPage from './pages/MyReviewsPage.jsx';
import AuditPage from './pages/AuditPage.jsx';

export default function App() {
  const location = useLocation();
  const isAuditRoute = location.pathname === '/audit';

  return (
    <div className="min-h-screen bg-[#0B0D12] text-[#F8FAFC]">
      {!isAuditRoute ? <Navbar /> : null}

      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/movie/:id" element={<MovieDetailPage />} />
        <Route path="/my-reviews" element={<MyReviewsPage />} />
        <Route path="/audit" element={<AuditPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      {!isAuditRoute ? <CinephileDrawer /> : null}
    </div>
  );
}
