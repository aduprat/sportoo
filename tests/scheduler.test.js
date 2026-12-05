// Tests du moteur de planification : `node tests/scheduler.test.js`
import assert from 'node:assert/strict';
import { buildSchedule, finalsPlan, roundRobin } from '../js/scheduler.js';

const ids = (n, p = 't') => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const courts = (n) => Array.from({ length: n }, (_, i) => ({ name: `Terrain ${i + 1}` }));

function check(name, t) {
  const t0 = Date.now();
  const sched = buildSchedule(t);
  const ms = Date.now() - t0;
  const maxC = t.settings.maxConsecutive;

  // Chaque paire d'une même poule se rencontre exactement une fois.
  for (const pool of t.pools) {
    const seen = new Map();
    for (const sl of sched.slots) for (const m of sl.matches) {
      if (m.phase !== 'pool' || !pool.includes(m.a)) continue;
      const k = [m.a, m.b].sort().join('|');
      seen.set(k, (seen.get(k) || 0) + 1);
    }
    assert.equal(seen.size, pool.length * (pool.length - 1) / 2, `${name}: toutes les rencontres`);
    for (const v of seen.values()) assert.equal(v, 1, `${name}: rencontre en double`);
  }
  // Pas d'équipe deux fois dans le même créneau, pas de terrain partagé.
  for (const sl of sched.slots) {
    const teams = sl.matches.flatMap((m) => [m.a, m.b]).filter(Boolean);
    assert.equal(new Set(teams).size, teams.length, `${name}: équipe en double dans un créneau`);
    const cs = sl.matches.map((m) => m.court);
    assert.equal(new Set(cs).size, cs.length, `${name}: terrain en double`);
    assert.ok(cs.every((c) => c < t.courts.length), `${name}: terrain inexistant`);
  }
  assert.ok(sched.summary.maxStreak <= maxC, `${name}: trop de matchs d'affilée (${sched.summary.maxStreak} > ${maxC})`);
  const s = sched.summary;
  console.log(`✓ ${name.padEnd(38)} ${s.poolMatchCount + s.finalMatchCount} matchs, ${s.slotCount} créneaux, max d'affilée ${s.maxStreak}, ${ms} ms`);
  return sched;
}

const base = { startTime: '09:00', matchDuration: 12, changeover: 3, maxConsecutive: 1, pauses: [], seed: 1, finals: { enabled: false } };

check('8 équipes, 2 poules, 2 terrains', { pools: [ids(4, 'a'), ids(4, 'b')], courts: courts(2), settings: { ...base } });
check('12 équipes, 3 poules, 3 terrains', { pools: [ids(4, 'a'), ids(4, 'b'), ids(4, 'c')], courts: courts(3), settings: { ...base } });
check('10 équipes, 2 poules de 5, 2 terrains', { pools: [ids(5, 'a'), ids(5, 'b')], courts: courts(2), settings: { ...base } });
check('6 équipes, 1 poule, 1 terrain', { pools: [ids(6)], courts: courts(1), settings: { ...base } });
check('6 équipes, 1 poule, 3 terrains, max 2', { pools: [ids(6)], courts: courts(3), settings: { ...base, maxConsecutive: 2 } });
check('24 équipes, 4 poules de 6, 4 terrains', { pools: [ids(6, 'a'), ids(6, 'b'), ids(6, 'c'), ids(6, 'd')], courts: courts(4), settings: { ...base } });
check('7 équipes, poules 4+3, pause midi', { pools: [ids(4, 'a'), ids(3, 'b')], courts: courts(2), settings: { ...base, pauses: [{ label: 'Déjeuner', start: '10:00', duration: 45 }] } });
const f = check('8 équipes + phase finale (4)', { pools: [ids(4, 'a'), ids(4, 'b')], courts: courts(2), settings: { ...base, finals: { enabled: true, qualifiers: 4, thirdPlace: true, breakBefore: 10 } } });
assert.equal(f.summary.finalMatchCount, 4);

assert.equal(roundRobin(ids(5)).length, 10);
const fp = finalsPlan([ids(4, 'a'), ids(4, 'b'), ids(4, 'c')], { enabled: true, qualifiers: 4, thirdPlace: false });
assert.deepEqual(fp.seeds, ['1er poule A', '1er poule B', '1er poule C', 'Meilleur 2e']);
assert.equal(fp.rounds[0].matches[0].labelB, 'Meilleur 2e');

console.log('Tous les tests passent ✔');
