import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { ApiClientError } from '../services/api';

interface AuthPageProps {
  mode: 'login' | 'register';
}

export function AuthPage({ mode }: AuthPageProps) {
  const { login, register } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRegister = mode === 'register';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Lütfen geçerli bir e-posta adresi girin.');
      return;
    }

    if (isRegister) {
      const trimmedUser = username.trim();
      if (trimmedUser.length < 3) {
        setError('Kullanıcı adı en az 3 karakter olmalıdır.');
        return;
      }
      if (password.length < 8) {
        setError('Şifre en az 8 karakter olmalıdır.');
        return;
      }
    } else if (password.length === 0) {
      setError('Lütfen şifrenizi girin.');
      return;
    }

    setSubmitting(true);
    try {
      if (isRegister) {
        await register(username.trim(), trimmedEmail, password);
      } else {
        await login(trimmedEmail, password);
      }
      navigate('/tuval');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.issues?.[0]?.message ?? err.message);
      } else {
        setError('İşlem sırasında bir hata oluştu.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-md mx-auto px-4 py-12">
      <div className="border border-[#DCD4C3] bg-[#FDFBF7] p-6 space-y-5">
        <div className="border-b border-[#DCD4C3] pb-3">
          <h1 className="font-serif text-2xl font-semibold text-[#1A2332]">
            {isRegister ? 'Hesap Oluştur' : 'Giriş Yap'}
          </h1>
          <p className="text-xs text-[#4A5568] mt-1">
            {isRegister
              ? 'Yeni hesabınıza tek seferlik 10 ücretsiz token tanımlanır.'
              : 'Tuvale bileşen yerleştirmek ve bakiyenizi görmek için giriş yapın.'}
          </p>
        </div>

        {error && (
          <div role="alert" className="p-3 text-xs border border-[#C84B31] bg-[#C84B31]/10 text-[#9B2C2C]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {isRegister && (
            <div className="space-y-1">
              <label htmlFor="auth-username" className="block text-xs font-medium text-[#1A2332]">
                Kullanıcı Adı
              </label>
              <input
                id="auth-username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ornek_okur"
                className="w-full px-3 py-2 text-sm bg-[#F8F5EE] border border-[#DCD4C3] focus:outline-none focus:border-[#1E4D3B]"
              />
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#1A2332]">
              E-posta
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ad@ornek.com"
              className="w-full px-3 py-2 text-sm bg-[#F8F5EE] border border-[#DCD4C3] focus:outline-none focus:border-[#1E4D3B]"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#1A2332]">
              Şifre
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isRegister ? 'En az 8 karakter' : 'Şifreniz'}
              className="w-full px-3 py-2 text-sm bg-[#F8F5EE] border border-[#DCD4C3] focus:outline-none focus:border-[#1E4D3B]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 text-sm font-medium bg-[#1E4D3B] text-[#F8F5EE] hover:bg-[#15382A] disabled:opacity-60"
          >
            {submitting
              ? 'Lütfen bekleyin...'
              : isRegister
                ? 'Kayıt Ol ve 10 Token Al'
                : 'Giriş Yap'}
          </button>
        </form>

        <div className="text-xs text-[#4A5568] border-t border-[#DCD4C3] pt-3 text-center">
          {isRegister ? (
            <>
              Zaten hesabınız var mı?{' '}
              <Link to="/giris" className="text-[#1E4D3B] font-medium underline">
                Giriş Yapın
              </Link>
            </>
          ) : (
            <>
              Henüz hesabınız yok mu?{' '}
              <Link to="/kayit" className="text-[#1E4D3B] font-medium underline">
                Kayıt Olun
              </Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
