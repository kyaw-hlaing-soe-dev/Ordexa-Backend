-- These append-only triggers only raise exceptions and need no application objects.
ALTER FUNCTION public.reject_history_change() SET search_path = pg_catalog;
ALTER FUNCTION public.block_shop_history_edits() SET search_path = pg_catalog;
