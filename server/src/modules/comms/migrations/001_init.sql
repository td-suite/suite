-- Comunicazione (chiave comms, area Direzione), v0.99.15 (CEO, 28/11/2026): contatti, consensi, liste di distribuzione uniche per tutta la
-- Suite (anche per Circolari), modelli e campagne email, SMS e WhatsApp, con i controlli prima dell'invio. Idempotente.
CREATE TABLE IF NOT EXISTS users (
  id          SERIAL PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,
  full_name   TEXT,
  role        TEXT NOT NULL DEFAULT 'VIEWER',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_log (
  id         BIGSERIAL PRIMARY KEY,
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id    INT REFERENCES users(id),
  user_name  TEXT,
  action     TEXT NOT NULL,
  entity     TEXT,
  entity_id  TEXT,
  data       JSONB
);
CREATE TABLE IF NOT EXISTS impostazioni (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

-- Contatti esterni alla Suite (medici invianti, pazienti, imprese, altri). Il personale e i clienti NON si copiano qui: le liste
-- dinamiche li leggono dall'anagrafica unica al momento dell'uso.
CREATE TABLE IF NOT EXISTS contatti (
  id             SERIAL PRIMARY KEY,
  tipo           TEXT NOT NULL DEFAULT 'ALTRO' CHECK (tipo IN ('MEDICO','PAZIENTE','CLIENTE','IMPRESA','ALTRO')),
  nome           TEXT,
  cognome        TEXT,
  organizzazione TEXT,
  email          TEXT,
  telefono       TEXT,                    -- formato internazionale +39…
  fonte          TEXT NOT NULL DEFAULT 'MANUALE',   -- MANUALE, IMPORT, STUDIOLAB, TUOTEMPO, GIPO, SITO…
  fonte_ref      TEXT,                    -- identificativo nella fonte, per riallineare senza doppioni
  note           TEXT,
  attivo         BOOLEAN NOT NULL DEFAULT TRUE,
  created_by     INT REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (coalesce(email, '') <> '' OR coalesce(telefono, '') <> '')
);
CREATE UNIQUE INDEX IF NOT EXISTS contatti_fonte_uq ON contatti (fonte, fonte_ref) WHERE fonte_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS contatti_email_idx ON contatti (lower(email));
CREATE INDEX IF NOT EXISTS contatti_tel_idx ON contatti (telefono);

-- Consenso alle comunicazioni PROMOZIONALI, per canale, con la fonte che lo ha raccolto. Vale l'ultima riga per contatto e canale;
-- un rifiuto o una revoca più recente prevale su qualunque consenso. Le comunicazioni istituzionali non passano da qui.
CREATE TABLE IF NOT EXISTS consensi (
  id           SERIAL PRIMARY KEY,
  contatto_id  INT NOT NULL REFERENCES contatti(id) ON DELETE CASCADE,
  canale       TEXT NOT NULL CHECK (canale IN ('EMAIL','SMS','WHATSAPP')),
  stato        TEXT NOT NULL CHECK (stato IN ('CONCESSO','NEGATO','REVOCATO')),
  fonte        TEXT NOT NULL,              -- dove è stato raccolto (applicazione, modulo cartaceo, sito)
  raccolto_il  DATE NOT NULL DEFAULT current_date,
  nota         TEXT,
  created_by   INT REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS consensi_contatto_idx ON consensi (contatto_id, canale, raccolto_il DESC, id DESC);

-- Esclusioni permanenti per indirizzo: valgono per TUTTE le liste e tutte le finalità (disiscrizioni, rimbalzi, reclami, scelta manuale)
CREATE TABLE IF NOT EXISTS esclusioni (
  id         SERIAL PRIMARY KEY,
  canale     TEXT NOT NULL CHECK (canale IN ('EMAIL','SMS','WHATSAPP')),
  indirizzo  TEXT NOT NULL,
  motivo     TEXT NOT NULL CHECK (motivo IN ('DISISCRIZIONE','RIMBALZO','RECLAMO','MANUALE')),
  nota       TEXT,
  campagna_id INT,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (canale, indirizzo)
);

-- Liste di distribuzione. STATICA: contatti scelti e indirizzi incollati. DINAMICA: una regola letta al momento dell'uso
-- (personale della Suite per tipo e struttura, clienti, contatti per tipo). per_circolari: la lista è disponibile nel widget Circolari.
CREATE TABLE IF NOT EXISTS liste (
  id            SERIAL PRIMARY KEY,
  nome          TEXT NOT NULL,
  descrizione   TEXT,
  tipo          TEXT NOT NULL DEFAULT 'STATICA' CHECK (tipo IN ('STATICA','DINAMICA')),
  regola        JSONB NOT NULL DEFAULT '{}'::jsonb,
  per_circolari BOOLEAN NOT NULL DEFAULT FALSE,
  attiva        BOOLEAN NOT NULL DEFAULT TRUE,
  created_by    INT REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS liste_nome_uq ON liste (lower(nome));
CREATE TABLE IF NOT EXISTS lista_contatti (
  lista_id    INT NOT NULL REFERENCES liste(id) ON DELETE CASCADE,
  contatto_id INT NOT NULL REFERENCES contatti(id) ON DELETE CASCADE,
  PRIMARY KEY (lista_id, contatto_id)
);

CREATE TABLE IF NOT EXISTS modelli (
  id         SERIAL PRIMARY KEY,
  canale     TEXT NOT NULL CHECK (canale IN ('EMAIL','SMS','WHATSAPP')),
  nome       TEXT NOT NULL,
  categoria  TEXT NOT NULL DEFAULT 'ISTITUZIONALE',
  oggetto    TEXT,
  corpo      TEXT NOT NULL,
  sistema    BOOLEAN NOT NULL DEFAULT FALSE,   -- modello di partenza fornito con il widget
  codice     TEXT UNIQUE,                      -- solo per i modelli di sistema
  created_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Mittenti: email (uno, info@), alias SMS letti dal fornitore, numeri WhatsApp quando ci sarà un fornitore
CREATE TABLE IF NOT EXISTS mittenti (
  id          SERIAL PRIMARY KEY,
  canale      TEXT NOT NULL CHECK (canale IN ('EMAIL','SMS','WHATSAPP')),
  etichetta   TEXT NOT NULL,
  valore      TEXT NOT NULL,
  fornitore   TEXT,
  attivo      BOOLEAN NOT NULL DEFAULT TRUE,
  predefinito BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (canale, valore)
);

CREATE TABLE IF NOT EXISTS campagne (
  id             SERIAL PRIMARY KEY,
  nome           TEXT NOT NULL,
  finalita       TEXT NOT NULL DEFAULT 'ISTITUZIONALE' CHECK (finalita IN ('ISTITUZIONALE','PROMOZIONALE')),
  canale         TEXT NOT NULL CHECK (canale IN ('EMAIL','SMS','WHATSAPP')),
  liste          INT[] NOT NULL DEFAULT '{}',
  oggetto        TEXT,
  corpo          TEXT NOT NULL DEFAULT '',
  mittente_id    INT REFERENCES mittenti(id),
  stato          TEXT NOT NULL DEFAULT 'BOZZA' CHECK (stato IN ('BOZZA','IN_APPROVAZIONE','APPROVATA','IN_INVIO','INVIATA','ANNULLATA')),
  programmata_il TIMESTAMPTZ,
  destinatari_n  INT,
  esclusi_n      INT,
  costo_stimato  NUMERIC(10,2),
  prova_il       TIMESTAMPTZ,
  created_by     INT REFERENCES users(id),
  richiesta_da   INT REFERENCES users(id),
  richiesta_il   TIMESTAMPTZ,
  approvata_da   INT REFERENCES users(id),
  approvata_il   TIMESTAMPTZ,
  avviata_da     INT REFERENCES users(id),
  avviata_il     TIMESTAMPTZ,
  conclusa_il    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Una riga per destinatario della campagna: la fotografia fatta all'avvio (chi parte e chi è escluso, con il motivo)
CREATE TABLE IF NOT EXISTS invii (
  id          BIGSERIAL PRIMARY KEY,
  campagna_id INT NOT NULL REFERENCES campagne(id) ON DELETE CASCADE,
  indirizzo   TEXT NOT NULL,
  nome        TEXT,
  dati        JSONB NOT NULL DEFAULT '{}'::jsonb,
  stato       TEXT NOT NULL DEFAULT 'IN_CODA' CHECK (stato IN ('IN_CODA','INVIATO','FALLITO','ESCLUSO')),
  motivo      TEXT,
  token       TEXT UNIQUE,
  fornitore_id TEXT,
  inviato_il  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (campagna_id, indirizzo)
);
CREATE INDEX IF NOT EXISTS invii_coda_idx ON invii (campagna_id, stato);
CREATE INDEX IF NOT EXISTS invii_indirizzo_idx ON invii (indirizzo, inviato_il);
