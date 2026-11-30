// v0.99.36 · Room, caso Labronica #1: ambulatorio dedicato a Punto Prelievi con fasce 07:30-11:30 e la risorsa "Punto Prelievi"
// vincolata a quell'ambulatorio nello stesso orario. Prima: 6 criticità "non allocabile". Ora chi ha specialità Punto Prelievi si
// colloca nelle fasce dei prelievi; gli altri medici restano fuori da quelle fasce. Solo motore, dati sintetici.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/modules/room/lib/engine.js';

const sede = () => {
  const s = E.newStruttura();
  const f = [{ from: '07:30', to: '11:30' }];
  for (let d = 0; d < 7; d++) s.hours[d] = d < 6 ? { closed: false, open: '07:30', close: '11:30', fasce: f } : { closed: true, open: '08:00', close: '13:00' };
  const amb = { ...E.newRoom(s), nome: 'Ambulatorio 1', discipline: [E.PRELIEVI], soloVincolati: true, disp: E.dispFromHours(s.hours), prelievi: {} };
  for (let d = 0; d < 6; d++) amb.prelievi[d] = f;
  const inf = { ...E.newPerson('accettazione'), nome: 'Infermiera Prova', ancheSanitario: true, contratto: 'dipendente', oreContratto: 24, giorniSett: 6, maxOreGiorno: 4, turnoPref: 'mattina', disp: E.emptyDisp() };
  const pp = { ...E.newPerson('medico'), nome: 'Punto Prelievi', disciplina: E.PRELIEVI, discipline: [E.PRELIEVI], roomId: amb.id, roomMode: 'req', stessaStanza: true, durataPrestazione: '5', disp: E.emptyDisp() };
  for (let d = 0; d < 6; d++) pp.disp[d] = f;
  s.ambulatori = [amb]; s.personale = [inf, pp]; s.deskCapAM = '1'; s.deskCapPM = '1';
  return { s, amb, inf, pp };
};

describe('Room: Punto Prelievi nell\'ambulatorio dei prelievi', () => {
  test('la risorsa Punto Prelievi si colloca nelle fasce dei prelievi: nessuna criticità, sei sessioni, desk coperto', () => {
    const { s, amb, pp } = sede();
    const p = E.computePlan(s);
    assert.deepEqual(p.unassigned, [], JSON.stringify(p.unassigned));
    const mie = p.assigns.filter((a) => a.medId === pp.id);
    assert.equal(mie.length, 6); assert.ok(mie.every((a) => a.roomId === amb.id && a.s === E.t2m('07:30') && a.e === E.t2m('11:30')));
    assert.ok(!p.crit.some((c) => /non allocabile|SOTTO IL MINIMO/.test(c.t)), JSON.stringify(p.crit.map((c) => c.t)));
    assert.ok(!p.crit.some((c) => /^Dott\./.test(c.t)), 'niente prefisso Dott.');
    assert.equal(p.prelievi.length, 0, 'le fasce coperte non si contano due volte');
  });
  test('un altro medico non entra nelle fasce riservate ai prelievi', () => {
    const { s, amb } = sede(); amb.soloVincolati = false;
    const card = { ...E.newPerson('medico'), nome: 'Cardiologo Prova', disciplina: 'Cardiologia', discipline: ['Cardiologia'], roomId: amb.id, roomMode: 'req', disp: E.emptyDisp() };
    card.disp[0] = [{ from: '08:00', to: '10:00' }];
    s.personale = s.personale.filter((x) => x.nome !== 'Punto Prelievi').concat(card);
    const p = E.computePlan(s);
    assert.ok(p.unassigned.some((u) => u.medId === card.id), 'resta non allocabile: la fascia è dei prelievi');
    assert.match(p.crit.find((c) => /Cardiologo Prova/.test(c.t)).t, /^Cardiologo Prova non allocabile/);
  });
});
