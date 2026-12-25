PRAGMA foreign_keys = ON;

-- Internal lock table to protect the frozen components catalog at runtime
CREATE TABLE IF NOT EXISTS system_locks (
  key TEXT PRIMARY KEY,
  locked INTEGER NOT NULL CHECK (locked IN (0, 1))
);

INSERT OR IGNORE INTO system_locks (key, locked) VALUES ('components_catalog', 0);

-- 1. users
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  token_balance INTEGER NOT NULL DEFAULT 0 CHECK (token_balance >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 2. components (Single Source of Truth synced strictly from components.json)
CREATE TABLE IF NOT EXISTS components (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  width INTEGER NOT NULL CHECK (width IN (1, 2, 3)),
  height INTEGER NOT NULL CHECK (height IN (1, 2, 3)),
  token_cost INTEGER NOT NULL CHECK (token_cost > 0),
  supported_features TEXT NOT NULL -- JSON array string e.g. '["color"]'
);

-- Immutability triggers for components table once locked after startup sync
CREATE TRIGGER IF NOT EXISTS prevent_components_insert
BEFORE INSERT ON components
WHEN (SELECT locked FROM system_locks WHERE key = 'components_catalog') = 1
BEGIN
  SELECT RAISE(ABORT, 'Components catalog is frozen and cannot be modified.');
END;

CREATE TRIGGER IF NOT EXISTS prevent_components_update
BEFORE UPDATE ON components
WHEN (SELECT locked FROM system_locks WHERE key = 'components_catalog') = 1
BEGIN
  SELECT RAISE(ABORT, 'Components catalog is frozen and cannot be modified.');
END;

CREATE TRIGGER IF NOT EXISTS prevent_components_delete
BEFORE DELETE ON components
WHEN (SELECT locked FROM system_locks WHERE key = 'components_catalog') = 1
BEGIN
  SELECT RAISE(ABORT, 'Components catalog is frozen and cannot be modified.');
END;

-- 3. canvas_items
CREATE TABLE IF NOT EXISTS canvas_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  component_id TEXT NOT NULL REFERENCES components(id) ON DELETE RESTRICT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  x INTEGER NOT NULL CHECK (x >= 0),
  y INTEGER NOT NULL CHECK (y >= 0),
  width INTEGER NOT NULL CHECK (width IN (1, 2, 3)),
  height INTEGER NOT NULL CHECK (height IN (1, 2, 3)),
  color TEXT DEFAULT NULL,
  badge TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_canvas_items_coords ON canvas_items (x, y);
CREATE INDEX IF NOT EXISTS idx_canvas_items_user_id ON canvas_items (user_id);
CREATE INDEX IF NOT EXISTS idx_canvas_items_component_id ON canvas_items (component_id);

-- 3b. canvas_cells (DB-level guarantee that no two components can ever share a cell)
CREATE TABLE IF NOT EXISTS canvas_cells (
  x INTEGER NOT NULL CHECK (x >= 0),
  y INTEGER NOT NULL CHECK (y >= 0),
  canvas_item_id INTEGER NOT NULL REFERENCES canvas_items(id) ON DELETE CASCADE,
  PRIMARY KEY (x, y)
);

CREATE INDEX IF NOT EXISTS idx_canvas_cells_item_id ON canvas_cells (canvas_item_id);

-- 4. token_ledger (append-only immutable ledger)
CREATE TABLE IF NOT EXISTS token_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  amount INTEGER NOT NULL CHECK (amount != 0),
  transaction_type TEXT NOT NULL CHECK (
    transaction_type IN (
      'signup_bonus',
      'placement',
      'overwrite',
      'purchase'
    )
  ),
  reference_id TEXT DEFAULT NULL,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_token_ledger_user_created ON token_ledger (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_token_ledger_ref ON token_ledger (transaction_type, reference_id);

-- Enforce that signup_bonus can only ever be granted ONCE per user
CREATE UNIQUE INDEX IF NOT EXISTS idx_token_ledger_unique_signup_bonus
ON token_ledger (user_id)
WHERE transaction_type = 'signup_bonus';

-- Prevent deletion or mutation of token_ledger rows
CREATE TRIGGER IF NOT EXISTS prevent_token_ledger_delete
BEFORE DELETE ON token_ledger
BEGIN
  SELECT RAISE(ABORT, 'token_ledger records cannot be deleted.');
END;

CREATE TRIGGER IF NOT EXISTS prevent_token_ledger_update
BEFORE UPDATE ON token_ledger
BEGIN
  SELECT RAISE(ABORT, 'token_ledger records are immutable and cannot be updated.');
END;

-- 5. payments
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  order_ref TEXT NOT NULL UNIQUE,
  shopier_order_id TEXT DEFAULT NULL UNIQUE,
  package_size INTEGER NOT NULL CHECK (package_size IN (10, 25, 50)),
  amount REAL NOT NULL DEFAULT 0 CHECK (amount >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled')),
  processed_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_payments_user_id ON payments (user_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments (status);

-- 6. canvas_history
CREATE TABLE IF NOT EXISTS canvas_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  canvas_item_id INTEGER DEFAULT NULL,
  previous_component_id TEXT DEFAULT NULL REFERENCES components(id) ON DELETE RESTRICT,
  new_component_id TEXT NOT NULL REFERENCES components(id) ON DELETE RESTRICT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  operation_type TEXT NOT NULL CHECK (operation_type IN ('place', 'overwrite')),
  token_amount INTEGER NOT NULL CHECK (token_amount > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_canvas_history_created ON canvas_history (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_canvas_history_user_id ON canvas_history (user_id);
CREATE INDEX IF NOT EXISTS idx_canvas_history_item_id ON canvas_history (canvas_item_id);

-- 7. payment_audit_logs (append-only audit trail for all payment & webhook events)
CREATE TABLE IF NOT EXISTS payment_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  order_ref TEXT DEFAULT NULL,
  shopier_order_id TEXT DEFAULT NULL,
  user_id INTEGER DEFAULT NULL,
  status TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_payment_audit_created ON payment_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_audit_order_ref ON payment_audit_logs (order_ref);
