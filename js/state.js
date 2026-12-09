// Sportoo — modèle de données du tournoi, normalisation et brouillon local.
import { clampInt } from './scheduler.js?v=202612090812';

export const APP_ID = 'sportoo';
export const FORMAT_VERSION = 1;

export const TEAM_COLORS = [
  '#ff6a2b', '#12a594', '#7c5cff', '#ff4f8b', '#e9a800', '#2d8cf0',
  '#2fb55d', '#e8590c', '#a855f7', '#0ea5e9', '#d6336c', '#5c940d',
  '#8d6e63', '#f06595', '#20c997', '#4263eb',
];

export const DEFAULT_SETTINGS = {
  poolCount: 2,
  startTime: '09:00',
  matchDuration: 12,
  changeover: 3,
  maxConsecutive: 1,
  pauses: [],
  seed: 1,
  finals: { enabled: false, qualifiers: 4, thirdPlace: true, breakBefore: 10 },
};

export const uid = () => `t${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;

export function makeTeam(i, name) {
  return { id: uid(), name: name ?? `Équipe ${i + 1}`, color: TEAM_COLORS[i % TEAM_COLORS.length] };
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function newTournament() {
  const t = {
    app: APP_ID,
    version: FORMAT_VERSION,
    name: 'Mon tournoi',
    date: todayISO(),
    location: '',
    teams: Array.from({ length: 8 }, (_, i) => makeTeam(i)),
    pools: [],
    courts: [{ name: 'Terrain 1' }, { name: 'Terrain 2' }],
    plan: null,
    settings: structuredClone(DEFAULT_SETTINGS),
  };
  return normalize(t);
}

/** Rend un tournoi cohérent quoi qu'il arrive (fichier ancien, valeurs manquantes…). */
export function normalize(t) {
  t.app = APP_ID;
  t.version = FORMAT_VERSION;
  t.name = String(t.name ?? 'Mon tournoi');
  t.date = typeof t.date === 'string' ? t.date : '';
  t.location = String(t.location ?? '');

  const seenIds = new Set();
  t.teams = (Array.isArray(t.teams) ? t.teams : [])
    .filter((x) => x && typeof x === 'object')
    .map((x, i) => {
      let id = String(x.id ?? '');
      if (!id || seenIds.has(id)) id = uid();
      seenIds.add(id);
      const color = /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : TEAM_COLORS[i % TEAM_COLORS.length];
      return { id, name: String(x.name ?? `Équipe ${i + 1}`), color };
    });

  const raw = t.settings && typeof t.settings === 'object' ? t.settings : {};
  const s = { ...structuredClone(DEFAULT_SETTINGS), ...raw };
  s.finals = { ...DEFAULT_SETTINGS.finals, ...(raw.finals || {}) };
  s.finals.enabled = !!s.finals.enabled;
  s.finals.thirdPlace = !!s.finals.thirdPlace;
  s.finals.qualifiers = clampInt(s.finals.qualifiers, 2, 32, 4);
  s.finals.breakBefore = clampInt(s.finals.breakBefore, 0, 600, 10);
  s.matchDuration = clampInt(s.matchDuration, 1, 600, 12);
  s.changeover = clampInt(s.changeover, 0, 240, 3);
  s.maxConsecutive = clampInt(s.maxConsecutive, 1, 10, 1);
  s.seed = clampInt(s.seed, 0, 2 ** 31, 1);
  s.startTime = /^\d{1,2}:\d{2}$/.test(s.startTime) ? s.startTime : '09:00';
  s.pauses = (Array.isArray(s.pauses) ? s.pauses : []).map((p) => ({
    label: String(p?.label ?? 'Pause'),
    start: /^\d{1,2}:\d{2}$/.test(p?.start) ? p.start : '12:00',
    duration: clampInt(p?.duration, 0, 600, 30),
  }));
  const n = t.teams.length;
  s.poolCount = clampInt(s.poolCount, 1, Math.max(1, Math.floor(n / 2)), 1);
  t.settings = s;

  t.courts = (Array.isArray(t.courts) ? t.courts : []).slice(0, 30).map((c, i) => ({ name: String(c?.name ?? `Terrain ${i + 1}`) }));
  if (!t.courts.length) t.courts = [{ name: 'Terrain 1' }];

  // Poules : chaque équipe dans exactement une poule.
  const order = new Map(t.teams.map((x, i) => [x.id, i]));
  const seen = new Set();
  let pools = (Array.isArray(t.pools) ? t.pools : []).map((p) => (Array.isArray(p) ? p : [])
    .map(String)
    .filter((id) => order.has(id) && !seen.has(id) && seen.add(id)));
  const overflow = pools.slice(s.poolCount).flat();
  overflow.forEach((id) => seen.delete(id));
  pools = pools.slice(0, s.poolCount);
  while (pools.length < s.poolCount) pools.push([]);
  const missing = t.teams.map((x) => x.id).filter((id) => !seen.has(id));
  for (const id of missing) {
    let target = 0;
    pools.forEach((p, i) => { if (p.length < pools[target].length) target = i; });
    pools[target].push(id);
  }
  t.pools = pools;

  // Planning ajusté à la main (null = planning automatique).
  if (t.plan && Array.isArray(t.plan.entries)) {
    const entries = t.plan.entries
      .filter((e) => e && typeof e.key === 'string')
      .map((e) => ({ key: e.key, slot: clampInt(e.slot, 0, 1999, 0), court: clampInt(e.court, 0, 49, 0) }));
    const rest = (Array.isArray(t.plan.rest) ? t.plan.rest : []).map((r) => clampInt(r, 0, 1999, 0));
    t.plan = entries.length ? { entries, rest } : null;
  } else t.plan = null;
  return t;
}

/** Équilibre les poules (écart max d'une équipe) sans tout mélanger. */
export function rebalancePools(t) {
  const pools = t.pools;
  for (let guard = 0; guard < 500; guard++) {
    let big = 0;
    let small = 0;
    pools.forEach((p, i) => {
      if (p.length > pools[big].length) big = i;
      if (p.length < pools[small].length) small = i;
    });
    if (pools[big].length - pools[small].length <= 1) break;
    pools[small].push(pools[big].pop());
  }
}

/** Répartit les équipes : dans l'ordre de la liste, ou par tirage au sort. */
export function distributeTeams(t, shuffle = false) {
  const ids = t.teams.map((x) => x.id);
  if (shuffle) {
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
  }
  const P = t.settings.poolCount;
  const base = Math.floor(ids.length / P);
  const extra = ids.length % P;
  const pools = [];
  let k = 0;
  for (let i = 0; i < P; i++) {
    const size = base + (i < extra ? 1 : 0);
    pools.push(ids.slice(k, k + size));
    k += size;
  }
  t.pools = pools;
}

export function serialize(t) {
  return JSON.stringify({ ...t, app: APP_ID, version: FORMAT_VERSION, savedAt: new Date().toISOString() }, null, 2);
}

export function parseTournament(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("Ce fichier n'est pas un fichier JSON valide."); }
  if (!data || typeof data !== 'object' || !Array.isArray(data.teams)) {
    throw new Error("Ce fichier ne ressemble pas à un tournoi Sportoo (liste d'équipes introuvable).");
  }
  return normalize(data);
}

const DRAFT_KEY = 'sportoo:draft';

export function saveDraft(t) {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), data: t })); } catch { /* stockage indisponible */ }
}

export function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d && d.data && Array.isArray(d.data.teams) ? d : null;
  } catch { return null; }
}

export function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* rien */ }
}
