// Sportoo — moteur de planification (pur JavaScript, sans DOM).
// Il peut être testé avec Node : voir tests/scheduler.test.js

export const POOL_COLORS = [
  '#ff6a2b', '#12a594', '#7c5cff', '#ff4f8b', '#e9a800', '#2d8cf0',
  '#2fb55d', '#e8590c', '#a855f7', '#0ea5e9', '#d6336c', '#5c940d',
];

export const poolName = (i) => (i < 26 ? String.fromCharCode(65 + i) : `P${i + 1}`);
export const poolColor = (i) => POOL_COLORS[((i % POOL_COLORS.length) + POOL_COLORS.length) % POOL_COLORS.length];
export const ordinal = (r) => (r === 1 ? '1er' : `${r}e`);

export function parseTime(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const m = /^(\d{1,2})\s*[:hH]\s*(\d{1,2})?/.exec(String(v ?? '').trim());
  if (!m) return 9 * 60;
  return Math.min(23, +m[1]) * 60 + Math.min(59, +(m[2] || 0));
}

export function formatTime(min) {
  const t = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}h${String(t % 60).padStart(2, '0')}`;
}

export function formatDuration(min) {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}

export const clampInt = (v, min, max, def) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Ligne du temps : calcule l'heure de début de chaque créneau en tenant compte
 * des pauses. `extra` permet d'insérer un temps mort avant un créneau donné.
 */
export function makeTimeline({ start, dur, gap, pauses = [], extra = {} }) {
  const slots = [];
  return {
    get(i) {
      while (slots.length <= i) {
        const k = slots.length;
        let t = k === 0 ? start : slots[k - 1].start + dur + gap;
        let pause = null;
        if (extra[k] && extra[k].minutes > 0) {
          pause = { label: extra[k].label, start: t, end: t + extra[k].minutes };
          t += extra[k].minutes;
        }
        for (const p of pauses) {
          if (t < p.end && t + dur > p.start) {
            if (!pause) pause = { label: p.label, start: p.start, end: p.end };
            else pause = { label: pause.label, start: pause.start, end: Math.max(pause.end, p.end) };
            t = Math.max(t, p.end);
          }
        }
        slots.push({ start: t, end: t + dur, pause });
      }
      return slots[i];
    },
  };
}

/** Rencontres "tout le monde contre tout le monde" d'une poule, en rondes équilibrées. */
export function roundRobin(ids) {
  const list = ids.slice();
  if (list.length < 2) return [];
  if (list.length % 2) list.push(null);
  const n = list.length;
  const out = [];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a !== null && b !== null) out.push(r % 2 ? [b, a] : [a, b]);
    }
    list.splice(1, 0, list.pop());
  }
  return out;
}

function runGreedy(matches, { courts, maxC, timeline }, rng, noise) {
  const remaining = matches.slice();
  const last = new Map();
  const streak = new Map();
  const rem = new Map();
  for (const m of matches) {
    rem.set(m.a, (rem.get(m.a) || 0) + 1);
    rem.set(m.b, (rem.get(m.b) || 0) + 1);
  }
  const slots = [];
  let s = 0;
  while (remaining.length && s < 5000) {
    const brk = !!timeline.get(s).pause;
    const cur = (id) => (!brk && last.get(id) === s - 1 ? streak.get(id) : 0);
    const busy = new Set();
    const chosen = [];
    while (chosen.length < courts) {
      let best = -1;
      let bp = -Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const m = remaining[i];
        if (busy.has(m.a) || busy.has(m.b)) continue;
        const sa = cur(m.a);
        const sb = cur(m.b);
        if (sa >= maxC || sb >= maxC) continue;
        const wa = last.has(m.a) ? s - last.get(m.a) : s + 4;
        const wb = last.has(m.b) ? s - last.get(m.b) : s + 4;
        let p = 3 * (rem.get(m.a) + rem.get(m.b)) + Math.min(wa, 10) + Math.min(wb, 10)
          + 0.6 * Math.max(wa, wb) - 2.5 * (sa + sb);
        if (noise) p += rng() * noise;
        if (p > bp) { bp = p; best = i; }
      }
      if (best < 0) break;
      const m = remaining.splice(best, 1)[0];
      chosen.push(m);
      busy.add(m.a);
      busy.add(m.b);
    }
    for (const m of chosen) {
      for (const id of [m.a, m.b]) {
        streak.set(id, cur(id) + 1);
        last.set(id, s);
        rem.set(id, rem.get(id) - 1);
      }
    }
    slots.push(chosen);
    s++;
  }
  return slots;
}

function scoreSlots(slots) {
  let score = slots.length * 1000;
  const plays = new Map();
  slots.forEach((ms, s) => ms.forEach((m) => {
    for (const id of [m.a, m.b]) {
      if (!plays.has(id)) plays.set(id, []);
      plays.get(id).push(s);
    }
  }));
  for (const arr of plays.values()) {
    for (let i = 1; i < arr.length; i++) {
      const g = arr[i] - arr[i - 1];
      score += g * g * 0.5;
      if (g === 1) score += 3;
    }
    score += arr[0] * 0.3;
  }
  return score;
}

const ROUND_INFO = {
  16: { code: 'SF', name: 'Seizième de finale' },
  8: { code: 'HF', name: 'Huitième de finale' },
  4: { code: 'QF', name: 'Quart de finale' },
  2: { code: 'DF', name: 'Demi-finale' },
  1: { code: 'F', name: 'Finale' },
};

/** Tableau de la phase finale à partir du classement des poules (libellés). */
export function finalsPlan(pools, finals) {
  if (!finals || !finals.enabled) return { rounds: [], seeds: [], qualifiers: 0 };
  const sizes = pools.map((p) => p.length);
  const total = sizes.reduce((a, b) => a + b, 0);
  let n = 2;
  const wanted = clampInt(finals.qualifiers, 2, 32, 4);
  while (n * 2 <= wanted && n * 2 <= total) n *= 2;
  if (total < 2) return { rounds: [], seeds: [], qualifiers: 0 };

  const seeds = [];
  for (let r = 1; seeds.length < n; r++) {
    const tier = pools.map((_, i) => i).filter((i) => sizes[i] >= r);
    if (!tier.length) break;
    const need = n - seeds.length;
    if (tier.length <= need) {
      tier.forEach((i) => seeds.push(pools.length === 1 ? `${ordinal(r)}` : `${ordinal(r)} poule ${poolName(i)}`));
    } else {
      for (let k = 1; k <= need; k++) {
        seeds.push(k === 1 ? `Meilleur ${ordinal(r)}` : `${k}e meilleur ${ordinal(r)}`);
      }
    }
  }

  let order = [1, 2];
  while (order.length < n) {
    const L = order.length * 2;
    order = order.flatMap((x) => [x, L + 1 - x]);
  }

  const rounds = [];
  let count = n / 2;
  let prev = null;
  while (count >= 1) {
    const info = ROUND_INFO[count] || { code: `R${count}`, name: `1/${count} de finale` };
    const matches = [];
    for (let i = 0; i < count; i++) {
      const code = count === 1 ? 'F' : `${info.code}${i + 1}`;
      if (!prev) {
        matches.push({ code, name: count === 1 ? info.name : `${info.name} ${i + 1}`, labelA: seeds[order[2 * i] - 1], labelB: seeds[order[2 * i + 1] - 1] });
      } else {
        matches.push({ code, name: count === 1 ? info.name : `${info.name} ${i + 1}`, labelA: `Vainqueur ${prev[2 * i].code}`, labelB: `Vainqueur ${prev[2 * i + 1].code}` });
      }
    }
    if (count === 1 && finals.thirdPlace && prev && prev.length === 2) {
      matches.unshift({ code: 'PF', name: 'Petite finale', labelA: `Perdant ${prev[0].code}`, labelB: `Perdant ${prev[1].code}` });
    }
    rounds.push({ name: info.name, code: info.code, matches });
    prev = matches.filter((m) => m.code !== 'PF');
    count /= 2;
  }
  return { rounds, seeds, qualifiers: n };
}

/* ------------------------------------------------------------------ */
/* Clés de match : stables d'un calcul à l'autre, pour les ajustements  */
/* manuels.                                                             */
export const poolKey = (a, b) => `P:${[a, b].sort().join('|')}`;
export const finalKey = (code) => `F:${code}`;

const freeCourt = (sl, courts) => {
  for (let c = 0; c < courts; c++) if (!sl.matches.some((m) => m.court === c)) return c;
  return -1;
};

/** Planning automatique : poules (meilleur essai) puis phase finale. */
function autoLayout({ poolReq, finalReq, courts, maxC, start, dur, gap, pauses, seed, breakMin }) {
  const tl0 = makeTimeline({ start, dur, gap, pauses });
  let bestSlots = [];
  if (poolReq.length) {
    let bestScore = Infinity;
    const trials = clampInt(3e6 / (poolReq.length ** 2), 12, 240, 40);
    for (let k = 0; k < trials; k++) {
      const rng = mulberry32(seed * 7919 + k * 104729 + 17);
      const slots = runGreedy(poolReq, { courts, maxC, timeline: tl0 }, rng, seed === 1 && k === 0 ? 0 : 4);
      const sc = scoreSlots(slots);
      if (sc < bestScore) { bestScore = sc; bestSlots = slots; }
    }
  }

  // Une poule garde autant que possible le même terrain.
  const poolCourt = new Map();
  const layout = bestSlots.map((ms) => {
    const free = new Set(Array.from({ length: courts }, (_, i) => i));
    const sorted = ms.slice().sort((x, y) => x.pool - y.pool);
    const res = [];
    const rest = [];
    for (const m of sorted) {
      const pref = poolCourt.get(m.pool);
      if (pref !== undefined && free.has(pref)) { free.delete(pref); res.push({ ...m, court: pref }); } else rest.push(m);
    }
    for (const m of rest) {
      const c = Math.min(...free);
      free.delete(c);
      res.push({ ...m, court: c });
    }
    for (const m of res) poolCourt.set(m.pool, m.court);
    return { matches: res.sort((x, y) => x.court - y.court), rest: !res.length };
  });

  if (finalReq.length) {
    const extra = {};
    let si = layout.length;
    if (si > 0 && breakMin > 0) extra[si] = { label: '', minutes: breakMin };
    const tl = makeTimeline({ start, dur, gap, pauses, extra });
    const needGap = (idx) => maxC <= 1 && idx > 0 && !tl.get(idx).pause;
    const pushRest = () => { layout.push({ matches: [], rest: true }); si++; };
    if (si > 0 && needGap(si)) pushRest();
    const rounds = [...new Set(finalReq.map((m) => m.round))];
    rounds.forEach((r, ri) => {
      const ms = finalReq.filter((m) => m.round === r);
      for (let i = 0; i < ms.length; i += courts) {
        layout.push({ matches: ms.slice(i, i + courts).map((m, c) => ({ ...m, court: c })), rest: false });
        si++;
      }
      if (ri < rounds.length - 1 && needGap(si)) pushRest();
    });
  }
  return layout;
}

/** Planning ajusté à la main : on part du plan enregistré et on complète. */
function layoutFromPlan(plan, { poolReq, finalReq, courts, maxC, start, dur, gap, pauses }) {
  const tl = makeTimeline({ start, dur, gap, pauses });
  const req = new Map([...poolReq, ...finalReq].map((m) => [m.key, m]));
  const entries = Array.isArray(plan.entries) ? plan.entries : [];
  const rests = Array.isArray(plan.rest) ? plan.rest : [];
  const n = Math.max(0, ...entries.map((e) => e.slot + 1), ...rests.map((r) => r + 1));
  const slots = Array.from({ length: Math.min(n, 2000) }, () => ({ matches: [], rest: false }));
  rests.forEach((r) => { if (slots[r]) slots[r].rest = true; });
  const used = new Set();
  for (const e of entries) {
    const m = req.get(e.key);
    if (!m || used.has(e.key) || !(e.court >= 0 && e.court < courts) || !slots[e.slot]) continue;
    const sl = slots[e.slot];
    if (sl.matches.some((x) => x.court === e.court)) continue;
    sl.matches.push({ ...m, court: e.court });
    sl.rest = false;
    used.add(e.key);
  }

  // Matchs nouveaux (équipe ajoutée, poule modifiée…) : au plus tôt possible.
  const plays = (s, id) => s >= 0 && s < slots.length && slots[s].matches.some((m) => m.a === id || m.b === id);
  // Une pause interrompt la série de matchs consécutifs.
  const runIf = (s, id) => {
    let r = 1;
    for (let k = s - 1; !tl.get(k + 1).pause && plays(k, id); k--) r++;
    for (let k = s + 1; !tl.get(k).pause && plays(k, id); k++) r++;
    return r;
  };
  for (const m of poolReq) {
    if (used.has(m.key)) continue;
    let lim = slots.findIndex((s) => s.matches.some((x) => x.phase === 'final'));
    if (lim < 0) lim = slots.length;
    let done = false;
    for (let s = 0; s < lim && !done; s++) {
      if (plays(s, m.a) || plays(s, m.b)) continue;
      const c = freeCourt(slots[s], courts);
      if (c < 0 || runIf(s, m.a) > maxC || runIf(s, m.b) > maxC) continue;
      slots[s].matches.push({ ...m, court: c });
      slots[s].rest = false;
      done = true;
    }
    if (!done) slots.splice(lim, 0, { matches: [{ ...m, court: 0 }], rest: false });
    used.add(m.key);
  }
  let cur = null;
  for (const m of finalReq) {
    if (used.has(m.key)) continue;
    if (!cur || cur.round !== m.round || cur.matches.length >= courts) {
      cur = { matches: [], rest: false, round: m.round };
      slots.push(cur);
    }
    cur.matches.push({ ...m, court: cur.matches.length });
    used.add(m.key);
  }

  const out = slots.filter((s) => s.matches.length || s.rest);
  while (out.length && !out[0].matches.length) out.shift();
  while (out.length && !out[out.length - 1].matches.length) out.pop();
  out.forEach((s) => s.matches.sort((x, y) => x.court - y.court));
  return out;
}

/** Photographie du planning affiché, pour pouvoir le modifier à la main. */
export function planFromSchedule(sched) {
  return {
    entries: sched.slots.flatMap((sl) => sl.matches.map((m) => ({ key: m.key, slot: sl.index, court: m.court }))),
    rest: sched.slots.filter((sl) => !sl.matches.length).map((sl) => sl.index),
  };
}

function planToSlots(plan) {
  const n = Math.max(0, ...plan.entries.map((e) => e.slot + 1), ...plan.rest.map((r) => r + 1));
  const slots = Array.from({ length: n }, () => ({ cells: new Map(), rest: false }));
  plan.rest.forEach((r) => { slots[r].rest = true; });
  plan.entries.forEach((e) => slots[e.slot].cells.set(e.court, e.key));
  return slots;
}

function slotsToPlan(slots) {
  const kept = slots.filter((s) => s.cells.size || s.rest);
  return {
    entries: kept.flatMap((s, i) => [...s.cells].map(([court, key]) => ({ key, slot: i, court }))),
    rest: kept.map((s, i) => (s.cells.size ? -1 : i)).filter((i) => i >= 0),
  };
}

/**
 * Déplace un match. target = { slot, court, insert }.
 * - case libre : le match y va ;
 * - case occupée : les deux matchs sont échangés ;
 * - insert : un nouveau créneau est créé avant `slot`.
 * Un créneau qui n'a plus aucun match est supprimé.
 */
export function applyMove(plan, key, { slot, court, insert = false }) {
  const slots = planToSlots(plan);
  let si = slots.findIndex((s) => [...s.cells.values()].includes(key));
  if (si < 0) return plan;
  const sc = [...slots[si].cells].find(([, k]) => k === key)[0];
  if (insert) {
    slots.splice(slot, 0, { cells: new Map(), rest: false });
    if (si >= slot) si++;
  } else {
    if (slot === si && court === sc) return plan;
    while (slots.length <= slot) slots.push({ cells: new Map(), rest: false });
  }
  const tgt = slots[slot];
  const other = tgt.cells.get(court);
  slots[si].cells.delete(sc);
  if (other !== undefined && other !== key) slots[si].cells.set(sc, other);
  tgt.cells.set(court, key);
  tgt.rest = false;
  return slotsToPlan(slots);
}

/** Supprime un créneau vide (créneau de repos). */
export function removeSlot(plan, index) {
  const slots = planToSlots(plan);
  if (slots[index] && !slots[index].cells.size) slots.splice(index, 1);
  return slotsToPlan(slots);
}

/**
 * Construit le planning complet d'un tournoi.
 * t = { pools: [[teamId]], courts: [{name}], settings: {...}, plan?: {entries, rest} }
 */
export function buildSchedule(t) {
  const s = t.settings || {};
  const courts = clampInt(Array.isArray(t.courts) ? t.courts.length : s.courts, 1, 50, 1);
  const dur = clampInt(s.matchDuration, 1, 600, 12);
  const gap = clampInt(s.changeover, 0, 240, 0);
  const maxC = clampInt(s.maxConsecutive, 1, 20, 1);
  const start = parseTime(s.startTime);
  const breakMin = clampInt(s.finals?.breakBefore, 0, 600, 0);
  const pauses = (Array.isArray(s.pauses) ? s.pauses : [])
    .map((p) => ({ label: p.label || 'Pause', start: parseTime(p.start), end: parseTime(p.start) + clampInt(p.duration, 0, 600, 0) }))
    .filter((p) => p.end > p.start)
    .sort((a, b) => a.start - b.start);
  const pools = (Array.isArray(t.pools) ? t.pools : []).map((p) => p.slice());
  const teamIds = pools.flat();
  const warnings = [];

  const poolReq = [];
  pools.forEach((ids, pi) => roundRobin(ids).forEach(([a, b]) => poolReq.push({
    phase: 'pool', pool: pi, a, b, labelA: null, labelB: null, code: null, roundName: null, key: poolKey(a, b),
  })));
  const fp = finalsPlan(pools, s.finals);
  const finalReq = fp.rounds.flatMap((r, ri) => r.matches.map((fm) => ({
    phase: 'final', pool: null, a: null, b: null, labelA: fm.labelA, labelB: fm.labelB,
    code: fm.code, roundName: fm.name, round: ri, key: finalKey(fm.code),
  })));

  const manual = !!(t.plan && Array.isArray(t.plan.entries) && t.plan.entries.length);
  const ctx = { poolReq, finalReq, courts, maxC, start, dur, gap, pauses, seed: clampInt(s.seed, 0, 2 ** 31, 1), breakMin };
  const layout = manual ? layoutFromPlan(t.plan, ctx) : autoLayout(ctx);

  // Ligne du temps (avec la pause avant la phase finale).
  const firstFinal = layout.findIndex((sl) => sl.matches.some((m) => m.phase === 'final'));
  const extra = {};
  if (firstFinal > 0 && breakMin > 0) extra[firstFinal] = { label: 'Pause avant la phase finale', minutes: breakMin };
  const timeline = makeTimeline({ start, dur, gap, pauses, extra });

  const slots = [];
  let num = 0;
  layout.forEach((sl, i) => {
    const tl = timeline.get(i);
    const ms = sl.matches.map((m) => {
      num++;
      return { ...m, num, id: `M${num}`, slot: i, start: tl.start, end: tl.end, issues: [], warns: [], chained: [] };
    });
    slots.push({ index: i, start: tl.start, end: tl.end, pause: tl.pause, matches: ms, phase: ms.some((m) => m.phase === 'final') ? 'final' : 'pool' });
  });
  const allMatches = slots.flatMap((sl) => sl.matches);

  // Statistiques par équipe + contrôles.
  const teamStats = new Map(teamIds.map((id) => [id, { matches: [], maxStreak: 0, longestWait: 0 }]));
  for (const m of allMatches) {
    if (m.a && teamStats.has(m.a)) teamStats.get(m.a).matches.push(m);
    if (m.b && teamStats.has(m.b)) teamStats.get(m.b).matches.push(m);
  }
  let globalMaxStreak = 0;
  const nameOf = (id) => (t.teams || []).find((x) => x.id === id)?.name || 'Une équipe';
  for (const [id, st] of teamStats) {
    let run = 0;
    let prev = null;
    for (const m of st.matches) {
      if (prev && m.slot === prev.slot) {
        m.issues.push(`${nameOf(id)} a deux matchs en même temps`);
        prev.issues.push(`${nameOf(id)} a deux matchs en même temps`);
        continue;
      }
      // Deux créneaux qui se suivent sans pause entre eux = matchs consécutifs.
      if (prev && m.slot === prev.slot + 1 && !slots[m.slot].pause) run++; else run = 1;
      if (prev) st.longestWait = Math.max(st.longestWait, m.start - prev.end);
      if (run >= 2) { m.warns.push(`${nameOf(id)} enchaîne ${run} matchs d'affilée`); m.chained.push(id); }
      st.maxStreak = Math.max(st.maxStreak, run);
      prev = m;
    }
    globalMaxStreak = Math.max(globalMaxStreak, st.maxStreak);
  }
  const lastPoolSlot = Math.max(-1, ...allMatches.filter((m) => m.phase === 'pool').map((m) => m.slot));
  const byCode = new Map(allMatches.filter((m) => m.code).map((m) => [m.code, m]));
  for (const m of allMatches.filter((x) => x.phase === 'final')) {
    if (m.slot <= lastPoolSlot) m.issues.push('programmé avant la fin des poules');
    for (const lbl of [m.labelA, m.labelB]) {
      const ref = /^(?:Vainqueur|Perdant) (\S+)$/.exec(lbl || '');
      const dep = ref && byCode.get(ref[1]);
      if (dep && dep.slot >= m.slot) m.issues.push(`doit se jouer après ${dep.id} (${dep.code})`);
    }
  }
  allMatches.forEach((m) => { m.issues = [...new Set(m.issues)]; m.warns = [...new Set(m.warns)]; });
  const conflictCount = allMatches.filter((m) => m.issues.length).length;
  const streakCount = allMatches.filter((m) => m.warns.length).length;
  const counts = [...teamStats.values()].map((x) => x.matches.length);

  // Avertissements.
  if (teamIds.length < 2) warnings.push({ level: 'error', text: 'Ajoutez au moins 2 équipes pour pouvoir générer un planning.' });
  if (conflictCount) warnings.push({ level: 'error', text: `${conflictCount} match${conflictCount > 1 ? 's posent' : ' pose'} problème (signalé${conflictCount > 1 ? 's' : ''} en rouge dans la grille).` });
  if (streakCount) warnings.push({ level: 'warn', text: `${streakCount} match${streakCount > 1 ? 's' : ''} enchaîné${streakCount > 1 ? 's' : ''} sans repos par une équipe (signalé${streakCount > 1 ? 's' : ''} en orange). C'est possible, mais à surveiller.` });
  pools.forEach((ids, i) => {
    if (ids.length === 0) warnings.push({ level: 'warn', text: `La poule ${poolName(i)} est vide.` });
    else if (ids.length === 1) warnings.push({ level: 'warn', text: `La poule ${poolName(i)} n'a qu'une seule équipe : elle ne jouera aucun match de poule.` });
  });
  const maxParallel = pools.reduce((acc, p) => acc + Math.floor(p.length / 2), 0);
  if (maxParallel > 0 && courts > maxParallel) {
    warnings.push({ level: 'info', text: `Au maximum ${maxParallel} match${maxParallel > 1 ? 's' : ''} peu${maxParallel > 1 ? 'vent' : 't'} se jouer en même temps pendant les poules : ${courts - maxParallel} terrain${courts - maxParallel > 1 ? 's resteront' : ' restera'} libre${courts - maxParallel > 1 ? 's' : ''}.` });
  }
  const endTime = slots.length ? slots[slots.length - 1].end : start;
  if (endTime >= 24 * 60) warnings.push({ level: 'warn', text: 'Le tournoi se termine après minuit ! Ajoutez des terrains, raccourcissez les matchs ou réduisez les pauses.' });
  if (s.finals?.enabled && fp.qualifiers && fp.qualifiers !== clampInt(s.finals.qualifiers, 2, 32, 4)) {
    warnings.push({ level: 'info', text: `Phase finale ajustée à ${fp.qualifiers} équipes qualifiées (pas assez d'équipes pour en qualifier ${s.finals.qualifiers}).` });
  }

  const poolSlotCount = lastPoolSlot + 1;
  return {
    slots,
    teamStats,
    finals: fp,
    warnings,
    manual,
    summary: {
      start: slots.length ? slots[0].start : start,
      end: endTime,
      slotLength: dur + gap,
      poolSlotCount,
      slotCount: slots.length,
      poolMatchCount: poolReq.length,
      finalMatchCount: finalReq.length,
      minPerTeam: counts.length ? Math.min(...counts) : 0,
      maxPerTeam: counts.length ? Math.max(...counts) : 0,
      maxStreak: globalMaxStreak,
      idleCourtSlots: poolSlotCount * courts - poolReq.length,
      conflictCount,
      streakCount,
      courts,
      maxConsecutive: maxC,
    },
  };
}
