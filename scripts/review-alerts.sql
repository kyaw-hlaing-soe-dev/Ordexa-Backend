SELECT v.business_id,v.sku,i.warehouse_id,i.reorder
FROM product_variants v JOIN inventory i ON (v.business_id,v.id)=(i.business_id,i.variant_id)
WHERE v.shop_alert IS NULL ORDER BY 1,2,3;
