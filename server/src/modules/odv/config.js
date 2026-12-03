// Configurazione del modulo Organismo di Vigilanza.
import { config as suite } from '../../config.js';

const env = process.env;
export const config = {
  baseUrl: `${suite.baseUrl}/odv`,
  // casella da cui partono convocazioni, richieste di approvazione dei verbali e flussi informativi
  mailbox: (env.ODV_MAILBOX || 'odv@toscanadiagnostica.it').trim().toLowerCase(),
  // canale di segnalazione (whistleblowing) già attivo fuori dalla Suite: il widget rimanda lì
  segnalazioniUrl: env.ODV_SEGNALAZIONI_URL || 'https://toscanadiagnostica.wbisweb.it/#/',
  societa: 'Toscana Diagnostica S.r.l.',
  // report mensile automatico: dal giorno indicato del mese, dopo l'ora indicata (ora di Roma), per il mese precedente
  reportGiorno: Number(env.ODV_REPORT_GIORNO || 3),
  reportOra: Number(env.ODV_REPORT_ORA || 8),
};
