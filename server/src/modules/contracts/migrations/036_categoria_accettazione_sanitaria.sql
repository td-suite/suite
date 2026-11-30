-- Gestione del Personale v0.99.33 (CEO, 30/11/2026): nei centri piccoli il personale sanitario (infermiere) esegue anche l'accettazione.
-- Terza categoria per Room Planning: ACCETTAZIONE_SANITARIA ("Accettazione e attività sanitaria"). La professione resta quella sanitaria
-- (aree SNT). In Room la persona copre il desk e in contemporanea l'attività sanitaria (regola confermata dal CEO). Idempotente.
ALTER TABLE person_ext DROP CONSTRAINT IF EXISTS person_ext_staff_category_check;
ALTER TABLE person_ext ADD CONSTRAINT person_ext_staff_category_check CHECK (staff_category IN ('ACCETTAZIONE','SANITARIO','ACCETTAZIONE_SANITARIA'));
