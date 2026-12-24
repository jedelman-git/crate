const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const www = path.join(__dirname, '../app/src/main/assets/www/');
const L = require(www + 'logic.js');
const box = {}; new Function('window', fs.readFileSync(www + 'words.js', 'utf8'))(box); const BASE = box.BASE_WORDS;
const user = () => L.normalizeUser({});

test('starting deck is sound', () => {
  assert.ok(BASE.length >= 484);
  assert.equal(new Set(BASE.map(w => w.id)).size, BASE.length);
  assert.ok(BASE.every(w => w.h && w.e));
});
test('reads a line in any usual shape', () => {
  const he = 'לְהִתְלַהֵב', want = { h: he, e: 'To get excited' };
  for (const s of [`${he} - To get excited`, `To get excited - ${he}`, `${he} = To get excited`, `${he}\tTo get excited`, `12. ${he} – To get excited`,
    `• ${he}: To get excited`, `${he} To get excited`, `To get excited ${he}`, `${he} (To get excited)`, `To get excited (${he})`, `\u200F${he} | To get excited`])
    assert.deepEqual(L.parseLine(s), want, s);
  assert.deepEqual(L.parseLine('שִׁתַּפְתִּי - I shared (past tense of לְשַׁתֵּף)'), { h: 'שִׁתַּפְתִּי', e: 'I shared (past tense of לְשַׁתֵּף)' });
  assert.deepEqual(L.parseLine('מְבִיךְ / מְבִיכָה - Awkward / well-known'), { h: 'מְבִיךְ / מְבִיכָה', e: 'Awkward / well-known' });
  assert.equal(L.parseLine('just English'), null);
  assert.equal(L.parseLine('רק עברית'), null);
});
test('every word in the deck survives being exported and read back', () => {
  const r = L.parseFile('hebrew-words.csv', L.toCsv(BASE));
  assert.equal(r.words.length, BASE.length);
  r.words.forEach((w, i) => { assert.equal(w.h, BASE[i].h); assert.equal(w.e, BASE[i].e); });
  assert.equal(L.addWords(BASE, user(), r.words, 1).length, 0);
});
test('every word in the deck can be pasted as a line', () => {
  const r = L.parseText(BASE.map(w => `${w.h} - ${w.e}`).join('\n'));
  assert.equal(r.words.length, BASE.length, r.bad.join('\n'));
  assert.equal(L.addWords(BASE, user(), r.words, 1).length, 0);
});
test('reads a flashcard page, a table and JSON', () => {
  const data = JSON.stringify([{ h: 'חָדָשׁ', e: 'New', ex: [['זֶה חָדָשׁ', 'This is new']] }]);
  assert.deepEqual(L.parseFile('a.html', `<!DOCTYPE html><script id="data" type="application/json">${data}</script>`).words, [{ h: 'חָדָשׁ', e: 'New', ex: [['זֶה חָדָשׁ', 'This is new']] }]);
  assert.deepEqual(L.parseFile('a.html', '<table><tr><th>Hebrew</th><th>English</th></tr><tr><td>1</td><td><b>חדש</b></td><td>New &amp; fresh</td></tr></table>').words, [{ h: 'חדש', e: 'New & fresh' }]);
  assert.equal(L.parseFile('a.json', data).words.length, 1);
});
test('adding skips repeats but keeps different words', () => {
  const u = user(), n = L.addWords(BASE, u, [{ h: 'חָדָשׁ', e: 'New' }, { h: 'חָדָשׁ', e: 'New' }, { h: 'צפוי', e: 'Predictable / Expected' }, { h: 'צָפוּי', e: 'x' }, { h: 'צפוי', e: 'Foreseen' }], 5);
  assert.deepEqual(n.map(w => w.e), ['New', 'Foreseen']);
  assert.equal(new Set(u.added.map(w => w.id)).size, 2);
  assert.equal(L.deck(BASE, u).length, BASE.length + 2);
});
test('a round is always exactly 100 cards', () => {
  assert.equal(new Set(L.pickRound(BASE, {})).size, 100);
  assert.equal(L.pickRound(BASE.slice(0, 7), {}).length, 100);
  assert.equal(L.pickRound([], {}).length, 0);
});
test('missed and new words come first, and the whole deck comes around', () => {
  const u = user(); let now = 1000;
  const play = miss => { L.ensureRound(L.deck(BASE, u), u); const ids = u.session.ids.slice(); ids.forEach((id, i) => L.mark(u, id, i >= miss, ++now)); u.session = null; return ids; };
  const first = play(10); L.addWords(BASE, u, [{ h: 'חָדָשׁ', e: 'New' }], 7);
  const second = play(0);
  assert.ok(first.slice(0, 10).every(id => second.includes(id)));
  assert.ok(second.includes(u.added[0].id));
  for (let i = 0; i < 4; i++) play(0);
  assert.equal(L.deck(BASE, u).filter(w => !u.stats[w.id]).length, 0);
});
test('a round in progress survives saving and deleted words', () => {
  let u = user(); L.ensureRound(BASE, u); for (let i = 0; i < 30; i++) L.mark(u, u.session.ids[i], i % 3 > 0, i + 1);
  u.gone[u.session.ids[50]] = 1; const gone = u.session.ids[50];
  u = L.normalizeUser(JSON.parse(JSON.stringify(u))); const words = L.deck(BASE, u); L.ensureRound(words, u);
  assert.equal(u.session.at, 30); assert.equal(u.session.missed.length, 10); assert.equal(u.session.ids.length, 100);
  assert.ok(!u.session.ids.includes(gone)); assert.ok(u.session.ids.every(Boolean));
});
test('search ignores niqqud', () => assert.ok(L.find(BASE, 'צפוי').length >= 1));
