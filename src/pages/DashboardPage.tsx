import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ComponentIcon } from '../components/icons/ComponentIcons';
import { getColorHex } from '../constants/catalog';
import { useAuth } from '../hooks/useAuth';
import {
  ApiClientError,
  canvasApi,
  paymentApi,
  tokenApi,
} from '../services/api';
import type {
  CanvasItemRecord,
  PaymentOrderRecord,
  TokenLedgerEntry,
} from '../types/api';

interface DashboardPageProps {
  onOpenTokenModal: () => void;
}

const LEDGER_LABELS: Record<TokenLedgerEntry['transaction_type'], string> = {
  signup_bonus: 'Kayıt Hediyesi',
  placement: 'Tuval Yerleştirme',
  overwrite: 'Üzerine Yazma',
  purchase: 'Token Yükleme',
};

const ORDER_STATUS_LABELS: Record<PaymentOrderRecord['status'], string> = {
  pending: 'Ödeme Bekleniyor',
  paid: 'Ödendi',
  failed: 'Başarısız',
  cancelled: 'İptal Edildi',
};

export function DashboardPage({ onOpenTokenModal }: DashboardPageProps) {
  const { user, isAuthenticated, logout, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [balance, setBalance] = useState<number | null>(null);
  const [ledgerSum, setLedgerSum] = useState<number | null>(null);
  const [myItems, setMyItems] = useState<CanvasItemRecord[]>([]);
  const [ledger, setLedger] = useState<TokenLedgerEntry[]>([]);
  const [orders, setOrders] = useState<PaymentOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [balRes, canvasRes, ledgerRes, ordersRes] = await Promise.all([
        tokenApi.getBalance(),
        canvasApi.getCanvas(),
        tokenApi.getLedger(1, 25),
        paymentApi.getOrders(),
      ]);

      setBalance(balRes.balance);
      setLedgerSum(balRes.ledger_sum);
      setMyItems(canvasRes.items.filter((i) => i.user_id === user.id));
      setLedger(ledgerRes.items);
      setOrders(ordersRes.orders);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Panel verileri yüklenemedi.'
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (isAuthenticated) {
      loadDashboard();
    }
  }, [isAuthenticated, loadDashboard]);

  if (!isAuthenticated || !user) {
    return (
      <main className="max-w-md mx-auto px-4 py-12 text-center space-y-4">
        <h1 className="font-serif text-2xl font-semibold text-[#1A2332]">
          Kullanıcı Paneli
        </h1>
        <p className="text-sm text-[#4A5568]">
          Hesap bilgilerinizi, bakiyenizi ve sipariş geçmişinizi görmek için giriş yapın.
        </p>
        <Link
          to="/giris"
          className="inline-block px-5 py-2.5 text-sm font-medium bg-[#1E4D3B] text-[#F8F5EE]"
        >
          Giriş Yap
        </Link>
      </main>
    );
  }

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DCD4C3] pb-4">
        <div>
          <h1 className="font-serif text-2xl font-semibold text-[#1A2332]">
            Kullanıcı Paneli
          </h1>
          <p className="font-mono text-xs text-[#4A5568] mt-1">
            {user.username} · {user.email}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await refreshUser();
              await loadDashboard();
            }}
            className="px-3 py-1.5 text-xs border border-[#DCD4C3] bg-[#FDFBF7] hover:bg-[#EFE9DC]"
          >
            Yenile
          </button>
          <button
            type="button"
            onClick={onOpenTokenModal}
            className="px-3.5 py-1.5 text-xs font-medium bg-[#1E4D3B] text-[#F8F5EE]"
          >
            Token Yükle
          </button>
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/');
            }}
            className="px-3 py-1.5 text-xs border border-[#C84B31] text-[#C84B31] hover:bg-[#C84B31]/10"
          >
            Çıkış Yap
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 text-xs border border-[#C84B31] bg-[#C84B31]/10 text-[#9B2C2C]">
          {error}
        </div>
      )}

      {/* Account & Balance Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="border border-[#DCD4C3] bg-[#FDFBF7] p-4">
          <div className="font-mono text-xs text-[#4A5568]">Güncel Token Bakiyesi</div>
          <div className="font-mono text-2xl font-semibold text-[#1E4D3B] mt-1">
            {balance ?? user.token_balance} Token
          </div>
          {ledgerSum !== null && (
            <div className="font-mono text-[11px] text-[#4A5568] mt-1">
              Defter toplamı: {ledgerSum} Token
            </div>
          )}
        </div>
        <div className="border border-[#DCD4C3] bg-[#FDFBF7] p-4">
          <div className="font-mono text-xs text-[#4A5568]">Tuvaldeki Bileşenleriniz</div>
          <div className="font-mono text-2xl font-semibold text-[#1A2332] mt-1">
            {myItems.length}
          </div>
        </div>
        <div className="border border-[#DCD4C3] bg-[#FDFBF7] p-4">
          <div className="font-mono text-xs text-[#4A5568]">Toplam Sipariş</div>
          <div className="font-mono text-2xl font-semibold text-[#1A2332] mt-1">
            {orders.length}
          </div>
        </div>
      </section>

      {loading ? (
        <p className="text-sm text-[#4A5568]">Veriler yükleniyor...</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Placed components */}
          <section className="border border-[#DCD4C3] bg-[#FDFBF7] p-4 space-y-3">
            <h2 className="font-serif text-lg font-semibold text-[#1A2332] border-b border-[#DCD4C3] pb-2">
              Yerleştirdiğiniz Bileşenler
            </h2>
            {myItems.length === 0 ? (
              <p className="text-xs text-[#4A5568]">
                Henüz tuvale bileşen yerleştirmediniz.{' '}
                <Link to="/tuval" className="text-[#1E4D3B] underline">
                  Tuvale gidin
                </Link>
                .
              </p>
            ) : (
              <ul className="divide-y divide-[#DCD4C3]">
                {myItems.map((item) => (
                  <li key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <ComponentIcon
                        componentId={item.component_id}
                        accentColor={getColorHex(item.color)}
                        className="w-6 h-6"
                      />
                      <div>
                        <div className="text-sm font-medium text-[#1A2332]">
                          {item.component_name}
                        </div>
                        <div className="font-mono text-xs text-[#4A5568]">
                          ({item.x}, {item.y}) · {item.width}x{item.height}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[#1E4D3B]">
                      {item.token_cost} Token
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Orders history */}
          <section className="border border-[#DCD4C3] bg-[#FDFBF7] p-4 space-y-3">
            <h2 className="font-serif text-lg font-semibold text-[#1A2332] border-b border-[#DCD4C3] pb-2">
              Ödeme ve Sipariş Geçmişi
            </h2>
            {orders.length === 0 ? (
              <p className="text-xs text-[#4A5568]">Henüz token yükleme siparişiniz bulunmuyor.</p>
            ) : (
              <ul className="divide-y divide-[#DCD4C3]">
                {orders.map((order) => (
                  <li key={order.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-mono font-semibold text-[#1A2332]">
                        {order.order_ref}
                      </div>
                      <div className="text-[#4A5568]">
                        +{order.package_size} Token ·{' '}
                        {new Date(order.created_at).toLocaleDateString('tr-TR')}
                      </div>
                    </div>
                    <span
                      className={`font-mono px-2 py-0.5 border ${
                        order.status === 'paid'
                          ? 'border-[#1E4D3B] text-[#1E4D3B]'
                          : order.status === 'failed'
                            ? 'border-[#C84B31] text-[#C84B31]'
                            : 'border-[#DCD4C3] text-[#4A5568]'
                      }`}
                    >
                      {ORDER_STATUS_LABELS[order.status]}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Token Ledger */}
          <section className="lg:col-span-2 border border-[#DCD4C3] bg-[#FDFBF7] p-4 space-y-3">
            <h2 className="font-serif text-lg font-semibold text-[#1A2332] border-b border-[#DCD4C3] pb-2">
              Token Hareket Geçmişi (Ledger)
            </h2>
            {ledger.length === 0 ? (
              <p className="text-xs text-[#4A5568]">Henüz token hareketi bulunmuyor.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#DCD4C3] font-mono text-[#4A5568]">
                      <th className="py-2 pr-3">Tür</th>
                      <th className="py-2 pr-3">Açıklama</th>
                      <th className="py-2 pr-3">Miktar</th>
                      <th className="py-2">Tarih</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE9DC]">
                    {ledger.map((entry) => (
                      <tr key={entry.id}>
                        <td className="py-2 pr-3 font-mono text-[#1A2332]">
                          {LEDGER_LABELS[entry.transaction_type]}
                        </td>
                        <td className="py-2 pr-3 text-[#4A5568]">{entry.description}</td>
                        <td
                          className={`py-2 pr-3 font-mono font-semibold ${
                            entry.amount > 0 ? 'text-[#1E4D3B]' : 'text-[#C84B31]'
                          }`}
                        >
                          {entry.amount > 0 ? `+${entry.amount}` : entry.amount} Token
                        </td>
                        <td className="py-2 font-mono text-[#4A5568]">
                          {new Date(entry.created_at).toLocaleString('tr-TR')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
