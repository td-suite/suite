-- Invio al candidato dei documenti generati (lettera di impegno, proposta di contratto) dalla casella di selezione (CEO, 29/11/2026)
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS sent_to TEXT;
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS sent_cc TEXT;
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS sent_from TEXT;
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS sent_by INT;
