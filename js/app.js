// UI: rendering, data binding, persistence, rolling.
(function () {
  'use strict';
  const D = window.PF_DATA, M = window.PF_MODEL, E = window.PF_ENGINE, DICE = window.PF_DICE, DC = window.PF_DISCORD;

  // ---------- State & persistence ----------
  const LS = { roster: 'pfas.roster', char: id => 'pfas.char.' + id, settings: 'pfas.settings', log: 'pfas.log' };
  const App = { ch: null, d: null, tab: 'play', skillFilter: '', roster: { ids: [], current: null }, settings: {}, log: [], showAllSpellLevels: false };

  function lsGet(k, fallback) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  let saveTimer = null;
  function scheduleSave() {
    setSaveState('Unsaved…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }
  // Undo history: the character as it was at each save (up to 60 steps), per character, in memory only
  const HIST = { past: [], future: [], last: null };
  function histReset() { HIST.past = []; HIST.future = []; HIST.last = App.ch ? JSON.stringify(App.ch) : null; histButtons(); }
  function histRecord() {
    const j = JSON.stringify(App.ch);
    if (j === HIST.last) return;
    if (HIST.last) { HIST.past.push(HIST.last); if (HIST.past.length > 60) HIST.past.shift(); }
    HIST.future = [];
    HIST.last = j;
    histButtons();
  }
  function histButtons() {
    const u = $('#undo-btn'), r = $('#redo-btn');
    if (u) { u.disabled = !HIST.past.length; u.title = HIST.past.length ? `Undo the last change (Ctrl+Z) · ${HIST.past.length} step${HIST.past.length === 1 ? '' : 's'} back` : 'Nothing to undo'; }
    if (r) { r.disabled = !HIST.future.length; r.title = HIST.future.length ? 'Redo (Ctrl+Y)' : 'Nothing to redo'; }
  }
  function histStep(back) {
    if (!App.ch) return;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; saveNow(); }
    const from = back ? HIST.past : HIST.future, to = back ? HIST.future : HIST.past;
    if (!from.length) { toast(back ? 'Nothing to undo.' : 'Nothing to redo.'); return; }
    to.push(HIST.last);
    HIST.last = from.pop();
    const id = App.ch.id;
    App.ch = M.normalize(JSON.parse(HIST.last));
    App.ch.id = id;
    recompute(); render();
    HIST.last = JSON.stringify(App.ch);   // drawing can tidy the character (completed texts): not a new step
    saveNow();
    histButtons();
    toast(back ? 'Undone.' : 'Redone.');
  }
  function saveNow() {
    if (!App.ch) return;
    saveTimer = null;
    histRecord();
    const ok = lsSet(LS.char(App.ch.id), App.ch);
    if (!App.roster.ids.includes(App.ch.id)) App.roster.ids.push(App.ch.id);
    App.roster.current = App.ch.id;
    lsSet(LS.roster, App.roster);
    setSaveState(ok ? 'Saved' : 'Not saved (browser storage blocked). Export to keep your work.');
    renderRosterSelect();
  }
  function setSaveState(t) { const el = $('#save-state'); if (el) el.textContent = t; }

  function loadCharacter(id) {
    const ch = lsGet(LS.char(id), null);
    if (!ch) return false;
    App.ch = M.normalize(ch);
    App.roster.current = id;
    lsSet(LS.roster, App.roster);
    recompute();
    render();
    histReset();
    return true;
  }
  // The frozen header's height (it wraps on narrow screens), for the sticky sidebar and scroll targets below it
  let headWatch = null;
  function watchHeadHeight() {
    const head = document.querySelector('.app-head');
    if (!head || headWatch) return;
    const set = () => document.documentElement.style.setProperty('--head-h', head.offsetHeight + 'px');
    set();
    headWatch = window.ResizeObserver ? new ResizeObserver(set) : null;
    if (headWatch) headWatch.observe(head); else window.addEventListener('resize', set);
  }
  function adoptCharacter(ch) {
    App.ch = M.normalize(ch);
    if (!App.ch.id) App.ch.id = M.uid();
    histReset();
    saveNow();
    setTimeout(histReset, 0);   // once it's drawn
    recompute();
    render();
  }

  // ---------- Helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sign = n => (n === null || n === undefined || n === '') ? '—' : ((n >= 0 ? '+' : '') + n);
  function pathGet(obj, path) { return path.split('/').reduce((o, k) => (o === null || o === undefined) ? undefined : o[k], obj); }
  function pathSet(obj, path, val) {
    const keys = path.split('/');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      if (o[keys[i]] === undefined || o[keys[i]] === null) o[keys[i]] = /^\d+$/.test(keys[i + 1]) ? [] : {};
      o = o[keys[i]];
    }
    o[keys[keys.length - 1]] = val;
  }
  const get = p => pathGet(App.ch, p);
  const dget = p => pathGet(App.d, p);

  function fmt(v, f) {
    if (v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v))) return '—';
    if (f === 'sign') return sign(v);
    if (f === 'pct') return Math.round(v * 100) + '%';
    if (f === 'ft') return v + ' ft';
    if (f === 'lb') return v + ' lb';
    if (f === 'gp') return (Math.round(v * 100) / 100).toLocaleString() + ' gp';
    if (f === 'cs') return v ? '●' : '';
    return String(v);
  }

  // Controls
  function inp(path, o = {}) {
    const v = get(path);
    if (o.list && o.list.startsWith('srd-')) {
      const row = pathGet(App.ch, path.split('/').slice(0, -1).join('/'));
      if (row && row.srdCustom) o = Object.assign({}, o, { list: 'srd-off', ph: 'Custom: type your own', title: 'Custom entry: no SRD autofill. Clear the field and pick (Use SRD list) to switch autofill back on.' });
      else if (!o.title) o = Object.assign({}, o, { title: 'Pick from the list to fill in the details, or pick (Custom) to type your own' });
    }
    const isNum = o.type === 'num';
    const cls = (isNum ? 'n ' : '') + (o.cls || '');
    return `<input ${isNum ? 'type="number" step="any" inputmode="decimal"' : 'type="text"'} class="${cls}" data-bind="${esc(path)}" data-type="${o.type || 'text'}" value="${esc(v)}"` +
      `${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}${o.aria ? ` aria-label="${esc(o.aria)}"` : ''}${o.title ? ` title="${esc(o.title)}"` : ''}${o.list ? ` list="${o.list}"` : ''}>`;
  }
  function area(path, o = {}) {
    return `<textarea data-bind="${esc(path)}" data-type="text" rows="${o.rows || 3}"${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}${o.aria ? ` aria-label="${esc(o.aria)}"` : ''}>${esc(get(path))}</textarea>`;
  }
  function sel(path, options, o = {}) {
    const cur = get(path);
    const norm = options.map(x => typeof x === 'object' ? x : { v: x, l: x });
    let html = '', group = null;
    const known = norm.some(x => String(x.v) === String(cur));
    if (o.blank !== false) html += `<option value="">${esc(o.blank || '')}</option>`;
    if (!known && cur !== '' && cur !== undefined && cur !== null) html += `<option value="${esc(cur)}" selected>${esc(cur)} (not in list)</option>`;
    for (const x of norm) {
      if (x.g !== group) { if (group !== null) html += '</optgroup>'; if (x.g) html += `<optgroup label="${esc(x.g)}">`; group = x.g || null; }
      html += `<option value="${esc(x.v)}"${String(x.v) === String(cur) ? ' selected' : ''}>${esc(x.l)}</option>`;
    }
    if (group) html += '</optgroup>';
    return `<select${o.cls ? ` class="${o.cls}"` : ''} data-bind="${esc(path)}" data-type="${o.type || 'text'}"${o.rerender ? ' data-rerender' : ''}${o.aria ? ` aria-label="${esc(o.aria)}"` : ''}>${html}</select>`;
  }
  function chk(path, o = {}) {
    return `<input type="checkbox" data-bind="${esc(path)}" data-type="bool"${get(path) ? ' checked' : ''}${o.rerender ? ' data-rerender' : ''}${o.aria ? ` aria-label="${esc(o.aria)}"` : ''}${o.title ? ` title="${esc(o.title)}"` : ''}>`;
  }
  function out(path, f, cls) {
    return `<span class="${cls === undefined ? 'calc' : cls}" data-out="${esc(path)}" data-fmt="${f || ''}">${esc(fmt(dget(path), f))}</span>`;
  }
  function rollBtn(label, modPath, o = {}) {
    return `<button class="roll${o.big ? ' big-roll' : ''}" data-action="roll-check" data-label="${esc(label)}" data-mod="${esc(modPath)}"${o.who ? ` data-who="${esc(o.who)}"` : ''} title="Roll ${esc(label)} (Shift-click for a private roll)">` +
      `<span data-out="${esc(modPath)}" data-fmt="sign">${esc(fmt(dget(modPath), 'sign'))}</span></button>`;
  }
  // A value that is edited on another tab: clicking it opens that tab with the cursor in the field.
  const TAB_NAMES = { race: 'Race', combat: 'Combat', effects: 'Buffs', skills: 'Skills', features: 'Gear', feats: 'Feats', character: 'Character' };
  function jump(content, tab, focus, title) {
    return `<button type="button" class="jump" data-action="jump" data-tab="${tab}"${focus ? ` data-focus="${esc(focus)}"` : ''} title="${esc(title || 'Edit on the ' + TAB_NAMES[tab] + ' tab')}">${content}<span class="jump-icon" aria-hidden="true">↗</span></button>`;
  }
  function jumpOut(path, f, tab, focus, title) { return jump(out(path, f, ''), tab, focus, title); }
  function field(label, control, cls) { return `<label class="field${cls ? ' ' + cls : ''}">${esc(label)}${control}</label>`; }
  function card(title, body, o = {}) {
    const f = foldParts(o.fold, o.summary);
    return `<section class="card${o.cls ? ' ' + o.cls : ''}${f.cls}"${o.id ? ` id="${o.id}"` : ''}><header>${f.btn}<h2${f.h2}>${esc(title)}</h2>${f.sum}<span class="spacer"></span>${o.tools || ''}</header>${body}</section>`;
  }
  // Folding cards (accordion): `key` names the card; whether it's folded is remembered in this browser.
  // `summary` shows in the header while folded (e.g. "34 / 34 HP · AC 21").
  function isFolded(key) { return !!(key && App.settings.folded && App.settings.folded[key]); }
  function foldParts(key, summary) {
    if (!key) return { cls: '', btn: '', h2: '', sum: '' };
    const folded = isFolded(key);
    return {
      cls: ' foldable' + (folded ? ' folded' : ''),
      btn: `<button class="fold-btn" data-action="fold" data-key="${esc(key)}" aria-expanded="${!folded}" title="${folded ? 'Expand' : 'Collapse'}">${folded ? '▸' : '▾'}</button>`,
      h2: ` class="fold-title" data-action="fold" data-key="${esc(key)}" title="${folded ? 'Click to expand' : 'Click to collapse'}"`,
      sum: folded && summary ? `<span class="fold-sum small muted">${summary}</span>` : '',
    };
  }
  function removeBtn(list, i, label) { return `<button class="icon-btn" data-action="remove" data-list="${esc(list)}" data-i="${i}" aria-label="Remove ${esc(label || 'row')}" title="Remove">✕</button>`; }

  const classOptions = () => {
    const opts = (App.ch.customClasses || []).map(c => ({ v: c.name, l: c.name, g: 'From your spreadsheet' }));
    const keep = new Set(App.ch.classes.map(c => c.name).filter(Boolean));
    for (const c of D.classes) if (srcOn(classSource(c)) || keep.has(c.name)) opts.push({ v: c.name, l: c.name, g: c.cat });
    return opts;
  };
  // ----- Rules sources (Settings tab): books you switch off leave the suggestion lists and pickers
  const SOURCES = [
    ['Paizo rulebooks', [['CRB', 'Core Rulebook'], ['APG', "Advanced Player's Guide"], ['UM', 'Ultimate Magic'], ['UC', 'Ultimate Combat'], ['ARG', 'Advanced Race Guide'],
      ['ACG', 'Advanced Class Guide'], ['UCa', 'Ultimate Campaign'], ['UE', 'Ultimate Equipment'], ['MA', 'Mythic Adventures'], ['TG', 'Technology Guide'],
      ['PU', 'Pathfinder Unchained (classes)'], ['OA', 'Occult Adventures (classes)'], ['UI', 'Ultimate Intrigue (vigilante)'], ['UW', 'Ultimate Wilderness (shifter)'], ['CS', 'Campaign Setting prestige classes'], ['PC', 'Player Companion archetypes (Carnivalist…)']]],
    ['Bestiaries', [['B1', 'Bestiary'], ['B2', 'Bestiary 2'], ['B3', 'Bestiary 3'], ['B4', 'Bestiary 4'], ['MC', 'Monster Codex'],
      ['Monstrous', 'Monster racial hit dice classes']]],
    ['Other and third-party', [['Eberron', 'Eberron prestige classes (3.5)'], ['DSP-Psi', 'Psionics (Dreamscarred Press)'], ['DSP-PoW', 'Path of War (Dreamscarred Press)'],
      ['NeoExodus', 'Classes of NeoExodus: Machinesmith'], ['NeoExodus WoMD', 'NeoExodus: Weapons of Machinesmith Destruction'], ['Rite Publishing', 'Rite Publishing (Program Feat)'], ['LG', 'Legendary Games (Extra Fervor feat)']]],
  ];
  // Where each class comes from: the rules data's book, else the spreadsheet's class category
  const CLASS_SRC = { 'Arcane Archer': 'CRB', 'Arcane Trickster': 'CRB', Assassin: 'CRB', Barbarian: 'CRB', Bard: 'CRB', Cleric: 'CRB', 'Dragon Disciple': 'CRB', Druid: 'CRB', Duelist: 'CRB',
    'Eldritch Knight': 'CRB', Fighter: 'CRB', Loremaster: 'CRB', Monk: 'CRB', 'Mystic Theurge': 'CRB', Paladin: 'CRB', 'Pathfinder Chronicler': 'CRB', Ranger: 'CRB', Rogue: 'CRB',
    Shadowdancer: 'CRB', Sorcerer: 'CRB', Wizard: 'CRB', Alchemist: 'APG', 'Battle Herald': 'APG', Cavalier: 'APG', 'Holy Vindicator': 'APG', 'Horizon Walker': 'APG', Inquisitor: 'APG',
    'Master Chymist': 'APG', 'Master Spy': 'APG', 'Nature Warden': 'APG', Oracle: 'APG', 'Rage Prophet': 'APG', 'Stalwart Defender': 'APG', Summoner: 'APG', Witch: 'APG', Antipaladin: 'APG',
    Magus: 'UM', Ninja: 'UC', Samurai: 'UC', Gunslinger: 'UC', Arcanist: 'ACG', Bloodrager: 'ACG', Brawler: 'ACG', Hunter: 'ACG', Investigator: 'ACG', Shaman: 'ACG', Skald: 'ACG',
    Slayer: 'ACG', Swashbuckler: 'ACG', Warpriest: 'ACG', Shifter: 'UW', Vigilante: 'UI' };
  function classSource(c) {
    if (!c) return '';
    if (CLASS_SRC[c.name]) return CLASS_SRC[c.name];
    if (/\(Unchained\)/.test(c.name)) return 'PU';
    if (/NeoExodus/.test(c.source || '')) return 'NeoExodus';
    return { Occult: 'OA', Monstrous: 'Monstrous', 'Paizo Prestige': 'CS', 'Eberron Prestige': 'Eberron', NPC: 'CRB', '3PP-Psionics': 'DSP-Psi', '3PP-Martial': 'DSP-PoW', Hybrid: 'ACG', Base: 'CRB' }[c.cat] || '';
  }
  const srcOn = s => !s || !(App.ch && (App.ch.settings.disabledSources || []).includes(s));
  const srdOn = x => !SRD || !SRD.enabled || SRD.enabled(x);

  const EXT_ACTIONS = {};   // click actions added by js/build.js and js/party.js
  const ext = (name, fn, ...args) => { const X = window[name]; return X && typeof X[fn] === 'function' ? X[fn](...args) : ''; };

  // ---------- Compute & output refresh ----------
  function recompute() {
    try { App.d = E.compute(App.ch); } catch (e) { console.error(e); toast('Calculation error: ' + e.message); }
    if (App.d && syncSubtypeEvolutions()) { try { App.d = E.compute(App.ch); } catch (e) { console.error(e); } }
  }
  // An Unchained eidolon's subtype gives free evolutions (its base form's at 1st level, more at 4th, 8th…): add the ones
  // it has reached, take away ones it hasn't (or from a subtype no longer picked). The APG base form's free evolutions
  // don't apply to an Unchained eidolon. Returns true if anything changed.
  function syncSubtypeEvolutions() {
    let changedAny = false;
    // Wait for the evolutions data, so the free ones get their text, bonuses and attacks
    if ((App.ch.companions || []).some(c => c.kind === 'Eidolon' && c.unchained) && SRD && !SRD.loaded('evolutions')) {
      if (!syncSubtypeEvolutions.loading) { syncSubtypeEvolutions.loading = true; SRD.ensure(['evolutions']).then(() => { recompute(); render(); }); }
      return false;
    }
    (App.ch.companions || []).forEach((c, ci) => {
      if (c.kind !== 'Eidolon') return;
      const dc = App.d.companions[ci];
      const want = c.unchained && dc ? CP().subtypeEvolutions(c, dc.effLevel) : [];
      const key = (nm, l) => `${String(nm).toLowerCase()}|${l}`;
      const wantKeys = new Set(want.map(w => key(w.name, w.lvl)));
      const before = (c.evolutions || []).length;
      c.evolutions = (c.evolutions || []).filter(e => {
        if (e.subtype) return c.unchained && e.subtype === c.subtype && wantKeys.has(key(e.name, e.subLvl));
        if (c.unchained && e.free && e.baseForm) return false;
        return true;
      });
      let added = 0;
      for (const w of want) {
        if (c.evolutions.some(e => e.subtype === c.subtype && key(e.name, e.subLvl) === key(w.name, w.lvl))) continue;
        const o = { name: w.name, cost: 0, bonuses: [], text: '', free: true, subtype: c.subtype, subLvl: w.lvl };
        const it = evoEntry(w.name);
        if (it) {
          o.text = it.d || ''; o.bonuses = evoBonuses(it, w.name);
          if (it.atk || it.n === 'Large' || it.use) {
            const keep = o.cost, na = (c.attacks || []).length;
            fillEvolution(o, it, () => 0, `companions/${ci}/evolutions/0`);
            o.cost = keep;
            (c.attacks || []).slice(na).forEach(at => { at.fromSubtype = c.subtype; });   // so it goes again with the subtype
          }
        }
        c.evolutions.push(o);
        added++;
      }
      // Attacks a subtype's evolution added go when that evolution does
      { const n0 = (c.attacks || []).length;
        c.attacks = (c.attacks || []).filter(at => !at.fromSubtype || c.evolutions.some(e => e.subtype === at.fromSubtype && (it2 => it2 && it2.atk && String(it2.atk[0]).toLowerCase() === String(at.name).toLowerCase())(evoEntry(e.name))));
        if (c.attacks.length !== n0) added++; }
      // Unchained: the APG base form's attacks go unless an evolution it has gives them (an angel has a slam, not claws)
      if (c.unchained && c.subtype) {
        const n0 = (c.attacks || []).length;
        c.attacks = (c.attacks || []).filter(at => {
          if (!at.baseForm) return true;
          const an = String(at.name || '').toLowerCase();
          return c.evolutions.some(e => { const b = evoBase(e.name).toLowerCase(); return b === an || b === an + 's' || b.startsWith(an); });
        });
        if (c.attacks.length !== n0) added++;
      }
      // Back to APG: give it the base form's free evolutions again
      if (!c.unchained && before && !c.evolutions.some(e => e.free && e.baseForm) && c.baseFormApplied) { c.baseFormApplied = ''; applyEidolonForm(c); added++; }
      if (added || c.evolutions.length !== before) { changedAny = true; scheduleSave(); }
    });
    return changedAny;
  }
  // What a companion still needs after a level: feats, an ability increase, bonus tricks, evolution points
  function companionTodo(ci) {
    const c = App.ch.companions[ci], dc = App.d.companions[ci];
    if (!c || !dc || !['Animal Companion', 'Eidolon'].includes(c.kind)) return [];
    const out = [];
    const feats = (c.feats || []).filter(f => String(f.name || '').trim()).length;
    if (dc.featsAllowed > feats) out.push(`${dc.featsAllowed - feats} feat${dc.featsAllowed - feats === 1 ? '' : 's'} to choose (${feats} of ${dc.featsAllowed})`);
    const incr = dc.specials.filter(x => /^ability score increase$/i.test(x.name)).reduce((t, x) => t + x.count, 0);
    const adj = M.ABILITIES.reduce((t, a) => t + Math.max(0, E.n(c.abilities[a] && c.abilities[a].adj)), 0);
    if (incr > adj) out.push(`${incr - adj} ability score increase${incr - adj === 1 ? '' : 's'} to add (+1 in the Adj. column)`);
    if (c.kind === 'Animal Companion' && dc.tricks) {
      const known = String(c.tricks || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean).length;
      const can = dc.tricks + Math.max(0, (dc.abilities.int.score || 0) * 3);
      if (known < dc.tricks) out.push(`${dc.tricks - known} bonus trick${dc.tricks - known === 1 ? '' : 's'} to teach (${known} listed; it can know ${can} with its Int)`);
    }
    if (c.kind === 'Eidolon' && dc.evolutionPool > dc.evolutionsUsed) out.push(`${dc.evolutionPool - dc.evolutionsUsed} evolution point${dc.evolutionPool - dc.evolutionsUsed === 1 ? '' : 's'} to spend`);
    if (c.kind === 'Eidolon' && dc.evolutionPool < dc.evolutionsUsed) out.push(`${dc.evolutionsUsed - dc.evolutionPool} evolution point${dc.evolutionsUsed - dc.evolutionPool === 1 ? '' : 's'} over the pool`);
    return out;
  }
  function companionTodoHtml(ci) {
    const t = companionTodo(ci);
    return t.length ? `<ul class="warn-list small comp-todo"><li><strong>To do:</strong> ${t.map(esc).join(' · ')}</li></ul>` : '';
  }
  function updateOutputs() {
    renderActiveSide();
    for (const el of $$('[data-out]')) {
      const t = fmt(dget(el.dataset.out), el.dataset.fmt);
      if (el.textContent !== t) el.textContent = t;
    }
    // HP bar
    const bar = $('#hp-bar');
    if (bar && App.d) {
      const pct = App.d.hp.max > 0 ? Math.max(0, Math.min(100, App.d.hp.current / App.d.hp.max * 100)) : 0;
      bar.firstElementChild.style.width = pct + '%';
      bar.classList.toggle('low', pct < 50);
    }
    $$('tr[data-skill-row]').forEach(tr => {
      const s = dget(tr.dataset.skillRow);
      if (!s) return;
      tr.classList.toggle('untrained', !!s.untrained);
    });
    $$('.bonus-value').forEach(el => {
      el.classList.toggle('bad', !E.isValidBonus(el.value, bonusVars(el)));
      const out = el.parentElement && el.parentElement.querySelector('.bonus-result');
      if (out) out.textContent = bonusResult(el);
    });
    $$('[data-roll-disabled]').forEach(b => { b.disabled = dget(b.dataset.rollDisabled) === null; });
    document.title = (App.ch && App.ch.info.name ? App.ch.info.name + ' · ' : '') + 'PF Autosheet';
  }

  // ---------- Rendering ----------
  const TABS = [
    ['play', 'Play'], ['character', 'Character'], ['race', 'Race'], ['skills', 'Skills'], ['feats', 'Feats'], ['combat', 'Combat'],
    ['features', 'Gear'], ['spells', 'Spells'], ['effects', 'Buffs'], ['companion', 'Companion'], ['notes', 'Notes'], ['settings', 'Settings'],
  ];

  function render() {
    if (typeof hideExplain === 'function') hideExplain(true);
    renderRosterSelect();
    renderTabs();
    const main = $('#main');
    if (!App.ch) { main.innerHTML = renderEmpty(); renderActiveSide(); return; }
    const y = window.scrollY;
    if (window.PF_SRD && window.PF_SRD.setDisabled) window.PF_SRD.setDisabled(App.ch.settings.disabledSources || []);
    const fn = { play: renderPlay, character: renderOverview, overview: renderOverview, race: renderRace, skills: renderSkills, combat: renderCombat, companion: renderCompanion, spells: renderSpells, effects: renderEffects,
      features: renderFeatures, feats: renderFeats, notes: renderNotes, settings: renderSettings, party: () => ext('PF_PARTY', 'render') }[App.tab] || renderOverview;
    const wnames = App.ch.weapons.map(w => w.name).concat(...(App.ch.companions || []).map(c => (c.attacks || []).map(a => a.name))).filter(Boolean);
    upgradeCutTexts();
    const focusBind = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.bind : null;
    main.innerHTML = fn() + `<datalist id="srd-off"><option value="${esc(window.PF_SRD ? window.PF_SRD.USE_SRD : '')}" label="Switch SRD suggestions and autofill back on"></datalist><datalist id="weapon-names">${[...new Set(wnames)].map(w => `<option value="${esc(w)}">`).join('')}</datalist>`;
    updateOutputs();
    srdDatalists(App.tab);
    if (focusBind) { const f = main.querySelector(`[data-bind="${CSS.escape(focusBind)}"]`); if (f) f.focus({ preventScroll: true }); }
    window.scrollTo(0, y);
    renderDiscordState();
  }

  function renderTabs() {
    $('#tabs').innerHTML = TABS.map(([k, l]) => `<button role="tab" aria-selected="${App.tab === k}" data-action="tab" data-tab="${k}">${l}</button>`).join('');
    $('#tabs').classList.toggle('hidden', !App.ch);
    watchHeadHeight();
  }
  function renderRosterSelect() {
    const selEl = $('#roster');
    if (!selEl) return;
    const items = App.roster.ids.map(id => {
      const c = id === (App.ch && App.ch.id) ? App.ch : lsGet(LS.char(id), null);
      return c ? { id, name: (c.info && c.info.name) || 'Unnamed character' } : null;
    }).filter(Boolean);
    selEl.innerHTML = items.map(x => `<option value="${esc(x.id)}"${App.ch && x.id === App.ch.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('') ||
      '<option value="">No characters</option>';
  }

  function renderEmpty() {
    return `<div class="card empty">
      <h1>Pathfinder Autosheet</h1>
      <p class="muted">A web version of the Pathfinder Autosheet v6.2.1, with dice rolls sent to Discord.</p>
      <p><button class="btn primary" data-action="new-char">New character</button>
      <button class="btn" data-action="import">Import a character</button></p>
      <div class="drop-zone" id="drop-zone" data-action="import">Drop an Autosheet <span class="kbd">.xlsx</span>, a Hero Lab portfolio <span class="kbd">.por</span> or a saved <span class="kbd">.json</span> here</div>
      <p class="small muted">In Google Sheets, open your character and choose File → Download → Microsoft Excel (.xlsx).</p>
    </div>`;
  }

  // ----- Overview
  function renderOverview() {
    const d = App.d, ch = App.ch;
    const identity = card('Character', `<div class="fields">
      ${field('Name', inp('info/name'))}${field('Player', inp('info/player'))}
      ${field('Alignment', inp('info/alignment', { ph: 'e.g. CN' }))}${field('Race', jump(ch.info.race ? esc(ch.info.race) : '<span class="muted">Choose a race</span>', 'race', 'info/race'))}
      ${field('Deity', inp('info/deity'))}${field('Gender', inp('info/gender'))}
      ${field('Base size', jump(esc(ch.info.size || 'Medium'), 'race', 'info/size'))}
      ${field('Current size', out('size/name', '', 'calc'))}
      ${field('Age category', sel('info/age', M.AGE.categories, { blank: false }))}
      ${field('Age', inp('info/ageYears'))}${field('Height', inp('info/height'))}${field('Weight', inp('info/weight'))}
      ${field('XP track', sel('info/xpTrack', M.XP.tracks, { blank: false }))}
      ${field('Experience', inp('info/xp', { type: 'num', cls: 'n-wide' }))}
      ${field('XP to next level', out('xpToNext'))}
    </div>`, { cls: 'span-2' });

    const classRows = ch.classes.map((c, i) => `<tr>
        <td class="l">${sel(`classes/${i}/name`, classOptions(), { rerender: true, aria: 'Class ' + (i + 1), blank: '— none —', cls: 'class-select' })}${archetypeCell(c, i)}${choiceCell(c, i)}</td>
        <td>${inp(`classes/${i}/level`, { type: 'num', aria: 'Level' })}</td>
        <td>${out(`classes/${i}/hd`)}</td><td>${out(`classes/${i}/bab`, 'sign')}</td>
        <td>${out(`classes/${i}/fort`, 'sign')}</td><td>${out(`classes/${i}/ref`, 'sign')}</td><td>${out(`classes/${i}/will`, 'sign')}</td>
        <td>${out(`classes/${i}/ranksPerLevel`)}</td>
        ${ch.info.hpFormula === 'Custom Rolled' ? `<td>${inp(`rolledHp/${i}`, { ph: '8, 5, 6…', aria: 'Rolled HP' })}</td>` : ''}
        <td>${i >= 3 ? removeBtn('classes', i, 'class') : ''}</td></tr>`).join('');
    const classes = card('Classes', `<div class="scroll-x"><table>
      <thead><tr><th class="l">Class</th><th>Level</th><th>HD</th><th>BAB</th><th>Fort</th><th>Ref</th><th>Will</th><th title="Skill ranks per level">Ranks/lvl</th>${ch.info.hpFormula === 'Custom Rolled' ? '<th>Rolled HP</th>' : ''}<th></th></tr></thead>
      <tbody>${classRows}</tbody>
      <tfoot><tr><td class="l"><strong>Total</strong></td><td>${out('level')}</td><td></td><td>${out('bab', 'sign')}</td>
        <td>${out('baseSaves/fort', 'sign')}</td><td>${out('baseSaves/ref', 'sign')}</td><td>${out('baseSaves/will', 'sign')}</td><td></td></tr></tfoot>
      </table></div>
      ${ext('PF_BUILD', 'classNotes')}
      <div class="fields" style="margin-top:10px">
        ${field('Favored class: bonus HP', inp('fcb/hp', { type: 'num' }))}
        ${field('Favored class: bonus skill ranks', inp('fcb/skills', { type: 'num' }))}
        ${field('Favored class: other', inp('fcb/other'))}
      </div>`, { tools: `<button class="btn small primary" data-action="level-up" title="Add a level: hit points, favored class bonus, feat, ability increase, skill ranks and spells, step by step">Level up</button><button class="btn small" data-action="add-class">+ Class</button>`, cls: 'span-2' });

    const abilRows = M.ABILITIES.map(a => `<tr>
      <td class="l ability-name">${M.ABILITY_NAMES[a]}</td>
      <td>${out(`abilities/${a}/score`, '', 'calc big')}</td>
      <td>${jumpOut(`abilities/${a}/race`, 'sign', 'race', `race/abilityMods/${a}`, 'Racial modifier: edit on the Race tab')}</td>
      <td>${rollBtn(M.ABILITY_NAMES[a] + ' check', `abilities/${a}/mod`)}</td>
      <td>${inp(`abilities/${a}/base`, { type: 'num', aria: a + ' base' })}</td>
      <td>${inp(`abilities/${a}/enh`, { type: 'num', aria: a + ' enhancement' })}</td>
      <td>${inp(`abilities/${a}/inh`, { type: 'num', aria: a + ' inherent' })}</td>
      <td>${jumpOut(`abilities/${a}/temp`, 'sign', 'effects', '', 'From buffs: edit on the Buffs tab')}</td>
      <td>${inp(`abilities/${a}/pen`, { type: 'num', aria: a + ' penalty' })}</td>
      <td>${out(`abilities/${a}/age`, 'sign')}</td></tr>`).join('');
    const abilities = card('Ability Scores', `<div class="scroll-x"><table>
      <thead><tr><th class="l">Ability</th><th>Score</th><th title="From the Race tab">Race</th><th>Mod</th><th>Base</th><th>Enhance</th><th>Inherent</th><th title="From the Buffs tab">Temp</th><th>Penalty</th><th>Age</th></tr></thead>
      <tbody>${abilRows}</tbody></table></div>`);

    const hp = card('Hit Points', `
      <div class="inline"><span class="big"><span data-out="hp/current">${d.hp.current}</span> / <span data-out="hp/max">${d.hp.max}</span></span></div>
      <div class="hp-bar" id="hp-bar"><span></span></div>
      <div class="inline" style="margin-bottom:8px">
        <input type="number" id="hp-amount" class="n-wide" placeholder="amt" aria-label="Amount">
        <button class="btn small" data-action="hp" data-mode="damage">Damage</button>${damageTypeControls('', myDefenseText())}
        <button class="btn small" data-action="hp" data-mode="heal">Heal</button>
        <button class="btn small" data-action="hp" data-mode="nonlethal">Nonlethal</button>
        <button class="btn small" data-action="hp" data-mode="temp">Temp HP</button>
      </div>
      <div class="fields">
        ${field('Damage taken', inp('hp/damage', { type: 'num' }))}${field('Temp HP', inp('hp/temp', { type: 'num' }))}
        ${field('Nonlethal', inp('hp/nonlethal', { type: 'num' }))}
        ${field('HP formula', sel('info/hpFormula', M.HP_FORMULAS, { blank: false, rerender: true }))}
      </div>
      <div class="fields" style="margin-top:8px">${field('DR / SR', inp('hp/dr', { ph: 'DR 5/magic, SR 15' }))}${field('Resistances', inp('hp/resist', { ph: 'Fire 10, Cold 5' }))}</div>
      ${ch.settings.woundThresholds ? `<p class="small"><strong>Wound threshold:</strong> ${out('woundState', '', '')}</p>` : ''}`);

    const saveRow = (k, label) => `<tr><td class="l ability-name">${label}</td><td>${rollBtn(label + ' save', `saves/${k}/total`, { big: false })}</td>
      <td>${out(`saves/${k}/base`, 'sign')}</td><td>${out(`saves/${k}/ability`, 'sign')}</td><td>${jumpOut(`saves/${k}/resist`, 'sign', 'effects', '', 'Resistance bonuses (cloaks…): edit on the Buffs tab')}</td>
      <td>${inp(`saves/${k}/misc`, { type: 'num', aria: label + ' misc' })}</td><td>${jumpOut(`saves/${k}/temp`, 'sign', 'effects', '', 'From buffs: edit on the Buffs tab')}</td></tr>`;
    const saves = card('Saving Throws', `<div class="scroll-x"><table><thead><tr><th class="l">Save</th><th>Total</th><th>Base</th><th>Ability</th><th>Resist</th><th>Misc</th><th>Temp</th></tr></thead>
      <tbody>${saveRow('fort', 'Fortitude')}${saveRow('ref', 'Reflex')}${saveRow('will', 'Will')}</tbody></table></div>
      <div style="margin-top:8px">${field('Save notes', area('saves/notes', { rows: 2 }))}</div>`);

    const tile = (label, inner, extra) => `<div class="tile"><div class="label">${label}</div><div class="value">${inner}</div>${extra || ''}</div>`;
    const defenses = card('Defense & Initiative', `<div class="tiles">
        ${tile('Armor Class', out('ac/total', '', ''))}${tile('Touch', out('ac/touch', '', ''))}${tile('Flat-footed', out('ac/flat', '', ''))}
        ${tile('CMD', out('cmd', '', ''))}
        ${tile('Initiative', rollBtn('Initiative', 'initiative/total'))}
        ${tile('CMB', rollBtn('Combat maneuver', 'cmb'))}
      </div>
      <div class="scroll-x" style="margin-top:10px"><table>
        <thead><tr><th>Armor</th><th>Shield</th><th>Dex</th><th>Size</th><th>Natural</th><th>Deflect</th><th>Dodge</th><th>Misc</th><th>Temp</th></tr></thead>
        <tbody><tr>${['armor', 'shield', 'dex', 'size', 'natural', 'deflect', 'dodge'].map(k => {
          const go = { armor: ['combat', 'armor/item', 'Armor: edit on the Combat tab'], shield: ['combat', 'shield/item', 'Shield: edit on the Combat tab'],
            size: ['race', 'info/size', 'Size: edit on the Race tab'], natural: ['effects', '', 'Natural armor: edit on the Buffs tab'],
            deflect: ['effects', '', 'Deflection: edit on the Buffs tab'], dodge: ['effects', '', 'Dodge: edit on the Buffs tab'] }[k];
          return `<td>${go ? jumpOut('ac/parts/' + k, 'sign', go[0], go[1], go[2]) : out('ac/parts/' + k, 'sign')}</td>`;
        }).join('')}
          <td>${inp('ac/misc', { type: 'num', aria: 'AC misc' })}</td><td>${jumpOut('ac/parts/temp', 'sign', 'effects', '', 'From buffs: edit on the Buffs tab')}</td></tr></tbody>
      </table></div>
      <div class="fields" style="margin-top:8px">
        ${field('Initiative misc', inp('initiative/misc', { type: 'num' }))}
        ${field('Speed', jumpOut('speed/land', 'ft', 'combat', 'info/speeds/base', 'Base speed: edit on the Combat tab'))}
        ${field('AC notes', inp('ac/notes'))}
      </div>`);


    const traits = card('Traits & Drawbacks', featureList('traits'),
      { cls: 'span-2', tools: `<button class="btn small" data-action="add" data-list="traits">+ Trait</button>` });
    const cf = card('Class Features', featureList('classFeatures'),
      { cls: 'span-2', tools: `<button class="btn small ghost" data-action="srd-class-features" title="Adds the features your classes get up to your level (Core, APG, ACG and other Paizo base classes), with their rules text">Add for my level</button><button class="btn small" data-action="add" data-list="classFeatures">+ Feature</button>` });
    const mythic = srcOn('MA') || +(ch.mythic && ch.mythic.tier) > 0 ? mythicCard() : '';
    return `<div class="grid two">${ext('PF_CREATE', 'todoCard')}${identity}${classes}${abilities}${ext('PF_BUILD', 'pointBuyCard')}${hp}${saves}${defenses}${ext('PF_BUILD', 'prereqCard')}${traits}${ext('PF_TRAITBOOK', 'card')}${cf}${mythic}</div>${classFeatureNames()}`;
  }

  // Archetypes chosen for a class, with a picker of that class's archetypes from the rules data
  function archetypeCell(c, i) {
    if (!c.name) return '';
    const chosen = c.archetypes || [];
    const S = window.PF_SRD, list = S && S.loaded('archetypes') ? S.archetypesFor(c.name) : null;
    const chips = chosen.map((a, k) => {
      const known = list && list.some(x => x.n.toLowerCase() === String(a).toLowerCase());
      return `<span class="chip on arch-chip" title="${known || !list ? 'Archetype' : 'Not in the rules data: its abilities won\'t be added automatically'}">${esc(a)}${known || !list ? '' : ' ?'}<button class="icon-btn" data-action="remove-archetype" data-i="${i}" data-k="${k}" aria-label="Remove ${esc(a)}">✕</button></span>`;
    }).join('');
    const options = list ? list.filter(x => srdOn(x) && !chosen.some(a => String(a).toLowerCase() === x.n.toLowerCase())) : [];
    const picker = list === null ? '<span class="small muted">loading archetypes…</span>'
      : options.length ? `<select class="arch-add" data-i="${i}" aria-label="Add an archetype for ${esc(c.name)}"><option value="">+ Archetype…</option>${options.map(x => `<option value="${esc(x.n)}">${esc(x.n)} (${esc(x.s)})</option>`).join('')}</select>`
      : (chosen.length ? '' : '<span class="small muted">No archetypes in the rules data</span>');
    const clash = archetypeClashes(c);
    const limits = archetypeLimits(c);
    return `<div class="arch-cell">${chips}${picker}</div>${clash ? `<div class="small warn-text">${esc(clash)}</div>` : ''}${limits.map(l => `<div class="small warn-text">⚠ ${esc(l)}</div>`).join('')}`;
  }
  // What the sheet can't do for a class's archetypes at its level (a carnivalist's lost rogue talents), from the
  // archetype data's "limit" notes: shown on the Classes card and in the import summary
  function archetypeLimits(c) {
    const S = window.PF_SRD;
    if (!c || !c.name || !S || !S.loaded('archetypes')) return [];
    const out = [];
    for (const aName of c.archetypes || []) {
      const A = S.archetype(c.name, aName);
      if (A) for (const ab of A.a) if (ab.limit && ab.l <= (+c.level || 0)) out.push(`${A.n}, ${ab.n.replace(/\s*\((Ex|Su|Sp)\)$/, '')}: ${ab.limit}`);
    }
    return out;
  }
  // Class choices: one picker grouping domains, bloodlines, schools, talents... (plus revelations or hexes of a chosen mystery or spirit)
  function choiceCell(c, i) {
    const S = window.PF_SRD;
    if (!c.name || !S) return '';
    if (!S.loaded('choices')) return '<div class="arch-cell"><span class="small muted">loading class choices…</span></div>';
    const all = S.choicesFor(c.name);
    const picked = c.choices || [];
    const isPicked = (g, n) => picked.some(x => x.g === g && x.n.toLowerCase() === n.toLowerCase());
    const groups = new Map();
    for (const x of all) {
      if (x.k === 'auto' || isPicked(x.g, x.n) || !srdOn(x)) continue;
      if (!groups.has(x.g)) groups.set(x.g, []);
      groups.get(x.g).push({ v: `${x.g}::${x.n}`, l: x.n + (x.k === 'talent' && x.l > 1 ? ` (${x.l}th+)`.replace('1th', '1st').replace('2th', '2nd').replace('3th', '3rd') : '') });
    }
    // Revelations / hexes / exploits of a chosen path
    for (const p of picked) {
      const opt = all.find(x => x.g === p.g && x.n === p.n && x.picks);
      if (!opt) continue;
      const g = `${opt.pg || 'Pick'} (${opt.n})`;
      const left = opt.picks.filter(x => !picked.some(q => q.g === opt.pg && q.n === x.n && q.parent === opt.n));
      if (left.length) groups.set(g, left.map(x => ({ v: `${opt.pg}::${x.n}::${opt.n}`, l: x.n })));
    }
    const auto = [...new Set(all.filter(x => x.k === 'auto').map(x => x.g))];
    if (!groups.size && !picked.length && !auto.length) return '';
    const chips = picked.map((p, k) => `<span class="chip on arch-chip choice-chip" title="${esc(p.g)}${p.parent ? ' of ' + esc(p.parent) : ''}">${esc(p.n)}<button class="icon-btn" data-action="remove-choice" data-i="${i}" data-k="${k}" aria-label="Remove ${esc(p.n)}">✕</button></span>`).join('');
    const sel = groups.size ? `<select class="choice-add" data-i="${i}" aria-label="Add a class choice for ${esc(c.name)}"><option value="">+ ${esc([...groups.keys()].slice(0, 2).map(g => g.replace(/ \(.*$/, '')).join(', '))}${groups.size > 2 ? '…' : ''}</option>
      ${[...groups.entries()].map(([g, opts]) => `<optgroup label="${esc(g)}">${opts.map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('')}</optgroup>`).join('')}</select>` : '';
    return `<div class="arch-cell">${chips}${sel}${auto.length ? `<span class="small muted">${esc(auto.join(', '))}s are added by level</span>` : ''}</div>`;
  }
  // Short stable hash, to tell whether an added feature's text was edited later
  function textHash(t) { let h = 0; for (const ch of String(t || '')) h = (h * 31 + ch.charCodeAt(0)) | 0; return h; }

  // Two archetypes can't replace the same class feature
  function archetypeClashes(c) {
    const S = window.PF_SRD;
    if (!S || !S.loaded('archetypes') || (c.archetypes || []).length < 2) return '';
    const seen = new Map(), out = [];
    for (const a of c.archetypes) {
      const A = S.archetype(c.name, a);
      if (!A) continue;
      for (const r of new Set(A.a.flatMap(ab => ab.r.map(featureKey)))) {
        if (seen.has(r) && seen.get(r) !== A.n) out.push(`${seen.get(r)} and ${A.n} both replace ${r}`);
        else seen.set(r, A.n);
      }
    }
    return out.length ? out.join('; ') + '. These archetypes can\'t be combined.' : '';
  }
  // "Sneak attack +3d6", "Trap sense +1", "Bravery (×3)" -> "sneak attack", "trap sense", "bravery"
  function featureKey(name) {
    // Bracketed details first ("Clear Mind (1/rage)", "Rage (25 rounds/day)"), then trailing numbers ("Sneak attack +3d6")
    return String(name || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s*[+−-]?\d+(d\d+)?(\/day|st|nd|rd|th)?\b.*$/i, '').replace(/s$/, '').trim();
  }

  // Formula help: shown from the ? next to every bonus value.
  function formulaHelp(forCompanion) {
    const C = (App.d.formulaVars && App.d.formulaVars.C) || {};
    const mine = App.ch.classes.map((c, i) => c.name && c.level ? `<code>class${i + 1}</code> or <code>${esc(E.classSlug(c.name))}</code> = ${esc(C[E.classSlug(c.name)] || 0)} (${esc(c.name)})` : '').filter(Boolean);
    return `<span class="help-tip" tabindex="0" role="button" aria-label="Formula help">?<span class="help-pop" role="tooltip">
      <strong>Value: a number or a formula</strong><br>
      <strong>Variables</strong><br>
      <code>level</code> ${forCompanion ? "the companion's Hit Dice" : 'your total character level'}<br>
      <code>bab</code> ${forCompanion ? "the companion's " : ''}base attack bonus<br>
      <code>cl</code> your caster level<br>
      <code>str dex con int wis cha</code> ${forCompanion ? "the companion's " : ''}ability modifiers<br>
      <code>ranks</code> ranks in the skill this bonus targets<br>
      <code>ranks_bluff</code>, <code>ranks_kn_local</code>… ranks in a named skill (lowercase, spaces and dots as _)<br>
      ${forCompanion ? '' : '<code>speed fly swim burrow climb</code> your base speeds (for effects such as Haste)<br>'}
      <code>class1 class2 class3</code> levels in your 1st, 2nd, 3rd class<br>
      a class name, e.g. <code>rogue</code>, <code>druid</code>, <code>monk_unchained</code>: your levels in it (spaces and brackets become _)<br>
      ${mine.length ? `<em>Yours:</em> ${mine.join('; ')}<br>` : ''}
      <strong>Functions</strong><br>
      <code>floor(x)</code> round down · <code>ceil(x)</code> round up<br>
      <code>max(a, b)</code> the larger · <code>min(a, b)</code> the smaller<br>
      <code>a >= b ? x : y</code> x if a is at least b, otherwise y<br>
      <strong>Examples</strong><br>
      Toughness: <code>max(3, level)</code><br>
      Trapfinding: <code>max(1, floor(rogue/2))</code><br>
      Skill Focus: <code>ranks >= 10 ? 6 : 3</code><br>
      +1 per 4 levels: <code>floor(level/4) + 1</code></span></span>`;
  }
  // Formula variables for a bonus field: the character's, or a companion's (data-vars).
  function bonusVars(el) { return (el && el.dataset && el.dataset.vars ? dget(el.dataset.vars + '/formulaVars') : App.d.formulaVars) || {}; }
  // What a bonus value works out to right now (shown as "= 3" next to formulas).
  function bonusResult(el) {
    const v = String(el.value || '').trim();
    if (!v || /^[-+]?\d+(\.\d+)?$/.test(v)) return '';
    const V = Object.assign({}, bonusVars(el));
    if (el.dataset.target === 'skill' && el.dataset.skill) {
      const key = el.dataset.skill.replace(/:$/, '').toLowerCase();
      const pool = el.dataset.vars ? (dget(el.dataset.vars + '/skills') || []) : App.d.skills.concat(App.d.specialty);
      const s = pool.find(x => x.name.replace(/:$/, '').toLowerCase() === key);
      V.ranks = s ? s.ranks : 0;
    }
    const r = E.evalBonus(v, V);
    return r === null ? '' : '= ' + (r >= 0 ? '+' : '') + r;
  }

  // ----- Shared bonus editor (race, traits, feats, class features)
  // Common Craft, Perform, Profession, Artistry and Lore choices, so a bonus can name one ("Prof: sailor"); any other can be typed
  const SPECIALTY_DETAILS = {
    'Craft:': ['alchemy', 'armor', 'baskets', 'books', 'bows', 'calligraphy', 'carpentry', 'cloth', 'clothing', 'glass', 'jewelry', 'leather', 'locks', 'paintings', 'pottery', 'sculptures', 'ships', 'shoes', 'stonemasonry', 'traps', 'weapons'],
    'Perform:': ['act', 'comedy', 'dance', 'keyboard', 'oratory', 'percussion', 'sing', 'string', 'wind'],
    'Prof:': ['architect', 'baker', 'barrister', 'brewer', 'butcher', 'clerk', 'cook', 'courtesan', 'driver', 'engineer', 'farmer', 'fisherman', 'gambler', 'gardener', 'herbalist', 'innkeeper', 'librarian', 'merchant', 'midwife', 'miller', 'miner', 'porter', 'sailor', 'scribe', 'shepherd', 'soldier', 'stable master', 'tanner', 'trapper', 'woodcutter'],
    'Artistry:': ['dance', 'literature', 'music', 'painting', 'sculpture'],
    'Lore:': ['local', 'religion', 'war'],
  };
  function skillNameList() {
    const own = (App.d.specialty || []).map(s => s.label).filter(l => l && /:\s*\S/.test(l));
    const common = Object.entries(SPECIALTY_DETAILS).flatMap(([b, xs]) => xs.map(x => `${b} ${x}`));
    return [...new Set(App.d.skills.map(s => s.name).concat(M.SPECIALTY_SKILLS, own, common))];
  }
  // The list behind every bonus's skill box (one datalist for the page, rebuilt when the names change)
  let skillTargetsSig = '';
  function skillTargetsList(names) {
    const sig = names.join('|');
    let dl = document.getElementById('skill-targets');
    if (dl && sig === skillTargetsSig) return;
    if (!dl) { dl = document.createElement('datalist'); dl.id = 'skill-targets'; document.body.appendChild(dl); }
    dl.innerHTML = names.map(n => `<option value="${esc(n)}">`).join('');
    skillTargetsSig = sig;
  }
  function bonusEditor(listPath, list, o = {}) {
    const skillNames = skillNameList();
    const rows = (list || []).map((b, i) => {
      const p = `${listPath}/${i}`;
      let detail;
      if (b.target === 'skill') { skillTargetsList(skillNames); detail = inp(`${p}/skill`, { ph: 'skill', aria: 'Skill', list: 'skill-targets', title: 'Pick a skill, or type one: Prof: sailor, Craft: bows, Perform: sing…' }); }
      else if (b.target === 'weapon' || b.target === 'weaponDmg') detail = inp(`${p}/weapon`, { ph: 'Weapon name contains…', list: 'weapon-names', aria: 'Weapon' });
      else detail = inp(`${p}/text`, { ph: b.target === 'note' ? 'When it applies' : 'Notes (optional)', aria: 'Notes' });
      const V = o.varsPath ? (dget(o.varsPath + '/formulaVars') || {}) : App.d.formulaVars;
      const bad = E.isValidBonus(b.value, V) ? '' : ' bad';
      const sitBtn = b.target === 'note' ? '' : `<button class="icon-btn sit-btn${b.situational ? ' on' : ''}" data-action="toggle-sit-flag" data-path="${p}" aria-pressed="${b.situational ? 'true' : 'false'}" title="${b.situational ? 'Situational: switched on and off from the Play tab. Click to make it always on.' : 'Click to make this situational: it gets a switch on the Play tab.'}">◐</button>`;
      return `<div class="bonus-row${o.label ? ' with-label' : ''}${b.active === false ? ' inactive' : ''}${b.situational ? ' situational' : ''}">
        <input type="checkbox" data-bind="${p}/active" data-type="bool" data-rerender aria-label="Bonus on"${b.active === false ? '' : ' checked'}>
        ${o.label ? inp(`${p}/label`, { ph: 'Name', aria: 'Bonus name' }) : ''}
        ${o.fixedType ? `<span class="sub">${esc(o.fixedType)}</span>` : sel(`${p}/type`, M.BONUS_TYPES, { blank: false, aria: 'Bonus type' })}
        ${sel(`${p}/target`, M.BONUS_TARGETS, { blank: false, rerender: true, aria: 'Applies to' })}
        ${detail}
        ${b.target === 'note' ? '<span></span>' : `<span class="val-cell">${inp(`${p}/value`, { ph: '2 or a formula', aria: 'Value', cls: 'bonus-value' + bad, title: 'A number, or a formula. Click the ? for help.' })
          .replace('<input ', `<input data-target="${esc(b.target)}" data-skill="${esc(b.skill || '')}"${o.varsPath ? ` data-vars="${esc(o.varsPath)}"` : ''} `)}<span class="bonus-result"></span>${formulaHelp(!!o.varsPath)}</span>`}
        <span class="bonus-end">${sitBtn}${removeBtn(listPath, i, 'bonus')}</span></div>`;
    }).join('');
    return rows ? `<div class="bonus-list">${rows}</div>` : '';
  }
  function addBonusButtons(listPath, defType, suggestKind, i, key) {
    return `<div class="inline small bonus-tools"><button class="btn small ghost" data-action="add-bonus" data-list="${esc(listPath)}" data-type="${esc(defType)}">+ Bonus</button>` +
      (suggestKind ? `<button class="btn small ghost" data-action="suggest-bonus" data-list="${esc(key)}" data-i="${i}" data-kind="${suggestKind}" title="Fill in the usual bonuses for this ${suggestKind}">Add standard bonuses</button>` : '') + `</div>`;
  }
  // ▶ beside a class feature: whether it's on the Play tab's Classes & Features card (automatic unless set by hand)
  // (also beside each resource and charged magic item on the Gear tab, for the Play tab's Resources card)
  function playFlagBtn(f, i, why, list = 'classFeatures', cardName = 'Classes & Features') {
    const reason = why(f, i), auto = !reason, hand = typeof f.play === 'boolean', on = hand ? f.play : auto;
    const title = on ? `On the Play tab (${cardName} card)${hand ? ', set by hand' : ''}. Click to leave it off.`
      : `Left off the Play tab${hand ? ' (set by hand)' : `: ${reason}`}. Click to show it on the ${cardName} card.`;
    return `<button class="icon-btn play-flag${on ? ' on' : ''}" data-action="toggle-play-flag" data-list="${list}" data-i="${i}" aria-pressed="${on}" title="${esc(title)}">▶</button>`;
  }
  // Resources another Play card already shows are left off the Resources card automatically: uses tracked on the
  // Classes & Features card, spell-like abilities whose uses the Spells card counts, mythic abilities (Mythic card), a weapon (Attacks
  // card) or a magic item listed with its own counter. Each rule only counts while that card isn't hidden.
  function resourcePlayReason() {
    const ch = App.ch, d = App.d, hidden = new Set((ch.settings.playLayout && ch.settings.playLayout.hidden) || []);
    const shownF = featureShownTest();
    const feat = new Set();
    if (!hidden.has('features')) ch.classFeatures.forEach(f => { if (f.name && shownF(f)) { const r = featureResource(f); if (r >= 0) feat.add(r); } });
    const names = list => new Set(list.map(baseName).filter(Boolean));
    const sla = hidden.has('spells') ? new Set() : names(ch.spellcasting.sla.flatMap(g => g.items.filter(x => /^\d+$/.test(String(x.uses))).map(x => x.name)));   // only when the Spells card counts its uses
    const myth = !hidden.has('mythic') && d.mythic && d.mythic.tier ? names((ch.mythic.abilities || []).map(a => a.name)) : null;
    const weap = hidden.has('attacks') ? new Set() : names(ch.weapons.map(w => w.name));
    const misc = names((ch.miscItems || []).filter(x => miscOnPlay(x)).map(x => x.name));
    return (r, i) => {
      const b = baseName(r.name);
      if (!b) return '';
      if (atWill(r)) return 'it can be used at will (nothing to count)';
      if (feat.has(i)) return 'its uses are on the Classes & Features card';
      if (sla.has(b)) return 'it is a spell-like ability whose uses the Spells card counts';
      if (myth && (myth.has(b) || /^mythic power\b/.test(b))) return 'it is on the Mythic card';
      if (weap.has(b)) return 'it is a weapon on the Attacks card';
      if (misc.has(b)) return 'the magic item is listed with its own counter';
      return '';
    };
  }
  // A magic item with charges, or a wand, scroll or potion, shows on the Play tab's Resources card unless switched off with ▶
  const miscCounts = x => !!((x.magic && window.PF_MAGIC && window.PF_MAGIC.KINDS[x.magic.kind]) || (x.max !== '' && x.max !== undefined && x.max !== null));
  const miscOnPlay = x => (miscCounts(x) && x.play !== false) || x.play === true;
  function featureList(key) {
    const ch = App.ch;
    const why = key === 'classFeatures' ? featurePlayReason() : null;
    return ch[key].map((x, i) => {
      let head, desc = '', kind = null, defType = 'Untyped (stacks)';
      if (key === 'feats') {
        head = `${inp(`feats/${i}/level`, { ph: 'Lvl', aria: 'Level gained' })}${inp(`feats/${i}/name`, { ph: 'Power Attack', list: featListId() })}${featTags(x)}`;
        desc = area(`feats/${i}/text`, { rows: 3, ph: 'Description' }); kind = 'feat';
      } else if (key === 'slots') {
        head = `${inp(`slots/${i}/slot`, { ph: 'slot', aria: 'Slot' })}${inp(`slots/${i}/item`, { ph: 'empty', aria: 'Item', list: 'srd-worn' }).replace('<input ', '<input data-rerender-blur ')}`
          + (String(x.item || '').trim() ? (() => { const [how, paid] = gotCells(`slots/${i}`, x, 'slot'); const pr = gearPrice(x, 'slot'); return `<label class="mini-field" title="Bought, crafted (half the price for a magic item) or found">Got${how}</label><label class="mini-field" title="What you paid, in gp${pr ? ` (it's worth ${pr} gp)` : ''}">Paid${paid}</label>`; })() : '');
        // Empty slots stay one line; a slot with an item gets a description box like a feat
        if (String(x.item || '').trim() || String(x.text || '').trim()) desc = `<div class="worn-desc">${area(`slots/${i}/text`, { rows: 3, ph: 'Description' })}</div>`;
        kind = 'item'; defType = 'Enhancement';
      } else if (key === 'traits') {
        head = `${sel(`traits/${i}/kind`, ['Trait', 'Drawback', 'DB'], { blank: false })}${inp(`traits/${i}/text`, { ph: 'Reactionary: +2 Initiative', list: 'srd-traits' })}${traitTag(x)}`;
        kind = 'trait'; defType = 'Trait';
      } else {
        head = `${inp(`classFeatures/${i}/name`, { ph: 'Channel Energy', list: 'classfeat-names' })}${playFlagBtn(x, i, why)}`;
        desc = area(`classFeatures/${i}/text`, { rows: 3, ph: 'Description' });
      }
      const hasBonuses = (x.bonuses || []).length > 0;
      // An empty item slot doesn't need bonus buttons until something is in it.
      const emptySlot = key === 'slots' && !String(x.item || '').trim() && !hasBonuses;
      let tail = `${bonusEditor(`${key}/${i}/bonuses`, x.bonuses)}
        ${emptySlot ? '' : addBonusButtons(`${key}/${i}/bonuses`, defType, hasBonuses ? null : kind, i, key)}`;
      // Worn items: bonuses line up under the description, beside the slot name like the item
      if (key === 'slots' && tail.trim()) tail = `<div class="worn-desc">${tail}</div>`;
      return `<div class="feature-item"><div class="feature-head ${key}">${head}${removeBtn(key, i)}</div>${desc}
        ${tail}</div>`;
    }).join('') || '<p class="small muted">None yet.</p>';
  }
  // ----- Mythic (Mythic Adventures): path, tier, mythic power, surge, ability increases and mythic abilities
  const TIER_LABEL = { 1: '1st', 3: '3rd', 6: '6th' };
  function mythicCard() {
    const ch = App.ch, my = ch.mythic, dm = App.d.mythic || {}, MY = M.MYTHIC;
    const data = SRD ? SRD.mythicData() : null;
    if (!data && SRD) SRD.mythic().then(j => { if (j && (App.tab === 'character' || App.tab === 'overview')) render(); });
    const path = data && data.paths.find(p => p.n === my.path);
    const t = dm.tier || 0;
    const boosts = Array.from({ length: dm.boosts || 0 }, (_, i) => field(`Tier ${2 * (i + 1)}: +2 to`, sel(`mythic/boosts/${i}`, M.ABILITIES.map(a => ({ v: a, l: M.ABILITY_NAMES[a] })), { blank: '— ability —', rerender: true }))).join('');
    const top = `<div class="fields">
        ${field('Mythic path', sel('mythic/path', MY.PATHS, { blank: '— not mythic —', rerender: true }))}
        ${field('Tier', inp('mythic/tier', { type: 'num', ph: '0', title: 'Mythic tier, 0 to 10' }))}
        ${path && path.feature ? field(path.feature.n, sel('mythic/feature', path.feature.options.map(o => o.n), { blank: '— choose one —', rerender: true })) : ''}
        ${boosts}</div>`;
    if (!t) return card('Mythic', `${top}<p class="small muted">Pick a path and a tier (Mythic Adventures) to track mythic power, surge, bonus hit points, Amazing Initiative, ability increases and path abilities.</p>`,
      { cls: 'span-2', fold: 'char:mythic', summary: 'not mythic' });
    const picked = my.abilities.filter(x => /^path:/.test(x.src || '')).length;
    const stats = `<div class="inline" style="margin:8px 0">
        <span>Mythic power <strong>${dm.powerLeft}</strong> / ${dm.powerMax}</span>
        <span class="counter"><button class="btn small" data-action="bump" data-path="mythic/powerUsed" data-d="1" aria-label="Use one mythic power">−</button><button class="btn small" data-action="bump" data-path="mythic/powerUsed" data-d="-1" aria-label="Regain one mythic power">+</button></span>
        <button class="btn small" data-action="mythic-surge" title="Spend 1 mythic power and roll your surge die (Shift-click: private)">Surge +${esc(dm.surge)}</button>
        <span class="small muted">Bonus HP +${(MY.HP[my.path] || 0) * t}${t >= 2 ? ` · initiative +${t}` : ''} · mythic feats ${dm.feats} (at tiers 1, 3, 5, 7, 9) · path abilities ${picked} / ${t}</span></div>`;
    let picker = '';
    if (data && path) {
      const have = new Set(my.abilities.map(x => SRD.key(x.name)));
      const groups = [];
      for (const tt of [1, 3, 6]) {
        if (t < tt) continue;
        for (const [lbl, list] of [[path.n, path.abilities], ['Universal', data.universal]]) {
          const opts = list.filter(a => a.t === tt && !have.has(SRD.key(a.n)));
          if (opts.length) groups.push(`<optgroup label="${TIER_LABEL[tt]}-tier ${esc(lbl)}">${opts.map(a => `<option value="${esc(lbl)}::${esc(a.n)}">${esc(a.n)}</option>`).join('')}</optgroup>`);
        }
      }
      if (groups.length) picker = `<select class="mythic-add" aria-label="Add a path ability" style="width:auto"><option value="">+ Path ability…</option>${groups.join('')}</select>`;
    }
    const rows = my.abilities.map((x, i) => {
      const p = `mythic/abilities/${i}`;
      return `<div class="feature-item"><div class="feature-head mythic">${inp(`${p}/name`, { ph: 'Mythic ability' })}${removeBtn('mythic/abilities', i, 'mythic ability')}</div>${area(`${p}/text`, { rows: 3, ph: 'Description' })}
        ${bonusEditor(`${p}/bonuses`, x.bonuses)}${addBonusButtons(`${p}/bonuses`, 'Untyped (stacks)', null, i, 'mythic/abilities')}</div>`;
    }).join('');
    return card('Mythic', `${top}${stats}<div class="inline" style="margin-bottom:6px">${picker}<button class="btn small ghost" data-action="mythic-sync" title="Adds the base mythic abilities for your tier, your path's 1st-tier feature and its 10th-tier ability">Add for my tier</button></div>${rows || '<p class="small muted">No mythic abilities listed yet.</p>'}`,
      { cls: 'span-2', fold: 'char:mythic', summary: `${esc(my.path)} ${t} · mythic power ${dm.powerLeft} / ${dm.powerMax}` });
  }
  // Base mythic abilities for the tier, the path's chosen 1st-tier feature and its 10th-tier ability; ones above
  // your tier (or no longer chosen) come off unless you edited them
  async function syncMythic(auto) {
    const data = SRD ? await SRD.mythic() : null;
    if (!data || !App.ch) return;
    const my = App.ch.mythic, MY = M.MYTHIC, t = Math.max(0, Math.min(10, Math.floor(+my.tier || 0)));
    const path = data.paths.find(p => p.n === my.path);
    const want = [];
    if (t > 0) {
      for (const b of data.base) {
        if (b.l > t || /^(ability score|mythic feat)$/i.test(b.n)) continue;
        want.push({ src: `base:${b.n}`, name: b.n === 'Surge' ? `Surge +1${MY.surgeDie(t)}` : b.n === 'Mythic Power' ? `Mythic power (${MY.powerMax(t)}/day)` : b.n, text: b.d });
      }
      const o = path && path.feature && path.feature.options.find(x => x.n === my.feature);
      if (o) want.push({ src: `feature:${o.n}`, name: `${o.n} (${path.feature.n})`, text: o.d });
      if (path && path.capstone && t >= 10) want.push({ src: `capstone:${path.capstone.n}`, name: path.capstone.n, text: path.capstone.d });
    }
    let added = 0, removed = 0;
    const wanted = new Set(want.map(w => w.src));
    for (const w of want) {
      const have = my.abilities.find(x => x.src === w.src);
      if (have) { if (have.name === have.srcName && have.name !== w.name) { have.name = w.name; have.srcName = w.name; added++; } continue; }
      my.abilities.push({ name: w.name, text: w.text, bonuses: mythicRuleBonuses(w.name), src: w.src, srcName: w.name, srcHash: textHash(w.text) });
      added++;
    }
    my.abilities = my.abilities.filter(x => {
      if (!/^(base|feature|capstone):/.test(x.src || '') || wanted.has(x.src)) return true;
      if (x.srcHash !== textHash(x.text) || (x.bonuses || []).length) return true;
      removed++;
      return false;
    });
    if (added || removed) changed(true);
    if (!auto || added || removed) toast(added || removed ? `Mythic abilities: ${added} added or updated, ${removed} removed.` : 'Your mythic abilities are already listed.');
  }
  function addMythicAbility(v) {
    const data = SRD && SRD.mythicData();
    if (!data) return;
    const [grp, name] = v.split('::');
    const path = data.paths.find(p => p.n === App.ch.mythic.path);
    const list = grp === 'Universal' ? data.universal : path ? path.abilities : [];
    const a = list.find(x => x.n === name);
    if (!a) return;
    App.ch.mythic.abilities.push({ name: a.n, text: a.d, bonuses: mythicRuleBonuses(a.n), src: `path:${a.n}` });
    changed(true);
  }
  // ----- Feat types and prerequisites, trait categories (from the SRD data)
  const FEAT_TYPES = ['Combat', 'Critical', 'General', 'Item Creation', 'Metamagic', 'Mythic', 'Style', 'Teamwork', 'Story', 'Grit', 'Panache', 'Performance', 'Monster'];
  function featListId() { return App.featType ? `srd-feats-${App.featType.toLowerCase().replace(/\W+/g, '-')}` : 'srd-feats'; }
  function srdFeat(name) { return SRD && SRD.loaded('feats') && String(name || '').trim() ? SRD.find('feats', name) : null; }
  // Prerequisites: { met: [...], unmet: [...] }; parts the sheet can't check are left out
  function featPrereqs(it) {
    const out = { met: [], unmet: [] };
    const text = String((it && it.p) || '').replace(/\.$/, '');
    if (!text) return out;
    const ch = App.ch, d = App.d;
    const haveFeat = n => ch.feats.some(f => featureKey(f.name) === featureKey(n) || SRD.key(f.name) === SRD.key(n));
    const rank = n => {
      const k = SRD.key(n).replace(/^knowledge \((\w+)\)$/, 'kn. $1');
      const sk = d.skills.concat(d.specialty || []).filter(x => SRD.key(x.label || x.name) === k || SRD.key(x.name) === k || SRD.key(x.label || '').startsWith(k + ' ') || SRD.key(x.label || '').startsWith(k + ':'));
      return sk.length ? Math.max(...sk.map(x => x.ranks || 0)) : 0;
    };
    const ABIL = { str: 'str', dex: 'dex', con: 'con', int: 'int', wis: 'wis', cha: 'cha' };
    const one = c => {
      c = c.trim().replace(/^and\s+/i, '');
      let m;
      if ((m = c.match(/^(str|dex|con|int|wis|cha)\w*\s+(\d+)$/i))) { const a = d.abilities[ABIL[m[1].toLowerCase()]]; return a ? (a.score || 0) >= +m[2] : null; }
      if ((m = c.match(/^base attack bonus \+?(\d+)$/i))) return d.bab >= +m[1];
      if ((m = c.match(/^caster level (\d+)(st|nd|rd|th)?$/i))) return (d.spells && d.spells.cl || 0) >= +m[1];
      if ((m = c.match(/^character level (\d+)(st|nd|rd|th)?$/i))) return d.level >= +m[1];
      if ((m = c.match(/^([a-z][a-z ]+?) level (\d+)(st|nd|rd|th)?$/i))) {
        const cl = ch.classes.filter(x => x.name && SRD.key(x.name).startsWith(SRD.key(m[1]))).reduce((a, x) => a + (+x.level || 0), 0);
        return cl ? cl >= +m[2] : (/^(fighter|monk|rogue|paladin|ranger|barbarian|cleric|wizard|sorcerer|bard|druid|cavalier|gunslinger|magus|alchemist|inquisitor|oracle|summoner|witch|brawler|swashbuckler|slayer|investigator|hunter|warpriest|bloodrager|arcanist|shaman|skald)$/i.test(m[1]) ? false : null);
      }
      if ((m = c.match(/^(.+?) (\d+) ranks?$/i))) return rank(m[1]) >= +m[2];
      if (SRD.find('feats', c) && !/\bor\b/i.test(c)) return haveFeat(c);
      return null;
    };
    for (const clause of text.split(/[,;]\s*(?![^(]*\))/)) {
      const alts = clause.split(/\s+or\s+/i);
      const res = alts.map(one);
      if (res.every(r => r === null)) continue;
      (res.some(r => r === true) ? out.met : out.unmet).push(clause.trim());
    }
    return out;
  }
  function featTags(x) {
    const it = srdFeat(x.name);
    if (!it) return '';
    const pr = featPrereqs(it);
    const type = it.t ? `<span class="tag" title="Feat type">${esc(it.t)}</span>` : '';
    const pre = pr.unmet.length ? `<span class="tag warn" title="Prerequisites not met: ${esc(pr.unmet.join('; '))}">⚠ ${esc(pr.unmet.join('; '))}</span>`
      : pr.met.length ? `<span class="tag ok" title="Prerequisites met: ${esc(pr.met.join('; '))}">✓ prereqs</span>` : '';
    return type || pre ? `<span class="feat-tags">${type}${pre}</span>` : '';
  }
  function srdTrait(t) { const n = String(t || '').split(':')[0].trim(); return SRD && SRD.loaded('traits') && n ? SRD.find('traits', n) : null; }
  // Trait category, plus a warning when two traits share one (you can't take two traits of the same category)
  function traitCategory(it) { return it && it.t ? it.t.replace(/^racial\b.*/, 'race').replace(/^religion$/, 'faith').replace(/^region(al)?$/, 'regional') : ''; }
  function traitTag(x) {
    if (x.kind && x.kind !== 'Trait') return '';
    const cat = traitCategory(srdTrait(x.text));
    if (!cat) return '';
    const same = App.ch.traits.filter(y => y !== x && (!y.kind || y.kind === 'Trait') && traitCategory(srdTrait(y.text)) === cat).length;
    return `<span class="feat-tags"><span class="tag${same ? ' warn' : ''}" title="${same ? 'Two traits of the same category: normally only one is allowed' : 'Trait category'}">${esc(cat)}${same ? ' ⚠ twice' : ''}</span></span>`;
  }
  // Standard bonuses (js/feats.js); null if that file didn't load
  function featSuggest(...args) {
    if (args[0] === 'evolution') { const e = evoEntry(args[1]); if (e && (e.b || []).length) return evoBonuses(e, args[1]); }
    return window.PF_FEATS ? window.PF_FEATS.suggest(...args) : null;
  }
  function suggestBonuses(key, i, kind) {
    const item = pathGet(App.ch, `${key}/${i}`);
    const name = /traits$/.test(key) ? item.text : /(slots|gear)$/.test(key) ? item.item : item.name;
    const res = featSuggest(kind, name, skillNameList());
    if (!res) { toast(`No standard bonuses known for "${name || 'this ' + kind}". Use + Bonus to add your own.`); return; }
    item.bonuses = (item.bonuses || []).concat(res);
    changed(true);
    toast(`Added ${res.length} bonus${res.length === 1 ? '' : 'es'} for ${name}.`);
  }
  // Situational bonuses (Point-Blank Shot, Hatred, Inspire Courage...), one switch per feature.
  // Bonuses that share a source and label switch together.
  function situationalGroups(lists) {
    const out = [], byKey = new Map();
    for (const [path, name, kind] of lists) {
      (pathGet(App.ch, path) || []).forEach((b, i) => {
        if (!b || !b.situational || b.target === 'note') return;
        const label = String(b.label || '').trim() || name, key = path + '|' + label;
        let g = byKey.get(key);
        if (!g) { g = { name: label, kind, paths: [], texts: [], on: false }; byKey.set(key, g); out.push(g); }
        g.paths.push(`${path}/${i}`);
        if (b.active !== false) g.on = true;
        if (b.text && !g.texts.includes(b.text)) g.texts.push(b.text);
      });
    }
    return out;
  }
  function mySituationalLists() {
    const ch = App.ch, L = [['race/bonuses', ch.info.race || 'Race', 'Race']];
    ch.traits.forEach((t, i) => L.push([`traits/${i}/bonuses`, String(t.text || 'Trait').split(':')[0].trim(), 'Trait']));
    ch.feats.forEach((f, i) => L.push([`feats/${i}/bonuses`, f.name || 'Feat', 'Feat']));
    ch.classFeatures.forEach((f, i) => L.push([`classFeatures/${i}/bonuses`, f.name || 'Class feature', 'Class feature']));
    ch.slots.forEach((s, i) => L.push([`slots/${i}/bonuses`, s.item || s.slot || 'Worn item', 'Worn item']));
    (ch.miscItems || []).forEach((x, i) => L.push([`miscItems/${i}/bonuses`, x.name || 'Magic item', 'Magic item']));
    if (+(ch.mythic && ch.mythic.tier) > 0) ch.mythic.abilities.forEach((x, i) => L.push([`mythic/abilities/${i}/bonuses`, x.name || 'Mythic ability', 'Mythic']));
    return L;
  }
  function compSituationalLists(ci) {
    const c = App.ch.companions[ci], L = [];
    ['feats', 'gear', 'evolutions'].forEach(k => (c[k] || []).forEach((x, i) => L.push([`companions/${ci}/${k}/${i}/bonuses`, x.name || x.item || 'Feature', k === 'gear' ? 'Gear' : k === 'feats' ? 'Feat' : 'Evolution'])));
    return L;
  }
  function situationalChips(groups) {
    return groups.map(g => `<button class="chip sit${g.on ? ' on' : ''}" data-action="toggle-situational" data-paths="${esc(g.paths.join('|'))}" aria-pressed="${g.on}" title="${esc(g.kind)}${g.texts.length ? ': ' + esc(g.texts.join(' / ')) : ''}. Click to switch ${g.on ? 'off' : 'on'}.">◐ ${esc(g.name)}</button>`).join('');
  }
  function situationalNotes() {
    const out = [];
    const add = (src, list) => (list || []).forEach(b => { if (b.active !== false && b.target === 'note' && (b.text || b.label)) out.push({ src, text: b.text || '' , label: b.label || '' }); });
    add(App.ch.info.race || 'Race', App.ch.race.bonuses);
    App.ch.traits.forEach(t => add(String(t.text || 'Trait').split(':')[0], t.bonuses));
    App.ch.feats.forEach(f => add(f.name || 'Feat', f.bonuses));
    App.ch.classFeatures.forEach(f => add(f.name || 'Class feature', f.bonuses));
    App.ch.slots.forEach(s => add(s.item || s.slot || 'Worn item', s.bonuses));
    (App.ch.miscItems || []).forEach(x => add(x.name || 'Magic item', x.bonuses));
    App.ch.effects.forEach(e => { if (e.active) add(e.name || 'Buff', e.bonuses); });
    return out;
  }

  // ----- Generic choice dialog
  function choiceDialog(title, intro, choices, def) {
    return new Promise(resolve => {
      const dlg = document.createElement('dialog');
      dlg.innerHTML = `<h2>${esc(title)}</h2>${intro}<form method="dialog">
        ${choices.map(c => `<label class="choice"><input type="radio" name="choice" value="${esc(c.v)}"${c.v === def ? ' checked' : ''}><span><strong>${esc(c.l)}</strong><br><span class="small muted">${esc(c.desc)}</span></span></label>`).join('')}
        <div class="actions"><button class="btn" value="cancel">Cancel</button><button class="btn primary" value="ok">Apply</button></div></form>`;
      document.body.appendChild(dlg);
      dlg.addEventListener('close', () => {
        const v = dlg.returnValue === 'ok' ? (dlg.querySelector('input[name=choice]:checked') || {}).value : null;
        dlg.remove();
        resolve(v || null);
      });
      dlg.showModal();
    });
  }

  // ----- Play tab: everything needed at the table on one page
  function renderPlay() {
    const ch = App.ch, d = App.d;
    const classLine = d.classes.map((c, i) => [c, (ch.classes[i] && ch.classes[i].archetypes) || []]).filter(([c]) => c.data && c.level)
      .map(([c, a]) => `${c.name}${a.length ? ` (${a.join(', ')})` : ''} ${c.level}`).join(' / ') || 'No class yet';
    const sub = [ch.info.race, classLine, ch.info.alignment, d.size.name !== 'Medium' ? d.size.name : ''].filter(Boolean).join(' · ');
    const tile = (label, inner, key) => `<div class="tile${key ? ' explain' : ''}"${key ? ` data-explain="${key}" tabindex="0" aria-label="${esc(label)}: show what makes this number"` : ''}><div class="label">${label}${key ? ' <span class="explain-i" aria-hidden="true">ⓘ</span>' : ''}</div><div class="value">${inner}</div></div>`;
    const header = `<section class="card play-header span-all">
      <div class="play-id"><h1>${esc(ch.info.name || 'Unnamed')}</h1><div class="muted">${esc(sub)}</div>
        <div class="play-hp">
          <span class="big"><span data-out="hp/current">${d.hp.current}</span> / <span data-out="hp/max">${d.hp.max}</span> HP</span>
          ${ch.hp.temp ? `<span class="sub">incl. ${esc(ch.hp.temp)} temp</span>` : ''}${ch.hp.nonlethal ? `<span class="sub">${esc(ch.hp.nonlethal)} nonlethal</span>` : ''}
          <div class="hp-bar" id="hp-bar"><span></span></div>
          <div class="inline"><input type="number" id="hp-amount" class="n-wide" placeholder="amt" aria-label="Amount">
            <button class="btn small" data-action="hp" data-mode="damage">Damage</button>${damageTypeControls('', myDefenseText())}<button class="btn small" data-action="hp" data-mode="heal">Heal</button>
            <button class="btn small" data-action="hp" data-mode="temp">Temp</button><button class="btn small" data-action="hp" data-mode="nonlethal">Nonlethal</button></div>
          ${ch.settings.woundThresholds ? `<div class="small">${out('woundState', '', '')}</div>` : ''}
          ${ch.hp.dr || ch.hp.resist || (d.magicDefenses || []).length ? `<div class="small muted">${esc([ch.hp.dr, ch.hp.resist].concat(d.magicDefenses || []).filter(Boolean).join(' · '))}</div>` : ''}
        </div></div>
      <div class="tiles play-tiles">
        ${tile('AC', out('ac/total', '', ''), 'ac')}${tile('Touch', out('ac/touch', '', ''), 'touch')}${tile('Flat-footed', out('ac/flat', '', ''), 'flat')}${tile('CMD', out('cmd', '', ''), 'cmd')}
        ${tile('Initiative', rollBtn('Initiative', 'initiative/total'), 'init')}${tile('CMB', rollBtn('Combat maneuver', 'cmb'), 'cmb')}
        ${tile('Speed', out('speed/land', 'ft', ''), 'speed')}${tile('BAB', out('bab', 'sign', ''), 'bab')}
        ${tile('Load' + (packButton() ? ' ' + packButton(true) : ''), `<span title="Carrying ${esc(d.gear.total)} of ${esc(d.gear.heavy)} lb (light up to ${esc(d.gear.light)}, medium up to ${esc(d.gear.medium)})">${out('armor/encumbrance', '', '')}</span><span class="tile-sub">${out('gear/total', 'lb', '')}</span>`)}
      </div></section>`;

    const saveBtn = (k, label) => `<div class="save-btn explain" data-explain="${k}" tabindex="0" aria-label="${label} save: show what makes this number"><span class="label">${label} <span class="explain-i" aria-hidden="true">ⓘ</span></span>${rollBtn(label + ' save', `saves/${k}/total`, { big: true })}</div>`;
    const checks = card('Saves & Checks', `<div class="save-row">${saveBtn('fort', 'Fort')}${saveBtn('ref', 'Reflex')}${saveBtn('will', 'Will')}</div>
      ${ch.saves.notes ? `<p class="small muted">${esc(ch.saves.notes)}</p>` : ''}
      <div class="ability-row">${M.ABILITIES.map(a => `<div class="ab-cell"><span class="label">${a.toUpperCase()} <span class="muted">${out(`abilities/${a}/score`, '', '')}</span></span>${rollBtn(M.ABILITY_NAMES[a] + ' check', `abilities/${a}/mod`)}</div>`).join('')}</div>
      ${d.spells.data ? `<div class="inline" style="margin-top:8px"><span class="small">Caster level</span>${rollBtn('Caster level check', 'spells/cl')}<span class="small">Concentration</span>${rollBtn('Concentration', 'spells/concentration')}</div>` : ''}`);

    const atkRows = ch.weapons.map((w, i) => `<tr>
        <td class="l"><strong>${esc(w.name || 'Unnamed weapon')}</strong><div class="sub">${esc((d.weapons[i] && d.weapons[i].crit) || w.crit || '20')}/${esc(w.mult || 'x2')}${d.weapons[i] && (d.weapons[i].abilities || []).length ? ' · ' + esc(d.weapons[i].abilities.join(', ').toLowerCase()) : ''}${w.boost ? `</div><div><button class="chip boost-chip small${w.boost.on ? ' on' : ''}" data-action="boost-toggle" data-i="${i}" aria-pressed="${!!w.boost.on}" title="${w.boost.on ? 'On: the attack uses it. Click to switch it off.' : 'Click to switch it on'}">✦ ${esc(w.boost.name || 'Boost')}${w.boost.on ? ' on' : ''}</button>` : ''}${w.range ? ' · ' + esc(w.range) + ' ft' : ''}${w.type ? ' · ' + esc(w.type) : ''}${weaponSpecial(w) ? ' · ' + esc(weaponSpecial(w)) : ''}</div></td>
        <td><span class="explain" data-explain="watk:${i}" tabindex="0" aria-label="${esc(w.name || 'Weapon')} attack: show what makes this number"><span class="atk-text" data-out="weapons/${i}/attackText" data-fmt="">${esc(fmt(d.weapons[i] && d.weapons[i].attackText))}</span> <span class="explain-i" aria-hidden="true">ⓘ</span></span><div class="sub explain" data-explain="wdmg:${i}" tabindex="0" aria-label="${esc(w.name || 'Weapon')} damage: show what makes this number"><span data-out="weapons/${i}/damageText" data-fmt="">${esc(fmt(d.weapons[i] && d.weapons[i].damageText))}</span></div></td>
        <td><span class="inline" style="flex-wrap:nowrap;justify-content:flex-end">
          <button class="btn small primary" data-action="attack" data-i="${i}" data-mode="full" title="Shift-click for a private roll">Full</button>
          <button class="btn small" data-action="attack" data-i="${i}" data-mode="single">Single</button>
          <button class="btn small" data-action="attack" data-i="${i}" data-mode="damage">Dmg</button></span></td></tr>`).join('');
    const attacks = card('Attacks', atkRows ? `<div class="scroll-x"><table class="atk-table"><tbody>${atkRows}</tbody></table></div>`
      : `<p class="muted">No attacks yet. <button class="btn small" data-action="add-weapon">+ Add a weapon</button></p>`,
      { cls: 'span-2', tools: `<button class="btn small ghost" data-action="tab" data-tab="combat">Edit</button>` });

    const others = D.conditions.filter(c => !ch.conditions.includes(c.name));
    const sitGroups = situationalGroups(mySituationalLists());
    const buffs = card('Buffs & Conditions', `<div class="chips">
      ${ch.effects.map((e, i) => `<label class="chip${e.active ? ' on' : ''}" title="Buff (Buffs tab). Click to switch ${e.active ? 'off' : 'on'}."><input type="checkbox" data-bind="effects/${i}/active" data-type="bool" data-rerender${e.active ? ' checked' : ''}>${esc(e.name || 'Buff')}</label>`).join('')}</div>
      ${sitGroups.length ? `<h3 style="margin:10px 0 6px">Situational</h3><div class="chips">${situationalChips(sitGroups)}</div>
      <p class="small muted" style="margin:4px 0 0">Feats, traits, class features, racial traits and items that only apply sometimes. Switch one on while it applies (hover for when).</p>` : ''}
      <h3 style="margin:10px 0 6px">Conditions</h3>
      <div class="chips">${ch.conditions.map(n => `<button class="chip cond on" data-action="toggle-condition" data-name="${esc(n)}" title="Click to remove">${esc(n)} ✕</button>`).join('')}
        <select id="add-condition" aria-label="Add a condition" style="width:auto"><option value="">+ Add condition…</option>${others.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('')}</select></div>
      <div class="inline" style="margin-top:8px"><span class="small">Negative levels</span>${inp('negativeLevels', { type: 'num' })}</div>
      <p class="small muted" style="margin-bottom:0">Lit = on. These are the rows of the Buffs tab (Power Attack, Haste, spell buffs, adjustments…), so switching one here switches it there too. Add custom buffs or edit them on the Buffs tab.</p>`);

    const filter = App.skillFilter || '';
    const all = d.skills.map((s, i) => ({ s, path: `skills/${i}` })).concat(d.specialty.map((s, i) => ({ s, path: `specialty/${i}` })));
    const skills = card('Skills', `<input type="text" id="play-skill-filter" placeholder="Filter skills…" value="${esc(filter)}" aria-label="Filter skills" style="margin-bottom:8px">
      <div class="skill-grid">${all.map(({ s, path }) => `<div class="skill-cell${s.untrained ? ' untrained' : ''}" data-skill-name="${esc(s.label.toLowerCase())}"${filter && !s.label.toLowerCase().includes(filter.toLowerCase()) ? ' hidden' : ''}>
          <span>${s.isClass ? '<span class="cs-dot" title="Class skill">●</span> ' : ''}${esc(s.label)}${s.ranks ? ` <span class="sub">${s.ranks}r</span>` : ''}</span>
          <button class="roll" data-action="roll-check" data-label="${esc(s.label)}" data-mod="${path}/total" data-roll-disabled="${path}/total"><span data-out="${path}/total" data-fmt="sign">${esc(fmt(s.total, 'sign'))}</span></button></div>`).join('')}</div>`,
      { tools: `<span class="small muted">● class skill</span>` });

    let spells = '';
    if (d.spells.data || ch.spellcasting.levels.some(l => l.spells.length)) {
      const blocks = ch.spellcasting.levels.map((lv, L) => {
        const info = d.spells.levels[L];
        if (info.perDay === null && !lv.spells.length) return '';
        const n = L > 0 && typeof info.perDay === 'number' ? info.perDay : 0;
        const pips = n ? `<span class="slot-pips">${Array.from({ length: Math.min(n, 20) }, (_, k) => `<button class="pip${k < (lv.used || 0) ? ' used' : ''}" data-action="pip" data-l="${L}" data-k="${k}" aria-label="Slot ${k + 1}"></button>`).join('')}</span>` : '';
        const prepMode = isPreparedCaster() && ch.spellcasting.levels.some(l => l.spells.some(s => prepCount(s) > 0)) && !App.showBook;
        const named = lv.spells.filter(s => s.name && (!prepMode || prepCount(s) > 0));
        const names = named.filter(s => s.fav).concat(named.filter(s => !s.fav)).map(s => { const si = lv.spells.indexOf(s), pc = prepCount(s); return spellChip(`spellcasting/levels/${L}/spells/${si}`, s,
          `<button class="btn small spell-btn${pc && castCount(s) >= pc && !castsFromPrepared() ? ' spent' : ''}" data-action="cast" data-l="${L}" data-i="${si}" title="Cast (Shift-click: private)">${esc(s.name)}${pc ? ` <span class="sub">${castsFromPrepared() ? 'prepared' : `${Math.max(0, pc - castCount(s))}/${pc}`}</span>` : (s.prepared ? ` <span class="sub">${esc(s.prepared)}</span>` : '')}${spellSummary(s) ? ` <span class="sub">· ${esc(spellSummary(s))}</span>` : ''}</button>`); }).join('');
        return `<div class="play-spell-level"><div class="inline"><strong>${L === 0 ? 'Cantrips' : 'Level ' + L}</strong><span class="sub">DC ${info.dc}${info.perDay !== null ? ' · ' + esc(String(info.perDay)) + '/day' : ''}</span>${pips}</div><div class="spell-names">${names || '<span class="sub">none listed</span>'}</div></div>`;
      }).join('');
      const slaItems = ch.spellcasting.sla.flatMap((g, gi) => g.items.filter(x => x.name).map(x => ({ g, gi, x, xi: g.items.indexOf(x) })));
      const slas = slaItems.filter(o => o.x.fav).concat(slaItems.filter(o => !o.x.fav)).map(({ g, gi, x, xi }) => spellChip(`spellcasting/sla/${gi}/items/${xi}`, x,
        `<button class="btn small spell-btn" data-action="cast-sla" data-g="${gi}" data-i="${xi}">${esc(x.name)} <span class="sub">${esc(g.label)}${x.uses !== '' && x.uses !== undefined ? ' · ' + esc(x.uses) + ' left' : ''}${spellSummary(x) ? ' · ' + esc(spellSummary(x)) : ''}</span></button>`)).join('');
      const asf = spellFailure();
      spells = card(`Spells${d.spells.className ? ' · ' + d.spells.className : ''}`, metamagicChips() + (asf ? `<p class="small warn-text" style="margin:0 0 6px">Arcane spell failure ${asf}%: casting rolls for it (Still Spell avoids it).</p>` : '') + blocks + (d.spells.data ? concentrationRow() : '') + (slas ? `<h3 style="margin:8px 0 4px">Spell-like abilities</h3><div class="spell-names">${slas}</div>` : ''),
        { tools: `${isPreparedCaster() ? `<button class="btn small ghost" data-action="prepare-spells" title="Choose the spells you prepare today">Prepare</button><button class="btn small ghost${App.showBook ? ' on' : ''}" data-action="toggle-book" title="Show every spell you know, not just the ones prepared">${App.showBook ? 'Prepared only' : 'All spells'}</button>` : ''}<button class="btn small ghost" data-action="rest">Rest</button><button class="btn small ghost" data-action="tab" data-tab="spells">Edit</button>` });
    }

    // Resources and magic item charges, each with a star: starred ones are highlighted and listed first
    const resRow = (path, name, x, title, o = {}) => {
      const fav = !!x.fav, cp = o.countPath || `${path}/uses`;
      return { fav, name: String(name || ''), html: `<div class="play-res${fav ? ' fav' : ''}"><span class="res-name"><button class="star-btn${fav ? ' on' : ''}" data-action="toggle-fav" data-path="${path}" aria-pressed="${fav}" title="${fav ? 'Unstar' : 'Star this to highlight it and keep it at the top'}">${fav ? '★' : '☆'}</button>${esc(name)}</span>
        <span class="inline" style="flex-wrap:nowrap"><span class="counter"><button class="btn small" data-action="bump" data-path="${cp}" data-d="-1" aria-label="Use one${title}">−</button><strong>${esc(x.uses === '' || x.uses === undefined ? 0 : x.uses)}</strong>${x.max !== '' && x.max !== undefined && x.max !== null ? `<span class="muted">/ ${esc(x.max)}</span>` : ''}<button class="btn small" data-action="bump" data-path="${cp}" data-d="1" aria-label="Add one${title}">+</button></span>${o.use !== undefined ? `<button class="btn small" data-action="use-item" data-i="${o.use}" title="Use it: casts the spell (Shift-click: private)">Use</button>` : ''}</span></div>` };
    };
    const resWhy = resourcePlayReason();
    const resRows = ch.resources.map((r, i) => ((typeof r.play === 'boolean' ? r.play : !resWhy(r, i)) ? resRow(`resources/${i}`, r.name || 'Resource', r, '') : null))
      .concat((ch.miscItems || []).map((x, i) => {
        if (!miscOnPlay(x)) return null;
        const mk = x.magic && window.PF_MAGIC && window.PF_MAGIC.KINDS[x.magic.kind] ? x.magic.kind : '';
        if (mk && mk !== 'wand') return resRow(`miscItems/${i}`, x.name || 'Magic item', { uses: x.qty === '' || x.qty === undefined ? 1 : x.qty, max: '', fav: x.fav }, '', { countPath: `miscItems/${i}/qty`, use: i });
        if (!(x.max !== '' && x.max !== undefined && x.max !== null)) {
          const fav = !!x.fav, nm = x.name || 'Magic item', qty = Number(x.qty) > 1 ? ` <span class="sub">×${esc(x.qty)}</span>` : '';
          const tip = String(x.text || '').trim().slice(0, 400);
          return { fav, name: String(nm), html: `<div class="play-res${fav ? ' fav' : ''}"${tip ? ` title="${esc(tip)}"` : ''}><span class="res-name"><button class="star-btn${fav ? ' on' : ''}" data-action="toggle-fav" data-path="miscItems/${i}" aria-pressed="${fav}" title="${fav ? 'Unstar' : 'Star this to highlight it and keep it at the top'}">${fav ? '★' : '☆'}</button>${esc(nm)}${qty}</span><span class="small muted">item</span></div>` };
        }
        const row = resRow(`miscItems/${i}`, x.name || 'Magic item', x, ' charge', mk ? { use: i } : {});
        row.html += staffButtons(x, i);
        return row;
      })).filter(Boolean);
    // Starred first, then the rest, each alphabetically (numbers in names in order: Torch 2 before Torch 10)
    const byName = (x, y) => x.name.localeCompare(y.name, undefined, { numeric: true, sensitivity: 'base' });
    const resList = resRows.filter(r => r.fav).sort(byName).concat(resRows.filter(r => !r.fav).sort(byName)).map(r => r.html).join('');
    const res = card('Resources', `${resList || '<p class="small muted">No resources. Add them on the Gear tab (▶ there chooses which show here).</p>'}
      <div class="play-res"><span><strong>Hero points</strong></span><span class="counter"><button class="btn small" data-action="bump" data-path="heroPoints/current" data-d="-1">−</button><strong>${esc(ch.heroPoints.current)}</strong><span class="muted">/ ${esc(ch.heroPoints.max)}</span><button class="btn small" data-action="bump" data-path="heroPoints/current" data-d="1">+</button></span></div>`,
      { tools: d.spells.data || ch.spellcasting.levels.some(l => l.spells.length) ? '' : '<button class="btn small ghost" data-action="rest" title="Refill resources, daily items and staff charges">Rest</button>' });

    // The cards are placed by the character's layout (Edit layout). (Active Bonuses is in the sidebar under Dice, on every tab.)
    const cards = { header, checks, combat: combatCard(), attacks, buffs, skills, spells, mythic: playMythicCard(), resources: res, features: playFeaturesCard() };
    playCompanionCards().forEach((h, i) => { cards[`comp:${i}`] = h; });
    return playLayoutHtml(cards);
  }

  // ----- Play tab: Combat card (turn tracker, attack options, timed effects)
  // Durations are kept in rounds: 10 rounds = 1 minute, 600 = 1 hour
  const UNIT_ROUNDS = { '': 1, r: 1, rd: 1, rds: 1, round: 1, rounds: 1, m: 10, min: 10, mins: 10, minute: 10, minutes: 10, h: 600, hr: 600, hrs: 600, hour: 600, hours: 600 };
  function parseRounds(txt) {
    const m = /^\s*(\d+(?:\.\d+)?)\s*([a-z]*)\.?\s*$/i.exec(String(txt || ''));
    if (!m) return null;
    const mult = UNIT_ROUNDS[m[2].toLowerCase()];
    return mult ? Math.max(0, Math.round(+m[1] * mult)) : null;
  }
  function roundsText(r) {
    if (!(r > 0)) return '';
    if (r >= 600 && r % 600 === 0) return `${r / 600} hr`;
    if (r >= 10 && r % 10 === 0) return `${r / 10} min`;
    return `${r} rd`;
  }
  // A spell's duration in rounds at caster level cl ("1 round/level", "10 min./level (D)", "1 hour/level", "3 rounds");
  // null for instantaneous, permanent, concentration and the like
  function spellRounds(du, cl) {
    const t = String(du || '').toLowerCase().trim();
    if (!t || /^(instantaneous|permanent|concentration|see text)/.test(t)) return null;
    const m = /(\d+)\s*(rounds?|rds?|min(?:utes?)?|hours?|hrs?|days?)\.?(\s*\/\s*(?:level|lvl|(?:two|2) levels))?/.exec(t);
    if (!m) return null;
    const unit = m[2].replace(/s$/, '');
    const per = { round: 1, rd: 1, min: 10, minute: 10, hour: 600, hr: 600, day: 14400 }[unit];
    if (!per) return null;
    let r = +m[1] * per;
    if (m[3]) r *= /2|two/.test(m[3]) ? Math.max(1, Math.floor(cl / 2)) : Math.max(1, cl);
    return r;
  }
  // The counter a rage effect spends each round: the class feature that switches it on (its resource or rules counter)
  function rageCounter(ei) {
    for (const f of App.ch.classFeatures || []) {
      if (featureEffect(f) !== ei) continue;
      const fc = featureCounter(f, 'classFeatures');
      if (fc && fc.res && /^\d+$/.test(String(fc.res.uses))) return { left: +fc.res.uses, spend: () => { fc.res.uses = Math.max(0, +fc.res.uses - 1); return +fc.res.uses; } };
      if (fc && fc.rr && fc.max !== undefined) return { left: fc.left, spend: () => { ruleSpend(fc.rr, 1); return Math.max(0, ruleMax(fc.rr) - ruleUsed(fc.rr)); } };
    }
    const ri = App.ch.resources.findIndex(r => /\brage\b/i.test(r.name || '') && !/power/i.test(r.name || '') && /^\d+$/.test(String(r.uses)));
    if (ri >= 0) { const r = App.ch.resources[ri]; return { left: +r.uses, spend: () => { r.uses = Math.max(0, +r.uses - 1); return +r.uses; } }; }
    return null;
  }
  const rageEffects = () => App.ch.effects.map((e, i) => ({ e, i })).filter(({ e }) => e.active && RAGE_NAME.test(String(e.name || '').trim()));
  // Time passes: count every timer down by n rounds; what runs out switches off. Rage spends a round per round.
  function tickRounds(n, label) {
    const ch = App.ch, ended = [], notes = [];
    const tick = (obj, name, off) => {
      if (!(typeof obj.rounds === 'number' && obj.rounds > 0)) return;
      obj.rounds = Math.max(0, obj.rounds - n);
      if (obj.rounds === 0) { delete obj.rounds; off(); ended.push(name); }
    };
    // Rage first: a round of rage for each round that passed while it was on
    for (const { e, i } of rageEffects()) {
      const rc = rageCounter(i);
      if (!rc) continue;
      const had = rc.left;
      let left = had;
      for (let k = 0; k < n && left > 0; k++) left = rc.spend();
      e.ragedRounds = (e.ragedRounds || 0) + Math.min(n, had);
      if (left <= 0) { const nm = e.name; endRage(i, true); ended.push(`${nm} (out of rounds)`); } else notes.push(`${e.name}: ${left} round${left === 1 ? '' : 's'} left today`);
    }
    ch.effects.forEach(e => { if (e.active) tick(e, e.name || 'Buff', () => { e.active = false; }); });
    const cr = ch.condRounds || {};
    for (const nm of Object.keys(cr)) {
      if (!ch.conditions.includes(nm)) { delete cr[nm]; continue; }
      const o = { rounds: cr[nm] };
      tick(o, nm, () => { ch.conditions = ch.conditions.filter(x => x !== nm); });
      if (o.rounds) cr[nm] = o.rounds; else delete cr[nm];
    }
    ch.companions.forEach(c => (c.buffs || []).forEach(b => { if (b.active) tick(b, `${b.name || 'Buff'} (${c.name || c.species || 'companion'})`, () => { b.active = false; }); }));
    const cbs = (ch.combat && ch.combat.spells) || [];
    cbs.slice().forEach(t => tick(t, t.name, () => { ch.combat.spells = ch.combat.spells.filter(x => x !== t); }));
    const lines = [];
    if (ended.length) lines.push('Ended: ' + ended.join(', '));
    lines.push(...notes);
    emit({ title: `${who()}: ${label}`, total: null, kind: 'info', lines: lines.length ? lines : ['Nothing ran out.'] }, true);
    if (ended.length) toast('Ended: ' + ended.join(', '));
  }
  // Rage ends: switch it off; a barbarian is fatigued for twice the rounds raged (not with tireless rage)
  function endRage(i, auto) {
    const e = App.ch.effects[i];
    if (!e) return;
    const raged = e.ragedRounds || 0;
    e.active = false; delete e.ragedRounds;
    const tireless = (App.ch.classFeatures || []).some(f => /tireless rage/i.test(f.name || ''));
    if (raged > 0 && !tireless && /^(?:(?:greater|mighty|unchained) )?rage$/i.test(String(e.name || '').trim())) {
      if (!App.ch.conditions.includes('Fatigued')) App.ch.conditions.push('Fatigued');
      App.ch.condRounds = App.ch.condRounds || {};
      App.ch.condRounds.Fatigued = Math.max(App.ch.condRounds.Fatigued || 0, raged * 2);
      if (!auto) toast(`${e.name} ended after ${raged} round${raged === 1 ? '' : 's'}: fatigued for ${raged * 2} rounds.`);
    }
  }
  function combatCard() {
    const ch = App.ch, cb = ch.combat || {}, sit = cb.sit || {}, round = +cb.round || 0;
    const buttons = round
      ? `<button class="btn small primary" data-action="combat-next" title="Count every timer down one round">Next round ▶</button><button class="btn small" data-action="combat-end">End combat</button>`
      : `<button class="btn small primary" data-action="combat-start" title="Rolls initiative and starts at round 1 (Shift-click: private roll)">Start combat</button><button class="btn small" data-action="combat-pass" data-r="10" title="Count every timer down 1 minute (10 rounds)">Pass 1 min</button><button class="btn small" data-action="combat-pass" data-r="100" title="Count every timer down 10 minutes">Pass 10 min</button>`;
    const sitChips = M.SITUATIONS.map(S => `<label class="chip${sit[S.key] ? ' on' : ''}" title="${esc(S.text)}"><input type="checkbox" data-bind="combat/sit/${S.key}" data-type="bool" data-rerender${sit[S.key] ? ' checked' : ''}>${esc(S.name)}</label>`).join('');
    const rows = [];
    const durInput = (attr, r, name) => `<input type="text" class="dur-input" ${attr} value="${esc(roundsText(r))}" placeholder="no timer" aria-label="${esc(name)}: how long it lasts" title="How long it lasts: 5 (rounds), 3 min or 1 hour. Next round counts it down; at 0 it switches off. Blank = no timer.">`;
    ch.effects.forEach((e, i) => { if (e.active) rows.push(`<div class="timed-row"><span>${esc(e.name || 'Buff')}</span>${durInput(`data-dur-path="effects/${i}"`, e.rounds, e.name)}</div>`); });
    ch.conditions.forEach(nm => rows.push(`<div class="timed-row"><span>${esc(nm)} <span class="sub">condition</span></span>${durInput(`data-dur-cond="${esc(nm)}"`, (ch.condRounds || {})[nm], nm)}</div>`));
    ch.companions.forEach((c, ci) => (c.buffs || []).forEach((b, bi) => { if (b.active) rows.push(`<div class="timed-row"><span>${esc(b.name || 'Buff')} <span class="sub">${esc(c.name || c.species || 'companion')}</span></span>${durInput(`data-dur-path="companions/${ci}/buffs/${bi}"`, b.rounds, b.name)}</div>`); }));
    (cb.spells || []).forEach(t => rows.push(`<div class="timed-row"><span>${esc(t.name)} <span class="sub">${t.conc && !t.rounds ? 'concentration' : 'spell'}</span></span><span class="inline" style="flex-wrap:nowrap">${durInput(`data-dur-spell="${esc(t.id)}"`, t.rounds, t.name)}<button class="icon-btn" data-action="spell-end" data-id="${esc(t.id)}" aria-label="End ${esc(t.name)}" title="It's over: take it off">✕</button></span></div>`));
    const rage = rageEffects().map(({ e, i }) => { const rc = rageCounter(i); return `<div class="inline small" style="margin-top:6px"><strong>${esc(e.name)}</strong>${rc ? ` ${rc.left} round${rc.left === 1 ? '' : 's'} left today` : ''}<button class="btn small" data-action="rage-end" data-i="${i}">End ${esc(e.name)}</button></div>`; }).join('');
    return card(round ? `Combat · Round ${round}` : 'Combat', `<div class="inline">${buttons}</div>
      ${rage}
      <h3 style="margin:10px 0 6px">Attack options</h3><div class="chips">${sitChips}</div>
      ${sit.charge ? '<p class="small muted" style="margin:4px 0 0">Charging: Full rolls a single attack.</p>' : ''}
      <h3 style="margin:10px 0 6px">Timers</h3>
      ${rows.length ? `<div class="timed-list">${rows.join('')}</div>` : '<p class="small muted">Nothing is switched on. Spells you cast get a timer from their duration.</p>'}`);
  }

  // ----- Damage by type: DR against physical damage, energy resistance, immunity and vulnerability
  const DMG_TYPES = [{ v: 'physical', l: 'Physical' }, { v: 'fire', l: 'Fire' }, { v: 'cold', l: 'Cold' }, { v: 'acid', l: 'Acid' }, { v: 'electricity', l: 'Electricity' },
    { v: 'sonic', l: 'Sonic' }, { v: 'force', l: 'Force' }, { v: 'untyped', l: 'Other / untyped' }];
  function parseDefenses(txt) {
    const t = String(txt || '').toLowerCase().replace(/[–—]/g, '-');
    const dr = [];
    for (const m of t.matchAll(/(\d+)\s*\/\s*([a-z\- ]*[a-z\-])/g)) { const by = m[2].trim(); dr.push({ amt: +m[1], by: /^-+$/.test(by) ? '-' : by }); }
    const res = {}, immune = new Set(), vuln = new Set();
    for (const e of ['fire', 'cold', 'acid', 'electricity', 'sonic']) {
      if (new RegExp(`immun\\w*(?:(?!resist|vulnerab|\\bdr\\b|\\bsr\\b)[^;.])*\\b${e}\\b`).test(t)) immune.add(e);
      if (new RegExp(`vulnerab\\w*(?:(?!resist|immun|\\bdr\\b|\\bsr\\b)[^;.])*\\b${e}\\b`).test(t)) vuln.add(e);
      for (const m of t.matchAll(new RegExp(`\\b${e}\\b[^0-9;,/]*?(\\d+)(?!\\s*/)`, 'g'))) res[e] = Math.max(res[e] || 0, +m[1]);
    }
    return { dr, res, immune, vuln };
  }
  // How much of `amt` gets through. bypass: the attack beats DR that has something after the slash (magic, silver…)
  function reduceDamage(amt, type, defText, bypass) {
    const P = parseDefenses(defText);
    if (type === 'physical') {
      const best = P.dr.filter(x => x.by === '-' || !bypass).sort((a, b) => b.amt - a.amt)[0];
      if (!best) return { amt, why: '' };
      const left = Math.max(0, amt - best.amt);
      return { amt: left, why: `DR ${best.amt}/${best.by === '-' ? '—' : best.by} stops ${amt - left}` };
    }
    if (P.immune.has(type)) return { amt: 0, why: `immune to ${type}` };
    let left = amt;
    const why = [];
    if (P.res[type]) { left = Math.max(0, left - P.res[type]); why.push(`resist ${type} ${P.res[type]} stops ${amt - left}`); }
    if (P.vuln.has(type)) { const before = left; left = Math.floor(left * 1.5); why.push(`vulnerable to ${type}: +${left - before}`); }
    return { amt: left, why: why.join(', ') };
  }
  function compDefenseText(ci) { const c = App.ch.companions[ci] || {}; return [c.dr, c.resist, c.sq, c.defenses].filter(x => typeof x === 'string' && x).join('; '); }
  function myDefenseText() { return [App.ch.hp.dr, App.ch.hp.resist].concat(App.d.magicDefenses || []).filter(Boolean).join('; '); }
  function damageTypeControls(idSuffix, defText) {
    const hasDr = parseDefenses(defText).dr.some(x => x.by !== '-');
    return `<select id="hp-type${idSuffix}" aria-label="Damage type" title="Damage type: your DR, resistances, immunities and vulnerabilities are applied when you click Damage" style="width:auto">${DMG_TYPES.map(o => `<option value="${o.v}">${o.l}</option>`).join('')}</select>` +
      (hasDr ? `<label class="inline small" title="Tick when the attack overcomes your DR (magic, silver, adamantine… whatever your DR needs)"><input type="checkbox" id="hp-bypass${idSuffix}"> beats DR</label>` : '');
  }
  // The amount after DR and resistances, with a log line saying what stopped what
  function typedDamage(amt, idSuffix, defText, whoName) {
    const type = ($('#hp-type' + idSuffix) || {}).value || 'untyped', bypass = !!($('#hp-bypass' + idSuffix) || {}).checked;
    const r = reduceDamage(amt, type, defText, bypass);
    if (r.why) {
      const tn = (DMG_TYPES.find(o => o.v === type) || {}).l || type;
      emit({ title: `${whoName}: takes ${r.amt} damage`, total: r.amt, kind: 'info', lines: [`${amt} ${tn.toLowerCase()}: ${r.why}`] }, true);
      toast(`${amt} ${type === 'physical' ? 'physical' : type} damage: ${r.why}. ${r.amt} taken.`);
    }
    return r.amt;
  }

  // ----- Concentration: the usual DCs (Core Rulebook)
  const CONC_SITS = [
    { v: 'defensive', l: 'Casting defensively', dc: sl => 15 + 2 * sl },
    { v: 'hurt', l: 'Hurt while casting', dc: (sl, x) => 10 + x + sl, x: 'damage taken' },
    { v: 'ongoing', l: 'Continuous damage', dc: (sl, x) => 10 + Math.floor(x / 2) + sl, x: 'damage this round' },
    { v: 'grappled', l: 'Grappled or pinned', dc: (sl, x) => 10 + x + sl, x: "grappler's CMB" },
    { v: 'entangled', l: 'Entangled', dc: sl => 15 + sl },
    { v: 'vigorous', l: 'Vigorous motion', dc: sl => 10 + sl },
    { v: 'violent', l: 'Violent motion', dc: sl => 15 + sl },
    { v: 'veryViolent', l: 'Extremely violent motion', dc: sl => 20 + sl },
    { v: 'weather', l: 'Violent weather', dc: sl => 5 + sl },
    { v: 'spell', l: 'Hit by a spell while casting', dc: (sl, x) => x + sl, x: "that spell's DC" },
  ];
  function concentrationRow() {
    return `<div class="conc-row inline small"><strong>Concentration</strong>
      <select id="conc-sit" aria-label="Situation" style="width:auto">${CONC_SITS.map(s => `<option value="${s.v}">${s.l}</option>`).join('')}</select>
      <input type="number" id="conc-sl" class="n" min="0" max="9" placeholder="lvl" aria-label="Spell level" title="Spell level">
      <input type="number" id="conc-x" class="n-wide" placeholder="amount" aria-label="Damage, CMB or DC" title="Damage taken, the grappler's CMB or the spell's DC, when the situation needs one">
      <button class="btn small" data-action="conc-roll" title="Roll concentration against the DC (Shift-click: private)">Roll</button></div>`;
  }
  function rollConcentration(priv) {
    const S = CONC_SITS.find(s => s.v === ($('#conc-sit') || {}).value) || CONC_SITS[0];
    const sl = Math.max(0, Math.floor(+(($('#conc-sl') || {}).value) || 0)), x = Math.max(0, Math.floor(+(($('#conc-x') || {}).value) || 0));
    const mod = App.d.spells.concentration;
    if (mod === null || mod === undefined) { toast('No spellcasting set up.'); return; }
    const dc = S.dc(sl, x), r = DICE.check(mod), ok = r.total >= dc;
    emit({ title: `${who()}: Concentration (${S.l.toLowerCase()})`, total: r.total, lines: [`1d20 (${r.nat}) ${DICE.signed(mod)} vs DC ${dc}${S.x ? ` (${S.x} ${x}, spell level ${sl})` : ` (spell level ${sl})`}`, ok ? '**Success.**' : '**Failed:** the spell is lost.'], crit: r.nat === 20, fumble: !ok }, priv);
  }
  // Arcane spell failure: classes that cast their own spells in some armor without it
  const ASF_FREE = { Bard: { armor: 1, shield: true }, Summoner: { armor: 1 }, 'Summoner (Unchained)': { armor: 1 }, Bloodrager: { armor: 2 }, Skald: { armor: 2, shield: true },
    Magus: { armor: lv => (lv >= 13 ? 3 : lv >= 7 ? 2 : 1) } };
  const ARCANE = /^(Wizard|Sorcerer|Witch|Arcanist|Magus|Bard|Summoner|Summoner \(Unchained\)|Bloodrager|Skald)$/;
  // The spell failure chance for casting your class's spells (0 when none applies)
  function spellFailure() {
    const d = App.d, cls = App.ch.spellcasting.className;
    if (!ARCANE.test(cls || '') || !d.armor) return 0;
    const c = d.classes.find(x => x.name === cls), lv = c ? c.level : 0;
    const free = ASF_FREE[cls] || {}, cat = { Unarmored: 0, Light: 1, Medium: 2, Heavy: 3 }[d.armor.armorCat] || 0;
    const allow = typeof free.armor === 'function' ? free.armor(lv) : (free.armor || 0);
    const pct = v => (v > 0 && v <= 1 ? Math.round(v * 100) : Math.round(+v || 0));   // the armor table keeps it as a fraction (0.2)
    return pct(cat > allow ? (d.armor.armor.asf || 0) : 0) + pct(free.shield ? 0 : (d.armor.shield.asf || 0));
  }

  // ----- Prepared spells: the spells listed at each level are your spellbook (or the spells you can prepare); "Prepare
  // for the day" sets how many of each you prepared (the x marks), and casting one counts it off
  const PREPARED = /^(Wizard|Witch|Cleric|Druid|Paladin|Ranger|Magus|Alchemist|Investigator|Arcanist|Shaman|Warpriest|Antipaladin|Machine ?smith)$/i;
  const prepCount = s => { const t = String((s && s.prepared) || '').trim(); if (/^\d+$/.test(t)) return +t; const m = t.match(/x/gi); return m ? m.length : 0; };
  const castCount = s => Math.max(0, Math.floor(+s.cast || 0));
  const isPreparedCaster = () => PREPARED.test(App.ch.spellcasting.className || '') || App.ch.spellcasting.levels.some(l => l.spells.some(s => prepCount(s) > 0));
  // An arcanist prepares spells but casts them spontaneously: casting uses a slot, not the prepared spell
  const castsFromPrepared = () => /^Arcanist$/i.test(App.ch.spellcasting.className || '');
  function prepareDialog() {
    let dlg = $('#prep-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'prep-dialog'; dlg.className = 'wide-dialog';
      document.body.appendChild(dlg);
      dlg.addEventListener('click', e => {
        const b = e.target.closest('[data-prep]');
        if (!b) return;
        e.preventDefault();
        const act = b.dataset.prep;
        if (act === 'cancel') { dlg.close(); return; }
        if (act === 'clear') { Object.keys(App.prep).forEach(k => { App.prep[k] = 0; }); drawPrepare(); return; }
        if (act === 'bump') { const k = b.dataset.id; App.prep[k] = Math.max(0, (App.prep[k] || 0) + (+b.dataset.d)); drawPrepare(); return; }
        if (act === 'save') {
          App.ch.spellcasting.levels.forEach(lv => { lv.used = 0; lv.spells.forEach(s => { const n = App.prep[s.id] || 0; s.prepared = n ? 'x'.repeat(n) : ''; s.cast = 0; }); });
          dlg.close(); changed(true); toast('Spells prepared. Used slots and cast counts start fresh.');
        }
      });
    }
    App.prep = {};
    App.ch.spellcasting.levels.forEach(lv => lv.spells.forEach(s => { App.prep[s.id] = prepCount(s); }));
    drawPrepare();
    dlg.showModal();
  }
  function drawPrepare() {
    const dlg = $('#prep-dialog'), sp = App.d.spells, sc = App.ch.spellcasting;
    const blocks = sc.levels.map((lv, L) => {
      const info = sp.levels[L], named = lv.spells.filter(s => s.name);
      const slots = typeof info.perDay === 'number' ? info.perDay : null;
      if (slots === null && !named.length) return '';
      const n = named.reduce((t, s) => t + (App.prep[s.id] || 0), 0);
      const state = slots === null ? `${n} prepared` : `${n} of ${slots} prepared`;
      return `<section class="lu-step"><h3>${L ? 'Level ' + L : 'Cantrips / Orisons'} <span class="small ${slots !== null && n > slots ? 'warn-text' : 'muted'}">${state}</span></h3>
        ${named.length ? named.map(s => `<div class="prep-row"><span>${esc(s.name)}</span><span class="counter"><button class="btn small" data-prep="bump" data-id="${esc(s.id)}" data-d="-1" aria-label="One fewer ${esc(s.name)}">−</button><strong>${App.prep[s.id] || 0}</strong><button class="btn small" data-prep="bump" data-id="${esc(s.id)}" data-d="1" aria-label="One more ${esc(s.name)}">+</button></span></div>`).join('')
          : '<p class="small muted">No spells listed at this level: add them on the Spells tab.</p>'}</section>`;
    }).join('');
    dlg.innerHTML = `<h2>Prepare spells${sc.className ? ' · ' + esc(sc.className) : ''}</h2>
      <p class="small muted">Choose how many of each spell you prepare. The spells listed are your spellbook (or the ones you can prepare): add more on the Spells tab. Preparing starts the day fresh: used slots and cast counts reset.</p>
      ${blocks || '<p class="muted">No spell slots. Pick your casting class on the Spells tab.</p>'}
      <div class="actions"><button class="btn ghost" data-prep="clear">Clear all</button><span class="spacer"></span><button class="btn" data-prep="cancel">Cancel</button><button class="btn primary" data-prep="save">Prepare</button></div>`;
  }

  // ----- Metamagic on cast: feats you have and metamagic rods. adj = levels higher the slot is.
  const METAMAGIC = {
    'empower spell': { adj: 2, empower: true, note: 'variable numbers ×1.5' }, 'maximize spell': { adj: 3, maximize: true, note: 'dice maximized' },
    'quicken spell': { adj: 4, note: 'cast as a swift action' }, 'extend spell': { adj: 1, extend: true, note: 'duration doubled' },
    'enlarge spell': { adj: 1, note: 'range doubled' }, 'silent spell': { adj: 1, note: 'no verbal component' }, 'still spell': { adj: 1, still: true, note: 'no somatic component (no spell failure)' },
    'widen spell': { adj: 3, note: 'area doubled' }, 'intensified spell': { adj: 1, intensified: true, note: 'damage dice cap +5' }, 'persistent spell': { adj: 2, note: 'targets save twice' },
    'dazing spell': { adj: 3, note: 'dazed for spell level rounds on a failed save' }, 'selective spell': { adj: 1, note: 'exclude targets from the area' }, 'reach spell': { adj: 1, note: 'one range step longer per +1' },
    'bouncing spell': { adj: 1, note: 'redirects when the target saves' }, 'disruptive spell': { adj: 1, note: 'concentration DC up for the target' }, 'ectoplasmic spell': { adj: 1, note: 'affects incorporeal fully' },
    'elemental spell': { adj: 1, note: 'changes the energy type' }, 'focused spell': { adj: 1, note: '+2 DC for one target' }, 'merciful spell': { adj: 0, note: 'nonlethal damage' },
    'thundering spell': { adj: 2, note: 'deafens' }, 'flaring spell': { adj: 1, note: 'dazzles' }, 'lingering spell': { adj: 1, note: 'area lasts a round' }, 'rime spell': { adj: 1, note: 'entangles' },
    'sickening spell': { adj: 2, note: 'sickens' }, 'toppling spell': { adj: 1, note: 'trip on damage' }, 'threnodic spell': { adj: 2, note: 'affects undead' }, 'echoing spell': { adj: 3, note: 'cast again once' },
    'burning spell': { adj: 2, note: 'acid/fire keeps burning' }, 'concussive spell': { adj: 2, note: 'sonic deafens/staggers' }, 'piercing spell': { adj: 1, note: 'SR -5' },
    'tenacious spell': { adj: 1, note: 'illusion lingers' }, 'jinxed spell': { adj: 1, note: '' }, 'logical spell': { adj: 1, note: '' },
    // Heighten: you pick how many levels; the spell really is that level (save DC and level-based effects)
    'heighten spell': { adj: 0, heighten: true, note: 'cast as a higher-level spell: higher save DC and level-based effects' },
  };
  const ROD_KINDS = { lesser: 3, normal: 6, greater: 9 };
  function metamagicOptions() {
    const opts = [];
    for (const f of App.ch.feats || []) {
      const k = String(f.name || '').toLowerCase().replace(/\s*\(.*$/, '').trim(), m = METAMAGIC[k];
      if (m && !opts.some(o => o.key === 'feat:' + k)) opts.push(Object.assign({ key: 'feat:' + k, name: f.name.replace(/\s*\(.*$/, ''), feat: true }, m));
    }
    (App.ch.miscItems || []).forEach((x, i) => {
      const nm = String(x.name || '').toLowerCase();
      if (!/rod/.test(nm) || !/metamagic/.test(nm)) return;
      const k = Object.keys(METAMAGIC).find(key => nm.includes(key.split(' ')[0])), m = k && METAMAGIC[k];
      if (!m) return;
      const size = /lesser/.test(nm) ? 'lesser' : /greater/.test(nm) ? 'greater' : 'normal';
      opts.push(Object.assign({}, m, { key: 'rod:' + i, name: x.name, rod: i, maxLevel: ROD_KINDS[size], adj: 0 }));
    });
    return opts;
  }
  function metamagicChips() {
    const opts = metamagicOptions();
    if (!opts.length) return '';
    App.mm = App.mm || new Set();
    return `<div class="mm-row small"><strong title="Applies to your next cast, then switches off">Metamagic next cast</strong>${opts.map(o => {
      const on = App.mm.has(o.key), x = o.rod !== undefined ? App.ch.miscItems[o.rod] : null;
      if (o.heighten) {
        const h = heightenBy();
        return `<button class="chip small${on ? ' on' : ''}" data-action="mm-toggle" data-k="${esc(o.key)}" aria-pressed="${on}" title="${esc(o.note)}">${esc(o.name)}${on ? '' : ' +?'}</button>${on ? `<label class="inline small" title="How many levels higher to cast it (the slot and the save DC go up by this much)">by <select id="mm-heighten" aria-label="Heighten by how many levels" style="width:auto">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<option value="${n}"${n === h ? ' selected' : ''}>+${n}</option>`).join('')}</select></label>` : ''}`;
      }
      return `<button class="chip small${on ? ' on' : ''}" data-action="mm-toggle" data-k="${esc(o.key)}" aria-pressed="${on}" title="${esc(o.note || '')}${o.rod !== undefined ? ` · rod: no higher slot, spells up to level ${o.maxLevel}` : ''}">${esc(o.name)}${o.rod !== undefined ? (x && x.uses !== '' && x.uses !== undefined ? ` (${esc(x.uses)} left)` : '') : ` +${o.adj}`}</button>`;
    }).join('')}</div>`;
  }
  const heightenBy = () => Math.max(1, Math.min(9, +App.mmHeighten || 1));
  function pickedMetamagic() {
    const set = App.mm || new Set();
    return metamagicOptions().filter(o => set.has(o.key));
  }
  // Dice for a spell with Empower / Maximize: maximize takes the dice's highest; empower adds half
  function spellRoll(count, die, bonus, times, ctx) {
    if (!ctx || (!ctx.maximize && !ctx.empower)) return DICE.damage(`${count}d${die}`, bonus, times);
    let total = 0;
    const parts = [];
    for (let k = 0; k < (times || 1); k++) {
      const r = DICE.rollExpr(`${count}d${die}`);
      const rolled = r.total + bonus, base = ctx.maximize ? count * die + bonus : rolled;
      const t = base + (ctx.empower ? Math.floor(rolled / 2) : 0);
      total += t;
      parts.push(ctx.maximize ? `${count * die}${bonus ? DICE.signed(bonus) : ''} max${ctx.empower ? ` + ½ of ${rolled} (${r.text}${bonus ? DICE.signed(bonus) : ''})` : ''}` : `(${r.text}${bonus ? ' ' + DICE.signed(bonus) : ''}) ×1.5`);
    }
    return { total, text: parts.join(' + ') };
  }
  // Intensified Spell: the damage dice cap goes up by 5 ("min(cl, 10)" -> "min(cl, 15)")
  const intensify = (expr, ctx) => (ctx && ctx.intensified ? String(expr || '1').replace(/min\(\s*cl\s*,\s*(\d+)\s*\)/g, (m, x) => `min(cl, ${+x + 5})`) : String(expr || '1'));

  // ----- Scrolls and wands: caster level check for a scroll above your caster level; Use Magic Device when the spell isn't on your list
  function itemActivation(x) {
    const k = x.magic.kind, d = App.d, cls = App.ch.spellcasting.className;
    if (k === 'potion') return { ok: true, lines: [] };
    const sp = SRD && SRD.loaded('spells') ? SRD.find('spells', x.magic.spell) : null;
    const onList = !!(cls && sp && SRD.spellLevel(sp, cls) !== null);
    const lines = [];
    if (!onList) {
      const umd = d.skills.find(s => s.name === 'Use Magic Device');
      const mod = umd ? umd.total : null;
      const dc = k === 'scroll' ? 20 + (+x.magic.cl || 1) : 20;
      if (mod === null || mod === undefined) return { ok: false, msg: `${x.magic.spell} isn't on your spell list${cls ? ` (${cls})` : ''}, and Use Magic Device needs ranks.` };
      const r = DICE.check(mod), ok = r.total >= dc && r.nat !== 1;
      lines.push(`Not on your list: Use Magic Device ${r.total} (d20 ${r.nat} ${DICE.signed(mod)}) vs DC ${dc}: ${ok ? 'activated' : r.nat === 1 ? 'natural 1: you can\'t try this item again for 24 hours' : 'failed (nothing used up; try again next round)'}`);
      return { ok, lines };
    }
    if (k === 'scroll' && (+x.magic.cl || 1) > d.spells.cl) {
      const dc = (+x.magic.cl || 1) + 1, r = DICE.check(d.spells.cl), ok = r.total >= dc;
      lines.push(`Scroll above your caster level: caster level check ${r.total} (d20 ${r.nat} ${DICE.signed(d.spells.cl)}) vs DC ${dc}: ${ok ? 'success' : 'failed'}`);
      if (!ok) {
        const w = DICE.check(d.mods.wis);
        lines.push(`DC 5 Wisdom check to avoid a mishap: ${w.total} (d20 ${w.nat} ${DICE.signed(d.mods.wis)})${w.total >= 5 ? ': no mishap' : ': **mishap** (GM decides)'}. The spell doesn't go off.`);
      }
      return { ok, lines };
    }
    return { ok: true, lines };
  }

  // ----- Ammunition: a weapon draws from an inventory item (arrows, bolts, a stack of javelins or alchemist's fire)
  const AMMO_FOR = [[/crossbow/i, /bolt/i], [/bow\b|bow,|longbow|shortbow/i, /arrow/i], [/sling/i, /bullet|stone/i], [/blowgun/i, /dart|needle/i],
    [/pistol|musket|rifle|blunderbuss|firearm|pepperbox|gun\b/i, /bullet|cartridge|pellet|shot/i]];
  const THROWN = /alchemist'?s fire|acid\b|holy water|unholy water|tanglefoot|thunderstone|javelin|shuriken|\bdarts?\b|throwing|bomb|bolas|net\b|flask|vial/i;
  // The inventory row a weapon uses up: the one picked, else a guess (arrows for a bow, the item itself for thrown things)
  function ammoIndex(w) {
    const inv = App.ch.inventory || [];
    if (w.ammo === '') return -1;
    if (w.ammo) return inv.findIndex(x => String(x.name || '').trim().toLowerCase() === String(w.ammo).trim().toLowerCase());
    const nm = String(w.name || '');
    for (const [wre, are] of AMMO_FOR) if (wre.test(nm)) return inv.findIndex(x => are.test(x.name || ''));
    if (THROWN.test(nm)) {
      const base = (window.PF_MAGIC ? window.PF_MAGIC.baseWeaponName(nm) : nm).toLowerCase().replace(/s$/, '');
      return inv.findIndex(x => { const n2 = String(x.name || '').toLowerCase().replace(/^\d+\s*x?\s*/, '').replace(/s$/, ''); return n2 && (n2 === base || n2.startsWith(base) || base.startsWith(n2)); });
    }
    return -1;
  }
  function ammoField(w, i) {
    const inv = (App.ch.inventory || []).map(x => String(x.name || '').trim()).filter(Boolean);
    const guess = ammoIndex(w), gname = guess >= 0 ? App.ch.inventory[guess].name : '';
    const cur = w.ammo === undefined ? '' : w.ammo === '' ? '-' : w.ammo;
    return `<label class="field">Uses up<select class="ammo-pick" data-i="${i}" title="Each attack roll takes one from this inventory row (arrows, bolts, javelins, alchemist's fire)">
      <option value=""${cur === '' ? ' selected' : ''}>${gname ? `Auto: ${esc(gname)}` : 'Auto (nothing found)'}</option><option value="-"${cur === '-' ? ' selected' : ''}>Nothing</option>
      ${[...new Set(inv)].map(n2 => `<option value="${esc(n2)}"${cur === n2 ? ' selected' : ''}>${esc(n2)}</option>`).join('')}</select></label>`;
  }
  // Take `shots` from the weapon's ammunition; returns a line for the roll, or ''
  function spendAmmo(w, shots) {
    const k = ammoIndex(w);
    if (k < 0 || shots <= 0) return '';
    const x = App.ch.inventory[k], have = x.qty === '' || x.qty === undefined || x.qty === null ? 1 : +x.qty || 0;
    const used = Math.min(have, shots);
    x.qty = have - used;
    return used < shots ? `${x.name}: only ${have} left (${shots - used} attack${shots - used === 1 ? '' : 's'} had none)` : `${x.name}: ${x.qty} left`;
  }

  // ----- Charged items: how they recharge. day: back to full on Rest; staff: +1 charge a day; never: charges are permanent
  const RECHARGE = [{ v: 'day', l: 'Daily (full on Rest)' }, { v: 'staff', l: 'Staff (+1 a day)' }, { v: 'never', l: 'Never (permanent)' }];
  function rechargeOf(x) {
    if (x.recharge) return x.recharge;
    const nm = String(x.name || ''), t = String(x.text || '');
    if (/^staff\b/i.test(nm)) return 'staff';
    if (x.magic && x.magic.kind === 'wand' || /^wand\b/i.test(nm)) return 'never';
    if (/\b\d+\s*(?:\/|times? (?:per|a|each))\s*day|per day|once a day|once per day/i.test(t) || /metamagic/i.test(nm)) return 'day';
    return '';
  }
  // A staff's spells and what each costs, read from its description: "burning hands (1 charge), fireball (2 charges)"
  function staffSpells(x) {
    const out = [];
    for (const m of String(x.text || '').matchAll(/([A-Za-z][A-Za-z' ,\/-]*?)\s*\((\d+)\s*charges?\)/g)) {
      const nm = m[1].replace(/^.*(?:following spells?:|spells:|\.|;)\s*/i, '').replace(/^(?:and|or)\s+/i, '').replace(/,\s*$/, '').trim();
      if (nm && nm.length < 40 && !out.some(o => o.name.toLowerCase() === nm.toLowerCase())) out.push({ name: nm, charges: +m[2] });
    }
    return out;
  }
  function staffButtons(x, i) {
    const list = staffSpells(x);
    if (!list.length) return '';
    return `<div class="staff-row">${list.map((s, k) => `<button class="btn small spell-btn" data-action="staff-cast" data-i="${i}" data-k="${k}" title="Cast from the staff: spends ${s.charges} charge${s.charges === 1 ? '' : 's'} (Shift-click: private)">${esc(s.name)} <span class="sub">${s.charges}</span></button>`).join('')}</div>`;
  }
  // Cast a staff's spell: the staff's caster level or yours if higher; the save DC uses your casting ability
  function castFromStaff(i, k, priv) {
    const x = App.ch.miscItems[i], sp = staffSpells(x)[k];
    if (!x || !sp) return;
    const left = +x.uses || 0;
    if (left < sp.charges) { toast(`${x.name}: ${left} charge${left === 1 ? '' : 's'} left, ${sp.name} needs ${sp.charges}.`); return; }
    x.uses = left - sp.charges;
    x.staffCast = x.staffCast || {};
    let s = x.staffCast[sp.name];
    if (!s) {
      s = x.staffCast[sp.name] = { id: M.uid(), name: sp.name };
      const it = SRD && SRD.loaded('spells') ? SRD.find('spells', sp.name) : null;
      if (it) fillSpell(s, it, (key, v) => { if (v === undefined || v === null || v === '' || !blankish(s[key])) return 0; s[key] = v; return 1; }, `miscItems/${i}`);
    }
    const it = SRD && SRD.loaded('spells') ? SRD.find('spells', sp.name) : null;
    const lv = it ? Math.min(9, ...Object.values(SRD.spellLevels(it))) : 1;
    // The staff's caster level: its rules entry's, else "caster level N" in its text
    const srdItem = SRD && SRD.loaded('items') ? SRD.find('items', x.name) : null;
    const itemCl = (() => { const m = /(\d+)/.exec((srdItem && srdItem.cl) || '') || /caster level (\d+)/i.exec(x.text || ''); return m ? +m[1] : 0; })();
    const cl = Math.max(itemCl, App.d.spells.cl || 0) || itemCl || 1;
    const dc = 10 + lv + (App.d.spells.castMod || 0);
    const r = resolveCast(s, cl, s.save ? dc : null, `${x.name} · CL ${cl}${s.save ? ' · DC ' + dc : ''} · ${sp.charges} charge${sp.charges === 1 ? '' : 's'}, ${x.uses} left`);
    changed(true);
    emit({ title: `${who()} casts ${sp.name} from ${x.name}`, total: r.total, kind: r.total === null ? 'info' : undefined, lines: r.lines, crit: r.crit, fumble: r.fumble }, priv);
  }

  // ----- Play tab layout: rows of cards, each row full width or split into columns. Saved with the character
  // (settings.playLayout = { rows: [{ split, cols: [[card ids]] }], hidden: [card ids] }); "Edit layout" unlocks moving,
  // hiding and showing cards and changing rows. A hidden card keeps its place, so showing it puts it back there.
  const LAYOUT_SPLITS = { full: 'Full width', '2-1': '⅔ + ⅓', '1-2': '⅓ + ⅔', '1-1': '½ + ½', '1-1-1': '⅓ + ⅓ + ⅓' };
  const splitCols = s => (s === 'full' ? 1 : s.split('-').length);
  const CARD_NAMES = { header: 'Name, HP and defenses', checks: 'Saves & Checks', combat: 'Combat', attacks: 'Attacks', buffs: 'Buffs & Conditions', skills: 'Skills', spells: 'Spells', mythic: 'Mythic', resources: 'Resources', features: 'Classes & Features' };
  function cardName(id) {
    if (!id.startsWith('comp:')) return CARD_NAMES[id] || id;
    const c = App.ch.companions[+id.slice(5)];
    return c ? (c.name || c.species || c.kind || 'Companion') : 'Companion';
  }
  function defaultPlayLayout(compIds) {
    return { rows: [
      { split: 'full', cols: [['header']] },
      { split: '1-2', cols: [['checks'], ['attacks']] },
      ...compIds.map(id => ({ split: 'full', cols: [[id]] })),
      // Combat beside Buffs & Conditions, with Resources under it
      { split: '2-1', cols: [['buffs', 'skills', 'spells'], ['combat', 'resources', 'mythic', 'features']] },
    ], hidden: [] };
  }
  // The character's layout, tidied: known row types, the right number of columns, each card once, every card placed
  function playLayout(ids) {
    const compIds = ids.filter(id => id.startsWith('comp:'));
    const saved = App.ch.settings.playLayout;
    if (!saved || !Array.isArray(saved.rows)) return defaultPlayLayout(compIds);
    const seen = new Set();
    const take = id => typeof id === 'string' && !seen.has(id) && !!seen.add(id);
    const rows = saved.rows.map(r => {
      const split = LAYOUT_SPLITS[r && r.split] ? r.split : 'full', n = splitCols(split), src = Array.isArray(r && r.cols) ? r.cols : [];
      const cols = Array.from({ length: n }, (_, i) => (Array.isArray(src[i]) ? src[i] : []).filter(take));
      src.slice(n).forEach(c => (Array.isArray(c) ? c : []).filter(take).forEach(id => cols[n - 1].push(id)));
      return { split, cols };
    });
    // Cards the saved layout doesn't have yet (a new companion, spells, mythic) go after the card before them in the usual order;
    // a companion gets its own full-width row
    const order = ['header', 'checks', 'attacks', ...compIds, 'buffs', 'skills', 'spells', 'combat', 'resources', 'mythic', 'features'];
    const find = id => { for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].cols.length; c++) { const k = rows[r].cols[c].indexOf(id); if (k >= 0) return { r, c, k }; } return null; };
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      let at = null;
      for (let i = order.indexOf(id) - 1; i >= 0 && !at; i--) at = find(order[i]);
      if (id.startsWith('comp:')) rows.splice(at ? at.r + 1 : rows.length, 0, { split: 'full', cols: [[id]] });
      else if (at) rows[at.r].cols[at.c].splice(at.k + 1, 0, id);
      else rows.unshift({ split: 'full', cols: [[id]] });
    }
    const hidden = (Array.isArray(saved.hidden) ? saved.hidden : []).filter((id, i, a) => typeof id === 'string' && a.indexOf(id) === i);
    return { rows, hidden };
  }
  function playLayoutHtml(cards) {
    const all = Object.keys(cards).filter(id => cards[id]);
    const lay = playLayout(all), edit = !!App.layoutEdit, hidden = new Set(lay.hidden);
    const ids = all.filter(id => !hidden.has(id));
    App.playLay = { lay, ids };
    const on = id => cards[id] && !hidden.has(id);
    const arrow = (id, d, label) => `<button class="btn small" data-action="lay-move" data-card="${esc(id)}" data-d="${d}" aria-label="Move ${esc(cardName(id))} ${label}" title="Move ${label}">${d < 0 ? '↑' : '↓'}</button>`;
    const item = id => (edit ? `<div class="lay-item" draggable="true" data-card="${esc(id)}">
        <div class="lay-bar"><span class="lay-grip" aria-hidden="true">⠿</span><span>${esc(cardName(id))}</span><span class="spacer"></span>${arrow(id, -1, 'up')}${arrow(id, 1, 'down')}
          <button class="btn small" data-action="lay-hide" data-card="${esc(id)}" title="Hide this card (show it again from the bar at the top)">Hide</button></div>${cards[id]}</div>` : cards[id]);
    const newRow = r => `<div class="lay-newrow" data-r="${r}">New row here: drop a card</div>`;
    const rows = lay.rows.map((row, ri) => {
      const shown = row.cols.map(col => col.filter(on));
      if (!edit && !shown.some(c => c.length)) return '';
      const cols = shown.map((col, ci) => `<div class="lay-col" data-r="${ri}" data-c="${ci}">${col.map(item).join('') || (edit ? '<div class="lay-empty">Drop a card here</div>' : '')}</div>`).join('');
      const grid = `<div class="play-row s-${row.split}">${cols}</div>`;
      if (!edit) return grid;
      const opts = Object.entries(LAYOUT_SPLITS).map(([k, l]) => `<option value="${k}"${k === row.split ? ' selected' : ''}>${l}</option>`).join('');
      return `${newRow(ri)}<div class="lay-row"><div class="lay-row-bar"><strong class="small">Row ${ri + 1}</strong>
          <select class="lay-split" data-r="${ri}" aria-label="Row ${ri + 1} columns" style="width:auto">${opts}</select>
          <button class="btn small ghost" data-action="lay-row-move" data-r="${ri}" data-d="-1" aria-label="Move row ${ri + 1} up"${ri ? '' : ' disabled'}>↑</button>
          <button class="btn small ghost" data-action="lay-row-move" data-r="${ri}" data-d="1" aria-label="Move row ${ri + 1} down"${ri < lay.rows.length - 1 ? '' : ' disabled'}>↓</button></div>${grid}</div>`;
    }).join('');
    const hiddenHere = all.filter(id => hidden.has(id));
    const bar = edit
      ? `<div class="lay-toolbar editing"><span class="small">Drag a card by its bar, or use ↑ ↓, onto a column or a "New row" strip. Pick each row's columns. <strong>Hide</strong> takes a card off this tab. A row with no cards left goes away.</span>
          <button class="btn small ghost" data-action="lay-reset">Reset to default</button><button class="btn small primary" data-action="lay-edit">Lock layout</button>
          ${hiddenHere.length ? `<div class="lay-hidden"><span class="small"><strong>Hidden:</strong></span>${hiddenHere.map(id => `<button class="btn small" data-action="lay-show" data-card="${esc(id)}" title="Show this card again, where it was">+ ${esc(cardName(id))}</button>`).join('')}</div>` : ''}</div>`
      : `<div class="lay-toolbar"><button class="btn small ghost" data-action="lay-edit" title="Move the cards on this tab and choose each row's columns">Edit layout</button></div>`;
    return `${bar}<div class="play-rows${edit ? ' lay-editing' : ''}">${rows}${edit ? newRow(lay.rows.length) : ''}</div>`;
  }
  // Changes to the layout: work on a copy of the tidied layout, drop rows left with no cards, save with the character
  function layoutChange(fn) {
    if (!App.playLay) return;
    const lay = JSON.parse(JSON.stringify(App.playLay.lay));
    fn(lay);
    lay.rows = lay.rows.filter(r => r.cols.some(c => c.length));
    lay.hidden = (lay.hidden || []).filter(id => layFind(lay, id));
    App.ch.settings.playLayout = lay;
    changed(true);
  }
  function layFind(lay, id) {
    for (let r = 0; r < lay.rows.length; r++) for (let c = 0; c < lay.rows[r].cols.length; c++) { const k = lay.rows[r].cols[c].indexOf(id); if (k >= 0) return { r, c, k }; }
    return null;
  }
  // Drop a card on a column (before another card, or at the end) or on a "New row" strip
  function layDrop(id, t) {
    layoutChange(lay => {
      const from = layFind(lay, id);
      if (!from) return;
      lay.rows[from.r].cols[from.c].splice(from.k, 1);
      if (t.newRow !== undefined) { lay.rows.splice(t.newRow, 0, { split: 'full', cols: [[id]] }); return; }
      const col = lay.rows[t.r] && lay.rows[t.r].cols[t.c];
      if (!col) { lay.rows[from.r].cols[from.c].splice(from.k, 0, id); return; }
      const k = t.beforeId ? col.indexOf(t.beforeId) : -1;
      if (k >= 0) col.splice(k, 0, id); else col.push(id);
    });
  }
  // ↑ / ↓: past the next card shown in its column, or on into the column before or after
  function layMove(id, d) {
    const shown = new Set(App.playLay.ids);
    layoutChange(lay => {
      const at = layFind(lay, id);
      if (!at) return;
      const col = lay.rows[at.r].cols[at.c];
      for (let k = at.k + d; k >= 0 && k < col.length; k += d) {
        if (!shown.has(col[k])) continue;
        col.splice(at.k, 1); col.splice(k, 0, id);   // after the removal, k lands just past the neighbour either way
        return;
      }
      const all = [];
      lay.rows.forEach((r, ri) => r.cols.forEach((c, ci) => all.push([ri, ci])));
      const i = all.findIndex(([r, c]) => r === at.r && c === at.c) + d;
      if (i < 0 || i >= all.length) return;
      col.splice(at.k, 1);
      const to = lay.rows[all[i][0]].cols[all[i][1]];
      if (d < 0) to.push(id); else to.unshift(id);
    });
  }

  // ----- Play tab: Mythic card (mythic power, surge, and a button for each mythic ability)
  // What a mythic ability costs, read from its rules text: "expend one use of mythic power", "two uses of mythic power"
  const COST_WORDS = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
  function mythicCost(x) {
    const m = String((x && x.text) || '').match(/\b(?:expend|expending|expends|spend|spending|spends|use|using|uses)\s+(a|one|two|three|four|five|\d+)\s+(?:additional\s+)?uses?\s+of\s+(?:your\s+|his\s+|her\s+|its\s+)?mythic power/i);
    return m ? (COST_WORDS[m[1].toLowerCase()] || +m[1] || 1) : 0;
  }
  // The first sentences of a rules text, about 300 characters, for the roll log and Discord
  function shortRules(t) {
    const parts = String(t || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/);
    let s = '';
    for (const p of parts) { if (s && (s + ' ' + p).length > 320) break; s = s ? s + ' ' + p : p; }
    return s.length > 420 ? s.slice(0, 417) + '…' : s;
  }
  // A spell button with a star in front: starred spells are highlighted and listed first in their level
  function spellChip(path, x, btn) {
    const fav = !!x.fav;
    return `<span class="spell-chip${fav ? ' fav' : ''}"><button class="star-btn${fav ? ' on' : ''}" data-action="toggle-fav" data-path="${path}" aria-pressed="${fav}" aria-label="${fav ? 'Unstar' : 'Star'} ${esc(x.name)}" title="${fav ? 'Unstar' : 'Star this to highlight it and keep it first'}">${fav ? '★' : '☆'}</button>${btn}</span>`;
  }
  // ----- Play tab: Classes & Features card (each class feature with its rules text; one with tracked uses can be used here)
  // The resource that tracks a feature's uses: the same name once "(3/day)", "(Su)" and the like are taken off
  const baseName = n => String(n || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  // (Hero Lab may put the class in front: "Paladin Channel Positive Energy 7d6 (15/day, DC 25)"; at-will abilities have no uses to count)
  const atWill = r => /\b(at will|constant)\b/i.test(r.name || '') || String(r.max) === '0';
  function featureResource(f) {
    const b = baseName(f.name);
    if (b.length < 4) return -1;
    const classes = App.d.classes.filter(c => c.name).map(c => c.name.toLowerCase().replace(/\s*\(.*\)$/, ''));
    const strip = s => { const c = classes.find(x => s.startsWith(x + ' ')); return c ? s.slice(c.length + 1) : s; };
    return App.ch.resources.findIndex(r => {
      if (atWill(r)) return false;
      const rb = strip(baseName(r.name));
      return rb.length >= 4 && (rb === b || rb.startsWith(b + ' ') || b.startsWith(rb + ' '));
    });
  }
  // The effect a class feature switches on (Smite Evil, Rage, Vindicator's Shield), matched by name or by the class table's name
  function featureEffect(f) {
    const m = /^(?:class|arch):[^:]*:(.+)$/.exec(f.src || '');
    const keys = [baseName(f.name), m ? m[1].toLowerCase() : ''].filter(k => k.length >= 4);
    return App.ch.effects.findIndex(e => {
      const eb = baseName(e.name);
      if (eb.length < 4 || /^import adjustments/.test(eb)) return false;
      return keys.some(k => eb === k || k.startsWith(eb + ' ') || eb.startsWith(k + ' '));
    });
  }
  // ----- Rules for a feature (js/rules.js): uses counter, what Use rolls, uses of another ability it spends, switch-on bonuses
  const lcs = s => String(s || '').toLowerCase().trim();
  const featList = list => (list === 'mythic' ? App.ch.mythic.abilities : App.ch[list] || []);
  // The rules' bonuses for a mythic ability you add: always-on ones on, switch-on ones off
  function mythicRuleBonuses(name) {
    const e = window.PF_RULES && window.PF_RULES.loaded() ? window.PF_RULES.find({ name, kind: 'mythic' }) : null;
    return e ? (e.r.bonuses || []).filter(b => b.target !== 'note').map(b => Object.assign({ label: '', skill: '', weapon: '', text: '' }, b, { value: typeof b.value === 'string' ? b.value.replace(/\bcls\b/g, 'tier') : b.value, active: !b.situational })) : [];
  }
  function charClassSlugs() { return App.d.classes.filter(c => c.name && c.level).map(c => E.classSlug(c.name)); }
  function ruleFor(f, list) {
    const R = window.PF_RULES;
    if (!R || !R.loaded() || !f) return null;
    const name = list === 'racialFeatures' ? raceFeatureLabel(f) : featureLabel(f.name);
    const q = { name, classes: charClassSlugs(), archetypes: App.ch.classes.flatMap(c => c.archetypes || []) };
    const parts = String(f.src || '').split(':');
    if (list === 'feats') q.kind = 'feat';
    else if (list === 'mythic') q.kind = 'mythic';
    else if (list === 'racialFeatures') { q.kind = 'race'; q.owner = App.ch.info.race; }
    else if (parts[0] === 'class') { q.kind = 'class'; q.owner = parts[1]; q.cls = E.classSlug(parts[1]); }
    else if (parts[0] === 'arch') { q.kind = 'archetype'; q.owner = parts[1]; }
    else if (parts[0] === 'choice' && parts.length >= 4) { q.kind = 'choice-power'; q.owner = `${parts[2]} (${parts[1]})`; q.name = name.replace(/\s*\([^)]*\)\s*$/, ''); }
    else if (parts[0] === 'choice') { q.kind = 'choice'; q.owner = parts[1]; }
    const e = R.find(q);
    if (!e) return null;
    // The class level the formulas use: the class that grants it (mythic: tier)
    const have = new Set(q.classes);
    const cls = e.k === 'mythic' ? 'tier' : (e.c && have.has(e.c)) ? e.c : (q.cls && have.has(q.cls)) ? q.cls : (e.c || 'level');
    return { e, r: e.r, uid: R.uid(e), cls };
  }
  function ruleEval(expr, cls) {
    if (typeof expr === 'number') return expr;
    const v = E.evalBonus(String(expr).replace(/\bcls\b/g, cls || 'level'), App.d.formulaVars);
    return typeof v === 'number' && isFinite(v) ? v : null;
  }
  function ruleMax(rr) {
    const u = rr.r.uses;
    let m = ruleEval(u.max, rr.cls);
    if (m === null) return null;
    for (const [feat, per] of u.extra || []) m += per * App.ch.feats.filter(x => lcs(x.name).startsWith(lcs(feat))).length;
    return Math.max(0, Math.floor(m));
  }
  const ruleUsed = rr => Math.max(0, +((App.ch.featureUses || {})[rr.uid]) || 0);
  function ruleSpend(rr, n) {
    App.ch.featureUses = App.ch.featureUses || {};
    App.ch.featureUses[rr.uid] = Math.max(0, ruleUsed(rr) + n);
  }
  // A counter for a feature: a resource with its name (imports), else the rules' uses counter
  function featureCounter(f, list) {
    const name = list === 'racialFeatures' ? raceFeatureLabel(f) : f.name;
    const r = featureResource({ name });
    if (r >= 0) return { res: App.ch.resources[r], r, rr: ruleFor(f, list) };
    const rr = ruleFor(f, list);
    if (rr && rr.r.uses) { const max = ruleMax(rr); if (max !== null) return { rr, max, left: Math.max(0, max - ruleUsed(rr)) }; }
    return rr ? { rr } : null;
  }
  // "cost": the uses of another ability this one spends (paladin channel: 2 lay on hands; vindicator's shield: 1 channel)
  function spendCost(rr) {
    const c = rr && rr.r.cost;
    if (!c) return '';
    const k = window.PF_RULES.key(c.from);
    const lists = [['classFeatures', App.ch.classFeatures], ['racialFeatures', App.ch.racialFeatures || []], ['feats', App.ch.feats]];
    for (const [list, arr] of lists) for (const f of arr) {
      const nm = list === 'racialFeatures' ? raceFeatureLabel(f) : f.name;
      if (window.PF_RULES.key(nm) !== k) continue;
      const fc = featureCounter(f, list);
      if (fc && fc.res && /^\d+$/.test(String(fc.res.uses))) { const u = +fc.res.uses; if (u < c.n) return `not enough ${c.from} left (${u})`; fc.res.uses = u - c.n; return `spent ${c.n} ${c.from} (${u - c.n} left)`; }
      if (fc && fc.rr && fc.max !== undefined) { if (fc.left < c.n) return `not enough ${c.from} left (${fc.left})`; ruleSpend(fc.rr, c.n); return `spent ${c.n} ${c.from} (${fc.left - c.n} left)`; }
    }
    return `spends ${c.n} use${c.n === 1 ? '' : 's'} of ${c.from}`;
  }
  // A class feature whose effect carries its bonuses (Rage, Smite Evil...) doesn't also keep switch-on copies of them,
  // which could be switched on twice
  function dropEffectDupes(ch) {
    const effs = (ch.effects || []).filter(e => !/^import adjustments/i.test(e.name || '')).map(e => baseName(e.name)).filter(k => k.length >= 4);
    for (const f of ch.classFeatures || []) {
      if (!(f.bonuses || []).some(b => b.situational)) continue;
      const m = /^(?:class|arch):[^:]*:(.+)$/.exec(f.src || '');
      const keys = [baseName(f.name), m ? m[1].toLowerCase() : ''].filter(k => k.length >= 4);
      if (effs.some(eb => keys.some(k => eb === k || k.startsWith(eb + ' ') || eb.startsWith(k + ' ')))) f.bonuses = f.bonuses.filter(b => !b.situational);
    }
  }
  // ----- Full rules text: descriptions saved before the rules data kept them whole end in "…". The full text replaces one
  // only when it starts with exactly the same words, so text you edited is never touched.
  function fullerText(old, full) {
    const o = String(old || ''), f = String(full || '');
    if (!o.endsWith('…') || f.length <= o.length) return null;
    return f.startsWith(o.slice(0, -1).trimEnd()) ? f : null;
  }
  function fullerInto(x, full) {
    const f = fullerText(x.text, full);
    if (!f) return false;
    const was = x.srcHash !== undefined && x.srcHash === textHash(x.text);
    x.text = f;
    if (was) x.srcHash = textHash(f);
    return true;
  }
  // Feats, traits and magic items: look the name up in the rules data that's loaded and try each of its texts
  function upgradeCutTexts() {
    const ch = App.ch;
    if (!SRD || !ch) return;
    let n = 0;
    const tryFrom = (x, kind, name, field = 'text', prefix = '') => {
      if (!String(x[field] || '').endsWith('…') || !SRD.loaded(kind)) return;
      const it = SRD.find(kind, name);
      if (!it) return;
      for (const v of Object.values(it)) {
        if (typeof v !== 'string') continue;
        const f = fullerText(String(x[field]).slice(prefix.length), v);
        if (f) { x[field] = prefix + f; n++; return; }
      }
    };
    ch.feats.forEach(f => tryFrom(f, 'feats', f.name));
    ch.traits.forEach(t => { const m = /^([^:]+):\s*/.exec(t.text || ''); if (m) tryFrom(t, 'traits', m[1], 'text', m[0]); });
    (ch.slots || []).forEach(s => tryFrom(s, 'items', s.item));
    (ch.miscItems || []).forEach(x => tryFrom(x, 'items', x.name));
    if (n) scheduleSave();
  }
  // Hero Lab's placeholder for an unchosen option: "Vindicator's Sacred Shield +7 (- Custom / magic armor -)"
  const featureLabel = n => String(n || '').replace(/\s*\(-[^)]*-\)/g, '').trim();
  // Class features the Play tab already shows another way are left off the card automatically: a "pick N" summary
  // ("Arcanist exploit (×6)"), a feature whose picks are listed one by one (Greater exploits, Domains, Greatwork), and
  // cantrips, orisons or knacks when there's a Spells card. featurePlayReason() gives why ('' = shown); the ▶ button on
  // the Character tab sets f.play to show or hide a feature by hand.
  function featurePlayReason() {
    const ch = App.ch, d = App.d;
    const sing = t => String(t || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().replace(/(ies)$/, 'y').replace(/([^s])s$/, '$1');
    const picks = ch.classFeatures.filter(f => /^choice:/.test(f.src || ''));
    const groups = new Set(picks.map(f => sing(f.src.split(':')[1])).concat(ch.classes.flatMap(c => (c.choices || []).map(x => sing(x.g)))).filter(Boolean));
    const spells = !!(d.spells.data || ch.spellcasting.levels.some(l => l.spells.length));
    // "Immune to fear" notes on Aura of Courage, Aura of Resolve, Divine Health...
    const immune = ch.classFeatures.flatMap(o => (o.bonuses || []).filter(b => b.target === 'note' && /immune to/i.test(b.text || '')).map(b => [o, String(b.text).toLowerCase()]));
    return f => {
      if (/^choice:/.test(f.src || '')) return '';
      const im = /^immunity to (\w+)/i.exec(f.name || '');
      if (im) { const by = immune.find(([o, t]) => o !== f && t.includes('immune to ' + im[1].toLowerCase().slice(0, 5))); if (by) return `the immunity is part of ${featureLabel(by[0].name)}`; }
      if (picks.length && /\(\s*[x×]\s*\d+\s*\)/i.test(f.name)) return 'it only counts your picks, which are listed one by one';
      const m = /^class:[^:]*:(.+)$/.exec(f.src || ''), key = sing(m ? m[1] : f.name);
      if (m && [...groups].some(g => key === g || key.endsWith(' ' + g))) return 'your picks for it are listed one by one';
      if (spells && /^(cantrip|orison|knack|0-level spell)$/.test(key)) return 'they are on the Spells card';
      return '';
    };
  }
  function featureShownTest() {
    const why = featurePlayReason();
    return f => (typeof f.play === 'boolean' ? f.play : !why(f));
  }
  // A racial feature's name for the Play tab: spreadsheet imports often name every feature after the race ("Human")
  // or leave it blank, with the feature in the text, so those use the start of the text
  function raceFeatureLabel(x) {
    const nm = String(x.name || '').trim(), race = String(App.ch.info.race || '').trim().toLowerCase();
    if (nm && nm.toLowerCase() !== race) return nm;
    const t = String(x.text || '').trim().split(/[;\n]|\.\s/)[0].trim();
    return t.length > 60 ? t.slice(0, 57) + '…' : t;
  }
  // Racial features already counted in your numbers (ability scores, size, speed, skill ranks, bonus feat, languages)
  // are left off the Play tab automatically; ▶ on the Race tab shows or hides any of them by hand
  function racePlayReason() {
    return x => {
      const s = (raceFeatureLabel(x) + ' ' + String(x.text || '').split(/[;\n]/)[0]).toLowerCase();
      if (!raceFeatureLabel(x)) return 'it has no name or text';
      if (/ability score|^\+2 to (any|one)|\bmedium( size)?\b|\bsmall( size)?\b|base speed|normal speed|slow speed|^skilled\b|skill rank|^bonus feat\b|^languages?\b|bonus languages/.test(s)) return 'it is already counted in your numbers (abilities, size, speed, skill ranks, feats or languages)';
      return '';
    };
  }
  function raceShownTest() { const why = racePlayReason(); return x => (typeof x.play === 'boolean' ? x.play : !why(x)); }
  function playFeaturesCard() {
    const ch = App.ch, d = App.d;
    const classes = d.classes.map((c, i) => [c, (ch.classes[i] && ch.classes[i].archetypes) || []]).filter(([c]) => c.data && c.level);
    const shown = featureShownTest(), raceShown = raceShownTest();
    // Class features and racial features in one list (racial ones are tagged "race")
    const feats = ch.classFeatures.map((f, i) => ({ f, i, list: 'classFeatures', label: featureLabel(f.name), r: featureResource(f), e: featureEffect(f) })).filter(x => x.f.name && shown(x.f))
      // Feats with uses per day (Stunning Fist...) join the list, tagged "feat"
      .concat(ch.feats.map((f, i) => ({ f, i, list: 'feats', label: f.name, feat: true, r: -1 })).filter(x => { if (!x.f.name || x.f.play === false) return false; const rr = ruleFor(x.f, 'feats'); return !!(rr && (rr.r.uses || rr.r.roll)); }))
      .concat((ch.racialFeatures || []).map((f, i) => ({ f, i, list: 'racialFeatures', label: raceFeatureLabel(f), race: true })).filter(x => x.label && raceShown(x.f)).map(x => Object.assign(x, { r: featureResource({ name: x.label }) })));
    if (!classes.length && !feats.length) return '';
    // Starred features first, each group A to Z
    const az = (a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true });
    const sorted = feats.filter(x => x.f.fav).sort(az).concat(feats.filter(x => !x.f.fav).sort(az));
    const rows = sorted.map(({ f, i, r, e, list, label, race, feat }) => {
      const eff = e >= 0 && e !== undefined ? ch.effects[e] : null;
      const fc = featureCounter(f, list), rr = fc && fc.rr;
      // ...or its own switch-on bonuses (stigmata, bane, inspire courage, favored enemy...)
      // Switch-on bonuses, one switch per option (bonuses grouped by their condition: rage is one switch, mutagen or
      // stigmata one per choice). Bonuses the rules know but the feature doesn't have yet are added on the first click.
      const sitOf = arr => { const g = new Map(); (arr || []).forEach((b, j) => { if (!b || !b.situational || b.target === 'note') return; const k = String(b.text || '').trim(); if (!g.has(k)) g.set(k, []); g.get(k).push(j); }); return [...g]; };
      const chipLabel = (k, many, on) => (many ? (k.length > 26 ? k.slice(0, 24) + '…' : k || 'on') : (on ? 'on' : 'off'));
      const own = ['classFeatures', 'feats'].includes(list) ? sitOf(f.bonuses) : [];
      const ruleGroups = !eff && !own.length && rr ? sitOf(rr.r.bonuses) : [];
      const sw = eff ? null
        : own.length ? own.map(([k, js]) => { const paths = js.map(j => `${list}/${i}/bonuses/${j}`), on = js.some(j => f.bonuses[j].active !== false); return `<button class="chip sit${on ? ' on' : ''}" data-action="toggle-situational" data-paths="${esc(paths.join('|'))}" aria-pressed="${on}" title="${esc(k || 'Switch its bonus on while it applies')}. Click to switch ${on ? 'off' : 'on'}.">${esc(chipLabel(k, own.length > 1, on))}</button>`; }).join('')
        : ruleGroups.length ? ruleGroups.map(([k], gi) => `<button class="chip sit" data-action="rule-switch" data-list="${list}" data-i="${i}" data-group="${gi}" title="${esc(k || 'Switch its bonus on while it applies')}. Click to switch on.">${esc(chipLabel(k, ruleGroups.length > 1, false))}</button>`).join('')
        : '';
      const swHtml = sw !== null ? sw : `<label class="chip${eff.active ? ' on' : ''}" title="Switches the ${esc(eff.name)} effect on or off (also on the Play tab's Buffs & Conditions card and the Buffs tab)"><input type="checkbox" data-bind="effects/${e}/active" data-type="bool" data-rerender${eff.active ? ' checked' : ''}>${eff.active ? 'on' : 'off'}</label>`;
      const res = fc && fc.res ? fc.res : null, short = shortRules(f.text);
      if (res) r = fc.r;
      const uses = res ? (res.uses === '' || res.uses === undefined ? 0 : res.uses) : null;
      const auto = !res && fc && fc.max !== undefined;
      const empty = (res && /^\d+$/.test(String(uses)) && +uses <= 0) || (auto && fc.left <= 0);
      const unit = rr && rr.r.uses && rr.r.uses.unit && rr.r.uses.unit !== 'uses' ? ` <span class="sub">${esc(rr.r.uses.unit)}</span>` : '';
      const leftHtml = !auto ? '' : fc.max > 20 ? `<input type="number" class="n fu-left" min="0" max="${fc.max}" step="1" value="${fc.left}" data-uid="${esc(rr.uid)}" data-max="${fc.max}" aria-label="${esc(f.name)}: how many left" title="Type how many are left (or use − and +)">` : `<strong>${fc.left}</strong>`;
      const autoCounter = auto ? `<span class="counter"><button class="btn small" data-action="fu-bump" data-uid="${esc(rr.uid)}" data-max="${fc.max}" data-d="1" aria-label="Use one">−</button>${leftHtml}<span class="muted">/ ${fc.max}</span><button class="btn small" data-action="fu-bump" data-uid="${esc(rr.uid)}" data-max="${fc.max}" data-d="-1" aria-label="Get one back">+</button>${unit}</span>` : '';
      const canUse = !!(res || auto || (rr && (rr.r.roll || rr.r.cost || rr.r.dc !== undefined)));
      const counter = res ? `<span class="counter"><button class="btn small" data-action="bump" data-path="resources/${r}/uses" data-d="-1" aria-label="Use one">−</button><strong>${esc(uses)}</strong>${res.max !== '' && res.max !== undefined && res.max !== null ? `<span class="muted">/ ${esc(res.max)}</span>` : ''}<button class="btn small" data-action="bump" data-path="resources/${r}/uses" data-d="1" aria-label="Add one">+</button></span>` : '';
      const fav = !!f.fav;
      return `<div class="play-res play-feat${fav ? ' fav' : ''}">
        <span class="res-name"${short ? ` title="${esc(short)}"` : ''}><button class="star-btn${fav ? ' on' : ''}" data-action="toggle-fav" data-path="${list}/${i}" aria-pressed="${fav}" title="${fav ? 'Unstar' : 'Star this to highlight it and keep it at the top'}">${fav ? '★' : '☆'}</button>${esc(label)}${race ? ' <span class="sub">race</span>' : feat ? ' <span class="sub">feat</span>' : ''}</span>
        <span class="inline sw-row">${swHtml}${counter}${autoCounter}<button class="btn small${canUse ? '' : ' ghost'}" data-action="feature-use" data-list="${list}" data-i="${i}"${empty ? ' disabled' : ''} title="${canUse ? 'Use it: takes a use, rolls its dice and posts what it does' : 'Post what it does'} (Shift-click: private)">${canUse ? 'Use' : 'Show'}</button></span></div>`;
    }).join('');
    const classLine = (ch.info.race ? [`<strong>${esc(ch.info.race)}</strong>`] : []).concat(classes.map(([c, a]) => `<strong>${esc(c.name)} ${esc(c.level)}</strong>${a.length ? ` <span class="sub">${esc(a.join(', '))}</span>` : ''}`)).join(' · ');
    return card('Classes & Features', `${classLine ? `<div class="small" style="margin-bottom:6px">${classLine}</div>` : ''}
      ${rows || '<p class="small muted">No class or racial features yet. Add them on the Character and Race tabs.</p>'}`,
      { tools: `<button class="btn small ghost" data-action="tab" data-tab="character">Edit</button>` });
  }
  function playMythicCard() {
    const my = App.ch.mythic, dm = App.d.mythic;
    if (!my || !dm || !dm.tier) return '';
    const n = dm.powerMax, used = Math.min(n, Math.max(0, +my.powerUsed || 0)), left = dm.powerLeft;
    const pips = `<span class="slot-pips">${Array.from({ length: Math.min(n, 30) }, (_, k) => `<button class="pip${k < used ? ' used' : ''}" data-action="mythic-pip" data-k="${k}" aria-label="Mythic power ${k + 1}${k < used ? ' (used)' : ''}"></button>`).join('')}</span>`;
    // Mythic power and surge themselves are the counter and button above
    const rows = my.abilities.map((x, i) => ({ x, i })).filter(({ x }) => x.name && !/^base:(Mythic Power|Surge)$/.test(x.src || '') && !/^(mythic power|surge)\b/i.test(x.name));
    const list = rows.map(({ x, i }) => {
      const cost = mythicCost(x), short = shortRules(x.text);
      // From the rules: a uses counter (divine source...), dice or a DC for Use, and switch-on bonuses (one switch per option)
      const rr = ruleFor(x, 'mythic');
      const max = rr && rr.r.uses ? ruleMax(rr) : null, ul = max !== null ? Math.max(0, max - ruleUsed(rr)) : null;
      const counter = max !== null ? `<span class="counter"><button class="btn small" data-action="fu-bump" data-uid="${esc(rr.uid)}" data-max="${max}" data-d="1" aria-label="Use one">−</button><strong>${ul}</strong><span class="muted">/ ${max}</span><button class="btn small" data-action="fu-bump" data-uid="${esc(rr.uid)}" data-max="${max}" data-d="-1" aria-label="Get one back">+</button></span>` : '';
      const groups = new Map();
      (x.bonuses || []).forEach((b, j) => { if (b && b.situational && b.target !== 'note') { const k = String(b.text || '').trim(); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(j); } });
      const ruleGroups = !groups.size && rr ? [...new Set((rr.r.bonuses || []).filter(b => b.situational && b.target !== 'note').map(b => String(b.text || '').trim()))] : [];
      const lab = (k, many, on) => (many ? (k.length > 26 ? k.slice(0, 24) + '…' : k || 'on') : (on ? 'on' : 'off'));
      const sw = groups.size ? [...groups].map(([k, js]) => { const on = js.some(j => x.bonuses[j].active !== false); return `<button class="chip sit${on ? ' on' : ''}" data-action="toggle-situational" data-paths="${esc(js.map(j => `mythic/abilities/${i}/bonuses/${j}`).join('|'))}" aria-pressed="${on}" title="${esc(k || 'Switch its bonus on while it applies')}">${esc(lab(k, groups.size > 1, on))}</button>`; }).join('')
        : ruleGroups.map((k, gi) => `<button class="chip sit" data-action="rule-switch" data-list="mythic" data-i="${i}" data-group="${gi}" title="${esc(k || 'Switch its bonus on while it applies')}">${esc(lab(k, ruleGroups.length > 1, false))}</button>`).join('');
      const useIt = cost || max !== null || (rr && (rr.r.roll || rr.r.dc !== undefined));
      return `<div class="play-res play-feat"><span class="res-name"${short ? ` title="${esc(short)}"` : ''}>${esc(x.name)}${cost ? ` <span class="sub">${cost} power</span>` : ''}</span>
        <span class="inline sw-row">${sw}${counter}<button class="btn small${useIt ? '' : ' ghost'}" data-action="mythic-use" data-i="${i}"${cost > left || ul === 0 ? ' disabled' : ''} title="${cost ? `Spend ${cost} mythic power and post what it does` : 'Post what it does'} (Shift-click: private)">${useIt ? 'Use' : 'Show'}</button></span></div>`;
    }).join('');
    return card(`Mythic · ${my.path || 'Mythic'} ${dm.tier}`, `<div class="inline"><span class="small">Mythic power <strong>${left}</strong> / ${n}</span>${pips}</div>
      <div class="inline" style="margin:6px 0 4px"><button class="btn small primary" data-action="mythic-surge"${left < 1 ? ' disabled' : ''} title="Spend 1 mythic power and roll your surge die, to add to a d20 roll you just made (Shift-click: private)">Surge +${esc(dm.surge)}</button>
        <span class="small muted">Click a dot to mark power used or regained; Rest refills it.</span></div>
      ${list || '<p class="small muted">No mythic abilities yet. Add them on the Character tab.</p>'}`,
      { tools: `<button class="btn small ghost" data-action="tab" data-tab="character">Edit</button>` });
  }

  // ----- What makes a number: hover or click a Play tile (AC, Touch, CMD, saves...) to see its parts and sources
  const SRC_NAMES = { mythic: 'mythic', race: 'race', trait: 'trait', feat: 'feat', feature: 'class feature', worn: 'worn item', misc: 'magic item', effect: 'buff', toggle: 'toggle', item: 'magic item', condition: 'condition', situation: 'attack option', familiar: 'familiar', gear: 'gear' };
  // The named bonuses behind one key (ac, nat, fort...), with the ones that don't stack marked
  function sourcesOf(key, typeFilter, rows) {
    const legacy = t => (t !== 'Deflect/Enhance/Resist' ? t : key === 'ac' ? 'Deflection' : ['fort', 'ref', 'will'].includes(key) ? 'Resistance' : 'Enhancement');
    const list = (rows || App.d.rows || []).filter(r => r.v && E.isNum(r.v[key])).map(r => ({ name: r.name, src: r.src, type: legacy(r.type || 'Untyped (stacks)'), v: E.n(r.v[key]) }))
      .filter(x => x.v !== 0 && (!typeFilter || typeFilter(x.type)));
    // Same-type bonuses that don't stack: only the highest counts
    for (const t of new Set(list.map(x => x.type))) {
      if (M.STACKING_TYPES.includes(t)) continue;
      const pos = list.filter(x => x.type === t && x.v > 0);
      const best = pos.reduce((a, x) => (x.v > a.v ? x : a), pos[0]);
      pos.forEach(x => { if (x !== best) x.off = true; });
    }
    return list;
  }
  // A companion's numbers (keys like "c0:ac"), following companion.js
  function explainComp(ci, key) {
    const c = App.ch.companions[ci], dc = App.d.companions[ci];
    if (!c || !dc) return null;
    const p = dc.ac.parts, rows = dc.rows || [], who = c.name || c.species || c.kind, sg = x => (x >= 0 ? '+' : '') + x;
    const src = (k, f) => sourcesOf(k, f, rows);
    const T = k => E.stack(rows, k);
    const line = (label, value, note, sources) => ({ label, value, note: note || '', sources: sources || [] });
    const DEFL = t => t === 'Deflection', DODGE = t => t === 'Dodge (stacks)', OTHER = t => !['Armor', 'Deflection', 'Dodge (stacks)'].includes(t);
    const dexNote = dc.loseDex ? 'loses its Dex bonus (a condition)' : '';
    const natNote = [E.n(c.natural) ? `creature ${sg(E.n(c.natural))}` : '', dc.natBonus ? `${c.kind.toLowerCase()} bonus ${sg(dc.natBonus)}` : ''].filter(Boolean).join(', ');
    const acLines = which => {
      const L = [line('Base', 10)];
      if (which !== 'touch' && p.armor) L.push(line('Armor', p.armor, E.n(c.armor) ? `armor field ${sg(E.n(c.armor))}` : '', src('ac', t => t === 'Armor')));
      const dex = which === 'flat' ? Math.min(0, p.dex) : p.dex;
      L.push(line('Dex', dex, which === 'flat' && p.dex > 0 ? 'no Dex bonus when flat-footed' : dexNote));
      if (p.size) L.push(line('Size', p.size, dc.size.name));
      if (which !== 'touch' && p.natural) L.push(line('Natural armor', p.natural, natNote, src('nat')));
      if (p.deflect) L.push(line('Deflection', p.deflect, '', src('ac', DEFL)));
      const dodge = which === 'flat' ? Math.min(0, p.dodge) : p.dodge;
      if (dodge || (p.dodge && which === 'flat')) L.push(line('Dodge', dodge, which === 'flat' && p.dodge > 0 ? 'no dodge bonus when flat-footed' : '', src('ac', DODGE)));
      if (p.misc) L.push(line('Misc', p.misc, 'Companion tab'));
      if (p.temp) L.push(line('Other bonuses', p.temp, '', src('ac', OTHER)));
      return L;
    };
    switch (key) {
      case 'ac': return { title: `${who}: Armor Class`, total: dc.ac.total, lines: acLines('ac') };
      case 'touch': return { title: `${who}: Touch AC`, total: dc.ac.touch, lines: acLines('touch'), foot: 'Touch attacks ignore armor and natural armor.' };
      case 'flat': return { title: `${who}: Flat-footed AC`, total: dc.ac.flat, lines: acLines('flat'), foot: 'Flat-footed: no Dex or dodge bonus (penalties still count).' };
      case 'cmd': {
        const L = [line('Base', 10), line('BAB', dc.bab), line('Str', dc.mods.str), line('Dex', p.dex, dexNote)];
        if (dc.size.cmb) L.push(line('Size', dc.size.cmb, dc.size.name));
        if (p.deflect) L.push(line('Deflection', p.deflect, '', src('ac', DEFL)));
        if (p.dodge) L.push(line('Dodge', p.dodge, '', src('ac', DODGE)));
        if (p.temp) L.push(line('Other AC bonuses', p.temp, '', src('ac', OTHER)));
        if (T('cmd')) L.push(line('CMD bonuses', T('cmd'), '', src('cmd')));
        return { title: `${who}: CMD`, total: dc.cmd, lines: L };
      }
      case 'cmb': {
        const L = [line('BAB', dc.bab), line('Str', dc.mods.str)];
        if (dc.size.cmb) L.push(line('Size', dc.size.cmb, dc.size.name));
        if (T('mAtk')) L.push(line('Melee attack bonuses', T('mAtk'), '', src('mAtk')));
        if (T('cmb')) L.push(line('CMB bonuses', T('cmb'), '', src('cmb')));
        return { title: `${who}: CMB`, total: dc.cmb, lines: L };
      }
      case 'init': {
        const L = [line('Dex', dc.mods.dex)];
        if (E.n(c.initMisc)) L.push(line('Misc', E.n(c.initMisc), 'Companion tab'));
        const rest = dc.init - dc.mods.dex - E.n(c.initMisc);
        if (rest) {
          const fromText = rows.filter(r => /initiative/i.test(r.text || '') && E.firstNumber(r.text)).map(r => ({ name: r.name, src: r.src, type: r.type || '', v: E.firstNumber(r.text) }));
          L.push(line('Bonuses', rest, '', src('init').concat(fromText)));
        }
        return { title: `${who}: Initiative`, total: dc.init, lines: L };
      }
      case 'fort': case 'ref': case 'will': {
        const s = dc.saves[key], ab = { fort: 'Con', ref: 'Dex', will: 'Wis' }[key];
        const baseNote = c.kind === 'Familiar' ? 'its own or yours, whichever is better' : c.kind === 'Other' ? `${dc.hd} HD` : `${c.kind} table, ${dc.hd} HD`;
        const L = [line('Base', s.base, baseNote), line(ab, s.ability)];
        if (s.misc) L.push(line('Misc', s.misc, 'Companion tab'));
        if (s.bonus) L.push(line('Bonuses', s.bonus, '', src(key)));
        return { title: `${who}: ${{ fort: 'Fortitude', ref: 'Reflex', will: 'Will' }[key]} save`, total: s.total, lines: L };
      }
    }
    return null;
  }
  // A weapon's attack ("watk:2") or damage ("wdmg:2"): its formula split into parts (BAB, Str or Dex, size, the melee or
  // ranged bonuses of your buffs), then the weapon's own (enhancement or masterwork, Weapon Focus and other bonuses that
  // name it, misc), as the engine adds them up
  const WEAPON_TERMS = { bab: 'BAB', str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha', sizeAtk: 'Size', sizeCmb: 'Size',
    tMeleeAttack: ['Melee attack bonuses', 'mAtk'], tRangedAttack: ['Ranged attack bonuses', 'rAtk'], tMeleeDamage: ['Melee damage bonuses', 'mDmg'],
    tRangedDamage: ['Ranged damage bonuses', 'rDmg'], tOHDamage: ['Off-hand damage bonuses', 'ohDmg'], t2HDamage: ['Two-handed damage bonuses', 'thDmg'],
    twf: ['Two-weapon fighting', 'twf'], cl: 'Caster level', castMod: 'Casting ability', level: 'Character level', class1Level: 'First class level',
    class1Bab: 'First class BAB', monkLevel: 'Monk level', monkBab: 'Monk BAB' };
  function formulaTerms(expr, v) {
    const out = [];
    let depth = 0, cur = '', sign = 1;
    const push = () => {
      const t = cur.trim();
      if (t) {
        const m = /^v\.(\w+)$/.exec(t), def = m ? WEAPON_TERMS[m[1]] : null;
        const value = E.evalExpr(t, v);
        const label = Array.isArray(def) ? def[0] : def || t.replace(/FL\(|\)/g, '').replace(/v\.(\w+)/g, (x, k) => { const d2 = WEAPON_TERMS[k]; return Array.isArray(d2) ? d2[0] : d2 || k; }).replace(/\*/g, ' ×').replace(/\//g, ' ÷ ');
        if (value !== null) out.push({ label, value: sign * value, key: Array.isArray(def) ? def[1] : null });
      }
      cur = '';
    };
    for (const ch2 of String(expr || '')) {
      if (ch2 === '(') depth++;
      if (ch2 === ')') depth--;
      if (depth === 0 && (ch2 === '+' || ch2 === '-') && cur.trim()) { push(); sign = ch2 === '-' ? -1 : 1; continue; }
      cur += ch2;
    }
    push();
    return out;
  }
  function explainWeapon(kind, i) {
    const d = App.d, w = App.ch.weapons[i], dw = d.weapons[i];
    if (!w || !dw || !dw.valid) return null;
    const cat = D.attackCategories.find(c => c.name === w.category);
    const opt = cat && (cat.options.find(o => o.label === w.formula) || (App.ch.customAttackOptions || []).find(o => o.category === w.category && o.label === w.formula));
    if (!opt) return null;
    const v = d.attackVars, line = (label, value, note, sources) => ({ label, value, note: note || '', sources: sources || [] });
    const mine = (d.rows || []).filter(r => r.weapon && String(w.name || '').toLowerCase().includes(r.weapon.toLowerCase()));
    const enh = dw.enh || 0, mwk = (w.enh === 'Masterwork' || w.enh === 'Mwk') && !enh;
    const L = [];
    const formulaNote = opt.label.replace(/^.*\(([^)]+)\)\s*$/, '$1');
    if (kind === 'atk') {
      for (const t of formulaTerms(opt.atk, v)) if (t.value || t.label === 'BAB') L.push(line(t.label, t.value, '', t.key ? sourcesOf(t.key) : []));
      if (mwk) L.push(line('Masterwork', 1));
      if (enh) L.push(line('Enhancement', enh, dw.boost ? `with ${dw.boost}` : ''));
      const wa = E.stack(mine, 'wAtk');
      if (wa) L.push(line(`Bonuses for ${w.name}`, wa, 'Weapon Focus and others that name this weapon', sourcesOf('wAtk', null, mine)));
      if (E.n(w.mAtk)) L.push(line('Misc', E.n(w.mAtk), 'Combat tab'));
      const T = d.effectTotals, first = /^Ranged/.test(cat.name) ? T.r1st : (/^(Melee|Combat Maneuver|Single|Other)/.test(cat.name) ? T.m1st : 0);
      if (first) L.push(line('First attack', first, 'only the first attack', sourcesOf(/^Ranged/.test(cat.name) ? 'r1st' : 'm1st')));
      const extra = dw.attacks.length > 1 ? `Attacks: ${dw.attackText} (extra attacks at the full bonus, then −5 each iterative)` : '';
      return { title: `${w.name || 'Weapon'}: attack`, total: dw.attackText, lines: L, foot: [formulaNote ? `Formula: ${opt.label}` : '', extra].filter(Boolean).join(' · ') };
    }
    if (dw.damageOverride) return { title: `${w.name || 'Weapon'}: damage`, total: dw.damageText, lines: [line('Damage typed in', null, dw.damageOverride)], foot: 'Set by hand on the Combat tab.' };
    if (w.dice) L.push(line('Weapon dice', null, w.dice));
    for (const t of formulaTerms(opt.dmg, v)) if (t.value) L.push(line(t.label, t.value, '', t.key ? sourcesOf(t.key) : []));
    if (enh) L.push(line('Enhancement', enh, dw.boost ? `with ${dw.boost}` : ''));
    const wd = E.stack(mine, 'wDmg');
    if (wd) L.push(line(`Bonuses for ${w.name}`, wd, 'Weapon Specialization and others that name this weapon', sourcesOf('wDmg', null, mine)));
    if (E.n(w.mDmg)) L.push(line('Misc', E.n(w.mDmg), 'Combat tab'));
    for (const x of dw.extra || []) L.push(line(x.from, null, `+${x.dice}${x.type ? ' ' + x.type : ''} on every hit`));
    for (const x of dw.critExtra || []) L.push(line(x.from, null, `on a critical hit: +${x.by}${x.type ? ' ' + x.type : ''}`));
    for (const x of dw.vs || []) L.push(line(x.from || 'Against some foes', null, `+${x.dice}${x.type ? ' ' + x.type : ''} against ${x.foe}`));
    const total = dw.damageBonus === null ? dw.damageText : `${w.dice ? w.dice + ' ' : ''}${dw.damageBonus >= 0 ? '+' : '−'}${Math.abs(dw.damageBonus)}`;
    return { title: `${w.name || 'Weapon'}: damage`, total, lines: L, foot: `Critical ${dw.crit || '20'}/${w.mult || 'x2'}${formulaNote ? ` · Formula: ${opt.label}` : ''}` };
  }
  function explainParts(key) {
    const cm = String(key).match(/^c(\d+):(.+)$/);
    if (cm) return explainComp(+cm[1], cm[2]);
    const wm = String(key).match(/^w(atk|dmg):(\d+)$/);
    if (wm) return explainWeapon(wm[1], +wm[2]);
    const d = App.d, ch = App.ch, p = d.ac.parts, sg = x => (x >= 0 ? '+' : '') + x;
    const DEFL = t => t === 'Deflection', DODGE = t => t === 'Dodge (stacks)', OTHER = t => !['Armor', 'Enhancement', 'Deflection', 'Dodge (stacks)'].includes(t);
    const line = (label, value, note, sources) => ({ label, value, note: note || '', sources: sources || [] });
    const dexNote = () => {
      if (d.loseDex) return 'you lose your Dex bonus (a condition)';
      if (d.armor.maxDex !== null && d.mods.dex > d.armor.maxDex) return `Dex ${sg(d.mods.dex)}, capped by armor or load (max Dex ${sg(d.armor.maxDex)})`;
      return '';
    };
    const armorName = [ch.armor.item || ch.armor.name].filter(Boolean).join('');
    const shieldName = ch.shield.item || ch.shield.name || '';
    const acLines = (which) => {
      const L = [line('Base', 10)];
      if (which !== 'touch') {
        if (p.armor) L.push(line('Armor', p.armor, armorName, sourcesOf('ac', t => t === 'Armor' || t === 'Enhancement')));
        if (p.shield) L.push(line('Shield', p.shield, shieldName));
      }
      const dex = which === 'flat' ? Math.min(0, p.dex) : p.dex;
      L.push(line('Dex', dex, which === 'flat' && p.dex > 0 ? 'no Dex bonus when flat-footed' : dexNote()));
      if (p.size) L.push(line('Size', p.size, d.size.name));
      if (which !== 'touch' && p.natural) L.push(line('Natural armor', p.natural, '', sourcesOf('nat')));
      if (p.deflect) L.push(line('Deflection', p.deflect, '', sourcesOf('ac', DEFL)));
      const dodge = which === 'flat' ? Math.min(0, p.dodge) : p.dodge;
      if (dodge || (p.dodge && which === 'flat')) L.push(line('Dodge', dodge, which === 'flat' && p.dodge > 0 ? 'no dodge bonus when flat-footed' : '', sourcesOf('ac', DODGE)));
      if (which === 'ac' && p.misc) L.push(line('Misc', p.misc, 'Character tab'));
      if (p.temp) L.push(line('Other bonuses', p.temp, '', sourcesOf('ac', OTHER)));
      return L;
    };
    const classList = d.classes.filter(c => c.name && c.level > 0);
    switch (key) {
      case 'ac': return { title: 'Armor Class', total: d.ac.total, lines: acLines('ac') };
      case 'touch': return { title: 'Touch AC', total: d.ac.touch, lines: acLines('touch'), foot: 'Touch attacks ignore armor, shield and natural armor.' };
      case 'flat': return { title: 'Flat-footed AC', total: d.ac.flat, lines: acLines('flat'), foot: 'Flat-footed: no Dex or dodge bonus (penalties still count).' };
      case 'cmd': {
        const L = [line('Base', 10), line('BAB', d.bab), line('Str', d.mods.str), line('Dex', p.dex, dexNote())];
        if (d.size.cmb) L.push(line('Size', d.size.cmb, d.size.name));
        if (p.deflect) L.push(line('Deflection', p.deflect, '', sourcesOf('ac', DEFL)));
        if (p.dodge) L.push(line('Dodge', p.dodge, '', sourcesOf('ac', DODGE)));
        if (p.temp) L.push(line('Other AC bonuses', p.temp, '', sourcesOf('ac', OTHER)));
        const cmdB = E.stack(d.rows, 'cmd');
        if (cmdB) L.push(line('CMD bonuses', cmdB, '', sourcesOf('cmd')));
        return { title: 'Combat Maneuver Defense', total: d.cmd, lines: L };
      }
      case 'cmb': {
        const L = [line('BAB', d.bab), line('Str', d.mods.str)];
        if (d.size.cmb) L.push(line('Size', d.size.cmb, d.size.name));
        if (d.effectTotals.mAtk) L.push(line('Melee attack bonuses', d.effectTotals.mAtk, '', sourcesOf('mAtk')));
        const cmbB = E.stack(d.rows, 'cmb');
        if (cmbB) L.push(line('CMB bonuses', cmbB, '', sourcesOf('cmb')));
        return { title: 'Combat Maneuver Bonus', total: d.cmb, lines: L };
      }
      case 'init': {
        const i = d.initiative, L = [line('Dex', i.dex)];
        if (i.misc) L.push(line('Misc', i.misc, 'Character tab'));
        if (i.temp) {
          const fromText = (d.rows || []).filter(r => /initiative/i.test(r.text || '') && E.firstNumber(r.text)).map(r => ({ name: r.name, src: r.src, type: r.type || '', v: E.firstNumber(r.text) }));
          L.push(line('Bonuses', i.temp, '', sourcesOf('init').concat(fromText)));
        }
        return { title: 'Initiative', total: i.total, lines: L };
      }
      case 'bab': return { title: 'Base Attack Bonus', total: d.bab, lines: classList.map(c => line(`${c.name} ${c.level}`, c.bab)) };
      case 'speed': {
        const sp = d.speed, base = E.n(ch.info.speeds.base), L = [line('Base speed', base, ch.info.race || '')];
        const fx = E.stack(d.rows, 'speed');
        if (fx) L.push(line('Speed bonuses', fx, '', sourcesOf('speed')));
        const mults = (d.rows || []).filter(r => r.v && typeof r.v.speed === 'string' && /^\s*x/i.test(r.v.speed)).map(r => `${r.name} ×${r.v.speed.replace(/^\s*x/i, '')}`);
        if (mults.length) L.push(line('Multiplied', null, mults.join(', ')));
        const cat = d.armor.loadCat;
        if (sp.overloaded) L.push(line('Overloaded', null, 'over your heavy load: 5 ft as a full-round action'));
        else if (['Medium', 'Heavy', 'Overloaded'].includes(cat) && sp.land < (base + fx)) L.push(line(`${cat} armor or load`, null, 'speed reduced (30 ft → 20, 20 → 15)'));
        return { title: 'Speed', total: sp.land + ' ft', lines: L, foot: `Charge ${sp.charge} ft · run ${sp.run} ft` };
      }
      case 'fort': case 'ref': case 'will': {
        const s = d.saves[key], ab = { fort: 'Con', ref: 'Dex', will: 'Wis' }[key];
        const L = [line('Base', s.base, classList.map(c => `${c.name} ${c.level}`).join(', ')), line(ab, s.ability)];
        if (s.resist) L.push(line('Resistance', s.resist, '', sourcesOf(key, t => t === 'Resistance')));
        if (s.misc) L.push(line('Misc', s.misc, 'Character tab'));
        if (s.temp) L.push(line('Other bonuses', s.temp, '', sourcesOf(key, t => t !== 'Resistance')));
        return { title: { fort: 'Fortitude', ref: 'Reflex', will: 'Will' }[key] + ' save', total: s.total, lines: L };
      }
    }
    return null;
  }
  function explainHtml(key) {
    const x = explainParts(key);
    if (!x) return '';
    const sg = v => (v >= 0 ? '+' : '') + v;
    const rows = x.lines.map(l => `<tr><td class="l">${esc(l.label)}${l.note ? `<div class="sub">${esc(l.note)}</div>` : ''}${l.sources.length ? `<ul class="explain-src">${l.sources.map(s2 => `<li class="${s2.off ? 'off' : ''}">${esc(s2.name)} <span class="muted">${esc(sg(s2.v))}${s2.type && s2.type !== 'Untyped (stacks)' ? ' ' + esc(s2.type.replace(' (stacks)', '').toLowerCase()) : ''}${SRC_NAMES[s2.src] ? ' · ' + SRC_NAMES[s2.src] : ''}${s2.off ? ' · doesn\'t stack' : ''}</span></li>`).join('')}</ul>` : ''}</td>
      <td>${l.value === null ? '' : (l.label === 'Base' || l.label === 'Base speed' ? esc(l.value) : esc(sg(l.value)))}</td></tr>`).join('');
    return `<div class="explain-head"><strong>${esc(x.title)}</strong><span class="explain-total">${esc(x.total)}</span></div><table class="explain-table">${rows}</table>${x.foot ? `<p class="small muted" style="margin:6px 0 0">${esc(x.foot)}</p>` : ''}`;
  }
  // One popover for the whole page. Resting the mouse on a number for 3 seconds shows it; a click on the ⓘ
  // (or the tile, or Enter) shows it at once and pins it until you click elsewhere.
  let explainPinned = null, explainTimer = null;
  const EXPLAIN_DELAY = 3000;
  const cancelExplainTimer = () => { clearTimeout(explainTimer); explainTimer = null; };
  function showExplain(el, pin) {
    const html = explainHtml(el.dataset.explain);
    if (!html) return;
    let pop = $('#explain-pop');
    if (!pop) { pop = document.createElement('div'); pop.id = 'explain-pop'; pop.className = 'explain-pop'; pop.setAttribute('role', 'dialog'); document.body.appendChild(pop); }
    pop.innerHTML = html;
    pop.hidden = false;
    const r = el.getBoundingClientRect(), w = Math.min(340, window.innerWidth - 16);
    pop.style.width = w + 'px';
    pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + window.scrollX + 'px';
    const below = r.bottom + 6 + pop.offsetHeight < window.innerHeight || r.top < pop.offsetHeight + 12;
    pop.style.top = (below ? r.bottom + 6 : r.top - pop.offsetHeight - 6) + window.scrollY + 'px';
    explainPinned = pin ? el.dataset.explain : explainPinned;
  }
  function hideExplain(force) {
    if (explainPinned && !force) return;
    explainPinned = null;
    const pop = $('#explain-pop');
    if (pop) pop.hidden = true;
  }
  document.addEventListener('mouseover', e => {
    const el = e.target.closest && e.target.closest('[data-explain]');
    if (!el || explainPinned || (e.relatedTarget && el.contains(e.relatedTarget))) return;
    cancelExplainTimer();
    explainTimer = setTimeout(() => { explainTimer = null; if (!explainPinned && el.isConnected && el.matches(':hover')) showExplain(el, false); }, EXPLAIN_DELAY);
  });
  document.addEventListener('mouseout', e => {
    const el = e.target.closest && e.target.closest('[data-explain]');
    if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) { cancelExplainTimer(); hideExplain(false); }
  });
  document.addEventListener('click', e => {
    const el = e.target.closest && e.target.closest('[data-explain]');
    // Clicking a roll button inside the tile still rolls; anywhere else on the tile pins the breakdown
    if (el && !e.target.closest('button')) { cancelExplainTimer(); if (explainPinned === el.dataset.explain) hideExplain(true); else showExplain(el, true); return; }
    if (!(e.target.closest && e.target.closest('#explain-pop'))) hideExplain(true);
  });
  document.addEventListener('keydown', e => {
    // Undo / redo, except while typing in a field (the field's own undo works there)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key) && !(e.target.closest && e.target.closest('input, textarea, select, [contenteditable]'))) {
      const back = e.key.toLowerCase() === 'z' && !e.shiftKey;
      e.preventDefault(); histStep(back); return;
    }
    const el = e.target.closest && e.target.closest('[data-explain]');
    if (e.key === 'Escape') hideExplain(true);
    else if (el && e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showExplain(el, true); }
  });
  window.addEventListener('scroll', () => { cancelExplainTimer(); hideExplain(true); }, { passive: true });

  // Rages switched on at once (barbarian rage, bloodrage, the rage spell, raging song): one entry per source
  const RAGE_NAME = /^(?:(?:greater|mighty|unchained) )?(?:rage|bloodrage)(?: \(spell\))?$|^raging song$/i;
  const RAGE_SRC = { effect: 'buff', feature: 'class feature', feat: 'feat', worn: 'item', misc: 'item', item: 'item' };
  function rageSources(d) {
    const seen = new Map();
    for (const r of d.rows || []) if (RAGE_NAME.test(String(r.name || '').trim())) seen.set(r.src + '|' + r.name.toLowerCase(), `${r.name} (${RAGE_SRC[r.src] || r.src})`);
    return [...seen.values()];
  }
  // ----- Active Bonuses: in the sidebar under Dice, so it shows on every tab
  function activeBonusesHtml() {
    const ch = App.ch, d = App.d;
    const groups = {};
    const label = { race: 'Race', trait: 'Traits', feat: 'Feats', feature: 'Class features', worn: 'Worn items', misc: 'Misc magic items', effect: 'Buffs', toggle: 'Toggles', item: 'Magic items', condition: 'Conditions', situation: 'Attack options', familiar: 'Familiar', gear: 'Gear' };
    for (const r of d.rows) (groups[r.src] = groups[r.src] || new Set()).add(r.name);
    const notes = situationalNotes();
    const rages = rageSources(d);
    return card('Active Bonuses', `${rages.length > 1 ? `<ul class="warn-list small"><li><strong>${rages.length} rages are on:</strong> ${rages.map(esc).join(', ')}. Rages don't stack: when a new one starts you choose which to keep (Paizo FAQ, Advanced Class Guide). Switch all but one off. A skald with master skald is the exception.</li></ul>` : ''}
      ${Object.keys(label).filter(k => groups[k]).map(k => `<p class="small"><strong>${label[k]}:</strong> ${[...groups[k]].map(esc).join(', ')}</p>`).join('') || '<p class="small muted">Nothing active.</p>'}
      ${d.overlaps.length ? `<h3 style="margin:8px 0 4px">Not stacking</h3><ul class="small notes-list">${d.overlaps.map(o => `<li>${o.names.map(n => `<strong>${esc(n)}</strong>`).join(' and ')} both give a ${esc(o.type)} bonus to ${esc(o.keys.join(', '))}. Only the highest (+${o.best}) counts.</li>`).join('')}</ul>` : ''}
      ${notes.length ? `<h3 style="margin:8px 0 4px">Situational</h3><ul class="small notes-list">${notes.map(x => `<li><strong>${esc(x.label || x.src)}</strong>${x.label && x.label !== x.src ? ` <span class="muted">(${esc(x.src)})</span>` : ''}: ${esc(x.text)}</li>`).join('')}</ul>` : ''}
      ${ch.race.senses ? `<p class="small"><strong>Senses:</strong> ${esc(ch.race.senses)}</p>` : ''}${ch.languages ? `<p class="small"><strong>Languages:</strong> ${esc(ch.languages)}</p>` : ''}`, { cls: 'active-card' });
  }
  function renderActiveSide() {
    const box = $('#active-side');
    if (!box) return;
    const html = App.ch && App.d ? activeBonusesHtml() : '';
    if (box.innerHTML !== html) { const sc = box.firstElementChild ? box.firstElementChild.scrollTop : 0; box.innerHTML = html; if (box.firstElementChild) box.firstElementChild.scrollTop = sc; }
  }

  // Companion lists with bonus editors: buffs, feats, gear, evolutions
  function compFeatureList(ci, key) {
    const c = App.ch.companions[ci], base = `companions/${ci}/${key}`;
    const varsPath = `companions/${ci}`;
    return (c[key] || []).map((x, i) => {
      const p = `${base}/${i}`;
      let head, desc = '', kind = null, defType = 'Untyped (stacks)';
      if (key === 'buffs') {
        head = `<input type="checkbox" data-bind="${p}/active" data-type="bool" data-rerender aria-label="Buff on"${x.active ? ' checked' : ''}>${inp(`${p}/name`, { ph: 'Buff' })}`;
      } else if (key === 'feats') {
        head = inp(`${p}/name`, { ph: 'Weapon Focus (Bite)', list: 'srd-feats' }); desc = area(`${p}/text`, { rows: 3, ph: 'Description' }); kind = 'feat';
      } else if (key === 'gear') {
        head = `${inp(`${p}/slot`, { ph: 'slot', aria: 'Slot' })}${inp(`${p}/item`, { ph: 'Amulet of Natural Armor +1', aria: 'Item', list: 'srd-worn' })}`; kind = 'item'; defType = 'Enhancement';
        // Like your own worn items: a description box once the row holds something
        if (String(x.item || '').trim() || String(x.text || '').trim()) desc = area(`${p}/text`, { rows: 3, ph: 'Description' });
      } else {
        head = `${inp(`${p}/name`, { ph: 'Improved Natural Armor', list: 'srd-evolutions', title: 'Pick an evolution to fill in its cost, rules text, bonuses and attack. Name a choice in brackets: Skilled (Stealth), Ability Increase (Dex)' })}${inp(`${p}/cost`, { type: 'num', aria: 'Cost', title: 'Evolution points' })}`; kind = 'evolution';
        const warn = x.free ? '' : evoWarnings(ci, x);
        if (x.free) head += `<span class="pill" title="Free with the ${esc(x.baseForm || '')} base form (its bonuses are in the starting statistics)">free</span>`;
        if (String(x.name || '').trim() || String(x.text || '').trim()) desc = (warn ? `<p class="small warn-text">${esc(warn)}</p>` : '') + area(`${p}/text`, { rows: 3, ph: 'Description' });
      }
      const hasBonuses = (x.bonuses || []).length > 0;
      return `<div class="feature-item${key === 'buffs' && !x.active ? ' inactive-item' : ''}"><div class="feature-head comp-${key}">${head}${removeBtn(base, i)}</div>${desc}
        ${bonusEditor(`${p}/bonuses`, x.bonuses, { varsPath })}
        ${addBonusButtons(`${p}/bonuses`, defType, hasBonuses ? null : kind, i, base)}</div>`;
    }).join('') || '<p class="small muted">None yet.</p>';
  }

  // ----- Eidolon evolutions (data/srd/evolutions.json)
  const evoBase = name => String(name || '').replace(/\s*\(.*$/, '').trim();
  const evoEntry = name => (SRD && SRD.loaded('evolutions') ? SRD.find('evolutions', name) || SRD.find('evolutions', evoBase(name)) : null);
  // Evolutions each base form starts with (they count for another evolution's requirements)
  const EVO_FREE = { Biped: ['claws', 'limbs'], Quadruped: ['bite', 'limbs'], Serpentine: ['bite', 'climb', 'reach', 'tail', 'tail slap'] };
  function evoWarnings(ci, x) {
    const c = App.ch.companions[ci], dc = App.d.companions[ci], e = evoEntry(x.name);
    if (!e || !c || !dc) return '';
    const out = [];
    if (e.lvl && dc.effLevel < e.lvl) out.push(`Needs summoner level ${e.lvl}`);
    if (e.forms && !e.forms.includes(c.baseForm || 'Biped')) out.push(`Only for the ${e.forms.join(' or ')} base form${e.forms.length > 1 ? 's' : ''}`);
    const have = new Set((EVO_FREE[c.baseForm || 'Biped'] || []).concat((c.evolutions || []).filter(y => y !== x).map(y => evoBase(y.name).toLowerCase())));
    const miss = (e.req || []).filter(r => !have.has(evoBase(r).toLowerCase()));
    if (miss.length) out.push(`Needs the ${miss.join(' and ')} evolution${miss.length > 1 ? 's' : ''}`);
    return out.join(' · ');
  }
  // Its bonuses per pick: a skill or ability named in brackets fills the choice; situational ones start off
  function evoBonuses(e, name) {
    const pick = String((String(name || '').match(/\(([^)]*)\)\s*$/) || [])[1] || '').trim();
    const ab = (M.ABILITIES.find(a => pick.toLowerCase().startsWith(a)) || M.ABILITIES.find(a => (M.ABILITY_NAMES[a] || '').toLowerCase() === pick.toLowerCase()));
    const skill = pick ? (skillNameList().find(s => s.toLowerCase() === pick.toLowerCase()) || skillNameList().find(s => s.toLowerCase().startsWith(pick.toLowerCase())) || '') : '';
    return (e.b || []).map(b => {
      const o = Object.assign({ label: '', skill: '', weapon: '', text: '', active: true }, b, { active: !b.situational });
      if (o.target === 'pick-ability') { o.target = ab || 'str'; if (ab) o.text = ''; }
      if (o.skill === 'pick') { o.skill = skill; if (skill) o.text = ''; }
      return o;
    });
  }
  // Base form: starting scores, speed, natural armor, attacks and free evolutions (APG); evolutions' text from the data
  function applyEidolonForm(c) {
    const text = nm => { const e = evoEntry(nm); return e ? e.d : ''; };
    if (SRD && !SRD.loaded('evolutions')) SRD.ensure(['evolutions']).then(() => { (c.evolutions || []).forEach(e => { if (e.free && !e.text) e.text = text(e.name); }); scheduleSave(); if (App.tab === 'companion') render(); });
    return window.PF_COMPANION.applyBaseForm(c, text);
  }
  // Picking an evolution: cost, text, bonuses, its natural attack (sized), and Large sets the size
  function fillEvolution(o, it, f, path) {
    const ci = +path.split('/')[1], c = App.ch.companions[ci];
    let n = f('text', it.d);
    if (it.cost && E.n(o.cost) <= 1 && E.n(o.cost) !== it.cost) { o.cost = it.cost; n++; }
    if (!(o.bonuses || []).length && (it.b || []).length) { o.bonuses = evoBonuses(it, o.name); n++; }
    if (it.atk && c) {
      const [nm, count, primary, med, lg, huge] = it.atk;
      if (!c.attacks.some(a => SRD.key(a.name).startsWith(SRD.key(nm)))) {
        const dice = c.size === 'Huge' ? huge : c.size === 'Large' ? lg : c.size === 'Small' ? window.PF_COMPANION.stepDown(med) : med;
        c.attacks.push({ name: nm, count, secondary: primary ? 'false' : 'true', ability: 'str', dmgMult: '', dice, crit: '20', mult: 'x2', misc: 0, dmgMisc: 0, iterative: false, ranged: false, notes: 'Evolution' });
        toast(`Added the ${nm.toLowerCase()} attack (${count > 1 ? count + ' × ' : ''}${dice}, ${primary ? 'primary' : 'secondary'}).`);
      }
    }
    if (it.n === 'Large' && c && c.size === 'Medium') { c.size = 'Large'; toast('Size set to Large.'); }
    if (it.use && c) addEvoAbility(ci, c, it, o.name);
    return n;
  }
  // An evolution used at the table (breath weapon, web, magic...): an entry on the eidolon's Spells & Abilities
  function addEvoAbility(ci, c, it, typed) {
    const u = it.use, pick = String((String(typed || '').match(/\(([^)]*)\)\s*$/) || [])[1] || '').trim();
    const name = u.name === 'pick' ? (pick ? pick.charAt(0).toUpperCase() + pick.slice(1) : '') : u.name;
    if (!name) { toast(`${it.n}: add the spell it gives on Spells & Abilities (or name it in brackets, e.g. ${it.n} (daze)).`); return; }
    c.spells = c.spells || [];
    if (c.spells.some(s => SRD.key(s.name) === SRD.key(name))) return;
    const s = { id: M.uid(), name, uses: u.uses || '', cl: u.cl || '', dc: u.dc || '', save: u.save || '', attack: u.attack || '', notes: u.notes || '', evo: it.n };
    if (u.dmgDie) {
      const SIZE_DIE = { Small: [1, 4], Medium: [1, 6], Large: [1, 8], Huge: [2, 6] };
      const [cnt, die] = String(u.dmgDie).startsWith('size:') ? (SIZE_DIE[c.size] || SIZE_DIE.Medium) : [u.dmgCount || '1', +u.dmgDie];
      Object.assign(s, { dmgCount: String(cnt), dmgDie: die, dmgBonus: u.dmgBonus || '', dmgType: u.dmgType === 'pick' ? pick.toLowerCase() : (u.dmgType || '') });
    }
    c.spells.push(s);
    toast(`Added ${name} to the eidolon's Spells & Abilities.`);
    // A spell (basic magic...): fill in its details from the rules data, keeping the evolution's uses, caster level and DC
    if (u.name === 'pick') setTimeout(() => srdAutofill(`companions/${ci}/spells/${c.spells.length - 1}/name`, true).then(k => { if (k) changed(true); }), 0);
  }

  // ----- Companions (animal companions, eidolons, familiars, others)
  const CP = () => window.PF_COMPANION;
  function compWho(ci) {
    const c = App.ch.companions[ci];
    return `${(c && (c.name || c.species || c.kind)) || 'Companion'}${App.ch.info.name ? ' (' + App.ch.info.name + ')' : ''}`;
  }
  function compLevelLabel(kind) {
    return { 'Animal Companion': 'Effective druid level', Eidolon: 'Summoner level', Familiar: 'Master level' }[kind] || '';
  }
  // The progression's special abilities: hover for the rules; Devotion switches its +4 on
  // The picked archetype or subtype: what it is, who can take it, and checks (base form, alignment)
  function compArchetypeNote(c) {
    if (c.archetype && ['Animal Companion', 'Familiar'].includes(c.kind)) {
      const a = CP().archetypesFor(c.kind).find(x => x.n === c.archetype);
      if (!a) return '';
      const opts = (a.a || []).filter(x => /:/.test(x.n));
      return `<div class="small comp-arch"><p style="margin:6px 0 2px"><strong>${esc(a.n)}:</strong> ${esc(a.d)}${a.req ? ` <span class="muted">(${esc(a.req)})</span>` : ''}</p>
        ${(a.replaces || []).length ? `<p class="muted" style="margin:0">Replaces ${esc(a.replaces.join(', ').toLowerCase())}. Its abilities are in the Special list as it reaches their levels.</p>` : ''}
        ${opts.length ? `<details><summary>Options (pick the one for your bloodline, patron, school…)</summary><ul class="notes-list">${opts.map(o => `<li><strong>${esc(o.n)}</strong>: ${esc(o.d)}</li>`).join('')}</ul></details>` : ''}</div>`;
    }
    if (c.kind === 'Eidolon' && c.unchained) {
      const S = CP().subtype(c.subtype);
      if (!S) return '<p class="small muted" style="margin:6px 0 0">Pick a subtype: it sets the eidolon\'s free evolutions and abilities by level.</p>';
      const warn = [];
      if ((S.forms || []).length && !S.forms.includes(c.baseForm || 'Biped')) warn.push(`${S.n} eidolons can be ${S.forms.join(' or ')}, not ${c.baseForm || 'Biped'}.`);
      const code = window.PF_BUILD ? window.PF_BUILD.alignCode(App.ch.info.alignment) : '';
      const al = String(S.align || '').toLowerCase();
      const fits = !code || !al || /any/.test(al) && !/(good|evil|lawful|chaotic|neutral)/.test(al.replace(/^any\s*/, '')) ? true
        : /any good/.test(al) ? /G$/.test(code) : /any evil/.test(al) ? /E$/.test(code) : /any lawful/.test(al) ? /^L/.test(code) : /any chaotic/.test(al) ? /^C/.test(code)
        : window.PF_BUILD.alignCode(S.align) ? window.PF_BUILD.alignCode(S.align) === code : true;
      if (!fits) warn.push(`${S.n} eidolons are ${S.align.toLowerCase()}; an eidolon shares your alignment (${code}).`);
      return `<div class="small comp-arch"><p style="margin:6px 0 2px"><strong>${esc(S.n)}</strong> <span class="muted">(${esc(S.s)} · ${esc(S.align)} · ${esc((S.forms || []).join(', '))})</span></p>
        <details><summary>Subtype abilities by level</summary><ul class="notes-list">${(S.evo || []).map(e => `<li><strong>${e.l}${e.l === 1 ? 'st' : 'th'}:</strong> ${e.n ? `<strong>${esc(e.n)}</strong>: ` : ''}${esc(e.d)}</li>`).join('')}</ul></details>
        ${warn.map(w => `<p class="warn-text" style="margin:2px 0">⚠ ${esc(w)}</p>`).join('')}</div>`;
    }
    return '';
  }
  function compSpecialChips(ci, onlySwitches) {
    const c = App.ch.companions[ci], dc = App.d.companions[ci];
    return dc.specials.filter(x => !onlySwitches || /^devotion$/i.test(x.name)).map(x => {
      const nm = x.name + (x.count > 1 ? ` ×${x.count}` : '');
      if (/^devotion$/i.test(x.name)) return `<label class="chip${c.devotion ? ' on' : ''}" title="${esc(x.text)}"><input type="checkbox" data-bind="companions/${ci}/devotion" data-type="bool" data-rerender${c.devotion ? ' checked' : ''}>◐ Devotion (vs enchantment)</label>`;
      if (/^multiattack$/i.test(x.name) && dc.autoMultiattack) return `<span class="chip" title="${esc(x.text)} It has 3 or more natural attacks, so its secondary attacks are at -2.">${esc(nm)} ✓</span>`;
      return `<span class="chip" title="${esc(x.text || x.name)}">${esc(nm)}</span>`;
    }).join('');
  }
  function renderCompanion() {
    const ch = App.ch;
    if (App.compIdx === undefined || App.compIdx >= ch.companions.length) App.compIdx = 0;
    const pills = ch.companions.map((c, i) => `<button class="chip${i === App.compIdx ? ' on' : ''}" data-action="comp-select" data-c="${i}">${esc(c.name || c.species || c.kind)}</button>`).join('');
    const adder = `<span class="inline"><select id="comp-kind" aria-label="Companion kind" style="width:auto">${CP().KINDS.map(k => `<option>${esc(k)}</option>`).join('')}</select>
      <button class="btn small primary" data-action="comp-add">+ Add companion</button></span>`;
    const top = card('Companions', `<div class="chips">${pills || '<span class="muted small">No companions yet.</span>'}</div>
      <p class="small muted" style="margin-bottom:0">Animal companions, eidolons and familiars follow the Core Rulebook / APG tables by level; "Other" covers cohorts, constructs and mounts where you set HD, BAB and good saves. Each companion also gets a card on the Play tab.</p>`,
      { cls: 'span-2', tools: adder });
    if (!ch.companions.length) return `<div class="grid two">${top}</div>`;

    const ci = App.compIdx, c = ch.companions[ci], dc = App.d.companions[ci], p = `companions/${ci}`, dp = `companions/${ci}`;
    const who = compWho(ci);
    const kindOpts = CP().KINDS;
    const lvlLabel = compLevelLabel(c.kind);
    const summary = [
      `HD <strong>${dc.hd}</strong>`, `BAB <strong>${sign(dc.bab)}</strong>`,
      `Base saves <strong>${sign(dc.baseSaves.fort)} / ${sign(dc.baseSaves.ref)} / ${sign(dc.baseSaves.will)}</strong>`,
      c.kind === 'Familiar' ? `Skill ranks <strong>master's</strong>` : `Skill ranks <strong>${dc.skillRanks.used} / ${dc.skillRanks.available}</strong>`, `Feats <strong>${dc.featsAllowed}</strong>`,
      dc.tricks !== null && dc.tricks !== undefined ? `Bonus tricks <strong>${dc.tricks}</strong>` : '',
      dc.natBonus ? `Natural armor bonus <strong>+${dc.natBonus}</strong>` : '', dc.physBonus ? `Str/Dex bonus <strong>+${dc.physBonus}</strong>` : '',
      dc.evolutionPool !== undefined ? `Evolution points <strong>${dc.evolutionsUsed} / ${dc.evolutionPool}</strong>` : '',
      dc.maxAttacks !== undefined ? `Max attacks <strong>${dc.maxAttacks}</strong>` : '',
    ].filter(Boolean).map(x => `<span class="pill">${x}</span>`).join('');
    const basics = card(c.name || 'Companion', `<div class="fields">
        ${field('Name', inp(`${p}/name`, { ph: 'Rex' }))}
        ${field('Kind', sel(`${p}/kind`, kindOpts, { blank: false, rerender: true }))}
        ${field('Species / type', inp(`${p}/species`, { ph: 'Wolf, construct…', list: 'srd-creatures', title: 'Pick an animal or creature to fill in its size, speed, senses, natural armor, ability scores and attacks (only fields still at their defaults)' }))}
        ${field('Size', sel(`${p}/size`, M.SIZES.map(s => s.name), { blank: false }))}
        ${lvlLabel ? field(lvlLabel, inp(`${p}/level`, { type: 'num', ph: String(dc.effLevel), title: 'Leave blank to follow your level' })) : ''}
        ${c.kind === 'Eidolon' ? field('Base form', sel(`${p}/baseForm`, Object.keys(CP().BASE_FORMS), { blank: false })) + field('Small eidolon', `<label class="inline" title="APG: +2 Dex, -4 Str, -2 Con, Small size, damage one step smaller">${chk(`${p}/smallForm`)} Small</label>`) : ''}
        ${c.kind === 'Other' ? field('Hit dice', inp(`${p}/hd`, { type: 'num' })) + field('Hit die', sel(`${p}/hdSize`, [6, 8, 10, 12].map(x => ({ v: x, l: 'd' + x })), { blank: false, type: 'num' }))
          + field('BAB', sel(`${p}/babProg`, [{ v: 'full', l: 'Full (= HD)' }, { v: 'medium', l: '¾ HD' }, { v: 'poor', l: '½ HD' }], { blank: false })) : ''}
        ${field('Speed', inp(`${p}/speed`, { ph: '50 ft.' }))}${field('Senses', inp(`${p}/senses`, { ph: 'Low-light vision, scent' }))}
        ${field('DR / SR / resistances', inp(`${p}/dr`, { ph: 'DR 5/adamantine' }))}
        ${['Animal Companion', 'Familiar'].includes(c.kind) && CP().archetypesFor(c.kind).length ? field('Archetype', sel(`${p}/archetype`, CP().archetypesFor(c.kind).map(a => ({ v: a.n, l: `${a.n} (${a.s})` })), { blank: '— none —', rerender: true })) : ''}
        ${c.kind === 'Eidolon' ? field('Rules', sel(`${p}/unchained`, [{ v: 'yes', l: 'Pathfinder Unchained' }], { blank: "Advanced Player's Guide", rerender: true })) : ''}
        ${c.kind === 'Eidolon' && c.unchained && CP().subtypes().length ? field('Subtype', sel(`${p}/subtype`, CP().subtypes().map(x => ({ v: x.n, l: `${x.n} (${x.align})` })), { blank: '— choose —', rerender: true })) : ''}
      </div>
      ${compArchetypeNote(c)}
      ${c.kind === 'Other' ? `<p class="inline small" style="margin-top:8px">Good saves:
        <label class="inline">${chk(`${p}/goodSaves/fort`)} Fort</label><label class="inline">${chk(`${p}/goodSaves/ref`)} Ref</label><label class="inline">${chk(`${p}/goodSaves/will`)} Will</label></p>` : ''}
      <div class="pills">${summary}</div>
      ${companionTodoHtml(ci)}
      ${dc.specials.length ? `<div class="chips comp-specials" style="margin-top:8px"><span class="small"><strong>Special:</strong></span> ${compSpecialChips(ci)}</div>` : ''}`,
      { cls: 'span-2', tools: `<button class="btn small danger" data-action="comp-remove" data-c="${ci}">Remove</button>` });

    const abRows = M.ABILITIES.map(a => `<tr><td class="l ability-name">${M.ABILITY_NAMES[a]}</td>
        <td>${inp(`${p}/abilities/${a}/base`, { cls: 'n', aria: a + ' base', title: 'Use - for no score (e.g. a construct\'s Con)' })}</td>
        <td>${inp(`${p}/abilities/${a}/adj`, { type: 'num', aria: a + ' adjustment' })}</td>
        <td>${out(`${dp}/abilities/${a}/bonus`, 'sign')}</td>
        <td>${out(`${dp}/abilities/${a}/score`, '', 'calc big')}</td>
        <td>${rollBtn(M.ABILITY_NAMES[a] + ' check', `${dp}/abilities/${a}/mod`, { who })}</td></tr>`).join('');
    const abil = card('Ability Scores', `<div class="scroll-x"><table><thead><tr><th class="l">Ability</th><th>Base</th><th title="Ability increases, templates">Adj.</th><th title="From buffs, feats, gear, evolutions">Bonus</th><th>Score</th><th>Mod</th></tr></thead><tbody>${abRows}</tbody></table></div>
      <p class="small muted">Type <span class="kbd">-</span> for a score the creature doesn't have (a construct's Con or Int).${dc.physBonus ? ` Str and Dex include the +${dc.physBonus} bonus from its level.` : ''}</p>`);

    // Hover or click a number to see what makes it (same breakdowns as the companion's Play card)
    const xi = ' <span class="explain-i" aria-hidden="true">ⓘ</span>';
    const xa = (k, l) => `data-explain="c${ci}:${k}" tabindex="0" aria-label="${l}: show what makes this number"`;
    const xTile = (l, k, inner) => `<div class="tile explain" ${xa(k, l)}><div class="label">${l}${xi}</div><div class="value">${inner}</div></div>`;
    const saveRow = (k, label) => `<tr><td class="l explain" ${xa(k, label + ' save')}>${label}${xi}</td><td>${rollBtn(label + ' save', `${dp}/saves/${k}/total`, { who })}</td>
      <td>${out(`${dp}/saves/${k}/base`, 'sign')}</td><td>${out(`${dp}/saves/${k}/ability`, 'sign')}</td><td>${out(`${dp}/saves/${k}/bonus`, 'sign')}</td><td>${inp(`${p}/saveMisc/${k}`, { type: 'num', aria: label + ' misc' })}</td></tr>`;
    const defense = card('Defense', `
      <div class="inline"><span class="big"><span data-out="${dp}/hp/current">${dc.hp.current}</span> / <span data-out="${dp}/hp/max">${dc.hp.max}</span> HP</span></div>
      <div class="inline" style="margin:6px 0"><input type="number" id="comp-hp-amt-${ci}" class="n-wide" placeholder="amt" aria-label="Amount">
        <button class="btn small" data-action="comp-hp" data-c="${ci}" data-mode="damage">Damage</button>${damageTypeControls('-c' + ci, compDefenseText(ci))}<button class="btn small" data-action="comp-hp" data-c="${ci}" data-mode="heal">Heal</button></div>
      <div class="fields">
        ${field('Damage taken', inp(`${p}/damage`, { type: 'num' }))}${field('Temp HP', inp(`${p}/temp`, { type: 'num' }))}
        ${field('Bonus HP', inp(`${p}/hpMisc`, { type: 'num', title: 'Toughness, construct size bonus, etc.' }))}${field('Max HP override', inp(`${p}/hpOverride`, { type: 'num', ph: 'auto', title: 'Replaces the calculated maximum, including HP bonuses from feats and buffs. Leave blank to calculate.' }))}
      </div>
      <div class="tiles" style="margin-top:10px">
        ${xTile('AC', 'ac', out(`${dp}/ac/total`, '', ''))}
        ${xTile('Touch', 'touch', out(`${dp}/ac/touch`, '', ''))}
        ${xTile('Flat-footed', 'flat', out(`${dp}/ac/flat`, '', ''))}
        ${xTile('CMD', 'cmd', out(`${dp}/cmd`, '', ''))}
        ${xTile('CMB', 'cmb', rollBtn('Combat maneuver', `${dp}/cmb`, { who }))}
        ${xTile('Initiative', 'init', rollBtn('Initiative', `${dp}/init`, { who }))}
      </div>
      <div class="fields" style="margin-top:8px">
        ${field('Natural armor (species)', inp(`${p}/natural`, { type: 'num' }))}${field('Armor / barding', inp(`${p}/armor`, { type: 'num' }))}
        ${field('Deflection', inp(`${p}/deflect`, { type: 'num' }))}${field('Dodge', inp(`${p}/dodge`, { type: 'num' }))}
        ${field('AC misc', inp(`${p}/acMisc`, { type: 'num' }))}${field('Initiative misc', inp(`${p}/initMisc`, { type: 'num' }))}
      </div>
      <table style="margin-top:10px"><thead><tr><th class="l">Save</th><th>Total</th><th>Base</th><th>Ability</th><th title="From buffs, feats, gear">Bonus</th><th>Misc</th></tr></thead>
        <tbody>${saveRow('fort', 'Fortitude')}${saveRow('ref', 'Reflex')}${saveRow('will', 'Will')}</tbody></table>`);

    const atkRows = c.attacks.map((a, i) => `<div class="weapon">
        <div class="comp-atk-grid">
          ${field('Attack', inp(`${p}/attacks/${i}/name`, { ph: 'Bite' }))}
          ${field('Count', inp(`${p}/attacks/${i}/count`, { type: 'num', title: 'Number of these attacks, e.g. 2 claws' }))}
          ${field('Primary?', sel(`${p}/attacks/${i}/secondary`, [{ v: 'false', l: 'Primary' }, { v: 'true', l: 'Secondary' }], { blank: false }))}
          ${field('To hit', sel(`${p}/attacks/${i}/ability`, M.ABILITIES.map(x => ({ v: x, l: x.toUpperCase() })), { blank: false }))}
          ${field('Str to damage', sel(`${p}/attacks/${i}/dmgMult`, [{ v: '', l: 'auto' }, { v: 1, l: '×1' }, { v: 1.5, l: '×1.5' }, { v: 0.5, l: '×½' }, { v: 0, l: 'none' }], { blank: false, type: 'numOrText' }))}
          ${field('Damage dice', inp(`${p}/attacks/${i}/dice`, { ph: '1d6' }))}
          ${field('Crit', inp(`${p}/attacks/${i}/crit`, { ph: '20' }))}${field('Mult', inp(`${p}/attacks/${i}/mult`, { ph: 'x2' }))}
          ${field('Misc atk', inp(`${p}/attacks/${i}/misc`, { type: 'num' }))}${field('Misc dmg', inp(`${p}/attacks/${i}/dmgMisc`, { type: 'num' }))}
        </div>
        <div class="inline small" style="margin-top:4px"><label class="inline">${chk(`${p}/attacks/${i}/iterative`)} Iterative attacks (weapon-like)</label>
          <label class="inline">${chk(`${p}/attacks/${i}/ranged`)} Ranged (no Power Attack)</label>
          ${inp(`${p}/attacks/${i}/notes`, { ph: 'Notes: trip, grab, poison…' })}</div>
        <div class="result"><span class="atk" data-out="${dp}/attacks/${i}/attackText">${esc(dc.attacks[i] ? dc.attacks[i].attackText : '')}</span>
          <span class="muted">dmg</span> <span data-out="${dp}/attacks/${i}/damageText">${esc(dc.attacks[i] ? dc.attacks[i].damageText : '')}</span><span style="flex:1"></span>
          <button class="btn small primary" data-action="comp-attack" data-c="${ci}" data-i="${i}" data-mode="full">Roll</button>
          <button class="btn small" data-action="comp-attack" data-c="${ci}" data-i="${i}" data-mode="single">Single</button>
          <button class="btn small" data-action="comp-attack" data-c="${ci}" data-i="${i}" data-mode="damage">Dmg</button>
          ${removeBtn(`${p}/attacks`, i, 'attack')}</div></div>`).join('');
    const attacks = card('Attacks', `${atkRows || '<p class="muted small">No attacks yet.</p>'}
      <div class="inline small" style="margin-top:8px"><label class="inline">${chk(`${p}/multiattack`)} Multiattack (secondary attacks −2 instead of −5)</label>
        <label class="inline">${chk(`${p}/powerAttack`)} Power Attack${dc.powerAttack ? ` (−${dc.powerAttack} / +${dc.powerAttack * 2})` : ''}</label>
        <span class="inline">Attack misc (all) ${inp(`${p}/atkMisc`, { type: 'num' })}</span></div>
      <p class="small muted">"Str to damage: auto" is ×1 for primary and ×½ for secondary attacks. ${c.autoStr && c.kind !== 'Other' ? 'Its only natural attack gets ×1.5 automatically.' : "Set ×1.5 for a creature's only natural attack (imported companions and Other kinds keep what you set)."}</p>`,
      { cls: 'span-2', tools: `<button class="btn small primary" data-action="comp-attack" data-c="${ci}" data-i="all" data-mode="full">Full attack (all)</button><button class="btn small" data-action="comp-add-attack" data-c="${ci}">+ Attack</button>` });

    const skillNames = App.d.skills.map(s => s.name).concat(M.SPECIALTY_SKILLS);
    const skRows = c.skills.map((s, i) => `<tr><td class="l">${sel(`${p}/skills/${i}/name`, skillNames, { blank: '— skill —', rerender: true })}</td>
        <td>${dc.skills[i] && dc.skills[i].isClass && !s.classSkill ? '<span class="cs-dot" title="Class skill">●</span>' : chk(`${p}/skills/${i}/classSkill`, { aria: 'Class skill' })}</td>
        <td>${inp(`${p}/skills/${i}/ranks`, { type: 'num', aria: 'Ranks' })}</td><td>${inp(`${p}/skills/${i}/misc`, { type: 'num', aria: 'Misc' })}</td>
        <td>${s.name ? rollBtn(s.name, `${dp}/skills/${i}/total`, { who }) : ''}</td><td>${removeBtn(`${p}/skills`, i, 'skill')}</td></tr>`).join('');
    const skills = card('Skills', `${skRows ? `<table><thead><tr><th class="l">Skill</th><th title="Class skill">CS</th><th>Ranks</th><th>Misc</th><th>Total</th><th></th></tr></thead><tbody>${skRows}</tbody></table>` : '<p class="muted small">No skills yet.</p>'}
      <p class="small muted">${c.kind === 'Familiar' ? 'A familiar uses your skill ranks (or its own, whichever is better): enter the ranks it gets from you.' : `Ranks: ${dc.skillRanks.used} / ${dc.skillRanks.available}.`}${c.kind === 'Animal Companion' ? ' Animal companion class skills (●) are filled in automatically.' : ''}</p>`,
      { tools: `<button class="btn small" data-action="comp-add-skill" data-c="${ci}">+ Skill</button>` });

    // Bonus-bearing lists: buffs, feats, gear, evolutions (same bonus editor as the character)
    const presets = Object.keys(CP().BUFF_PRESETS);
    const otherConds = D.conditions.filter(x => !c.conditions.includes(x.name));
    const buffs = card('Buffs & Conditions', `${compFeatureList(ci, 'buffs') }
      <div class="inline" style="margin-top:6px"><select id="comp-buff-preset" aria-label="Buff to add" style="width:auto"><option value="">Custom buff</option>${presets.map(n => `<option>${esc(n)}</option>`).join('')}</select>
        <button class="btn small" data-action="comp-add-buff" data-c="${ci}">+ Add buff</button></div>
      <h3 style="margin:12px 0 6px">Conditions</h3>
      <div class="chips">${c.conditions.map(nm => `<button class="chip cond on" data-action="comp-toggle-condition" data-c="${ci}" data-name="${esc(nm)}" title="Click to remove">${esc(nm)} ✕</button>`).join('')}
        <select class="comp-add-condition" data-c="${ci}" aria-label="Add a condition" style="width:auto"><option value="">+ Add condition…</option>${otherConds.map(x => `<option>${esc(x.name)}</option>`).join('')}</select></div>
      <p class="small muted">Buffs switched on here (or on the Play tab) change the companion's numbers. Formulas: <code>level</code> is the companion's HD; class names are your levels (e.g. <code>druid</code>).</p>`,
      { cls: 'span-2' });
    const feats = card(`Feats (${c.feats.length} / ${dc.featsAllowed})`, compFeatureList(ci, 'feats') + `<button class="btn small" data-action="comp-add-list" data-c="${ci}" data-list="feats">+ Feat</button>`);
    const gear = card('Gear', compFeatureList(ci, 'gear') + `<button class="btn small" data-action="comp-add-list" data-c="${ci}" data-list="gear">+ Item</button>
      <p class="small muted">Barding, collars, amulets… Give an item bonuses, or use <strong>Add standard bonuses</strong> for common ones (Amulet of Natural Armor, Cloak of Resistance, ability belts).</p>`);
    const formBtn = c.kind === 'Eidolon' && !c.baseFormApplied ? `<button class="btn small" data-action="comp-base-form" data-c="${ci}" title="Fill in the ${esc(c.baseForm || 'Biped')} base form's starting scores, speed, natural armor and attacks (only values you haven't changed) and list its free evolutions">Fill in base form</button>` : '';
    const evolutions = c.kind === 'Eidolon' ? card(`Evolutions (${dc.evolutionsUsed} / ${dc.evolutionPool} points)`, compFeatureList(ci, 'evolutions') + `<button class="btn small" data-action="comp-add-list" data-c="${ci}" data-list="evolutions">+ Evolution</button> ${formBtn}`
      + `<p class="small muted">Free evolutions come with the base form and cost nothing; changing the base form swaps them, with its scores, speed and attacks where you haven't changed them.</p>`, { cls: 'span-2' }) : '';
    const abilities = card('Tricks & Special Abilities', `
      ${c.kind === 'Animal Companion' || c.kind === 'Familiar' ? field('Tricks', area(`${p}/tricks`, { rows: 2, ph: 'Attack, Come, Defend, Down, Guard…' })) : ''}
      <div style="margin-top:8px">${field('Special abilities & upgrades', area(`${p}/special`, { rows: 3, ph: 'Scent, trip, gear upgrades…' }))}</div>`);
    const groups = {};
    const srcLabel = { buff: 'Buffs', feat: 'Feats', gear: 'Gear', evolution: 'Evolutions', ability: 'Abilities', condition: 'Conditions' };
    for (const r of dc.rows) (groups[r.src] = groups[r.src] || new Set()).add(r.name);
    const notes = [];
    for (const k of ['buffs', 'feats', 'gear', 'evolutions']) for (const x of c[k] || []) if (k !== 'buffs' || x.active) for (const b of x.bonuses || []) if (b.active !== false && b.target === 'note' && b.text) notes.push(`<strong>${esc(x.name || x.item || 'Note')}</strong>: ${esc(b.text)}`);
    const active = card('Active Bonuses', `${Object.keys(srcLabel).filter(k => groups[k]).map(k => `<p class="small"><strong>${srcLabel[k]}:</strong> ${[...groups[k]].map(esc).join(', ')}</p>`).join('') || '<p class="small muted">Nothing active.</p>'}
      ${dc.overlaps.length ? `<h3 style="margin:8px 0 4px">Not stacking</h3><ul class="small notes-list">${dc.overlaps.map(o => `<li>${o.names.map(x => `<strong>${esc(x)}</strong>`).join(' and ')} both give a ${esc(o.type)} bonus to ${esc(o.keys.join(', '))}. Only the highest (+${o.best}) counts.</li>`).join('')}</ul>` : ''}
      ${notes.length ? `<h3 style="margin:8px 0 4px">Situational</h3><ul class="small notes-list">${notes.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}`);

    const resRows = c.resources.map((r, i) => `<div class="list-row res-row">${inp(`${p}/resources/${i}/name`, { ph: 'Overdrive rounds' })}
        <span class="counter"><button class="btn small" data-action="bump" data-path="${p}/resources/${i}/uses" data-d="-1" aria-label="Use one">−</button>${inp(`${p}/resources/${i}/uses`, { type: 'num', aria: 'Uses' })}<span class="muted">/</span>${inp(`${p}/resources/${i}/max`, { type: 'num', aria: 'Max' })}<button class="btn small" data-action="bump" data-path="${p}/resources/${i}/uses" data-d="1" aria-label="Add one">+</button></span>
        ${removeBtn(`${p}/resources`, i)}</div>`).join('');
    const spRows = (c.spells || []).map((it, i) => {
      const sp = `${p}/spells/${i}`, open = App.openSpells && App.openSpells.has(it.id), sum = spellSummary(it);
      return `<div class="spell-row sla-row">
        ${inp(`${sp}/uses`, { ph: 'uses', aria: 'Uses left', title: 'Uses left (blank = unlimited); counts down when used' })}${inp(`${sp}/name`, { ph: 'Spell or ability', aria: 'Name', list: 'srd-spells' })}
        <button class="btn small" data-action="comp-cast" data-c="${ci}" data-i="${i}" title="Use: counts down uses, rolls configured dice, switches on its buff (Shift-click: private)">Use</button>
        <button class="btn small ghost${open ? ' on' : ''}" data-action="spell-config" data-id="${esc(it.id)}" title="Set up damage, attack roll or buff" aria-label="Ability setup">⚙</button>
        ${removeBtn(`${p}/spells`, i, 'ability')}
        ${sum ? `<span class="spell-sum">${esc(sum)}</span>` : ''}
        ${open ? spellConfigAt(sp, it, true, { varsPath: dp, firstTarget: 'c:' + c.id, clPh: 'HD (' + dc.hd + ')', clTitle: "Blank = the companion's Hit Dice. Use a formula such as druid or level if its ability uses another caster level" }) : ''}</div>`;
    }).join('');
    const spellsCard = card('Spells & Abilities', `${spRows || '<p class="small muted">Spell-like abilities, eidolon or familiar abilities, a cohort\'s spells… Each can roll dice, make a touch attack or switch on a buff.</p>'}
      <button class="btn small" data-action="comp-add-list" data-c="${ci}" data-list="spells">+ Spell / ability</button>
      <p class="small muted">Formulas use the companion's numbers: <code>level</code> is its HD, <code>cha</code> its Charisma modifier; class names are your levels.</p>`, { cls: 'span-2' });
    const resources = card('Resources & Notes', `${resRows || '<p class="small muted">Track rounds per day, charges and so on.</p>'}
      <button class="btn small" data-action="comp-add-list" data-c="${ci}" data-list="resources">+ Resource</button>
      <div style="margin-top:10px">${field('Notes', area(`${p}/notes`, { rows: 4 }))}</div>`);

    return `<div class="grid two">${top}${basics}${abil}${defense}${buffs}${attacks}${skills}${feats}${gear}${evolutions}${spellsCard}${abilities}${active}${resources}</div>`;
  }

  // Play tab: one card per companion
  function playCompanionCards() {
    const ch = App.ch, d = App.d;
    return ch.companions.map((c, ci) => {
      const dc = d.companions[ci], dp = `companions/${ci}`, who = compWho(ci);
      const pct = dc.hp.max > 0 ? Math.max(0, Math.min(100, dc.hp.current / dc.hp.max * 100)) : 0;
      const sub = [c.species, c.kind + (compLevelLabel(c.kind) ? ' ' + dc.effLevel : ''), c.size !== 'Medium' ? c.size : '', c.speed].filter(Boolean).join(' · ');
      const atk = c.attacks.map((a, i) => `<div class="play-res"><span><strong>${esc(a.name || 'Attack')}</strong>${E.n(a.count) > 1 ? ` ×${esc(a.count)}` : ''}<br><span class="atk-text" data-out="${dp}/attacks/${i}/attackText">${esc(dc.attacks[i].attackText)}</span> <span class="sub" data-out="${dp}/attacks/${i}/damageText">${esc(dc.attacks[i].damageText)}</span></span>
          <span class="inline" style="flex-wrap:nowrap"><button class="btn small primary" data-action="comp-attack" data-c="${ci}" data-i="${i}" data-mode="full">Roll</button><button class="btn small" data-action="comp-attack" data-c="${ci}" data-i="${i}" data-mode="damage">Dmg</button></span></div>`).join('');
      const skills = c.skills.filter(s => s.name).map(s => { const i = c.skills.indexOf(s); return `<div class="skill-cell"><span>${esc(s.name)}</span>${rollBtn(s.name, `${dp}/skills/${i}/total`, { who })}</div>`; }).join('');
      const res = c.resources.map((r, i) => `<div class="play-res"><span>${esc(r.name || 'Resource')}</span><span class="counter"><button class="btn small" data-action="bump" data-path="companions/${ci}/resources/${i}/uses" data-d="-1">−</button><strong>${esc(r.uses === '' || r.uses === undefined ? 0 : r.uses)}</strong>${r.max !== '' && r.max !== undefined ? `<span class="muted">/ ${esc(r.max)}</span>` : ''}<button class="btn small" data-action="bump" data-path="companions/${ci}/resources/${i}/uses" data-d="1">+</button></span></div>`).join('');
      const ex = k => `data-explain="c${ci}:${k}" tabindex="0"`, xi = ' <span class="explain-i" aria-hidden="true">ⓘ</span>';
      const save = (k, l) => `<div class="save-btn explain" ${ex(k)} aria-label="${l} save: show what makes this number"><span class="label">${l}${xi}</span>${rollBtn(l + ' save', `${dp}/saves/${k}/total`, { who })}</div>`;
      const xTile = (l, v, k) => `<div class="tile explain" ${ex(k)} aria-label="${l}: show what makes this number"><div class="label">${l}${xi}</div><div class="value">${v}</div></div>`;
      // What it still needs after a level (feats, ability increases, tricks, evolution points), also when folded
      const todo = companionTodo(ci);
      const fp = foldParts('comp:' + (c.id || ci), `${esc(dc.hp.current)} / ${esc(dc.hp.max)} HP · AC ${esc(dc.ac.total)}${todo.length ? ` · <span class="warn-text">${todo.length} to do</span>` : ''}`);
      return `<section class="card span-all comp-card${fp.cls}"><header>${fp.btn}<h2${fp.h2}>${esc(c.name || c.species || c.kind)}</h2><span class="muted small">${esc(sub)}</span>${fp.sum}<span class="spacer"></span>
          <button class="btn small ghost" data-action="comp-edit" data-c="${ci}">Edit</button></header>
        ${todo.length ? `<div class="comp-todo-play">${companionTodoHtml(ci)}<button class="btn small" data-action="comp-edit" data-c="${ci}" title="Open this companion on the Companion tab">Do it on the Companion tab</button></div>` : ''}
        <div class="comp-play">
          <div><span class="big">${dc.hp.current} / ${dc.hp.max} HP</span>
            <div class="hp-bar${pct < 50 ? ' low' : ''}"><span style="width:${pct}%"></span></div>
            <div class="inline"><input type="number" id="comp-hp-amt-${ci}" class="n-wide" placeholder="amt" aria-label="Amount">
              <button class="btn small" data-action="comp-hp" data-c="${ci}" data-mode="damage">Damage</button>${damageTypeControls('-c' + ci, compDefenseText(ci))}<button class="btn small" data-action="comp-hp" data-c="${ci}" data-mode="heal">Heal</button></div>
            <div class="tiles play-tiles" style="margin-top:8px">
              ${xTile('AC', dc.ac.total, 'ac')}${xTile('Touch', dc.ac.touch, 'touch')}
              ${xTile('Flat', dc.ac.flat, 'flat')}${xTile('CMD', dc.cmd, 'cmd')}</div>
            ${c.dr ? `<p class="small muted">${esc(c.dr)}</p>` : ''}</div>
          <div><div class="save-row">${save('fort', 'Fort')}${save('ref', 'Reflex')}${save('will', 'Will')}</div>
            <div class="inline" style="margin-top:8px"><span class="inline explain" ${ex('init')} aria-label="Initiative: show what makes this number"><span class="small">Init${xi}</span>${rollBtn('Initiative', `${dp}/init`, { who })}</span><span class="inline explain" ${ex('cmb')} aria-label="CMB: show what makes this number"><span class="small">CMB${xi}</span>${rollBtn('Combat maneuver', `${dp}/cmb`, { who })}</span></div>
            <div class="chips" style="margin-top:8px"><label class="chip${c.powerAttack ? ' on' : ''}"><input type="checkbox" data-bind="companions/${ci}/powerAttack" data-type="bool" data-rerender${c.powerAttack ? ' checked' : ''}>Power Attack</label>
              ${dc.hasDevotion ? compSpecialChips(ci, true) : ''}${c.buffs.map((b, bi) => `<label class="chip${b.active ? ' on' : ''}" title="Buff (Companion tab)"><input type="checkbox" data-bind="companions/${ci}/buffs/${bi}/active" data-type="bool" data-rerender${b.active ? ' checked' : ''}>${esc(b.name || 'Buff')}</label>`).join('')}${situationalChips(situationalGroups(compSituationalLists(ci)))}</div>
            <div class="chips" style="margin-top:6px">${c.conditions.map(nm => `<button class="chip cond on" data-action="comp-toggle-condition" data-c="${ci}" data-name="${esc(nm)}" title="Click to remove">${esc(nm)} ✕</button>`).join('')}
              <select class="comp-add-condition" data-c="${ci}" aria-label="Add a condition" style="width:auto"><option value="">+ Condition…</option>${D.conditions.filter(x => !c.conditions.includes(x.name)).map(x => `<option>${esc(x.name)}</option>`).join('')}</select></div>
            ${res}</div>
          <div>${atk || '<p class="small muted">No attacks yet.</p>'}
            ${c.attacks.length > 1 ? `<button class="btn small primary" data-action="comp-attack" data-c="${ci}" data-i="all" data-mode="full" style="margin-top:6px">Full attack (all)</button>` : ''}
            ${(c.spells || []).filter(x => x.name).length ? `<div class="spell-names" style="margin-top:8px">${c.spells.map((x, si) => x.name ? `<button class="btn small spell-btn" data-action="comp-cast" data-c="${ci}" data-i="${si}" title="Use (Shift-click: private)">${esc(x.name)}${x.uses !== '' && x.uses !== undefined ? ` <span class="sub">${esc(x.uses)} left</span>` : ''}${spellSummary(x) ? ` <span class="sub">· ${esc(spellSummary(x))}</span>` : ''}</button>` : '').join('')}</div>` : ''}
            ${skills ? `<div class="skill-grid" style="margin-top:8px">${skills}</div>` : ''}</div>
        </div></section>`;
    });
  }

  function rollCompAttack(ci, which, mode, priv) {
    const c = App.ch.companions[ci], dc = App.d.companions[ci];
    const idx = which === 'all' ? c.attacks.map((_, i) => i) : [+which];
    const lines = [];
    let anyCrit = false, anyFumble = false;
    for (const i of idx) {
      const a = c.attacks[i], da = dc.attacks[i];
      if (!a || !da) continue;
      const low = DICE.critLow(a.crit), mult = DICE.critMult(a.mult);
      const name = a.name || 'Attack';
      if (mode === 'damage') {
        const dm = DICE.damage(a.dice, da.damageBonus, 1);
        lines.push(`**${name} damage: ${dm.total}** (${dm.text})`);
        continue;
      }
      const bonuses = mode === 'single' ? da.attacks.slice(0, 1) : da.attacks;
      bonuses.forEach((b, k) => {
        const r = DICE.check(b);
        let line = `**${name}${bonuses.length > 1 ? ' ' + (k + 1) : ''}: ${r.total}** (d20 ${r.nat} ${DICE.signed(b)})`;
        if (r.nat === 1) { line += ' natural 1, miss'; anyFumble = true; }
        else {
          if (r.nat >= low) { const cf = DICE.check(b); line += ` threat! confirm ${cf.total} (d20 ${cf.nat})`; anyCrit = true; }
          const dm = DICE.damage(a.dice, da.damageBonus, 1);
          line += ` · dmg **${dm.total}** (${dm.text})`;
          if (r.nat >= low) { const cr = DICE.damage(a.dice, da.damageBonus, mult); line += ` · if confirmed: **${cr.total}** (x${mult}: ${cr.text})`; }
        }
        if (a.notes) line += ` · ${a.notes}`;
        lines.push(line);
      });
    }
    if (!lines.length) { toast('Add an attack first.'); return; }
    const title = which === 'all' ? 'Full attack' : (c.attacks[+which].name || 'Attack') + (mode === 'damage' ? ' damage' : '');
    emit({ title: `${compWho(ci)}: ${title}`, total: null, lines, crit: anyCrit, fumble: anyFumble && !anyCrit }, priv);
  }

  // ----- Race
  function renderRace() {
    const ch = App.ch, r = ch.race, R = window.PF_RACES;
    if (!R.loaded()) R.load().then(() => { if (App.tab === 'race') render(); });
    const presetOpts = R.groups(r.preset).map(([g, names]) => `<optgroup label="${esc(g)}">${names.map(n => `<option value="${esc(n)}"${r.preset === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
    const main = card('Race', `<div class="fields">
        ${field('Race', inp('info/race', { ph: 'e.g. Tiefling' }))}
        <label class="field">Start from a race<span class="inline" style="flex-wrap:nowrap"><select id="race-preset" aria-label="Race preset"><option value="">— choose —</option>${presetOpts}</select><button class="btn small" data-action="apply-race">Apply</button></span></label>
        ${field('Size', sel('info/size', M.SIZES.map(s => s.name), { blank: false }))}
        ${field('Base speed (ft)', inp('info/speeds/base', { type: 'num' }))}
        ${field('Senses', inp('race/senses', { ph: 'e.g. darkvision 60 ft.' }))}
        ${field('Bonus skill ranks per level', inp('race/skillRanksPerLevel', { type: 'num', title: 'Human "Skilled" = 1' }))}
        ${field('Languages', inp('languages', { ph: 'Common…' }))}
      </div>
      <h3 style="margin:14px 0 6px">Racial ability modifiers</h3>
      <div class="scroll-x"><table><thead><tr>${M.ABILITIES.map(a => `<th>${esc(M.ABILITY_NAMES[a])}</th>`).join('')}</tr></thead>
        <tbody><tr>${M.ABILITIES.map(a => `<td>${inp(`race/abilityMods/${a}`, { type: 'num', aria: M.ABILITY_NAMES[a] + ' racial modifier' })}</td>`).join('')}</tr></tbody></table></div>
      <p class="inline" style="margin-top:8px"><label class="inline">${chk('race/flex', { rerender: true })} +2 to one ability score of your choice</label>
        ${r.flex ? sel('race/flexAbility', M.ABILITIES.map(a => ({ v: a, l: M.ABILITY_NAMES[a] })), { blank: '— pick one —', aria: 'Ability for the +2' }) : ''}</p>
      <p class="small muted">Racial modifiers add to your scores automatically, so enter your <em>base</em> (rolled or point-buy) scores on the Character tab. Characters imported from the spreadsheet already have racial modifiers inside their base scores, so leave these at 0 for them.</p>`,
      { cls: 'span-2' });

    const bonusHtml = bonusEditor('race/bonuses', r.bonuses, { fixedType: 'Racial', label: true });
    const bonuses = card('Racial Bonuses', (bonusHtml || '<p class="small muted">No racial bonuses yet. Apply a race above, or add your own.</p>') +
      `<p class="small muted">These count as racial bonuses: two racial bonuses to the same thing don't stack, but they stack with every other type. "Situational" entries are reminders shown on the Play tab and don't change any numbers.</p>`,
      { tools: `<button class="btn small" data-action="add-bonus" data-list="race/bonuses" data-type="Racial">+ Bonus</button>`, cls: 'span-2' });

    const raceWhy = racePlayReason();
    const list = ch.racialFeatures.map((x, i) => `<div class="list-row feature-row has-play">${inp(`racialFeatures/${i}/name`, { ph: 'Feature' })}${area(`racialFeatures/${i}/text`, { rows: 3, ph: 'Description' })}${playFlagBtn(x, i, raceWhy, 'racialFeatures', 'Classes & Features')}${removeBtn('racialFeatures', i)}</div>`).join('') || '<p class="small muted">None yet.</p>';
    const feats = card('Racial Features', list, { tools: `<button class="btn small" data-action="add" data-list="racialFeatures">+ Feature</button>`, cls: 'span-2' });
    return `<div class="grid two">${main}${bonuses}${feats}</div>`;
  }
  async function applyRacePreset(name) {
    await window.PF_RACES.load();
    const hit = window.PF_RACES.find(name);
    if (!hit) { toast('Choose a race first.'); return; }
    const p = hit.preset; name = hit.name;
    const ch = App.ch, r = ch.race;
    const imported = ch.source === 'autosheet-xlsx';
    const choice = await choiceDialog(`Apply ${name}`,
      `<p class="small">${imported ? 'This character was imported from the spreadsheet, where racial ability modifiers and bonus skill ranks are already part of the base scores. ' : ''}Anything already on the Race tab is replaced.</p>`,
      [
        { v: 'all', l: 'Everything', desc: `Ability modifiers, bonus skill ranks, racial bonuses, size, speed, senses and features. Best for a new character.${p.source ? ` (${p.source}: check the racial traits; situational ones come in switched off, with a switch on the Play tab.)` : ''}` },
        { v: 'nomods', l: 'Everything except ability modifiers and skill ranks', desc: 'For characters whose base scores already include their race (imported from the spreadsheet).' },
        { v: 'features', l: 'Features and senses only', desc: 'Adds the racial features text. No numbers change.' },
      ], imported ? 'nomods' : 'all');
    if (!choice) return;
    applyRaceTo(ch, p, name, choice);
    changed(true);
    toast(choice === 'all' && p.flex ? `${name} applied. Pick which ability gets the +2.` : `${name} applied.`);
  }
  // Fill the Race tab from a preset: 'all', 'nomods' (no ability modifiers or skill ranks) or 'features' (text only)
  function applyRaceTo(ch, p, name, choice) {
    const r = ch.race;
    r.preset = name;
    ch.info.race = name;
    r.senses = p.senses || '';
    ch.racialFeatures = p.features.map(([n, t]) => ({ name: n, text: t }));
    if (!ch.languages) ch.languages = p.languages;
    if (choice !== 'features') {
      r.bonuses = p.bonuses.map(b => Object.assign({ label: '', active: true, skill: '', weapon: '', text: '' }, b));
      ch.info.size = p.size; ch.info.speeds.base = p.speed;
      for (const [mode, ft] of Object.entries(p.speeds || {})) ch.info.speeds[mode] = ft;
      if (p.slowAndSteady) ch.movement.ignoreArmor = 'Slow and Steady (ignore Encumbrance/Heavy/Medium)';
      else if (String(ch.movement.ignoreArmor || '').startsWith('Slow and Steady')) ch.movement.ignoreArmor = '';
    }
    if (choice === 'all') {
      r.abilityMods = Object.assign({ str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, p.abilityMods);
      r.flex = !!p.flex; r.flexAbility = '';
      r.skillRanksPerLevel = p.skillRanksPerLevel || 0;
    } else {
      r.abilityMods = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
      r.flex = false; r.flexAbility = ''; r.skillRanksPerLevel = 0;
    }
  }


  // ----- Skills
  function renderSkills() {
    const d = App.d, ch = App.ch;
    const bg = d.skillRanks.background;
    const row = (s, i, spec) => {
      const base = spec ? `specialty/${i}` : `skills/${s.name}`;
      const dpath = spec ? `specialty/${i}` : `skills/${i}`;
      const nameCell = spec
        ? `<div class="inline" style="flex-wrap:nowrap">${sel(`specialty/${i}/base`, M.SPECIALTY_SKILLS, { blank: false, rerender: true, aria: 'Skill type' })}${inp(`specialty/${i}/detail`, { ph: 'specialty', aria: 'Specialty' })}</div>`
        : `${esc(s.name)}${s.trained ? ' <span class="sub" title="Trained only">*</span>' : ''}${s.acp ? ' <span class="sub" title="Armor check penalty applies">†</span>' : ''}`;
      return `<tr data-skill-row="${dpath}">
        <td title="${s.fromClass ? 'Class skill' : 'Mark as class skill'}">${s.fromClass ? '<span class="cs-dot">●</span>' : chk(`${base}/classSkill`, { aria: 'Class skill' })}</td>
        <td class="l">${nameCell}</td>
        <td><button class="roll" data-action="roll-check" data-label="${esc(spec ? (s.label) : s.name)}" data-mod="${dpath}/total" data-roll-disabled="${dpath}/total"><span data-out="${dpath}/total" data-fmt="sign">${esc(fmt(s.total, 'sign'))}</span></button></td>
        <td>${inp(`${base}/ranks`, { type: 'num', aria: 'Ranks' })}</td>
        <td><span class="sub">${esc(s.ability)}</span> ${out(`${dpath}/abilityMod`, 'sign')}</td>
        <td>${out(`${dpath}/cls`, 'sign')}</td>
        <td>${inp(`${base}/misc`, { type: 'num', aria: 'Misc' })}</td>
        <td>${out(`${dpath}/temp`, 'sign')}</td>
        <td>${out(`${dpath}/sizeArmor`, 'sign')}</td>
        <td>${spec ? removeBtn('specialty', i, 'skill') : ''}</td></tr>`;
    };
    const head = `<thead><tr><th title="Class skill">CS</th><th class="l">Skill</th><th>Total</th><th>Ranks</th><th>Ability</th><th>Class</th><th>Misc</th><th title="From the Buffs tab">Temp</th><th title="Size and armor check penalty">Size/Armor</th><th></th></tr></thead>`;
    const advRows = d.skills.map((s, i) => (!bg || !s.background) ? row(s, i, false) : '').join('');
    const bgRows = d.skills.map((s, i) => (bg && s.background) ? row(s, i, false) : '').join('');
    const specRows = d.specialty.map((s, i) => row(s, i, true)).join('');
    const summary = `<div class="inline"><span>Ranks used: <strong><span data-out="skillRanks/used">${d.skillRanks.used}</span> / <span data-out="skillRanks/available">${d.skillRanks.available}</span></strong></span>
      ${bg ? `<span>Background ranks: <strong><span data-out="skillRanks/bgUsed">${d.skillRanks.bgUsed}</span> / <span data-out="skillRanks/bgAvailable">${d.skillRanks.bgAvailable}</span></strong></span>` : ''}
      <span class="muted small">Skill system: ${esc(ch.settings.skillSystem)} (change on the Settings tab)</span></div>`;
    const main = card(bg ? 'Adventure Skills' : 'Skills', `${summary}<div class="scroll-x" style="margin-top:8px"><table>${head}<tbody>${advRows}${bg ? '' : specRows}</tbody></table></div>
      <p class="small muted">* trained only &nbsp; † armor check penalty applies &nbsp; ● class skill from your classes. Tick the box to add a class skill from a domain, trait or archetype.</p>`,
      { tools: bg ? '' : `<button class="btn small" data-action="add-specialty">+ Craft / Lore / Perform / Prof</button>` });
    const bgCard = bg ? card('Background Skills', `<div class="scroll-x"><table>${head}<tbody>${bgRows}${specRows}</tbody></table></div>`,
      { tools: `<button class="btn small" data-action="add-specialty">+ Craft / Lore / Perform / Prof</button>` }) : '';
    const langs = card('Languages', inp('languages', { ph: 'Common, Elven…' }));
    return `<div class="grid">${main}${bgCard}${langs}</div>`;
  }

  // ----- Combat
  function enhOptions() { return [{ v: '0', l: '+0' }, { v: 'Masterwork', l: 'Masterwork' }].concat([1, 2, 3, 4, 5].map(x => ({ v: String(x), l: '+' + x }))); }
  const ENC_OPTIONS = [{ v: 'Auto', l: 'Auto (from gear)' }, 'Light', 'Medium', 'Heavy', 'Overloaded'];
  function renderCombat() {
    const ch = App.ch, d = App.d;
    const cats = D.attackCategories.map(c => ({ v: c.name, l: c.name.replace(/\s*\(.*\)$/, '') }));
    const weapons = ch.weapons.map((w, i) => {
      // Group formulas by the ability used to hit (STR, DEX, INT…) so long lists stay readable.
      const order = ['STR to hit', 'DEX to hit', 'CON to hit', 'INT to hit', 'WIS to hit', 'CHA to hit', 'Spellcasting', 'Other'];
      const opts = E.attackOptions(ch, w.category).map((o, k) => ({ v: o.label, l: o.label, g: window.PF_ATTACK_GROUP(o.label), k }))
        .sort((a, b) => (order.indexOf(a.g) - order.indexOf(b.g)) || (a.k - b.k));
      return `<div class="weapon">
        <div class="weapon-grid">
          ${field('Weapon', inp(`weapons/${i}/name`, { ph: 'Longsword +1', list: 'srd-weapons', title: 'Pick a weapon from the list to fill in its dice, crit, range, type and weight' }))}
          ${field('Enh.', sel(`weapons/${i}/enh`, enhOptions(), { blank: false }))}
          ${field('Misc atk', inp(`weapons/${i}/mAtk`, { type: 'num' }))}
          ${field('Misc dmg', inp(`weapons/${i}/mDmg`, { type: 'num' }))}
          ${field('Attack type', sel(`weapons/${i}/category`, cats, { rerender: true, blank: '— choose —' }))}
          ${field('Formula', sel(`weapons/${i}/formula`, opts, { blank: w.category ? '— choose —' : 'pick an attack type first' }))}
        </div>
        <div class="weapon-grid2">
          ${field('Damage dice', inp(`weapons/${i}/dice`, { ph: '1d8' }))}${field('Crit range', inp(`weapons/${i}/crit`, { ph: '19-20' }))}
          ${field('Multiplier', inp(`weapons/${i}/mult`, { ph: 'x2' }))}${field('Range', inp(`weapons/${i}/range`))}${field('Type', inp(`weapons/${i}/type`, { ph: 'S, P, B' }))}
          ${field('Special', inp(`weapons/${i}/special`, { ph: weaponSpecial(w, true) || 'trip, reach…', title: 'Special weapon qualities (trip, reach, brace, disarm…). Blank shows the rules\' list in grey.' }))}
          ${field('Damage override', inp(`weapons/${i}/dmgOverride`, { ph: 'e.g. 2d6+5', title: 'Replaces the calculated damage' }))}
          ${field('Weight', inp(`weapons/${i}/weight`, { type: 'num', ph: 'lb', title: 'Counts toward your load while carried' }))}
          <label class="field">Carried<input type="checkbox" data-bind="weapons/${i}/carried" data-type="bool"${w.carried !== false ? ' checked' : ''} title="Uncheck for weapons left behind (they stop counting toward your load)"></label>
          ${(() => { const [how, paid] = gotCells(`weapons/${i}`, w, 'weapon'); const pr = gearPrice(w, 'weapon'); return field('Got', how) + `<label class="field" title="What you paid, in gp${pr ? ` (it's worth ${pr} gp)` : ''}">Paid${paid}</label>`; })()}
          ${ammoField(w, i)}
        </div>
        ${weaponMagicRow(w, i, d.weapons[i])}
        <div class="result">
          <span class="atk" data-out="weapons/${i}/attackText" data-fmt="">${esc(fmt(d.weapons[i] && d.weapons[i].attackText))}</span>
          <span class="muted">dmg</span> <span data-out="weapons/${i}/damageText" data-fmt="">${esc(fmt(d.weapons[i] && d.weapons[i].damageText))}</span>
          <span class="spacer" style="flex:1"></span>
          <button class="btn small primary" data-action="attack" data-i="${i}" data-mode="full" title="Shift-click for a private roll">Full attack</button>
          <button class="btn small" data-action="attack" data-i="${i}" data-mode="single">Single attack</button>
          <button class="btn small" data-action="attack" data-i="${i}" data-mode="damage">Damage</button>
          ${removeBtn('weapons', i, 'weapon')}
        </div></div>`;
    }).join('');
    const weaponsCard = card('Attacks', (weapons || '<p class="muted">No weapons yet. Click <strong>+ Weapon</strong> to add one.</p>') + `<div style="margin-top:10px">${field('Attack notes', area('attackNotes', { rows: 2 }))}</div>`,
      { tools: `<span class="small muted">BAB ${sign(d.bab)} · CMB ${sign(d.cmb)}${(() => { const gp = gearPaid(ch); return gp.n ? ` · <span title="What you paid for the ${gp.n} weapon${gp.n === 1 ? '' : 's'}, armor and items marked bought, crafted or found (worth ${gp.worth} gp)">gear paid ${gp.paid} gp</span>` : ''; })()}</span><button class="btn small" data-action="add-weapon">+ Weapon</button>`, cls: 'span-2' });

    const toggles = card('Buffs', `<div class="chips">${ch.effects.map((e, i) =>
      `<label class="chip${e.active ? ' on' : ''}"><input type="checkbox" data-bind="effects/${i}/active" data-type="bool" data-rerender${e.active ? ' checked' : ''}>${esc(e.name || 'Buff')}</label>`).join('') || '<span class="small muted">No effects yet.</span>'}</div>
      <p class="small muted">Switch buffs on and off here. Power Attack, Combat Expertise and Deadly Aim scale with your BAB; edit any of them, or add your own, on the Buffs tab.</p>`,
      { tools: `<button class="btn small ghost" data-action="tab" data-tab="effects">Edit</button>` });
    const conds = card('Conditions', `<div class="chips">${D.conditions.map(c =>
      `<button class="chip cond${ch.conditions.includes(c.name) ? ' on' : ''}" data-action="toggle-condition" data-name="${esc(c.name)}">${esc(c.name)}</button>`).join('')}</div>
      <div class="fields" style="margin-top:10px">${field('Negative levels', inp('negativeLevels', { type: 'num' }))}</div>`);

    const armorRow = (k, table, label) => {
      const items = table === 'armor'
        ? D.armor.map(a => ({ v: a.name, l: `${a.name} (+${a.ac})`, g: a.type }))
        : D.shields.filter(s => s.name !== '(no shield)').map(s => ({ v: s.name, l: `${s.name} (+${s.ac})` }));
      const mats = D.materials.filter(m => table === 'armor' ? !m.shield || m.type !== '-' : m.shield).map(m => ({ v: m.name, l: m.name + (m.type && m.type !== '-' ? ` (${m.type})` : '') }));
      const p = `armor/${k}`;
      return `<tr><td class="l">${inp(`${k}/name`, { ph: label })}</td>
        <td>${sel(`${k}/item`, items, { rerender: false, blank: '— none —' })}</td>
        <td>${sel(`${k}/material`, mats, { blank: '—' })}</td>
        <td>${sel(`${k}/enh`, [{ v: 0, l: '+0' }, { v: 'Mwk', l: 'Mwk' }, 1, 2, 3, 4, 5].map(x => typeof x === 'object' ? x : { v: x, l: '+' + x }), { blank: false, type: 'numOrText' })}</td>
        <td>${inp(`${k}/mSkill`, { type: 'num', aria: 'Misc skill' })}</td><td>${inp(`${k}/mDex`, { type: 'num', aria: 'Misc max dex' })}</td>
        <td>${out(p + '/ac', 'sign')}</td><td>${out(p + '/acp')}</td><td>${out(p + '/maxDex')}</td><td>${out(p + '/asf', 'pct')}</td>
        <td>${inp(`${k}/weight`, { type: 'num', ph: (() => { const w = d.gear[k + 'Default']; return w === null ? '?' : String(w); })(), aria: 'Weight', title: 'Weight in lb. Blank uses the standard weight shown' })}</td>
        ${gotCells(k, ch[k], 'armor').map(c => `<td>${c}</td>`).join('')}
        <td>${String(ch[k].item || ch[k].name || '').trim() ? `<button class="btn small ghost" data-action="armor-off" data-k="${k}" title="Take it off: it moves to your spare armor and shields (still carried)">Take off</button>` : ''}</td></tr>`;
    };
    // Armor and shields carried but not worn: Wear swaps one with what you have on
    const spareRow = (x, j) => {
      const table = x.kind === 'shield' ? 'shields' : 'armor', p = `armorSpare/${j}`;
      const items = table === 'armor'
        ? D.armor.map(a => ({ v: a.name, l: `${a.name} (+${a.ac})`, g: a.type }))
        : D.shields.filter(s => s.name !== '(no shield)').map(s => ({ v: s.name, l: `${s.name} (+${s.ac})` }));
      const mats = D.materials.filter(m => table === 'armor' ? !m.shield || m.type !== '-' : m.shield).map(m => ({ v: m.name, l: m.name + (m.type && m.type !== '-' ? ` (${m.type})` : '') }));
      const defW = E.armorDefaultWeight(x, x.kind === 'shield' ? 'shield' : 'armor');
      return `<tr class="spare-tr"><td class="l">${inp(`${p}/name`, { ph: x.kind === 'shield' ? 'Spare shield' : 'Spare armor' })}</td>
        <td>${sel(`${p}/item`, items, { rerender: true, blank: '— none —' })}</td>
        <td>${sel(`${p}/material`, mats, { blank: '—' })}</td>
        <td>${sel(`${p}/enh`, [{ v: 0, l: '+0' }, { v: 'Mwk', l: 'Mwk' }, 1, 2, 3, 4, 5].map(v => typeof v === 'object' ? v : { v, l: '+' + v }), { blank: false, type: 'numOrText' })}</td>
        <td colspan="2" class="small muted">${x.kind === 'shield' ? 'shield' : 'armor'}, not worn</td>
        <td colspan="2"><label class="inline small" title="Uncheck for armor left at home or on a mount: it stops counting toward your load"><input type="checkbox" data-bind="${p}/carried" data-type="bool"${x.carried !== false ? ' checked' : ''}> carried</label></td>
        <td colspan="2"><button class="btn small" data-action="armor-wear" data-j="${j}" title="Wear this ${x.kind === 'shield' ? 'shield' : 'armor'}; what you have on now moves here">Wear</button></td>
        <td>${inp(`${p}/weight`, { type: 'num', ph: defW === null ? '?' : String(defW), aria: 'Weight' })}</td>
        ${gotCells(p, x, 'armor').map(c => `<td>${c}</td>`).join('')}
        <td><button class="icon-btn" data-action="armor-spare-remove" data-j="${j}" aria-label="Remove" title="Remove">✕</button></td></tr>
        <tr class="magic-tr"><td colspan="14">${armorMagicRow(x.kind === 'shield' ? 'shield' : 'armor', p, x)}</td></tr>`;
    };
    const armor = card('Armor & Shield', `<div class="scroll-x"><table>
      <thead><tr><th class="l">Name</th><th>Item</th><th>Material</th><th>Enh.</th><th title="Misc skill penalty adjustment">mSkill</th><th title="Misc max Dex adjustment">mDex</th><th>AC</th><th>ACP</th><th>Max Dex</th><th>ASF</th><th title="Weight in lb.">Wt</th><th title="Bought, crafted (a third of the price; half for magic armor) or found">Got</th><th title="What you paid, in gp">Paid</th><th></th></tr></thead>
      <tbody>${armorRow('armor', 'armor', 'Armor')}<tr class="magic-tr"><td colspan="14">${armorMagicRow('armor')}</td></tr>
        ${armorRow('shield', 'shields', 'Shield')}<tr class="magic-tr"><td colspan="14">${armorMagicRow('shield')}</td></tr>
        ${(ch.armorSpare || []).length ? `<tr><th class="l" colspan="14">Spare armor and shields</th></tr>${ch.armorSpare.map(spareRow).join('')}` : ''}</tbody></table></div>
      <div class="inline" style="margin-top:6px"><button class="btn small" data-action="armor-spare-add" data-kind="armor">+ Armor</button><button class="btn small" data-action="armor-spare-add" data-kind="shield">+ Shield</button>
        <span class="small muted">Extra armor and shields you carry. <strong>Wear</strong> swaps one with what you have on; only what you wear counts for AC.</span></div>
      ${(d.magicDefenses || []).length ? `<p class="small" style="margin:6px 0 0"><strong>From armor abilities:</strong> ${esc(d.magicDefenses.join(', '))}</p>` : ''}
      <div class="fields" style="margin-top:8px">
        ${field('Encumbrance', sel('movement/encumbrance', ENC_OPTIONS, { blank: false, rerender: true }))}${field('Load now', out('armor/encumbrance'))}
        ${field('Ignore armor for speed', sel('movement/ignoreArmor', ['Slow and Steady (ignore Encumbrance/Heavy/Medium)', 'Armor Training II (ignore Heavy/Medium)', 'Armor Training I (ignore Medium)'], { blank: 'No' }))}
        ${field('Armor category', out('armor/armorCat'))}${field('Total ACP', out('armor/acp'))}${field('Spell failure', out('armor/asf', 'pct'))}
      </div>
      <div style="margin-top:8px">${field('Armor notes', area('armorNotes', { rows: 2 }))}</div>`, { cls: 'span-2' });

    const modes = ['fly', 'swim', 'burrow', 'climb'];
    const speedRows = `<tr><td class="l">Land</td><td>${inp('info/speeds/base', { type: 'num' })}</td><td>${out('speed/land', 'ft')}</td><td>${out('speed/charge', 'ft')}</td><td>${out('speed/run', 'ft')}</td></tr>` +
      modes.map(k => `<tr><td class="l">${k[0].toUpperCase() + k.slice(1)}</td><td>${inp('info/speeds/' + k, { type: 'num' })}</td>
        <td>${out(`speed/modes/${k}/move`, 'ft')}</td><td>${out(`speed/modes/${k}/charge`, 'ft')}</td><td>${out(`speed/modes/${k}/run`, 'ft')}</td></tr>`).join('');
    const move = card('Movement', `<table><thead><tr><th class="l">Mode</th><th>Base</th><th>Move</th><th>Charge</th><th>Run</th></tr></thead><tbody>${speedRows}</tbody></table>
      <div class="fields" style="margin-top:8px">
        ${field('Flight maneuverability', sel('movement/flight', ['Clumsy', 'Poor', 'Average', 'Good', 'Perfect'], { blank: false }))}
        ${field('Run multiplier', inp('movement/runMult', { type: 'num', ph: 'auto' }))}
        ${field('Charge bonus distance', inp('movement/chargeBonus', { type: 'num' }))}
      </div>`);

    return `<div class="grid two">${weaponsCard}${toggles}${conds}${armor}${move}</div>`;
  }

  // ----- Magic abilities on weapons, armor and shields (Combat tab)
  function abilityChip(path, a) {
    const label = a.raw || a.n;
    return `<span class="chip on magic-chip" title="${esc(a.note || '')}">${esc(label)}${a.b ? ` <span class="sub">+${a.b}</span>` : a.gp ? ` <span class="sub">${a.gp.toLocaleString()} gp</span>` : ''}<button class="chip-x" data-action="ability-remove" data-path="${path}" data-name="${esc(a.raw)}" aria-label="Remove ${esc(label)}">✕</button></span>`;
  }
  function magicInfo(enh, have, armor, extra) {
    const MAG = window.PF_MAGIC, pr = MAG.magicPrice(enh, have, armor);
    const bits = [];
    if (pr.bonus) bits.push(`+${pr.bonus} total`);
    if (pr.gp) bits.push(`${pr.gp.toLocaleString()} gp of magic${armor ? ' (+150 masterwork)' : ' (+300 masterwork)'}`);
    if (extra) bits.push(extra);
    const warn = pr.needsEnh ? ' <span class="tag warn">needs at least a +1 enhancement bonus</span>' : pr.tooHigh ? ' <span class="tag warn">more than +10 in all</span>' : '';
    return (bits.length ? `<span class="small muted">${esc(bits.join(' · '))}</span>` : '') + warn;
  }
  function weaponMagicRow(w, i, dw) {
    const MAG = window.PF_MAGIC;
    if (!MAG) return '';
    const path = `weapons/${i}/abilities`, have = MAG.weaponAbilities(w), names = new Set(have.map(a => a.n));
    const opts = [1, 2, 3, 4, 5].map(b => { const g = MAG.WEAPON.filter(a => a.b === b && !names.has(a.n)); return g.length ? `<optgroup label="+${b} bonus">${g.map(a => `<option value="${esc(a.n)}" title="${esc(a.note)}">${esc(a.n)}${a.only ? ` (${a.only})` : ''}</option>`).join('')}</optgroup>` : ''; }).join('');
    const threat = dw && dw.crit && dw.crit !== (String(w.crit || '').trim() || '20') ? `threat range ${dw.crit}` : '';
    return `<div class="magic-row"><span class="small"><strong>Magic abilities</strong></span>${have.map(a => abilityChip(path, a)).join('')}
      <select class="ability-add" data-path="${path}" aria-label="Add a magic ability to this weapon" style="width:auto"><option value="">+ Ability…</option>${opts}</select>
      ${names.has('Bane') ? `<label class="mini-field">Bane against${inp(`weapons/${i}/baneVs`, { ph: 'undead, giants…', aria: 'Bane against' })}</label>` : ''}
      ${magicInfo(w.enh, have, false, threat)}</div>${boostRow(w, i)}`;
  }
  // ----- Temporary weapon boosts: divine bond, arcane pool, sacred weapon, (greater) magic weapon.
  // budget: from class levels (start at level `start`, +1 every `every` levels) or caster level; enh and abilities spend it
  const BOOSTS = [
    { n: 'Divine bond', cls: /^paladin/i, start: 5, every: 3, note: 'Paladin (weapon bond): a standard action, 1 minute per paladin level, once a day plus once more every 4 levels after 5th. +1 at 5th level and +1 more every 3 levels (+6 at 20th), as enhancement (to +5) or these abilities: axiomatic, brilliant energy, defending, disruption, flaming, flaming burst, holy, keen, merciful, speed.' },
    { n: 'Arcane pool', cls: /^magus/i, start: 1, every: 4, note: 'Magus: a swift action and 1 arcane pool point, for 1 minute. +1 at 1st level and +1 more every 4 levels (+5 at 17th), as enhancement (to +5) or from 5th level these abilities: dancing, flaming, flaming burst, frost, icy burst, keen, shock, shocking burst, speed, vorpal.' },
    { n: 'Sacred weapon', cls: /^warpriest/i, start: 4, every: 4, note: 'Warpriest: a swift action, for a number of rounds a day equal to warpriest level. +1 at 4th level and +1 more every 4 levels (+5 at 20th), as enhancement (to +5) or abilities such as brilliant energy, defending, disruption, flaming, frost, keen, shock, and holy, unholy, axiomatic or anarchic matching your deity.' },
    { n: 'Greater magic weapon', cl: true, note: 'Spell: +1 enhancement bonus per 4 caster levels (+5 at most) for 1 hour per level. Enhancement only.' },
    { n: 'Magic weapon', fixed: 1, note: 'Spell: +1 enhancement bonus for 1 minute per level.' },
  ];
  function boostBudget(p) {
    if (!p) return 1;
    if (p.fixed) return p.fixed;
    if (p.cl) return Math.max(1, Math.min(5, Math.floor((App.d.spells.cl || App.d.level || 4) / 4)));
    const lv = App.d.classes.filter(c => c.data && p.cls.test(c.name)).reduce((t, c) => t + (c.level || 0), 0);
    return lv >= p.start ? Math.min(6, 1 + Math.floor((lv - p.start) / p.every)) : 1;
  }
  function boostRow(w, i) {
    const MAG = window.PF_MAGIC, b = w.boost;
    if (!b) {
      const mine = BOOSTS.filter(p => p.cls && App.d.classes.some(c => c.data && p.cls.test(c.name)));
      const list = mine.concat(BOOSTS.filter(p => !mine.includes(p)));
      return `<div class="boost-row"><select class="boost-add" data-i="${i}" aria-label="Add a temporary boost to this weapon" style="width:auto" title="Divine bond, arcane pool and the like: extra enhancement and abilities while it's switched on, instead of a second copy of the weapon">
        <option value="">+ Temporary boost (divine bond, arcane pool…)</option>${list.map(p => `<option value="${esc(p.n)}" title="${esc(p.note)}">${esc(p.n)}${p.cls || p.cl ? ` (+${boostBudget(p)})` : ''}</option>`).join('')}<option value="custom">Other…</option></select></div>`;
    }
    const p = `weapons/${i}/boost`, have = MAG.weaponAbilities({ abilities: b.abilities || [] }), names = new Set(have.map(a => a.n).concat(MAG.weaponAbilities(w).map(a => a.n)));
    const used = Math.max(0, +b.enh || 0) + have.reduce((t, a) => t + (a.b || 0), 0), budget = Math.max(0, +b.budget || 0);
    const opts = [1, 2, 3, 4, 5].map(c => { const g = MAG.WEAPON.filter(a => a.b === c && !names.has(a.n)); return g.length ? `<optgroup label="+${c}">${g.map(a => `<option value="${esc(a.n)}" title="${esc(a.note)}">${esc(a.n)}</option>`).join('')}</optgroup>` : ''; }).join('');
    const preset = BOOSTS.find(x => x.n === b.name);
    const base = E.isNum(w.enh) ? +w.enh : 0, over5 = base + Math.max(0, +b.enh || 0) > 5;
    return `<div class="boost-row${b.on ? ' on' : ''}">
      <button class="chip boost-chip${b.on ? ' on' : ''}" data-action="boost-toggle" data-i="${i}" aria-pressed="${!!b.on}" title="${b.on ? 'On: the attack uses it. Click to switch it off.' : 'Click to switch it on (takes one use from a matching resource, if you track one).'}">✦ ${esc(b.name || 'Boost')} ${b.on ? 'on' : 'off'}</button>
      <label class="mini-field">Name${inp(`${p}/name`, { ph: 'Divine bond', aria: 'Boost name' })}</label>
      <label class="mini-field" title="How much it can add in all (enhancement plus abilities)">Total +${inp(`${p}/budget`, { type: 'num', aria: 'Total bonus it can add' })}</label>
      <label class="mini-field" title="Added to the weapon's enhancement bonus (+5 at most in all)">Enhancement +${sel(`${p}/enh`, [0, 1, 2, 3, 4, 5].map(x => ({ v: x, l: String(x) })), { blank: false, type: 'num', rerender: true })}</label>
      ${have.map(a => abilityChip(`${p}/abilities`, a)).join('')}
      <select class="ability-add" data-path="${p}/abilities" aria-label="Add an ability to the boost" style="width:auto"><option value="">+ Ability…</option>${opts}</select>
      <span class="small ${used > budget ? 'bad' : 'muted'}">uses +${used} of +${budget}</span>${over5 ? ' <span class="tag warn">enhancement over +5</span>' : ''}
      <button class="icon-btn" data-action="boost-remove" data-i="${i}" title="Remove the boost" aria-label="Remove the boost">✕</button>
      ${preset ? `<p class="small muted" style="flex-basis:100%;margin:0">${esc(preset.note)}</p>` : ''}</div>`;
  }
  function armorMagicRow(k, at, x0) {
    const MAG = window.PF_MAGIC, x = x0 || App.ch[k], base = at || k;
    if (!MAG || !x) return '';
    const path = `${base}/abilities`, have = MAG.armorAbilities(x), raws = new Set(have.map(a => a.raw.toLowerCase())), names = new Set(have.map(a => a.n));
    const fits = a => (k === 'shield' || !a.shield);
    const choices = a => (a.pick === 'energy' ? MAG.ENERGY.map(e => `${a.n}: ${e}`) : [a.n]).filter(v => !raws.has(v.toLowerCase()) && !(a.pick !== 'energy' && names.has(a.n)));
    const group = (label, list) => { const o = list.flatMap(a => choices(a).map(v => `<option value="${esc(v)}" title="${esc(a.note)}">${esc(v)}</option>`)); return o.length ? `<optgroup label="${label}">${o.join('')}</optgroup>` : ''; };
    const opts = [1, 2, 3, 4, 5].map(b => group(`+${b} bonus`, MAG.ARMOR.filter(a => a.b === b && fits(a)))).join('') + group('Priced in gp', MAG.ARMOR.filter(a => !a.b && fits(a)));
    return `<div class="magic-row"><span class="small"><strong>${k === 'shield' ? 'Shield' : 'Armor'} abilities</strong></span>${have.map(a => abilityChip(path, a)).join('')}
      <select class="ability-add" data-path="${path}" aria-label="Add a magic ability to the ${k}" style="width:auto"><option value="">+ Ability…</option>${opts}</select>
      ${magicInfo(x.enh, have, true)}</div>`;
  }

  // ----- Spells
  function renderSpells() {
    const ch = App.ch, d = App.d, sc = ch.spellcasting, sp = d.spells;
    const clsNames = ch.classes.map(c => c.name).filter(Boolean);
    const header = card('Spellcasting', `<div class="fields">
        ${field('Casting class', sel('spellcasting/className', clsNames, { rerender: true, blank: '— none —' }))}
        ${field('Casting ability', sel('spellcasting/ability', M.ABILITIES.map(a => ({ v: a, l: M.ABILITY_NAMES[a] })), { blank: false }))}
        ${field('Class level misc', inp('spellcasting/classLevelMisc', { type: 'num' }))}
        ${field('Caster level misc', inp('spellcasting/clMisc', { type: 'num' }))}
      </div>
      <div class="tiles" style="margin-top:10px">
        <div class="tile"><div class="label">Class level</div><div class="value">${out('spells/classLevel', '', '')}</div></div>
        <div class="tile"><div class="label">Caster level</div><div class="value">${rollBtn('Caster level check', 'spells/cl')}</div></div>
        <div class="tile"><div class="label">Concentration</div><div class="value">${rollBtn('Concentration', 'spells/concentration')}</div></div>
        <div class="tile"><div class="label">Ability mod</div><div class="value">${out('spells/castMod', 'sign', '')}</div></div>
        <div class="tile"><div class="label">Spell failure</div><div class="value">${out('spells/asf', 'pct', '')}</div></div>
      </div>
      ${metamagicChips()}
      ${sp.data && sp.data.stat && sp.data.stat.toLowerCase() !== sc.ability ? `<p class="small muted">${esc(sp.className)} usually casts with ${esc(sp.data.stat)}.</p>` : ''}`,
      { cls: 'span-2', tools: `${isPreparedCaster() ? '<button class="btn small primary" data-action="prepare-spells" title="Choose how many of each spell you prepare today">Prepare for the day</button>' : ''}<button class="btn small" data-action="rest">Rest (reset slots &amp; resources)</button>
        <label class="inline small"><input type="checkbox" data-action="toggle-all-levels"${App.showAllSpellLevels ? ' checked' : ''}> Show all levels</label>` });

    const blocks = sc.levels.map((lv, L) => {
      const info = sp.levels[L];
      const show = App.showAllSpellLevels || info.perDay !== null || lv.spells.length || (L === 0 && sp.data);
      if (!show) return '';
      const perDayNum = L > 0 && typeof info.perDay === 'number' ? info.perDay : 0;
      const pips = perDayNum > 0 ? `<span class="slot-pips" title="Slots used today">${Array.from({ length: Math.min(perDayNum, 20) }, (_, k) =>
        `<button class="pip${k < (lv.used || 0) ? ' used' : ''}" data-action="pip" data-l="${L}" data-k="${k}" aria-label="Slot ${k + 1}"></button>`).join('')}</span>` : '';
      const rows = lv.spells.map((s, i) => {
        const open = App.openSpells && App.openSpells.has(s.id);
        const sum = spellSummary(s);
        return `<div class="spell-row">
          ${inp(`spellcasting/levels/${L}/spells/${i}/prepared`, { ph: 'x', aria: 'Prepared marks', title: 'Prepared count, e.g. x or xx' })}
          ${inp(`spellcasting/levels/${L}/spells/${i}/name`, { ph: 'Spell name', aria: 'Spell', list: spellListId(L) })}
          <button class="btn small" data-action="cast" data-l="${L}" data-i="${i}" title="Cast: uses a slot, rolls configured dice, switches on its buff (Shift-click: private)">Cast</button>
          <button class="btn small ghost${open ? ' on' : ''}" data-action="spell-config" data-id="${esc(s.id)}" title="Set up damage, attack roll or buff for this spell" aria-label="Spell setup">⚙</button>
          ${removeBtn(`spellcasting/levels/${L}/spells`, i, 'spell')}
          ${sum || spellLevelNote(s, L) ? `<span class="spell-sum">${esc([spellSchool(s), sum].filter(Boolean).join(' · '))}${spellLevelNote(s, L) ? ` <span class="warn-text">${esc(spellLevelNote(s, L))}</span>` : ''}</span>` : ''}
          ${open ? spellConfig(L, i) : ''}</div>`;
      }).join('');
      return `<div class="spell-level">
        <header><h3>${L === 0 ? 'Cantrips / Orisons' : 'Level ' + L}</h3>
          <span class="small">DC <strong>${out(`spells/levels/${L}/dc`, '', '')}</strong></span>
          <span class="small">Per day <strong>${out(`spells/levels/${L}/perDay`, '', '')}</strong></span>
          <span class="small">${info.known !== null ? 'Known <strong>' + esc(fmt(info.known)) + '</strong>' : ''}</span>
          <label class="small inline" title="Type a number to override the per-day count">override ${inp(`spellcasting/levels/${L}/perDayOverride`, { type: 'num', aria: 'Per day override' })}</label>
          ${pips}
          <span class="spacer" style="flex:1"></span>
          <button class="btn small" data-action="add-spell" data-l="${L}">+ Spell</button></header>
        ${rows || '<p class="small muted" style="margin:0">No spells listed.</p>'}</div>`;
    }).join('');
    const levels = card('Spells', `<div class="grid two">${blocks || '<p class="muted">Pick a casting class above, or tick "Show all levels".</p>'}</div>`,
      { cls: 'span-2', tools: `<button class="btn small ghost" data-action="srd-fill-spells" title="Sets up dice, saves, durations, touch attacks and buffs from the SRD for spells and spell-like abilities that don't have them. Nothing you've set is overwritten.">Fill in from SRD</button>` });

    const sla = card('Spell-like Abilities', sc.sla.map((g, gi) => `<h3 style="margin:8px 0 4px">${esc(g.label)}</h3>
      ${g.items.map((it, i) => {
        const p = `spellcasting/sla/${gi}/items/${i}`, open = App.openSpells && App.openSpells.has(it.id), sum = spellSummary(it);
        return `<div class="spell-row sla-row">
        ${inp(`${p}/uses`, { ph: 'uses', aria: 'Uses left', title: 'Uses left; counts down when you click Use' })}${inp(`${p}/name`, { ph: 'Ability', aria: 'Name', list: 'srd-spells' })}
        <button class="btn small" data-action="cast-sla" data-g="${gi}" data-i="${i}" title="Use: counts down uses, rolls configured dice, switches on its buff (Shift-click: private)">Use</button>
        <button class="btn small ghost${open ? ' on' : ''}" data-action="spell-config" data-id="${esc(it.id)}" title="Set up damage, attack roll or buff" aria-label="Ability setup">⚙</button>
        ${removeBtn(`spellcasting/sla/${gi}/items`, i, 'ability')}
        ${sum ? `<span class="spell-sum">${esc(sum)}</span>` : ''}
        ${open ? spellConfigAt(p, it, true) : ''}</div>`;
      }).join('')}
      <button class="btn small" data-action="add-sla" data-g="${gi}">+ ${esc(g.label)}</button>`).join(''));
    const notes = card('Spellcasting Notes', area('spellcasting/notes', { rows: 8 }));
    return `<div class="grid two">${header}${ext('PF_BOOK', 'card')}${levels}${sla}${notes}</div>`;
  }

  // ----- Effects
  function effectCells(listPath, i, row, auto) {
    return M.EFFECT_COLS.map(c => {
      const v = row.v ? row.v[c.key] : '';
      const isF = typeof v === 'string' && /[a-z(]/i.test(v) && !/^\s*x/i.test(v);
      const res = isF ? E.evalBonus(v, App.d.formulaVars) : null;
      const title = isF ? (res === null ? `"${v}" isn't a formula the sheet understands` : `${v} = ${res}`) : c.title;
      return `<td><input class="n${isF ? ' fx-formula' : ''}${isF && res === null ? ' bad' : ''}" data-bind="${listPath}/${i}/v/${c.key}" data-type="fx" value="${esc(v === undefined ? '' : v)}" aria-label="${esc(c.group + ' ' + c.label)}"${title ? ` title="${esc(title)}"` : ''}>${isF && res !== null ? `<span class="fx-result">${esc(sign(res))}</span>` : ''}</td>`;
    }).join('');
  }
  function renderEffects() {
    const ch = App.ch;
    const groups = [];
    for (const c of M.EFFECT_COLS) { const last = groups[groups.length - 1]; if (last && last.g === c.group) last.n++; else groups.push({ g: c.group, n: 1 }); }
    const head = `<thead><tr class="group-row"><th colspan="3"></th>${groups.map(g => `<th colspan="${g.n}">${esc(g.g)}</th>`).join('')}<th colspan="2"></th></tr>
      <tr><th>On</th><th class="l">Effect</th><th>Type</th>${M.EFFECT_COLS.map(c => `<th title="${esc(c.title || '')}">${esc(c.label)}</th>`).join('')}<th class="l">Skills / Initiative text</th><th></th></tr></thead>`;
    const typeSel = (p) => sel(p, M.BONUS_TYPES, { blank: false });
    const effRows = ch.effects.map((e, i) => `<tr class="${e.active ? '' : 'inactive'}">
      <td>${chk(`effects/${i}/active`, { rerender: true, aria: 'Active' })}</td>
      <td class="l" style="min-width:160px">${inp(`effects/${i}/name`, { ph: 'Belt of Giant Strength +2' })}<button type="button" class="linkish sub" data-action="toggle-effect-bonuses" data-id="${esc(e.id)}" title="Show and edit this effect's bonuses (each with its own type and target)">${(e.bonuses || []).length ? `${e.bonuses.length} bonus${e.bonuses.length === 1 ? '' : 'es'}${e.spellId ? ' from spell' : ''}` : '+ bonuses'} ${App.openEffects && App.openEffects.has(e.id) ? '▴' : '▾'}</button></td>
      <td style="min-width:150px">${typeSel(`effects/${i}/type`)}</td>
      ${effectCells('effects', i, e, false)}
      <td style="min-width:180px">${inp(`effects/${i}/text`, { ph: 'Stealth +4, Initiative +2' })}</td>
      <td>${removeBtn('effects', i, 'buff')}</td></tr>${App.openEffects && App.openEffects.has(e.id) ? `<tr class="effect-bonuses"><td></td><td colspan="${M.EFFECT_COLS.length + 4}"><div class="effect-bonus-box">
        ${bonusEditor(`effects/${i}/bonuses`, e.bonuses || [], { label: true })}
        <div class="inline small bonus-tools"><button class="btn small ghost" data-action="add-bonus" data-list="effects/${i}/bonuses" data-type="Untyped (stacks)">+ Bonus</button>
        <span class="muted">Bonuses here work like feat bonuses: each has its own type and target (a named skill or weapon too).${e.spellId ? ' Casting the spell again replaces them with the spell setup\'s bonuses.' : ''}</span></div></div></td></tr>` : ''}`).join('');
    const totals = `<tr class="totals"><td></td><td class="l">Total (all active)</td><td></td>${M.EFFECT_COLS.map(c => `<td>${out('effectTotals/' + c.key, '', '')}</td>`).join('')}<td></td><td></td></tr>`;
    const missing = M.COMMON_EFFECTS.filter(t => !ch.effects.some(e => e.preset === t.preset));
    const picker = missing.length ? `<select id="common-effect" aria-label="Common buff to add" style="width:auto"><option value="">Add common buff…</option>${missing.map(t => `<option value="${esc(t.preset)}">${esc(t.name)}</option>`).join('')}</select>` : '';
    const effects = card('Buffs', `<p class="small" style="margin-top:0">Switch a row on while it applies: spells, abilities and temporary adjustments. Casting a buff spell adds or switches on its row here (with a timer on the Combat card), and Hero Lab's adjustments land here too. <strong>+ Custom buff</strong> adds one the sheet doesn't know.</p>
      <p class="small muted">Bonuses of the same type don't stack (highest wins), penalties always stack, and Untyped, Dodge and Circumstance bonuses stack. Deflection, Enhancement and Resistance are separate types, so a ring of protection, a belt and a cloak all count. Speed accepts <span class="kbd">x0.5</span> to multiply. The text column applies a number to any skill (or Initiative) it names, e.g. <span class="kbd">Perception, Stealth +2</span>.</p>
      <p class="small muted">Any cell can be a formula with the same variables as bonuses, plus your base speeds (<span class="kbd">speed</span>, <span class="kbd">fly</span>, <span class="kbd">swim</span>, <span class="kbd">burrow</span>, <span class="kbd">climb</span>). Power Attack is <span class="kbd">-(floor(bab/4)+1)</span> to hit and <span class="kbd">2*(floor(bab/4)+1)</span> damage, Studied Target <span class="kbd">1 + floor(slayer/5)</span>, Haste's speed <span class="kbd">min(30, speed)</span>. The calculated value shows under the cell. Delete rows you don't use; <strong>Add common buff</strong> brings them back.</p>
      <div class="scroll-x"><table class="effects-table">${head}<tbody>${effRows}${totals}</tbody></table></div>`,
      { tools: `${picker}<button class="btn small" data-action="add-effect">+ Custom buff</button>` });


    const where = { race: 'Race tab', trait: 'trait, Character tab', feat: 'feat, Feats tab', feature: 'class feature, Character tab',
      worn: 'worn item, Gear tab', misc: 'magic item, Gear tab', item: 'magic item', condition: 'condition, Play or Combat tab', situation: 'attack option, Play tab Combat card' };
    const seen = new Set();
    const active = App.d.rows.filter(r => where[r.src] && !seen.has(r.src + r.name) && seen.add(r.src + r.name));
    const applied = card('Also applied (from other tabs)', active.length ? `<ul>${active.map(r => `<li><strong>${esc(r.name)}</strong> <span class="muted small">(${esc(where[r.src])})</span></li>`).join('')}</ul>`
      : '<p class="muted small">Bonuses from your race, feats, traits, class features, worn items and conditions are listed here when active.</p>');
    return `<div class="grid">${effects}${applied}</div>`;
  }

  // ----- Features & gear
  // Shared help for the bonus editors (Feats, Character and Gear tabs)
  function bonusHelp(what) {
    return `<p class="small muted span-2" style="margin:0">Give ${what} a <strong>bonus</strong> and it changes your numbers: pick what it applies to and a value. Values can be formulas such as <span class="kbd">max(3, level)</span> (Toughness), <span class="kbd">max(1, floor(rogue/2))</span> (Trapfinding: half your rogue levels, at least 1) or <span class="kbd">ranks >= 10 ? 6 : 3</span> (Skill Focus). Click the <strong>?</strong> next to any value for the full list of variables, and the result appears beside it. The <strong>◐</strong> button makes a bonus situational, with a switch on the Play tab. <strong>Add standard bonuses</strong> fills them in for common feats, traits and magic items.</p>`;
  }
  function renderFeats() {
    const filter = `<label class="inline small">Suggest <select id="feat-type-filter" aria-label="Feat types to suggest" style="width:auto"><option value="">all feats</option>${FEAT_TYPES.map(t => `<option${App.featType === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    const feats = card('Feats', featureList('feats'),
      { cls: 'span-2', tools: `${filter}<button class="btn small" data-action="add" data-list="feats">+ Feat</button>` });
    return `<div class="grid two">${bonusHelp('a feat')}${feats}${ext('PF_FEATBOOK', 'card')}</div>`;
  }
  function renderFeatures() {
    const ch = App.ch;
    const resWhy = resourcePlayReason();
    const res = card('Resources', `${ch.resources.map((r, i) => `<div class="list-row res-row">${inp(`resources/${i}/name`, { ph: 'Wand of CLW, Rage rounds…' })}
        <span class="counter"><button class="btn small" data-action="bump" data-path="resources/${i}/uses" data-d="-1" aria-label="Use one">−</button>${inp(`resources/${i}/uses`, { type: 'num', aria: 'Uses' })}<span class="muted">/</span>${inp(`resources/${i}/max`, { type: 'num', aria: 'Max' })}<button class="btn small" data-action="bump" data-path="resources/${i}/uses" data-d="1" aria-label="Add one">+</button></span>
        ${playFlagBtn(r, i, resWhy, 'resources', 'Resources')}${removeBtn('resources', i)}</div>`).join('') || '<p class="small muted">Track charges, rounds per day, scrolls and coins here.</p>'}
      <div class="inline" style="margin-top:10px"><strong>Hero points</strong>
        <span class="counter"><button class="btn small" data-action="bump" data-path="heroPoints/current" data-d="-1">−</button>${inp('heroPoints/current', { type: 'num' })}<span class="muted">/</span>${inp('heroPoints/max', { type: 'num' })}<button class="btn small" data-action="bump" data-path="heroPoints/current" data-d="1">+</button></span></div>`,
      { fold: 'gear:resources', summary: `${ch.resources.length} tracked · hero points ${esc(ch.heroPoints.current)} / ${esc(ch.heroPoints.max)}`,
        tools: `<button class="btn small" data-action="add" data-list="resources">+ Resource</button>` });
    const slots = card('Magic Items Worn', `<p class="small muted" style="margin-top:0">Type or pick an item in any row and it moves to its slot (a cloak to shoulders, a belt to waist). <strong>Sort to slots</strong> does the same for items already listed.</p><div class="worn-list">${featureList('slots')}</div>`,
      { cls: 'span-2', fold: 'gear:worn', summary: (() => { const n = ch.slots.filter(x => String(x.item || '').trim()).length; return `${n} item${n === 1 ? '' : 's'} worn`; })(),
        tools: `<button class="btn small ghost" data-action="sort-worn" title="Move every item the SRD knows to its body slot">Sort to slots</button><button class="btn small" data-action="add" data-list="slots">+ Slot</button>` });
    return `<div class="grid two">${inventoryCard()}${slots}${miscItemsCard()}${res}${ext('PF_ITEMBOOK', 'card')}${bonusHelp('a worn or other magic item')}</div>`;
  }

  // ----- Misc magic items: magic gear that isn't worn (wands, staves, rods, ioun stones, a bag of holding...)
  function miscItemsCard() {
    const ch = App.ch;
    const rows = (ch.miscItems || []).map((x, i) => {
      const p = `miscItems/${i}`, has = (x.bonuses || []).length > 0;
      const named = String(x.name || '').trim() || String(x.text || '').trim();
      const mg = x.magic && window.PF_MAGIC.KINDS[x.magic.kind];
      const canSetup = !mg && window.PF_MAGIC.parseItemName(x.name);
      return `<div class="feature-item"><div class="feature-head misc-head">
          ${inp(`${p}/name`, { ph: 'Wand of cure light wounds', list: 'srd-misc', aria: 'Item' })}
          <label class="mini-field" title="How many">Qty${inp(`${p}/qty`, { type: 'num', ph: '1', aria: 'Quantity' })}</label>
          <label class="mini-field" title="Charges or uses left / most it holds (wands 50, staves 10). Items with a most show on the Play tab.">Charges<span class="counter">${inp(`${p}/uses`, { type: 'num', aria: 'Charges left' })}<span class="muted">/</span>${inp(`${p}/max`, { type: 'num', aria: 'Most charges' })}</span></label>
          <label class="mini-field" title="Weight of one, in lb.">Wt${inp(`${p}/weight`, { type: 'num', aria: 'Weight each (lb.)' })}</label>
          <label class="mini-field" title="Value of one, in gp">gp${inp(`${p}/value`, { type: 'num', aria: 'Value each (gp)' })}</label>
          ${(() => { const [how, paid] = gotCells(p, x, 'magic'); return `<label class="mini-field" title="Bought, crafted (half the price for a magic item) or found">Got${how}</label><label class="mini-field" title="What you paid for all of them, in gp">Paid${paid}</label>`; })()}
          <label class="mini-field" title="Uncheck for things stored elsewhere: they stop counting toward your load">Carried<input type="checkbox" data-bind="${p}/carried" data-type="bool"${x.carried !== false ? ' checked' : ''} aria-label="Carried"></label>
          ${x.max !== '' && x.max !== undefined && x.max !== null ? `<label class="mini-field" title="How its charges come back: Rest refills daily items to their most and gives a staff 1 charge (its wielder spends a spell slot)">Recharge<select class="recharge-pick" data-i="${i}" aria-label="Recharge"><option value="">${rechargeOf(Object.assign({}, x, { recharge: '' })) ? 'Auto: ' + esc((RECHARGE.find(o => o.v === rechargeOf(Object.assign({}, x, { recharge: '' }))) || {}).l || '') : 'Never (auto)'}</option>${RECHARGE.map(o => `<option value="${o.v}"${x.recharge === o.v ? ' selected' : ''}>${o.l}</option>`).join('')}</select></label>` : ''}
          ${playFlagBtn(x, i, y => (miscCounts(y) ? '' : 'it has no charges or spell to use, so it shows only if you switch it on, as a reminder'), 'miscItems', 'Resources')}
          ${canSetup ? `<button class="btn small ghost" data-action="setup-item" data-i="${i}" title="Set it up from the spell: price, save DC, and a Use button on the Play tab">Set up as ${esc(canSetup.kind)}</button>` : ''}
          ${named ? `<button class="icon-btn buy-more" data-action="buy-more" data-list="miscItems" data-i="${i}" aria-label="Buy more ${esc(x.name)}" title="Buy more (potions, scrolls…)">＋</button>` : ''}${removeBtn('miscItems', i, 'item')}</div>
        ${mg ? `<p class="small" style="margin:4px 0"><span class="tag ok">${esc(mg.label)}</span> ${esc(x.magic.spell)} · spell level ${esc(x.magic.sl)} · CL ${esc(x.magic.cl)}${x.cast && x.cast.save ? ` · save DC ${esc(x.magic.dc)}` : ''} · <strong>Use</strong> on the Play tab ${x.magic.kind === 'wand' ? 'takes a charge' : 'uses one up'}</p>
          <details class="item-cast"><summary class="small">Spell setup (dice, save, buff)</summary>${spellConfigAt(`${p}/cast`, x.cast || {}, false)}</details>` : ''}
        ${named ? area(`${p}/text`, { rows: 3, ph: 'Description' }) : ''}
        ${bonusEditor(`${p}/bonuses`, x.bonuses)}
        ${addBonusButtons(`${p}/bonuses`, 'Enhancement', has ? null : 'item', i, 'miscItems')}</div>`;
    }).join('');
    const maker = `<div class="item-maker"><strong class="small">Make a wand, scroll or potion</strong>
      <select id="mk-kind" aria-label="Kind" style="width:auto"><option value="wand">Wand (50 charges)</option><option value="scroll">Scroll</option><option value="potion">Potion or oil</option></select>
      <input type="text" id="mk-spell" list="srd-spells" placeholder="Spell, e.g. cure light wounds" aria-label="Spell" style="flex:1 1 200px">
      <input type="number" id="mk-sl" min="0" max="9" placeholder="Level" aria-label="Spell level (blank: the lowest it has)" title="Spell level. Blank: the lowest level the spell has on any class list" class="n-wide">
      <input type="number" id="mk-cl" min="1" max="20" placeholder="CL" aria-label="Caster level (blank: the lowest possible)" title="Caster level. Blank: the lowest that can make it (1, 3, 5, 7… for spell levels 1, 2, 3, 4…)" class="n-wide">
      <button class="btn small primary" data-action="make-item">Make it</button></div>`;
    return card('Misc Magic Items', `<p class="small muted" style="margin-top:0">Magic items you carry but don't wear: wands, staves, rods, ioun stones, a bag of holding, potions and scrolls. Picking a known item fills in its description, weight and price. Their weight and value count with your gear. <strong>Collect from inventory</strong> moves magic items listed in your inventory here.</p>${maker}${rows || '<p class="small muted">None yet.</p>'}`,
      { fold: 'gear:misc', summary: (() => { const n = (ch.miscItems || []).length; return `${n} item${n === 1 ? '' : 's'}`; })(),
        tools: `<button class="btn small ghost" data-action="collect-misc" title="Move magic items that aren't worn from the inventory to this card">Collect from inventory</button><button class="btn small" data-action="add" data-list="miscItems">+ Item</button>` });
  }
  // Make (or set up) a wand, scroll or potion of a spell: price, save DC, rules text and the spell's dice, so Use casts it
  async function makeMagicItem(kind, spell, slIn, clIn, into) {
    const MAG = window.PF_MAGIC, K = MAG.KINDS[kind];
    if (!K) return;
    if (SRD) await SRD.load('spells');
    const it = SRD ? SRD.find('spells', spell) : null;
    const levels = it ? Object.values(SRD.spellLevels(it)) : [];
    if (!it && slIn === '') { toast(`"${spell}" isn't in the rules data. Type its spell level too.`); return; }
    const sl = slIn !== '' ? Math.max(0, Math.min(9, +slIn || 0)) : (levels.length ? Math.min(...levels) : 1);
    if (sl > K.maxLevel) { toast(`${K.label}s hold spells of level ${K.maxLevel} or lower; ${it ? it.n : spell} is level ${sl}.`); return; }
    const cl = clIn !== '' ? Math.max(1, Math.min(20, +clIn || 1)) : MAG.MIN_CL[sl];
    const x = buildMagicItem(kind, it, spell, sl, cl, into);
    if (!into) App.ch.miscItems.push(x);
    changed(true);
    if (!into) askAcquire(x, 'magic');
    toast(`${x.name}: ${x.value.toLocaleString()} gp${into ? ' (set up)' : ' added to Misc Magic Items'}.`);
  }
  // A wand, scroll or potion of a spell (it: the rules data's spell, or null), set up to cast it
  function buildMagicItem(kind, it, spell, sl, cl, into) {
    const MAG = window.PF_MAGIC, K = MAG.KINDS[kind];
    const nm = it ? it.n : spell, dc = MAG.itemDC(sl);
    const cast = Object.assign({ id: M.uid() }, (into && into.cast) || {}, { name: nm });
    if (it) fillSpell(cast, it, (k, v) => { if (v === undefined || v === null || v === '' || !blankish(cast[k])) return 0; cast[k] = v; return 1; }, 'miscItems/0/cast');
    const x = into || { name: '', qty: 1, uses: '', max: '', weight: '', value: '', carried: true, text: '', bonuses: [] };
    const saves = it && it.sv && !/^none/i.test(it.sv);
    Object.assign(x, {
      name: into && String(into.name || '').trim() ? into.name : MAG.itemName(kind, nm, cl),
      value: MAG.itemPrice(kind, sl, cl),
      text: [`${K.note} Spell level ${sl}, caster level ${cl}${saves ? `, save DC ${dc}` : ''}.`, it ? it.d : ''].filter(Boolean).join('\n'),
      magic: { kind, spell: nm, sl, cl, dc }, cast,
    });
    if (kind === 'wand' && blankish(x.max)) { x.max = 50; if (blankish(x.uses)) x.uses = 50; }
    if (kind !== 'wand' && blankish(x.qty)) x.qty = 1;
    return x;
  }
  // Use a wand (one charge), scroll or potion (one used up): casts its spell at the item's caster level and save DC
  function useMagicItem(i, priv) {
    const x = App.ch.miscItems[i], MAG = window.PF_MAGIC;
    if (!x || !x.magic || !MAG.KINDS[x.magic.kind]) return;
    const k = x.magic.kind;
    const act = itemActivation(x);
    if (act.msg) { toast(act.msg); return; }
    if (!act.ok) { changed(true); emit({ title: `${who()} uses ${x.name}`, total: null, kind: 'info', lines: act.lines, fumble: true }, priv); return; }
    if (k === 'wand') { const u = +x.uses || 0; if (u <= 0) { toast(`${x.name}: no charges left.`); return; } x.uses = u - 1; }
    else { const q = x.qty === '' || x.qty === undefined ? 1 : +x.qty || 0; if (q <= 0) { toast(`${x.name}: none left.`); return; } x.qty = q - 1; }
    if (!x.cast) x.cast = { name: x.magic.spell };
    if (!x.cast.id) x.cast.id = M.uid();
    if (!x.cast.name) x.cast.name = x.magic.spell;
    const dc = x.cast.save ? x.magic.dc : null;
    const left = k === 'wand' ? `${x.uses} charge${x.uses === 1 ? '' : 's'} left` : `${x.qty} left`;
    const r = resolveCast(x.cast, x.magic.cl, dc, `${MAG.KINDS[k].label} · CL ${x.magic.cl}${dc !== null ? ' · DC ' + dc : ''} · ${left}`);
    if (act.lines.length) r.lines.splice(1, 0, ...act.lines);
    changed(true);
    emit({ title: `${who()} uses ${x.name}`, total: r.total, kind: r.total === null ? 'info' : undefined, lines: r.lines, crit: r.crit, fumble: r.fumble }, priv);
  }
  // A magic item that isn't worn: the SRD lists it as slotless, or its name says so (wands, staves, potions...)
  // ("Scroll case", "Flask of oil" and a plain "Quarterstaff" stay in the inventory)
  const MISC_NAME = /^(ioun|metamagic rod|lesser metamagic|greater metamagic|bag of holding|handy haversack|portable hole|feather token|bead of|horn of|deck of|figurine of|decanter of|efficient quiver)\b/i;
  function isMiscMagic(name) {
    const nm = String(name || '').trim().replace(/^\d+\s*x\s+/i, '');
    if (!nm) return false;
    if (/^(wands?|potions?|scrolls?|oils?|staff|rod|elixir|pearl|stone) of\b/i.test(nm) || MISC_NAME.test(nm)) return true;
    const it = SRD && SRD.find('items', nm);
    return !!(it && /^none|does not take/i.test(String(it.slot || '').trim()));
  }
  // Move magic items that aren't worn from the inventory to Misc Magic Items. Returns the names moved.
  function collectMiscItems(ch) {
    const moved = [];
    ch.miscItems = ch.miscItems || [];
    ch.inventory = ch.inventory.filter(x => {
      if (!isMiscMagic(x.name)) return true;
      const it = SRD && SRD.find('items', x.name);
      ch.miscItems.push({ name: x.name, qty: x.qty === '' || x.qty === undefined ? 1 : x.qty, uses: '', max: '', weight: x.weight, value: x.value, carried: x.carried !== false,
        text: [it && it.d, x.notes].filter(Boolean).join('\n'), bonuses: featSuggest('item', x.name, skillNameList()) || [] });
      moved.push(x.name);
      return false;
    });
    return moved;
  }

  // Names of your classes' features (base, archetypes, choices) for the Class Features name field
  function classFeatureNames() {
    if (!SRD || !SRD.loaded('classes')) { if (SRD) SRD.ensure(['classes', 'archetypes', 'choices']).then(() => { if (App.tab === 'character' || App.tab === 'overview') render(); }); return ''; }
    const names = new Set();
    App.ch.classes.forEach(c => {
      if (!c.name) return;
      const r = SRD.classFeatures(c.name, 20);
      if (r) r.features.forEach(f => names.add(f.base.charAt(0).toUpperCase() + f.base.slice(1)));
      (c.archetypes || []).forEach(a => { const A = SRD.archetype(c.name, a); if (A) A.a.forEach(ab => names.add(ab.n)); });
      (c.choices || []).forEach(p => { const o = SRD.choice(c.name, p.g, p.n); if (o) (o.p || [{ n: o.n }]).forEach(pw => names.add(pw.n)); });
    });
    return `<datalist id="classfeat-names">${[...names].map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
  }

  // ----- Inventory, coins and carrying capacity
  // Drop the pack (at the start of a fight) and pick it up again: items marked In pack stop counting toward your load
  function packButton(mini) {
    if (!(App.ch.inventory || []).some(x => x.pack)) return '';
    const dropped = !!App.ch.carry.packDropped;
    return `<button class="btn small${mini ? ' ghost pack-btn' : ''}${dropped ? ' on' : ''}" data-action="pack-toggle" title="${dropped ? 'Pick your pack up again: its items count toward your load' : 'Drop your pack: items marked In pack stop counting toward your load'}">${dropped ? 'Pick up pack' : 'Drop pack'}</button>`;
  }
  // How a piece of gear was got, and what was paid for it. Crafting costs a third of the price for ordinary gear
  // (raw materials) and half for a magic item (Core Rulebook); a paid amount typed in wins.
  const GOT = [{ v: 'buy', l: 'Bought' }, { v: 'craft', l: 'Crafted' }, { v: 'free', l: 'Found / free' }];
  const qtyOf = x => (x.qty === '' || x.qty === undefined || x.qty === null ? 1 : +x.qty || 0);
  // kind: 'item' (value × qty), 'magic' (a misc magic item), 'weapon' or 'armor' (priced from the rules data)
  function gearPrice(x, kind) {
    const B = window.PF_BUILD;
    if (kind === 'weapon') return B && B.weaponPrice ? B.weaponPrice(x) : 0;
    if (kind === 'armor') return B && B.armorPrice ? B.armorPrice(x) : 0;
    if (kind === 'slot') {
      const hit = SRD && String(x.item || '').trim() ? SRD.findAny(['items'], x.item) : null;
      const pr = hit && hit.item ? SRD.priceOf(hit.item, x.item) : null;
      return typeof pr === 'number' ? pr : 0;
    }
    return (+x.value || 0) * qtyOf(x);
  }
  const isMagic = (x, kind) => kind === 'magic' || kind === 'slot' || ((kind === 'weapon' || kind === 'armor') && (parseInt(x.enh, 10) || 0) > 0);
  function paidDefault(x, kind) {
    if (!x || !x.how) return null;
    const price = gearPrice(x, kind);
    return Math.round((x.how === 'free' ? 0 : x.how === 'craft' ? price / (isMagic(x, kind) ? 2 : 3) : price) * 100) / 100;
  }
  const paidOf = (x, kind) => (x && x.how ? (x.paid !== '' && x.paid !== undefined && x.paid !== null ? +x.paid || 0 : paidDefault(x, kind)) : null);
  // What the gear marked bought, crafted or found cost, against what it's worth
  function gearPaid(ch) {
    let paid = 0, worth = 0, n = 0;
    const add = (x, kind) => { const v = paidOf(x, kind); if (v === null) return; paid += v; worth += gearPrice(x, kind); n++; };
    (ch.inventory || []).forEach(x => add(x, 'item'));
    (ch.miscItems || []).forEach(x => add(x, 'magic'));
    (ch.weapons || []).forEach(x => add(x, 'weapon'));
    [ch.armor, ch.shield].concat(ch.armorSpare || []).forEach(x => x && add(x, 'armor'));
    (ch.slots || []).forEach(x => String(x.item || '').trim() && add(x, 'slot'));
    return { paid: Math.round(paid * 100) / 100, worth: Math.round(worth * 100) / 100, n };
  }
  // Take gp from the coins (gold, then silver and copper, breaking platinum if needed). False if there isn't enough.
  function payCoins(gp) {
    const m = App.ch.money, cost = Math.round((+gp || 0) * 100);
    if (cost <= 0) return true;
    let pp = +m.pp || 0, small = Math.round((+m.gp || 0) * 100 + (+m.sp || 0) * 10 + (+m.cp || 0));
    if (pp * 1000 + small < cost) return false;
    if (small < cost) { const k = Math.ceil((cost - small) / 1000); pp -= k; small += k * 1000; }
    small -= cost;
    m.pp = pp; m.gp = Math.floor(small / 100); m.sp = Math.floor((small % 100) / 10); m.cp = small % 10;
    return true;
  }
  // Add gp to the coins (as gold, silver and copper)
  function addCoins(gp) {
    const m = App.ch.money, add = Math.round((+gp || 0) * 100);
    if (add <= 0) return;
    const small = Math.round((+m.gp || 0) * 100 + (+m.sp || 0) * 10 + (+m.cp || 0)) + add;
    m.gp = Math.floor(small / 100); m.sp = Math.floor((small % 100) / 10); m.cp = small % 10;
  }
  // What did it sell for? 0 gp, half the price (the usual for selling gear), the full price, or an amount.
  // Resolves to the gp received, or null to keep the item.
  // Quantities: a row's "how many" (blank is one), and a number box for the dialogs
  const fmtGp = x => `${(Math.round(x * 100) / 100).toLocaleString()} gp`;
  const howMany = (name, n, max) => `<label class="inline small cw-qty">How many <input type="number" class="n" min="1"${max ? ` max="${max}"` : ''} step="1" name="qty" value="${n}" aria-label="How many"></label>${max ? ` <span class="small muted">of ${max}</span>` : ''}`;
  // What did it sell for? 0 gp, half the price (the usual for selling gear), the full price, or an amount; with more
  // than one, how many. Resolves to { gp, n } (gp received, how many sold), or null to keep it.
  function sellDialog(name, unit, have) {
    return new Promise(resolve => {
      const dlg = document.createElement('dialog');
      const many = have > 1;
      const opt = (v, desc, dis) => `<label class="choice"><input type="radio" name="sell" value="${v}"${v === (unit > 0 ? 'half' : 'none') ? ' checked' : ''}${dis ? ' disabled' : ''}><span><strong data-lab="${v}"></strong>${desc ? `<br><span class="small muted">${desc}</span>` : ''}</span></label>`;
      dlg.innerHTML = `<h2>Remove ${esc(name)}</h2>
        <p class="small">${unit > 0 ? `It's worth ${fmtGp(unit)}${many ? ' each' : ''}.` : 'The sheet doesn\'t know its price.'} If you sold it, what did you get? That goes into your coins.</p>
        <form method="dialog">
          ${many ? `<p style="margin:0 0 6px">${howMany(name, have, have)}</p>` : ''}
          ${opt('none', 'Lost, used up, given away or thrown out')}
          ${opt('half', 'What most gear sells for (Core Rulebook)', !(unit > 0))}
          ${opt('full', 'Trade goods, or a buyer who pays in full', !(unit > 0))}
          <label class="choice"><input type="radio" name="sell" value="amount"><span><strong>Another amount</strong>
            <span class="inline small"><input type="number" class="n" min="0" step="0.01" name="amount" aria-label="Amount in gp"> gp in all</span></span></label>
          <div class="actions"><button class="btn" value="cancel">Keep it</button><button class="btn primary" value="ok" data-lab="ok"></button></div></form>`;
      document.body.appendChild(dlg);
      const amount = dlg.querySelector('input[name=amount]'), qty = dlg.querySelector('input[name=qty]');
      const n = () => (many ? Math.max(1, Math.min(have, Math.round(+qty.value || 1))) : 1);
      const labels = () => {
        const k = n(), lab = (v, t) => { const el = dlg.querySelector(`[data-lab="${v}"]`); if (el) el.textContent = t; };
        lab('none', 'Not sold: 0 gp');
        lab('half', `Half price: ${unit > 0 ? fmtGp(unit * k / 2) : '?'}`);
        lab('full', `Full price: ${unit > 0 ? fmtGp(unit * k) : '?'}`);
        lab('ok', many && k < have ? `Remove ${k}` : 'Remove');
      };
      labels();
      if (qty) qty.addEventListener('input', labels);
      amount.addEventListener('input', () => { dlg.querySelector('input[value=amount]').checked = true; });
      dlg.addEventListener('close', () => {
        const pick = (dlg.querySelector('input[name=sell]:checked') || {}).value, k = n();
        const v = dlg.returnValue !== 'ok' ? null : pick === 'half' ? unit * k / 2 : pick === 'full' ? unit * k : pick === 'amount' ? Math.max(0, +amount.value || 0) : 0;
        dlg.remove();
        resolve(v === null ? null : { gp: Math.round(v * 100) / 100, n: k });
      });
      dlg.showModal();
    });
  }
  // How did you get it? Bought (the price), crafted (a third of it; half for magic), found (nothing) or an amount,
  // how many (opts.qty: the starting number, or null for one-of-a-kind gear such as weapons and armor), and whether
  // to take it from the coins. Resolves to { how, paid (in all), pay, qty } or null (cancel).
  function acquireDialog(name, unit, magic, cancelLabel, opts) {
    opts = opts || {};
    return new Promise(resolve => {
      const dlg = document.createElement('dialog');
      const many = opts.qty !== undefined && opts.qty !== null;
      const coins = (+App.ch.money.pp || 0) * 10 + (+App.ch.money.gp || 0) + (+App.ch.money.sp || 0) / 10 + (+App.ch.money.cp || 0) / 100;
      const payDefault = App.ch.settings.payFromCoins !== false;
      const opt = (v, desc, dis) => `<label class="choice"><input type="radio" name="got" value="${v}"${v === (unit > 0 ? 'buy' : 'amount') ? ' checked' : ''}${dis ? ' disabled' : ''}><span><strong data-lab="${v}"></strong>${desc ? `<br><span class="small muted">${desc}</span>` : ''}</span></label>`;
      dlg.innerHTML = `<h2>${esc(opts.title || 'Add')} ${esc(name)}</h2>
        <p class="small">${unit > 0 ? `It's worth ${fmtGp(unit)}${many ? ' each' : ''}.` : 'The sheet doesn\'t know its price.'} How did you get ${many ? 'them' : 'it'}?</p>
        <form method="dialog">
          ${many ? `<p style="margin:0 0 6px">${howMany(name, Math.max(1, +opts.qty || 1))} <span class="small muted">(arrows, potions, rations…)</span></p>` : ''}
          ${opt('buy', 'The full price', !(unit > 0))}
          ${opt('craft', magic ? 'Half the price for a magic item (Core Rulebook)' : 'Raw materials are a third of the price (Core Rulebook); make the Craft checks yourself', !(unit > 0))}
          ${opt('free', 'Loot, a gift, or something you already had')}
          <label class="choice"><input type="radio" name="got" value="amount"${unit > 0 ? '' : ' checked'}><span><strong>Another amount</strong>
            <span class="inline small"><input type="number" class="n" min="0" step="0.01" name="amount" aria-label="Amount in gp"> gp in all</span></span></label>
          <label class="inline small" style="margin-top:8px"><input type="checkbox" name="pay"${payDefault ? ' checked' : ''}> Take it from my coins (you have ${fmtGp(coins)})</label>
          ${opts.noStop ? '' : '<label class="inline small" title="Turn it back on from the Settings tab (Rules options)"><input type="checkbox" name="stop"> Don\'t ask again for this character</label>'}
          <div class="actions"><button class="btn" value="cancel">${esc(cancelLabel || 'Cancel')}</button><button class="btn primary" value="ok">${esc(opts.ok || 'Add')}</button></div></form>`;
      document.body.appendChild(dlg);
      const amount = dlg.querySelector('input[name=amount]'), qty = dlg.querySelector('input[name=qty]');
      const n = () => (many ? Math.max(1, Math.round(+qty.value || 1)) : 1);
      const craftOf = x => x / (magic ? 2 : 3);
      const labels = () => {
        const k = n(), lab = (v, t) => { const el = dlg.querySelector(`[data-lab="${v}"]`); if (el) el.textContent = t; };
        lab('buy', `Bought: ${unit > 0 ? fmtGp(unit * k) : '?'}`);
        lab('craft', `Crafted: ${unit > 0 ? fmtGp(craftOf(unit * k)) : '?'}`);
        lab('free', 'Found / free: 0 gp');
      };
      labels();
      if (qty) qty.addEventListener('input', labels);
      amount.addEventListener('input', () => { dlg.querySelector('input[value=amount]').checked = true; });
      dlg.addEventListener('close', () => {
        const how = (dlg.querySelector('input[name=got]:checked') || {}).value, k = n();
        const pay = dlg.querySelector('input[name=pay]').checked;
        const stop = dlg.querySelector('input[name=stop]');
        if (stop && stop.checked) App.ch.settings.askAcquire = false;
        let out = null;
        if (dlg.returnValue === 'ok' && how) {
          const total = unit * k;
          const paid = how === 'buy' ? total : how === 'craft' ? craftOf(total) : how === 'free' ? 0 : Math.max(0, +amount.value || 0);
          out = { how: how === 'amount' ? 'buy' : how, paid: Math.round(paid * 100) / 100, pay, qty: many ? k : null };
          App.ch.settings.payFromCoins = pay;   // remembered for next time
        }
        dlg.remove();
        resolve(out);
      });
      dlg.showModal();
    });
  }
  // Take the cost from the coins when asked; a sentence for a toast
  function chargeFor(a) {
    if (!a || !(a.paid > 0)) return '';
    if (!a.pay) return ` Paid ${a.paid.toLocaleString()} gp (coins unchanged).`;
    return payCoins(a.paid) ? ` Paid ${a.paid.toLocaleString()} gp from your coins.` : ` Not enough coins for ${a.paid.toLocaleString()} gp: change your coins by hand.`;
  }
  // Record how a row was got (and how many), and pay for it
  function settleAcquire(row, a) {
    if (!row || !a) return '';
    row.how = a.how; row.paid = a.paid;
    if (a.qty) row.qty = a.qty;
    return chargeFor(a);
  }
  // One acquire step for every way gear arrives on the sheet: a typed or picked name (inventory, misc magic items,
  // weapons, worn items), armor and shields picked from the armor list, the wand/scroll/potion maker. The Item Finder
  // asks before it adds. It asks once per row, never for a row that already says how it was got (the wizard,
  // imports), and not at all when "Ask how I got new gear" is off (Settings tab).
  const askOn = () => App.ch && App.ch.settings.askAcquire !== false;
  // Items you can have several of are priced each (their value); weapons, armor and worn items one at a time
  const COUNTED = { item: true, magic: true };
  async function askAcquire(row, kind) {
    if (!askOn() || !row || row.how || row.acqAsked) return;
    const name = String(row.name || row.item || '').trim();
    if (!name) return;
    row.acqAsked = true;   // ask once per row, even if you skip
    const counted = COUNTED[kind];
    const a = await acquireDialog(name, counted ? +row.value || 0 : gearPrice(row, kind), isMagic(row, kind), 'Skip', { qty: counted ? qtyOf(row) || 1 : null });
    if (!a) { changed(true); return; }
    const msg = settleAcquire(row, a);
    changed(true);
    if (msg) toast(msg.trim());
  }
  // Buy more of something you have (ammunition, potions, rations): more of them, and what they cost
  async function buyMore(list, i) {
    const row = (App.ch[list] || [])[i], kind = list === 'miscItems' ? 'magic' : 'item';
    if (!row || !String(row.name || '').trim()) return;
    const a = await acquireDialog(row.name, +row.value || 0, isMagic(row, kind), 'Cancel', { qty: 1, title: 'Buy more', ok: 'Buy', noStop: true });
    if (!a) return;
    const had = qtyOf(row);
    row.qty = had + (a.qty || 1);
    // Paid keeps adding up when the row already says how you got it; otherwise it starts from this purchase
    if (row.how) row.paid = Math.round(((paidOf(row, kind) || 0) + a.paid) * 100) / 100;
    else { row.how = a.how; row.paid = a.paid; }
    const msg = chargeFor(a);
    changed(true);
    toast(`${row.name}: ${had} → ${row.qty}.${msg}`);
  }
  // Which row and kind a bound field belongs to, when it names a piece of gear
  function acquireTarget(path) {
    let m;
    if ((m = /^(inventory|miscItems|weapons)\/(\d+)\/name$/.exec(path))) return { row: App.ch[m[1]][+m[2]], kind: { inventory: 'item', miscItems: 'magic', weapons: 'weapon' }[m[1]] };
    if ((m = /^(armor|shield)\/item$/.exec(path))) return { row: App.ch[m[1]], kind: 'armor' };
    if ((m = /^armorSpare\/(\d+)\/item$/.exec(path))) return { row: (App.ch.armorSpare || [])[+m[1]], kind: 'armor' };
    return null;
  }
  const SELL_KIND = { inventory: 'item', miscItems: 'magic', weapons: 'weapon', slots: 'slot', armorSpare: 'armor' };
  async function removeGear(list, i) {
    const arr = get(list), x = Array.isArray(arr) ? arr[i] : null;
    if (!x) return;
    const kind = SELL_KIND[list], name = String((list === 'slots' ? x.item : x.name || x.item) || '').trim();
    if (!kind || !name) { arr.splice(i, 1); changed(true); return; }
    const counted = COUNTED[kind], have = counted ? qtyOf(x) : 1;
    const r = await sellDialog(name, counted ? +x.value || 0 : gearPrice(x, kind), have);
    if (r === null) return;
    if (r.n >= have) arr.splice(i, 1);
    else {
      // Some of them: the rest stay, and what was paid shrinks with them
      const paid = paidOf(x, kind);
      x.qty = have - r.n;
      if (paid !== null) x.paid = Math.round(paid * (have - r.n) / have * 100) / 100;
    }
    addCoins(r.gp);
    changed(true);
    const what = r.n < have ? `${r.n} ${name}` : name;
    toast(r.gp > 0 ? `Sold ${what} for ${r.gp.toLocaleString()} gp: added to your coins.` : `${what} removed.`);
  }

  function gotCells(p, x, kind) {
    const ph = paidDefault(x, kind);
    return [sel(`${p}/how`, GOT, { blank: '—', rerender: true, aria: 'How you got it' }),
      inp(`${p}/paid`, { type: 'num', ph: ph === null ? '' : String(ph), aria: 'Paid (gp)', title: x.how ? 'What you paid for all of them, in gp. Blank: the usual amount (shown)' : 'Pick how you got it first' })];
  }

  function inventoryCard() {
    const ch = App.ch, g = App.d.gear;
    const rows = ch.inventory.map((x, i) => `<tr>
      <td class="l">${inp(`inventory/${i}/name`, { ph: 'Backpack', list: 'srd-gear', aria: 'Item' })}</td>
      <td>${inp(`inventory/${i}/qty`, { type: 'num', ph: '1', aria: 'Quantity' })}</td>
      <td>${inp(`inventory/${i}/weight`, { type: 'num', aria: 'Weight each (lb.)' })}</td>
      <td>${inp(`inventory/${i}/value`, { type: 'num', aria: 'Value each (gp)' })}</td>
      ${gotCells(`inventory/${i}`, x, 'item').map(c => `<td>${c}</td>`).join('')}
      <td><input type="checkbox" data-bind="inventory/${i}/carried" data-type="bool"${x.carried !== false ? ' checked' : ''} aria-label="Carried" title="Uncheck for things stored elsewhere (on a mount, at home): they stop counting toward your load"></td>
      <td><input type="checkbox" data-bind="inventory/${i}/pack" data-type="bool" data-rerender${x.pack ? ' checked' : ''} aria-label="In pack" title="In your pack: it stops counting toward your load while you've dropped the pack"></td>
      <td class="l">${inp(`inventory/${i}/notes`, { ph: 'notes', aria: 'Notes' })}</td>
      <td class="row-btns">${String(x.name || '').trim() ? `<button class="icon-btn buy-more" data-action="buy-more" data-list="inventory" data-i="${i}" aria-label="Buy more ${esc(x.name)}" title="Buy more (ammunition, potions, rations…)">＋</button>` : ''}${removeBtn('inventory', i, 'item')}</td></tr>`).join('');
    const coin = k => `<label class="field coin">${k}${inp('money/' + k, { type: 'num', aria: k + ' coins' })}</label>`;
    const auto = ch.movement.encumbrance === 'Auto';
    return card('Inventory & Encumbrance', `
      <div class="coins">${['pp', 'gp', 'sp', 'cp'].map(coin).join('')}
        <label class="inline small">${chk('carry/coins')} Coins have weight (50 = 1 lb)</label>
        <span class="small muted">Worth ${out('gear/money', 'gp', '')} · gear ${out('gear/itemValue', 'gp', '')}${(() => { const gp = gearPaid(ch); return gp.n ? ` · <span title="What you paid for the ${gp.n} item${gp.n === 1 ? '' : 's'} marked bought, crafted or found (worth ${gp.worth} gp)">paid ${gp.paid} gp</span>` : ''; })()}</span></div>
      ${ext('PF_BUILD', 'wblHtml')}
      <div class="scroll-x"><table class="inventory">
        <thead><tr><th class="l">Item</th><th>Qty</th><th title="Weight of one, in lb.">Wt (each)</th><th title="Value of one, in gp">Value (gp)</th><th title="Bought, crafted (raw materials: a third of the price) or found">Got</th><th title="What you paid for all of them, in gp">Paid</th><th title="Counts toward your load">Carried</th><th title="In your pack (drop the pack to leave these behind)">Pack</th><th class="l">Notes</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="10" class="l small muted">Nothing yet. Add items, or pick one from the list as you type to fill in its weight and price.</td></tr>'}</tbody></table></div>
      <div class="load-grid">
        <div><div class="label">Carrying</div><table class="mini">
          <tr><td class="l">Items</td><td>${out('gear/items', 'lb')}</td></tr><tr><td class="l">Magic items</td><td>${out('gear/magic', 'lb')}</td></tr><tr><td class="l">Weapons</td><td>${out('gear/weapons', 'lb')}</td></tr>
          <tr><td class="l">Armor</td><td>${out('gear/armor', 'lb')}</td></tr><tr><td class="l">Shield</td><td>${out('gear/shield', 'lb')}</td></tr>
          <tr><td class="l">Coins</td><td>${out('gear/coins', 'lb')}</td></tr><tr class="total"><td class="l">Total</td><td>${out('gear/total', 'lb')}</td></tr></table></div>
        <div><div class="label">Capacity (Str ${out('gear/str', '', '')})</div><table class="mini">
          <tr><td class="l">Light</td><td>up to ${out('gear/light', 'lb', '')}</td></tr><tr><td class="l">Medium</td><td>up to ${out('gear/medium', 'lb', '')}</td></tr>
          <tr><td class="l">Heavy</td><td>up to ${out('gear/heavy', 'lb', '')}</td></tr><tr><td class="l">Lift off ground</td><td>${out('gear/liftOffGround', 'lb', '')}</td></tr>
          <tr><td class="l">Push or drag</td><td>${out('gear/push', 'lb', '')}</td></tr></table></div>
        <div><div class="label">Load</div><div class="load-now">${out('armor/encumbrance', '', '')}</div>
          ${field('Encumbrance', sel('movement/encumbrance', ENC_OPTIONS, { blank: false, rerender: true }))}
          <p class="small muted" style="margin:4px 0 0">${auto ? 'Medium and heavy loads limit max Dex, add an armor check penalty and slow you, like armor.' : 'Set by hand. Choose Auto to take it from what you carry.'}</p></div>
      </div>
      <div class="fields" style="margin-top:8px">
        ${field('Str for carrying', inp('carry/strBonus', { type: 'num', title: 'Added to Strength for carrying capacity only, e.g. 8 for muleback cords' }))}
        ${field('Capacity ×', inp('carry/mult', { type: 'num', ph: '1', title: 'Multiplies carrying capacity, e.g. 3 for ant haul' }))}
        <label class="field">Quadruped${chk('carry/quadruped', { title: 'Four-legged creatures carry more' })}</label>
      </div>`,
      { tools: `${packButton()}<button class="btn small" data-action="add" data-list="inventory">+ Item</button>`, cls: 'span-2', fold: 'gear:inventory',
        summary: `${ch.inventory.length} item${ch.inventory.length === 1 ? '' : 's'} · ${esc(g.total)} lb (${esc(g.load)} load) · ${esc(g.money)} gp in coins` });
  }

  // ----- Notes
  function renderNotes() {
    const ch = App.ch;
    const story = card('Story & Notes', area('notes', { rows: 12, ph: 'Session notes, contacts, loot…' }));
    const bg = card('Background & Personality', ch.background.map((b, i) => `<div style="margin-bottom:10px">${field(b.q, area(`background/${i}/a`, { rows: 3 }))}</div>`).join(''));
    return `<div class="grid two">${story}${bg}</div>`;
  }

  // ----- Settings
  function renderSettings() {
    const s = App.settings, ch = App.ch;
    const discord = card('Discord dice rolls', `
      <p class="small">Rolls from this sheet post to a Discord channel through a webhook. In Discord: <em>Server Settings → Integrations → Webhooks → New Webhook</em>, pick the channel, then <em>Copy Webhook URL</em> and paste it here.</p>
      <div class="fields" style="grid-template-columns: 1fr">
        <label class="field">Webhook URL<input type="password" id="set-webhook" value="${esc(s.webhook || '')}" placeholder="https://discord.com/api/webhooks/…" autocomplete="off" spellcheck="false"></label>
      </div>
      <div class="fields" style="margin-top:8px">
        <label class="field">Post as (name)<input type="text" id="set-username" value="${esc(s.username || '')}" placeholder="${esc(ch.info.name || 'Character name')}"></label>
        <label class="field">Avatar image URL<input type="url" id="set-avatar" value="${esc(s.avatar || '')}" placeholder="https://… (optional)"></label>
      </div>
      <p class="inline" style="margin-top:10px"><label class="inline"><input type="checkbox" id="set-enabled"${s.enabled !== false ? ' checked' : ''}> Send rolls to Discord</label>
        <button class="btn primary" data-action="save-discord">Save</button><button class="btn" data-action="test-discord">Send test roll</button></p>
      <p class="small muted">The webhook URL is stored only in this browser and is never included in exported character files. Anyone with the URL can post to the channel, so don't share it. Shift-click any roll to keep it private.</p>`);
    const rules = card('Rules options', `<div class="fields" style="grid-template-columns: 1fr">
        ${field('Skill system', sel('settings/skillSystem', M.SKILL_SYSTEMS, { blank: false, rerender: true }))}</div>
      <p class="inline"><label class="inline">${chk('settings/woundThresholds', { rerender: true })} Unchained wound thresholds</label></p>
      <p class="inline"><label class="inline">${chk('settings/minSkillRanks', { rerender: true })} Minimum 4 + Int skill ranks per level</label></p>
      <p class="inline"><label class="inline" title="When you add gear (Item Finder, a typed or picked item, armor from the list, the wand/scroll/potion maker), ask whether you bought, crafted or found it, and take the cost from your coins"><input type="checkbox" data-action="toggle-ask-acquire"${App.ch.settings.askAcquire !== false ? ' checked' : ''}> Ask how I got new gear (bought, crafted, found)</label></p>`);
    const data = card('Character file', `<p class="small">Characters save automatically in this browser. Export a file to back up, move to another device, or share with your GM.</p>
      <p class="inline"><button class="btn" data-action="export">Export .json</button><button class="btn" data-action="import">Import .json or .xlsx</button>
      <button class="btn" data-action="duplicate">Duplicate</button><button class="btn danger" data-action="delete-char">Delete character</button></p>
      <p class="inline small">Theme: <button class="btn small" data-action="theme" data-theme="">Auto</button><button class="btn small" data-action="theme" data-theme="light">Light</button><button class="btn small" data-action="theme" data-theme="dark">Dark</button></p>
      ${(ch.customClasses || []).length ? `<p class="small muted">Classes copied from your spreadsheet: ${ch.customClasses.map(c => esc(c.name)).join(', ')}.</p>` : ''}
      <p class="small muted">Based on the Pathfinder Autosheet v6.2.1 by /u/darthmarth28 (free for non-commercial use). Class tables: ${D.classes.length} classes.</p>`);
    const off = new Set(ch.settings.disabledSources || []);
    const sources = card('Rules sources', `<p class="small" style="margin-top:0">Untick a book to hide what it adds from this character's lists: classes, archetypes, class choices, races, feats, traits, spells, magic items, gear, weapons and creatures. Anything already on the sheet stays, and imports still use every book.</p>
      ${SOURCES.map(([g, list]) => `<h3 style="margin:10px 0 4px">${esc(g)}</h3><div class="source-grid">${list.map(([k, n]) => `<label class="inline small"><input type="checkbox" data-action="toggle-source" data-src="${esc(k)}"${off.has(k) ? '' : ' checked'}> ${esc(n)}</label>`).join('')}</div>`).join('')}
      <p class="inline" style="margin-top:10px"><button class="btn small" data-action="sources-all" data-on="1">All on</button><button class="btn small" data-action="sources-all" data-on="">All off</button>
        <span class="small muted">${off.size ? `${off.size} off` : 'All sources on'}</span></p>`, { cls: 'span-2' });
    const resync = card('Hero Lab re-sync', `<p class="small" style="margin-top:0">Choose a newer Hero Lab portfolio (.por) with this character in it (same name). Its numbers, gear, feats, class features and spells replace this character's.</p>
      <p class="small">Kept from here: notes, background, settings and Play layout, stars, spell setups, buffs you added, weapon boosts, companion buffs and notes. You'll see what changed, and Undo goes back.</p>
      <p><button class="btn" data-action="resync-herolab">Re-sync from a Hero Lab portfolio…</button></p>`);
    return `<div class="grid two">${discord}${rules}${sources}${data}${resync}</div>`;
  }

  // ---------- Events ----------
  function coerce(el) {
    const t = el.dataset.type;
    if (t === 'bool') return el.checked;
    if (t === 'num') { if (el.value === '') return ''; const x = parseFloat(el.value); return Number.isFinite(x) ? x : ''; }
    if (t === 'numOrText') { const x = parseFloat(el.value); return /^-?\d+(\.\d+)?$/.test(el.value) ? x : el.value; }
    if (t === 'fx') {
      const v = el.value.trim();
      if (v === '') return undefined;
      if (/^x\s*\d*\.?\d+$/i.test(v)) return v.replace(/\s+/g, '').toLowerCase();
      if (/[a-z(]/i.test(v)) return v;   // a formula such as 1 + floor(slayer/5)
      const x = parseFloat(v);
      return Number.isFinite(x) ? x : undefined;
    }
    return el.value;
  }
  function applyBind(el) {
    if (!App.ch) return;
    const path = el.dataset.bind;
    const val = coerce(el);
    if (el.dataset.type === 'fx' && val === undefined) {
      const keys = path.split('/'); const k = keys.pop(); const obj = pathGet(App.ch, keys.join('/'));
      if (obj) delete obj[k];
    } else pathSet(App.ch, path, val);
    recompute();
    scheduleSave();
  }

  document.addEventListener('input', e => {
    if (e.target.id === 'play-skill-filter') {
      App.skillFilter = e.target.value;
      const q = App.skillFilter.trim().toLowerCase();
      $$('.skill-cell[data-skill-name]').forEach(c => { c.hidden = !!q && !c.dataset.skillName.includes(q); });
      return;
    }
    const el = e.target;
    narrowSrdList(el);   // every box with SRD suggestions, bound or not (the wand/scroll/potion maker's spell box)
    if (!el.dataset || !el.dataset.bind) return;
    if (el.tagName === 'SELECT' || el.type === 'checkbox') return; // handled on change
    if (window.PF_SRD && (el.value === window.PF_SRD.CUSTOM || el.value === window.PF_SRD.USE_SRD)) {
      const parts = el.dataset.bind.split('/'); const field = parts.pop();
      const row = pathGet(App.ch, parts.join('/'));
      if (row) {
        if (el.value === window.PF_SRD.CUSTOM) row.srdCustom = true; else delete row.srdCustom;
        row[field] = '';
        el.value = '';
        toast(row.srdCustom ? 'Custom entry: type anything. Autofill is off for this one.' : 'SRD suggestions and autofill are back on.');
        el.focus();
        changed(true);
      }
      return;
    }
    applyBind(el);
    updateOutputs();
  });
  // SRD suggestion lists hold only names matching what's typed (browsers cap long lists at about 500)
  function narrowSrdList(el) {
    const id = el.getAttribute && el.getAttribute('list');
    if (id && id.startsWith('srd-') && id !== 'srd-off' && window.PF_SRD) window.PF_SRD.narrow(id, el.value);
  }
  document.addEventListener('focusin', e => narrowSrdList(e.target));
  // A typed amount left on a big pool's counter
  document.addEventListener('change', e => {
    const el = e.target;
    if (!el.classList || !el.classList.contains('fu-left')) return;
    const max = +el.dataset.max || 0, left = Math.max(0, Math.min(max, Math.floor(+el.value || 0)));
    App.ch.featureUses = App.ch.featureUses || {};
    App.ch.featureUses[el.dataset.uid] = max - left;
    changed(true);
  });
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.classList && el.classList.contains('dur-input')) {
      const txt = el.value.trim(), r = txt ? parseRounds(txt) : 0;
      if (r === null) { toast('Type a number of rounds, or minutes or hours: 5, 3 min, 1 hour.'); el.value = ''; return; }
      if (el.dataset.durSpell) {
        const t = ((App.ch.combat || {}).spells || []).find(x => x.id === el.dataset.durSpell);
        if (t) { if (r) { t.rounds = r; delete t.conc; } else delete t.rounds; }
      } else if (el.dataset.durCond) {
        const cr = App.ch.condRounds = App.ch.condRounds || {};
        if (r) cr[el.dataset.durCond] = r; else delete cr[el.dataset.durCond];
      } else {
        const o = get(el.dataset.durPath);
        if (o) { if (r) o.rounds = r; else delete o.rounds; }
      }
      changed(true);
      return;
    }
    if (el.classList && el.classList.contains('recharge-pick')) {
      const x = App.ch.miscItems[+el.dataset.i];
      if (x) { if (el.value) x.recharge = el.value; else delete x.recharge; changed(true); }
      return;
    }
    if (el.classList && el.classList.contains('ammo-pick')) {
      const w = App.ch.weapons[+el.dataset.i];
      if (w) { if (el.value === '') delete w.ammo; else w.ammo = el.value === '-' ? '' : el.value; changed(true); }
      return;
    }
    if (el.id === 'add-condition' && el.value) { App.ch.conditions.push(el.value); changed(true); return; }
    if (el.id === 'mm-heighten') { App.mmHeighten = +el.value || 1; return; }
    if (el.id === 'feat-type-filter') { App.featType = el.value || ''; render(); return; }
    if (el.classList && el.classList.contains('mythic-add') && el.value) { addMythicAbility(el.value); return; }
    if (el.classList && el.classList.contains('boost-add') && el.value) {
      const w = App.ch.weapons[+el.dataset.i], p = BOOSTS.find(x => x.n === el.value);
      if (w) w.boost = { name: p ? p.n : '', budget: boostBudget(p), enh: 0, abilities: [], on: false };
      changed(true);
      return;
    }
    if (el.classList && el.classList.contains('ability-add') && el.value) {
      const list = get(el.dataset.path);
      const arr = Array.isArray(list) ? list : [];
      if (!arr.some(x => x.toLowerCase() === el.value.toLowerCase())) arr.push(el.value);
      pathSet(App.ch, el.dataset.path, arr);
      changed(true);
      return;
    }
    {
      // A weapon or armor named with its abilities ("+1 keen flaming longsword") picks them, when none are picked yet
      const bind = el.dataset ? el.dataset.bind || '' : '';
      const wm = /^weapons\/(\d+)\/name$/.exec(bind), am = /^(armor|shield)\/name$/.exec(bind), sm = /^armorSpare\/(\d+)\/name$/.exec(bind);
      const it = wm ? App.ch.weapons[+wm[1]] : am ? App.ch[am[1]] : sm ? App.ch.armorSpare[+sm[1]] : null;
      if (it && window.PF_MAGIC && !(it.abilities || []).length) {
        const found = window.PF_MAGIC.abilitiesInName(el.value, !wm);
        if (found.length) { it.abilities = found; setTimeout(() => changed(true), 0); }
      }
      // "+2 mithral breastplate": the armor's enhancement bonus, when it's still +0
      const plus = (am || sm) && it && /(^|\s)\+([1-5])(\s|$)/.exec(el.value);
      if (plus && (!it.enh || String(it.enh) === '0')) { it.enh = +plus[2]; setTimeout(() => changed(true), 0); }
    }
    if (el.classList && el.classList.contains('lay-split')) {
      const r = +el.dataset.r, split = LAYOUT_SPLITS[el.value] ? el.value : 'full', n = splitCols(split);
      layoutChange(lay => {
        const row = lay.rows[r];
        if (!row) return;
        while (row.cols.length < n) row.cols.push([]);
        row.cols.slice(n).forEach(c => row.cols[n - 1].push(...c));   // fewer columns: the extra cards join the last one
        row.cols.length = n; row.split = split;
      });
      return;
    }
    if (el.dataset && /^mythic\/(path|tier|feature)$/.test(el.dataset.bind || '')) setTimeout(() => syncMythic(true), 60);
    { const bf = /^companions\/(\d+)\/(?:baseForm|smallForm)$/.exec((el.dataset && el.dataset.bind) || ''); if (bf) setTimeout(() => { const c = App.ch.companions[+bf[1]]; if (c && c.baseFormApplied && applyEidolonForm(c)) changed(true); }, 0); }
    if (el.classList && el.classList.contains('choice-add') && el.value) {
      const c = App.ch.classes[+el.dataset.i];
      const [g, n, parent] = el.value.split('::');
      c.choices = (c.choices || []).concat(parent ? { g, n, parent } : { g, n });
      changed(true);
      autoSyncClassFeatures();
      return;
    }
    if (el.classList && el.classList.contains('arch-add') && el.value) {
      const c = App.ch.classes[+el.dataset.i];
      c.archetypes = (c.archetypes || []).concat(el.value);
      changed(true);
      autoSyncClassFeatures();
      return;
    }
    if (el.id === 'common-effect' && el.value) { const e = M.commonEffect(el.value, false); if (e) App.ch.effects.unshift(e); changed(true); return; }
    if (el.classList && el.classList.contains('comp-add-condition') && el.value) { App.ch.companions[+el.dataset.c].conditions.push(el.value); changed(true); return; }
    // Typing a known name fills in the blanks from the Pathfinder Reference Document
    if (el.dataset && el.dataset.bind && el.tagName !== 'SELECT' && el.type !== 'checkbox' && srdRule(el.dataset.bind)) {
      const blurRender = el.dataset.rerenderBlur !== undefined;
      // Wait for focus to move to the next field so the re-render can keep it there
      const bind = el.dataset.bind;
      srdAutofill(bind).then(filled => {
        const m = bind.match(/^slots\/(\d+)\/item$/);
        const worn = m ? String(App.ch.slots[+m[1]].item || '').trim() : '';
        const moved = m ? placeWorn(+m[1]) : false;
        setTimeout(() => {
          if (filled || moved) changed(true); else if (blurRender) render();
          // The worn item may have moved to its slot's row: find it by name
          const t = m ? (worn ? { row: App.ch.slots.find(x => String(x.item || '').trim() === worn && !x.how && !x.acqAsked), kind: 'slot' } : null) : acquireTarget(bind);
          if (t && t.row) askAcquire(t.row, t.kind);
        }, 0);
      });
      return;
    }
    // Typing an item into an empty slot: show its bonus buttons once the field is left
    if (el.dataset && el.dataset.rerenderBlur !== undefined) { render(); return; }
    if (!el.dataset || !el.dataset.bind) return;
    if (/^classes\/\d+\/(name|level)$/.test(el.dataset.bind)) setTimeout(autoSyncClassFeatures, 0);
    if (!(el.tagName === 'SELECT' || el.type === 'checkbox')) return;
    applyBind(el);
    if (el.hasAttribute('data-rerender') || el.closest('.chip')) render(); else updateOutputs();
    if (el.tagName === 'SELECT' && el.value) { const t = acquireTarget(el.dataset.bind); if (t && t.row) askAcquire(t.row, t.kind); }
  });

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    const priv = e.shiftKey;
    const handlers = {
      'tab': () => { App.tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
      'new-char': () => (window.PF_CREATE ? window.PF_CREATE.open() : newCharacter()),
      'import': () => $('#file-input').click(),
      'export': () => exportCharacter(),
      'duplicate': () => { const c = JSON.parse(JSON.stringify(App.ch)); c.id = M.uid(); c.info.name = (c.info.name || 'Character') + ' (copy)'; adoptCharacter(c); toast('Duplicated.'); },
      'delete-char': () => deleteCharacter(),
      'theme': () => { setTheme(el.dataset.theme); },
      'add-class': () => { App.ch.classes.push({ name: '', level: 0 }); changed(true); },
      'add-specialty': () => { App.ch.specialty.push({ base: 'Craft:', detail: '', ranks: 0, misc: 0 }); changed(true); },
      'add-weapon': () => {
        App.ch.weapons.push(M.blankWeapon());
        App.tab = 'combat'; changed(true);
        const cards = $$('.weapon'); const last = cards[cards.length - 1];
        if (last) { last.scrollIntoView({ block: 'center' }); const n = last.querySelector('input'); if (n) n.focus(); }
      },
      'apply-race': () => applyRacePreset($('#race-preset').value),
      'add-bonus': () => {
        const list = get(el.dataset.list);
        const b = { label: '', type: el.dataset.type || 'Untyped (stacks)', target: 'skill', skill: '', weapon: '', value: '', text: '', active: true };
        if (Array.isArray(list)) list.push(b); else pathSet(App.ch, el.dataset.list, [b]);
        changed(true);
      },
      'suggest-bonus': () => suggestBonuses(el.dataset.list, +el.dataset.i, el.dataset.kind),
      'add-effect': () => { App.ch.effects.push(M.blankEffect('', 'Untyped (stacks)')); changed(true); },
      'add-spell': () => { App.ch.spellcasting.levels[+el.dataset.l].spells.push({ id: M.uid(), name: '', prepared: '' }); changed(true); },
      'spell-config': () => {
        App.openSpells = App.openSpells || new Set();
        const id = el.dataset.id;
        if (App.openSpells.has(id)) App.openSpells.delete(id); else App.openSpells.add(id);
        render();
      },
      'spell-presets': () => {
        const s = get(el.dataset.path);
        const res = spellPresetFor(s.name) || [];
        const dice = applySpellDice(s);
        if (!res.length && !dice) { toast(`No standard bonuses known for "${s.name || 'this spell'}". Use + Bonus to add your own.`); return; }
        s.buff = s.buff || { on: true, target: 'self', bonuses: [] };
        const sameAs = (a, b) => a.target === b.target && a.type === b.type && String(a.value) === String(b.value) && (a.text || '') === (b.text || '') && (a.skill || '') === (b.skill || '');
        const fresh = res.filter(b => !(s.buff.bonuses || []).some(x => sameAs(x, b)));
        s.buff.bonuses = (s.buff.bonuses || []).concat(fresh);
        changed(true);
        const done = [fresh.length ? `Added ${fresh.length} bonus${fresh.length === 1 ? '' : 'es'}` : '', dice ? `${fresh.length ? 'set' : 'Set'} the dice` : ''].filter(Boolean).join(' and ');
        toast(done ? `${done} for ${s.name}.` : `${s.name} already has its standard bonuses.`);
      },
      'add-sla': () => { App.ch.spellcasting.sla[+el.dataset.g].items.push({ id: M.uid(), name: '', uses: '' }); changed(true); },
      'add': () => {
        const blanks = { traits: { kind: 'Trait', text: '', bonuses: [] }, racialFeatures: { name: '', text: '' }, classFeatures: { name: '', text: '', bonuses: [] },
          feats: { level: '', name: '', text: '', bonuses: [] }, resources: { name: '', uses: '', max: '' }, slots: { slot: '', item: '', text: '', bonuses: [] },
          inventory: { name: '', qty: 1, weight: '', value: '', carried: true, notes: '' },
          miscItems: { name: '', qty: 1, uses: '', max: '', weight: '', value: '', carried: true, text: '', bonuses: [] } };
        App.ch[el.dataset.list].push(blanks[el.dataset.list]); changed(true);
      },
      'jump': () => jumpToField(el.dataset.tab, el.dataset.focus),
      'srd-class-features': () => addClassFeatures(),
      'toggle-effect-bonuses': () => { App.openEffects = App.openEffects || new Set(); const id = el.dataset.id; if (App.openEffects.has(id)) App.openEffects.delete(id); else App.openEffects.add(id); render(); },
      'srd-fill-spells': () => fillSpellsFromSrd().then(n => { if (n) changed(true); toast(n ? `Set up ${n} spell${n === 1 ? '' : 's'} from the SRD.` : 'Every spell the SRD knows is already set up.'); }),
      'remove-choice': () => { const c = App.ch.classes[+el.dataset.i]; const gone = (c.choices || []).splice(+el.dataset.k, 1)[0]; if (gone) c.choices = c.choices.filter(x => x.parent !== gone.n); changed(true); autoSyncClassFeatures(); },
      'remove-archetype': () => { const c = App.ch.classes[+el.dataset.i]; (c.archetypes || []).splice(+el.dataset.k, 1); changed(true); autoSyncClassFeatures(); },
      'sort-worn': () => sortWornItems(),
      'toggle-fav': () => { const x = get(el.dataset.path); if (!x) return; if (x.fav) delete x.fav; else x.fav = true; changed(true); },
      'fold': () => {
        const k = el.dataset.key;
        App.settings.folded = App.settings.folded || {};
        if (App.settings.folded[k]) delete App.settings.folded[k]; else App.settings.folded[k] = true;
        lsSet(LS.settings, App.settings);
        render();
      },
      'collect-misc': async () => {
        if (SRD) await SRD.load('items');
        const moved = collectMiscItems(App.ch);
        changed(true);
        toast(moved.length ? `Moved ${moved.length} magic item${moved.length === 1 ? '' : 's'} from the inventory: ${moved.join(', ')}.` : 'No magic items in the inventory that the sheet recognizes. Add them with + Item.');
      },
      'remove': () => {
        if (SELL_KIND[el.dataset.list]) { removeGear(el.dataset.list, +el.dataset.i); return; }
        const arr = get(el.dataset.list); if (Array.isArray(arr)) { arr.splice(+el.dataset.i, 1); changed(true); }
      },
      'toggle-situational': () => {
        const paths = el.dataset.paths.split('|'), list = paths.map(get).filter(Boolean);
        const on = list.some(b => b.active !== false);
        list.forEach(b => { b.active = !on; });
        changed(true);
      },
      'toggle-sit-flag': () => {
        const b = get(el.dataset.path);
        if (!b) return;
        b.situational = !b.situational;
        changed(true);
        toast(b.situational ? 'Situational: switch it on and off from Buffs & Conditions on the Play tab.' : 'No longer situational: it counts whenever it is ticked.');
      },
      'toggle-condition': () => {
        const n = el.dataset.name, c = App.ch.conditions, i = c.indexOf(n);
        if (i >= 0) c.splice(i, 1); else c.push(n);
        changed(true);
      },
      'toggle-source': () => {
        const s = el.dataset.src, list = App.ch.settings.disabledSources = App.ch.settings.disabledSources || [];
        const i = list.indexOf(s);
        if (el.checked) { if (i >= 0) list.splice(i, 1); } else if (i < 0) list.push(s);
        changed(true);
      },
      'sources-all': () => { App.ch.settings.disabledSources = el.dataset.on ? [] : SOURCES.flatMap(([, l]) => l.map(([k]) => k)); changed(true); },
      'mythic-surge': () => {
        const dm = App.d.mythic;
        if (!dm || !dm.surge) return;
        if (dm.powerLeft < 1) { toast('No mythic power left. Rest to get it back.'); return; }
        try {
          const r = DICE.rollExpr(dm.surge);
          App.ch.mythic.powerUsed = (+App.ch.mythic.powerUsed || 0) + 1;
          changed(true);
          emit({ title: `${who()}: Surge (+${dm.surge})`, total: r.total, lines: [r.text, `Add to the d20 roll · mythic power ${dm.powerLeft - 1} / ${dm.powerMax} left`] }, priv);
        } catch (e) { toast(e.message); }
      },
      'boost-toggle': () => {
        const w = App.ch.weapons[+el.dataset.i], b = w && w.boost;
        if (!b) return;
        b.on = !b.on;
        let note = '';
        if (b.on) {
          // Takes one use from a resource with the boost's name (Hero Lab's "Divine Bond (Weapon +3, 3/day)")
          const key = baseName(b.name);
          const r = key.length >= 4 ? App.ch.resources.find(x => baseName(x.name).startsWith(key)) : null;
          if (r && /^\d+$/.test(String(r.uses))) {
            if (+r.uses > 0) { r.uses = +r.uses - 1; note = ` (${r.uses} use${+r.uses === 1 ? '' : 's'} left today)`; } else note = ' (no uses left today in Resources)';
          }
        }
        changed(true);
        toast(`${b.name || 'Boost'} ${b.on ? 'on' : 'off'}: ${w.name || 'weapon'}${note}.`);
      },
      'boost-remove': () => { const w = App.ch.weapons[+el.dataset.i]; if (w) delete w.boost; changed(true); },
      'armor-spare-add': () => { App.ch.armorSpare = (App.ch.armorSpare || []).concat({ kind: el.dataset.kind === 'shield' ? 'shield' : 'armor', name: '', item: '', material: '', enh: 0, mSkill: 0, mDex: 0, weight: '', abilities: [], carried: true }); changed(true); },
      'armor-spare-remove': () => removeGear('armorSpare', +el.dataset.j),
      'buy-more': () => buyMore(el.dataset.list, +el.dataset.i),
      'toggle-ask-acquire': () => { App.ch.settings.askAcquire = !!el.checked; changed(true); toast(el.checked ? 'Adding gear will ask how you got it.' : 'Adding gear won\'t ask how you got it (set Got and Paid on the row yourself).'); },
      'armor-wear': () => {
        const j = +el.dataset.j, x = App.ch.armorSpare[j];
        if (!x) return;
        const k = x.kind === 'shield' ? 'shield' : 'armor', cur = App.ch[k];
        const { kind, carried, ...wear } = x;
        App.ch[k] = Object.assign({ name: '', item: '', material: '', enh: 0, mSkill: 0, mDex: 0, weight: '', abilities: [] }, wear);
        if (String(cur.item || cur.name || '').trim()) App.ch.armorSpare[j] = Object.assign({}, cur, { kind: k, carried: true });
        else App.ch.armorSpare.splice(j, 1);
        changed(true);
        toast(`Now wearing ${App.ch[k].name || App.ch[k].item || 'it'}.`);
      },
      'armor-off': () => {
        const k = el.dataset.k === 'shield' ? 'shield' : 'armor', cur = App.ch[k];
        App.ch.armorSpare = (App.ch.armorSpare || []).concat(Object.assign({}, cur, { kind: k, carried: true }));
        App.ch[k] = { name: '', item: '', material: '', enh: 0, mSkill: 0, mDex: 0, weight: '', abilities: [] };
        changed(true);
      },
      'ability-remove': () => {
        const list = get(el.dataset.path);
        if (Array.isArray(list)) pathSet(App.ch, el.dataset.path, list.filter(x => x !== el.dataset.name));
        changed(true);
      },
      'make-item': () => {
        const v = id => (document.getElementById(id) || {}).value || '';
        if (!v('mk-spell').trim()) { toast('Type the spell first.'); return; }
        makeMagicItem(v('mk-kind') || 'wand', v('mk-spell').trim(), v('mk-sl').trim(), v('mk-cl').trim(), null);
      },
      'setup-item': () => {
        const x = App.ch.miscItems[+el.dataset.i], p = x && window.PF_MAGIC.parseItemName(x.name);
        if (p) makeMagicItem(p.kind, p.spell, '', p.cl ? String(p.cl) : '', x);
      },
      'use-item': () => useMagicItem(+el.dataset.i, priv),
      'lay-edit': () => { App.layoutEdit = !App.layoutEdit; render(); },
      'lay-reset': () => { App.ch.settings.playLayout = null; changed(true); toast('Play tab layout reset.'); },
      'lay-move': () => layMove(el.dataset.card, +el.dataset.d),
      'lay-hide': () => layoutChange(lay => { lay.hidden = (lay.hidden || []).filter(x => x !== el.dataset.card).concat(el.dataset.card); }),
      'lay-show': () => layoutChange(lay => { lay.hidden = (lay.hidden || []).filter(x => x !== el.dataset.card); }),
      'toggle-play-flag': () => {
        const list = el.dataset.list || 'classFeatures', i = +el.dataset.i, f = (App.ch[list] || [])[i];
        if (!f) return;
        const auto = list === 'resources' ? !resourcePlayReason()(f, i) : list === 'miscItems' ? miscCounts(f) : list === 'racialFeatures' ? !racePlayReason()(f) : !featurePlayReason()(f);
        const now = typeof f.play === 'boolean' ? f.play : auto;
        if (!now === auto) delete f.play; else f.play = !now;   // back to automatic when that matches
        changed(true);
        const card = list === 'classFeatures' || list === 'racialFeatures' ? 'Classes & Features' : 'Resources';
        const nm = list === 'racialFeatures' ? raceFeatureLabel(f) : f.name;
        toast(!now ? `${nm || 'It'}: shown on the Play tab's ${card} card.` : `${nm || 'It'}: left off the Play tab.`);
      },
      'feature-use': () => {
        const list = el.dataset.list || 'classFeatures', isRace = list === 'racialFeatures';
        const f0 = (list === 'racialFeatures' ? App.ch.racialFeatures : list === 'feats' ? App.ch.feats : App.ch.classFeatures)[+el.dataset.i];
        if (!f0) return;
        const f = isRace ? { name: raceFeatureLabel(f0), text: f0.text } : f0;
        const fc = featureCounter(f0, list), rr = fc && fc.rr;
        const r = fc && fc.res ? fc.r : -1, res = r >= 0 ? App.ch.resources[r] : null;
        let left = '';
        if (!res && fc && fc.max !== undefined) {
          if (fc.left <= 0) { toast(`${featureLabel(f.name)}: none left. Rest, or get one back with +.`); return; }
          ruleSpend(rr, 1); left = `${fc.left - 1} / ${fc.max}${rr.r.uses.unit && rr.r.uses.unit !== 'uses' ? ' ' + rr.r.uses.unit : ''} left`;
          changed(true);
        }
        const costNote = rr && rr.r.cost ? spendCost(rr) : '';
        if (/^not enough/.test(costNote)) { toast(`${featureLabel(f.name)}: ${costNote}.`); return; }
        if (costNote) changed(true);
        if (res && /^\d+$/.test(String(res.uses === '' || res.uses === undefined ? 0 : res.uses))) {
          const u = +res.uses || 0;
          if (u <= 0) { toast(`${f.name}: no uses left. Rest or add one with +.`); return; }
          res.uses = u - 1; left = `${u - 1}${res.max !== '' && res.max !== undefined && res.max !== null ? ' / ' + res.max : ''} left`;
          changed(true);
        }
        // Dice and DC in the name, its resource or a short text: "Lay on Hands (7d6 …)", "Channel Positive Energy 7d6 (15/day, DC 25)"
        const where = [f.name, res ? res.name : '', String(f.text || '').length < 100 ? f.text : ''].join(' ');
        let dm = where.match(/\b(\d+d\d+(?:\s*[+-]\s*\d+)?)\b/), dcm = where.match(/\bDC\s*(\d+)/i);
        let total = null;
        const lines = [];
        // The rules' dice and DC come first (they follow your levels)
        const ro = rr && rr.r.roll;
        if (ro) {
          const n = ruleEval(ro.count, rr.cls), b = ro.bonus !== undefined ? ruleEval(ro.bonus, rr.cls) : 0, dc = ro.dc !== undefined ? ruleEval(ro.dc, rr.cls) : null;
          if (n !== null && n > 0) { dm = [null, `${Math.floor(n)}d${ro.die}${b ? (b > 0 ? '+' : '') + Math.floor(b) : ''}`]; }
          if (dc !== null) dcm = [null, String(Math.floor(dc))];
        }
        if (rr && rr.r.dc !== undefined) { const v = ruleEval(rr.r.dc, rr.cls); if (v !== null) dcm = [null, String(Math.floor(v))]; }
        if (dm) { try { const rr = DICE.rollExpr(dm[1].replace(/\s+/g, '')); total = rr.total; lines.push(`**${rr.total}** (${rr.text})${dcm ? ` · DC ${dcm[1]}` : ''}`); } catch (e2) { /* not dice after all */ } }
        else if (dcm) lines.push(`DC ${dcm[1]}`);
        emit({ title: `${who()} uses ${featureLabel(f.name)}`, total, kind: total === null ? 'info' : undefined, lines: lines.concat([ro && ro.label && total !== null ? ro.label : '', shortRules(f.text), left, costNote].filter(Boolean)) }, priv);
      },
      'fu-bump': () => {
        const uid = el.dataset.uid, max = +el.dataset.max || 0;
        App.ch.featureUses = App.ch.featureUses || {};
        App.ch.featureUses[uid] = Math.max(0, Math.min(max, (+App.ch.featureUses[uid] || 0) + (+el.dataset.d)));
        changed(true);
      },
      'rule-switch': () => {
        // Adds all of the rules' switch-on bonuses to the feature (off), then switches on the option clicked
        const list = el.dataset.list, f = featList(list)[+el.dataset.i], rr = f && ruleFor(f, list);
        if (!rr) return;
        const sit = (rr.r.bonuses || []).filter(b => b.situational && b.target !== 'note');
        const keys = [...new Set(sit.map(b => String(b.text || '').trim()))], want = keys[+el.dataset.group || 0];
        f.bonuses = (f.bonuses || []).concat(sit.map(b => Object.assign({ label: '', skill: '', weapon: '', text: '' }, b, {
          value: typeof b.value === 'string' ? b.value.replace(/\bcls\b/g, rr.cls) : b.value, active: String(b.text || '').trim() === want, situational: true })));
        changed(true);
      },
      'lay-row-move': () => {
        const r = +el.dataset.r, to = r + (+el.dataset.d);
        layoutChange(lay => { if (to >= 0 && to < lay.rows.length) [lay.rows[r], lay.rows[to]] = [lay.rows[to], lay.rows[r]]; });
      },
      'mythic-pip': () => {
        const my = App.ch.mythic, k = +el.dataset.k;
        my.powerUsed = (+my.powerUsed || 0) > k ? k : k + 1; changed(true);
      },
      'mythic-use': () => {
        const x = App.ch.mythic.abilities[+el.dataset.i], dm = App.d.mythic;
        if (!x || !dm) return;
        const cost = mythicCost(x);
        if (cost > dm.powerLeft) { toast(`${x.name} needs ${cost} mythic power; you have ${dm.powerLeft}.`); return; }
        // The rules' own daily uses, dice and DC
        const rr = ruleFor(x, 'mythic');
        let usesLine = '';
        if (rr && rr.r.uses) { const max = ruleMax(rr), ul = max === null ? null : Math.max(0, max - ruleUsed(rr)); if (ul !== null) { if (ul <= 0) { toast(`${x.name}: none left today.`); return; } ruleSpend(rr, 1); usesLine = `${ul - 1} / ${max} left today`; } }
        if (cost) App.ch.mythic.powerUsed = (+App.ch.mythic.powerUsed || 0) + cost;
        if (cost || usesLine) changed(true);
        let total = null; const lines = [];
        const ro = rr && rr.r.roll;
        if (ro) { const n = ruleEval(ro.count, rr.cls), b = ro.bonus !== undefined ? ruleEval(ro.bonus, rr.cls) : 0; if (n > 0) { try { const r = DICE.rollExpr(`${Math.floor(n)}d${ro.die}${b ? (b > 0 ? '+' : '') + Math.floor(b) : ''}`); total = r.total; lines.push(`**${r.total}** (${r.text})${ro.label ? ' ' + ro.label : ''}`); } catch (e2) { /* not dice */ } } }
        const dcx = rr && (ro && ro.dc !== undefined ? ro.dc : rr.r.dc);
        if (dcx !== undefined && dcx !== null) { const v = ruleEval(dcx, rr.cls); if (v !== null) lines.push(`DC ${Math.floor(v)}`); }
        emit({ title: `${who()} uses ${x.name}`, total, kind: total === null ? 'info' : undefined,
          lines: lines.concat([shortRules(x.text), cost ? `Spent ${cost} mythic power · ${dm.powerLeft - cost} / ${dm.powerMax} left` : '', usesLine]).filter(Boolean) }, priv);
      },
      'mythic-sync': () => syncMythic(false),
      'bump': () => { const p = el.dataset.path; const v = (parseFloat(get(p)) || 0) + (+el.dataset.d); pathSet(App.ch, p, Math.max(0, v)); changed(true); },
      'hp': () => hpAction(el.dataset.mode),
      'pip': () => {
        const lv = App.ch.spellcasting.levels[+el.dataset.l], k = +el.dataset.k;
        lv.used = (lv.used || 0) > k ? k : k + 1; changed(true);
      },
      'toggle-all-levels': () => { App.showAllSpellLevels = el.checked; render(); },
      'rest': () => restAction(),
      'roll-check': () => rollCheck(el.dataset.label, dget(el.dataset.mod), priv, false, el.dataset.who),
      'comp-select': () => { App.compIdx = +el.dataset.c; render(); },
      'comp-edit': () => { App.compIdx = +el.dataset.c; App.tab = 'companion'; render(); window.scrollTo(0, 0); },
      'comp-add': () => {
        const kind = $('#comp-kind').value;
        const c = window.PF_COMPANION.blankCompanion(kind);
        if (kind === 'Animal Companion') c.skills = [{ name: 'Perception', ranks: 0, misc: 0 }, { name: 'Stealth', ranks: 0, misc: 0 }];
        c.autoStr = true;   // added here, not imported: its only natural attack gets 1-1/2 x Str automatically
        if (kind === 'Eidolon') applyEidolonForm(c);
        App.ch.companions.push(c); App.compIdx = App.ch.companions.length - 1; changed(true);
      },
      'comp-base-form': () => { const c = App.ch.companions[+el.dataset.c]; if (c && applyEidolonForm(c)) { changed(true); toast(`${c.baseForm} base form filled in.`); } },
      'comp-remove': () => {
        const c = App.ch.companions[+el.dataset.c];
        if (!confirm(`Remove ${c.name || 'this companion'}? This can't be undone (export the character first if you want a copy).`)) return;
        App.ch.companions.splice(+el.dataset.c, 1); App.compIdx = 0; changed(true);
      },
      'comp-add-attack': () => { App.ch.companions[+el.dataset.c].attacks.push({ name: '', count: 1, secondary: 'false', ability: 'str', dmgMult: '', dice: '', crit: '20', mult: 'x2', misc: 0, dmgMisc: 0, iterative: false, ranged: false, notes: '' }); changed(true); },
      'comp-add-skill': () => { App.ch.companions[+el.dataset.c].skills.push({ name: '', ranks: 0, misc: 0 }); changed(true); },
      'comp-add-list': () => {
        const blanks = { feats: { name: '', text: '', bonuses: [] }, evolutions: { name: '', cost: 1, bonuses: [] }, resources: { name: '', uses: '', max: '' },
          gear: { slot: '', item: '', text: '', bonuses: [] }, spells: { id: M.uid(), name: '', uses: '' } };
        App.ch.companions[+el.dataset.c][el.dataset.list].push(blanks[el.dataset.list]); changed(true);
      },
      'comp-hp': () => {
        const ci = +el.dataset.c, c = App.ch.companions[ci];
        let amt = Math.abs(parseFloat(($('#comp-hp-amt-' + ci) || {}).value) || 0);
        if (!amt) { toast('Enter an amount first.'); return; }
        if (el.dataset.mode === 'damage') { amt = typedDamage(amt, '-c' + ci, compDefenseText(ci), compWho(ci)); const t = Math.min(c.temp || 0, amt); c.temp = (c.temp || 0) - t; c.damage = (Math.abs(c.damage) || 0) + amt - t; }
        else c.damage = Math.max(0, (Math.abs(c.damage) || 0) - amt);
        changed(true);
      },
      'comp-attack': () => rollCompAttack(+el.dataset.c, el.dataset.i, el.dataset.mode, priv),
      'comp-cast': () => castCompSpell(+el.dataset.c, +el.dataset.i, priv),
      'comp-add-buff': () => {
        const ci = +el.dataset.c, name = $('#comp-buff-preset').value;
        const preset = window.PF_COMPANION.BUFF_PRESETS[name];
        App.ch.companions[ci].buffs.push({ name: name || '', active: true, bonuses: preset ? JSON.parse(JSON.stringify(preset)) : [] });
        changed(true);
      },
      'comp-toggle-condition': () => {
        const c = App.ch.companions[+el.dataset.c], k = c.conditions.indexOf(el.dataset.name);
        if (k >= 0) c.conditions.splice(k, 1); else c.conditions.push(el.dataset.name);
        changed(true);
      },
      'attack': () => rollAttack(+el.dataset.i, el.dataset.mode, priv),
      'combat-start': () => {
        App.ch.combat = Object.assign(App.ch.combat || {}, { round: 1 });
        rollCheck('Initiative', App.d.initiative.total, priv);
        changed(true);
      },
      'combat-next': () => { const cb = App.ch.combat = App.ch.combat || {}; cb.round = (+cb.round || 0) + 1; tickRounds(1, `Round ${cb.round}`); changed(true); },
      'combat-pass': () => { const r = +el.dataset.r || 10; tickRounds(r, `${roundsText(r)} pass`); changed(true); },
      'combat-end': () => {
        const cb = App.ch.combat = App.ch.combat || {};
        cb.round = 0; cb.sit = {};
        changed(true);
        toast('Combat over. Timers keep running: use Pass 1 min for time that passes.');
      },
      'rage-end': () => { endRage(+el.dataset.i); changed(true); },
      'spell-end': () => { const cb = App.ch.combat || {}; cb.spells = (cb.spells || []).filter(x => x.id !== el.dataset.id); changed(true); },
      'conc-roll': () => rollConcentration(priv),
      'undo': () => histStep(true),
      'redo': () => histStep(false),
      'party': () => { App.tab = 'party'; render(); window.scrollTo(0, 0); },
      'print': () => ext('PF_PARTY', 'printSheet'),
      'resync-herolab': () => { if (!App.ch) return; App.resyncId = App.ch.id; $('#file-input').accept = '.por,.xml'; $('#file-input').click(); setTimeout(() => { $('#file-input').accept = '.xlsx,.json,.por,.xml,application/json'; }, 1000); },
      'staff-cast': () => castFromStaff(+el.dataset.i, +el.dataset.k, priv),
      'pack-toggle': () => { App.ch.carry.packDropped = !App.ch.carry.packDropped; changed(true); toast(App.ch.carry.packDropped ? 'Pack dropped: its items no longer count toward your load.' : 'Pack picked up.'); },
      'prepare-spells': () => prepareDialog(),
      'toggle-book': () => { App.showBook = !App.showBook; render(); },
      'mm-toggle': () => { App.mm = App.mm || new Set(); const k = el.dataset.k; if (App.mm.has(k)) App.mm.delete(k); else App.mm.add(k); render(); },
      'cast': () => castSpell(+el.dataset.l, +el.dataset.i, priv),
      'cast-sla': () => castSla(+el.dataset.g, +el.dataset.i, priv),
      'roll-expr': () => rollFree($('#dice-expr').value, priv),
      'quick-die': () => rollFree(el.dataset.expr, priv),
      'save-discord': () => saveDiscordSettings(true),
      'test-discord': () => { saveDiscordSettings(false); rollCheck('Test roll', 0, false, true); },
      'clear-log': () => { App.log = []; lsSet(LS.log, []); renderLog(); },
    };
    if (!handlers[a] && EXT_ACTIONS[a]) {
      if (el.tagName === 'BUTTON' || el.tagName === 'A') e.preventDefault();
      EXT_ACTIONS[a](el, e, priv);
      return;
    }
    if (handlers[a]) {
      if (el.tagName === 'BUTTON' || el.tagName === 'A') e.preventDefault();
      // "+ something" buttons: put the cursor in the new row's first field
      const adding = /(^|-)add(-|$)/.test(a), before = adding ? boundFields() : null;
      handlers[a]();
      if (adding) focusNewField(before, a === 'add-bonus');
    }
  });

  function changed(rerender) { recompute(); scheduleSave(); if (rerender) render(); else updateOutputs(); }

  // After a "+" button adds a row: focus the first field that wasn't there before (its name, else a text box,
  // or for a bonus row what it applies to), and bring it into view. Retries once for buttons that redraw a moment later.
  const FIELD_SEL = 'input[data-bind], textarea[data-bind], select[data-bind]';
  function boundFields() { return new Set([...document.querySelectorAll(`#main ${FIELD_SEL}`)].map(f => f.dataset.bind)); }
  function focusNewField(before, pageOrder, retry = true) {
    setTimeout(() => {
      const fresh = [...document.querySelectorAll(`#main ${FIELD_SEL}`)].filter(f => !before.has(f.dataset.bind) && f.type !== 'checkbox' && f.type !== 'hidden' && !f.disabled && f.offsetParent);
      const ends = re => fresh.find(f => re.test(f.dataset.bind));
      const pick = (pageOrder ? ends(/\/target$/) : ends(/\/name$/) || fresh.find(f => f.tagName === 'TEXTAREA' || f.type === 'text' || f.type === 'search')) || fresh[0];
      if (!pick) { if (retry) focusNewField(before, pageOrder, false); return; }
      pick.focus({ preventScroll: true });
      const r = pick.getBoundingClientRect();
      if (r.top < 70 || r.bottom > window.innerHeight - 20) pick.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, retry ? 30 : 400);
  }

  // Play tab layout: dragging cards while Edit layout is on
  let dragCard = null;
  const clearDropMarks = () => document.querySelectorAll('.drop-before, .drop-end, .drop-on').forEach(x => x.classList.remove('drop-before', 'drop-end', 'drop-on'));
  function layDropTarget(e) {
    const t = e.target.closest ? e.target : e.target.parentElement;
    const zone = t && t.closest('.lay-newrow');
    if (zone) return { el: zone, newRow: +zone.dataset.r };
    const col = t && t.closest('.lay-col[data-r]');
    if (!col) return null;
    const before = [...col.querySelectorAll(':scope > .lay-item')].filter(x => x.dataset.card !== dragCard)
      .find(x => { const b = x.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
    return { el: col, r: +col.dataset.r, c: +col.dataset.c, beforeId: before ? before.dataset.card : null, beforeEl: before };
  }
  document.addEventListener('dragstart', e => {
    const it = App.layoutEdit && e.target.closest && e.target.closest('.lay-item');
    if (!it) return;
    dragCard = it.dataset.card;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragCard);
    setTimeout(() => it.classList.add('dragging'), 0);
  });
  document.addEventListener('dragover', e => {
    if (!dragCard) return;
    const t = layDropTarget(e);
    if (!t) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearDropMarks();
    if (t.newRow !== undefined) t.el.classList.add('drop-on');
    else if (t.beforeEl) t.beforeEl.classList.add('drop-before');
    else t.el.classList.add('drop-end');
  });
  document.addEventListener('drop', e => {
    if (!dragCard) return;
    const t = layDropTarget(e), id = dragCard;
    e.preventDefault();
    dragCard = null; clearDropMarks();
    if (t) layDrop(id, t);
  });
  document.addEventListener('dragend', () => { dragCard = null; clearDropMarks(); document.querySelectorAll('.lay-item.dragging').forEach(x => x.classList.remove('dragging')); });

  // Read the choice before saving: saving redraws this list, which resets it to the current character
  $('#roster') && $('#roster').addEventListener('change', e => { const id = e.target.value; saveNow(); loadCharacter(id); });
  $('#dice-expr').addEventListener('keydown', e => { if (e.key === 'Enter') rollFree(e.target.value, e.shiftKey); });

  // ---------- Actions ----------
  function newCharacter() {
    if (App.ch) saveNow();
    const ch = M.blankCharacter();
    ch.info.name = 'New character';
    App.ch = ch; App.tab = 'character';
    saveNow(); recompute(); render();
  }
  function deleteCharacter() {
    if (!confirm(`Delete "${App.ch.info.name || 'this character'}" from this browser? Export it first if you want a copy. This can't be undone.`)) return;
    lsDel(LS.char(App.ch.id));
    App.roster.ids = App.roster.ids.filter(x => x !== App.ch.id);
    App.ch = null;
    const next = App.roster.ids[0];
    lsSet(LS.roster, { ids: App.roster.ids, current: next || null });
    if (!next || !loadCharacter(next)) { App.d = null; render(); }
  }
  function exportCharacter() {
    const blob = new Blob([JSON.stringify(App.ch, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (App.ch.info.name || 'character').replace(/[^\w\- ]+/g, '').trim() + '.pfsheet.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function importFile(file) {
    try {
      let ch, warnings = [];
      if (/\.(por|xml)$/i.test(file.name)) {
        // Hero Lab: a portfolio can hold several characters; each becomes its own character here
        if (!window.PF_HEROLAB) throw new Error('The Hero Lab importer did not load. Reload the page.');
        // Rules data fills in weights, prices, weapon details and feat/trait text the file doesn't carry
        const S = window.PF_SRD;
        if (S) await S.ensure(['gear', 'weapons', 'armor', 'items', 'feats', 'traits']);
        await window.PF_RACES.load();
        const lookupRace = name => window.PF_RACES.find(name);
        if (S) await S.ensure(['classes', 'archetypes', 'choices', 'items']);
        const enrich = (c, w) => enrichImport(c, w, 'herolab');
        await loadRaceOptions();
        const lookupItem = name => { const hit = S && S.findAny(['weapons', 'armor', 'gear', 'items'], name); if (!hit) return null; const it = hit.item; return { w: it.w, cost: S.priceOf(it, name), k: it.k, ty: it.ty, rg: it.rg }; };
        const lookupText = (kind, name) => { const it = S && S.find(kind, name); return it ? (kind === 'feats' ? (it.b || it.d) : it.d) : ''; };
        const results = window.PF_HEROLAB.importHeroLab(await file.arrayBuffer(), file.name, { lookupItem, lookupText, lookupRace, enrich, applyAltTraits });
        // Re-sync: the newer portfolio replaces this character's numbers, keeping what you set up here
        if (App.resyncId && App.ch && App.ch.id === App.resyncId) {
          App.resyncId = null;
          const old = App.ch, key = x => String(x || '').trim().toLowerCase();
          const r = results.find(x => key(x.character.info.name) === key(old.info.name)) || (results.length === 1 ? results[0] : null);
          if (!r) { alert(`The portfolio has ${results.map(x => x.character.info.name).join(', ')}, none named ${old.info.name}. Rename one to match, or import it as a new character.`); return; }
          saveNow();
          const report = resyncMerge(old, r.character);
          App.ch = M.normalize(r.character);
          App.ch.id = old.id;
          recompute(); saveNow(); render();
          const n = await fillSpellsFromSrd();
          if (n) { changed(false); saveNow(); }
          showImportResult(App.ch, [`Re-synced ${App.ch.info.name} from ${file.name}. Undo (top bar) goes back to before the re-sync.`].concat(report, r.warnings), 'Hero Lab');
          return;
        }
        App.resyncId = null;
        if (App.ch) saveNow();
        App.tab = 'play';
        for (const r of results) {
          if (!r.character.id || App.roster.ids.includes(r.character.id)) r.character.id = M.uid();
          adoptCharacter(r.character);
          const n = await fillSpellsFromSrd();
          if (n) { r.warnings.push(`Set up ${n} spell${n === 1 ? '' : 's'} from the SRD (dice, saves, touch attacks, buffs).`); changed(false); saveNow(); }
        }
        // Open the first one (the leader, with any familiar or companion); cohorts are in the character list
        const first = results[0];
        if (results.length > 1) { saveNow(); loadCharacter(first.character.id); }
        showImportResult(first.character, results.length > 1
          ? [`Imported ${results.length} characters: ${results.map(r => r.character.info.name).join(', ')}. Switch between them with the character list at the top. Notes for ${first.character.info.name}:`].concat(first.warnings)
          : first.warnings, 'Hero Lab');
        return;
      }
      if (/\.json$/i.test(file.name)) {
        ch = JSON.parse(await file.text());
        if (!ch || !ch.info || !ch.abilities) throw new Error('That JSON file is not a character exported from this sheet.');
      } else if (/\.xlsx$/i.test(file.name)) {
        const res = window.PF_IMPORT.importXlsxBuffer(await file.arrayBuffer());
        ch = res.character; warnings = res.warnings;
        await window.PF_RACES.load();
        const race = ch.info.race && window.PF_RACES.find(ch.info.race);
        if (race) {
          ch.race.preset = race.name;
          if (!ch.racialFeatures.length) ch.racialFeatures = race.preset.features.map(([n, t]) => ({ name: n, text: t }));
          if (!ch.race.senses) ch.race.senses = race.preset.senses || '';
          warnings.push(`Race recognized as ${race.name}: its features and senses were added. The spreadsheet's scores and skills already include racial modifiers, so no numbers changed; to add racial bonuses as bonuses, use Apply on the Race tab ("Everything except ability modifiers").`);
        }
        // Class choices from the imported features ("Domain: Luck"), SRD class features, and rules text for feats, traits
        // and items. No standard bonuses: the spreadsheet's numbers already include them.
        if (window.PF_SRD) { await window.PF_SRD.ensure(['classes', 'archetypes', 'choices', 'feats', 'traits', 'items', 'spells']); enrichImport(M.normalize(ch), warnings, 'xlsx'); }
      } else throw new Error('Choose a .xlsx (Google Sheets download), a Hero Lab portfolio (.por) or a .json file exported from this sheet.');
      if (App.ch) saveNow();
      if (!ch.id || App.roster.ids.includes(ch.id)) ch.id = M.uid();
      App.tab = 'play';
      adoptCharacter(ch);
      if (!/\.json$/i.test(file.name)) {
        const n = await fillSpellsFromSrd();
        if (n) { warnings.push(`Set up ${n} spell${n === 1 ? '' : 's'} from the SRD (dice, saves, touch attacks, buffs).`); changed(false); saveNow(); }
      }
      showImportResult(ch, warnings);
    } catch (err) {
      console.error(err);
      const missing = missingParts();
      alert('Import failed: ' + err.message + (missing.length
        ? `\n\nPart of the sheet didn't load (${missing.join(', ')}), usually because the browser kept old files after an update. Press Ctrl+Shift+R (Cmd+Shift+R on a Mac) to reload, then import again.`
        : '\n\nIf the sheet was updated while this tab was open, press Ctrl+Shift+R (Cmd+Shift+R on a Mac) to reload, then try again.'));
    }
  }
  // Re-sync from Hero Lab: copy what you set up in the sheet from the old character onto the newly imported one.
  // Kept: notes, background, settings and Play layout, stars and Play switches, spell setups, effects you added (and which
  // are switched on), weapon boosts and ammunition, companion buffs and notes, combat state, point buy, uses spent today.
  function resyncMerge(old, nw) {
    const key = x => String(x || '').trim().toLowerCase(), kept = [], gone = [];
    for (const k of ['notes', 'background', 'settings', 'combat', 'condRounds', 'build', 'featureUses']) if (old[k] !== undefined) nw[k] = JSON.parse(JSON.stringify(old[k]));
    nw.heroPoints = Object.assign({}, nw.heroPoints || {}, { current: (old.heroPoints || {}).current });
    if (old.info.player) nw.info.player = old.info.player;
    const byName = (list, nm) => (list || []).find(x => key(x.name) === key(nm));
    const copyFlags = (oldList, newList, flags) => { let c = 0; for (const x of newList || []) { const o = byName(oldList, x.name); if (!o) continue; for (const f of flags) if (o[f] !== undefined) { x[f] = o[f]; c++; } } return c; };
    let flags = 0;
    for (const k of ['resources', 'miscItems', 'classFeatures', 'feats', 'traits', 'racialFeatures']) flags += copyFlags(old[k], nw[k], ['fav', 'play', 'recharge']);
    if (flags) kept.push('stars and Play tab switches');
    // Spell setups (dice, saves, buffs), by spell name
    const SETUP = ['attack', 'dmgCount', 'dmgDie', 'dmgBonus', 'dmgType', 'rays', 'save', 'duration', 'healing', 'tempHp', 'buff', 'notes', 'fav', 'cl', 'dc'];
    const oldSpells = [].concat(...old.spellcasting.levels.map(l => l.spells), ...(old.spellcasting.sla || []).map(g => g.items));
    let spells = 0;
    for (const s of [].concat(...nw.spellcasting.levels.map(l => l.spells), ...(nw.spellcasting.sla || []).map(g => g.items))) {
      const o = byName(oldSpells, s.name);
      if (!o) continue;
      for (const f of SETUP) if (o[f] !== undefined && o[f] !== '' && (s[f] === undefined || s[f] === '' || s[f] === null)) { s[f] = JSON.parse(JSON.stringify(o[f])); spells++; }
      if (o.id) s.id = o.id;
    }
    if (spells) kept.push('spell setups');
    if (old.spellcasting.className && !nw.spellcasting.className) nw.spellcasting.className = old.spellcasting.className;
    // Effects: yours stay; ones in both keep whether they're switched on
    const imported = new Set((nw.effects || []).map(e => key(e.name)));
    let eff = 0;
    for (const e of nw.effects || []) { const o = byName(old.effects, e.name); if (o && !/^import adjustments/i.test(e.name || '')) { e.active = o.active; if (o.rounds) e.rounds = o.rounds; } }
    for (const e of old.effects || []) if (!imported.has(key(e.name)) && !/^import adjustments/i.test(e.name || '')) { nw.effects.push(e); eff++; }
    if (eff) kept.push(`${eff} buff${eff === 1 ? '' : 's'} you added`);
    // Weapons: temporary boosts and ammunition
    for (const w of nw.weapons || []) { const o = byName(old.weapons, w.name); if (o) { if (o.boost) w.boost = o.boost; if (o.ammo !== undefined) w.ammo = o.ammo; if (o.baneVs) w.baneVs = o.baneVs; } }
    // Companions: buffs, notes and stars, by name
    for (const c of nw.companions || []) {
      const o = (old.companions || []).find(x => key(x.name) === key(c.name) && key(x.kind) === key(c.kind));
      if (!o) continue;
      if (o.notes) c.notes = o.notes;
      c.buffs = (c.buffs || []).concat((o.buffs || []).filter(b => !(c.buffs || []).some(x => key(x.name) === key(b.name))));
      if (o.fav) c.fav = o.fav;
      if (o.autoStr) c.autoStr = o.autoStr;
      copyFlags(o.resources, c.resources, ['fav']);
    }
    if ((old.companions || []).length) kept.push('companion buffs and notes');
    kept.unshift('notes, background, settings and Play layout');
    // What the new file no longer has
    // (anything still somewhere in the new character, under any list, isn't gone)
    const base = x => key(x).replace(/\s*\(.*$/, '').replace(/\s+[+-]?\d.*$/, '');
    const everywhere = new Set([].concat(...['feats', 'classFeatures', 'weapons', 'resources', 'miscItems', 'inventory', 'traits', 'racialFeatures'].map(k => (nw[k] || []).map(x => base(x.name))),
      (nw.slots || []).map(x => base(x.item)), (nw.companions || []).map(c => base(c.name))));
    for (const [k, label] of [['feats', 'feat'], ['classFeatures', 'class feature'], ['weapons', 'weapon'], ['resources', 'resource'], ['miscItems', 'magic item'], ['inventory', 'item']]) {
      const lost = (old[k] || []).filter(x => String(x.name || '').trim() && !everywhere.has(base(x.name))).map(x => x.name);
      if (lost.length) gone.push(`${label}${lost.length === 1 ? '' : 's'}: ${lost.join(', ')}`);
    }
    const out = [`Kept from the sheet: ${kept.join('; ')}.`];
    if (gone.length) out.push(`No longer in the portfolio (removed): ${gone.join('. ')}. Undo if you want them back.`);
    return out;
  }
  function showImportResult(ch, warnings, from) {
    const dlg = $('#import-dialog');
    $('#import-body').innerHTML = `<p>Imported <strong>${esc(ch.info.name || 'character')}</strong>.</p>` +
      (warnings.length ? `<p>Check these:</p><ul class="warn-list">${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '<p class="muted">No problems found.</p>') +
      `<p class="small muted">Compare a few totals (AC, saves, attacks) with your ${from === 'Hero Lab' ? 'Hero Lab character' : 'spreadsheet'}. Notes and formatting the importer doesn't recognize are left out.</p>`;
    dlg.showModal();
  }
  function hpAction(mode) {
    const amt = Math.abs(parseFloat($('#hp-amount').value) || 0);
    if (!amt) { toast('Enter an amount first.'); return; }
    const hp = App.ch.hp;
    if (mode === 'damage') {
      let left = typedDamage(amt, '', myDefenseText(), who());
      const t = Math.min(hp.temp || 0, left); hp.temp = (hp.temp || 0) - t; left -= t;
      hp.damage = (Math.abs(hp.damage) || 0) + left;
    } else if (mode === 'heal') {
      hp.damage = Math.max(0, (Math.abs(hp.damage) || 0) - amt);
      hp.nonlethal = Math.max(0, (hp.nonlethal || 0) - amt);
    } else if (mode === 'nonlethal') hp.nonlethal = (hp.nonlethal || 0) + amt;
    else if (mode === 'temp') hp.temp = Math.max(hp.temp || 0, amt);
    $('#hp-amount').value = '';
    changed(true);
  }
  function restAction() {
    if (!confirm('Rest: clear used spell slots and refill resources to their max?')) return;
    App.ch.spellcasting.levels.forEach(l => { l.used = 0; l.spells.forEach(s => { if (s.cast) s.cast = 0; }); });
    App.ch.resources.forEach(r => { if (r.max !== '' && r.max !== undefined) r.uses = r.max; });
    App.ch.hp.nonlethal = 0;
    // Charged items: daily ones refill; a staff gets 1 charge back (up to its most)
    const recharged = [];
    for (const x of App.ch.miscItems || []) {
      const max = +x.max, rc = rechargeOf(x);
      if (!(max > 0)) continue;
      if (rc === 'day' && +x.uses !== max) { x.uses = max; recharged.push(x.name); }
      if (rc === 'staff' && (+x.uses || 0) < max) { x.uses = (+x.uses || 0) + 1; recharged.push(`${x.name} +1`); }
    }
    if (recharged.length) setTimeout(() => toast('Recharged: ' + recharged.join(', ') + '.'), 3100);
    if (App.ch.mythic) App.ch.mythic.powerUsed = 0;   // mythic power refreshes each day
    // Daily uses from the rules (weekly ones keep counting)
    const fu = App.ch.featureUses || {};
    for (const k of Object.keys(fu)) { const e = window.PF_RULES && window.PF_RULES.byUid(k); if (!(e && e.r.uses && e.r.uses.per === 'week')) delete fu[k]; }
    changed(true);
    toast('Rested.');
  }

  // ---------- Rolling ----------
  function who() { return App.ch ? (App.ch.info.name || 'Unnamed') : 'Dice'; }
  function rollCheck(label, mod, priv, test, whoName) {
    if (mod === null || mod === undefined) { toast(label + ' needs ranks to roll (trained only).'); return; }
    const r = DICE.check(mod);
    const lines = [`1d20 (${r.nat}) ${DICE.signed(mod)}`];
    if (r.nat === 20) lines.push('Natural 20!');
    if (r.nat === 1) lines.push('Natural 1.');
    emit({ title: `${whoName || who()}: ${label}${test ? ' (test)' : ''}`, total: r.total, lines, crit: r.nat === 20, fumble: r.nat === 1 }, priv);
  }
  function rollFree(expr, priv) {
    try {
      const r = DICE.rollExpr(expr);
      emit({ title: `${who()}: ${expr.replace(/\s+/g, '')}`, total: r.total, lines: [r.text] }, priv);
    } catch (e) { toast(e.message); }
  }
  function rollAttack(i, mode, priv) {
    const w = App.ch.weapons[i], d = App.d.weapons[i];
    if (!d || !d.valid) { toast('Pick an attack type and formula for this weapon first.'); return; }
    const low = DICE.critLow(d.crit || w.crit), mult = DICE.critMult(w.mult);
    const name = w.name || 'Attack';
    const hasDmg = d.damageBonus !== null || !!d.damageOverride;
    const base = (m) => d.damageOverride ? overrideDamage(d.damageOverride, m) : DICE.damage(w.dice, d.damageBonus, m);
    // Magic: flaming and the like add their dice to every hit (not multiplied); bursts add theirs on a crit
    const extraRoll = list => list.map(x => { const r = DICE.rollExpr(x.dice); return { t: r.total, text: `${r.total} ${x.type || x.from}` }; });
    const rollDmg = (m) => {
      const b = base(m), ex = extraRoll(d.extra || []);
      if (m > 1) (d.critExtra || []).forEach(x => { const dice = x.by[Math.min(4, m)] || x.by[2]; const r = DICE.rollExpr(dice); ex.push({ t: r.total, text: `${r.total} ${x.type} (${x.from})` }); });
      return { total: b.total + ex.reduce((t, x) => t + x.t, 0), text: [b.text].concat(ex.map(x => x.text)).join(' + ') };
    };
    const vsText = () => (d.vs || []).map(x => { const r = DICE.rollExpr(x.dice); return ` · vs ${x.foe}: +${r.total}${x.type ? ' ' + x.type : ''}`; }).join('');
    if (mode === 'damage') {
      if (!hasDmg) { toast('This attack has no damage formula.'); return; }
      const dm = rollDmg(1);
      emit({ title: `${who()}: ${name} damage`, total: dm.total, lines: [dm.text + (w.type ? ` (${w.type})` : '') + vsText()] }, priv);
      return;
    }
    const charging = mode === 'full' && !!(App.ch.combat && App.ch.combat.sit && App.ch.combat.sit.charge);
    if (charging) mode = 'single';
    const bonuses = mode === 'single' ? d.attacks.slice(0, 1) : d.attacks;
    const lines = [];
    let anyCrit = false, anyFumble = false, dmgTotal = 0;
    bonuses.forEach((b, k) => {
      const r = DICE.check(b);
      let line = `**Attack ${bonuses.length > 1 ? k + 1 : ''}: ${r.total}** (d20 ${r.nat} ${DICE.signed(b)})`.replace('Attack :', 'Attack:');
      let critConfirmed = false;
      if (r.nat === 1) { line += ' natural 1, miss'; anyFumble = true; }
      else if (r.nat >= low) {
        const c = DICE.check(b);
        critConfirmed = c.nat !== 1;
        line += ` threat! confirm ${c.total} (d20 ${c.nat})`;
        anyCrit = true;
      }
      if (hasDmg && r.nat !== 1) {
        const normal = rollDmg(1);
        line += ` · dmg **${normal.total}** (${normal.text})`;
        dmgTotal += normal.total;
        if (r.nat >= low) {
          const crit = rollDmg(mult);
          line += ` · if confirmed: **${crit.total}** (x${mult}: ${crit.text})`;
        }
        line += vsText();
      }
      lines.push(line);
    });
    if (w.type) lines.push(`Damage type: ${w.type}`);
    if (charging) lines.push('Charging: one attack (+2 to hit included, -2 AC until your next turn)');
    const ammoLine = spendAmmo(w, bonuses.length);
    if (ammoLine) { lines.push(ammoLine); changed(true); }
    (d.vs || []).filter(x => x.atk).forEach(x => lines.push(`${x.from}: +${x.atk} to hit vs ${x.foe} (not included above)`));
    emit({ title: `${who()}: ${name}${mode === 'full' && bonuses.length > 1 ? ' (full attack)' : ''}`, total: null, lines, crit: anyCrit, fumble: anyFumble && !anyCrit }, priv);
  }
  function overrideDamage(expr, times) {
    let total = 0; const parts = [];
    for (let k = 0; k < times; k++) { const r = DICE.rollExpr(expr); total += r.total; parts.push(r.text); }
    return { total, text: parts.join(' + ') };
  }
  // ----- Spell setup: damage/healing dice, touch attack, buff
  // SRD details of a spell by name (casting time, school, class levels), once the spell data has loaded
  function srdSpell(s) { return SRD && SRD.loaded('spells') && s && s.name ? SRD.find('spells', s.name) : null; }
  function spellCastTime(s) {
    const it = srdSpell(s), ct = String((it && it.ct) || '').trim().toLowerCase();
    if (!ct || /^1 standard action$/.test(ct)) return '';
    return ct.replace(/^1 (swift|immediate|move) action$/, '$1').replace(/^1 full-round action$/, 'full-round').replace(/^1 round$/, '1 round');
  }
  function spellSchool(s) { const it = srdSpell(s); return it && it.sc ? it.sc : ''; }
  // "Level 2 for Wizard" when the spell sits on a different level than your class's list says
  function spellLevelNote(s, L) {
    const it = srdSpell(s), cls = App.ch.spellcasting.className;
    if (!it || !cls) return '';
    const lv = SRD.spellLevel(it, cls);
    if (lv === null) return SRD.hasSpellList(cls) ? `not on the ${cls} list` : '';
    return lv !== L ? `level ${lv} for ${cls}` : '';
  }
  function spellListId(L) {
    const cls = App.ch && App.ch.spellcasting.className;
    return cls ? `srd-spells-${E.classSlug(SRD ? SRD.classKey(cls) : cls)}-${L}` : 'srd-spells';
  }
  function spellSummary(s) {
    const bits = [];
    const ct = spellCastTime(s);
    if (ct) bits.push(ct);
    if (s.attack) bits.push(s.attack === 'rtouch' ? 'ranged touch' : 'melee touch');
    if (s.dmgDie) bits.push(`${(c => (/^\d+$/.test(c) ? c : `(${c})`))(String(s.dmgCount || '1').trim())}d${s.dmgDie}${s.dmgBonus ? ' + ' + s.dmgBonus : ''}${s.tempHp ? ' temp HP' : s.healing ? ' healing' : s.dmgType ? ' ' + s.dmgType : ''}${s.rays && String(s.rays).trim() && String(s.rays).trim() !== '1' ? ' per ray' : ''}`);
    if (s.save) bits.push(s.save);
    if (s.buff && s.buff.on) bits.push('buff' + (s.buff.target && s.buff.target !== 'self' ? ' → ' + targetName(s.buff.target) : ''));
    return bits.join(' · ');
  }
  function targetName(t) {
    if (!t || t === 'self') return App.ch.info.name || 'you';
    const c = App.ch.companions.find(x => 'c:' + x.id === t);
    return c ? (c.name || c.species || c.kind) : 'missing companion';
  }
  function formulaCell(path, ph, title, varsPath) {
    const el = inp(path, { ph, cls: 'bonus-value', title: title || 'A number or a formula; cl = caster level. Click ? for help.' });
    return `<span class="val-cell">${varsPath ? el.replace('<input ', `<input data-vars="${esc(varsPath)}" `) : el}<span class="bonus-result"></span>${formulaHelp(!!varsPath)}</span>`;
  }
  function spellConfig(L, i) { return spellConfigAt(`spellcasting/levels/${L}/spells/${i}`, App.ch.spellcasting.levels[L].spells[i]); }
  // Setup panel shared by spells and spell-like abilities (sla adds caster level and DC fields).
  function spellConfigAt(p, s, sla, opts = {}) {
    const fc = (path, ph, title) => formulaCell(path, ph, title, opts.varsPath);
    const targets = [{ v: 'self', l: (App.ch.info.name || 'Me') + ' (self)' }].concat(App.ch.companions.map(c => ({ v: 'c:' + c.id, l: (c.name || c.species || c.kind) + ' (companion)' })));
    // A companion's own spells list that companion first, so it is the default buff target
    if (opts.firstTarget) targets.sort((a, b) => (b.v === opts.firstTarget) - (a.v === opts.firstTarget));
    const buff = s.buff || {};
    return `<div class="spell-config">
      <div class="fields">
        ${sla ? field('Caster level', fc(`${p}/cl`, (opts.clPh || 'yours (' + App.d.spells.cl + ')'), (opts.clTitle || 'Blank = your caster level. Racial abilities often use your character level: type level'))) + field('Save DC', fc(`${p}/dc`, 'e.g. 10 + 2 + cha', 'Usually 10 + spell level + Cha modifier; blank = no DC')) : ''}
        ${field('Attack roll', sel(`${p}/attack`, [{ v: 'rtouch', l: 'Ranged touch' }, { v: 'mtouch', l: 'Melee touch' }], { blank: 'None', rerender: true }))}
        ${field('Dice count', fc(`${p}/dmgCount`, 'e.g. min(cl, 5)'))}
        ${field('Rays / missiles', fc(`${p}/rays`, '1', 'How many rays or missiles; each rolls its own attack and damage. e.g. min(3, 1 + floor((cl - 3) / 4)) for scorching ray'))}
        ${field('Die', sel(`${p}/dmgDie`, [4, 6, 8, 10, 12, 20].map(x => ({ v: x, l: 'd' + x })), { blank: 'no dice', type: 'num', rerender: true }))}
        ${field('Bonus', fc(`${p}/dmgBonus`, 'e.g. min(cl, 5)'))}
        ${field('Damage type', inp(`${p}/dmgType`, { ph: 'fire, positive…' }))}
        ${field('Saving throw', inp(`${p}/save`, { ph: 'Reflex half' }))}
        ${field('Duration', inp(`${p}/duration`, { ph: '1 min/level' }))}
      </div>
      <p class="inline small" style="margin:8px 0 0"><label class="inline">${chk(`${p}/healing`, { rerender: true })} Healing (dice heal instead of damage)</label>
        <label class="inline">${chk(`${p}/tempHp`, { rerender: true, title: 'Casting adds the roll as temporary HP to the target (yours or a companion). Temporary HP from different casts don\'t stack: the higher amount stays.' })} Temporary HP (dice give temporary HP to the target)</label></p>
      <div class="spell-buff">
        <label class="inline"><input type="checkbox" data-bind="${p}/buff/on" data-type="bool" data-rerender${buff.on ? ' checked' : ''}> <strong>Buff:</strong> casting switches on a buff with these bonuses</label>
        ${buff.on ? `<div class="fields" style="margin-top:6px">${field('Target', sel(`${p}/buff/target`, targets, { blank: false }))}</div>
          ${bonusEditor(`${p}/buff/bonuses`, buff.bonuses || [], { varsPath: opts.varsPath })}
          <div class="inline small bonus-tools"><button class="btn small ghost" data-action="add-bonus" data-list="${p}/buff/bonuses" data-type="Untyped (stacks)">+ Bonus</button>
            <button class="btn small ghost" data-action="spell-presets" data-path="${p}">Add standard bonuses</button></div>
          <p class="small muted" style="margin:4px 0 0">The buff appears on the Buffs and Play tabs (or as a companion buff) named after the spell. Switch it off when the spell ends; casting again switches it back on.</p>` : ''}
      </div>
      ${field('Notes', inp(`${p}/notes`, { ph: 'Area, range, special…' }))}
    </div>`;
  }
  function spellPresetFor(name) {
    const P = window.PF_COMPANION.BUFF_PRESETS, n = String(name || '').trim().toLowerCase();
    const key = Object.keys(P).sort((a, b) => b.length - a.length).find(k => { const kk = k.toLowerCase().replace(/ \(spell\)$/, ''); return n === kk || n.startsWith(kk + ',') || n.startsWith(kk + ' ('); });
    return key ? JSON.parse(JSON.stringify(P[key])) : null;
  }
  // Switch on (or create) the effect for a buff spell, on the caster or a companion.
  function applySpellBuff(s, defaultTarget, ctx = {}) {
    const bonuses = JSON.parse(JSON.stringify((s.buff && s.buff.bonuses) || []));
    const t = (s.buff && s.buff.target) || defaultTarget || 'self';
    // A timer from the spell's duration (the setup's, else the rules data's); Extend Spell doubles it
    const sp = srdSpell(s), du = String(s.duration || '').trim() || (sp && sp.du) || '';
    const rounds = ctx.cl ? spellRounds(du, ctx.cl) : null, timed = rounds ? rounds * (ctx.extend ? 2 : 1) : null;
    const setTimer = o => { if (timed) o.rounds = timed; else delete o.rounds; };
    if (t === 'self') {
      let e = App.ch.effects.find(x => x.spellId === s.id);
      if (!e) { e = M.blankEffect(s.name, 'Untyped (stacks)'); e.spellId = s.id; App.ch.effects.push(e); }
      Object.assign(e, { name: s.name, active: true, bonuses });
      setTimer(e);
      return (App.ch.info.name || 'self') + (timed ? ` for ${roundsText(timed)}` : '');
    }
    const c = App.ch.companions.find(x => 'c:' + x.id === t);
    if (!c) return null;
    let b = c.buffs.find(x => x.spellId === s.id);
    if (!b) { b = { name: s.name, active: true, bonuses, spellId: s.id }; c.buffs.push(b); }
    Object.assign(b, { name: s.name, active: true, bonuses });
    setTimer(b);
    return (c.name || c.species || c.kind) + (timed ? ` for ${roundsText(timed)}` : '');
  }
  function castSpell(L, i, priv) {
    const s = App.ch.spellcasting.levels[L].spells[i];
    if (!s || !s.name) { toast('Name the spell first.'); return; }
    const usingPrep = isPreparedCaster() && !castsFromPrepared() && App.ch.spellcasting.levels.some(l => l.spells.some(x => prepCount(x) > 0));
    if (usingPrep && castCount(s) >= prepCount(s)) { toast(prepCount(s) ? `No ${s.name} left prepared today.` : `${s.name} isn't prepared today (Prepare chooses your spells).`); return; }
    const mm = pickedMetamagic();
    const tooHighRod = mm.find(o => o.rod !== undefined && L > o.maxLevel);
    if (tooHighRod) { toast(`${tooHighRod.name} works on spells up to level ${tooHighRod.maxLevel}.`); return; }
    const rodEmpty = mm.find(o => o.rod !== undefined && /^\d+$/.test(String(App.ch.miscItems[o.rod].uses)) && +App.ch.miscItems[o.rod].uses <= 0);
    if (rodEmpty) { toast(`${rodEmpty.name} has no uses left today.`); return; }
    const hgt = mm.some(o => o.heighten) ? heightenBy() : 0, effL = L + hgt;
    if (effL > 9) { toast(`Heightened by ${hgt}, ${s.name} would be level ${effL}: the highest is 9.`); return; }
    const adj = mm.reduce((t, o) => t + (o.adj || 0), 0) + hgt, slotL = L + adj;
    if (slotL > 9) { toast(`That needs a level ${slotL} slot: too high.`); return; }
    const d = App.d, notes = [];
    const lv = App.ch.spellcasting.levels[slotL];
    const perDay = d.spells.levels[slotL].perDay;
    if (adj && slotL > 0 && !(typeof perDay === 'number' && perDay > 0) && perDay !== '∞') { toast(`That needs a level ${slotL} slot, and you don't have any.`); return; }
    if (slotL > 0 && typeof perDay === 'number') { if ((lv.used || 0) < perDay) lv.used = (lv.used || 0) + 1; else notes.push(`no level ${slotL} slots left`); }
    if (usingPrep) s.cast = castCount(s) + 1;
    mm.forEach(o => { if (o.rod !== undefined) { const x = App.ch.miscItems[o.rod]; if (/^\d+$/.test(String(x.uses))) x.uses = +x.uses - 1; } });
    App.mm = new Set();
    const dcv = d.spells.levels[effL].dc, cl = d.spells.cl;
    const head = `Level ${L} spell${hgt ? `, heightened to level ${effL}` : ''}${adj ? ` in a level ${slotL} slot` : ''} · DC ${dcv} · CL ${cl}${mm.length ? ' · ' + mm.map(o => o.name).join(', ') : ''}${notes.length ? ' · ' + notes.join(', ') : ''}`;
    // Arcane spell failure (Still Spell avoids it)
    const asf = spellFailure();
    if (asf > 0 && !mm.some(o => o.still)) {
      const roll = 1 + Math.floor(Math.random() * 100);
      if (roll <= asf) {
        changed(true);
        emit({ title: `${who()} casts ${s.name}`, total: null, kind: 'info', lines: [head, `**Arcane spell failure:** rolled ${roll} on d%, needed over ${asf}. The spell fails and the slot is lost.`], fumble: true }, priv);
        return;
      }
      notes.push(`spell failure ${asf}%: rolled ${roll}, cast`);
    }
    const ctx = { level: effL, extend: mm.some(o => o.extend), empower: mm.some(o => o.empower), maximize: mm.some(o => o.maximize), intensified: mm.some(o => o.intensified) };
    const r = resolveCast(s, cl, dcv, head + (asf > 0 && !mm.some(o => o.still) ? ` · ${notes[notes.length - 1]}` : ''), ctx);
    if (mm.some(o => !o.empower && !o.maximize && !o.extend && !o.intensified && !o.heighten && o.note)) r.lines.push('Metamagic: ' + mm.filter(o => o.note && !o.heighten).map(o => `${o.name} (${o.note})`).join(', '));
    if (hgt) r.lines.push(`Heightened: it counts as a level ${effL} spell for its save DC, beating globes and similar effects, and anything else that depends on spell level.`);
    if (adj && (!isPreparedCaster() || castsFromPrepared())) r.lines.push(mm.some(o => /quicken/i.test(o.name)) ? 'Quickened: a swift action.' : 'Spontaneous metamagic: casting takes a full-round action (unless it already took longer).');
    changed(true);
    emit({ title: `${who()} casts ${s.name}`, total: r.total, kind: r.total === null ? 'info' : undefined, lines: r.lines, crit: r.crit, fumble: r.fumble }, priv);
  }
  // Rolls a spell's or spell-like ability's configured attack and dice and switches on its buff.
  function resolveCast(s, cl, dcv, header, ctx = {}) {
    const d = App.d;
    ctx.cl = cl;
    const V = Object.assign({}, ctx.vars || d.formulaVars, { cl });
    const lines = [header];
    let total = null, crit = false, fumble = false, threat = false;
    // Several rays or missiles: each gets its own attack (and crit check) and damage
    const rays = String(s.rays || '').trim() ? Math.max(1, Math.min(20, E.evalBonus(String(s.rays), V) || 1)) : 1;
    if (rays > 1 && !s.tempHp && !s.healing) {
      const b = s.attack === 'rtouch'
        ? (ctx.touchRanged !== undefined ? ctx.touchRanged : d.bab + d.mods.dex + d.size.atk + d.effectTotals.rAtk)
        : (ctx.touchMelee !== undefined ? ctx.touchMelee : d.bab + d.mods.str + d.size.atk + d.effectTotals.mAtk);
      const count = Math.max(1, E.evalBonus(intensify(s.dmgCount, ctx), V) || 1);
      const bonus = E.evalBonus(s.dmgBonus || 0, V) || 0;
      const what = s.attack ? 'Ray' : 'Missile';
      spellDamage.spell = s; spellDamage.ctx = ctx;
      total = 0;
      for (let i = 1; i <= rays; i++) {
        let line = `**${what} ${i}:**`, miss = false, critOn = false;
        if (s.attack) {
          const r = DICE.check(b);
          line += ` touch **${r.total}** (d20 ${r.nat} ${DICE.signed(b)})`;
          if (r.nat === 1) { line += ' natural 1, miss'; miss = true; }
          else if (r.nat === 20) { const c2 = DICE.check(b); critOn = true; crit = true; line += ` threat! confirm ${c2.total} (d20 ${c2.nat})`; }
        }
        if (s.dmgDie && !miss) line += (s.attack ? ' ·' : '') + spellDamage(count, bonus, critOn, n => { total += n; });
        lines.push(line);
      }
      if (s.dmgDie) lines.push(`Total if all ${s.attack ? 'hit' : 'strike one target'}: **${total}**`);
      return finishCast(s, dcv, ctx, lines, total, crit, false);
    }
    if (s.attack) {
      const b = s.attack === 'rtouch'
        ? (ctx.touchRanged !== undefined ? ctx.touchRanged : d.bab + d.mods.dex + d.size.atk + d.effectTotals.rAtk)
        : (ctx.touchMelee !== undefined ? ctx.touchMelee : d.bab + d.mods.str + d.size.atk + d.effectTotals.mAtk);
      const r = DICE.check(b);
      let line = `**${s.attack === 'rtouch' ? 'Ranged' : 'Melee'} touch: ${r.total}** (d20 ${r.nat} ${DICE.signed(b)})`;
      if (r.nat === 1) { line += ' natural 1, miss'; fumble = true; }
      else if (r.nat === 20) { const c2 = DICE.check(b); line += ` threat! confirm ${c2.total} (d20 ${c2.nat})`; crit = threat = true; }
      lines.push(line);
    }
    if (s.dmgDie && !fumble) {
      const count = Math.max(1, E.evalBonus(intensify(s.dmgCount, ctx), V) || 1);
      const bonus = E.evalBonus(s.dmgBonus || 0, V) || 0;
      const r = spellRoll(count, s.dmgDie, bonus, 1, ctx);
      total = r.total;
      if (s.tempHp) {
        const t = (s.buff && s.buff.target) || ctx.defaultTarget || 'self';
        const tn = applyTempHp(t, r.total);
        lines.push(`**Temporary HP: ${r.total}** (${r.text})${tn ? ' → ' + tn : ''}`);
        return finishCast(s, dcv, ctx, lines, total, crit, fumble);
      }
      let line = `**${s.healing ? 'Healing' : 'Damage'}: ${r.total}** (${r.text})${!s.healing && s.dmgType ? ' ' + s.dmgType : ''}`;
      // Like a weapon: a threat still has to be confirmed, so the critical damage is shown for when it is
      if (threat && !s.healing) { const c2 = spellRoll(count, s.dmgDie, bonus, 2, ctx); line += ` · if confirmed: **${c2.total}** (x2: ${c2.text})`; }
      lines.push(line);
    }
    return finishCast(s, dcv, ctx, lines, total, crit, fumble);
  }
  // One ray's or missile's damage text. Like a weapon: on a threat the critical damage (dice rolled twice) is shown for if it's confirmed.
  function spellDamage(count, bonus, threat, addTotal) {
    const s = spellDamage.spell;
    const normal = spellRoll(count, s.dmgDie, bonus, 1, spellDamage.ctx);
    addTotal(normal.total);
    let out = ` dmg **${normal.total}** (${normal.text})${s.dmgType ? ' ' + s.dmgType : ''}`;
    if (threat) { const c2 = spellRoll(count, s.dmgDie, bonus, 2, spellDamage.ctx); out += ` · if confirmed: **${c2.total}** (x2: ${c2.text})`; }
    return out;
  }
  function finishCast(s, dcv, ctx, lines, total, crit, fumble) {
    if (s.save) lines.push(`Save: ${s.save}${dcv !== null && dcv !== undefined ? ', DC ' + dcv : ''}`);
    if (s.duration) lines.push(`Duration: ${s.duration}`);
    // Never set up and the sheet knows its bonuses (expeditious retreat, shield, enlarge person): it's a buff
    if (!s.buff) { const pre = spellPresetFor(s.name); if (pre) s.buff = { on: true, target: ctx.defaultTarget || 'self', bonuses: pre }; }
    if (!(s.buff && s.buff.on)) { const t = spellTimer(s, ctx); if (t) lines.push(t); }
    if (s.buff && s.buff.on) {
      const tn = applySpellBuff(s, ctx.defaultTarget, ctx);
      lines.push(tn ? `Buff on: ${tn}` : 'Buff target companion not found; pick a target in the spell setup.');
    }
    if (s.notes) lines.push(s.notes);
    return { lines, total, crit, fumble };
  }
  // A spell with a lasting duration that isn't a buff (hold person, silence, expeditious retreat set up by hand) still
  // gets a timer on the Combat card: rounds from its duration at the caster level, or "concentration"
  function spellTimer(s, ctx) {
    const sp = srdSpell(s), du = String(s.duration || '').trim() || (sp && sp.du) || '';
    if (!du || /^(instantaneous|permanent)/i.test(du)) return '';
    const conc = /^concentration/i.test(du);
    let rounds = conc ? null : spellRounds(du, ctx.cl || App.d.spells.cl || 1);
    if (!conc && !rounds) return '';
    if (rounds && ctx.extend) rounds *= 2;
    const cb = App.ch.combat = App.ch.combat || { round: 0, sit: {} };
    cb.spells = cb.spells || [];
    const owner = ctx.defaultTarget && ctx.defaultTarget !== 'self' ? targetName(ctx.defaultTarget) : '';
    const name = s.name + (owner ? ` (${owner})` : '');
    const had = cb.spells.find(x => x.name === name);
    const t = had || { id: M.uid(), name };
    if (rounds) t.rounds = rounds; else { delete t.rounds; t.conc = true; }
    if (!had) cb.spells.push(t);
    return conc ? 'In effect while you concentrate: listed under Timers on the Combat card.' : `Timer: ${roundsText(rounds)} (Combat card).`;
  }
  // Temporary HP from a spell: the higher amount stays (they don't stack).
  function applyTempHp(t, amt) {
    if (t === 'self') {
      App.ch.hp.temp = Math.max(Number(App.ch.hp.temp) || 0, amt);
      return App.ch.info.name || 'you';
    }
    const c = App.ch.companions.find(x => 'c:' + x.id === t);
    if (!c) return null;
    c.temp = Math.max(Number(c.temp) || 0, amt);
    return c.name || c.species || c.kind;
  }
  // Dice the SRD text doesn't give in a parseable form.
  const SPELL_DICE = {
    'aid': { dmgCount: '1', dmgDie: 8, dmgBonus: 'min(cl, 10)', tempHp: true },
    'false life': { dmgCount: '1', dmgDie: 10, dmgBonus: 'min(cl, 10)', tempHp: true },
    "heroes' feast": { dmgCount: '1', dmgDie: 8, dmgBonus: 'min(floor(cl/2), 10)', tempHp: true },
    'magic missile': { rays: 'min(5, floor((cl + 1) / 2))', dmgCount: '1', dmgDie: 4, dmgBonus: '1', dmgType: 'force' },
    'scorching ray': { rays: 'min(3, 1 + floor((cl - 3) / 4))', dmgCount: '4', dmgDie: 6, dmgType: 'fire', attack: 'rtouch' },
  };
  function spellDiceFor(name) {
    const x = SPELL_DICE[String(name || '').trim().toLowerCase().replace(/[’]/g, "'")];
    return x ? Object.assign({}, x) : null;
  }
  // Fill blank dice fields from SPELL_DICE; returns how many fields were set.
  function applySpellDice(s) {
    const x = spellDiceFor(s.name);
    if (!x) return 0;
    let c = 0;
    // The ray count can be added to a spell that already has its dice; the dice only when they're blank
    if (x.rays && blankish(s.rays)) { s.rays = x.rays; c++; }
    if (!blankish(s.dmgDie)) return c;
    for (const k of Object.keys(x)) if (k !== 'rays' && (blankish(s[k]) || s[k] === false)) { s[k] = x[k]; c++; }
    return c;
  }
  // A companion's spell or ability: its HD as caster level unless set, its own touch attack and modifiers.
  function castCompSpell(ci, i, priv) {
    const c = App.ch.companions[ci], it = c.spells[i], dc = App.d.companions[ci];
    if (!it || !it.name) { toast('Name the ability first.'); return; }
    const empty = /^\d+$/.test(String(it.uses)) && +it.uses === 0;
    if (/^\d+$/.test(String(it.uses)) && +it.uses > 0) it.uses = String(+it.uses - 1);
    const cl = String(it.cl || '').trim() ? (E.evalBonus(it.cl, dc.formulaVars) ?? dc.hd) : dc.hd;
    const vars = Object.assign({}, dc.formulaVars, { cl });
    const dcv = String(it.dc || '').trim() ? E.evalBonus(it.dc, vars) : null;
    const r = resolveCast(it, cl, dcv, `CL ${cl}${dcv !== null ? ' · DC ' + dcv : ''}${empty ? ' · no uses left' : ''}`,
      { vars: dc.formulaVars, touchRanged: dc.touchRanged, touchMelee: dc.touchMelee, defaultTarget: 'c:' + c.id });
    changed(true);
    emit({ title: `${compWho(ci)} uses ${it.name}`, total: r.total, kind: r.total === null ? 'info' : undefined, lines: r.lines, crit: r.crit, fumble: r.fumble }, priv);
  }
  function castSla(g, i, priv) {
    const it = App.ch.spellcasting.sla[g].items[i];
    if (!it || !it.name) { toast('Name the ability first.'); return; }
    const empty = /^\d+$/.test(String(it.uses)) && +it.uses === 0;
    if (/^\d+$/.test(String(it.uses)) && +it.uses > 0) it.uses = String(+it.uses - 1);
    const d = App.d;
    // Caster level: the ability's own formula (e.g. level), or your spellcasting CL, or your level
    const cl = String(it.cl || '').trim() ? (E.evalBonus(it.cl, d.formulaVars) ?? (d.spells.cl || d.level)) : (d.spells.cl || d.level);
    const dcv = String(it.dc || '').trim() ? E.evalBonus(it.dc, Object.assign({}, d.formulaVars, { cl })) : null;
    const label = App.ch.spellcasting.sla[g].label;
    const r = resolveCast(it, cl, dcv, `Spell-like ability (${label}) · CL ${cl}${dcv !== null ? ' · DC ' + dcv : ''}${empty ? ' · no uses left' : ''}`);
    changed(true);
    emit({ title: `${who()} uses ${it.name}`, total: r.total, kind: r.total === null ? 'info' : undefined, lines: r.lines, crit: r.crit, fumble: r.fumble }, priv);
  }

  async function emit(roll, priv) {
    const entry = Object.assign({ id: M.uid(), ts: Date.now(), private: !!priv, status: '' }, roll);
    App.log.unshift(entry);
    App.log = App.log.slice(0, 60);
    const s = App.settings;
    const send = !priv && s.enabled !== false && DC.isWebhook(s.webhook);
    entry.status = priv ? 'Private roll' : (send ? 'Sending to Discord…' : (s.webhook ? 'Discord off' : 'Not sent (no webhook set)'));
    renderLog();
    popRoll(entry);
    if (send) {
      const res = await DC.send(s.webhook, entry, { username: s.username || entry.title.split(':')[0].replace(/ (casts|uses) .*$/, ''), avatar: s.avatar });
      entry.status = res.ok ? 'Sent to Discord' : res.error;
      entry.err = !res.ok;
      renderLog();
      if (!$('#roll-pop').classList.contains('hidden')) popRoll(entry);
    }
    lsSet(LS.log, App.log.slice(0, 30).map(x => Object.assign({}, x)));
  }
  let popTimer = null;
  function logEntryHtml(x) {
    return `<div class="log-entry${x.crit ? ' crit' : ''}${x.fumble ? ' fumble' : ''}">
      <div class="title"><span>${esc(x.title)}</span>${x.total !== null && x.total !== undefined ? `<span class="total">${esc(x.total)}</span>` : ''}</div>
      <div class="detail">${x.lines.map(l => esc(l).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')).join('\n')}</div>
      <div class="status${x.err ? ' err' : ''}">${new Date(x.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${esc(x.status)}</div></div>`;
  }
  function popRoll(x) {
    let el = $('#roll-pop');
    if (!el) { el = document.createElement('div'); el.id = 'roll-pop'; el.className = 'roll-pop'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.innerHTML = logEntryHtml(x); el.classList.remove('hidden');
    clearTimeout(popTimer); popTimer = setTimeout(() => el.classList.add('hidden'), 7000);
  }
  function renderLog() {
    const el = $('#log');
    el.innerHTML = App.log.map(logEntryHtml).join('') ||
      '<p class="small muted">Click any 🎲 value to roll it. Shift-click rolls privately.</p>';
  }
  function renderDiscordState() {
    const s = App.settings, on = s.enabled !== false && DC.isWebhook(s.webhook);
    $('#discord-state').innerHTML = `<span class="dot${on ? ' on' : ''}"></span>${on ? 'Rolls post to Discord' : 'Discord not connected'}`;
  }
  function saveDiscordSettings(announce) {
    const url = $('#set-webhook').value.trim();
    if (url && !DC.isWebhook(url)) { toast('That does not look like a Discord webhook URL.'); return; }
    App.settings.webhook = url;
    App.settings.username = $('#set-username').value.trim();
    App.settings.avatar = $('#set-avatar').value.trim();
    App.settings.enabled = $('#set-enabled').checked;
    lsSet(LS.settings, App.settings);
    renderDiscordState();
    if (announce) toast('Discord settings saved.');
  }

  // ---------- Misc UI ----------
  let toastTimer = null;
  // ----- SRD autofill: picking a known name fills in fields you left blank (it never overwrites)
  const SRD = window.PF_SRD;
  function srdDatalists(tab) {
    if (!SRD) return;
    const want = {
      features: [['srd-worn', ['items'], x => x.slot && x.slot !== 'none'], ['srd-gear', ['gear', 'weapons', 'armor', 'items']], ['srd-misc', ['items'], x => !x.slot || /^none/i.test(x.slot)], ['srd-spells', ['spells']]],
      feats: [['srd-feats', ['feats']]].concat(App.featType ? [[featListId(), ['feats'], x => String(x.t || '').split(/,\s*/).includes(App.featType)]] : []),
      character: [['srd-traits', ['traits']]],
      overview: [['srd-traits', ['traits']]],
      combat: [['srd-weapons', ['weapons']]],
      spells: [['srd-spells', ['spells']]].concat(App.ch && App.ch.spellcasting.className ? Array.from({ length: 10 }, (_, L) => {
        const cls = App.ch.spellcasting.className;
        return [spellListId(L), ['spells'], x => !SRD.hasSpellList(cls) || SRD.spellLevel(x, cls) === L];
      }) : []),
      companion: [['srd-creatures', ['companions', 'monsters']], ['srd-feats', ['feats']], ['srd-spells', ['spells']], ['srd-worn', ['items'], x => x.slot && x.slot !== 'none'], ['srd-evolutions', ['evolutions']]],
    }[tab] || [];
    if ((tab === 'character' || tab === 'overview') && (!SRD.loaded('archetypes') || !SRD.loaded('choices'))) SRD.ensure(['archetypes', 'choices']).then(() => { if (App.tab === tab) render(); });
    want.forEach(([id, kinds, filter]) => SRD.datalist(id, kinds, filter));
    // Feat types, prerequisites and trait categories show once their data has loaded
    // (and weapons' special qualities)
    for (const [t, kind] of [['feats', 'feats'], ['character', 'traits'], ['overview', 'traits'], ['play', 'weapons'], ['combat', 'weapons']]) {
      if (kind === 'weapons' && !(App.ch && App.ch.weapons.length)) continue;
      if (tab === t && !SRD.loaded(kind)) SRD.load(kind).then(() => { if (App.tab === tab) render(); });
    }
    // Casting times and schools in spell summaries need the spell data
    if ((tab === 'play' || tab === 'spells' || tab === 'companion') && !SRD.loaded('spells') && App.ch && (App.ch.spellcasting.levels.some(l => l.spells.length) || App.ch.spellcasting.className)) {
      SRD.load('spells').then(() => { if (App.tab === tab) render(); });
    }
  }
  const blankish = v => v === undefined || v === null || String(v).trim() === '';
  const SRD_RULES = [
    { re: /^(companions\/\d+\/)?feats\/\d+\/name$/, kinds: ['feats'], fill: (o, it, f) =>
      f('text', (it.p ? `Prerequisites: ${it.p}\n` : '') + (it.b || it.d)) + standardBonuses(o, 'feat', o.name) },
    { re: /^traits\/\d+\/text$/, kinds: ['traits'], fill: (o, it) => {
      if (String(o.text).includes(':')) return 0;
      o.text = `${it.n}: ${it.d}`;
      return 1 + standardBonuses(o, 'trait', it.n);
    } },
    { re: /^classFeatures\/\d+\/name$/, kinds: ['classes'], lookup: name => {
      const t = SRD.classFeatureText(name, App.d.classes.filter(c => c.name).map(c => c.name));
      return t ? { n: name, d: t } : null;
    }, fill: (o, it, f) => f('text', it.d) + standardBonuses(o, 'feature', o.name) },
    // Worn items: description and usual bonuses; placeWorn() then moves the item to its slot's row
    { re: /^slots\/\d+\/item$/, kinds: ['items'], fill: (o, it, f) => f('text', it.d) + standardBonuses(o, 'item', o.item) },
    { re: /^miscItems\/\d+\/name$/, kinds: ['items'], fill: (o, it, f) => f('text', it.d) + f('weight', it.w || 0) + f('value', SRD.priceOf(it, o.name)) + standardBonuses(o, 'item', o.name) },
    // Companion gear: description, slot and usual bonuses
    { re: /^companions\/\d+\/gear\/\d+\/item$/, kinds: ['items'], fill: (o, it, f) => f('text', it.d) + f('slot', wornSlotOf(it.n)) + standardBonuses(o, 'item', o.item) },
    { re: /^inventory\/\d+\/name$/, kinds: ['gear', 'weapons', 'armor', 'items'], fill: (o, it, f) => f('weight', it.w || 0) + f('value', SRD.priceOf(it, o.name)) },
    // "+1 keen flaming longsword": the longsword, without the enhancement and magic abilities
    { re: /^weapons\/\d+\/name$/, kinds: ['weapons'], lookup: name => SRD.find('weapons', name) || (window.PF_MAGIC ? SRD.find('weapons', window.PF_MAGIC.baseWeaponName(name)) : null), fill: fillWeapon },
    { re: /^(spellcasting\/levels\/\d+\/spells|spellcasting\/sla\/\d+\/items|companions\/\d+\/spells)\/\d+\/name$/, kinds: ['spells'], fill: fillSpell },
    { re: /^companions\/\d+\/evolutions\/\d+\/name$/, kinds: ['evolutions'], lookup: evoEntry, fill: fillEvolution },
    // Companion species: animal companion statistics (Core Rulebook, APG, Bestiaries) or a Bestiary stat block
    { re: /^companions\/\d+\/species$/, kinds: ['companions', 'monsters'], lookup: creatureLookup, fill: fillSpecies },
  ];
  function srdRule(path) { return SRD ? SRD_RULES.find(r => r.re.test(path)) : null; }
  // Set up every spell and spell-like ability (yours and companions') that hasn't been set up from the SRD yet
  async function fillSpellsFromSrd() {
    if (!SRD || !App.ch) return 0;
    await SRD.load('spells');
    const paths = [];
    App.ch.spellcasting.levels.forEach((l, L) => l.spells.forEach((s, i) => paths.push(`spellcasting/levels/${L}/spells/${i}/name`)));
    App.ch.spellcasting.sla.forEach((g, gi) => g.items.forEach((s, i) => paths.push(`spellcasting/sla/${gi}/items/${i}/name`)));
    (App.ch.companions || []).forEach((c, ci) => (c.spells || []).forEach((s, i) => paths.push(`companions/${ci}/spells/${i}/name`)));
    let n = 0;
    for (const p of paths) {
      if (await srdAutofill(p, true)) { n++; continue; }
      // Spells set up before ray counts existed (scorching ray, magic missile) still get one
      const s = pathGet(App.ch, p.replace(/\/name$/, ''));
      if (s && applySpellDice(s)) n++;
    }
    return n;
  }
  // Usual bonuses for a feat or trait (Toughness, Iron Will, Reactionary...), only when it has none yet.
  function standardBonuses(o, kind, name) {
    if ((o.bonuses || []).length) return 0;
    const firstClass = (App.ch.classes.find(c => c.name) || {}).name;
    const res = featSuggest(kind, name, skillNameList(), firstClass ? E.classSlug(firstClass) : undefined, o.text);
    if (!res || !res.length) return 0;
    o.bonuses = res;
    return 1;
  }
  // What a field goes back to when autofilled details are cleared
  const SRD_RESET = { crit: '20', mult: 'x2', enh: '0', healing: false, tempHp: false, bonuses: [] };
  // Clear the fields the SRD filled in last time, unless you've changed them since.
  function clearSrdFill(obj) {
    const prev = obj.srdFill;
    if (!prev) return 0;
    let c = 0;
    for (const [k, v] of Object.entries(prev.vals || {})) {
      if (JSON.stringify(obj[k]) !== JSON.stringify(v)) continue;   // edited by hand: keep it
      if (k === 'buff') delete obj[k];
      else obj[k] = k in SRD_RESET ? JSON.parse(JSON.stringify(SRD_RESET[k])) : '';
      c++;
    }
    delete obj.srdFill;
    return c;
  }
  async function srdAutofill(path, quiet) {
    const rule = srdRule(path);
    if (!rule) return 0;
    const parts = path.split('/'); const field = parts.pop();
    const obj = pathGet(App.ch, parts.join('/'));
    if (!obj || obj.srdCustom) return 0;
    const name = obj[field];
    let it = null;
    if (!blankish(name)) {
      await SRD.ensure(rule.kinds);
      it = rule.lookup ? rule.lookup(name) : (SRD.findAny(rule.kinds, field === 'text' ? String(name).split(':')[0] : name) || {}).item;
    }
    // Same entry as before (e.g. you just left the field again): nothing to do
    if (it && obj.srdFill && SRD.key(obj.srdFill.n) === SRD.key(it.n) && SRD.key(obj.srdFill.typed || '') === SRD.key(name)) return 0;
    const prevName = obj.srdFill && obj.srdFill.n;
    const cleared = clearSrdFill(obj);
    if (!it) {
      if (cleared) toast(`Cleared the details filled in for ${prevName}.`);
      return cleared;
    }
    const before = JSON.parse(JSON.stringify(obj));
    const f = (k, v) => {
      if (v === undefined || v === null || v === '' || !blankish(obj[k])) return 0;
      obj[k] = v; return 1;
    };
    const nFilled = rule.fill(obj, it, f, path) || 0;
    // Remember what was filled in, so changing the name later can replace it
    const vals = {};
    for (const k of new Set(Object.keys(before).concat(Object.keys(obj)))) {
      if (k === field || k === 'srdFill') continue;
      if (JSON.stringify(before[k]) !== JSON.stringify(obj[k])) vals[k] = JSON.parse(JSON.stringify(obj[k] === undefined ? null : obj[k]));
    }
    if (Object.keys(vals).length) obj.srdFill = { n: it.n, typed: String(obj[field]), vals };
    if (nFilled && !quiet) toast(`${cleared ? 'Replaced with' : 'Filled in from'} the SRD: ${it.n}${it.s ? ' (' + it.s + ')' : ''}.`);
    return nFilled + cleared;
  }
  // Special qualities (trip, reach...): what you typed, else the rules' entry for the weapon's name
  function weaponSpecial(w, srdOnly) {
    if (!srdOnly && String(w.special || '').trim()) return String(w.special).trim();
    const it = SRD && SRD.loaded('weapons') && w.name ? SRD.find('weapons', w.name) : null;
    const sp = it && it.sp && !/^see text$/i.test(it.sp) ? it.sp : '';
    return sp;
  }
  // ----- Companion species from the rules data
  // "Lion" finds "Cat, Big (Lion, Tiger)"; "Eagle" finds "Bird (Eagle/Hawk/Owl)"
  function creatureLookup(name) {
    const k = SRD.key(name).replace(/\s*\(.*\)$/, '');
    if (!k) return null;
    const names = x => { const out = [SRD.key(x.n)]; const m = x.n.match(/^(.*?)\s*\((.*)\)$/); if (m) { out.push(SRD.key(m[1])); m[2].split(/[\/,]/).forEach(v => out.push(SRD.key(v))); } const cm = x.n.match(/^([^,(]+),\s*([^(]+)/); if (cm) { out.push(SRD.key(`${cm[2]} ${cm[1]}`)); if (/^familiar$/i.test(cm[1].trim())) out.push(SRD.key(cm[2])); } return out; };
    // A familiar's own stat block ("Familiar, Hawk") comes before the full-size animal
    if (App.compIdx !== undefined && (App.ch.companions[App.compIdx] || {}).kind === 'Familiar') {
      const fam = SRD.list('monsters').find(x => SRD.key(x.n) === `familiar, ${k}`);
      if (fam) return { n: fam.n, s: fam.s, ac: null, mon: fam };
    }
    const ac = SRD.find('companions', name) || SRD.list('companions').find(x => names(x).includes(k)) || null;
    const mon = SRD.find('monsters', name) || SRD.list('monsters').find(x => names(x).includes(k)) || null;
    if (!ac && !mon) return null;
    return { n: (ac || mon).n, s: (ac || mon).s, ac, mon };
  }
  const ABIL_ORDER = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const PRIMARY_NATURAL = /^(bite|claws?|gore|slam|sting|talons?|tentacles?)$/i;
  // "bite (1d6), 2 claws (1d4)" or "bite +2 (1d6+1 plus trip), 2 claws +3 (1d4/19-20)" -> companion attacks
  function parseNaturalAttacks(text) {
    const first = String(text || '').split(/\s+or\s+/i)[0];
    const out = [];
    for (const part of first.split(/,\s*(?![^(]*\))|\s+and\s+(?![^(]*\))/)) {
      const m = part.trim().match(/^(?:(\d+)\s+)?([a-z][a-z' -]*?)\s*(?:[+-]\d+(?:\/[+-]\d+)*\s*)?(?:touch\s*)?\(([^)]*)\)/i);
      if (!m) continue;
      const inner = m[3], dice = (inner.match(/(\d+d\d+)/) || [])[1] || '';
      const crit = (inner.match(/\/(\d+)[-\u2013](20)/) || [])[1];
      const mult = (inner.match(/[\u00d7x](\d)/) || [])[1];
      const extra = (inner.match(/\bplus\s+(.+)$/i) || [])[1] || '';
      let nm = m[2].trim().replace(/\b(\w)/, c => c.toUpperCase());
      const single = nm.replace(/s$/i, '');
      out.push({ name: nm, count: +(m[1] || 1), secondary: out.length && !PRIMARY_NATURAL.test(single) && !PRIMARY_NATURAL.test(nm) ? 'true' : 'false',
        ability: 'str', dmgMult: '', dice, crit: crit ? `${crit}-20` : '20', mult: mult ? 'x' + mult : 'x2', misc: 0, dmgMisc: 0, iterative: false, ranged: false, notes: extra });
    }
    return out;
  }
  function fillSpecies(c, hit, f, path) {
    const ci = +path.split('/')[1], dc = App.d.companions[ci];
    // Animal companion statistics for an animal companion (or when there's no stat block to use)
    const isAC = !!hit.ac && (c.kind === 'Animal Companion' || !hit.mon);
    const it = isAC ? hit.ac : (hit.mon || hit.ac);
    let n = 0;
    const blankAbil = Object.values(blankCompanionAbilities(c.kind));
    const abilDefault = ABIL_ORDER.every((a, i) => +c.abilities[a].base === +blankAbil[i] && !+c.abilities[a].adj);
    const setAbil = vals => { if (!abilDefault) return; ABIL_ORDER.forEach((a, i) => { if (vals[i] !== undefined) { c.abilities[a].base = vals[i]; n++; } }); };
    const addSpecial = t => { t = String(t || '').trim().replace(/\.$/, ''); if (t && !String(c.special || '').includes(t)) { c.special = (c.special ? c.special + '\n' : '') + t; n++; } };
    const sizeDefault = c.size === (c.kind === 'Familiar' ? 'Tiny' : 'Medium');
    if (isAC) {
      const st = it.start || {}, adv = it.adv;
      const nat = b => +(String((b && b.ac) || '').match(/([+-]?\d+)\s*natural/) || [0, 0])[1];
      const scores = String(st.ab || '').match(/(Str|Dex|Con|Int|Wis|Cha)\s+(\d+|\u2014|-)/gi) || [];
      const vals = []; scores.forEach(x => { const m = x.match(/(\w+)\s+(.+)/); vals[ABIL_ORDER.indexOf(m[1].toLowerCase())] = /\d/.test(m[2]) ? +m[2] : '-'; });
      setAbil(vals);
      if (sizeDefault && st.size) { c.size = st.size; n++; }
      n += f('speed', st.speed || '');
      if (!+c.natural && nat(st)) { c.natural = nat(st); n++; }
      if (!c.attacks.length) { c.attacks = parseNaturalAttacks(st.atk); n += c.attacks.length; }
      n += f('senses', String(st.sq || '').replace(/\.$/, ''));
      if (st.sa) addSpecial(`Special attacks: ${st.sa}`);
      if (st.spab) addSpecial(st.spab);
      // Its 4th- or 7th-level advancement, applied once the companion's level reaches it
      if (adv) {
        const advText = `${adv.l}th-level advancement: ` + [adv.size ? `size ${adv.size}` : '', adv.ac || '', adv.atk ? `attack ${adv.atk}` : '', adv.ab ? `ability scores ${adv.ab}` : '', adv.sq ? adv.sq.replace(/\.$/, '') : '', adv.sa || ''].filter(Boolean).join('; ');
        addSpecial(advText);
        if (dc && dc.effLevel >= adv.l) {
          if (adv.size) { c.size = adv.size; n++; }
          if (nat(adv)) { c.natural = (+c.natural || 0) + nat(adv); n++; }
          (String(adv.ab || '').match(/(Str|Dex|Con|Int|Wis|Cha)\s*([+-]\d+)/gi) || []).forEach(x => { const m = x.match(/(\w+)\s*([+-]\d+)/); const a = c.abilities[m[1].toLowerCase()]; if (a) { a.adj = (+a.adj || 0) + +m[2]; n++; } });
          if (adv.atk) { const up = parseNaturalAttacks(adv.atk); c.attacks.forEach(a => { const u = up.find(x => SRD.key(x.name).replace(/s$/, '') === SRD.key(a.name).replace(/s$/, '')); if (u && u.dice) a.dice = u.dice; }); }
        }
      }
      return n;
    }
    // A Bestiary stat block
    setAbil((it.ab || []).map(v => (/^\d+$/.test(String(v).trim()) ? +v : '-')));
    if (sizeDefault && it.size) { c.size = it.size; n++; }
    n += f('speed', it.speed || '');
    n += f('senses', String(it.senses || '').replace(/;?\s*Perception [+-]\d+.*$/i, ''));
    if (!+c.natural && it.nat) { c.natural = it.nat; n++; }
    if (!c.attacks.length) { c.attacks = parseNaturalAttacks(it.melee); n += c.attacks.length; }
    n += f('dr', [it.dr ? `DR ${it.dr}` : '', it.resist ? `resist ${it.resist}` : '', it.immune ? `immune ${it.immune}` : '', it.sr ? `SR ${it.sr}` : ''].filter(Boolean).join('; '));
    if (it.sa) addSpecial(`Special attacks: ${it.sa}`);
    if (it.da) addSpecial(`Defensive abilities: ${it.da}`);
    if (it.sq) addSpecial(`Special qualities: ${it.sq}`);
    if (it.ranged) addSpecial(`Ranged: ${it.ranged}`);
    if (c.kind === 'Other' && it.hd) {
      // Hit dice, BAB by creature type, and good saves worked out from its listed saves
      if (+c.hd === 1) { c.hd = it.hd; n++; }
      if (it.hdie && +c.hdSize === 8) { c.hdSize = it.hdie; n++; }
      const type = String(it.type || '').toLowerCase();
      const prog = /construct|dragon|magical beast|monstrous humanoid|outsider/.test(type) ? 'full' : /fey/.test(type) ? 'poor' : 'medium';
      if (c.babProg === 'medium' && prog !== 'medium') { c.babProg = prog; n++; }
      const mod = v => (/^\d+$/.test(String(v)) ? Math.floor((+v - 10) / 2) : 0);
      const ab = it.ab || [];
      const good = 2 + Math.floor(it.hd / 2);
      const base = { fort: parseInt(it.f, 10) - mod(ab[2]), ref: parseInt(it.r, 10) - mod(ab[1]), will: parseInt(it.w, 10) - mod(ab[4]) };
      const gs = {}; for (const k of ['fort', 'ref', 'will']) gs[k] = Number.isFinite(base[k]) && base[k] >= good;
      if (JSON.stringify(gs) !== JSON.stringify(c.goodSaves)) { c.goodSaves = gs; n++; }
    }
    return n;
  }
  function blankCompanionAbilities(kind) { return window.PF_COMPANION.blankCompanion(kind).abilities ? Object.fromEntries(ABIL_ORDER.map(a => [a, window.PF_COMPANION.blankCompanion(kind).abilities[a].base])) : {}; }
  function fillWeapon(w, it, f) {
    const special = it.sp && !/^see text$/i.test(it.sp) ? f('special', it.sp) : 0;
    if (!blankish(w.dice)) return special;          // already set up by hand
    const small = ['Fine', 'Diminutive', 'Tiny', 'Small'].includes(App.d.size.name);
    let c = special + f('dice', small ? it.ds : it.dm);
    const crit = it.cr || '20';
    if (w.crit !== crit) { w.crit = crit; c++; }
    if (w.mult !== it.x) { w.mult = it.x; c++; }
    c += f('range', it.rg ? it.rg + ' ft' : '') + f('type', it.ty) + f('weight', it.w);
    const plus = SRD.enhOf(w.name);
    if (plus && (!w.enh || String(w.enh) === '0')) { w.enh = String(plus); c++; }
    else if (/\b(masterwork|mwk)\b/i.test(w.name) && (!w.enh || String(w.enh) === '0')) { w.enh = 'Mwk'; c++; }
    if (!w.category && it.k !== 'ammo') {
      const cat = D.attackCategories.find(x => x.name.startsWith(it.k === 'ranged' ? 'Ranged Attack' : 'Melee Attack'));
      if (cat) {
        w.category = cat.name; c++;
        const want = it.k === 'ranged' ? (/composite|sling/i.test(it.n) ? 'STR to Damage' : 'DEX to hit (') : it.k === 'two' ? 'Two-Handed Melee' : 'Standard Melee';
        const opt = cat.options.find(o => o.label.includes(want));
        if (opt && !w.formula) w.formula = opt.label;
      }
    }
    return c;
  }
  function fillSpell(s, it, f, path) {
    let c = 0;
    if (it.sv && !/^none$/i.test(it.sv)) c += f('save', it.sv);
    c += f('duration', it.du);
    c += f('notes', [it.d, it.r ? `Range ${it.r.replace(/\.$/, '')}.` : '', it.sr && /^yes/i.test(it.sr) ? 'SR applies.' : ''].filter(Boolean).join(' '));
    if (it.atk) c += f('attack', it.atk);
    c += applySpellDice(s);
    if (it.dmg && blankish(s.dmgDie)) {
      s.dmgDie = it.dmg.d; s.dmgCount = it.dmg.c; c += 2;
      c += f('dmgBonus', it.dmg.b) + f('dmgType', it.dmg.t);
      if (it.heal && !s.healing) { s.healing = true; c++; }
    }
    const preset = spellPresetFor(it.n);
    if (preset && !(s.buff && (s.buff.bonuses || []).length)) {
      const m = path.match(/^companions\/(\d+)\//);
      s.buff = { on: true, target: m ? 'c:' + App.ch.companions[+m[1]].id : 'self', bonuses: preset };
      c++;
    }
    return c;
  }
  // Class features for the character's current levels, from the SRD class tables.
  // Class features for a character's classes and levels, from the SRD class tables, archetypes and class choices.
  // Works on any character (the sheet's or one being imported). Features it adds are tagged (src) so later runs update,
  // replace or remove only what it added, never what you wrote or edited.
  // opts.bonuses: add standard bonuses (Divine Grace, Fast Movement...) and Rage/Smite effects
  // opts.adopt: also give standard bonuses to matching features that were already there (imports)
  function syncClassFeatures(ch, d, opts = {}) {
    const res = { added: 0, updated: 0, removed: 0, spellsAdded: 0, spellsRemoved: 0, missing: [], kept: [], unknown: [] };
    const classes = d.classes.map((c, i) => Object.assign({}, c, { archetypes: (ch.classes[i] && ch.classes[i].archetypes) || [], choices: (ch.classes[i] && ch.classes[i].choices) || [] })).filter(c => c.name && c.level > 0);
    const cap = x => x.charAt(0).toUpperCase() + x.slice(1);
    const skills = d.skills.map(x => x.name).concat(M.SPECIALTY_SKILLS);
    const list = ch.classFeatures;
    const std = (name, cls, text) => (opts.bonuses ? (featSuggest('feature', name, skills, E.classSlug(cls), text) || []) : []);
    const make = (name, text, src, cls) => { const bonuses = std(name, cls, text); return { name, text, bonuses, src, srcHash: textHash(text), srcB: bonuses.length }; };
    const wanted = new Set(), wantSpells = new Set();
    for (const c of classes) {
      const r = SRD.classFeatures(c.name, c.level);
      if (!r) { res.missing.push(c.name); continue; }
      const replaced = new Map();
      const archFeats = [];
      for (const aName of c.archetypes) {
        const A = SRD.archetype(c.name, aName);
        if (!A) { res.unknown.push(aName); continue; }
        for (const ab of A.a) {
          const same = r.features.find(f => featureKey(f.base) === featureKey(ab.n));
          // An ability with its own progression (a carnivalist's sneak attack starts at 2nd) keeps its own level
          const lvl = ab.prog ? ab.l : same ? same.first : ab.l;
          // ...and the class's own version is gone from 1st level even before it starts (no sneak attack at 1st)
          if (ab.prog) ab.r.forEach(x => replaced.set(featureKey(x), A.n));
          if (lvl > c.level) continue;
          if (same) replaced.set(featureKey(same.base), A.n);
          ab.r.forEach(x => replaced.set(featureKey(x), A.n));
          // A progression puts the dice in the name ("Sneak Attack +2d6 (Carnivalist)"), like the class's own feature
          const n = ab.prog ? 1 + Math.floor((c.level - ab.prog.start) / ab.prog.every) : 0;
          const label = ab.prog ? `${ab.n.replace(/\s*\((Ex|Su|Sp)\)$/, '')} +${n}${ab.prog.die || ''}` : ab.n;
          archFeats.push({ name: `${label} (${A.n})`, text: ab.d + (ab.m.length ? `\n(Changes ${ab.m.join(', ')}.)` : ''), src: `arch:${A.n}:${featureKey(ab.n)}` });
        }
      }
      // Base class features (minus replaced ones)
      for (const feat of r.features) {
        const k = featureKey(feat.base), src = `class:${c.name}:${k}`;
        if (replaced.has(k)) {
          for (const x of list.filter(x => featureKey(x.name) === k && !/^(arch|choice):/.test(x.src || '') && !(opts.adopt && !x.src))) {
            if (x.src || !String(x.text || '').trim() || x.text === feat.text) { list.splice(list.indexOf(x), 1); res.removed++; }
            else res.kept.push(`${x.name} (replaced by ${replaced.get(k)})`);
          }
          continue;
        }
        wanted.add(src);
        const have = list.find(x => x.src === src) || list.find(x => !x.src && featureKey(x.name) === k) || (opts.adopt ? list.find(x => !x.src && sameFeature(featureKey(x.name), k)) : null);
        if (have) {
          fullerInto(have, feat.text);
          if (have.src === src && have.name.toLowerCase() !== feat.name.toLowerCase() && /\d/.test(feat.name)) { have.name = cap(feat.name); res.updated++; }
          if (!have.src) {
            have.src = src;
            if (opts.adopt && !(have.bonuses || []).length) { have.bonuses = std(feat.name, c.name, have.text || feat.text); have.srcB = have.bonuses.length; }
            if (!String(have.text || '').trim()) have.text = feat.text;
          }
          continue;
        }
        list.push(make(cap(feat.name), feat.text, src, c.name));
        res.added++;
      }
      const add = (name, text, src) => {
        wanted.add(src);
        const had = list.find(x => x.src === src);
        if (had) { fullerInto(had, text); if (had.name !== name && /\+\d+d\d/.test(name)) had.name = name; return; }
        // A feature you typed yourself with the same name (e.g. from a spreadsheet): tag it instead of adding a copy
        const mine = list.find(x => !x.src && featureKey(x.name) === featureKey(name));
        if (mine) { mine.src = src; if (!String(mine.text || '').trim()) mine.text = text; return; }
        list.push(make(name, text, src, c.name));
        res.added++;
      };
      archFeats.forEach(f => add(f.name, f.text, f.src));
      // Class choices: path powers by level, talents, sub-picks, automatic deeds, and bonus spells
      const all = SRD.choicesFor(c.name);
      const caster = String(ch.spellcasting.className || '').toLowerCase() === String(c.name).toLowerCase();
      const addSpells = opt => {
        if (!caster || !opt.sp) return;
        for (const [lv, raw] of opt.sp) {
          const L = opt.st === 'spell' ? lv : (lv % 2 ? (lv - 1) / 2 : lv / 2);
          if (L < 0 || L > 9) continue;
          if (opt.st === 'spell' ? !(d.spells.levels[L] && d.spells.levels[L].perDay > 0) : lv > c.level) continue;
          const name = raw.charAt(0).toUpperCase() + raw.slice(1);
          const tag = `${opt.g}:${opt.n}:${name.toLowerCase()}`;
          wantSpells.add(tag);
          const lvl = ch.spellcasting.levels[L];
          if (lvl.spells.some(x => x.srcTag === tag || x.name.toLowerCase() === name.toLowerCase())) continue;
          lvl.spells.push({ id: M.uid(), name, prepared: '', notes: `${opt.g}: ${opt.n}`, srcTag: tag });
          res.spellsAdded++;
        }
      };
      for (const pk of c.choices) {
        if (pk.parent) {
          const par = all.find(x => x.n === pk.parent && x.picks);
          const it = par && par.picks.find(x => x.n === pk.n);
          if (it) add(`${it.n} (${pk.parent})`, it.d, `choice:${pk.g}:${pk.parent}:${featureKey(it.n)}`);
          continue;
        }
        const opt = all.find(x => x.g === pk.g && x.n.toLowerCase() === pk.n.toLowerCase());
        if (!opt) { res.unknown.push(pk.n); continue; }
        if (opt.k === 'talent') { add(opt.n, opt.d, `choice:${opt.g}:${featureKey(opt.n)}`); continue; }
        let powers = opt.p || [], spellOpt = opt;
        if (opt.g === 'Subdomain' && opt.assoc) {
          const dom = all.find(x => x.g === 'Domain' && x.n.toLowerCase().startsWith(opt.assoc.toLowerCase()));
          if (dom) {
            const repl = powers.filter(pw => pw.r);
            powers = dom.p.filter(pw => !repl.some(rp => featureKey(rp.r) === featureKey(pw.n))).concat(powers);
            const sp = new Map((dom.sp || []).map(([L, n]) => [L, n]));
            (opt.sp || []).forEach(([L, n]) => sp.set(L, n));
            spellOpt = Object.assign({}, opt, { sp: [...sp.entries()], st: 'spell' });
          }
        }
        for (const pw of powers) if (pw.l <= c.level) add(pw.n.toLowerCase() === opt.n.toLowerCase() ? opt.n : `${pw.n} (${opt.n})`, pw.d, `choice:${opt.g}:${opt.n}:${featureKey(pw.n)}`);
        addSpells(spellOpt);
      }
      for (const opt of all.filter(x => x.k === 'auto' && x.l <= c.level)) add(opt.n, opt.d, `choice:${opt.g}:${featureKey(opt.n)}`);
    }
    // Take out tagged features no longer earned or chosen (a level lowered, an archetype or choice removed), unless edited
    const synced = new Set(classes.filter(c => SRD.classFeatures(c.name, c.level)).map(c => c.name));
    for (const x of list.slice()) {
      const m = String(x.src || '').match(/^(class|arch|choice):/);
      if (!m || wanted.has(x.src)) continue;
      if (m[1] === 'class' && !synced.has(x.src.split(':')[1]) && ch.classes.some(c => c.name === x.src.split(':')[1])) continue;   // a class this run didn't look at
      const edited = x.srcHash === undefined || x.srcHash !== textHash(x.text) || (x.bonuses || []).length !== (x.srcB || 0);
      if (edited) { if (m[1] !== 'class') res.kept.push(`${x.name} (no longer chosen)`); continue; }
      list.splice(list.indexOf(x), 1); res.removed++;
    }
    for (const lvl of ch.spellcasting.levels) {
      const before = lvl.spells.length;
      lvl.spells = lvl.spells.filter(x => !x.srcTag || wantSpells.has(x.srcTag) || x.prepared);
      res.spellsRemoved += before - lvl.spells.length;
    }
    // Rage and Smite come with a switchable effect
    if (opts.bonuses) {
      for (const [re, kind, clsRe] of [[/^(greater |mighty )?(rage|bloodrage)$/, 'rage', /barbarian|bloodrager|skald/i], [/^smite (evil|good)$/, 'smite', /paladin/i]]) {
        if (!list.some(x => re.test(featureKey(x.name)))) continue;
        if (ch.effects.some(e => e.preset === kind || (kind === 'rage' ? e.name === 'Rage' : /^smite (evil|good)$/i.test(e.name)))) continue;
        const cls = classes.find(c => clsRe.test(c.name));
        ch.effects.unshift(M.classEffect(kind, cls ? E.classSlug(cls.name) : undefined));
        res.effects = (res.effects || 0) + 1;
      }
    }
    return res;
  }
  // Loose match for imported names: "stigmata: ac" ~ "stigmata", "channel positive energy" ~ "channel energy"
  function sameFeature(have, want) {
    if (have === want || have.startsWith(want + ' ') || have.startsWith(want + ':')) return true;
    const words = x => x.split(/[^a-z']+/).filter(Boolean);
    const w = words(want), h = new Set(words(have));
    return w.length >= 2 && w.every(x => h.has(x));
  }
  function syncSummary(res) {
    const parts = [res.added ? `added ${res.added}` : '', res.updated ? `updated ${res.updated} to your level` : '', res.removed ? `removed ${res.removed} replaced, unpicked or above your level` : '',
      res.spellsAdded ? `${res.spellsAdded} bonus spell${res.spellsAdded === 1 ? '' : 's'} added to the Spells tab` : '', res.spellsRemoved ? `${res.spellsRemoved} bonus spell${res.spellsRemoved === 1 ? '' : 's'} removed` : '',
      res.effects ? `${res.effects} effect${res.effects === 1 ? '' : 's'} added (Rage, Smite)` : ''].filter(Boolean);
    return (parts.length ? 'Class features: ' + parts.join(', ') : '') + (res.missing.length ? `. Not in the SRD tables: ${res.missing.join(', ')}` : '')
      + (res.unknown.length ? `. Not in the rules data: ${res.unknown.join(', ')}` : '') + (res.kept.length ? `. Kept because you edited them: ${res.kept.join(', ')}` : '');
  }
  async function addClassFeatures(auto) {
    await SRD.ensure(['classes', 'archetypes', 'choices']);
    if (!App.d.classes.some(c => c.name && c.level > 0)) { if (!auto) toast('Set your classes and levels on the Character tab first.'); return; }
    const res = syncClassFeatures(App.ch, App.d, { bonuses: true });
    dropEffectDupes(App.ch);
    const did = res.added || res.updated || res.removed || res.spellsAdded || res.spellsRemoved || res.effects;
    if (did) changed(true);
    const msg = syncSummary(res);
    if (did || !auto) toast((msg || 'Your class features are already listed') + '.');
  }
  // Keep class features in step with classes, levels, archetypes and choices
  let autoSyncTimer = null;
  function autoSyncClassFeatures() {
    clearTimeout(autoSyncTimer);
    autoSyncTimer = setTimeout(() => addClassFeatures(true), 250);
  }

  // ----- Imports use the same systems: class choices recognized from the imported features, SRD class features
  // (with archetypes, choices and standard bonuses), and SRD text for feats, traits and worn items left empty.
  const CHOICE_PREFIX = { domain: 'Domain', bloodline: 'Bloodline', mystery: 'Mystery', 'arcane school': 'Arcane school', school: 'Arcane school', order: 'Order',
    patron: 'Patron', spirit: 'Spirit', inquisition: 'Inquisition', blessing: 'Blessing', curse: 'Curse', subdomain: 'Subdomain' };
  const GENERIC_POWER = /^(class skills?|skills|bonus feats?|bonus spells|bloodline arcana|edicts|challenge|final revelation|spirit (animal|ability)|greater spirit ability|true spirit ability|manifestation|.* patron spells)$/i;
  // ----- Alternate racial traits from a Hero Lab import (data/srd/race-options.json). Hero Lab's save file names them by
  // codes such as "raHOSacTat" (half-orc Sacred Tattoo) or "raHORockCl" (Rock Climber): the start of each word.
  let RACE_OPTS = null;
  function loadRaceOptions() {
    if (RACE_OPTS) return Promise.resolve(RACE_OPTS);
    const ver = ((document.querySelector('script[src*="js/app.js"]') || {}).src || '').split('?v=')[1] || '1';
    return fetch(`data/srd/race-options.json?v=${ver}`).then(r => (r.ok ? r.json() : {})).catch(() => ({})).then(j => (RACE_OPTS = j || {}));
  }
  function altCodeRe(name) {
    const words = String(name).split(/[\s\-\/]+/).filter(w => /[a-z]/i.test(w) && !/^(of|the|and|a)$/i.test(w));
    const esc1 = c => c.replace(/[^a-zA-Z0-9]/g, '\\$&');
    const part = w => { const c = w.replace(/[^a-z0-9]/gi, ''); return esc1(c[0].toUpperCase()) + esc1(c.slice(1, 2)) + c.slice(2).split('').map(x => `(?:${esc1(x)}`).join('') + ')?'.repeat(Math.max(0, c.length - 2)); };
    return words.length ? new RegExp(words.map(part).join('') + '$', 'i') : null;
  }
  function applyAltTraits(ch, raceName, ids, text, specials) {
    const RO = RACE_OPTS || {}, out = { applied: [], replaced: [], bonuses: 0, unknown: [] };
    const own = ((RO[raceName] || {}).alt) || [];
    // Half-elves and half-orcs can take human alternate traits too (their human blood)
    const pool = own.concat(/^half-(elf|orc)/i.test(raceName) ? (((RO.Human || {}).alt) || []).map(a => Object.assign({ human: true }, a)) : []);
    const picked = [];
    for (const id of ids) {
      const rest = String(id).replace(/^ra/, '');
      const hit = pool.find(a => !a.human && (altCodeRe(a.n) || /^$/).test(rest)) || pool.find(a => a.human && /^Hu/.test(rest) && (altCodeRe(a.n) || /^$/).test(rest));
      if (hit) { if (!picked.includes(hit)) picked.push(hit); continue; }
      // Not in the rules data, but Hero Lab describes it among the special abilities: added as a racial feature, no bonuses
      const sp = (specials || []).find(x => (altCodeRe(x.n.replace(/\s*\(.*$/, '')) || /^$/).test(rest));
      if (sp && !ch.racialFeatures.some(f => f.name === sp.n)) { ch.racialFeatures.push({ name: sp.n, text: sp.d }); out.applied.push(sp.n + ' (text only)'); }
      else if (!sp) out.unknown.push(`${id} (Hero Lab's code)`);
    }
    // No save file (an XML export): traits the text statblock names among its special abilities
    if (!ids.length && text) for (const a of own) if (new RegExp(`(^|[,;] |Abilities |SQ )${a.n.replace(/[^a-zA-Z0-9 ]/g, '\\$&')}\\b`, 'im').test(text)) picked.push(a);
    const r = ch.race, F = window.PF_FEATS;
    const norm = x => String(x || '').toLowerCase().replace(/[^a-z0-9+ ]+/g, ' ').replace(/\s+/g, ' ').trim();
    for (const a of picked) {
      const gone = (a.r || []).map(norm);
      const hits = nm => gone.some(g => { const k = norm(nm); return k === g || k.startsWith(g + ' ') || g.startsWith(k + ' ') || k.replace(/s$/, '') === g.replace(/s$/, ''); });
      ch.racialFeatures.filter(f => hits(f.name)).forEach(f => { if (!out.replaced.includes(f.name)) out.replaced.push(f.name); });
      ch.racialFeatures = ch.racialFeatures.filter(f => !hits(f.name));
      r.bonuses = (r.bonuses || []).filter(b => !hits(b.label));
      if (gone.some(g => /vision|darkvision/.test(g))) r.senses = String(r.senses || '').split(/,\s*/).filter(x => !gone.some(g => norm(x).startsWith(g))).join(', ');
      ch.racialFeatures.push({ name: a.n, text: a.d });
      let found = [];
      try { found = F ? F.detect(a.d, 'Racial', a.n) : []; } catch (e) { found = []; }
      r.bonuses = r.bonuses.concat(found.map(b => Object.assign({ label: a.n, skill: '', weapon: '', text: '', active: true }, b)));
      out.bonuses += found.filter(b => b.active !== false).length;
      out.applied.push(a.n);
    }
    return out;
  }
  // ----- Spreadsheet imports: what the Autosheet kept in its trackers and buff table, put where this sheet keeps it
  const wordsOf = s => String(s || '').toLowerCase().replace(/['’]/g, '').replace(/\(.*?\)/g, ' ').split(/[^a-z0-9]+/).filter(Boolean);
  const near = (a, b) => { if (a === b) return true; if (Math.abs(a.length - b.length) > 1 || a.length < 4) return false; let i = 0, j = 0, e = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++e > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } return e + (a.length - i) + (b.length - j) <= 1; };
  // "bull str" -> Bull's Strength, "cure mod" -> Cure Moderate Wounds, "blind / deaf" -> Blindness/Deafness: each typed
  // word starts a word of the spell's name, in order; the shortest name wins (Cure Light Wounds, not ..., Mass)
  function spellByShorthand(text) {
    const typed = wordsOf(text).filter(w => w !== 'of');
    if (!typed.length || !SRD || !SRD.loaded('spells')) return null;
    const exact = SRD.find('spells', text);
    if (exact) return exact;
    let best = null;
    for (const sp of SRD.list('spells')) {
      const words = wordsOf(sp.n);
      if (words.length < typed.length) continue;
      let k = 0;
      for (const w of words) { if (k < typed.length && w.startsWith(typed[k])) k++; }
      if (k === typed.length && words[0].startsWith(typed[0]) && (!best || sp.n.length < best.n.length)) best = sp;
    }
    return best;
  }
  const KIND_WORDS = [['scroll', 'scroll'], ['scrolls', 'scroll'], ['potion', 'potion'], ['potions', 'potion'], ['oil', 'potion'], ['wand', 'wand'], ['wands', 'wand']];
  function xlsxCleanup(ch, warnings) {
    const MAG = window.PF_MAGIC, notes = [];
    ch.miscItems = ch.miscItems || [];
    // Scrolls, potions and wands counted in the resource tracker -> magic items that cast their spell
    const made = [], used = [], unknown = [];
    ch.resources = (ch.resources || []).filter(r => {
      const name = String(r.name || '').trim(), m = /^(\S+)\s+(?:of\s+)?(.+)$/i.exec(name);
      const kw = m && KIND_WORDS.find(([w]) => near(m[1].toLowerCase(), w));
      if (!kw || !MAG) return true;
      // The count is in either box; neither filled in means it was just listed (one), a 0 means used up
      const kind = kw[1], count = /^\d+$/.test(String(r.uses).trim()) ? +r.uses : /^\d+$/.test(String(r.max).trim()) ? +r.max : 1;
      const sp = spellByShorthand(m[2]);
      if (!sp) { unknown.push(name); return true; }
      const levels = Object.values(SRD.spellLevels(sp)), sl = levels.length ? Math.min(...levels) : 1;
      if (sl > MAG.KINDS[kind].maxLevel) { unknown.push(name); return true; }
      if (!count) { used.push(name); return false; }
      const x = buildMagicItem(kind, sp, sp.n, sl, MAG.MIN_CL[sl]);
      if (kind === 'wand') x.uses = count; else x.qty = count;
      ch.miscItems.push(x);
      made.push(`${x.name}${kind === 'wand' ? ` (${count} charges)` : count > 1 ? ` ×${count}` : ''}`);
      return false;
    });
    if (made.length) notes.push(`Scrolls, potions and wands from the resource tracker are now Misc Magic Items that cast their spell (Gear tab), at the lowest caster level, so change it where yours differs: ${made.join(', ')}.`);
    if (used.length) notes.push(`Left out as used up (a count of 0): ${used.join(', ')}.`);
    if (unknown.length) notes.push(`Still resources, as the spell wasn't recognized: ${unknown.join(', ')}. Make them on the Gear tab (Make a wand, scroll or potion) if you like.`);
    // Coins kept as a resource ("GP - 3663 - SP - 7 CP - 7") -> the coin purse, when it's empty
    const m0 = ch.money || {}, empty = !['pp', 'gp', 'sp', 'cp'].some(k => Number(m0[k]) > 0);
    ch.resources = ch.resources.filter(r => {
      const name = String(r.name || '');
      const pairs = [...name.matchAll(/\b(pp|gp|sp|cp)\b\s*[-:=]?\s*(\d[\d,]*)|(\d[\d,]*)\s*(pp|gp|sp|cp)\b/gi)];
      if (!empty || !pairs.length || name.replace(/\b(pp|gp|sp|cp)\b|[\d,\s\-:=]/gi, '').length > 3) return true;
      ch.money = Object.assign({ pp: 0, gp: 0, sp: 0, cp: 0 }, ch.money);
      for (const p of pairs) ch.money[(p[1] || p[4]).toLowerCase()] = Number(String(p[2] || p[3]).replace(/,/g, ''));
      notes.push(`Coins from the "${name}" resource are in the coin purse (Gear tab).`);
      return false;
    });
    // Worn magic items on the buff table ("Cloak of Resistance", even "Clock of resist +1") -> their slot, with their bonuses
    const sig = s => wordsOf(String(s).replace(/[+-]\d+/g, ' ')).map(w => w.slice(0, 3)).join(' ');
    const worn = SRD.loaded('items') ? SRD.list('items').filter(x => x.slot && !/^none/i.test(x.slot) && SLOT_MAP[String(x.slot).toLowerCase().split(/[\s(;,]/)[0]]) : [];
    const moved = [], dupes = [];
    const srdWorn = name => { const hit = SRD.find('items', name); if (hit && worn.includes(hit)) return hit; const k = sig(name); return worn.find(x => sig(x.n) === k) || null; };
    const skillsNow = () => { try { return skillNameList(); } catch (err) { return []; } };   // no character loaded yet during an import
    // Worn items listed without bonuses ("Headband of Inspired Wisdom +2", even "Clock of Resistance +1") get their standard ones
    const given = [];
    for (const row of ch.slots) {
      if (!String(row.item || '').trim() || (row.bonuses || []).length) continue;
      const it = srdWorn(row.item), plus = (/[+](\d)/.exec(row.item) || [])[1];
      const b = featSuggest('item', it ? it.n + (plus ? ` +${plus}` : '') : row.item, skillsNow()) || [];
      if (b.length) { row.bonuses = b; given.push(row.item); }
    }
    ch.effects = (ch.effects || []).filter(e => {
      if (!e.active || e.preset || !String(e.name || '').trim()) return true;
      const k = sig(e.name);
      const it = srdWorn(e.name);
      if (!it) return true;
      const slot = SLOT_MAP[String(it.slot).toLowerCase().split(/[\s(;,]/)[0]];
      const plus = (/[+](\d)/.exec(e.name) || [])[1];
      const name = it.n + (plus ? ` +${plus}` : '');
      const already = ch.slots.find(x => x.item && sig(x.item) === sig(it.n));
      if (already) { if ((already.bonuses || []).length) { dupes.push(e.name); return false; } return true; }
      let row = ch.slots.find(x => x.slot === slot && !String(x.item || '').trim());
      if (!row) { row = { slot, item: '', text: '', bonuses: [] }; ch.slots.push(row); }
      row.item = name; row.text = it.d || '';
      row.bonuses = featSuggest('item', name, skillsNow()) || [];
      moved.push(`${e.name} → ${slot}`);
      return false;
    });
    if (moved.length) notes.push(`Worn items from the buff table moved to their slots with their bonuses (Gear tab): ${moved.join(', ')}.`);
    if (given.length) notes.push(`Standard bonuses added to worn items: ${given.join(', ')}.`);
    if (dupes.length) notes.push(`Removed as a second row for an item already worn: ${dupes.join(', ')}.`);
    notes.forEach(n2 => warnings.push(n2));
  }
  // Combat toggles nobody can use: Power Attack without the feat, Studied Target without slayer levels (only while off)
  function dropUnusableToggles(ch, warnings) {
    const has = re => (ch.feats || []).some(f => re.test(String(f.name || '')));
    const need = { powerAttack: () => has(/^power attack/i), combatExpertise: () => has(/^combat expertise/i), deadlyAim: () => has(/^deadly aim/i),
      rapidShot: () => has(/^rapid shot/i), studiedTarget: () => (ch.classes || []).some(c => /slayer/i.test(c.name || '') && c.level > 0) };
    const gone = [];
    ch.effects = (ch.effects || []).filter(e => { if (e.active || !need[e.preset] || need[e.preset]()) return true; gone.push(e.name); return false; });
    if (gone.length) warnings.push(`Left off the Buffs tab, since you don't have the feat or class: ${gone.join(', ')} (Add common buff brings ${gone.length === 1 ? 'it' : 'them'} back).`);
  }
  function enrichImport(ch, warnings, source) {
    if (!SRD || !SRD.loaded('classes')) return;
    const hl = source === 'herolab';
    if (source === 'xlsx') xlsxCleanup(ch, warnings);
    dropUnusableToggles(ch, warnings);
    // Archetype abilities the sheet can't fully apply (a carnivalist's pet performance replaces only some rogue talents)
    ch.classes.forEach(c => archetypeLimits(c).forEach(l => warnings.push(`Archetype limit: ${l}`)));
    const classNames = ch.classes.map(c => c.name).filter(Boolean);
    // Imported names sometimes start with the class: "Paladin Channel Positive Energy 7d6"
    for (const f of ch.classFeatures) for (const cn of classNames) if (f.name.toLowerCase().startsWith(cn.toLowerCase() + ' ')) f.name = f.name.slice(cn.length + 1);
    // 1. Class choices recognized from the imported features
    const chosenNames = [];
    ch.classes.forEach(c => {
      if (!c.name) return;
      const all = SRD.choicesFor(c.name);
      if (!all.length) return;
      c.choices = c.choices || [];
      const has = (g, n, parent) => c.choices.some(x => x.g === g && x.n === n && (x.parent || '') === (parent || ''));
      const pick = (g, n, parent) => { if (!has(g, n, parent)) { c.choices.push(parent ? { g, n, parent } : { g, n }); chosenNames.push(n); } };
      for (const f of ch.classFeatures.filter(x => !x.src)) {
        const m = f.name.match(/^(domain|subdomain|bloodline|mystery|arcane school|school|order|patron|spirit|inquisition|blessing|curse)s?\s*[:\-\u2013]\s*(.+)$/i);
        if (m) {
          const g = CHOICE_PREFIX[m[1].toLowerCase()], want = m[2].trim().toLowerCase();
          const opt = all.find(x => x.g === g && (x.n.toLowerCase() === want || x.n.toLowerCase().startsWith(want + ' ') || x.n.toLowerCase().replace(/^order of the /, '') === want));
          if (opt) { pick(opt.g, opt.n); f.src = `choice-label:${opt.g}:${opt.n}`; }
          continue;
        }
        const k = featureKey(f.name);
        const talent = all.find(x => x.k === 'talent' && featureKey(x.n) === k);
        if (talent) { pick(talent.g, talent.n); continue; }
        const path = all.find(x => x.k === 'path' && (x.p || []).some(pw => !GENERIC_POWER.test(pw.n) && featureKey(pw.n) === k));
        if (path) pick(path.g, path.n);
      }
      // Revelations / hexes of the chosen paths
      for (const f of ch.classFeatures.filter(x => !x.src)) {
        const k = featureKey(f.name);
        for (const p of c.choices.filter(x => !x.parent)) {
          const opt = all.find(x => x.g === p.g && x.n === p.n && x.picks);
          const it = opt && opt.picks.find(x => featureKey(x.n) === k);
          if (it) pick(opt.pg, it.n, opt.n);
        }
      }
    });
    // 2. SRD class features with archetypes, choices and standard bonuses
    const before = new Set(ch.classFeatures);
    const oldBonuses = new Set(ch.classFeatures.flatMap(f => f.bonuses || []));
    const d = E.compute(ch);
    const res = syncClassFeatures(ch, d, { bonuses: hl, adopt: hl });
    dropEffectDupes(ch);
    // 3. An archetype or choice feature that the import already listed: keep the imported one (its name has the current numbers)
    for (const s of ch.classFeatures.filter(x => !before.has(x) && /^(arch|choice):/.test(x.src || ''))) {
      const k = featureKey(s.name);
      const same = ch.classFeatures.filter(x => before.has(x) && !/^(class|arch|choice):/.test(x.src || '') && featureKey(x.name) === k);
      if (!same.length) continue;
      if (same.length === 1) {
        const x = same[0];
        x.src = s.src; x.srcHash = textHash(x.text); x.srcB = 0;
        if (!(x.bonuses || []).length && (s.bonuses || []).length) { x.bonuses = s.bonuses; x.srcB = s.bonuses.length; }
        if (String(s.text || '').length > String(x.text || '').length) { x.text = s.text; x.srcHash = textHash(x.text); }
      }
      ch.classFeatures.splice(ch.classFeatures.indexOf(s), 1);
      res.added--;
    }
    for (const x of ch.classFeatures) if (/^choice-label:/.test(x.src || '')) delete x.src;
    // 4. Hero Lab's base speed already includes Fast Movement and the like: take out what the new bonuses add
    if (hl) {
      const vars = E.compute(ch).formulaVars;
      const extra = ch.classFeatures.flatMap(f => f.bonuses || []).filter(b => !oldBonuses.has(b) && b.target === 'speed' && b.active !== false)
        .reduce((t, b) => t + (E.evalBonus(b.value, vars) || 0), 0);
      if (extra) ch.info.speeds.base = Math.max(0, Number(ch.info.speeds.base || 0) - extra);
    }
    // 5. Rules text for feats, traits and worn items left empty
    let texts = 0;
    for (const f of ch.feats) if (!String(f.text || '').trim()) { const it = SRD.find('feats', f.name); if (it) { f.text = (it.p ? `Prerequisites: ${it.p}\n` : '') + (it.b || it.d); texts++; } }
    for (const t of ch.traits) if (!String(t.text || '').includes(':')) { const it = SRD.find('traits', t.text); if (it) { t.text = `${t.text}: ${it.d}`; texts++; } }
    for (const w of ch.slots) if (String(w.item || '').trim() && !String(w.text || '').trim()) { const it = SRD.find('items', w.item); if (it && it.d) { w.text = it.d; texts++; } }
    for (const w of ch.miscItems || []) if (String(w.name || '').trim() && !String(w.text || '').trim()) { const it = SRD.find('items', w.name); if (it && it.d) { w.text = it.d; texts++; } }
    // 6. Magic items listed with the gear that aren't worn go to Misc Magic Items
    const collected = SRD.loaded('items') ? collectMiscItems(ch) : [];
    const parts = [];
    if (chosenNames.length) parts.push(`class choices recognized: ${chosenNames.join(', ')}`);
    const sum = syncSummary(res);
    if (sum) parts.push(sum.replace(/^Class features: /, 'class features from the SRD: ').replace(/^\. /, ''));
    if (collected.length) parts.push(`moved to Misc Magic Items (Gear tab): ${collected.join(', ')}`);
    if (texts) parts.push(`rules text added to ${texts} feat${texts === 1 ? '' : 's'}, trait${texts === 1 ? '' : 's'} or item${texts === 1 ? '' : 's'}`);
    if (parts.length) warnings.push(parts.map((x, i) => i ? x : x.charAt(0).toUpperCase() + x.slice(1)).join('; ') + '.');
  }

  // ----- Worn magic items: put each item in its body slot's row
  const SLOT_MAP = { head: 'head', headband: 'headband', eyes: 'face/eyes', face: 'face/eyes', neck: 'throat', throat: 'throat', shoulders: 'shoulders',
    body: 'body', chest: 'torso', torso: 'torso', wrists: 'arms', wrist: 'arms', arms: 'arms', hands: 'hands', belt: 'waist', waist: 'waist', feet: 'feet', ring: 'ring' };
  function wornSlotOf(name) {
    const it = SRD && SRD.find('items', name);
    if (!it || !it.slot) return null;
    const k = String(it.slot).toLowerCase().replace(/<.*$/, '').trim().split(/[\s(;,]/)[0];
    return SLOT_MAP[k] || null;
  }
  const isEmptySlot = x => !String(x.item || '').trim() && !String(x.text || '').trim() && !(x.bonuses || []).length;
  // Default slots first in body order, extra rows after their slot, custom slots at the end
  function sortSlots() {
    const order = M.ITEM_SLOTS, idx = x => { const k = order.indexOf(x.slot); return k < 0 ? order.length : k; };
    App.ch.slots = App.ch.slots.map((x, k) => [x, k]).sort((a, b) => idx(a[0]) - idx(b[0]) || a[1] - b[1]).map(x => x[0]);
  }
  // Moves the item in row i to an empty row of its slot (adding one if they're all taken). Returns true if it moved.
  function placeWorn(i, quiet) {
    const slots = App.ch.slots, row = slots[i];
    if (!row || row.srdCustom || !String(row.item || '').trim()) return false;
    const want = wornSlotOf(row.item);
    if (!want || row.slot === want) return false;
    let j = slots.findIndex((x, k) => k !== i && x.slot === want && isEmptySlot(x));
    // A row added with + Slot and no slot name: use the empty slot row if there is one, else just name this row's slot
    if (!String(row.slot || '').trim()) {
      if (j < 0) row.slot = want;
      else { const dest = slots[j]; dest.item = row.item; dest.text = row.text || ''; dest.bonuses = row.bonuses || []; if (row.srdFill) dest.srdFill = row.srdFill; slots.splice(i, 1); }
      sortSlots();
      if (!quiet) toast(`Moved ${row.item} to the ${want} slot.`);
      return true;
    }
    if (j < 0) { slots.push({ slot: want, item: '', bonuses: [] }); j = slots.length - 1; }
    const dest = slots[j];
    dest.item = row.item; dest.text = row.text || ''; dest.bonuses = row.bonuses || [];
    if (row.srdFill) dest.srdFill = row.srdFill;
    row.item = ''; row.text = ''; row.bonuses = []; delete row.srdFill;
    sortSlots();
    if (!quiet) toast(`Moved ${dest.item} to the ${want} slot.`);
    return true;
  }
  async function sortWornItems() {
    if (!SRD) return;
    await SRD.load('items');
    let moved = 0;
    for (const row of App.ch.slots.slice()) {
      const i = App.ch.slots.indexOf(row);
      if (i >= 0 && placeWorn(i, true)) moved++;
    }
    sortSlots();
    changed(true);
    toast(moved ? `Moved ${moved} item${moved === 1 ? '' : 's'} to ${moved === 1 ? 'its slot' : 'their slots'}.` : 'Every item the SRD knows is already in its slot.');
  }

  // Open a tab and put the cursor in one of its fields (or show the tab's first card)
  function jumpToField(tab, focus) {
    App.tab = tab;
    render();
    const main = $('#main');
    const target = focus ? main.querySelector(`[data-bind="${CSS.escape(focus)}"]`) : main.querySelector('.card');
    if (!target) { window.scrollTo(0, 0); return; }
    target.scrollIntoView({ block: 'center' });
    if (focus) {
      target.focus({ preventScroll: true });
      if (target.select && target.type === 'text') target.select();
    }
    const box = focus ? target : target;
    box.classList.add('flash');
    setTimeout(() => box.classList.remove('flash'), 1600);
  }

  function toast(msg) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg; el.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
  }
  function setTheme(t) {
    if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme');
    App.settings.theme = t || ''; lsSet(LS.settings, App.settings);
  }

  // File input & drag-drop
  $('#file-input').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); });
  document.addEventListener('dragover', e => { e.preventDefault(); const z = $('#drop-zone'); if (z) z.classList.add('over'); });
  document.addEventListener('dragleave', e => { const z = $('#drop-zone'); if (z && e.target === z) z.classList.remove('over'); });
  document.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) importFile(f); });
  window.addEventListener('beforeunload', () => { if (App.ch) saveNow(); });

  // ---------- Boot ----------
  // Every script defines one of these. One can go missing when the browser mixes cached old files with new
  // ones right after an update; a hard reload fixes it.
  const PARTS = { PF_DATA: 'data.js', PF_3PP: 'classes-3pp.js', PF_ATTACK_GROUP: 'attacks-extra.js', PF_MAGIC: 'magic.js', PF_MODEL: 'model.js', PF_RULES: 'rules.js', PF_RACES: 'races.js', PF_COMPANION: 'companion.js',
    PF_FEATS: 'feats.js', PF_ENGINE: 'engine.js', PF_HEROLAB: 'herolab.js', PF_IMPORT: 'import.js', PF_DICE: 'dice.js', PF_DISCORD: 'discord.js', PF_SRD: 'srd.js' };
  function missingParts() { return Object.keys(PARTS).filter(k => !window[k]).map(k => PARTS[k]); }
  function boot() {
    const missing = missingParts();
    if (missing.length) {
      const bar = document.createElement('div');
      bar.className = 'load-warning';
      bar.setAttribute('role', 'alert');
      bar.textContent = `Part of the sheet didn't load (${missing.join(', ')}), usually because the browser kept old files after an update. Press Ctrl+Shift+R (Cmd+Shift+R on a Mac) to reload.`;
      document.body.prepend(bar);
    }
    App.settings = lsGet(LS.settings, {}) || {};
    if (App.settings.theme) document.documentElement.setAttribute('data-theme', App.settings.theme);
    App.roster = lsGet(LS.roster, { ids: [], current: null }) || { ids: [], current: null };
    App.roster.ids = (App.roster.ids || []).filter(id => lsGet(LS.char(id), null));
    App.log = lsGet(LS.log, []) || [];
    renderLog();
    const id = App.roster.current && App.roster.ids.includes(App.roster.current) ? App.roster.current : App.roster.ids[0];
    if (!id || !loadCharacter(id)) render();
    // Companion archetypes and Unchained eidolons
    Promise.all(['companion-archetypes', 'eidolons-unchained'].map(f => fetch(`data/srd/${f}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null))).then(([arch, unch]) => {
      if (arch) CP().setData('arch', arch);
      if (unch) CP().setData('unchained', unch);
      if (App.ch && App.ch.companions.length) { recompute(); render(); }
    });
    // Uses counters, rolls and switches for class features: once loaded, draw again
    if (window.PF_RULES) window.PF_RULES.load().then(() => { if (App.ch) render(); });
  }
  // ---------- Tools in other files (js/build.js, js/party.js): they use these internals through window.PF_UI
  // and add click actions to EXT_ACTIONS
  window.PF_UI = { App, M, E, D, DICE, $, $$, esc, sign, fmt, inp, sel, chk, area, out, field, card, jump, rollBtn, removeBtn, get, pathGet, pathSet,
    changed, render, recompute, emit, toast, rollCheck, who, lsGet, lsSet, LS, adoptCharacter, saveNow, srdOn, srcOn, featPrereqs, featureKey,
    addClassFeatures, spellFailure, classOptions, standardBonuses, srdAutofill, placeWorn, applyRaceTo, newBlankCharacter: () => newCharacter(), SOURCES, payCoins, acquireDialog, settleAcquire, askAcquireOn: () => askOn(), actions: EXT_ACTIONS, setTab: t => { App.tab = t; render(); window.scrollTo(0, 0); } };
  window.PF_APP = App;
  boot();
})();
