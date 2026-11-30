-- v0.99.35 (CEO, 30/11/2026): una persona, due funzioni, due mail, due accessi. Caso: il gestore esterno di un punto che è referente
-- della sede ospitante e svolge anche l'accettazione. La persona resta una sola in anagrafica (people.email è la mail della funzione
-- principale); ogni funzione in più ha la propria mail e, se serve, il proprio utente (users.function_id). Idempotente.
CREATE TABLE IF NOT EXISTS person_functions (
  id          SERIAL PRIMARY KEY,
  person_id   INT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,                                   -- es. "Accettazione", "Referente della sede ospitante"
  email       TEXT NOT NULL,
  site_id     INT REFERENCES sites(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by  INT REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS person_functions_email_uq ON person_functions (lower(email));
CREATE INDEX IF NOT EXISTS person_functions_person_idx ON person_functions (person_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS function_id INT REFERENCES person_functions(id) ON DELETE SET NULL;
ALTER TABLE people ADD COLUMN IF NOT EXISTS function_label TEXT;   -- nome della funzione principale (quella della mail della persona), facoltativo
