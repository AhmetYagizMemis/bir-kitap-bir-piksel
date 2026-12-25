import rawCatalog from '../../components.json';
import type {
  AllowedBadgeId,
  AllowedColorId,
  BadgeDefinition,
  ColorDefinition,
  ComponentCatalog,
  ComponentDefinition,
} from '../types/api';

export const CATALOG: Readonly<ComponentCatalog> = Object.freeze(
  rawCatalog as ComponentCatalog
);

export const COMPONENTS_BY_ID: ReadonlyMap<string, ComponentDefinition> = new Map(
  CATALOG.components.map((c) => [c.id, c])
);

export const COLORS_BY_ID: ReadonlyMap<AllowedColorId, ColorDefinition> = new Map(
  CATALOG.allowed_colors.map((c) => [c.id, c])
);

export const BADGES_BY_ID: ReadonlyMap<AllowedBadgeId, BadgeDefinition> = new Map(
  CATALOG.allowed_badges.map((b) => [b.id, b])
);

export const CATEGORY_LABELS: Readonly<Record<'small' | 'medium' | 'large', string>> =
  Object.freeze({
    small: 'Küçük Bileşenler (1x1 — 2 Token)',
    medium: 'Orta Bileşenler (2x2 — 5 / 7 Token)',
    large: 'Büyük Bileşenler (3x3 — 15 / 20 Token)',
  });

export function getColorHex(colorId: AllowedColorId | null | undefined): string {
  if (!colorId) return '#1E4D3B';
  return COLORS_BY_ID.get(colorId)?.hex ?? '#1E4D3B';
}

export function getBadgeLabel(badgeId: AllowedBadgeId | null | undefined): string | null {
  if (!badgeId) return null;
  return BADGES_BY_ID.get(badgeId)?.label ?? null;
}
