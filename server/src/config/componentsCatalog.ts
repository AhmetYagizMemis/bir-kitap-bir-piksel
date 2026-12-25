import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './env.ts';
import {
  ComponentCatalogSchema,
  type AllowedBadgeId,
  type AllowedColorId,
  type ApprovedComponentId,
  type ComponentCatalog,
  type ComponentDefinition,
} from '../schemas/component.schema.ts';

function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

export const COMPONENTS_JSON_PATH = path.join(REPO_ROOT, 'components.json');

function loadFrozenCatalog(): Readonly<ComponentCatalog> {
  const rawContent = fs.readFileSync(COMPONENTS_JSON_PATH, 'utf-8');
  const parsedJson: unknown = JSON.parse(rawContent);
  const validated = ComponentCatalogSchema.parse(parsedJson);
  return deepFreeze(validated);
}

export const COMPONENT_CATALOG: Readonly<ComponentCatalog> = loadFrozenCatalog();

const componentByIdEntries = new Map<ApprovedComponentId, Readonly<ComponentDefinition>>(
  COMPONENT_CATALOG.components.map((c) => [c.id, c])
);

export const COMPONENT_MAP: ReadonlyMap<ApprovedComponentId, Readonly<ComponentDefinition>> =
  Object.freeze({
    get: (id: ApprovedComponentId) => componentByIdEntries.get(id),
    has: (id: ApprovedComponentId) => componentByIdEntries.has(id),
    keys: () => componentByIdEntries.keys(),
    values: () => componentByIdEntries.values(),
    entries: () => componentByIdEntries.entries(),
    forEach: (
      callbackfn: (
        value: Readonly<ComponentDefinition>,
        key: ApprovedComponentId,
        map: ReadonlyMap<ApprovedComponentId, Readonly<ComponentDefinition>>
      ) => void
    ) => {
      componentByIdEntries.forEach((v, k) => callbackfn(v, k, COMPONENT_MAP));
    },
    get size() {
      return componentByIdEntries.size;
    },
    [Symbol.iterator]: () => componentByIdEntries[Symbol.iterator](),
  });

export function getComponentById(id: string): Readonly<ComponentDefinition> | undefined {
  return componentByIdEntries.get(id as ApprovedComponentId);
}

export function isApprovedComponentId(id: string): id is ApprovedComponentId {
  return componentByIdEntries.has(id as ApprovedComponentId);
}

export function componentSupportsColor(id: ApprovedComponentId): boolean {
  const comp = componentByIdEntries.get(id);
  return comp ? comp.supported_features.includes('color') : false;
}

export function componentSupportsBadge(id: ApprovedComponentId): boolean {
  const comp = componentByIdEntries.get(id);
  return comp ? comp.supported_features.includes('badge') : false;
}

export function validateComponentFeatures(
  id: ApprovedComponentId,
  color?: AllowedColorId | null,
  badge?: AllowedBadgeId | null
): { ok: true; resolvedColor: AllowedColorId | null; resolvedBadge: AllowedBadgeId | null } | { ok: false; reason: string } {
  const comp = componentByIdEntries.get(id);
  if (!comp) {
    return { ok: false, reason: 'COMPONENT_NOT_FOUND' };
  }

  const supportsColor = comp.supported_features.includes('color');
  const supportsBadge = comp.supported_features.includes('badge');

  if (color !== undefined && color !== null && !supportsColor) {
    return { ok: false, reason: 'COLOR_NOT_SUPPORTED' };
  }

  if (badge !== undefined && badge !== null && !supportsBadge) {
    return { ok: false, reason: 'BADGE_NOT_SUPPORTED' };
  }

  const resolvedColor = supportsColor ? (color ?? comp.default_color) : null;
  const resolvedBadge = supportsBadge ? (badge ?? null) : null;

  return { ok: true, resolvedColor, resolvedBadge };
}
