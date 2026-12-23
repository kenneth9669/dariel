-- =============================================================================
-- VAPESTOCK — Migration 0003: Sales & Transaction Management (Milestone 3)
-- Tables: `sales_transactions`, `sales_transaction_items`
-- Atomic RPCs: `rpc_create_sale_transaction`, `rpc_get_sales_dashboard_summary`
-- =============================================================================

BEGIN;

-- Sequence for collision-free human-readable transaction codes
CREATE SEQUENCE IF NOT EXISTS public.sales_transaction_seq
  START WITH 1
  INCREMENT BY 1;

-- -----------------------------------------------------------------------------
-- 1. Sales Transaction Headers (`public.sales_transactions`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sales_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_code TEXT NOT NULL
    CONSTRAINT uq_sales_transactions_code UNIQUE
    CONSTRAINT chk_sales_transactions_code CHECK (char_length(trim(transaction_code)) > 0),
  idempotency_key UUID NOT NULL
    CONSTRAINT uq_sales_transactions_idempotency UNIQUE,
  transaction_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'confirmed'
    CONSTRAINT chk_sales_transactions_status CHECK (
      status IN ('confirmed', 'cancelled', 'reversed')
    ),
  payment_method TEXT NOT NULL
    CONSTRAINT chk_sales_transactions_payment_method CHECK (
      payment_method IN ('cash', 'gcash', 'other')
    ),
  total_revenue NUMERIC(12,2) NOT NULL
    CONSTRAINT chk_sales_transactions_revenue CHECK (total_revenue >= 0),
  total_cogs NUMERIC(12,2) NOT NULL DEFAULT 0.00
    CONSTRAINT chk_sales_transactions_cogs CHECK (total_cogs >= 0),
  gross_profit NUMERIC(12,2) NOT NULL
    CONSTRAINT chk_sales_transactions_gross_profit CHECK (
      gross_profit = total_revenue - total_cogs
    ),
  gross_profit_margin NUMERIC(8,2) NOT NULL DEFAULT 0.00,
  has_complete_cost BOOLEAN NOT NULL DEFAULT true,
  cash_received NUMERIC(12,2) NULL,
  change_given NUMERIC(12,2) NULL,
  item_count INTEGER NOT NULL
    CONSTRAINT chk_sales_transactions_item_count CHECK (item_count > 0),
  total_quantity INTEGER NOT NULL
    CONSTRAINT chk_sales_transactions_total_qty CHECK (total_quantity > 0),
  items_summary TEXT NOT NULL
    CONSTRAINT chk_sales_transactions_items_summary CHECK (
      char_length(trim(items_summary)) > 0
    ),
  notes TEXT NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_sales_transactions_cash_tender CHECK (
    (
      payment_method = 'cash'
      AND cash_received IS NOT NULL
      AND cash_received >= total_revenue
      AND change_given IS NOT NULL
      AND change_given = (cash_received - total_revenue)
    )
    OR (
      payment_method IN ('gcash', 'other')
      AND cash_received IS NULL
      AND change_given IS NULL
    )
  )
);

COMMENT ON TABLE public.sales_transactions IS
  'Confirmed sales transaction headers storing immutable revenue, COGS, gross profit, margin, and payment tender snapshots.';

DROP TRIGGER IF EXISTS trg_sales_transactions_updated_at ON public.sales_transactions;
CREATE TRIGGER trg_sales_transactions_updated_at
  BEFORE UPDATE ON public.sales_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_sales_transactions_date
  ON public.sales_transactions (transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_sales_transactions_status_date
  ON public.sales_transactions (status, transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_sales_transactions_payment_date
  ON public.sales_transactions (payment_method, transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_sales_transactions_search_trgm
  ON public.sales_transactions
  USING gin (
    (
      transaction_code || ' ' ||
      items_summary || ' ' ||
      coalesce(notes, '')
    ) gin_trgm_ops
  );

-- Enable RLS: SELECT allowed for admin; mutations strictly via atomic RPCs
ALTER TABLE public.sales_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sales_transactions_select_policy ON public.sales_transactions;
CREATE POLICY sales_transactions_select_policy
  ON public.sales_transactions
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

-- -----------------------------------------------------------------------------
-- 2. Sales Transaction Line Items (`public.sales_transaction_items`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sales_transaction_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES public.sales_transactions(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL
    CONSTRAINT chk_sales_tx_items_name CHECK (char_length(trim(product_name_snapshot)) > 0),
  brand_snapshot TEXT NULL,
  variant_snapshot TEXT NULL,
  sku_snapshot TEXT NULL,
  quantity INTEGER NOT NULL
    CONSTRAINT chk_sales_tx_items_qty CHECK (quantity > 0),
  unit_selling_price NUMERIC(12,2) NOT NULL
    CONSTRAINT chk_sales_tx_items_price CHECK (unit_selling_price >= 0),
  unit_cost_price NUMERIC(12,2) NOT NULL DEFAULT 0.00
    CONSTRAINT chk_sales_tx_items_cost CHECK (unit_cost_price >= 0),
  cost_recorded BOOLEAN NOT NULL DEFAULT true,
  line_revenue NUMERIC(12,2) GENERATED ALWAYS AS (ROUND(unit_selling_price * quantity, 2)) STORED,
  line_cogs NUMERIC(12,2) GENERATED ALWAYS AS (ROUND(unit_cost_price * quantity, 2)) STORED,
  line_gross_profit NUMERIC(12,2) GENERATED ALWAYS AS (
    ROUND((unit_selling_price - unit_cost_price) * quantity, 2)
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_sales_tx_items_tx_product UNIQUE (transaction_id, product_id)
);

COMMENT ON TABLE public.sales_transaction_items IS
  'Immutable line items per sale storing historical product metadata, unit selling price, and unit cost snapshots.';

CREATE INDEX IF NOT EXISTS idx_sales_tx_items_tx_id
  ON public.sales_transaction_items (transaction_id);

CREATE INDEX IF NOT EXISTS idx_sales_tx_items_product_id
  ON public.sales_transaction_items (product_id);

ALTER TABLE public.sales_transaction_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sales_transaction_items_select_policy ON public.sales_transaction_items;
CREATE POLICY sales_transaction_items_select_policy
  ON public.sales_transaction_items
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

-- -----------------------------------------------------------------------------
-- 3. Atomic RPC: Confirm & Record Sale (`public.rpc_create_sale_transaction`)
--    - Enforces idempotency against repeated clicks
--    - Locks products in deterministic UUID order (`FOR UPDATE`)
--    - Rejects inactive products or insufficient available stock
--    - Snapshots historical selling prices and unit costs
--    - Calculates Revenue, COGS, Gross Profit, Margin, and Cash Change
--    - Deducts `on_hand_qty` and appends `stock_out` ledger entries + audit log
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_sale_transaction(
  p_idempotency_key UUID,
  p_payment_method TEXT,
  p_items JSONB,
  p_cash_received NUMERIC(12,2) DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_now TIMESTAMPTZ := now();
  v_timezone TEXT;
  v_clean_method TEXT := lower(trim(COALESCE(p_payment_method, '')));
  v_clean_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
  v_existing_id UUID;
  v_item_row RECORD;
  v_product public.products%ROWTYPE;
  v_resolved_items JSONB := '[]'::jsonb;
  v_resolved_entry JSONB;
  v_variant_label TEXT;
  v_unit_price NUMERIC(12,2);
  v_unit_cost NUMERIC(12,2);
  v_cost_known BOOLEAN;
  v_line_rev NUMERIC(12,2);
  v_line_cogs NUMERIC(12,2);
  v_total_revenue NUMERIC(12,2) := 0.00;
  v_total_cogs NUMERIC(12,2) := 0.00;
  v_gross_profit NUMERIC(12,2) := 0.00;
  v_margin_pct NUMERIC(8,2) := 0.00;
  v_has_complete_cost BOOLEAN := true;
  v_item_count INTEGER := 0;
  v_total_quantity INTEGER := 0;
  v_summary_parts TEXT[] := ARRAY[]::TEXT[];
  v_items_summary TEXT;
  v_cash_received NUMERIC(12,2);
  v_change_given NUMERIC(12,2);
  v_seq BIGINT;
  v_tx_code TEXT;
  v_tx_id UUID;
  v_new_on_hand INTEGER;
  v_cur_reserved INTEGER;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Transaction idempotency key is required.';
  END IF;

  -- Serialize requests sharing the same idempotency key to block double-clicks
  PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key::text));

  SELECT id INTO v_existing_id
  FROM public.sales_transactions
  WHERE idempotency_key = p_idempotency_key;

  IF v_existing_id IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate submission prevented: this sale has already been recorded.';
  END IF;

  IF v_clean_method NOT IN ('cash', 'gcash', 'other') THEN
    RAISE EXCEPTION 'Select a valid payment method (Cash, GCash, or Other).';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one product to record a sale.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_items) AS elem
    WHERE (elem ->> 'product_id') IS NULL
       OR trim(elem ->> 'product_id') = ''
       OR (elem ->> 'quantity') IS NULL
       OR (elem ->> 'quantity') !~ '^[0-9]+$'
       OR (elem ->> 'quantity')::integer <= 0
  ) THEN
    RAISE EXCEPTION 'Each sale line item must specify a valid product and positive whole quantity.';
  END IF;

  SELECT COALESCE(timezone, 'Asia/Manila')
  INTO v_timezone
  FROM public.app_settings
  WHERE singleton_key = true;

  v_timezone := COALESCE(v_timezone, 'Asia/Manila');

  -- Aggregate duplicate product IDs and lock rows in deterministic UUID order
  FOR v_item_row IN
    SELECT
      (elem ->> 'product_id')::uuid AS product_id,
      SUM((elem ->> 'quantity')::integer)::integer AS quantity
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY (elem ->> 'product_id')::uuid
    ORDER BY (elem ->> 'product_id')::uuid ASC
  LOOP
    SELECT *
    INTO v_product
    FROM public.products
    WHERE id = v_item_row.product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected product was not found in the catalog.';
    END IF;

    IF NOT v_product.is_active THEN
      RAISE EXCEPTION 'Product "%" is archived and cannot be sold.', v_product.name;
    END IF;

    IF v_product.available_qty < v_item_row.quantity THEN
      RAISE EXCEPTION 'Insufficient stock for "%": % available, % requested.',
        v_product.name,
        v_product.available_qty,
        v_item_row.quantity;
    END IF;

    v_unit_price := ROUND(v_product.selling_price, 2);
    v_cost_known := (v_product.unit_cost IS NOT NULL);
    v_unit_cost := CASE WHEN v_cost_known THEN ROUND(v_product.unit_cost, 2) ELSE 0.00 END;

    IF NOT v_cost_known THEN
      v_has_complete_cost := false;
    END IF;

    v_line_rev := ROUND(v_unit_price * v_item_row.quantity, 2);
    v_line_cogs := ROUND(v_unit_cost * v_item_row.quantity, 2);

    v_total_revenue := v_total_revenue + v_line_rev;
    v_total_cogs := v_total_cogs + v_line_cogs;
    v_item_count := v_item_count + 1;
    v_total_quantity := v_total_quantity + v_item_row.quantity;

    v_variant_label := NULLIF(
      trim(
        concat_ws(
          ' · ',
          NULLIF(trim(COALESCE(v_product.flavor_or_variant, '')), ''),
          NULLIF(trim(COALESCE(v_product.nicotine_strength, '')), '')
        )
      ),
      ''
    );

    v_summary_parts := array_append(
      v_summary_parts,
      CASE
        WHEN v_variant_label IS NOT NULL THEN
          format('%s (%s) x%s', v_product.name, v_variant_label, v_item_row.quantity)
        ELSE
          format('%s x%s', v_product.name, v_item_row.quantity)
      END
    );

    v_resolved_items := v_resolved_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'product_name', v_product.name,
        'brand', v_product.brand,
        'variant', v_variant_label,
        'sku', v_product.sku,
        'quantity', v_item_row.quantity,
        'unit_selling_price', v_unit_price,
        'unit_cost_price', v_unit_cost,
        'cost_recorded', v_cost_known
      )
    );
  END LOOP;

  -- Validate cash tender & calculate change
  IF v_clean_method = 'cash' THEN
    IF p_cash_received IS NULL THEN
      RAISE EXCEPTION 'Enter the cash amount received from the customer.';
    END IF;

    v_cash_received := ROUND(p_cash_received, 2);

    IF v_cash_received < v_total_revenue THEN
      RAISE EXCEPTION 'Cash received (%) is less than the transaction total (%).',
        v_cash_received,
        v_total_revenue;
    END IF;

    v_change_given := v_cash_received - v_total_revenue;
  ELSE
    v_cash_received := NULL;
    v_change_given := NULL;
  END IF;

  v_gross_profit := v_total_revenue - v_total_cogs;
  v_margin_pct := CASE
    WHEN v_total_revenue > 0 THEN ROUND((v_gross_profit / v_total_revenue) * 100, 2)
    ELSE 0.00
  END;

  v_items_summary := array_to_string(v_summary_parts, ', ');

  v_seq := nextval('public.sales_transaction_seq');
  v_tx_code := format(
    'TXN-%s-%s',
    to_char(v_now AT TIME ZONE v_timezone, 'YYYYMMDD'),
    lpad(v_seq::text, GREATEST(4, length(v_seq::text)), '0')
  );

  INSERT INTO public.sales_transactions (
    transaction_code,
    idempotency_key,
    transaction_date,
    status,
    payment_method,
    total_revenue,
    total_cogs,
    gross_profit,
    gross_profit_margin,
    has_complete_cost,
    cash_received,
    change_given,
    item_count,
    total_quantity,
    items_summary,
    notes,
    created_by
  )
  VALUES (
    v_tx_code,
    p_idempotency_key,
    v_now,
    'confirmed',
    v_clean_method,
    v_total_revenue,
    v_total_cogs,
    v_gross_profit,
    v_margin_pct,
    v_has_complete_cost,
    v_cash_received,
    v_change_given,
    v_item_count,
    v_total_quantity,
    v_items_summary,
    v_clean_notes,
    v_actor
  )
  RETURNING id INTO v_tx_id;

  -- Insert immutable line items, deduct physical inventory, and log stock movements
  FOR v_resolved_entry IN
    SELECT value FROM jsonb_array_elements(v_resolved_items)
  LOOP
    INSERT INTO public.sales_transaction_items (
      transaction_id,
      product_id,
      product_name_snapshot,
      brand_snapshot,
      variant_snapshot,
      sku_snapshot,
      quantity,
      unit_selling_price,
      unit_cost_price,
      cost_recorded
    )
    VALUES (
      v_tx_id,
      (v_resolved_entry ->> 'product_id')::uuid,
      v_resolved_entry ->> 'product_name',
      v_resolved_entry ->> 'brand',
      v_resolved_entry ->> 'variant',
      v_resolved_entry ->> 'sku',
      (v_resolved_entry ->> 'quantity')::integer,
      (v_resolved_entry ->> 'unit_selling_price')::numeric(12,2),
      (v_resolved_entry ->> 'unit_cost_price')::numeric(12,2),
      (v_resolved_entry ->> 'cost_recorded')::boolean
    );

    UPDATE public.products
    SET on_hand_qty = on_hand_qty - (v_resolved_entry ->> 'quantity')::integer
    WHERE id = (v_resolved_entry ->> 'product_id')::uuid
    RETURNING on_hand_qty, reserved_qty
    INTO v_new_on_hand, v_cur_reserved;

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
      (v_resolved_entry ->> 'product_id')::uuid,
      'stock_out',
      -((v_resolved_entry ->> 'quantity')::integer),
      0,
      v_new_on_hand,
      v_cur_reserved,
      CASE
        WHEN (v_resolved_entry ->> 'cost_recorded')::boolean THEN
          (v_resolved_entry ->> 'unit_cost_price')::numeric(12,2)
        ELSE
          NULL
      END,
      'sale_transaction',
      v_tx_id,
      format('Sale %s', v_tx_code),
      v_actor
    );
  END LOOP;

  INSERT INTO public.activity_logs (
    actor_id,
    entity_type,
    entity_id,
    action,
    summary,
    metadata
  )
  VALUES (
    v_actor,
    'sale_transaction',
    v_tx_id,
    'sale.confirmed',
    format(
      'Recorded sale %s (%s units, %s) — Revenue: %s.',
      v_tx_code,
      v_total_quantity,
      upper(v_clean_method),
      v_total_revenue
    ),
    jsonb_build_object(
      'transaction_code', v_tx_code,
      'payment_method', v_clean_method,
      'total_revenue', v_total_revenue,
      'total_cogs', v_total_cogs,
      'gross_profit', v_gross_profit,
      'gross_profit_margin', v_margin_pct,
      'total_quantity', v_total_quantity
    )
  );

  RETURN jsonb_build_object(
    'id', v_tx_id,
    'transaction_code', v_tx_code,
    'transaction_date', v_now,
    'payment_method', v_clean_method,
    'total_revenue', v_total_revenue,
    'total_cogs', v_total_cogs,
    'gross_profit', v_gross_profit,
    'gross_profit_margin', v_margin_pct,
    'has_complete_cost', v_has_complete_cost,
    'cash_received', v_cash_received,
    'change_given', v_change_given,
    'item_count', v_item_count,
    'total_quantity', v_total_quantity,
    'items_summary', v_items_summary
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_sale_transaction(UUID, TEXT, JSONB, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_sale_transaction(UUID, TEXT, JSONB, NUMERIC, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Single-Roundtrip Sales KPI Summary RPC (`public.rpc_get_sales_dashboard_summary`)
--    Returns Today's & Current Month's Revenue, COGS, Gross Profit, Margin, and
--    Transaction Count aligned to the configured business timezone.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_sales_dashboard_summary(
  p_timezone TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tz TEXT;
  v_today DATE;
  v_month_start DATE;
  v_month_start_utc TIMESTAMPTZ;
  v_result JSONB;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  SELECT COALESCE(NULLIF(trim(COALESCE(p_timezone, '')), ''), timezone, 'Asia/Manila')
  INTO v_tz
  FROM public.app_settings
  WHERE singleton_key = true;

  v_tz := COALESCE(v_tz, 'Asia/Manila');
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_month_start := date_trunc('month', now() AT TIME ZONE v_tz)::date;
  v_month_start_utc := (v_month_start::timestamp AT TIME ZONE v_tz);

  SELECT jsonb_build_object(
    'today_revenue', COALESCE(SUM(total_revenue) FILTER (WHERE (transaction_date AT TIME ZONE v_tz)::date = v_today), 0.00),
    'today_cogs', COALESCE(SUM(total_cogs) FILTER (WHERE (transaction_date AT TIME ZONE v_tz)::date = v_today), 0.00),
    'today_gross_profit', COALESCE(SUM(gross_profit) FILTER (WHERE (transaction_date AT TIME ZONE v_tz)::date = v_today), 0.00),
    'today_tx_count', COUNT(*) FILTER (WHERE (transaction_date AT TIME ZONE v_tz)::date = v_today),
    'today_all_costed', COALESCE(BOOL_AND(has_complete_cost) FILTER (WHERE (transaction_date AT TIME ZONE v_tz)::date = v_today), true),
    'month_revenue', COALESCE(SUM(total_revenue), 0.00),
    'month_cogs', COALESCE(SUM(total_cogs), 0.00),
    'month_gross_profit', COALESCE(SUM(gross_profit), 0.00),
    'month_tx_count', COUNT(*),
    'month_all_costed', COALESCE(BOOL_AND(has_complete_cost), true)
  )
  INTO v_result
  FROM public.sales_transactions
  WHERE status = 'confirmed'
    AND transaction_date >= v_month_start_utc;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_sales_dashboard_summary(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_sales_dashboard_summary(TEXT) TO authenticated;

COMMIT;
