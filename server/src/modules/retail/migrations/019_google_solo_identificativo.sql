-- Retail v0.99.87 · Dati di Google solo come identificativo (decisione del CEO del 17/12/2026, condivisa con il legale).
-- Dei luoghi rilevati con Places API restano in archivio: l'identificativo del luogo (place_id), la nostra classificazione (categoria,
-- sottocategoria), la distanza dal punto, il nostro indicatore "attivo", le date in cui lo abbiamo visto. Le coordinate restano al massimo
-- 30 giorni. Nome, indirizzo, voto, recensioni, orari, sito, telefono, tipi e stato dell'attività non si conservano: si leggono dal vivo.
-- I numeri del posizionamento (conteggi, medie, posti) si calcolano alla rilevazione e restano come misure nostre, senza nomi.
ALTER TABLE intorno_luoghi ALTER COLUMN nome DROP NOT NULL;
ALTER TABLE intorno_luoghi ADD COLUMN IF NOT EXISTS attivo BOOLEAN;
ALTER TABLE intorno_rilevazioni ADD COLUMN IF NOT EXISTS posizione JSONB;

UPDATE intorno_luoghi SET attivo = (stato_attivita IS NULL OR stato_attivita NOT IN ('CLOSED_PERMANENTLY', 'CLOSED_TEMPORARILY')) WHERE attivo IS NULL;
UPDATE intorno_luoghi SET nome = NULL, indirizzo = NULL, tipi = '{}', tipo_principale = NULL, rating = NULL, n_recensioni = NULL, orari = NULL, sito = NULL, telefono = NULL,
       stato_attivita = NULL, cambiamenti = NULL, novita = CASE WHEN novita = 'CAMBIATO' THEN NULL ELSE novita END
 WHERE nome IS NOT NULL OR indirizzo IS NOT NULL OR rating IS NOT NULL OR n_recensioni IS NOT NULL OR orari IS NOT NULL OR sito IS NOT NULL OR telefono IS NOT NULL
    OR stato_attivita IS NOT NULL OR tipo_principale IS NOT NULL OR cambiamenti IS NOT NULL OR tipi <> '{}';
UPDATE intorno_luoghi l SET lat = NULL, lng = NULL FROM intorno_rilevazioni r WHERE r.id = l.rilevazione_id AND r.eseguita_at < now() - interval '30 days' AND (l.lat IS NOT NULL OR l.lng IS NOT NULL);
-- la scheda Google scelta per la sede: resta l'identificativo, non il nome
ALTER TABLE rete_sedi_google ALTER COLUMN nome DROP NOT NULL;
UPDATE rete_sedi_google SET nome = NULL WHERE nome IS NOT NULL;
