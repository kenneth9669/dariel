-- ============================================================================
-- VAPESTOCK — Remove Mock Data Only (Preserves All Real Production Records)
-- ============================================================================
-- PURPOSE:
--   Deletes ONLY rows created by `supabase/seed/mock_data.sql` (identified by
--   the deterministic `99990000-0000-4000-8000-...` UUID prefix).
--   All real products, sales, customers, payments, and ledger entries are untouched.
-- ============================================================================

BEGIN;

DELETE FROM public.fulfillment_orders
WHERE id::text LIKE '99990000-0000-4000-8000-%';

DELETE FROM public.customer_payments
WHERE id::text LIKE '99990000-0000-4000-8000-%';

DELETE FROM public.sales_transaction_items
WHERE id::text LIKE '99990000-0000-4000-8000-%';

DELETE FROM public.sales_transactions
WHERE id::text LIKE '99990000-0000-4000-8000-%';

DELETE FROM public.stock_losses
WHERE id::text LIKE '99990000-0000-4000-8000-%';

DELETE FROM public.stock_movements
WHERE id::text LIKE '99990000-0000-4000-8000-%';

DELETE FROM public.purchase_items
WHERE id::text LIKE '99990000-0000-4000-8000-%'
   OR purchase_id::text LIKE '99990000-0000-4000-8000-%';

DELETE FROM public.purchases
WHERE id::text LIKE '99990000-0000-4000-8000-%';

DELETE FROM public.suppliers
WHERE id::text LIKE '99990000-0000-4000-8000-%';

DELETE FROM public.customers
WHERE id::text LIKE '99990000-0000-4000-8000-%';

DELETE FROM public.products
WHERE id::text LIKE '99990000-0000-4000-8000-%';

COMMIT;
