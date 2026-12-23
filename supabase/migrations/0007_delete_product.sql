-- ============================================================================
-- VAPESTOCK — Permanent Delete Product RPC (0007)
-- Do NOT modify already-applied migrations 0001–0006.
-- Safe to rerun (idempotent). Never cascade-deletes financial/inventory history.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.rpc_delete_product(
  p_product_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_product public.products%ROWTYPE;
  v_movements_count BIGINT := 0;
  v_sales_count BIGINT := 0;
  v_losses_count BIGINT := 0;
  v_purchases_count BIGINT := 0;
  v_fulfillment_count BIGINT := 0;
  v_reasons TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF NOT public.is_admin() OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized administrator access.';
  END IF;

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'Product ID is required.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found.';
  END IF;

  -- Check every inventory, sales, loss, purchase, and fulfillment table.
  SELECT COUNT(*) INTO v_movements_count
  FROM public.stock_movements
  WHERE product_id = p_product_id;

  SELECT COUNT(*) INTO v_sales_count
  FROM public.sales_transaction_items
  WHERE product_id = p_product_id;

  IF to_regclass('public.stock_losses') IS NOT NULL THEN
    EXECUTE 'SELECT COUNT(*) FROM public.stock_losses WHERE product_id = $1'
      INTO v_losses_count
      USING p_product_id;
  END IF;

  IF to_regclass('public.purchase_items') IS NOT NULL THEN
    EXECUTE 'SELECT COUNT(*) FROM public.purchase_items WHERE product_id = $1'
      INTO v_purchases_count
      USING p_product_id;
  END IF;

  IF to_regclass('public.fulfillment_orders') IS NOT NULL THEN
    EXECUTE 'SELECT COUNT(*) FROM public.fulfillment_orders WHERE product_id = $1'
      INTO v_fulfillment_count
      USING p_product_id;
  END IF;

  IF v_product.on_hand_qty > 0 THEN
    v_reasons := array_append(v_reasons, format('%s unit(s) currently on hand', v_product.on_hand_qty));
  END IF;

  IF v_product.reserved_qty > 0 THEN
    v_reasons := array_append(v_reasons, format('%s unit(s) currently reserved', v_product.reserved_qty));
  END IF;

  IF v_movements_count > 0 THEN
    v_reasons := array_append(v_reasons, format('%s stock movement record(s)', v_movements_count));
  END IF;

  IF v_sales_count > 0 THEN
    v_reasons := array_append(v_reasons, format('%s sale item record(s)', v_sales_count));
  END IF;

  IF v_losses_count > 0 THEN
    v_reasons := array_append(v_reasons, format('%s stock loss (lugi) record(s)', v_losses_count));
  END IF;

  IF v_purchases_count > 0 THEN
    v_reasons := array_append(v_reasons, format('%s purchase record(s)', v_purchases_count));
  END IF;

  IF v_fulfillment_count > 0 THEN
    v_reasons := array_append(v_reasons, format('%s fulfillment order(s)', v_fulfillment_count));
  END IF;

  IF array_length(v_reasons, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot permanently delete "%" because it is referenced by: %. Archive the product instead to preserve history.',
      v_product.name,
      array_to_string(v_reasons, ', ');
  END IF;

  DELETE FROM public.products
  WHERE id = p_product_id;

  RETURN jsonb_build_object(
    'deleted', true,
    'id', p_product_id,
    'name', v_product.name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_delete_product(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_delete_product(UUID) TO authenticated;

COMMIT;
