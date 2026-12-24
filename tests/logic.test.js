const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const www = path.join(__dirname, '../app/src/main/assets/www/');
const L = require(www + 'logic.js');
const box = {}; new Function('window', fs.readFileSync(www + 'words.js', 'utf8'))(box); const BASE = box.BASE_WORDS;
new Function('window', fs.readFileSync(www + 'sentences.js', 'utf8'))(box);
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
test('every deck word has past, present and future sentences', () => {
  for (const w of BASE) { const t = box.SENTENCES[w.id]; assert.ok(t && t.length === 6 && t.every((s, i) => (i % 2 ? /[A-Za-z]/ : /[א-ת]/).test(s)), w.h); }
  assert.equal(new Set(Object.values(box.SENTENCES).flat().filter((s, i) => i % 2 === 0)).size, BASE.length * 3);
});
test('sentences come in with words, attach to words already added, and survive a saved copy', () => {
  const line = 'לַחֲלוֹם | To dream | חלמתי עליך. | I dreamed about you. | אני חולם. | I am dreaming. | נחלום. | We will dream.';
  const u = user(); L.addWords(BASE, u, L.parseText('לַחֲלוֹם - To dream').words, 1); assert.ok(!u.added[0].t);
  const r = L.parseText('| ' + line + ' |\n|---|---|'); assert.equal(r.bad.length, 0);
  const n = L.addWords(BASE, u, r.words, 2); assert.equal(n.length, 0); assert.equal(n.filled, 1); assert.equal(u.added[0].t[4], 'נחלום.');
  assert.deepEqual(L.normalizeUser(JSON.parse(JSON.stringify(u))).added[0].t, u.added[0].t);
  assert.deepEqual(L.parseFile('a.csv', L.toCsv(u.added)).words[0].t, u.added[0].t);
});
test('a round saved when rounds were 100 cards is shortened', () => {
  const ids = BASE.slice(0, 100).map(w => w.id);
  const a = L.normalizeUser({ session: { ids, at: 12, missed: [3] } }).session; assert.equal(a.ids.length, 30); assert.equal(a.at, 12);
  const b = L.normalizeUser({ session: { ids, at: 60, missed: [3, 55] } }).session; assert.equal(b.at, 30); assert.deepEqual(b.missed, [3]);
});
test('a round is always exactly 30 cards', () => {
  assert.equal(new Set(L.pickRound(BASE, {})).size, 30);
  assert.equal(L.pickRound(BASE.slice(0, 7), {}).length, 30);
  assert.equal(L.pickRound([], {}).length, 0);
});
test('missed and new words come first, and the whole deck comes around', () => {
  const u = user(); let now = 1000;
  const play = miss => { L.ensureRound(L.deck(BASE, u), u); const ids = u.session.ids.slice(); ids.forEach((id, i) => L.mark(u, id, i >= miss, ++now)); u.session = null; return ids; };
  const first = play(10); L.addWords(BASE, u, [{ h: 'חָדָשׁ', e: 'New' }], 7);
  const second = play(0);
  assert.ok(first.slice(0, 10).every(id => second.includes(id)));
  assert.ok(second.includes(u.added[0].id));
  for (let i = 0; i < 16; i++) play(0);
  assert.equal(L.deck(BASE, u).filter(w => !u.stats[w.id]).length, 0);
});
test('a round in progress survives saving and deleted words', () => {
  let u = user(); L.ensureRound(BASE, u); for (let i = 0; i < 15; i++) L.mark(u, u.session.ids[i], i % 3 > 0, i + 1);
  u.gone[u.session.ids[20]] = 1; const gone = u.session.ids[20];
  u = L.normalizeUser(JSON.parse(JSON.stringify(u))); const words = L.deck(BASE, u); L.ensureRound(words, u);
  assert.equal(u.session.at, 15); assert.equal(u.session.missed.length, 5); assert.equal(u.session.ids.length, 30);
  assert.ok(!u.session.ids.includes(gone)); assert.ok(u.session.ids.every(Boolean));
});
test('search ignores niqqud', () => assert.ok(L.find(BASE, 'צפוי').length >= 1));
