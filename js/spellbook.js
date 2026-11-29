// Spellbook (Spells tab): search and filter every spell in the rules data or your own spells, read the details, add a
// spell to the right level with one click, cast or remove your own. Uses the sheet's internals through window.PF_UI.
(function () {
  'use strict';
  const U = () => window.PF_UI;
  const S = () => window.PF_SRD;
  const SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation', 'universal'];
  const PAGE = 40;
  const norm = s => String(s || '').toLowerCase().replace(/[’‘']/g, '').replace(/[^a-z0-9/ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const ord = n => (n === 0 ? '0' : n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'));

  function state() {
    const { App } = U();
    if (!App.book) App.book = { mode: 'find', q: '', cls: '', lvl: '', school: '', limit: PAGE, open: new Set() };
    return App.book;
  }
  // The classes whose lists you can filter by: your casting class first, then your other classes with a spell list
  function classChoices() {
    const { App } = U(), sp = S();
    const mine = App.ch.classes.map(c => c.name).filter(Boolean);
    const cast = App.ch.spellcasting.className;
    const list = [...new Set([cast].concat(mine).filter(Boolean))].filter(c => !sp || !sp.loaded('spells') || sp.hasSpellList(c));
    return list;
  }
  const levelFor = (it, cls) => { const sp = S(); if (!cls) { const v = Object.values(sp.spellLevels(it)); return v.length ? Math.min(...v) : null; } return sp.spellLevel(it, cls); };
  // Where a spell already is on your sheet: [{ L, i }]
  function whereMine(name) {
    const { App } = U(), k = norm(name), out = [];
    App.ch.spellcasting.levels.forEach((lv, L) => lv.spells.forEach((s, i) => { if (norm(s.name) === k) out.push({ L, i }); }));
    return out;
  }
  // Search: every word must appear in the name, school, description or class list; name matches rank first
  function matches(it, words) {
    if (!words.length) return 1;
    const name = norm(it.n), hay = `${name} ${norm(it.sc)} ${norm(it.d)} ${norm(it.lv)} ${norm(it.du)} ${norm(it.r)} ${norm(it.sv)}`;
    if (!words.every(w => hay.includes(w))) return 0;
    const q = words.join(' ');
    return name === q ? 4 : name.startsWith(q) ? 3 : words.every(w => name.includes(w)) ? 2 : 1;
  }
  function findResults() {
    const st = state(), sp = S(), { srdOn } = U();
    const words = norm(st.q).split(' ').filter(Boolean);
    const out = [];
    for (const it of sp.list('spells')) {
      if (!srdOn(it)) continue;
      const lv = levelFor(it, st.cls);
      if (st.cls && lv === null) continue;
      if (st.lvl !== '' && lv !== +st.lvl) continue;
      if (st.school && !norm(it.sc).startsWith(st.school)) continue;
      const score = matches(it, words);
      if (!score) continue;
      out.push({ it, lv, score });
    }
    out.sort((a, b) => b.score - a.score || (a.lv ?? 99) - (b.lv ?? 99) || a.it.n.localeCompare(b.it.n));
    return out;
  }
  function mineResults() {
    const st = state(), { App } = U(), sp = S();
    const words = norm(st.q).split(' ').filter(Boolean), out = [];
    App.ch.spellcasting.levels.forEach((lv, L) => lv.spells.forEach((s, i) => {
      if (!String(s.name || '').trim()) return;
      if (st.lvl !== '' && L !== +st.lvl) return;
      const it = sp && sp.loaded('spells') ? sp.find('spells', s.name) : null;
      if (st.school && !(it && norm(it.sc).startsWith(st.school))) return;
      const score = matches(it || { n: s.name, d: s.notes || '' }, words);
      if (!score) return;
      out.push({ s, it, L, i, score });
    }));
    out.sort((a, b) => (words.length ? b.score - a.score : 0) || a.L - b.L || a.s.name.localeCompare(b.s.name));
    return out;
  }
  function details(it) {
    const { esc } = U();
    if (!it) return '<p class="small muted">Not in the rules data.</p>';
    const bits = [['Casting time', it.ct], ['Range', it.r], ['Duration', it.du], ['Saving throw', it.sv], ['Spell resistance', it.sr], ['Source', it.s]].filter(([, v]) => v);
    return `<div class="book-detail small"><p style="margin:2px 0"><strong>Levels:</strong> ${esc(it.lv || '—')}</p>
      <p style="margin:2px 0">${bits.map(([k, v]) => `<strong>${k}:</strong> ${esc(v)}`).join(' · ')}</p>
      <p style="margin:4px 0 0">${esc(it.d || '')}</p></div>`;
  }
  function line(it) {
    const { esc } = U();
    return [it.sc, it.ct && !/^1 standard action$/i.test(it.ct) ? it.ct : '', it.r, it.du].filter(Boolean).map(esc).join(' · ');
  }
  function resultsHtml() {
    const st = state(), sp = S(), { esc, App } = U();
    if (!sp || !sp.loaded('spells')) return '<p class="small muted">Loading the spell list…</p>';
    const cast = App.ch.spellcasting.className;
    if (st.mode === 'mine') {
      const res = mineResults();
      if (!res.length) return `<p class="small muted">${App.ch.spellcasting.levels.some(l => l.spells.length) ? 'None of your spells match.' : 'No spells yet: switch to Find spells to add some.'}</p>`;
      return `<p class="small muted book-count">${res.length} of your spells</p>` + res.slice(0, st.limit).map(({ s, it, L, i }) => {
        const key = 'm:' + (s.id || s.name), open = st.open.has(key);
        return `<div class="book-row"><div class="book-main"><button class="link-btn" data-action="book-toggle" data-k="${esc(key)}" aria-expanded="${open}">${esc(s.name)}</button>
          <span class="sub">${L ? ord(L) + '-level' : 'cantrip / orison'}${it ? ' · ' + line(it) : ''}</span>${it && !open ? `<div class="small muted book-desc">${esc(it.d || '')}</div>` : ''}</div>
          <span class="book-acts"><button class="btn small" data-action="cast" data-l="${L}" data-i="${i}" title="Cast it (Shift-click: private)">Cast</button>
          <button class="icon-btn" data-action="remove" data-list="spellcasting/levels/${L}/spells" data-i="${i}" aria-label="Remove ${esc(s.name)}" title="Remove from your spells">✕</button></span>
          ${open ? details(it) : ''}</div>`;
      }).join('') + (res.length > st.limit ? `<p><button class="btn small" data-action="book-more">Show more (${res.length - st.limit} left)</button></p>` : '');
    }
    const res = findResults();
    if (!res.length) return '<p class="small muted">No spells match. Try fewer words, another class or any level.</p>';
    return `<p class="small muted book-count">${res.length} spell${res.length === 1 ? '' : 's'}${st.cls ? ` on the ${esc(st.cls)} list` : ''}</p>` + res.slice(0, st.limit).map(({ it, lv }) => {
      const key = 'f:' + it.n, open = st.open.has(key), have = whereMine(it.n);
      const addL = (cast && S().spellLevel(it, cast) !== null) ? S().spellLevel(it, cast) : lv;
      const act = have.length ? `<span class="small ok-text" title="Already on your Spells tab">✓ ${have.map(h => (h.L ? ord(h.L) : '0')).join(', ')}</span>`
        : addL === null ? '<span class="small muted">no level</span>'
        : `<button class="btn small" data-action="book-add" data-n="${esc(it.n)}" data-l="${addL}" title="Add it to your ${addL ? ord(addL) + '-level' : '0-level'} spells${cast && S().spellLevel(it, cast) === null ? ` (it isn't on the ${esc(cast)} list)` : ''}">+ ${addL ? ord(addL) : '0'}</button>`;
      return `<div class="book-row"><div class="book-main"><button class="link-btn" data-action="book-toggle" data-k="${esc(key)}" aria-expanded="${open}">${esc(it.n)}</button>
        <span class="sub">${lv !== null ? (st.cls ? `${esc(st.cls)} ${lv}` : `level ${lv}`) + ' · ' : ''}${line(it)}</span>${!open ? `<div class="small muted book-desc">${esc(it.d || '')}</div>` : ''}</div>
        <span class="book-acts">${act}</span>${open ? details(it) : ''}</div>`;
    }).join('') + (res.length > st.limit ? `<p><button class="btn small" data-action="book-more">Show more (${res.length - st.limit} left)</button></p>` : '');
  }
  function drawResults() {
    const box = document.getElementById('book-results');
    if (box) box.innerHTML = resultsHtml();
  }
  function card() {
    const { esc, card: mkCard } = U(), st = state(), sp = S();
    if (sp && !sp.loaded('spells')) sp.ensure(['spells']).then(() => { const b = document.getElementById('book-results'); if (b) { refreshClassSelect(); drawResults(); } });
    if (st.cls === '' && !st.clsTouched) st.cls = U().App.ch.spellcasting.className || '';
    const classes = classChoices();
    const mode = (k, l) => `<button class="chip${st.mode === k ? ' on' : ''}" data-action="book-mode" data-mode="${k}" aria-pressed="${st.mode === k}">${l}</button>`;
    return mkCard('Spellbook', `<div class="book-tools">
        <div class="chips">${mode('find', 'Find spells')}${mode('mine', 'My spells')}</div>
        <input type="search" id="book-q" value="${esc(st.q)}" placeholder="${st.mode === 'mine' ? 'Search your spells…' : 'Search by name or what it does: fire, speed, invisible…'}" aria-label="Search spells" autocomplete="off">
        <select id="book-cls" aria-label="Class list" title="Only spells on this class's list"${st.mode === 'mine' ? ' hidden' : ''}>${classOpts(classes, st.cls)}</select>
        <select id="book-lvl" aria-label="Spell level"><option value="">Any level</option>${Array.from({ length: 10 }, (_, L) => `<option value="${L}"${String(st.lvl) === String(L) ? ' selected' : ''}>${L ? ord(L) + ' level' : 'Cantrips / 0'}</option>`).join('')}</select>
        <select id="book-school" aria-label="School"><option value="">Any school</option>${SCHOOLS.map(x => `<option value="${x}"${st.school === x ? ' selected' : ''}>${x.charAt(0).toUpperCase() + x.slice(1)}</option>`).join('')}</select>
      </div>
      <div id="book-results" class="book-results">${resultsHtml()}</div>`,
      { cls: 'span-2', fold: 'spells:book', summary: st.mode === 'mine' ? 'your spells' : 'find spells' });
  }
  function classOpts(classes, cur) {
    const { esc } = U();
    return `<option value="">Any class</option>${classes.map(c => `<option value="${esc(c)}"${c === cur ? ' selected' : ''}>${esc(c)} list</option>`).join('')}`;
  }
  function refreshClassSelect() {
    const el = document.getElementById('book-cls');
    if (el) el.innerHTML = classOpts(classChoices(), state().cls);
  }
  async function addSpell(name, L) {
    const { App, M, changed, toast } = U();
    const lv = App.ch.spellcasting.levels[L];
    if (!lv) return;
    const s = { id: M.uid(), name, prepared: '' };
    lv.spells.push(s);
    const i = lv.spells.length - 1;
    try { await U().srdAutofill(`spellcasting/levels/${L}/spells/${i}/name`, true); } catch (e) { /* details stay blank */ }
    changed(true);
    toast(`${name} added to your ${L ? ord(L) + '-level' : '0-level'} spells.`);
  }

  function init() {
    const UI = U();
    if (!UI) return;
    const A = UI.actions;
    A['book-mode'] = el => { const st = state(); st.mode = el.dataset.mode; st.limit = PAGE; U().render(); const q = document.getElementById('book-q'); if (q) q.focus(); };
    A['book-toggle'] = el => { const st = state(), k = el.dataset.k; if (st.open.has(k)) st.open.delete(k); else st.open.add(k); drawResults(); };
    A['book-more'] = () => { state().limit += PAGE; drawResults(); };
    A['book-add'] = el => addSpell(el.dataset.n, +el.dataset.l);
    document.addEventListener('input', e => {
      if (e.target.id !== 'book-q') return;
      const st = state(); st.q = e.target.value; st.limit = PAGE; drawResults();
    });
    document.addEventListener('change', e => {
      const id = e.target.id, st = state();
      if (id === 'book-cls') { st.cls = e.target.value; st.clsTouched = true; }
      else if (id === 'book-lvl') st.lvl = e.target.value;
      else if (id === 'book-school') st.school = e.target.value;
      else return;
      st.limit = PAGE; drawResults();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  window.PF_BOOK = { card, findResults, mineResults };
})();
