import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useApi, Card, Badge, Skeleton, ErrorBox, PageHead, Field, useToast, Modal, Switch, CopyButton, ConfirmModal } from '../../components/ui.jsx';
import { Icon } from '../../components/Icons.jsx';
import { fmtDateTime, timeAgo } from '../../format.js';

// Amministrazione > Connettori: un connettore per sistema esterno, configurato una volta e valido per tutta la Suite.
// Le credenziali non si rileggono mai: il server espone solo "impostata" e gli ultimi 4 caratteri.
const DESC = {
  OPENAPI: 'Registro imprese per la Ricerca prospect del Business Hub: API Company di Openapi, la società di Ufficio Camerale. Servizio a pagamento a consumo. Chiave API = il token dell\'API Company (permesso IT-search). Per le prove usa la Base URL https://test.company.openapi.com con il token di prova; per i dati veri https://company.openapi.com. Ogni ricerca mostra prima la stima gratuita e parte solo dopo conferma.',
  GOOGLE: 'Google Places per la Ricerca prospect del Business Hub: ricerca dal vivo delle strutture. Servizio a pagamento a consumo sul conto Google Cloud. Chiave API con "Places API (New)" abilitata; senza una chiave qui vale quella di Google Maps già usata dalla Suite. Per le regole di Google si conserva solo l\'identificativo del luogo: i dati della struttura si leggono dal suo sito.',
  AMAZON: 'Amazon Business, Ordering API: spese minute e cancelleria ordinate dalla Suite (Ordini e Magazzino › Amazon Business). Autenticazione Login with Amazon: Client ID e Client secret dell\'applicazione registrata, più il refresh token rilasciato quando l\'amministratore dell\'account Amazon Business autorizza l\'applicazione. Finché la modalità di prova è accesa Amazon controlla l\'ordine ma non lo crea e non addebita nulla. "Prova connessione" chiede solo un token: nessun ordine.',
  STUDIOLAB: 'LIS di laboratorio di CB Sistemi: API REST ServiceNET (chiave X-API-KEY) per Non conformità e Ordini, canali HL7 e push in ingresso con il segreto qui sotto. Alimenta anche le sedi dei clienti service (codice cliente). Con il client registrato (Synclab) anche la Data API v1: copia in sola lettura di clienti, esami, listini, accettazioni e documenti economici (scheda "Dati Synclab").',
  GIPO: 'Gestionale di accettazione e prenotazione B2C (Docplanner). Nessuna API documentata: i dati entrano dall\'import da file di Retail e dalle API di ingestione della Suite.',
  TUOTEMPO: 'Prenotazione online (Docplanner): API v3 con api_key fissa per istanza, chiamate dagli IP statici in uscita di Render autorizzati da Docplanner. Usata da Retail per il catalogo prenotabile.',
  SILVA: 'Gestore del magazzino. API Silva v1 con la chiave X-API-KEY qui sotto (30 richieste al minuto, condivise): catalogo e giacenze (dal 30/10/2026), destinazioni autorizzate, trasmissione degli ordini approvati e loro stato (Guida tecnica API ordini v1, 09/11/2026). "Prova connessione" legge le destinazioni e il catalogo. Il primo invio di un ordine va concordato con Silva: finché non è confermato la trasmissione automatica non parte. Il segreto in ingresso serve solo ai canali storici in cui Silva chiama la Suite.',
};
// Impostazioni sì/no (interruttori): chiave, etichetta, valore predefinito, spiegazione
const BOOL_SETTINGS = {
  OPENAPI: [['verifica_automatica', 'Verifica automatica sul registro imprese', true, 'Acceso: alla creazione di una Legal entity con partita IVA la Suite legge la scheda dal registro, compila i campi vuoti e segnala le differenze; ogni notte ricontrolla le Legal entity attive (cessazioni, cambi di sede, PEC). Spento: la scheda si legge solo a mano dal pulsante nella Legal entity.']],
  AMAZON: [['trial_mode', 'Modalità di prova (nessun ordine creato)', true, 'Accesa: Amazon esegue tutti i controlli (prodotto, prezzo, indirizzo, gruppo) e risponde, ma non crea l\'ordine e non addebita. Spegnila solo quando la prova di un ordine vero è andata a buon fine: da quel momento ogni invio è un acquisto.'],
    ['push_orders', 'Invia ad Amazon all\'approvazione', false, 'Acceso: l\'ordine approvato dall\'Area Operations parte da solo. Spento: si invia a mano dal dettaglio dell\'ordine.']],
  SILVA: [['push_orders', 'Trasmetti a Silva all\'approvazione', true, 'Regola del CEO: l\'ordine approvato da Ops parte verso Silva. Spento: si trasmette solo a mano dal dettaglio dell\'ordine.'],
    ['primo_invio_confermato', 'Primo invio concordato con Silva già fatto', false, 'Finché è spento la trasmissione automatica non parte: Ops usa "Trasmetti a Silva (invio concordato)" nel dettaglio dell\'ordine. Dopo il primo 201 la Suite propone di accenderlo; vale per gli ordini approvati da quel momento.']],
};
const boolVal = (v, def) => (v === undefined || v === null || v === '' ? def : v === true || String(v).toLowerCase() === 'true');
const CRED_FIELDS = { API_KEY: [['api_key', 'Chiave API']], BASIC: [['user', 'Utente'], ['password', 'Password']], OAUTH2: [['client_id', 'Client ID'], ['client_secret', 'Client secret']], LWA: [['client_id', 'Client ID (Login with Amazon)'], ['client_secret', 'Client secret'], ['refresh_token', 'Refresh token dell\'autorizzazione']], CLIENT_JWT: [['client_name', 'Nome del client (name)'], ['client_id', 'Id del client (GUID)'], ['client_host', 'Host del client'], ['password', 'Password del client (8-16 caratteri, maiuscola, minuscola, numero, speciale)'], ['cf_access_client_secret', 'Cloudflare Access: Client Secret (facoltativo)']], NONE: [] };
const SETTINGS = {
  OPENAPI: [['max_imprese', 'Tetto di imprese per ricerca', 'Limite di spesa: la ricerca si ferma a questo numero di imprese (predefinito 300)'],
    ['tetto_schede_mese', 'Tetto di schede impresa al mese', 'Limite di spesa: raggiunto questo numero di schede lette nel mese la Suite non ne chiede altre fino al mese dopo (predefinito 200; 0 = nessuna lettura)'],
    ['giorni_cache', 'Giorni di validità di una scheda letta', 'Una scheda già letta non si paga di nuovo per questi giorni (predefinito 30)'],
    ['giorni_verifica', 'Ricontrollo delle Legal entity ogni (giorni)', 'Ogni quanto la verifica notturna rilegge una Legal entity già controllata (predefinito 90)'],
    ['verifiche_per_notte', 'Legal entity verificate per notte', 'Quante Legal entity al massimo controlla ogni notte (predefinito 25; 0 = nessuna)']],
  STUDIOLAB: [['client_code', 'Codice cliente (CodiceCliente)', 'Codice di Toscana Diagnostica su ServiceNET, di norma TD'], ['timeout_ms', 'Timeout chiamate (ms)', ''], ['cf_access_client_id', 'Cloudflare Access: Client ID (facoltativo)', 'Se la WebApi è esposta con un Cloudflare Tunnel protetto da Access, il Client ID del service token; il secret va tra le credenziali']],
  TUOTEMPO: [['instance', 'Istanza (dbName)', 'es. tt_giponext_2313, una api_key per istanza'], ['lang', 'Lingua', 'it']],
  GIPO: [['client_code', 'Codice cliente', '']],
  GOOGLE: [['search_cx', 'Motore di ricerca programmabile (identificativo cx)', 'Per le indagini di mercato di Ordini e Magazzino: l\'identificativo del motore creato su Programmable Search Engine, con la Custom Search API abilitata sulla stessa chiave. Vuoto: la ricerca su Google si fa a mano dal collegamento']],
  AMAZON: [['region', 'Paese del marketplace', 'IT'], ['group_id', 'Identificativo del gruppo di acquisto', 'Lo genera Amazon Business quando sul gruppo si configura il sistema di acquisto "Ordering API"'],
    ['buyer_email', 'Email dell\'acquirente del gruppo', 'L\'utente Amazon Business a nome del quale partono gli ordini: deve appartenere al gruppo'],
    ['telefono', 'Telefono per il corriere', 'Numero indicato nell\'indirizzo di consegna'], ['tetto_ordine', 'Tetto per ordine (euro, IVA esclusa)', 'Sopra questa cifra la Suite non invia l\'ordine. Vuoto = nessun tetto nella Suite (restano le regole di approvazione di Amazon Business)']],
  SILVA: [['customer_code', 'Codice cliente presso Silva (canali storici)', 'Solo nel JSON del polling e dell\'email di ripiego: la API ordini v1 ricava il cliente dalla chiave'], ['order_email', 'Email ordini (ripiego)', 'Casella a cui inviare l\'ordine in PDF se le API non sono in uso'], ['catalog_years', 'Anni contabili da leggere', 'es. 2026 oppure 2026, 2027 (vuoto = anno corrente)'], ['sync_minutes', 'Intervallo di lettura (minuti)', 'predefinito 60'], ['key_expires_at', 'Scadenza della chiave (AAAA-MM-GG)', 'La chiave Silva vale 365 giorni: avviso in Magazzino 30 giorni prima']],
};

function ConnectorCard({ c, onChanged }) {
  const toast = useToast();
  const [f, setF] = useState(null);
  const [creds, setCreds] = useState({});
  const [inbound, setInbound] = useState('');
  const [busy, setBusy] = useState(null);
  const [secret, setSecret] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const log = useApi(showLog ? `/connectors/${c.kind}/log` : null, [showLog, c.last_test_at]);
  useEffect(() => { setF({ enabled: c.enabled, base_url: c.base_url || '', auth_kind: c.auth_kind, settings: { ...c.settings, ip_allowlist: (c.settings.ip_allowlist || []).join(', ') } }); setCreds({}); setInbound(''); }, [c]);
  if (!f) return null;
  const tone = c.active ? (c.last_status === 'ERRORE' ? 'amber' : 'green') : c.configured || c.env_in_use ? 'grey' : 'grey';
  const stateLabel = !c.configured && !c.env_in_use ? 'Da configurare' : c.env_in_use ? 'Variabili d\'ambiente' : c.active ? 'Attivo' : 'Disabilitato';
  const save = async () => {
    setBusy('save');
    try {
      const settings = { ...f.settings };
      settings.ip_allowlist = String(settings.ip_allowlist || '').split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
      if (settings.timeout_ms !== undefined && settings.timeout_ms !== '') settings.timeout_ms = Number(settings.timeout_ms); else delete settings.timeout_ms;
      // Silva: l'automatismo vale per gli ordini approvati da quando si accende (l'arretrato non parte da solo)
      if (c.kind === 'SILVA') {
        const prima = boolVal(c.settings.primo_invio_confermato, false); const dopo = boolVal(settings.primo_invio_confermato, false);
        if (dopo && !prima) settings.primo_invio_confermato_at = new Date().toISOString();
        if (!dopo && prima) settings.primo_invio_confermato_at = null;
      }
      const credentials = Object.fromEntries(Object.entries(creds).filter(([, v]) => v && v.trim()));
      const body = { enabled: f.enabled, base_url: f.base_url || null, auth_kind: f.auth_kind, settings, ...(Object.keys(credentials).length ? { credentials } : {}), ...(inbound.trim() ? { inbound_secret: inbound.trim() } : {}) };
      await api.put(`/connectors/${c.kind}`, body);
      toast(`${c.name}: salvato`); onChanged();
    } catch (e) { toast(e, 'err'); }
    setBusy(null);
  };
  const test = async () => { setBusy('test'); try { const r = await api.post(`/connectors/${c.kind}/test`); toast(r.message, r.ok ? 'ok' : 'err'); onChanged(); } catch (e) { toast(e, 'err'); } setBusy(null); };
  const rotate = async () => { const r = await api.post(`/connectors/${c.kind}/rotate-inbound`); setSecret(r.secret); onChanged(); };
  const removeCreds = async () => { setBusy('save'); try { await api.put(`/connectors/${c.kind}`, { credentials: null }); toast('Credenziali rimosse'); onChanged(); } catch (e) { toast(e, 'err'); } setBusy(null); };
  const removeInbound = async () => { setBusy('save'); try { await api.put(`/connectors/${c.kind}`, { inbound_secret: null }); toast('Segreto in ingresso rimosso'); onChanged(); } catch (e) { toast(e, 'err'); } setBusy(null); };
  const needsInbound = c.kind === 'STUDIOLAB' || c.kind === 'SILVA';
  const needsOutbound = true;   // anche Silva: chiave X-API-KEY per catalogo e giacenze (API v1)
  return (
    <Card title={c.name} icon="cloud" className="connector-card" actions={<div className="row tight"><Badge tone={tone}>{stateLabel}</Badge><Switch checked={f.enabled} onChange={async (v) => { setF({ ...f, enabled: v }); try { await api.put(`/connectors/${c.kind}`, { enabled: v }); toast(v ? `${c.name}: attivato` : `${c.name}: disabilitato`); onChanged(); } catch (e) { toast(e, 'err'); setF({ ...f, enabled: !v }); } }} label={`Abilita ${c.name}`} /></div>}>
      <p className="small muted" style={{ marginTop: 0 }}>{DESC[c.kind]}</p>
      <div className="row tight wrap small" style={{ gap: 14, marginBottom: 10 }}>
        <span>Credenziali: {c.credentials.configured ? <Badge tone="green">impostate{Object.values(c.credentials.keys)[0]?.hint ? ` ••••${Object.values(c.credentials.keys)[0].hint}` : ''}</Badge> : <Badge tone="grey">non impostate</Badge>}</span>
        {needsInbound && <span>Segreto in ingresso: {c.inbound.configured ? <Badge tone="green">impostato ••••{c.inbound.hint}</Badge> : <Badge tone="grey">non impostato</Badge>}</span>}
        <span>Ultimo test: {c.last_test_at ? <Badge tone={c.last_status === 'OK' ? 'green' : 'red'} title={c.last_message}>{c.last_status} · {timeAgo(c.last_test_at)}</Badge> : <span className="faint">mai</span>}</span>
      </div>
      {c.env_in_use && <div className="alert info small"><Icon name="info" /><span>In uso le variabili d'ambiente di Render ({c.env_vars.join(', ')}). Impostando qui credenziali o segreto, questi dati prendono il loro posto per tutti i moduli.</span></div>}
      {c.last_message && c.last_status === 'ERRORE' && <div className="alert err small"><Icon name="alert" /><span>{c.last_message}</span></div>}
      <div className="form-grid">
        {needsOutbound && <Field label="Base URL" help={c.base_url_default ? `Predefinita: ${c.base_url_default}` : 'Facoltativa'}><input value={f.base_url} onChange={(e) => setF({ ...f, base_url: e.target.value })} placeholder={c.base_url_default || 'https://'} /></Field>}
        {needsOutbound && <Field label="Tipo di autenticazione"><select value={f.auth_kind} onChange={(e) => setF({ ...f, auth_kind: e.target.value })}><option value="API_KEY">Chiave API</option><option value="BASIC">Utente e password</option><option value="OAUTH2">OAuth2 client credentials</option>{c.kind === 'STUDIOLAB' && <option value="CLIENT_JWT">Client registrato con token (WebApi StudioLAB v1)</option>}<option value="NONE">Nessuna</option></select></Field>}
        {needsOutbound && f.auth_kind === 'CLIENT_JWT' && <div className="small muted" style={{ margin: '4px 0 10px' }}>Indirizzo base senza percorso (es. https://synclab.toscanadiagnostica.it). Salva le credenziali, registra la password del client una volta sola, poi la Suite fa il login e rinnova il token da sola.</div>}
        {needsOutbound && ((c.kind === 'AMAZON' ? CRED_FIELDS.LWA : CRED_FIELDS[f.auth_kind]) || []).map(([k, l]) => <Field key={k} label={l} help={c.credentials.keys[k] ? `Impostata, termina con "${c.credentials.keys[k].hint}". Scrivi un nuovo valore per sostituirla.` : 'Scrittura sola: non sarà più leggibile'}><input type="password" autoComplete="new-password" value={creds[k] || ''} onChange={(e) => setCreds({ ...creds, [k]: e.target.value })} placeholder={c.credentials.keys[k] ? `impostata ••••${c.credentials.keys[k].hint}` : ''} /></Field>)}
        {(SETTINGS[c.kind] || []).map(([k, l, h]) => <Field key={k} label={l} help={h}><input value={f.settings[k] ?? ''} onChange={(e) => setF({ ...f, settings: { ...f.settings, [k]: e.target.value } })} /></Field>)}
        {(BOOL_SETTINGS[c.kind] || []).map(([k, l, def, h]) => <Field key={k} label={l} help={h}><label className="row tight small"><input type="checkbox" checked={boolVal(f.settings[k], def)} onChange={(e) => setF({ ...f, settings: { ...f.settings, [k]: e.target.checked } })} />{boolVal(f.settings[k], def) ? 'Sì' : 'No'}</label></Field>)}
        {c.kind === 'SILVA' && c.settings.primo_invio_at && <div className="small muted">Primo invio concordato riuscito: {c.settings.primo_invio_numero}{c.settings.primo_invio_riferimento ? ` (rif. ${c.settings.primo_invio_riferimento})` : ''} il {fmtDateTime(c.settings.primo_invio_at)}.</div>}
        <Field label="IP consentiti" help="Indirizzi dai quali il fornitore chiama la Suite, separati da virgola (informativo, per il firewall)"><input value={f.settings.ip_allowlist || ''} onChange={(e) => setF({ ...f, settings: { ...f.settings, ip_allowlist: e.target.value } })} placeholder="es. 185.10.20.30" /></Field>
      </div>
      {needsInbound && (
        <div className="inbound mt">
          <div className="row between tight"><div className="strong small">Segreto in ingresso</div><div className="row tight">{c.inbound.configured && <button className="btn sm ghost danger" disabled={busy} onClick={removeInbound}>Rimuovi</button>}<button className="btn sm ghost" disabled={busy} onClick={() => setConfirmRotate(true)}><Icon name="refresh" />Rigenera</button></div></div>
          <p className="small muted" style={{ margin: '4px 0 8px' }}>È la chiave che {c.kind === 'SILVA' ? 'Silva' : 'CB Sistemi'} deve inviare nell'header di ogni chiamata agli endpoint qui sotto. "Rigenera" ne crea uno casuale e lo mostra una sola volta; in alternativa incollane uno concordato.</p>
          <Field label="Imposta un segreto concordato (almeno 16 caratteri)"><input type="password" autoComplete="new-password" value={inbound} onChange={(e) => setInbound(e.target.value)} placeholder={c.inbound.configured ? `impostato ••••${c.inbound.hint}` : ''} /></Field>
        </div>
      )}
      <details className="mt">
        <summary className="small strong">Endpoint che il fornitore deve chiamare ({c.endpoints.length})</summary>
        <div className="table-wrap"><table className="t small"><thead><tr><th>Metodo</th><th>URL</th><th>Autenticazione</th><th>Note</th></tr></thead><tbody>
          {c.endpoints.map((e) => <tr key={e.path}><td className="mono">{e.method}</td><td className="mono" style={{ wordBreak: 'break-all' }}>{e.url}</td><td className="small">{e.auth}</td><td className="small muted">{e.note}</td></tr>)}
        </tbody></table></div>
      </details>
      <div className="row mt wrap" style={{ gap: 8 }}>
        <button className="btn sm" disabled={busy === 'save'} onClick={save}><Icon name="check" />Salva</button>
        <button className="btn sm ghost" disabled={busy === 'test'} onClick={test}><Icon name="refresh" />{busy === 'test' ? 'Prova in corso' : 'Prova connessione'}</button>
        {c.kind === 'STUDIOLAB' && <Link className="btn sm ghost" to="/admin/connectors/synclab" title="Synclab Data API v1: stato, impostazioni, clienti Synclab e storico dei cicli"><Icon name="stats" />Dati Synclab (Data API){c.settings?.data_api_enabled === true ? '' : ' · spenta'}</Link>}
        {c.kind === 'STUDIOLAB' && c.auth_kind === 'CLIENT_JWT' && c.credentials.configured && <button className="btn sm ghost" disabled={busy === 'reg'} onClick={async () => { if (!window.confirm('Registrare la password del client su StudioLAB? Si fa una sola volta.')) return; setBusy('reg'); try { const r = await api.post(`/connectors/${c.kind}/registra-client`); toast(r.message, r.ok ? 'ok' : 'err'); onChanged(); } catch (e) { toast(e, 'err'); } setBusy(null); }}><Icon name="key" />Registra la password del client</button>}
        <button className="btn sm ghost" onClick={() => setShowLog(!showLog)}><Icon name="list" />{showLog ? 'Nascondi registro' : 'Registro chiamate'}</button>
        {c.credentials.configured && <button className="btn sm ghost danger" disabled={busy} onClick={removeCreds}><Icon name="trash" />Rimuovi credenziali</button>}
        <span className="small muted" style={{ marginLeft: 'auto' }}>{c.updated_by_name ? `Modificato da ${c.updated_by_name} ${timeAgo(c.updated_at)}` : ''}</span>
      </div>
      {showLog && (
        <div className="mt">
          {log.loading && <Skeleton lines={3} />}
          <ErrorBox error={log.error} />
          {log.data && !log.data.length && <div className="small muted">Nessuna chiamata registrata.</div>}
          {log.data?.length > 0 && <div className="table-wrap" style={{ maxHeight: 260, overflow: 'auto' }}><table className="t small"><thead><tr><th>Quando</th><th>Verso</th><th>Modulo</th><th>Endpoint</th><th>Esito</th><th className="num">ms</th><th>Messaggio</th></tr></thead><tbody>
            {log.data.map((r) => <tr key={r.id}><td className="nowrap">{fmtDateTime(r.at)}</td><td><Badge tone={r.direction === 'IN' ? 'blue' : 'mauve'} dot={false}>{r.direction === 'IN' ? 'In ingresso' : 'In uscita'}</Badge></td><td className="mono">{r.module}</td><td className="mono nowrap">{r.endpoint}</td><td><Badge tone={r.status === 'OK' ? 'green' : 'red'} dot={false}>{r.status}</Badge></td><td className="num">{r.ms ?? ''}</td><td className="muted" style={{ minWidth: 160 }}>{r.message}</td></tr>)}
          </tbody></table></div>}
        </div>
      )}
      {confirmRotate && <ConfirmModal title="Rigenerare il segreto in ingresso?" text={`Il segreto attuale${c.inbound.configured ? ` (••••${c.inbound.hint})` : ''} smette di valere subito: il fornitore deve usare quello nuovo.`} confirmText="Rigenera" onConfirm={rotate} onClose={() => setConfirmRotate(false)} />}
      {secret && (
        <Modal title={`Nuovo segreto in ingresso · ${c.name}`} onClose={() => setSecret(null)} footer={<button className="btn" onClick={() => setSecret(null)}>Ho salvato il segreto</button>}>
          <div className="alert warn"><Icon name="alert" /><span>Copia ora il segreto e comunicalo al fornitore: non sarà più visibile dopo la chiusura di questa finestra.</span></div>
          <div className="secret mt"><span>{secret}</span><CopyButton text={secret} /></div>
          <div className="small muted mt">Va inviato nell'header <span className="mono">X-API-KEY</span>{c.kind === 'STUDIOLAB' ? <> (oppure <span className="mono">X-Push-Secret</span>)</> : null} di ogni chiamata agli endpoint elencati nella card.</div>
        </Modal>
      )}
    </Card>
  );
}

export function Connectors() {
  const { data, loading, error, reload } = useApi('/connectors');
  return (
    <div className="page">
      <PageHead title="Connettori" icon="cloud" sub="Un connettore per ogni sistema esterno (StudioLAB ServiceNET, GIPO, TuoTempo, Silva): base URL, credenziali, segreto in ingresso e impostazioni si configurano qui una volta sola." />
      <div className="alert info small mb"><Icon name="info" /><span>Questi dati valgono per tutti i moduli della Suite: Non conformità, Ordini e Magazzino, Retail e gli altri leggono da qui. Le pagine Impostazioni dei moduli mostrano solo lo stato. Le credenziali sono conservate cifrate e non sono più leggibili dopo il salvataggio.</span></div>
      {loading && <div className="grid g2">{[1, 2].map((i) => <Card key={i}><Skeleton lines={4} /></Card>)}</div>}
      <ErrorBox error={error} />
      {data && <div className="grid g2 connectors">{data.map((c) => <ConnectorCard key={c.kind} c={c} onChanged={reload} />)}</div>}
    </div>
  );
}
