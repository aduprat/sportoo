// Sportoo — documents imprimables (A4)
import { poolName, poolColor, formatTime, formatDuration } from './scheduler.js?v=202612090812';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BALL = '<svg class="doc-ball" viewBox="0 0 64 64" aria-hidden="true"><use href="#ball"/></svg>';
const COURT_COLORS = ['#ff6a2b', '#12a594', '#7c5cff', '#ff4f8b', '#e9a800', '#2d8cf0', '#2fb55d', '#e8590c'];
export const courtColor = (i) => COURT_COLORS[i % COURT_COLORS.length];

function dateLabel(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  const s = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function renderDocuments(T, sched, opts) {
  const teams = new Map(T.teams.map((x) => [x.id, x]));
  const poolOf = (id) => T.pools.findIndex((p) => p.includes(id));
  const meta = [dateLabel(T.date), T.location].filter(Boolean).map(esc).join(' · ');

  const docHead = (kicker, title, color, sub = '') => `
    <header class="doc-head" style="--dc:${color}">
      <div class="doc-top">${BALL}<span class="doc-event">${esc(T.name)}</span>${meta ? `<span class="doc-meta">${meta}</span>` : ''}</div>
      <p class="doc-kicker">${kicker}</p>
      <h1 class="doc-title">${title}</h1>
      ${sub ? `<p class="doc-sub">${sub}</p>` : ''}
    </header>`;

  const side = (m, s, withDot = true) => {
    const id = s === 'a' ? m.a : m.b;
    if (id) {
      const tm = teams.get(id);
      return `<span class="d-team" style="--c:${tm?.color || '#999'}">${withDot ? '<i class="d-dot"></i>' : ''}${esc(tm?.name || '?')}</span>`;
    }
    return `<span class="d-team d-tbd">${esc(s === 'a' ? m.labelA : m.labelB)}</span>`;
  };
  const phaseTag = (m) => (m.phase === 'pool'
    ? `<span class="d-pool" style="--pc:${poolColor(m.pool)}">Poule ${poolName(m.pool)}</span>`
    : `<span class="d-pool d-final">${esc(m.roundName)}</span>`);
  const pauseLine = (p, cols) => `<tr class="d-pause"><td colspan="${cols}">☕ ${esc(p.label)} · ${formatTime(p.start)} – ${formatTime(p.end)}</td></tr>`;

  const pages = [];
  const C = T.courts.length;
  const hasFinals = sched.finals.rounds.length > 0;

  /* ---- Planning complet */
  if (opts.full) {
    const usedCols = Math.max(1, ...sched.slots.map((sl) => Math.max(0, ...sl.matches.map((m) => m.court + 1))));
    const cols = Math.min(C, usedCols);
    const pools = T.pools.map((ids, pi) => `
      <div class="d-poolbox" style="--pc:${poolColor(pi)}">
        <div class="d-poolbox-head"><b>${poolName(pi)}</b> Poule ${poolName(pi)}</div>
        <ul>${ids.map((id) => `<li>${side({ a: id }, 'a')}</li>`).join('')}</ul>
      </div>`).join('');
    const rows = sched.slots.map((sl) => `${sl.pause ? pauseLine(sl.pause, cols + 1) : ''}
      <tr><th class="d-time">${formatTime(sl.start)}</th>
      ${Array.from({ length: cols }, (_, c) => {
        const m = sl.matches.find((x) => x.court === c);
        return m ? `<td><div class="d-match" style="--pc:${m.phase === 'pool' ? poolColor(m.pool) : '#1d1b3a'}">
          <div class="d-match-top"><span class="d-num">${m.id}</span>${phaseTag(m)}</div>
          <div class="d-match-teams">${side(m, 'a')}<span class="d-vs">–</span>${side(m, 'b')}</div></div></td>` : '<td class="d-empty">—</td>';
      }).join('')}</tr>`).join('');
    pages.push(`<section class="page page-full">
      ${docHead('Planning complet', 'Tous les matchs', '#ff6a2b', `Début ${formatTime(sched.summary.start)} · Fin estimée ${formatTime(sched.summary.end)} · ${sched.summary.poolMatchCount + sched.summary.finalMatchCount} matchs`)}
      <div class="d-pools">${pools}</div>
      <table class="d-table d-grid cols-${Math.min(cols, 6)}">
        <thead><tr><th>Heure</th>${T.courts.slice(0, cols).map((c, i) => `<th><span class="d-court" style="--cc:${courtColor(i)}">${i + 1}</span> ${esc(c.name)}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${hasFinals ? '<p class="d-note">Phase finale : les équipes qualifiées seront connues à l\'issue des matchs de poule.</p>' : ''}
      <p class="d-foot">Bon tournoi à toutes et à tous ! 🏀</p>
    </section>`);
  }

  /* ---- Classement par poule */
  if (opts.standings) {
    T.pools.forEach((ids, pi) => {
      if (!ids.length) return;
      const color = poolColor(pi);
      const poolMatches = sched.slots.flatMap((sl) => sl.matches).filter((m) => m.phase === 'pool' && m.pool === pi);
      const find = (x, y) => poolMatches.find((m) => (m.a === x && m.b === y) || (m.a === y && m.b === x));
      const size = ids.length;
      const cross = `<table class="d-table d-cross size-${Math.min(size, 10)}">
        <thead><tr><th>Équipe</th>${ids.map((_, j) => `<th class="d-cross-h">${j + 1}</th>`).join('')}</tr></thead>
        <tbody>${ids.map((x, i) => `<tr><th class="d-cross-team"><span class="d-cross-n">${i + 1}</span>${side({ a: x }, 'a')}</th>
          ${ids.map((y) => {
            if (x === y) return '<td class="d-cross-self"></td>';
            const m = find(x, y);
            return `<td class="d-cross-cell"><span class="d-cross-meta">${m ? `${m.id} · ${formatTime(m.start)}` : ''}</span><span class="d-cross-score"><i></i><b>–</b><i></i></span></td>`;
          }).join('')}</tr>`).join('')}</tbody>
      </table>`;
      const ranking = `<table class="d-table d-rank">
        <thead><tr><th>Rang</th><th>Équipe</th><th>J</th><th>G</th><th>N</th><th>P</th><th>Pts +</th><th>Pts −</th><th>Diff.</th><th>Points</th></tr></thead>
        <tbody>${ids.map((_, i) => `<tr><td class="d-rank-n">${i + 1}<sup>${i === 0 ? 'er' : 'e'}</sup></td><td class="d-blank d-blank-wide"></td>${'<td class="d-blank"></td>'.repeat(8)}</tr>`).join('')}</tbody>
      </table>`;
      pages.push(`<section class="page page-standings">
        ${docHead('Classement', `<span class="d-poolbadge" style="--pc:${color}">${poolName(pi)}</span> Poule ${poolName(pi)}`, color, `${size} équipes · ${poolMatches.length} matchs`)}
        <h2 class="d-h2">Résultats</h2>
        <p class="d-help">Chaque case donne le score de l'équipe de la ligne (à gauche) contre celle de la colonne.</p>
        ${cross}
        <h2 class="d-h2">Classement final</h2>
        ${ranking}
        <div class="d-legend">
          <p><strong>J</strong> joués · <strong>G</strong> gagnés · <strong>N</strong> nuls · <strong>P</strong> perdus · <strong>Pts +/−</strong> points marqués / encaissés</p>
          <p class="d-scale">Barème : victoire <i></i> pts · nul <i></i> pts · défaite <i></i> pts · forfait <i></i> pts</p>
          <p>En cas d'égalité : confrontation directe, puis différence de points, puis points marqués.</p>
        </div>
      </section>`);
    });
  }

  /* ---- Planning par équipe */
  if (opts.teams) {
    for (const tm of T.teams) {
      const st = sched.teamStats.get(tm.id);
      const ms = st ? st.matches : [];
      const pi = poolOf(tm.id);
      const mates = (T.pools[pi] || []).filter((x) => x !== tm.id).map((x) => esc(teams.get(x)?.name)).join(', ');
      // Toutes les pauses du tournoi, placées dans l'ordre chronologique avec les matchs.
      const pauses = sched.slots.filter((sl) => sl.pause).map((sl) => ({ ...sl.pause, slot: sl.index }));
      const pauseItem = (p) => `<li class="d-tm-pause"><span class="d-tm-pause-time">${formatTime(p.start)}</span>
        <span class="d-tm-pause-body"><span aria-hidden="true">☕</span> <strong>${esc(p.label)}</strong> · jusqu'à ${formatTime(p.end)} <span class="d-tm-pause-dur">(${formatDuration(p.end - p.start)})</span></span></li>`;
      let prev = null;
      let pi2 = 0;
      const items = ms.map((m) => {
        const opp = m.a === tm.id ? m.b : m.a;
        const rest = prev ? m.start - prev.end : null;
        const chained = prev && m.slot === prev.slot + 1 && !sched.slots[m.slot].pause;
        let before = '';
        while (pi2 < pauses.length && pauses[pi2].slot <= m.slot) before += pauseItem(pauses[pi2++]);
        const restLine = rest !== null ? `<li class="d-rest ${chained ? 'd-chained' : ''}">${chained ? `⚠ Match suivant enchaîné${rest > 0 ? ` (${formatDuration(rest)} de battement)` : ''}` : `Repos · ${formatDuration(rest)}`}</li>` : '';
        prev = m;
        return `${restLine}${before}${before ? '<li class="d-rest d-rest-after"></li>' : ''}
          <li class="d-tm-match">
            <span class="d-tm-time">${formatTime(m.start)}</span>
            <span class="d-tm-body">
              <span class="d-tm-opp">contre <strong>${esc(teams.get(opp)?.name || '?')}</strong></span>
              <span class="d-tm-meta"><span class="d-court" style="--cc:${courtColor(m.court)}">${m.court + 1}</span> ${esc(T.courts[m.court]?.name || '')} · ${m.id}</span>
            </span>
            <span class="d-score" aria-label="Score"><i></i><b>–</b><i></i></span>
          </li>`;
      }).join('') + (ms.length ? pauses.slice(pi2).map((p) => `<li class="d-rest d-rest-after"></li>${pauseItem(p)}`).join('') : '');
      const first = ms[0];
      const finalsStart = hasFinals ? sched.slots.find((sl) => sl.phase === 'final')?.start : null;
      pages.push(`<section class="page page-team">
        ${docHead('Planning de l\'équipe', esc(tm.name), tm.color, `${pi >= 0 ? `Poule ${poolName(pi)} · ` : ''}${ms.length} match${ms.length > 1 ? 's' : ''}${first ? ` · Premier match à <strong>${formatTime(first.start)}</strong>` : ''}`)}
        ${mates ? `<p class="d-mates"><span>Dans votre poule :</span> ${mates}</p>` : ''}
        <ol class="d-tm-list">${items || '<li>Aucun match pour le moment.</li>'}</ol>
        ${finalsStart != null ? `<div class="d-callout">🏆 Phase finale à partir de <strong>${formatTime(finalsStart)}</strong> — consultez le planning général pour savoir si vous êtes qualifiés !</div>` : ''}
        <p class="d-foot">Soyez au bord du terrain 5 minutes avant chaque match. Bon tournoi, ${esc(tm.name)} ! 💪</p>
      </section>`);
    }
  }

  /* ---- Planning par table de marque */
  if (opts.courts) {
    T.courts.forEach((court, c) => {
      const rows = sched.slots.map((sl) => {
        const m = sl.matches.find((x) => x.court === c);
        const pause = sl.pause ? pauseLine(sl.pause, 6) : '';
        if (!m) return pause;
        return `${pause}<tr>
          <td class="d-time">${formatTime(m.start)}</td>
          <td><span class="d-num">${m.id}</span></td>
          <td>${phaseTag(m)}</td>
          <td class="d-right">${side(m, 'a')}</td>
          <td class="d-scorecell"><span class="d-score"><i></i><b>–</b><i></i></span></td>
          <td>${side(m, 'b')}</td>
        </tr>`;
      }).join('');
      const count = sched.slots.reduce((a, sl) => a + sl.matches.filter((m) => m.court === c).length, 0);
      pages.push(`<section class="page page-court">
        ${docHead('Table de marque', `<span class="d-court d-court-xl" style="--cc:${courtColor(c)}">${c + 1}</span> ${esc(court.name)}`, courtColor(c), `${count} match${count > 1 ? 's' : ''} sur ce terrain`)}
        ${count ? `<table class="d-table d-court-table">
          <thead><tr><th>Heure</th><th>N°</th><th>Phase</th><th class="d-right">Équipe</th><th>Score</th><th>Équipe</th></tr></thead>
          <tbody>${rows}</tbody></table>` : '<p>Aucun match programmé sur ce terrain.</p>'}
        <p class="d-foot">Notez les scores au fur et à mesure et rapportez la feuille à l'organisation en fin de tournoi. Merci aux bénévoles ! 🙌</p>
      </section>`);
    });
  }

  /* ---- Panneaux de terrain */
  if (opts.signs) {
    T.courts.forEach((court, c) => {
      const custom = court.name.trim() && court.name.trim() !== `Terrain ${c + 1}`;
      pages.push(`<section class="page page-sign" style="--cc:${courtColor(c)}">
        <div class="sign-top">${BALL}<span>${esc(T.name)}</span></div>
        <div class="sign-label">Terrain</div>
        <div class="sign-num">${c + 1}</div>
        <div class="sign-bottom">${custom ? `<span class="sign-name">${esc(court.name)}</span>` : ''}<span>Table de marque n°${c + 1}</span></div>
      </section>`);
    });
  }

  return pages.join('');
}
