// Item Finder (Gear tab): search every magic item, weapon, armor and piece of gear in the rules data (names,
// summaries, construction and full rules text) or what you have; filter by category, slot, price, aura, caster level,
// crafting feat, weight, weapon or armor kind and book; sort by price; read the full text; add an item to the right
// place with one click (worn items to their slot, weapons to Combat, armor to spare armor, the rest to Misc Magic
// Items or Inventory). Uses the sheet's internals through window.PF_UI.
(function () {
  'use strict';
  const U = () => window.PF_UI;
  const S = () => window.PF_SRD;
  const PAGE = 40;
  const KINDS = ['items', 'gear', 'weapons', 'armor'];
  const norm = s => String(s || '').toLowerCase().replace(/[’‘']/g, '').replace(/[^a-z0-9/+ -]+/g, ' ').replace(/\s+/g, ' ').trim();
  // A word found at the start of a word ("rope" finds ropes, not properties; "fire" finds fireball)
  const hasW = (t, w) => (' ' + t).includes(' ' + w) || t.includes('-' + w) || t.includes('/' + w);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // ----- Full rules text (data/srd/item-text.json), loaded the first time the finder is drawn
  let TEXT = null, TEXTN = null, textLoading = false;
  function loadText() {
    if (TEXT || textLoading) return;
    textLoading = true;
    const ver = ((document.querySelector('script[src*="js/itembook.js"]') || {}).src || '').split('?v=')[1] || '1';
    fetch(`data/srd/item-text.json?v=${ver}`).then(r => (r.ok ? r.json() : {})).catch(() => ({})).then(j => {
      TEXT = new Map(Object.entries(j || {}).map(([k, v]) => [k.toLowerCase(), v]));
      TEXTN = new Map([...TEXT].map(([k, v]) => [k, norm(v)]));
      drawResults();
    });
  }
  const fullText = it => (TEXT && it ? TEXT.get(String(it.n).toLowerCase()) || '' : '');

  // ----- One list: magic items and gear with descriptions (items.json), plus weapons, armor and goods that are only
  // in the equipment tables; weapons and armor carry their table stats
  let ALL = null;
  function all() {
    if (ALL) return ALL;
    const sp = S(), byKey = new Map();
    const wp = new Map(sp.list('weapons').map(w => [norm(w.n), w])), ar = new Map(sp.list('armor').map(a => [norm(a.n), a]));
    for (const it of sp.list('items')) byKey.set(norm(it.n), Object.assign({}, it, { wp: wp.get(norm(it.n)), ar: ar.get(norm(it.n)) }));
    const add = (x, k, extra) => { const key = norm(x.n); if (!byKey.has(key)) byKey.set(key, Object.assign({ n: x.n, s: x.s, p: x.cost, w: x.w, slot: '', cl: '', d: '', k }, extra)); };
    sp.list('weapons').forEach(w => add(w, 'Weapon', { wp: w }));
    sp.list('armor').forEach(a => add(a, 'Armor', { ar: a, slot: a.k === 'shield' ? 'shield' : 'armor' }));
    sp.list('gear').forEach(g => add(g, 'Adventuring gear', {}));
    ALL = [...byKey.values()];
    for (const it of ALL) { if (it.cl && !/\d/.test(it.cl)) it.cl = ''; it._p = minPrice(it); it._magic = !!(it.cl || it.au) || /^(Ring|Rod|Staff|Wondrous item|Magic weapon|Magic armor|Artifact|Intelligent item|Cursed item|Weapon ability|Armor ability)$/.test(it.k || ''); }
    return ALL;
  }
  const minPrice = it => (typeof it.p === 'number' ? it.p : Array.isArray(it.p) && it.p.length ? Math.min(...it.p.map(x => x[0])) : null);
  const gp = v => {
    if (v === null || v === undefined) return '';
    if (v >= 1) return `${(+v.toFixed(2)).toLocaleString()} gp`;
    if (v >= 0.1) return `${+(v * 10).toFixed(1)} sp`;
    return `${+(v * 100).toFixed(1)} cp`;
  };
  function priceText(it) {
    if (Array.isArray(it.p) && it.p.length) {
      if (it.p.length === 1) return `${gp(it.p[0][0])}${it.p[0][1] ? ` (${it.p[0][1]})` : ''}`;
      return `${gp(it.p[0][0])} – ${gp(it.p[it.p.length - 1][0])} (${it.p.map(x => x[1]).join(' / ')})`;
    }
    return typeof it.p === 'number' ? gp(it.p) : '';
  }
  const SLOTS = [['belt', 'Belt'], ['body', 'Body'], ['chest', 'Chest'], ['eyes', 'Eyes'], ['feet', 'Feet'], ['hands', 'Hands'], ['head', 'Head'], ['headband', 'Headband'],
    ['neck', 'Neck'], ['ring', 'Ring'], ['shoulders', 'Shoulders'], ['wrists', 'Wrists'], ['armor', 'Armor'], ['shield', 'Shield'], ['none', 'Slotless (magic)']];
  const slotOf = it => { const s = norm(it.slot).split(/[ (;,]/)[0]; return s === 'wrist' ? 'wrists' : s; };
  const CATS = [
    ['Magic items', ['Wondrous item', 'Ring', 'Rod', 'Staff', 'Magic weapon', 'Magic armor', 'Weapon ability', 'Armor ability', 'Artifact', 'Intelligent item', 'Cursed item']],
    ['Equipment', ['Weapon', 'Armor', 'Adventuring gear', 'Alchemical', 'Tools and kits', 'Clothing', 'Food, lodging and services', 'Animals, mounts and transport', 'Special material']],
    ['Other', ['Technology', 'Cybertech', 'Pharmaceutical', 'Construct modification']],
  ];
  const myGold = () => { const { App } = U(); return (App.d && App.d.gear && App.d.gear.money) || 0; };
  const PRICES = [['gold', 'What I can afford'], ['100', 'Up to 100 gp'], ['1000', 'Up to 1,000 gp'], ['5000', 'Up to 5,000 gp'], ['10000', 'Up to 10,000 gp'], ['25000', 'Up to 25,000 gp'],
    ['50000', 'Up to 50,000 gp'], ['100000', 'Up to 100,000 gp'], ['more', 'Over 100,000 gp'], ['none', 'No price listed']];
  const SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation', 'universal'];
  const CRAFT = [['wondrous', 'Craft Wondrous Item'], ['arms', 'Craft Magic Arms and Armor'], ['ring', 'Forge Ring'], ['rod', 'Craft Rod'], ['staff', 'Craft Staff'], ['construct', 'Craft Construct'],
    ['wand', 'Craft Wand'], ['potion', 'Brew Potion'], ['scroll', 'Scribe Scroll']];
  const DOES = [
    ['ac', 'Armor Class', /\barmor class\b|\bac\b|deflection bonus|natural armor bonus|armor bonus/],
    ['save', 'Saving throws', /saving throws?|resistance bonus/],
    ['abil', 'Ability scores', /enhancement bonus to (strength|dexterity|constitution|intelligence|wisdom|charisma)|bonus to (strength|dexterity|constitution|intelligence|wisdom|charisma)/],
    ['skill', 'Skills', /competence bonus on [a-z ]+ checks|bonus on (acrobatics|bluff|climb|diplomacy|disguise|escape artist|fly|heal|intimidate|knowledge|perception|perform|ride|sense motive|sleight of hand|spellcraft|stealth|survival|swim|use magic device)/],
    ['attack', 'Attack and damage', /attack rolls?|damage rolls?|\bweapon\b/],
    ['move', 'Movement', /\bspeed\b|\bfly\b|flight|climb speed|swim speed|teleport|dimension door|levitat/],
    ['senses', 'Senses', /darkvision|see invisibility|blindsense|low-light|scent|true seeing/],
    ['resist', 'Resistance and immunity', /\bresistance \d+|immun|spell resistance|\bdr\b|damage reduction/],
    ['heal', 'Healing', /\bheal|cure |hit points/],
    ['cast', 'Casts spells', /\bonce per day\b|\d\/day|times per day|\bcharges?\b|spell-like|\bcasts?\b/],
    ['store', 'Carrying and storage', /extradimensional|holds up to|contents|carrying capacity|\bload\b/],
    ['social', 'Social', /diplomacy|bluff|intimidate|charm|disguise/],
  ];
  const FILTERS = [
    { k: 'cat', l: 'Category', groups: CATS, t: (it, v) => it.k === v || (v === '@magic' && it._magic) || (v === '@gear' && !it._magic) },
    { k: 'slot', l: 'Slot', o: SLOTS, t: (it, v) => v === 'none' ? it._magic && (slotOf(it) === 'none' || !slotOf(it)) && !it.wp && !it.ar : slotOf(it) === v || (v === 'shield' && it.ar && it.ar.k === 'shield') || (v === 'armor' && it.ar && it.ar.k !== 'shield') },
    { k: 'price', l: 'Price', o: PRICES, t: (it, v) => v === 'none' ? it._p === null : it._p === null ? false : v === 'gold' ? it._p <= myGold() : v === 'more' ? it._p > 100000 : it._p <= +v },
    { k: 'magic', l: 'Magic', o: [['yes', 'Magic'], ['no', 'Mundane']], t: (it, v) => (v === 'yes') === it._magic },
    { k: 'school', l: 'Aura school', o: SCHOOLS.map(x => [x, cap(x)]), t: (it, v) => norm(it.au).includes(v) },
    { k: 'aura', l: 'Aura strength', o: [['faint', 'Faint'], ['moderate', 'Moderate'], ['strong', 'Strong'], ['overwhelming', 'Overwhelming']], t: (it, v) => norm(it.au).startsWith(v) },
    { k: 'cl', l: 'Caster level', o: [['1-5', '1st–5th'], ['6-10', '6th–10th'], ['11-15', '11th–15th'], ['16-30', '16th or higher']],
      t: (it, v) => { const c = parseInt(it.cl, 10); const [a, b] = v.split('-').map(Number); return c >= a && c <= b; } },
    { k: 'craft', l: 'Crafting feat', o: CRAFT, t: (it, v) => norm(it.rq).includes(norm((CRAFT.find(c => c[0] === v) || [])[1])) },
    { k: 'does', l: 'Does', o: DOES.map(([v, l]) => [v, l]), t: (it, v) => { const D = DOES.find(x => x[0] === v); return D && D[2].test(norm(it.n) + ' ' + String(fullText(it) || it.d || '').toLowerCase()); } },
    { k: 'wt', l: 'Weight', o: [['0', 'Weightless'], ['1', 'Up to 1 lb.'], ['5', 'Up to 5 lb.'], ['10', 'Up to 10 lb.'], ['heavy', 'Over 10 lb.']],
      t: (it, v) => { const w = +it.w || 0; return v === '0' ? !w : v === 'heavy' ? w > 10 : w <= +v; } },
    { k: 'wk', l: 'Weapon', o: [['light', 'Light melee'], ['one', 'One-handed melee'], ['two', 'Two-handed melee'], ['ranged', 'Ranged'], ['ammo', 'Ammunition'], ['B', 'Bludgeoning'], ['P', 'Piercing'], ['S', 'Slashing'], ['firearm', 'Firearm']],
      t: (it, v) => { const w = it.wp; if (!w) return false; return /^[BPS]$/.test(v) ? String(w.ty || '').includes(v) : v === 'firearm' ? /firearm|pistol|musket|rifle|blunderbuss|shotgun|revolver|pepperbox|culverin|axe-musket|dragon pistol/i.test(w.n + ' ' + (w.sp || '')) : w.k === v; } },
    { k: 'ak', l: 'Armor', o: [['light', 'Light'], ['medium', 'Medium'], ['heavy', 'Heavy'], ['shield', 'Shield']], t: (it, v) => !!it.ar && it.ar.k === v },
    { k: 'book', l: 'Book', o: null, t: (it, v) => it.s === v },
  ];
  const SORTS = [['rel', 'Best match'], ['plo', 'Price: low to high'], ['phi', 'Price: high to low'], ['name', 'Name']];
  const BOOKS = { CRB: 'Core Rulebook', APG: "Advanced Player's Guide", UM: 'Ultimate Magic', UC: 'Ultimate Combat', ARG: 'Advanced Race Guide', ACG: 'Advanced Class Guide',
    UCa: 'Ultimate Campaign', UE: 'Ultimate Equipment', TG: 'Technology Guide', MA: 'Mythic Adventures', MC: 'Monster Codex', B1: 'Bestiary', B2: 'Bestiary 2', B3: 'Bestiary 3', B4: 'Bestiary 4' };

  function state() {
    const { App } = U();
    if (!App.itembook) App.itembook = { mode: 'find', q: '', f: {}, sort: 'rel', limit: PAGE, open: new Set(), more: false };
    return App.itembook;
  }
  // Where an item goes on the sheet
  function dest(it) {
    if (/^(Weapon ability|Armor ability|Construct modification|Special material)$/.test(it.k || '')) return null;
    if (it.k === 'Food, lodging and services' && !(+it.w > 0)) return null;
    // Ammunition is counted in the inventory, where attacks use it up (the weapon's "Uses up")
    if (/^(arrows?|bolts?|bullets?|darts?, blowgun|bamboo shafts?|kestros darts?|atlatl darts?)\b/i.test(it.n)) return { to: 'gear', label: '+ Gear', title: 'Add it to your inventory (Gear tab): attacks with the weapon that shoots it use it up' };
    if ((it.wp && !it.ar) || it.k === 'Magic weapon') return { to: 'weapon', label: '+ Weapon', title: 'Add it to your weapons (Combat tab)' };
    if (it.ar || it.k === 'Magic armor' || /^(armor|shield)$/.test(slotOf(it))) return { to: 'armor', label: '+ Armor', title: 'Add it to your spare armor and shields (Combat tab), ready to wear' };
    const s = slotOf(it);
    if (it._magic && SLOTS.some(([v]) => v === s && !['armor', 'shield', 'none'].includes(v))) return { to: 'slot', label: '+ Wear', title: `Wear it (${s} slot, Gear tab)` };
    if (it._magic) return { to: 'misc', label: '+ Item', title: 'Add it to your misc magic items (Gear tab)' };
    return { to: 'gear', label: '+ Gear', title: 'Add it to your inventory (Gear tab)' };
  }
  // Everything the character has, with where it is
  function owned() {
    const { App } = U(), ch = App.ch, out = [];
    ch.slots.forEach((x, i) => { if (String(x.item || '').trim()) out.push({ name: x.item, where: `worn${x.slot ? ': ' + x.slot : ''}`, list: 'slots', i }); });
    (ch.miscItems || []).forEach((x, i) => { if (String(x.name || '').trim()) out.push({ name: x.name, where: 'misc magic item', list: 'miscItems', i, qty: x.qty }); });
    ch.inventory.forEach((x, i) => { if (String(x.name || '').trim()) out.push({ name: x.name, where: 'inventory', list: 'inventory', i, qty: x.qty }); });
    ch.weapons.forEach((x, i) => { if (String(x.name || '').trim()) out.push({ name: x.name, where: 'weapon', list: 'weapons', i }); });
    ['armor', 'shield'].forEach(k => { const x = ch[k] || {}, n = String(x.name || x.item || '').trim(); if (n) out.push({ name: n, where: `${k} (worn)` }); });
    (ch.armorSpare || []).forEach((x, i) => { const n = String(x.name || x.item || '').trim(); if (n) out.push({ name: n, where: `spare ${x.kind || 'armor'}` }); });
    return out;
  }
  function have(name) {
    const k = norm(name).replace(/^\+\d\s+/, '');
    return owned().filter(o => { const n = norm(o.name).replace(/^\+\d\s+/, ''); return n === k || n.startsWith(k + ' (') || n.endsWith(' ' + k); });
  }
  // The search box: words, plus key:value filters (cat:ring slot:neck price:5000 school:abjuration cl:6 craft:wondrous spell:fireball book:ue)
  function parseQuery(q) {
    const words = [], extra = {};
    for (const tok of String(q || '').match(/\w+:"[^"]+"|"[^"]+"|\S+/g) || []) {
      const m = /^(cat|category|type|slot|price|max|magic|school|aura|cl|craft|feat|spell|does|wt|weight|weapon|armor|book):(.+)$/i.exec(tok);
      if (m) extra[m[1].toLowerCase()] = m[2].replace(/"/g, '').toLowerCase(); else words.push(norm(tok.replace(/"/g, '')));
    }
    return { words: words.filter(Boolean), extra };
  }
  const ALIAS = { category: 'cat', type: 'cat', max: 'price', feat: 'craft', weight: 'wt', weapon: 'wk', armor: 'ak' };
  function queryFilters(extra) {
    const out = [];
    for (const [k0, v] of Object.entries(extra)) {
      const k = ALIAS[k0] || k0;
      if (k === 'spell') { const nv = norm(v); out.push(it => norm(it.rq).includes(nv)); continue; }
      if (k === 'book') { out.push(it => norm(it.s) === norm(v) || norm(BOOKS[it.s] || '').startsWith(norm(v))); continue; }
      if (k === 'price' && /^\d[\d,]*$/.test(v)) { const n = +v.replace(/,/g, ''); out.push(it => it._p !== null && it._p <= n); continue; }
      if (k === 'cl' && /^\d+$/.test(v)) { out.push(it => parseInt(it.cl, 10) === +v); continue; }
      if (k === 'cat') { const nv = norm(v); out.push(it => norm(it.k).startsWith(nv) || (nv === 'magic' && it._magic) || (nv === 'wand' && false)); continue; }
      const F = FILTERS.find(f => f.k === k);
      if (!F) continue;
      const opt = (F.o || []).find(([val, lab]) => norm(val).startsWith(norm(v)) || norm(lab).startsWith(norm(v)) || norm(lab).includes(norm(v)));
      out.push(opt ? (it => F.t(it, opt[0])) : (() => false));
    }
    return out;
  }
  // 4 the name, 3 name starts with it, 2.5 whole words of the name, 2 inside the name, 1 summary / aura / construction, 0.5 the full text only
  function score(it, words) {
    if (!words.length) return 1;
    const name = norm(it.n), short = `${name} ${norm(it.k)} ${norm(it.slot)} ${norm(it.d)} ${norm(it.au)} ${norm(it.rq)} ${it.wp ? norm(it.wp.sp) : ''}`;
    const long = TEXTN ? TEXTN.get(String(it.n).toLowerCase()) || '' : '';
    if (!words.every(w => hasW(short, w) || hasW(long, w))) return 0;
    const q = words.join(' ');
    if (name === q) return 4;
    if (name === q || name.startsWith(q + ' ') || name.startsWith(q + ',')) return 3;
    const nw = name.split(/[ /,-]+/);
    if (words.every(w => nw.includes(w))) return 2.5;
    if (words.every(w => hasW(name, w))) return 2;
    return words.every(w => hasW(short, w)) ? 1 : 0.5;
  }
  function tests(st, extra) {
    return Object.entries(st.f).filter(([, v]) => v).map(([k, v]) => { const F = FILTERS.find(x => x.k === k); return F ? (it => F.t(it, v)) : null; }).filter(Boolean).concat(queryFilters(extra));
  }
  function sortBy(st) {
    const P = x => (x.it._p === null ? Infinity : x.it._p);
    return st.sort === 'plo' ? (a, b) => P(a) - P(b) || a.it.n.localeCompare(b.it.n)
      : st.sort === 'phi' ? (a, b) => (b.it._p ?? -1) - (a.it._p ?? -1) || a.it.n.localeCompare(b.it.n)
      : st.sort === 'name' ? (a, b) => a.it.n.localeCompare(b.it.n)
      : (a, b) => b.sc - a.sc || a.it.n.localeCompare(b.it.n);
  }
  function findResults() {
    const st = state(), { srdOn } = U();
    const { words, extra } = parseQuery(st.q), T = tests(st, extra), out = [];
    for (const it of all()) {
      if (!srdOn(it)) continue;
      if (!T.every(t => t(it))) continue;
      const sc = score(it, words);
      if (sc) out.push({ it, sc });
    }
    out.sort(sortBy(st));
    return { res: out, words };
  }
  function mineResults() {
    const st = state(), sp = S();
    const { words, extra } = parseQuery(st.q), T = tests(st, extra), out = [];
    const idx = new Map(all().map(it => [norm(it.n), it]));
    for (const o of owned()) {
      const key = norm(o.name);
      const it = idx.get(key) || idx.get(key.replace(/^\+\d\s+/, '')) || (sp.findAny ? (sp.findAny(KINDS, o.name) || {}).item : null);
      const full = it && idx.get(norm(it.n)) || it;
      if (T.length && !(full && T.every(t => t(full)))) continue;
      const sc = score(full || { n: o.name, d: '' }, words);
      if (sc) out.push({ o, it: full, sc });
    }
    out.sort((a, b) => (words.length ? b.sc - a.sc : 0) || a.o.where.localeCompare(b.o.where) || a.o.name.localeCompare(b.o.name));
    return { res: out, words };
  }

  function mark(html, words) {
    const ws = words.filter(w => w.length >= 2).map(reEsc);
    return ws.length ? html.replace(new RegExp(`(^|[^a-z0-9&])(${ws.join('|')})`, 'gi'), '$1<mark>$2</mark>') : html;
  }
  function snippet(it, words) {
    const { esc } = U(), t = fullText(it) || it.d || '';
    if (!t || !words.length) return '';
    const low = t.toLowerCase();
    let at = -1;
    for (const w of words) { const m = new RegExp(`(^|[^a-z0-9])${w.replace(/\+/g, '\+')}`).exec(low); const k = m ? m.index + m[1].length : -1; if (k >= 0 && (at < 0 || k < at)) at = k; }
    if (at < 0) return '';
    const a = Math.max(0, at - 70), b = Math.min(t.length, at + 130);
    return (a ? '…' : '') + mark(esc(t.slice(a, b).replace(/\s+/g, ' ')), words) + (b < t.length ? '…' : '');
  }
  function stats(it) {
    const w = it.wp, a = it.ar, bits = [];
    if (w) bits.push(`${w.dm || w.ds}${w.cr && w.cr !== '20' ? ' ' + w.cr : ''}/${String(w.x || 'x2').replace('x', '×')}`, w.ty, w.rg ? `${w.rg} ft.` : '', w.k === 'two' ? 'two-handed' : w.k === 'one' ? 'one-handed' : w.k, w.sp && w.sp !== '—' ? w.sp : '');
    if (a) bits.push(`${a.k === 'shield' ? 'shield' : 'armor'} +${a.ac}`, a.md !== null && a.md !== undefined ? `max Dex +${a.md}` : '', a.acp ? `ACP ${a.acp}` : '', a.asf ? `ASF ${a.asf}%` : '', a.k !== 'shield' ? a.k : '');
    return bits.filter(Boolean);
  }
  function line(it) {
    const { esc } = U(), s = slotOf(it);
    return [it.k, it._magic && s && s !== 'none' ? `${s} slot` : '', priceText(it), +it.w ? `${it.w} lb.` : '', it.cl ? `CL ${it.cl}` : ''].concat(stats(it).slice(0, 2)).filter(Boolean).map(esc).join(' · ');
  }
  function details(it, words) {
    const { esc } = U();
    if (!it) return '<div class="book-detail small"><p class="muted" style="margin:0">Not in the rules data.</p></div>';
    const bits = [['Category', it.k], ['Slot', it.slot && it.slot !== 'none' ? it.slot : it._magic ? 'none' : ''], ['Price', priceText(it)], ['Weight', +it.w ? `${it.w} lb.` : ''], ['Aura', it.au], ['Caster level', it.cl], ['Source', BOOKS[it.s] || it.s]].filter(([, v]) => v);
    const st = stats(it);
    const t = fullText(it) || it.d || '';
    return `<div class="book-detail small"><p style="margin:2px 0">${bits.map(([k, v]) => `<strong>${k}:</strong> ${esc(v)}`).join(' · ')}</p>
      ${st.length ? `<p style="margin:2px 0"><strong>${it.wp ? 'Weapon' : 'Armor'}:</strong> ${esc(st.join(' · '))}</p>` : ''}
      ${it.rq || it.cc ? `<p style="margin:2px 0">${it.rq ? `<strong>Construction:</strong> ${mark(esc(it.rq), words)}` : ''}${it.cc ? ` · <strong>Cost to create:</strong> ${esc(it.cc)}` : ''}</p>` : ''}
      ${t ? `<div class="book-text">${mark(esc(t), words)}</div>` : '<p class="muted" style="margin:4px 0 0">No description in the rules data.</p>'}${!TEXT ? ' <span class="muted">(loading the full text…)</span>' : ''}</div>`;
  }
  function resultsHtml() {
    const st = state(), sp = S(), { esc } = U();
    if (!sp || !KINDS.every(k => sp.loaded(k))) return '<p class="small muted">Loading the item lists…</p>';
    const more = n => (n > st.limit ? `<p><button class="btn small" data-action="ib-more">Show more (${n - st.limit} left)</button></p>` : '');
    if (st.mode === 'mine') {
      const { res, words } = mineResults();
      if (!res.length) return `<p class="small muted">${owned().length ? 'Nothing you have matches.' : 'Nothing yet: switch to Find items to add some.'}</p>`;
      return `<p class="small muted book-count">${res.length} of your items</p>` + res.slice(0, st.limit).map(({ o, it, sc }, n) => {
        const key = 'm:' + n + o.name, open = st.open.has(key), snip = sc === 0.5 && it ? snippet(it, words) : '';
        return `<div class="book-row"><div class="book-main"><button class="link-btn" data-action="ib-toggle" data-k="${esc(key)}" aria-expanded="${open}">${mark(esc(o.name), words)}</button>
          <span class="sub">${esc(o.where)}${o.qty > 1 ? ' ×' + esc(o.qty) : ''}${it ? ' · ' + line(it) : ''}</span>
          ${!open ? `<div class="small muted book-desc">${snip || esc((it && it.d) || '').slice(0, 260)}</div>` : ''}</div>
          <span class="book-acts">${o.list ? `<button class="icon-btn" data-action="remove" data-list="${o.list}" data-i="${o.i}" aria-label="Remove ${esc(o.name)}" title="Remove it">✕</button>` : ''}</span>
          ${open ? details(it, words) : ''}</div>`;
      }).join('') + more(res.length);
    }
    const { res, words } = findResults();
    if (!res.length) return `<p class="small muted">No items match. Try fewer words or filters${TEXT ? '' : ' (the full text is still loading)'}.</p>`;
    const gold = st.f.price === 'gold' ? ` · you have ${gp(myGold()) || '0 gp'}` : '';
    return `<p class="small muted book-count">${res.length} item${res.length === 1 ? '' : 's'}${words.length && TEXT ? ' · names, construction and full rules text searched' : ''}${gold}</p>` + res.slice(0, st.limit).map(({ it, sc }) => {
      const key = 'f:' + it.n, open = st.open.has(key), h = have(it.n), d = dest(it);
      const act = (h.length ? `<span class="small ok-text" title="You have it: ${esc(h.map(x => x.where).join(', '))}">✓ have</span>` : '')
        + (d ? `<button class="btn small" data-action="ib-add" data-n="${esc(it.n)}" title="${esc(d.title)}">${esc(d.label)}</button>` : '');
      const snip = sc === 0.5 ? snippet(it, words) : '';
      return `<div class="book-row"><div class="book-main"><button class="link-btn" data-action="ib-toggle" data-k="${esc(key)}" aria-expanded="${open}">${mark(esc(it.n), words)}</button>
        <span class="sub">${line(it)}</span>
        ${!open ? `<div class="small muted book-desc">${snip || mark(esc(String(it.d || '').slice(0, 260)), words)}${String(it.d || '').length > 260 && !snip ? '…' : ''}</div>` : ''}</div>
        <span class="book-acts">${act}</span>${open ? details(it, words) : ''}</div>`;
    }).join('') + more(res.length);
  }
  function drawResults() {
    const box = document.getElementById('ib-results');
    if (box) box.innerHTML = resultsHtml();
    const n = document.getElementById('ib-fcount');
    if (n) { const c = Object.entries(state().f).filter(([k, v]) => v && !MAIN.includes(k)).length; n.textContent = c ? `(${c} on)` : ''; }
  }
  const MAIN = ['cat', 'slot', 'price'];
  function filterSelect(F, cur, anyLabel) {
    const { esc } = U();
    const opt = (v, l) => `<option value="${esc(v)}"${String(cur || '') === String(v) ? ' selected' : ''}>${esc(l)}</option>`;
    let body;
    if (F.groups) body = opt('@magic', 'Any magic item') + opt('@gear', 'Any mundane item') + F.groups.map(([g, list]) => `<optgroup label="${esc(g)}">${list.map(c => opt(c, c)).join('')}</optgroup>`).join('');
    else {
      let opts = F.o;
      if (F.k === 'book') {
        const books = [...new Set(all().map(x => x.s))];
        opts = books.sort((a, b) => (Object.keys(BOOKS).indexOf(a) + 1 || 99) - (Object.keys(BOOKS).indexOf(b) + 1 || 99)).map(b => [b, BOOKS[b] || b]);
      }
      body = opts.map(([v, l]) => opt(v, l)).join('');
    }
    const sel = `<select class="ib-f" data-k="${F.k}" aria-label="${esc(F.l)}"><option value="">${esc(anyLabel || 'Any')}</option>${body}</select>`;
    return anyLabel ? sel : `<label class="field book-filter">${esc(F.l)}${sel}</label>`;
  }
  function card() {
    const { esc, card: mkCard } = U(), st = state(), sp = S();
    if (sp && !KINDS.every(k => sp.loaded(k))) { sp.ensure(KINDS).then(() => { ALL = null; if (document.getElementById('ib-results')) U().render(); }); return mkCard('Item Finder', '<div id="ib-results"><p class="small muted">Loading the item lists…</p></div>', { cls: 'span-2' }); }
    loadText();
    const mode = (k, l) => `<button class="chip${st.mode === k ? ' on' : ''}" data-action="ib-mode" data-mode="${k}" aria-pressed="${st.mode === k}">${l}</button>`;
    const nOn = Object.entries(st.f).filter(([k, v]) => v && !MAIN.includes(k)).length;
    const F = k => FILTERS.find(x => x.k === k);
    return mkCard('Item Finder', `<div class="book-tools">
        <div class="chips">${mode('find', 'Find items')}${mode('mine', 'My items')}</div>
        <input type="search" id="ib-q" value="${esc(st.q)}" placeholder="${st.mode === 'mine' ? 'Search what you have…' : 'Words from the name or rules text: cloak, darkvision, fly, flaming…'}" aria-label="Search items" autocomplete="off"
          title="Searches names, summaries, construction requirements and the full rules text. Every word must appear. You can also type filters: cat:ring slot:neck price:5000 school:abjuration cl:6 craft:wondrous spell:fireball book:ue">
        ${filterSelect(F('cat'), st.f.cat, 'Any category')}
        ${filterSelect(F('slot'), st.f.slot, 'Any slot')}
        ${filterSelect(F('price'), st.f.price, 'Any price')}
        <select id="ib-sort" aria-label="Sort by">${SORTS.map(([v, l]) => `<option value="${v}"${st.sort === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
      </div>
      <details class="book-filters ib-filters"${st.more ? ' open' : ''}><summary class="small">More filters <span id="ib-fcount" class="muted">${nOn ? `(${nOn} on)` : ''}</span></summary>
        <div class="book-filter-grid">${FILTERS.filter(x => !MAIN.includes(x.k)).map(x => filterSelect(x, st.f[x.k])).join('')}</div>
        <p class="small" style="margin:6px 0 0"><button class="btn small ghost" data-action="ib-clear">Clear filters</button>
          <span class="muted">Tip: type filters in the search box too, e.g. <span class="kbd">slot:neck price:5000</span> or <span class="kbd">spell:fireball</span>. Potions, scrolls and wands: add them on Misc Magic Items by name (Wand of Cure Light Wounds) and use <strong>Set up</strong>.</span></p></details>
      <div id="ib-results" class="book-results">${resultsHtml()}</div>`,
      { cls: 'span-2', fold: 'gear:finder', summary: st.mode === 'mine' ? 'your items' : 'find items' });
  }
  async function addItem(name) {
    const UI = U(), { App, M, D, changed, toast, srdAutofill } = UI, ch = App.ch;
    const it = all().find(x => x.n === name);
    if (!it) return;
    const d = dest(it);
    if (!d) return;
    // How did you get it? Bought, crafted, found or an amount, taken from the coins if you say so (Cancel: not added)
    const price = S().priceOf(it, it.n);
    const ask = UI.acquireDialog && (!UI.askAcquireOn || UI.askAcquireOn());   // off on the Settings tab: just add it
    // Inventory and misc magic items can come several at a time (arrows, potions); weapons, armor and worn items one
    const counted = !['weapon', 'armor', 'slot'].includes(d.to);
    const acq = ask ? await UI.acquireDialog(it.n, price > 0 ? price : 0, !!it._magic, 'Cancel', { qty: counted ? 1 : null }) : { how: '', paid: 0, pay: false };
    if (!acq) return;
    const before = { inv: ch.inventory.length, misc: (ch.miscItems || []).length, w: ch.weapons.length, spare: (ch.armorSpare || []).length, slots: ch.slots.length };
    const pay = () => {
      if (!acq.how) return '';
      const row = ch.inventory.length > before.inv ? ch.inventory[ch.inventory.length - 1]
        : (ch.miscItems || []).length > before.misc ? ch.miscItems[ch.miscItems.length - 1]
        : ch.weapons.length > before.w ? ch.weapons[ch.weapons.length - 1]
        : (ch.armorSpare || []).length > before.spare ? ch.armorSpare[ch.armorSpare.length - 1]
        : ch.slots.find(x => x.item === it.n) || null;
      if (row) row.acqAsked = true;
      return UI.settleAcquire(row || {}, acq);
    };
    const fill = async path => { try { await srdAutofill(path, true); } catch (e) { /* stays as typed */ } };
    let msg;
    if (d.to === 'weapon') {
      const w = M.blankWeapon(); w.name = it.n; ch.weapons.push(w);
      await fill(`weapons/${ch.weapons.length - 1}/name`);
      msg = `${it.n} added to your weapons (Combat tab).`;
    } else if (d.to === 'armor') {
      const shield = (it.ar && it.ar.k === 'shield') || slotOf(it) === 'shield' || /shield|buckler/i.test(it.n) && !/armor/i.test(it.n);
      // The equipment tables say "Shield, Heavy; Steel": the sheet's table says "Heavy Shield"
      const table = shield ? D.shields : D.armor, k = norm(it.n).replace(/^shield (light|heavy|tower)\b.*$/, '$1 shield');
      const base = (table.find(a => norm(a.name) === k) || table.find(a => norm(a.name).split(' (')[0] === k) || {}).name || '';
      ch.armorSpare = (ch.armorSpare || []).concat({ kind: shield ? 'shield' : 'armor', name: it.n, item: base, material: '', enh: 0, mSkill: 0, mDex: 0, weight: base ? '' : (+it.w || ''), abilities: [], carried: true });
      msg = `${it.n} added to your spare ${shield ? 'shields' : 'armor'} (Combat tab): Wear it from there.${base ? '' : ' Pick its armor type there.'}`;
    } else if (d.to === 'slot') {
      ch.slots.push({ slot: '', item: it.n, text: '', bonuses: [] });
      const i = ch.slots.length - 1;
      await fill(`slots/${i}/item`);
      if (UI.placeWorn) UI.placeWorn(i, true);   // into the empty row for its slot
      const row = ch.slots.find(x => x.item === it.n);
      msg = `${it.n} added to your worn items${row && row.slot ? ` (${row.slot})` : ''} (Gear tab).`;
    } else if (d.to === 'misc') {
      ch.miscItems = ch.miscItems || [];
      ch.miscItems.push({ name: it.n, qty: 1, uses: '', max: '', weight: '', value: '', carried: true, text: '', bonuses: [] });
      await fill(`miscItems/${ch.miscItems.length - 1}/name`);
      msg = `${it.n} added to your misc magic items (Gear tab).`;
    } else {
      ch.inventory.push({ name: it.n, qty: 1, weight: '', value: '', carried: true, notes: '' });
      await fill(`inventory/${ch.inventory.length - 1}/name`);
      msg = `${it.n} added to your inventory.`;
    }
    msg += pay();
    changed(true);
    toast(msg);
  }

  function init() {
    const UI = U();
    if (!UI) return;
    const A = UI.actions;
    A['ib-mode'] = el => { const st = state(); st.mode = el.dataset.mode; st.limit = PAGE; U().render(); const q = document.getElementById('ib-q'); if (q) q.focus(); };
    A['ib-toggle'] = el => { const st = state(), k = el.dataset.k; if (st.open.has(k)) st.open.delete(k); else st.open.add(k); drawResults(); };
    A['ib-more'] = () => { state().limit += PAGE; drawResults(); };
    A['ib-add'] = el => addItem(el.dataset.n);
    A['ib-clear'] = () => { const st = state(); st.f = {}; st.limit = PAGE; document.querySelectorAll('.ib-f').forEach(s => { s.value = ''; }); drawResults(); };
    document.addEventListener('input', e => {
      if (e.target.id !== 'ib-q') return;
      const st = state(); st.q = e.target.value; st.limit = PAGE; drawResults();
    });
    document.addEventListener('change', e => {
      const t = e.target, st = state();
      if (t.id === 'ib-sort') st.sort = t.value;
      else if (t.classList && t.classList.contains('ib-f')) st.f[t.dataset.k] = t.value;
      else return;
      st.limit = PAGE; drawResults();
    });
    document.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('ib-filters')) state().more = e.target.open; }, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  window.PF_ITEMBOOK = { card, findResults, mineResults, FILTERS, dest, all };
})();
