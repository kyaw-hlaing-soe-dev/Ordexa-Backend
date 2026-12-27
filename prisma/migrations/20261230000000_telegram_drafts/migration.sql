CREATE TABLE telegram_sellers (
 business_id uuid NOT NULL, member_id uuid NOT NULL, chat text, code text UNIQUE,
 expires timestamptz(3), messages text[] DEFAULT ARRAY[]::text[],
 PRIMARY KEY (business_id, member_id), UNIQUE (business_id,chat),
 FOREIGN KEY (business_id, member_id) REFERENCES business_members(business_id,id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE telegram_drafts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL, member_id uuid NOT NULL,
 messages text[], created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (business_id, member_id) REFERENCES business_members(business_id,id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX telegram_drafts_business_id_member_id_created_at_idx ON telegram_drafts(business_id, member_id,created_at);
ALTER TABLE telegram_sellers ENABLE ROW LEVEL SECURITY;
ALTER TABLE telegram_drafts ENABLE ROW LEVEL SECURITY;
