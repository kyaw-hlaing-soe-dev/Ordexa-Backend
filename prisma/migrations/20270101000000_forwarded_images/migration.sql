CREATE UNIQUE INDEX telegram_drafts_business_id_id_key ON telegram_drafts(business_id,id);
CREATE TABLE telegram_images (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL,
 draft_id uuid, order_id uuid, file_id text, bytes bytea,
 FOREIGN KEY (business_id,draft_id) REFERENCES telegram_drafts(business_id,id) ON DELETE CASCADE ON UPDATE CASCADE,
 FOREIGN KEY (business_id,order_id) REFERENCES orders(business_id,id) ON DELETE CASCADE ON UPDATE CASCADE,
 CHECK ((draft_id IS NOT NULL AND order_id IS NULL AND file_id IS NOT NULL)
 OR (draft_id IS NULL AND order_id IS NOT NULL AND bytes IS NOT NULL AND file_id IS NULL))
);
CREATE INDEX telegram_images_business_id_draft_id_idx ON telegram_images(business_id,draft_id);
CREATE INDEX telegram_images_business_id_order_id_idx ON telegram_images(business_id,order_id);
ALTER TABLE telegram_images ENABLE ROW LEVEL SECURITY;
