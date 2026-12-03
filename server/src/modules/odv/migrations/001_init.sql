-- Organismo di Vigilanza (v0.99.49, CEO 03/12/2026): gestione dell'ODV ex D.Lgs. 231/2001. Membri con profilo e CV, documenti (Modello
-- 231, Codice etico, Regolamento ODV) con le revisioni, calendario delle riunioni con presenze e audizioni, convocazioni da odv@,
-- verbali con firma del redattore e approvazione degli altri membri (giorno e ora registrati), flussi informativi verso l'ODV con il
-- report mensile, piano di vigilanza e rilievi. Nativo, si avvia vuoto. Idempotente.
CREATE TABLE IF NOT EXISTS users (
  id          SERIAL PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,
  full_name   TEXT,
  role        TEXT NOT NULL DEFAULT 'DIREZIONE',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS impostazioni (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS membri (
  id           SERIAL PRIMARY KEY,
  cognome      TEXT NOT NULL,
  nome         TEXT NOT NULL,
  tipo         TEXT NOT NULL DEFAULT 'ESTERNO' CHECK (tipo IN ('INTERNO', 'ESTERNO')),
  carica       TEXT NOT NULL DEFAULT 'MEMBRO' CHECK (carica IN ('PRESIDENTE', 'MEMBRO')),
  email        TEXT,
  telefono     TEXT,
  qualifica    TEXT,                       -- es. avvocato penalista, dottore commercialista, responsabile Sicurezza e Qualità
  profilo      TEXT,                       -- profilo professionale (testo)
  person_id    INT,                        -- persona dell'anagrafica unica (public.people)
  nominato_il  DATE,
  scadenza     DATE,
  attivo       BOOLEAN NOT NULL DEFAULT true,
  cessato_il   DATE,
  cv           BYTEA, cv_nome TEXT, cv_mime TEXT, cv_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- composizione indicata dal CEO: due membri esterni e un membro interno
INSERT INTO membri (cognome, nome, tipo) SELECT v.c, v.n, v.t FROM (VALUES ('Scopesi', 'Enrico', 'ESTERNO'), ('Pratovecchi', 'Tommaso', 'ESTERNO'), ('Cupelli', 'Iacopo', 'INTERNO')) v(c, n, t)
 WHERE NOT EXISTS (SELECT 1 FROM membri);

CREATE TABLE IF NOT EXISTS documenti (
  id           SERIAL PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('MODELLO_231', 'CODICE_ETICO', 'REGOLAMENTO_ODV', 'NOMINA', 'ALTRO')),
  titolo       TEXT NOT NULL,
  revisione    TEXT,
  data_doc     DATE,
  approvato_da TEXT,                       -- es. "CdA del 12/05/2026"
  note         TEXT,
  file         BYTEA NOT NULL, nome TEXT NOT NULL, mime TEXT, bytes INT, sha256 TEXT,
  corrente     BOOLEAN NOT NULL DEFAULT true,   -- la revisione in vigore del suo tipo; le precedenti restano in archivio
  caricato_da  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS documenti_kind_idx ON documenti (kind, corrente);

CREATE TABLE IF NOT EXISTS riunioni (
  id           SERIAL PRIMARY KEY,
  anno         INT NOT NULL,
  numero       INT NOT NULL,
  data         DATE NOT NULL,
  ora_inizio   TEXT NOT NULL DEFAULT '10:00',
  ora_fine     TEXT,
  luogo        TEXT,
  modalita     TEXT NOT NULL DEFAULT 'PRESENZA' CHECK (modalita IN ('PRESENZA', 'REMOTO', 'MISTA')),
  collegamento TEXT,
  tipo         TEXT NOT NULL DEFAULT 'ORDINARIA' CHECK (tipo IN ('ORDINARIA', 'STRAORDINARIA')),
  odg          JSONB NOT NULL DEFAULT '[]'::jsonb,       -- [{ titolo, relatore }]
  note         TEXT,
  stato        TEXT NOT NULL DEFAULT 'PIANIFICATA' CHECK (stato IN ('PIANIFICATA', 'CONVOCATA', 'SVOLTA', 'ANNULLATA')),
  convocata_at TIMESTAMPTZ, convocata_da TEXT, convocazione_pdf BYTEA, convocazione_docx BYTEA, convocazione_destinatari TEXT,
  ora_inizio_effettiva TEXT, ora_fine_effettiva TEXT,
  created_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (anno, numero)
);
CREATE TABLE IF NOT EXISTS partecipanti (
  id           SERIAL PRIMARY KEY,
  riunione_id  INT NOT NULL REFERENCES riunioni(id) ON DELETE CASCADE,
  tipo         TEXT NOT NULL CHECK (tipo IN ('MEMBRO', 'INTERNO', 'ESTERNO')),   -- membro ODV; audizione di personale interno; persona esterna
  membro_id    INT REFERENCES membri(id),
  person_id    INT,
  cognome      TEXT NOT NULL, nome TEXT NOT NULL,
  ruolo        TEXT,                       -- funzione o motivo dell'audizione
  email        TEXT,
  documento_tipo TEXT, documento_numero TEXT,           -- esterni: documento di identità
  invitato     BOOLEAN NOT NULL DEFAULT false,
  presente     BOOLEAN,                    -- null = non ancora rilevato
  collegato    BOOLEAN NOT NULL DEFAULT false,          -- presente da remoto
  nota         TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS partecipanti_membro_uq ON partecipanti (riunione_id, membro_id) WHERE membro_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS partecipanti_person_uq ON partecipanti (riunione_id, person_id) WHERE person_id IS NOT NULL AND membro_id IS NULL;

CREATE TABLE IF NOT EXISTS verbali (
  id           SERIAL PRIMARY KEY,
  riunione_id  INT NOT NULL UNIQUE REFERENCES riunioni(id) ON DELETE RESTRICT,
  anno         INT NOT NULL, numero INT NOT NULL,
  stato        TEXT NOT NULL DEFAULT 'BOZZA' CHECK (stato IN ('BOZZA', 'IN_APPROVAZIONE', 'APPROVATO')),
  contenuto    JSONB NOT NULL DEFAULT '{}'::jsonb,      -- { premessa, punti: [{ titolo, discussione, decisioni }], varie, chiusura }
  redatto_da   INT REFERENCES membri(id),
  chiuso_at    TIMESTAMPTZ,                -- firma del redattore
  approvato_at TIMESTAMPTZ,                -- ultima approvazione
  docx         BYTEA, pdf BYTEA, sha256 TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS verbale_firme (
  id           SERIAL PRIMARY KEY,
  verbale_id   INT NOT NULL REFERENCES verbali(id) ON DELETE CASCADE,
  membro_id    INT NOT NULL REFERENCES membri(id),
  ruolo        TEXT NOT NULL CHECK (ruolo IN ('REDATTORE', 'APPROVATORE')),
  esito        TEXT CHECK (esito IN ('APPROVATO', 'RESPINTO')),
  firmato_at   TIMESTAMPTZ,
  nota         TEXT,
  richiesto_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (verbale_id, membro_id)
);

CREATE TABLE IF NOT EXISTS flussi (
  id           SERIAL PRIMARY KEY,
  tipo         TEXT NOT NULL DEFAULT 'REPORT_MENSILE' CHECK (tipo IN ('REPORT_MENSILE', 'COMUNICAZIONE')),
  periodo      TEXT,                       -- AAAA-MM
  titolo       TEXT NOT NULL,
  origine      TEXT NOT NULL DEFAULT 'MANUALE' CHECK (origine IN ('AUTOMATICO', 'MANUALE')),
  dati         JSONB,
  testo        TEXT,
  docx         BYTEA, pdf BYTEA, allegato BYTEA, allegato_nome TEXT, allegato_mime TEXT,
  generato_da  TEXT, generato_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  inviato_at   TIMESTAMPTZ, destinatari TEXT, invio_esito TEXT
);
CREATE INDEX IF NOT EXISTS flussi_periodo_idx ON flussi (tipo, periodo);
CREATE TABLE IF NOT EXISTS report_note (
  periodo      TEXT PRIMARY KEY,           -- AAAA-MM
  operazioni_straordinarie TEXT,
  note         TEXT,
  updated_by   TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attivita (
  id           SERIAL PRIMARY KEY,
  anno         INT NOT NULL,
  area         TEXT,                       -- area a rischio o processo sensibile del Modello
  titolo       TEXT NOT NULL,
  descrizione  TEXT,
  membro_id    INT REFERENCES membri(id),
  scadenza     DATE,
  stato        TEXT NOT NULL DEFAULT 'PIANIFICATA' CHECK (stato IN ('PIANIFICATA', 'IN_CORSO', 'CONCLUSA', 'ANNULLATA')),
  esito        TEXT,
  riunione_id  INT REFERENCES riunioni(id) ON DELETE SET NULL,
  conclusa_il  DATE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rilievi (
  id           SERIAL PRIMARY KEY,
  titolo       TEXT NOT NULL,
  descrizione  TEXT,
  gravita      TEXT NOT NULL DEFAULT 'MEDIA' CHECK (gravita IN ('BASSA', 'MEDIA', 'ALTA')),
  destinatario TEXT,                       -- funzione aziendale a cui è rivolto
  azione       TEXT,                       -- azione richiesta
  scadenza     DATE,
  stato        TEXT NOT NULL DEFAULT 'APERTO' CHECK (stato IN ('APERTO', 'IN_CORSO', 'CHIUSO')),
  riscontro    TEXT,
  riunione_id  INT REFERENCES riunioni(id) ON DELETE SET NULL,
  chiuso_il    DATE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS registro (
  id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(), utente TEXT, azione TEXT NOT NULL, entita TEXT, entita_id INT, dettaglio JSONB
);
