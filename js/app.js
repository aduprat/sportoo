// Sportoo — interface
import {
  buildSchedule, poolName, poolColor, formatTime, formatDuration, finalsPlan, clampInt,
  planFromSchedule, applyMove, removeSlot,
} from './scheduler.js?v=202612090820';
import {
  newTournament, normalize, makeTeam, rebalancePools, distributeTeams,
  serialize, parseTournament, saveDraft, loadDraft,
} from './state.js?v=202612090820';
import { renderDocuments, courtColor } from './documents.js?v=202612090820';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

const APP_VERSION = '202612090820';

const TABS = [
  { id: 'teams', label: 'Équipes' },
  { id: 'pools', label: 'Poules' },
  { id: 'timing', label: 'Terrains & horaires' },
  { id: 'planning', label: 'Planning' },
  { id: 'docs', label: 'Documents' },
];

let T = null;
let dirty = false;
let activeTab = 'teams';
let cache = { key: null, value: null };
const ui = { pasteOpen: false, highlight: '', docs: { full: true, standings: true, teams: true, courts: true, signs: true }, popPools: false, moving: null };

/* ---------------------------------------------------------------- Données */

function schedule() {
  const key = JSON.stringify([T.pools, T.settings, T.courts.length, T.plan, T.teams.map((x) => x.name)]);
  if (key !== cache.key) cache = { key, value: buildSchedule(T) };
  return cache.value;
}

const teamById = (id) => T.teams.find((x) => x.id === id);
const teamName = (id) => teamById(id)?.name || '?';
const poolOf = (id) => T.pools.findIndex((p) => p.includes(id));

let draftTimer = null;
function changed(render = false) {
  normalize(T);
  dirty = true;
  updateTop();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => saveDraft(T), 300);
  if (render) renderActive();
}

/* ---------------------------------------------------------------- Accueil */

function showHome() {
  $('#workspace').hidden = true;
  $('#home').hidden = false;
  document.title = 'Sportoo · Le planning de votre tournoi';
  const d = loadDraft();
  const box = $('#draft-box');
  if (d) {
    const when = new Date(d.savedAt);
    $('#draft-text').innerHTML = `Un brouillon de <strong>« ${esc(d.data.name || 'tournoi')} »</strong> a été modifié le ${when.toLocaleDateString('fr-FR')} à ${when.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.`;
    box.hidden = false;
  } else box.hidden = true;
}

function openWorkspace(t, isDirty = false) {
  T = normalize(t);
  dirty = isDirty;
  cache = { key: null, value: null };
  ui.highlight = '';
  $('#home').hidden = true;
  $('#workspace').hidden = false;
  $('#home-error').textContent = '';
  renderTabs();
  switchTab('teams', false);
  updateTop();
  saveDraft(T);
}

function loadFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      openWorkspace(parseTournament(String(reader.result)));
      toast(`Tournoi « ${T.name} » chargé`);
    } catch (err) {
      $('#home-error').textContent = err.message;
    }
  };
  reader.onerror = () => { $('#home-error').textContent = 'Impossible de lire ce fichier.'; };
  reader.readAsText(file);
}

/* ---------------------------------------------------------------- Haut de page */

function updateTop() {
  if (!T) return;
  $('#top-name').textContent = T.name || 'Tournoi sans nom';
  $('#dirty').hidden = !dirty;
  document.title = `${T.name || 'Tournoi'} · Sportoo`;
}

function slug(s) {
  return (s || 'tournoi').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tournoi';
}

function save() {
  const blob = new Blob([serialize(T)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const file = `${slug(T.name)}.json`;
  a.href = url;
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  dirty = false;
  updateTop();
  toast(`Sauvegardé dans « ${file} » (dossier Téléchargements)`);
}

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

/* ---------------------------------------------------------------- Onglets */

function renderTabs() {
  $('#tablist').innerHTML = TABS.map((t, i) => `
    <button type="button" role="tab" id="tab-${t.id}" aria-controls="panel-${t.id}" aria-selected="false" tabindex="-1" data-tab="${t.id}">
      <span class="step-num" aria-hidden="true">${i + 1}</span><span class="step-label">${t.label}</span>
    </button>`).join('');
}

function switchTab(id, focus = true) {
  activeTab = id;
  for (const t of TABS) {
    const tab = $(`#tab-${t.id}`);
    const on = t.id === id;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $(`#panel-${t.id}`).hidden = !on;
  }
  renderActive();
  if (focus) $('#main').focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

const RENDER = {
  teams: renderTeams,
  pools: renderPools,
  timing: renderTiming,
  planning: renderPlanning,
  docs: renderDocs,
};

function focusKey(el) {
  if (!el) return null;
  if (el.dataset.key) return el.dataset.key;
  if (el.dataset.action) return `a:${el.dataset.action}:${el.dataset.name || ''}:${el.dataset.delta || ''}:${el.dataset.id || ''}`;
  return null;
}

function renderActive() {
  const panel = $(`#panel-${activeTab}`);
  const ae = document.activeElement;
  let key = null;
  let sel = null;
  if (ae && panel.contains(ae)) {
    key = focusKey(ae);
    try { sel = [ae.selectionStart, ae.selectionEnd]; } catch { sel = null; }
  }
  panel.innerHTML = RENDER[activeTab]();
  if (key) {
    const el = $$('[data-key],[data-action]', panel).find((e) => focusKey(e) === key);
    if (el && !el.disabled) {
      el.focus({ preventScroll: true });
      if (sel && sel[0] != null) { try { el.setSelectionRange(sel[0], sel[1]); } catch { /* type number */ } }
    }
  }
  ui.popPools = false;
}

/* ---------------------------------------------------------------- Composants */

function stepper(name, value, min, max, label) {
  return `<div class="stepper" role="group" aria-label="${esc(label)}">
    <button type="button" class="step-btn" data-action="step" data-name="${name}" data-delta="-1" aria-label="${esc(label)} : diminuer" ${value <= min ? 'disabled' : ''}>−</button>
    <input type="number" inputmode="numeric" data-key="stepper-${name}" data-field="stepper" data-name="${name}" min="${min}" max="${max}" value="${value}" aria-label="${esc(label)}">
    <button type="button" class="step-btn" data-action="step" data-name="${name}" data-delta="1" aria-label="${esc(label)} : augmenter" ${value >= max ? 'disabled' : ''}>+</button>
  </div>`;
}

function navButtons() {
  const i = TABS.findIndex((t) => t.id === activeTab);
  const prev = TABS[i - 1];
  const next = TABS[i + 1];
  return `<div class="panel-nav no-print">
    ${prev ? `<button type="button" class="btn btn-ghost" data-action="goto" data-name="${prev.id}">← ${prev.label}</button>` : '<span></span>'}
    ${next ? `<button type="button" class="btn btn-primary" data-action="goto" data-name="${next.id}">${next.label} →</button>` : ''}
  </div>`;
}

function head(title, lead, emoji) {
  return `<div class="panel-head"><h2><span class="h-emoji" aria-hidden="true">${emoji}</span>${title}</h2><p class="lead">${lead}</p></div>`;
}

function teamChip(id, extra = '') {
  const tm = teamById(id);
  if (!tm) return '';
  return `<span class="tchip" style="--c:${tm.color}"><span class="dot" aria-hidden="true"></span>${esc(tm.name)}${extra}</span>`;
}

function poolSummary() {
  const sizes = T.pools.map((p) => p.length);
  const groups = new Map();
  sizes.forEach((s) => groups.set(s, (groups.get(s) || 0) + 1));
  const parts = [...groups.entries()].sort((a, b) => b[0] - a[0])
    .map(([size, count]) => `${count} poule${count > 1 ? 's' : ''} de ${size}`);
  return parts.join(' et ');
}

/* ---------------------------------------------------------------- 1. Équipes */

function renderTeams() {
  const n = T.teams.length;
  return `${head('Les équipes', 'Donnez un nom à votre tournoi et inscrivez les équipes participantes.', '🏀')}
  <div class="grid-2">
    <div class="card">
      <h3>Le tournoi</h3>
      <label class="field"><span>Nom du tournoi</span>
        <input type="text" data-key="name" data-field="name" value="${esc(T.name)}" maxlength="80" placeholder="Ex. : Tournoi de Noël U13"></label>
      <div class="row">
        <label class="field"><span>Date</span><input type="date" data-key="date" data-field="date" value="${esc(T.date)}"></label>
        <label class="field"><span>Lieu <em>(facultatif)</em></span><input type="text" data-key="location" data-field="location" value="${esc(T.location)}" maxlength="80" placeholder="Ex. : Gymnase Jean Macé"></label>
      </div>
    </div>
    <div class="card card-sun">
      <h3>Combien d'équipes ?</h3>
      ${stepper('teamCount', n, 2, 64, "Nombre d'équipes")}
      <p class="hint">Les noms se modifient dans la liste juste en dessous.</p>
      <details class="paste" ${ui.pasteOpen ? 'open' : ''} data-key="paste-details">
        <summary>Coller une liste de noms</summary>
        <label class="field"><span>Une équipe par ligne</span>
          <textarea data-key="paste" id="paste-area" rows="5" placeholder="Les Panthères&#10;Les Aigles&#10;BC Lyon…"></textarea></label>
        <button type="button" class="btn" data-action="paste-teams">Utiliser cette liste</button>
      </details>
    </div>
  </div>
  <div class="card">
    <div class="card-head">
      <h3>Noms des équipes <span class="count-badge">${n}</span></h3>
      <button type="button" class="btn btn-small" data-action="add-team">+ Ajouter une équipe</button>
    </div>
    <ol class="team-list">
      ${T.teams.map((tm, i) => {
        const p = poolOf(tm.id);
        return `<li class="team-row">
          <span class="team-num" aria-hidden="true">${i + 1}</span>
          <label class="color-pick" style="--c:${tm.color}" title="Changer la couleur">
            <input type="color" value="${tm.color}" data-field="team-color" data-id="${tm.id}" data-key="color-${tm.id}" aria-label="Couleur de l'équipe ${i + 1}">
          </label>
          <input type="text" class="team-input" data-key="team-${tm.id}" data-field="team-name" data-id="${tm.id}" value="${esc(tm.name)}" maxlength="40" aria-label="Nom de l'équipe ${i + 1}">
          ${p >= 0 ? `<span class="pool-tag" style="--pc:${poolColor(p)}" title="Poule ${poolName(p)}">${poolName(p)}</span>` : ''}
          <button type="button" class="icon-btn" data-action="remove-team" data-id="${tm.id}" aria-label="Supprimer ${esc(tm.name)}" ${n <= 2 ? 'disabled' : ''}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </li>`;
      }).join('')}
    </ol>
  </div>
  ${navButtons()}`;
}

/* ---------------------------------------------------------------- 2. Poules */

function renderPools() {
  const n = T.teams.length;
  const P = T.settings.poolCount;
  const maxPools = Math.max(1, Math.floor(n / 2));
  const poolMatches = T.pools.reduce((a, p) => a + (p.length * (p.length - 1)) / 2, 0);
  const sizes = T.pools.map((p) => p.length);
  const perTeam = [...new Set(sizes.map((s) => Math.max(0, s - 1)))].sort((a, b) => a - b);
  const f = T.settings.finals;
  const fp = finalsPlan(T.pools, f);
  const qualOptions = [2, 4, 8, 16].filter((q) => q <= n);

  return `${head('Les poules', 'Dans chaque poule, toutes les équipes se rencontrent. Glissez-déposez une équipe pour la changer de poule.', '🎲')}
  <div class="grid-2">
    <div class="card card-sun">
      <h3>Nombre de poules</h3>
      ${stepper('poolCount', P, 1, maxPools, 'Nombre de poules')}
      <p class="big-fact">${plural(n, 'équipe', 'équipes')} → <strong>${poolSummary()}</strong></p>
      <p class="hint">${plural(poolMatches, 'match', 'matchs')} de poule au total · ${perTeam.join(' ou ')} match${Math.max(...perTeam) > 1 ? 's' : ''} par équipe.</p>
    </div>
    <div class="card">
      <h3>Répartition</h3>
      <p class="hint">Mélangez les équipes au hasard ou répartissez-les dans l'ordre de la liste.</p>
      <div class="btn-row">
        <button type="button" class="btn btn-fun" data-action="draw">🎲 Tirage au sort</button>
        <button type="button" class="btn" data-action="distribute">Dans l'ordre de la liste</button>
      </div>
    </div>
  </div>

  <div class="pool-grid ${ui.popPools ? 'pop' : ''}">
    ${T.pools.map((ids, pi) => `
      <div class="pool-card" style="--pc:${poolColor(pi)}" data-drop="${pi}">
        <div class="pool-head">
          <span class="pool-badge" aria-hidden="true">${poolName(pi)}</span>
          <div><h3>Poule ${poolName(pi)}</h3>
          <span class="pool-meta">${plural(ids.length, 'équipe', 'équipes')} · ${plural((ids.length * (ids.length - 1)) / 2, 'match', 'matchs')}</span></div>
        </div>
        <ul class="chip-list">
          ${ids.map((id, k) => {
            const tm = teamById(id);
            return `<li class="chip" draggable="true" data-team="${id}" style="--c:${tm.color}; --i:${k}">
              <span class="grip" aria-hidden="true">⋮⋮</span>
              <span class="dot" aria-hidden="true"></span>
              <span class="chip-name">${esc(tm.name)}</span>
              <select data-field="team-pool" data-id="${id}" data-key="pool-${id}" aria-label="Poule de ${esc(tm.name)}">
                ${T.pools.map((_, j) => `<option value="${j}" ${j === pi ? 'selected' : ''}>${poolName(j)}</option>`).join('')}
              </select>
            </li>`;
          }).join('') || '<li class="chip-empty">Déposez une équipe ici</li>'}
        </ul>
      </div>`).join('')}
  </div>

  <div class="card">
    <div class="card-head">
      <h3>🏆 Phase finale <em class="muted">(facultative)</em></h3>
      <label class="switch"><input type="checkbox" data-field="finals-enabled" data-key="finals-enabled" ${f.enabled ? 'checked' : ''}><span class="switch-ui" aria-hidden="true"></span><span>Ajouter une phase finale</span></label>
    </div>
    ${f.enabled ? `
      <div class="row row-wrap">
        <label class="field"><span>Équipes qualifiées</span>
          <select data-field="finals-qualifiers" data-key="finals-qualifiers">
            ${qualOptions.map((q) => `<option value="${q}" ${q === fp.qualifiers ? 'selected' : ''}>${q} équipes${q === 2 ? ' (finale directe)' : q === 4 ? ' (demi-finales)' : q === 8 ? ' (quarts de finale)' : ' (huitièmes)'}</option>`).join('')}
          </select></label>
        <label class="field"><span>Pause avant la phase finale</span>
          <span class="unit-input"><input type="number" min="0" max="600" data-field="finals-break" data-key="finals-break" value="${f.breakBefore}"><span>min</span></span></label>
        ${fp.qualifiers >= 4 ? `<label class="check"><input type="checkbox" data-field="finals-third" data-key="finals-third" ${f.thirdPlace ? 'checked' : ''}><span>Match pour la 3<sup>e</sup> place</span></label>` : ''}
      </div>
      <div class="bracket">
        ${fp.rounds.map((r) => `<div class="bracket-round"><h4>${r.matches.length > 1 && r.matches[0].code !== 'PF' ? r.name + 's' : r.name}</h4>
          ${r.matches.map((m) => `<div class="bracket-match ${m.code === 'F' ? 'is-final' : ''}"><span class="code">${m.code === 'PF' ? 'Petite finale' : m.code}</span><span>${esc(m.labelA)}</span><span class="vs">contre</span><span>${esc(m.labelB)}</span></div>`).join('')}
        </div>`).join('')}
      </div>
      <p class="hint">Les noms des équipes qualifiées seront connus à l'issue des poules : les documents affichent donc « 1<sup>er</sup> poule A », « Vainqueur DF1 »…</p>
    ` : '<p class="hint">Activez cette option pour ajouter des demi-finales, une finale… à la suite des poules.</p>'}
  </div>
  ${navButtons()}`;
}

/* ---------------------------------------------------------------- 3. Terrains & horaires */

function timingSummaryHTML() {
  const sc = schedule();
  const s = sc.summary;
  return `<div class="summary-strip" id="timing-summary" aria-live="polite">
    <div class="sum"><span class="sum-label">Début</span><span class="sum-value">${formatTime(s.start)}</span></div>
    <div class="sum sum-hot"><span class="sum-label">Fin estimée</span><span class="sum-value">${formatTime(s.end)}</span></div>
    <div class="sum"><span class="sum-label">Durée totale</span><span class="sum-value">${formatDuration(s.end - s.start)}</span></div>
    <div class="sum"><span class="sum-label">Matchs</span><span class="sum-value">${s.poolMatchCount + s.finalMatchCount}</span></div>
  </div>`;
}

function renderTiming() {
  const s = T.settings;
  const C = T.courts.length;
  return `${head('Terrains & horaires', 'Combien de matchs en même temps, à quelle heure on commence, et combien de temps dure chaque match.', '⏱️')}
  ${timingSummaryHTML()}
  <div class="grid-2">
    <div class="card card-sun">
      <h3>Terrains disponibles en parallèle</h3>
      ${stepper('courtCount', C, 1, 30, 'Nombre de terrains')}
      <p class="hint">Chaque terrain a sa table de marque. Vous pouvez les renommer :</p>
      <ul class="court-list">
        ${T.courts.map((c, i) => `<li><span class="court-num" style="--pc:${courtColor(i)}" aria-hidden="true">${i + 1}</span>
          <input type="text" data-field="court-name" data-index="${i}" data-key="court-${i}" value="${esc(c.name)}" maxlength="40" aria-label="Nom du terrain ${i + 1}"></li>`).join('')}
      </ul>
    </div>
    <div class="card">
      <h3>Le timing</h3>
      <div class="row row-wrap">
        <label class="field"><span>Heure de début</span><input type="time" data-field="setting" data-name="startTime" data-key="startTime" value="${esc(s.startTime)}"></label>
        <label class="field"><span>Durée d'un match</span>
          <span class="unit-input"><input type="number" min="1" max="600" data-field="setting" data-name="matchDuration" data-key="matchDuration" value="${s.matchDuration}"><span>min</span></span></label>
        <label class="field"><span>Temps entre deux matchs</span>
          <span class="unit-input"><input type="number" min="0" max="240" data-field="setting" data-name="changeover" data-key="changeover" value="${s.changeover}"><span>min</span></span></label>
      </div>
      <p class="hint">Un nouveau match démarre toutes les <strong>${formatDuration(s.matchDuration + s.changeover)}</strong> sur chaque terrain.</p>
      <div class="field">
        <span id="maxc-label">Nombre maximum de matchs d'affilée pour une équipe</span>
        ${stepper('maxConsecutive', s.maxConsecutive, 1, 10, "Matchs d'affilée maximum")}
        <p class="hint">${s.maxConsecutive === 1 ? '✅ Recommandé : chaque équipe se repose au moins un créneau entre deux matchs.' : `Une équipe pourra jouer jusqu'à ${s.maxConsecutive} matchs à la suite : ces enchaînements seront signalés en orange dans le planning.`} Une pause remet le compteur à zéro.</p>
      </div>
    </div>
  </div>
  <div class="card">
    <div class="card-head">
      <h3>☕ Pauses</h3>
      <button type="button" class="btn btn-small" data-action="add-pause">+ Ajouter une pause</button>
    </div>
    ${s.pauses.length ? `<ul class="pause-list">
      ${s.pauses.map((p, i) => `<li class="pause-row">
        <label class="field"><span>Nom</span><input type="text" data-field="pause-label" data-index="${i}" data-key="pause-label-${i}" value="${esc(p.label)}" maxlength="40"></label>
        <label class="field"><span>Début</span><input type="time" data-field="pause-start" data-index="${i}" data-key="pause-start-${i}" value="${esc(p.start)}"></label>
        <label class="field"><span>Durée</span><span class="unit-input"><input type="number" min="0" max="600" data-field="pause-duration" data-index="${i}" data-key="pause-duration-${i}" value="${p.duration}"><span>min</span></span></label>
        <button type="button" class="icon-btn" data-action="remove-pause" data-id="${i}" aria-label="Supprimer la pause ${esc(p.label)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </li>`).join('')}
    </ul>` : '<p class="hint">Pas de pause prévue. Ajoutez par exemple une pause déjeuner : aucun match ne sera programmé pendant ce temps.</p>'}
  </div>
  ${navButtons()}`;
}

/* ---------------------------------------------------------------- 4. Planning */

function matchSide(m, side) {
  const id = side === 'a' ? m.a : m.b;
  if (id) {
    const tm = teamById(id);
    return `<span class="side ${ui.highlight === id ? 'is-hl' : ''}" style="--c:${tm?.color || '#999'}"><span class="dot" aria-hidden="true"></span>${esc(tm?.name || '?')}</span>`;
  }
  return `<span class="side side-tbd">${esc(side === 'a' ? m.labelA : m.labelB)}</span>`;
}

const sideText = (m, side) => (side === 'a' ? (m.a ? teamName(m.a) : m.labelA) : (m.b ? teamName(m.b) : m.labelB));

function matchCard(m) {
  const isPool = m.phase === 'pool';
  const color = isPool ? poolColor(m.pool) : '#1d1b3a';
  const hl = ui.highlight && (m.a === ui.highlight || m.b === ui.highlight);
  const dim = ui.highlight && !hl;
  const picked = ui.moving === m.key;
  const court = T.courts[m.court]?.name || `Terrain ${m.court + 1}`;
  const label = ui.moving && !picked
    ? `Échanger avec ${m.id} : ${sideText(m, 'a')} contre ${sideText(m, 'b')}`
    : `${m.id}, ${formatTime(m.start)}, ${court} : ${sideText(m, 'a')} contre ${sideText(m, 'b')}. ${picked ? 'Sélectionné, choisissez où le placer.' : 'Activer pour déplacer.'}`;
  return `<div class="match ${isPool ? '' : 'match-final'} ${hl ? 'is-hl' : ''} ${dim ? 'is-dim' : ''} ${picked ? 'is-picked' : ''} ${m.issues.length ? 'has-issue' : m.warns.length ? 'has-warn' : ''}"
      style="--pc:${color}" role="button" tabindex="0" draggable="true"
      data-action="pick" data-id="${esc(m.key)}" data-mkey="${esc(m.key)}" data-slot="${m.slot}" data-court="${m.court}"
      aria-pressed="${picked}" aria-label="${esc(label)}">
    <span class="match-tag"><span>${m.id} · ${isPool ? `Poule ${poolName(m.pool)}` : esc(m.roundName)}</span><span class="grip" aria-hidden="true">⋮⋮</span></span>
    ${matchSide(m, 'a')}<span class="vs" aria-hidden="true">vs</span>${matchSide(m, 'b')}
    ${m.issues.length ? `<span class="match-issue"><span aria-hidden="true">⛔</span> ${esc(m.issues.join(' · '))}</span>` : ''}
    ${m.chained.length ? `<span class="match-warn" title="${esc(m.warns.join(' · '))}"><span aria-hidden="true">⚠</span> Sans repos : ${esc(m.chained.map(teamName).join(', '))}</span>` : ''}
  </div>`;
}

function insertRow(i, cols, last = false) {
  return `<tr class="insert-tr"><th scope="row"><span>${last ? 'Nouveau créneau à la fin' : 'Nouveau créneau ici'}</span></th>
    ${Array.from({ length: cols }, (_, c) => `<td data-drop-slot="${i}" data-drop-court="${c}" data-insert="1">
      <button type="button" class="drop-btn drop-insert" data-action="place" data-name="insert" data-slot="${i}" data-court="${c}" data-id="ins-${i}-${c}" aria-label="Créer un nouveau créneau${last ? ' à la fin' : ` avant le créneau ${i + 1}`}, ${esc(T.courts[c]?.name || '')}">+ ici</button></td>`).join('')}
  </tr>`;
}

function renderPlanning() {
  const sc = schedule();
  const s = sc.summary;
  const cols = T.courts.length;
  const icons = { error: '⛔', warn: '⚠️', info: '💡' };
  const moving = ui.moving ? sc.slots.flatMap((sl) => sl.matches).find((m) => m.key === ui.moving) : null;
  if (ui.moving && !moving) ui.moving = null;

  const rows = sc.slots.map((sl) => {
    const pause = sl.pause ? `<tr class="pause-tr"><td colspan="${cols + 1}"><span>☕ ${esc(sl.pause.label)} · ${formatTime(sl.pause.start)} – ${formatTime(sl.pause.end)}</span></td></tr>` : '';
    const cells = Array.from({ length: cols }, (_, c) => {
      const m = sl.matches.find((x) => x.court === c);
      const inner = m ? matchCard(m)
        : (moving ? `<button type="button" class="drop-btn" data-action="place" data-slot="${sl.index}" data-court="${c}" data-id="cell-${sl.index}-${c}" aria-label="Placer ${moving.id} à ${formatTime(sl.start)}, ${esc(T.courts[c]?.name || '')}">Placer ici</button>` : '<span class="empty-cell">—</span>');
      return `<td data-drop-slot="${sl.index}" data-drop-court="${c}"><div class="cell">${inner}</div></td>`;
    }).join('');
    const empty = !sl.matches.length;
    return `${insertRow(sl.index, cols)}${pause}<tr class="${empty ? 'rest-tr' : ''}"><th scope="row" class="time-cell">${formatTime(sl.start)}<small>${formatTime(sl.end)}</small>
      ${empty ? `<span class="rest-label">Repos</span><button type="button" class="mini-btn" data-action="remove-slot" data-slot="${sl.index}" data-id="rm-${sl.index}" aria-label="Supprimer le créneau vide de ${formatTime(sl.start)}">Supprimer</button>` : ''}</th>${cells}</tr>`;
  }).join('') + insertRow(sc.slots.length, cols, true);

  const stats = T.teams.map((tm) => {
    const st = sc.teamStats.get(tm.id);
    if (!st) return '';
    const first = st.matches[0];
    const lastM = st.matches[st.matches.length - 1];
    return `<tr class="${ui.highlight === tm.id ? 'is-hl' : ''}">
      <th scope="row">${teamChip(tm.id)}</th>
      <td><span class="pool-tag" style="--pc:${poolColor(poolOf(tm.id))}">${poolName(poolOf(tm.id))}</span></td>
      <td>${st.matches.length}</td>
      <td>${first ? formatTime(first.start) : '—'}</td>
      <td>${lastM ? formatTime(lastM.end) : '—'}</td>
      <td class="${st.maxStreak > 1 ? 'warn' : ''}">${st.maxStreak}</td>
      <td>${st.matches.length > 1 ? formatDuration(st.longestWait) : '—'}</td>
    </tr>`;
  }).join('');

  return `${head('Le planning', 'Il se met à jour tout seul dès que vous modifiez une donnée du tournoi. Cliquez sur un match (ou glissez-le) pour le déplacer.', '📋')}
  <div class="summary-strip">
    <div class="sum"><span class="sum-label">Début</span><span class="sum-value">${formatTime(s.start)}</span></div>
    <div class="sum sum-hot"><span class="sum-label">Fin estimée</span><span class="sum-value">${formatTime(s.end)}</span></div>
    <div class="sum"><span class="sum-label">Matchs</span><span class="sum-value">${s.poolMatchCount + s.finalMatchCount}</span></div>
    <div class="sum"><span class="sum-label">Matchs / équipe</span><span class="sum-value">${s.minPerTeam === s.maxPerTeam ? s.minPerTeam : `${s.minPerTeam}–${s.maxPerTeam}`}</span></div>
    <div class="sum ${s.maxStreak <= 1 ? 'sum-ok' : 'sum-warn'}"><span class="sum-label">Max d'affilée</span><span class="sum-value">${s.maxStreak}</span></div>
  </div>
  ${sc.warnings.length ? `<ul class="warnings">${sc.warnings.map((w) => `<li class="w-${w.level}"><span aria-hidden="true">${icons[w.level]}</span> ${esc(w.text)}</li>`).join('')}</ul>` : ''}
  <div class="toolbar">
    <label class="field field-inline"><span>Suivre une équipe</span>
      <select data-field="highlight" data-key="highlight">
        <option value="">Toutes les équipes</option>
        ${T.teams.map((tm) => `<option value="${tm.id}" ${ui.highlight === tm.id ? 'selected' : ''}>${esc(tm.name)}</option>`).join('')}
      </select></label>
    <div class="btn-row btn-row-tight">
      ${sc.manual ? `<span class="manual-chip">✋ Ajusté à la main</span>
        <button type="button" class="btn" data-action="reset-plan">↺ Revenir au planning automatique</button>`
        : '<button type="button" class="btn" data-action="reshuffle">🔀 Proposer une autre organisation</button>'}
    </div>
  </div>
  <div class="move-banner ${moving ? 'is-on' : ''}" role="status" aria-live="polite">${moving ? `
    <span><strong>Déplacement de ${moving.id}</strong> (${esc(sideText(moving, 'a'))} – ${esc(sideText(moving, 'b'))}) : cliquez sur une case libre, sur un autre match pour les échanger, ou sur « + ici » pour créer un créneau.</span>
    <button type="button" class="btn btn-small" data-action="cancel-move">Annuler <kbd>Échap</kbd></button>` : ''}</div>
  ${sc.slots.length ? `<div class="table-wrap" tabindex="0" role="region" aria-label="Grille du planning">
    <table class="plan-table ${moving ? 'is-moving' : ''}" id="plan-table">
      <thead><tr><th scope="col">Horaire</th>${T.courts.map((c, i) => `<th scope="col"><span class="court-num" style="--pc:${courtColor(i)}" aria-hidden="true">${i + 1}</span> ${esc(c.name)}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
  <p class="hint">Un créneau qui n'a plus aucun match est supprimé automatiquement, et les horaires suivants sont recalculés.</p>` : '<div class="card"><p>Aucun match à planifier pour l\'instant.</p></div>'}
  <div class="card">
    <h3>Le récap par équipe</h3>
    <div class="table-wrap" tabindex="0" role="region" aria-label="Récapitulatif par équipe">
    <table class="stats-table">
      <thead><tr><th scope="col">Équipe</th><th scope="col">Poule</th><th scope="col">Matchs</th><th scope="col">1<sup>er</sup> match</th><th scope="col">Dernier</th><th scope="col">Max d'affilée</th><th scope="col">Plus longue attente</th></tr></thead>
      <tbody>${stats}</tbody>
    </table></div>
  </div>
  ${navButtons()}`;
}

function moveMatch(key, slot, court, insert = false) {
  const plan = planFromSchedule(schedule());
  T.plan = applyMove(plan, key, { slot, court, insert });
  ui.moving = null;
  changed(true);
  const sc = schedule();
  const m = sc.slots.flatMap((sl) => sl.matches).find((x) => x.key === key);
  toast(m ? `Match déplacé à ${formatTime(m.start)} — ${T.courts[m.court]?.name || ''}` : 'Match déplacé');
  setTimeout(() => $(`[data-mkey="${CSS.escape(key)}"]`)?.focus({ preventScroll: true }), 0);
}

/* ---------------------------------------------------------------- 5. Documents */

function renderDocs() {
  const d = ui.docs;
  const opts = [
    ['full', 'Planning complet', 'La grille de tous les matchs, à afficher dans le gymnase.'],
    ['standings', 'Classement par poule', `Une feuille par poule (${T.pools.length}) : tableau des résultats et classement à remplir.`],
    ['teams', 'Planning par équipe', `Une feuille par équipe (${T.teams.length}) avec ses matchs et ses temps de repos.`],
    ['courts', 'Planning par table de marque', `Une feuille par terrain (${T.courts.length}) avec des cases pour noter les scores.`],
    ['signs', 'Panneaux des terrains', 'Un gros numéro par feuille A4 pour repérer chaque terrain / table de marque.'],
  ];
  const any = Object.values(d).some(Boolean);
  return `${head('Les documents', 'Choisissez les feuilles à imprimer. Astuce : dans la fenêtre d\'impression, choisissez « Enregistrer au format PDF » pour les envoyer par mail.', '🖨️')}
  <div class="card no-print doc-controls">
    <div class="doc-options">
      ${opts.map(([k, title, text]) => `<label class="doc-option ${d[k] ? 'is-on' : ''}">
        <input type="checkbox" data-field="doc-opt" data-name="${k}" data-key="doc-${k}" ${d[k] ? 'checked' : ''}>
        <span class="doc-option-title">${title}</span><span class="doc-option-text">${text}</span>
      </label>`).join('')}
    </div>
    <div class="btn-row">
      <button type="button" class="btn btn-primary btn-big" data-action="print" ${any ? '' : 'disabled'}>
        <svg viewBox="0 0 24 24" aria-hidden="true" class="ico"><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z"/></svg>
        Imprimer / Enregistrer en PDF
      </button>
    </div>
  </div>
  <p class="preview-label no-print">Aperçu</p>
  <div class="doc-preview">${any ? renderDocuments(T, schedule(), d) : '<p class="hint no-print">Sélectionnez au moins un document.</p>'}</div>
  ${navButtons()}`;
}

/* ---------------------------------------------------------------- Actions */

function uniqueName(base, i) {
  const names = new Set(T.teams.map((x) => x.name));
  let k = i;
  while (names.has(`${base} ${k}`)) k++;
  return `${base} ${k}`;
}

function setStepper(name, raw) {
  const v = Math.round(Number(raw));
  if (!Number.isFinite(v)) { renderActive(); return; }
  switch (name) {
    case 'teamCount': {
      const n = clampInt(v, 2, 64, 2);
      while (T.teams.length < n) T.teams.push(makeTeam(T.teams.length, uniqueName('Équipe', T.teams.length + 1)));
      while (T.teams.length > n) T.teams.pop();
      break;
    }
    case 'poolCount':
      T.settings.poolCount = v;
      normalize(T);
      rebalancePools(T);
      break;
    case 'courtCount': {
      const n = clampInt(v, 1, 30, 1);
      while (T.courts.length < n) T.courts.push({ name: `Terrain ${T.courts.length + 1}` });
      while (T.courts.length > n) T.courts.pop();
      break;
    }
    case 'maxConsecutive':
      T.settings.maxConsecutive = clampInt(v, 1, 10, 1);
      break;
    default: return;
  }
  changed(true);
}

function moveTeam(id, pi) {
  if (pi < 0 || pi >= T.pools.length) return;
  T.pools = T.pools.map((p) => p.filter((x) => x !== id));
  T.pools[pi].push(id);
  changed(true);
}

function onClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const { action, name, id, delta } = el.dataset;
  switch (action) {
    case 'goto': switchTab(name); break;
    case 'step': {
      const input = el.parentElement.querySelector('input');
      setStepper(name, Number(input.value) + Number(delta));
      break;
    }
    case 'add-team':
      T.teams.push(makeTeam(T.teams.length, uniqueName('Équipe', T.teams.length + 1)));
      changed(true);
      setTimeout(() => $(`[data-key="team-${T.teams[T.teams.length - 1].id}"]`)?.select(), 0);
      break;
    case 'remove-team':
      if (T.teams.length <= 2) return;
      T.teams = T.teams.filter((x) => x.id !== id);
      changed(true);
      toast('Équipe supprimée');
      break;
    case 'paste-teams': {
      const names = $('#paste-area').value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      if (names.length < 2) { toast('Collez au moins 2 noms (un par ligne)'); return; }
      T.teams = names.slice(0, 64).map((nm, i) => {
        const prev = T.teams[i];
        return prev ? { ...prev, name: nm } : makeTeam(i, nm);
      });
      ui.pasteOpen = false;
      changed(true);
      toast(`${T.teams.length} équipes enregistrées`);
      break;
    }
    case 'draw':
      distributeTeams(T, true);
      ui.popPools = true;
      changed(true);
      toast('Tirage au sort effectué 🎲');
      break;
    case 'distribute':
      distributeTeams(T, false);
      ui.popPools = true;
      changed(true);
      break;
    case 'add-pause':
      T.settings.pauses.push({ label: 'Pause déjeuner', start: '12:00', duration: 45 });
      changed(true);
      break;
    case 'remove-pause':
      T.settings.pauses.splice(Number(id), 1);
      changed(true);
      break;
    case 'reshuffle':
      T.settings.seed = 2 + Math.floor(Math.random() * 1e9);
      T.plan = null;
      changed(true);
      toast('Nouvelle organisation proposée');
      break;
    case 'pick': {
      const key = el.dataset.mkey;
      if (ui.moving && ui.moving !== key) moveMatch(ui.moving, Number(el.dataset.slot), Number(el.dataset.court));
      else { ui.moving = ui.moving === key ? null : key; renderActive(); }
      break;
    }
    case 'place':
      if (ui.moving) moveMatch(ui.moving, Number(el.dataset.slot), Number(el.dataset.court), name === 'insert');
      break;
    case 'cancel-move':
      ui.moving = null;
      renderActive();
      break;
    case 'remove-slot':
      T.plan = removeSlot(planFromSchedule(schedule()), Number(el.dataset.slot));
      changed(true);
      toast('Créneau vide supprimé');
      break;
    case 'reset-plan':
      if (!confirm('Revenir au planning automatique ? Vos déplacements manuels seront perdus.')) return;
      T.plan = null;
      ui.moving = null;
      changed(true);
      toast('Planning automatique rétabli');
      break;
    case 'print':
      window.print();
      break;
    default:
  }
}

function onInput(e) {
  const el = e.target;
  const f = el.dataset.field;
  if (!f) return;
  const i = Number(el.dataset.index);
  switch (f) {
    case 'name': T.name = el.value; changed(); break;
    case 'location': T.location = el.value; changed(); break;
    case 'team-name': { const tm = teamById(el.dataset.id); if (tm) { tm.name = el.value; changed(); } break; }
    case 'team-color': {
      const tm = teamById(el.dataset.id);
      if (tm) { tm.color = el.value; el.closest('.color-pick').style.setProperty('--c', el.value); changed(); }
      break;
    }
    case 'court-name': if (T.courts[i]) { T.courts[i].name = el.value; changed(); } break;
    case 'pause-label': if (T.settings.pauses[i]) { T.settings.pauses[i].label = el.value; changed(); } break;
    default:
  }
}

function onChange(e) {
  const el = e.target;
  const f = el.dataset.field;
  if (!f) return;
  const i = Number(el.dataset.index);
  const s = T.settings;
  switch (f) {
    case 'stepper': setStepper(el.dataset.name, el.value); break;
    case 'date': T.date = el.value; changed(); break;
    case 'setting': {
      const k = el.dataset.name;
      if (k === 'startTime') { if (el.value) s.startTime = el.value; } else s[k] = Number(el.value);
      changed(true);
      break;
    }
    case 'team-pool': moveTeam(el.dataset.id, Number(el.value)); break;
    case 'finals-enabled': s.finals.enabled = el.checked; changed(true); break;
    case 'finals-qualifiers': s.finals.qualifiers = Number(el.value); changed(true); break;
    case 'finals-third': s.finals.thirdPlace = el.checked; changed(true); break;
    case 'finals-break': s.finals.breakBefore = Number(el.value); changed(true); break;
    case 'pause-start': if (s.pauses[i] && el.value) { s.pauses[i].start = el.value; changed(true); } break;
    case 'pause-duration': if (s.pauses[i]) { s.pauses[i].duration = Number(el.value); changed(true); } break;
    case 'highlight': ui.highlight = el.value; renderActive(); break;
    case 'doc-opt': ui.docs[el.dataset.name] = el.checked; renderActive(); break;
    case 'team-name': case 'court-name': case 'pause-label': case 'name': case 'location': if (activeTab === 'timing') renderActive(); break;
    default:
  }
}

/* ---------------------------------------------------------------- Glisser-déposer des équipes */

function setupDnD(main) {
  let dragId = null;
  let dragMatch = null;
  main.addEventListener('dragstart', (e) => {
    const card = e.target.closest?.('.match[data-mkey]');
    if (card) {
      dragMatch = card.dataset.mkey;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragMatch);
      setTimeout(() => { card.classList.add('dragging'); $('#plan-table')?.classList.add('is-dragging'); }, 0);
      return;
    }
    const chip = e.target.closest?.('.chip[data-team]');
    if (!chip) return;
    dragId = chip.dataset.team;
    chip.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  });
  main.addEventListener('dragend', () => {
    dragId = null;
    dragMatch = null;
    $('#plan-table')?.classList.remove('is-dragging');
    $$('.dragging, .drop-over', main).forEach((x) => x.classList.remove('dragging', 'drop-over'));
  });
  main.addEventListener('dragover', (e) => {
    if (dragMatch) {
      const cell = e.target.closest?.('[data-drop-slot]');
      if (!cell) return;
      e.preventDefault();
      $$('.drop-over', main).forEach((x) => x !== cell && x.classList.remove('drop-over'));
      cell.classList.add('drop-over');
      return;
    }
    const zone = e.target.closest?.('[data-drop]');
    if (!zone || !dragId) return;
    e.preventDefault();
    $$('.drop-over', main).forEach((x) => x !== zone && x.classList.remove('drop-over'));
    zone.classList.add('drop-over');
  });
  main.addEventListener('drop', (e) => {
    if (dragMatch) {
      const cell = e.target.closest?.('[data-drop-slot]');
      if (!cell) return;
      e.preventDefault();
      const key = dragMatch;
      dragMatch = null;
      moveMatch(key, Number(cell.dataset.dropSlot), Number(cell.dataset.dropCourt), cell.dataset.insert === '1');
      return;
    }
    const zone = e.target.closest?.('[data-drop]');
    if (!zone || !dragId) return;
    e.preventDefault();
    const id = dragId;
    dragId = null;
    moveTeam(id, Number(zone.dataset.drop));
  });
}

/* ---------------------------------------------------------------- Mises à jour */

// Le navigateur peut garder une ancienne version de la page en cache. On compare
// régulièrement avec version.json et on propose (ou fait) le rechargement.
let updateShown = false;
let reloading = false;
function reloadToVersion(v) {
  reloading = true;
  if (T) saveDraft(T);
  const url = new URL(location.href);
  url.searchParams.set('v', v);
  if (T && !$('#workspace').hidden) url.searchParams.set('reprendre', '1'); else url.searchParams.delete('reprendre');
  location.replace(url.toString());
}
async function checkVersion() {
  if (!APP_VERSION || updateShown) return;
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { version } = await res.json();
    if (!version || version === APP_VERSION) return;
    // Déjà rechargé pour cette version : on évite toute boucle.
    if (new URL(location.href).searchParams.get('v') === version) return;
    if ($('#workspace').hidden) { reloadToVersion(version); return; }
    updateShown = true;
    const bar = document.createElement('div');
    bar.className = 'update-bar no-print';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>✨ Une nouvelle version de Sportoo est disponible.</span><button type="button" class="btn btn-small btn-primary">Mettre à jour</button>';
    bar.querySelector('button').addEventListener('click', () => reloadToVersion(version));
    document.body.appendChild(bar);
  } catch { /* hors ligne : on réessaiera */ }
}

/* ---------------------------------------------------------------- Démarrage */

function init() {
  $('#btn-new').addEventListener('click', () => openWorkspace(newTournament(), false));
  $('#btn-open').addEventListener('click', () => $('#file-input').click());
  $('#file-input').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
  $('#btn-draft').addEventListener('click', () => {
    const d = loadDraft();
    if (d) { openWorkspace(d.data, true); toast('Brouillon repris — pensez à sauvegarder'); }
  });
  $('#btn-home').addEventListener('click', () => {
    if (dirty && !confirm("Des modifications n'ont pas été sauvegardées dans un fichier.\nElles restent disponibles en brouillon sur cet appareil.\n\nRevenir à l'accueil ?")) return;
    showHome();
  });
  $('#btn-save').addEventListener('click', save);

  // Info-bulle accessible : survol, focus, et bouton « ? » pour les écrans tactiles.
  const wrap = $('#save-wrap');
  const tipBtn = $('#tip-btn');
  const setTip = (on) => { wrap.classList.toggle('tip-open', on); tipBtn.setAttribute('aria-expanded', String(on)); };
  tipBtn.addEventListener('click', () => setTip(!wrap.classList.contains('tip-open')));
  document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) setTip(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { setTip(false); wrap.classList.add('tip-hide'); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !$('#workspace').hidden) { e.preventDefault(); save(); }
  });
  wrap.addEventListener('mouseleave', () => wrap.classList.remove('tip-hide'));
  wrap.addEventListener('focusout', () => wrap.classList.remove('tip-hide'));

  // Onglets : clic + flèches du clavier.
  const tablist = $('#tablist');
  tablist.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) switchTab(b.dataset.tab, false); });
  tablist.addEventListener('keydown', (e) => {
    const i = TABS.findIndex((t) => t.id === activeTab);
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % TABS.length;
    if (e.key === 'ArrowLeft') j = (i - 1 + TABS.length) % TABS.length;
    if (e.key === 'Home') j = 0;
    if (e.key === 'End') j = TABS.length - 1;
    if (j === null) return;
    e.preventDefault();
    switchTab(TABS[j].id, false);
    $(`#tab-${TABS[j].id}`).focus();
  });

  const main = $('#main');
  main.addEventListener('click', onClick);
  main.addEventListener('input', onInput);
  main.addEventListener('change', onChange);
  main.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input[type="number"]')) e.target.blur();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"][data-action]')) { e.preventDefault(); e.target.click(); }
    if (e.key === 'Escape' && ui.moving) { ui.moving = null; renderActive(); }
  });
  main.addEventListener('toggle', (e) => { if (e.target.matches?.('details.paste')) ui.pasteOpen = e.target.open; }, true);
  setupDnD(main);

  // Charger un fichier en le déposant sur l'accueil.
  const home = $('#home');
  home.addEventListener('dragover', (e) => { e.preventDefault(); home.classList.add('file-over'); });
  home.addEventListener('dragleave', (e) => { if (e.target === home) home.classList.remove('file-over'); });
  home.addEventListener('drop', (e) => { e.preventDefault(); home.classList.remove('file-over'); loadFile(e.dataTransfer.files[0]); });

  window.addEventListener('beforeunload', (e) => {
    if (dirty && !reloading && !$('#workspace').hidden) { e.preventDefault(); e.returnValue = ''; }
  });

  showHome();

  // Retour après une mise à jour : on reprend directement le tournoi en cours.
  const params = new URL(location.href).searchParams;
  if (params.get('reprendre') === '1') {
    const d = loadDraft();
    const clean = new URL(location.href);
    clean.searchParams.delete('reprendre');
    history.replaceState(null, '', clean.pathname + clean.search);
    if (d) { openWorkspace(d.data, true); toast('Sportoo est à jour ✨ — votre tournoi a été repris'); }
  }
  checkVersion();
  setInterval(checkVersion, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
}

init();
