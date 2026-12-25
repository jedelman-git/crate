const test = require('node:test');
const assert = require('node:assert');
const L = require('../app/src/main/assets/www/logic.js');

const raw = (id, o = {}) => ({ id, title: 'T' + id, artist: 'A', album: 'Al', albumId: 1, dur: 200000, path: '/m/T' + id + '.mp3', added: id, track: id, year: 0, size: 1000 + id, genre: '', ...o });
const user = o => L.normalizeUser(o);

test('reads artist and title out of untagged file names', () => {
  assert.deepEqual(L.fromFileName('03 - Nina Vale - Slow Tide'), { artist: 'Nina Vale', title: 'Slow Tide' });
  assert.deepEqual(L.fromFileName('Nina_Vale_-_Slow_Tide_(Official_Video)'), { artist: 'Nina Vale', title: 'Slow Tide' });
  assert.deepEqual(L.fromFileName('99 Red Lamps'), { artist: '', title: '99 Red Lamps' });
  const s = L.cleanSong(raw(1, { artist: '<unknown>', title: 'X - Y', album: 'Download', path: '/s/Download/X - Y.mp3' }));
  assert.deepEqual([s.artist, s.title, s.album], ['X', 'Y', '']);
});

test('keeps good tags, and edits win', () => {
  assert.equal(L.cleanSong(raw(1)).title, 'T1');
  assert.equal(L.cleanSong(raw(1), { title: 'Mine' }).title, 'Mine');
});

test('hides short clips and hidden folders', () => {
  const songs = L.buildSongs([raw(1), raw(2, { dur: 5000 }), raw(3, { path: '/x/a.mp3' })], user({ hiddenFolders: ['/x'] }));
  assert.deepEqual(songs.map(s => s.id), [1]);
});

test('groups albums in track order; an edited album joins the existing one', () => {
  const u = user({ edits: { 3: { album: 'al' } } });
  const g = L.group(L.buildSongs([raw(2), raw(1), raw(3, { album: 'Zed', albumId: 9 })], u), 'albums');
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].songs.map(s => s.id), [1, 2, 3]);
});

test('sorting ignores a leading The', () => {
  const names = ['The Beacons', 'Aster', 'Calla'].map((title, i) => raw(i, { title })).sort(L.sorts.title).map(s => s.title);
  assert.deepEqual(names, ['Aster', 'The Beacons', 'Calla']);
});

test('search matches words across title, artist and album', () => {
  const songs = L.buildSongs([raw(1, { title: 'Slow Tide', artist: 'Nina' }), raw(2)], user());
  assert.deepEqual(L.search(songs, 'nina tide').map(s => s.id), [1]);
  assert.deepEqual(L.search(songs, '  '), []);
});

test('playlists follow a file that got a new number', () => {
  const u = user({ playlists: [{ id: 1, name: 'P', ids: [1, 2] }], favs: [1], edits: { 1: { title: 'E' } } });
  L.reconcile(u, [raw(1), raw(2)]);
  const changed = L.reconcile(u, [raw(50, { path: '/sd/T1.mp3', size: 1001 }), raw(2)]);
  assert.ok(changed);
  assert.deepEqual(u.playlists[0].ids, [50, 2]);
  assert.deepEqual(u.favs, [50]);
  assert.equal(u.edits[50].title, 'E');
});

test('a number reused for a different file does not hijack the playlist', () => {
  const u = user({ playlists: [{ id: 1, name: 'P', ids: [1] }] });
  L.reconcile(u, [raw(1)]);
  L.reconcile(u, [raw(1, { path: '/m/other.mp3', size: 7 }), raw(9, { path: '/m/T1.mp3', size: 1001 })]);
  assert.deepEqual(u.playlists[0].ids, [9]);
});

test('missing songs and an empty scan never empty a playlist', () => {
  const u = user({ playlists: [{ id: 1, name: 'P', ids: [1, 2] }] });
  L.reconcile(u, [raw(1), raw(2)]);
  L.reconcile(u, []);
  L.reconcile(u, [raw(2)]);
  assert.deepEqual(u.playlists[0].ids, [1, 2]);
  assert.ok(u.refs[1]);
});

test('survives a damaged or hostile settings file', () => {
  const u = L.normalizeUser({ playlists: [null, { name: 'ok', ids: ['x', 3] }], favs: 'no', settings: { accent: '"><script>' }, edits: { 1: null } });
  assert.deepEqual(u.playlists[0].ids, [3]);
  assert.equal(u.settings.accent, 'marigold');
  assert.equal(L.escapeHtml('<img onerror="x">').includes('<'), false);
});

test('times and requests', () => {
  assert.equal(L.time(3725000), '1:02:05');
  assert.equal(L.time(65000), '1:05');
  assert.match(L.requestText('Add lyrics', { repo: 'me/crate', version: '1', phone: 'P' }), /Add lyrics[\s\S]*github.com\/me\/crate[\s\S]*CLAUDE.md/);
});

const list = (key, o) => ({ key, path: key, name: key.replace(/^.*\/|\.\w+$/g, ''), ids: [], text: '', ...o });

test('reads every common playlist format', () => {
  const paths = t => L.readPlaylistFile(t).map(e => e.path);
  assert.deepEqual(paths('\ufeff#EXTM3U\r\n#EXTINF:12,A - T1\r\nT1.mp3\r\n\r\nhttp://radio/x\r\n'), ['T1.mp3']);
  assert.deepEqual(paths('[playlist]\nFile1=/m/a.mp3\nTitle1=x\nFile2=b.mp3'), ['/m/a.mp3', 'b.mp3']);
  assert.deepEqual(paths('<?wpl?><smil><body><seq><media src="..\\A &amp; B.mp3" tid="1"/></seq></body></smil>'), ['..\\A & B.mp3']);
  assert.deepEqual(paths('<playlist version="1"><trackList><track><location>file:///m/T%201.mp3</location></track></trackList></playlist>'), ['file:///m/T%201.mp3']);
});

test('matches playlist lines from other folders, computers and by name', () => {
  const raws = [raw(1), raw(2, { path: '/sd/Al/Song é.mp3' }), raw(3, { path: '/x/Rock/01.mp3' }), raw(4, { path: '/x/Jazz/01.mp3' }), raw(5, { path: '/m/100% Real.mp3' })];
  const u = user();
  const r = L.importLists(u, raws, [list('/m/Mix.m3u', { text: ['t1.MP3', 'C:\\Music\\Al\\Song e\u0301.mp3', '../y/Jazz/01.mp3', 'file:///m/100%25%20Real.mp3', '01.mp3', 'gone.mp3', '#EXTINF:1,A - T3', 'other name.mp3'].join('\n') })]);
  assert.deepEqual(u.playlists[0].ids, [1, 2, 4, 5, 3]);
  assert.equal(u.playlists[0].missed, 2);
  assert.equal(r.added, 1);
});

test('imported playlists follow the original until edited, and stay deleted', () => {
  const raws = [raw(1), raw(2), raw(3)], u = user();
  L.importLists(u, raws, [list('/p/G.m3u', { ids: [1, 2] })]);
  assert.equal(L.importLists(u, raws, [list('/p/G.m3u', { ids: [1, 2] })]).added, 0);
  L.importLists(u, raws, [list('/p/G.m3u', { ids: [1, 2, 3] })]);
  assert.deepEqual(u.playlists[0].ids, [1, 2, 3]);
  const again = user(JSON.parse(JSON.stringify(u)));
  assert.equal(again.playlists[0].mine, false);
  again.playlists[0].mine = true;
  L.importLists(again, raws, [list('/p/G.m3u', { ids: [3] })]);
  assert.deepEqual(again.playlists[0].ids, [1, 2, 3]);
  again.playlists = []; again.skipLists = ['/p/G.m3u'];
  assert.equal(L.importLists(again, raws, [list('/p/G.m3u', { ids: [1] })]).added, 0);
});

test('importing never touches playlists made in Crate, old saves included', () => {
  const u = user({ playlists: [{ id: 4, name: 'Mine', ids: [1] }] });
  assert.equal(u.playlists[0].mine, true);
  L.importLists(u, [raw(1), raw(2)], [list('/p/Mine.m3u', { ids: [2] }), list('/p/Empty.m3u'), list('/p/Lost.m3u', { ids: [99] })]);
  assert.deepEqual(u.playlists.map(p => [p.id, p.name, p.ids]), [[4, 'Mine', [1]], [5, 'Mine', [2]]]);
});

test('playlists sort by name without losing the saved order', () => {
  const lists = ['Road', 'The Best', 'abba', 'Mix 10', 'Mix 2'].map((name, i) => ({ id: i, name, ids: Array(i) }));
  const names = how => L.sortPlaylists(lists, how).map(p => p.name);
  assert.deepEqual(names('name'), ['abba', 'The Best', 'Mix 2', 'Mix 10', 'Road']);
  assert.deepEqual(names('nameDown'), ['Road', 'Mix 10', 'Mix 2', 'The Best', 'abba']);
  assert.equal(names('most')[0], 'Mix 2');
  assert.deepEqual(names('added'), ['Road', 'The Best', 'abba', 'Mix 10', 'Mix 2']);
  const u = user({ playlists: [{ id: 1, name: 'x', ids: [], sort: 'title' }] });
  assert.equal(u.playlists[0].sort, 'title');
  assert.equal(u.settings.listSort, 'name');
});

test('voice index carries names and playlist order', () => {
  const songs = L.buildSongs([raw(1), raw(2)], user());
  const v = L.voiceIndex(songs, [{ name: 'Gym', songs: [songs[1], songs[0]] }]);
  assert.deepEqual(v.songs[0], [1, 'T1', 'A', 'Al']);
  assert.deepEqual(v.playlists, [{ name: 'Gym', ids: [2, 1] }]);
});
