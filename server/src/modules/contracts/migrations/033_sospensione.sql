-- Sospensione temporanea del rapporto (CEO, 29/11/2026): maternità, malattia, aspettativa. La persona resta in organico ma non è
-- attiva fino alla data indicata (vuota = fino a riattivazione). Il motivo è un dato particolare: lo vede solo chi gestisce le
-- Risorse umane; agli altri moduli (Room Planning) arriva soltanto "sospeso fino al".
ALTER TABLE person_ext ADD COLUMN IF NOT EXISTS suspended_from DATE;
ALTER TABLE person_ext ADD COLUMN IF NOT EXISTS suspended_until DATE;
ALTER TABLE person_ext ADD COLUMN IF NOT EXISTS suspension_reason TEXT CHECK (suspension_reason IN ('MATERNITA','MALATTIA','INFORTUNIO','ASPETTATIVA','ALTRO'));
ALTER TABLE person_ext ADD COLUMN IF NOT EXISTS suspension_note TEXT;
