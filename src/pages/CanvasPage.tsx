import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ComponentCatalog } from '../components/canvas/ComponentCatalog';
import { DecisionBox } from '../components/canvas/DecisionBox';
import { DonationCanvas } from '../components/canvas/DonationCanvas';
import { ComponentIcon } from '../components/icons/ComponentIcons';
import {
  ConfirmActionModal,
  type PendingCanvasAction,
} from '../components/modal/ConfirmActionModal';
import { getBadgeLabel, getColorHex } from '../constants/catalog';
import { useAuth } from '../hooks/useAuth';
import { ApiClientError, canvasApi } from '../services/api';
import type {
  AllowedBadgeId,
  AllowedColorId,
  CanvasItemRecord,
  ComponentDefinition,
} from '../types/api';

interface CanvasPageProps {
  onStatsRefresh: () => void;
  onOpenTokenModal: () => void;
}

export function CanvasPage({ onStatsRefresh, onOpenTokenModal }: CanvasPageProps) {
  const { user, isAuthenticated, updateBalanceLocal } = useAuth();

  const [columns, setColumns] = useState(100);
  const [rows, setRows] = useState(100);
  const [items, setItems] = useState<CanvasItemRecord[]>([]);
  const [loadingCanvas, setLoadingCanvas] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [selectedComponent, setSelectedComponent] = useState<ComponentDefinition | null>(null);
  const [selectedColor, setSelectedColor] = useState<AllowedColorId | null>(null);
  const [selectedBadge, setSelectedBadge] = useState<AllowedBadgeId | null>(null);
  const [inspectedItem, setInspectedItem] = useState<CanvasItemRecord | null>(null);

  const [pendingAction, setPendingAction] = useState<PendingCanvasAction | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const fetchCanvas = useCallback(async () => {
    setLoadingCanvas(true);
    setPageError(null);
    try {
      const data = await canvasApi.getCanvas();
      setColumns(data.canvas.columns);
      setRows(data.canvas.rows);
      setItems(data.items);
    } catch (err) {
      setPageError(
        err instanceof ApiClientError ? err.message : 'Tuval verileri yüklenemedi.'
      );
    } finally {
      setLoadingCanvas(false);
    }
  }, []);

  useEffect(() => {
    fetchCanvas();
  }, [fetchCanvas]);

  const handleSelectComponent = (comp: ComponentDefinition) => {
    setSelectedComponent(comp);
    setSelectedColor(comp.supported_features.includes('color') ? comp.default_color : null);
    setSelectedBadge(null);
    setStatusNotice(null);
  };

  const handleDecisionMatched = (
    comp: ComponentDefinition,
    color: AllowedColorId | null
  ) => {
    setSelectedComponent(comp);
    setSelectedColor(
      comp.supported_features.includes('color') ? (color ?? comp.default_color) : null
    );
    setSelectedBadge(null);
    setStatusNotice(null);
  };

  const handleCellClick = async (
    x: number,
    y: number,
    overlapping: CanvasItemRecord[]
  ) => {
    if (!selectedComponent) return;
    setPageError(null);
    setModalError(null);

    if (x + selectedComponent.width > columns || y + selectedComponent.height > rows) {
      setPageError('Seçilen bileşen tuval sınırlarının dışına taşıyor.');
      return;
    }

    if (!isAuthenticated) {
      setPageError('Tuvale bileşen yerleştirmek için önce giriş yapmalısınız.');
      return;
    }

    const colorToUse = selectedComponent.supported_features.includes('color')
      ? (selectedColor ?? selectedComponent.default_color)
      : null;
    const badgeToUse = selectedComponent.supported_features.includes('badge')
      ? selectedBadge
      : null;

    if (overlapping.length === 0) {
      setPendingAction({
        mode: 'place',
        x,
        y,
        component: selectedComponent,
        color: colorToUse,
        badge: badgeToUse,
      });
      return;
    }

    // Occupied cells -> fetch authoritative overwrite preview from backend before asking confirmation
    try {
      const preview = await canvasApi.previewOverwrite({
        component_id: selectedComponent.id,
        x,
        y,
        color: colorToUse,
        badge: badgeToUse,
      });

      setPendingAction({
        mode: 'overwrite',
        x,
        y,
        component: selectedComponent,
        color: colorToUse,
        badge: badgeToUse,
        overwritePreview: preview,
      });
    } catch (err) {
      setPageError(
        err instanceof ApiClientError
          ? err.message
          : 'Üzerine yazma önizlemesi alınamadı.'
      );
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    setSubmittingAction(true);
    setModalError(null);

    try {
      if (pendingAction.mode === 'place') {
        const res = await canvasApi.place({
          component_id: pendingAction.component.id,
          x: pendingAction.x,
          y: pendingAction.y,
          color: pendingAction.color,
          badge: pendingAction.badge,
          confirmed: true,
        });
        updateBalanceLocal(res.new_balance);
        setStatusNotice(
          `${res.item.component_name} (${res.item.x}, ${res.item.y}) konumuna yerleştirildi. Kalan bakiye: ${res.new_balance} Token.`
        );
      } else {
        const res = await canvasApi.overwrite({
          component_id: pendingAction.component.id,
          x: pendingAction.x,
          y: pendingAction.y,
          color: pendingAction.color,
          badge: pendingAction.badge,
          confirmed: true,
        });
        updateBalanceLocal(res.new_balance);
        setStatusNotice(
          `${res.item.component_name} (${res.item.x}, ${res.item.y}) konumuna üzerine yazıldı (Net: ${res.net_token_cost} Token). Kalan bakiye: ${res.new_balance} Token.`
        );
      }

      setPendingAction(null);
      await fetchCanvas();
      onStatsRefresh();
    } catch (err) {
      setModalError(
        err instanceof ApiClientError
          ? err.message
          : 'İşlem tamamlanırken bir hata oluştu.'
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-4">
      {pageError && (
        <div
          role="alert"
          className="p-3 text-sm border border-[#C84B31] bg-[#C84B31]/10 text-[#9B2C2C] flex items-center justify-between gap-3"
        >
          <span>{pageError}</span>
          {!isAuthenticated && (
            <Link to="/giris" className="shrink-0 underline font-medium">
              Giriş Yap
            </Link>
          )}
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className="p-3 text-sm border border-[#1E4D3B] bg-[#1E4D3B]/10 text-[#1E4D3B]"
        >
          {statusNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Dominant 100x100 Canvas Area */}
        <div className="lg:col-span-8 space-y-4">
          <DonationCanvas
            columns={columns}
            rows={rows}
            items={items}
            selectedComponent={selectedComponent}
            selectedColor={selectedColor}
            loading={loadingCanvas}
            onCellClick={handleCellClick}
            onInspectItem={setInspectedItem}
          />

          {/* Selected / Inspected Placed Item Details */}
          {inspectedItem && (
            <section
              aria-label="Seçilen Bileşen Ayrıntıları"
              className="border border-[#DCD4C3] bg-[#FDFBF7] p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 border border-[#DCD4C3] bg-[#F8F5EE] flex items-center justify-center p-1.5">
                  <ComponentIcon
                    componentId={inspectedItem.component_id}
                    accentColor={getColorHex(inspectedItem.color)}
                    className="w-9 h-9"
                  />
                </div>
                <div>
                  <h3 className="font-serif text-base font-semibold text-[#1A2332]">
                    {inspectedItem.component_name}
                  </h3>
                  <p className="text-xs text-[#4A5568]">{inspectedItem.donation_item}</p>
                  <div className="font-mono text-xs text-[#4A5568] mt-1 flex flex-wrap gap-3">
                    <span>Maliyet: {inspectedItem.token_cost} Token</span>
                    <span>Bağışçı: {inspectedItem.username}</span>
                    <span>
                      Konum: ({inspectedItem.x}, {inspectedItem.y}) · {inspectedItem.width}x
                      {inspectedItem.height}
                    </span>
                    <span>
                      Tarih: {new Date(inspectedItem.created_at).toLocaleDateString('tr-TR')}
                    </span>
                    {getBadgeLabel(inspectedItem.badge) && (
                      <span>Rozet: {getBadgeLabel(inspectedItem.badge)}</span>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setInspectedItem(null)}
                className="px-2.5 py-1 text-xs border border-[#DCD4C3] text-[#4A5568] hover:text-[#1A2332]"
              >
                Kapat
              </button>
            </section>
          )}
        </div>

        {/* Right Editorial Sidebar: Decision Box + 24-Component Catalog */}
        <aside className="lg:col-span-4 space-y-4">
          <DecisionBox onDecisionMatched={handleDecisionMatched} />
          <ComponentCatalog
            selectedComponent={selectedComponent}
            selectedColor={selectedColor}
            selectedBadge={selectedBadge}
            onSelectComponent={handleSelectComponent}
            onSelectColor={setSelectedColor}
            onSelectBadge={setSelectedBadge}
          />
          {selectedComponent && (
            <button
              type="button"
              onClick={() => setSelectedComponent(null)}
              className="w-full py-2 text-xs border border-[#DCD4C3] bg-[#F8F5EE] text-[#4A5568] hover:text-[#1A2332]"
            >
              Seçimi Temizle (İnceleme Moduna Dön)
            </button>
          )}
        </aside>
      </div>

      <ConfirmActionModal
        action={pendingAction}
        userBalance={user?.token_balance ?? 0}
        submitting={submittingAction}
        error={modalError}
        onConfirm={handleConfirmAction}
        onCancel={() => {
          setPendingAction(null);
          setModalError(null);
        }}
        onOpenTokenModal={onOpenTokenModal}
      />
    </main>
  );
}
