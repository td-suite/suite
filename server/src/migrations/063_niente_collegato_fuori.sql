-- v0.99.72 · Decisione del CEO (12/12/2026): "per me deve tutto stare nella suite. non ci deve più essere niente collegato fuori
-- eccetto portale service e sgi per ovvie ragioni di raggiungibilità."
-- I moduli non hanno più l'indirizzo dell'app di origine: nessun lancio verso l'esterno. Gli specchi di Portale Service e Portale SGI
-- non usano questa colonna (la loro origine è nelle impostazioni del modulo) e restano come sono.
UPDATE modules SET legacy_url = NULL, sso_secret = NULL, updated_at = now() WHERE legacy_url IS NOT NULL OR sso_secret IS NOT NULL;
UPDATE legacy_sources SET enabled = FALSE WHERE enabled;
