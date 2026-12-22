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
