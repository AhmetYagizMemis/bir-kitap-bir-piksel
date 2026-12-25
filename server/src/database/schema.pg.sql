-- Bir Kitap, Bir Piksel — PostgreSQL (Supabase) Schema
-- Faithful migration of server/src/database/schema.sql with PostgreSQL types,
-- PL/pgSQL immutability triggers, partial unique indexes, and strict RLS.

-- Internal lock table to protect the frozen components catalog at runtime
CREATE TABLE IF NOT EXISTS public.system_locks (
  key TEXT PRIMARY KEY,
  locked SMALLINT NOT NULL CHECK (locked IN (0, 1))
);

INSERT INTO public.system_locks (key, locked)
VALUES ('components_catalog', 0)
ON CONFLICT (key) DO NOTHING;

-- 1. users
CREATE TABLE IF NOT EXISTS public.users (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  token_balance INTEGER NOT NULL DEFAULT 0 CHECK (token_balance >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. components (Single Source of Truth synced strictly from components.json)
CREATE TABLE IF NOT EXISTS public.components (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  width INTEGER NOT NULL CHECK (width IN (1, 2, 3)),
  height INTEGER NOT NULL CHECK (height IN (1, 2, 3)),
  token_cost INTEGER NOT NULL CHECK (token_cost > 0),
  supported_features JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(supported_features) = 'array')
);

-- Immutability trigger function for components table once locked
CREATE OR REPLACE FUNCTION public.prevent_components_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  is_locked SMALLINT;
BEGIN
  SELECT locked INTO is_locked
  FROM public.system_locks
  WHERE key = 'components_catalog';

  IF is_locked = 1 THEN
    RAISE EXCEPTION 'Components catalog is frozen and cannot be modified.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_components_insert ON public.components;
CREATE TRIGGER prevent_components_insert
BEFORE INSERT ON public.components
FOR EACH ROW EXECUTE FUNCTION public.prevent_components_mutation();

DROP TRIGGER IF EXISTS prevent_components_update ON public.components;
CREATE TRIGGER prevent_components_update
BEFORE UPDATE ON public.components
FOR EACH ROW EXECUTE FUNCTION public.prevent_components_mutation();

DROP TRIGGER IF EXISTS prevent_components_delete ON public.components;
CREATE TRIGGER prevent_components_delete
BEFORE DELETE ON public.components
FOR EACH ROW EXECUTE FUNCTION public.prevent_components_mutation();

-- 3. canvas_items
CREATE TABLE IF NOT EXISTS public.canvas_items (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  component_id TEXT NOT NULL REFERENCES public.components(id) ON DELETE RESTRICT,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  x INTEGER NOT NULL CHECK (x >= 0),
  y INTEGER NOT NULL CHECK (y >= 0),
  width INTEGER NOT NULL CHECK (width IN (1, 2, 3)),
  height INTEGER NOT NULL CHECK (height IN (1, 2, 3)),
  color TEXT DEFAULT NULL,
  badge TEXT DEFAULT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_canvas_items_coords ON public.canvas_items (x, y);
CREATE INDEX IF NOT EXISTS idx_canvas_items_user_id ON public.canvas_items (user_id);
CREATE INDEX IF NOT EXISTS idx_canvas_items_component_id ON public.canvas_items (component_id);

-- 3b. canvas_cells (DB-level guarantee that no two components can ever share a cell)
CREATE TABLE IF NOT EXISTS public.canvas_cells (
  x INTEGER NOT NULL CHECK (x >= 0),
  y INTEGER NOT NULL CHECK (y >= 0),
  canvas_item_id INTEGER NOT NULL REFERENCES public.canvas_items(id) ON DELETE CASCADE,
  PRIMARY KEY (x, y)
);

CREATE INDEX IF NOT EXISTS idx_canvas_cells_item_id ON public.canvas_cells (canvas_item_id);

-- 4. token_ledger (append-only immutable ledger)
CREATE TABLE IF NOT EXISTS public.token_ledger (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_token_ledger_user_created ON public.token_ledger (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_token_ledger_ref ON public.token_ledger (transaction_type, reference_id);

-- Enforce that signup_bonus can only ever be granted ONCE per user
CREATE UNIQUE INDEX IF NOT EXISTS idx_token_ledger_unique_signup_bonus
ON public.token_ledger (user_id)
WHERE transaction_type = 'signup_bonus';

-- Prevent deletion or mutation of token_ledger rows
CREATE OR REPLACE FUNCTION public.prevent_token_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'token_ledger records cannot be deleted.';
  END IF;
  RAISE EXCEPTION 'token_ledger records are immutable and cannot be updated.';
END;
$$;

DROP TRIGGER IF EXISTS prevent_token_ledger_delete ON public.token_ledger;
CREATE TRIGGER prevent_token_ledger_delete
BEFORE DELETE ON public.token_ledger
FOR EACH ROW EXECUTE FUNCTION public.prevent_token_ledger_mutation();

DROP TRIGGER IF EXISTS prevent_token_ledger_update ON public.token_ledger;
CREATE TRIGGER prevent_token_ledger_update
BEFORE UPDATE ON public.token_ledger
FOR EACH ROW EXECUTE FUNCTION public.prevent_token_ledger_mutation();

-- 5. payments
CREATE TABLE IF NOT EXISTS public.payments (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  order_ref TEXT NOT NULL UNIQUE,
  shopier_order_id TEXT DEFAULT NULL UNIQUE,
  package_size INTEGER NOT NULL CHECK (package_size IN (10, 25, 50)),
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled')),
  processed_at TIMESTAMPTZ DEFAULT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_user_id ON public.payments (user_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments (status);

-- 6. canvas_history
CREATE TABLE IF NOT EXISTS public.canvas_history (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  canvas_item_id INTEGER DEFAULT NULL,
  previous_component_id TEXT DEFAULT NULL REFERENCES public.components(id) ON DELETE RESTRICT,
  new_component_id TEXT NOT NULL REFERENCES public.components(id) ON DELETE RESTRICT,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_type TEXT NOT NULL CHECK (operation_type IN ('place', 'overwrite')),
  token_amount INTEGER NOT NULL CHECK (token_amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_canvas_history_created ON public.canvas_history (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_canvas_history_user_id ON public.canvas_history (user_id);
CREATE INDEX IF NOT EXISTS idx_canvas_history_item_id ON public.canvas_history (canvas_item_id);

-- 7. payment_audit_logs (append-only audit trail for all payment & webhook events)
CREATE TABLE IF NOT EXISTS public.payment_audit_logs (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type TEXT NOT NULL,
  order_ref TEXT DEFAULT NULL,
  shopier_order_id TEXT DEFAULT NULL,
  user_id INTEGER DEFAULT NULL,
  status TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_audit_created ON public.payment_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_audit_order_ref ON public.payment_audit_logs (order_ref);

-- Security: Enable Row Level Security (RLS) on ALL tables and deny anon/authenticated PostgREST access.
-- Our custom Express backend accesses PostgreSQL directly via server-side credentials (not Supabase Auth).
ALTER TABLE public.system_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canvas_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canvas_cells ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.token_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canvas_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.system_locks,
  public.users,
  public.components,
  public.canvas_items,
  public.canvas_cells,
  public.token_ledger,
  public.payments,
  public.canvas_history,
  public.payment_audit_logs
FROM anon, authenticated;
