-- Deploy only after all phone-based upsert writers have been drained.
DROP INDEX "customers_business_id_phone_key";
