-- Profilo ANAG di Gestione del Personale (CEO, 29/11/2026): liberi professionisti e anagrafica dei dipendenti, senza retribuzioni.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('ADMIN','HR','VIEWER','LP','MDL','CV','ANAG'));
