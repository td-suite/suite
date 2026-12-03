-- v0.99.51 (CEO, 03/12/2026): "Identifica Scopesi come presidente di ODV, Cupelli membro interno, Pratovecchi membro".
-- Si applica solo ai tre membri iniziali e solo se nessun Presidente è già stato indicato a mano. Idempotente.
UPDATE membri SET carica='PRESIDENTE', tipo='ESTERNO', updated_at=now()
 WHERE lower(cognome)='scopesi' AND lower(nome)='enrico' AND NOT EXISTS (SELECT 1 FROM membri x WHERE x.carica='PRESIDENTE' AND x.attivo);
UPDATE membri SET tipo='INTERNO', updated_at=now() WHERE lower(cognome)='cupelli' AND lower(nome)='iacopo' AND tipo <> 'INTERNO';
UPDATE membri SET tipo='ESTERNO', updated_at=now() WHERE lower(cognome)='pratovecchi' AND lower(nome)='tommaso' AND carica='MEMBRO' AND tipo <> 'ESTERNO';
