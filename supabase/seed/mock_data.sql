-- ============================================================================
-- VAPESTOCK — Optional Repeatable Mock Data Seed Script (PostgreSQL / PL/pgSQL)
-- ============================================================================
-- PURPOSE:
--   Populates realistic fictional data for visual demonstration and testing:
--   - 18 products across Dispo (8), Battery (4), and Pods (6)
--   - Multiple flavors, acquisition costs, selling prices, low-stock & 0-stock items
--   - 2 fictional suppliers & 2 received purchases
--   - 6 fictional customers
--   - 36 Cash sales + 8 Utang sales (44 total) across previous month & current month
--   - Unpaid, overdue, partially paid, and fully paid Utang balances + collections
--   - Delivery & Pickup orders (To Deliver, Delivered, For Pickup, Picked Up, Cancelled)
--   - 4 Stock Loss (Lugi) records (damaged, expired, missing, lost)
--   - 100% reconciled stock_movements ledger (0 drift)
--
-- SAFETY:
--   - Uses deterministic UUIDs (`99990000-0000-4000-8000-...`) so it NEVER
--     touches or overwrites real records and is safe to rerun.
--   - To remove ONLY this mock data, run `supabase/seed/remove_mock_data.sql`.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_admin_id UUID;
  v_now TIMESTAMPTZ := now();
  v_today DATE := (v_now AT TIME ZONE 'Asia/Manila')::date;
  v_cat_dispo UUID;
  v_cat_battery UUID;
  v_cat_pods UUID;

  v_sup_1 UUID := '99990000-0000-4000-8000-000000000101';
  v_sup_2 UUID := '99990000-0000-4000-8000-000000000102';
  v_po_1  UUID := '99990000-0000-4000-8000-000000000201';
  v_po_2  UUID := '99990000-0000-4000-8000-000000000202';

  v_p RECORD;
  v_tx_id UUID;
  v_item_id UUID;
  v_mov_id UUID;
  v_pay_id UUID;
  v_loss_id UUID;
  v_tx_date TIMESTAMPTZ;
  v_p_idx INTEGER;
  v_qty INTEGER;
  v_rev NUMERIC(12,2);
  v_cogs NUMERIC(12,2);
  v_gp NUMERIC(12,2);
  v_margin NUMERIC(6,2);
  v_cash_rec NUMERIC(12,2);
  v_change NUMERIC(12,2);
  v_ful_type TEXT;
  v_ful_status TEXT;
  v_fulfilled_at TIMESTAMPTZ;

  v_cust_ids UUID[] := ARRAY[
    '99990000-0000-4000-8000-000000000301'::UUID,
    '99990000-0000-4000-8000-000000000302'::UUID,
    '99990000-0000-4000-8000-000000000303'::UUID,
    '99990000-0000-4000-8000-000000000304'::UUID,
    '99990000-0000-4000-8000-000000000305'::UUID,
    '99990000-0000-4000-8000-000000000306'::UUID
  ];
  v_cust_names TEXT[] := ARRAY[
    'Marco Villanueva',
    'Carlo Mendoza',
    'Jessa Soriano',
    'Paolo Navarro',
    'Rico Bautista',
    'Tessa Ramos'
  ];

  i INTEGER;
  v_day_offset INTEGER;
  v_cust_idx INTEGER;
  v_dom_day INTEGER;
BEGIN
  -- 1. Check single-admin profile
  SELECT user_id INTO v_admin_id
  FROM public.admin_profiles
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'No admin_profiles record found. Complete Milestone 1 admin setup first.';
  END IF;

  -- 2. Exit cleanly if mock data already exists
  IF EXISTS (
    SELECT 1 FROM public.products
    WHERE id = '99990000-0000-4000-8000-000000000001'
  ) THEN
    RAISE NOTICE 'VAPESTOCK mock data is already loaded. Run remove_mock_data.sql first if you want to reload it.';
    RETURN;
  END IF;

  -- 3. Reuse existing Dispo, Battery, Pods categories; insert only if missing
  SELECT id INTO v_cat_dispo
  FROM public.product_categories
  WHERE lower(trim(name)) = 'dispo'
  LIMIT 1;
  IF v_cat_dispo IS NULL THEN
    INSERT INTO public.product_categories (name, sort_order, is_active)
    VALUES ('Dispo', 1, true)
    RETURNING id INTO v_cat_dispo;
  END IF;

  SELECT id INTO v_cat_battery
  FROM public.product_categories
  WHERE lower(trim(name)) = 'battery'
  LIMIT 1;
  IF v_cat_battery IS NULL THEN
    INSERT INTO public.product_categories (name, sort_order, is_active)
    VALUES ('Battery', 2, true)
    RETURNING id INTO v_cat_battery;
  END IF;

  SELECT id INTO v_cat_pods
  FROM public.product_categories
  WHERE lower(trim(name)) = 'pods'
  LIMIT 1;
  IF v_cat_pods IS NULL THEN
    INSERT INTO public.product_categories (name, sort_order, is_active)
    VALUES ('Pods', 3, true)
    RETURNING id INTO v_cat_pods;
  END IF;

  -- 4. Stage 18 realistic products in a transaction-scoped temp table
  CREATE TEMP TABLE tmp_mock_prods (
    idx INTEGER PRIMARY KEY,
    id UUID NOT NULL,
    cat TEXT NOT NULL,
    name TEXT NOT NULL,
    flavor TEXT NOT NULL,
    sp NUMERIC(12,2) NOT NULL,
    cost NUMERIC(12,2) NOT NULL,
    init_qty INTEGER NOT NULL,
    oh_running INTEGER NOT NULL,
    threshold INTEGER NOT NULL
  ) ON COMMIT DROP;

  INSERT INTO tmp_mock_prods (idx, id, cat, name, flavor, sp, cost, init_qty, oh_running, threshold)
  VALUES
    -- 8 Dispo
    ( 1, '99990000-0000-4000-8000-000000000001', 'Dispo',   'CloudBar 9000', 'Strawberry Ice',   320.00, 195.00, 30, 30, 5),
    ( 2, '99990000-0000-4000-8000-000000000002', 'Dispo',   'CloudBar 9000', 'Mango Peach',      320.00, 195.00, 26, 26, 5),
    ( 3, '99990000-0000-4000-8000-000000000003', 'Dispo',   'CloudBar 9000', 'Watermelon Chill', 320.00, 195.00, 24, 24, 5),
    ( 4, '99990000-0000-4000-8000-000000000004', 'Dispo',   'AeroPuff 6000', 'Blue Razz',        280.00, 170.00, 22, 22, 5),
    ( 5, '99990000-0000-4000-8000-000000000005', 'Dispo',   'AeroPuff 6000', 'Grape Menthol',    280.00, 170.00, 20, 20, 5),
    ( 6, '99990000-0000-4000-8000-000000000006', 'Dispo',   'VeloMax 12K',   'Lychee Ice',       420.00, 260.00, 18, 18, 4),
    ( 7, '99990000-0000-4000-8000-000000000007', 'Dispo',   'VeloMax 12K',   'Cola Fizz',        420.00, 260.00,  8,  8, 5),
    ( 8, '99990000-0000-4000-8000-000000000008', 'Dispo',   'CloudBar 9000', 'Mint Classic',     320.00, 195.00,  5,  5, 5),
    -- 4 Battery
    ( 9, '99990000-0000-4000-8000-000000000009', 'Battery', 'PulseKit Pro',  'Matte Black',      950.00, 620.00, 12, 12, 3),
    (10, '99990000-0000-4000-8000-000000000010', 'Battery', 'PulseKit Pro',  'Emerald Slate',    980.00, 640.00, 10, 10, 3),
    (11, '99990000-0000-4000-8000-000000000011', 'Battery', 'MiniPod Slim',  'Silver Alloy',     650.00, 410.00,  7,  7, 3),
    (12, '99990000-0000-4000-8000-000000000012', 'Battery', 'MiniPod Slim',  'Gunmetal',         650.00, 410.00,  3,  3, 3),
    -- 6 Pods
    (13, '99990000-0000-4000-8000-000000000013', 'Pods',    'PulsePod 2mL',  'Crisp Apple',      180.00, 105.00, 35, 35, 6),
    (14, '99990000-0000-4000-8000-000000000014', 'Pods',    'PulsePod 2mL',  'Honeydew',         180.00, 105.00, 30, 30, 6),
    (15, '99990000-0000-4000-8000-000000000015', 'Pods',    'PulsePod 2mL',  'Matcha Cream',     190.00, 110.00, 22, 22, 6),
    (16, '99990000-0000-4000-8000-000000000016', 'Pods',    'SlimCart 0.8',  'Strawberry Milk',  160.00,  95.00, 24, 24, 5),
    (17, '99990000-0000-4000-8000-000000000017', 'Pods',    'SlimCart 0.8',  'Iced Latte',       160.00,  95.00, 10, 10, 5),
    (18, '99990000-0000-4000-8000-000000000018', 'Pods',    'SlimCart 0.8',  'Classic Tobacco',  160.00,  95.00, 15, 15, 5);

  -- Insert products & opening stock_in movements
  FOR v_p IN SELECT * FROM tmp_mock_prods ORDER BY idx LOOP
    INSERT INTO public.products (
      id, category_id, name, flavor_or_variant, selling_price, unit_cost,
      on_hand_qty, reserved_qty, low_stock_threshold, is_active
    )
    VALUES (
      v_p.id,
      CASE v_p.cat WHEN 'Dispo' THEN v_cat_dispo WHEN 'Battery' THEN v_cat_battery ELSE v_cat_pods END,
      v_p.name,
      v_p.flavor,
      v_p.sp,
      v_p.cost,
      v_p.init_qty,
      0,
      v_p.threshold,
      true
    );

    INSERT INTO public.stock_movements (
      id, product_id, movement_type, on_hand_delta, reserved_delta,
      on_hand_after, reserved_after, unit_cost_snapshot, reference_type,
      reference_id, reason, created_by, created_at
    )
    VALUES (
      ('99990000-0000-4000-8000-1000000000' || lpad(v_p.idx::text, 2, '0'))::UUID,
      v_p.id,
      'stock_in',
      v_p.init_qty,
      0,
      v_p.init_qty,
      0,
      v_p.cost,
      'manual',
      v_p.id,
      'MOCK opening stock',
      v_admin_id,
      v_now - interval '55 days'
    );
  END LOOP;

  -- 5. Insert 2 Fictional Suppliers & 2 Received Purchases
  INSERT INTO public.suppliers (id, name, contact_number, address, notes, is_active)
  VALUES
    (v_sup_1, 'Metro Vape Wholesale', '0917-555-0141', 'Quezon City Hub', 'MOCK supplier', true),
    (v_sup_2, 'Pacific Pod Supply',   '0918-555-0188', 'Pasig Depot',     'MOCK supplier', true);

  INSERT INTO public.purchases (
    id, purchase_code, idempotency_key, supplier_id, supplier_name_snapshot,
    status, purchase_date, received_at, received_idempotency_key,
    total_cost, item_count, total_quantity, items_summary, notes, created_by
  )
  VALUES
    (v_po_1, 'MOCK-PO-0001', '99990000-0000-4000-8000-200000000001', v_sup_1, 'Metro Vape Wholesale',
     'received', v_now - interval '56 days', v_now - interval '55 days', '99990000-0000-4000-8000-200000000011',
     9000.00, 2, 60, 'CloudBar 9000 (30), PulsePod 2mL (30)', 'MOCK initial wholesale restock', v_admin_id),
    (v_po_2, 'MOCK-PO-0002', '99990000-0000-4000-8000-200000000002', v_sup_2, 'Pacific Pod Supply',
     'received', v_now - interval '25 days', v_now - interval '24 days', '99990000-0000-4000-8000-200000000012',
     9600.00, 2, 30, 'AeroPuff 6000 (20), PulseKit Pro (10)', 'MOCK pod & battery replenishment', v_admin_id);

  INSERT INTO public.purchase_items (
    id, purchase_id, product_id, product_name_snapshot, variant_snapshot, quantity, unit_cost
  )
  VALUES
    ('99990000-0000-4000-8000-210000000001', v_po_1, '99990000-0000-4000-8000-000000000001', 'CloudBar 9000', 'Strawberry Ice', 30, 195.00),
    ('99990000-0000-4000-8000-210000000002', v_po_1, '99990000-0000-4000-8000-000000000013', 'PulsePod 2mL', 'Crisp Apple', 30, 105.00),
    ('99990000-0000-4000-8000-210000000003', v_po_2, '99990000-0000-4000-8000-000000000005', 'AeroPuff 6000', 'Grape Menthol', 20, 170.00),
    ('99990000-0000-4000-8000-210000000004', v_po_2, '99990000-0000-4000-8000-000000000009', 'PulseKit Pro', 'Matte Black', 10, 620.00);

  -- 6. Insert 6 Fictional Customers
  FOR i IN 1..6 LOOP
    INSERT INTO public.customers (id, name, contact_number, address, notes, is_active)
    VALUES (
      v_cust_ids[i],
      v_cust_names[i],
      '0917-555-020' || i::text,
      'Zone ' || i::text || ', Carcanmadcarlan',
      'MOCK customer',
      true
    );
  END LOOP;

  -- 7. Generate 36 Cash Sales across Previous Month (1..14) & Current Month (15..36, incl. Today)
  v_dom_day := EXTRACT(DAY FROM v_today)::INTEGER;

  FOR i IN 1..36 LOOP
    v_tx_id   := ('99990000-0000-4000-8000-3000000000' || lpad(i::text, 2, '0'))::UUID;
    v_item_id := ('99990000-0000-4000-8000-3100000000' || lpad(i::text, 2, '0'))::UUID;
    v_mov_id  := ('99990000-0000-4000-8000-3200000000' || lpad(i::text, 2, '0'))::UUID;

    IF i <= 14 THEN
      v_day_offset := 31 + ((i * 2) % 24);
      v_tx_date := v_now - (v_day_offset * interval '1 day') + ((i % 8) * interval '1 hour');
    ELSIF i <= 33 THEN
      IF v_dom_day <= 1 THEN
        v_day_offset := 0;
      ELSE
        v_day_offset := ((i - 14) % (v_dom_day - 1)) + 1;
      END IF;
      v_tx_date := v_now - (v_day_offset * interval '1 day') + ((i % 6) * interval '1 hour');
    ELSE
      v_tx_date := v_now - (((37 - i) * 20) * interval '1 minute');
    END IF;

    v_p_idx := ((i - 1) % 16) + 1;
    IF v_p_idx = 8 THEN v_p_idx := 1; END IF;
    IF v_p_idx = 12 THEN v_p_idx := 13; END IF;

    SELECT * INTO v_p FROM tmp_mock_prods WHERE idx = v_p_idx;
    v_qty := CASE WHEN v_p.cat = 'Battery' THEN 1 ELSE ((i % 2) + 1) END;

    IF v_p.oh_running - v_qty < 1 THEN
      v_p_idx := 13;
      SELECT * INTO v_p FROM tmp_mock_prods WHERE idx = v_p_idx;
      v_qty := 1;
    END IF;

    UPDATE tmp_mock_prods
    SET oh_running = oh_running - v_qty
    WHERE idx = v_p_idx
    RETURNING oh_running INTO v_p.oh_running;

    v_rev := ROUND(v_qty * v_p.sp, 2);
    v_cogs := ROUND(v_qty * v_p.cost, 2);
    v_gp := ROUND(v_rev - v_cogs, 2);
    v_margin := CASE WHEN v_rev > 0 THEN ROUND((v_gp / v_rev) * 100, 2) ELSE 0 END;
    v_cash_rec := CASE WHEN i % 3 = 0 THEN v_rev + 100.00 ELSE v_rev END;
    v_change := ROUND(v_cash_rec - v_rev, 2);

    v_ful_type := CASE WHEN i % 2 = 0 THEN 'delivery' ELSE 'pickup' END;
    v_ful_status := CASE
      WHEN i = 36 AND v_ful_type = 'delivery' THEN 'To Deliver'
      WHEN i = 35 AND v_ful_type = 'pickup'   THEN 'For Pickup'
      WHEN v_ful_type = 'delivery' THEN 'Delivered'
      ELSE 'Picked Up'
    END;
    v_fulfilled_at := CASE WHEN v_ful_status IN ('Delivered', 'Picked Up') THEN v_tx_date + interval '2 hours' ELSE NULL END;

    v_cust_idx := ((i - 1) % 6) + 1;

    INSERT INTO public.sales_transactions (
      id, transaction_code, idempotency_key, transaction_date, status,
      payment_method, total_revenue, total_cogs, gross_profit, gross_profit_margin,
      has_complete_cost, cash_received, change_given, item_count, total_quantity,
      items_summary, customer_id, customer_name_snapshot, is_credit, amount_paid,
      due_date, fulfillment_type, fulfillment_status, delivery_address,
      fulfilled_at, created_by
    )
    VALUES (
      v_tx_id,
      'MOCK-TXN-C-' || lpad(i::text, 3, '0'),
      v_tx_id,
      v_tx_date,
      'confirmed',
      'cash',
      v_rev,
      v_cogs,
      v_gp,
      v_margin,
      true,
      v_cash_rec,
      v_change,
      1,
      v_qty,
      v_p.name || ' (' || v_qty || ')',
      v_cust_ids[v_cust_idx],
      v_cust_names[v_cust_idx],
      false,
      v_rev,
      NULL,
      v_ful_type,
      v_ful_status,
      CASE WHEN v_ful_type = 'delivery' THEN 'Zone ' || v_cust_idx::text || ', Carcanmadcarlan' ELSE NULL END,
      v_fulfilled_at,
      v_admin_id
    );

    INSERT INTO public.sales_transaction_items (
      id, transaction_id, product_id, product_name_snapshot, variant_snapshot,
      quantity, unit_selling_price, unit_cost_price, cost_recorded
    )
    VALUES (
      v_item_id, v_tx_id, v_p.id, v_p.name, v_p.flavor,
      v_qty, v_p.sp, v_p.cost, true
    );

    INSERT INTO public.stock_movements (
      id, product_id, movement_type, on_hand_delta, reserved_delta,
      on_hand_after, reserved_after, unit_cost_snapshot, reference_type,
      reference_id, reason, created_by, created_at
    )
    VALUES (
      v_mov_id, v_p.id, 'stock_out', -v_qty, 0,
      v_p.oh_running, 0, v_p.cost, 'sale_transaction',
      v_tx_id, 'MOCK Cash sale MOCK-TXN-C-' || lpad(i::text, 3, '0'),
      v_admin_id, v_tx_date
    );
  END LOOP;

  -- 8. Insert 8 Utang Transactions (unpaid, overdue, partially paid, fully paid)
  FOR i IN 1..8 LOOP
    v_tx_id   := ('99990000-0000-4000-8000-4000000000' || lpad(i::text, 2, '0'))::UUID;
    v_item_id := ('99990000-0000-4000-8000-4100000000' || lpad(i::text, 2, '0'))::UUID;
    v_mov_id  := ('99990000-0000-4000-8000-4200000000' || lpad(i::text, 2, '0'))::UUID;
    v_pay_id  := ('99990000-0000-4000-8000-4300000000' || lpad(i::text, 2, '0'))::UUID;

    v_p_idx := CASE i
      WHEN 1 THEN 7
      WHEN 2 THEN 8
      WHEN 3 THEN 11
      WHEN 4 THEN 12
      WHEN 5 THEN 17
      WHEN 6 THEN 9
      WHEN 7 THEN 6
      ELSE 14
    END;

    SELECT * INTO v_p FROM tmp_mock_prods WHERE idx = v_p_idx;
    v_qty := CASE i WHEN 1 THEN 4 WHEN 2 THEN 3 WHEN 3 THEN 4 WHEN 4 THEN 3 WHEN 5 THEN 6 WHEN 6 THEN 2 WHEN 7 THEN 2 ELSE 3 END;

    UPDATE tmp_mock_prods
    SET oh_running = oh_running - v_qty
    WHERE idx = v_p_idx
    RETURNING oh_running INTO v_p.oh_running;

    v_rev := ROUND(v_qty * v_p.sp, 2);
    v_cogs := ROUND(v_qty * v_p.cost, 2);
    v_gp := ROUND(v_rev - v_cogs, 2);
    v_margin := CASE WHEN v_rev > 0 THEN ROUND((v_gp / v_rev) * 100, 2) ELSE 0 END;

    v_tx_date := CASE
      WHEN i <= 2 THEN v_now - interval '12 days'
      WHEN i <= 5 THEN v_now - interval '4 days'
      ELSE v_now - interval '2 days'
    END;

    v_cust_idx := ((i - 1) % 6) + 1;

    INSERT INTO public.sales_transactions (
      id, transaction_code, idempotency_key, transaction_date, status,
      payment_method, total_revenue, total_cogs, gross_profit, gross_profit_margin,
      has_complete_cost, cash_received, change_given, item_count, total_quantity,
      items_summary, customer_id, customer_name_snapshot, is_credit, amount_paid,
      due_date, fulfillment_type, fulfillment_status, delivery_address,
      fulfilled_at, created_by
    )
    VALUES (
      v_tx_id,
      'MOCK-TXN-U-' || lpad(i::text, 3, '0'),
      v_tx_id,
      v_tx_date,
      'confirmed',
      'credit',
      v_rev,
      v_cogs,
      v_gp,
      v_margin,
      true,
      NULL,
      NULL,
      1,
      v_qty,
      v_p.name || ' (' || v_qty || ')',
      v_cust_ids[v_cust_idx],
      v_cust_names[v_cust_idx],
      true,
      CASE
        WHEN i IN (3, 4) THEN ROUND(v_rev * 0.50, 2)
        WHEN i IN (7, 8) THEN v_rev
        ELSE 0.00
      END,
      CASE
        WHEN i IN (1, 2) THEN v_today - 5
        WHEN i IN (3, 4, 5, 6) THEN v_today + 7
        ELSE v_today - 1
      END,
      CASE WHEN i % 2 = 0 THEN 'delivery' ELSE 'pickup' END,
      CASE WHEN i % 2 = 0 THEN 'Delivered' ELSE 'Picked Up' END,
      CASE WHEN i % 2 = 0 THEN 'Zone ' || v_cust_idx::text || ', Carcanmadcarlan' ELSE NULL END,
      v_tx_date + interval '1 hour',
      v_admin_id
    );

    INSERT INTO public.sales_transaction_items (
      id, transaction_id, product_id, product_name_snapshot, variant_snapshot,
      quantity, unit_selling_price, unit_cost_price, cost_recorded
    )
    VALUES (
      v_item_id, v_tx_id, v_p.id, v_p.name, v_p.flavor,
      v_qty, v_p.sp, v_p.cost, true
    );

    INSERT INTO public.stock_movements (
      id, product_id, movement_type, on_hand_delta, reserved_delta,
      on_hand_after, reserved_after, unit_cost_snapshot, reference_type,
      reference_id, reason, created_by, created_at
    )
    VALUES (
      v_mov_id, v_p.id, 'stock_out', -v_qty, 0,
      v_p.oh_running, 0, v_p.cost, 'sale_transaction',
      v_tx_id, 'MOCK Utang sale MOCK-TXN-U-' || lpad(i::text, 3, '0'),
      v_admin_id, v_tx_date
    );

    IF i IN (3, 4, 7, 8) THEN
      INSERT INTO public.customer_payments (
        id, payment_code, idempotency_key, transaction_id, customer_id,
        payment_kind, payment_method, amount, paid_at, notes, created_by
      )
      VALUES (
        v_pay_id,
        'MOCK-PAY-' || lpad(i::text, 3, '0'),
        v_pay_id,
        v_tx_id,
        v_cust_ids[v_cust_idx],
        'utang_collection',
        'cash',
        CASE WHEN i IN (3, 4) THEN ROUND(v_rev * 0.50, 2) ELSE v_rev END,
        v_now - interval '1 day',
        'MOCK Cash utang collection',
        v_admin_id
      );
    END IF;
  END LOOP;

  -- 9. Insert 4 Stock Losses (Lugi): damaged, expired, missing, lost
  FOR i IN 1..4 LOOP
    v_loss_id := ('99990000-0000-4000-8000-5000000000' || lpad(i::text, 2, '0'))::UUID;
    v_mov_id  := ('99990000-0000-4000-8000-5100000000' || lpad(i::text, 2, '0'))::UUID;

    v_p_idx := CASE i WHEN 1 THEN 2 WHEN 2 THEN 8 WHEN 3 THEN 15 ELSE 18 END;
    SELECT * INTO v_p FROM tmp_mock_prods WHERE idx = v_p_idx;
    v_qty := CASE i WHEN 2 THEN 2 ELSE 1 END;

    UPDATE tmp_mock_prods
    SET oh_running = oh_running - v_qty
    WHERE idx = v_p_idx
    RETURNING oh_running INTO v_p.oh_running;

    INSERT INTO public.stock_movements (
      id, product_id, movement_type, on_hand_delta, reserved_delta,
      on_hand_after, reserved_after, unit_cost_snapshot, reference_type,
      reference_id, reason, created_by, created_at
    )
    VALUES (
      v_mov_id,
      v_p.id,
      CASE i WHEN 1 THEN 'damaged' WHEN 2 THEN 'expired' WHEN 3 THEN 'missing' ELSE 'lost' END,
      -v_qty,
      0,
      v_p.oh_running,
      0,
      v_p.cost,
      'stock_loss',
      v_loss_id,
      'MOCK-LOSS-' || lpad(i::text, 3, '0') || ' — Sample write-off',
      v_admin_id,
      v_now - ((5 - i) * interval '1 day')
    );

    INSERT INTO public.stock_losses (
      id, loss_code, idempotency_key, product_id, product_name_snapshot,
      variant_snapshot, loss_type, quantity, unit_cost_snapshot, cost_recorded,
      loss_amount, reason, stock_movement_id, loss_date, created_by
    )
    VALUES (
      v_loss_id,
      'MOCK-LOSS-' || lpad(i::text, 3, '0'),
      v_loss_id,
      v_p.id,
      v_p.name,
      v_p.flavor,
      CASE i WHEN 1 THEN 'damaged' WHEN 2 THEN 'expired' WHEN 3 THEN 'missing' ELSE 'lost' END,
      v_qty,
      v_p.cost,
      true,
      ROUND(v_qty * v_p.cost, 2),
      CASE i WHEN 1 THEN 'Leaking pod seal' WHEN 2 THEN 'Expired batch write-off' WHEN 3 THEN 'Audit shortage' ELSE 'Lost during transit' END,
      v_mov_id,
      v_now - ((5 - i) * interval '1 day'),
      v_admin_id
    );
  END LOOP;

  -- 10. Sync final on_hand_qty on all 18 mock products (exact ledger parity)
  FOR v_p IN SELECT * FROM tmp_mock_prods ORDER BY idx LOOP
    UPDATE public.products
    SET on_hand_qty = v_p.oh_running
    WHERE id = v_p.id;
  END LOOP;

  -- 11. Insert 5 Fulfillment Orders across all statuses (pending, completed, cancelled)
  INSERT INTO public.fulfillment_orders (
    id, order_code, idempotency_key, customer_id, customer_name_snapshot,
    product_id, product_name_snapshot, variant_snapshot, quantity,
    unit_selling_price_snapshot, unit_cost_snapshot, estimated_total,
    fulfillment_type, payment_option, due_date, delivery_address, notes,
    status, sale_transaction_id, fulfilled_at, cancelled_at, created_by
  )
  VALUES
    (
      '99990000-0000-4000-8000-600000000001', 'MOCK-DLV-0001', '99990000-0000-4000-8000-600000000001',
      v_cust_ids[1], v_cust_names[1],
      (SELECT id FROM tmp_mock_prods WHERE idx = 1), (SELECT name FROM tmp_mock_prods WHERE idx = 1), (SELECT flavor FROM tmp_mock_prods WHERE idx = 1),
      2, (SELECT sp FROM tmp_mock_prods WHERE idx = 1), (SELECT cost FROM tmp_mock_prods WHERE idx = 1),
      ROUND(2 * (SELECT sp FROM tmp_mock_prods WHERE idx = 1), 2),
      'delivery', 'cash', NULL, 'Zone 1, Carcanmadcarlan', 'MOCK pending cash delivery',
      'To Deliver', NULL, NULL, NULL, v_admin_id
    ),
    (
      '99990000-0000-4000-8000-600000000002', 'MOCK-PKP-0002', '99990000-0000-4000-8000-600000000002',
      v_cust_ids[2], v_cust_names[2],
      (SELECT id FROM tmp_mock_prods WHERE idx = 4), (SELECT name FROM tmp_mock_prods WHERE idx = 4), (SELECT flavor FROM tmp_mock_prods WHERE idx = 4),
      1, (SELECT sp FROM tmp_mock_prods WHERE idx = 4), (SELECT cost FROM tmp_mock_prods WHERE idx = 4),
      (SELECT sp FROM tmp_mock_prods WHERE idx = 4),
      'pickup', 'utang', v_today + 7, NULL, 'MOCK pending utang pickup',
      'For Pickup', NULL, NULL, NULL, v_admin_id
    ),
    (
      '99990000-0000-4000-8000-600000000003', 'MOCK-DLV-0003', '99990000-0000-4000-8000-600000000003',
      v_cust_ids[4], v_cust_names[4],
      (SELECT id FROM tmp_mock_prods WHERE idx = 2), (SELECT name FROM tmp_mock_prods WHERE idx = 2), (SELECT flavor FROM tmp_mock_prods WHERE idx = 2),
      2, (SELECT sp FROM tmp_mock_prods WHERE idx = 2), (SELECT cost FROM tmp_mock_prods WHERE idx = 2),
      ROUND(2 * (SELECT sp FROM tmp_mock_prods WHERE idx = 2), 2),
      'delivery', 'cash', NULL, 'Zone 4, Carcanmadcarlan', 'MOCK completed delivery',
      'Delivered', '99990000-0000-4000-8000-300000000034', v_now - interval '1 hour', NULL, v_admin_id
    ),
    (
      '99990000-0000-4000-8000-600000000004', 'MOCK-PKP-0004', '99990000-0000-4000-8000-600000000004',
      v_cust_ids[1], v_cust_names[1],
      (SELECT id FROM tmp_mock_prods WHERE idx = 6), (SELECT name FROM tmp_mock_prods WHERE idx = 6), (SELECT flavor FROM tmp_mock_prods WHERE idx = 6),
      2, (SELECT sp FROM tmp_mock_prods WHERE idx = 6), (SELECT cost FROM tmp_mock_prods WHERE idx = 6),
      ROUND(2 * (SELECT sp FROM tmp_mock_prods WHERE idx = 6), 2),
      'pickup', 'utang', v_today - 1, NULL, 'MOCK completed pickup',
      'Picked Up', '99990000-0000-4000-8000-400000000007', v_now - interval '1 day', NULL, v_admin_id
    ),
    (
      '99990000-0000-4000-8000-600000000005', 'MOCK-PKP-0005', '99990000-0000-4000-8000-600000000005',
      v_cust_ids[5], v_cust_names[5],
      (SELECT id FROM tmp_mock_prods WHERE idx = 13), (SELECT name FROM tmp_mock_prods WHERE idx = 13), (SELECT flavor FROM tmp_mock_prods WHERE idx = 13),
      3, (SELECT sp FROM tmp_mock_prods WHERE idx = 13), (SELECT cost FROM tmp_mock_prods WHERE idx = 13),
      ROUND(3 * (SELECT sp FROM tmp_mock_prods WHERE idx = 13), 2),
      'pickup', 'cash', NULL, NULL, 'MOCK cancelled order',
      'Cancelled', NULL, NULL, v_now - interval '2 days', v_admin_id
    );

  RAISE NOTICE 'Successfully seeded VAPESTOCK mock data (18 products, 44 sales, 6 customers, 4 lugi records, 5 fulfillment orders).';
END $$;

COMMIT;
