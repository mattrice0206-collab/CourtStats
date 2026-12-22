const $ = id => document.getElementById(id);
const KEY = 'courtstats_baseball';
const POS = ['', 'P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
const BASE = ['1st', '2nd', '3rd'];
let S = null, undo = [], busy = false, spot = null;

function parse(text) {
  const errors = [], used = {};
  const players = text.split('\n').filter(l => l.trim()).map((l, i) => {
    let [num = '', name = '', bats = '', throws = '', pos = ''] = l.split(',').map(x => x.trim().toUpperCase() === x.trim() ? x.trim() : x.trim());
    bats = bats.toUpperCase(); throws = throws.toUpperCase(); pos = pos.toUpperCase();
    const pdh = pos === 'P/DH';
    if (pdh) pos = 'P';
    const p = pos === '' ? '' : pos === 'DH' ? 'DH' : POS.indexOf(pos) > 0 ? POS.indexOf(pos) : /^[1-9]$/.test(pos) ? +pos : null;
    if (!num || !name || !['', 'R', 'L', 'S'].includes(bats) || !['', 'R', 'L'].includes(throws) || p === null) errors.push('Check line ' + (i + 1));
    if (i < 10 && p) { if (used[p]) errors.push('Two players at ' + pos); used[p] = true; }
    return { num, name, bats, throws, pos: p, pdh };
  });
  const dh = players.some(p => p.pos === 'DH');
  const lineup = players.map((p, i) => i).filter(i => !(dh && players[i].pos === 1)).slice(0, 9);
  const pitcher = players.findIndex(p => p.pos === 1);
  if (pitcher < 0) errors.push('No pitcher (position 1)');
  return { players, lineup, pitcher, errors };
}

const bt = () => S.half, ft = () => 1 - S.half;
const label = (t, i) => `#${S.teams[t].players[i].num} ${S.teams[t].players[i].name}`;
const batter = () => S.teams[bt()].lineup[S.bat[bt()] % S.teams[bt()].lineup.length];
const pitcher = () => S.teams[ft()].pitcher;
const fielder = n => { const p = S.teams[ft()].players.find((x, i) => x.pos === n && (n !== 1 || i === pitcher())); return n === 1 ? S.teams[ft()].players[pitcher()].name : p ? p.name : POS[n]; };

// Choice box. Cancel throws, which rolls the whole play back
function ask(title, options) {
  return new Promise((res, rej) => {
    const d = $('dlg');
    const h = document.createElement('h3'); h.textContent = title; d.replaceChildren(h);
    [...options, ['Cancel', null]].forEach(([text, value]) => {
      const b = document.createElement('button'); b.textContent = text;
      b.onclick = () => { d.close(); value === null ? rej('cancel') : res(value); };
      d.append(b);
    });
    d.oncancel = () => rej('cancel');
    d.showModal();
  });
}
async function play(fn) {
  if (busy) return;
  busy = true; rbi = null;
  const before = JSON.stringify(S);
  try { await fn(); undo.push(before); if (undo.length > 300) undo.shift(); }
  catch (e) { S = JSON.parse(before); if (e !== 'cancel') alert(e.message || e); }
  busy = false; spot = null; render();
}
const note = (text, extra = {}) => S.log.push({ inn: S.inn, half: S.half, text, risp: !!(S.bases[1] || S.bases[2]), side: side(), throws: S.teams[ft()].players[pitcher()].throws, ...extra });
let rbi = null;
function addOut() { S.outs++; const k = ft() + ':' + pitcher(); (S.ip ||= {})[k] = (S.ip[k] || 0) + 1; }
const fielders = () => POS.slice(1).map((p, i) => [`${i + 1} ${p}`, i + 1]);

async function newError() {
  const n = await ask('Error on who?', fielders());
  S.errors[ft()]++;
  const text = `E${n} ${fielder(n)}`;
  S.errorList.push({ team: ft(), text: `${text}, inning ${S.inn}`, who: fielder(n) });
  return text;
}
async function run(r) {
  S.runs[bt()][S.inn - 1]++;
  const who = label(bt(), r.i), p = label(ft(), r.resp);
  const earned = await ask(`${who} scored. Charged to ${p}. Earned?`, [['Earned', 'earned'], ['Unearned', 'unearned']]);
  let why = '';
  if (earned === 'unearned') {
    why = await ask('Why unearned?', [...S.errorList.filter(e => e.team === ft()).map(e => [e.text, e.text]), ['New error', 'new'], ['Passed ball', 'Passed ball'], ['Other', 'Other']]);
    if (why === 'new') why = await newError();
  }
  note(`${who} scores (${earned}${why && ', ' + why})`, { run: true, earned: earned === 'earned', pit: r.resp, bat: r.i, by: rbi });
}

// Ask where each runner ended up, lead runner first
async function moveRunners(batterOut, credit) {
  const old = S.bases.slice(), next = [null, null, null], scored = [], outResp = [];
  let limit = 3;
  if (S.outs < 3) for (let b = 2; b >= 0; b--) {
    const r = old[b]; if (!r) continue;
    const opts = [];
    for (let i = b; i < limit; i++) opts.push([BASE[i], i]);
    opts.push(['Scored', 3], ['Out', -1]);
    const to = await ask(`Where did ${label(bt(), r.i)} (on ${BASE[b]}) end up?`, opts);
    if (to === 3) scored.push(r);
    else if (to === -1) {
      if (credit) note(`${label(bt(), r.i)} out on the bases`, await throwsFor(label(bt(), r.i)));
      addOut(); outResp.push(r.resp);
    }
    else { next[to] = r; limit = to; }
  }
  S.bases = next;
  if (scored.length && S.outs >= 3 && !(batterOut && S.outs === 3) && !(await ask('Did the run count before the third out?', [['Yes', 'y'], ['No', 'n']]) === 'y')) scored.length = 0;
  for (const r of scored) await run(r);
  return outResp;
}

async function throwsFor(who) {
  const chain = [await ask(`${who} out. Who started the play?`, fielders())];
  for (;;) {
    const t = await ask(`Threw to? (${chain.join('-')})`, [...fielders(), ['Done', 'done']]);
    if (t === 'done') break;
    chain.push(t);
  }
  const names = chain.map(fielder);
  return { po: names.slice(-1), a: names.slice(0, -1) };
}
function endBatter() { S.bat[bt()]++; S.balls = S.strikes = 0; S.side = ''; }
function checkInning() {
  if (S.outs < 3) return;
  (S.lob ||= [0, 0])[S.half] += S.bases.filter(Boolean).length;
  S.outs = 0; S.balls = S.strikes = 0; S.bases = [null, null, null]; S.side = '';
  if (S.half) { S.inn++; S.runs[0].push(0); S.runs[1].push(0); }
  S.half = 1 - S.half;
}
const runner = () => ({ i: batter(), resp: pitcher() });

async function walk(kind) {
  rbi = batter();
  note(`${label(bt(), batter())}: ${kind}`, { result: kind, bat: batter(), pit: pitcher() });
  let carry = runner(), b = 0;
  while (carry && b < 3) { const hold = S.bases[b]; S.bases[b++] = carry; carry = hold; }
  if (carry) await run(carry);
  endBatter();
}
function strikeout() {
  note(`${label(bt(), batter())} strikes out`, { result: 'K', bat: batter(), pit: pitcher(), po: [fielder(2)] });
  addOut(); endBatter();
}

function addPitch(result) {
  const id = ft() + ':' + pitcher();
  S.count[id] = (S.count[id] || 0) + 1;
  const d = S.detail ? { type: $('ptype').value, speed: $('speed').value, loc: $('ploc').value } : {};
  S.pitches.push({ inn: S.inn, result, pit: pitcher(), team: ft(), bat: batter(), balls: S.balls, strikes: S.strikes, side: side(), ...d });
  $('ptype').value = $('speed').value = $('ploc').value = '';
}
const PITCH = {
  b: ['Ball', async () => { if (++S.balls === 4) await walk('Walk'); }],
  c: ['Called strike', () => { if (++S.strikes === 3) strikeout(); }],
  s: ['Swinging strike', () => { if (++S.strikes === 3) strikeout(); }],
  f: ['Foul', () => { if (S.strikes < 2) S.strikes++; }],
  h: ['Hit batter', () => walk('Hit by pitch')],
  d: ['Dropped 3rd, safe', async () => { await moveRunners(false); if (S.bases[0]) throw new Error('1st base is taken, so the batter is out.'); S.bases[0] = runner(); note(`${label(bt(), batter())} strikes out, reaches on dropped third`, { result: 'K', bat: batter(), pit: pitcher() }); endBatter(); }]
};
const pitch = k => play(async () => { addPitch(PITCH[k][0]); await PITCH[k][1](); checkInning(); });

async function inPlay(x, y) {
  addPitch('In play');
  const who = batter(), hitter = label(bt(), who);
  let n = await ask('Who fielded it?', [...fielders(), ['Home run', 'hr']]);
  const result = n === 'hr' ? 'Home run' : await ask('What happened?', ['Flyout', 'Lineout', 'Pop-up', 'Groundout', "Fielder's choice", 'Double play', 'Sac bunt', 'Sac fly', 'Single', 'Double', 'Triple', 'Error'].map(r => [r, r]));
  const hit = { Single: 0, Double: 1, Triple: 2 }[result];
  let ball = { Flyout: 'Fly ball', Lineout: 'Line drive', 'Pop-up': 'Fly ball', Groundout: 'Ground ball', 'Sac bunt': 'Ground ball', 'Sac fly': 'Fly ball', 'Home run': '' }[result];
  if (ball === undefined) ball = await ask('Ball type?', ['Ground ball', 'Line drive', 'Fly ball'].map(r => [r, r]));
  const chain = n === 'hr' ? [] : [n];
  if (['Groundout', "Fielder's choice", 'Double play', 'Sac bunt'].includes(result)) {
    for (;;) {
      const t = await ask(`Threw to? (${chain.join('-')})`, [...fielders(), ['Done', 'done']]);
      if (t === 'done') break;
      chain.push(t);
    }
  }
  const names = chain.map(fielder);
  const po = ['Flyout', 'Lineout', 'Pop-up', 'Sac fly'].includes(result) ? names.slice(0, 1) : result === 'Double play' ? (names.length > 1 ? names.slice(1) : names) : ['Groundout', "Fielder's choice", 'Sac bunt'].includes(result) ? names.slice(-1) : [];
  const a = ['Groundout', "Fielder's choice", 'Double play', 'Sac bunt'].includes(result) ? names.slice(0, -1) : [];
  note(`${hitter}: ${result}${chain.length ? ' ' + chain.join('-') : ''}`, { result, ball, po, a, x, y, bat: who, pit: pitcher(), side: side(), throws: S.teams[ft()].players[pitcher()].throws });
  const me = runner();
  rbi = ['Error', 'Double play'].includes(result) ? null : who;
  if (result === 'Home run') {
    S.hits[bt()]++;
    for (const r of [...S.bases.filter(Boolean).reverse(), me]) await run(r);
    S.bases = [null, null, null];
  } else if (hit !== undefined) {
    S.hits[bt()]++;
    // Runners can't finish behind the batter
    await moveRunners(false, true);
    if (S.outs < 3) {
      if (S.bases[hit]) throw new Error('A runner is already on that base. Enter the play again.');
      S.bases[hit] = me;
    }
  } else if (result === 'Error' || result === "Fielder's choice") {
    if (result === 'Error') { S.errors[ft()]++; S.errorList.push({ team: ft(), text: `E${n} ${fielder(n)}, inning ${S.inn}`, who: fielder(n) }); }
    const to = await ask(`Where did ${hitter} end up?`, [['1st', 0], ['2nd', 1], ['3rd', 2], ['Out', -1]]);
    if (to === -1) addOut();
    const outs = await moveRunners(false, result === 'Error');
    if (result === "Fielder's choice" && outs.length) me.resp = outs[0];
    if (to >= 0 && S.outs < 3) { if (S.bases[to]) throw new Error('Two runners on one base. Enter the play again.'); S.bases[to] = me; }
  } else {
    addOut();
    await moveRunners(true, ['Flyout', 'Lineout', 'Pop-up', 'Sac fly'].includes(result));
  }
  endBatter(); checkInning();
}

const tapRunner = b => play(async () => {
  const r = S.bases[b];
  const what = await ask(label(bt(), r.i), ['Courtesy runner', 'Stolen base', 'Caught stealing', 'Picked off', 'Wild pitch', 'Passed ball', 'Balk', 'Advanced', 'Put out'].map(x => [x, x]));
  if (what === 'Courtesy runner') {
    const t = S.teams[bt()], i = await ask('Who runs?', t.players.map((p, i) => [`#${p.num} ${p.name}`, i]));
    if (![1, 2].includes(t.players[r.i].pos) && !confirm('NFHS courtesy runners are only for the pitcher or catcher. Do it anyway?')) throw 'cancel';
    if (t.lineup.includes(i) && !confirm('That player is in the lineup. Do it anyway?')) throw 'cancel';
    note(`${label(bt(), i)} runs for ${label(bt(), r.i)}`); r.i = i; return;
  }
  const out = ['Caught stealing', 'Picked off', 'Put out'].includes(what);
  let to = -1;
  if (!out) {
    const opts = [];
    for (let i = b + 1; i < 3; i++) if (!S.bases[i]) opts.push([BASE[i], i]); else break;
    if (!S.bases.slice(b + 1).some(Boolean)) opts.push(['Home', 3]);
    to = await ask('To where?', opts);
  }
  S.bases[b] = null;
  note(`${label(bt(), r.i)}: ${what}`, { result: what, bat: r.i, ...(out ? await throwsFor(label(bt(), r.i)) : {}) });
  if (out) addOut(); else if (to === 3) await run(r); else S.bases[to] = r;
  checkInning();
});

const newPitcher = () => play(async () => {
  const t = S.teams[ft()];
  const i = await ask('New pitcher', t.players.map((p, i) => [`#${p.num} ${p.name}`, i]));
  const old = t.pitcher, a = t.lineup.indexOf(old), b = t.lineup.indexOf(i);
  if (i === old) throw 'cancel';
  if (a < 0 && b >= 0 && !confirm('This ends the DH for this team. Continue?')) throw 'cancel';
  if (t.players[old].pdh) t.players[old].pos = 'DH';
  else if (b >= 0) t.players[old].pos = t.players[i].pos;
  else if (a >= 0) { (t.gone ||= []).push(old); t.starters ||= [...t.lineup]; t.lineup[a] = i; }
  t.pitcher = i; t.players[i].pos = 1;
  note(`Pitching change: ${label(ft(), i)}`);
});

const substitute = () => play(async () => {
  const k = await ask('Which team?', S.teams.map((t, i) => [t.name, i])), t = S.teams[k];
  const name = i => `#${t.players[i].num} ${t.players[i].name}`;
  t.starters ||= [...t.lineup]; t.gone ||= []; t.back ||= [];
  const slot = await ask('Who comes out?', t.lineup.map((i, s) => [name(i), s])), out = t.lineup[slot];
  const i = await ask('Who goes in?', t.players.map((p, i) => [name(i), i]).filter(([, i]) => !t.lineup.includes(i)));
  let bad = '';
  if (t.gone.includes(i)) bad = !t.starters.includes(i) ? 'A substitute cannot re-enter.' : t.back.includes(i) ? 'This starter already re-entered once.' : t.starters.indexOf(i) !== slot ? 'A starter must return to the same batting spot.' : '';
  if (bad && !confirm(bad + ' Do it anyway?')) throw 'cancel';
  if (t.gone.includes(i)) t.back.push(i);
  t.gone.push(out); t.lineup[slot] = i;
  if (t.players[out].pdh && t.pitcher === out) t.players[i].pos = 'DH';
  else { t.players[i].pos = t.players[out].pos; if (t.pitcher === out) t.pitcher = i; }
  if (k === S.half) S.bases.forEach(r => { if (r && r.i === out) r.i = i; });
  note(`${t.name}: ${name(i)} in for ${name(out)}`);
});

// Lineups can be changed freely until something has been recorded
const editLineup = () => play(async () => {
  const k = await ask('Which team?', S.teams.map((t, i) => [t.name, i])), t = S.teams[k];
  const name = i => `#${t.players[i].num} ${t.players[i].name}`, all = t.players.map((p, i) => [name(i), i]);
  const slot = await ask('Change what?', [['Starting pitcher', -1], ...t.lineup.map((i, s) => [`${s + 1}. ${name(i)}`, s])]);
  const old = slot < 0 ? t.pitcher : t.lineup[slot];
  const i = await ask('Who instead?', all);
  if (i === old) return;
  const a = t.lineup.indexOf(old), b = t.lineup.indexOf(i);
  if (slot >= 0 && b >= 0) { t.lineup[slot] = i; t.lineup[b] = old; return; }
  if (a >= 0) t.lineup[a] = i;
  if (b >= 0 && a < 0) t.lineup[b] = old;
  [t.players[i].pos, t.players[old].pos] = [t.players[old].pos, t.players[i].pos];
  if (t.pitcher === old) t.pitcher = i; else if (t.pitcher === i) t.pitcher = old;
});

function side() {
  const b = S.teams[bt()].players[batter()].bats;
  if (b !== 'S') return b;
  const t = S.teams[ft()].players[pitcher()].throws;
  return S.side || (t === 'R' ? 'L' : t === 'L' ? 'R' : '');
}
function doUndo() { if (!busy && undo.length) { S = JSON.parse(undo.pop()); render(); } }

let queued = false;
// NFHS: 7 innings, extras only if tied, 10-run rule after 5 (or 4 1/2 with the home team ahead)
function status(g) {
  const sum = a => a.reduce((x, y) => x + y, 0);
  // In the top half only finished innings count. In the bottom half the home team can end it at any time.
  const away = sum(g.half ? g.runs[0] : g.runs[0].slice(0, g.inn - 1));
  const home = sum(g.half ? g.runs[1] : g.runs[1].slice(0, g.inn - 1));
  const done = g.half ? g.inn >= 5 : g.inn > 5;
  if (done && (g.half ? home - away : Math.abs(home - away)) >= 10) return 'GAME OVER: 10-run rule';
  if (g.half ? g.inn >= 7 && home > away : g.inn > 7 && home !== away) return 'GAME OVER: final';
  return g.inn > 7 ? 'Extra innings' : '';
}
function nextGame() {
  if (!confirm('Finish Game 1? Save the PDF first if you want it.')) return;
  const last = S; S = null; undo = []; queued = true;
  [0, 1].forEach(t => { $('n' + t).value = last.teams[t].name; $('r' + t).value = last.rosters[t]; });
  $('dh').checked = false; $('err').textContent = 'Game 2: check lineups and pitchers, then start.';
  render();
}

function render() {
  if (!viewer) try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  $('setup').hidden = !!S; $('game').hidden = !S;
  if (!S) return extras();
  const row = cells => { const tr = document.createElement('tr'); cells.forEach(c => { const td = document.createElement('td'); td.textContent = c; tr.append(td); }); return tr; };
  $('line').replaceChildren(row(['', ...S.runs[0].map((_, i) => i + 1), 'R', 'H', 'E']),
    ...[0, 1].map(t => row([S.teams[t].name, ...S.runs[t], S.runs[t].reduce((a, b) => a + b), S.hits[t], S.errors[t]])));
  const rule = status(S) ? ' | ' + status(S) : '';
  const p = S.teams[ft()].players[pitcher()];
  $('now').textContent = `${S.dh ? `Game ${S.dh} | ` : ''}${S.half ? 'Bottom' : 'Top'} ${S.inn} | ${S.balls}-${S.strikes}, ${S.outs} out | Batting: ${label(bt(), batter())} ${side() ? '(' + side() + ')' : ''} | Pitching: ${p.name}, ${S.count[ft() + ':' + pitcher()] || 0} pitches${rule}`;
  const at = [[215, 175], [150, 110], [85, 175]];
  $('bases').replaceChildren(...at.map(([x, y], b) => {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'), r = S.bases[b];
    g.innerHTML = `<rect x="${x - 9}" y="${y - 9}" width="18" height="18" transform="rotate(45 ${x} ${y})" fill="${r ? '#facc15' : '#fff'}"/><text x="${x}" y="${y - 16}" fill="#fff" text-anchor="middle" font-size="13"></text>`;
    if (r) { g.lastChild.textContent = '#' + S.teams[bt()].players[r.i].num; g.onclick = e => { e.stopPropagation(); if (!spot) tapRunner(b); }; }
    return g;
  }));
  $('log').replaceChildren(...S.log.slice().reverse().map(e => Object.assign(document.createElement('div'), { textContent: `${e.half ? 'B' : 'T'}${e.inn}  ${e.text}` })));
  $('detail').hidden = !S.detail;
  const btn = (text, onclick) => Object.assign(document.createElement('button'), { textContent: text, onclick });
  $('pad').replaceChildren(...Object.entries(PITCH).map(([k, v]) => btn(`${v[0]} (${k.toUpperCase()})`, () => pitch(k))),
    btn('In play (I)', startInPlay), btn('Undo (U)', doUndo), btn('New pitcher', newPitcher), btn('Substitute', substitute), ...(S.pitches.length || S.log.length ? [] : [btn('Edit lineup / pitcher', editLineup)]),
    btn('Stats window', () => window.open('baseball.html#stats')),
    btn(S.detail ? 'Detail mode' : 'Quick mode', () => { S.detail = !S.detail; render(); }),
    ...(S.teams[bt()].players[batter()].bats === 'S' ? [btn('Flip batter side', () => { S.side = side() === 'L' ? 'R' : 'L'; render(); })] : []),
    ...(S.dh === 1 ? [btn('Go to Game 2', nextGame)] : []),
    btn('End game', () => { if (confirm('Erase this game and start over?')) { S = null; undo = []; render(); } }));
  extras();
}
function startInPlay() {
  if (busy) return;
  spot = true; $('field').classList.add('pick'); $('now').textContent = 'Tap where the ball went (Esc to cancel)';
}
$('field').onclick = e => {
  if (!spot) return;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform($('field').getScreenCTM().inverse());
  spot = null; $('field').classList.remove('pick');
  play(() => inPlay(Math.round(p.x), Math.round(p.y)));
};
document.addEventListener('keydown', e => {
  if (viewer || !S || busy || e.ctrlKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { spot = null; $('field').classList.remove('pick'); render(); }
  else if (spot) return;
  else if (PITCH[k]) pitch(k); else if (k === 'i') startInPlay(); else if (k === 'u') doUndo();
});
const DEMO = [['Hawks', '2,Mason Reed,R,R,CF;7,Eli Turner,L,R,SS;11,Cody Banks,S,R,2B;24,Trent Walker,R,R,1B;5,Luke Ortiz,R,R,3B;18,Gavin Price,L,L,RF;9,Owen Clark,R,R,LF;15,Ryan Fox,R,R,C;21,Blake Hayes,R,R,P;12,Nate Cole,L,L;30,Sam Dunn,R,R'],
  ['Grizzlies', '1,Jaxon Miller,L,R,SS;4,Carter Wells,R,R,2B;10,Hunter Shaw,R,R,CF;22,Brody King,L,L,1B;8,Tanner Ross,S,R,3B;13,Caleb Ward,R,R,C;6,Drew Parker,L,R,RF;17,Kaden Brooks,R,R,LF;25,Austin Gray,R,R,DH;34,Colton Price,R,L,P;3,Micah Lane,R,R;19,Jace Ford,L,R']];
$('demo').onclick = () => DEMO.forEach(([name, list], t) => { $('n' + t).value = name; $('r' + t).value = list.replaceAll(';', '\n'); });
$('start').onclick = () => {
  const teams = [0, 1].map(t => ({ name: $('n' + t).value.trim() || (t ? 'Home' : 'Away'), ...parse($('r' + t).value) }));
  const bad = teams.flatMap(t => t.errors.map(e => `${t.name}: ${e}`));
  $('err').textContent = bad.join('. ');
  if (bad.length) return;
  S = { dh: $('dh').checked ? 1 : queued ? 2 : 0, rosters: [0, 1].map(t => $('r' + t).value), teams, inn: 1, half: 0, outs: 0, balls: 0, strikes: 0, side: '', bases: [null, null, null], bat: [0, 0], runs: [[0], [0]], hits: [0, 0], errors: [0, 0], errorList: [], log: [], pitches: [], count: {}, detail: false, venue: readVenue() };
  queued = false; undo = []; render();
};
try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
render();

// Venue (shared with the basketball setup)
let venue = readVenue();
const saveVenue = () => { try { localStorage.setItem('courtstats_venue', JSON.stringify(venue)); } catch (e) { alert('Could not save the venue.'); } };
['name', 'location', 'weather'].forEach(f => { $('v' + f).value = venue[f] || ''; $('v' + f).oninput = e => { venue[f] = e.target.value; saveVenue(); }; });
$('vphoto').onchange = async () => {
  try {
    const bmp = await createImageBitmap($('vphoto').files[0]), k = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement('canvas'), { width: bmp.width * k, height: bmp.height * k });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    venue.photo = c.toDataURL('image/jpeg', 0.75); saveVenue();
  } catch (e) { alert('That picture could not be read.'); }
};
// The stats window follows the tracker and never writes to the game
if (viewer) {
  let last = '';
  setInterval(() => { const raw = localStorage.getItem(KEY); if (raw !== last) { last = raw; S = JSON.parse(raw); $('setup').hidden = true; $('game').hidden = !S; extras(); } }, 1500);
}

// Team names from a scheduled game
try {
  const next = JSON.parse(localStorage.getItem('courtstats_prefill'));
  if (next && !S) { $('n0').value = next.away; $('n1').value = next.home; localStorage.removeItem('courtstats_prefill'); }
} catch (e) {}
