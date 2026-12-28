CREATE TABLE telegram_chats (
 chat TEXT PRIMARY KEY,
 business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT
);
CREATE INDEX telegram_chats_business_id_idx ON telegram_chats(business_id);
ALTER TABLE telegram_chats ENABLE ROW LEVEL SECURITY;

ALTER TABLE order_items ALTER COLUMN variant_id DROP NOT NULL;

ALTER TABLE telegram_webhook_receipts ADD COLUMN reply JSONB;
CREATE INDEX telegram_webhook_receipts_update_id_idx ON telegram_webhook_receipts(update_id);
