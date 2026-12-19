-- Business Hub v0.99.89 · le email di mittenti automatici (newsletter, ricevute, notifiche di piattaforme) non sono posta da assegnare.
-- Quelle già arrivate e non assegnate passano tra i messaggi automatici; restano leggibili e ripristinabili dalla pagina Posta.
UPDATE email_in SET stato = 'IGNORATO', come = 'mittente automatico (newsletter, ricevute, notifiche)'
 WHERE stato = 'DA_ASSEGNARE' AND account_id IS NULL AND from_email IS NOT NULL AND (
   split_part(lower(from_email), '@', 1) ~ '^(no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer(-daemon)?|postmaster|bounces?|newsletter|news|notifications?|notify|alerts?|receipts?|billing|invoices?|updates?|marketing|promo|digest|automated)([+\-_.].*)?$'
   OR split_part(lower(from_email), '@', 2) ~ '(^|\.)(e?mail|em|e|news|newsletter|mailer|notifications?|notify|mktg|marketing|bounce|send|sendgrid|amazonses|mailchimp|mcsv|mailgun|sparkpostmail|hubspotemail)\.[^@]+$'
   OR split_part(lower(from_email), '@', 2) ~ '(^|\.)(stripe\.com|render\.com|shopify\.com|sendgrid\.net|amazonses\.com|mailchimp\.com|mailgun\.org|linkedin\.com|facebookmail\.com|accounts\.google\.com|github\.com|canva\.com|paypal\.(com|it))$');
