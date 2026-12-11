-- v0.99.70 · TuoTempo, associazione risorsa ↔ attività (CEO, 11/12/2026): "Da TuoTempo vorrei prendere l'associazione medico-prestazione
-- già contenuta nelle API e abbinarle al personale di ogni sede in Room, sezione Attività Specialistica."
-- Una riga per coppia (risorsa, attività) letta con activities?resourceid=. Sostituita a ogni allineamento riuscito; se TuoTempo non
-- applica il filtro per risorsa le righe precedenti restano e l'allineamento lo segnala.
CREATE TABLE IF NOT EXISTS tuotempo_risorsa_attivita (
  resourceid  TEXT NOT NULL,
  activityid  TEXT NOT NULL,
  synced_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (resourceid, activityid)
);
CREATE INDEX IF NOT EXISTS tuotempo_risorsa_attivita_att_idx ON tuotempo_risorsa_attivita (activityid);
ALTER TABLE tuotempo_risorse ADD COLUMN IF NOT EXISTS attivita_lette_at TIMESTAMPTZ;   -- ultima lettura riuscita delle attività della risorsa
