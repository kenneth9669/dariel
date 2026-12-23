-- =============================================================================
-- VAPESTOCK — Migration 0004: Financial Tracking & Business Management (Milestone 4)
-- Adds:
--   1. `public.customers` + `rpc_save_customer`
--   2. Utang / Credit & Fulfillment columns on `public.sales_transactions`
--   3. `public.customer_payments` + `rpc_record_utang_payment`
--   4. `public.rpc_create_sale_transaction_v2` (credit + delivery/pickup + cash-only)
--   5. `public.rpc_update_fulfillment_status`
--   6. `public.suppliers`, `public.purchases`, `public.purchase_items`
--      + `rpc_save_supplier`, `rpc_create_purchase`, `rpc_receive_purchase`
--   7. `public.rpc_get_business_performance_summary`
-- Preserves all existing Milestone 1-3 records and backwards-compatible RPCs.
-- =============================================================================

BEGIN;

-- Sequences for human-readable payment and purchase reference codes
CREATE SEQUENCE IF NOT EXISTS public.customer_payment_seq
  START WITH 1
  INCREMENT BY 1;

CREATE SEQUENCE IF NOT EXISTS public.purchase_order_seq
  START WITH 1
  INCREMENT BY 1;

CREATE SEQUENCE IF NOT EXISTS public.stock_loss_seq
  START WITH 1
  INCREMENT BY 1;

-- -----------------------------------------------------------------------------
-- 1. Customers (`public.customers`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL
    CONSTRAINT chk_customers_name CHECK (char_length(trim(name)) > 0),
  contact_number TEXT NULL,
  address TEXT NULL,
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.customers IS
  'Customer directory for credit (utang), delivery, pickup, and purchase history.';

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_customers_active_name
  ON public.customers (is_active, name);

CREATE INDEX IF NOT EXISTS idx_customers_search_trgm
  ON public.customers
  USING gin (
    (
      name || ' ' ||
      coalesce(contact_number, '') || ' ' ||
      coalesce(address, '')
    ) gin_trgm_ops
  );

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customers_select_policy ON public.customers;
CREATE POLICY customers_select_policy
  ON public.customers
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

-- -----------------------------------------------------------------------------
-- 2. Extend `public.sales_transactions` for Utang/Credit & Fulfillment
--    Safely preserves all existing Milestone 3 records.
-- -----------------------------------------------------------------------------
ALTER TABLE public.sales_transactions
  ADD COLUMN IF NOT EXISTS customer_id UUID NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS customer_name_snapshot TEXT NULL,
  ADD COLUMN IF NOT EXISTS is_credit BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS due_date DATE NULL,
  ADD COLUMN IF NOT EXISTS fulfillment_type TEXT NOT NULL DEFAULT 'walk_in',
  ADD COLUMN IF NOT EXISTS fulfillment_status TEXT NULL,
  ADD COLUMN IF NOT EXISTS delivery_address TEXT NULL,
  ADD COLUMN IF NOT EXISTS fulfillment_notes TEXT NULL,
  ADD COLUMN IF NOT EXISTS fulfilled_at TIMESTAMPTZ NULL;

-- Backfill existing Milestone 3 fully-paid transactions so amount_paid = total_revenue
UPDATE public.sales_transactions
SET amount_paid = total_revenue
WHERE is_credit = false
  AND amount_paid = 0.00
  AND total_revenue > 0.00;

-- Replace M3/M4 payment_method, cash_tender, credit & fulfillment checks idempotently
ALTER TABLE public.sales_transactions
  DROP CONSTRAINT IF EXISTS chk_sales_transactions_payment_method,
  DROP CONSTRAINT IF EXISTS chk_sales_transactions_cash_tender,
  DROP CONSTRAINT IF EXISTS chk_sales_transactions_amount_paid,
  DROP CONSTRAINT IF EXISTS chk_sales_transactions_credit_customer,
  DROP CONSTRAINT IF EXISTS chk_sales_transactions_cash_tender_v2,
  DROP CONSTRAINT IF EXISTS chk_sales_transactions_fulfillment;

ALTER TABLE public.sales_transactions
  ADD CONSTRAINT chk_sales_transactions_payment_method CHECK (
    payment_method IN ('cash', 'gcash', 'other', 'credit')
  ),
  ADD CONSTRAINT chk_sales_transactions_amount_paid CHECK (
    amount_paid >= 0 AND amount_paid <= total_revenue
  ),
  ADD CONSTRAINT chk_sales_transactions_credit_customer CHECK (
    is_credit = false OR customer_id IS NOT NULL
  ),
  ADD CONSTRAINT chk_sales_transactions_cash_tender_v2 CHECK (
    (
      payment_method = 'cash'
      AND amount_paid > 0
      AND cash_received IS NOT NULL
      AND cash_received >= amount_paid
      AND change_given IS NOT NULL
      AND change_given = (cash_received - amount_paid)
    )
    OR (
      payment_method = 'cash'
      AND amount_paid = 0
      AND cash_received IS NULL
      AND change_given IS NULL
    )
    OR (
      payment_method IN ('gcash', 'other', 'credit')
      AND cash_received IS NULL
      AND change_given IS NULL
    )
  ),
  ADD CONSTRAINT chk_sales_transactions_fulfillment CHECK (
    (fulfillment_type = 'walk_in' AND fulfillment_status IS NULL)
    OR (fulfillment_type = 'delivery' AND fulfillment_status IN ('To Deliver', 'Delivered'))
    OR (fulfillment_type = 'pickup' AND fulfillment_status IN ('For Pickup', 'Picked Up'))
  );

CREATE INDEX IF NOT EXISTS idx_sales_transactions_customer
  ON public.sales_transactions (customer_id, transaction_date DESC)
  WHERE customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sales_transactions_open_credit
  ON public.sales_transactions (due_date, transaction_date DESC)
  WHERE status = 'confirmed' AND is_credit = true AND amount_paid < total_revenue;

CREATE INDEX IF NOT EXISTS idx_sales_transactions_fulfillment
  ON public.sales_transactions (fulfillment_type, fulfillment_status, transaction_date DESC)
  WHERE status = 'confirmed' AND fulfillment_type IN ('delivery', 'pickup');

-- -----------------------------------------------------------------------------
-- 3. Customer Payments (`public.customer_payments`)
--    Append-only traceable payment history for initial credit downpayments and
--    subsequent utang collections. Never modifies sales revenue or stock.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_code TEXT NOT NULL
    CONSTRAINT uq_customer_payments_code UNIQUE
    CONSTRAINT chk_customer_payments_code CHECK (char_length(trim(payment_code)) > 0),
  idempotency_key UUID NOT NULL
    CONSTRAINT uq_customer_payments_idempotency UNIQUE,
  transaction_id UUID NOT NULL REFERENCES public.sales_transactions(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  payment_kind TEXT NOT NULL
    CONSTRAINT chk_customer_payments_kind CHECK (
      payment_kind IN ('initial_payment', 'utang_collection')
    ),
  amount NUMERIC(12,2) NOT NULL
    CONSTRAINT chk_customer_payments_amount CHECK (amount > 0),
  payment_method TEXT NOT NULL
    CONSTRAINT chk_customer_payments_method CHECK (
      payment_method IN ('cash', 'gcash', 'other')
    ),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes TEXT NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.customer_payments IS
  'Append-only customer payment ledger for credit downpayments and utang collections.';

CREATE INDEX IF NOT EXISTS idx_customer_payments_tx
  ON public.customer_payments (transaction_id, paid_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_payments_customer
  ON public.customer_payments (customer_id, paid_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_payments_kind_date
  ON public.customer_payments (payment_kind, paid_at DESC);

ALTER TABLE public.customer_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customer_payments_select_policy ON public.customer_payments;
CREATE POLICY customer_payments_select_policy
  ON public.customer_payments
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

-- -----------------------------------------------------------------------------
-- 4. Suppliers (`public.suppliers`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL
    CONSTRAINT chk_suppliers_name CHECK (char_length(trim(name)) > 0),
  contact_person TEXT NULL,
  contact_number TEXT NULL,
  address TEXT NULL,
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.suppliers IS
  'Supplier directory for restock purchases and procurement history.';

DROP TRIGGER IF EXISTS trg_suppliers_updated_at ON public.suppliers;
CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON public.suppliers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_suppliers_active_name
  ON public.suppliers (is_active, name);

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS suppliers_select_policy ON public.suppliers;
CREATE POLICY suppliers_select_policy
  ON public.suppliers
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

-- -----------------------------------------------------------------------------
-- 5. Purchases (`public.purchases`) & Purchase Items (`public.purchase_items`)
--    Inventory increases ONLY when received via `rpc_receive_purchase` or
--    `rpc_create_purchase(..., p_receive_immediately = true)`.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_code TEXT NOT NULL
    CONSTRAINT uq_purchases_code UNIQUE
    CONSTRAINT chk_purchases_code CHECK (char_length(trim(purchase_code)) > 0),
  idempotency_key UUID NOT NULL
    CONSTRAINT uq_purchases_idempotency UNIQUE,
  supplier_id UUID NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  supplier_name_snapshot TEXT NULL,
  status TEXT NOT NULL DEFAULT 'ordered'
    CONSTRAINT chk_purchases_status CHECK (
      status IN ('ordered', 'received', 'cancelled')
    ),
  purchase_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_at TIMESTAMPTZ NULL,
  received_idempotency_key UUID NULL
    CONSTRAINT uq_purchases_received_idempotency UNIQUE,
  total_cost NUMERIC(12,2) NOT NULL
    CONSTRAINT chk_purchases_total_cost CHECK (total_cost >= 0),
  item_count INTEGER NOT NULL
    CONSTRAINT chk_purchases_item_count CHECK (item_count > 0),
  total_quantity INTEGER NOT NULL
    CONSTRAINT chk_purchases_total_qty CHECK (total_quantity > 0),
  items_summary TEXT NOT NULL
    CONSTRAINT chk_purchases_items_summary CHECK (char_length(trim(items_summary)) > 0),
  notes TEXT NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_purchases_received_ts CHECK (
    status <> 'received' OR received_at IS NOT NULL
  )
);

COMMENT ON TABLE public.purchases IS
  'Supplier purchase orders; stock is added to inventory ledger strictly upon confirmed receipt.';

DROP TRIGGER IF EXISTS trg_purchases_updated_at ON public.purchases;
CREATE TRIGGER trg_purchases_updated_at
  BEFORE UPDATE ON public.purchases
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_purchases_status_date
  ON public.purchases (status, purchase_date DESC);

CREATE INDEX IF NOT EXISTS idx_purchases_supplier
  ON public.purchases (supplier_id, purchase_date DESC)
  WHERE supplier_id IS NOT NULL;

ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS purchases_select_policy ON public.purchases;
CREATE POLICY purchases_select_policy
  ON public.purchases
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

CREATE TABLE IF NOT EXISTS public.purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES public.purchases(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL
    CONSTRAINT chk_purchase_items_name CHECK (char_length(trim(product_name_snapshot)) > 0),
  variant_snapshot TEXT NULL,
  quantity INTEGER NOT NULL
    CONSTRAINT chk_purchase_items_qty CHECK (quantity > 0),
  unit_cost NUMERIC(12,2) NOT NULL
    CONSTRAINT chk_purchase_items_unit_cost CHECK (unit_cost >= 0),
  line_total NUMERIC(12,2) GENERATED ALWAYS AS (ROUND(quantity * unit_cost, 2)) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_purchase_items_purchase_product UNIQUE (purchase_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase
  ON public.purchase_items (purchase_id);

CREATE INDEX IF NOT EXISTS idx_purchase_items_product
  ON public.purchase_items (product_id);

ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS purchase_items_select_policy ON public.purchase_items;
CREATE POLICY purchase_items_select_policy
  ON public.purchase_items
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

-- -----------------------------------------------------------------------------
-- 6. RPC: Save Customer (`public.rpc_save_customer`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_save_customer(
  p_customer_id UUID DEFAULT NULL,
  p_name TEXT DEFAULT '',
  p_contact_number TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT true
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_name TEXT := trim(COALESCE(p_name, ''));
  v_contact TEXT := NULLIF(trim(COALESCE(p_contact_number, '')), '');
  v_address TEXT := NULLIF(trim(COALESCE(p_address, '')), '');
  v_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
  v_saved_id UUID;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF char_length(v_name) = 0 THEN
    RAISE EXCEPTION 'Customer name is required.';
  END IF;

  IF p_customer_id IS NULL THEN
    INSERT INTO public.customers (name, contact_number, address, notes, is_active)
    VALUES (v_name, v_contact, v_address, v_notes, COALESCE(p_is_active, true))
    RETURNING id INTO v_saved_id;

    INSERT INTO public.activity_logs (actor_id, entity_type, entity_id, action, summary, metadata)
    VALUES (
      v_actor,
      'person',
      v_saved_id,
      'customer.created',
      format('Added customer "%s".', v_name),
      jsonb_build_object('name', v_name, 'contact_number', v_contact)
    );
  ELSE
    UPDATE public.customers
    SET
      name = v_name,
      contact_number = v_contact,
      address = v_address,
      notes = v_notes,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_customer_id
    RETURNING id INTO v_saved_id;

    IF v_saved_id IS NULL THEN
      RAISE EXCEPTION 'Customer not found.';
    END IF;

    INSERT INTO public.activity_logs (actor_id, entity_type, entity_id, action, summary, metadata)
    VALUES (
      v_actor,
      'person',
      v_saved_id,
      'customer.updated',
      format('Updated customer "%s".', v_name),
      jsonb_build_object('name', v_name, 'is_active', COALESCE(p_is_active, true))
    );
  END IF;

  RETURN v_saved_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_save_customer(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_save_customer(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. RPC: Create Sale Transaction v2 (`public.rpc_create_sale_transaction_v2`)
--    Supports Paid & Credit (Utang) sales, partial initial payments, customer
--    linking, optional due dates, and Walk-in / Delivery / Pickup fulfillment.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_sale_transaction_v2(
  p_idempotency_key UUID,
  p_payment_method TEXT,
  p_items JSONB,
  p_cash_received NUMERIC(12,2) DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_customer_id UUID DEFAULT NULL,
  p_is_credit BOOLEAN DEFAULT false,
  p_initial_payment NUMERIC(12,2) DEFAULT NULL,
  p_due_date DATE DEFAULT NULL,
  p_fulfillment_type TEXT DEFAULT 'delivery',
  p_delivery_address TEXT DEFAULT NULL,
  p_fulfillment_notes TEXT DEFAULT NULL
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
  v_clean_fulfillment TEXT := lower(trim(COALESCE(p_fulfillment_type, 'delivery')));
  v_clean_delivery_addr TEXT := NULLIF(trim(COALESCE(p_delivery_address, '')), '');
  v_clean_fulfillment_notes TEXT := NULLIF(trim(COALESCE(p_fulfillment_notes, '')), '');
  v_is_credit BOOLEAN := COALESCE(p_is_credit, false);
  v_customer public.customers%ROWTYPE;
  v_customer_name TEXT := NULL;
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
  v_amount_paid NUMERIC(12,2);
  v_cash_received NUMERIC(12,2) := NULL;
  v_change_given NUMERIC(12,2) := NULL;
  v_fulfillment_status TEXT := NULL;
  v_seq BIGINT;
  v_pay_seq BIGINT;
  v_tx_code TEXT;
  v_pay_code TEXT;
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

  PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key::text));

  SELECT id INTO v_existing_id
  FROM public.sales_transactions
  WHERE idempotency_key = p_idempotency_key;

  IF v_existing_id IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate submission prevented: this sale has already been recorded.';
  END IF;

  IF v_clean_fulfillment NOT IN ('delivery', 'pickup') THEN
    RAISE EXCEPTION 'Select a valid fulfillment type (Delivery or Pickup).';
  END IF;

  IF v_clean_fulfillment = 'delivery' THEN
    v_fulfillment_status := 'To Deliver';
  ELSIF v_clean_fulfillment = 'pickup' THEN
    v_fulfillment_status := 'For Pickup';
  END IF;

  IF p_customer_id IS NOT NULL THEN
    SELECT * INTO v_customer
    FROM public.customers
    WHERE id = p_customer_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected customer was not found.';
    END IF;

    v_customer_name := v_customer.name;
    IF v_clean_fulfillment = 'delivery' AND v_clean_delivery_addr IS NULL THEN
      v_clean_delivery_addr := v_customer.address;
    END IF;
  END IF;

  IF v_is_credit AND p_customer_id IS NULL THEN
    RAISE EXCEPTION 'A customer must be selected for credit (utang) transactions.';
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

  -- Lock products in deterministic UUID order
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

  -- Payment & Credit Validation
  IF v_is_credit THEN
    v_amount_paid := ROUND(COALESCE(p_initial_payment, 0.00), 2);
    IF v_amount_paid < 0 THEN
      RAISE EXCEPTION 'Initial payment cannot be negative.';
    END IF;
    IF v_amount_paid > v_total_revenue THEN
      RAISE EXCEPTION 'Initial payment (%) cannot exceed transaction total (%).',
        v_amount_paid,
        v_total_revenue;
    END IF;

    IF v_amount_paid = 0 THEN
      IF v_clean_method = '' OR v_clean_method NOT IN ('cash', 'credit') THEN
        v_clean_method := 'credit';
      END IF;
      v_clean_method := 'credit';
    ELSE
      IF v_clean_method <> 'cash' THEN
        RAISE EXCEPTION 'Only Cash payments are accepted for the initial payment.';
      END IF;
    END IF;
  ELSE
    IF v_clean_method <> 'cash' THEN
      RAISE EXCEPTION 'Only Cash payments are accepted.';
    END IF;
    v_amount_paid := v_total_revenue;
  END IF;

  IF v_clean_method = 'cash' AND v_amount_paid > 0 THEN
    IF p_cash_received IS NULL THEN
      RAISE EXCEPTION 'Enter the cash amount received from the customer.';
    END IF;

    v_cash_received := ROUND(p_cash_received, 2);

    IF v_cash_received < v_amount_paid THEN
      RAISE EXCEPTION 'Cash received (%) is less than the amount due now (%).',
        v_cash_received,
        v_amount_paid;
    END IF;

    v_change_given := v_cash_received - v_amount_paid;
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
    customer_id,
    customer_name_snapshot,
    is_credit,
    amount_paid,
    due_date,
    fulfillment_type,
    fulfillment_status,
    delivery_address,
    fulfillment_notes,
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
    p_customer_id,
    v_customer_name,
    v_is_credit,
    v_amount_paid,
    CASE WHEN v_is_credit THEN p_due_date ELSE NULL END,
    v_clean_fulfillment,
    v_fulfillment_status,
    v_clean_delivery_addr,
    v_clean_fulfillment_notes,
    v_actor
  )
  RETURNING id INTO v_tx_id;

  -- Record initial payment in customer_payments if customer is linked and upfront > 0
  IF p_customer_id IS NOT NULL AND v_amount_paid > 0 THEN
    v_pay_seq := nextval('public.customer_payment_seq');
    v_pay_code := format(
      'PAY-%s-%s',
      to_char(v_now AT TIME ZONE v_timezone, 'YYYYMMDD'),
      lpad(v_pay_seq::text, GREATEST(4, length(v_pay_seq::text)), '0')
    );

    INSERT INTO public.customer_payments (
      payment_code,
      idempotency_key,
      transaction_id,
      customer_id,
      payment_kind,
      amount,
      payment_method,
      paid_at,
      notes,
      created_by
    )
    VALUES (
      v_pay_code,
      p_idempotency_key,
      v_tx_id,
      p_customer_id,
      'initial_payment',
      v_amount_paid,
      v_clean_method,
      v_now,
      CASE
        WHEN v_is_credit THEN 'Initial payment on credit sale'
        ELSE 'Full payment at sale'
      END,
      v_actor
    );
  END IF;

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
    CASE WHEN v_is_credit THEN 'sale.credit_confirmed' ELSE 'sale.confirmed' END,
    format(
      'Recorded %s %s (%s units, %s) — Total: %s, Paid: %s.',
      CASE WHEN v_is_credit THEN 'credit sale' ELSE 'sale' END,
      v_tx_code,
      v_total_quantity,
      upper(v_clean_method),
      v_total_revenue,
      v_amount_paid
    ),
    jsonb_build_object(
      'transaction_code', v_tx_code,
      'is_credit', v_is_credit,
      'customer_id', p_customer_id,
      'payment_method', v_clean_method,
      'total_revenue', v_total_revenue,
      'amount_paid', v_amount_paid,
      'remaining_balance', (v_total_revenue - v_amount_paid),
      'fulfillment_type', v_clean_fulfillment,
      'fulfillment_status', v_fulfillment_status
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
    'items_summary', v_items_summary,
    'customer_id', p_customer_id,
    'customer_name_snapshot', v_customer_name,
    'is_credit', v_is_credit,
    'amount_paid', v_amount_paid,
    'remaining_balance', (v_total_revenue - v_amount_paid),
    'due_date', CASE WHEN v_is_credit THEN p_due_date ELSE NULL END,
    'fulfillment_type', v_clean_fulfillment,
    'fulfillment_status', v_fulfillment_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_sale_transaction_v2(
  UUID, TEXT, JSONB, NUMERIC, TEXT, UUID, BOOLEAN, NUMERIC, DATE, TEXT, TEXT, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_sale_transaction_v2(
  UUID, TEXT, JSONB, NUMERIC, TEXT, UUID, BOOLEAN, NUMERIC, DATE, TEXT, TEXT, TEXT
) TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. RPC: Record Utang Payment (`public.rpc_record_utang_payment`)
--    - Enforces idempotency lock against duplicate submissions
--    - Prevents overpayment (`p_amount <= total_revenue - amount_paid`)
--    - Never alters sales revenue or inventory stock
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_record_utang_payment(
  p_idempotency_key UUID,
  p_transaction_id UUID,
  p_amount NUMERIC(12,2),
  p_payment_method TEXT,
  p_paid_at TIMESTAMPTZ DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_now TIMESTAMPTZ := COALESCE(p_paid_at, now());
  v_timezone TEXT;
  v_clean_method TEXT := lower(trim(COALESCE(p_payment_method, '')));
  v_clean_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
  v_existing_payment_id UUID;
  v_tx public.sales_transactions%ROWTYPE;
  v_remaining NUMERIC(12,2);
  v_pay_amount NUMERIC(12,2);
  v_new_paid NUMERIC(12,2);
  v_new_remaining NUMERIC(12,2);
  v_pay_seq BIGINT;
  v_pay_code TEXT;
  v_pay_id UUID;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Payment idempotency key is required.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key::text));

  SELECT id INTO v_existing_payment_id
  FROM public.customer_payments
  WHERE idempotency_key = p_idempotency_key;

  IF v_existing_payment_id IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate payment prevented: this payment has already been recorded.';
  END IF;

  IF p_transaction_id IS NULL THEN
    RAISE EXCEPTION 'Select a credit transaction to settle.';
  END IF;

  IF v_clean_method <> 'cash' THEN
    RAISE EXCEPTION 'Only Cash payments are accepted.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  v_pay_amount := ROUND(p_amount, 2);

  SELECT * INTO v_tx
  FROM public.sales_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found.';
  END IF;

  IF v_tx.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Payments cannot be recorded on cancelled or reversed transactions.';
  END IF;

  IF v_tx.customer_id IS NULL THEN
    RAISE EXCEPTION 'Transaction has no linked customer for utang collection.';
  END IF;

  v_remaining := v_tx.total_revenue - v_tx.amount_paid;
  IF v_remaining <= 0 THEN
    RAISE EXCEPTION 'Transaction % is already fully paid.', v_tx.transaction_code;
  END IF;

  IF v_pay_amount > v_remaining THEN
    RAISE EXCEPTION 'Overpayment prevented: payment (%) exceeds remaining balance (%).',
      v_pay_amount,
      v_remaining;
  END IF;

  SELECT COALESCE(timezone, 'Asia/Manila')
  INTO v_timezone
  FROM public.app_settings
  WHERE singleton_key = true;

  v_timezone := COALESCE(v_timezone, 'Asia/Manila');

  v_pay_seq := nextval('public.customer_payment_seq');
  v_pay_code := format(
    'PAY-%s-%s',
    to_char(v_now AT TIME ZONE v_timezone, 'YYYYMMDD'),
    lpad(v_pay_seq::text, GREATEST(4, length(v_pay_seq::text)), '0')
  );

  INSERT INTO public.customer_payments (
    payment_code,
    idempotency_key,
    transaction_id,
    customer_id,
    payment_kind,
    amount,
    payment_method,
    paid_at,
    notes,
    created_by
  )
  VALUES (
    v_pay_code,
    p_idempotency_key,
    v_tx.id,
    v_tx.customer_id,
    'utang_collection',
    v_pay_amount,
    v_clean_method,
    v_now,
    v_clean_notes,
    v_actor
  )
  RETURNING id INTO v_pay_id;

  v_new_paid := v_tx.amount_paid + v_pay_amount;
  v_new_remaining := v_tx.total_revenue - v_new_paid;

  UPDATE public.sales_transactions
  SET amount_paid = v_new_paid
  WHERE id = v_tx.id;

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
    'payment',
    v_pay_id,
    'payment.collected',
    format(
      'Collected %s (%s) on %s — Remaining balance: %s.',
      v_pay_amount,
      upper(v_clean_method),
      v_tx.transaction_code,
      v_new_remaining
    ),
    jsonb_build_object(
      'payment_code', v_pay_code,
      'transaction_id', v_tx.id,
      'transaction_code', v_tx.transaction_code,
      'customer_id', v_tx.customer_id,
      'amount', v_pay_amount,
      'payment_method', v_clean_method,
      'remaining_balance', v_new_remaining
    )
  );

  RETURN jsonb_build_object(
    'id', v_pay_id,
    'payment_code', v_pay_code,
    'transaction_id', v_tx.id,
    'amount', v_pay_amount,
    'amount_paid_total', v_new_paid,
    'remaining_balance', v_new_remaining,
    'paid_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_utang_payment(UUID, UUID, NUMERIC, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_record_utang_payment(UUID, UUID, NUMERIC, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. RPC: Update Fulfillment Status (`public.rpc_update_fulfillment_status`)
--    Independent of payment status and never modifies stock or revenue.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_update_fulfillment_status(
  p_transaction_id UUID,
  p_new_status TEXT,
  p_delivery_address TEXT DEFAULT NULL,
  p_fulfillment_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_now TIMESTAMPTZ := now();
  v_tx public.sales_transactions%ROWTYPE;
  v_clean_status TEXT := trim(COALESCE(p_new_status, ''));
  v_clean_address TEXT := NULLIF(trim(COALESCE(p_delivery_address, '')), '');
  v_clean_notes TEXT := NULLIF(trim(COALESCE(p_fulfillment_notes, '')), '');
  v_fulfilled_at TIMESTAMPTZ;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF p_transaction_id IS NULL THEN
    RAISE EXCEPTION 'Transaction ID is required.';
  END IF;

  SELECT * INTO v_tx
  FROM public.sales_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found.';
  END IF;

  IF v_tx.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Cannot update fulfillment on cancelled or reversed transactions.';
  END IF;

  IF v_tx.fulfillment_type = 'walk_in' THEN
    RAISE EXCEPTION 'Walk-in transactions do not use delivery or pickup fulfillment tracking.';
  END IF;

  IF v_tx.fulfillment_type = 'delivery' AND v_clean_status NOT IN ('To Deliver', 'Delivered') THEN
    RAISE EXCEPTION 'Invalid delivery status "%".', v_clean_status;
  END IF;

  IF v_tx.fulfillment_type = 'pickup' AND v_clean_status NOT IN ('For Pickup', 'Picked Up') THEN
    RAISE EXCEPTION 'Invalid pickup status "%".', v_clean_status;
  END IF;

  IF v_clean_status IN ('Delivered', 'Picked Up') THEN
    v_fulfilled_at := COALESCE(v_tx.fulfilled_at, v_now);
  ELSE
    v_fulfilled_at := NULL;
  END IF;

  UPDATE public.sales_transactions
  SET
    fulfillment_status = v_clean_status,
    fulfilled_at = v_fulfilled_at,
    delivery_address = COALESCE(v_clean_address, delivery_address),
    fulfillment_notes = COALESCE(v_clean_notes, fulfillment_notes)
  WHERE id = v_tx.id;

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
    'fulfillment',
    v_tx.id,
    'fulfillment.updated',
    format('Updated %s fulfillment status to "%s".', v_tx.transaction_code, v_clean_status),
    jsonb_build_object(
      'transaction_code', v_tx.transaction_code,
      'fulfillment_type', v_tx.fulfillment_type,
      'previous_status', v_tx.fulfillment_status,
      'new_status', v_clean_status
    )
  );

  RETURN jsonb_build_object(
    'id', v_tx.id,
    'fulfillment_type', v_tx.fulfillment_type,
    'fulfillment_status', v_clean_status,
    'fulfilled_at', v_fulfilled_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_update_fulfillment_status(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_fulfillment_status(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 10. RPCs: Suppliers & Purchases (`rpc_save_supplier`, `rpc_create_purchase`,
--     `rpc_receive_purchase`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_save_supplier(
  p_supplier_id UUID DEFAULT NULL,
  p_name TEXT DEFAULT '',
  p_contact_person TEXT DEFAULT NULL,
  p_contact_number TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT true
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_name TEXT := trim(COALESCE(p_name, ''));
  v_person TEXT := NULLIF(trim(COALESCE(p_contact_person, '')), '');
  v_phone TEXT := NULLIF(trim(COALESCE(p_contact_number, '')), '');
  v_address TEXT := NULLIF(trim(COALESCE(p_address, '')), '');
  v_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
  v_saved_id UUID;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF char_length(v_name) = 0 THEN
    RAISE EXCEPTION 'Supplier name is required.';
  END IF;

  IF p_supplier_id IS NULL THEN
    INSERT INTO public.suppliers (
      name, contact_person, contact_number, address, notes, is_active
    )
    VALUES (
      v_name, v_person, v_phone, v_address, v_notes, COALESCE(p_is_active, true)
    )
    RETURNING id INTO v_saved_id;

    INSERT INTO public.activity_logs (actor_id, entity_type, entity_id, action, summary, metadata)
    VALUES (
      v_actor,
      'person',
      v_saved_id,
      'supplier.created',
      format('Added supplier "%s".', v_name),
      jsonb_build_object('name', v_name, 'contact_number', v_phone)
    );
  ELSE
    UPDATE public.suppliers
    SET
      name = v_name,
      contact_person = v_person,
      contact_number = v_phone,
      address = v_address,
      notes = v_notes,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_supplier_id
    RETURNING id INTO v_saved_id;

    IF v_saved_id IS NULL THEN
      RAISE EXCEPTION 'Supplier not found.';
    END IF;

    INSERT INTO public.activity_logs (actor_id, entity_type, entity_id, action, summary, metadata)
    VALUES (
      v_actor,
      'person',
      v_saved_id,
      'supplier.updated',
      format('Updated supplier "%s".', v_name),
      jsonb_build_object('name', v_name, 'is_active', COALESCE(p_is_active, true))
    );
  END IF;

  RETURN v_saved_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_save_supplier(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_save_supplier(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_receive_purchase(
  p_purchase_id UUID,
  p_idempotency_key UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_now TIMESTAMPTZ := now();
  v_purchase public.purchases%ROWTYPE;
  v_item RECORD;
  v_product public.products%ROWTYPE;
  v_new_on_hand INTEGER;
  v_new_unit_cost NUMERIC(12,2);
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF p_purchase_id IS NULL THEN
    RAISE EXCEPTION 'Purchase ID is required.';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Receive idempotency key is required.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key::text));

  IF EXISTS (
    SELECT 1 FROM public.purchases WHERE received_idempotency_key = p_idempotency_key
  ) THEN
    RAISE EXCEPTION 'Duplicate receive prevented: this stock receipt has already been processed.';
  END IF;

  SELECT * INTO v_purchase
  FROM public.purchases
  WHERE id = p_purchase_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase order not found.';
  END IF;

  IF v_purchase.status = 'received' THEN
    RAISE EXCEPTION 'Purchase % has already been received.', v_purchase.purchase_code;
  END IF;

  IF v_purchase.status <> 'ordered' THEN
    RAISE EXCEPTION 'Only ordered purchases can be received (current status: %).', v_purchase.status;
  END IF;

  -- Lock products in deterministic UUID order, update MWAC unit_cost, increment stock, log stock_in
  FOR v_item IN
    SELECT pi.*
    FROM public.purchase_items pi
    WHERE pi.purchase_id = v_purchase.id
    ORDER BY pi.product_id ASC
  LOOP
    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_item.product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product referenced in purchase was not found.';
    END IF;

    IF v_product.on_hand_qty = 0 OR v_product.unit_cost IS NULL THEN
      v_new_unit_cost := ROUND(v_item.unit_cost, 2);
    ELSE
      v_new_unit_cost := ROUND(
        (
          (v_product.on_hand_qty * v_product.unit_cost) +
          (v_item.quantity * v_item.unit_cost)
        ) / (v_product.on_hand_qty + v_item.quantity),
        2
      );
    END IF;

    v_new_on_hand := v_product.on_hand_qty + v_item.quantity;

    UPDATE public.products
    SET
      on_hand_qty = v_new_on_hand,
      unit_cost = v_new_unit_cost
    WHERE id = v_product.id;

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
      v_product.id,
      'stock_in',
      v_item.quantity,
      0,
      v_new_on_hand,
      v_product.reserved_qty,
      ROUND(v_item.unit_cost, 2),
      'purchase',
      v_purchase.id,
      format('Purchase receipt %s', v_purchase.purchase_code),
      v_actor
    );
  END LOOP;

  UPDATE public.purchases
  SET
    status = 'received',
    received_at = v_now,
    received_idempotency_key = p_idempotency_key
  WHERE id = v_purchase.id;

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
    'purchase',
    v_purchase.id,
    'purchase.received',
    format(
      'Received purchase %s (%s units) — Total cost: %s.',
      v_purchase.purchase_code,
      v_purchase.total_quantity,
      v_purchase.total_cost
    ),
    jsonb_build_object(
      'purchase_code', v_purchase.purchase_code,
      'total_cost', v_purchase.total_cost,
      'total_quantity', v_purchase.total_quantity
    )
  );

  RETURN jsonb_build_object(
    'id', v_purchase.id,
    'purchase_code', v_purchase.purchase_code,
    'status', 'received',
    'received_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_receive_purchase(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_receive_purchase(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_create_purchase(
  p_idempotency_key UUID,
  p_supplier_id UUID DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::jsonb,
  p_receive_immediately BOOLEAN DEFAULT false,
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
  v_clean_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
  v_existing_id UUID;
  v_supplier public.suppliers%ROWTYPE;
  v_supplier_name TEXT := NULL;
  v_item_row RECORD;
  v_product public.products%ROWTYPE;
  v_resolved_items JSONB := '[]'::jsonb;
  v_resolved_entry JSONB;
  v_variant_label TEXT;
  v_line_total NUMERIC(12,2);
  v_total_cost NUMERIC(12,2) := 0.00;
  v_item_count INTEGER := 0;
  v_total_quantity INTEGER := 0;
  v_summary_parts TEXT[] := ARRAY[]::TEXT[];
  v_items_summary TEXT;
  v_seq BIGINT;
  v_purchase_code TEXT;
  v_purchase_id UUID;
  v_receive_result JSONB := NULL;
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Purchase idempotency key is required.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key::text));

  SELECT id INTO v_existing_id
  FROM public.purchases
  WHERE idempotency_key = p_idempotency_key;

  IF v_existing_id IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate submission prevented: this purchase has already been recorded.';
  END IF;

  IF p_supplier_id IS NOT NULL THEN
    SELECT * INTO v_supplier
    FROM public.suppliers
    WHERE id = p_supplier_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected supplier was not found.';
    END IF;
    v_supplier_name := v_supplier.name;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one product to record a purchase.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_items) AS elem
    WHERE (elem ->> 'product_id') IS NULL
       OR trim(elem ->> 'product_id') = ''
       OR (elem ->> 'quantity') IS NULL
       OR (elem ->> 'quantity') !~ '^[0-9]+$'
       OR (elem ->> 'quantity')::integer <= 0
       OR (elem ->> 'unit_cost') IS NULL
       OR (elem ->> 'unit_cost')::numeric < 0
  ) THEN
    RAISE EXCEPTION 'Each purchase item must specify a valid product, positive quantity, and non-negative unit cost.';
  END IF;

  SELECT COALESCE(timezone, 'Asia/Manila')
  INTO v_timezone
  FROM public.app_settings
  WHERE singleton_key = true;

  v_timezone := COALESCE(v_timezone, 'Asia/Manila');

  -- Validate products in deterministic order (note: last unit_cost wins if duplicated, or consolidate weighted)
  FOR v_item_row IN
    SELECT
      (elem ->> 'product_id')::uuid AS product_id,
      SUM((elem ->> 'quantity')::integer)::integer AS quantity,
      ROUND(
        SUM((elem ->> 'quantity')::integer * (elem ->> 'unit_cost')::numeric)
        / SUM((elem ->> 'quantity')::integer),
        2
      ) AS unit_cost
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY (elem ->> 'product_id')::uuid
    ORDER BY (elem ->> 'product_id')::uuid ASC
  LOOP
    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_item_row.product_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected product was not found in the catalog.';
    END IF;

    v_line_total := ROUND(v_item_row.quantity * v_item_row.unit_cost, 2);
    v_total_cost := v_total_cost + v_line_total;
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
      format('%s x%s', v_product.name, v_item_row.quantity)
    );

    v_resolved_items := v_resolved_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'product_name', v_product.name,
        'variant', v_variant_label,
        'quantity', v_item_row.quantity,
        'unit_cost', v_item_row.unit_cost
      )
    );
  END LOOP;

  v_items_summary := array_to_string(v_summary_parts, ', ');
  v_seq := nextval('public.purchase_order_seq');
  v_purchase_code := format(
    'PUR-%s-%s',
    to_char(v_now AT TIME ZONE v_timezone, 'YYYYMMDD'),
    lpad(v_seq::text, GREATEST(4, length(v_seq::text)), '0')
  );

  INSERT INTO public.purchases (
    purchase_code,
    idempotency_key,
    supplier_id,
    supplier_name_snapshot,
    status,
    purchase_date,
    total_cost,
    item_count,
    total_quantity,
    items_summary,
    notes,
    created_by
  )
  VALUES (
    v_purchase_code,
    p_idempotency_key,
    p_supplier_id,
    v_supplier_name,
    'ordered',
    v_now,
    v_total_cost,
    v_item_count,
    v_total_quantity,
    v_items_summary,
    v_clean_notes,
    v_actor
  )
  RETURNING id INTO v_purchase_id;

  FOR v_resolved_entry IN
    SELECT value FROM jsonb_array_elements(v_resolved_items)
  LOOP
    INSERT INTO public.purchase_items (
      purchase_id,
      product_id,
      product_name_snapshot,
      variant_snapshot,
      quantity,
      unit_cost
    )
    VALUES (
      v_purchase_id,
      (v_resolved_entry ->> 'product_id')::uuid,
      v_resolved_entry ->> 'product_name',
      v_resolved_entry ->> 'variant',
      (v_resolved_entry ->> 'quantity')::integer,
      (v_resolved_entry ->> 'unit_cost')::numeric(12,2)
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
    'purchase',
    v_purchase_id,
    'purchase.created',
    format('Recorded purchase %s (%s units) — Cost: %s.', v_purchase_code, v_total_quantity, v_total_cost),
    jsonb_build_object(
      'purchase_code', v_purchase_code,
      'supplier_id', p_supplier_id,
      'total_cost', v_total_cost,
      'receive_immediately', COALESCE(p_receive_immediately, false)
    )
  );

  IF COALESCE(p_receive_immediately, false) THEN
    v_receive_result := public.rpc_receive_purchase(v_purchase_id, p_idempotency_key);
  END IF;

  RETURN jsonb_build_object(
    'id', v_purchase_id,
    'purchase_code', v_purchase_code,
    'status', CASE WHEN COALESCE(p_receive_immediately, false) THEN 'received' ELSE 'ordered' END,
    'total_cost', v_total_cost,
    'total_quantity', v_total_quantity,
    'items_summary', v_items_summary,
    'received_at', CASE WHEN v_receive_result IS NOT NULL THEN v_receive_result ->> 'received_at' ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_purchase(UUID, UUID, JSONB, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_purchase(UUID, UUID, JSONB, BOOLEAN, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 10B. Stock Adjustments & Lugi Tracking (`public.stock_losses`)
--      Supports `damaged`, `expired`, `missing`, and `lost` deductions at
--      acquisition cost without double-counting against sold Gross Profit.
-- -----------------------------------------------------------------------------
ALTER TABLE public.stock_movements
  DROP CONSTRAINT IF EXISTS chk_stock_movements_type,
  DROP CONSTRAINT IF EXISTS chk_stock_movements_ref_type,
  DROP CONSTRAINT IF EXISTS chk_stock_movements_deltas_by_type,
  DROP CONSTRAINT IF EXISTS chk_stock_movements_reason;

ALTER TABLE public.stock_movements
  ADD CONSTRAINT chk_stock_movements_type CHECK (
    movement_type IN (
      'stock_in',
      'stock_out',
      'reservation_allocated',
      'reservation_released',
      'reversal_in',
      'reversal_out',
      'adjustment',
      'damaged',
      'expired',
      'missing',
      'lost'
    )
  ),
  ADD CONSTRAINT chk_stock_movements_ref_type CHECK (
    reference_type IN ('purchase', 'sale_transaction', 'stock_loss', 'manual')
  ),
  ADD CONSTRAINT chk_stock_movements_deltas_by_type CHECK (
    (movement_type IN ('stock_in', 'reversal_in') AND on_hand_delta > 0 AND reserved_delta = 0) OR
    (movement_type = 'stock_out' AND on_hand_delta < 0 AND (reserved_delta = 0 OR reserved_delta = on_hand_delta)) OR
    (movement_type = 'reservation_allocated' AND on_hand_delta = 0 AND reserved_delta > 0) OR
    (movement_type = 'reservation_released' AND on_hand_delta = 0 AND reserved_delta < 0) OR
    (movement_type IN ('reversal_out', 'damaged', 'expired', 'missing', 'lost') AND on_hand_delta < 0 AND reserved_delta = 0) OR
    (movement_type = 'adjustment' AND on_hand_delta <> 0 AND reserved_delta = 0)
  ),
  ADD CONSTRAINT chk_stock_movements_reason CHECK (
    (movement_type NOT IN ('adjustment', 'damaged', 'expired', 'missing', 'lost', 'reversal_in', 'reversal_out')) OR
    (reason IS NOT NULL AND char_length(trim(reason)) > 0)
  );

CREATE TABLE IF NOT EXISTS public.stock_losses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loss_code TEXT NOT NULL
    CONSTRAINT uq_stock_losses_code UNIQUE
    CONSTRAINT chk_stock_losses_code CHECK (char_length(trim(loss_code)) > 0),
  idempotency_key UUID NOT NULL
    CONSTRAINT uq_stock_losses_idempotency UNIQUE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL
    CONSTRAINT chk_stock_losses_name CHECK (char_length(trim(product_name_snapshot)) > 0),
  variant_snapshot TEXT NULL,
  loss_type TEXT NOT NULL
    CONSTRAINT chk_stock_losses_type CHECK (
      loss_type IN ('damaged', 'expired', 'missing', 'lost')
    ),
  quantity INTEGER NOT NULL
    CONSTRAINT chk_stock_losses_qty CHECK (quantity > 0),
  unit_cost_snapshot NUMERIC(12,2) NULL
    CONSTRAINT chk_stock_losses_unit_cost CHECK (
      unit_cost_snapshot IS NULL OR unit_cost_snapshot >= 0
    ),
  cost_recorded BOOLEAN NOT NULL DEFAULT true,
  loss_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00
    CONSTRAINT chk_stock_losses_amount CHECK (loss_amount >= 0),
  reason TEXT NOT NULL
    CONSTRAINT chk_stock_losses_reason CHECK (char_length(trim(reason)) > 0),
  stock_movement_id UUID NOT NULL REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  loss_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.stock_losses IS
  'Immutable inventory loss (lugi) ledger for damaged, expired, missing, and lost stock valued at acquisition cost.';

CREATE INDEX IF NOT EXISTS idx_stock_losses_date
  ON public.stock_losses (loss_date DESC);

CREATE INDEX IF NOT EXISTS idx_stock_losses_product
  ON public.stock_losses (product_id, loss_date DESC);

ALTER TABLE public.stock_losses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stock_losses_select_policy ON public.stock_losses;
CREATE POLICY stock_losses_select_policy
  ON public.stock_losses
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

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

  UPDATE public.products
  SET on_hand_qty = v_new_on_hand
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
    v_clean_type,
    -p_quantity,
    0,
    v_new_on_hand,
    v_product.reserved_qty,
    v_effective_cost,
    'stock_loss',
    v_loss_id,
    format('%s: %s', initcap(v_clean_type), v_clean_reason),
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
    'inventory',
    v_loss_id,
    'inventory.loss_' || v_clean_type,
    format(
      'Recorded %s loss %s (-%s units of "%s") — Loss value: %s.',
      v_clean_type,
      v_loss_code,
      p_quantity,
      v_product.name,
      CASE WHEN v_cost_recorded THEN v_loss_amount::text ELSE 'Cost Unset' END
    ),
    jsonb_build_object(
      'loss_code', v_loss_code,
      'product_id', p_product_id,
      'loss_type', v_clean_type,
      'quantity', p_quantity,
      'unit_cost_snapshot', v_effective_cost,
      'loss_amount', v_loss_amount,
      'cost_recorded', v_cost_recorded,
      'reason', v_clean_reason
    )
  );

  RETURN jsonb_build_object(
    'id', v_loss_id,
    'loss_code', v_loss_code,
    'loss_type', v_clean_type,
    'quantity', p_quantity,
    'loss_amount', v_loss_amount,
    'cost_recorded', v_cost_recorded,
    'on_hand_after', v_new_on_hand
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_stock_loss(UUID, UUID, TEXT, INTEGER, TEXT, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_record_stock_loss(UUID, UUID, TEXT, INTEGER, TEXT, NUMERIC) TO authenticated;

-- -----------------------------------------------------------------------------
-- 11. RPC: Consolidated Business Performance Summary (`rpc_get_business_performance_summary`)
--     Reuses sales data and combines utang, collections, fulfillment queues,
--     purchase costs, and costed inventory valuation in 1 round-trip.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_business_performance_summary(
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

  -- 1. Sales & Cost-Supported Gross Profit (Today + Month)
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

  -- 2. Point-in-time Outstanding & Overdue Utang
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

  -- 3. Utang Collections (Strictly separated from new sales revenue)
  SELECT jsonb_build_object(
    'collections_today', COALESCE(SUM(amount) FILTER (WHERE (paid_at AT TIME ZONE v_tz)::date = v_today), 0.00),
    'collections_month', COALESCE(SUM(amount), 0.00)
  )
  INTO v_collections_part
  FROM public.customer_payments
  WHERE payment_kind = 'utang_collection'
    AND paid_at >= v_month_start_utc;

  -- 4. Pending Fulfillment Queues
  SELECT jsonb_build_object(
    'pending_deliveries', COUNT(*) FILTER (WHERE fulfillment_type = 'delivery' AND fulfillment_status = 'To Deliver'),
    'pending_pickups', COUNT(*) FILTER (WHERE fulfillment_type = 'pickup' AND fulfillment_status = 'For Pickup')
  )
  INTO v_fulfillment_part
  FROM public.sales_transactions
  WHERE status = 'confirmed'
    AND fulfillment_type IN ('delivery', 'pickup');

  -- 5. Confirmed Purchase Costs
  SELECT jsonb_build_object(
    'purchase_costs_month', COALESCE(SUM(total_cost) FILTER (WHERE received_at >= v_month_start_utc), 0.00),
    'purchase_costs_all_time', COALESCE(SUM(total_cost), 0.00),
    'pending_purchases_count', (SELECT COUNT(*) FROM public.purchases WHERE status = 'ordered')
  )
  INTO v_purchases_part
  FROM public.purchases
  WHERE status = 'received';

  -- 6. Costed Inventory Valuation (Never treats missing unit_cost as zero)
  SELECT jsonb_build_object(
    'inventory_valuation', COALESCE(SUM(on_hand_qty * unit_cost) FILTER (WHERE unit_cost IS NOT NULL), 0.00),
    'costed_products_count', COUNT(*) FILTER (WHERE unit_cost IS NOT NULL),
    'active_products_count', COUNT(*)
  )
  INTO v_inventory_part
  FROM public.products
  WHERE is_active = true;

  -- 7. Stock Losses / Lugi (Damaged, Expired, Missing, Lost at Acquisition Cost)
  --    Tracked separately from Gross Profit (which only covers sold items) so
  --    losses are never double-counted.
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
