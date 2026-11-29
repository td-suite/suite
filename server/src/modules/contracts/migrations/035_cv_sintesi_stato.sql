-- Gestione del Personale v0.99.31 (CEO, 29/11/2026): la sintesi del profilo va fatta per ogni CV, anche Word. I file .doc (Word 97-2003),
-- .rtf e .odt entravano nel CV Box senza testo estratto, quindi senza sintesi: ruolo e sintesi prendevano oggetto e anteprima dell'email.
-- ai_status: OK (sintesi fatta dal CV), ERRORE (da ritentare: lo fa il job contracts:cv-sintesi), NULL (mai tentata o API non configurata).
ALTER TABLE cv_box ADD COLUMN IF NOT EXISTS ai_status TEXT CHECK (ai_status IN ('OK','ERRORE'));
ALTER TABLE cv_box ADD COLUMN IF NOT EXISTS ai_error TEXT;
ALTER TABLE cv_box ADD COLUMN IF NOT EXISTS ai_tries INT NOT NULL DEFAULT 0;
-- CV arrivati per email senza testo estratto: ruolo e sintesi non vengono dal CV. Si azzerano i ripieghi e si rimette in coda la sintesi.
UPDATE cv_box SET ai_status = 'ERRORE', ai_error = 'Testo del CV non estratto all''arrivo', role_target = NULL, summary = NULL
 WHERE ai_status IS NULL AND data IS NOT NULL AND text_excerpt IS NULL AND source LIKE 'Email %';
