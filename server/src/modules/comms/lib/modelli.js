// Modelli di partenza forniti con il widget (codice stabile: il seme li aggiunge una volta e non sovrascrive le modifiche).
// Campi disponibili: {nome}, {cognome}, {organizzazione}. Scrittura dell'email: riga vuota = nuovo paragrafo, "## " = titolo,
// **grassetto**, "[Testo](https://…)" su una riga da solo = pulsante.
import { q } from '../db.js';

export const MODELLI = [
  { codice: 'EMAIL_ISTITUZIONALE', canale: 'EMAIL', categoria: 'ISTITUZIONALE', nome: 'Comunicazione istituzionale', oggetto: 'Toscana Diagnostica: [argomento]',
    corpo: 'Gentile {nome} {cognome},\n\n[Il fatto, in una frase.]\n\n[Cosa cambia per chi legge e da quando.]\n\n[Cosa deve fare, se deve fare qualcosa.]\n\nPer informazioni: info@toscanadiagnostica.it, 055 776511.\n\nCordiali saluti\nToscana Diagnostica' },
  { codice: 'EMAIL_NEWSLETTER', canale: 'EMAIL', categoria: 'PROMOZIONALE', nome: 'Newsletter', oggetto: 'Le novità di Toscana Diagnostica: [mese]',
    corpo: 'Gentile {nome},\n\n[Una riga di apertura: il tema del mese.]\n\n## [Prima notizia]\n\n[Due o tre righe. Un solo messaggio.]\n\n## [Seconda notizia]\n\n[Due o tre righe.]\n\n## [Terza notizia]\n\n[Due o tre righe.]\n\n[Scopri di più](https://www.toscanadiagnostica.it)\n\nA presto\nToscana Diagnostica' },
  { codice: 'EMAIL_NUOVA_SEDE', canale: 'EMAIL', categoria: 'PROMOZIONALE', nome: 'Apertura di una nuova sede', oggetto: 'Toscana Diagnostica apre a [città]',
    corpo: 'Gentile {nome},\n\ndal [data] Toscana Diagnostica è a [città], in [indirizzo].\n\n## Cosa trovi\n\n[Prestazioni disponibili: prelievi, diagnostica per immagini, visite specialistiche.]\n\n## Orari\n\n[Giorni e orari di apertura.]\n\n[Prenota](https://www.toscanadiagnostica.it)\n\nTi aspettiamo\nToscana Diagnostica' },
  { codice: 'EMAIL_PROMOZIONE', canale: 'EMAIL', categoria: 'PROMOZIONALE', nome: 'Promozione o campagna di prevenzione', oggetto: '[Nome della campagna]: fino al [data]',
    corpo: 'Gentile {nome},\n\n[A chi è rivolta la campagna e perché adesso.]\n\n## Cosa comprende\n\n[Prestazioni comprese.]\n\n## Condizioni\n\n[Prezzo o agevolazione, periodo di validità, sedi.]\n\n[Prenota](https://www.toscanadiagnostica.it)\n\nToscana Diagnostica' },
  { codice: 'EMAIL_MEDICI', canale: 'EMAIL', categoria: 'ISTITUZIONALE', nome: 'Aggiornamento per i medici', oggetto: 'Aggiornamento per i medici: [argomento]',
    corpo: 'Gentile dott. {cognome},\n\n[La novità: nuovo esame, nuova metodica, nuova apparecchiatura, nuovi tempi di refertazione.]\n\n## In pratica\n\n[Indicazioni, modalità di richiesta, tempi.]\n\nPer un confronto diretto: info@toscanadiagnostica.it.\n\nCordiali saluti\nLa Direzione Sanitaria\nToscana Diagnostica' },
  { codice: 'EMAIL_INTERNA', canale: 'EMAIL', categoria: 'ISTITUZIONALE', nome: 'Comunicazione al personale', oggetto: '[Argomento]',
    corpo: 'Buongiorno {nome},\n\n[Il fatto, in una frase.]\n\n[Cosa cambia, per chi e da quando.]\n\n[Cosa fare e a chi rivolgersi.]\n\nGrazie\nLa Direzione' },
  { codice: 'SMS_SERVIZIO', canale: 'SMS', categoria: 'ISTITUZIONALE', nome: 'Avviso di servizio', oggetto: null, corpo: 'Toscana Diagnostica: [avviso in una frase]. Info 055776511' },
  { codice: 'SMS_CHIUSURA', canale: 'SMS', categoria: 'ISTITUZIONALE', nome: 'Chiusura o variazione di orario', oggetto: null, corpo: 'Toscana Diagnostica: la sede di [sede] il [data] osserva orario [orario]. Info 055776511' },
  { codice: 'SMS_PROMOZIONE', canale: 'SMS', categoria: 'PROMOZIONALE', nome: 'Promozione', oggetto: null, corpo: 'Toscana Diagnostica: [offerta] fino al [data]. Prenota su toscanadiagnostica.it. Per non ricevere altri SMS scrivi a info@toscanadiagnostica.it' },
  { codice: 'WA_SERVIZIO', canale: 'WHATSAPP', categoria: 'ISTITUZIONALE', nome: 'Avviso di servizio', oggetto: null, corpo: 'Gentile {nome}, [avviso in una frase]. Toscana Diagnostica' },
  { codice: 'WA_PROMOZIONE', canale: 'WHATSAPP', categoria: 'PROMOZIONALE', nome: 'Promozione', oggetto: null, corpo: 'Gentile {nome}, [offerta] fino al [data]. Prenota su toscanadiagnostica.it. Toscana Diagnostica' },
];

export async function caricaSeme(emailMittente) {
  let n = 0;
  for (const m of MODELLI) n += (await q(`INSERT INTO modelli (codice, canale, categoria, nome, oggetto, corpo, sistema) VALUES ($1,$2,$3,$4,$5,$6,TRUE) ON CONFLICT (codice) DO NOTHING`, [m.codice, m.canale, m.categoria, m.nome, m.oggetto, m.corpo])).rowCount;
  await q(`INSERT INTO mittenti (canale, etichetta, valore, fornitore, predefinito) VALUES ('EMAIL', 'Toscana Diagnostica', $1, 'Brevo', TRUE) ON CONFLICT (canale, valore) DO NOTHING`, [emailMittente]);
  return n;
}
