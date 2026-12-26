BEGIN;
ALTER TABLE orders ADD COLUMN creator_id uuid, ADD COLUMN buyer_name text, ADD COLUMN buyer_phone text,
 ADD COLUMN version integer NOT NULL DEFAULT 0,
 ADD COLUMN workflow jsonb NOT NULL DEFAULT '{}',
 ADD FOREIGN KEY (business_id,creator_id) REFERENCES business_members(business_id,id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX orders_business_id_creator_id_created_at_idx ON orders(business_id,creator_id,created_at);
CREATE TABLE order_events (
 business_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), order_id uuid NOT NULL, member_id uuid NOT NULL,
 version integer NOT NULL, kind text NOT NULL, data jsonb NOT NULL, reference text, evidence bytea,
 created_at timestamptz(3) NOT NULL DEFAULT now(),
 PRIMARY KEY(business_id,id), UNIQUE(business_id,reference), UNIQUE(business_id,order_id,version),
 FOREIGN KEY (business_id,order_id) REFERENCES orders(business_id,id) ON DELETE RESTRICT ON UPDATE CASCADE,
 FOREIGN KEY (business_id,member_id) REFERENCES business_members(business_id,id) ON DELETE RESTRICT ON UPDATE CASCADE
);
ALTER TABLE order_events ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER order_event_immutable BEFORE UPDATE OR DELETE ON order_events FOR EACH ROW EXECUTE FUNCTION public.reject_history_change();
COMMIT;
