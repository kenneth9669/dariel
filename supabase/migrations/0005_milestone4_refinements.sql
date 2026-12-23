-- ============================================================================
-- VAPESTOCK — Milestone 4 Refinements Migration (0005)
-- Do NOT modify already-applied migrations 0001–0004.
-- Safe to rerun (idempotent). Preserves all historical records.
--
-- Changes:
--   1. Active Lugi cycle tracking & automatic reset when stock reaches 0
--      (historical stock_losses & stock_movements are never deleted).
--   2. Approved product categories ensured: Dispo, Battery, Pods
--      (existing historical categories & products are preserved).
--   3. Simplified multi-flavor Add Product RPC: public.rpc_create_product_flavors.
--   4. Updated rpc_record_stock_loss (tracks active Lugi while stock > 0,
--      resets active Lugi to 0 when stock hits 0).
--   5. Updated rpc_get_business_performance_summary (adds active_lugi_qty
--      and active_lugi_amount alongside preserved historical loss totals).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Active Lugi Cycle Columns & Automatic Reset Trigger on public.products
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS active_lugi_cycle_id INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS active_lugi_qty INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS active_lugi_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS active_lugi_reset_at TIMESTAMPTZ NULL;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS chk_products_active_lugi_non_negative;

ALTER TABLE public.products
  ADD CONSTRAINT chk_products_active_lugi_non_negative CHECK (
    active_lugi_cycle_id >= 1
    AND active_lugi_qty >= 0
    AND active_lugi_amount >= 0
  );

CREATE OR REPLACE FUNCTION public.fn_products_lugi_cycle_reset()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- When stock reaches zero, reset the active Lugi counter immediately.
  -- Historical rows in stock_losses and stock_movements are untouched.
  IF NEW.on_hand_qty = 0 AND OLD.on_hand_qty > 0 THEN
    NEW.active_lugi_qty := 0;
    NEW.active_lugi_amount := 0.00;
    NEW.active_lugi_reset_at := clock_timestamp();
  -- When stock is restocked from zero, start a fresh active loss cycle.
  -- Damaged/lost stock is never restored automatically.
  ELSIF NEW.on_hand_qty > 0 AND OLD.on_hand_qty = 0 THEN
    NEW.active_lugi_cycle_id := COALESCE(OLD.active_lugi_cycle_id, 1) + 1;
    NEW.active_lugi_qty := 0;
    NEW.active_lugi_amount := 0.00;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_lugi_cycle_reset ON public.products;
CREATE TRIGGER trg_products_lugi_cycle_reset
  BEFORE UPDATE OF on_hand_qty ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_products_lugi_cycle_reset();

-- ----------------------------------------------------------------------------
-- 2. Ensure Approved Product Categories Exist (Dispo, Battery, Pods)
--    Existing historical categories & product references are preserved.
-- ----------------------------------------------------------------------------
INSERT INTO public.product_categories (name, sort_order, is_active)
VALUES
  ('Dispo', 1, true),
  ('Battery', 2, true),
  ('Pods', 3, true)
ON CONFLICT (name) DO UPDATE
SET
  sort_order = EXCLUDED.sort_order,
  is_active = true;

-- ----------------------------------------------------------------------------
-- 3. Simplified Multi-Flavor Add Product RPC
--    Accepts only Product Name, Category (Dispo/Battery/Pods), and Flavors+Qty.
--    Automatically handles internal fields and initial stock_in ledger entries.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_product_flavors(
  p_name TEXT,
  p_category_name TEXT,
  p_flavors JSONB,
  p_low_stock_threshold INTEGER DEFAULT 5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_clean_name TEXT := trim(COALESCE(p_name, ''));
  v_clean_category TEXT := trim(COALESCE(p_category_name, ''));
  v_category_id UUID;
  v_threshold INTEGER := GREATEST(0, COALESCE(p_low_stock_threshold, 5));
  v_item JSONB;
  v_flavor TEXT;
  v_qty INTEGER;
  v_product_id UUID;
  v_created_ids UUID[] := ARRAY[]::UUID[];
  v_total_qty INTEGER := 0;
  v_count INTEGER := 0;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF v_clean_name = '' THEN
    RAISE EXCEPTION 'Product name is required.';
  END IF;

  IF v_clean_category NOT IN ('Dispo', 'Battery', 'Pods') THEN
    RAISE EXCEPTION 'Select a valid category: Dispo, Battery, or Pods.';
  END IF;

  IF p_flavors IS NULL OR jsonb_typeof(p_flavors) <> 'array' OR jsonb_array_length(p_flavors) = 0 THEN
    RAISE EXCEPTION 'Add at least one flavor with a quantity.';
  END IF;

  SELECT id INTO v_category_id
  FROM public.product_categories
  WHERE lower(name) = lower(v_clean_category)
  LIMIT 1;

  IF v_category_id IS NULL THEN
    INSERT INTO public.product_categories (name, sort_order, is_active)
    VALUES (
      v_clean_category,
      CASE v_clean_category
        WHEN 'Dispo' THEN 1
        WHEN 'Battery' THEN 2
        ELSE 3
      END,
      true
    )
    RETURNING id INTO v_category_id;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_flavors)
  LOOP
    v_flavor := trim(COALESCE(v_item->>'flavor', ''));
    IF v_flavor = '' THEN
      RAISE EXCEPTION 'Each flavor row must have a flavor name.';
    END IF;

    IF (v_item->>'quantity') IS NULL OR trim(v_item->>'quantity') = '' THEN
      RAISE EXCEPTION 'Enter a valid quantity for flavor "%".', v_flavor;
    END IF;

    BEGIN
      v_qty := (v_item->>'quantity')::INTEGER;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Quantity for flavor "%" must be a whole number.', v_flavor;
    END;

    IF v_qty < 0 THEN
      RAISE EXCEPTION 'Quantity for flavor "%" cannot be negative.', v_flavor;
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
      v_category_id,
      NULL,
      v_clean_name,
      NULL,
      v_flavor,
      NULL,
      0.00,
      NULL,
      v_qty,
      0,
      v_threshold,
      NULL,
      true
    )
    RETURNING id INTO v_product_id;

    IF v_qty > 0 THEN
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
        v_product_id,
        'stock_in',
        v_qty,
        0,
        v_qty,
        0,
        NULL,
        'manual',
        v_product_id,
        'Initial opening stock',
        v_actor
      );
    END IF;

    v_created_ids := array_append(v_created_ids, v_product_id);
    v_total_qty := v_total_qty + v_qty;
    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'product_name', v_clean_name,
    'category_name', v_clean_category,
    'created_count', v_count,
    'total_quantity', v_total_qty,
    'product_ids', to_jsonb(v_created_ids)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_product_flavors(TEXT, TEXT, JSONB, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_product_flavors(TEXT, TEXT, JSONB, INTEGER) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Update rpc_record_stock_loss to maintain Active Lugi counter
--    - If remaining on_hand_qty > 0: increments active_lugi_qty / amount.
--    - If remaining on_hand_qty = 0: trigger resets active_lugi_qty / amount to 0
--      while preserving the historical record in stock_losses & stock_movements.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_record_stock_loss(
  p_idempotency_key UUID,
  p_product_id UUID,
  p_loss_type TEXT,
  p_quantity INTEGER,
  p_reason TEXT,
  p_unit_cost NUMERIC(12,2) DEFAULT NULL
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
  v_clean_type TEXT := lower(trim(COALESCE(p_loss_type, '')));
  v_clean_reason TEXT := trim(COALESCE(p_reason, ''));
  v_existing_id UUID;
  v_product public.products%ROWTYPE;
  v_updated_product public.products%ROWTYPE;
  v_new_on_hand INTEGER;
  v_new_available INTEGER;
  v_cost_recorded BOOLEAN;
  v_effective_cost NUMERIC(12,2);
  v_loss_amount NUMERIC(12,2);
  v_variant_label TEXT;
  v_seq BIGINT;
  v_loss_code TEXT;
  v_loss_id UUID := gen_random_uuid();
  v_movement_id UUID;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Loss submission token is required.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key::text));

  SELECT id INTO v_existing_id
  FROM public.stock_losses
  WHERE idempotency_key = p_idempotency_key;

  IF v_existing_id IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate submission prevented: this stock loss has already been recorded.';
  END IF;

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'Select a product.';
  END IF;

  IF v_clean_type NOT IN ('damaged', 'expired', 'missing', 'lost') THEN
    RAISE EXCEPTION 'Select a valid loss category (damaged, expired, missing, or lost).';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Loss quantity must be greater than zero.';
  END IF;

  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Enter a brief traceable reason (at least 3 characters).';
  END IF;

  IF p_unit_cost IS NOT NULL AND p_unit_cost < 0 THEN
    RAISE EXCEPTION 'Acquisition cost cannot be negative.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found.';
  END IF;

  v_new_on_hand := v_product.on_hand_qty - p_quantity;
  v_new_available := v_new_on_hand - v_product.reserved_qty;

  IF v_new_on_hand < 0 THEN
    RAISE EXCEPTION 'Insufficient physical stock: current on-hand is % units.', v_product.on_hand_qty;
  END IF;

  IF v_new_available < 0 THEN
    RAISE EXCEPTION 'Cannot deduct below reserved stock (% reserved, % available).',
      v_product.reserved_qty,
      v_product.available_qty;
  END IF;

  IF p_unit_cost IS NOT NULL THEN
    v_effective_cost := ROUND(p_unit_cost, 2);
    v_cost_recorded := true;
  ELSIF v_product.unit_cost IS NOT NULL THEN
    v_effective_cost := ROUND(v_product.unit_cost, 2);
    v_cost_recorded := true;
  ELSE
    v_effective_cost := NULL;
    v_cost_recorded := false;
  END IF;

  v_loss_amount := CASE
    WHEN v_cost_recorded THEN ROUND(p_quantity * v_effective_cost, 2)
    ELSE 0.00
  END;

  SELECT COALESCE(timezone, 'Asia/Manila')
  INTO v_timezone
  FROM public.app_settings
  WHERE singleton_key = true;
  v_timezone := COALESCE(v_timezone, 'Asia/Manila');

  v_seq := nextval('public.stock_loss_seq');
  v_loss_code := format(
    'LOSS-%s-%s',
    to_char(v_now AT TIME ZONE v_timezone, 'YYYYMMDD'),
    lpad(v_seq::text, GREATEST(4, length(v_seq::text)), '0')
  );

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

  -- Deduct stock; trigger resets active Lugi automatically if v_new_on_hand = 0.
  -- If stock remains > 0, increment the active cycle's Lugi counter.
  IF v_new_on_hand > 0 THEN
    UPDATE public.products
    SET
      on_hand_qty = v_new_on_hand,
      active_lugi_qty = COALESCE(active_lugi_qty, 0) + p_quantity,
      active_lugi_amount = COALESCE(active_lugi_amount, 0.00) + v_loss_amount
    WHERE id = p_product_id
    RETURNING * INTO v_updated_product;
  ELSE
    UPDATE public.products
    SET on_hand_qty = 0
    WHERE id = p_product_id
    RETURNING * INTO v_updated_product;
  END IF;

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
    v_clean_type,
    -p_quantity,
    0,
    v_new_on_hand,
    v_product.reserved_qty,
    v_effective_cost,
    'stock_loss',
    v_loss_id,
    v_loss_code || ' — ' || v_clean_reason,
    v_actor
  )
  RETURNING id INTO v_movement_id;

  INSERT INTO public.stock_losses (
    id,
    loss_code,
    idempotency_key,
    product_id,
    product_name_snapshot,
    variant_snapshot,
    loss_type,
    quantity,
    unit_cost_snapshot,
    cost_recorded,
    loss_amount,
    reason,
    stock_movement_id,
    loss_date,
    created_by
  )
  VALUES (
    v_loss_id,
    v_loss_code,
    p_idempotency_key,
    p_product_id,
    v_product.name,
    v_variant_label,
    v_clean_type,
    p_quantity,
    v_effective_cost,
    v_cost_recorded,
    v_loss_amount,
    v_clean_reason,
    v_movement_id,
    v_now,
    v_actor
  );

  RETURN jsonb_build_object(
    'id', v_loss_id,
    'loss_code', v_loss_code,
    'product_id', p_product_id,
    'loss_type', v_clean_type,
    'quantity', p_quantity,
    'unit_cost_snapshot', v_effective_cost,
    'cost_recorded', v_cost_recorded,
    'loss_amount', v_loss_amount,
    'on_hand_after', v_new_on_hand,
    'active_lugi_qty', v_updated_product.active_lugi_qty,
    'active_lugi_amount', v_updated_product.active_lugi_amount,
    'lugi_reset', (v_new_on_hand = 0),
    'stock_movement_id', v_movement_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_stock_loss(UUID, UUID, TEXT, INTEGER, TEXT, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_record_stock_loss(UUID, UUID, TEXT, INTEGER, TEXT, NUMERIC) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Update rpc_get_business_performance_summary to include Active Lugi totals
--    alongside preserved historical stock loss totals.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_business_performance_summary(
  p_timezone TEXT DEFAULT 'Asia/Manila'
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
  v_sales_part JSONB;
  v_utang_part JSONB;
  v_collections_part JSONB;
  v_fulfillment_part JSONB;
  v_purchases_part JSONB;
  v_inventory_part JSONB;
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
    'today_any_costed', COALESCE(BOOL_OR(has_complete_cost) FILTER (WHERE (transaction_date AT TIME ZONE v_tz)::date = v_today), false),
    'month_revenue', COALESCE(SUM(total_revenue), 0.00),
    'month_cogs', COALESCE(SUM(total_cogs), 0.00),
    'month_gross_profit', COALESCE(SUM(gross_profit), 0.00),
    'month_tx_count', COUNT(*),
    'month_all_costed', COALESCE(BOOL_AND(has_complete_cost), true),
    'month_any_costed', COALESCE(BOOL_OR(has_complete_cost), false)
  )
  INTO v_sales_part
  FROM public.sales_transactions
  WHERE status = 'confirmed'
    AND transaction_date >= v_month_start_utc;

  SELECT jsonb_build_object(
    'total_outstanding_utang', COALESCE(SUM(total_revenue - amount_paid), 0.00),
    'open_utang_count', COUNT(*),
    'overdue_utang_balance', COALESCE(SUM(total_revenue - amount_paid) FILTER (WHERE due_date IS NOT NULL AND due_date < v_today), 0.00),
    'overdue_utang_count', COUNT(*) FILTER (WHERE due_date IS NOT NULL AND due_date < v_today)
  )
  INTO v_utang_part
  FROM public.sales_transactions
  WHERE status = 'confirmed'
    AND is_credit = true
    AND amount_paid < total_revenue;

  SELECT jsonb_build_object(
    'collections_today', COALESCE(SUM(amount) FILTER (WHERE (paid_at AT TIME ZONE v_tz)::date = v_today), 0.00),
    'collections_month', COALESCE(SUM(amount), 0.00)
  )
  INTO v_collections_part
  FROM public.customer_payments
  WHERE payment_kind = 'utang_collection'
    AND paid_at >= v_month_start_utc;

  SELECT jsonb_build_object(
    'pending_deliveries', COUNT(*) FILTER (WHERE fulfillment_type = 'delivery' AND fulfillment_status = 'To Deliver'),
    'pending_pickups', COUNT(*) FILTER (WHERE fulfillment_type = 'pickup' AND fulfillment_status = 'For Pickup')
  )
  INTO v_fulfillment_part
  FROM public.sales_transactions
  WHERE status = 'confirmed'
    AND fulfillment_type IN ('delivery', 'pickup');

  SELECT jsonb_build_object(
    'purchase_costs_month', COALESCE(SUM(total_cost) FILTER (WHERE received_at >= v_month_start_utc), 0.00),
    'purchase_costs_all_time', COALESCE(SUM(total_cost), 0.00),
    'pending_purchases_count', (SELECT COUNT(*) FROM public.purchases WHERE status = 'ordered')
  )
  INTO v_purchases_part
  FROM public.purchases
  WHERE status = 'received';

  SELECT jsonb_build_object(
    'inventory_valuation', COALESCE(SUM(on_hand_qty * unit_cost) FILTER (WHERE unit_cost IS NOT NULL), 0.00),
    'costed_products_count', COUNT(*) FILTER (WHERE unit_cost IS NOT NULL),
    'active_products_count', COUNT(*),
    'active_lugi_qty', COALESCE(SUM(active_lugi_qty), 0),
    'active_lugi_amount', COALESCE(SUM(active_lugi_amount), 0.00)
  )
  INTO v_inventory_part
  FROM public.products
  WHERE is_active = true;

  RETURN v_sales_part
    || v_utang_part
    || v_collections_part
    || v_fulfillment_part
    || v_purchases_part
    || v_inventory_part
    || (
      SELECT jsonb_build_object(
        'losses_today', COALESCE(SUM(loss_amount) FILTER (WHERE (loss_date AT TIME ZONE v_tz)::date = v_today), 0.00),
        'losses_month', COALESCE(SUM(loss_amount), 0.00),
        'losses_count_month', COUNT(*),
        'losses_all_costed_month', COALESCE(BOOL_AND(cost_recorded), true)
      )
      FROM public.stock_losses
      WHERE loss_date >= v_month_start_utc
    );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_business_performance_summary(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_business_performance_summary(TEXT) TO authenticated;

COMMIT;
