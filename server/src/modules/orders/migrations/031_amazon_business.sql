-- Canale Amazon Business (v0.99.75, CEO 14/12/2026): spese minute e cancelleria. Articoli con source 'AMAZON' e ASIN; un ordine
-- approvato con articoli Amazon parte verso la Ordering API di Amazon Business (orders.channel = 'AMAZON'), misto si divide come per
-- il Magazzino TD (ordine figlio <numero>-AMZ). All'arrivo della merce la conferma carica la giacenza della sede. Idempotente.
ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_source_check;
ALTER TABLE articles ADD CONSTRAINT articles_source_check CHECK (source IN ('MOD252','SILVA','MANUALE','TD','LAB','AMAZON'));
ALTER TABLE articles ADD COLUMN IF NOT EXISTS asin TEXT;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS amazon_price NUMERIC(12,2);        -- prezzo unitario atteso (IVA esclusa): salvaguardia del prezzo
CREATE UNIQUE INDEX IF NOT EXISTS articles_asin_uq ON articles (upper(asin)) WHERE source = 'AMAZON' AND asin IS NOT NULL;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_channel_check;
ALTER TABLE orders ADD CONSTRAINT orders_channel_check CHECK (channel IN ('SILVA','TD','AMAZON'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_external_id TEXT;             -- identificativo nostro passato ad Amazon (externalId)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_status TEXT;                  -- DA_INVIARE | PROVA | ACCETTATO | PARZIALE | RIFIUTATO | SPEDITO | ERRORE
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_order_ids TEXT[] NOT NULL DEFAULT '{}';   -- numeri d'ordine Amazon (possono essere più di uno)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_sent_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_checked_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_send_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_last_error TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_total NUMERIC(12,2);          -- totale accettato da Amazon
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_result JSONB;                 -- esito letto: righe accettate e rifiutate, spedizioni, consegna prevista
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_trial BOOLEAN NOT NULL DEFAULT FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS orders_amazon_external_uq ON orders (amazon_external_id) WHERE amazon_external_id IS NOT NULL;

INSERT INTO categories (code, name, icon, sort) VALUES ('CANCELLERIA', 'Cancelleria e spese minute', 'kit', 98) ON CONFLICT (code) DO NOTHING;
-- Statistiche dei consumi (v0.99.75): scarichi per mese
CREATE INDEX IF NOT EXISTS packages_used_idx ON packages (used_at) WHERE used_at IS NOT NULL;
