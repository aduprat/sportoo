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

/**
 * Construit le planning complet d'un tournoi.
 * t = { pools: [[teamId]], courts: [{name}], settings: {...} }
 */
export function buildSchedule(t) {
  const s = t.settings || {};
  const courts = clampInt(Array.isArray(t.courts) ? t.courts.length : s.courts, 1, 50, 1);
  const dur = clampInt(s.matchDuration, 1, 600, 12);
  const gap = clampInt(s.changeover, 0, 240, 0);
  const maxC = clampInt(s.maxConsecutive, 1, 20, 1);
  const start = parseTime(s.startTime);
  const pauses = (Array.isArray(s.pauses) ? s.pauses : [])
    .map((p) => ({ label: p.label || 'Pause', start: parseTime(p.start), end: parseTime(p.start) + clampInt(p.duration, 0, 600, 0) }))
    .filter((p) => p.end > p.start)
    .sort((a, b) => a.start - b.start);
  const pools = (Array.isArray(t.pools) ? t.pools : []).map((p) => p.slice());
  const teamIds = pools.flat();
  const warnings = [];

  const matches = [];
  pools.forEach((ids, pi) => roundRobin(ids).forEach(([a, b]) => matches.push({ pool: pi, a, b })));

  // 1. Phase de poules : on essaie plusieurs organisations et on garde la meilleure.
  const tl0 = makeTimeline({ start, dur, gap, pauses });
  let bestSlots = [];
  if (matches.length) {
    let bestScore = Infinity;
    const seed = clampInt(s.seed, 0, 2 ** 31, 1);
    const trials = clampInt(3e6 / (matches.length ** 2), 12, 240, 40);
    for (let k = 0; k < trials; k++) {
      const rng = mulberry32(seed * 7919 + k * 104729 + 17);
      const slots = runGreedy(matches, { courts, maxC, timeline: tl0 }, rng, seed === 1 && k === 0 ? 0 : 4);
      const sc = scoreSlots(slots);
      if (sc < bestScore) { bestScore = sc; bestSlots = slots; }
    }
  }

  // 2. Attribution des terrains : une poule garde autant que possible le même terrain.
  const poolCourt = new Map();
  const placed = bestSlots.map((ms) => {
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
    return res.sort((x, y) => x.court - y.court);
  });

  // 3. Phase finale (facultative).
  const fp = finalsPlan(pools, s.finals);
  const finalsSlots = {};
  const extra = {};
  if (fp.rounds.length) {
    const breakMin = clampInt(s.finals?.breakBefore, 0, 600, 0);
    let si = placed.length;
    if (si > 0 && breakMin > 0) extra[si] = { label: 'Pause avant la phase finale', minutes: breakMin };
    const tl = makeTimeline({ start, dur, gap, pauses, extra });
    const needGap = (idx) => maxC <= 1 && idx > 0 && !tl.get(idx).pause;
    if (si > 0 && needGap(si)) si++;
    fp.rounds.forEach((round, ri) => {
      for (let i = 0; i < round.matches.length; i += courts) {
        finalsSlots[si] = round.matches.slice(i, i + courts).map((fm, c) => ({
          phase: 'final', pool: null, a: null, b: null, labelA: fm.labelA, labelB: fm.labelB,
          code: fm.code, roundName: fm.name, court: c,
        }));
        si++;
      }
      if (ri < fp.rounds.length - 1 && needGap(si)) si++;
    });
  }

  const timeline = makeTimeline({ start, dur, gap, pauses, extra });
  const lastIndex = Math.max(placed.length - 1, ...Object.keys(finalsSlots).map(Number));
  const slots = [];
  let num = 0;
  for (let i = 0; i <= lastIndex; i++) {
    const tl = timeline.get(i);
    const raw = i < placed.length
      ? placed[i].map((m) => ({ ...m, phase: 'pool', labelA: null, labelB: null, code: null, roundName: null }))
      : (finalsSlots[i] || []);
    const ms = raw.map((m) => {
      num++;
      return { ...m, num, id: `M${num}`, slot: i, start: tl.start, end: tl.end };
    });
    slots.push({ index: i, start: tl.start, end: tl.end, pause: tl.pause, matches: ms, phase: i < placed.length ? 'pool' : 'final' });
  }

  // 4. Statistiques par équipe.
  const teamStats = new Map(teamIds.map((id) => [id, { matches: [], maxStreak: 0, longestWait: 0 }]));
  for (const sl of slots) for (const m of sl.matches) {
    if (m.a && teamStats.has(m.a)) teamStats.get(m.a).matches.push(m);
    if (m.b && teamStats.has(m.b)) teamStats.get(m.b).matches.push(m);
  }
  let globalMaxStreak = 0;
  for (const st of teamStats.values()) {
    let run = 0;
    let prev = null;
    for (const m of st.matches) {
      if (prev && m.slot === prev.slot + 1 && !slots[m.slot].pause) run++; else run = 1;
      if (prev) st.longestWait = Math.max(st.longestWait, m.start - prev.end);
      st.maxStreak = Math.max(st.maxStreak, run);
      prev = m;
    }
    globalMaxStreak = Math.max(globalMaxStreak, st.maxStreak);
  }
  const counts = [...teamStats.values()].map((x) => x.matches.length);

  // 5. Avertissements.
  if (teamIds.length < 2) warnings.push({ level: 'error', text: 'Ajoutez au moins 2 équipes pour pouvoir générer un planning.' });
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

  return {
    slots,
    teamStats,
    finals: fp,
    warnings,
    summary: {
      start: slots.length ? slots[0].start : start,
      end: endTime,
      slotLength: dur + gap,
      poolSlotCount: placed.length,
      slotCount: slots.length,
      poolMatchCount: matches.length,
      finalMatchCount: fp.rounds.reduce((a, r) => a + r.matches.length, 0),
      minPerTeam: counts.length ? Math.min(...counts) : 0,
      maxPerTeam: counts.length ? Math.max(...counts) : 0,
      maxStreak: globalMaxStreak,
      idleCourtSlots: placed.length * courts - matches.length,
      courts,
      maxConsecutive: maxC,
    },
  };
}
