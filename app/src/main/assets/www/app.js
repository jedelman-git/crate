/* Screens and taps. Rules live in logic.js; the phone answers through window.onNative(event, data). */
(function () {
  'use strict';
  const L = window.Logic, BASE = window.BASE_WORDS.map(w => window.SENTENCES[w.id] ? { ...w, t: window.SENTENCES[w.id] } : w), $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const call = (name, data) => window.Native.call(name, JSON.stringify(data || {}));
  const review = new URLSearchParams(location.search).get('screen') === 'review';
  const count = (n, one, many) => n.toLocaleString() + ' ' + (n === 1 ? one : many || one + 's');

  let app = {}, user = L.normalizeUser({}), loaded = false, words = [], tab = '', search = '', shown = false;
  let sheet = null, update = { state: '' }, limit = 80;
  const refresh = () => { words = L.deck(BASE, user); };
  const save = () => { refresh(); call('save', user); };
  const word = id => words.find(w => w.id === id);

  function toast(text) { const t = $('toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3200); }

  /* ---------- review ---------- */
  const COURSE = 10;
  /* One stone per card, ten to a course; every other course starts with a half stone's gap, like a real wall. */
  function wall(s) {
    const missed = new Set(s.missed); let out = '';
    for (let r = 0; r * COURSE < L.ROUND; r++) {
      let c = r % 2 ? '<i class="half" style="background:none"></i>' : '';
      for (let i = r * COURSE; i < Math.min(L.ROUND, r * COURSE + COURSE); i++) c += `<i class="${i < s.at ? (missed.has(i) ? 'no' : 'ok') : i === s.at ? 'now' : ''}"></i>`;
      out += `<div class="course">${c}${r % 2 || L.ROUND <= COURSE ? '' : '<i class="half" style="background:none"></i>'}</div>`;
    }
    return `<div class="wall" role="img" aria-label="${s.at} of ${L.ROUND} cards done">${out}</div>`;
  }
  const heb = (cls, t) => `<div class="${cls} he${t.length > 16 ? ' long' : ''}" lang="he">${esc(t)}</div>`;
  const eng = (cls, t) => `<div class="${cls}" dir="auto">${esc(t)}</div>`;
  /* Past, present and future; words without them show whatever examples they came with. */
  const sentences = w => {
    const one = (he, en, tag) => `<div class="ex">${tag ? `<small>${tag}</small>` : ''}<div class="he" lang="he">${esc(he)}</div><span dir="auto">${esc(en)}</span></div>`;
    return w.t ? ['Past', 'Present', 'Future'].map((tag, i) => one(w.t[i * 2], w.t[i * 2 + 1], tag)).join('') : (w.ex || []).slice(0, 3).map(x => one(x[0], x[1])).join('');
  };
  const hebrewFirst = () => user.settings.front === 'he' || (user.settings.front === 'mix' && user.session.at % 2 === 1);
  function drawReview() {
    const before = JSON.stringify(user.session), s = L.ensureRound(words, user);
    if (!s) { $('page').innerHTML = '<div class="done"><h1>Your word list is empty</h1><p>Open Hebrew Gate and add some words first.</p><button class="btn" data-do="leave">Go to home screen</button></div>'; return; }
    if (JSON.stringify(s) !== before) save();
    if (s.at >= L.ROUND) {
      const good = L.ROUND - s.missed.length;
      $('page').innerHTML = `<div class="done">${wall(s)}<div class="big">${good} / ${L.ROUND}</div><p class="soft">${s.missed.length ? `You knew ${good}. The ${count(s.missed.length, 'word')} you missed will come back soon.` : 'You knew every one.'}</p><button class="btn" data-do="youtube">Open YouTube</button></div>`;
      return;
    }
    const w = word(s.ids[s.at]), flip = hebrewFirst();
    const front = flip ? heb('front', w.h) : eng('front', w.e), back = flip ? eng('back', w.e) : heb('back', w.h);
    $('page').innerHTML = `<div class="top"><b>Card ${s.at + 1} of ${L.ROUND}</b><button class="link" data-do="leave">Leave</button></div>${wall(s)}
      <button class="flip" data-do="flip" aria-label="Switch to ${flip ? 'English' : 'Hebrew'} first">${flip ? 'Hebrew → English' : 'English → Hebrew'}<b>Switch</b></button>
      <div class="card" ${shown ? '' : 'data-do="show"'}><div class="in">${front}${shown ? back + sentences(w) : ''}</div></div>
      <div class="acts">${shown ? '<button class="btn gold" data-do="missed">Missed it</button><button class="btn" data-do="knew">Knew it</button>' : '<button class="btn" data-do="show">Show answer</button>'}</div>`;
  }
  let lastMark = 0;
  function answer(knew) {
    if (!shown || Date.now() - lastMark < 250) return; // a double tap must not answer two cards
    lastMark = Date.now();
    L.mark(user, user.session.ids[user.session.at], knew, Date.now());
    shown = false; save(); drawReview();
  }

  /* ---------- gate tab ---------- */
  function drawGate() {
    const seen = words.filter(w => user.stats[w.id]).length, missed = words.filter(w => user.stats[w.id] && !user.stats[w.id][2]);
    const u = { '': '', checking: 'Checking…', current: 'You have the newest version.', permission: 'Allow installs from Hebrew Gate, come back, and tap Install again.', ready: 'Tap Update or Install in the window that opened.', error: update.text }[update.state];
    const on = app.gateOn;
    $('page').innerHTML = `<h1>Hebrew Gate</h1>
      ${on ? '<div class="state"><strong>The gate is on</strong><span class="soft">YouTube opens after ${L.ROUND} cards. Then you can close and reopen it freely for 15 minutes.</span></div>'
        : `<div class="state off"><strong>The gate is off</strong>YouTube opens freely until you turn it on.
        <ol><li>Tap <b>Open Accessibility</b>, choose <b>Hebrew Gate</b> (on Samsung it’s under <b>Installed apps</b>), and turn it on.</li>
        <li>If Android says the setting is restricted, tap <b>Open app info</b>, then the three dots at the top right, then <b>Allow restricted settings</b>. Then do step 1 again.</li></ol>
        <button class="btn" data-do="access">Open Accessibility</button><button class="btn quiet" data-do="appinfo">Open app info</button></div>`}
      <div class="facts"><div><b>${user.rounds.toLocaleString()}</b><span>rounds finished</span></div><div><b>${seen.toLocaleString()}</b><span>of ${words.length.toLocaleString()} words seen</span></div><div><b>${missed.length.toLocaleString()}</b><span>to practice</span></div></div>
      <h2>Show first</h2><div class="pick">${[['en', 'English'], ['he', 'Hebrew'], ['mix', 'Take turns']].map(([k, t]) => `<button data-do="front" data-k="${k}" aria-pressed="${user.settings.front === k}">${t}</button>`).join('')}</div>
      <h2>Updates</h2>
      ${update.state === 'available' ? `<p>Version ${esc(update.version)} is ready.<br><span class="soft" style="white-space:pre-line">${esc(update.text)}</span></p>` : u ? `<p>${esc(u)}</p>` : ''}
      ${update.state === 'downloading' ? `<p>Downloading, ${esc(update.text)}%</p>` : ['available', 'permission', 'ready'].includes(update.state) ? '<button class="btn" data-do="install">Install update</button>' : '<button class="btn quiet" data-do="check">Check now</button>'}
      ${app.problem ? '<h2>Something went wrong earlier</h2><button class="btn quiet" data-do="report">Send details to Claude</button><button class="btn quiet" data-do="forget">Dismiss</button>' : ''}
      <p class="soft small" style="margin-top:24px">Version ${esc(app.version || '')}</p>`;
  }

  /* ---------- words tab ---------- */
  function drawWords() {
    const lacking = words.filter(w => !w.t).length;
    $('page').innerHTML = `<h1>${count(words.length, 'word')}</h1><div class="find"><input id="q" type="search" placeholder="Search Hebrew or English" aria-label="Search words" value="${esc(search)}"><button class="btn" data-do="add">Add</button></div>${lacking ? `<div class="state off"><strong>${count(lacking, 'word')} without sentences</strong><p>Claude can write past, present and future sentences. Copy the lines it gives you, then paste them under Add.</p><button class="btn" data-do="write">Ask Claude to write them</button></div>` : ''}<div id="rows"></div>
      <h2>Keep a copy</h2><p class="soft small">Saves the whole list as a spreadsheet file.</p><button class="btn quiet" data-do="export">Save a copy</button>`;
    drawRows();
  }
  function drawRows() {
    const list = L.find(words, search);
    $('rows').innerHTML = list.slice(0, limit).map(w => { const s = user.stats[w.id]; return `<button class="row" data-do="edit" data-k="${esc(w.id)}"><span class="en" dir="auto">${esc(w.e)}${s && !s[2] ? '<span class="tag">practice</span>' : w.mine && !s ? '<span class="tag">new</span>' : ''}</span><span class="he" lang="he">${esc(w.h)}</span></button>`; }).join('')
      + (list.length > limit ? `<button class="btn quiet" style="margin-top:14px" data-do="more">Show more (${(list.length - limit).toLocaleString()} left)</button>` : '')
      + (list.length ? '' : `<p class="soft" style="padding:18px 0">No words match “${esc(search)}”.</p>`);
  }

  /* ---------- sheets ---------- */
  function open(kind, data) { sheet = { kind, ...data }; drawSheet(); $('shade').hidden = $('sheet').hidden = false; $('sheet').scrollTop = 0; }
  function close() { sheet = null; $('shade').hidden = $('sheet').hidden = true; }
  function drawSheet() {
    const s = sheet;
    if (s.kind === 'add') $('sheet').innerHTML = `<h2>Add words</h2><p class="soft small">One per line, Hebrew and English in either order. Paste as many as you like.</p>
      <textarea id="text" dir="auto" aria-label="New words" placeholder="שלום - hello">${esc(s.text || '')}</textarea><p id="tally" class="small" style="margin-top:8px"></p>
      <button class="btn" data-do="addtext" id="go">Add</button><button class="btn quiet" data-do="file">Choose a file</button><button class="btn quiet" data-do="close">Cancel</button>`, tally();
    if (s.kind === 'confirm') $('sheet').innerHTML = `<h2>${s.fresh.length ? 'Add ' + count(s.fresh.length, 'new word') + '?' : s.filled ? 'Add sentences to ' + count(s.filled, 'word') + '?' : 'Nothing new here'}</h2>
      <p class="soft small">${s.name ? 'From ' + esc(s.name) + '. ' : ''}${s.fresh.length && s.filled ? count(s.filled, 'word') + ' will get sentences. ' : ''}${s.known ? count(s.known, 'word') + ' already in your list. ' : ''}${s.bad.length ? count(s.bad.length, 'line') + ' skipped: each line needs both Hebrew and English.' : ''}</p>
      <div class="list">${s.fresh.slice(0, 200).map(w => `<div class="row"><span class="en" dir="auto">${esc(w.e)}</span><span class="he" lang="he">${esc(w.h)}</span></div>`).join('')}${s.fresh.length > 200 ? `<p class="soft">and ${s.fresh.length - 200} more</p>` : ''}</div>
      ${s.fresh.length || s.filled ? `<button class="btn" data-do="confirm">Add ${s.fresh.length ? count(s.fresh.length, 'word') : 'sentences'}</button><button class="btn quiet" data-do="close">Cancel</button>` : '<button class="btn" data-do="close">OK</button>'}`;
    if (s.kind === 'edit') { const w = word(s.id), st = user.stats[s.id]; $('sheet').innerHTML = `<h2>Edit word</h2><label for="eh">Hebrew</label><input id="eh" class="he" lang="he" style="font-size:22px" value="${esc(w.h)}"><label for="ee">English</label><input id="ee" value="${esc(w.e)}">
      <p class="soft small" style="margin-top:12px">${st ? `Seen ${count(st[0], 'time')}, missed ${count(st[1], 'time')}.` : 'Not reviewed yet.'}</p>${sentences(w)}
      <button class="btn" data-do="saveedit">Save</button><button class="btn quiet" data-do="close">Cancel</button><button class="link bad" style="width:100%;margin-top:8px" data-do="delete">${s.sure ? 'Tap again to delete' : 'Delete word'}</button>`; }
    if (s.kind === 'cant') $('sheet').innerHTML = `<h2>That file needs Claude</h2><p>Hebrew Gate can read text, CSV and flashcard web pages. Word, Excel, PDF and photos have to be turned into words first.</p><p>Attach ${esc(s.name)} in a chat with Claude and ask for “one word per line, Hebrew - English”. Then paste the answer here.</p><button class="btn" data-do="close">OK</button>`;
  }
  function tally() {
    const r = L.parseText($('text').value);
    $('go').disabled = !r.words.length;
    $('go').textContent = r.words.length ? 'Check ' + count(r.words.length, 'word') : 'Add';
    $('tally').textContent = r.bad.length && (r.words.length || r.bad.length > 1) ? count(r.bad.length, 'line') + ' can’t be read yet: each needs both Hebrew and English.' : '';
  }
  function offer(name, r) {
    const trial = L.normalizeUser(JSON.parse(JSON.stringify(user))), fresh = L.addWords(BASE, trial, r.words, Date.now());
    if (!r.words.length) { toast(name ? 'No Hebrew and English pairs found in ' + name : 'No Hebrew and English pairs found'); return; }
    open('confirm', { name, words: r.words, fresh, filled: fresh.filled, known: r.words.length - fresh.length - fresh.filled, bad: r.bad });
  }

  /* ---------- taps ---------- */
  const doing = {
    show() { shown = true; drawReview(); }, knew() { answer(true); }, missed() { answer(false); },
    leave() { call('leave'); },
    flip() { user.settings.front = hebrewFirst() ? 'en' : 'he'; save(); drawReview(); },
    write() {
      const list = words.filter(w => !w.t).slice(0, 40).map(w => `${w.h} | ${w.e}`).join('\n');
      call('askClaude', { text: `For each Hebrew word below, write three short everyday sentences that use it: past, present and future. Answer only with a code block, one line per word, exactly in this shape, and keep the word and meaning as I wrote them:\nword | meaning | past Hebrew | past English | present Hebrew | present English | future Hebrew | future English\n\n${list}` });
    },
    youtube() { user.session = null; user.rounds++; save(); call('openYouTube'); },
    tab(k) { tab = k; limit = 80; search = ''; draw(); $('page').scrollTop = 0; },
    access() { call('openAccess'); }, appinfo() { call('openAppSettings'); },
    front(k) { user.settings.front = k; save(); draw(); },
    check() { call('checkUpdate'); }, install() { call('installUpdate'); },
    report() { call('askClaude', { text: `My Hebrew Gate app had a problem. The code is on the hebrew-gate branch of github.com/${app.repo}. Please read CLAUDE.md there, fix it, and publish an update.\n\nVersion ${app.version}, ${app.phone}\n\n${app.problem}` }); },
    forget() { call('clearProblem'); },
    add() { open('add'); }, file() { call('pickFiles'); }, close, more() { limit += 200; drawRows(); },
    addtext() { offer('', L.parseText($('text').value)); },
    confirm() { const n = L.addWords(BASE, user, sheet.words, Date.now()); save(); close(); tab = 'words'; draw(); toast(n.length ? count(n.length, 'word') + ' added. New words come up first in your next rounds.' : 'Sentences added'); },
    edit(k) { open('edit', { id: k }); },
    saveedit() {
      const h = $('eh').value.trim(), e = $('ee').value.trim();
      if (!h || !e) { toast('Fill in both Hebrew and English'); return; }
      user.edits[sheet.id] = { h, e }; save(); close(); draw(); toast('Saved');
    },
    delete() { if (!sheet.sure) { sheet.sure = true; document.querySelector('[data-do=delete]').textContent = 'Tap again to delete'; return; } user.gone[sheet.id] = 1; save(); close(); draw(); toast('Deleted'); },
    export() { call('export', { text: L.toCsv(words) }); }
  };
  document.addEventListener('click', ev => { const b = ev.target.closest('[data-do]'); if (b && !b.disabled) doing[b.dataset.do](b.dataset.k); });
  document.addEventListener('input', ev => { if (ev.target.id === 'q') { search = ev.target.value; limit = 80; drawRows(); } if (ev.target.id === 'text') tally(); });
  $('shade').addEventListener('click', close);
  window.onBack = () => { if (sheet) { close(); return true; } if (!review && tab === 'words') { doing.tab('gate'); return true; } return false; };

  function draw() {
    if (!loaded) return;
    document.documentElement.classList.toggle('dark', !!app.night);
    if (review) { drawReview(); return; }
    $('tabs').hidden = false;
    $('tabs').innerHTML = [['gate', 'Gate'], ['words', 'Words']].map(([k, t]) => `<button data-do="tab" data-k="${k}" ${tab === k ? 'aria-current="page"' : ''}>${t}</button>`).join('');
    const top = $('page').scrollTop;
    tab === 'words' ? drawWords() : drawGate();
    $('page').scrollTop = top;
  }

  window.onNative = (event, d) => {
    if (event === 'app') { app = d; draw(); }
    if (event === 'user') { user = L.normalizeUser(d); refresh(); loaded = true; if (!tab) tab = 'gate'; draw(); }
    if (event === 'update') { update = d; if (tab === 'gate') draw(); }
    if (event === 'toast') toast(d.text);
    if (event === 'words') offer(d.name, L.parseFile(d.name, d.text));
    if (event === 'cantRead') open('cant', d);
  };
  window.onerror = (m, f, line) => { call('problem', { text: m + ' at ' + f + ':' + line }); };
  document.body.classList.toggle('review', review);
  call('ready');
})();
