import {
  getComponentById,
  validateComponentFeatures,
} from '../config/componentsCatalog.ts';
import type {
  AppRepository,
  RepoCanvasHistoryRow,
  RepoCanvasItemRow,
} from '../database/repositories/repository.interface.ts';
import type {
  CanvasOverwriteInput,
  CanvasOverwritePreviewInput,
  CanvasPlaceInput,
} from '../schemas/canvas.schema.ts';
import type {
  AllowedBadgeId,
  AllowedColorId,
  ApprovedComponentId,
  ComponentDefinition,
} from '../schemas/component.schema.ts';
import { AppError } from '../utils/errors.ts';
import { MESSAGES } from '../utils/messages.ts';
import type { TokenService } from './token.service.ts';

export interface CanvasItemRecord {
  id: number;
  component_id: ApprovedComponentId;
  component_name: string;
  donation_item: string;
  token_cost: number;
  user_id: number;
  username: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: AllowedColorId | null;
  badge: AllowedBadgeId | null;
  created_at: string;
  updated_at: string;
}

export interface CanvasStateResult {
  canvas: {
    columns: number;
    rows: number;
  };
  items: CanvasItemRecord[];
}

export interface PlaceResult {
  item: CanvasItemRecord;
  token_cost: number;
  new_balance: number;
}

export interface OverwritePreviewResult {
  can_overwrite: boolean;
  reason: string | null;
  new_component: Readonly<ComponentDefinition>;
  overlapping_items: CanvasItemRecord[];
  removed_total_cost: number;
  net_token_cost: number;
  user_balance: number;
  sufficient_balance: boolean;
}

export interface OverwriteResult {
  item: CanvasItemRecord;
  removed_items: CanvasItemRecord[];
  removed_total_cost: number;
  net_token_cost: number;
  new_balance: number;
}

export type CanvasHistoryRecord = RepoCanvasHistoryRow;

export interface PaginatedHistoryResult {
  items: CanvasHistoryRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

export interface CanvasStatsResult {
  canvas_columns: number;
  canvas_rows: number;
  total_cells: number;
  occupied_cells: number;
  occupancy_rate: number;
  occupancy_percentage: number;
  total_placed_components: number;
  total_tokens_used: number;
  total_active_canvas_value: number;
  total_donors: number;
}

export interface CellCoord {
  x: number;
  y: number;
}

export function computeOccupiedCells(
  x: number,
  y: number,
  width: number,
  height: number
): CellCoord[] {
  const cells: CellCoord[] = [];
  for (let dy = 0; dy < height; dy += 1) {
    for (let dx = 0; dx < width; dx += 1) {
      cells.push({ x: x + dx, y: y + dy });
    }
  }
  return cells;
}

export class CanvasService {
  private readonly repo: AppRepository;
  private readonly tokenService: TokenService;
  public readonly columns: number;
  public readonly rows: number;

  constructor(
    repo: AppRepository,
    tokenService: TokenService,
    columns: number,
    rows: number
  ) {
    this.repo = repo;
    this.tokenService = tokenService;
    this.columns = columns;
    this.rows = rows;
  }

  private validateComponentAndBounds(
    componentId: ApprovedComponentId,
    x: number,
    y: number,
    color?: AllowedColorId | null,
    badge?: AllowedBadgeId | null
  ): {
    component: Readonly<ComponentDefinition>;
    cells: CellCoord[];
    resolvedColor: AllowedColorId | null;
    resolvedBadge: AllowedBadgeId | null;
  } {
    const component = getComponentById(componentId);
    if (!component) {
      throw new AppError(400, 'VALIDATION_ERROR', MESSAGES.VALIDATION_ERROR);
    }

    if (
      x < 0 ||
      y < 0 ||
      x + component.width > this.columns ||
      y + component.height > this.rows
    ) {
      throw new AppError(400, 'CANVAS_OUT_OF_BOUNDS', MESSAGES.CANVAS_OUT_OF_BOUNDS);
    }

    const featureCheck = validateComponentFeatures(component.id, color, badge);
    if (!featureCheck.ok) {
      throw new AppError(
        400,
        'CANVAS_FEATURE_NOT_SUPPORTED',
        MESSAGES.CANVAS_FEATURE_NOT_SUPPORTED
      );
    }

    const cells = computeOccupiedCells(x, y, component.width, component.height);

    return {
      component,
      cells,
      resolvedColor: featureCheck.resolvedColor,
      resolvedBadge: featureCheck.resolvedBadge,
    };
  }

  private hydrateItemRow(row: RepoCanvasItemRow): CanvasItemRecord {
    const comp = getComponentById(row.component_id);
    if (!comp) {
      throw new AppError(500, 'CATALOG_INTEGRITY_ERROR', MESSAGES.INTERNAL_ERROR);
    }

    return {
      id: row.id,
      component_id: comp.id,
      component_name: comp.name,
      donation_item: comp.donation_item,
      token_cost: comp.token_cost,
      user_id: row.user_id,
      username: row.username,
      x: row.x,
      y: row.y,
      width: comp.width,
      height: comp.height,
      color: row.color,
      badge: row.badge,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  public async getCanvas(): Promise<CanvasStateResult> {
    const rows = await this.repo.getCanvasItems();
    return {
      canvas: {
        columns: this.columns,
        rows: this.rows,
      },
      items: rows.map((r) => this.hydrateItemRow(r)),
    };
  }

  public async place(userId: number, input: CanvasPlaceInput): Promise<PlaceResult> {
    if (input.confirmed !== true) {
      throw new AppError(
        400,
        'CONFIRMATION_REQUIRED',
        MESSAGES.CANVAS_CONFIRMATION_REQUIRED
      );
    }

    const { component, cells, resolvedColor, resolvedBadge } =
      this.validateComponentAndBounds(
        input.component_id,
        input.x,
        input.y,
        input.color,
        input.badge
      );

    const { itemId, newBalance } = await this.repo.placeCanvasItem({
      userId,
      componentId: component.id,
      componentName: component.name,
      x: input.x,
      y: input.y,
      width: component.width,
      height: component.height,
      tokenCost: component.token_cost,
      color: resolvedColor,
      badge: resolvedBadge,
      cells,
    });

    const itemRow = await this.repo.getCanvasItemById(itemId);
    if (!itemRow) {
      throw new AppError(500, 'ITEM_NOT_FOUND_AFTER_INSERT', MESSAGES.INTERNAL_ERROR);
    }

    return {
      item: this.hydrateItemRow(itemRow),
      token_cost: component.token_cost,
      new_balance: newBalance,
    };
  }

  public async previewOverwrite(
    userId: number,
    input: CanvasOverwritePreviewInput
  ): Promise<OverwritePreviewResult> {
    const { component, cells } = this.validateComponentAndBounds(
      input.component_id,
      input.x,
      input.y,
      input.color,
      input.badge
    );

    const [overlappingRows, balanceInfo] = await Promise.all([
      this.repo.findOverlappingItems(cells),
      this.tokenService.getBalance(userId),
    ]);

    const overlapping = overlappingRows.map((r) => this.hydrateItemRow(r));
    const removedTotalCost = overlapping.reduce((sum, item) => sum + item.token_cost, 0);
    const netCost = component.token_cost - removedTotalCost;
    const userBalance = balanceInfo.balance;

    if (overlapping.length === 0) {
      return {
        can_overwrite: false,
        reason: 'CANVAS_NO_OVERLAP_TO_OVERWRITE',
        new_component: component,
        overlapping_items: [],
        removed_total_cost: 0,
        net_token_cost: component.token_cost,
        user_balance: userBalance,
        sufficient_balance: userBalance >= component.token_cost,
      };
    }

    if (netCost <= 0) {
      return {
        can_overwrite: false,
        reason: 'CANVAS_OVERWRITE_COST_TOO_LOW',
        new_component: component,
        overlapping_items: overlapping,
        removed_total_cost: removedTotalCost,
        net_token_cost: netCost,
        user_balance: userBalance,
        sufficient_balance: false,
      };
    }

    const sufficientBalance = userBalance >= netCost;
    return {
      can_overwrite: sufficientBalance,
      reason: sufficientBalance ? null : 'TOKEN_INSUFFICIENT_BALANCE',
      new_component: component,
      overlapping_items: overlapping,
      removed_total_cost: removedTotalCost,
      net_token_cost: netCost,
      user_balance: userBalance,
      sufficient_balance: sufficientBalance,
    };
  }

  public async overwrite(
    userId: number,
    input: CanvasOverwriteInput
  ): Promise<OverwriteResult> {
    if (input.confirmed !== true) {
      throw new AppError(
        400,
        'CONFIRMATION_REQUIRED',
        MESSAGES.CANVAS_CONFIRMATION_REQUIRED
      );
    }

    const { component, cells, resolvedColor, resolvedBadge } =
      this.validateComponentAndBounds(
        input.component_id,
        input.x,
        input.y,
        input.color,
        input.badge
      );

    const result = await this.repo.overwriteCanvasItems({
      userId,
      componentId: component.id,
      componentName: component.name,
      x: input.x,
      y: input.y,
      width: component.width,
      height: component.height,
      tokenCost: component.token_cost,
      color: resolvedColor,
      badge: resolvedBadge,
      cells,
    });

    const itemRow = await this.repo.getCanvasItemById(result.itemId);
    if (!itemRow) {
      throw new AppError(500, 'ITEM_NOT_FOUND_AFTER_INSERT', MESSAGES.INTERNAL_ERROR);
    }

    return {
      item: this.hydrateItemRow(itemRow),
      removed_items: result.removedItems.map((r) => this.hydrateItemRow(r)),
      removed_total_cost: result.removedTotalCost,
      net_token_cost: result.netTokenCost,
      new_balance: result.newBalance,
    };
  }

  public async getHistory(page: number, limit: number): Promise<PaginatedHistoryResult> {
    const { items, total } = await this.repo.getCanvasHistoryPaginated(page, limit);
    return {
      items,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
    };
  }

  public async getStats(): Promise<CanvasStatsResult> {
    const totalCells = this.columns * this.rows;
    const stats = await this.repo.getCanvasStats();
    const occupancyRate = totalCells > 0 ? stats.occupied_cells / totalCells : 0;

    return {
      canvas_columns: this.columns,
      canvas_rows: this.rows,
      total_cells: totalCells,
      occupied_cells: stats.occupied_cells,
      occupancy_rate: Number(occupancyRate.toFixed(6)),
      occupancy_percentage: Number((occupancyRate * 100).toFixed(4)),
      total_placed_components: stats.total_placed_components,
      total_tokens_used: stats.total_tokens_used,
      total_active_canvas_value: stats.total_active_canvas_value,
      total_donors: stats.total_donors,
    };
  }
}
