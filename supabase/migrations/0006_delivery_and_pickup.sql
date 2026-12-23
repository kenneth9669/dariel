-- ============================================================================
-- VAPESTOCK — Milestone 6: Delivery & Pickup Management (0006)
-- Do NOT modify already-applied migrations 0001–0005.
-- Safe to rerun (idempotent). Preserves all historical financial records.
--
-- Features:
--   1. public.fulfillment_orders table + sequence + single-admin RLS
--   2. public.rpc_create_fulfillment_order (Delivery/Pickup, Cash/Utang, no stock deducted yet)
--   3. public.rpc_complete_fulfillment_order (atomic stock deduction + Cash sale OR Utang debt)
--   4. public.rpc_cancel_fulfillment_order (cancels pending order without touching stock/sales)
--   5. Updated rpc_get_business_performance_summary adding completed_deliveries & completed_pickups
-- ============================================================================

BEGIN;

CREATE SEQUENCE IF NOT EXISTS public.fulfillment_order_seq
  AS BIGINT
  START WITH 1
  INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS public.fulfillment_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  customer_id UUID NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  customer_name_snapshot TEXT NOT NULL,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL,
  variant_snapshot TEXT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_selling_price_snapshot NUMERIC(12,2) NOT NULL CHECK (unit_selling_price_snapshot >= 0),
  unit_cost_snapshot NUMERIC(12,2) NULL CHECK (unit_cost_snapshot IS NULL OR unit_cost_snapshot >= 0),
  estimated_total NUMERIC(12,2) NOT NULL CHECK (estimated_total >= 0),
  fulfillment_type TEXT NOT NULL CHECK (fulfillment_type IN ('delivery', 'pickup')),
  payment_option TEXT NOT NULL CHECK (payment_option IN ('cash', 'utang')),
  due_date DATE NULL,
  delivery_address TEXT NULL,
  notes TEXT NULL,
  status TEXT NOT NULL,
  sale_transaction_id UUID NULL UNIQUE REFERENCES public.sales_transactions(id) ON DELETE RESTRICT,
  fulfilled_at TIMESTAMPTZ NULL,
  cancelled_at TIMESTAMPTZ NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_fulfillment_orders_status_by_type CHECK (
    (fulfillment_type = 'delivery' AND status IN ('To Deliver', 'Delivered', 'Cancelled'))
    OR (fulfillment_type = 'pickup' AND status IN ('For Pickup', 'Picked Up', 'Cancelled'))
  ),
  CONSTRAINT chk_fulfillment_orders_utang_customer CHECK (
    payment_option = 'cash' OR customer_id IS NOT NULL
  )
);

DROP TRIGGER IF EXISTS trg_fulfillment_orders_updated_at ON public.fulfillment_orders;
CREATE TRIGGER trg_fulfillment_orders_updated_at
  BEFORE UPDATE ON public.fulfillment_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_fulfillment_orders_status_date
  ON public.fulfillment_orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fulfillment_orders_type_status
  ON public.fulfillment_orders (fulfillment_type, status);

CREATE INDEX IF NOT EXISTS idx_fulfillment_orders_customer
  ON public.fulfillment_orders (customer_id)
  WHERE customer_id IS NOT NULL;

ALTER TABLE public.fulfillment_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fulfillment_orders_select_policy ON public.fulfillment_orders;
CREATE POLICY fulfillment_orders_select_policy
  ON public.fulfillment_orders
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- RPC 1: Create Pending Delivery or Pickup Order (Does NOT deduct stock yet)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_fulfillment_order(
  p_idempotency_key UUID,
  p_fulfillment_type TEXT,
  p_payment_option TEXT,
  p_product_id UUID,
  p_quantity INTEGER,
  p_customer_id UUID DEFAULT NULL,
  p_customer_name TEXT DEFAULT NULL,
  p_due_date DATE DEFAULT NULL,
  p_delivery_address TEXT DEFAULT NULL,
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
  v_clean_type TEXT := lower(trim(COALESCE(p_fulfillment_type, '')));
  v_clean_payment TEXT := lower(trim(COALESCE(p_payment_option, '')));
  v_clean_customer_name TEXT := trim(COALESCE(p_customer_name, ''));
  v_existing_id UUID;
  v_customer public.customers%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_category_name TEXT;
  v_variant_label TEXT;
  v_initial_status TEXT;
  v_prefix TEXT;
  v_seq BIGINT;
  v_order_code TEXT;
  v_estimated_total NUMERIC(12,2);
  v_order_id UUID;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Submission token is required.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key::text));

  SELECT id INTO v_existing_id
  FROM public.fulfillment_orders
  WHERE idempotency_key = p_idempotency_key;

  IF v_existing_id IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate submission prevented: this fulfillment order already exists.';
  END IF;

  IF v_clean_type NOT IN ('delivery', 'pickup') THEN
    RAISE EXCEPTION 'Select a valid fulfillment type: Delivery or Pickup.';
  END IF;

  IF v_clean_payment NOT IN ('cash', 'utang') THEN
    RAISE EXCEPTION 'Select a valid payment option: Cash or Utang.';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero.';
  END IF;

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'Select a product.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id;

  IF NOT FOUND OR v_product.is_active = false THEN
    RAISE EXCEPTION 'Selected product was not found or is archived.';
  END IF;

  SELECT name INTO v_category_name
  FROM public.product_categories
  WHERE id = v_product.category_id;

  IF v_category_name IS NOT NULL AND v_category_name NOT IN ('Dispo', 'Battery', 'Pods') THEN
    RAISE EXCEPTION 'Only products in Dispo, Battery, or Pods categories can be scheduled here.';
  END IF;

  IF p_customer_id IS NOT NULL THEN
    SELECT * INTO v_customer
    FROM public.customers
    WHERE id = p_customer_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected customer was not found.';
    END IF;
    v_clean_customer_name := v_customer.name;
  ELSIF v_clean_payment = 'utang' THEN
    RAISE EXCEPTION 'Select an existing customer for Utang (credit) fulfillment orders.';
  END IF;

  IF v_clean_customer_name = '' THEN
    RAISE EXCEPTION 'Customer name is required.';
  END IF;

  SELECT COALESCE(timezone, 'Asia/Manila')
  INTO v_timezone
  FROM public.app_settings
  WHERE singleton_key = true;
  v_timezone := COALESCE(v_timezone, 'Asia/Manila');

  v_initial_status := CASE WHEN v_clean_type = 'delivery' THEN 'To Deliver' ELSE 'For Pickup' END;
  v_prefix := CASE WHEN v_clean_type = 'delivery' THEN 'DLV' ELSE 'PKP' END;
  v_seq := nextval('public.fulfillment_order_seq');
  v_order_code := format(
    '%s-%s-%s',
    v_prefix,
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

  v_estimated_total := ROUND(p_quantity * v_product.selling_price, 2);

  INSERT INTO public.fulfillment_orders (
    order_code,
    idempotency_key,
    customer_id,
    customer_name_snapshot,
    product_id,
    product_name_snapshot,
    variant_snapshot,
    quantity,
    unit_selling_price_snapshot,
    unit_cost_snapshot,
    estimated_total,
    fulfillment_type,
    payment_option,
    due_date,
    delivery_address,
    notes,
    status,
    created_by
  )
  VALUES (
    v_order_code,
    p_idempotency_key,
    p_customer_id,
    v_clean_customer_name,
    v_product.id,
    v_product.name,
    v_variant_label,
    p_quantity,
    v_product.selling_price,
    v_product.unit_cost,
    v_estimated_total,
    v_clean_type,
    v_clean_payment,
    CASE WHEN v_clean_payment = 'utang' THEN p_due_date ELSE NULL END,
    CASE WHEN v_clean_type = 'delivery' THEN NULLIF(trim(COALESCE(p_delivery_address, '')), '') ELSE NULL END,
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_initial_status,
    v_actor
  )
  RETURNING id INTO v_order_id;

  RETURN jsonb_build_object(
    'id', v_order_id,
    'order_code', v_order_code,
    'status', v_initial_status,
    'estimated_total', v_estimated_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_fulfillment_order(UUID, TEXT, TEXT, UUID, INTEGER, UUID, TEXT, DATE, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_fulfillment_order(UUID, TEXT, TEXT, UUID, INTEGER, UUID, TEXT, DATE, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- RPC 2: Complete Pending Fulfillment Order Atomically
--        - Validates stock & prevents duplicate fulfillment
--        - Deducts stock via rpc_create_sale_transaction_v2 (preserves ledger & lugi reset)
--        - Creates Cash sale OR Utang customer debt linked to sale_transaction_id
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_complete_fulfillment_order(
  p_order_id UUID,
  p_sale_idempotency_key UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_now TIMESTAMPTZ := now();
  v_order public.fulfillment_orders%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_completed_status TEXT;
  v_sale_result JSONB;
  v_sale_id UUID;
  v_sale_total NUMERIC(12,2);
  v_items_payload JSONB;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'Fulfillment order ID is required.';
  END IF;

  IF p_sale_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Fulfillment confirmation token is required.';
  END IF;

  SELECT * INTO v_order
  FROM public.fulfillment_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment order not found.';
  END IF;

  IF v_order.status IN ('Delivered', 'Picked Up') OR v_order.sale_transaction_id IS NOT NULL THEN
    RAISE EXCEPTION 'This fulfillment order has already been completed.';
  END IF;

  IF v_order.status = 'Cancelled' THEN
    RAISE EXCEPTION 'Cancelled fulfillment orders cannot be fulfilled.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = v_order.product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found.';
  END IF;

  IF v_product.available_qty < v_order.quantity THEN
    RAISE EXCEPTION 'Insufficient available stock for %: % available, % required.',
      v_product.name,
      v_product.available_qty,
      v_order.quantity;
  END IF;

  v_completed_status := CASE WHEN v_order.fulfillment_type = 'delivery' THEN 'Delivered' ELSE 'Picked Up' END;
  v_sale_total := ROUND(v_order.quantity * v_product.selling_price, 2);

  v_items_payload := jsonb_build_array(
    jsonb_build_object(
      'product_id', v_order.product_id,
      'quantity', v_order.quantity
    )
  );

  IF v_order.payment_option = 'cash' THEN
    v_sale_result := public.rpc_create_sale_transaction_v2(
      p_idempotency_key := p_sale_idempotency_key,
      p_payment_method := 'cash',
      p_items := v_items_payload,
      p_cash_received := v_sale_total,
      p_notes := COALESCE(v_order.notes, 'Fulfilled via ' || v_order.order_code),
      p_customer_id := v_order.customer_id,
      p_is_credit := false,
      p_initial_payment := NULL,
      p_due_date := NULL,
      p_fulfillment_type := v_order.fulfillment_type,
      p_delivery_address := v_order.delivery_address,
      p_fulfillment_notes := 'Order ' || v_order.order_code
    );
  ELSE
    v_sale_result := public.rpc_create_sale_transaction_v2(
      p_idempotency_key := p_sale_idempotency_key,
      p_payment_method := 'credit',
      p_items := v_items_payload,
      p_cash_received := NULL,
      p_notes := COALESCE(v_order.notes, 'Utang fulfilled via ' || v_order.order_code),
      p_customer_id := v_order.customer_id,
      p_is_credit := true,
      p_initial_payment := 0.00,
      p_due_date := v_order.due_date,
      p_fulfillment_type := v_order.fulfillment_type,
      p_delivery_address := v_order.delivery_address,
      p_fulfillment_notes := 'Order ' || v_order.order_code
    );
  END IF;

  v_sale_id := (v_sale_result->>'id')::UUID;

  UPDATE public.sales_transactions
  SET
    fulfillment_status = v_completed_status,
    fulfilled_at = v_now,
    customer_name_snapshot = COALESCE(customer_name_snapshot, v_order.customer_name_snapshot)
  WHERE id = v_sale_id;

  UPDATE public.fulfillment_orders
  SET
    status = v_completed_status,
    sale_transaction_id = v_sale_id,
    fulfilled_at = v_now
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'order_code', v_order.order_code,
    'status', v_completed_status,
    'sale_transaction_id', v_sale_id,
    'sale_total', v_sale_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_complete_fulfillment_order(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_complete_fulfillment_order(UUID, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- RPC 3: Cancel Pending Fulfillment Order (Zero stock/financial impact)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_cancel_fulfillment_order(
  p_order_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_now TIMESTAMPTZ := now();
  v_order public.fulfillment_orders%ROWTYPE;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  SELECT * INTO v_order
  FROM public.fulfillment_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment order not found.';
  END IF;

  IF v_order.status IN ('Delivered', 'Picked Up') OR v_order.sale_transaction_id IS NOT NULL THEN
    RAISE EXCEPTION 'Completed fulfillment orders cannot be cancelled.';
  END IF;

  IF v_order.status = 'Cancelled' THEN
    RAISE EXCEPTION 'This fulfillment order is already cancelled.';
  END IF;

  UPDATE public.fulfillment_orders
  SET
    status = 'Cancelled',
    cancelled_at = v_now
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'order_code', v_order.order_code,
    'status', 'Cancelled'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_cancel_fulfillment_order(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_fulfillment_order(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- Update rpc_get_business_performance_summary to include completed deliveries/pickups
-- and combine pending fulfillment_orders without double-counting linked sales.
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
    'pending_deliveries',
      (SELECT COUNT(*) FROM public.sales_transactions WHERE status = 'confirmed' AND fulfillment_type = 'delivery' AND fulfillment_status = 'To Deliver')
      + (SELECT COUNT(*) FROM public.fulfillment_orders WHERE fulfillment_type = 'delivery' AND status = 'To Deliver'),
    'pending_pickups',
      (SELECT COUNT(*) FROM public.sales_transactions WHERE status = 'confirmed' AND fulfillment_type = 'pickup' AND fulfillment_status = 'For Pickup')
      + (SELECT COUNT(*) FROM public.fulfillment_orders WHERE fulfillment_type = 'pickup' AND status = 'For Pickup'),
    'completed_deliveries',
      (SELECT COUNT(*) FROM public.sales_transactions WHERE status = 'confirmed' AND fulfillment_type = 'delivery' AND fulfillment_status = 'Delivered'),
    'completed_pickups',
      (SELECT COUNT(*) FROM public.sales_transactions WHERE status = 'confirmed' AND fulfillment_type = 'pickup' AND fulfillment_status = 'Picked Up')
  )
  INTO v_fulfillment_part;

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
