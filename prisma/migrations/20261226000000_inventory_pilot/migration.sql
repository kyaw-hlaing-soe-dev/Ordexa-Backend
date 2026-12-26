BEGIN;
ALTER TABLE product_variants ADD COLUMN options jsonb NOT NULL DEFAULT '[]',
 ADD COLUMN shop_alert integer CHECK (shop_alert >= 0);
ALTER TABLE inventory ADD COLUMN local_alert integer CHECK (local_alert >= 0),
 ADD COLUMN revision integer NOT NULL DEFAULT 0;
UPDATE product_variants v SET shop_alert = a.level FROM
 (SELECT business_id, variant_id, min(reorder) AS level FROM inventory
 GROUP BY business_id, variant_id HAVING min(reorder)=max(reorder)) a
 WHERE v.business_id=a.business_id AND v.id=a.variant_id;
-- Also covers stock writes from an older application during a rolling deployment.
CREATE FUNCTION public.advance_inventory_revision() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 NEW.revision := OLD.revision + 1;
 RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_revision BEFORE UPDATE OF available ON inventory
 FOR EACH ROW WHEN (OLD.available IS DISTINCT FROM NEW.available)
 EXECUTE FUNCTION public.advance_inventory_revision();
CREATE TABLE stock_sessions (
 business_id uuid NOT NULL, member_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK (kind IN ('count','import')), payload jsonb NOT NULL,
 version integer NOT NULL DEFAULT 0, expires_at timestamptz(3) NOT NULL,
 PRIMARY KEY (business_id,id),
 FOREIGN KEY (business_id,member_id) REFERENCES business_members(business_id,id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX stock_sessions_expires_at_idx ON stock_sessions(expires_at);
ALTER TABLE stock_sessions ENABLE ROW LEVEL SECURITY;
COMMIT;
