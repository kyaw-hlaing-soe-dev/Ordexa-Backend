BEGIN;
ALTER TABLE customers
 ADD COLUMN version integer NOT NULL DEFAULT 0,
 ADD COLUMN phone_key text,
 ADD COLUMN addresses jsonb NOT NULL DEFAULT '[]',
 ADD COLUMN merged_into uuid,
 ADD CONSTRAINT customers_business_id_merged_into_fkey FOREIGN KEY (business_id,merged_into)
 REFERENCES customers(business_id,id) ON DELETE RESTRICT ON UPDATE CASCADE,
 ADD CONSTRAINT customer_no_self_merge CHECK (merged_into IS DISTINCT FROM id),
 ADD CONSTRAINT customer_address_array CHECK (jsonb_typeof(addresses)='array');
-- The first address is the sole default. Keep the old scalar in sync during rollout.
CREATE FUNCTION public.customer_profile_fields() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE digits text;
BEGIN
 digits := regexp_replace(translate(NEW.phone,'၀၁၂၃၄၅၆၇၈၉','0123456789'),'[ ()-]','','g');
 NEW.phone_key := CASE WHEN digits ~ '^([+]959|09)[0-9]{7,9}$'
   THEN regexp_replace(digits,'^([+]959|09)','09') ELSE NEW.phone END;
 IF TG_OP='INSERT' OR NEW.addresses IS DISTINCT FROM OLD.addresses THEN
   IF jsonb_array_length(NEW.addresses)>0 THEN
     NEW.address := NEW.addresses->0->>'value';
   ELSIF TG_OP='UPDATE' THEN NEW.address := NULL;
   END IF;
 END IF;
 IF jsonb_array_length(NEW.addresses)=0 AND nullif(btrim(NEW.address),'') IS NOT NULL THEN
   NEW.addresses := jsonb_build_array(jsonb_build_object('label','Home','value',NEW.address));
 ELSIF TG_OP='UPDATE' AND NEW.address IS DISTINCT FROM OLD.address AND NEW.addresses=OLD.addresses THEN
   IF NEW.address IS NULL THEN
     NEW.addresses := NEW.addresses - 0;
     NEW.address := NEW.addresses->0->>'value';
   ELSE NEW.addresses := jsonb_set(NEW.addresses,'{0,value}',to_jsonb(NEW.address)); END IF;
 END IF;
 IF TG_OP='UPDATE' THEN NEW.version := OLD.version+1; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER customer_profile_sync BEFORE INSERT OR UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION public.customer_profile_fields();
UPDATE customers SET phone=phone;
CREATE INDEX customers_business_id_phone_key_idx ON customers(business_id,phone_key);
CREATE INDEX orders_business_id_customer_id_created_at_idx ON orders(business_id,customer_id,created_at);
COMMIT;
