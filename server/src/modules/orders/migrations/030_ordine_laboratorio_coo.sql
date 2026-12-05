-- Ordini e Magazzino v0.99.63 (CEO, 05/12/2026): l'ordine mensile del laboratorio lo approva il COO, Valentina Zezza.
-- Si imposta solo se nessuno ha ancora scelto chi approva; poi si cambia dalla pagina (Impostazioni). I destinatari restano quelli predefiniti.
UPDATE app_settings SET value = 'valentina.zezza@toscanadiagnostica.it' WHERE key = 'lab_order_approvers' AND coalesce(btrim(value), '') = '';
INSERT INTO app_settings (key, value) VALUES ('lab_order_approvers', 'valentina.zezza@toscanadiagnostica.it') ON CONFLICT (key) DO NOTHING;
