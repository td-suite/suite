// Spese di spedizione una volta sola (CEO, 03/12/2026): due o più kit spediti nello stesso giorno allo stesso destinatario e allo
// stesso indirizzo viaggiano insieme, quindi la tariffa di spedizione si addebita una sola volta. La richiesta non porta il codice
// fiscale del destinatario (le email di Affinity non lo contengono): il destinatario si riconosce da cognome e nome, l'indirizzo da
// via, CAP e città, tutti senza maiuscole, spazi e punteggiatura.
// Regola: nel gruppo paga la richiesta con la tariffa più alta (a parità la più vecchia); le altre hanno tariffa 0 e in
// fee_shipping_con il numero della richiesta che porta la spesa. Le richieste in un periodo di rendicontazione chiuso non si toccano:
// se una di loro ha già la spesa, le altre del gruppo vanno a 0.
const pulito = (expr) => `lower(regexp_replace(${expr}, '[^[:alnum:]]', '', 'g'))`;
export const SQL_DEST = pulito(`coalesce(o.patient_last_name,'') || coalesce(o.patient_first_name,'')`);
export const SQL_IND = pulito(`coalesce(o.address1,'') || coalesce(o.zip,'') || coalesce(o.city,'')`);

/** Chiave del gruppo di una richiesta com'è ora: { project, data, dest, ind } oppure null se non ha una spesa di spedizione. */
export async function chiaveSpese(c, orderId) {
  const o = (await c.query(`SELECT o.project, o.fee_shipping_date::text AS data, ${SQL_DEST} AS dest, ${SQL_IND} AS ind FROM orders o WHERE o.id=$1 AND o.fee_shipping IS NOT NULL AND o.fee_shipping_date IS NOT NULL`, [orderId])).rows[0];
  return o && o.dest && o.ind ? o : null;
}

/** Riassegna la spesa di spedizione dentro il gruppo. Va chiamata nella stessa transazione di ciò che lo ha cambiato. Ritorna le richieste modificate. */
export async function ricalcolaSpese(c, k) {
  if (!k) return [];
  const righe = (await c.query(`SELECT o.id, o.fee_shipping::float AS fee, o.fee_shipping_con AS con, coalesce(m.price, 0)::float AS prezzo, (o.ship_billing_period_id IS NOT NULL AND p.status <> 'OPEN') AS chiusa
    FROM orders o LEFT JOIN shipping_modes m ON m.id = o.shipping_mode_id LEFT JOIN billing_periods p ON p.id = o.ship_billing_period_id
    WHERE o.project=$1 AND o.fee_shipping IS NOT NULL AND o.fee_shipping_date=$2::date AND o.status <> 'CANCELLED' AND ${SQL_DEST}=$3 AND ${SQL_IND}=$4
    ORDER BY o.id FOR UPDATE OF o`, [k.project, k.data, k.dest, k.ind])).rows;
  const aperte = righe.filter((x) => !x.chiusa); if (!aperte.length) return [];
  const giaPagata = righe.find((x) => x.chiusa && x.fee > 0);
  const porta = giaPagata || [...aperte].sort((a, b) => b.prezzo - a.prezzo || a.id - b.id)[0];
  const cambiate = [];
  for (const x of aperte) {
    const fee = x.id === porta.id ? x.prezzo : 0; const con = x.id === porta.id ? null : porta.id;
    if (x.fee === fee && (x.con || null) === con) continue;
    await c.query('UPDATE orders SET fee_shipping=$2, fee_shipping_con=$3, updated_at=now() WHERE id=$1', [x.id, fee, con]);
    cambiate.push({ id: x.id, fee, con });
  }
  return cambiate;
}
