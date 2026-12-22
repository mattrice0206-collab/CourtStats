// Sends the game from the desktop app to the website
(() => {
  const bar = document.createElement('div');
  bar.style.cssText = 'padding:6px 12px;background:#14181a;color:#fff;font:14px sans-serif;display:flex;gap:8px;flex-wrap:wrap;align-items:center';
  bar.innerHTML = '<span id="cm">Not signed in: stats stay on this device</span>' +
    '<input id="ce" type="email" placeholder="Email"><input id="cp" type="password" placeholder="Password"><button id="cb" type="button">Go online</button>';
  document.body.prepend(bar);
  // Keep typing in the sign-in boxes away from the tracker's keyboard shortcuts
  bar.addEventListener('keydown', e => e.stopPropagation());
  const $ = id => bar.querySelector('#' + id);
  let pending = null, online = false, gameId = null;
  window.mrpLive = {
    endGame: () => {
      let id = gameId;
      try { id = id || JSON.parse(localStorage.getItem('mrp_live_id')).id; localStorage.removeItem('mrp_live_id'); } catch (e) {}
      gameId = pending = null;
      if (id && online) firebase.database().ref('games/' + id).remove()
        .then(() => $('cm').textContent = 'Game ended and removed from the site')
        .catch(() => $('cm').textContent = 'Could not remove the game. Use the admin page.');
      else if (id) $('cm').textContent = 'Not online: remove the game on the admin page';
    },
    sendState: d => setTimeout(() => {
      const team = t => ({ name: t.name, color: t.color, direction: t.direction,
        players: (t.players || []).map(p => ({ number: p.number, name: p.name })) });
      pending = JSON.stringify({ home: team(d.home), away: team(d.away), events: d.events, currentQuarter: d.currentQuarter });
      // Each matchup gets its own slot, so games don't overwrite each other
      const names = [d.home.name, d.away.name].join(' ');
      let last = null;
      try { last = JSON.parse(localStorage.getItem('mrp_live_id')); } catch (e) {}
      const same = last && last.names === names && Date.now() - last.at < 6 * 3600000;
      const setup = document.getElementById('setup-screen').classList.contains('active');
      if (!(d.events || []).length && setup) { pending = null; return; }
      gameId = same ? last.id : (names.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50) + '-' + Date.now().toString(36));
      try { localStorage.setItem('mrp_live_id', JSON.stringify({ names, id: gameId, at: Date.now() })); } catch (e) {}
      flush();
    }, 0)
  };
  new MutationObserver(() => {
    if (document.getElementById('setup-screen').classList.contains('active')) return;
    try { const d = JSON.parse(localStorage.getItem('courtstats_v1')); if (d) window.mrpLive.sendState(d); } catch (e) {}
  }).observe(document.getElementById('setup-screen'), { attributes: true, attributeFilter: ['class'] });
  function flush() {
    if (!online || !pending) return;
    firebase.database().ref('games/' + gameId).set({ data: pending, updated: firebase.database.ServerValue.TIMESTAMP })
      .then(() => $('cm').textContent = 'Online: sent ' + new Date().toLocaleTimeString())
      .catch(() => $('cm').textContent = 'Upload refused: this account cannot post stats');
  }
  if (!window.firebase) { $('cm').textContent = 'Offline: stats stay on this device'; $('ce').hidden = $('cp').hidden = $('cb').hidden = true; return; }
  if (!firebase.apps.length) firebase.initializeApp({ apiKey: 'AIzaSyAlZP8UFNpis8iTqcxEadxrcby7w_Q1foA', authDomain: 'courtstats-f046a.firebaseapp.com',
    databaseURL: 'https://courtstats-f046a-default-rtdb.firebaseio.com', projectId: 'courtstats-f046a' });
  $('cb').onclick = () => online ? firebase.auth().signOut()
    : firebase.auth().signInWithEmailAndPassword($('ce').value, $('cp').value).catch(() => $('cm').textContent = 'Sign-in failed');
  firebase.auth().onAuthStateChanged(u => {
    online = !!u;
    $('ce').hidden = $('cp').hidden = online;
    $('cb').textContent = online ? 'Sign out' : 'Go online';
    $('cm').textContent = online ? 'Online: your plays go to the live page' : 'Not signed in: stats stay on this device';
    flush();
  });
})();
