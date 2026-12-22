// Start menu, loading screen, venue and schedule (all saved on this computer)
(() => {
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { alert('Could not save. Storage may be full.'); return false; } };
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const id = s => document.getElementById(s);
  const inGame = () => !id('setup-screen').classList.contains('active');

  // Venue section on the setup screen
  const fields = ['name', 'location', 'weather'];
  const labels = { name: 'Venue name', location: 'Location', weather: 'Weather' };
  let venue = read('courtstats_venue', {});
  const inputs = {};
  const preview = el('img', { alt: '' });
  const saveVenue = () => { fields.forEach(f => venue[f] = inputs[f].value.trim()); write('courtstats_venue', venue); };
  const showVenue = () => { fields.forEach(f => inputs[f].value = venue[f] || ''); preview.hidden = !venue.photo; if (venue.photo) preview.src = venue.photo; };
  fields.forEach(f => inputs[f] = el('input', { placeholder: labels[f], oninput: saveVenue }));
  const file = el('input', { type: 'file', accept: 'image/*', title: 'Venue picture' });
  file.onchange = async () => {
    if (!file.files[0]) return;
    try {
      const bmp = await createImageBitmap(file.files[0]);
      const s = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
      const c = el('canvas', { width: bmp.width * s, height: bmp.height * s });
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      venue.photo = c.toDataURL('image/jpeg', 0.75);
      saveVenue(); showVenue();
    } catch (e) { alert('That picture could not be read. Try a JPG or PNG.'); }
  };
  const actions = document.querySelector('#setup-screen .setup-actions');
  actions.before(el('div', { id: 'cs-venue' }, el('strong', { textContent: 'Venue' }), ...fields.map(f => inputs[f]), file, preview));
  showVenue();

  const sports = ['Basketball', 'Baseball', 'Softball', 'Football'];

  const bg = el('img', { className: 'cs-bg', src: '../assets/icon.png', alt: '' });
  const pic = el('img', { className: 'cs-pic', alt: '' });
  const body = el('div');
  const menu = el('div', { id: 'cs-menu' }, bg, pic,
    el('div', { className: 'cs-side' }, el('img', { src: '../assets/icon.png', alt: 'CourtStats' }), body));
  const close = () => menu.hidden = true;
  const button = (text, onclick, note) => el('button', { type: 'button', onclick, disabled: !onclick }, text, ...(note ? [el('small', { textContent: note })] : []));
  const page = (title, ...kids) => body.replaceChildren(el('h2', { textContent: title }), ...kids);
  const hover = (b, sport) => { b.onmouseenter = b.onfocus = () => { pic.src = `../assets/sports/${sport}.jpg`; pic.classList.add('on'); bg.hidden = true; }; return b; };

  function home() {
    pic.classList.remove('on'); bg.hidden = false;
    page('Select a game',
      ...(inGame() ? [button('Continue game', close)] : []),
      ...sports.map(s => hover(button(s, () => levels(s)), s)));
  }
  function levels(sport) {
    page(sport,
      button('NFHS', sport === 'Basketball' || sport === 'Baseball' ? () => games(sport) : null, sport === 'Basketball' || sport === 'Baseball' ? '' : 'coming later'),
      button('NCAA', null, 'coming later'),
      button('Back', home));
  }
  // Loading a new game never overwrites one in progress
  function open(game) {
    if (inGame()) return alert('A game is in progress. Finish it in the tracker before starting another.');
    if (game) {
      id('home-name').value = game.home; id('away-name').value = game.away;
      venue = { ...game.venue }; write('courtstats_venue', venue); showVenue();
    }
    close();
  }
  function games(sport) {
    const all = read('courtstats_schedule', []), list = all.filter(g => (g.sport || 'Basketball') === sport);
    const start = g => {
      if (sport === 'Basketball') return open(g);
      if (g) {
        if (read('courtstats_baseball', null)) return alert('A baseball game is in progress. Open it with New / continue and end it first.');
        write('courtstats_venue', g.venue); write('courtstats_prefill', { home: g.home, away: g.away });
      }
      location.href = 'baseball.html';
    };
    page(sport,
      button(sport === 'Baseball' ? 'New / continue game' : 'New game', () => start()),
      button('Schedule a game', () => schedule(sport)),
      ...list.flatMap(g => [
        button(`${g.away} at ${g.home}`, () => start(g), `${g.date} ${g.time}`),
        button('Remove', () => { write('courtstats_schedule', all.filter(x => x.id !== g.id)); games(sport); }, `${g.away} at ${g.home}`)
      ]),
      button('Back', () => levels(sport)));
  }
  function schedule(sport) {
    const f = {};
    const make = (k, placeholder, type = 'text') => f[k] = el('input', { type, placeholder, title: placeholder });
    page('Schedule a game',
      make('date', 'Date', 'date'), make('time', 'Time', 'time'), make('home', 'Home team'), make('away', 'Away team'),
      make('name', 'Venue name'), make('location', 'Location'),
      button('Save game', () => {
        const v = k => f[k].value.trim();
        if (!v('date') || !v('home') || !v('away')) return alert('Add a date and both teams.');
        // Reuse the picture if this is the venue set up now
        const photo = v('name') && v('name') === venue.name ? venue.photo : undefined;
        const list = read('courtstats_schedule', []);
        list.push({ sport, id: Date.now(), date: v('date'), time: v('time'), home: v('home'), away: v('away'), venue: { name: v('name'), location: v('location'), photo } });
        list.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
        if (write('courtstats_schedule', list)) games(sport);
      }),
      button('Back', () => games(sport)));
  }

  document.body.append(menu, el('button', { id: 'cs-open', type: 'button', textContent: 'Menu', onclick: () => { home(); menu.hidden = false; } }));
  // Keep tracker shortcuts quiet while the menu is up
  window.addEventListener('keydown', e => { if (!menu.hidden) e.stopPropagation(); }, true);

  const loading = el('div', { id: 'cs-load' }, el('img', { src: '../assets/icon.png', alt: '' }), el('i'), 'Lacing up…');
  document.body.append(loading);
  setTimeout(() => { home(); loading.style.opacity = 0; setTimeout(() => loading.remove(), 400); }, 1500);
})();
