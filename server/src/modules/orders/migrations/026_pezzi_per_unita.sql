-- Ordini v0.99.31 (CEO, 29/11/2026): le confezioni al mese si ottengono dividendo il consumo (pezzi) per i pezzi contenuti nella confezione.
-- Gli articoli del catalogo Silva nascono con pack_size = 1 perché l'unità che si ordina a Silva è la confezione ("Provetta ... 1x100pz."):
-- pack_size NON si tocca (moltiplica le quantità inviate a Silva). I pezzi contenuti in una unità di catalogo vanno in unit_pieces,
-- letti dalla descrizione (1x100pz → 100, "100 pz." → 100, "Sfusi 1pz." → 1) e correggibili dall'Area Operations nella scheda articolo.
-- Pezzi per confezione ordinata = pack_size × coalesce(unit_pieces, 1). Idempotente.
ALTER TABLE articles ADD COLUMN IF NOT EXISTS unit_pieces INT CHECK (unit_pieces > 0);
UPDATE articles SET unit_pieces = nullif((regexp_match(name, '(\d{1,3})\s*x\s*(\d{1,5})\s*(?:pz|pezzi)', 'i'))[1]::int * (regexp_match(name, '(\d{1,3})\s*x\s*(\d{1,5})\s*(?:pz|pezzi)', 'i'))[2]::int, 0)
 WHERE unit_pieces IS NULL AND pack_size = 1 AND name ~* '\d{1,3}\s*x\s*\d{1,5}\s*(pz|pezzi)';
UPDATE articles SET unit_pieces = nullif((regexp_match(name, '(\d{1,5})\s*(?:pz|pezzi)', 'i'))[1]::int, 0)
 WHERE unit_pieces IS NULL AND pack_size = 1 AND name ~* '\d{1,5}\s*(pz|pezzi)';
