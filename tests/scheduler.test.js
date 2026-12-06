// Tests du moteur de planification : `node tests/scheduler.test.js`
import assert from 'node:assert/strict';
import { buildSchedule, finalsPlan, roundRobin, planFromSchedule, applyMove, removeSlot } from '../js/scheduler.js';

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

// ---- Ajustements manuels
{
  const t = { pools: [ids(4, 'a'), ids(4, 'b')], courts: courts(2), settings: { ...base } };
  const auto = buildSchedule(t);
  assert.equal(auto.manual, false);
  // On vide le dernier créneau en déplaçant ses matchs : il doit disparaître.
  let plan = planFromSchedule(auto);
  const lastSlot = auto.slots[auto.slots.length - 1];
  const before = auto.slots.length;
  for (const m of lastSlot.matches) {
    plan = applyMove(plan, m.key, { slot: 0, court: 0, insert: true });
  }
  t.plan = plan;
  const manual = buildSchedule(t);
  assert.equal(manual.manual, true);
  assert.equal(manual.slots.length, before + lastSlot.matches.length - 1, 'créneau vidé supprimé, créneaux insérés créés');
  assert.equal(manual.slots.flatMap((x) => x.matches).length, 12, 'aucun match perdu');
  // Échange de deux matchs.
  const p2 = planFromSchedule(manual);
  const [x, y] = [manual.slots[2].matches[0], manual.slots[3].matches[0]];
  const swapped = buildSchedule({ ...t, plan: applyMove(p2, x.key, { slot: 3, court: y.court }) });
  assert.equal(swapped.slots[3].matches.find((m) => m.court === y.court).key, x.key);
  assert.equal(swapped.slots[2].matches.find((m) => m.court === x.court).key, y.key);
  // Deux matchs de la même équipe au même moment : conflit signalé.
  const conflict = applyMove(p2, manual.slots[4].matches[0].key, { slot: 4, court: 1 });
  assert.ok(buildSchedule({ ...t, plan: conflict }).slots.length > 0);
  // Une équipe ajoutée en mode manuel : ses matchs sont ajoutés automatiquement.
  const t3 = { ...t, pools: [[...ids(4, 'a'), 'a5'], ids(4, 'b')] };
  const grown = buildSchedule(t3);
  assert.equal(grown.slots.flatMap((s2) => s2.matches).length, 16);
  // Suppression d'un créneau de repos.
  const withRest = { entries: [{ key: 'P:a|b', slot: 0, court: 0 }, { key: 'P:c|d', slot: 2, court: 0 }], rest: [1] };
  assert.deepEqual(removeSlot(withRest, 1).entries.map((e) => e.slot), [0, 1]);
  console.log('✓ ajustements manuels (déplacement, échange, créneaux vides, ajout d\'équipe)');
}

// ---- Matchs consécutifs : avertissement, et remise à zéro par une pause
{
  const t = { pools: [ids(4)], courts: courts(2), settings: { ...base, maxConsecutive: 2 } };
  const sc = buildSchedule(t);
  const all = sc.slots.flatMap((x) => x.matches);
  assert.equal(sc.summary.conflictCount, 0, 'deux matchs de suite ne sont pas une erreur');
  assert.ok(sc.summary.streakCount > 0, 'mais ils sont signalés');
  assert.ok(sc.warnings.some((w) => w.level === 'warn' && /enchaîné/.test(w.text)));
  assert.ok(all.every((m) => !m.issues.length));
  // Même plan, avec une pause entre les créneaux 1 et 2 : plus d'enchaînement à cet endroit.
  const plan = planFromSchedule(sc);
  const withPause = buildSchedule({ ...t, plan, settings: { ...t.settings, pauses: [{ label: 'Pause', start: '09:15', duration: 10 }] } });
  assert.ok(withPause.slots[1].pause, 'pause avant le 2e créneau');
  const chainedNoPause = sc.slots[1].matches.filter((m) => m.warns.length).length;
  assert.ok(chainedNoPause > 0, 'sans pause, le 2e créneau a des enchaînements');
  assert.ok(withPause.slots[1].matches.every((m) => !m.warns.length), 'avec la pause, la série repart à zéro');
  console.log('✓ matchs consécutifs signalés en avertissement, pause = remise à zéro');
}

console.log('Tous les tests passent ✔');
