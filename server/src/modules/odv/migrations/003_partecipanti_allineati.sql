-- v0.99.54: i componenti dell'Organismo tra i partecipanti di una riunione portavano email, nome e carica com'erano alla creazione
-- della riunione; una scheda corretta dopo (email aggiunta, Presidente nominato) non arrivava alla convocazione. Si riallineano le
-- riunioni senza verbale approvato; da qui in poi lo fa la Suite a ogni salvataggio della scheda.
UPDATE partecipanti p SET email = m.email, cognome = m.cognome, nome = m.nome, person_id = m.person_id,
       ruolo = CASE WHEN m.carica = 'PRESIDENTE' THEN 'Presidente' WHEN m.tipo = 'INTERNO' THEN 'Membro interno' ELSE 'Membro' END
  FROM membri m
 WHERE p.tipo = 'MEMBRO' AND p.membro_id = m.id
   AND NOT EXISTS (SELECT 1 FROM verbali v WHERE v.riunione_id = p.riunione_id AND v.stato = 'APPROVATO');
