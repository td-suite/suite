-- CV Box: valutazione delle candidature da parte dei responsabili di funzione (richiesta del CEO del 29/11/2026).
-- Ogni CV appartiene a una FUNZIONE; ogni funzione ha i suoi responsabili (utenti della Suite) che ricevono la notifica della candidatura
-- e la valutano. A valutazione completata vengono avvisati i destinatari dell'esito (CEO e HR Manager).
-- Nuovo profilo del modulo: CV (solo valutazione delle candidature della propria funzione, elenco chiuso in lib/access.js).
-- Chi ha già un altro profilo (es. LP) e viene nominato responsabile valuta in aggiunta a ciò che già vede.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('ADMIN','HR','VIEWER','LP','MDL','CV'));

CREATE TABLE IF NOT EXISTS cv_funzioni (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  sort_order  INT NOT NULL DEFAULT 100,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  per_professione BOOLEAN NOT NULL DEFAULT FALSE,   -- la funzione dipende dalla professione del candidato e prevale sull'area (infermieri, medici)
  parole      TEXT NOT NULL DEFAULT ''              -- parole (radici) separate da virgola cercate nel ruolo del candidato
);
CREATE TABLE IF NOT EXISTS cv_funzione_valutatori (
  funzione_id   INT NOT NULL REFERENCES cv_funzioni(id) ON DELETE CASCADE,
  suite_user_id INT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  PRIMARY KEY (funzione_id, suite_user_id)
);
CREATE TABLE IF NOT EXISTS cv_funzione_aree (
  area_id     INT PRIMARY KEY REFERENCES areas(id) ON DELETE CASCADE,
  funzione_id INT NOT NULL REFERENCES cv_funzioni(id) ON DELETE CASCADE
);
ALTER TABLE cv_box ADD COLUMN IF NOT EXISTS funzione_id INT REFERENCES cv_funzioni(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS cv_box_funzione_ix ON cv_box (funzione_id);

CREATE TABLE IF NOT EXISTS cv_valutazioni (
  id            SERIAL PRIMARY KEY,
  cv_id         INT NOT NULL REFERENCES cv_box(id) ON DELETE CASCADE,
  suite_user_id INT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  esito         TEXT CHECK (esito IN ('COLLOQUIO','IN_EVIDENZA','NON_IN_LINEA')),
  rating        INT CHECK (rating BETWEEN 1 AND 5),
  note          TEXT,
  completata_il TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (cv_id, suite_user_id)
);
-- a chi è già stata notificata una candidatura (mai due volte la stessa alla stessa persona)
CREATE TABLE IF NOT EXISTS cv_notifiche (
  cv_id         INT NOT NULL REFERENCES cv_box(id) ON DELETE CASCADE,
  suite_user_id INT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  motivo        TEXT NOT NULL DEFAULT 'ARRIVO',     -- ARRIVO, PUNTO_ZERO, MANUALE
  sent_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (cv_id, suite_user_id)
);

INSERT INTO cv_funzioni (name, sort_order, per_professione, parole) VALUES
  ('Direzione e Management', 10, FALSE, 'direttore generale,direttrice generale,general manager,amministratore delegato,dirigente,chief'),
  ('Accettazione, Retail, Comunicazione e Marketing', 20, FALSE, 'accettazione,front office,front-office,segreteria,reception,accoglienza,marketing,comunicazione,social media,grafic,retail,vendit'),
  ('Laboratorio di Analisi', 30, FALSE, 'biolog,biotecnolog,tecnico di laboratorio,tecnico sanitario di laboratorio,tslb,chimic,laboratorio,spettrometria,citogenetic,microbiolog'),
  ('Back Office Business e Flow Management', 40, FALSE, 'back office,back-office,logistic,flow,customer care,customer service,commerciale,business develop,account manager,ufficio gare'),
  ('Sicurezza e Qualità', 50, FALSE, 'qualità,quality,hsq,hse,rspp,sicurezza sul lavoro,regulatory'),
  ('Finance', 60, FALSE, 'contabil,controller,controllo di gestione,finance,finanz,tesoreria,fatturazione,amministrativ'),
  ('Infermieri, Ostetriche, Fisioterapisti', 70, TRUE, 'infermier,ostetric,fisioterap'),
  ('Medici e Specialisti', 80, TRUE, 'medico,medica chirurg,odontoiatr,cardiolog,radiologo,radiologa,dermatolog,ginecolog,ortopedic,oculist,oftalmolog,neurolog,urolog,endocrinolog,gastroenterolog,pneumolog,reumatolog,otorinolaringoiatr,angiolog,fisiatr,senolog,specialista in,medico specialista')
ON CONFLICT (name) DO NOTHING;

-- aree del modulo (unità di primo livello dell'organigramma) → funzione: proposta iniziale, si corregge in Impostazioni
INSERT INTO cv_funzione_aree (area_id, funzione_id)
SELECT a.id, f.id FROM (VALUES
  ('Direzione Generale', 'Direzione e Management'), ('Operations', 'Direzione e Management'), ('Legal, People and Organization', 'Direzione e Management'),
  ('Retail & Communications Management', 'Accettazione, Retail, Comunicazione e Marketing'), ('Network Punti Prelievo', 'Accettazione, Retail, Comunicazione e Marketing'),
  ('Laboratorio di Analisi', 'Laboratorio di Analisi'), ('Direzione Tecnica', 'Laboratorio di Analisi'), ('Lab Operations Management', 'Laboratorio di Analisi'),
  ('Preanalitica', 'Laboratorio di Analisi'), ('Core Lab', 'Laboratorio di Analisi'), ('Microbiologia', 'Laboratorio di Analisi'), ('Biologia Molecolare', 'Laboratorio di Analisi'),
  ('Anatomia Patologica', 'Laboratorio di Analisi'),
  ('Flow & Back Office Management', 'Back Office Business e Flow Management'), ('B2B', 'Back Office Business e Flow Management'),
  ('HSQ Management', 'Sicurezza e Qualità'), ('Finance', 'Finance'),
  ('Diagnostic Center', 'Medici e Specialisti'), ('Direzione Sanitaria', 'Medici e Specialisti')
) AS m(area, funzione) JOIN areas a ON lower(a.name) = lower(m.area) JOIN cv_funzioni f ON f.name = m.funzione
ON CONFLICT (area_id) DO NOTHING;

-- responsabili di funzione indicati dal CEO: si cercano per cognome e nome fra gli utenti attivi della Suite; chi manca finisce nel rapporto
CREATE TEMP TABLE _c029 (funzione TEXT, cognome TEXT, nome TEXT) ON COMMIT DROP;
-- nome e cognome dalla scheda persona dell'anagrafica unica quando l'utente è collegato a una persona
CREATE TEMP TABLE _u029 ON COMMIT DROP AS
  SELECT u.id, u.email, lower(trim(coalesce(p.last_name, u.last_name, ''))) AS cognome, lower(trim(coalesce(p.first_name, u.first_name, ''))) AS nome
    FROM public.users u LEFT JOIN public.people p ON p.id = u.person_id WHERE u.status = 'ACTIVE';
INSERT INTO _c029 VALUES
  ('Direzione e Management', 'Epifani', 'Francesco'), ('Direzione e Management', 'Corradi', 'Angelica'),
  ('Accettazione, Retail, Comunicazione e Marketing', 'Sansoni', 'Silvia'), ('Accettazione, Retail, Comunicazione e Marketing', 'Corradi', 'Angelica'),
  ('Laboratorio di Analisi', 'Zezza', 'Valentina'), ('Laboratorio di Analisi', 'Corradi', 'Angelica'),
  ('Back Office Business e Flow Management', 'Greco', 'Rosetta'), ('Back Office Business e Flow Management', 'Corradi', 'Angelica'),
  ('Sicurezza e Qualità', 'Cupelli', 'Iacopo'), ('Sicurezza e Qualità', 'Corradi', 'Angelica'),
  ('Finance', 'Malenchini', 'Vincenzo'), ('Finance', 'Corradi', 'Angelica'),
  ('Infermieri, Ostetriche, Fisioterapisti', 'Stabile', 'Federico'), ('Infermieri, Ostetriche, Fisioterapisti', 'Corradi', 'Angelica'),
  ('Medici e Specialisti', 'Epifani', 'Francesco'), ('Medici e Specialisti', 'Greco', 'Rosetta'), ('Medici e Specialisti', 'Corradi', 'Angelica');
INSERT INTO cv_funzione_valutatori (funzione_id, suite_user_id)
SELECT f.id, u.id FROM _c029 x JOIN cv_funzioni f ON f.name = x.funzione
  JOIN _u029 u ON u.cognome = lower(x.cognome) AND u.nome = lower(x.nome)
ON CONFLICT DO NOTHING;

-- destinatari dell'esito (valutazione completata): CEO e HR Manager
INSERT INTO app_settings (key, value)
SELECT 'cv_esito_destinatari', coalesce(string_agg(u.id::text, ',' ORDER BY u.id), '')
  FROM _u029 u WHERE (u.cognome = 'epifani' AND u.nome = 'francesco') OR (u.cognome = 'corradi' AND u.nome = 'angelica')
ON CONFLICT (key) DO NOTHING;

-- accesso al widget con il solo profilo CV per i responsabili che non hanno già un profilo di Gestione del Personale
-- (modulo riservato: assegnazione disposta dal titolare con la richiesta del 29/11/2026, registrata nel registro della Suite)
WITH nuovi AS (
  INSERT INTO public.grants (user_id, module_key, profile, proposed, source)
  SELECT DISTINCT v.suite_user_id, 'contracts', 'CV', FALSE, 'MANUAL' FROM cv_funzione_valutatori v
   WHERE NOT EXISTS (SELECT 1 FROM public.grants g WHERE g.user_id = v.suite_user_id AND g.module_key = 'contracts')
     AND EXISTS (SELECT 1 FROM public.modules m WHERE m.key = 'contracts')
  ON CONFLICT (user_id, module_key) DO NOTHING
  RETURNING user_id)
INSERT INTO public.audit_log (action, entity, entity_id, label, data)
SELECT 'RESTRICTED_GRANT_SET', 'user', n.user_id::text, u.email || ' → contracts:CV (responsabile di funzione per il CV Box)', jsonb_build_object('module', 'contracts', 'profile', 'CV', 'origine', 'migrazione 029')
  FROM nuovi n JOIN public.users u ON u.id = n.user_id;

INSERT INTO public.audit_log (action, entity, entity_id, label, data)
SELECT 'MIGRAZIONE_RAPPORTO', 'migration', 'contracts/029_cv_valutazione.sql', 'CV Box: funzioni e responsabili della valutazione',
  jsonb_build_object(
    'responsabili_trovati', (SELECT count(*) FROM cv_funzione_valutatori),
    'responsabili_non_trovati', coalesce((SELECT jsonb_agg(DISTINCT x.cognome || ' ' || x.nome) FROM _c029 x
        WHERE NOT EXISTS (SELECT 1 FROM _u029 u WHERE u.cognome = lower(x.cognome) AND u.nome = lower(x.nome))), '[]'::jsonb),
    'aree_senza_funzione', coalesce((SELECT jsonb_agg(a.name) FROM areas a WHERE NOT EXISTS (SELECT 1 FROM cv_funzione_aree m WHERE m.area_id = a.id)), '[]'::jsonb));
