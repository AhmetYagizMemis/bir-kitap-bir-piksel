import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { ApiClientError, decisionApi } from '../../services/api';
import type { AllowedColorId, ComponentDefinition, DecisionResponse } from '../../types/api';

interface DecisionBoxProps {
  onDecisionMatched: (component: ComponentDefinition, color: AllowedColorId | null) => void;
}

export function DecisionBox({ onDecisionMatched }: DecisionBoxProps) {
  const { isAuthenticated } = useAuth();
  const [intent, setIntent] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DecisionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = intent.trim();
    if (trimmed.length < 2) {
      setError('Lütfen en az 2 karakterlik bir bağış isteği yazın.');
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await decisionApi.decide(trimmed);
      setResult(response);
      if (response.matched && response.component) {
        onDecisionMatched(response.component, response.color);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Karar servisine şu anda ulaşılamıyor.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label="Bağış Niyeti Eşleştirici"
      className="border border-[#DCD4C3] bg-[#FDFBF7] p-4 space-y-3"
    >
      <div className="border-b border-[#DCD4C3] pb-2">
        <h2 className="font-serif text-base font-semibold text-[#1A2332]">
          Ne Kazandırmak İstersiniz?
        </h2>
        <p className="text-xs text-[#4A5568] mt-0.5">
          Niyetinizi yazın; sistem onaylı 24 bileşenden en uygun olanını seçsin. Onayınız olmadan yerleştirme yapılmaz.
        </p>
      </div>

      {!isAuthenticated ? (
        <div className="p-3 bg-[#EFE9DC] border border-[#DCD4C3] text-xs text-[#1A2332] flex items-center justify-between gap-2">
          <span>Bileşen eşleştiriciyi kullanmak için giriş yapmalısınız.</span>
          <Link
            to="/giris"
            className="shrink-0 px-2.5 py-1 bg-[#1E4D3B] text-[#F8F5EE] font-medium"
          >
            Giriş Yap
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-2">
          <label htmlFor="decision-intent-input" className="sr-only">
            Bağış isteğiniz
          </label>
          <textarea
            id="decision-intent-input"
            rows={2}
            maxLength={300}
            value={intent}
            onChange={(e) => setIntent(e.target.value)}
            placeholder="Örn: Çocuklar için bir hikâye kitabı eklemek istiyorum."
            className="w-full px-3 py-2 text-sm bg-[#F8F5EE] border border-[#DCD4C3] text-[#1A2332] focus:outline-none focus:border-[#1E4D3B]"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2 px-3 text-sm font-medium bg-[#1E4D3B] text-[#F8F5EE] hover:bg-[#15382A] disabled:opacity-60"
          >
            {loading ? 'Eşleştiriliyor...' : 'Uygun Bileşeni Bul'}
          </button>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="p-2.5 text-xs border border-[#C84B31] bg-[#C84B31]/10 text-[#9B2C2C]"
        >
          {error}
        </div>
      )}

      {result && (
        <div
          data-testid="decision-result-box"
          className={`p-2.5 text-xs border ${
            result.matched
              ? 'border-[#1E4D3B] bg-[#1E4D3B]/10 text-[#1E4D3B]'
              : 'border-[#DCD4C3] bg-[#EFE9DC] text-[#1A2332]'
          }`}
        >
          <p className="font-medium">{result.message}</p>
          {result.matched && result.component && (
            <p className="mt-1 text-[#4A5568]">
              Bileşen katalogda seçildi. Tuvalde bir hücre seçerek onaylayabilirsiniz.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
