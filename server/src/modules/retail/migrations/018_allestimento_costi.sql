-- Retail v0.99.86 (CEO, 17/12/2026): allocazione di quadri, materiali e digital signage sulla planimetria della sede (la planimetria è
-- quella unica della Suite, public.site_documents, la stessa di Room). Posizione in percentuale della larghezza e dell'altezza della
-- pianta (0-100), vuota finché l'elemento non è stato collocato. Idempotente.
ALTER TABLE exposure_items ADD COLUMN IF NOT EXISTS plan_x NUMERIC(6,3);
ALTER TABLE exposure_items ADD COLUMN IF NOT EXISTS plan_y NUMERIC(6,3);
ALTER TABLE site_assets ADD COLUMN IF NOT EXISTS plan_x NUMERIC(6,3);
ALTER TABLE site_assets ADD COLUMN IF NOT EXISTS plan_y NUMERIC(6,3);
INSERT INTO exposure_zones (code, name, description, sort_order)
SELECT 'QUADRI', 'Quadri e pannelli', 'Quadri, pannelli istituzionali e segnaletica a parete', 95
 WHERE NOT EXISTS (SELECT 1 FROM exposure_zones WHERE code = 'QUADRI');
