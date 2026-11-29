-- Gestione del Personale come unica fonte del personale di sede di Room Planning (richiesta del CEO del 29/11/2026).
-- staff_category: categoria del DIPENDENTE per Room (ACCETTAZIONE, SANITARIO; vuota = non entra in Room). Con SANITARIO si scelgono
-- professione e specializzazione dalle stesse tendine dell'incarico del libero professionista (lib/professioni.js).
-- work_site_ids: sedi in cui la persona opera OLTRE alla sede di appartenenza (dipendenti e liberi professionisti).
ALTER TABLE person_ext ADD COLUMN IF NOT EXISTS staff_category TEXT CHECK (staff_category IN ('ACCETTAZIONE','SANITARIO'));
ALTER TABLE person_ext ADD COLUMN IF NOT EXISTS profession TEXT;
ALTER TABLE person_ext ADD COLUMN IF NOT EXISTS specialty TEXT;
ALTER TABLE person_ext ADD COLUMN IF NOT EXISTS work_site_ids INT[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS person_ext_work_sites_ix ON person_ext USING gin (work_site_ids);
