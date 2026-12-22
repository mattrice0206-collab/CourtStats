const viewer = location.hash === '#stats';
let view = viewer ? 'Box score' : 'Score', filter = {};
const readVenue = () => { try { return JSON.parse(localStorage.getItem('courtstats_venue')) || {}; } catch (e) { return {}; } };
const node = (tag, text = '') => Object.assign(document.createElement(tag), { textContent: text });
const HITS = ['Single', 'Double', 'Triple', 'Home run'];
const ABS = [...HITS, 'Flyout', 'Lineout', 'Pop-up', 'Groundout', "Fielder's choice", 'Double play', 'Error', 'K'];

function table(head, rows) {
  const t = node('table');
  [head, ...rows].forEach((r, i) => { const tr = node('tr'); r.forEach(c => tr.append(node(i ? 'td' : 'th', c))); t.append(tr); });
  return t;
}
function bat(t, i) {
  const mine = S.log.filter(e => e.half === t && (!filter.throws || e.throws === filter.throws));
  const own = mine.filter(e => e.bat === i && !e.run), n = (...r) => own.filter(e => r.includes(e.result)).length;
  return [n(...ABS), mine.filter(e => e.run && e.bat === i).length, n(...HITS), mine.filter(e => e.run && e.by === i).length, n('Double'), n('Triple'), n('Home run'), n('Walk'), n('K'), n('Stolen base'),
    `${own.filter(e => e.risp && HITS.includes(e.result)).length}-${own.filter(e => e.risp && ABS.includes(e.result)).length}`];
}
function arm(t, i) {
  const side = e => !filter.side || e.side === filter.side;
  const own = S.log.filter(e => e.half !== t && e.pit === i && side(e)), n = (...r) => own.filter(e => !e.run && r.includes(e.result)).length;
  const thrown = S.pitches.filter(p => p.team === t && p.pit === i && side(p));
  const outs = (S.ip || {})[t + ':' + i] || 0;
  return [filter.side ? '-' : `${Math.floor(outs / 3)}.${outs % 3}`, n(...HITS), own.filter(e => e.run).length, own.filter(e => e.run && e.earned).length, n('Walk'), n('K'), n('Hit by pitch'), thrown.length, thrown.filter(p => !['Ball', 'Hit batter'].includes(p.result)).length];
}
function picker(key, label, options) {
  const s = node('select');
  [['', label], ...options].forEach(([v, text]) => s.append(Object.assign(node('option', text), { value: v })));
  s.value = filter[key] || '';
  s.onchange = () => { filter[key] = s.value; if (key === 'team') filter.bat = filter.pit = ''; extras(); };
  return s;
}
const hands = [['R', 'Right'], ['L', 'Left']];

function boxScore(box) {
  box.append(picker('throws', 'Batters vs any pitcher', hands.map(([v, t]) => [v, `Batters vs ${t}-handed`])), picker('side', 'Pitchers vs any batter', hands.map(([v, t]) => [v, `Pitchers vs ${t}-handed`])));
  S.teams.forEach((t, k) => {
    const used = [...new Set([...t.lineup, ...(t.gone || [])])];
    const pitched = [...new Set([...S.pitches.filter(p => p.team === k).map(p => p.pit), t.pitcher])];
    box.append(node('h3', `${t.name} (left on base: ${(S.lob || [0, 0])[k]})`),
      table(['Batting', 'AB', 'R', 'H', 'RBI', '2B', '3B', 'HR', 'BB', 'K', 'SB', 'RISP'], used.map(i => [label(k, i), ...bat(k, i)])),
      table(['Pitching', 'IP', 'H', 'R', 'ER', 'BB', 'K', 'HBP', 'Pitches', 'Strikes'], pitched.map(i => [label(k, i), ...arm(k, i)])));
    const men = {}, add = (who, k) => (men[who] ||= [0, 0, 0])[k]++;
    S.log.filter(e => e.half !== k).forEach(e => { (e.po || []).forEach(w => add(w, 0)); (e.a || []).forEach(w => add(w, 1)); });
    S.errorList.filter(e => e.team === k && e.who).forEach(e => add(e.who, 2));
    box.append(table(['Fielding', 'PO', 'A', 'E'], Object.entries(men).map(([w, v]) => [w, ...v])));
  });
}
function pitchChart(box) {
  const list = (key, f) => [...new Set(S.pitches.map(f).filter(v => v !== '' && v !== undefined))].map(v => [String(v), String(v)]);
  const who = x => `${S.teams[x.team].players[x.pit].name}`, hitter = x => S.teams[1 - x.team].players[x.bat].name;
  box.append(picker('pitcher', 'Any pitcher', list('p', who)), picker('hitter', 'Any batter', list('b', hitter)), picker('type', 'Any type', list('t', x => x.type)), picker('strikes', 'Any count', ['0', '1', '2'].map(v => [v, `${v} strikes`])), picker('side', 'Either batter side', hands), picker('inn', 'Any inning', list('i', x => x.inn)));
  const shown = S.pitches.filter(x => x.loc && (!filter.pitcher || who(x) === filter.pitcher) && (!filter.hitter || hitter(x) === filter.hitter) && (!filter.type || x.type === filter.type) && (!filter.strikes || String(x.strikes) === filter.strikes) && (!filter.side || x.side === filter.side) && (!filter.inn || String(x.inn) === filter.inn));
  const count = loc => shown.filter(x => x.loc === loc).length;
  const speeds = shown.map(x => +x.speed).filter(Boolean);
  box.append(node('p', `${shown.length} pitches with a location${speeds.length ? `, average ${(speeds.reduce((a, b) => a + b) / speeds.length).toFixed(1)} mph, top ${Math.max(...speeds)}` : ''}. In and away are from the batter's side.`),
    table(['', 'In', 'Middle', 'Away'], ['Up', 'Middle', 'Low'].map(r => [r, ...['in', 'middle', 'away'].map(c => count(r === 'Middle' && c === 'middle' ? 'Middle' : `${r} ${c}`))])),
    table(['Out of zone', 'High', 'Low', 'Inside', 'Outside'], [['Pitches', ...['high', 'low', 'inside', 'outside'].map(c => count('Out of zone ' + c))]]));
}
let copies = 0;
function fieldCopy() {
  const n = ++copies;
  const svg = $('field').cloneNode(true);
  svg.removeAttribute('id'); svg.removeAttribute('class');
  svg.querySelector('#bases').remove(); svg.querySelector('#names').remove();
  // The tracker's field is hidden here, so the copy needs its own pattern and clip ids
  svg.innerHTML = svg.innerHTML.replace(/(id="|url\(["']?#|url\(&quot;#)(mow|fair)/g, `$1$2-${n}`);
  return svg;
}
function hitMap(box) {
  const same = a => [...new Set(S.log.filter(e => e.x !== undefined).map(e => e[a]).filter(Boolean))].map(v => [v, v]);
  box.append(picker('side', 'Either batter side', hands), picker('throws', 'Either throwing arm', hands), picker('result', 'Any result', same('result')), picker('ball', 'Any ball type', same('ball')), picker('inn', 'Any inning', same('inn').map(([v]) => [String(v), 'Inning ' + v])));
  const colors = { Single: '#fff', Double: '#38bdf8', Triple: '#c084fc', 'Home run': '#facc15', Error: '#fb923c' };
  const codes = { Single: '1B', Double: '2B', Triple: '3B', 'Home run': 'HR', Flyout: 'FO', Lineout: 'LO', 'Pop-up': 'PO', Groundout: 'GO', "Fielder's choice": 'FC', 'Double play': 'DP', 'Sac bunt': 'SAC', 'Sac fly': 'SF', Error: 'E' };
  const pair = node('div'); pair.className = 'two maps';
  S.teams.forEach((t, k) => {
    const shown = S.log.filter(e => e.x !== undefined && e.half === k && ['side', 'throws', 'result', 'ball', 'inn'].every(f => !filter[f] || String(e[f]) === filter[f]));
    const svg = fieldCopy();
    shown.forEach(e => {
      const color = colors[e.result] || '#ef4444';
      const add = (tag, attrs, text) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.entries(attrs).forEach(a => el.setAttribute(...a));
        if (text) el.textContent = text;
        svg.append(el);
      };
      // Track from home plate: dashed = grounder, straight = line drive, arc = in the air (pop-ups arc highest)
      const lift = e.result === 'Pop-up' ? 80 : e.ball === 'Fly ball' || e.result === 'Home run' ? 40 : 0;
      // Bow the arc out to the side of the straight line so it reads as a ball in the air
      const dx = e.x - 150, dy = e.y - 240, bow = Math.min(lift, Math.hypot(dx, dy) * 0.35) * (dx < 0 ? 1 : -1) / (Math.hypot(dx, dy) || 1);
      add('path', { d: `M150 240 Q${150 + dx / 2 + dy * bow} ${240 + dy / 2 - dx * bow} ${e.x} ${e.y}`, fill: 'none', stroke: color, 'stroke-width': 2, ...(e.ball === 'Ground ball' ? { 'stroke-dasharray': '6 4' } : {}) });
      add('circle', { cx: e.x, cy: e.y, r: 4, fill: color, stroke: '#000' });
      add('text', { x: e.x, y: e.y - 7, fill: '#fff', stroke: '#000', 'stroke-width': 2.5, 'paint-order': 'stroke', 'font-size': 9, 'font-weight': 700, 'text-anchor': 'middle' }, codes[e.result] || e.result);
    });
    const col = node('div'); col.append(node('h3', `${t.name}: ${shown.length} balls in play`), svg); pair.append(col);
  });
  box.append(pair, node('p', 'Dashed line: ground ball. Straight line: line drive. Arc: in the air. White single, blue double, purple triple, yellow home run, orange error, red out. FO flyout, PO pop-out, LO lineout, GO groundout, FC fielder’s choice, DP double play, SAC sac bunt, SF sac fly.'));
}

// Print view of the box score and both maps. Choose "Save as PDF" in the print window.
function savePDF() {
  const old = filter; filter = {};
  const out = node('div'); out.id = 'print';
  out.append(node('h1', `${S.teams[0].name} at ${S.teams[1].name}`), node('p', $('venue').textContent), $('line').cloneNode(true));
  boxScore(out); hitMap(out);
  out.querySelectorAll('select').forEach(e => e.remove());
  filter = old;
  document.getElementById('print')?.remove();
  document.body.append(out);
  window.print();
}

function extras() {
  $('tabs').replaceChildren(...(S ? ['Score', 'Box score', 'Hitting map', 'Pitch chart'].slice(viewer ? 1 : 0) : []).map(v => Object.assign(node('button', v), { className: v === view ? 'on' : '', onclick: () => { view = v; filter = {}; extras(); } })), ...(S ? [Object.assign(node('button', 'Save PDF'), { onclick: savePDF })] : []));
  document.body.classList.toggle('viewer', viewer);
  if (!S) return;
  const v = S.venue || {}, img = v.photo ? Object.assign(node('img'), { src: v.photo, alt: 'Venue' }) : '';
  $('venue').replaceChildren(img, [v.name, v.location, v.weather].filter(Boolean).join(', '));
  $('playview').hidden = $('now').hidden = view !== 'Score';
  $('statview').hidden = view === 'Score';
  $('statview').replaceChildren();
  if (view === 'Box score') boxScore($('statview'));
  if (view === 'Hitting map') hitMap($('statview'));
  if (view === 'Pitch chart') pitchChart($('statview'));
  $('lights').replaceChildren(...[['Ball', S.balls, 3], ['Strike', S.strikes, 2], ['Out', S.outs, 2]].map(([name, n, max]) => {
    const d = node('div', name);
    for (let i = 0; i < max; i++) d.append(Object.assign(node('i'), { className: i < n ? 'lit' : '' }));
    return d;
  }));
  const spots = [[150, 167], [150, 258], [228, 160], [190, 130], [72, 160], [110, 130], [68, 82], [150, 45], [232, 82]];
  $('names').replaceChildren(...spots.map(([x, y], i) => {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    Object.entries({ x, y, fill: '#fff', 'font-size': 9, 'text-anchor': 'middle' }).forEach(a => t.setAttribute(...a));
    t.textContent = `${i + 1} ${fielder(i + 1).split(' ').pop()}`;
    return t;
  }));
  const [ab, , h] = bat(bt(), batter());
  $('now').append(` | Today: ${h} for ${ab}`);
}
