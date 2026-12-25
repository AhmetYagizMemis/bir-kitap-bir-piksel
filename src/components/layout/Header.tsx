import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import type { CanvasStatsResponse } from '../../types/api';

interface HeaderProps {
  stats: CanvasStatsResponse | null;
  onOpenTokenModal: () => void;
}

export function Header({ stats, onOpenTokenModal }: HeaderProps) {
  const { user, isAuthenticated, logout } = useAuth();
  const location = useLocation();

  const navLinkClass = (path: string) =>
    `px-2.5 py-1.5 text-sm font-medium border-b-2 transition-colors ${
      location.pathname === path
        ? 'border-[#1E4D3B] text-[#1E4D3B]'
        : 'border-transparent text-[#4A5568] hover:text-[#1A2332]'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-[#F8F5EE] border-b border-[#DCD4C3]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-5">
          <Link
            to="/"
            className="font-serif text-lg sm:text-xl font-semibold tracking-tight text-[#1A2332]"
          >
            Bir Kitap, Bir Piksel
          </Link>

          <nav aria-label="Ana menü" className="flex items-center gap-1 sm:gap-2">
            <Link to="/" className={navLinkClass('/')}>
              Ana Sayfa
            </Link>
            <Link to="/tuval" className={navLinkClass('/tuval')}>
              Tuval
            </Link>
            {isAuthenticated && (
              <Link to="/panel" className={navLinkClass('/panel')}>
                Panelim
              </Link>
            )}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:gap-5 text-xs sm:text-sm">
          {stats && (
            <div
              aria-label="Canlı tuval istatistikleri"
              className="hidden lg:flex items-center gap-4 font-mono text-xs text-[#4A5568] border-r border-[#DCD4C3] pr-4"
            >
              <span>
                Doluluk:{' '}
                <strong className="text-[#1A2332]">%{stats.occupancy_percentage}</strong>
              </span>
              <span>
                Bileşen:{' '}
                <strong className="text-[#1A2332]">{stats.total_placed_components}</strong>
              </span>
              <span>
                Destek:{' '}
                <strong className="text-[#1E4D3B]">{stats.total_tokens_used} Token</strong>
              </span>
            </div>
          )}

          {isAuthenticated && user ? (
            <div className="flex items-center gap-2.5">
              <span
                data-testid="header-token-balance"
                className="font-mono text-xs sm:text-sm px-2.5 py-1 bg-[#EFE9DC] border border-[#DCD4C3] text-[#1E4D3B] font-medium"
              >
                {user.token_balance} Token
              </span>
              <button
                type="button"
                onClick={onOpenTokenModal}
                className="px-3 py-1.5 text-xs sm:text-sm font-medium bg-[#1E4D3B] text-[#F8F5EE] hover:bg-[#15382A] border border-[#1E4D3B]"
              >
                Token Yükle
              </button>
              <button
                type="button"
                onClick={logout}
                className="px-2.5 py-1.5 text-xs sm:text-sm text-[#4A5568] hover:text-[#C84B31] border border-[#DCD4C3] bg-[#F8F5EE]"
              >
                Çıkış
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/giris"
                className="px-3 py-1.5 text-xs sm:text-sm font-medium border border-[#1A2332] text-[#1A2332] hover:bg-[#EFE9DC]"
              >
                Giriş Yap
              </Link>
              <Link
                to="/kayit"
                className="px-3 py-1.5 text-xs sm:text-sm font-medium bg-[#1E4D3B] text-[#F8F5EE] hover:bg-[#15382A]"
              >
                Kayıt Ol
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
