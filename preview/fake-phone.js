/* Stands in for the phone so the screens can be tried in a computer browser. Not part of the app. */
(function () {
  const A = [['Harbor Lights Trio', 'Low Water', 'Jazz', ['Low Water', 'Pier Nine', 'Salt and Brass', 'Foghorn Waltz']], ['Nina Vale', 'Paper Rivers', 'Folk', ['Slow Tide', 'Paper Rivers', 'Kitchen Window', 'Every Other Mile']], ['The Copper Foxes', 'Engine Room', 'Rock', ['Engine Room', 'Loose Wires', 'Ninety West', 'Overdrive Hymn', 'Rust Belt']], ['Mara Okafor', 'Sundown Market', 'Soul', ['Sundown Market', 'Honey on the Step', 'Call It Even']], ['Glass Arcade', 'Night Bus', 'Electronic', ['Night Bus', 'Vending Machine Glow', 'Terminal B', 'Soft Reset']], ['Juniper & Sons', 'Fence Line', 'Country', ['Fence Line', 'Dust Before Rain', 'Two Dogs']], ['Otis Reel', 'Yellow Room', 'Blues', ['Yellow Room', 'Walking Late', 'Jar of Nails', 'Union Street']], ['Lumen', 'Kelvin', 'Ambient', ['Kelvin', 'Aurora Study', 'Zero Drift', 'Breath Loop']], ['Quiet Riot Act', 'Bleachers', 'Indie', ['Bleachers', 'Xylophone Heart', 'Half a Plan', 'Good Morning, Omaha']]];
  let id = 100; const songs = [];
  A.forEach(([artist, album, genre, t], a) => t.forEach((title, i) => songs.push({ id: ++id, title, artist, album, genre, albumId: a + 1, dur: 150000 + (id * 7919) % 160000, path: '/storage/emulated/0/Music/' + album + '/' + title + '.mp3', added: 1e9 + (id * 37) % 1000, track: i + 1, year: 2020, size: id * 9 })));
  [['Voice memo idea - guitar riff', 45000], ['Dana Cruz - Long Way Down (Official Audio)', 201000]].forEach(([n, dur]) => songs.push({ id: ++id, title: n, artist: '<unknown>', album: 'Download', albumId: 99, dur, path: '/storage/emulated/0/Download/' + n + '.mp3', added: 2e9, track: 0, year: 0, size: 5, genre: '' }));
  if (window.MANY) for (let i = 0; i < window.MANY; i++) songs.push({ ...songs[i % 35], id: ++id, title: String.fromCharCode(65 + i % 26) + ' take ' + i, path: '/m/' + i + '.mp3', size: i });
  const send = (e, d) => setTimeout(() => window.onNative(e, JSON.parse(JSON.stringify(d))), 0);
  let q = [], orig = [], at = 0, t0 = 0, pos = 0;
  const s = { playing: false, speed: 1, repeat: 0, shuffle: false, sleepLeft: 0, sleepEnd: false };
  const dur = () => (songs.find(x => x.id === q[at]) || { dur: 0 }).dur;
  const here = () => pos + (s.playing ? (Date.now() - t0) * s.speed : 0);
  const mark = p => { pos = Math.max(0, p); t0 = Date.now(); };
  const state = () => send('state', { ...s, id: q[at] || 0, index: at, pos: Math.min(here(), dur()), dur: dur() });
  const go = i => { at = i; mark(0); state(); };
  const both = () => { send('queue', { ids: q }); state(); };
  const mix = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  setInterval(() => { if (s.playing && here() >= dur()) { if (s.repeat === 1) go(at); else if (at + 1 < q.length) go(at + 1); else if (s.repeat) go(0); else { mark(dur()); s.playing = false; state(); } } }, 400);
  const demo = { playlists: [{ id: 1, name: 'Saturday garage', ids: [109, 110, 113, 124, 111] }, { id: 2, name: 'Slow mornings', ids: [105, 101, 128, 104] }], favs: [105, 113, 118] };
  const h = {
    ready() { send('app', { version: 'preview', repo: 'you/crate', phone: 'Preview', night: matchMedia('(prefers-color-scheme: dark)').matches, problem: '' }); send('user', demo); send('library', { allowed: true, songs }); send('playlists', { from: 'shared', lists: [{ key: '/p/Gym.m3u', path: '/p/Gym.m3u', name: 'Gym', ids: [109, 112, 114], text: '' }] }); send('stats', { 105: [9, 3], 113: [6, 5], 101: [4, 9], 120: [2, 7] }); q = [105, 106, 107, 108, 113, 101]; orig = q; mark(62000); both(); },
    play(d) { q = d.songs.map(x => x.id); orig = q; s.shuffle = d.shuffle; if (d.shuffle) { q = mix(q); at = 0; } else at = Math.max(0, d.index); mark(0); s.playing = true; both(); },
    add(d) { const n = d.songs.map(x => x.id); q = d.next ? [...q.slice(0, at + 1), ...n, ...q.slice(at + 1)] : [...q, ...n]; both(); },
    toggle() { mark(here()); s.playing = !s.playing && q.length > 0; t0 = Date.now(); state(); }, next() { go((at + 1) % q.length); }, previous() { here() > 3000 ? go(at) : go(Math.max(0, at - 1)); },
    seek(d) { mark(d.ms); state(); }, skip(d) { mark(here() + d.ms); state(); }, jump(d) { s.playing = true; go(d.index); },
    speed(d) { mark(here()); s.speed = d.value; state(); }, repeat() { s.repeat = { 0: 2, 2: 1, 1: 0 }[s.repeat]; state(); },
    shuffle() { const c = q[at]; s.shuffle = !s.shuffle; if (s.shuffle) { orig = q; q = [c, ...mix(q.filter((_, i) => i !== at))]; } else q = orig; at = q.indexOf(c); both(); },
    removeAt(d) { q.splice(d.index, 1); if (d.index < at) at--; else if (d.index === at) mark(0); at = Math.min(at, Math.max(0, q.length - 1)); both(); },
    move(d) { const c = q[at]; q.splice(d.to, 0, q.splice(d.from, 1)[0]); at = q.indexOf(c); both(); },
    sleep(d) { s.sleepLeft = Math.max(0, d.minutes) * 60000; s.sleepEnd = d.minutes < 0; state(); },
    searchFiles() { send('playlists', { from: 'files', lists: [{ key: '/storage/emulated/0/Music/Road trip.m3u', path: '/storage/emulated/0/Music/Road trip.m3u', name: 'Road trip', ids: [], text: '#EXTM3U\nLow Water/Pier Nine.mp3\nEngine Room/Loose Wires.mp3\ngone.mp3' }] }); },
    pickPlaylists() { send('toast', { text: 'On your phone, this opens your files' }); },
    rescan() { send('library', { allowed: true, songs }); },
    checkUpdate() { send('update', { state: 'current', text: '', version: '' }); },
    askClaude(d) { window.lastAsk = d.text; send('toast', { text: 'On your phone, this opens Claude with your request' }); },
    export() { send('toast', { text: 'On your phone, this saves a backup file' }); }, import() { send('toast', { text: 'On your phone, this opens a backup file' }); }
  };
  window.calls = [];
  window.Native = { call(n, j) { const d = JSON.parse(j); window.calls.push([n, d]); if (h[n]) h[n](d); } };
})();
