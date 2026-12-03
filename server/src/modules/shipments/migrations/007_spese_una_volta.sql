-- v0.99.57 (CEO, 03/12/2026): due o più kit spediti nello stesso giorno allo stesso destinatario e allo stesso indirizzo pagano le
-- spese di spedizione una volta sola (lib/speseUniche.js). fee_shipping_con = richiesta che porta la spesa del gruppo.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fee_shipping_con INT REFERENCES orders(id) ON DELETE SET NULL;

-- Si applica subito alle spedizioni non ancora rendicontate in un periodo chiuso.
WITH g AS (
  SELECT o.id,
         first_value(o.id) OVER w AS porta,
         count(*) OVER (PARTITION BY o.project, o.fee_shipping_date,
           lower(regexp_replace(coalesce(o.patient_last_name,'') || coalesce(o.patient_first_name,''), '[^[:alnum:]]', '', 'g')),
           lower(regexp_replace(coalesce(o.address1,'') || coalesce(o.zip,'') || coalesce(o.city,''), '[^[:alnum:]]', '', 'g'))) AS n
    FROM orders o LEFT JOIN shipping_modes m ON m.id = o.shipping_mode_id LEFT JOIN billing_periods p ON p.id = o.ship_billing_period_id
   WHERE o.fee_shipping IS NOT NULL AND o.fee_shipping_date IS NOT NULL AND o.status <> 'CANCELLED' AND (o.ship_billing_period_id IS NULL OR p.status = 'OPEN')
     AND lower(regexp_replace(coalesce(o.patient_last_name,'') || coalesce(o.patient_first_name,''), '[^[:alnum:]]', '', 'g')) <> ''
     AND lower(regexp_replace(coalesce(o.address1,'') || coalesce(o.zip,'') || coalesce(o.city,''), '[^[:alnum:]]', '', 'g')) <> ''
  WINDOW w AS (PARTITION BY o.project, o.fee_shipping_date,
           lower(regexp_replace(coalesce(o.patient_last_name,'') || coalesce(o.patient_first_name,''), '[^[:alnum:]]', '', 'g')),
           lower(regexp_replace(coalesce(o.address1,'') || coalesce(o.zip,'') || coalesce(o.city,''), '[^[:alnum:]]', '', 'g'))
         ORDER BY coalesce(m.price, 0) DESC, o.id)
)
UPDATE orders SET fee_shipping = 0, fee_shipping_con = g.porta, updated_at = now() FROM g WHERE orders.id = g.id AND g.n > 1 AND g.id <> g.porta;
