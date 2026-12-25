import { getBadgeLabel, getColorHex } from '../../constants/catalog';
import type {
  AllowedBadgeId,
  AllowedColorId,
  ComponentDefinition,
  OverwritePreviewResponse,
} from '../../types/api';
import { ComponentIcon } from '../icons/ComponentIcons';

export interface PendingCanvasAction {
  mode: 'place' | 'overwrite';
  x: number;
  y: number;
  component: ComponentDefinition;
  color: AllowedColorId | null;
  badge: AllowedBadgeId | null;
  overwritePreview?: OverwritePreviewResponse;
}

interface ConfirmActionModalProps {
  action: PendingCanvasAction | null;
  userBalance: number;
  submitting: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  onOpenTokenModal: () => void;
}

export function ConfirmActionModal({
  action,
  userBalance,
  submitting,
  error,
  onConfirm,
  onCancel,
  onOpenTokenModal,
}: ConfirmActionModalProps) {
  if (!action) return null;

  const isOverwrite = action.mode === 'overwrite';
  const preview = action.overwritePreview;
  const requiredTokens = isOverwrite
    ? (preview?.net_token_cost ?? action.component.token_cost)
    : action.component.token_cost;

  const insufficientBalance = isOverwrite
    ? preview
      ? !preview.sufficient_balance && preview.net_token_cost > 0
      : userBalance < requiredTokens
    : userBalance < requiredTokens;

  const costTooLow =
    isOverwrite && preview !== undefined && preview.reason === 'CANVAS_OVERWRITE_COST_TOO_LOW';

  const canConfirm = isOverwrite
    ? Boolean(preview?.can_overwrite) && !submitting
    : !insufficientBalance && !submitting;

  const badgeLabel = getBadgeLabel(action.badge);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-action-title"
      className="fixed inset-0 z-50 bg-[#1A2332]/50 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-[#F8F5EE] border border-[#1A2332] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-[#DCD4C3] pb-3">
          <div>
            <h2 id="confirm-action-title" className="font-serif text-lg font-semibold text-[#1A2332]">
              {isOverwrite ? 'Üzerine Yazma Onayı' : 'Yerleştirme Onayı'}
            </h2>
            <p className="font-mono text-xs text-[#4A5568] mt-0.5">
              Konum: ({action.x}, {action.y}) · Boyut: {action.component.width}x{action.component.height}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Kapat"
            className="px-2 py-0.5 text-sm border border-[#DCD4C3] text-[#4A5568] hover:text-[#1A2332]"
          >
            Kapat
          </button>
        </div>

        {/* Target component summary */}
        <div className="flex items-center gap-3 p-3 bg-[#FDFBF7] border border-[#DCD4C3]">
          <div className="w-11 h-11 shrink-0 border border-[#DCD4C3] bg-[#F8F5EE] flex items-center justify-center p-1.5">
            <ComponentIcon
              componentId={action.component.id}
              accentColor={getColorHex(action.color)}
              className="w-8 h-8"
            />
          </div>
          <div className="text-sm">
            <div className="font-semibold text-[#1A2332]">{action.component.name}</div>
            <div className="text-xs text-[#4A5568]">{action.component.donation_item}</div>
            {badgeLabel && (
              <div className="text-xs font-mono text-[#1E4D3B] mt-0.5">Rozet: {badgeLabel}</div>
            )}
          </div>
        </div>

        {/* Overwrite breakdown from backend preview */}
        {isOverwrite && preview && (
          <div className="space-y-2 p-3 bg-[#EFE9DC] border border-[#DCD4C3] text-xs">
            <p className="font-semibold text-[#1A2332]">
              Kaldırılacak Mevcut Bileşenler ({preview.overlapping_items.length}):
            </p>
            <ul className="space-y-1">
              {preview.overlapping_items.map((oldItem) => (
                <li key={oldItem.id} className="flex justify-between font-mono text-[#4A5568]">
                  <span>
                    {oldItem.component_name} ({oldItem.x},{oldItem.y})
                  </span>
                  <span>{oldItem.token_cost} Token</span>
                </li>
              ))}
            </ul>
            <div className="border-t border-[#DCD4C3] pt-2 space-y-1 font-mono">
              <div className="flex justify-between">
                <span>Yeni bileşen değeri:</span>
                <span>{preview.new_component.token_cost} Token</span>
              </div>
              <div className="flex justify-between">
                <span>Kaldırılan toplam değer:</span>
                <span>-{preview.removed_total_cost} Token</span>
              </div>
              <div className="flex justify-between font-semibold text-[#1A2332] text-sm pt-1">
                <span>Ödenecek Net Fark:</span>
                <span>{preview.net_token_cost} Token</span>
              </div>
            </div>
          </div>
        )}

        {/* Standard place cost breakdown */}
        {!isOverwrite && (
          <div className="p-3 bg-[#EFE9DC] border border-[#DCD4C3] font-mono text-xs space-y-1">
            <div className="flex justify-between">
              <span>Bileşen maliyeti:</span>
              <strong className="text-[#1A2332]">{requiredTokens} Token</strong>
            </div>
            <div className="flex justify-between">
              <span>Mevcut bakiyeniz:</span>
              <strong>{userBalance} Token</strong>
            </div>
          </div>
        )}

        {costTooLow && (
          <div role="alert" className="p-3 text-xs border border-[#C84B31] bg-[#C84B31]/10 text-[#9B2C2C]">
            Yeni bileşenin maliyeti, kaldırılacak mevcut bileşenlerin toplam maliyetinden kesinlikle yüksek olmalıdır.
          </div>
        )}

        {insufficientBalance && !costTooLow && (
          <div role="alert" className="p-3 text-xs border border-[#C84B31] bg-[#C84B31]/10 text-[#9B2C2C] space-y-2">
            <p>
              Bu işlem için yeterli token bakiyeniz bulunmuyor (Gerekli: {requiredTokens} Token, Mevcut: {userBalance} Token).
            </p>
            <button
              type="button"
              onClick={() => {
                onCancel();
                onOpenTokenModal();
              }}
              className="px-3 py-1.5 bg-[#C84B31] text-[#F8F5EE] font-medium"
            >
              Token Yükle
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="p-3 text-xs border border-[#C84B31] bg-[#C84B31]/10 text-[#9B2C2C]">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCD4C3]">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm border border-[#DCD4C3] bg-[#FDFBF7] text-[#1A2332] hover:bg-[#EFE9DC]"
          >
            Vazgeç
          </button>
          <button
            type="button"
            data-testid="confirm-canvas-action-btn"
            disabled={!canConfirm}
            onClick={onConfirm}
            className="px-4 py-2 text-sm font-medium bg-[#1E4D3B] text-[#F8F5EE] hover:bg-[#15382A] disabled:opacity-50"
          >
            {submitting
              ? 'İşleniyor...'
              : isOverwrite
                ? `Üzerine Yazmayı Onayla (${requiredTokens} Token)`
                : `Yerleştirmeyi Onayla (${requiredTokens} Token)`}
          </button>
        </div>
      </div>
    </div>
  );
}
