-- Comunicazione v0.99.17 (CEO, 28/11/2026: "vogliamo tornare a Twilio", SMS e WhatsApp). Una campagna WhatsApp parte da un modello
-- approvato da Meta (Content Template di Twilio): si salva il modello scelto e il valore di ogni sua variabile. Idempotente.
ALTER TABLE campagne ADD COLUMN IF NOT EXISTS wa_modello_sid TEXT;
ALTER TABLE campagne ADD COLUMN IF NOT EXISTS wa_modello_nome TEXT;
ALTER TABLE campagne ADD COLUMN IF NOT EXISTS wa_categoria TEXT;
ALTER TABLE campagne ADD COLUMN IF NOT EXISTS wa_variabili JSONB NOT NULL DEFAULT '{}'::jsonb;
UPDATE mittenti SET attivo = FALSE WHERE canale = 'SMS' AND fornitore = 'Skebby';
