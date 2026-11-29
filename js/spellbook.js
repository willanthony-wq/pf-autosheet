// Spellbook (Spells tab): search every spell in the rules data (names, summaries and full rules text) or your own
// spells, filter by class list, level, school, subschool, type (descriptor), casting time, range, duration, save,
// spell resistance, components, what it does and book; read the full text; add a spell to the right level with one
// click; cast or remove your own. Uses the sheet's internals through window.PF_UI.
(function () {
  'use strict';
  const U = () => window.PF_UI;
  const S = () => window.PF_SRD;
  const PAGE = 40;
  const norm = s => String(s || '').toLowerCase().replace(/[’‘']/g, '').replace(/[^a-z0-9/+ -]+/g, ' ').replace(/\s+/g, ' ').trim();
  // A word found at the start of a word ("rope" finds ropes, not properties; "fire" finds fireball)
  const hasW = (t, w) => (' ' + t).includes(' ' + w) || t.includes('-' + w) || t.includes('/' + w);
  const ord = n => (n === 0 ? '0' : n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'));
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  // ----- Full rules text (data/srd/spell-text.json), loaded the first time the Spellbook is drawn
  let TEXT = null, TEXTN = null, textLoading = false;
  function loadText() {
    if (TEXT || textLoading) return;
    textLoading = true;
    const ver = ((document.querySelector('script[src*="js/spellbook.js"]') || {}).src || '').split('?v=')[1] || '1';
    fetch(`data/srd/spell-text.json?v=${ver}`).then(r => (r.ok ? r.json() : {})).catch(() => ({})).then(j => {
      TEXT = new Map(Object.entries(j || {}).map(([k, v]) => [k.toLowerCase(), v]));
      TEXTN = new Map([...TEXT].map(([k, v]) => [k, norm(v)]));
      drawResults();
    });
  }
  const fullText = it => (TEXT && it ? TEXT.get(String(it.n).toLowerCase()) || '' : '');

  // ----- Filters: each has its options and a test on a spell's rules entry
  const has = (s, re) => re.test(norm(s));
  const comps = it => String(it.cp || '').replace(/\([^)]*\)/g, '').split(/[,/]/).map(x => x.trim().toUpperCase()).filter(Boolean);
  const FILTERS = [
    { k: 'school', l: 'School', o: ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation', 'universal'].map(x => [x, cap(x)]),
      t: (it, v) => norm(it.sc).startsWith(v) },
    { k: 'sub', l: 'Subschool', o: ['calling', 'creation', 'healing', 'summoning', 'teleportation', 'scrying', 'charm', 'compulsion', 'figment', 'glamer', 'pattern', 'phantasm', 'shadow', 'polymorph'].map(x => [x, cap(x)]),
      t: (it, v) => norm(it.ss).includes(v) },
    { k: 'type', l: 'Type', title: 'Descriptor: fire, mind-affecting, fear…',
      o: ['acid', 'air', 'chaotic', 'cold', 'curse', 'darkness', 'death', 'disease', 'earth', 'electricity', 'emotion', 'evil', 'fear', 'fire', 'force', 'good', 'language-dependent', 'lawful', 'light', 'mind-affecting', 'pain', 'poison', 'shadow', 'sonic', 'water'].map(x => [x, cap(x)]),
      t: (it, v) => norm(it.ds).split(/[ ,]+/).includes(v) || norm(it.ds).includes(v) },
    { k: 'time', l: 'Casting time', o: [['standard', 'Standard action'], ['swift', 'Swift action'], ['immediate', 'Immediate action'], ['move', 'Move action'], ['full', 'Full-round action'], ['round', '1 round or more'], ['long', '1 minute or more']],
      t: (it, v) => { const c = norm(it.ct); return v === 'standard' ? /standard action/.test(c) : v === 'full' ? /full round/.test(c) : v === 'round' ? /\d+ rounds?\b/.test(c) && !/full round/.test(c) : v === 'long' ? /minute|hour|day/.test(c) : c.includes(v); } },
    { k: 'range', l: 'Range', o: [['personal', 'Personal'], ['touch', 'Touch'], ['close', 'Close'], ['medium', 'Medium'], ['long', 'Long'], ['far', 'Unlimited / planes'], ['other', 'Other (feet, see text)']],
      t: (it, v) => { const r = norm(it.r); return v === 'far' ? /unlimited|plane|anywhere/.test(r) : v === 'other' ? !/^(personal|touch|close|medium|long|unlimited)/.test(r) : r.startsWith(v) || (v === 'personal' && /^you\b/.test(r)); } },
    { k: 'dur', l: 'Duration', o: [['instant', 'Instantaneous'], ['round', 'Rounds'], ['minute', 'Minutes'], ['hour', 'Hours'], ['day', 'Days or longer'], ['perm', 'Permanent'], ['conc', 'Concentration'], ['dism', 'Dismissible (D)']],
      t: (it, v) => { const d = norm(it.du); return v === 'instant' ? d.startsWith('instant') : v === 'perm' ? d.startsWith('permanent') : v === 'conc' ? d.startsWith('concentration') : v === 'dism' ? /\(d\)/i.test(it.du || '')
        : v === 'day' ? /\bdays?\b|week|month|year/.test(d) : v === 'hour' ? /\bhours?\b/.test(d) : v === 'minute' ? /\bmin(ute)?s?\b/.test(d) : /\brounds?\b/.test(d); } },
    { k: 'save', l: 'Saving throw', o: [['none', 'None'], ['fort', 'Fortitude'], ['ref', 'Reflex'], ['will', 'Will'], ['harmless', 'Harmless']],
      t: (it, v) => { const s = norm(it.sv); return v === 'none' ? !s || /^none/.test(s) : v === 'fort' ? /fort/.test(s) : v === 'ref' ? /reflex/.test(s) : v === 'will' ? /will/.test(s) : /harmless/.test(s); } },
    { k: 'sr', l: 'Spell resistance', o: [['yes', 'Yes'], ['no', 'No']], t: (it, v) => (v === 'yes') === /^yes/.test(norm(it.sr)) },
    { k: 'comp', l: 'Components', o: [['V', 'Verbal'], ['S', 'Somatic'], ['M', 'Material'], ['F', 'Focus'], ['DF', 'Divine focus'], ['noV', 'No verbal'], ['noS', 'No somatic'], ['costly', 'Costly material (gp)'], ['nocost', 'No costly material']],
      t: (it, v) => { const c = comps(it); if (v === 'noV') return !c.includes('V'); if (v === 'noS') return !c.includes('S'); const gp = /\d[\d,]*\s*gp/i.test(it.cp || ''); if (v === 'costly') return gp; if (v === 'nocost') return !gp; return c.includes(v); } },
    { k: 'does', l: 'Does', o: [['dmg', 'Deals damage'], ['heal', 'Heals'], ['rtouch', 'Ranged touch attack'], ['mtouch', 'Melee touch attack'], ['area', 'Has an area'], ['summon', 'Summons'], ['buff', 'Buff the sheet applies']],
      t: (it, v) => v === 'dmg' ? !!it.dmg && !it.heal : v === 'heal' ? !!it.heal || /\bcure|heal/i.test(it.n) : v === 'rtouch' ? it.atk === 'rtouch' : v === 'mtouch' ? it.atk === 'mtouch'
        : v === 'area' ? /^area/i.test(it.tg || '') || /area:/i.test(it.tg || '') : v === 'summon' ? norm(it.ss).includes('summoning') : !!presetFor(it.n) },
    { k: 'book', l: 'Book', o: null, t: (it, v) => it.s === v },
  ];
  const BOOKS = { CRB: 'Core Rulebook', APG: "Advanced Player's Guide", UM: 'Ultimate Magic', UC: 'Ultimate Combat', ARG: 'Advanced Race Guide', ACG: 'Advanced Class Guide',
    UCa: 'Ultimate Campaign', UE: 'Ultimate Equipment', TG: 'Technology Guide', MA: 'Mythic Adventures' };
  function presetFor(name) {
    const P = window.PF_COMPANION && window.PF_COMPANION.BUFF_PRESETS, n = String(name || '').toLowerCase();
    return P && Object.keys(P).some(k => { const kk = k.toLowerCase().replace(/ \(spell\)$/, ''); return n === kk || n.startsWith(kk + ',') || n.startsWith(kk + ' ('); });
  }

  function state() {
    const { App } = U();
    if (!App.book) App.book = { mode: 'find', q: '', cls: '', lvl: '', f: {}, limit: PAGE, open: new Set(), more: false };
    if (!App.book.f) App.book.f = {};
    return App.book;
  }
  function classChoices() {
    const { App } = U(), sp = S();
    const list = [...new Set([App.ch.spellcasting.className].concat(App.ch.classes.map(c => c.name)).filter(Boolean))];
    return sp && sp.loaded('spells') ? list.filter(c => sp.hasSpellList(c)) : list;
  }
  const levelFor = (it, cls) => { const sp = S(); if (!cls) { const v = Object.values(sp.spellLevels(it)); return v.length ? Math.min(...v) : null; } return sp.spellLevel(it, cls); };
  function whereMine(name) {
    const { App } = U(), k = norm(name), out = [];
    App.ch.spellcasting.levels.forEach((lv, L) => lv.spells.forEach((s, i) => { if (norm(s.name) === k) out.push({ L, i }); }));
    return out;
  }
  // The search box: words to find, plus key:value filters (level:3, school:evocation, type:fire, save:will, class:wizard, book:apg)
  function parseQuery(q) {
    const words = [], extra = {};
    for (const tok of String(q || '').match(/"[^"]+"|\S+/g) || []) {
      const m = /^(level|lvl|school|sub|subschool|type|desc|descriptor|save|range|time|dur|duration|sr|comp|book|class|does):(.+)$/i.exec(tok);
      if (m) extra[m[1].toLowerCase()] = m[2].toLowerCase(); else words.push(norm(tok.replace(/"/g, '')));
    }
    return { words: words.filter(Boolean), extra };
  }
  const ALIAS = { lvl: 'level', subschool: 'sub', desc: 'type', descriptor: 'type', duration: 'dur' };
  // Filters from the search box: an option whose value or label starts with what was typed
  function queryFilters(extra) {
    const out = [];
    for (const [k0, v] of Object.entries(extra)) {
      const k = ALIAS[k0] || k0;
      if (k === 'level' || k === 'class') continue;
      const F = FILTERS.find(f => f.k === k);
      if (!F) continue;
      if (k === 'book') { out.push(it => norm(it.s) === norm(v) || norm(BOOKS[it.s] || '').startsWith(norm(v))); continue; }
      const opt = (F.o || []).find(([val, lab]) => norm(val).startsWith(norm(v)) || norm(lab).startsWith(norm(v)));
      out.push(opt ? (it => F.t(it, opt[0])) : (it => false));
    }
    return out;
  }
  // How well a spell matches the words: 4 its name, 3 name starts with it, 2.5 every word a whole word of the name, 2 inside the name, 1 the summary or details, 0.5 the full text only
  function score(it, words) {
    if (!words.length) return 1;
    const name = norm(it.n), short = `${name} ${norm(it.sc)} ${norm(it.ss)} ${norm(it.ds)} ${norm(it.d)} ${norm(it.lv)} ${norm(it.du)} ${norm(it.r)} ${norm(it.sv)} ${norm(it.tg)} ${norm(it.cp)}`;
    const long = TEXTN ? TEXTN.get(String(it.n).toLowerCase()) || '' : '';
    if (!words.every(w => hasW(short, w) || hasW(long, w))) return 0;
    const q = words.join(' ');
    if (name === q) return 4;
    if (name === q || name.startsWith(q + ' ')) return 3;
    const nw = name.split(/[ /-]+/);
    if (words.every(w => nw.includes(w))) return 2.5;
    if (words.every(w => hasW(name, w))) return 2;
    return words.every(w => hasW(short, w)) ? 1 : 0.5;
  }
  function filtersFor(st, extra) {
    const tests = Object.entries(st.f).filter(([, v]) => v).map(([k, v]) => { const F = FILTERS.find(x => x.k === k); return F ? (it => F.t(it, v)) : null; }).filter(Boolean);
    return tests.concat(queryFilters(extra));
  }
  function findResults() {
    const st = state(), sp = S(), { srdOn } = U();
    const { words, extra } = parseQuery(st.q);
    const cls = extra.class ? (classChoices().find(c => norm(c).startsWith(norm(extra.class))) || extra.class) : st.cls;
    const lvl = extra.level !== undefined ? extra.level : st.lvl;
    const tests = filtersFor(st, extra), out = [];
    for (const it of sp.list('spells')) {
      if (!srdOn(it)) continue;
      const lv = levelFor(it, cls);
      if (cls && lv === null) continue;
      if (lvl !== '' && lv !== +lvl) continue;
      if (!tests.every(t => t(it))) continue;
      const sc = score(it, words);
      if (!sc) continue;
      out.push({ it, lv, sc });
    }
    out.sort((a, b) => b.sc - a.sc || (a.lv ?? 99) - (b.lv ?? 99) || a.it.n.localeCompare(b.it.n));
    return { res: out, words, cls };
  }
  function mineResults() {
    const st = state(), { App } = U(), sp = S();
    const { words, extra } = parseQuery(st.q);
    const lvl = extra.level !== undefined ? extra.level : st.lvl, tests = filtersFor(st, extra), out = [];
    App.ch.spellcasting.levels.forEach((lv, L) => lv.spells.forEach((s, i) => {
      if (!String(s.name || '').trim()) return;
      if (lvl !== '' && L !== +lvl) return;
      const it = sp && sp.loaded('spells') ? sp.find('spells', s.name) : null;
      if (tests.length && !(it && tests.every(t => t(it)))) return;
      const sc = score(it || { n: s.name, d: s.notes || '' }, words);
      if (!sc) return;
      out.push({ s, it, L, i, sc });
    }));
    out.sort((a, b) => (words.length ? b.sc - a.sc : 0) || a.L - b.L || a.s.name.localeCompare(b.s.name));
    return { res: out, words };
  }
  // A bit of the full text around the first word found, with the words marked
  function snippet(it, words) {
    const { esc } = U(), t = fullText(it);
    if (!t || !words.length) return '';
    const low = t.toLowerCase();
    let at = -1;
    for (const w of words) { const m = new RegExp(`(^|[^a-z0-9])${w.replace(/\+/g, '\+')}`).exec(low); const k = m ? m.index + m[1].length : -1; if (k >= 0 && (at < 0 || k < at)) at = k; }
    if (at < 0) return '';
    const a = Math.max(0, at - 70), b = Math.min(t.length, at + 130);
    return (a ? '…' : '') + mark(esc(t.slice(a, b).replace(/\s+/g, ' ')), words) + (b < t.length ? '…' : '');
  }
  function mark(html, words) {
    const ws = words.filter(w => w.length >= 2).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return ws.length ? html.replace(new RegExp(`(^|[^a-z0-9&])(${ws.join('|')})`, 'gi'), '$1<mark>$2</mark>') : html;
  }
  function details(it, words) {
    const { esc } = U();
    if (!it) return '<div class="book-detail small"><p class="muted" style="margin:0">Not in the rules data.</p></div>';
    const school = [it.sc, it.ss ? `(${it.ss})` : '', it.ds ? `[${it.ds}]` : ''].filter(Boolean).join(' ');
    const bits = [['School', school], ['Components', it.cp], ['Casting time', it.ct], ['Range', it.r], ['Target / area', it.tg], ['Duration', it.du], ['Saving throw', it.sv], ['Spell resistance', it.sr], ['Source', BOOKS[it.s] || it.s]].filter(([, v]) => v);
    const t = fullText(it);
    return `<div class="book-detail small"><p style="margin:2px 0"><strong>Levels:</strong> ${esc(it.lv || '—')}</p>
      <p style="margin:2px 0">${bits.map(([k, v]) => `<strong>${k}:</strong> ${esc(v)}`).join(' · ')}</p>
      <div class="book-text">${t ? mark(esc(t), words) : esc(it.d || '')}${!TEXT ? ' <span class="muted">(loading the full text…)</span>' : ''}</div></div>`;
  }
  function line(it) {
    const { esc } = U();
    return [it.sc + (it.ds ? ` [${it.ds}]` : ''), it.ct && !/^1 standard action$/i.test(it.ct) ? it.ct : '', it.r, it.du].filter(Boolean).map(esc).join(' · ');
  }
  function resultsHtml() {
    const st = state(), sp = S(), { esc, App } = U();
    if (!sp || !sp.loaded('spells')) return '<p class="small muted">Loading the spell list…</p>';
    const cast = App.ch.spellcasting.className;
    const more = n => (n > st.limit ? `<p><button class="btn small" data-action="book-more">Show more (${n - st.limit} left)</button></p>` : '');
    if (st.mode === 'mine') {
      const { res, words } = mineResults();
      if (!res.length) return `<p class="small muted">${App.ch.spellcasting.levels.some(l => l.spells.length) ? 'None of your spells match.' : 'No spells yet: switch to Find spells to add some.'}</p>`;
      return `<p class="small muted book-count">${res.length} of your spells</p>` + res.slice(0, st.limit).map(({ s, it, L, i, sc }) => {
        const key = 'm:' + (s.id || s.name), open = st.open.has(key), snip = sc === 0.5 ? snippet(it, words) : '';
        return `<div class="book-row"><div class="book-main"><button class="link-btn" data-action="book-toggle" data-k="${esc(key)}" aria-expanded="${open}">${mark(esc(s.name), words)}</button>
          <span class="sub">${L ? ord(L) + '-level' : 'cantrip / orison'}${it ? ' · ' + line(it) : ''}</span>${!open ? `<div class="small muted book-desc">${snip || esc((it && it.d) || '')}</div>` : ''}</div>
          <span class="book-acts"><button class="btn small" data-action="cast" data-l="${L}" data-i="${i}" title="Cast it (Shift-click: private)">Cast</button>
          <button class="icon-btn" data-action="remove" data-list="spellcasting/levels/${L}/spells" data-i="${i}" aria-label="Remove ${esc(s.name)}" title="Remove from your spells">✕</button></span>
          ${open ? details(it, words) : ''}</div>`;
      }).join('') + more(res.length);
    }
    const { res, words, cls } = findResults();
    if (!res.length) return `<p class="small muted">No spells match. Try fewer words or filters${TEXT ? '' : ' (the full text is still loading)'}.</p>`;
    return `<p class="small muted book-count">${res.length} spell${res.length === 1 ? '' : 's'}${cls ? ` on the ${esc(cls)} list` : ''}${words.length && TEXT ? ' · names, summaries and full rules text searched' : ''}</p>` + res.slice(0, st.limit).map(({ it, lv, sc }) => {
      const key = 'f:' + it.n, open = st.open.has(key), have = whereMine(it.n);
      const castLv = cast ? S().spellLevel(it, cast) : null, addL = castLv !== null ? castLv : lv;
      const act = have.length ? `<span class="small ok-text" title="Already on your Spells tab">✓ ${have.map(h => ord(h.L)).join(', ')}</span>`
        : addL === null ? '<span class="small muted">no level</span>'
        : `<button class="btn small" data-action="book-add" data-n="${esc(it.n)}" data-l="${addL}" title="Add it to your ${addL ? ord(addL) + '-level' : '0-level'} spells${cast && castLv === null ? ` (it isn't on the ${esc(cast)} list)` : ''}">+ ${ord(addL)}</button>`;
      const snip = sc === 0.5 ? snippet(it, words) : '';
      return `<div class="book-row"><div class="book-main"><button class="link-btn" data-action="book-toggle" data-k="${esc(key)}" aria-expanded="${open}">${mark(esc(it.n), words)}</button>
        <span class="sub">${lv !== null ? (cls ? `${esc(cls)} ${lv}` : `level ${lv}`) + ' · ' : ''}${line(it)}</span>${!open ? `<div class="small muted book-desc">${snip || mark(esc(it.d || ''), words)}</div>` : ''}</div>
        <span class="book-acts">${act}</span>${open ? details(it, words) : ''}</div>`;
    }).join('') + more(res.length);
  }
  function drawResults() {
    const box = document.getElementById('book-results');
    if (box) box.innerHTML = resultsHtml();
    const n = document.getElementById('book-fcount');
    if (n) { const c = Object.values(state().f).filter(Boolean).length; n.textContent = c ? `(${c} on)` : ''; }
  }
  function filterSelect(F, cur) {
    const { esc } = U();
    let opts = F.o;
    if (F.k === 'book') {
      const sp = S();
      const books = sp && sp.loaded('spells') ? [...new Set(sp.list('spells').map(x => x.s))] : [];
      opts = books.sort((a, b) => Object.keys(BOOKS).indexOf(a) - Object.keys(BOOKS).indexOf(b)).map(b => [b, BOOKS[b] || b]);
    }
    return `<label class="field book-filter"${F.title ? ` title="${esc(F.title)}"` : ''}>${esc(F.l)}<select class="book-f" data-k="${F.k}" aria-label="${esc(F.l)}"><option value="">Any</option>${opts.map(([v, l]) => `<option value="${esc(v)}"${String(cur || '') === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  }
  function card() {
    const { esc, card: mkCard, App } = U(), st = state(), sp = S();
    if (sp && !sp.loaded('spells')) sp.ensure(['spells']).then(() => { if (document.getElementById('book-results')) U().render(); });
    loadText();
    if (st.cls === '' && !st.clsTouched) st.cls = App.ch.spellcasting.className || '';
    const classes = classChoices();
    const mode = (k, l) => `<button class="chip${st.mode === k ? ' on' : ''}" data-action="book-mode" data-mode="${k}" aria-pressed="${st.mode === k}">${l}</button>`;
    const nOn = Object.values(st.f).filter(Boolean).length;
    return mkCard('Spellbook', `<div class="book-tools">
        <div class="chips">${mode('find', 'Find spells')}${mode('mine', 'My spells')}</div>
        <input type="search" id="book-q" value="${esc(st.q)}" placeholder="${st.mode === 'mine' ? 'Search your spells…' : 'Words from the name or rules text: fire, speed, blind, swift…'}" aria-label="Search spells" autocomplete="off"
          title="Searches names, summaries and the full rules text. Every word must appear. You can also type filters: level:3 school:evocation type:fire save:will range:touch class:wizard book:apg">
        <select id="book-cls" aria-label="Class list" title="Only spells on this class's list"${st.mode === 'mine' ? ' hidden' : ''}><option value="">Any class</option>${classes.map(c => `<option value="${esc(c)}"${c === st.cls ? ' selected' : ''}>${esc(c)} list</option>`).join('')}</select>
        ${filterSelect(FILTERS[0], st.f.school).replace(/<label[^>]*>School/, '<label class="book-main-school">').replace('>Any<', '>Any school<')}
        <select id="book-lvl" aria-label="Spell level"><option value="">Any level</option>${Array.from({ length: 10 }, (_, L) => `<option value="${L}"${String(st.lvl) === String(L) ? ' selected' : ''}>${L ? ord(L) + ' level' : 'Cantrips / 0'}</option>`).join('')}</select>
      </div>
      <details class="book-filters"${st.more ? ' open' : ''}><summary class="small">More filters <span id="book-fcount" class="muted">${nOn ? `(${nOn} on)` : ''}</span></summary>
        <div class="book-filter-grid">${FILTERS.slice(1).map(F => filterSelect(F, st.f[F.k])).join('')}</div>
        <p class="small" style="margin:6px 0 0"><button class="btn small ghost" data-action="book-clear">Clear filters</button>
          <span class="muted">Tip: type filters in the search box too, e.g. <span class="kbd">type:fire level:3</span> or <span class="kbd">save:will range:touch</span>.</span></p></details>
      <div id="book-results" class="book-results">${resultsHtml()}</div>`,
      { cls: 'span-2', fold: 'spells:book', summary: st.mode === 'mine' ? 'your spells' : 'find spells' });
  }
  async function addSpell(name, L) {
    const { App, M, changed, toast } = U();
    const lv = App.ch.spellcasting.levels[L];
    if (!lv) return;
    lv.spells.push({ id: M.uid(), name, prepared: '' });
    try { await U().srdAutofill(`spellcasting/levels/${L}/spells/${lv.spells.length - 1}/name`, true); } catch (e) { /* details stay blank */ }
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
    A['book-clear'] = () => { const st = state(); st.f = {}; st.limit = PAGE; document.querySelectorAll('.book-f').forEach(s => { s.value = ''; }); drawResults(); };
    document.addEventListener('input', e => {
      if (e.target.id !== 'book-q') return;
      const st = state(); st.q = e.target.value; st.limit = PAGE; drawResults();
    });
    document.addEventListener('change', e => {
      const t = e.target, st = state();
      if (t.id === 'book-cls') { st.cls = t.value; st.clsTouched = true; }
      else if (t.id === 'book-lvl') st.lvl = t.value;
      else if (t.classList && t.classList.contains('book-f')) st.f[t.dataset.k] = t.value;
      else return;
      st.limit = PAGE; drawResults();
    });
    document.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('book-filters')) state().more = e.target.open; }, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  window.PF_BOOK = { card, findResults, mineResults, FILTERS };
})();
