// Microsoft Graph finto per le prove (caricato nel processo della Suite con NODE_OPTIONS=--import): token, casella, messaggi della
// posta in arrivo e allegati letti dal file JSON indicato in GRAPH_FINTO_FILE, riletto a ogni chiamata. Tutto il resto passa oltre.
import fs from 'node:fs';
const vero = globalThis.fetch;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init) => {
  const url = String(typeof input === 'string' ? input : input.url);
  if (url.startsWith('https://login.microsoftonline.com/')) return json({ access_token: 'a.e30.c', expires_in: 3600 });
  if (!url.startsWith('https://graph.microsoft.com/')) return vero(input, init);
  const dati = JSON.parse(fs.readFileSync(process.env.GRAPH_FINTO_FILE, 'utf8'));
  const u = new URL(url); const p = decodeURIComponent(u.pathname.replace('/v1.0', ''));
  let m;
  if ((m = p.match(/^\/users\/([^/]+)$/))) return json({ id: 'casella-1', mail: m[1], userPrincipalName: m[1], displayName: 'POS' });
  if (/\/mailFolders\/inbox\/messages$/.test(p)) {
    const since = (decodeURIComponent(u.search).match(/receivedDateTime gt (\S+?)(&|$)/) || [])[1] || '';
    return json({ value: dati.messaggi.filter((x) => x.receivedDateTime > since).sort((a, b) => a.receivedDateTime.localeCompare(b.receivedDateTime)).map(({ allegati, ...x }) => x) });
  }
  if ((m = p.match(/\/messages\/([^/]+)\/attachments$/))) return json({ value: (dati.messaggi.find((x) => x.id === m[1])?.allegati || []).map(({ contentBytes, ...a }) => a) });
  if ((m = p.match(/\/messages\/([^/]+)\/attachments\/([^/]+)$/))) return json(dati.messaggi.find((x) => x.id === m[1])?.allegati.find((a) => a.id === m[2]) || {}, 200);
  return json({ error: { message: `non previsto: ${p}` } }, 404);
};
