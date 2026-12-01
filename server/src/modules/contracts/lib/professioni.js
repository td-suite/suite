// Professioni sanitarie e specialità (elenco fornito dal CEO il 28/11/2026, file professioni_sanitarie_e_specialita_mediche.xlsx).
// Annidamento: area o classe professionale → professione → area di specializzazione → classe di specializzazione → specialità
// (D.I. 68/2015 e s.m.i.). Generato dal file: per cambiarlo si rigenera, non si corregge a mano. La stessa lista sta nel server
// (server/src/modules/contracts/lib/professioni.js) e nel web (web/src/modules/contracts/professioni.js).
export const ALTRO = 'Altro';
export const PROFESSIONI = [
 {
  "gruppo": "Professioni sanitarie (ordini principali)",
  "professione": "Medico chirurgo",
  "specialita": [
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Medicina interna"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Medicina d'emergenza-urgenza"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Geriatria"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Medicina dello sport e dell'esercizio fisico"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Medicina termale"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Oncologia medica"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Medicina di comunità e delle cure primarie"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Medicina e cure palliative"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Allergologia ed immunologia clinica"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Dermatologia e venereologia"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Ematologia"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Endocrinologia e malattie del metabolismo"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Scienza dell'alimentazione"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Malattie dell'apparato digerente"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Malattie dell'apparato cardiovascolare"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Malattie dell'apparato respiratorio"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Malattie infettive e tropicali"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Nefrologia"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica Generale e Specialistica",
    "nome": "Reumatologia"
   },
   {
    "area": "Area Medica",
    "classe": "Classe delle Neuroscienze e Scienze Cliniche del Comportamento",
    "nome": "Neurologia"
   },
   {
    "area": "Area Medica",
    "classe": "Classe delle Neuroscienze e Scienze Cliniche del Comportamento",
    "nome": "Neuropsichiatria infantile"
   },
   {
    "area": "Area Medica",
    "classe": "Classe delle Neuroscienze e Scienze Cliniche del Comportamento",
    "nome": "Psichiatria"
   },
   {
    "area": "Area Medica",
    "classe": "Classe della Medicina Clinica dell'Età Evolutiva",
    "nome": "Pediatria"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie Generali e Specialistiche",
    "nome": "Chirurgia generale"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie Generali e Specialistiche",
    "nome": "Chirurgia pediatrica"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie Generali e Specialistiche",
    "nome": "Chirurgia plastica, ricostruttiva ed estetica"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie Generali e Specialistiche",
    "nome": "Ginecologia ed ostetricia"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie Generali e Specialistiche",
    "nome": "Ortopedia e traumatologia"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie Generali e Specialistiche",
    "nome": "Urologia"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie del Distretto Testa e Collo",
    "nome": "Chirurgia maxillo-facciale"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie del Distretto Testa e Collo",
    "nome": "Neurochirurgia"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie del Distretto Testa e Collo",
    "nome": "Oftalmologia"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie del Distretto Testa e Collo",
    "nome": "Otorinolaringoiatria"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie Cardio-Toraco-Vascolari",
    "nome": "Cardiochirurgia"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie Cardio-Toraco-Vascolari",
    "nome": "Chirurgia toracica"
   },
   {
    "area": "Area Chirurgica",
    "classe": "Classe delle Chirurgie Cardio-Toraco-Vascolari",
    "nome": "Chirurgia vascolare"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe della Medicina Diagnostica e di Laboratorio",
    "nome": "Anatomia patologica"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe della Medicina Diagnostica e di Laboratorio",
    "nome": "Microbiologia e virologia"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe della Medicina Diagnostica e di Laboratorio",
    "nome": "Patologia clinica e biochimica clinica"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe della Diagnostica per Immagini e Radioterapia",
    "nome": "Radiodiagnostica"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe della Diagnostica per Immagini e Radioterapia",
    "nome": "Radioterapia"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe della Diagnostica per Immagini e Radioterapia",
    "nome": "Medicina nucleare"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe dei Servizi Clinici Specialistici",
    "nome": "Anestesia, rianimazione, terapia intensiva e del dolore"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe dei Servizi Clinici Specialistici",
    "nome": "Audiologia e foniatria"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe dei Servizi Clinici Specialistici",
    "nome": "Medicina fisica e riabilitativa"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe dei Servizi Clinici Specialistici Biomedici",
    "nome": "Genetica medica"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe dei Servizi Clinici Specialistici Biomedici",
    "nome": "Farmacologia e tossicologia clinica"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe della Sanità Pubblica",
    "nome": "Igiene e medicina preventiva"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe della Sanità Pubblica",
    "nome": "Medicina del lavoro"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe della Sanità Pubblica",
    "nome": "Medicina legale"
   },
   {
    "area": "Area Servizi Clinici",
    "classe": "Classe della Sanità Pubblica",
    "nome": "Statistica sanitaria e biometria"
   }
  ]
 },
 {
  "gruppo": "Professioni sanitarie (ordini principali)",
  "professione": "Odontoiatra",
  "specialita": [
   {
    "area": "Area Servizi Clinici (riservata odontoiatri)",
    "classe": "Classe delle Specializzazioni in Odontoiatria",
    "nome": "Chirurgia orale"
   },
   {
    "area": "Area Servizi Clinici (riservata odontoiatri)",
    "classe": "Classe delle Specializzazioni in Odontoiatria",
    "nome": "Ortognatodonzia"
   },
   {
    "area": "Area Servizi Clinici (riservata odontoiatri)",
    "classe": "Classe delle Specializzazioni in Odontoiatria",
    "nome": "Odontoiatria pediatrica"
   }
  ]
 },
 {
  "gruppo": "Professioni sanitarie (ordini principali)",
  "professione": "Farmacista",
  "specialita": [
   {
    "area": "Area Servizi Clinici (riservata farmacisti)",
    "classe": "Classe della Farmaceutica",
    "nome": "Farmacia ospedaliera"
   }
  ]
 },
 {
  "gruppo": "Professioni sanitarie (ordini principali)",
  "professione": "Medico veterinario",
  "specialita": []
 },
 {
  "gruppo": "Professioni sanitarie (ordini principali)",
  "professione": "Psicologo",
  "specialita": []
 },
 {
  "gruppo": "Professioni sanitarie (ordini principali)",
  "professione": "Biologo",
  "specialita": []
 },
 {
  "gruppo": "Professioni sanitarie (ordini principali)",
  "professione": "Chimico",
  "specialita": []
 },
 {
  "gruppo": "Professioni sanitarie (ordini principali)",
  "professione": "Fisico",
  "specialita": [
   {
    "area": "Area Servizi Clinici (riservata fisici)",
    "classe": "Classe della Fisica Sanitaria",
    "nome": "Fisica medica"
   }
  ]
 },
 {
  "gruppo": "L/SNT1 – Infermieristiche e ostetrica",
  "professione": "Infermiere",
  "specialita": []
 },
 {
  "gruppo": "L/SNT1 – Infermieristiche e ostetrica",
  "professione": "Infermiere pediatrico",
  "specialita": []
 },
 {
  "gruppo": "L/SNT1 – Infermieristiche e ostetrica",
  "professione": "Ostetrica/o",
  "specialita": []
 },
 {
  "gruppo": "L/SNT2 – Riabilitazione",
  "professione": "Podologo",
  "specialita": []
 },
 {
  "gruppo": "L/SNT2 – Riabilitazione",
  "professione": "Fisioterapista",
  "specialita": []
 },
 {
  "gruppo": "L/SNT2 – Riabilitazione",
  "professione": "Logopedista",
  "specialita": []
 },
 {
  "gruppo": "L/SNT2 – Riabilitazione",
  "professione": "Ortottista – Assistente di oftalmologia",
  "specialita": []
 },
 {
  "gruppo": "L/SNT2 – Riabilitazione",
  "professione": "Terapista della neuro e psicomotricità dell'età evolutiva",
  "specialita": []
 },
 {
  "gruppo": "L/SNT2 – Riabilitazione",
  "professione": "Tecnico della riabilitazione psichiatrica",
  "specialita": []
 },
 {
  "gruppo": "L/SNT2 – Riabilitazione",
  "professione": "Terapista occupazionale",
  "specialita": []
 },
 {
  "gruppo": "L/SNT2 – Riabilitazione",
  "professione": "Educatore professionale",
  "specialita": []
 },
 {
  "gruppo": "L/SNT3 – Tecnico-sanitarie (Area tecnico-diagnostica)",
  "professione": "Tecnico audiometrista",
  "specialita": []
 },
 {
  "gruppo": "L/SNT3 – Tecnico-sanitarie (Area tecnico-diagnostica)",
  "professione": "Tecnico sanitario di laboratorio biomedico",
  "specialita": []
 },
 {
  "gruppo": "L/SNT3 – Tecnico-sanitarie (Area tecnico-diagnostica)",
  "professione": "Tecnico sanitario di radiologia medica",
  "specialita": []
 },
 {
  "gruppo": "L/SNT3 – Tecnico-sanitarie (Area tecnico-diagnostica)",
  "professione": "Tecnico di neurofisiopatologia",
  "specialita": []
 },
 {
  "gruppo": "L/SNT3 – Tecnico-sanitarie (Area tecnico-assistenziale)",
  "professione": "Tecnico ortopedico",
  "specialita": []
 },
 {
  "gruppo": "L/SNT3 – Tecnico-sanitarie (Area tecnico-assistenziale)",
  "professione": "Tecnico audioprotesista",
  "specialita": []
 },
 {
  "gruppo": "L/SNT3 – Tecnico-sanitarie (Area tecnico-assistenziale)",
  "professione": "Tecnico della fisiopatologia cardiocircolatoria e perfusione cardiovascolare",
  "specialita": []
 },
 {
  "gruppo": "L/SNT3 – Tecnico-sanitarie (Area tecnico-assistenziale)",
  "professione": "Igienista dentale",
  "specialita": []
 },
 {
  "gruppo": "L/SNT3 – Tecnico-sanitarie (Area tecnico-assistenziale)",
  "professione": "Dietista",
  "specialita": []
 },
 {
  "gruppo": "L/SNT4 – Prevenzione",
  "professione": "Tecnico della prevenzione nell'ambiente e nei luoghi di lavoro",
  "specialita": []
 },
 {
  "gruppo": "L/SNT4 – Prevenzione",
  "professione": "Assistente sanitario",
  "specialita": []
 }
];

export const professione = (nome) => PROFESSIONI.find((p) => p.professione === nome) || null;
/**
 * Disciplina del professionista dalla scelta nelle tendine: la specialità se c'è, altrimenti la professione; con "Altro" il testo
 * scritto a mano. Ritorna { ok, disciplina, errore }.
 */
export function disciplinaDa({ profession, specialty, discipline }) {
  const libero = String(discipline || '').trim();
  if (!profession) return { ok: Boolean(libero), disciplina: libero || null, errore: libero ? null : 'Scegli la professione' };
  if (profession === ALTRO) return libero ? { ok: true, disciplina: libero } : { ok: false, disciplina: null, errore: 'Con "Altro" la disciplina va scritta a mano' };
  const p = professione(profession);
  if (!p) return { ok: false, disciplina: null, errore: `Professione non in elenco: ${profession}` };
  if (!specialty) return { ok: true, disciplina: p.professione };
  if (!p.specialita.some((s) => s.nome === specialty)) return { ok: false, disciplina: null, errore: `"${specialty}" non è una specialità di ${p.professione}` };
  return { ok: true, disciplina: specialty };
}
/** Scelta nelle tendine a partire da una disciplina scritta a mano in passato: la specialità o la professione con lo stesso nome, altrimenti "Altro". */
export function sceltaDa(discipline) {
  const t = String(discipline || '').trim().toLowerCase();
  if (!t) return { profession: '', specialty: '' };
  for (const p of PROFESSIONI) { const s = p.specialita.find((x) => x.nome.toLowerCase() === t); if (s) return { profession: p.professione, specialty: s.nome }; }
  const p = PROFESSIONI.find((x) => x.professione.toLowerCase() === t);
  return p ? { profession: p.professione, specialty: '' } : { profession: ALTRO, specialty: '' };
}

/**
 * Professione dell'elenco riconosciuta in un testo libero scritto in passato ("Infermiere (prelievi e assistenza sanitaria)",
 * "Anatomia Patologica e Direzione Sanitaria"): il testo intero, poi la parte prima della parentesi, poi il primo elemento di un elenco.
 * Ritorna { profession, specialty } oppure null se nessuna parte corrisponde a una professione o a una specialità dell'elenco. Pura.
 */
export function professioneDaTesto(testo) {
  const t = String(testo || '').trim();
  if (!t) return null;
  const prove = [t, t.split('(')[0], t.split('(')[0].split(/\s+e\s+|,|\/|;|·| - /i)[0]].map((x) => x.trim()).filter(Boolean);
  for (const x of prove) { const s = sceltaDa(x); if (s.profession && s.profession !== ALTRO) return { profession: s.profession, specialty: s.specialty || null }; }
  return null;
}
/** Dove finisce in Room Planning un libero professionista: 'sanitario', 'medico' oppure null (professione non indicata né riconoscibile: non entra). */
export function gruppoRoomLp({ profession, discipline }) {
  const prof = profession || professioneDaTesto(discipline)?.profession || null;
  return prof ? gruppoRoom(prof) : null;
}

// Gruppo di Room Planning a cui porta una professione. v0.99.44 (CEO, 01/12/2026): in "Personale sanitario" restano solo infermieri,
// ostetriche, TSRM, fisioterapisti e TSLB; tutte le altre professioni (le altre delle aree L/SNT comprese: dietista, logopedista,
// podologo, ortottista...; ordini principali, Altro, non indicata) vanno in "Attività Specialistica". Prima (29/11/2026) erano
// "Personale sanitario" tutte le professioni delle aree L/SNT.
export const eSnt = (nome) => /^L\/SNT/.test(professione(nome)?.gruppo || '');
export const SANITARIO_ROOM = ['Infermiere', 'Infermiere pediatrico', 'Ostetrica/o', 'Tecnico sanitario di radiologia medica', 'Fisioterapista', 'Tecnico sanitario di laboratorio biomedico'];
export const gruppoRoom = (nome) => (SANITARIO_ROOM.includes(nome) ? 'sanitario' : 'medico');
