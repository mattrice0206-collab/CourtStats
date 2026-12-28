
let periodFilter = 'all';

function loadState() {
  try {
    const raw = localStorage.getItem('courtstats_v1');
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function eventsInPeriod(events, period) {
  if (!period || period === 'all') return events || [];
  if (period === '1H') return (events || []).filter(e => e.quarter === '1' || e.quarter === '2');
  if (period === '2H') return (events || []).filter(e => e.quarter === '3' || e.quarter === '4');
  return (events || []).filter(e => e.quarter === period);
}

function computeStats(data, teamKey, period) {
  const players = (data[teamKey] && data[teamKey].players) || [];
  const stats = {};
  players.forEach(p => {
    stats[p.number] = {
      number: p.number, name: p.name || '',
      pts:0, fgm:0, fga:0, tpm:0, tpa:0, ftm:0, fta:0,
      oreb:0, dreb:0, reb:0, ast:0, stl:0, blk:0, to:0, pf:0
    };
  });
  const ensure = (num) => {
    if (!stats[num]) stats[num] = { number: num, name: '', pts:0, fgm:0, fga:0, tpm:0, tpa:0, ftm:0, fta:0, oreb:0, dreb:0, reb:0, ast:0, stl:0, blk:0, to:0, pf:0 };
    return stats[num];
  };
  eventsInPeriod(data.events, period).forEach(ev => {
    if (ev.team === teamKey) {
      const s = ensure(ev.player);
      if (ev.type === 'shot') {
        s.fga++; if (ev.isThree) s.tpa++;
        if (ev.made) { s.fgm++; if (ev.isThree) { s.tpm++; s.pts += 3; } else s.pts += 2; }
      } else if (ev.type === 'ft') {
        s.fta++; if (ev.made) { s.ftm++; s.pts += 1; }
      } else if (ev.type === 'to') s.to++;
      else if (ev.type === 'stl') s.stl++;
      else if (ev.type === 'blk') s.blk++;
      else if (ev.type === 'pf') s.pf++;
      else if (ev.type === 'ast') s.ast++;
      if (ev.type === 'shot' && ev.made && ev.assist != null) ensure(ev.assist).ast++;
    }
    if (ev.type === 'shot' && !ev.made && ev.rebPlayer != null && ev.rebTeam === teamKey) {
      const s = ensure(ev.rebPlayer);
      s.reb++; if (ev.oreb) s.oreb++; else s.dreb++;
    }
    if (ev.type === 'reb' && ev.rebTeam === teamKey) {
      const s = ensure(ev.rebPlayer);
      s.reb++; if (ev.oreb) s.oreb++; else s.dreb++;
    }
  });
  return Object.values(stats).sort((a,b) => a.number - b.number);
}

function teamTotals(stats) {
  const t = { pts:0,reb:0,oreb:0,dreb:0,ast:0,stl:0,blk:0,to:0,pf:0,fgm:0,fga:0,tpm:0,tpa:0,ftm:0,fta:0 };
  stats.forEach(p => Object.keys(t).forEach(k => t[k] += p[k] || 0));
  t.fgPct = t.fga ? (t.fgm / t.fga * 100) : 0;
  t.tpPct = t.tpa ? (t.tpm / t.tpa * 100) : 0;
  t.ftPct = t.fta ? (t.ftm / t.fta * 100) : 0;
  t.efg = t.fga ? ((t.fgm + 0.5 * t.tpm) / t.fga * 100) : 0;
  t.ts = (t.fga + 0.44 * t.fta) ? (t.pts / (2 * (t.fga + 0.44 * t.fta)) * 100) : 0;
  return t;
}

function quarterScores(data) {
  const qs = { '1':{home:0,away:0}, '2':{home:0,away:0}, '3':{home:0,away:0}, '4':{home:0,away:0}, 'OT':{home:0,away:0} };
  (data.events || []).forEach(ev => {
    if ((ev.type === 'shot' || ev.type === 'ft') && ev.made) {
      const pts = ev.type === 'ft' ? 1 : (ev.isThree ? 3 : 2);
      if (qs[ev.quarter]) qs[ev.quarter][ev.team] += pts;
    }
  });
  return qs;
}

function findRuns(data) {
  const runs = [];
  let current = null;
  let homeScore = 0, awayScore = 0;
  (data.events || []).forEach(ev => {
    if ((ev.type === 'shot' || ev.type === 'ft') && ev.made) {
      const pts = ev.type === 'ft' ? 1 : (ev.isThree ? 3 : 2);
      const beforeH = homeScore, beforeA = awayScore;
      if (ev.team === 'home') homeScore += pts; else awayScore += pts;
      if (!current || current.team !== ev.team) {
        if (current && current.pts >= 6) runs.push(current);
        current = { team: ev.team, pts, quarter: ev.quarter || '?', startH: beforeH, startA: beforeA, endH: homeScore, endA: awayScore };
      } else {
        current.pts += pts;
        current.endH = homeScore;
        current.endA = awayScore;
      }
    }
  });
  if (current && current.pts >= 6) runs.push(current);
  return runs.reverse();
}

function pct(n) { return n ? n.toFixed(1) + '%' : '—'; }

function cmpBar(label, a, b, hc, ac) {
  const av = typeof a === 'number' ? a : 0;
  const bv = typeof b === 'number' ? b : 0;
  const tot = (av + bv) || 1;
  const pa = Math.round((av / tot) * 100);
  const ad = (typeof a === 'number' && a % 1) ? a.toFixed(1) : a;
  const bd = (typeof b === 'number' && b % 1) ? b.toFixed(1) : b;
  return '<div class="cmp-row"><div class="lbl">' + label + '</div><div style="text-align:right">' + ad + '</div>' +
    '<div class="bar-track"><div style="width:' + pa + '%;background:' + (hc||'var(--green)') + '"></div>' +
    '<div style="width:' + (100-pa) + '%;background:' + (ac||'var(--blue)') + '"></div></div><div>' + bd + '</div></div>';
}

function renderBox(data) {
  const el = document.getElementById('tab-box');
  if (!data) { el.innerHTML = '<p class="empty">No game data</p>'; return; }
  let html = '';
  ['home','away'].forEach(team => {
    const stats = computeStats(data, team, periodFilter);
    const t = teamTotals(stats);
    let rows = '';
    stats.forEach(p => {
      if (p.fga+p.fta+p.reb+p.ast+p.stl+p.blk+p.to+p.pf===0 && p.pts===0) return;
      const cls = p.pf >= 5 ? 'foul-out' : (p.pf === 4 ? 'foul-warn' : '');
      rows += '<tr class="' + cls + '"><td class="player">#' + p.number + ' ' + p.name + (p.pf>=5?' OUT':'') + '</td>' +
        '<td>'+p.pts+'</td><td>'+p.fgm+'-'+p.fga+'</td><td>'+p.tpm+'-'+p.tpa+'</td><td>'+p.ftm+'-'+p.fta+'</td>' +
        '<td>'+p.oreb+'</td><td>'+p.dreb+'</td><td>'+p.reb+'</td><td>'+p.ast+'</td><td>'+p.stl+'</td><td>'+p.blk+'</td><td>'+p.to+'</td><td>'+p.pf+'</td></tr>';
    });
    html += '<div class="card"><div class="team-label">' + data[team].name +
      '<span style="margin-left:auto">' + t.pts + ' PTS</span></div>' +
      '<table class="box"><thead><tr><th class="player">Player</th><th>PTS</th><th>FG</th><th>3PT</th><th>FT</th>' +
      '<th>OR</th><th>DR</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>TO</th><th>PF</th></tr></thead><tbody>' + rows +
      '<tr class="totals"><td class="player">TOTALS</td><td>'+t.pts+'</td><td>'+t.fgm+'-'+t.fga+'</td><td>'+t.tpm+'-'+t.tpa+'</td><td>'+t.ftm+'-'+t.fta+
      '</td><td>'+t.oreb+'</td><td>'+t.dreb+'</td><td>'+t.reb+'</td><td>'+t.ast+'</td><td>'+t.stl+'</td><td>'+t.blk+'</td><td>'+t.to+'</td><td>'+t.pf+'</td></tr></tbody></table>' +
      '<div class="pct-line">FG '+pct(t.fgPct)+' · 3PT '+pct(t.tpPct)+' · FT '+pct(t.ftPct)+' · eFG '+pct(t.efg)+' · TS '+pct(t.ts)+'</div></div>';
  });
  el.innerHTML = html;
}

function renderTeam(data) {
  const el = document.getElementById('tab-team');
  if (!data) { el.innerHTML = '<p class="empty">No data</p>'; return; }
  const hs = teamTotals(computeStats(data,'home', periodFilter));
  const as = teamTotals(computeStats(data,'away', periodFilter));
  const hc = data.home.color || '#166534';
  const ac = data.away.color || '#1e3a8a';
  el.innerHTML = '<div class="card"><h3>Team Comparison</h3>' +
    '<div style="display:flex;justify-content:space-between;font-size:.8rem;font-weight:700;margin-bottom:.5rem">' +
    '<span style="color:'+hc+'">'+data.home.name+'</span><span style="color:'+ac+'">'+data.away.name+'</span></div>' +
    cmpBar('Points', hs.pts, as.pts, hc, ac) +
    cmpBar('FG%', +hs.fgPct.toFixed(1), +as.fgPct.toFixed(1), hc, ac) +
    cmpBar('3PT%', +hs.tpPct.toFixed(1), +as.tpPct.toFixed(1), hc, ac) +
    cmpBar('FT%', +hs.ftPct.toFixed(1), +as.ftPct.toFixed(1), hc, ac) +
    cmpBar('eFG%', +hs.efg.toFixed(1), +as.efg.toFixed(1), hc, ac) +
    cmpBar('TS%', +hs.ts.toFixed(1), +as.ts.toFixed(1), hc, ac) +
    cmpBar('Off Reb', hs.oreb, as.oreb, hc, ac) +
    cmpBar('Def Reb', hs.dreb, as.dreb, hc, ac) +
    cmpBar('Total Reb', hs.reb, as.reb, hc, ac) +
    cmpBar('Assists', hs.ast, as.ast, hc, ac) +
    cmpBar('Steals', hs.stl, as.stl, hc, ac) +
    cmpBar('Blocks', hs.blk, as.blk, hc, ac) +
    cmpBar('Turnovers', hs.to, as.to, hc, ac) +
    cmpBar('Fouls', hs.pf, as.pf, hc, ac) +
    '</div><div class="card"><h3>Shooting Detail</h3><table class="box"><thead><tr><th></th><th>'+data.home.name+'</th><th>'+data.away.name+'</th></tr></thead><tbody>' +
    '<tr><td class="player">FG</td><td>'+hs.fgm+'-'+hs.fga+' ('+pct(hs.fgPct)+')</td><td>'+as.fgm+'-'+as.fga+' ('+pct(as.fgPct)+')</td></tr>' +
    '<tr><td class="player">3PT</td><td>'+hs.tpm+'-'+hs.tpa+' ('+pct(hs.tpPct)+')</td><td>'+as.tpm+'-'+as.tpa+' ('+pct(as.tpPct)+')</td></tr>' +
    '<tr><td class="player">FT</td><td>'+hs.ftm+'-'+hs.fta+' ('+pct(hs.ftPct)+')</td><td>'+as.ftm+'-'+as.fta+' ('+pct(as.ftPct)+')</td></tr>' +
    '<tr><td class="player">2PT</td><td>'+(hs.fgm-hs.tpm)+'-'+(hs.fga-hs.tpa)+'</td><td>'+(as.fgm-as.tpm)+'-'+(as.fga-as.tpa)+'</td></tr>' +
    '<tr><td class="player">Paint pts (est)</td><td>'+((hs.fgm-hs.tpm)*2)+'</td><td>'+((as.fgm-as.tpm)*2)+'</td></tr>' +
    '</tbody></table></div>';
}

function renderPbp(data) {
  const el = document.getElementById('tab-pbp');
  if (!data || !data.events || !data.events.length) {
    el.innerHTML = '<div class="card"><p class="empty">No plays yet</p></div>'; return;
  }
  const list = eventsInPeriod(data.events, periodFilter).slice().reverse();
  el.innerHTML = '<div class="card"><h3>Play-by-Play</h3>' + list.map(ev => {
    const who = ((data[ev.team]||{}).name||ev.team) + ' #' + ev.player;
    let desc = '';
    if (ev.type === 'shot') {
      const kind = ev.isThree ? '3PT' : '2PT';
      desc = ev.made ? who + ' makes ' + kind + (ev.assist!=null?' (AST #'+ev.assist+')':'') :
        who + ' misses ' + kind + (ev.rebPlayer!=null?' — REB #'+ev.rebPlayer:'');
    } else if (ev.type === 'ft') desc = who + (ev.made?' makes':' misses') + ' FT';
    else if (ev.type === 'to') desc = who + ' turnover';
    else if (ev.type === 'stl') desc = who + ' steal';
    else if (ev.type === 'blk') desc = who + ' block';
    else if (ev.type === 'pf') desc = who + ' personal foul';
    else if (ev.type === 'timeout') desc = data[ev.team].name + ' ' + (ev.timeoutType==='full'?'Full':'30s') + ' timeout';
    else if (ev.type === 'sub') desc = 'SUB ' + data[ev.team].name + ': #' + ev.player + ' OUT → #' + ev.subIn + ' IN';
    else desc = who + ' ' + ev.type;
    const scoring = (ev.type==='shot'||ev.type==='ft') && ev.made;
    return '<div class="pbp-item '+(scoring?'scoring':'')+'"><span class="q">'+(ev.quarter||'')+'</span><span class="desc">'+desc+'</span></div>';
  }).join('') + '</div>';
}

function halfCourtSVG(shots) {
  const dots = shots.map(s => {
    let { x, y } = s.location;
    if (x > 430) { x = 860 - x; y = 520 - y; }
    return '<circle cx="'+x+'" cy="'+y+'" r="7" fill="'+(s.made?'#22c55e':'#ef4444')+'" stroke="#fff"/>';
  }).join('');
  return '<svg viewBox="0 0 440 520"><rect width="440" height="520" fill="#2d5a3d"/>' +
    '<g fill="none" stroke="#fff" stroke-width="2"><path d="M10 10H430V510H10Z"/><path d="M430 200a60 60 0 0 0 0 120"/>' +
    '<rect x="10" y="200" width="190" height="120"/><circle cx="200" cy="260" r="60"/><path d="M10 62.5H62.5A197.5 197.5 0 0 1 62.5 457.5H10"/><line x1="50" y1="230" x2="50" y2="290" stroke-width="4"/><circle cx="62.5" cy="260" r="7.5" stroke="#e85d04" stroke-width="3"/></g>' + dots + '</svg>';
}

function renderChart(data) {
  const el = document.getElementById('tab-chart');
  if (!data) { el.innerHTML = '<p class="empty">No data</p>'; return; }
  const shots = eventsInPeriod(data.events, periodFilter).filter(e => e.type==='shot' && e.location);
  const homeShots = shots.filter(s => s.team === 'home');
  const awayShots = shots.filter(s => s.team === 'away');
  const homeLeft = (data.home.direction || 'left') === 'left';
  el.innerHTML = '<div class="card"><h3>Shot Charts</h3><div class="charts">' +
    '<div class="chart-box"><h4>'+data.home.name+' ('+homeShots.length+')</h4>'+halfCourtSVG(homeShots)+'</div>' +
    '<div class="chart-box"><h4>'+data.away.name+' ('+awayShots.length+')</h4>'+halfCourtSVG(awayShots)+'</div>' +
    '</div><div class="pct-line">Green=Make Red=Miss · NFHS 19\'9" arc · 12\' lane</div></div>';
}

function renderRuns(data) {
  const el = document.getElementById('tab-runs');
  if (!data) { el.innerHTML = '<p class="empty">No data</p>'; return; }
  let runs = findRuns(data);
  if (periodFilter !== 'all') {
    runs = runs.filter(r => {
      if (periodFilter === '1H') return r.quarter==='1'||r.quarter==='2';
      if (periodFilter === '2H') return r.quarter==='3'||r.quarter==='4';
      return r.quarter === periodFilter;
    });
  }
  if (!runs.length) { el.innerHTML = '<div class="card"><p class="empty">No 6+ point runs yet</p></div>'; return; }
  el.innerHTML = '<div class="card"><h3>Scoring Runs (6+) · Most recent first</h3>' +
    runs.map(r => '<div class="run-item"><div class="run-main">'+data[r.team].name+' — '+r.pts+'-0 run</div>' +
      '<div class="run-meta">Q'+r.quarter+' · Started '+r.startH+'-'+r.startA+' · Ended '+r.endH+'-'+r.endA+'</div></div>').join('') + '</div>';
}

// ---- Scoring trends ----
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
}

function eventPoints(ev) {
  if (!ev.made || (ev.type !== 'shot' && ev.type !== 'ft')) return 0;
  return ev.type === 'ft' ? 1 : (ev.isThree ? 3 : 2);
}

// Walks the whole game so margins and leads stay correct when one period is selected
function scoringTimeline(data, period) {
  const inPeriod = new Set(eventsInPeriod(data.events, period));
  let home = 0, away = 0, leader = null;
  const t = { plays: [], start: 0, leadChanges: 0, ties: 0, maxHome: 0, maxAway: 0 };
  let started = false;
  (data.events || []).forEach(ev => {
    const pts = eventPoints(ev);
    const shown = inPeriod.has(ev);
    if (shown && !started) {
      started = true;
      t.start = home - away;
      t.maxHome = Math.max(0, t.start);
      t.maxAway = Math.max(0, -t.start);
    }
    if (!pts) return;
    if (ev.team === 'home') home += pts; else away += pts;
    const margin = home - away;
    const now = margin > 0 ? 'home' : margin < 0 ? 'away' : null;
    if (shown) {
      if (!margin) t.ties++;
      if (now && leader && now !== leader) t.leadChanges++;
      t.maxHome = Math.max(t.maxHome, margin);
      t.maxAway = Math.max(t.maxAway, -margin);
      t.plays.push({ team: ev.team, pts, quarter: ev.quarter, margin, home, away });
    }
    if (now) leader = now;
  });
  return t;
}

// How one team is doing right now
function teamForm(events, team) {
  const mine = events.filter(e => e.team === team);
  const shots = mine.filter(e => e.type === 'shot');
  const last = shots.slice(-5);
  let misses = 0;
  for (let i = shots.length - 1; i >= 0 && !shots[i].made; i--) misses++;
  const by = { two: 0, three: 0, ft: 0 };
  mine.forEach(e => {
    const p = eventPoints(e);
    if (p === 1) by.ft += 1; else if (p === 2) by.two += 2; else if (p === 3) by.three += 3;
  });
  return { lastMade: last.filter(e => e.made).length, lastTried: last.length, misses, by };
}

// Players who have made 3 or more field goals in a row
function hotShooters(data, events) {
  const streaks = {};
  events.forEach(e => {
    if (e.type !== 'shot') return;
    const key = e.team + ':' + e.player;
    streaks[key] = e.made ? (streaks[key] || 0) + 1 : 0;
  });
  return Object.keys(streaks).filter(k => streaks[k] >= 3).map(k => {
    const [team, num] = k.split(':');
    const p = (data[team].players || []).find(x => String(x.number) === num) || {};
    return { team, num, name: p.name || '', streak: streaks[k] };
  }).sort((a, b) => b.streak - a.streak);
}

function marginSVG(t, hc, ac) {
  const w = 600, h = 220, left = 34, mid = h / 2;
  const values = [t.start, ...t.plays.map(p => p.margin)];
  const max = Math.max(5, ...values.map(Math.abs));
  const x = i => left + (i / (values.length - 1)) * (w - left - 8);
  const y = m => mid - (m / max) * (mid - 18);
  let path = 'M' + x(0) + ' ' + y(values[0]);
  for (let i = 1; i < values.length; i++) path += 'H' + x(i) + 'V' + y(values[i]);
  const area = path + 'V' + mid + 'H' + x(0) + 'Z';
  let marks = '', q = null;
  t.plays.forEach((p, i) => {
    if (p.quarter === q) return;
    q = p.quarter;
    const qx = x(i);
    marks += '<line x1="' + qx + '" x2="' + qx + '" y1="10" y2="' + (h - 10) + '" stroke="#dde2e8" stroke-dasharray="3 3"/>' +
      '<text x="' + (qx + 3) + '" y="' + (h - 3) + '" font-size="10" fill="#6b7280">' + (q === 'OT' ? 'OT' : 'Q' + esc(q)) + '</text>';
  });
  const fill = (color, top) => '<clipPath id="clip-' + top + '"><rect x="0" y="' + (top === 'up' ? 0 : mid) + '" width="' + w + '" height="' + mid + '"/></clipPath>' +
    '<g clip-path="url(#clip-' + top + ')"><path d="' + area + '" fill="' + esc(color) + '" fill-opacity=".25"/>' +
    '<path d="' + path + '" fill="none" stroke="' + esc(color) + '" stroke-width="2.5"/></g>';
  const label = (m, text) => '<text x="' + (left - 6) + '" y="' + (y(m) + 3) + '" text-anchor="end" font-size="10" fill="#6b7280">' + text + '</text>';
  return '<svg class="margin-chart" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Score margin after each basket">' +
    marks + '<line x1="' + left + '" x2="' + (w - 8) + '" y1="' + mid + '" y2="' + mid + '" stroke="#9ca3af"/>' +
    fill(hc, 'up') + fill(ac, 'down') + label(max, '+' + max) + label(0, '0') + label(-max, '+' + max) + '</svg>';
}

function renderTrends(data) {
  const el = document.getElementById('tab-trends');
  if (!data) { el.innerHTML = '<p class="empty">No data</p>'; return; }
  const t = scoringTimeline(data, periodFilter);
  const events = eventsInPeriod(data.events, periodFilter);
  if (!events.some(e => e.type === 'shot' || e.type === 'ft')) {
    el.innerHTML = '<div class="card"><p class="empty">No shots yet</p></div>'; return;
  }
  const hn = esc(data.home.name), an = esc(data.away.name);
  const hc = data.home.color || '#166534';
  const ac = data.away.color || '#1e3a8a';
  const hf = teamForm(events, 'home'), af = teamForm(events, 'away');
  const stat = (label, value) => '<div class="trend-stat"><div class="val">' + value + '</div><div class="ltitle">' + label + '</div></div>';
  const row = (label, a, b) => '<tr><td class="player">' + label + '</td><td>' + a + '</td><td>' + b + '</td></tr>';

  // Unanswered points at the end of the selection
  let run = 0, runTeam = null;
  for (let i = t.plays.length - 1; i >= 0; i--) {
    if (runTeam && t.plays[i].team !== runTeam) break;
    runTeam = t.plays[i].team;
    run += t.plays[i].pts;
  }
  const recent = t.plays.slice(-10);
  const recentPts = team => recent.filter(p => p.team === team).reduce((n, p) => n + p.pts, 0);
  const hot = hotShooters(data, events);

  el.innerHTML = '<div class="card"><h3>Lead Tracker</h3><div class="trend-stats">' +
    stat('Lead changes', t.leadChanges) + stat('Times tied', t.ties) +
    stat('Biggest lead · ' + hn, t.maxHome) + stat('Biggest lead · ' + an, t.maxAway) + '</div>' +
    (t.plays.length ? '<div class="pct-line">Above the line: ' + hn + ' leads · Below: ' + an + ' leads</div>' + marginSVG(t, hc, ac) :
      '<p class="empty">No points yet</p>') +
    '</div><div class="card"><h3>Momentum</h3><table class="box"><thead><tr><th></th><th>' + hn + '</th><th>' + an + '</th></tr></thead><tbody>' +
    row('Unanswered points', runTeam === 'home' ? run : 0, runTeam === 'away' ? run : 0) +
    row('Points, last ' + recent.length + ' scores', recentPts('home'), recentPts('away')) +
    row('FG, last 5 shots', hf.lastMade + '-' + hf.lastTried, af.lastMade + '-' + af.lastTried) +
    row('Missed FG in a row', hf.misses, af.misses) +
    '</tbody></table></div><div class="card"><h3>How They’re Scoring</h3>' +
    cmpBar('From 2s', hf.by.two, af.by.two, hc, ac) +
    cmpBar('From 3s', hf.by.three, af.by.three, hc, ac) +
    cmpBar('From FTs', hf.by.ft, af.by.ft, hc, ac) +
    '</div>' +
    (hot.length ? '<div class="card"><h3>Hot Shooters</h3>' + hot.map(p =>
      '<div class="run-item"><div class="run-main">#' + esc(p.num) + ' ' + esc(p.name) + ' — ' + p.streak + ' straight FG</div>' +
      '<div class="run-meta">' + esc(data[p.team].name) + '</div></div>').join('') + '</div>' : '');
}

function renderLeaders(data) {
  const el = document.getElementById('leaders');
  if (!data) { el.innerHTML = ''; return; }
  const all = [
    ...computeStats(data,'home', periodFilter).map(p => ({...p, team: data.home.name})),
    ...computeStats(data,'away', periodFilter).map(p => ({...p, team: data.away.name}))
  ];
  const top = (key) => all.filter(p => p[key] > 0).sort((a,b) => b[key]-a[key]).slice(0, 2);
  const block = (title, key) => {
    const rows = top(key);
    if (!rows.length) return '';
    return '<div class="leader-block"><div class="ltitle">'+title+'</div>' +
      rows.map(p => '<div class="leader-row"><div><div class="who">#'+p.number+' '+(p.name||'')+'</div><div class="sub">'+p.team+'</div></div><div class="val">'+p[key]+'</div></div>').join('') + '</div>';
  };
  el.innerHTML = block('Points','pts')+block('Rebounds','reb')+block('Assists','ast')+block('Steals','stl')+block('Blocks','blk')+block('3PM','tpm');
  const hs = teamTotals(computeStats(data,'home', periodFilter));
  const as = teamTotals(computeStats(data,'away', periodFilter));
  const hc = data.home.color || '#166534';
  const ac = data.away.color || '#1e3a8a';
  document.getElementById('cmp-mini').innerHTML =
    cmpBar('PTS', hs.pts, as.pts, hc, ac) +
    cmpBar('REB', hs.reb, as.reb, hc, ac) +
    cmpBar('AST', hs.ast, as.ast, hc, ac) +
    cmpBar('TO', hs.to, as.to, hc, ac) +
    cmpBar('FG%', +hs.fgPct.toFixed(1), +as.fgPct.toFixed(1), hc, ac) +
    cmpBar('3P%', +hs.tpPct.toFixed(1), +as.tpPct.toFixed(1), hc, ac) +
    cmpBar('FT%', +hs.ftPct.toFixed(1), +as.ftPct.toFixed(1), hc, ac);
}

function refreshHeader(data) {
  if (!data) return;
  document.getElementById('name-home').textContent = data.home.name;
  document.getElementById('name-away').textContent = data.away.name;
  const hs = teamTotals(computeStats(data,'home','all'));
  const as = teamTotals(computeStats(data,'away','all'));
  document.getElementById('score-home').textContent = hs.pts;
  document.getElementById('score-away').textContent = as.pts;
  document.getElementById('status').textContent = 'Q' + (data.currentQuarter || '1');
  const qs = quarterScores(data);
  const fill = (id, team, tot) => {
    const cells = document.querySelectorAll('#' + id + ' td');
    ['1','2','3','4','OT'].forEach((q,i) => { cells[i+1].textContent = q==='OT' ? (qs[q][team]||'—') : qs[q][team]; });
    cells[6].textContent = tot;
  };
  fill('qrow-home','home', hs.pts);
  fill('qrow-away','away', as.pts);
  document.getElementById('qcode-h').textContent = (data.home.name||'H').slice(0,3).toUpperCase();
  document.getElementById('qcode-a').textContent = (data.away.name||'A').slice(0,3).toUpperCase();
  ['home','away'].forEach(t => {
    const img = document.getElementById('logo-'+t);
    if (data[t].logo) { img.src = data[t].logo; img.style.display = 'block'; }
    else img.style.display = 'none';
  });
}

// Venue banner
let venueShown;
function renderVenue() {
  let raw = null;
  try { raw = localStorage.getItem('courtstats_venue'); } catch (e) {}
  if (raw === venueShown) return;
  venueShown = raw;
  let v = {};
  try { v = JSON.parse(raw) || {}; } catch (e) {}
  let box = document.getElementById('venue');
  if (!box) {
    box = document.createElement('div');
    box.id = 'venue';
    box.style.cssText = 'text-align:center;padding:8px';
    document.querySelector('.score-row').after(box);
  }
  box.replaceChildren();
  if (v.photo) {
    const img = document.createElement('img');
    img.src = v.photo;
    img.alt = 'Venue';
    img.style.cssText = 'max-width:100%;max-height:160px;display:block;margin:0 auto 4px';
    box.append(img);
  }
  box.append([v.name, v.location, v.weather].filter(Boolean).join(', '));
}

function refresh() {
  renderVenue();
  const data = loadState();
  refreshHeader(data);
  renderBox(data);
  renderTeam(data);
  renderPbp(data);
  renderChart(data);
  renderRuns(data);
  renderTrends(data);
  renderLeaders(data);
}

document.querySelectorAll('.nav-tabs button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-tabs button').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
  });
});
document.querySelectorAll('#period-pills button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#period-pills button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    periodFilter = btn.dataset.period;
    refresh();
  });
});

refresh();
setInterval(refresh, 2000);
