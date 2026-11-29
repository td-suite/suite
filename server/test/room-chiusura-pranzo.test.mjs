// v0.99.32 · Room Planning: se la sede chiude a metà giornata (Amministrazione > Sedi, due fasce) la pausa del desk coincide con la
// chiusura; nella chiusura il desk non ha fabbisogno. Senza chiusura resta la pausa di 30 minuti collocata dal motore. Solo motore.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/modules/room/lib/engine.js';

const sede = (conChiusura) => {
  const s = E.newStruttura();
  for (let d = 0; d < 7; d++) s.hours[d] = d < 5 ? { closed: false, open: '07:30', close: '19:00', ...(conChiusura ? { fasce: [{ from: '07:30', to: '13:00' }, { from: '14:00', to: '19:00' }] } : {}) } : { closed: true, open: '08:00', close: '13:00' };
  const acc = (nome, ore, giorni) => ({ ...E.newPerson('accettazione'), nome, contratto: 'dipendente', oreContratto: ore, giorniSett: giorni, disp: E.dispFromHours(s.hours) });
  s.personale = [acc('Uno Prova', 40, 5), acc('Due Prova', 40, 5), acc('Tre Prova', 20, 5)];
  return s;
};
const turni = (p) => (p.weeks?.[0]?.deskShifts || p.deskShifts);

describe('Room: pausa nella chiusura di metà giornata', () => {
  test('sede chiusa 13-14: la pausa di chi è a cavallo è 13:00-14:00, nessuna pausa a sede aperta, ore di lavoro conservate', () => {
    const p = E.computePlan(sede(true)); const T = turni(p);
    assert.ok(T.length > 0);
    const A = E.t2m('13:00'), B = E.t2m('14:00');
    for (const s of T) {
      const cavallo = s.s < A && s.e > B;
      if (cavallo) assert.deepEqual(s.pausa, [A, B], `turno ${E.m2t(s.s)}-${E.m2t(s.e)}: pausa nella chiusura`);
      else { assert.ok(!s.pausa || s.pausa[1] <= A || s.pausa[0] >= B); assert.ok(s.e <= A || s.s >= B, 'nessun turno inizia o finisce dentro la chiusura'); }
      assert.equal(s.work, s.e - s.s - (s.pausa ? s.pausa[1] - s.pausa[0] : 0), 'ore lavorate = presenza meno pausa');
    }
    assert.ok(T.some((s) => s.s < A && s.e > B), 'almeno un turno a cavallo della chiusura');
    const pieno = T.filter((s) => p.byId[s.personId].nome === 'Uno Prova');
    assert.equal(pieno.reduce((t, s) => t + s.work, 0), 40 * 60, 'contratto di 40 ore rispettato');
    const g = (p.weeks?.[0]?.deskGrid || p.deskGrid)[0];
    for (const c of g.filter((x) => x.m >= A && x.m < B)) assert.deepEqual([c.chiusa, c.need, c.missing], [true, 0, 0]);
  });

  test('sede senza chiusura: pausa di 30 minuti come prima', () => {
    const T = turni(E.computePlan(sede(false)));
    const conPausa = T.filter((s) => s.pausa);
    assert.ok(conPausa.length > 0);
    for (const s of conPausa) assert.equal(s.pausa[1] - s.pausa[0], 30);
  });
});
