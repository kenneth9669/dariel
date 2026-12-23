-- =============================================================================
-- VAPESTOCK — Migration 0002: Product Catalog, Dual-Delta Inventory Ledger,
-- Activity Audit Trail, Reconciliation View & Atomic RPCs (Milestone 2)
-- =============================================================================

BEGIN;

-- Enable trigram extension for fast single-roundtrip catalog search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- -----------------------------------------------------------------------------
-- 1. Product Categories (`public.product_categories`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL
    CONSTRAINT chk_product_categories_name CHECK (char_length(trim(name)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.product_categories IS
  'Normalized product groupings for VAPESTOCK catalog items.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_categories_name_ci
  ON public.product_categories (lower(trim(name)));

ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS product_categories_select_policy ON public.product_categories;
CREATE POLICY product_categories_select_policy
  ON public.product_categories
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

DROP POLICY IF EXISTS product_categories_insert_policy ON public.product_categories;
CREATE POLICY product_categories_insert_policy
  ON public.product_categories
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT public.is_admin()));

DROP POLICY IF EXISTS product_categories_update_policy ON public.product_categories;
CREATE POLICY product_categories_update_policy
  ON public.product_categories
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.is_admin()))
  WITH CHECK ((SELECT public.is_admin()));

-- Seed practical starter categories idempotently
INSERT INTO public.product_categories (name, sort_order)
VALUES
  ('Disposables', 10),
  ('Pods & Cartridges', 20),
  ('E-Liquids', 30),
  ('Devices & Kits', 40),
  ('Coils & Accessories', 50)
ON CONFLICT ((lower(trim(name)))) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Master Products & Locked Stock Balances (`public.products`)
--    Note: Zero image columns per VAPESTOCK scope exclusions.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NULL REFERENCES public.product_categories(id) ON DELETE SET NULL,
  sku TEXT NULL,
  name TEXT NOT NULL
    CONSTRAINT chk_products_name CHECK (char_length(trim(name)) > 0),
  brand TEXT NULL,
  flavor_or_variant TEXT NULL,
  nicotine_strength TEXT NULL,
  selling_price NUMERIC(12,2) NOT NULL DEFAULT 0.00
    CONSTRAINT chk_products_selling_price CHECK (selling_price >= 0),
  unit_cost NUMERIC(12,2) NULL
    CONSTRAINT chk_products_unit_cost CHECK (unit_cost IS NULL OR unit_cost >= 0),
  on_hand_qty INTEGER NOT NULL DEFAULT 0,
  reserved_qty INTEGER NOT NULL DEFAULT 0,
  available_qty INTEGER GENERATED ALWAYS AS (on_hand_qty - reserved_qty) STORED,
  low_stock_threshold INTEGER NOT NULL DEFAULT 5
    CONSTRAINT chk_products_low_stock_threshold CHECK (low_stock_threshold >= 0),
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_products_non_negative_stock
    CHECK (on_hand_qty >= 0 AND reserved_qty >= 0),
  CONSTRAINT chk_products_reserved_lte_on_hand
    CHECK (on_hand_qty >= reserved_qty),
  CONSTRAINT chk_products_archive_no_reserved
    CHECK (is_active = true OR reserved_qty = 0)
);

COMMENT ON TABLE public.products IS
  'Master product catalog with row-locked physical on-hand, reserved, and generated available stock.';

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE UNIQUE INDEX IF NOT EXISTS uq_products_sku_ci
  ON public.products (lower(trim(sku)))
  WHERE sku IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_category_active
  ON public.products (category_id, is_active);

CREATE INDEX IF NOT EXISTS idx_products_low_stock
  ON public.products (available_qty, low_stock_threshold)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_products_search_trgm
  ON public.products
  USING gin (
    (
      coalesce(name, '') || ' ' ||
      coalesce(brand, '') || ' ' ||
      coalesce(flavor_or_variant, '') || ' ' ||
      coalesce(sku, '')
    ) gin_trgm_ops
  );

-- Enable RLS on `products`: SELECT allowed for admin; all mutations strictly via atomic RPCs
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS products_select_policy ON public.products;
CREATE POLICY products_select_policy
  ON public.products
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

-- -----------------------------------------------------------------------------
-- 3. Dual-Delta Immutable Stock Movement Ledger (`public.stock_movements`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL
    CONSTRAINT chk_stock_movements_type CHECK (
      movement_type IN (
        'stock_in',
        'stock_out',
        'reservation_allocated',
        'reservation_released',
        'reversal_in',
        'reversal_out',
        'adjustment',
        'damaged',
        'missing'
      )
    ),
  on_hand_delta INTEGER NOT NULL DEFAULT 0,
  reserved_delta INTEGER NOT NULL DEFAULT 0,
  on_hand_after INTEGER NOT NULL
    CONSTRAINT chk_stock_movements_on_hand_after CHECK (on_hand_after >= 0),
  reserved_after INTEGER NOT NULL
    CONSTRAINT chk_stock_movements_reserved_after CHECK (
      reserved_after >= 0 AND on_hand_after >= reserved_after
    ),
  unit_cost_snapshot NUMERIC(12,2) NULL
    CONSTRAINT chk_stock_movements_unit_cost CHECK (
      unit_cost_snapshot IS NULL OR unit_cost_snapshot >= 0
    ),
  reference_type TEXT NOT NULL
    CONSTRAINT chk_stock_movements_ref_type CHECK (
      reference_type IN ('purchase', 'sale_transaction', 'manual')
    ),
  reference_id UUID NULL,
  reason TEXT NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_stock_movements_nonzero
    CHECK (on_hand_delta <> 0 OR reserved_delta <> 0),
  CONSTRAINT chk_stock_movements_deltas_by_type
    CHECK (
      (movement_type IN ('stock_in', 'reversal_in') AND on_hand_delta > 0 AND reserved_delta = 0) OR
      (movement_type = 'stock_out' AND on_hand_delta < 0 AND (reserved_delta = 0 OR reserved_delta = on_hand_delta)) OR
      (movement_type = 'reservation_allocated' AND on_hand_delta = 0 AND reserved_delta > 0) OR
      (movement_type = 'reservation_released' AND on_hand_delta = 0 AND reserved_delta < 0) OR
      (movement_type IN ('reversal_out', 'damaged', 'missing') AND on_hand_delta < 0 AND reserved_delta = 0) OR
      (movement_type = 'adjustment' AND on_hand_delta <> 0 AND reserved_delta = 0)
    ),
  CONSTRAINT chk_stock_movements_reason
    CHECK (
      (movement_type NOT IN ('adjustment', 'damaged', 'missing', 'reversal_in', 'reversal_out')) OR
      (reason IS NOT NULL AND char_length(trim(reason)) > 0)
    )
);

COMMENT ON TABLE public.stock_movements IS
  'Append-only dual-delta inventory movement ledger keeping physical and reserved stock 100% auditable.';

CREATE INDEX IF NOT EXISTS idx_stock_movements_product_date
  ON public.stock_movements (product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_movements_type_date
  ON public.stock_movements (movement_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_movements_ref
  ON public.stock_movements (reference_type, reference_id)
  WHERE reference_id IS NOT NULL;

-- Enable RLS on `stock_movements`: strictly append-only via RPCs; read-only via PostgREST
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stock_movements_select_policy ON public.stock_movements;
CREATE POLICY stock_movements_select_policy
  ON public.stock_movements
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

-- -----------------------------------------------------------------------------
-- 4. Immutable Operational Audit Trail (`public.activity_logs`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  entity_type TEXT NOT NULL
    CONSTRAINT chk_activity_logs_entity_type CHECK (
      entity_type IN (
        'product',
        'category',
        'inventory',
        'person',
        'purchase',
        'sale_transaction',
        'payment',
        'fulfillment',
        'target',
        'settings'
      )
    ),
  entity_id UUID NULL,
  action TEXT NOT NULL
    CONSTRAINT chk_activity_logs_action CHECK (char_length(trim(action)) > 0),
  summary TEXT NOT NULL
    CONSTRAINT chk_activity_logs_summary CHECK (char_length(trim(summary)) > 0),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.activity_logs IS
  'Append-only operational activity trail written atomically inside mutation RPCs.';

CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at
  ON public.activity_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activity_logs_entity
  ON public.activity_logs (entity_type, entity_id, created_at DESC);

ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS activity_logs_select_policy ON public.activity_logs;
CREATE POLICY activity_logs_select_policy
  ON public.activity_logs
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

-- -----------------------------------------------------------------------------
-- 5. Continuous Ledger Reconciliation View (`public.v_inventory_reconciliation`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_inventory_reconciliation
WITH (security_invoker = true)
AS
SELECT
  p.id AS product_id,
  p.name,
  p.sku,
  p.on_hand_qty,
  p.reserved_qty,
  p.available_qty,
  COALESCE(SUM(sm.on_hand_delta), 0)::integer AS ledger_on_hand_qty,
  COALESCE(SUM(sm.reserved_delta), 0)::integer AS ledger_reserved_qty,
  (p.on_hand_qty - COALESCE(SUM(sm.on_hand_delta), 0))::integer AS on_hand_drift,
  (p.reserved_qty - COALESCE(SUM(sm.reserved_delta), 0))::integer AS reserved_drift,
  (
    p.on_hand_qty = COALESCE(SUM(sm.on_hand_delta), 0)
    AND p.reserved_qty = COALESCE(SUM(sm.reserved_delta), 0)
  ) AS is_reconciled
FROM public.products p
LEFT JOIN public.stock_movements sm ON sm.product_id = p.id
GROUP BY p.id, p.name, p.sku, p.on_hand_qty, p.reserved_qty, p.available_qty;

GRANT SELECT ON public.v_inventory_reconciliation TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. Atomic RPC: Create / Update Product Category (`public.rpc_save_category`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_save_category(
  p_category_id UUID DEFAULT NULL,
  p_name TEXT DEFAULT '',
  p_sort_order INTEGER DEFAULT 0,
  p_is_active BOOLEAN DEFAULT true
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_clean_name TEXT := trim(COALESCE(p_name, ''));
  v_saved_id UUID;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF char_length(v_clean_name) = 0 THEN
    RAISE EXCEPTION 'Category name is required.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.product_categories c
    WHERE lower(trim(c.name)) = lower(v_clean_name)
      AND (p_category_id IS NULL OR c.id <> p_category_id)
  ) THEN
    RAISE EXCEPTION 'A category named "%" already exists.', v_clean_name;
  END IF;

  IF p_category_id IS NULL THEN
    INSERT INTO public.product_categories (name, sort_order, is_active)
    VALUES (v_clean_name, COALESCE(p_sort_order, 0), COALESCE(p_is_active, true))
    RETURNING id INTO v_saved_id;

    INSERT INTO public.activity_logs (actor_id, entity_type, entity_id, action, summary, metadata)
    VALUES (
      v_actor,
      'category',
      v_saved_id,
      'category.created',
      format('Created category "%s".', v_clean_name),
      jsonb_build_object('name', v_clean_name, 'sort_order', COALESCE(p_sort_order, 0))
    );
  ELSE
    UPDATE public.product_categories
    SET
      name = v_clean_name,
      sort_order = COALESCE(p_sort_order, 0),
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_category_id
    RETURNING id INTO v_saved_id;

    IF v_saved_id IS NULL THEN
      RAISE EXCEPTION 'Category not found.';
    END IF;

    INSERT INTO public.activity_logs (actor_id, entity_type, entity_id, action, summary, metadata)
    VALUES (
      v_actor,
      'category',
      v_saved_id,
      'category.updated',
      format('Updated category "%s".', v_clean_name),
      jsonb_build_object(
        'name', v_clean_name,
        'sort_order', COALESCE(p_sort_order, 0),
        'is_active', COALESCE(p_is_active, true)
      )
    );
  END IF;

  RETURN v_saved_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_save_category(UUID, TEXT, INTEGER, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_save_category(UUID, TEXT, INTEGER, BOOLEAN) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. Atomic RPC: Create / Update Product (`public.rpc_save_product`)
--    Creates an explicit `stock_in` movement when opening stock > 0 on creation;
--    never overwrites `on_hand_qty` or `reserved_qty` on metadata updates.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_save_product(
  p_product_id UUID DEFAULT NULL,
  p_category_id UUID DEFAULT NULL,
  p_sku TEXT DEFAULT NULL,
  p_name TEXT DEFAULT '',
  p_brand TEXT DEFAULT NULL,
  p_flavor_or_variant TEXT DEFAULT NULL,
  p_nicotine_strength TEXT DEFAULT NULL,
  p_selling_price NUMERIC(12,2) DEFAULT 0.00,
  p_unit_cost NUMERIC(12,2) DEFAULT NULL,
  p_low_stock_threshold INTEGER DEFAULT 5,
  p_notes TEXT DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT true,
  p_initial_on_hand_qty INTEGER DEFAULT 0,
  p_initial_stock_reason TEXT DEFAULT 'Initial opening stock'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_name TEXT := trim(COALESCE(p_name, ''));
  v_sku TEXT := NULLIF(trim(COALESCE(p_sku, '')), '');
  v_brand TEXT := NULLIF(trim(COALESCE(p_brand, '')), '');
  v_variant TEXT := NULLIF(trim(COALESCE(p_flavor_or_variant, '')), '');
  v_nicotine TEXT := NULLIF(trim(COALESCE(p_nicotine_strength, '')), '');
  v_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
  v_opening_qty INTEGER := COALESCE(p_initial_on_hand_qty, 0);
  v_opening_reason TEXT := COALESCE(
    NULLIF(trim(COALESCE(p_initial_stock_reason, '')), ''),
    'Initial opening stock'
  );
  v_existing public.products%ROWTYPE;
  v_saved_id UUID;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF char_length(v_name) = 0 THEN
    RAISE EXCEPTION 'Product name is required.';
  END IF;

  IF p_selling_price IS NULL OR p_selling_price < 0 THEN
    RAISE EXCEPTION 'Selling price cannot be negative.';
  END IF;

  IF p_unit_cost IS NOT NULL AND p_unit_cost < 0 THEN
    RAISE EXCEPTION 'Unit cost cannot be negative.';
  END IF;

  IF p_low_stock_threshold IS NULL OR p_low_stock_threshold < 0 THEN
    RAISE EXCEPTION 'Low-stock threshold cannot be negative.';
  END IF;

  IF p_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.product_categories WHERE id = p_category_id
  ) THEN
    RAISE EXCEPTION 'Selected category does not exist.';
  END IF;

  IF v_sku IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.products pr
    WHERE pr.sku IS NOT NULL
      AND lower(trim(pr.sku)) = lower(v_sku)
      AND (p_product_id IS NULL OR pr.id <> p_product_id)
  ) THEN
    RAISE EXCEPTION 'A product with SKU "%" already exists.', v_sku;
  END IF;

  IF p_product_id IS NULL THEN
    IF v_opening_qty < 0 THEN
      RAISE EXCEPTION 'Initial opening stock cannot be negative.';
    END IF;

    INSERT INTO public.products (
      category_id,
      sku,
      name,
      brand,
      flavor_or_variant,
      nicotine_strength,
      selling_price,
      unit_cost,
      on_hand_qty,
      reserved_qty,
      low_stock_threshold,
      notes,
      is_active
    )
    VALUES (
      p_category_id,
      v_sku,
      v_name,
      v_brand,
      v_variant,
      v_nicotine,
      ROUND(p_selling_price, 2),
      CASE WHEN p_unit_cost IS NULL THEN NULL ELSE ROUND(p_unit_cost, 2) END,
      v_opening_qty,
      0,
      p_low_stock_threshold,
      v_notes,
      COALESCE(p_is_active, true)
    )
    RETURNING id INTO v_saved_id;

    IF v_opening_qty > 0 THEN
      INSERT INTO public.stock_movements (
        product_id,
        movement_type,
        on_hand_delta,
        reserved_delta,
        on_hand_after,
        reserved_after,
        unit_cost_snapshot,
        reference_type,
        reference_id,
        reason,
        created_by
      )
      VALUES (
        v_saved_id,
        'stock_in',
        v_opening_qty,
        0,
        v_opening_qty,
        0,
        CASE WHEN p_unit_cost IS NULL THEN NULL ELSE ROUND(p_unit_cost, 2) END,
        'manual',
        NULL,
        v_opening_reason,
        v_actor
      );
    END IF;

    INSERT INTO public.activity_logs (actor_id, entity_type, entity_id, action, summary, metadata)
    VALUES (
      v_actor,
      'product',
      v_saved_id,
      'product.created',
      CASE
        WHEN v_opening_qty > 0 THEN
          format('Added product "%s" with %s opening units.', v_name, v_opening_qty)
        ELSE
          format('Added product "%s".', v_name)
      END,
      jsonb_build_object(
        'name', v_name,
        'sku', v_sku,
        'selling_price', ROUND(p_selling_price, 2),
        'unit_cost', p_unit_cost,
        'opening_qty', v_opening_qty
      )
    );
  ELSE
    SELECT *
    INTO v_existing
    FROM public.products
    WHERE id = p_product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found.';
    END IF;

    IF NOT COALESCE(p_is_active, true) AND v_existing.reserved_qty > 0 THEN
      RAISE EXCEPTION 'Cannot archive "%" while % units are reserved for pending fulfillment.',
        v_existing.name,
        v_existing.reserved_qty;
    END IF;

    UPDATE public.products
    SET
      category_id = p_category_id,
      sku = v_sku,
      name = v_name,
      brand = v_brand,
      flavor_or_variant = v_variant,
      nicotine_strength = v_nicotine,
      selling_price = ROUND(p_selling_price, 2),
      unit_cost = CASE WHEN p_unit_cost IS NULL THEN NULL ELSE ROUND(p_unit_cost, 2) END,
      low_stock_threshold = p_low_stock_threshold,
      notes = v_notes,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_product_id
    RETURNING id INTO v_saved_id;

    INSERT INTO public.activity_logs (actor_id, entity_type, entity_id, action, summary, metadata)
    VALUES (
      v_actor,
      'product',
      v_saved_id,
      'product.updated',
      format('Updated product "%s".', v_name),
      jsonb_build_object(
        'name', v_name,
        'sku', v_sku,
        'selling_price', ROUND(p_selling_price, 2),
        'unit_cost', p_unit_cost,
        'is_active', COALESCE(p_is_active, true)
      )
    );
  END IF;

  RETURN v_saved_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_save_product(
  UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER, TEXT, BOOLEAN, INTEGER, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_save_product(
  UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER, TEXT, BOOLEAN, INTEGER, TEXT
) TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. Atomic RPC: Manual Inventory Movement (`public.rpc_adjust_inventory`)
--    Supports `stock_in`, `adjustment` (+/-), `damaged` (-), and `missing` (-)
--    with row-level locking, available-stock protection, MWAC cost update on
--    costed `stock_in`, and append-only ledger + audit logging.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_adjust_inventory(
  p_product_id UUID,
  p_movement_type TEXT,
  p_on_hand_delta INTEGER,
  p_reason TEXT,
  p_unit_cost NUMERIC(12,2) DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_clean_reason TEXT := trim(COALESCE(p_reason, ''));
  v_product public.products%ROWTYPE;
  v_new_on_hand INTEGER;
  v_new_available INTEGER;
  v_new_unit_cost NUMERIC(12,2);
  v_cost_snapshot NUMERIC(12,2);
  v_movement_id UUID;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'Select a product to adjust.';
  END IF;

  IF p_movement_type NOT IN ('stock_in', 'adjustment', 'damaged', 'missing') THEN
    RAISE EXCEPTION 'Unsupported manual movement type "%".', COALESCE(p_movement_type, '');
  END IF;

  IF p_on_hand_delta IS NULL OR p_on_hand_delta = 0 THEN
    RAISE EXCEPTION 'Quantity change must be non-zero.';
  END IF;

  IF p_movement_type = 'stock_in' AND p_on_hand_delta <= 0 THEN
    RAISE EXCEPTION 'Stock-in quantity must be greater than zero.';
  END IF;

  IF p_movement_type IN ('damaged', 'missing') AND p_on_hand_delta >= 0 THEN
    RAISE EXCEPTION 'Damaged or missing stock entries must deduct a positive quantity.';
  END IF;

  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Enter a brief traceable reason (at least 3 characters).';
  END IF;

  IF p_unit_cost IS NOT NULL AND p_unit_cost < 0 THEN
    RAISE EXCEPTION 'Unit cost cannot be negative.';
  END IF;

  -- Lock target product row atomically
  SELECT *
  INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found.';
  END IF;

  v_new_on_hand := v_product.on_hand_qty + p_on_hand_delta;
  v_new_available := v_new_on_hand - v_product.reserved_qty;

  IF v_new_on_hand < 0 THEN
    RAISE EXCEPTION 'Insufficient physical stock: current on-hand is % units.',
      v_product.on_hand_qty;
  END IF;

  IF v_new_available < 0 THEN
    RAISE EXCEPTION 'Cannot reduce stock below reserved quantity (% reserved, % available).',
      v_product.reserved_qty,
      v_product.available_qty;
  END IF;

  -- Update Moving Weighted Average Cost (MWAC) if a unit cost is supplied on `stock_in`
  IF p_movement_type = 'stock_in' AND p_unit_cost IS NOT NULL THEN
    v_cost_snapshot := ROUND(p_unit_cost, 2);
    IF v_product.on_hand_qty = 0 OR v_product.unit_cost IS NULL THEN
      v_new_unit_cost := v_cost_snapshot;
    ELSE
      v_new_unit_cost := ROUND(
        (
          (v_product.on_hand_qty * v_product.unit_cost) +
          (p_on_hand_delta * v_cost_snapshot)
        ) / (v_product.on_hand_qty + p_on_hand_delta),
        2
      );
    END IF;
  ELSE
    v_new_unit_cost := v_product.unit_cost;
    v_cost_snapshot := COALESCE(
      CASE WHEN p_unit_cost IS NULL THEN NULL ELSE ROUND(p_unit_cost, 2) END,
      v_product.unit_cost
    );
  END IF;

  UPDATE public.products
  SET
    on_hand_qty = v_new_on_hand,
    unit_cost = v_new_unit_cost
  WHERE id = p_product_id;

  INSERT INTO public.stock_movements (
    product_id,
    movement_type,
    on_hand_delta,
    reserved_delta,
    on_hand_after,
    reserved_after,
    unit_cost_snapshot,
    reference_type,
    reference_id,
    reason,
    created_by
  )
  VALUES (
    p_product_id,
    p_movement_type,
    p_on_hand_delta,
    0,
    v_new_on_hand,
    v_product.reserved_qty,
    v_cost_snapshot,
    'manual',
    NULL,
    v_clean_reason,
    v_actor
  )
  RETURNING id INTO v_movement_id;

  INSERT INTO public.activity_logs (actor_id, entity_type, entity_id, action, summary, metadata)
  VALUES (
    v_actor,
    'inventory',
    p_product_id,
    'inventory.' || p_movement_type,
    format(
      'Recorded %s (%s%s units) for "%s" — On-hand: %s → %s.',
      replace(p_movement_type, '_', '-'),
      CASE WHEN p_on_hand_delta > 0 THEN '+' ELSE '' END,
      p_on_hand_delta,
      v_product.name,
      v_product.on_hand_qty,
      v_new_on_hand
    ),
    jsonb_build_object(
      'movement_id', v_movement_id,
      'movement_type', p_movement_type,
      'on_hand_delta', p_on_hand_delta,
      'on_hand_before', v_product.on_hand_qty,
      'on_hand_after', v_new_on_hand,
      'reserved_qty', v_product.reserved_qty,
      'reason', v_clean_reason
    )
  );

  RETURN v_movement_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_adjust_inventory(UUID, TEXT, INTEGER, TEXT, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_adjust_inventory(UUID, TEXT, INTEGER, TEXT, NUMERIC) TO authenticated;

COMMIT;
