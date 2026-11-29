// Feat Finder (Feats tab): search every feat in the rules data (names, summaries and full rules text) or your own,
// filter by type, whether you qualify, what kind of prerequisite it has, what it's about and book; read the full
// text with each prerequisite checked against your character and the feats it leads to; add a feat with one click.
// Uses the sheet's internals through window.PF_UI.
(function () {
  'use strict';
  const U = () => window.PF_UI;
  const S = () => window.PF_SRD;
  const PAGE = 40;
  const norm = s => String(s || '').toLowerCase().replace(/[’‘']/g, '').replace(/[^a-z0-9/+ -]+/g, ' ').replace(/\s+/g, ' ').trim();
  // A word found at the start of a word ("rope" finds ropes, not properties; "fire" finds fireball)
  const hasW = (t, w) => (' ' + t).includes(' ' + w) || t.includes('-' + w) || t.includes('/' + w);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // ----- Full rules text (data/srd/feat-text.json), loaded the first time the finder is drawn
  let TEXT = null, TEXTN = null, textLoading = false;
  function loadText() {
    if (TEXT || textLoading) return;
    textLoading = true;
    const ver = ((document.querySelector('script[src*="js/featbook.js"]') || {}).src || '').split('?v=')[1] || '1';
    fetch(`data/srd/feat-text.json?v=${ver}`).then(r => (r.ok ? r.json() : {})).catch(() => ({})).then(j => {
      TEXT = new Map(Object.entries(j || {}).map(([k, v]) => [k.toLowerCase(), v]));
      TEXTN = new Map([...TEXT].map(([k, v]) => [k, norm(v)]));
      drawResults();
    });
  }
  const fullText = it => (TEXT && it ? TEXT.get(String(it.n).toLowerCase()) || '' : '');
  // What the feat does: its Benefit (and Normal / Special), without the prerequisites
  const benefit = it => { const t = fullText(it); return t ? t.replace(/^Prerequisites?:.*$/m, '') : `${it.b || ''} ${it.d || ''}`; };

  // ----- Prerequisites, split into clauses ("Str 13", "Power Attack", "base attack bonus +1 or monk level 4th")
  const clauses = it => String((it && it.p) || '').replace(/\.$/, '').split(/[,;]\s*(?![^(]*\))/).map(x => x.trim().replace(/^and\s+/i, '')).filter(Boolean);
  const RACES = /\b(aasimar|catfolk|changeling|dhampir|drow|duergar|dwarf|dwarves|elf|elves|fetchling|gillman|gnome|goblin|grippli|half-elf|half-orc|halfling|hobgoblin|human|ifrit|kitsune|kobold|merfolk|nagaji|orc|oread|ratfolk|samsaran|strix|suli|svirfneblin|sylph|tengu|tiefling|undine|vanara|vishkanya|wayang|wyrwood|wyvaran)\b/i;
  function featIn(c) {
    const sp = S(), n = c.replace(/\*+/g, '').trim();
    return n && sp.find('feats', n) && !/\b(ranks?|level|bonus)\b/i.test(n) ? sp.find('feats', n) : null;
  }
  const KIND = {
    none: it => !clauses(it).length,
    bab: it => /base attack bonus/i.test(it.p || ''),
    abil: it => clauses(it).some(c => /^(str|dex|con|int|wis|cha)\w*\s+\d+/i.test(c)),
    feat: it => clauses(it).some(c => c.split(/\s+or\s+/i).some(featIn)),
    skill: it => /\d+ ranks?\b/i.test(it.p || ''),
    cls: it => /\blevel\b|class feature|\bclass\b|-level/i.test(it.p || '') && !/^caster level/i.test(it.p || ''),
    caster: it => /caster level|cast .*spells|spellcasting|spell-like/i.test(it.p || ''),
    race: it => RACES.test(it.p || ''),
  };
  // ----- What a feat is about: words in its benefit
  const TOPIC = [
    ['melee', 'Melee attacks', /\bmelee\b/],
    ['ranged', 'Ranged and archery', /\branged\b|\bbows?\b|crossbow|\bshots?\b/],
    ['thrown', 'Thrown weapons', /\bthrown?\b/],
    ['twf', 'Two-weapon fighting', /two-weapon|off-hand/],
    ['unarmed', 'Unarmed and monk', /unarmed strike|flurry of blows|\bki\b/],
    ['natural', 'Natural attacks', /natural (attack|weapon)|\bbite\b|\bclaws?\b/],
    ['shield', 'Shields', /\bshields?\b/],
    ['crit', 'Critical hits', /critical (hit|threat)|confirm/],
    ['maneuver', 'Combat maneuvers', /combat maneuver|bull rush|\btrip\b|disarm|grapple|sunder|overrun|reposition|dirty trick|\bdrag\b|\bsteal\b|\bfeint/],
    ['aoo', 'Attacks of opportunity', /attacks? of opportunity/],
    ['ac', 'Armor Class', /armor class|\bac\b|dodge bonus|flat-footed/],
    ['saves', 'Saving throws', /saving throws?|\bsaves?\b/],
    ['hp', 'Hit points and healing', /hit points|\bheal/],
    ['init', 'Initiative', /initiative/],
    ['move', 'Movement and charging', /\bspeed\b|5-foot step|\bcharge|\bmove action|\bwithdraw/],
    ['skills', 'Skills', /\b(acrobatics|appraise|bluff|climb|craft|diplomacy|disable device|disguise|escape artist|fly|handle animal|heal|intimidate|knowledge|linguistics|perception|perform|profession|ride|sense motive|sleight of hand|spellcraft|stealth|survival|swim|use magic device)\b|skill checks?/],
    ['spells', 'Spellcasting', /\bspells?\b|caster level|spell-like|concentration/],
    ['channel', 'Channel energy', /channel(ed|ing)? (energy|positive|negative)|\bchannel\b/],
    ['shape', 'Wild shape', /wild shape/],
    ['companion', 'Companions and mounts', /animal companion|familiar|eidolon|\bmount(ed)?\b/],
    ['firearm', 'Firearms and grit', /firearm|\bgrit\b|\bguns?\b/],
    ['perform', 'Performance and panache', /bardic performance|raging song|\bpanache\b|\bperformance\b/],
    ['rage', 'Rage', /\brage\b|bloodrage/],
    ['item', 'Making items', /\bcreate\b.*\bitems?\b|\bcraft\b.*\b(magic|wondrous|arms|wand|staff|rod|ring|potion|scroll)/],
  ];
  const TYPES = ['Combat', 'General', 'Critical', 'Item Creation', 'Metamagic', 'Style', 'Teamwork', 'Performance', 'Story', 'Grit', 'Panache', 'Called Shot', 'Hero Point', 'Words of Power', 'Mythic', 'Monster'];
  const typesOf = it => String(it.t || '').split(/,\s*/).filter(Boolean);
  const BOOKS = { CRB: 'Core Rulebook', APG: "Advanced Player's Guide", UM: 'Ultimate Magic', UC: 'Ultimate Combat', ARG: 'Advanced Race Guide', ACG: 'Advanced Class Guide',
    UCa: 'Ultimate Campaign', MA: 'Mythic Adventures', B1: 'Bestiary' };

  // Whether you qualify, worked out once per drawing
  let PRE = new Map();
  function pre(it) {
    if (!PRE.has(it.n)) {
      let r;
      try { r = U().featPrereqs(it); } catch (e) { r = { met: [], unmet: [] }; }
      r = { met: r.met.slice(), unmet: r.unmet.slice() };
      // A race clause ("dwarf", "half-orc or orc", "Grippli") against the character's race
      const race = myRace();
      if (race) for (const c of clauses(it)) {
        if (r.met.includes(c) || r.unmet.includes(c)) continue;
        const alts = c.split(/\s+or\s+/i).map(x => norm(x).replace(/\*+/g, ''));
        if (!alts.every(a => RACES.test(a) && a.split(' ').length <= 2)) continue;
        const rw = race.split(' ');   // "half-elf" stays one word, so it isn't an elf
        (alts.some(a => { const k = a.replace(/^dwarves$/, 'dwarf').replace(/^elves$/, 'elf'); return race === k || rw.includes(k); }) ? r.met : r.unmet).push(c);
      }
      PRE.set(it.n, r);
    }
    return PRE.get(it.n);
  }
  const myRace = () => { const { App } = U(); return norm((App.ch.race && App.ch.race.preset) || (App.ch.info && App.ch.info.race) || ''); };
  const taken = name => { const { App } = U(), k = norm(name); return App.ch.feats.filter(f => norm(f.name) === k || norm(f.name).startsWith(k + ' (')).length; };
  const repeatable = it => /multiple times|more than once|several times/i.test(fullText(it) || it.b || '');

  const FILTERS = [
    { k: 'type', l: 'Type', o: TYPES.map(x => [x, x]), t: (it, v) => typesOf(it).includes(v) },
    { k: 'can', l: 'You', title: 'Checked against your scores, BAB, skill ranks, feats and class levels. Prerequisites the sheet can\'t check (class features, race) count as met.',
      o: [['yes', 'Qualify now'], ['no', 'Missing something'], ['new', 'Qualify and don\'t have it'], ['have', 'Already have it']],
      t: (it, v) => { const ok = !pre(it).unmet.length, has = taken(it.n) > 0; return v === 'yes' ? ok : v === 'no' ? !ok : v === 'have' ? has : ok && (!has || repeatable(it)); } },
    { k: 'pre', l: 'Prerequisite', o: [['none', 'None'], ['bab', 'Base attack bonus'], ['abil', 'Ability score'], ['feat', 'Another feat'], ['skill', 'Skill ranks'], ['cls', 'Class level or feature'], ['caster', 'Spellcasting'], ['race', 'Race']],
      t: (it, v) => KIND[v](it) },
    { k: 'nopre', l: 'Without', title: 'Leave out feats that need this', o: [['bab', 'BAB'], ['abil', 'Ability score'], ['feat', 'Other feats'], ['skill', 'Skill ranks'], ['cls', 'Class level or feature'], ['caster', 'Spellcasting'], ['race', 'A race']],
      t: (it, v) => !KIND[v](it) },
    { k: 'topic', l: 'About', o: TOPIC.map(([v, l]) => [v, l]), t: (it, v) => { const T = TOPIC.find(x => x[0] === v); return T && T[2].test(norm(it.n) + ' ' + benefit(it).toLowerCase()); } },
    { k: 'tree', l: 'Builds on', o: [['mine', 'One of my feats'], ['root', 'Nothing (starts a chain)'], ['leads', 'Leads to other feats']],
      t: (it, v) => { const needs = clauses(it).flatMap(c => c.split(/\s+or\s+/i)).map(featIn).filter(Boolean);
        return v === 'mine' ? needs.some(f => taken(f.n)) : v === 'root' ? !needs.length : (leadsTo(it.n) || []).length > 0; } },
    { k: 'book', l: 'Book', o: null, t: (it, v) => it.s === v },
  ];

  // Feats that list this one in their prerequisites
  let LEADS = null;
  function leadsTo(name) {
    if (!LEADS) {
      LEADS = new Map();
      for (const it of S().list('feats')) for (const c of clauses(it)) for (const alt of c.split(/\s+or\s+/i)) {
        const f = featIn(alt);
        if (f && f.n !== it.n) { const a = LEADS.get(f.n) || []; if (!a.includes(it.n)) a.push(it.n); LEADS.set(f.n, a); }
      }
    }
    return LEADS.get(name);
  }

  function state() {
    const { App } = U();
    if (!App.featbook) App.featbook = { mode: 'find', q: '', f: {}, limit: PAGE, open: new Set(), more: false };
    return App.featbook;
  }
  // The search box: words, plus key:value filters (type:combat can:yes pre:bab about:ranged book:apg needs:"power attack")
  function parseQuery(q) {
    const words = [], extra = {};
    for (const tok of String(q || '').match(/\w+:"[^"]+"|"[^"]+"|\S+/g) || []) {
      const m = /^(type|can|you|pre|prereq|without|about|topic|tree|book|needs|req|requires):(.+)$/i.exec(tok);
      if (m) extra[m[1].toLowerCase()] = m[2].replace(/"/g, '').toLowerCase(); else words.push(norm(tok.replace(/"/g, '')));
    }
    return { words: words.filter(Boolean), extra };
  }
  const ALIAS = { you: 'can', prereq: 'pre', without: 'nopre', req: 'needs', requires: 'needs', about: 'topic' };
  function queryFilters(extra) {
    const out = [];
    for (const [k0, v] of Object.entries(extra)) {
      const k = ALIAS[k0] || k0;
      if (k === 'needs') { const nv = norm(v); out.push(it => clauses(it).some(c => norm(c).includes(nv))); continue; }
      if (k === 'book') { out.push(it => norm(it.s) === norm(v) || norm(BOOKS[it.s] || '').startsWith(norm(v))); continue; }
      const F = FILTERS.find(f => f.k === k);
      if (!F) continue;
      const opt = (F.o || []).find(([val, lab]) => norm(val).startsWith(norm(v)) || norm(lab).startsWith(norm(v)));
      out.push(opt ? (it => F.t(it, opt[0])) : (() => false));
    }
    return out;
  }
  // 4 the name, 3 name starts with it, 2.5 every word a whole word of the name, 2 inside the name, 1 summary / prerequisites / benefit, 0.5 the full text only
  function score(it, words) {
    if (!words.length) return 1;
    const name = norm(it.n), short = `${name} ${norm(it.t)} ${norm(it.d)} ${norm(it.p)} ${norm(it.b)}`;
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
  function tests(st, extra) {
    return Object.entries(st.f).filter(([, v]) => v).map(([k, v]) => { const F = FILTERS.find(x => x.k === k); return F ? (it => F.t(it, v)) : null; }).filter(Boolean).concat(queryFilters(extra));
  }
  // Mythic feats stay out unless you have a mythic tier or ask for them; monster feats unless asked for
  function hiddenKinds(st, extra) {
    const { App } = U(), ty = norm(st.f.type || extra.type || '');
    const out = [];
    if (!(+(App.ch.mythic && App.ch.mythic.tier) > 0) && !ty.startsWith('myth')) out.push('Mythic');
    if (!ty.startsWith('mon')) out.push('Monster');
    return out;
  }
  function findResults() {
    const st = state(), sp = S(), { srdOn } = U();
    const { words, extra } = parseQuery(st.q), T = tests(st, extra), hide = hiddenKinds(st, extra), out = [];
    let hidden = 0;
    for (const it of sp.list('feats')) {
      if (!srdOn(it)) continue;
      if (!T.every(t => t(it))) continue;
      const sc = score(it, words);
      if (!sc) continue;
      if (typesOf(it).some(t => hide.includes(t))) { hidden++; continue; }
      out.push({ it, sc });
    }
    out.sort((a, b) => b.sc - a.sc || a.it.n.localeCompare(b.it.n));
    return { res: out, words, hidden, hide };
  }
  function mineResults() {
    const st = state(), { App } = U(), sp = S();
    const { words, extra } = parseQuery(st.q), T = tests(st, extra), out = [];
    App.ch.feats.forEach((f, i) => {
      if (!String(f.name || '').trim()) return;
      const it = sp.find('feats', f.name);
      if (T.length && !(it && T.every(t => t(it)))) return;
      const sc = score(it || { n: f.name, d: f.text || '' }, words);
      if (sc) out.push({ f, it, i, sc });
    });
    out.sort((a, b) => (words.length ? b.sc - a.sc : 0) || (+a.f.level || 0) - (+b.f.level || 0) || a.f.name.localeCompare(b.f.name));
    return { res: out, words };
  }

  function mark(html, words) {
    const ws = words.filter(w => w.length >= 2).map(reEsc);
    return ws.length ? html.replace(new RegExp(`(^|[^a-z0-9&])(${ws.join('|')})`, 'gi'), '$1<mark>$2</mark>') : html;
  }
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
  const goLink = (name, label) => { const { esc } = U(); return `<button class="link-btn" data-action="fb-go" data-n="${esc(name)}" title="Show ${esc(name)}">${esc(label || name)}</button>`; };
  // Each prerequisite with ✓ (you have it), ⚠ (you don't) or nothing (the sheet can't tell); feats are links
  function preHtml(it) {
    const { esc } = U(), r = pre(it);
    const cs = clauses(it);
    if (!cs.length) return '<span class="muted">none</span>';
    return cs.map(c => {
      const st = r.unmet.includes(c) ? 'warn' : r.met.includes(c) ? 'ok' : '';
      const body = c.split(/(\s+or\s+)/i).map(part => { const f = /^\s+or\s+$/i.test(part) ? null : featIn(part); return f ? goLink(f.n, part.trim()) : esc(part); }).join('');
      return `<span class="fb-pre ${st}" title="${st === 'warn' ? 'You don\'t meet this yet' : st === 'ok' ? 'You meet this' : 'Check this yourself'}">${st === 'warn' ? '⚠ ' : st === 'ok' ? '✓ ' : ''}${body}</span>`;
    }).join(', ');
  }
  function preTag(it) {
    const r = pre(it);
    if (!clauses(it).length) return '<span class="tag ok" title="No prerequisites">no prereqs</span>';
    const { esc } = U();
    if (r.unmet.length) return `<span class="tag warn" title="Missing: ${esc(r.unmet.join('; '))}">⚠ ${esc(r.unmet.join('; '))}</span>`;
    const rest = clauses(it).filter(c => !r.met.includes(c));
    if (!rest.length) return '<span class="tag ok" title="You meet every prerequisite">✓ qualify</span>';
    return r.met.length ? `<span class="tag ok" title="Met: ${esc(r.met.join('; '))}. Check yourself: ${esc(rest.join('; '))}">✓ so far · check ${rest.length}</span>`
      : `<span class="tag" title="The sheet can't check these: ${esc(rest.join('; '))}">? check prereqs</span>`;
  }
  function details(it, words) {
    const { esc } = U();
    if (!it) return '<div class="book-detail small"><p class="muted" style="margin:0">Not in the rules data.</p></div>';
    const t = fullText(it).replace(/^Prerequisites?:.*\n?/m, '');
    const leads = (leadsTo(it.n) || []).slice().sort();
    return `<div class="book-detail small"><p style="margin:2px 0"><strong>Prerequisites:</strong> ${preHtml(it)}</p>
      <p style="margin:2px 0"><strong>Type:</strong> ${esc(it.t || '—')} · <strong>Source:</strong> ${esc(BOOKS[it.s] || it.s)}${repeatable(it) ? ' · <strong>can be taken more than once</strong>' : ''}</p>
      <div class="book-text">${t ? mark(esc(t), words).replace(/^(Benefits?|Normal|Special|Goal|Completion Benefit):/gm, '<strong>$1:</strong>') : esc(it.b || it.d || '')}${!TEXT ? ' <span class="muted">(loading the full text…)</span>' : ''}</div>
      ${leads.length ? `<p style="margin:6px 0 0"><strong>Leads to (${leads.length}):</strong> ${leads.map(n => goLink(n)).join(', ')}</p>` : ''}</div>`;
  }
  function resultsHtml() {
    const st = state(), sp = S(), { esc, App } = U();
    if (!sp || !sp.loaded('feats')) return '<p class="small muted">Loading the feat list…</p>';
    PRE = new Map();
    const more = n => (n > st.limit ? `<p><button class="btn small" data-action="fb-more">Show more (${n - st.limit} left)</button></p>` : '');
    if (st.mode === 'mine') {
      const { res, words } = mineResults();
      if (!res.length) return `<p class="small muted">${App.ch.feats.some(f => f.name) ? 'None of your feats match.' : 'No feats yet: switch to Find feats to add some.'}</p>`;
      return `<p class="small muted book-count">${res.length} of your feats</p>` + res.slice(0, st.limit).map(({ f, it, i, sc }) => {
        const key = 'm:' + i + f.name, open = st.open.has(key), snip = sc === 0.5 && it ? snippet(it, words) : '';
        return `<div class="book-row"><div class="book-main"><button class="link-btn" data-action="fb-toggle" data-k="${esc(key)}" aria-expanded="${open}">${mark(esc(f.name), words)}</button>
          <span class="sub">${f.level ? `level ${esc(f.level)} · ` : ''}${it ? esc(it.t) : 'not in the rules data'}</span> ${it ? preTag(it) : ''}
          ${!open ? `<div class="small muted book-desc">${snip || esc((it && it.d) || f.text || '')}</div>` : ''}</div>
          <span class="book-acts"><button class="icon-btn" data-action="remove" data-list="feats" data-i="${i}" aria-label="Remove ${esc(f.name)}" title="Remove from your feats">✕</button></span>
          ${open ? details(it, words) : ''}</div>`;
      }).join('') + more(res.length);
    }
    const { res, words, hidden, hide } = findResults();
    const hid = hidden ? ` · ${hidden} ${hide.join(' and ').toLowerCase()} feat${hidden === 1 ? '' : 's'} left out (pick that Type to see ${hidden === 1 ? 'it' : 'them'})` : '';
    if (!res.length) return `<p class="small muted">No feats match. Try fewer words or filters${TEXT ? '' : ' (the full text is still loading)'}${hid}.</p>`;
    return `<p class="small muted book-count">${res.length} feat${res.length === 1 ? '' : 's'}${words.length && TEXT ? ' · names, prerequisites and full rules text searched' : ''}${hid}</p>` + res.slice(0, st.limit).map(({ it, sc }) => {
      const key = 'f:' + it.n, open = st.open.has(key), n = taken(it.n), again = repeatable(it);
      const act = (n ? `<span class="small ok-text" title="Already on your Feats tab">✓ have${n > 1 ? ' ×' + n : ''}</span>` : '')
        + (!n || again ? `<button class="btn small" data-action="fb-add" data-n="${esc(it.n)}" title="Add it to your feats${pre(it).unmet.length ? ' (you don\'t meet every prerequisite yet)' : ''}">+ Add</button>` : '');
      const snip = sc === 0.5 ? snippet(it, words) : '';
      return `<div class="book-row"><div class="book-main"><button class="link-btn" data-action="fb-toggle" data-k="${esc(key)}" aria-expanded="${open}">${mark(esc(it.n), words)}</button>
        <span class="sub">${esc(it.t)}</span> ${preTag(it)}
        ${!open ? `<div class="small muted book-desc">${snip || mark(esc(it.d || ''), words)}${it.p ? ` <span class="fb-p">Prerequisites: ${mark(esc(it.p.replace(/\.$/, '')), words)}</span>` : ''}</div>` : ''}</div>
        <span class="book-acts">${act}</span>${open ? details(it, words) : ''}</div>`;
    }).join('') + more(res.length);
  }
  function drawResults() {
    const box = document.getElementById('fb-results');
    if (box) box.innerHTML = resultsHtml();
    const n = document.getElementById('fb-fcount');
    if (n) { const c = Object.entries(state().f).filter(([k, v]) => v && !['type', 'can'].includes(k)).length; n.textContent = c ? `(${c} on)` : ''; }
  }
  function filterSelect(F, cur, anyLabel) {
    const { esc } = U();
    let opts = F.o;
    if (F.k === 'book') {
      const sp = S();
      const books = sp && sp.loaded('feats') ? [...new Set(sp.list('feats').map(x => x.s))] : [];
      opts = books.sort((a, b) => Object.keys(BOOKS).indexOf(a) - Object.keys(BOOKS).indexOf(b)).map(b => [b, BOOKS[b] || b]);
    }
    const sel = `<select class="fb-f" data-k="${F.k}" aria-label="${esc(F.l)}"${F.title ? ` title="${esc(F.title)}"` : ''}><option value="">${esc(anyLabel || 'Any')}</option>${opts.map(([v, l]) => `<option value="${esc(v)}"${String(cur || '') === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    return anyLabel ? sel : `<label class="field book-filter">${esc(F.l)}${sel}</label>`;
  }
  function card() {
    const { esc, card: mkCard } = U(), st = state(), sp = S();
    if (sp && !sp.loaded('feats')) sp.ensure(['feats']).then(() => { if (document.getElementById('fb-results')) U().render(); });
    loadText();
    const mode = (k, l) => `<button class="chip${st.mode === k ? ' on' : ''}" data-action="fb-mode" data-mode="${k}" aria-pressed="${st.mode === k}">${l}</button>`;
    const nOn = Object.entries(st.f).filter(([k, v]) => v && !['type', 'can'].includes(k)).length;
    const F = k => FILTERS.find(x => x.k === k);
    return mkCard('Feat Finder', `<div class="book-tools">
        <div class="chips">${mode('find', 'Find feats')}${mode('mine', 'My feats')}</div>
        <input type="search" id="fb-q" value="${esc(st.q)}" placeholder="${st.mode === 'mine' ? 'Search your feats…' : 'Words from the name or rules text: charge, shield, trip, channel…'}" aria-label="Search feats" autocomplete="off"
          title="Searches names, prerequisites, summaries and the full rules text. Every word must appear. You can also type filters: type:combat can:yes pre:bab about:ranged needs:&quot;power attack&quot; book:apg">
        ${filterSelect(F('type'), st.f.type, 'Any type')}
        ${filterSelect(F('can'), st.f.can, 'Qualify or not')}
      </div>
      <details class="book-filters fb-filters"${st.more ? ' open' : ''}><summary class="small">More filters <span id="fb-fcount" class="muted">${nOn ? `(${nOn} on)` : ''}</span></summary>
        <div class="book-filter-grid">${FILTERS.filter(x => !['type', 'can'].includes(x.k)).map(x => filterSelect(x, st.f[x.k])).join('')}</div>
        <p class="small" style="margin:6px 0 0"><button class="btn small ghost" data-action="fb-clear">Clear filters</button>
          <span class="muted">Tip: type filters in the search box too, e.g. <span class="kbd">can:yes about:ranged</span> or <span class="kbd">needs:"power attack"</span>.</span></p></details>
      <div id="fb-results" class="book-results">${resultsHtml()}</div>`,
      { cls: 'span-2', fold: 'feats:finder', summary: st.mode === 'mine' ? 'your feats' : 'find feats' });
  }
  async function addFeat(name) {
    const { App, changed, toast } = U();
    App.ch.feats.push({ level: App.d && App.d.level ? String(App.d.level) : '', name, text: '', bonuses: [] });
    try { await U().srdAutofill(`feats/${App.ch.feats.length - 1}/name`, true); } catch (e) { /* text stays blank */ }
    changed(true);
    toast(`${name} added to your feats.`);
  }

  function init() {
    const UI = U();
    if (!UI) return;
    const A = UI.actions;
    A['fb-mode'] = el => { const st = state(); st.mode = el.dataset.mode; st.limit = PAGE; U().render(); const q = document.getElementById('fb-q'); if (q) q.focus(); };
    A['fb-toggle'] = el => { const st = state(), k = el.dataset.k; if (st.open.has(k)) st.open.delete(k); else st.open.add(k); drawResults(); };
    A['fb-more'] = () => { state().limit += PAGE; drawResults(); };
    A['fb-add'] = el => addFeat(el.dataset.n);
    A['fb-clear'] = () => { const st = state(); st.f = {}; st.limit = PAGE; document.querySelectorAll('.fb-f').forEach(s => { s.value = ''; }); drawResults(); };
    // A feat named in prerequisites or "leads to": show it, opened
    A['fb-go'] = el => {
      const st = state(), n = el.dataset.n;
      st.mode = 'find'; st.q = `"${n}"`; st.f = {}; st.limit = PAGE; st.open.add('f:' + n);
      U().render();
      const box = document.getElementById('fb-results');
      if (box) box.closest('.card').scrollIntoView({ block: 'nearest' });
    };
    document.addEventListener('input', e => {
      if (e.target.id !== 'fb-q') return;
      const st = state(); st.q = e.target.value; st.limit = PAGE; drawResults();
    });
    document.addEventListener('change', e => {
      const t = e.target;
      if (!(t.classList && t.classList.contains('fb-f'))) return;
      const st = state(); st.f[t.dataset.k] = t.value; st.limit = PAGE; drawResults();
    });
    document.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('fb-filters')) state().more = e.target.open; }, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  window.PF_FEATBOOK = { card, findResults, mineResults, leadsTo, FILTERS };
})();
