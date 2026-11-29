// Trait Finder (Character tab): search every trait in the rules data or your own; filter by category, whether you
// can take it (one trait per category; race traits only for your race), what it does and book; add one with one
// click. Uses the sheet's internals through window.PF_UI.
(function () {
  'use strict';
  const U = () => window.PF_UI;
  const S = () => window.PF_SRD;
  const PAGE = 40;
  const norm = s => String(s || '').toLowerCase().replace(/[’‘']/g, '').replace(/[^a-z0-9/+ -]+/g, ' ').replace(/\s+/g, ' ').trim();
  const hasW = (t, w) => (' ' + t).includes(' ' + w) || t.includes('-' + w) || t.includes('/' + w);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  // Category as the sheet's Traits card shows it ("racial half orc" -> race, "religion" -> faith)
  const catOf = it => (it && it.t ? it.t.replace(/^racial\b.*/, 'race').replace(/^religion$/, 'faith').replace(/^region(al)?$/, 'regional') : '');
  const raceOf = it => (it && /^racial /.test(it.t || '') ? it.t.replace(/^racial /, '') : '');
  const CATS = [['combat', 'Combat'], ['faith', 'Faith'], ['magic', 'Magic'], ['social', 'Social'], ['regional', 'Regional'], ['race', 'Race'], ['campaign', 'Campaign'], ['bloodline', 'Bloodline']];
  const BOOKS = { APG: "Advanced Player's Guide", UCa: 'Ultimate Campaign' };
  const TOPIC = [
    ['skill', 'Skills', /\b(acrobatics|appraise|bluff|climb|craft|diplomacy|disable device|disguise|escape artist|fly|handle animal|heal|intimidate|knowledge|linguistics|perception|perform|profession|ride|sense motive|sleight of hand|spellcraft|stealth|survival|swim|use magic device)\b/],
    ['class', 'Adds a class skill', /class skill/],
    ['init', 'Initiative', /initiative/],
    ['save', 'Saving throws', /saving throws?|\bsaves?\b|fortitude|reflex|will save/],
    ['ac', 'Armor Class', /armor class|\bac\b|dodge bonus/],
    ['attack', 'Attack and damage', /attack rolls?|damage rolls?|\bcritical\b/],
    ['maneuver', 'Combat maneuvers', /combat maneuver|\bcmb\b|\bcmd\b|bull rush|trip|disarm|grapple|feint/],
    ['spell', 'Spells and caster level', /caster level|\bspells?\b|spell-like|\bdc\b|concentration/],
    ['hp', 'Hit points', /hit points|temporary hit/],
    ['speed', 'Speed', /\bspeed\b|5-foot step/],
    ['money', 'Money and gear', /\bgp\b|gold|starting wealth|\bitem\b|equipment|\bsell\b/],
    ['lang', 'Languages', /\blanguages?\b/],
    ['senses', 'Senses', /darkvision|low-light|scent|perception/],
  ];

  function state() {
    const { App } = U();
    if (!App.traitbook) App.traitbook = { mode: 'find', q: '', f: {}, limit: PAGE, open: new Set() };
    return App.traitbook;
  }
  const myRace = () => { const { App } = U(); return norm((App.ch.race && App.ch.race.preset) || (App.ch.info && App.ch.info.race) || '').replace(/-/g, ' '); };
  // Your traits (not drawbacks) with their rules entries
  function mine() {
    const { App } = U(), sp = S();
    // "Vagabond Child (urban, Sleight of Hand): ..." is Vagabond Child
    const look = n => sp.find('traits', n) || sp.find('traits', n.replace(/\s*\(.*$/, ''));
    return App.ch.traits.map((x, i) => ({ x, i, it: look(String(x.text || '').split(':')[0].trim()) })).filter(o => String(o.x.text || '').trim());
  }
  const isTrait = x => !x.kind || x.kind === 'Trait';
  function taken(it) { return mine().some(o => o.it && o.it.n === it.n); }
  // Why you can't take it, or ''
  function blocked(it) {
    const r = raceOf(it), race = myRace();
    if (r && race && !(race === r || race.split(' ').includes(r) || race.startsWith(r + ' ') || race.replace(/ /g, '') === r.replace(/ /g, ''))) return `${cap(r)} only`;
    const cat = catOf(it), same = mine().filter(o => isTrait(o.x) && o.it && o.it.n !== it.n && catOf(o.it) === cat);
    if (same.length) return `You already have a ${cat} trait (${same.map(o => o.it.n).join(', ')})`;
    return '';
  }

  const FILTERS = [
    { k: 'cat', l: 'Category', o: CATS, t: (it, v) => catOf(it) === v },
    { k: 'can', l: 'You', o: [['yes', 'Can take'], ['no', 'Can\'t take'], ['have', 'Already have it']],
      t: (it, v) => v === 'have' ? taken(it) : (v === 'yes') === (!blocked(it) && !taken(it)) },
    { k: 'topic', l: 'Does', o: TOPIC.map(([v, l]) => [v, l]), t: (it, v) => { const T = TOPIC.find(x => x[0] === v); return T && T[2].test(norm(it.d)); } },
    { k: 'book', l: 'Book', o: Object.entries(BOOKS), t: (it, v) => it.s === v },
  ];
  function parseQuery(q) {
    const words = [], extra = {};
    for (const tok of String(q || '').match(/\w+:"[^"]+"|"[^"]+"|\S+/g) || []) {
      const m = /^(cat|category|can|you|does|about|topic|book|race):(.+)$/i.exec(tok);
      if (m) extra[m[1].toLowerCase()] = m[2].replace(/"/g, '').toLowerCase(); else words.push(norm(tok.replace(/"/g, '')));
    }
    return { words: words.filter(Boolean), extra };
  }
  const ALIAS = { category: 'cat', you: 'can', does: 'topic', about: 'topic' };
  function tests(st, extra) {
    const T = Object.entries(st.f).filter(([, v]) => v).map(([k, v]) => { const F = FILTERS.find(x => x.k === k); return F ? (it => F.t(it, v)) : null; }).filter(Boolean);
    for (const [k0, v] of Object.entries(extra)) {
      const k = ALIAS[k0] || k0;
      if (k === 'race') { T.push(it => norm(raceOf(it)).startsWith(norm(v).replace(/-/g, ' '))); continue; }
      const F = FILTERS.find(f => f.k === k);
      if (!F) continue;
      const opt = F.o.find(([val, lab]) => norm(val).startsWith(norm(v)) || norm(lab).startsWith(norm(v)));
      T.push(opt ? (it => F.t(it, opt[0])) : (() => false));
    }
    return T;
  }
  function score(it, words) {
    if (!words.length) return 1;
    const name = norm(it.n), all = `${name} ${norm(it.t)} ${norm(it.d)}`;
    if (!words.every(w => hasW(all, w))) return 0;
    const q = words.join(' ');
    if (name === q) return 4;
    if (name.startsWith(q + ' ')) return 3;
    if (words.every(w => name.split(/[ /-]+/).includes(w))) return 2.5;
    return words.every(w => hasW(name, w)) ? 2 : 1;
  }
  function mark(html, words) {
    const ws = words.filter(w => w.length >= 2).map(w => w.replace(/\+/g, '\\+'));
    return ws.length ? html.replace(new RegExp(`(^|[^a-z0-9&])(${ws.join('|')})`, 'gi'), '$1<mark>$2</mark>') : html;
  }
  function resultsHtml() {
    const st = state(), sp = S(), { esc, srdOn } = U();
    if (!sp || !sp.loaded('traits')) return '<p class="small muted">Loading the trait list…</p>';
    const { words, extra } = parseQuery(st.q), T = tests(st, extra);
    const more = n => (n > st.limit ? `<p><button class="btn small" data-action="tb-more">Show more (${n - st.limit} left)</button></p>` : '');
    const tag = it => { const c = catOf(it), r = raceOf(it); return `<span class="sub">${esc(c)}${r ? ` (${esc(r)})` : ''} · ${esc(BOOKS[it.s] || it.s)}</span>`; };
    if (st.mode === 'mine') {
      const res = mine().filter(o => (!T.length || (o.it && T.every(t => t(o.it)))) && score(o.it || { n: o.x.text, d: '' }, words));
      if (!res.length) return `<p class="small muted">${mine().length ? 'None of your traits match.' : 'No traits yet: switch to Find traits to add some.'}</p>`;
      return `<p class="small muted book-count">${res.length} of your traits and drawbacks</p>` + res.slice(0, st.limit).map(({ x, i, it }) => {
        const n = it ? it.n : String(x.text).split(':')[0];
        return `<div class="book-row"><div class="book-main"><strong>${mark(esc(n), words)}</strong> ${it ? tag(it) : `<span class="sub">${esc(x.kind || 'Trait')}</span>`}
          <div class="small muted book-desc">${mark(esc(it ? it.d : String(x.text).split(':').slice(1).join(':')), words)}</div></div>
          <span class="book-acts"><button class="icon-btn" data-action="remove" data-list="traits" data-i="${i}" aria-label="Remove ${esc(n)}" title="Remove it">✕</button></span></div>`;
      }).join('') + more(res.length);
    }
    const res = sp.list('traits').filter(it => srdOn(it) && T.every(t => t(it))).map(it => ({ it, sc: score(it, words) })).filter(r => r.sc)
      .sort((a, b) => b.sc - a.sc || a.it.n.localeCompare(b.it.n));
    if (!res.length) return '<p class="small muted">No traits match. Try fewer words or filters.</p>';
    const n = mine().filter(o => isTrait(o.x)).length;
    return `<p class="small muted book-count">${res.length} trait${res.length === 1 ? '' : 's'} · you have ${n} trait${n === 1 ? '' : 's'} (most characters start with two, from different categories)</p>` + res.slice(0, st.limit).map(({ it }) => {
      const why = blocked(it), have = taken(it);
      const act = have ? '<span class="small ok-text" title="Already on your Traits card">✓ have</span>'
        : `<button class="btn small${why ? ' ghost' : ''}" data-action="tb-add" data-n="${esc(it.n)}" title="${why ? esc(why) + ' (you can still add it)' : 'Add it to your traits, with its standard bonuses'}">+ Add</button>`;
      return `<div class="book-row"><div class="book-main"><strong>${mark(esc(it.n), words)}</strong> ${tag(it)}${why && !have ? ` <span class="tag warn" title="${esc(why)}">⚠ ${esc(why)}</span>` : ''}
        <div class="small muted book-desc">${mark(esc(it.d), words)}</div></div><span class="book-acts">${act}</span></div>`;
    }).join('') + more(res.length);
  }
  function drawResults() { const box = document.getElementById('tb-results'); if (box) box.innerHTML = resultsHtml(); }
  function card() {
    const { esc, card: mkCard } = U(), st = state(), sp = S();
    if (sp && !sp.loaded('traits')) sp.ensure(['traits']).then(() => { if (document.getElementById('tb-results')) U().render(); });
    const mode = (k, l) => `<button class="chip${st.mode === k ? ' on' : ''}" data-action="tb-mode" data-mode="${k}" aria-pressed="${st.mode === k}">${l}</button>`;
    const sel = F => `<select class="tb-f" data-k="${F.k}" aria-label="${esc(F.l)}"><option value="">${F.k === 'cat' ? 'Any category' : F.k === 'can' ? 'Can take or not' : F.k === 'topic' ? 'Does anything' : 'Any book'}</option>${F.o.map(([v, l]) => `<option value="${esc(v)}"${st.f[F.k] === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    return mkCard('Trait Finder', `<div class="book-tools">
        <div class="chips">${mode('find', 'Find traits')}${mode('mine', 'My traits')}</div>
        <input type="search" id="tb-q" value="${esc(st.q)}" placeholder="${st.mode === 'mine' ? 'Search your traits…' : 'Words: initiative, class skill, concentration, Perception…'}" aria-label="Search traits" autocomplete="off"
          title="Searches names, categories and the rules text. Every word must appear. You can also type filters: cat:combat can:yes does:initiative race:dwarf book:apg">
        ${FILTERS.map(sel).join('')}
      </div>
      <div id="tb-results" class="book-results">${resultsHtml()}</div>`,
      { cls: 'span-2', fold: 'character:traitfinder', summary: st.mode === 'mine' ? 'your traits' : 'find traits' });
  }
  async function addTrait(name) {
    const { App, changed, toast, srdAutofill } = U();
    App.ch.traits.push({ kind: 'Trait', text: name, bonuses: [] });
    try { await srdAutofill(`traits/${App.ch.traits.length - 1}/text`, true); } catch (e) { /* stays as the name */ }
    changed(true);
    toast(`${name} added to your traits.`);
  }

  function init() {
    const UI = U();
    if (!UI) return;
    const A = UI.actions;
    A['tb-mode'] = el => { const st = state(); st.mode = el.dataset.mode; st.limit = PAGE; U().render(); const q = document.getElementById('tb-q'); if (q) q.focus(); };
    A['tb-more'] = () => { state().limit += PAGE; drawResults(); };
    A['tb-add'] = el => addTrait(el.dataset.n);
    document.addEventListener('input', e => { if (e.target.id !== 'tb-q') return; const st = state(); st.q = e.target.value; st.limit = PAGE; drawResults(); });
    document.addEventListener('change', e => {
      const t = e.target;
      if (!(t.classList && t.classList.contains('tb-f'))) return;
      const st = state(); st.f[t.dataset.k] = t.value; st.limit = PAGE; drawResults();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  window.PF_TRAITBOOK = { card, blocked, FILTERS };
})();
