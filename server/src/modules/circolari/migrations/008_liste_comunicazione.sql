-- Circolari v0.99.15 (CEO, 28/11/2026): le liste di distribuzione nascono nel widget Comunicazione (area Direzione). Quelle segnate
-- "per Circolari" compaiono qui come liste automatiche con automatica = 'COMMS:<id della lista>': i destinatari si leggono da
-- Comunicazione a ogni anteprima e a ogni invio. Le tre liste automatiche di prima restano. Idempotente.
ALTER TABLE liste DROP CONSTRAINT IF EXISTS liste_automatica_check;
ALTER TABLE liste ADD CONSTRAINT liste_automatica_check CHECK (automatica IS NULL OR automatica IN ('SERVICE','PUNTI_PRELIEVO','INTERNI') OR automatica ~ '^COMMS:[0-9]+$');
