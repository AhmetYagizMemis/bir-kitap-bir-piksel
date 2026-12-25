import { useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { ApiClientError, paymentApi } from '../../services/api';
import type {
  CreateOrderResponse,
  PackageSize,
  PaymentOrderRecord,
  TokenPackage,
} from '../../types/api';

interface TokenModalProps {
  open: boolean;
  onClose: () => void;
}

export function TokenModal({ open, onClose }: TokenModalProps) {
  const { refreshUser } = useAuth();
  const [packages, setPackages] = useState<TokenPackage[]>([]);
  const [loadingPackages, setLoadingPackages] = useState(false);
  const [creatingPackage, setCreatingPackage] = useState<PackageSize | null>(null);
  const [createdOrder, setCreatedOrder] = useState<CreateOrderResponse | null>(null);
  const [orderStatus, setOrderStatus] = useState<PaymentOrderRecord['status'] | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingPackages(true);
    setError(null);

    paymentApi
      .getPackages()
      .then((res) => {
        if (active) setPackages(res.packages);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiClientError
              ? err.message
              : 'Token paketleri yüklenemedi.'
          );
        }
      })
      .finally(() => {
        if (active) setLoadingPackages(false);
      });

    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const handleSelectPackage = async (size: PackageSize) => {
    setCreatingPackage(size);
    setError(null);
    setCopied(false);

    try {
      const res = await paymentApi.createOrder(size);
      setCreatedOrder(res);
      setOrderStatus(res.order.status);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Sipariş oluşturulurken bir hata oluştu.'
      );
    } finally {
      setCreatingPackage(null);
    }
  };

  const handleCopyRef = async () => {
    if (!createdOrder) return;
    try {
      await navigator.clipboard.writeText(createdOrder.order_ref);
      setCopied(true);
    } catch {
      setError('Sipariş kodu panoya kopyalanamadı. Lütfen kodu manuel olarak seçip kopyalayın.');
    }
  };

  const handleCheckStatus = async () => {
    if (!createdOrder) return;
    setCheckingStatus(true);
    setError(null);
    try {
      const res = await paymentApi.getOrderById(createdOrder.order.id);
      setOrderStatus(res.order.status);
      if (res.order.status === 'paid') {
        await refreshUser();
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Sipariş durumu sorgulanamadı.'
      );
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleResetAndClose = () => {
    setCreatedOrder(null);
    setOrderStatus(null);
    setCopied(false);
    setError(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="token-modal-title"
      className="fixed inset-0 z-50 bg-[#1A2332]/50 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg bg-[#F8F5EE] border border-[#1A2332] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 border-b border-[#DCD4C3] pb-3">
          <div>
            <h2 id="token-modal-title" className="font-serif text-xl font-semibold text-[#1A2332]">
              Token Yükle
            </h2>
            <p className="text-xs text-[#4A5568] mt-0.5">
              Köy okulu kütüphane kampanyasını desteklemek için Shopier üzerinden token paketi seçin.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label="Kapat"
            className="px-2 py-0.5 text-sm border border-[#DCD4C3] text-[#4A5568] hover:text-[#1A2332]"
          >
            Kapat
          </button>
        </div>

        {error && (
          <div role="alert" className="p-3 text-xs border border-[#C84B31] bg-[#C84B31]/10 text-[#9B2C2C]">
            {error}
          </div>
        )}

        {!createdOrder ? (
          <div className="space-y-3">
            {loadingPackages ? (
              <p className="text-sm text-[#4A5568] py-4 text-center">Paketler yükleniyor...</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {packages.map((pkg) => (
                  <div
                    key={pkg.id}
                    className="border border-[#DCD4C3] bg-[#FDFBF7] p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="font-mono text-lg font-semibold text-[#1E4D3B]">
                        {pkg.label}
                      </div>
                      <p className="text-xs text-[#4A5568] mt-1">
                        {pkg.available
                          ? 'Shopier ödeme bağlantısı aktif'
                          : 'Bağlantı henüz yapılandırılmamış'}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid={`select-package-${pkg.id}`}
                      disabled={!pkg.available || creatingPackage !== null}
                      onClick={() => handleSelectPackage(pkg.id)}
                      className="w-full py-2 px-3 text-xs font-medium bg-[#1E4D3B] text-[#F8F5EE] hover:bg-[#15382A] disabled:opacity-50"
                    >
                      {creatingPackage === pkg.id ? 'Hazırlanıyor...' : 'Paketi Seç'}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <p className="text-xs text-[#4A5568] border-t border-[#DCD4C3] pt-3">
              Not: Paket seçimi tek başına token eklemez. Token bakiyeniz yalnızca Shopier ödemesi sunucu tarafından doğrulandığında güncellenir.
            </p>
          </div>
        ) : (
          <div data-testid="created-order-panel" className="space-y-4">
            <div className="p-3.5 bg-[#EFE9DC] border border-[#1E4D3B] space-y-2">
              <p className="text-xs font-semibold text-[#1A2332]">
                1. Sipariş Referans Kodunuzu Kopyalayın
              </p>
              <p className="text-xs text-[#4A5568]">
                {createdOrder.instructions}
              </p>
              <div className="flex items-center gap-2">
                <code
                  data-testid="order-ref-code"
                  className="flex-1 px-3 py-2 bg-[#FDFBF7] border border-[#DCD4C3] font-mono text-sm font-semibold text-[#1A2332] select-all"
                >
                  {createdOrder.order_ref}
                </code>
                <button
                  type="button"
                  data-testid="copy-order-ref-btn"
                  onClick={handleCopyRef}
                  className="px-3 py-2 text-xs font-medium border border-[#1A2332] bg-[#F8F5EE] hover:bg-[#E6DFD1]"
                >
                  {copied ? 'Kopyalandı' : 'Kopyala'}
                </button>
              </div>
            </div>

            <div className="p-3.5 bg-[#FDFBF7] border border-[#DCD4C3] space-y-2.5">
              <p className="text-xs font-semibold text-[#1A2332]">
                2. Shopier Üzerinden Ödemeyi Tamamlayın (+{createdOrder.order.package_size} Token)
              </p>
              <p className="text-xs text-[#4A5568]">
                Shopier sayfasına yönlendirilmeniz ödemenin tamamlandığı anlamına gelmez. Ödeme sırasında hesap e-postanızı kullanın ve sipariş notuna yukarıdaki kodu ekleyin.
              </p>
              <a
                href={createdOrder.payment_url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="shopier-external-link"
                className="inline-block w-full text-center py-2.5 px-4 text-sm font-medium bg-[#C84B31] text-[#F8F5EE] hover:bg-[#A63B24]"
              >
                Shopier Ödeme Sayfasına Git
              </a>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DCD4C3] text-xs">
              <div className="font-mono">
                Sipariş Durumu:{' '}
                <strong
                  data-testid="order-status-label"
                  className={
                    orderStatus === 'paid'
                      ? 'text-[#1E4D3B]'
                      : orderStatus === 'failed'
                        ? 'text-[#C84B31]'
                        : 'text-[#1A2332]'
                  }
                >
                  {orderStatus === 'paid'
                    ? 'Ödendi (Token Eklendi)'
                    : orderStatus === 'failed'
                      ? 'Başarısız'
                      : 'Ödeme Bekleniyor'}
                </strong>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCheckStatus}
                  disabled={checkingStatus}
                  className="px-3 py-1.5 border border-[#1E4D3B] text-[#1E4D3B] hover:bg-[#EFE9DC] font-medium disabled:opacity-50"
                >
                  {checkingStatus ? 'Kontrol ediliyor...' : 'Durumu Kontrol Et'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreatedOrder(null);
                    setOrderStatus(null);
                  }}
                  className="px-3 py-1.5 border border-[#DCD4C3] text-[#4A5568] hover:text-[#1A2332]"
                >
                  Yeni Paket
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
