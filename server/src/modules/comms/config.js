// Configurazione del modulo Comunicazione (chiave `comms`). Le credenziali dei fornitori sono variabili d'ambiente del servizio (Render),
// mai nel database né nel codice.
// Decisioni del CEO (28/11/2026): email da info@toscanadiagnostica.it con Brevo; SMS e WhatsApp con Twilio ("vogliamo tornare a Twilio",
// dopo la prima scelta di Skebby). Gli SMS passano dalla regione Irlanda di Twilio (IE1, dati di numero e testo nell'Unione Europea);
// WhatsApp non è disponibile in quella regione: passa dall'infrastruttura predefinita di Twilio e da Meta (deroga accettata dal CEO).
//   COMMS_BREVO_API_KEY                                        email
//   COMMS_TWILIO_ACCOUNT_SID                                   conto Twilio
//   COMMS_TWILIO_IE1_KEY_SID, COMMS_TWILIO_IE1_KEY_SECRET      chiave API creata nella regione IE1 (SMS)
//   COMMS_TWILIO_KEY_SID, COMMS_TWILIO_KEY_SECRET              chiave API della regione predefinita (WhatsApp e modelli)
//   COMMS_SKEBBY_USER, COMMS_SKEBBY_PASSWORD                   ripiego SMS, usato solo se le chiavi IE1 di Twilio mancano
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
  twilioSid: env.COMMS_TWILIO_ACCOUNT_SID || '',
  twilioIe1Key: env.COMMS_TWILIO_IE1_KEY_SID || '', twilioIe1Secret: env.COMMS_TWILIO_IE1_KEY_SECRET || '',
  twilioKey: env.COMMS_TWILIO_KEY_SID || '', twilioSecret: env.COMMS_TWILIO_KEY_SECRET || '',
  twilioIe1Url: env.COMMS_TWILIO_IE1_URL || 'https://api.dublin.ie1.twilio.com', twilioUrl: env.COMMS_TWILIO_URL || 'https://api.twilio.com', twilioContentUrl: env.COMMS_TWILIO_CONTENT_URL || 'https://content.twilio.com',
  skebbyUser: env.COMMS_SKEBBY_USER || '',
  skebbyPassword: env.COMMS_SKEBBY_PASSWORD || '',
  skebbyUrl: env.COMMS_SKEBBY_URL || 'https://api.skebby.it/API/v1.0/REST',
  // invio a scaglioni: destinatari per giro del job (ogni minuto) e pausa fra un messaggio e l'altro
  lotto: Number(env.COMMS_LOTTO || 200),
  pausaMs: Number(env.COMMS_PAUSA_MS || 120),
};
