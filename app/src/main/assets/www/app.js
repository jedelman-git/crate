/* The screens. Phone features are reached with call(name, data); answers arrive in on[event]. */
(function () {
  'use strict';
  const L = window.Logic, esc = L.escapeHtml;
  const $ = id => document.getElementById(id);
  const page = $('page'), mini = $('mini'), tabs = $('tabs'), now = $('now'), sheet = $('sheet'), shade = $('shade'), letters = $('letters');

  const call = (name, data) => window.Native && window.Native.call(name, JSON.stringify(data || {}));

  // ---------- State ----------
  let phoneLists = { shared: [], files: [], picked: [] }, search = { asked: false };
  let raws = [], songs = [], byId = new Map(), stats = {};
  let user = L.normalizeUser(null), userLoaded = false;
  let app = { version: '', repo: '', phone: '', night: matchMedia('(prefers-color-scheme: dark)').matches, problem: '' };
  let allowed = null, blocked = false;
  let queue = [], play = { playing: false, id: 0, index: 0, pos: 0, dur: 0, speed: 1, repeat: 0, shuffle: false, sleepLeft: 0, sleepEnd: false }, playAt = 0;
  let update = { state: '', text: '', version: '' };
  let tab = 'library', section = 'songs', query = '', draft = '';
  const stacks = { library: [], playlists: [], search: [], app: [] }; // pages opened on top of each tab
  const scrolls = {};
  let list = null;      // the long list on the current page
  let nowOpen = false, queueOpen = false, seeking = false;
  let sheetActs = {}, sheetOpen = false;

  // ---------- Icons and sleeves ----------
  const paths = {
    library: '<path d="M4 9h16v11H4zM6 6h12M8 3h8"/>', lists: '<path d="M4 6h12M4 11h12M4 16h7"/><path class="f" d="M15 14l6 3.5-6 3.5z"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>', app: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M12 8v6M9 11h6"/>',
    more: '<g class="f" stroke="none"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></g>',
    back: '<path d="M15 5l-7 7 7 7"/>', down: '<path d="M5 9l7 7 7-7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
    play: '<path class="f" d="M8 5l11 7-11 7z"/>', pause: '<path class="f" d="M7 5h3v14H7zM14 5h3v14h-3z"/>',
    next: '<path class="f" d="M5 5l10 7-10 7z"/><path d="M19 5v14"/>', prev: '<path class="f" d="M19 5L9 12l10 7z"/><path d="M5 5v14"/>',
    shuffle: '<path d="M3 7h3c5 0 7 10 12 10h3M3 17h3c2 0 3.400-1.500 4.600-3.300M13.500 9.700C14.800 8.100 16.200 7 18 7h3M18.500 4.500L21 7l-2.500 2.500M18.500 14.500L21 17l-2.500 2.500"/>',
    repeat: '<path d="M4 12V9a3 3 0 013-3h12M16.500 3.500L19 6l-2.500 2.500M20 12v3a3 3 0 01-3 3H5M7.500 20.500L5 18l2.500-2.500"/>',
    one: '<path d="M4 12V9a3 3 0 013-3h12M16.500 3.500L19 6l-2.500 2.500M20 12v3a3 3 0 01-3 3H5M7.500 20.500L5 18l2.500-2.500"/><path d="M11 10.500l1.500-1v5"/>',
    heart: '<path d="M12 20S4 15 4 9.300A4.300 4.300 0 0112 7a4.300 4.300 0 018 2.300C20 15 12 20 12 20z"/>', loved: '<path class="f" d="M12 20S4 15 4 9.300A4.300 4.300 0 0112 7a4.300 4.300 0 018 2.300C20 15 12 20 12 20z"/>',
    speed: '<path d="M4.500 18a9 9 0 1115 0M12 14l4-5"/>', moon: '<path d="M20 14A8.500 8.500 0 0110 4a8.500 8.500 0 1010 10z"/>',
    queue: '<path d="M4 6h16M4 12h16M4 18h10"/>', grip: '<path d="M5 9h14M5 15h14"/>', check: '<path d="M5 12.500l4.500 4.500L19 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
    after: '<path d="M4 6h16M4 11h9M4 16h9"/><path d="M17 11v8M13.500 15.500L17 19l3.500-3.500"/>', artist: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 4-7 8-7s8 2 8 7"/>',
    disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.500"/>', folder: '<path d="M3 6h6l2 2h10v11H3z"/>', sort: '<path d="M7 4v16M4 17l3 3 3-3M13 6h8M13 12h6M13 18h4"/>',
    hide: '<path d="M3 3l18 18M10 6.200A9 9 0 0112 6c5 0 8 4 9 6a14 14 0 01-2.500 3.300M6 8a14 14 0 00-3 4c1 2 4 6 9 6a9 9 0 003.500-.700"/>',
    back10: '<path d="M4 5v5h5M4.500 10A8 8 0 1112 20"/><path d="M4 16l1.500-1v5M9 15.500h2v4H9z" stroke-width="1.700"/>',
    fwd10: '<path d="M20 5v5h-5M19.500 10A8 8 0 1012 20"/><path d="M14.500 16l1.500-1v5M19 15.500h2v4h-2z" stroke-width="1.700"/>'
  };
  const icon = n => '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths[n] + '</svg>';

  /* Songs without cover art get a printed-looking sleeve that is always the same for that album. */
  const inks = [['#1f4e5f', '#f2b134', '#f3e9d2'], ['#e8694a', '#2b2d42', '#f7d9a8'], ['#5fb3a8', '#16404a', '#f6efe0'], ['#e3a6b4', '#7a2740', '#fbeee6'], ['#2f3e75', '#ef8354', '#dfe7f5'], ['#d9c84a', '#24523b', '#f5f2dc'], ['#86a7d8', '#1c2b4a', '#fbe3c0'], ['#8a3b2f', '#f0c27b', '#f7ece0']];
  function cover(name) {
    let h = 7;
    for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0;
    h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d) >>> 0; h = (h ^ h >>> 13) >>> 0;
    const [a, b, c] = inks[h % inks.length], v = (h >>> 4) % 5, r = (h >>> 8) % 4 * 90, n = (h >>> 11) % 3;
    const art = [
      '<circle cx="50" cy="50" r="' + (30 + n * 5) + '" fill="' + b + '"/><path d="M0 50h100v50H0z" fill="' + c + '" opacity=".9"/>',
      '<path d="M0 0h100L0 100z" fill="' + b + '"/><circle cx="66" cy="66" r="' + (14 + n * 4) + '" fill="' + c + '"/>',
      [0, 1, 2, 3, 4].map(i => '<path d="M' + (8 + i * 18) + ' ' + (70 - ((h >>> i * 3) % 7) * 9) + 'h11V100h-11z" fill="' + (i === n ? c : b) + '"/>').join(''),
      '<path d="M0 100A100 100 0 01100 0v30A70 70 0 0030 100z" fill="' + b + '"/><path d="M48 100a52 52 0 0152-52v22a30 30 0 00-30 30z" fill="' + c + '"/>',
      '<path d="M0 0h50v50H0zM50 50h50v50H50z" fill="' + b + '"/><circle cx="75" cy="25" r="15" fill="' + c + '"/><circle cx="25" cy="75" r="15" fill="' + c + '"/>'
    ][v];
    return '<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="' + a + '" d="M0 0h100v100H0z"/><g transform="rotate(' + r + ' 50 50)">' + art + '</g></svg>';
  }
  const sleeve = (s, size) => '<span class="sleeve">' + cover(s ? s.album || s.artist || s.title : '?') +
    (s ? '<img alt="" loading="lazy" src="/art/' + s.id + '/' + s.albumId + '?s=' + (size || 160) + '">' : '') + '</span>';
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);

  // ---------- Small helpers ----------
  const btn = (act, name, label, cls, data) => '<button class="icon ' + (cls || '') + '" data-act="' + act + '" aria-label="' + esc(label) + '"' + (data || '') + '>' + icon(name) + '</button>';
  const pill = (act, name, label, cls, data) => '<button class="pill ' + (cls || '') + '" data-act="' + act + '"' + (data || '') + '>' + (name ? icon(name) : '') + esc(label) + '</button>';
  const pick = ids => ids.map(id => byId.get(id)).filter(Boolean);
  const tag = s => ({ id: s.id, title: s.title, artist: s.artist, album: s.album });
  const isFav = id => user.favs.includes(id);
  const inOrder = () => L.sortPlaylists(user.playlists, user.settings.listSort);
  /* A playlist's songs as shown. Sorting is only a view, so the original order is never lost. */
  const songsOf = p => p.sort ? pick(p.ids).sort(L.sorts[p.sort]) : pick(p.ids);
  const playlist = id => user.playlists.find(p => p.id === id);
  const position = () => Math.min(play.dur || Infinity, play.pos + (play.playing ? (performance.now() - playAt) * play.speed : 0));

  function save() {
    if (!userLoaded) return; // never write over playlists we haven't read yet
    L.reconcile(user, raws);
    call('save', user);
    shareNames();
  }
  /* Keep the names that "Hey Google" searches up to date, a moment after things settle. */
  let namesTimer, namesSent = '';
  function shareNames() {
    clearTimeout(namesTimer);
    namesTimer = setTimeout(() => {
      if (!userLoaded || !allowed || !songs.length) return;
      const own = user.playlists.map(p => ({ name: p.name, songs: songsOf(p) }));
      const index = L.voiceIndex([...new Set([...songs, ...own.flatMap(l => l.songs)])], [...own, ...L.smartLists(songs, stats, user.favs)]), text = JSON.stringify(index);
      if (text !== namesSent) { namesSent = text; call('voice', index); }
    }, 1500);
  }
  let toastTimer;
  function toast(text) {
    const t = $('toast');
    t.textContent = text; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function playSongs(from, index, shuffle) {
    if (from.length) call('play', { songs: from.map(tag), index, shuffle: !!shuffle });
  }

  // ---------- Long lists: only the rows on screen exist ----------
  const ROW = 64;
  function mountList(host, scroller, items, row, opts) {
    const l = { host, scroller, items, row, opts: opts || {}, from: -1, to: -1 };
    host.style.height = items.length * ROW + 'px';
    l.draw = force => {
      const top = scroller.scrollTop - host.offsetTop, from = Math.max(0, Math.floor(top / ROW) - 6);
      const to = Math.min(items.length, Math.ceil((top + scroller.clientHeight) / ROW) + 6);
      if (!force && from === l.from && to === l.to) return;
      l.from = from; l.to = to;
      let html = '';
      for (let i = from; i < to; i++) html += '<div class="row' + (l.opts.on && l.opts.on(i) ? ' on' : '') + '" style="top:' + i * ROW + 'px" data-i="' + i + '">' + row(items[i], i) + '</div>';
      host.innerHTML = html;
    };
    scroller.onscroll = () => l.draw();
    l.draw(true);
    return l;
  }
  const words = (a, b) => '<span class="words"><div class="clip">' + esc(a) + '</div>' + (b ? '<div class="clip">' + esc(b) + '</div>' : '') + '</span>';
  const songRow = extra => s => '<button class="open" data-act="playRow">' + sleeve(s) + words(s.title, s.artist || 'Unknown artist') + '</button>' + (extra || '') + btn('songMenu', 'more', 'Options for ' + s.title);

  /* Drag a row by its handle. done(from, to) runs when it is dropped somewhere new. */
  function drag(e, l, done) {
    const el = e.target.closest('.row'), from = +el.dataset.i, box = l.scroller;
    const startY = e.clientY, startScroll = box.scrollTop;
    let y = startY, to = from, frame;
    el.classList.add('drag');
    e.target.setPointerCapture(e.pointerId);
    box.onscroll = null; // keep the dragged row in place while scrolling
    const step = () => {
      const r = box.getBoundingClientRect();
      if (y < r.top + 70) box.scrollTop -= 7; else if (y > r.bottom - 70) box.scrollTop += 7;
      const dy = y - startY + box.scrollTop - startScroll;
      to = Math.max(0, Math.min(l.items.length - 1, from + Math.round(dy / ROW)));
      el.style.transform = 'translateY(' + dy + 'px)';
      l.host.querySelectorAll('.row').forEach(o => {
        const i = +o.dataset.i;
        if (o !== el) o.style.transform = i > from && i <= to ? 'translateY(-64px)' : i < from && i >= to ? 'translateY(64px)' : '';
      });
      frame = requestAnimationFrame(step);
    };
    const end = ok => () => {
      cancelAnimationFrame(frame);
      e.target.onpointermove = e.target.onpointerup = e.target.onpointercancel = null;
      box.onscroll = () => l.draw();
      if (ok && to !== from) done(from, to); else l.draw(true);
    };
    e.target.onpointermove = m => { y = m.clientY; };
    e.target.onpointerup = end(true);
    e.target.onpointercancel = end(false);
    step();
  }

  // ---------- Pages ----------
  const kinds = { songs: 'Songs', albums: 'Albums', artists: 'Artists', genres: 'Genres', folders: 'Folders' };
  const key = () => tab + ':' + section + ':' + stacks[tab].map(p => p.type + p.key).join('/');
  let shownKey = '';

  function render(keepScroll) {
    if (shownKey && !keepScroll) scrolls[shownKey] = page.scrollTop;
    const at = keepScroll ? page.scrollTop : scrolls[key()] || 0;
    const focus = document.activeElement && page.contains(document.activeElement) ? document.activeElement.id : '';
    const caret = focus ? $(focus).selectionStart : 0;
    list = null; page.onscroll = null; letters.hidden = true;
    const top = stacks[tab][stacks[tab].length - 1];
    if (tab === 'app') appPage();
    else if (allowed === null) page.innerHTML = '<div class="empty">Opening your music…</div>';
    else if (!allowed) welcome();
    else if (top) ({ group: groupPage, playlist: playlistPage, smart: smartPage, pick: pickPage })[top.type](top);
    else ({ library: libraryPage, playlists: playlistsPage, search: searchPage })[tab]();
    page.scrollTop = at;
    if (list) list.draw(true);
    shownKey = key();
    if (focus && $(focus)) { $(focus).focus(); if ($(focus).setSelectionRange) $(focus).setSelectionRange(caret, caret); }
    drawTabs();
  }

  function drawTabs() {
    const dot = update.state === 'available' || app.problem;
    tabs.innerHTML = [['library', 'library', 'Library'], ['playlists', 'lists', 'Playlists'], ['search', 'search', 'Search'], ['app', 'app', 'My app']]
      .map(([id, i, name]) => '<button data-act="tab" data-id="' + id + '"' + (tab === id ? ' aria-current="page"' : '') + (id === 'app' && dot ? ' class="dot" aria-label="My app, needs attention"' : '') + '>' + icon(i) + name + '</button>').join('');
  }

  function welcome() {
    page.innerHTML = '<div class="top"><h1>Crate</h1></div><div class="empty"><h2>Let Crate find your music</h2>' +
      (blocked ? '<p>Android has blocked access to your music. Open settings, tap Permissions, then allow Music and audio.</p>' + pill('openSettings', '', 'Open settings', 'main')
        : '<p>Android will ask you to allow access to music and audio. Crate lists the files already on this phone. It never moves, changes or uploads them.</p>' + pill('allow', '', 'Find my music', 'main')) + '</div>';
  }
  const nothing = () => '<div class="empty"><h2>No music found yet</h2><p>Copy MP3 files into the Music or Download folder on this phone and they will show up here by themselves.</p>' + pill('rescan', '', 'Look again') + '</div>';

  function libraryPage() {
    const head = '<div class="top"><h1>Library</h1>' + (section === 'songs' ? btn('sort', 'sort', 'Sort songs') : '') + '</div><div class="dividers" role="tablist">' +
      Object.keys(kinds).map(k => '<button role="tab" data-act="section" data-id="' + k + '" aria-selected="' + (k === section) + '">' + kinds[k] + '</button>').join('') + '</div>';
    if (!songs.length) { page.innerHTML = head + nothing(); return; }
    if (section === 'songs') {
      const items = [...songs].sort(L.sorts[user.settings.sort]);
      page.innerHTML = head + '<div class="bar"><span>' + L.count(items.length, 'song') + ', ' + L.total(items) + '</span>' + pill('shuffleAll', 'shuffle', 'Shuffle', 'main') + '</div><div class="list"></div>';
      songList(items);
      if (items.length > 30 && (user.settings.sort === 'title' || user.settings.sort === 'artist')) showLetters(items, s => s[user.settings.sort] || s.title);
    } else {
      const groups = L.group(songs, section);
      if (!groups.length) { page.innerHTML = head + '<div class="empty"><h2>No ' + section + ' here</h2><p>Your files don\'t carry ' + (section === 'albums' ? 'album' : 'genre') + ' information. For albums, you can add it with Edit details in a song\'s menu.</p></div>'; return; }
      if (section === 'albums') page.innerHTML = head + '<div class="grid">' + groups.map(g => '<button data-act="group" data-key="' + esc(g.key) + '">' + sleeve(g.songs[0], 400) + '<div class="clip">' + esc(g.name) + '</div><small class="clip">' + esc(g.sub) + '</small></button>').join('') + '</div>';
      else {
        page.innerHTML = head + '<div class="list" style="margin-top:8px"></div>';
        list = mountList(page.querySelector('.list'), page, groups, g => '<button class="open" data-act="group" data-key="' + esc(g.key) + '">' + sleeve(g.songs[0]) + words(g.name, L.count(g.songs.length, 'song')) + '</button>');
        if (groups.length > 30) showLetters(groups, g => g.name);
      }
    }
    const on = page.querySelector('[aria-selected=true]');
    if (on) on.parentNode.scrollLeft = on.offsetLeft - 80;
  }

  function songList(items, extra) {
    list = mountList(page.querySelector('.list'), page, items, songRow(extra), { on: i => items[i].id === play.id });
  }

  function showLetters(items, name) {
    const first = new Map();
    items.forEach((it, i) => { const c = L.letter(name(it)); if (!first.has(c)) first.set(c, i); });
    if (first.size < 6) return;
    list.host.classList.add('lettered');
    letters.innerHTML = [...first.keys()].map(c => '<span>' + c + '</span>').join('');
    letters.hidden = false;
    sizeLetters();
    const go = e => {
      const r = letters.getBoundingClientRect(), all = [...first.values()];
      const i = Math.max(0, Math.min(all.length - 1, Math.floor((e.clientY - r.top) / r.height * all.length)));
      page.scrollTop = list.host.offsetTop + all[i] * ROW - 52;
    };
    letters.onpointerdown = e => { letters.setPointerCapture(e.pointerId); letters.classList.add('held'); go(e); letters.onpointermove = go; };
    letters.onpointerup = letters.onpointercancel = () => { letters.onpointermove = null; letters.classList.remove('held'); };
  }

  function sizeLetters() { letters.style.top = '178px'; letters.style.height = page.clientHeight - 190 + 'px'; }

  const subTop = (title, extra) => '<div class="top sub">' + btn('back', 'back', 'Back') + '<h1 class="clip">' + esc(title) + '</h1>' + (extra || '') + '</div>';
  const playPills = more => '<div class="pills">' + pill('playAll', 'play', 'Play', 'main') + pill('shuffleAll', 'shuffle', 'Shuffle') + (more || '') + '</div>';

  function groupPage(p) {
    const g = L.group(songs, p.kind).find(x => x.key === p.key);
    if (!g) { page.innerHTML = subTop(p.name) + '<div class="empty"><h2>These songs are gone</h2><p>The files were moved or removed.</p></div>'; return; }
    page.innerHTML = subTop(g.name, btn('groupMenu', 'more', 'Options')) + '<div class="lead">' + sleeve(g.songs[0], 400) + '<p>' + esc(p.kind === 'albums' ? g.sub : kinds[p.kind].slice(0, -1)) + '<br>' + L.count(g.songs.length, 'song') + '<br>' + L.total(g.songs) + '</p></div>' + playPills() + '<div class="list"></div>';
    songList(g.songs);
  }

  function playlistsPage() {
    const smart = L.smartLists(songs, stats, user.favs);
    const row = (act, id, name, items) => '<div class="row"><button class="open" data-act="' + act + '" data-id="' + id + '">' + sleeve(items[0]) + words(name, L.count(items.length, 'song')) + '</button>' + (act === 'playlist' ? btn('playlistMenu', 'more', 'Options for ' + name, '', ' data-id="' + id + '"') : '') + '</div>';
    page.innerHTML = '<div class="top"><h1>Playlists</h1>' + (user.playlists.length > 1 ? btn('sortPlaylists', 'sort', 'Sort playlists') : '') + btn('newPlaylist', 'plus', 'New playlist') + '</div>' +
      (user.playlists.length ? inOrder().map(p => row('playlist', p.id, p.name, songsOf(p))).join('') : '<div class="pills">' + pill('newPlaylist', 'plus', 'Make your first playlist', 'main') + '</div>') +
      '<button class="item" data-act="bringIn">' + icon('search') + '<span>Bring in playlists<small>Find the ones already on this phone</small></span></button>' +
      '<div class="section">Made for you, updated as you listen</div>' + smart.map(s => row('smart', s.id, s.name, s.songs)).join('');
  }

  function smartPage(p) {
    const s = L.smartLists(songs, stats, user.favs).find(x => x.id === p.key);
    const hint = { favs: 'Tap the heart while a song plays to add it here.', recent: 'Songs you listen to will show up here.', most: 'Songs you listen to will show up here.', never: 'You have played everything.', added: '' }[p.key];
    page.innerHTML = subTop(s.name) + (s.songs.length ? playPills() + '<div class="list"></div>' : '<div class="empty"><h2>Nothing here yet</h2><p>' + hint + '</p></div>');
    if (s.songs.length) songList(s.songs);
  }

  function playlistPage(p) {
    const pl = playlist(p.key);
    if (!pl) { stacks[tab].pop(); render(); return; }
    const items = songsOf(pl), lost = pl.ids.length - items.length;
    page.innerHTML = subTop(pl.name, btn('playlistMenu', 'more', 'Options', '', ' data-id="' + pl.id + '"')) +
      (items.length ? playPills(pill('addSongs', 'plus', 'Add')) + '<div class="bar"><span>' + L.count(items.length, 'song') + ', ' + L.total(items) + (lost ? '. ' + L.count(lost, 'song') + ' not on this phone right now' : '') + (pl.missed && !pl.mine ? '. ' + L.count(pl.missed, 'song') + ' in the original had no matching file' : '') + '</span></div><div class="list"></div>'
        : '<div class="empty"><h2>This playlist is empty</h2><p>Pick as many songs as you like in one go.</p>' + pill('addSongs', 'plus', 'Add songs', 'main') + '</div>');
    if (items.length) songList(items, pl.sort ? '' : '<span class="icon grip" data-grip="playlist" aria-hidden="true">' + icon('grip') + '</span>');
  }

  /* Choose many songs for a playlist */
  function pickPage(p) {
    const items = p.query ? L.search(songs, p.query) : [...songs].sort(L.sorts.title);
    page.innerHTML = subTop('Add to ' + p.name, pill('pickDone', '', p.chosen.size ? 'Add ' + p.chosen.size : 'Done', 'main')) + '<div class="search"><input id="pickBox" type="search" placeholder="Find songs to add" value="' + esc(p.query) + '" autocomplete="off"></div><div class="list"></div>';
    list = mountList(page.querySelector('.list'), page, items, s => '<button class="open" role="checkbox" aria-checked="' + p.chosen.has(s.id) + '" data-act="pickSong" data-id="' + s.id + '">' + sleeve(s) + words(s.title, s.artist || 'Unknown artist') + '<span class="check">' + icon('check') + '</span></button>');
  }

  function searchPage() {
    const hits = L.search(songs, query);
    page.innerHTML = '<div class="top"><h1>Search</h1></div><div class="search"><input id="searchBox" type="search" placeholder="Song, artist or album" value="' + esc(query) + '" autocomplete="off"></div>' +
      (query.trim() ? (hits.length ? '<div class="bar"><span>' + L.count(hits.length, 'song') + '</span></div><div class="list"></div>' : '<div class="empty"><h2>No matches</h2><p>Try fewer letters, or just the artist.</p></div>')
        : '<div class="empty"><p>Searches titles, artists and albums across ' + L.count(songs.length, 'song') + '.</p></div>');
    if (query.trim() && hits.length) songList(hits);
  }

  function appPage() {
    const u = update, s = user.settings;
    const status = {
      '': 'Crate looks for a new version once a day when you open it.', checking: 'Checking…', current: 'You have the newest version.', error: esc(u.text),
      available: 'Version ' + esc(u.version) + ' is ready.', downloading: 'Downloading, ' + esc(u.text) + '%', ready: 'Downloaded. Android will ask you to confirm the install.',
      permission: 'Turn on "Allow from this source" for Crate, come back, and tap Install update again.'
    }[u.state];
    const canInstall = u.version || ['permission', 'ready'].includes(u.state);
    page.innerHTML = '<div class="top"><h1>My app</h1></div>' +
      (app.problem ? '<div class="block warn"><h2>Crate ran into a problem</h2><p>It saved a report. Claude can use it to find and fix the cause.</p><div style="height:12px"></div>' + pill('fixProblem', '', 'Ask Claude to fix it', 'main') + pill('clearProblem', '', 'Dismiss') + '</div>' : '') +
      '<div class="block"><h2>Change this app</h2><p>Say what you want in your own words. Claude opens with everything it needs, and the update shows up below when it is built.</p>' +
      '<textarea id="want" aria-label="What should change?" placeholder="For example: add an equalizer, or make the buttons bigger">' + esc(draft) + '</textarea>' + pill('askClaude', '', 'Send to Claude', 'main') +
      (user.requests.length ? pill('requests', '', 'Past requests') : '') + '</div>' +
      '<div class="block"><h2>Updates</h2><p>' + status + '</p>' + (u.state === 'available' && u.text ? '<div class="whatsnew">' + esc(u.text) + '</div>' : '') +
      (u.state === 'downloading' ? '<div class="meter"><i style="width:' + (+u.text || 0) + '%"></i></div>' : '<div style="height:12px"></div>' + (canInstall ? pill('installUpdate', '', 'Install update', 'main') : pill('checkUpdate', '', 'Check now'))) + '</div>' +
      '<div class="section">Settings</div>' +
      setting('theme', 'Appearance', { auto: 'Match my phone', light: 'Light', dark: 'Dark' }[s.theme]) +
      setting('accent', 'Color', { marigold: 'Marigold', coral: 'Coral', teal: 'Teal', sky: 'Sky' }[s.accent]) +
      setting('minSec', 'Hide short clips', s.minSec ? 'Under ' + s.minSec + ' seconds' : 'Off') +
      setting('hidden', 'Hidden folders', user.hiddenFolders.length ? L.count(user.hiddenFolders.length, 'folder') : 'None') +
      '<div class="section">Your music and playlists</div>' + setting('bringIn', 'Bring in playlists', 'Find the ones already on this phone') +
      setting('rescan', 'Look for new music', 'Happens by itself too') +
      setting('export', 'Back up playlists', 'Saves playlists, favorites and edits to a file') +
      setting('import', 'Restore a backup', 'Replaces what is here now') +
      '<p class="note" style="padding:16px 20px 28px">Version ' + esc(app.version) + '. Your music stays on this phone. Crate only goes online to check for its own updates.</p>';
  }
  const setting = (act, name, value) => '<button class="item" data-act="' + act + '"><span>' + name + '<small>' + esc(value) + '</small></span></button>';

  // ---------- Now playing ----------
  function drawMini() {
    const s = byId.get(play.id), was = mini.hidden;
    mini.hidden = !s;
    if (was !== mini.hidden && !letters.hidden) sizeLetters();
    if (!s) { if (nowOpen) closeNow(); return; }
    mini.innerHTML = '<div class="line"></div><div class="row"><button class="open" data-act="openNow" aria-label="Now playing: ' + esc(s.title) + '">' + sleeve(s) + words(s.title, s.artist || 'Unknown artist') + '</button>' +
      btn('toggle', play.playing ? 'pause' : 'play', play.playing ? 'Pause' : 'Play') + btn('next', 'next', 'Next song') + '</div>';
    tick();
  }

  let nowSong = 0;
  function drawNow() {
    if (!nowOpen) return;
    now.classList.toggle('queued', queueOpen);
    if (queueOpen) { drawQueue(); return; }
    const s = byId.get(play.id); if (!s) return;
    const sleeping = play.sleepEnd ? 'End of song' : play.sleepLeft ? Math.ceil(play.sleepLeft / 60000) + ' min' : 'Sleep';
    const html = {
      title: '<div><h2 class="clip">' + esc(s.title) + '</h2><p class="clip">' + esc(s.artist || 'Unknown artist') + '</p></div>' + btn('fav', isFav(s.id) ? 'loved' : 'heart', isFav(s.id) ? 'Remove from favorites' : 'Add to favorites', 'heart' + (isFav(s.id) ? ' on' : '')),
      controls: btn('back10', 'back10', 'Back 10 seconds') + btn('previous', 'prev', 'Previous song') + btn('toggle', play.playing ? 'pause' : 'play', play.playing ? 'Pause' : 'Play', 'big') + btn('next', 'next', 'Next song') + btn('fwd10', 'fwd10', 'Forward 10 seconds'),
      extras: [['shuffle', 'shuffle', 'Shuffle', play.shuffle], ['repeat', play.repeat === 1 ? 'one' : 'repeat', ['Repeat', 'This song', 'All'][play.repeat], play.repeat], ['speed', 'speed', play.speed === 1 ? 'Speed' : +play.speed.toFixed(2) + '×', play.speed !== 1], ['sleep', 'moon', sleeping, play.sleepEnd || play.sleepLeft], ['showQueue', 'queue', 'Up next', false]]
        .map(([a, i, t, on]) => '<button data-act="' + a + '"' + (on ? ' class="on"' : '') + '>' + icon(i) + t + '</button>').join('')
    };
    if (nowSong !== s.id || !now.querySelector('.controls')) {
      nowSong = s.id;
      now.innerHTML = '<div class="top">' + btn('closeNow', 'down', 'Close') + btn('nowMenu', 'more', 'Song options') + '</div><div class="art">' + sleeve(s, 800) + '</div><div class="title"></div>' +
        '<div class="seek"><input type="range" id="seek" min="0" step="1000" aria-label="Position in song"><div class="times"><span id="at"></span><span id="left"></span></div></div><div class="controls"></div><div class="extras"></div>';
      const bar = $('seek');
      bar.oninput = () => { seeking = true; paint(+bar.value); };
      bar.onchange = () => { seeking = false; play.pos = +bar.value; playAt = performance.now(); call('seek', { ms: +bar.value }); };
    }
    for (const part in html) now.querySelector('.' + part).innerHTML = html[part];
    tick();
  }
  function paint(ms) {
    const dur = play.dur || (byId.get(play.id) || {}).dur || 0, share = dur ? Math.min(1, ms / dur) : 0;
    const line = mini.querySelector('.line');
    if (line) line.style.transform = 'scaleX(' + share + ')';
    const bar = $('seek');
    if (!nowOpen || queueOpen || !bar) return;
    bar.max = dur; if (!seeking) bar.value = ms;
    bar.style.setProperty('--at', share * 100 + '%');
    bar.setAttribute('aria-valuetext', L.time(ms) + ' of ' + L.time(dur));
    $('at').textContent = L.time(ms); $('left').textContent = '-' + L.time(dur - ms);
  }
  const tick = () => { if (!seeking) paint(position()); };
  setInterval(() => { if (play.playing && !document.hidden) tick(); }, 500);

  let queueList = null;
  function drawQueue() {
    const old = now.querySelector('.queue'), at = old ? old.scrollTop : Math.max(0, play.index * ROW - ROW);
    const items = queue.map(id => byId.get(id) || { id, title: 'Song not found', artist: '', album: '', albumId: 0 });
    now.innerHTML = '<div class="top">' + btn('hideQueue', 'back', 'Back to player') + '<h2 style="flex:1">Up next</h2>' + pill('saveQueue', '', 'Save as playlist') + '</div><div class="queue"><div class="list"></div></div>';
    const box = now.querySelector('.queue');
    queueList = mountList(box.firstChild, box, items, s => '<button class="open" data-act="jump">' + sleeve(s) + words(s.title, s.artist) + '</button><span class="icon grip" data-grip="queue" aria-hidden="true">' + icon('grip') + '</span>' + btn('unqueue', 'close', 'Remove ' + s.title), { on: i => i === play.index });
    box.scrollTop = at; queueList.draw(true); nowSong = 0;
  }
  function openNow() { if (byId.get(play.id)) { nowOpen = true; queueOpen = false; nowSong = 0; now.hidden = false; drawNow(); } }
  function closeNow() { nowOpen = queueOpen = false; now.hidden = true; }

  // ---------- Sheets ----------
  function openSheet(html, acts) {
    sheetActs = acts || {}; sheetOpen = true; $('toast').classList.remove('show');
    sheet.innerHTML = html; sheet.hidden = shade.hidden = false; sheet.scrollTop = 0;
  }
  function closeSheet() { sheetOpen = false; sheet.hidden = shade.hidden = true; sheet.innerHTML = ''; }
  shade.onclick = closeSheet;

  /* rows: [icon, label, action, options] */
  function menu(title, rows, note) {
    const acts = {};
    openSheet('<h2 class="clip">' + esc(title) + '</h2>' + (note ? '<p class="note">' + esc(note) + '</p>' : '') + rows.filter(Boolean).map(([i, label, fn, o], n) => {
      acts['m' + n] = () => { closeSheet(); fn(); };
      return '<button class="item ' + (o && o.danger ? 'danger' : '') + '" data-act="m' + n + '"' + (o && 'on' in o ? ' role="radio" aria-checked="' + !!o.on + '"' : '') + '>' + (i ? icon(i) : '') + '<span class="clip">' + esc(label) + '</span>' + (o && o.on ? icon('check') : '') + '</button>';
    }).join(''), acts);
  }
  function form(title, fields, button, done) {
    openSheet('<h2>' + esc(title) + '</h2>' + fields.map(([label, value], i) => '<label class="field">' + esc(label) + '<input type="text" id="f' + i + '" value="' + esc(value) + '" autocomplete="off"></label>').join('') + '<div class="pills" style="padding-top:14px">' + pill('ok', '', button, 'main') + pill('cancel', '', 'Cancel') + '</div>',
      { ok: () => { const v = fields.map((_, i) => $('f' + i).value.trim()); closeSheet(); done(...v); }, cancel: closeSheet });
    $('f0').focus(); $('f0').select();
    sheet.onkeydown = e => { if (e.key === 'Enter' && sheetActs.ok) sheetActs.ok(); };
  }
  const confirmSheet = (title, note, label, fn) => menu(title, [['trash', label, fn, { danger: true }], ['close', 'Cancel', () => {}]], note);

  function newPlaylist(ids, after) {
    form('New playlist', [['Name', '']], 'Create', name => {
      const p = { id: Math.max(0, ...user.playlists.map(x => x.id)) + 1, name: name || 'My playlist', ids: ids || [], src: '', mine: true, missed: 0 };
      user.playlists.push(p); save();
      if (after) after(p); else { toast('Saved to ' + p.name); render(true); }
    });
  }
  function addTo(p, ids) {
    const fresh = ids.filter(id => !p.ids.includes(id));
    p.ids.push(...fresh); if (fresh.length) p.mine = true; save(); render(true);
    toast(fresh.length ? 'Added ' + L.count(fresh.length, 'song') + ' to ' + p.name : 'Already in ' + p.name);
  }
  const choosePlaylist = ids => menu('Add to playlist', [['plus', 'New playlist', () => newPlaylist(ids)], ...inOrder().map(p => ['lists', p.name, () => addTo(p, ids)])]);
  function queueSongs(items, next) { call('add', { songs: items.map(tag), next }); toast(next ? 'Playing next' : 'Added to the end of the queue'); }
  function openGroup(kind, k, name) { tab = 'library'; section = kind; stacks.library = [{ type: 'group', kind, key: k, name }]; closeNow(); render(); }

  function songMenu(s, index) {
    const top = stacks[tab][stacks[tab].length - 1], pl = !nowOpen && top && top.type === 'playlist' ? playlist(top.key) : null;
    menu(s.title, [
      ['after', 'Play next', () => queueSongs([s], true)],
      ['queue', 'Add to queue', () => queueSongs([s], false)],
      ['plus', 'Add to playlist', () => choosePlaylist([s.id])],
      [isFav(s.id) ? 'loved' : 'heart', isFav(s.id) ? 'Remove from favorites' : 'Add to favorites', () => toggleFav(s.id)],
      s.album && ['disc', 'Go to album', () => { const g = L.group(songs, 'albums').find(x => x.songs.some(y => y.id === s.id)); if (g) openGroup('albums', g.key, g.name); }],
      s.artist && ['artist', 'Go to artist', () => openGroup('artists', s.artist.toLowerCase(), s.artist)],
      ['edit', 'Edit details', () => editSong(s)],
      pl && ['trash', 'Remove from this playlist', () => {
        const drop = songsOf(pl)[index]; if (!drop) return;
        pl.ids.splice(pl.ids.indexOf(drop.id), 1); pl.mine = true; save(); render(true);
      }, { danger: true }]
    ], [s.artist || 'Unknown artist', s.album, L.time(s.dur)].filter(Boolean).join(' · '));
  }
  function editSong(s) {
    form('Edit details', [['Title', s.title], ['Artist', s.artist], ['Album', s.album]], 'Save', (title, artist, album) => {
      const e = user.edits[s.id] || {};
      if (title && title !== s.title) e.title = title;
      if (artist !== s.artist) e.artist = artist;
      if (album !== s.album) e.album = album;
      if (Object.keys(e).length) user.edits[s.id] = e;
      save(); rebuild(); toast('Saved in Crate. The file itself is unchanged.');
    });
  }
  function toggleFav(id) {
    user.favs = isFav(id) ? user.favs.filter(x => x !== id) : [...user.favs, id];
    save(); drawNow(); if (tab === 'playlists') render(true);
  }
  const choice = (title, options, current, set) => menu(title, options.map(([v, name]) => ['', name, () => set(v), { on: v === current }]));
  const setSetting = k => v => { user.settings[k] = v; save(); look(); rebuild(); };

  function look() {
    const s = user.settings, dark = s.theme === 'dark' || (s.theme === 'auto' && app.night);
    document.documentElement.toggleAttribute('data-dark', dark);
    document.documentElement.dataset.accent = s.accent;
    call('look', { ground: dark ? '#101C24' : '#EDF1F2', dark });
  }
  function rebuild() {
    songs = L.buildSongs(raws, user);
    // The queue may hold songs that are filtered out of the lists, so look up from everything.
    byId = new Map(songs.map(s => [s.id, s]));
    raws.forEach(r => { if (!byId.has(r.id)) byId.set(r.id, L.cleanSong(r, user.edits[r.id])); });
    render(true); drawMini(); nowSong = 0; drawNow(); shareNames();
  }

  // ---------- Taps ----------
  const current = () => list ? list.items : [];
  const rowOf = el => { const r = el.closest('.row[data-i]'); return r ? +r.dataset.i : -1; };
  const acts = {
    tab(el) { const id = el.dataset.id; if (tab === id) { stacks[id] = []; scrolls[key()] = 0; shownKey = ''; } else scrolls[shownKey] = page.scrollTop, shownKey = ''; tab = id; render(); if (id === 'search' && !query) $('searchBox') && $('searchBox').focus(); },
    section(el) { section = el.dataset.id; render(); },
    back() { goBack(); },
    group(el) { stacks.library.push({ type: 'group', kind: section, key: el.dataset.key, name: '' }); render(); },
    playlist(el) { stacks.playlists.push({ type: 'playlist', key: +el.dataset.id }); render(); },
    smart(el) { stacks.playlists.push({ type: 'smart', key: el.dataset.id }); render(); },
    playRow(el) { const i = rowOf(el); if (current()[i].id === play.id && play.playing) openNow(); else playSongs(current(), i); },
    playAll() { playSongs(current(), 0); },
    shuffleAll() { playSongs(current(), -1, true); },
    songMenu(el) { const i = rowOf(el); songMenu(current()[i], i); },
    nowMenu() { const s = byId.get(play.id); if (s) songMenu(s); },
    groupMenu() { const items = [...current()]; menu('All ' + L.count(items.length, 'song'), [['after', 'Play next', () => queueSongs(items, true)], ['queue', 'Add to queue', () => queueSongs(items, false)], ['plus', 'Add to playlist', () => choosePlaylist(items.map(s => s.id))],
      section === 'folders' && ['hide', 'Hide this folder', () => { user.hiddenFolders.push(items[0].folder); stacks.library = []; save(); rebuild(); toast('Folder hidden. Undo it under My app.'); }]]); },
    sort() { choice('Sort songs by', [['title', 'Title'], ['artist', 'Artist'], ['added', 'Newest first'], ['longest', 'Longest first']], user.settings.sort, v => { page.scrollTop = 0; setSetting('sort')(v); }); },
    sortPlaylists() { choice('Sort playlists', [['name', 'A to Z'], ['nameDown', 'Z to A'], ['most', 'Most songs first'], ['added', 'Order they were added']], user.settings.listSort, v => { page.scrollTop = 0; setSetting('listSort')(v); }); },
    newPlaylist() { newPlaylist([], p => { stacks.playlists = [{ type: 'playlist', key: p.id }]; render(); }); },
    playlistMenu(el) {
      const p = playlist(+el.dataset.id), items = songsOf(p);
      menu(p.name, [
        items.length && ['play', 'Play', () => playSongs(items, 0)], items.length && ['queue', 'Add to queue', () => queueSongs(items, false)],
        items.length > 1 && ['sort', 'Sort songs', () => choice('Sort songs in ' + p.name, [['', 'Playlist order (drag to change)'], ['title', 'Title, A to Z'], ['artist', 'Artist, A to Z']], p.sort || '', v => { p.sort = v; save(); render(true); })],
        ['edit', 'Rename', () => form('Rename playlist', [['Name', p.name]], 'Rename', n => { if (n) p.name = n; save(); render(true); })],
        ['trash', 'Delete playlist', () => confirmSheet('Delete ' + p.name + '?', 'The songs stay on your phone.', 'Delete playlist', () => { user.playlists = user.playlists.filter(x => x !== p); if (p.src) user.skipLists.push(p.src); stacks.playlists = []; save(); render(); }), { danger: true }]
      ]);
    },
    addSongs() { const p = playlist(stacks.playlists[0].key); stacks.playlists.push({ type: 'pick', key: p.id, name: p.name, query: '', chosen: new Set() }); render(); },
    pickSong(el) {
      const p = stacks.playlists[stacks.playlists.length - 1], id = +el.dataset.id;
      if (!p.chosen.delete(id)) p.chosen.add(id);
      el.setAttribute('aria-checked', p.chosen.has(id));
      page.querySelector('[data-act=pickDone]').textContent = p.chosen.size ? 'Add ' + p.chosen.size : 'Done';
    },
    pickDone() { const p = stacks.playlists.pop(); render(); if (p.chosen.size) addTo(playlist(p.key), [...p.chosen]); },

    openNow, closeNow,
    toggle() { call('toggle'); }, next() { call('next'); }, previous() { call('previous'); },
    back10() { call('skip', { ms: -10000 }); }, fwd10() { call('skip', { ms: 10000 }); },
    fav() { toggleFav(play.id); }, shuffle() { call('shuffle'); }, repeat() { call('repeat'); },
    speed() {
      const all = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2], a = {};
      all.forEach((v, i) => { a['s' + i] = () => { closeSheet(); call('speed', { value: v }); }; });
      openSheet('<h2>Playback speed</h2><p class="note">Voices keep their normal pitch.</p><div class="speeds">' + all.map((v, i) => pill('s' + i, '', v + '×', Math.abs(play.speed - v) < .01 ? 'main' : '')).join('') + '</div>', a);
    },
    sleep() { const on = play.sleepLeft || play.sleepEnd; menu('Sleep timer', [on && ['close', 'Turn off timer', () => call('sleep', { minutes: 0 })], ...[15, 30, 45, 60, 90].map(m => ['', m + ' minutes', () => { call('sleep', { minutes: m }); toast('Music stops in ' + m + ' minutes'); }]), ['', 'End of this song', () => call('sleep', { minutes: -1 })]]); },
    showQueue() { queueOpen = true; drawNow(); }, hideQueue() { queueOpen = false; nowSong = 0; drawNow(); },
    jump(el) { call('jump', { index: rowOf(el) }); }, unqueue(el) { call('removeAt', { index: rowOf(el) }); },
    saveQueue() { newPlaylist([...new Set(queue)]); },

    allow() { call('allowMusic'); }, openSettings() { call('openSettings'); },
    bringIn() {
      const n = user.playlists.filter(p => p.src).length;
      menu('Bring in playlists', [
        ['search', 'Search all my folders', () => { search.asked = true; user.skipLists = []; save(); call('searchFiles'); toast('Searching. This can take a minute.'); }],
        ['folder', 'Choose playlist files myself', () => { user.skipLists = user.skipLists.filter(k => !k.startsWith('picked:')); call('pickPlaylists'); }]
      ], (n ? L.count(n, 'playlist') + ' brought in so far. ' : '') + 'Searching needs "All files access". Android opens that setting: turn it on for Crate, then come back. Crate only reads. Streaming apps such as Spotify and YouTube Music lock their playlists away, so those can\'t be found.');
    },
    rescan() { call('rescan'); toast('Looking for music…'); }, export() { call('export'); }, import() { call('import'); },
    theme() { choice('Appearance', [['auto', 'Match my phone'], ['light', 'Light'], ['dark', 'Dark']], user.settings.theme, setSetting('theme')); },
    accent() { choice('Color', [['marigold', 'Marigold'], ['coral', 'Coral'], ['teal', 'Teal'], ['sky', 'Sky']], user.settings.accent, setSetting('accent')); },
    minSec() { choice('Hide short clips', [[0, 'Off'], [30, 'Under 30 seconds'], [60, 'Under 60 seconds']], user.settings.minSec, setSetting('minSec')); },
    hidden() { if (user.hiddenFolders.length) menu('Tap a folder to show it again', user.hiddenFolders.map(f => ['folder', f, () => { user.hiddenFolders = user.hiddenFolders.filter(x => x !== f); save(); rebuild(); }])); else toast('Open a folder in Library and choose Hide this folder'); },
    askClaude() {
      if (!draft.trim()) { toast('Type what you would like to change first'); $('want').focus(); return; }
      user.requests.unshift({ text: draft.trim(), at: Date.now() }); user.requests.length = Math.min(30, user.requests.length); save();
      call('askClaude', { text: L.requestText(draft, app, '') });
      draft = ''; render(true);
    },
    fixProblem() { call('askClaude', { text: L.requestText('', app, app.problem) }); },
    clearProblem() { app.problem = ''; call('clearProblem'); render(true); },
    requests() { menu('Past requests', user.requests.map(r => ['edit', new Date(r.at).toLocaleDateString() + ': ' + r.text, () => { draft = r.text; render(true); }]), 'Tap one to use it again.'); },
    checkUpdate() { call('checkUpdate'); }, installUpdate() { call('installUpdate'); }
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = sheet.contains(el) ? sheetActs[el.dataset.act] : acts[el.dataset.act];
    if (fn) fn(el);
  });
  document.addEventListener('pointerdown', e => {
    const g = e.target.closest('[data-grip]');
    if (!g) return;
    e.preventDefault();
    if (g.dataset.grip === 'queue') drag(e, queueList, (from, to) => { queue = L.moved(queue, from, to); call('move', { from, to }); drawQueue(); });
    else drag(e, list, (from, to) => {
      const p = playlist(stacks[tab][stacks[tab].length - 1].key);
      const lost = p.ids.filter(id => !byId.get(id)); // keep songs that are missing right now
      p.ids = [...L.moved(list.items.map(s => s.id), from, to), ...lost]; p.mine = true; save(); render(true);
    });
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'searchBox') { query = e.target.value; page.scrollTop = 0; render(true); }
    if (e.target.id === 'pickBox') { stacks.playlists[stacks.playlists.length - 1].query = e.target.value; page.scrollTop = 0; render(true); }
    if (e.target.id === 'want') draft = e.target.value;
  });
  addEventListener('resize', () => { if (list) list.draw(true); if (queueOpen && queueList) queueList.draw(true); if (!letters.hidden) sizeLetters(); });

  function goBack() {
    if (sheetOpen) closeSheet();
    else if (queueOpen) acts.hideQueue();
    else if (nowOpen) closeNow();
    else if (stacks[tab].length) { stacks[tab].pop(); shownKey = ''; render(); }
    else if (tab !== 'library') { tab = 'library'; render(); }
    else return false;
    return true;
  }
  window.onBack = goBack;

  // ---------- News from the phone ----------
  const on = {
    app(d) { app = d; look(); if (tab === 'app') render(true); else drawTabs(); },
    user(d) {
      user = L.normalizeUser(d); userLoaded = true; look(); rebuild();
      if (app.repo && Date.now() - user.settings.checkedAt > 864e5) { user.settings.checkedAt = Date.now(); save(); call('checkUpdate'); }
    },
    library(d) {
      allowed = d.allowed; raws = d.songs; if (allowed) blocked = false;
      if (userLoaded && L.reconcile(user, raws)) call('save', user);
      bringInLists();
      rebuild();
    },
    playlists(d) {
      phoneLists[d.from] = d.lists;
      const r = bringInLists(), asked = d.from === 'picked' || (d.from === 'files' && search.asked);
      if (r && (r.added || r.updated)) rebuild();
      if (!r) return;
      if (r.added) toast('Brought in ' + L.count(r.added, 'playlist'));
      else if (asked) toast(r.updated ? 'Updated ' + L.count(r.updated, 'playlist') : r.unmatched ? 'Found ' + L.count(r.unmatched, 'playlist') + ', but none of the songs match files here' : 'No new playlists found');
      if (d.from === 'files') search.asked = false;
    },
    blocked() { blocked = true; render(); },
    stats(d) { stats = d; shareNames(); if (tab === 'playlists' && !stacks.playlists.length) render(true); },
    queue(d) { queue = d.ids; if (queueOpen) drawQueue(); },
    state(d) {
      const changed = d.id !== play.id, moved = d.index !== play.index;
      play = d; playAt = performance.now();
      drawMini(); if (queueOpen) { if (moved) drawQueue(); } else drawNow();
      if (changed && list) list.draw(true);
    },
    update(d) { update = Object.assign({}, d, { version: d.version || (['error', 'current', 'checking'].includes(d.state) ? '' : update.version) }); if (tab === 'app') render(true); else drawTabs(); },
    imported(d) { confirmRestore(L.normalizeUser(d)); },
    toast(d) { toast(d.text); }
  };
  function bringInLists() {
    if (!userLoaded || !raws.length) return null;
    const r = L.importLists(user, raws, [...phoneLists.shared, ...phoneLists.files, ...phoneLists.picked]);
    if (r.added || r.updated) save();
    return r;
  }
  function confirmRestore(u) {
    menu('Restore this backup?', [['check', 'Replace what is here', () => { user = u; save(); look(); rebuild(); toast('Backup restored'); }], ['close', 'Cancel', () => {}]], L.count(u.playlists.length, 'playlist') + ' and ' + L.count(u.favs.length, 'favorite') + '.');
  }
  window.onNative = (event, data) => on[event](data);
  addEventListener('error', e => { if (e.message) { app.problem = e.message + '\n' + (e.error && e.error.stack || ''); call('problem', { text: app.problem }); drawTabs(); } });

  drawTabs(); render(); call('ready');
})();
