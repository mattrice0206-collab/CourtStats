/* CourtStats — Live Basketball Stat Tracker
   Single-game, fast input, ESPN-style output
*/

(function () {
  'use strict';

  // ========== STATE ==========
  const state = {
    home: { name: 'HOME', players: [], color: '#166534', direction: 'left' },
    away: { name: 'AWAY', players: [], color: '#1e3a8a', direction: 'right' },
    fullCourt: false,
    events: [],
    currentQuarter: '1',
    selectedTeam: 'home',
    selectedPlayer: null, // { team, number, name }
    location: null,       // { x, y } in SVG coords
    pendingShot: null,    // { isThree }
    rebTeam: 'home',
    view: 'track',
    step: 'player',       // player | court | action | makeMiss | rebound | assist | ft | subOut | subIn
    subOutPlayer: null,   // { team, number, name } when doing a sub
    // NFHS timeouts: 3 full (60s) + 2 thirty-second per team in regulation
    timeouts: {
      home: { full: 3, thirty: 2 },
      away: { full: 3, thirty: 2 }
    },
    // Queued next game (e.g. Men’s) – set up before first game
    nextGame: null,       // { home: {name, players}, away: {name, players} } or null
    queueEnabled: false
  };

  // ========== DOM ==========
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  // ========== HELPERS ==========
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function getPlayer(team, number) {
    return state[team].players.find(p => p.number === number) || { number, name: '' };
  }

  function playerLabel(p) {
    return p.name ? `#${p.number} ${p.name}` : `#${p.number}`;
  }

  function isThreePoint(x, y) {
    // 10 units = 1 ft. Mirror the far half onto the near one.
    const nx = x > 430 ? 860 - x : x;
    const dy = Math.abs(y - 260);
    if (nx <= 62.5) return dy > 197.5; // straight corner lines
    return Math.hypot(nx - 62.5, dy) > 197.5;
  }

  function writeLive() {
    if (!window.courtstats || !window.courtstats.writeLive) return;
    const team = key => {
      const stats = computePlayerStats(key);
      const players = state[key].players.slice().sort((a, b) => a.number - b.number)
        .map(p => ({ ...p, stats: stats.find(s => s.number === p.number) }));
      return { ...state[key], score: teamScore(key), timeouts: state.timeouts[key], players };
    };
    window.courtstats.writeLive({
      version: 1, updatedAt: new Date().toISOString(), quarter: state.currentQuarter,
      home: team('home'), away: team('away'),
      shots: state.events.filter(e => e.type === 'shot' && e.location).map(e => ({
        team: e.team, number: e.player, x: e.location.x, y: e.location.y,
        made: !!e.made, three: !!e.isThree, quarter: e.quarter
      }))
    });
  }

  function save() {
    writeLive();
    try {
      const snapshot = {
        home: state.home,
        away: state.away,
        events: state.events,
        currentQuarter: state.currentQuarter,
        timeouts: state.timeouts,
        nextGame: state.nextGame,
        queueEnabled: state.queueEnabled
      };
      if (window.mrpLive && window.mrpLive.sendState) window.mrpLive.sendState(snapshot);
      localStorage.setItem('courtstats_v1', JSON.stringify(snapshot));
    } catch (e) {}
  }

  function load() {
    try {
      const raw = localStorage.getItem('courtstats_v1');
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (window.mrpLive && window.mrpLive.sendState) window.mrpLive.sendState(data);
      state.home = data.home || state.home;
      state.away = data.away || state.away;
      state.events = data.events || [];
      state.currentQuarter = data.currentQuarter || '1';
      if (data.timeouts) state.timeouts = data.timeouts;
      if (data.nextGame) state.nextGame = data.nextGame;
      if (typeof data.queueEnabled !== 'undefined') state.queueEnabled = data.queueEnabled;

      // Migrate older saves that lack starter/onCourt flags
      ['home', 'away'].forEach(team => {
        state[team].players.forEach(p => {
          if (typeof p.isStarter === 'undefined') p.isStarter = false;
          if (typeof p.isOnCourt === 'undefined') p.isOnCourt = false;
        });
        if (state[team].logo) {
          // applied after DOM ready in init
        }
      });
      return true;
    } catch (e) { return false; }
  }

  // ========== STATS ENGINE ==========
  function computePlayerStats(teamKey) {
    const players = state[teamKey].players;
    const stats = {};
    players.forEach(p => {
      stats[p.number] = {
        number: p.number,
        name: p.name,
        pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0,
        oreb: 0, dreb: 0, reb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0
      };
    });

    // Also collect any players who appeared in events but not roster
    state.events.forEach(ev => {
      if (ev.team === teamKey && !stats[ev.player]) {
        stats[ev.player] = {
          number: ev.player, name: '', pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0,
          ftm: 0, fta: 0, oreb: 0, dreb: 0, reb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0
        };
      }
      if (ev.type === 'reb' && ev.rebTeam === teamKey && !stats[ev.rebPlayer]) {
        stats[ev.rebPlayer] = {
          number: ev.rebPlayer, name: '', pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0,
          ftm: 0, fta: 0, oreb: 0, dreb: 0, reb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0
        };
      }
      if (ev.type === 'shot' && ev.assist && ev.team === teamKey && !stats[ev.assist]) {
        stats[ev.assist] = {
          number: ev.assist, name: '', pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0,
          ftm: 0, fta: 0, oreb: 0, dreb: 0, reb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0
        };
      }
    });

    state.events.forEach(ev => {
      if (ev.team === teamKey) {
        const s = stats[ev.player];
        if (!s) return;
        if (ev.type === 'shot') {
          s.fga++;
          if (ev.isThree) s.tpa++;
          if (ev.made) {
            s.fgm++;
            if (ev.isThree) { s.tpm++; s.pts += 3; }
            else s.pts += 2;
          }
        } else if (ev.type === 'ft') {
          s.fta++;
          if (ev.made) { s.ftm++; s.pts += 1; }
        } else if (ev.type === 'ast') {
          s.ast++;
        } else if (ev.type === 'to') {
          s.to++;
        } else if (ev.type === 'stl') {
          s.stl++;
        } else if (ev.type === 'blk') {
          s.blk++;
        } else if (ev.type === 'pf') {
          s.pf++;
        } else if (ev.type === 'reb') {
          // handled below
        }
      }
      // Rebounds (may be different team)
      if (ev.type === 'reb' && ev.rebTeam === teamKey) {
        const s = stats[ev.rebPlayer];
        if (s) {
          s.reb++;
          if (ev.oreb) s.oreb++;
          else s.dreb++;
        }
      }
      // Assist recorded on the shot event
      if (ev.type === 'shot' && ev.made && ev.assist && ev.team === teamKey) {
        const s = stats[ev.assist];
        if (s) s.ast++;
      }
    });

    return Object.values(stats).sort((a, b) => a.number - b.number);
  }

  function teamScore(teamKey) {
    return computePlayerStats(teamKey).reduce((sum, p) => sum + p.pts, 0);
  }

  function quarterScores() {
    const qs = { '1': { home: 0, away: 0 }, '2': { home: 0, away: 0 }, '3': { home: 0, away: 0 }, '4': { home: 0, away: 0 }, 'OT': { home: 0, away: 0 } };
    state.events.forEach(ev => {
      if ((ev.type === 'shot' || ev.type === 'ft') && ev.made) {
        const pts = ev.type === 'ft' ? 1 : (ev.isThree ? 3 : 2);
        if (qs[ev.quarter]) qs[ev.quarter][ev.team] += pts;
      }
    });
    return qs;
  }

  function findScoringRuns() {
    const runs = [];
    let current = null;
    let homeScore = 0, awayScore = 0;

    state.events.forEach(ev => {
      if ((ev.type === 'shot' || ev.type === 'ft') && ev.made) {
        const pts = ev.type === 'ft' ? 1 : (ev.isThree ? 3 : 2);
        if (ev.team === 'home') homeScore += pts;
        else awayScore += pts;

        if (!current || current.team !== ev.team) {
          if (current && current.pts >= 6) runs.push({ ...current });
          current = { team: ev.team, pts: pts, startScore: `${homeScore - (ev.team==='home'?pts:0)}-${awayScore - (ev.team==='away'?pts:0)}` };
        } else {
          current.pts += pts;
        }
      }
    });
    if (current && current.pts >= 6) runs.push(current);
    return runs.reverse(); // most recent first
  }

  // ========== RENDER HELPERS ==========
  function getRosterRef(teamKey) {
    // Supports "home", "away", "next-home", "next-away"
    if (teamKey === 'next-home' || teamKey === 'next-away') {
      if (!state.nextGame) {
        state.nextGame = {
          home: { name: 'HOME', players: [] },
          away: { name: 'AWAY', players: [] }
        };
      }
      return teamKey === 'next-home' ? state.nextGame.home : state.nextGame.away;
    }
    return state[teamKey];
  }

  function renderRoster(team) {
    const el = $(`#${team}-roster`);
    if (!el) return;
    const roster = getRosterRef(team);
    el.innerHTML = '';
    const starters = roster.players.filter(p => p.isStarter).length;
    roster.players
      .sort((a, b) => a.number - b.number)
      .forEach(p => {
        const chip = document.createElement('div');
        chip.className = 'player-chip' + (p.isStarter ? ' starter' : '');
        const meta = [p.classYear, p.height, p.weight].filter(Boolean).join(' · ');
        chip.innerHTML = `
          <span class="num">${p.number}</span>
          <span class="chip-main"><span class="chip-name">${p.name || ''}</span>${meta ? `<span class="chip-meta">${meta}</span>` : ''}</span>
          ${p.isStarter ? '<span class="starter-badge">S</span>' : ''}
          <button type="button" class="toggle-starter" data-team="${team}" data-num="${p.number}" title="Toggle starter">${p.isStarter ? '★' : '☆'}</button>
          <button type="button" class="remove" data-team="${team}" data-num="${p.number}">×</button>`;
        el.appendChild(chip);
      });
    // Show starter count
    const existing = el.parentElement.querySelector('.starter-count');
    if (existing) existing.remove();
    const count = document.createElement('div');
    count.className = 'starter-count';
    count.style.cssText = 'font-size:0.8rem;color:var(--text-muted);margin-top:0.4rem;';
    count.textContent = `Starters: ${starters}/5`;
    el.parentElement.insertBefore(count, el.nextSibling);
  }


  function refreshBothPads() {
    const homeLabel = $('#label-home');
    const awayLabel = $('#label-away');
    if (homeLabel) homeLabel.textContent = state.home.name;
    if (awayLabel) awayLabel.textContent = state.away.name;

    // Optional: order rows so attacking-left team is listed first
    const homeDir = state.home.direction || 'left';
    const numbers = $('.numbers-below');
    if (numbers) {
      const rowHome = $('#row-home');
      const rowAway = $('#row-away');
      if (rowHome && rowAway) {
        if (homeDir === 'left') {
          numbers.insertBefore(rowHome, rowAway);
        } else {
          numbers.insertBefore(rowAway, rowHome);
        }
      }
    }

    renderNumberPad('#pad-home', 'home', (num, name) => {
      state.selectedTeam = 'home';
      selectPlayer(num, name);
    }, { onlyOnCourt: true });
    renderNumberPad('#pad-away', 'away', (num, name) => {
      state.selectedTeam = 'away';
      selectPlayer(num, name);
    }, { onlyOnCourt: true });
  }

  function renderNumberPad(containerId, teamKey, onSelect, options = {}) {
    const el = $(containerId);
    if (!el) return;
    el.innerHTML = '';
    const onlyOnCourt = options.onlyOnCourt !== false;
    const onlyBench = options.onlyBench === true;

    const teamObj = state[teamKey] || { players: [], color: '#666' };
    let players = (teamObj.players || []).slice().sort((a, b) => a.number - b.number);

    if (onlyOnCourt && !onlyBench) {
      players = players.filter(p => p.isOnCourt);
    } else if (onlyBench) {
      players = players.filter(p => !p.isOnCourt);
    }

    if (players.length === 0) {
      const msg = document.createElement('p');
      msg.style.cssText = 'grid-column:1/-1;text-align:center;color:var(--text-muted);padding:1rem;';
      msg.textContent = onlyBench ? 'No players on the bench' : 'No players currently on court';
      el.appendChild(msg);
      return;
    }

    const teamColor = teamObj.color || (teamKey === 'home' ? '#166534' : '#1e3a8a');
    const selectedNum = state.selectedPlayer && state.selectedPlayer.team === teamKey
      ? state.selectedPlayer.number : null;

    players.forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'num-btn';
      btn.dataset.team = teamKey;
      btn.dataset.num = p.number;
      btn.style.setProperty('--team-c', teamColor);
      if (selectedNum === p.number) btn.classList.add('selected');
      btn.innerHTML = `${p.number}<span class="pname">${p.name || ''}</span>`;
      btn.addEventListener('click', () => {
        // Stick selection visually before callback
        el.querySelectorAll('.num-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        onSelect(p.number, p.name);
      });
      el.appendChild(btn);
    });
  }

  function applyTeamColors() {
    const root = document.documentElement;
    const hc = state.home.color || '#166534';
    const ac = state.away.color || '#1e3a8a';
    root.style.setProperty('--home-color', hc);
    root.style.setProperty('--away-color', ac);
    // Subtle accents on track UI
    const th = $('#toggle-home');
    const ta = $('#toggle-away');
    if (th) {
      th.style.borderColor = hc;
      if (th.classList.contains('active')) th.style.background = hc;
    }
    if (ta) {
      ta.style.borderColor = ac;
      if (ta.classList.contains('active')) ta.style.background = ac;
    }
    const sh = $('#sb-home-score');
    const sa = $('#sb-away-score');
    if (sh) sh.style.color = hc;
    if (sa) sa.style.color = ac;
  }

  function updateOnCourtCount() {
    const homeOn = state.home.players.filter(p => p.isOnCourt).length;
    const awayOn = state.away.players.filter(p => p.isOnCourt).length;
    const el = $('#oncourt-count');
    if (el) {
      el.textContent = `On court — ${state.home.name}: ${homeOn}  |  ${state.away.name}: ${awayOn}`;
    }
  }

  function showStep(step) {
    state.step = step;
    // player-select (numbers under court) stays visible except during modal overlays
    const overlays = ['action-menu', 'make-miss', 'rebound-select', 'assist-select', 'ft-result', 'sub-out-panel', 'sub-in-panel'];
    overlays.forEach(id => {
      const el = $(`#${id}`);
      if (el) el.classList.add('hidden');
    });
    // Keep numbers visible for player / court steps
    const playerEl = $('#player-select');
    if (playerEl) {
      if (['action', 'makeMiss', 'rebound', 'assist', 'ft', 'subOut', 'subIn'].includes(step)) {
        playerEl.classList.add('dimmed');
      } else {
        playerEl.classList.remove('dimmed');
        playerEl.classList.remove('hidden');
      }
    }
    const hint = $('#court-hint');
    if (hint) {
      if (step === 'court') hint.textContent = 'Tap the court where the action happened';
      else if (step === 'player') hint.textContent = 'Select a player below, then choose an action (tap court for shots)';
      else hint.textContent = '';
    }

    if (step === 'action') $('#action-menu').classList.remove('hidden');
    else if (step === 'makeMiss') $('#make-miss').classList.remove('hidden');
    else if (step === 'rebound') $('#rebound-select').classList.remove('hidden');
    else if (step === 'assist') $('#assist-select').classList.remove('hidden');
    else if (step === 'ft') $('#ft-result').classList.remove('hidden');
    else if (step === 'subOut') $('#sub-out-panel').classList.remove('hidden');
    else if (step === 'subIn') $('#sub-in-panel').classList.remove('hidden');
    else if (step === 'court') {
      // Court is always visible; just update hint
    }
  }

  function updateScoreboard() {
    $('#sb-home-name').textContent = state.home.name;
    $('#sb-away-name').textContent = state.away.name;
    $('#sb-home-score').textContent = teamScore('home');
    $('#sb-away-score').textContent = teamScore('away');
    $('#toggle-home').textContent = state.home.name.slice(0, 8);
    $('#toggle-away').textContent = state.away.name.slice(0, 8);
    $('#reb-toggle-home').textContent = state.home.name.slice(0, 6);
    $('#reb-toggle-away').textContent = state.away.name.slice(0, 6);

    // Timeout display (NFHS)
    const toHomeName = $('#to-home-name');
    const toAwayName = $('#to-away-name');
    if (toHomeName) toHomeName.textContent = state.home.name.slice(0, 8);
    if (toAwayName) toAwayName.textContent = state.away.name.slice(0, 8);

    updateTimeoutDisplay();
  }

  function updateTimeoutDisplay() {
    const sets = [
      ['to-home-full', 'home', 'full'],
      ['to-home-thirty', 'home', 'thirty'],
      ['to-away-full', 'away', 'full'],
      ['to-away-thirty', 'away', 'thirty']
    ];
    sets.forEach(([id, team, type]) => {
      const el = $(`#${id}`);
      if (!el) return;
      const remaining = state.timeouts[team][type];
      el.textContent = remaining;
      const btn = el.closest('.to-btn');
      if (btn) {
        if (remaining <= 0) btn.classList.add('disabled');
        else btn.classList.remove('disabled');
      }
    });
  }


  function chargeTimeout(team, type) {
    if (state.timeouts[team][type] <= 0) {
      alert(`No ${type === 'full' ? 'full' : '30-second'} timeouts remaining for ${state[team].name}`);
      return;
    }
    state.timeouts[team][type]--;
    commitEvent({
      type: 'timeout',
      team: team,
      timeoutType: type, // 'full' or 'thirty'
      quarter: state.currentQuarter
    });
    updateTimeoutDisplay();
    save();
  }

  // ========== GAME REPORT (PDF) ==========
  function buildReportHTML() {
    const hs = computePlayerStats('home');
    const as = computePlayerStats('away');
    const qs = quarterScores();
    const homePts = teamScore('home');
    const awayPts = teamScore('away');
    const dateStr = new Date().toLocaleString();

    function tableFor(teamKey, stats, teamName, totalPts) {
      let rows = '';
      let t = { pts:0, reb:0, ast:0, stl:0, blk:0, to:0, pf:0, fgm:0, fga:0, tpm:0, tpa:0, ftm:0, fta:0 };
      stats.forEach(p => {
        if (p.fga + p.fta + p.reb + p.ast + p.stl + p.blk + p.to + p.pf === 0 && p.pts === 0) return;
        rows += `<tr>
          <td style="text-align:left">#${p.number} ${p.name || ''}</td>
          <td>${p.pts}</td><td>${p.reb}</td><td>${p.ast}</td>
          <td>${p.stl}</td><td>${p.blk}</td><td>${p.to}</td><td>${p.pf}</td>
          <td>${p.fgm}-${p.fga}</td><td>${p.tpm}-${p.tpa}</td><td>${p.ftm}-${p.fta}</td>
        </tr>`;
        Object.keys(t).forEach(k => t[k] += p[k]);
      });
      const fg = t.fga ? ((t.fgm/t.fga)*100).toFixed(1) : '—';
      const tp = t.tpa ? ((t.tpm/t.tpa)*100).toFixed(1) : '—';
      const ft = t.fta ? ((t.ftm/t.fta)*100).toFixed(1) : '—';
      return `
        <h3>${teamName} — ${totalPts} PTS</h3>
        <table>
          <thead>
            <tr>
              <th style="text-align:left">Player</th>
              <th>PTS</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>TO</th><th>PF</th>
              <th>FG</th><th>3PT</th><th>FT</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
            <tr style="font-weight:700;border-top:2px solid #333">
              <td style="text-align:left">TOTALS</td>
              <td>${t.pts}</td><td>${t.reb}</td><td>${t.ast}</td>
              <td>${t.stl}</td><td>${t.blk}</td><td>${t.to}</td><td>${t.pf}</td>
              <td>${t.fgm}-${t.fga}</td><td>${t.tpm}-${t.tpa}</td><td>${t.ftm}-${t.fta}</td>
            </tr>
          </tbody>
        </table>
        <p style="font-size:12px;margin:4px 0 16px">FG ${fg}% &nbsp;|&nbsp; 3PT ${tp}% &nbsp;|&nbsp; FT ${ft}%</p>
      `;
    }

    let qRows = '';
    ['1','2','3','4','OT'].forEach(q => {
      qRows += `<td style="text-align:center">${qs[q].home || 0}</td>`;
    });
    let qRowsA = '';
    ['1','2','3','4','OT'].forEach(q => {
      qRowsA += `<td style="text-align:center">${qs[q].away || 0}</td>`;
    });

    const sum = (list, k) => list.reduce((n, p) => n + p[k], 0);
    const shoot = (list, m, a) => {
      const made = sum(list, m), att = sum(list, a);
      return `${made}-${att}${att ? ` (${(made / att * 100).toFixed(1)}%)` : ''}`;
    };
    const teamRows = [
      ['Points', l => sum(l, 'pts')], ['Field goals', l => shoot(l, 'fgm', 'fga')],
      ['3-pointers', l => shoot(l, 'tpm', 'tpa')], ['Free throws', l => shoot(l, 'ftm', 'fta')],
      ['Off. rebounds', l => sum(l, 'oreb')], ['Def. rebounds', l => sum(l, 'dreb')],
      ['Total rebounds', l => sum(l, 'reb')], ['Assists', l => sum(l, 'ast')],
      ['Steals', l => sum(l, 'stl')], ['Blocks', l => sum(l, 'blk')],
      ['Turnovers', l => sum(l, 'to')], ['Fouls', l => sum(l, 'pf')]
    ].map(([label, f]) => `<tr><td>${label}</td><td>${f(hs)}</td><td>${f(as)}</td></tr>`).join('');

    const half = '<rect x="10" y="200" width="190" height="120"/><circle cx="200" cy="260" r="60"/>' +
      '<path d="M10 62.5H62.5A197.5 197.5 0 0 1 62.5 457.5H10"/><line x1="50" y1="230" x2="50" y2="290"/>' +
      '<circle cx="62.5" cy="260" r="7.5"/>';
    const chart = team => {
      const marks = state.events.filter(e => e.team === team && e.type === 'shot' && e.location).map(e => {
        let { x, y } = e.location;
        if (x > 430) { x = 860 - x; y = 520 - y; }
        return e.made
          ? `<circle cx="${x}" cy="${y}" r="8" fill="#15803d"/>`
          : `<path d="M${x - 7} ${y - 7}l14 14m0 -14l-14 14" stroke="#c00" stroke-width="3"/>`;
      }).join('');
      return `<div><h3>${state[team].name}</h3><svg viewBox="0 0 440 520">` +
        `<g fill="none" stroke="#333" stroke-width="2"><path d="M10 10H430V510H10Z"/><path d="M430 200a60 60 0 0 0 0 120"/>${half}</g>${marks}</svg></div>`;
    };

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${state.home.name} vs ${state.away.name} — Game Report</title>
  <style>
    * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    body { font-family: system-ui, -apple-system, sans-serif; color: #111; max-width: 900px; margin: 24px auto; padding: 0 16px; }
    h1 { font-size: 22px; margin-bottom: 4px; }
    h2 { font-size: 16px; color: #444; font-weight: 600; margin-top: 0; }
    h3 { font-size: 15px; margin: 18px 0 6px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 4px; }
    th, td { padding: 4px 6px; border-bottom: 1px solid #eee; text-align: center; }
    th { background: #f5f5f5; font-weight: 600; font-size: 11px; text-transform: uppercase; }
    .scoreline { font-size: 28px; font-weight: 800; margin: 12px 0; }
    .meta { color: #666; font-size: 13px; margin-bottom: 20px; }
    .quarter-table { width: auto; margin: 12px 0 20px; }
    .quarter-table th, .quarter-table td { padding: 6px 12px; }
    @media print {
      body { margin: 0; }
      button { display: none !important; }
    }
  </style>
</head>
<body>
  <h1>${state.home.name} vs ${state.away.name}</h1>
  <div class="scoreline">${homePts} – ${awayPts}</div>
  <div class="meta">NFHS Rules &nbsp;|&nbsp; ${dateStr} &nbsp;|&nbsp; Generated by CourtStats</div>

  <h3>Quarter Scores</h3>
  <table class="quarter-table">
    <thead><tr><th></th><th>Q1</th><th>Q2</th><th>Q3</th><th>Q4</th><th>OT</th><th>TOT</th></tr></thead>
    <tbody>
      <tr><td style="text-align:left;font-weight:600">${state.home.name}</td>${qRows}<td style="font-weight:700">${homePts}</td></tr>
      <tr><td style="text-align:left;font-weight:600">${state.away.name}</td>${qRowsA}<td style="font-weight:700">${awayPts}</td></tr>
    </tbody>
  </table>

  ${tableFor('home', hs, state.home.name, homePts)}
  ${tableFor('away', as, state.away.name, awayPts)}

  <h3>Team Stats</h3>
  <table>
    <thead><tr><th></th><th>${state.home.name}</th><th>${state.away.name}</th></tr></thead>
    <tbody>${teamRows}</tbody>
  </table>

  <div style="break-inside:avoid">
    <h3>Shot Charts (green dot = make, red X = miss)</h3>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${chart('home')}${chart('away')}</div>
  </div>

  <p style="margin-top:24px;font-size:11px;color:#888">
    Timeouts remaining at end — ${state.home.name}: ${state.timeouts.home.full} Full / ${state.timeouts.home.thirty} 30s &nbsp;|&nbsp;
    ${state.away.name}: ${state.timeouts.away.full} Full / ${state.timeouts.away.thirty} 30s
  </p>

  <script>
    // Auto-trigger print dialog shortly after load so user can save as PDF
    setTimeout(() => window.print(), 400);
  </script>
</body>
</html>`;
  }

  function saveGameReport() {
    const html = buildReportHTML();
    const w = window.open('', '_blank', 'width=900,height=700');
    if (!w) {
      alert('Popup blocked. Allow popups for this app to save the report, or use Export JSON instead.');
      return;
    }
    w.document.write(html);
    w.document.close();
    // User can choose "Save as PDF" in the print dialog
  }

  function transitionToNextGame() {
    const homeName = state.home.name;
    const awayName = state.away.name;
    const hasEvents = state.events.length > 0;
    const hasQueued = state.queueEnabled && state.nextGame;

    if (hasEvents) {
      const msg = hasQueued
        ? `End current game (${homeName} vs ${awayName})?\n\nOK = Save PDF report, then automatically load the queued next game.\nCancel = Stay on this game.`
        : `End current game (${homeName} vs ${awayName})?\n\nOK = Save PDF report, then go to setup.\nCancel = Stay on this game.`;
      if (!confirm(msg)) return;
      saveGameReport();
    }

    // Clear current game data
    state.events = [];
    state.currentQuarter = '1';
    state.timeouts = {
      home: { full: 3, thirty: 2 },
      away: { full: 3, thirty: 2 }
    };
    try { localStorage.removeItem('courtstats_v1'); } catch(e) {}
    if (window.mrpLive && window.mrpLive.endGame) window.mrpLive.endGame();

    if (hasQueued) {
      // Swap in the pre-loaded next game rosters
      state.home = JSON.parse(JSON.stringify(state.nextGame.home));
      state.away = JSON.parse(JSON.stringify(state.nextGame.away));
      // Clear the queue so we don't loop
      state.nextGame = null;
      state.queueEnabled = false;

      // Set on-court from starters
      ['home', 'away'].forEach(team => {
        const starters = state[team].players.filter(p => p.isStarter);
        if (starters.length === 0 && state[team].players.length > 0) {
          state[team].players
            .sort((a,b) => a.number - b.number)
            .slice(0, 5)
            .forEach(p => p.isStarter = true);
        }
        state[team].players.forEach(p => { p.isOnCourt = !!p.isStarter; });
      });

      // Jump straight into the next game
      $('#setup-screen').classList.remove('active');
      $('#track-screen').classList.add('active');
      updateScoreboard();
      state.selectedTeam = 'home';
      if ($('#number-pad-home')) refreshBothPads();
      else renderNumberPad('#number-pad', 'home', selectPlayer, { onlyOnCourt: true });
      updateOnCourtCount();
      showStep('player');
      switchView('track');
      applyTeamColors();
      save();

      alert(`Next game loaded: ${state.home.name} vs ${state.away.name}\n\nStarters are on the court. Ready to track.`);
    } else {
      // No queued game — go to setup
      ['home', 'away'].forEach(team => {
        state[team].players.forEach(p => { p.isOnCourt = !!p.isStarter; });
      });
      $('#track-screen').classList.remove('active');
      $('#setup-screen').classList.add('active');
      $('#home-name').value = state.home.name;
      $('#away-name').value = state.away.name;
      renderRoster('home');
      renderRoster('away');
      // Uncheck queue
      const cb = $('#queue-next-game');
      if (cb) cb.checked = false;
      const panel = $('#next-game-panel');
      if (panel) panel.classList.add('hidden');

      save();
      alert('Game ended. Report opened for PDF.\n\nNo next game was queued — set up the next roster and press Start Game when ready.');
    }
  }


  function renderBoxScore() {
    ['home', 'away'].forEach(team => {
      const container = $(`#box-${team}`);
      const stats = computePlayerStats(team);
      const teamName = state[team].name;
      const totalPts = stats.reduce((s, p) => s + p.pts, 0);

      let html = `<h3><span>${teamName}</span><span>${totalPts} PTS</span></h3>`;
      html += `<table class="box-table"><thead><tr>
        <th class="player">Player</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th>
        <th>STL</th><th>BLK</th><th>TO</th><th>PF</th>
        <th>FGM</th><th>FGA</th><th>3PM</th><th>3PA</th><th>FTM</th><th>FTA</th>
      </tr></thead><tbody>`;

      let t = { pts:0, reb:0, ast:0, stl:0, blk:0, to:0, pf:0, fgm:0, fga:0, tpm:0, tpa:0, ftm:0, fta:0 };
      stats.forEach(p => {
        if (p.fga + p.fta + p.reb + p.ast + p.stl + p.blk + p.to + p.pf === 0 && p.pts === 0) return; // skip empty
        let rowClass = '';
        let foulBadge = '';
        if (p.pf >= 5) {
          rowClass = 'fouled-out';
          foulBadge = '<span class="foul-badge">OUT</span>';
        } else if (p.pf === 4) {
          rowClass = 'foul-warning';
          foulBadge = '<span class="foul-badge" style="background:#ff9800">4</span>';
        }
        html += `<tr class="${rowClass}">
          <td class="player"><span class="num-cell">${p.number}</span> ${p.name || ''}${foulBadge}</td>
          <td>—</td>
          <td>${p.pts}</td><td>${p.reb}</td><td>${p.ast}</td>
          <td>${p.stl}</td><td>${p.blk}</td><td>${p.to}</td><td>${p.pf}</td>
          <td>${p.fgm}</td><td>${p.fga}</td><td>${p.tpm}</td><td>${p.tpa}</td>
          <td>${p.ftm}</td><td>${p.fta}</td>
        </tr>`;
        Object.keys(t).forEach(k => t[k] += p[k]);
      });

      html += `<tr class="totals">
        <td class="player">TOTALS</td><td></td>
        <td>${t.pts}</td><td>${t.reb}</td><td>${t.ast}</td>
        <td>${t.stl}</td><td>${t.blk}</td><td>${t.to}</td><td>${t.pf}</td>
        <td>${t.fgm}</td><td>${t.fga}</td><td>${t.tpm}</td><td>${t.tpa}</td>
        <td>${t.ftm}</td><td>${t.fta}</td>
      </tr></tbody></table>`;

      // Shooting %
      const fgPct = t.fga ? ((t.fgm / t.fga) * 100).toFixed(1) : '—';
      const tpPct = t.tpa ? ((t.tpm / t.tpa) * 100).toFixed(1) : '—';
      const ftPct = t.fta ? ((t.ftm / t.fta) * 100).toFixed(1) : '—';
      html += `<p style="margin-top:0.5rem;font-size:0.85rem;color:var(--text-muted)">
        FG: ${t.fgm}/${t.fga} (${fgPct}%) &nbsp;|&nbsp; 3PT: ${t.tpm}/${t.tpa} (${tpPct}%) &nbsp;|&nbsp; FT: ${t.ftm}/${t.fta} (${ftPct}%)
      </p>`;

      container.innerHTML = html;
    });
  }

  function renderPBP() {
    const list = $('#pbp-list');
    list.innerHTML = '';
    let h = 0, a = 0;
    // Show chronological (oldest first for reading like broadcast)
    const sorted = [...state.events].reverse(); // newest on top for live feel
    sorted.forEach(ev => {
      // recompute running score up to this event is hard in reverse; simplify
      const item = document.createElement('div');
      item.className = 'pbp-item' + ((ev.type === 'shot' || ev.type === 'ft') && ev.made ? ' scoring' : '');
      let desc = '';
      const who = `${state[ev.team]?.name || ev.team} #${ev.player}`;
      if (ev.type === 'shot') {
        const pts = ev.isThree ? '3PT' : '2PT';
        desc = ev.made
          ? `${who} makes ${pts}${ev.assist ? ` (assist #${ev.assist})` : ''}`
          : `${who} misses ${pts}${ev.rebPlayer !== undefined ? ` — rebound #${ev.rebPlayer}` : ''}`;
      } else if (ev.type === 'ft') {
        desc = ev.made ? `${who} makes free throw` : `${who} misses free throw`;
      } else if (ev.type === 'reb') {
        desc = `${state[ev.rebTeam]?.name || ev.rebTeam} #${ev.rebPlayer} ${ev.oreb ? 'offensive' : 'defensive'} rebound`;
      } else if (ev.type === 'ast') {
        desc = `${who} assist`;
      } else if (ev.type === 'to') {
        desc = `${who} turnover`;
      } else if (ev.type === 'stl') {
        desc = `${who} steal`;
      } else if (ev.type === 'blk') {
        desc = `${who} block`;
      } else if (ev.type === 'pf') {
        desc = `${who} personal foul`;
      } else if (ev.type === 'sub') {
        desc = `${state[ev.team]?.name || ev.team} substitution: #${ev.player} OUT → #${ev.subIn} IN`;
      } else if (ev.type === 'timeout') {
        const ttype = ev.timeoutType === 'full' ? 'Full (60s)' : '30-second';
        desc = `${state[ev.team]?.name || ev.team} ${ttype} timeout`;
      } else {
        desc = `${who} ${ev.type}`;
      }

      item.innerHTML = `
        <span class="qtr">${ev.quarter}</span>
        <span class="desc">${desc}</span>
        <span class="score"></span>
      `;
      list.appendChild(item);
    });

    if (state.events.length === 0) {
      list.innerHTML = '<p style="text-align:center;color:var(--text-muted);padding:2rem">No plays yet. Start tracking!</p>';
    }
  }

  function renderShotChart(filter = 'all') {
    const svg = $('#shot-chart-svg');
    // Copy court background
    svg.innerHTML = $('#court-svg').innerHTML.replace('id="court-click-area"', '').replace('id="hoop"', '');

    const shots = state.events.filter(e => e.type === 'shot' && e.location);
    let shown = 0;
    shots.forEach(s => {
      if (filter === 'home' && s.team !== 'home') return;
      if (filter === 'away' && s.team !== 'away') return;
      if (filter === 'makes' && !s.made) return;
      if (filter === 'misses' && s.made) return;

      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', s.location.x);
      circle.setAttribute('cy', s.location.y);
      circle.setAttribute('r', 7);
      circle.setAttribute('fill', s.made ? '#00c853' : '#ff5252');
      circle.setAttribute('stroke', '#fff');
      circle.setAttribute('stroke-width', '1.5');
      circle.setAttribute('opacity', '0.9');
      svg.appendChild(circle);
      shown++;
    });

    $('#chart-legend').textContent = `${shown} shots shown • Green = Make • Red = Miss`;
  }

  function renderMore() {
    // Quarter scores
    const qs = quarterScores();
    let qHtml = '<h3>Quarter Scores</h3><table><tr><th></th><th>Q1</th><th>Q2</th><th>Q3</th><th>Q4</th><th>OT</th><th>TOT</th></tr>';
    let hTot = 0, aTot = 0;
    ['home', 'away'].forEach(t => {
      qHtml += `<tr><td><strong>${state[t].name}</strong></td>`;
      let tot = 0;
      ['1','2','3','4','OT'].forEach(q => {
        const v = qs[q][t];
        tot += v;
        qHtml += `<td>${v || '—'}</td>`;
      });
      qHtml += `<td><strong>${tot}</strong></td></tr>`;
      if (t === 'home') hTot = tot; else aTot = tot;
    });
    qHtml += '</table>';
    $('#quarter-scores').innerHTML = qHtml;

    // Runs
    const runs = findScoringRuns();
    let rHtml = '<h3>Scoring Runs (6+)</h3>';
    if (runs.length === 0) rHtml += '<p style="color:var(--text-muted);font-size:0.9rem">No significant runs yet</p>';
    else {
      rHtml += '<ul style="list-style:none;font-size:0.9rem">';
      runs.slice(0, 8).forEach(r => {
        rHtml += `<li style="padding:0.25rem 0">${state[r.team].name} <strong>${r.pts}-0 run</strong></li>`;
      });
      rHtml += '</ul>';
    }
    $('#scoring-runs').innerHTML = rHtml;

    // Team totals quick
    const hs = computePlayerStats('home');
    const as = computePlayerStats('away');
    const sum = (arr, key) => arr.reduce((s, p) => s + p[key], 0);
    $('#team-totals').innerHTML = `
      <h3>Team Comparison</h3>
      <table>
        <tr><th></th><th>${state.home.name}</th><th>${state.away.name}</th></tr>
        <tr><td>PTS</td><td>${sum(hs,'pts')}</td><td>${sum(as,'pts')}</td></tr>
        <tr><td>REB</td><td>${sum(hs,'reb')}</td><td>${sum(as,'reb')}</td></tr>
        <tr><td>AST</td><td>${sum(hs,'ast')}</td><td>${sum(as,'ast')}</td></tr>
        <tr><td>TO</td><td>${sum(hs,'to')}</td><td>${sum(as,'to')}</td></tr>
        <tr><td>FG%</td><td>${sum(hs,'fga') ? ((sum(hs,'fgm')/sum(hs,'fga'))*100).toFixed(1) : '—'}%</td>
            <td>${sum(as,'fga') ? ((sum(as,'fgm')/sum(as,'fga'))*100).toFixed(1) : '—'}%</td></tr>
        <tr><td>3P%</td><td>${sum(hs,'tpa') ? ((sum(hs,'tpm')/sum(hs,'tpa'))*100).toFixed(1) : '—'}%</td>
            <td>${sum(as,'tpa') ? ((sum(as,'tpm')/sum(as,'tpa'))*100).toFixed(1) : '—'}%</td></tr>
      </table>
    `;

    // Leaders
    const all = [...hs.map(p => ({...p, team: 'home'})), ...as.map(p => ({...p, team: 'away'}))];
    const top = (key, n=3) => all.filter(p => p[key] > 0).sort((a,b) => b[key]-a[key]).slice(0,n);
    let lHtml = '<h3>Leaders</h3>';
    [['pts','Points'],['reb','Rebounds'],['ast','Assists'],['stl','Steals']].forEach(([k, label]) => {
      const leaders = top(k);
      if (leaders.length) {
        lHtml += `<div style="margin-bottom:0.6rem"><strong>${label}</strong><br>`;
        leaders.forEach(p => {
          lHtml += `<span style="font-size:0.85rem">#${p.number} ${state[p.team].name} — ${p[k]}</span><br>`;
        });
        lHtml += '</div>';
      }
    });
    $('#leaders').innerHTML = lHtml;
  }

  function switchView(view) {
    state.view = view;
    // Track UI always stays; stats live in separate window. "more" is for save/transition only.
    ['box', 'pbp', 'chart'].forEach(v => {
      const el = $(`#${v}-main`);
      if (el) el.classList.add('hidden');
    });
    const more = $('#more-main');
    if (more) more.classList.toggle('hidden', view !== 'more');
    const track = $('#track-main');
    if (track) track.classList.remove('hidden');

    if (view === 'more') renderMore();
  }

  // ========== EVENT HANDLERS ==========
  let pendingAddTeam = null;

  function openAddPlayerModal(team) {
    pendingAddTeam = team;
    const modal = $('#add-player-modal');
    if (!modal) {
      // Fallback if modal missing
      console.error('Add player modal missing');
      return;
    }
    $('#ap-number').value = '';
    $('#ap-name').value = '';
    if ($('#ap-class')) $('#ap-class').value = '';
    if ($('#ap-height')) $('#ap-height').value = '';
    if ($('#ap-weight')) $('#ap-weight').value = '';
    if ($('#ap-stats')) $('#ap-stats').value = '';
    if ($('#ap-starter')) $('#ap-starter').checked = false;
    modal.classList.remove('hidden');
    setTimeout(() => $('#ap-number').focus(), 50);
  }

  function closeAddPlayerModal() {
    const modal = $('#add-player-modal');
    if (modal) modal.classList.add('hidden');
    pendingAddTeam = null;
  }

  function confirmAddPlayer() {
    if (!pendingAddTeam) return;
    const roster = getRosterRef(pendingAddTeam);
    const number = parseInt($('#ap-number').value, 10);
    if (isNaN(number) || number < 0 || number > 99) {
      alert('Enter a jersey number from 0 to 99');
      return;
    }
    if (roster.players.some(p => p.number === number)) {
      alert('That number is already on the roster');
      return;
    }
    const name = ($('#ap-name').value || '').trim();
    const isStarter = !!( $('#ap-starter') && $('#ap-starter').checked );
    if (isStarter) {
      const current = roster.players.filter(pl => pl.isStarter).length;
      if (current >= 5) {
        alert('Already 5 starters. Uncheck starter or remove one first.');
        return;
      }
    }
    roster.players.push({
      number,
      name,
      classYear: ($('#ap-class')?.value || '').trim(),
      height: ($('#ap-height')?.value || '').trim(),
      weight: ($('#ap-weight')?.value || '').trim(),
      seasonStats: ($('#ap-stats')?.value || '').trim(),
      isStarter,
      isOnCourt: false
    });
    renderRoster(pendingAddTeam);
    closeAddPlayerModal();
  }


  function parsePlayerLine(line) {
    // number,name,class,height,weight,seasonStats
    // empty fields may be a single space
    const parts = line.split(',').map(s => s.trim() === '' ? '' : s.trim());
    while (parts.length < 6) parts.push('');
    const number = parseInt(parts[0], 10);
    if (isNaN(number) || number < 0 || number > 99) return null;
    return {
      number,
      name: parts[1] || '',
      classYear: parts[2] || '',
      height: parts[3] || '',
      weight: parts[4] || '',
      seasonStats: parts.slice(5).join(',').trim() || '', // allow commas in stats
      isStarter: false,
      isOnCourt: false
    };
  }

  function importPlayerList(team) {
    const ta = $(`#${team}-mass`);
    if (!ta) return;
    const text = ta.value || '';
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
    const roster = getRosterRef(team);
    let added = 0, skipped = 0;
    lines.forEach(line => {
      const p = parsePlayerLine(line);
      if (!p) { skipped++; return; }
      if (roster.players.some(x => x.number === p.number)) { skipped++; return; }
      roster.players.push(p);
      added++;
    });
    renderRoster(team);
    ta.value = '';
    ta.classList.add('hidden');
    const go = $(`#${team}-mass-go`);
    if (go) go.classList.add('hidden');
    alert(`Imported ${added} player(s). Skipped ${skipped}.`);
  }

  function addPlayer(team) {
    openAddPlayerModal(team);
  }

  function setTeamLogo(team, dataUrl) {
    if (!state[team]) return;
    state[team].logo = dataUrl || null;
    const img = $(`#${team}-logo-img`);
    const slot = $(`#${team}-logo-slot`);
    if (img && slot) {
      if (dataUrl) {
        img.src = dataUrl;
        img.classList.remove('hidden');
        slot.classList.add('has-logo');
      } else {
        img.removeAttribute('src');
        img.classList.add('hidden');
        slot.classList.remove('has-logo');
      }
    }
    // Scoreboard logo if present
    const sb = $(`#sb-${team}-logo`);
    if (sb) {
      if (dataUrl) {
        sb.src = dataUrl;
        sb.classList.remove('hidden');
      } else {
        sb.classList.add('hidden');
      }
    }
    // Center court logo = home logo
    if (team === 'home') {
      const cl = $('#center-logo');
      if (cl) {
        if (dataUrl) {
          cl.setAttribute('href', dataUrl);
          cl.setAttributeNS('http://www.w3.org/1999/xlink', 'href', dataUrl);
          cl.style.display = '';
        } else {
          cl.removeAttribute('href');
          cl.style.display = 'none';
        }
      }
    }
  }

  function readLogoFile(file, team) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => setTeamLogo(team, reader.result);
    reader.readAsDataURL(file);
  }

  function toggleStarter(team, number) {
    const roster = getRosterRef(team);
    const p = roster.players.find(pl => pl.number === number);
    if (!p) return;
    if (!p.isStarter) {
      const current = roster.players.filter(pl => pl.isStarter).length;
      if (current >= 5) {
        alert('You already have 5 starters. Unmark one first.');
        return;
      }
    }
    p.isStarter = !p.isStarter;
    renderRoster(team);
  }

  function startGame() {
    state.home.name = $('#home-name').value.trim() || 'HOME';
    state.away.name = $('#away-name').value.trim() || 'AWAY';
    const hc = $('#home-color');
    const ac = $('#away-color');
    if (hc) state.home.color = hc.value || '#166534';
    if (ac) state.away.color = ac.value || '#1e3a8a';
    applyTeamColors();

    // Capture queued next game if enabled
    const queueCb = $('#queue-next-game');
    state.queueEnabled = !!(queueCb && queueCb.checked);
    if (state.queueEnabled) {
      if (!state.nextGame) {
        state.nextGame = { home: { name: 'HOME', players: [] }, away: { name: 'AWAY', players: [] } };
      }
      state.nextGame.home.name = (($('#next-home-name') && $('#next-home-name').value) || '').trim() || 'HOME';
      state.nextGame.away.name = (($('#next-away-name') && $('#next-away-name').value) || '').trim() || 'AWAY';
      // Deep-copy so transition cannot lose data if setup is cleared
      state.nextGame = JSON.parse(JSON.stringify(state.nextGame));
      console.log('Queued next game:', state.nextGame.home.name, 'vs', state.nextGame.away.name,
        'players', state.nextGame.home.players.length, state.nextGame.away.players.length);
    } else {
      state.nextGame = null;
    }

    if (state.home.players.length === 0 && state.away.players.length === 0) {
      if (!confirm('No players added. Continue with empty rosters?')) return;
    }

    // Set on-court status from starters
    ['home', 'away'].forEach(team => {
      const starters = state[team].players.filter(p => p.isStarter);
      if (starters.length === 0 && state[team].players.length > 0) {
        // Auto-mark first 5 as starters if none selected
        state[team].players
          .sort((a,b) => a.number - b.number)
          .slice(0, 5)
          .forEach(p => p.isStarter = true);
      }
      state[team].players.forEach(p => {
        p.isOnCourt = !!p.isStarter;
      });
    });

    // Reset NFHS timeouts for a new game
    if (!state.events.length) state.timeouts = {
      home: { full: 3, thirty: 2 },
      away: { full: 3, thirty: 2 }
    };

    const homeStarters = state.home.players.filter(p => p.isStarter).length;
    const awayStarters = state.away.players.filter(p => p.isStarter).length;
    if (homeStarters !== 5 || awayStarters !== 5) {
      if (!confirm(`Starters: Home ${homeStarters}/5, Away ${awayStarters}/5.\nContinue anyway?`)) return;
    }

    $('#setup-screen').classList.remove('active');
    $('#track-screen').classList.add('active');
    updateScoreboard();
    state.selectedTeam = 'home';
    if ($('#number-pad-home')) refreshBothPads();
    else renderNumberPad('#number-pad', 'home', selectPlayer, { onlyOnCourt: true });
    updateOnCourtCount();
    showStep('player');
    applyTeamColors();
    save();
  }

  function selectPlayer(number, name) {
    state.location = null;
    state.pendingShot = null;
    state.pendingAction = null;
    state.selectedPlayer = { team: state.selectedTeam, number, name };
    const label = playerLabel(state.selectedPlayer);
    const spl = $('#selected-player-label');
    if (spl) spl.textContent = label;
    const actionLabel = $('#action-player-label');
    if (actionLabel) actionLabel.textContent = label + ' — What happened?';
    showStep('action');
  }

  function onCourtClick(e) {
    e.preventDefault();
    e.stopPropagation();
    const svg = $('#court-svg');
    if (!svg) return;
    if (!state.selectedPlayer) {
      $('#court-hint').textContent = 'Pick a player number first';
      return;
    }
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const x = pt.x, y = pt.y;
    state.location = { x, y };

    // Marker positioned relative to court-wrapper (same box as svg)
    const marker = $('#shot-marker');
    const wrap = svg.parentElement;
    if (marker && wrap) {
      const wrect = wrap.getBoundingClientRect();
      marker.style.left = (e.clientX - wrect.left) + 'px';
      marker.style.top = (e.clientY - wrect.top) + 'px';
      marker.classList.remove('hidden');
    }

    if (state.pendingAction === 'shot') {
      state.pendingAction = null;
      const three = isThreePoint(x, y);
      state.pendingShot = { isThree: three };
      const lab = $('#shot-type-label');
      if (lab) lab.textContent = three ? '3-POINT SHOT' : '2-POINT SHOT';
      showStep('makeMiss');
    } else {
      // location captured for shot; stay on action if already open
      if (state.step !== 'action') showStep('action');
    }
  }

  function onAction(type) {
    // Actions that need a court location
    if (type === 'shot') {
      if (!state.location) {
        // Need location first
        showStep('court');
        // Store that we are in "shot" mode so after click we continue
        state.pendingAction = 'shot';
        return;
      }
      const three = isThreePoint(state.location.x, state.location.y);
      state.pendingShot = { isThree: three };
      $('#shot-type-label').textContent = three ? '3-POINT SHOT' : '2-POINT SHOT';
      showStep('makeMiss');
    } else if (type === 'reb') {
      if (!state.location) {
        showStep('court');
        state.pendingAction = 'reb';
        return;
      }
      // Direct rebound
      state.rebTeam = state.selectedTeam;
      renderNumberPad('#reb-number-pad', state.rebTeam, (num) => {
        commitEvent({
          type: 'reb',
          team: state.selectedTeam,
          player: state.selectedPlayer.number,
          rebTeam: state.rebTeam,
          rebPlayer: num,
          oreb: false,
          location: state.location
        });
        resetToPlayer();
      });
      showStep('rebound');
    } else if (type === 'ft') {
      // Free Throw — no location needed (faster path)
      showStep('ft');
    } else {
      // Simple events (TO, STL, BLK, PF, AST) — no location required
      commitEvent({
        type,
        team: state.selectedPlayer.team,
        player: state.selectedPlayer.number,
        location: state.location || null
      });
      resetToPlayer();
    }
  }

  function onMakeMiss(result) {
    if (!state.pendingShot) {
      alert('No shot pending — select Shot and a court location first.');
      resetToPlayer();
      return;
    }
    const made = result === 'make';
    if (made) {
      // Assist is part of the make process
      state.pendingShot.made = true;
      renderNumberPad('#ast-number-pad', state.selectedPlayer.team, (num) => {
        commitShot(true, num);
      }, { onlyOnCourt: true });
      showStep('assist');
    } else {
      state.pendingShot.made = false;
      state.rebTeam = state.selectedPlayer.team === 'home' ? 'away' : 'home';
      $$('#rebound-select .team-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.team === state.rebTeam);
      });
      renderNumberPad('#reb-number-pad', state.rebTeam, (num) => {
        commitShot(false, null, num, state.rebTeam);
      }, { onlyOnCourt: true });
      showStep('rebound');
    }
  }

  function commitShot(made, assistNum = null, rebNum = null, rebTeam = null) {
    const isThree = state.pendingShot.isThree;
    const ev = {
      type: 'shot',
      team: state.selectedPlayer.team,
      player: state.selectedPlayer.number,
      made,
      isThree,
      location: state.location,
      quarter: state.currentQuarter,
      assist: assistNum,
      rebPlayer: rebNum,
      rebTeam: rebTeam,
      oreb: rebTeam === state.selectedPlayer.team // same team = offensive
    };
    commitEvent(ev);
    resetToPlayer();
  }

  function onFtResult(result) {
    if (!state.selectedPlayer) {
      alert('No player selected');
      resetToPlayer();
      return;
    }
    commitEvent({
      type: 'ft',
      team: state.selectedPlayer.team,
      player: state.selectedPlayer.number,
      made: result === 'make',
      quarter: state.currentQuarter
    });
    resetToPlayer();
  }

  function commitEvent(partial) {
    const ev = {
      id: uid(),
      quarter: state.currentQuarter,
      ts: Date.now(),
      ...partial
    };
    state.events.push(ev);
    updateScoreboard();
    save();
  }

  function resetToPlayer() {
    state.selectedPlayer = null;
    state.location = null;
    state.pendingShot = null;
    state.pendingAction = null;
    state.subOutPlayer = null;
    const marker = $('#shot-marker');
    if (marker) marker.classList.add('hidden');
    showStep('player');
    if ($('#number-pad-home')) refreshBothPads();
    else renderNumberPad('#number-pad', state.selectedTeam, selectPlayer, { onlyOnCourt: true });
    updateOnCourtCount();
    applyTeamColors();
  }

  function undo() {
    if (state.events.length === 0) return;
    const last = state.events.pop();
    if (last.type === 'timeout') state.timeouts[last.team][last.timeoutType]++;
    if (last.type === 'sub') {
      state[last.team].players.forEach(p => {
        if (p.number === last.player) p.isOnCourt = true;
        if (p.number === last.subIn) p.isOnCourt = false;
      });
    }
    refreshBothPads();
    updateScoreboard();
    save();
    if (state.view === 'box') renderBoxScore();
    if (state.view === 'pbp') renderPBP();
    if (state.view === 'chart') renderShotChart();
    if (state.view === 'more') renderMore();
  }

  // ========== INIT ==========
  function init() {
    // Setup screen
    $$('.btn-add').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const team = btn.dataset.team;
        if (btn.dataset.mass) {
          const ta = $(`#${team}-mass`);
          const go = $(`#${team}-mass-go`);
          if (ta) ta.classList.toggle('hidden');
          if (go) go.classList.toggle('hidden');
          if (ta && !ta.classList.contains('hidden')) ta.focus();
          return;
        }
        addPlayer(team);
      });
    });
    ['home', 'away', 'next-home', 'next-away'].forEach(team => {
      const go = $(`#${team}-mass-go`);
      if (go) go.addEventListener('click', (e) => {
        e.preventDefault();
        importPlayerList(team);
      });
    });

    // Dual pads + direction
    if ($('#number-pad-home')) refreshBothPads();
    const dirSel = $('#home-direction');
    if (dirSel) {
      dirSel.addEventListener('change', () => {
        state.home.direction = dirSel.value;
        state.away.direction = dirSel.value === 'left' ? 'right' : 'left';
        refreshBothPads();
        save();
      });
    }
    const swapEnds = $('#btn-swap-ends');
    if (swapEnds) {
      swapEnds.addEventListener('click', () => {
        const h = state.home.direction || 'left';
        state.home.direction = h === 'left' ? 'right' : 'left';
        state.away.direction = state.home.direction === 'left' ? 'right' : 'left';
        if (dirSel) dirSel.value = state.home.direction;
        refreshBothPads();
        save();
      });
    }
    const fc = $('#full-court-toggle');
    if (fc) {
      fc.addEventListener('change', () => {
        state.fullCourt = fc.checked;
        // visual: stretch court hint — full court uses same SVG for now
        const hint = $('#court-hint');
        if (hint) hint.textContent = state.fullCourt ? 'FULL COURT mode — tap location' : 'Select player, then action (tap court for shots)';
        save();
      });
    }
    // Auto-swap ends when moving to Q3
    const qs = $('#quarter-select');
    if (qs) {
      qs.addEventListener('change', () => {
        if (qs.value === '3') {
          const h = state.home.direction || 'left';
          state.home.direction = h === 'left' ? 'right' : 'left';
          state.away.direction = state.home.direction === 'left' ? 'right' : 'left';
          if (dirSel) dirSel.value = state.home.direction;
          refreshBothPads();
          save();
        }
      });
    }

    // Add player modal
    const apSave = $('#ap-save');
    const apCancel = $('#ap-cancel');
    if (apSave) apSave.addEventListener('click', confirmAddPlayer);
    if (apCancel) apCancel.addEventListener('click', closeAddPlayerModal);
    const apModal = $('#add-player-modal');
    if (apModal) {
      apModal.addEventListener('click', (e) => {
        if (e.target === apModal) closeAddPlayerModal();
      });
    }
    const apNumber = $('#ap-number');
    if (apNumber) {
      apNumber.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') confirmAddPlayer();
      });
    }

    // Team logos
    ['home', 'away'].forEach(team => {
      const slot = $(`#${team}-logo-slot`);
      const fileInput = $(`#${team}-logo-file`);
      if (slot && fileInput) {
        slot.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', () => {
          const f = fileInput.files && fileInput.files[0];
          if (f) readLogoFile(f, team);
        });
      }
    });

    // Queue next game checkbox
    const queueCb = $('#queue-next-game');
    const nextPanel = $('#next-game-panel');
    if (queueCb && nextPanel) {
      queueCb.addEventListener('change', () => {
        if (queueCb.checked) {
          nextPanel.classList.remove('hidden');
          // Ensure structure exists
          if (!state.nextGame) {
            state.nextGame = {
              home: { name: 'HOME', players: [] },
              away: { name: 'AWAY', players: [] }
            };
          }
          renderRoster('next-home');
          renderRoster('next-away');
        } else {
          nextPanel.classList.add('hidden');
        }
      });
    }

    document.addEventListener('click', (e) => {
      if (e.target.classList.contains('remove')) {
        const team = e.target.dataset.team;
        const num = parseInt(e.target.dataset.num, 10);
        const roster = getRosterRef(team);
        roster.players = roster.players.filter(p => p.number !== num);
        renderRoster(team);
      }
      if (e.target.classList.contains('toggle-starter')) {
        const team = e.target.dataset.team;
        const num = parseInt(e.target.dataset.num, 10);
        toggleStarter(team, num);
      }
    });

    const _bld = $('#btn-load-demo'); if (_bld) _bld.addEventListener('click', () => {
      const mk = (n, name, starter, extra={}) => ({
        number: n, name, isStarter: starter, isOnCourt: false,
        classYear: extra.c||'', height: extra.h||'', weight: extra.w||'', seasonStats: extra.s||''
      });
      // Women's / first game
      state.home = {
        name: 'Lady Eagles',
        players: [
          mk(10,'Smith',true,{c:'Sr',h:'5-10',w:'150',s:'14.2 PPG'}),
          mk(12,'Johnson',true,{c:'Jr',h:'5-8',w:'140',s:'11.0 PPG'}),
          mk(21,'Williams',true,{c:'Sr',h:'6-0',w:'160',s:'9.5 RPG'}),
          mk(3,'Brown',true,{c:'So',h:'5-6',w:'130',s:'8.1 APG'}),
          mk(15,'Davis',true,{c:'Jr',h:'5-11',w:'155',s:'12.4 PPG'}),
          mk(5,'Miller',false,{c:'Fr',h:'5-7',w:'125',s:''}),
          mk(24,'Wilson',false,{c:'So',h:'5-9',w:'145',s:''})
        ]
      };
      state.away = {
        name: 'Lady Trojans',
        players: [
          mk(1,'Garcia',true,{c:'Sr',h:'5-9',w:'145',s:'16.0 PPG'}),
          mk(11,'Martinez',true,{c:'Jr',h:'5-10',w:'150',s:'10.2 PPG'}),
          mk(22,'Anderson',true,{c:'Sr',h:'6-1',w:'165',s:'8.8 RPG'}),
          mk(4,'Taylor',true,{c:'So',h:'5-5',w:'120',s:'7.0 APG'}),
          mk(33,'Thomas',true,{c:'Jr',h:'5-11',w:'158',s:'11.5 PPG'}),
          mk(7,'Moore',false,{c:'Fr',h:'5-8',w:'135',s:''}),
          mk(14,'Jackson',false,{c:'So',h:'5-9',w:'142',s:''})
        ]
      };
      // Men's / queued game (different names & numbers)
      state.nextGame = {
        home: {
          name: 'Eagles',
          players: [
            mk(23,'Harris',true,{c:'Sr',h:'6-4',w:'195',s:'18.5 PPG'}),
            mk(5,'Clark',true,{c:'Sr',h:'6-2',w:'185',s:'14.0 PPG'}),
            mk(32,'Lewis',true,{c:'Jr',h:'6-7',w:'220',s:'11.2 RPG'}),
            mk(1,'Walker',true,{c:'So',h:'6-0',w:'175',s:'9.5 APG'}),
            mk(11,'Young',true,{c:'Jr',h:'6-3',w:'190',s:'13.1 PPG'}),
            mk(15,'Allen',false,{c:'Fr',h:'6-1',w:'180',s:''}),
            mk(3,'King',false,{c:'So',h:'6-5',w:'205',s:''})
          ]
        },
        away: {
          name: 'Trojans',
          players: [
            mk(0,'Scott',true,{c:'Sr',h:'6-5',w:'200',s:'20.1 PPG'}),
            mk(2,'Green',true,{c:'Jr',h:'6-3',w:'190',s:'15.3 PPG'}),
            mk(21,'Baker',true,{c:'Sr',h:'6-8',w:'230',s:'10.0 RPG'}),
            mk(4,'Adams',true,{c:'So',h:'6-1',w:'180',s:'8.2 APG'}),
            mk(12,'Nelson',true,{c:'Jr',h:'6-4',w:'195',s:'12.0 PPG'}),
            mk(8,'Hill',false,{c:'Fr',h:'6-2',w:'185',s:''}),
            mk(25,'Carter',false,{c:'So',h:'6-6',w:'210',s:''})
          ]
        }
      };
      state.queueEnabled = true;
      $('#home-name').value = 'Lady Eagles';
      $('#away-name').value = 'Lady Trojans';
      renderRoster('home');
      renderRoster('away');
      const qcb = $('#queue-next-game');
      if (qcb) { qcb.checked = true; }
      const panel = $('#next-game-panel');
      if (panel) panel.classList.remove('hidden');
      if ($('#next-home-name')) $('#next-home-name').value = 'Eagles';
      if ($('#next-away-name')) $('#next-away-name').value = 'Trojans';
      renderRoster('next-home');
      renderRoster('next-away');
    });

    const _bsg = $('#btn-start-game'); if (_bsg) _bsg.addEventListener('click', startGame);

    // Tracking
    const _th = $('#toggle-home');
    if (_th) _th.addEventListener('click', () => {
      state.selectedTeam = 'home';
      $$('#player-select .team-btn').forEach(b => b.classList.toggle('active', b.dataset.team === 'home'));
      applyTeamColors();
      renderNumberPad('#number-pad', 'home', selectPlayer, { onlyOnCourt: true });
    });
    const _ta = $('#toggle-away');
    if (_ta) _ta.addEventListener('click', () => {
      state.selectedTeam = 'away';
      $$('#player-select .team-btn').forEach(b => b.classList.toggle('active', b.dataset.team === 'away'));
      applyTeamColors();
      renderNumberPad('#number-pad', 'away', selectPlayer, { onlyOnCourt: true });
    });

    const _bbp = $('#btn-back-player'); if (_bbp) _bbp.addEventListener('click', resetToPlayer);
    const _bca = $('#btn-cancel-action'); if (_bca) _bca.addEventListener('click', resetToPlayer);

    // New action-menu back / cancel
    const backFromAction = $('#btn-back-player-from-action');
    if (backFromAction) backFromAction.addEventListener('click', resetToPlayer);
    const cancel2 = $('#btn-cancel-action-2');
    if (cancel2) cancel2.addEventListener('click', resetToPlayer);

    // Keep old back-court if it still exists
    const backCourt = $('#btn-back-court');
    if (backCourt) backCourt.addEventListener('click', () => showStep('court'));

    const _cca = $('#court-click-area'); if (_cca) _cca.addEventListener('pointerdown', onCourtClick);

    $$('#action-grid .action-btn').forEach(btn => {
      btn.addEventListener('click', () => onAction(btn.dataset.type));
    });

    $$('#make-miss .mm-btn').forEach(btn => {
      btn.addEventListener('click', () => onMakeMiss(btn.dataset.result));
    });

    $$('#ft-result .mm-btn').forEach(btn => {
      btn.addEventListener('click', () => onFtResult(btn.dataset.result));
    });

    const _bna = $('#btn-no-ast'); if (_bna) _bna.addEventListener('click', () => commitShot(true, null));
    const _bnr = $('#btn-no-reb'); if (_bnr) _bnr.addEventListener('click', () => {
      if (state.pendingShot) commitShot(false, null, null, null);
      else resetToPlayer();
    });

    // Rebound team toggle
    $$('#rebound-select .team-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.rebTeam = btn.dataset.team;
        $$('#rebound-select .team-btn').forEach(b => b.classList.toggle('active', b.dataset.team === state.rebTeam));
        renderNumberPad('#reb-number-pad', state.rebTeam, (num) => {
          if (state.pendingShot) {
            commitShot(false, null, num, state.rebTeam);
          } else {
            commitEvent({
              type: 'reb',
              team: state.selectedPlayer?.team,
              player: state.selectedPlayer?.number,
              rebTeam: state.rebTeam,
              rebPlayer: num,
              oreb: false,
              location: state.location
            });
            resetToPlayer();
          }
        }, { onlyOnCourt: false });
      });
    });

    const _qs = $('#quarter-select'); if (_qs) _qs.addEventListener('change', (e) => {
      const prev = state.currentQuarter;
      state.currentQuarter = e.target.value;
      // NFHS: each team receives one additional timeout for overtime
      if (state.currentQuarter === 'OT' && prev !== 'OT') {
        state.timeouts.home.full += 1;
        state.timeouts.away.full += 1;
        updateTimeoutDisplay();
      }
      save();
    });

    // ===== SUBSTITUTION =====
    const _bsub = $('#btn-sub'); if (_bsub) _bsub.addEventListener('click', () => {
      state.selectedTeam = 'home';
      $$('#sub-out-panel .team-btn').forEach(b => b.classList.toggle('active', b.dataset.team === 'home'));
      renderNumberPad('#sub-out-pad', 'home', (num, name) => {
        state.subOutPlayer = { team: 'home', number: num, name };
        // Now show bench of same team
        $('#sub-in-title').textContent = `Sub In for #${num}` + (name ? ` ${name}` : '');
        renderNumberPad('#sub-in-pad', 'home', (inNum, inName) => {
          performSub('home', num, inNum);
        }, { onlyBench: true, onlyOnCourt: false });
        showStep('subIn');
      }, { onlyOnCourt: true });
      showStep('subOut');
    });

    // Sub out team toggles
    $('#sub-out-home').addEventListener('click', () => {
      state.selectedTeam = 'home';
      $$('#sub-out-panel .team-btn').forEach(b => b.classList.toggle('active', b.dataset.team === 'home'));
      renderNumberPad('#sub-out-pad', 'home', (num, name) => {
        state.subOutPlayer = { team: 'home', number: num, name };
        $('#sub-in-title').textContent = `Sub In for #${num}` + (name ? ` ${name}` : '');
        renderNumberPad('#sub-in-pad', 'home', (inNum) => performSub('home', num, inNum), { onlyBench: true });
        showStep('subIn');
      }, { onlyOnCourt: true });
    });
    $('#sub-out-away').addEventListener('click', () => {
      state.selectedTeam = 'away';
      $$('#sub-out-panel .team-btn').forEach(b => b.classList.toggle('active', b.dataset.team === 'away'));
      renderNumberPad('#sub-out-pad', 'away', (num, name) => {
        state.subOutPlayer = { team: 'away', number: num, name };
        $('#sub-in-title').textContent = `Sub In for #${num}` + (name ? ` ${name}` : '');
        renderNumberPad('#sub-in-pad', 'away', (inNum) => performSub('away', num, inNum), { onlyBench: true });
        showStep('subIn');
      }, { onlyOnCourt: true });
    });

    $('#btn-cancel-sub').addEventListener('click', resetToPlayer);
    $('#btn-back-sub-out').addEventListener('click', () => {
      showStep('subOut');
    });

    function performSub(team, outNum, inNum) {
      const outP = state[team].players.find(p => p.number === outNum);
      const inP = state[team].players.find(p => p.number === inNum);
      if (!outP || !inP) return;

      outP.isOnCourt = false;
      inP.isOnCourt = true;

      // Log the sub as an event
      commitEvent({
        type: 'sub',
        team: team,
        player: outNum,
        subIn: inNum,
        quarter: state.currentQuarter
      });

      resetToPlayer();
    }

    const _bu = $('#btn-undo'); if (_bu) _bu.addEventListener('click', undo);

    // Timeout buttons (NFHS)
    $$('.to-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const team = btn.dataset.team;
        const type = btn.dataset.type;
        chargeTimeout(team, type);
      });
    });

    // Navigation
    $$('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // Chart filters
    $$('.chart-filter').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.chart-filter').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderShotChart(btn.dataset.filter);
      });
    });

    const _bej = $('#btn-export-json'); if (_bej) _bej.addEventListener('click', () => {
      const data = {
        home: state.home,
        away: state.away,
        events: state.events,
        timeouts: state.timeouts,
        exportedAt: new Date().toISOString()
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `courtstats-${state.home.name}-vs-${state.away.name}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });


    // Open broadcast stats window / page
    const btnOpenStats = $('#btn-open-stats');
    if (btnOpenStats) {
      btnOpenStats.addEventListener('click', () => {
        save(); // flush latest state to localStorage
        if (window.courtstats && window.courtstats.openStats) {
          window.courtstats.openStats();
        } else {
          // Fallback: open stats.html in new tab (works with npm start file:// may be restricted)
          window.open('stats.html', '_blank');
        }
      });
    }
    const btnOpenMore = $('#btn-open-more');
    if (btnOpenMore) {
      btnOpenMore.addEventListener('click', () => {
        switchView(state.view === 'more' ? 'track' : 'more');
        return;
        const more = $('#more-main');
        if (more) more.classList.remove('hidden');
        const track = $('#track-main');
        // keep track visible; more overlays or show below
      });
    }

    const btnSaveReport = $('#btn-save-report');
    if (btnSaveReport) {
      btnSaveReport.addEventListener('click', () => {
        if (state.events.length === 0) {
          alert('No plays recorded yet.');
          return;
        }
        saveGameReport();
      });
    }

    const btnTransition = $('#btn-transition');
    if (btnTransition) {
      btnTransition.addEventListener('click', transitionToNextGame);
    }

    const _brg = $('#btn-reset-game'); if (_brg) _brg.addEventListener('click', () => {
      if (confirm('Reset all game data? This cannot be undone.')) {
        state.events = [];
        state.timeouts = { home: { full: 3, thirty: 2 }, away: { full: 3, thirty: 2 } };
        localStorage.removeItem('courtstats_v1');
        updateScoreboard();
        switchView('track');
        resetToPlayer();
        save();
      }
    });

    // Try load previous
    if (load()) {
      $('#home-direction').value = state.home.direction || 'left';
      $('#home-name').value = state.home.name;
      $('#away-name').value = state.away.name;
      renderRoster('home');
      renderRoster('away');
      if (state.home.logo) setTeamLogo('home', state.home.logo);
      if (state.away.logo) setTeamLogo('away', state.away.logo);
    }
  }

  init();
})();