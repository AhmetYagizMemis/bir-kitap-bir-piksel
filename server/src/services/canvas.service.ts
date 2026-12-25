import type { DatabaseSync } from 'node:sqlite';
import {
  getComponentById,
  validateComponentFeatures,
} from '../config/componentsCatalog.ts';
import { withTransaction } from '../database/db.ts';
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

export interface CanvasHistoryRecord {
  id: number;
  canvas_item_id: number | null;
  previous_component_id: string | null;
  previous_component_name: string | null;
  new_component_id: string;
  new_component_name: string;
  user_id: number;
  username: string;
  operation_type: 'place' | 'overwrite';
  token_amount: number;
  created_at: string;
}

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
  private readonly db: DatabaseSync;
  private readonly tokenService: TokenService;
  public readonly columns: number;
  public readonly rows: number;

  constructor(
    db: DatabaseSync,
    tokenService: TokenService,
    columns: number,
    rows: number
  ) {
    this.db = db;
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

  private hydrateItemRow(row: {
    id: number;
    component_id: string;
    user_id: number;
    username: string;
    x: number;
    y: number;
    width: number;
    height: number;
    color: string | null;
    badge: string | null;
    created_at: string;
    updated_at: string;
  }): CanvasItemRecord {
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
      color: row.color as AllowedColorId | null,
      badge: row.badge as AllowedBadgeId | null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  private findOverlappingItems(cells: CellCoord[]): CanvasItemRecord[] {
    if (cells.length === 0) {
      return [];
    }

    const itemIds = new Set<number>();
    const cellLookup = this.db.prepare(
      'SELECT canvas_item_id FROM canvas_cells WHERE x = ? AND y = ?'
    );

    for (const cell of cells) {
      const hit = cellLookup.get(cell.x, cell.y) as { canvas_item_id: number } | undefined;
      if (hit) {
        itemIds.add(hit.canvas_item_id);
      }
    }

    if (itemIds.size === 0) {
      return [];
    }

    const ids = Array.from(itemIds);
    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT ci.id, ci.component_id, ci.user_id, u.username,
                ci.x, ci.y, ci.width, ci.height, ci.color, ci.badge,
                ci.created_at, ci.updated_at
         FROM canvas_items ci
         JOIN users u ON u.id = ci.user_id
         WHERE ci.id IN (${placeholders})
         ORDER BY ci.id ASC`
      )
      .all(...ids) as Array<{
      id: number;
      component_id: string;
      user_id: number;
      username: string;
      x: number;
      y: number;
      width: number;
      height: number;
      color: string | null;
      badge: string | null;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => this.hydrateItemRow(r));
  }

  private getItemById(itemId: number): CanvasItemRecord {
    const row = this.db
      .prepare(
        `SELECT ci.id, ci.component_id, ci.user_id, u.username,
                ci.x, ci.y, ci.width, ci.height, ci.color, ci.badge,
                ci.created_at, ci.updated_at
         FROM canvas_items ci
         JOIN users u ON u.id = ci.user_id
         WHERE ci.id = ?`
      )
      .get(itemId) as
      | {
          id: number;
          component_id: string;
          user_id: number;
          username: string;
          x: number;
          y: number;
          width: number;
          height: number;
          color: string | null;
          badge: string | null;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!row) {
      throw new AppError(500, 'ITEM_NOT_FOUND_AFTER_INSERT', MESSAGES.INTERNAL_ERROR);
    }

    return this.hydrateItemRow(row);
  }

  public getCanvas(): CanvasStateResult {
    const rows = this.db
      .prepare(
        `SELECT ci.id, ci.component_id, ci.user_id, u.username,
                ci.x, ci.y, ci.width, ci.height, ci.color, ci.badge,
                ci.created_at, ci.updated_at
         FROM canvas_items ci
         JOIN users u ON u.id = ci.user_id
         ORDER BY ci.id ASC`
      )
      .all() as Array<{
      id: number;
      component_id: string;
      user_id: number;
      username: string;
      x: number;
      y: number;
      width: number;
      height: number;
      color: string | null;
      badge: string | null;
      created_at: string;
      updated_at: string;
    }>;

    return {
      canvas: {
        columns: this.columns,
        rows: this.rows,
      },
      items: rows.map((r) => this.hydrateItemRow(r)),
    };
  }

  public place(userId: number, input: CanvasPlaceInput): PlaceResult {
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

    return withTransaction(this.db, () => {
      // 1. Re-check cell availability inside BEGIN IMMEDIATE transaction
      const overlapping = this.findOverlappingItems(cells);
      if (overlapping.length > 0) {
        throw new AppError(409, 'CANVAS_CELLS_OCCUPIED', MESSAGES.CANVAS_CELLS_OCCUPIED);
      }

      // 2. Insert canvas item with authoritative dimensions from components.json
      const insertRes = this.db
        .prepare(
          `INSERT INTO canvas_items (component_id, user_id, x, y, width, height, color, badge)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          component.id,
          userId,
          input.x,
          input.y,
          component.width,
          component.height,
          resolvedColor,
          resolvedBadge
        );
      const newItemId = Number(insertRes.lastInsertRowid);

      // 3. Claim all occupied cells (PRIMARY KEY (x, y) enforces zero collision at DB level)
      const insertCell = this.db.prepare(
        'INSERT INTO canvas_cells (x, y, canvas_item_id) VALUES (?, ?, ?)'
      );
      for (const cell of cells) {
        insertCell.run(cell.x, cell.y, newItemId);
      }

      // 4. Deduct authoritative token cost & append immutable ledger entry (rolls back everything on insufficient balance)
      const newBalance = this.tokenService.applyMutationInTx({
        userId,
        amount: -component.token_cost,
        transactionType: 'placement',
        referenceId: `canvas_item:${newItemId}`,
        description: `Tuval yerleştirme: ${component.name} (${input.x}, ${input.y})`,
      });

      // 5. Record canvas history
      this.db
        .prepare(
          `INSERT INTO canvas_history
             (canvas_item_id, previous_component_id, new_component_id, user_id, operation_type, token_amount)
           VALUES (?, NULL, ?, ?, 'place', ?)`
        )
        .run(newItemId, component.id, userId, component.token_cost);

      return {
        item: this.getItemById(newItemId),
        token_cost: component.token_cost,
        new_balance: newBalance,
      };
    });
  }

  public previewOverwrite(
    userId: number,
    input: CanvasOverwritePreviewInput
  ): OverwritePreviewResult {
    const { component, cells } = this.validateComponentAndBounds(
      input.component_id,
      input.x,
      input.y,
      input.color,
      input.badge
    );

    const overlapping = this.findOverlappingItems(cells);
    const removedTotalCost = overlapping.reduce((sum, item) => sum + item.token_cost, 0);
    const netCost = component.token_cost - removedTotalCost;
    const { balance: userBalance } = this.tokenService.getBalance(userId);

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

  public overwrite(userId: number, input: CanvasOverwriteInput): OverwriteResult {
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

    return withTransaction(this.db, () => {
      // 1. Re-read all overlapping items inside BEGIN IMMEDIATE transaction
      const overlapping = this.findOverlappingItems(cells);
      if (overlapping.length === 0) {
        throw new AppError(
          400,
          'CANVAS_NO_OVERLAP_TO_OVERWRITE',
          MESSAGES.CANVAS_NO_OVERLAP_TO_OVERWRITE
        );
      }

      // 2. Calculate total cost of ALL overlapping components using frozen catalog costs
      const removedTotalCost = overlapping.reduce((sum, item) => sum + item.token_cost, 0);
      const netCost = component.token_cost - removedTotalCost;

      if (netCost <= 0) {
        throw new AppError(
          400,
          'CANVAS_OVERWRITE_COST_TOO_LOW',
          MESSAGES.CANVAS_OVERWRITE_COST_TOO_LOW
        );
      }

      // 3. Remove ALL overlapping components completely (ON DELETE CASCADE frees their canvas_cells)
      const deleteItem = this.db.prepare('DELETE FROM canvas_items WHERE id = ?');
      for (const oldItem of overlapping) {
        deleteItem.run(oldItem.id);
      }

      // 4. Insert the new component and claim its cells
      const insertRes = this.db
        .prepare(
          `INSERT INTO canvas_items (component_id, user_id, x, y, width, height, color, badge)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          component.id,
          userId,
          input.x,
          input.y,
          component.width,
          component.height,
          resolvedColor,
          resolvedBadge
        );
      const newItemId = Number(insertRes.lastInsertRowid);

      const insertCell = this.db.prepare(
        'INSERT INTO canvas_cells (x, y, canvas_item_id) VALUES (?, ?, ?)'
      );
      for (const cell of cells) {
        insertCell.run(cell.x, cell.y, newItemId);
      }

      // 5. Deduct net token difference & append immutable ledger entry (rolls back everything on insufficient balance)
      const removedNames = overlapping.map((o) => o.component_name).join(', ');
      const newBalance = this.tokenService.applyMutationInTx({
        userId,
        amount: -netCost,
        transactionType: 'overwrite',
        referenceId: `canvas_item:${newItemId}`,
        description: `Üzerine yazma: ${component.name} (${input.x}, ${input.y}) — Kaldırılan: ${removedNames}`,
      });

      // 6. Preserve every removed component in canvas_history
      const insertHistory = this.db.prepare(
        `INSERT INTO canvas_history
           (canvas_item_id, previous_component_id, new_component_id, user_id, operation_type, token_amount)
         VALUES (?, ?, ?, ?, 'overwrite', ?)`
      );
      for (const oldItem of overlapping) {
        insertHistory.run(newItemId, oldItem.component_id, component.id, userId, netCost);
      }

      return {
        item: this.getItemById(newItemId),
        removed_items: overlapping,
        removed_total_cost: removedTotalCost,
        net_token_cost: netCost,
        new_balance: newBalance,
      };
    });
  }

  public getHistory(page: number, limit: number): PaginatedHistoryResult {
    const offset = (page - 1) * limit;

    const countRow = this.db
      .prepare('SELECT COUNT(*) as total FROM canvas_history')
      .get() as { total: number };

    const rows = this.db
      .prepare(
        `SELECT ch.id, ch.canvas_item_id, ch.previous_component_id,
                pc.name as previous_component_name,
                ch.new_component_id, nc.name as new_component_name,
                ch.user_id, u.username, ch.operation_type, ch.token_amount, ch.created_at
         FROM canvas_history ch
         JOIN users u ON u.id = ch.user_id
         JOIN components nc ON nc.id = ch.new_component_id
         LEFT JOIN components pc ON pc.id = ch.previous_component_id
         ORDER BY ch.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(limit, offset) as unknown as CanvasHistoryRecord[];

    return {
      items: rows,
      pagination: {
        page,
        limit,
        total: countRow.total,
        total_pages: Math.ceil(countRow.total / limit),
      },
    };
  }

  public getStats(): CanvasStatsResult {
    const totalCells = this.columns * this.rows;

    const occupiedRow = this.db
      .prepare('SELECT COUNT(*) as count FROM canvas_cells')
      .get() as { count: number };

    const placedRow = this.db
      .prepare(
        `SELECT COUNT(*) as total_components,
                COUNT(DISTINCT ci.user_id) as total_donors,
                COALESCE(SUM(c.token_cost), 0) as active_value
         FROM canvas_items ci
         JOIN components c ON c.id = ci.component_id`
      )
      .get() as {
      total_components: number;
      total_donors: number;
      active_value: number;
    };

    const spentRow = this.db
      .prepare(
        `SELECT COALESCE(SUM(ABS(amount)), 0) as total_spent
         FROM token_ledger
         WHERE transaction_type IN ('placement', 'overwrite')`
      )
      .get() as { total_spent: number };

    const occupiedCells = occupiedRow.count;
    const occupancyRate = totalCells > 0 ? occupiedCells / totalCells : 0;

    return {
      canvas_columns: this.columns,
      canvas_rows: this.rows,
      total_cells: totalCells,
      occupied_cells: occupiedCells,
      occupancy_rate: Number(occupancyRate.toFixed(6)),
      occupancy_percentage: Number((occupancyRate * 100).toFixed(4)),
      total_placed_components: placedRow.total_components,
      total_tokens_used: spentRow.total_spent,
      total_active_canvas_value: placedRow.active_value,
      total_donors: placedRow.total_donors,
    };
  }
}
