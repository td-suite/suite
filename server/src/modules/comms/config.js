// Configurazione del modulo Comunicazione (chiave `comms`). Le credenziali dei fornitori sono variabili d'ambiente del servizio (Render),
// mai nel database né nel codice: COMMS_BREVO_API_KEY (email), COMMS_SKEBBY_USER e COMMS_SKEBBY_PASSWORD (SMS).
// Decisioni del CEO (28/11/2026): email da info@toscanadiagnostica.it con un servizio di invio dedicato; SMS con Skebby; nessun dato fuori
// dall'Unione Europea. WhatsApp resta predisposto finché non si sceglie un fornitore europeo.
import { config as suite } from '../../config.js';

const env = process.env;
export const KEY = 'comms';
export const config = {
  appName: 'Comunicazione',
  baseUrl: suite.baseUrl,
  mittenteEmail: env.COMMS_EMAIL_FROM || 'info@toscanadiagnostica.it',
  mittenteNome: env.COMMS_EMAIL_FROM_NAME || 'Toscana Diagnostica',
  brevoKey: env.COMMS_BREVO_API_KEY || '',
  brevoUrl: env.COMMS_BREVO_URL || 'https://api.brevo.com/v3',
  skebbyUser: env.COMMS_SKEBBY_USER || '',
  skebbyPassword: env.COMMS_SKEBBY_PASSWORD || '',
  skebbyUrl: env.COMMS_SKEBBY_URL || 'https://api.skebby.it/API/v1.0/REST',
  // invio a scaglioni: destinatari per giro del job (ogni minuto) e pausa fra un messaggio e l'altro
  lotto: Number(env.COMMS_LOTTO || 200),
  pausaMs: Number(env.COMMS_PAUSA_MS || 120),
};
