/* Library rules with no screen or phone code in them, so tests/logic.test.js can check them. */
(function (root) {
  'use strict';
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const unknown = s => !s || /^<?unknown( artist| album)?>?$/i.test(s.trim());
  const folderOf = path => path.slice(0, path.lastIndexOf('/'));
  const nameOf = path => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
  const sortKey = s => s.replace(/^(the|a|an)\s+(?=\S)/i, '');
  const compare = (a, b) => collator.compare(sortKey(a), sortKey(b));

  /* Files without tags usually carry "03 - Artist - Title" in the file name. */
  function fromFileName(name) {
    let s = name.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    s = s.replace(/\s*[([](official|lyrics?|audio|video|hd|hq|\d+ ?kbps)[^)\]]*[)\]]/gi, '').trim() || s;
    const bare = s.replace(/^\d{1,3}\s*[-.)]\s*(?=\S)/, '');
    const cut = bare.indexOf(' - ');
    if (cut > 0 && bare.slice(cut + 3).trim()) return { artist: bare.slice(0, cut).trim(), title: bare.slice(cut + 3).trim() };
    return { artist: '', title: bare };
  }

  function cleanSong(raw, edit) {
    const folder = folderOf(raw.path || '');
    const s = Object.assign({}, raw, { folder });
    if (unknown(raw.artist)) {
      const guess = fromFileName(nameOf(raw.path || raw.title || ''));
      s.artist = guess.artist;
      if (!raw.title || raw.title === nameOf(raw.path || '')) s.title = guess.title;
      // Android fills in the folder name when there is no album tag.
      if (raw.album === folder.slice(folder.lastIndexOf('/') + 1)) s.album = '';
    }
    if (unknown(s.album)) s.album = '';
    if (!s.title) s.title = nameOf(raw.path || '') || 'Untitled';
    if (edit) for (const k of ['title', 'artist', 'album']) if (typeof edit[k] === 'string') s[k] = edit[k];
    s.albumEdited = !!(edit && typeof edit.album === 'string');
    s.find = (s.title + ' ' + s.artist + ' ' + s.album).toLowerCase();
    return s;
  }

  function buildSongs(raws, user) {
    const hidden = new Set(user.hiddenFolders), min = user.settings.minSec * 1000;
    return raws.filter(r => r.dur >= min && !hidden.has(folderOf(r.path || '')))
      .map(r => cleanSong(r, user.edits[r.id]));
  }

  const sorts = {
    title: (a, b) => compare(a.title, b.title),
    artist: (a, b) => compare(a.artist || '\uffff', b.artist || '\uffff') || compare(a.title, b.title),
    added: (a, b) => b.added - a.added || compare(a.title, b.title),
    longest: (a, b) => b.dur - a.dur
  };
  /* Playlists in the chosen order. Returns a new array: the saved order is "as added". */
  function sortPlaylists(lists, how) {
    const by = {
      name: (a, b) => compare(a.name, b.name),
      nameDown: (a, b) => compare(b.name, a.name),
      most: (a, b) => b.ids.length - a.ids.length || compare(a.name, b.name)
    }[how];
    return by ? [...lists].sort(by) : [...lists];
  }
  const albumOrder = (a, b) => a.track - b.track || compare(a.title, b.title);

  function group(songs, kind) {
    const map = new Map();
    const put = (key, name, s) => {
      let g = map.get(key);
      if (!g) map.set(key, g = { key, name, songs: [] });
      g.songs.push(s);
    };
    if (kind === 'albums') {
      const byName = new Map();
      for (const s of songs) if (s.album && !s.albumEdited) {
        const key = s.album.toLowerCase() + '|' + s.albumId;
        put(key, s.album, s);
        if (!byName.has(s.album.toLowerCase())) byName.set(s.album.toLowerCase(), key);
      }
      for (const s of songs) if (s.album && s.albumEdited) {
        const n = s.album.toLowerCase();
        put(byName.get(n) || n + '|', s.album, s);
      }
      for (const g of map.values()) {
        g.songs.sort(albumOrder);
        const artists = new Set(g.songs.map(s => s.artist).filter(Boolean));
        g.sub = artists.size > 1 ? 'Various artists' : [...artists][0] || 'Unknown artist';
      }
    } else {
      const field = { artists: 'artist', genres: 'genre', folders: 'folder' }[kind];
      for (const s of songs) {
        const v = s[field] || '';
        if (!v && kind !== 'artists') continue;
        put(v.toLowerCase(), kind === 'folders' ? v.slice(v.lastIndexOf('/') + 1) : v || 'Unknown artist', s);
      }
      for (const g of map.values()) {
        g.songs.sort(kind === 'artists' ? (a, b) => compare(a.album, b.album) || albumOrder(a, b) : sorts.title);
        if (kind === 'folders') g.path = g.songs[0].folder;
      }
    }
    return [...map.values()].sort((a, b) => compare(a.name, b.name));
  }

  function search(songs, text) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const first = words.join(' ');
    return songs.filter(s => words.every(w => s.find.includes(w)))
      .sort((a, b) => b.title.toLowerCase().startsWith(first) - a.title.toLowerCase().startsWith(first) || compare(a.title, b.title));
  }

  /* Whatever is on disk or in a backup file, return something the screens can trust. */
  function normalizeUser(u) {
    u = u && typeof u === 'object' ? u : {};
    const ids = a => (Array.isArray(a) ? a : []).filter(Number.isSafeInteger);
    const strings = a => (Array.isArray(a) ? a : []).filter(x => typeof x === 'string');
    const plain = o => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
    const set = plain(u.settings);
    const pick = (v, allowed, d) => (allowed.includes(v) ? v : d);
    const edits = {}, refs = {};
    for (const [k, e] of Object.entries(plain(u.edits))) {
      const c = {};
      for (const f of ['title', 'artist', 'album']) if (typeof plain(e)[f] === 'string') c[f] = e[f];
      if (Object.keys(c).length) edits[k] = c;
    }
    for (const [k, r] of Object.entries(plain(u.refs)))
      if (typeof plain(r).p === 'string') refs[k] = { p: r.p, z: Number(r.z) || 0 };
    return {
      v: 1,
      playlists: (Array.isArray(u.playlists) ? u.playlists : []).filter(p => p && typeof p.name === 'string')
        .map((p, i) => ({ id: Number.isSafeInteger(p.id) ? p.id : i + 1, name: p.name, ids: ids(p.ids), src: typeof p.src === 'string' ? p.src : '', mine: !!p.mine || !p.src, missed: Number(p.missed) || 0, sort: pick(p.sort, ['', 'title', 'artist'], '') })),
      skipLists: strings(u.skipLists), // imported playlists the user deleted
      favs: [...new Set(ids(u.favs))],
      edits, refs,
      hiddenFolders: strings(u.hiddenFolders),
      requests: (Array.isArray(u.requests) ? u.requests : []).filter(r => r && typeof r.text === 'string')
        .map(r => ({ text: r.text, at: Number(r.at) || 0 })).slice(0, 30),
      settings: {
        theme: pick(set.theme, ['auto', 'light', 'dark'], 'auto'),
        accent: pick(set.accent, ['marigold', 'coral', 'teal', 'sky'], 'marigold'),
        minSec: pick(set.minSec, [0, 30, 60], 30),
        sort: pick(set.sort, Object.keys(sorts), 'title'),
        listSort: pick(set.listSort, ['name', 'nameDown', 'most', 'added'], 'name'),
        checkedAt: Number(set.checkedAt) || 0
      }
    };
  }

  /*
   * Android gives a song a new number when its file moves or the phone changes. Playlists remember
   * each song's path and size too, and this points them at the new number. Songs that are simply
   * missing stay in the playlist and come back if the file does.
   */
  function reconcile(user, raws) {
    if (!raws.length) return false;
    const have = new Map(raws.map(r => [r.id, r]));
    const byPath = new Map(), byFile = new Map();
    const fileKey = (path, size) => nameOf(path).toLowerCase() + '|' + size;
    for (const r of raws) { byPath.set(r.path, r.id); byFile.set(fileKey(r.path, r.size), r.id); }
    const swap = {};
    for (const [id, ref] of Object.entries(user.refs)) {
      const now = have.get(Number(id));
      if (now && (now.path === ref.p || fileKey(now.path, now.size) === fileKey(ref.p, ref.z))) continue;
      const found = byPath.get(ref.p) || byFile.get(fileKey(ref.p, ref.z));
      if (found && found !== Number(id)) swap[id] = found;
    }
    let changed = Object.keys(swap).length > 0;
    if (changed) {
      const to = id => swap[id] || id;
      user.playlists.forEach(p => { p.ids = p.ids.map(to); });
      user.favs = [...new Set(user.favs.map(to))];
      const moved = {};
      for (const [id, e] of Object.entries(user.edits)) moved[to(id)] = e;
      user.edits = moved;
    }
    const used = new Set([...user.favs, ...user.playlists.flatMap(p => p.ids), ...Object.keys(user.edits).map(Number)]);
    const refs = {};
    for (const id of used) {
      const r = have.get(id), old = user.refs[id];
      if (r) refs[id] = { p: r.path, z: r.size }; else if (old) refs[id] = old;
      if (r && (!old || old.p !== r.path || old.z !== r.size)) changed = true;
    }
    user.refs = refs;
    return changed;
  }

  /* The song paths written in a playlist file, with the "Artist - Title" hint where there is one. */
  function readPlaylistFile(text) {
    text = text.replace(/^\ufeff/, '');
    const unXml = s => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (m, e) => {
      const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
      if (named) return named;
      const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
      return code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
    const out = [];
    if (/<(smil|playlist)[\s>]/i.test(text)) {
      for (const m of text.matchAll(/<media[^>]*\ssrc=(["'])(.*?)\1|<location>([\s\S]*?)<\/location>/gi)) out.push({ path: unXml((m[2] || m[3] || '').trim()), hint: '' });
    } else if (/^\s*\[playlist\]/i.test(text)) {
      for (const m of text.matchAll(/^\s*File\d+\s*=\s*(.+)$/gim)) out.push({ path: m[1].trim(), hint: '' });
    } else {
      let hint = '';
      for (const line of text.split(/\r\n|\r|\n/).map(l => l.trim())) {
        if (/^#EXTINF/i.test(line)) hint = line.slice(line.indexOf(',') + 1).trim();
        else if (line && line[0] !== '#') { out.push({ path: line, hint }); hint = ''; }
      }
    }
    return out.filter(e => e.path && !/^https?:/i.test(e.path));
  }

  /* Finds the song a playlist line means, even when the file was written for another folder or phone. */
  function songFinder(raws) {
    const byPath = new Map(), byFile = new Map(), byName = new Map();
    const push = (m, k, r) => { const a = m.get(k); if (a) a.push(r); else m.set(k, [r]); };
    const fold = s => s.normalize('NFC').toLowerCase();
    const file = p => p.slice(p.lastIndexOf('/') + 1);
    for (const r of raws) {
      const p = fold(r.path || '');
      byPath.set(p, r.id); push(byFile, file(p), { id: r.id, parts: p.split('/').reverse() });
      push(byName, fold(r.artist + ' - ' + r.title), r.id);
    }
    const tidy = (p, folder) => {
      p = p.replace(/^file:\/\/(localhost)?/i, '').replace(/\\/g, '/');
      if (!/^(\/|[a-z]:)/i.test(p)) p = folder + '/' + p;
      const out = [];
      for (const part of p.split('/')) if (part === '..') out.pop(); else if (part !== '.') out.push(part);
      return fold(out.join('/'));
    };
    const at = p => {
      if (byPath.has(p)) return byPath.get(p);
      const same = byFile.get(file(p));
      if (!same) return 0;
      // Several files share the name: take the one whose folders agree most.
      const want = p.split('/').reverse();
      const score = c => { let n = 0; while (n < want.length && want[n] === c.parts[n]) n++; return n; };
      const best = same.map(c => [score(c), c.id]).sort((a, b) => b[0] - a[0]);
      return best.length > 1 && best[0][0] === best[1][0] && best[0][0] < 2 ? 0 : best[0][1];
    };
    return (entry, folder) => {
      let id = at(tidy(entry.path, folder));
      if (!id && entry.path.includes('%')) { try { id = at(tidy(decodeURIComponent(entry.path), folder)); } catch (e) { /* a real percent sign */ } }
      if (!id && entry.hint) { const named = byName.get(fold(entry.hint)); if (named) id = named[0]; }
      return id;
    };
  }

  /*
   * Copies playlists found on the phone into Crate. A copy keeps following the original until the user
   * changes it in Crate (mine), and one the user deleted stays deleted (skipLists).
   */
  function importLists(user, raws, found) {
    const result = { added: 0, updated: 0, unmatched: 0 };
    if (!raws.length) return result;
    const have = new Set(raws.map(r => r.id)), find = songFinder(raws), best = new Map();
    for (const f of found) {
      const direct = f.ids.filter(id => have.has(id)), entries = f.text ? readPlaylistFile(f.text) : [];
      const folder = folderOf(f.path || '');
      const read = entries.map(e => find(e, folder)).filter(Boolean);
      const ids = [...new Set(read.length > direct.length ? read : direct)];
      const size = Math.max(f.ids.length, entries.length);
      const missed = Math.max(0, size - (read.length > direct.length ? read : direct).length);
      const old = best.get(f.key);
      if (!old || ids.length > old.ids.length) best.set(f.key, { key: f.key, name: (f.name || nameOf(f.path || '') || 'Playlist').trim(), ids, missed, size });
    }
    let next = Math.max(0, ...user.playlists.map(p => p.id));
    for (const f of best.values()) {
      if (user.skipLists.includes(f.key)) continue;
      if (!f.ids.length) { if (f.size) result.unmatched++; continue; }
      const same = f.ids.join();
      const old = user.playlists.find(p => p.src === f.key);
      if (old) {
        if (!old.mine && old.ids.join() !== same) { old.ids = f.ids; old.missed = f.missed; result.updated++; }
      } else if (!user.playlists.some(p => p.name.toLowerCase() === f.name.toLowerCase() && p.ids.join() === same)) {
        user.playlists.push({ id: ++next, name: f.name, ids: f.ids, src: f.key, mine: false, missed: f.missed });
        result.added++;
      }
    }
    return result;
  }

  function smartLists(songs, stats, favs) {
    const plays = id => (stats[id] || [0, 0])[0], last = id => (stats[id] || [0, 0])[1];
    const fav = new Set(favs);
    return [
      { id: 'favs', name: 'Favorites', songs: songs.filter(s => fav.has(s.id)).sort(sorts.title) },
      { id: 'added', name: 'Recently added', songs: [...songs].sort(sorts.added).slice(0, 100) },
      { id: 'recent', name: 'Recently played', songs: songs.filter(s => last(s.id)).sort((a, b) => last(b.id) - last(a.id)).slice(0, 100) },
      { id: 'most', name: 'Most played', songs: songs.filter(s => plays(s.id)).sort((a, b) => plays(b.id) - plays(a.id)).slice(0, 100) },
      { id: 'never', name: 'Never played', songs: songs.filter(s => !plays(s.id)).sort(sorts.title) }
    ];
  }

  /* What a voice request can find. Written to the phone so it works while the screens are closed. */
  function voiceIndex(songs, lists) {
    return {
      songs: songs.map(s => [s.id, s.title, s.artist, s.album]),
      playlists: lists.map(l => ({ name: l.name, ids: l.songs.map(s => s.id) }))
    };
  }

  function moved(list, from, to) {
    const out = [...list];
    out.splice(to, 0, out.splice(from, 1)[0]);
    return out;
  }

  function time(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    const two = n => String(n).padStart(2, '0');
    return h ? h + ':' + two(m) + ':' + two(s % 60) : m + ':' + two(s % 60);
  }
  function total(songs) {
    const min = Math.round(songs.reduce((t, s) => t + s.dur, 0) / 60000);
    return min < 60 ? min + ' min' : Math.floor(min / 60) + ' hr ' + (min % 60) + ' min';
  }
  const count = (n, word) => n.toLocaleString() + ' ' + word + (n === 1 ? '' : 's');
  const letter = s => { const c = sortKey(s).normalize('NFD').charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : '#'; };
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

  /* The message sent to Claude. It has to make sense in a brand new chat. */
  function requestText(want, app, problem) {
    const lines = [
      'Please update my Android music player app, Crate.', '',
      'What I want:', want.trim() || 'Fix the problem described below.', ''
    ];
    if (problem) lines.push('Problem report saved by the app:', problem.slice(0, 3000), '');
    lines.push(
      app.repo ? 'The code is on GitHub at https://github.com/' + app.repo : 'The code is in my Crate project on GitHub.',
      'Read CLAUDE.md there first. It explains how the app is built and how to ship an update.',
      'I am not a programmer, so explain in plain words and make the change for me. When it is done, push to the main branch so the app can update itself.',
      '', 'Installed version: ' + app.version, 'Phone: ' + app.phone
    );
    return lines.join('\n');
  }

  const api = { cleanSong, fromFileName, buildSongs, sorts, group, search, normalizeUser, reconcile, readPlaylistFile, importLists, sortPlaylists, smartLists, voiceIndex, moved, time, total, count, letter, escapeHtml, requestText, folderOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
