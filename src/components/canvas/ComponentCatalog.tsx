import { useMemo } from 'react';
import {
  CATALOG,
  CATEGORY_LABELS,
  getColorHex,
} from '../../constants/catalog';
import type {
  AllowedBadgeId,
  AllowedColorId,
  ComponentDefinition,
} from '../../types/api';
import { ComponentIcon } from '../icons/ComponentIcons';

interface ComponentCatalogProps {
  selectedComponent: ComponentDefinition | null;
  selectedColor: AllowedColorId | null;
  selectedBadge: AllowedBadgeId | null;
  onSelectComponent: (comp: ComponentDefinition) => void;
  onSelectColor: (color: AllowedColorId) => void;
  onSelectBadge: (badge: AllowedBadgeId | null) => void;
}

const CATEGORIES: Array<'small' | 'medium' | 'large'> = ['small', 'medium', 'large'];

export function ComponentCatalog({
  selectedComponent,
  selectedColor,
  selectedBadge,
  onSelectComponent,
  onSelectColor,
  onSelectBadge,
}: ComponentCatalogProps) {
  const grouped = useMemo(() => {
    return {
      small: CATALOG.components.filter((c) => c.category === 'small'),
      medium: CATALOG.components.filter((c) => c.category === 'medium'),
      large: CATALOG.components.filter((c) => c.category === 'large'),
    };
  }, []);

  const supportsColor = selectedComponent?.supported_features.includes('color') ?? false;
  const supportsBadge = selectedComponent?.supported_features.includes('badge') ?? false;

  return (
    <section
      aria-label="Onaylı 24 Bileşen Kataloğu"
      className="border border-[#DCD4C3] bg-[#FDFBF7] p-4 flex flex-col gap-4"
    >
      <div className="flex items-baseline justify-between border-b border-[#DCD4C3] pb-2">
        <h2 className="font-serif text-base font-semibold text-[#1A2332]">
          Bileşen Kataloğu
        </h2>
        <span className="font-mono text-xs text-[#4A5568]">
          {CATALOG.components.length} onaylı kalem
        </span>
      </div>

      {/* Selected component feature options */}
      {selectedComponent && (
        <div className="p-3 bg-[#EFE9DC] border border-[#DCD4C3] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-[#1A2332]">
                {selectedComponent.name}
              </p>
              <p className="text-xs text-[#4A5568]">{selectedComponent.donation_item}</p>
            </div>
            <div className="text-right font-mono text-xs">
              <div className="font-semibold text-[#1E4D3B]">
                {selectedComponent.token_cost} Token
              </div>
              <div className="text-[#4A5568]">
                {selectedComponent.width}x{selectedComponent.height}
              </div>
            </div>
          </div>

          {supportsColor && (
            <div>
              <p className="text-xs font-medium text-[#1A2332] mb-1.5">Renk Seçeneği</p>
              <div className="flex flex-wrap gap-1.5">
                {CATALOG.allowed_colors.map((c) => {
                  const active = (selectedColor ?? selectedComponent.default_color) === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectColor(c.id)}
                      aria-pressed={active}
                      className={`px-2 py-1 text-xs border flex items-center gap-1.5 ${
                        active
                          ? 'border-[#1A2332] bg-[#F8F5EE] font-semibold'
                          : 'border-[#DCD4C3] bg-[#FDFBF7] text-[#4A5568]'
                      }`}
                    >
                      <span
                        className="inline-block w-2.5 h-2.5 border border-[#1A2332]/30"
                        style={{ backgroundColor: c.hex }}
                      />
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {supportsBadge && (
            <div>
              <p className="text-xs font-medium text-[#1A2332] mb-1.5">
                Kitap Rozeti (İsteğe Bağlı)
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelectBadge(null)}
                  className={`px-2 py-1 text-xs border ${
                    selectedBadge === null
                      ? 'border-[#1A2332] bg-[#F8F5EE] font-semibold'
                      : 'border-[#DCD4C3] bg-[#FDFBF7] text-[#4A5568]'
                  }`}
                >
                  Rozetsiz
                </button>
                {CATALOG.allowed_badges.map((b) => {
                  const active = selectedBadge === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onSelectBadge(b.id)}
                      aria-pressed={active}
                      className={`px-2 py-1 text-xs border ${
                        active
                          ? 'border-[#1A2332] bg-[#F8F5EE] font-semibold'
                          : 'border-[#DCD4C3] bg-[#FDFBF7] text-[#4A5568]'
                      }`}
                    >
                      {b.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Categorized 24 items */}
      <div className="space-y-4 max-h-[48vh] overflow-y-auto pr-1">
        {CATEGORIES.map((cat) => (
          <div key={cat}>
            <h3 className="font-mono text-[11px] uppercase tracking-wider text-[#4A5568] mb-2">
              {CATEGORY_LABELS[cat]}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-1.5">
              {grouped[cat].map((comp) => {
                const isSelected = selectedComponent?.id === comp.id;
                const accent = isSelected
                  ? getColorHex(selectedColor ?? comp.default_color)
                  : getColorHex(comp.default_color);

                return (
                  <button
                    key={comp.id}
                    type="button"
                    data-testid={`catalog-item-${comp.id}`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectComponent(comp)}
                    className={`text-left p-2 border flex items-center gap-2.5 transition-colors ${
                      isSelected
                        ? 'border-[#1E4D3B] bg-[#EFE9DC]'
                        : 'border-[#DCD4C3] bg-[#F8F5EE] hover:bg-[#EFE9DC]/60'
                    }`}
                  >
                    <div className="w-8 h-8 shrink-0 border border-[#DCD4C3] bg-[#FDFBF7] flex items-center justify-center p-1">
                      <ComponentIcon
                        componentId={comp.id}
                        accentColor={accent}
                        className="w-6 h-6"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-[#1A2332] truncate">
                        {comp.name}
                      </div>
                      <div className="font-mono text-[11px] text-[#4A5568]">
                        {comp.token_cost} Token · {comp.width}x{comp.height}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
