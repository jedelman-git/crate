/* Rules with no screen code: reading word files, the deck, choosing the cards. Tested in tests/. */
(function (root) {
  'use strict';
  const ROUND = 30, FIRST = 12; // cards in a round; at most this many missed, and this many new, go in first
  const HEB = /[\u05D0-\u05EA]/, LAT = /[A-Za-z\u00C0-\u024F]/;
  const tidy = s => String(s == null ? '' : s).replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  const pointed = s => tidy(s).normalize('NFD').replace(/[?!.,]+$/, '');            // niqqud kept, mark order ignored
  const bare = s => pointed(s).replace(/[\u0591-\u05C7]/g, '');                      // niqqud removed
  const plain = s => bare(s).replace(/[\u0300-\u036f]/g, '').toLowerCase();

  /* ---- the owner's saved data. Anything new saved there must be added here, or it is dropped. ---- */
  function normalizeUser(u) {
    u = u && typeof u === 'object' ? u : {};
    const obj = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
    const s = { ...obj(u.session) }, set = obj(u.settings);
    if (Array.isArray(s.ids) && s.ids.length > ROUND) { // saved when rounds were longer
      s.ids = s.ids.slice(0, ROUND); s.at = Math.min(s.at | 0, ROUND);
      s.missed = (Array.isArray(s.missed) ? s.missed : []).filter(i => i < ROUND);
    }
    return {
      v: 1,
      added: (Array.isArray(u.added) ? u.added : []).filter(w => w && w.id && w.h && w.e),
      edits: obj(u.edits), gone: obj(u.gone),
      stats: obj(u.stats),                       // id -> [seen, missed, right in a row, when last seen]
      settings: { front: ['en', 'he', 'mix'].includes(set.front) ? set.front : 'en' },
      session: Array.isArray(s.ids) && s.ids.length ? { ids: s.ids, at: Math.max(0, s.at | 0), missed: Array.isArray(s.missed) ? s.missed : [] } : null,
      rounds: Math.max(0, u.rounds | 0)
    };
  }

  /* Newest first: the owner's words, then the starting deck. */
  function deck(base, user) {
    const mine = user.added.map(w => ({ ...w, mine: true })).reverse();
    return mine.concat(base).filter(w => !user.gone[w.id]).map(w => user.edits[w.id] ? { ...w, ...user.edits[w.id] } : w);
  }

  /* ---- reading words ---- */
  const cutEnds = s => tidy(s).replace(/^[\s\-–—=:|•*·,;]+|[\s\-–—=:|•*·,;]+$/g, '').trim();
  function sides(a, b) {
    a = cutEnds(a); b = cutEnds(b);
    if (HEB.test(a) && !LAT.test(a) && LAT.test(b)) return { h: a, e: b };
    if (HEB.test(b) && !LAT.test(b) && LAT.test(a)) return { h: b, e: a };
    return null;
  }
  function parseLine(line) {
    line = tidy(line.replace(/\t/g, ' | ')).replace(/^\s*(?:[•*·]|\d+\s*[.)])\s*/, '');
    if (!HEB.test(line) || !LAT.test(line)) return null;
    // A clear divider first: - – — = : | or a tab.
    const cut = /\s*\|\s*|\s+[-–—]+\s+|\s*[=:]\s*/g;
    let m;
    while ((m = cut.exec(line))) {
      const p = sides(line.slice(0, m.index), line.slice(m.index + m[0].length));
      if (p) return p;
    }
    // Otherwise split where one alphabet hands over to the other.
    const h = line.search(HEB), l = line.search(LAT);
    if (h < l) {
      let i = l;
      while (i > 0 && /[("'\[]/.test(line[i - 1])) i--;
      let e = line.slice(i);
      if (/^\([^()]*\)$/.test(e)) e = e.slice(1, -1);
      return sides(line.slice(0, i), e);
    }
    const p = sides(line.slice(0, h).replace(/[("\[]\s*$/, ''), line.slice(h).replace(/[)"\]]\s*$/, ''));
    return p;
  }
  /* Three tenses: [past, English, present, English, future, English], or null. */
  function tenses(cells) {
    const t = cells.slice(0, 6).map(tidy);
    return t.length === 6 && t.every((c, i) => i % 2 ? LAT.test(c) : HEB.test(c)) ? t : null;
  }
  /* word | meaning | past | English | present | English | future | English */
  function parseFull(line) {
    const c = line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split(/[|\t]/).map(tidy);
    const w = c.length >= 8 && sides(c[0], c[1]), t = w && tenses(c.slice(2));
    return t ? { ...w, t } : null;
  }
  function parseText(text) {
    const words = [], bad = [];
    for (const raw of String(text).split(/\r?\n/)) {
      if (!tidy(raw)) continue;
      if (/^[\s|:-]+$/.test(raw)) continue; // a table's divider row
      const p = parseFull(raw) || parseLine(raw);
      if (p) words.push(p); else bad.push(tidy(raw));
    }
    return { words, bad };
  }
  function csvRows(text, comma) {
    const rows = []; let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
      else if (c === '"' && !cell) quoted = true;
      else if (c === comma) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function fromRows(rows) {
    const words = [], bad = [];
    for (const row of rows) {
      const cells = row.map(tidy);
      const h = cells.findIndex(c => HEB.test(c) && !LAT.test(c));
      let e = h < 0 ? -1 : cells.findIndex((c, i) => i > h && LAT.test(c));
      if (h > 0 && e < 0) e = cells.findIndex((c, i) => i < h && LAT.test(c));
      if (e >= 0) { const t = tenses(cells.slice(Math.max(h, e) + 1)); words.push(t ? { h: cells[h], e: cells[e], t } : { h: cells[h], e: cells[e] }); }
      else if (cells.some(c => HEB.test(c))) bad.push(cells.filter(Boolean).join(' '));
    }
    return { words, bad };
  }
  function fromJson(data) {
    const list = Array.isArray(data) ? data : data && (data.words || data.cards || data.added) || [];
    const words = [];
    for (const x of Array.isArray(list) ? list : []) {
      if (!x || typeof x !== 'object') continue;
      const h = tidy(x.h || x.he || x.hebrew || x.Hebrew), e = tidy(x.e || x.en || x.english || x.English);
      if (!HEB.test(h) || !e) continue;
      const ex = (Array.isArray(x.ex) ? x.ex : []).filter(p => Array.isArray(p) && p[0]).map(p => [tidy(p[0]), tidy(p[1])]);
      const t = Array.isArray(x.t) ? tenses(x.t) : null;
      words.push({ h, e, ...(ex.length ? { ex } : {}), ...(t ? { t } : {}) });
    }
    return { words, bad: [] };
  }
  /* Any text, CSV, JSON or flashcard web page. Never runs anything in the file. */
  function parseFile(name, text) {
    text = String(text);
    const ext = (String(name).match(/\.([a-z0-9]+)$/i) || [])[1] || '';
    const json = t => { try { return fromJson(JSON.parse(t)); } catch (e) { return null; } };
    if (/^\s*[\[{]/.test(text)) { const r = json(text); if (r && r.words.length) return r; }
    if (/^html?$/i.test(ext) || /^\s*<(!doctype|html)/i.test(text)) {
      for (const m of text.matchAll(/<script[^>]*application\/json[^>]*>([\s\S]*?)<\/script>/gi)) {
        const r = json(m[1]); if (r && r.words.length) return r;
      }
      const clean = s => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      const body = text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
      const rows = [...body.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map(r => [...r[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => clean(c[1])));
      const r = fromRows(rows); if (r.words.length) return r;
      return parseText(clean(body.replace(/<(br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, '\n')));
    }
    if (/^csv$/i.test(ext)) {
      const first = text.slice(0, text.search(/\r?\n|$/));
      const r = fromRows(csvRows(text, first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ','));
      if (r.words.length) return r;
    }
    return parseText(text);
  }

  /* Returns the words added; .filled counts words of the owner's that were there and only gained sentences.
     Same word = same Hebrew with niqqud; or, when one side has no niqqud, same letters and same meaning. */
  function addWords(base, user, words, now) {
    const all = deck(base, user), exact = new Set(all.map(w => pointed(w.h)));
    const loose = new Map();
    const remember = w => { const k = bare(w.h); if (!loose.has(k)) loose.set(k, []); loose.get(k).push(w); };
    all.forEach(remember);
    let n = user.added.length;
    const fresh = []; fresh.filled = 0;
    const own = new Map(user.added.filter(w => !user.gone[w.id]).map(w => [pointed((user.edits[w.id] || w).h), w]));
    for (const w of words) {
      const k = pointed(w.h), b = bare(w.h);
      if (!b || !tidy(w.e)) continue;
      if (exact.has(k)) { const o = own.get(k); if (w.t && o && !o.t) { o.t = w.t; fresh.filled++; } continue; }
      if ((loose.get(b) || []).some(o => (k === b || pointed(o.h) === b) && plain(o.e) === plain(w.e))) continue;
      const add = { id: 'u:' + now.toString(36) + ':' + (n++).toString(36), h: tidy(w.h), e: tidy(w.e), at: now };
      if (w.ex) add.ex = w.ex;
      if (w.t) add.t = w.t;
      fresh.push(add); exact.add(k); remember(add);
    }
    user.added = user.added.concat(fresh);
    return fresh;
  }

  /* ---- choosing and marking cards ---- */
  function shuffle(a, rnd) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  /* Some missed words, some new words of the owner's, then whatever has waited longest. */
  function pickRound(words, stats, rnd) {
    rnd = rnd || Math.random;
    if (!words.length) return [];
    const st = w => stats[w.id] || [0, 0, 0, 0];
    const waited = shuffle(words, rnd).sort((a, b) => st(a)[3] - st(b)[3]);
    const chosen = new Set(), take = (list, max) => { for (const w of list) { if (max <= 0 || chosen.size >= ROUND) break; if (!chosen.has(w.id)) { chosen.add(w.id); max--; } } };
    take(waited.filter(w => st(w)[0] && !st(w)[2]), FIRST);
    take(waited.filter(w => w.mine && !st(w)[0]), FIRST);
    take(waited, ROUND);
    let ids = shuffle([...chosen], rnd);
    while (ids.length < ROUND) ids = ids.concat(shuffle([...chosen], rnd)).slice(0, ROUND); // short list: go around again
    return ids;
  }
  function mark(user, id, knew, now) {
    const s = user.stats[id] || [0, 0, 0, 0];
    user.stats[id] = [s[0] + 1, s[1] + (knew ? 0 : 1), knew ? s[2] + 1 : 0, now];
    if (!knew) user.session.missed.push(user.session.at);
    user.session.at++;
  }
  /* A round in progress survives leaving; a word deleted meanwhile is swapped for another. */
  function ensureRound(words, user, rnd) {
    const have = new Set(words.map(w => w.id));
    if (!words.length) { user.session = null; return null; }
    if (!user.session) user.session = { ids: pickRound(words, user.stats, rnd), at: 0, missed: [] };
    const s = user.session;
    if (s.ids.slice(s.at).some(id => !have.has(id))) {
      const spare = pickRound(words, user.stats, rnd), used = new Set(s.ids);
      const fresh = spare.filter(id => !used.has(id));
      s.ids = s.ids.map((id, i) => i < s.at || have.has(id) ? id : fresh.pop() || spare[i % spare.length]);
    }
    return s;
  }

  function toCsv(words) {
    const q = v => '"' + String(v).replace(/"/g, '""') + '"';
    return '\uFEFF' + [['Hebrew', 'English', 'Past', 'Past English', 'Present', 'Present English', 'Future', 'Future English', 'Examples']].concat(words.map(w => [w.h, w.e, ...(w.t || ['', '', '', '', '', '']), (w.ex || []).map(x => x.join(' / ')).join(' | ')])).map(r => r.map(q).join(',')).join('\r\n');
  }
  function find(words, text) {
    const q = plain(text);
    return q ? words.filter(w => plain(w.h).includes(q) || plain(w.e).includes(q)) : words;
  }

  root.Logic = { ROUND, normalizeUser, deck, parseLine, parseText, parseFile, addWords, pickRound, ensureRound, mark, toCsv, find };
  if (typeof module !== 'undefined') module.exports = root.Logic;
})(typeof window !== 'undefined' ? window : globalThis);
