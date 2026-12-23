-- =============================================================================
-- VAPESTOCK — Migration 0001: Authentication, Single-Admin RLS & App Settings
-- Milestone 1 Foundation Only (No inventory or financial tables yet)
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Shared `updated_at` trigger function
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Single-Admin Whitelist & Operator Profile (`public.admin_profiles`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT 'Administrator'
    CONSTRAINT chk_admin_profiles_display_name CHECK (char_length(trim(display_name)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.admin_profiles IS
  'Authorizes whitelisted administrator accounts for VAPESTOCK RLS enforcement.';

-- -----------------------------------------------------------------------------
-- 3. Single-Admin Verification Helper (`public.is_admin()`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    EXISTS (
      SELECT 1
      FROM public.admin_profiles
      WHERE user_id = auth.uid()
    ),
    false
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

-- Enable RLS on `admin_profiles` (No client INSERT or DELETE allowed)
ALTER TABLE public.admin_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_profiles_select_policy ON public.admin_profiles;
CREATE POLICY admin_profiles_select_policy
  ON public.admin_profiles
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS admin_profiles_update_policy ON public.admin_profiles;
CREATE POLICY admin_profiles_update_policy
  ON public.admin_profiles
  FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT public.is_admin()))
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT public.is_admin()));

-- -----------------------------------------------------------------------------
-- 4. Singleton Operational Configuration (`public.app_settings`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_settings (
  singleton_key BOOLEAN PRIMARY KEY DEFAULT true
    CONSTRAINT chk_app_settings_singleton CHECK (singleton_key = true),
  business_name TEXT NOT NULL DEFAULT 'VAPESTOCK'
    CONSTRAINT chk_app_settings_business_name CHECK (char_length(trim(business_name)) > 0),
  currency_code TEXT NOT NULL DEFAULT 'PHP'
    CONSTRAINT chk_app_settings_currency_code CHECK (char_length(currency_code) = 3),
  timezone TEXT NOT NULL DEFAULT 'Asia/Manila'
    CONSTRAINT chk_app_settings_timezone CHECK (char_length(trim(timezone)) > 0),
  default_low_stock_threshold INTEGER NOT NULL DEFAULT 5
    CONSTRAINT chk_app_settings_low_stock CHECK (default_low_stock_threshold >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.app_settings IS
  'Singleton business configuration row for VAPESTOCK.';

DROP TRIGGER IF EXISTS trg_app_settings_updated_at ON public.app_settings;
CREATE TRIGGER trg_app_settings_updated_at
  BEFORE UPDATE ON public.app_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Seed singleton settings row idempotently
INSERT INTO public.app_settings (singleton_key)
VALUES (true)
ON CONFLICT (singleton_key) DO NOTHING;

-- Enable RLS on `app_settings` (No client INSERT or DELETE allowed)
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_settings_select_policy ON public.app_settings;
CREATE POLICY app_settings_select_policy
  ON public.app_settings
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

DROP POLICY IF EXISTS app_settings_update_policy ON public.app_settings;
CREATE POLICY app_settings_update_policy
  ON public.app_settings
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.is_admin()))
  WITH CHECK ((SELECT public.is_admin()));

COMMIT;
