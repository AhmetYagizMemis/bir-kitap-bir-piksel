import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  COMPONENT_CATALOG,
  COMPONENT_MAP,
  getComponentById,
  isApprovedComponentId,
  validateComponentFeatures,
} from '../src/config/componentsCatalog.ts';
import { openDatabase, withTransaction } from '../src/database/db.ts';
import {
  CanvasOverwriteSchema,
  CanvasPlaceSchema,
  CreatePaymentOrderSchema,
  DecideRequestSchema,
  DecisionModelOutputSchema,
  RegisterSchema,
  ShopierWebhookSchema,
} from '../src/schemas/index.ts';

describe('Stage 1 — Frozen Component Catalog (components.json)', () => {
  it('contains exactly 24 approved components with correct tier counts', () => {
    assert.equal(COMPONENT_CATALOG.frozen, true);
    assert.equal(COMPONENT_CATALOG.components.length, 24);
    assert.equal(COMPONENT_MAP.size, 24);

    const small = COMPONENT_CATALOG.components.filter((c) => c.width === 1 && c.height === 1);
    const medium = COMPONENT_CATALOG.components.filter((c) => c.width === 2 && c.height === 2);
    const large = COMPONENT_CATALOG.components.filter((c) => c.width === 3 && c.height === 3);

    assert.equal(small.length, 9);
    assert.equal(medium.length, 11);
    assert.equal(large.length, 4);

    assert.ok(small.every((c) => c.token_cost === 2));
    assert.equal(getComponentById('book_stack')?.token_cost, 5);
    assert.equal(getComponentById('encyclopedia')?.token_cost, 5);
    assert.equal(getComponentById('microscope')?.token_cost, 7);
    assert.equal(getComponentById('study_desk')?.token_cost, 15);
    assert.equal(getComponentById('smart_board')?.token_cost, 15);
    assert.equal(getComponentById('bookshelf')?.token_cost, 20);
    assert.equal(getComponentById('reading_corner')?.token_cost, 20);
  });

  it('is deeply frozen and cannot be mutated at runtime', () => {
    assert.equal(Object.isFrozen(COMPONENT_CATALOG), true);
    assert.equal(Object.isFrozen(COMPONENT_CATALOG.components), true);
    assert.equal(Object.isFrozen(COMPONENT_CATALOG.components[0]), true);
    assert.equal(Object.isFrozen(COMPONENT_CATALOG.components[0].supported_features), true);

    assert.throws(() => {
      (COMPONENT_CATALOG.components[0] as { token_cost: number }).token_cost = 999;
    }, TypeError);

    assert.throws(() => {
      (COMPONENT_CATALOG.components as unknown[]).push({ id: 'hacked' });
    }, TypeError);
  });

  it('validates component IDs and supported features strictly', () => {
    assert.equal(isApprovedComponentId('microscope'), true);
    assert.equal(isApprovedComponentId('fake_component'), false);

    // microscope supports color, not badge
    const okMicroscope = validateComponentFeatures('microscope', 'green', null);
    assert.equal(okMicroscope.ok, true);
    if (okMicroscope.ok) {
      assert.equal(okMicroscope.resolvedColor, 'green');
      assert.equal(okMicroscope.resolvedBadge, null);
    }

    // globe does NOT support color
    const badGlobeColor = validateComponentFeatures('globe', 'green', null);
    assert.equal(badGlobeColor.ok, false);

    // story_book supports badge, not color
    const okStoryBook = validateComponentFeatures('story_book', null, 'classic');
    assert.equal(okStoryBook.ok, true);
    const badStoryBookColor = validateComponentFeatures('story_book', 'navy', null);
    assert.equal(badStoryBookColor.ok, false);
  });
});

describe('Stage 1 — Zod Validation Schemas', () => {
  it('validates DecisionModelOutputSchema strictly', () => {
    const validMatch = DecisionModelOutputSchema.safeParse({
      matched_component_id: 'microscope',
      confidence: 0.94,
      unsupported_request: false,
      color: 'green',
    });
    assert.equal(validMatch.success, true);

    const validNone = DecisionModelOutputSchema.safeParse({
      matched_component_id: 'NONE',
      confidence: 0.98,
      unsupported_request: true,
      color: null,
    });
    assert.equal(validNone.success, true);

    // Unknown component ID rejected
    const invalidId = DecisionModelOutputSchema.safeParse({
      matched_component_id: 'telescope_3000',
      confidence: 0.9,
      unsupported_request: false,
      color: null,
    });
    assert.equal(invalidId.success, false);

    // NONE with non-null color rejected
    const invalidNoneColor = DecisionModelOutputSchema.safeParse({
      matched_component_id: 'NONE',
      confidence: 0.5,
      unsupported_request: false,
      color: 'green',
    });
    assert.equal(invalidNoneColor.success, false);

    // Extra field rejected (.strict())
    const extraField = DecisionModelOutputSchema.safeParse({
      matched_component_id: 'globe',
      confidence: 0.9,
      unsupported_request: false,
      color: null,
      html: '<script>alert(1)</script>',
    });
    assert.equal(extraField.success, false);
  });

  it('validates request schemas (Decide, Auth, Canvas, Payment)', () => {
    assert.equal(DecideRequestSchema.safeParse({ intent: 'Mikroskop almak istiyorum' }).success, true);
    assert.equal(DecideRequestSchema.safeParse({ intent: 'a' }).success, false);

    assert.equal(
      RegisterSchema.safeParse({
        username: 'ayse_okur',
        email: 'ayse@example.com',
        password: 'strongpassword123',
      }).success,
      true
    );
    assert.equal(
      RegisterSchema.safeParse({
        username: 'a',
        email: 'not-an-email',
        password: '123',
      }).success,
      false
    );

    assert.equal(
      CanvasPlaceSchema.safeParse({ component_id: 'pencil_set', x: 0, y: 0, color: 'green' }).success,
      true
    );
    assert.equal(
      CanvasOverwriteSchema.safeParse({
        component_id: 'microscope',
        x: 0,
        y: 0,
        confirmed: false,
      }).success,
      false
    );
    assert.equal(
      CanvasOverwriteSchema.safeParse({
        component_id: 'microscope',
        x: 0,
        y: 0,
        confirmed: true,
      }).success,
      true
    );

    assert.equal(CreatePaymentOrderSchema.safeParse({ package_size: 25 }).success, true);
    assert.equal(CreatePaymentOrderSchema.safeParse({ package_size: 999 }).success, false);
    assert.equal(ShopierWebhookSchema.safeParse({ res: 'abc', hash: 'def' }).success, true);
  });
});

describe('Stage 1 — SQLite Database Schema, Relations & Immutability', () => {
  let db: DatabaseSync;
  let tmpDir: string;
  let dbPath: string;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-bp-stage1-'));
    dbPath = path.join(tmpDir, 'test.sqlite');
    db = openDatabase(dbPath);
  });

  after(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates all 6 core tables and syncs 24 frozen components', () => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const tableNames = new Set(tables.map((t) => t.name));

    for (const required of [
      'users',
      'components',
      'canvas_items',
      'token_ledger',
      'payments',
      'canvas_history',
    ]) {
      assert.ok(tableNames.has(required), `Missing table: ${required}`);
    }

    const row = db.prepare('SELECT COUNT(*) as count FROM components').get() as { count: number };
    assert.equal(row.count, 24);
  });

  it('prevents runtime INSERT, UPDATE, and DELETE on components table', () => {
    assert.throws(() => {
      db.prepare(
        "INSERT INTO components (id, name, width, height, token_cost, supported_features) VALUES ('hacked', 'Hacked', 1, 1, 1, '[]')"
      ).run();
    }, /frozen/i);

    assert.throws(() => {
      db.prepare("UPDATE components SET token_cost = 1 WHERE id = 'bookshelf'").run();
    }, /frozen/i);

    assert.throws(() => {
      db.prepare("DELETE FROM components WHERE id = 'pencil_set'").run();
    }, /frozen/i);
  });

  it('enforces foreign keys, unique signup_bonus, immutable token_ledger, and unique payment refs', () => {
    // Create a user
    const userRes = db
      .prepare(
        "INSERT INTO users (username, email, password_hash, token_balance) VALUES ('testuser', 'test@example.com', 'hash123', 10)"
      )
      .run();
    const userId = Number(userRes.lastInsertRowid);

    // Foreign key check on canvas_items
    assert.throws(() => {
      db.prepare(
        "INSERT INTO canvas_items (component_id, user_id, x, y, width, height) VALUES ('nonexistent', ?, 0, 0, 1, 1)"
      ).run(userId);
    });

    // Insert signup_bonus ledger record
    db.prepare(
      "INSERT INTO token_ledger (user_id, amount, transaction_type, description) VALUES (?, 10, 'signup_bonus', 'İlk kayıt hediye tokenı')"
    ).run(userId);

    // Duplicate signup_bonus for same user must fail
    assert.throws(() => {
      db.prepare(
        "INSERT INTO token_ledger (user_id, amount, transaction_type, description) VALUES (?, 10, 'signup_bonus', 'İkinci kez bonus denemesi')"
      ).run(userId);
    });

    // Updating or deleting token_ledger must fail
    assert.throws(() => {
      db.prepare('UPDATE token_ledger SET amount = 100 WHERE user_id = ?').run(userId);
    }, /immutable/i);

    assert.throws(() => {
      db.prepare('DELETE FROM token_ledger WHERE user_id = ?').run(userId);
    }, /cannot be deleted/i);

    // Payments unique constraints (order_ref and shopier_order_id)
    db.prepare(
      "INSERT INTO payments (user_id, order_ref, shopier_order_id, package_size, amount, status) VALUES (?, 'ORD-001', 'SHP-9001', 10, 100, 'paid')"
    ).run(userId);

    assert.throws(() => {
      db.prepare(
        "INSERT INTO payments (user_id, order_ref, shopier_order_id, package_size, amount, status) VALUES (?, 'ORD-001', 'SHP-9002', 10, 100, 'pending')"
      ).run(userId);
    });

    assert.throws(() => {
      db.prepare(
        "INSERT INTO payments (user_id, order_ref, shopier_order_id, package_size, amount, status) VALUES (?, 'ORD-002', 'SHP-9001', 10, 100, 'paid')"
      ).run(userId);
    });
  });

  it('rolls back failed transactions cleanly', () => {
    const beforeCount = (
      db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number }
    ).count;

    assert.throws(() => {
      withTransaction(db, () => {
        db.prepare(
          "INSERT INTO users (username, email, password_hash, token_balance) VALUES ('rollback_user', 'rb@example.com', 'hash', 10)"
        ).run();
        throw new Error('Simulated failure');
      });
    }, /Simulated failure/);

    const afterCount = (
      db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number }
    ).count;
    assert.equal(afterCount, beforeCount);
  });
});
