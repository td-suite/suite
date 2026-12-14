-- Connettore Amazon Business (v0.99.75, CEO 14/12/2026): Ordering API per le spese minute e la cancelleria. Credenziali Login with
-- Amazon (client id, client secret, refresh token) cifrate come per gli altri connettori. Nasce spento e in modalità di prova.
ALTER TABLE public.connectors DROP CONSTRAINT IF EXISTS connectors_kind_check;
ALTER TABLE public.connectors ADD CONSTRAINT connectors_kind_check CHECK (kind IN ('STUDIOLAB','GIPO','TUOTEMPO','SILVA','OPENAPI','GOOGLE','AMAZON'));
INSERT INTO public.connectors (kind, name, base_url, auth_kind, enabled, settings) VALUES
  ('AMAZON', 'Amazon Business (Ordering API)', 'https://eu.business-api.amazon.com', 'OAUTH2', FALSE, '{"region":"IT","trial_mode":true,"push_orders":false}')
ON CONFLICT (kind) DO NOTHING;
