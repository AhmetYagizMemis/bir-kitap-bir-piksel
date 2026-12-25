import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { getBadgeLabel, getColorHex } from '../../constants/catalog';
import type {
  AllowedColorId,
  CanvasItemRecord,
  ComponentDefinition,
} from '../../types/api';
import { ComponentIcon } from '../icons/ComponentIcons';

interface DonationCanvasProps {
  columns: number;
  rows: number;
  items: CanvasItemRecord[];
  selectedComponent: ComponentDefinition | null;
  selectedColor: AllowedColorId | null;
  loading: boolean;
  onCellClick: (x: number, y: number, overlapping: CanvasItemRecord[]) => void;
  onInspectItem: (item: CanvasItemRecord) => void;
}

const PlacedItemTile = memo(function PlacedItemTile({
  item,
  cellSize,
  onClick,
}: {
  item: CanvasItemRecord;
  cellSize: number;
  onClick: (item: CanvasItemRecord) => void;
}) {
  const accent = getColorHex(item.color);
  const badgeLabel = getBadgeLabel(item.badge);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick(item);
      }}
      title={`${item.component_name} — ${item.token_cost} Token (${item.username})`}
      aria-label={`${item.component_name}, koordinat ${item.x}, ${item.y}, ${item.token_cost} Token`}
      style={{
        left: item.x * cellSize,
        top: item.y * cellSize,
        width: item.width * cellSize,
        height: item.height * cellSize,
        borderColor: accent,
      }}
      className="absolute bg-[#F8F5EE] border flex items-center justify-center p-0.5 hover:z-20 hover:outline-2 hover:outline-[#1A2332] focus:z-20 focus:outline-2 focus:outline-[#1A2332]"
    >
      <ComponentIcon
        componentId={item.component_id}
        accentColor={accent}
        className="w-full h-full max-w-[85%] max-h-[85%]"
      />
      {badgeLabel && cellSize >= 18 && (
        <span
          className="sr-only"
        >
          {badgeLabel}
        </span>
      )}
    </button>
  );
});

export function DonationCanvas({
  columns,
  rows,
  items,
  selectedComponent,
  selectedColor,
  loading,
  onCellClick,
  onInspectItem,
}: DonationCanvasProps) {
  const [cellSize, setCellSize] = useState<number>(18);
  const [hoverCoord, setHoverCoord] = useState<{ x: number; y: number } | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);

  // Build O(1) spatial lookup map for fast overlap detection on hover/click
  const occupancyMap = useMemo(() => {
    const map = new Map<string, CanvasItemRecord>();
    for (const item of items) {
      for (let dy = 0; dy < item.height; dy += 1) {
        for (let dx = 0; dx < item.width; dx += 1) {
          map.set(`${item.x + dx},${item.y + dy}`, item);
        }
      }
    }
    return map;
  }, [items]);

  const findOverlapping = useCallback(
    (x: number, y: number, width: number, height: number): CanvasItemRecord[] => {
      const found = new Map<number, CanvasItemRecord>();
      for (let dy = 0; dy < height; dy += 1) {
        for (let dx = 0; dx < width; dx += 1) {
          const hit = occupancyMap.get(`${x + dx},${y + dy}`);
          if (hit) {
            found.set(hit.id, hit);
          }
        }
      }
      return Array.from(found.values());
    },
    [occupancyMap]
  );

  const getCoordFromPointer = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const el = gridRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const x = Math.floor((clientX - rect.left) / cellSize);
      const y = Math.floor((clientY - rect.top) / cellSize);
      if (x < 0 || y < 0 || x >= columns || y >= rows) return null;
      return { x, y };
    },
    [cellSize, columns, rows]
  );

  const handleGridClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const coord = getCoordFromPointer(e.clientX, e.clientY);
    if (!coord) return;

    if (!selectedComponent) {
      const hit = occupancyMap.get(`${coord.x},${coord.y}`);
      if (hit) {
        onInspectItem(hit);
      }
      return;
    }

    const overlapping = findOverlapping(
      coord.x,
      coord.y,
      selectedComponent.width,
      selectedComponent.height
    );
    onCellClick(coord.x, coord.y, overlapping);
  };

  const handleTileClick = useCallback(
    (item: CanvasItemRecord) => {
      if (!selectedComponent) {
        onInspectItem(item);
        return;
      }
      const overlapping = findOverlapping(
        item.x,
        item.y,
        selectedComponent.width,
        selectedComponent.height
      );
      onCellClick(item.x, item.y, overlapping);
    },
    [selectedComponent, onInspectItem, findOverlapping, onCellClick]
  );

  const previewInfo = useMemo(() => {
    if (!selectedComponent || !hoverCoord) return null;
    const outOfBounds =
      hoverCoord.x + selectedComponent.width > columns ||
      hoverCoord.y + selectedComponent.height > rows;
    const overlapping = outOfBounds
      ? []
      : findOverlapping(
          hoverCoord.x,
          hoverCoord.y,
          selectedComponent.width,
          selectedComponent.height
        );
    return {
      ...hoverCoord,
      outOfBounds,
      hasOverlap: overlapping.length > 0,
    };
  }, [selectedComponent, hoverCoord, columns, rows, findOverlapping]);

  const zoomPercent = Math.round((cellSize / 18) * 100);

  return (
    <section
      aria-label="100x100 Etkileşimli Bağış Tuvali"
      className="flex flex-col border border-[#DCD4C3] bg-[#FDFBF7]"
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#DCD4C3] bg-[#EFE9DC] text-xs">
        <div className="flex items-center gap-3 font-mono text-[#1A2332]">
          <span>
            Izgara: <strong>{columns}x{rows}</strong>
          </span>
          <span data-testid="canvas-coord-readout">
            Konum:{' '}
            <strong>
              {hoverCoord ? `(${hoverCoord.x}, ${hoverCoord.y})` : '—'}
            </strong>
          </span>
          {selectedComponent && (
            <span className="text-[#1E4D3B] font-medium">
              Aktif: {selectedComponent.name} ({selectedComponent.width}x{selectedComponent.height})
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Uzaklaştır"
            onClick={() => setCellSize((s) => Math.max(10, s - 4))}
            className="px-2 py-1 border border-[#DCD4C3] bg-[#F8F5EE] hover:bg-[#E6DFD1] font-mono"
          >
            -
          </button>
          <button
            type="button"
            aria-label="Yakınlaştırmayı sıfırla"
            onClick={() => setCellSize(18)}
            className="px-2 py-1 border border-[#DCD4C3] bg-[#F8F5EE] hover:bg-[#E6DFD1] font-mono min-w-[54px]"
          >
            %{zoomPercent}
          </button>
          <button
            type="button"
            aria-label="Yakınlaştır"
            onClick={() => setCellSize((s) => Math.min(38, s + 4))}
            className="px-2 py-1 border border-[#DCD4C3] bg-[#F8F5EE] hover:bg-[#E6DFD1] font-mono"
          >
            +
          </button>
        </div>
      </div>

      {/* Scrollable 100x100 viewport */}
      <div
        data-testid="canvas-viewport"
        className="relative overflow-auto max-h-[68vh] min-h-[380px] touch-pan-x touch-pan-y"
      >
        {loading && (
          <div className="absolute inset-0 z-30 bg-[#F8F5EE]/80 flex items-center justify-center text-sm text-[#4A5568]">
            Tuval yükleniyor...
          </div>
        )}

        <div
          ref={gridRef}
          data-testid="canvas-grid"
          role="grid"
          aria-label="Dayanışma Tuvali Izgarası"
          onMouseMove={(e) => setHoverCoord(getCoordFromPointer(e.clientX, e.clientY))}
          onMouseLeave={() => setHoverCoord(null)}
          onClick={handleGridClick}
          style={{
            width: columns * cellSize,
            height: rows * cellSize,
            backgroundSize: `${cellSize}px ${cellSize}px`,
          }}
          className="relative canvas-grid-surface select-none cursor-crosshair"
        >
          {items.map((item) => (
            <PlacedItemTile
              key={item.id}
              item={item}
              cellSize={cellSize}
              onClick={handleTileClick}
            />
          ))}

          {previewInfo && selectedComponent && (
            <div
              data-testid="canvas-placement-preview"
              style={{
                left: previewInfo.x * cellSize,
                top: previewInfo.y * cellSize,
                width: selectedComponent.width * cellSize,
                height: selectedComponent.height * cellSize,
              }}
              className={`pointer-events-none absolute z-10 border-2 flex items-center justify-center ${
                previewInfo.outOfBounds
                  ? 'border-[#9B2C2C] bg-[#9B2C2C]/15'
                  : previewInfo.hasOverlap
                    ? 'border-[#C84B31] border-dashed bg-[#C84B31]/15'
                    : 'border-[#1E4D3B] bg-[#1E4D3B]/15'
              }`}
            >
              <ComponentIcon
                componentId={selectedComponent.id}
                accentColor={getColorHex(selectedColor ?? selectedComponent.default_color)}
                className="w-full h-full max-w-[80%] max-h-[80%] opacity-80"
              />
            </div>
          )}
        </div>
      </div>

      {/* Footer legend */}
      <div className="px-3 py-2 border-t border-[#DCD4C3] bg-[#F8F5EE] flex flex-wrap items-center justify-between gap-2 text-xs text-[#4A5568]">
        <span>
          Boş bir hücreye tıklayarak seçili bileşeni yerleştirin veya dolu bir bileşenin üzerine daha yüksek değerli bileşenle yazın.
        </span>
        <div className="flex items-center gap-3 font-mono">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 border border-[#1E4D3B] bg-[#1E4D3B]/20" />
            Boş yerleştirme
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 border border-dashed border-[#C84B31] bg-[#C84B31]/20" />
            Üzerine yazma
          </span>
        </div>
      </div>
    </section>
  );
}
