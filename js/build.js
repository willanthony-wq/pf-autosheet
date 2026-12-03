// Character building: the level-up wizard, point buy and ability increases, class and prestige class prerequisites,
// and wealth by level. Uses the sheet's internals through window.PF_UI (set up by app.js before it first draws).
(function () {
  'use strict';
  const U = () => window.PF_UI;
  const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  // Point buy (Core Rulebook): what each starting score costs
  const COST = { 7: -4, 8: -2, 9: -1, 10: 0, 11: 1, 12: 2, 13: 3, 14: 5, 15: 7, 16: 10, 17: 13, 18: 17 };
  const BUDGETS = [{ v: 10, l: 'Low fantasy: 10 points' }, { v: 15, l: 'Standard: 15 points' }, { v: 20, l: 'High fantasy: 20 points' }, { v: 25, l: 'Epic: 25 points' }];
  const BOOST_LEVELS = [4, 8, 12, 16, 20];
  // Wealth by level (Core Rulebook, Character Wealth by Level), levels 2-20
  const WBL = { 2: 1000, 3: 3000, 4: 6000, 5: 10500, 6: 16000, 7: 23500, 8: 33000, 9: 46000, 10: 62000, 11: 82000, 12: 108000, 13: 140000, 14: 185000,
    15: 240000, 16: 315000, 17: 410000, 18: 530000, 19: 685000, 20: 880000 };
  // Classes with an alignment requirement
  const LAWFUL = ['LG', 'LN', 'LE'], NONLAWFUL = ['NG', 'N', 'NE', 'CG', 'CN', 'CE'];
  const CLASS_ALIGN = { Paladin: [['LG'], 'lawful good'], Antipaladin: [['CE'], 'chaotic evil'], Monk: [LAWFUL, 'any lawful'], 'Monk (Unchained)': [LAWFUL, 'any lawful'],
    Barbarian: [NONLAWFUL, 'any nonlawful'], 'Barbarian (Unchained)': [NONLAWFUL, 'any nonlawful'], Druid: [['NG', 'LN', 'N', 'CN', 'NE'], 'any neutral'] };
  const ARCANE = /^(Wizard|Sorcerer|Witch|Arcanist|Magus|Bard|Summoner|Summoner \(Unchained\)|Bloodrager|Skald)$/;
  const ord = n => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
  const norm = s => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const gp = v => (Math.round(v * 100) / 100).toLocaleString() + ' gp';

  // "LG", "Lawful Good", "neutral", "TN" -> two-letter code ("N" for true neutral); '' if not recognizable
  function alignCode(t) {
    const s = norm(t);
    if (!s) return '';
    const ab = s.replace(/[^a-z]/g, '');
    if (/^(lg|ln|le|ng|ne|cg|cn|ce|n|tn)$/.test(ab)) return ab === 'tn' ? 'N' : ab.toUpperCase();
    const law = /lawful/.test(s) ? 'L' : /chaotic/.test(s) ? 'C' : /neutral/.test(s) ? 'N' : '';
    const moral = /good/.test(s) ? 'G' : /evil/.test(s) ? 'E' : /neutral/.test(s) ? 'N' : '';
    if (!law && !moral) return '';
    const code = (law || 'N') + (moral || 'N');
    return code === 'NN' ? 'N' : code;
  }

  // ----- Point buy and ability increases (Character tab, under Ability Scores)
  function boostSlots(ch, level) { const b = (ch.build && ch.build.boosts) || {}; return BOOST_LEVELS.filter(L => L <= level).map(L => ({ L, a: b[L] || '' })); }
  function pointBuy(ch, level) {
    const slots = boostSlots(ch, level);
    let spent = 0;
    const off = [];
    const rows = ABIL.map(a => {
      const base = Math.round(+ch.abilities[a].base || 0), start = base - slots.filter(s => s.a === a).length, cost = COST[start];
      if (cost === undefined) off.push(a.toUpperCase()); else spent += cost;
      return { a, base, start, cost };
    });
    return { rows, spent, off, slots };
  }
  function pointBuyCard() {
    const { App, esc, card, sel, field, M } = U();
    const ch = App.ch, d = App.d, pb = pointBuy(ch, d.level), budget = +(ch.build && ch.build.pointBuy) || 0;
    const rows = pb.rows.map(r => `<tr><td class="l">${M.ABILITY_NAMES[r.a]}</td><td>${r.start}</td><td>${r.cost === undefined ? '<span class="warn-text" title="Point buy scores run from 7 to 18">—</span>' : r.cost}</td>
      <td>${r.start !== r.base ? `+${r.base - r.start}` : ''}</td><td>${d.abilities[r.a].race ? (d.abilities[r.a].race > 0 ? '+' : '') + d.abilities[r.a].race : ''}</td><td><strong>${esc(d.abilities[r.a].score)}</strong></td></tr>`).join('');
    const left = budget - pb.spent;
    const status = !budget ? '<span class="muted">Pick a budget to check your scores against it.</span>'
      : pb.off.length ? `<span class="warn-text">${pb.off.join(', ')} ${pb.off.length === 1 ? 'is' : 'are'} outside point buy (7 to 18 before racial modifiers).</span>`
      : left === 0 ? `<span class="ok-text">✓ All ${budget} points spent.</span>`
      : left > 0 ? `<span>${pb.spent} of ${budget} spent: <strong>${left} left</strong>.</span>` : `<span class="warn-text">${pb.spent} spent: ${-left} over the ${budget}-point budget.</span>`;
    const opts = ABIL.map(a => ({ v: a, l: M.ABILITY_NAMES[a] }));
    const boosts = pb.slots.length ? `<h3 style="margin:10px 0 6px">Ability increases (+1 every 4 levels)</h3><div class="fields">${pb.slots.map(s => field(`${ord(s.L)} level`, sel(`build/boosts/${s.L}`, opts, { blank: '— not recorded —', rerender: true }))).join('')}</div>
      <p class="small muted" style="margin:4px 0 0">Which score each increase went to. Point buy takes these off your base scores. Picking one here doesn't change the score (raise Base yourself); <strong>Level up</strong> does both.</p>` : '';
    return card('Point Buy', `<div class="fields">${field('Budget', sel('build/pointBuy', BUDGETS, { blank: 'Not point buy (rolled or given)', type: 'num', rerender: true }))}</div>
      <p class="small" style="margin:6px 0">${status}</p>
      <div class="scroll-x"><table><thead><tr><th class="l">Ability</th><th title="Base score without level increases">Start</th><th>Cost</th><th title="Ability increases recorded below">Levels</th><th>Race</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${boosts}`, { fold: 'char:pointbuy', summary: budget ? `${pb.spent} / ${budget} points` : '' });
  }

  // ----- Prerequisites: class alignment and prestige class requirements
  let PRESTIGE = null, prestigeLoading = false;
  function loadPrestige() {
    if (PRESTIGE || prestigeLoading) return;
    prestigeLoading = true;
    fetch('data/srd/prestige.json').then(r => (r.ok ? r.json() : {})).catch(() => ({})).then(j => {
      PRESTIGE = j || {};
      prestigeLoading = false;
      const { App, render } = U();
      if (App.ch && App.tab === 'character') render();
    });
  }
  // Class alignment notes under the Classes table
  function classNotes() {
    const { App, esc } = U();
    const ch = App.ch, code = alignCode(ch.info.alignment), out = [];
    for (const c of ch.classes) {
      const req = CLASS_ALIGN[c.name];
      if (!req || !(+c.level > 0)) continue;
      if (!code) out.push(`<li>${esc(c.name)} needs ${req[1]} alignment: set your alignment to check it.</li>`);
      else if (!req[0].includes(code)) out.push(`<li class="warn-text">⚠ ${esc(c.name)} needs ${req[1]} alignment; yours is ${esc(code)}.</li>`);
    }
    return out.length ? `<ul class="small notes-list" style="margin:8px 0 0">${out.join('')}</ul>` : '';
  }
  // Every casting class the character has, with the highest spell level it casts. The sheet tracks one casting class
  // (Spells tab), so each other class is worked out by running the numbers as if it were that one: its own levels,
  // casting ability and bonus spells. Worked out once per recalculation.
  let CAST = { d: null, list: [] };
  const kindOf = cls => (/alchemist|investigator/i.test(cls) ? 'extract' : ARCANE.test(cls) ? 'arcane' : 'divine');
  function maxLevel(sp) {
    let mx = -1;
    if (sp && sp.data) sp.levels.forEach((l, L) => { if (l.perDay !== null && (L === 0 || l.perDay === '∞' || +l.perDay > 0)) mx = Math.max(mx, L); });
    return mx;
  }
  function castingClasses() {
    const { App, E } = U(), d = App.d;
    if (CAST.d === d) return CAST.list;
    const list = [], seen = new Set(), main = App.ch.spellcasting.className;
    for (const c of App.ch.classes) {
      const name = String(c.name || '').trim();
      if (!name || !(+c.level > 0) || seen.has(name)) continue;
      seen.add(name);
      let sp = null;
      if (name === main) sp = d.spells;
      else {
        try {
          const copy = JSON.parse(JSON.stringify(App.ch));
          copy.spellcasting.className = name;
          sp = E.compute(copy).spells;
        } catch (e) { sp = null; }
      }
      const mx = maxLevel(sp);
      if (mx >= 0) list.push({ cls: name, kind: kindOf(name), max: mx });
    }
    CAST = { d, list };
    return list;
  }
  function castable(kind) {
    const list = castingClasses().filter(x => kind === 'any' || x.kind === kind);
    return list.length ? Math.max(...list.map(x => x.max)) : -1;
  }
  const castingText = kind => castingClasses().filter(x => x.kind === kind).map(x => `${x.cls} ${ord(x.max)}`).join(', ');
  function featAlts(t) {
    const m = /^(.*?)\s*\((.+)\)$/.exec(t);
    if (m && /\bor\b|,/.test(m[2])) return m[2].split(/\s*,\s*|\s+or\s+/i).filter(Boolean).map(x => `${m[1]} (${x.trim()})`);
    return t.split(/\s+or\s+/i);
  }
  function haveFeat(n) {
    const feats = U().App.ch.feats || [];
    const m = /^(.*?)\s*\((any(?: one)?[^)]*)\)$/i.exec(n);
    if (m) return feats.some(f => norm(f.name).startsWith(norm(m[1])));
    return feats.some(f => norm(f.name) === norm(n)) || (!/\(/.test(n) && feats.some(f => norm(f.name).replace(/\s*\(.*$/, '') === norm(n)));
  }
  // One requirement: { ok: true | false | null (can't tell), t: text, miss: what's missing }
  function checkReq(r) {
    const out = checkReqKeys(r);
    // A line the data marks "manual" has more to it than the sheet can check: met keys only make it a "?"
    if (r.manual && out.ok === true) out.ok = null;
    return out;
  }
  function checkReqKeys(r) {
    const { App, featPrereqs } = U(), ch = App.ch, d = App.d;
    const res = (ok, miss) => ({ ok, t: r.t, miss: miss || '' });
    switch (r.k) {
      case 'alignment': {
        const code = alignCode(ch.info.alignment);
        if (!code || !Array.isArray(r.any)) return res(null);
        return res(r.any.includes(code), `yours is ${code}`);
      }
      case 'race': {
        const race = norm(ch.info.race);
        if (!race) return res(null);
        if ((r.exclude || []).some(x => race.includes(norm(x)))) return res(false, `you're ${ch.info.race}`);
        if (!r.races && r.exclude) return res(true);
        const list = (r.races || [r.t]).map(norm);
        return res(list.some(x => race === x || race.startsWith(x + ' ') || race.includes(x)), `you're ${ch.info.race}`);
      }
      case 'skills': {
        if (!Array.isArray(r.ranks) && !Array.isArray(r.anyOf)) return res(null);
        const miss = [];
        let known = 0;
        if (Array.isArray(r.ranks) && r.ranks.length) {
          const p = featPrereqs({ p: r.ranks.map(([n, k]) => `${n} ${k} ranks`).join(', ') });
          known += p.met.length + p.unmet.length;
          miss.push(...p.unmet);
        }
        for (const grp of r.anyOf || []) {
          const p = featPrereqs({ p: grp.map(([n, k]) => `${n} ${k} ranks`).join(', ') });
          if (!p.met.length && !p.unmet.length) continue;
          known++;
          if (!p.met.length) miss.push(grp.map(([n, k]) => `${n} ${k}`).join(' or '));
        }
        if (!known) return res(null);
        return res(!miss.length, miss.join(', '));
      }
      case 'feats': {
        if (!Array.isArray(r.feats)) return res(null);
        const miss = r.feats.filter(f => !featAlts(f).some(haveFeat));
        return res(!miss.length, miss.join(', '));
      }
      case 'bab': return typeof r.n === 'number' ? res(d.bab >= r.n, `yours is +${d.bab}`) : res(null);
      case 'spells': {
        // Both kinds (mystic theurge: 2nd-level divine and 2nd-level arcane), from different classes
        if (r.both) {
          const [div, arc] = r.both, hd = castable('divine'), ha = castable('arcane');
          const say = (k, h) => (h < 0 ? `no ${k} spells` : `${k} up to ${ord(h)}-level (${castingText(k)})`);
          return res(hd >= div && ha >= arc, `${say('divine', hd)}; ${say('arcane', ha)}`);
        }
        const kind = r.arcane !== undefined ? 'arcane' : r.divine !== undefined ? 'divine' : r.extract !== undefined ? 'extract' : r.any !== undefined ? 'any' : null;
        if (!kind) return res(null);
        const need = r[kind], have = castable(kind);
        return res(have >= need, have < 0 ? `no ${kind === 'any' ? '' : kind + ' '}spells` : `you cast up to ${ord(have)}-level`);
      }
      case 'class': {
        if (!Array.isArray(r.class)) return res(null);
        const lv = name => ch.classes.filter(c => norm(c.name).replace(/\s*\(.*$/, '') === norm(name)).reduce((t, c) => t + (+c.level || 0), 0);
        return res(r.class.some(([n, k]) => lv(n) >= k));
      }
      case 'language': {
        const langs = norm(ch.languages);
        if (!langs || (!r.langs && !r.langsAny)) return res(null);
        const has = l => langs.includes(norm(l));
        if (r.langs && !r.langs.every(has)) return res(false, r.langs.filter(l => !has(l)).join(', '));
        if (r.langsAny && !r.langsAny.some(has)) return res(false);
        return res(true);
      }
      default: {
        if (r.sneak) {
          const best = Math.max(0, ...ch.classFeatures.map(f => { const m = /sneak attack\D*(\d+)d6/i.exec(f.name || ''); return m ? +m[1] : 0; }));
          return res(best >= r.sneak, best ? `you have +${best}d6` : 'no sneak attack');
        }
        if (r.channel) return res(ch.classFeatures.some(f => /channel (positive|negative)? ?energy/i.test(f.name || '')));
        if (r.rage) return res(ch.classFeatures.some(f => /^(rage|bloodrage)\b/i.test(f.name || '')));
        if (r.races) return checkReq(Object.assign({}, r, { k: 'race' }));
        if (r.class) return checkReq(Object.assign({}, r, { k: 'class' }));
        return res(null);
      }
    }
  }
  function checkPrestige(name) {
    const P = PRESTIGE && PRESTIGE[name];
    if (!P) return null;
    const list = (P.req || []).map(checkReq);
    return { list, ok: list.every(x => x.ok !== false), sure: list.every(x => x.ok === true) };
  }
  function prereqCard() {
    loadPrestige();
    const { App, esc, card } = U(), ch = App.ch;
    if (!PRESTIGE) return card('Prestige Classes', '<p class="small muted">Loading requirements…</p>');
    // Core Rulebook and APG prestige classes always; the Campaign Setting ones follow that rules source (Settings tab)
    const names = Object.keys(PRESTIGE).filter(n => ['CRB', 'APG'].includes(PRESTIGE[n].s) || U().srcOn('CS')).sort();
    if (!names.length) return '';
    const mine = names.filter(n => ch.classes.some(c => c.name === n && +c.level > 0));
    const pick = App.prereqPick && PRESTIGE[App.prereqPick] ? App.prereqPick : '';
    const show = [...new Set(mine.concat(pick ? [pick] : []))];
    const qualify = names.filter(n => { const r = checkPrestige(n); return r && r.sure; });
    const maybe = names.filter(n => { const r = checkPrestige(n); return r && r.ok && !r.sure; });
    const mark = x => (x.ok === true ? '<span class="ok-text">✓</span>' : x.ok === false ? '<span class="warn-text">⚠</span>' : '<span class="muted" title="The sheet can\'t check this one: check it yourself">?</span>');
    const block = n => {
      const r = checkPrestige(n);
      return `<div class="prereq-block"><div class="inline"><strong>${esc(n)}</strong><span class="small muted">${esc(PRESTIGE[n].s || '')}</span>
        ${r.ok ? (r.sure ? '<span class="chip on small">✓ qualifies</span>' : '<span class="chip small">✓ so far: check the ? ones</span>') : '<span class="chip small warn-chip">⚠ not yet</span>'}</div>
        <ul class="small prereq-list">${r.list.map(x => `<li>${mark(x)} ${esc(x.t)}${x.ok === false && x.miss ? ` <span class="muted">(${esc(x.miss)})</span>` : ''}</li>`).join('')}</ul></div>`;
    };
    return card('Prestige Classes', `<div class="inline"><select class="prereq-pick" aria-label="Check a prestige class" style="width:auto"><option value="">Check a prestige class…</option>${names.map(n => `<option value="${esc(n)}"${n === pick ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      ${show.map(block).join('')}
      <p class="small" style="margin:8px 0 0"><strong>You qualify now:</strong> ${qualify.length ? qualify.map(esc).join(', ') : '<span class="muted">none the sheet can confirm</span>'}</p>
      ${maybe.length ? `<p class="small" style="margin:4px 0 0"><strong>Maybe</strong> (nothing missing the sheet can see, but some lines need checking by hand): ${maybe.map(esc).join(', ')}</p>` : ''}
      <p class="small muted" style="margin:4px 0 0">Requirements from the rules: ✓ met, ⚠ missing, ? the sheet can't check (check it yourself).</p>`, { fold: 'char:prestige' });
  }

  // ----- Wealth by level (Gear tab): coins and gear values, plus weapons, armor and worn items priced from the rules data
  // Prices from the rules data: a weapon or a piece of armor with its masterwork and magic, a worn item
  function srdPrice(kinds, name) {
    const SRD = window.PF_SRD;
    if (!SRD || !String(name || '').trim()) return 0;
    const hit = SRD.findAny ? SRD.findAny(kinds, name) : null;   // { kind, item }
    const p = hit && hit.item ? SRD.priceOf(hit.item, name) : null;
    return typeof p === 'number' ? p : 0;
  }
  const isMwk = v => /^(masterwork|mwk)$/i.test(String(v));
  function weaponPrice(w) {
    const MAG = window.PF_MAGIC;
    if (!w || !String(w.name || '').trim()) return 0;
    const base = srdPrice(['weapons'], MAG ? MAG.baseWeaponName(w.name) : w.name);
    const e = parseInt(w.enh, 10) || 0;
    const mag = MAG ? MAG.magicPrice(e, MAG.weaponAbilities(w).filter(a => a.b || a.gp), false) : { gp: 0 };
    return base + (e > 0 ? 300 + mag.gp : isMwk(w.enh) ? 300 : 0);
  }
  function armorPrice(a) {
    const MAG = window.PF_MAGIC;
    if (!a || !String(a.item || a.name || '').trim()) return 0;
    const e = parseInt(a.enh, 10) || 0;
    const mag = MAG ? MAG.magicPrice(e, MAG.armorAbilities(a).filter(x => x.b || x.gp), true) : { gp: 0 };
    // The Combat tab's shield list says "Heavy Shield"; the rules data has "Shield, heavy steel" (steel: the dearer one)
    const SHIELD = { 'light shield': 'Shield, light steel', 'heavy shield': 'Shield, heavy steel', 'tower shield': 'Shield, tower' };
    const base = srdPrice(['armor'], a.name) || srdPrice(['armor'], a.item) || srdPrice(['armor'], SHIELD[String(a.item || '').toLowerCase()] || '');
    return base + (e > 0 ? 150 + mag.gp : isMwk(a.enh) ? 150 : 0);
  }
  function wealth() {
    const { App } = U(), ch = App.ch, d = App.d;
    let est = 0;
    const price = srdPrice;
    for (const w of ch.weapons || []) est += weaponPrice(w);
    for (const k of ['armor', 'shield']) if (ch[k] && String(ch[k].item || '').trim()) est += armorPrice(ch[k]);
    for (const s of ch.slots || []) if (String(s.item || '').trim()) est += price(['items'], s.item);
    const total = (d.gear.wealth || 0) + est;
    return { total, est, coinsGear: d.gear.wealth || 0 };
  }
  function wblHtml() {
    const { App, esc } = U(), lvl = App.d.level;
    const w = wealth(), exp = WBL[lvl];
    if (!lvl) return '';
    if (!exp) return `<p class="small muted wbl">Wealth: about ${gp(w.total)}. At 1st level, starting gold depends on your class.</p>`;
    const pct = Math.round(w.total / exp * 100);
    const verdict = pct < 75 ? 'well under' : pct < 95 ? 'a bit under' : pct <= 110 ? 'about right for' : pct <= 130 ? 'a bit over' : 'well over';
    return `<p class="small wbl"><strong>Wealth by level:</strong> about ${gp(w.total)} of the ${gp(exp)} expected at ${ord(lvl)} level (${pct}%, ${verdict} the guideline)
      <span class="muted" title="Coins, inventory and misc magic item values, plus weapons, armor, shields and worn items priced from the rules data (${esc(gp(w.est))})">ⓘ</span></p>`;
  }

  // ----- Level-up wizard
  let LU = null;   // { ci, newClass, fcb, fcbOther, boost, hpRoll, feat, xp }
  function dialogEl() {
    let dlg = document.getElementById('levelup-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'levelup-dialog';
      dlg.className = 'wide-dialog';
      document.body.appendChild(dlg);
      dlg.addEventListener('change', luRead);
      dlg.addEventListener('input', e => { if (e.target.dataset.lu === 'feat' || e.target.dataset.lu === 'fcbOther' || e.target.dataset.lu === 'hpRoll') { LU[e.target.dataset.lu] = e.target.value; } });
      dlg.addEventListener('click', luClick);
    }
    return dlg;
  }
  function luRead(e) {
    const t = e.target;
    if (!t.dataset || !t.dataset.lu || !LU) return;
    const k = t.dataset.lu;
    LU[k] = t.type === 'checkbox' ? t.checked : t.value;
    if (k === 'ci') { LU.ci = +t.value; LU.fcb = LU.ci === firstClassIndex() ? 'hp' : 'none'; }
    if (k === 'newClass') LU.ci = -1;
    if (['ci', 'newClass', 'fcb', 'boost', 'hpRoll', 'xp'].includes(k)) luDraw();
  }
  function firstClassIndex() { const ch = U().App.ch; const i = ch.classes.findIndex(c => c.name && +c.level > 0); return i < 0 ? 0 : i; }
  // The character after the level: a copy with everything applied (used for the preview and to apply)
  function luApply(ch) {
    const { M } = U();
    const next = levelOf(ch) + 1;
    let ci = LU.ci;
    if (ci < 0 || !ch.classes[ci] || !ch.classes[ci].name) {
      if (!LU.newClass) return null;
      ci = ch.classes.findIndex(c => !c.name || !(+c.level > 0));
      if (ci < 0) { ch.classes.push({ name: '', level: 0 }); ci = ch.classes.length - 1; }
      ch.classes[ci] = Object.assign(ch.classes[ci] || {}, { name: LU.newClass, level: 0 });
      ch.rolledHp = ch.rolledHp || [];
    }
    const c = ch.classes[ci];
    c.level = (+c.level || 0) + 1;
    if (ch.info.hpFormula === 'Custom Rolled') {
      const roll = Math.max(1, Math.round(+LU.hpRoll || 0));
      if (roll) { while (ch.rolledHp.length <= ci) ch.rolledHp.push(''); ch.rolledHp[ci] = String(ch.rolledHp[ci] || '').trim() ? `${ch.rolledHp[ci]}, ${roll}` : String(roll); }
    }
    if (LU.fcb === 'hp') ch.fcb.hp = (+ch.fcb.hp || 0) + 1;
    else if (LU.fcb === 'skills') ch.fcb.skills = (+ch.fcb.skills || 0) + 1;
    else if (LU.fcb === 'other' && String(LU.fcbOther || '').trim()) ch.fcb.other = [String(ch.fcb.other || '').trim(), `${c.name} ${c.level}: ${LU.fcbOther.trim()}`].filter(Boolean).join('; ');
    if (next % 4 === 0 && ABIL.includes(LU.boost)) {
      ch.abilities[LU.boost].base = (+ch.abilities[LU.boost].base || 0) + 1;
      ch.build = ch.build || { pointBuy: '', boosts: {} };
      ch.build.boosts = Object.assign({}, ch.build.boosts || {}, { [next]: LU.boost });
    }
    const XPT = M.XP.table[ch.info.xpTrack] || M.XP.table.Medium;
    if (LU.xp && (+ch.info.xp || 0) < XPT[next - 1]) ch.info.xp = XPT[next - 1];
    return { ci, cls: c.name, level: c.level, next };
  }
  function levelOf(ch) { return ch.classes.reduce((t, c) => t + (c.name && +c.level > 0 ? +c.level : 0), 0); }
  function luDraw() {
    const { App, E, esc, classOptions } = U();
    const ch = App.ch, d = App.d, dlg = dialogEl();
    const now = levelOf(ch), next = now + 1;
    const copy = JSON.parse(JSON.stringify(ch));
    const r = luApply(copy);
    let after = null;
    try { after = r ? E.compute(copy) : null; } catch (e) { after = null; }
    const own = ch.classes.map((c, i) => ({ c, i })).filter(({ c }) => c.name && +c.level > 0);
    const clsRows = own.map(({ c, i }) => `<label class="inline"><input type="radio" name="lu-ci" data-lu="ci" value="${i}"${LU.ci === i ? ' checked' : ''}> ${esc(c.name)} ${c.level} → ${+c.level + 1}</label>`).join('');
    const newOpts = classOptions().filter(o => !own.some(({ c }) => c.name === o.v));
    let g = null;
    const newSel = `<select data-lu="newClass" aria-label="A new class" style="width:auto"><option value="">A new class…</option>${newOpts.map(o => { let h = ''; if (o.g !== g) { h += (g !== null ? '</optgroup>' : '') + `<optgroup label="${esc(o.g || '')}">`; g = o.g; } return h + `<option value="${esc(o.v)}"${LU.ci < 0 && LU.newClass === o.v ? ' selected' : ''}>${esc(o.l)}</option>`; }).join('')}${g !== null ? '</optgroup>' : ''}</select>`;
    const cdata = r ? E.getClass(copy, r.cls) : null;
    const hd = cdata ? cdata.hd : null;
    const hpLine = !after ? '' : ch.info.hpFormula === 'Custom Rolled'
      ? `<div class="inline">Roll d${hd || '?'}: <input type="number" data-lu="hpRoll" class="n" min="1" max="${hd || 12}" value="${esc(LU.hpRoll || '')}" aria-label="Hit points rolled"><button class="btn small" data-lu-act="roll-hp" data-hd="${hd || 8}">Roll d${hd || 8}</button></div>`
      : '';
    const hpDiff = after ? after.hp.max - d.hp.max : 0;
    const diffRow = (label, a, b, f) => (String(a) === String(b) ? '' : `<tr><td class="l">${label}</td><td>${f ? f(a) : a}</td><td>→</td><td><strong>${f ? f(b) : b}</strong></td></tr>`);
    const sg = x => (x >= 0 ? '+' : '') + x;
    let diffs = '';
    if (after) {
      diffs += diffRow('Hit points', d.hp.max, after.hp.max);
      diffs += diffRow('Base attack', d.bab, after.bab, sg);
      for (const k of ['fort', 'ref', 'will']) diffs += diffRow({ fort: 'Fortitude', ref: 'Reflex', will: 'Will' }[k], d.saves[k].total, after.saves[k].total, sg);
      diffs += diffRow('Skill ranks', d.skillRanks.available, after.skillRanks.available);
      if (after.spells && after.spells.data) {
        after.spells.levels.forEach((l, L) => {
          const b = d.spells.levels[L] || {};
          diffs += diffRow(`${L ? ord(L) + '-level' : '0-level'} spells per day`, b.perDay === null || b.perDay === undefined ? '—' : b.perDay, l.perDay === null || l.perDay === undefined ? '—' : l.perDay);
          if (l.known !== undefined) diffs += diffRow(`${L ? ord(L) + '-level' : '0-level'} spells known`, b.known === null || b.known === undefined ? '—' : b.known, l.known === null || l.known === undefined ? '—' : l.known);
        });
        diffs += diffRow('Caster level', d.spells.cl, after.spells.cl);
      }
    }
    // Class features at the new class level (from the rules data)
    let feats = '';
    if (r && window.PF_SRD && window.PF_SRD.loaded('classes')) {
      const cf = window.PF_SRD.classFeatures(r.cls, r.level);
      const at = cf ? cf.features.filter(f => f.level === r.level).map(f => f.name) : [];
      feats = at.length ? `<p class="small"><strong>${esc(r.cls)} ${r.level} features:</strong> ${at.map(esc).join(', ')}. They're added to Class Features when you apply.</p>` : '';
    }
    const fcb = `<div class="inline">${[['hp', '+1 hit point'], ['skills', '+1 skill rank'], ['other', 'Other:'], ['none', 'None (not my favored class)']].map(([v, l]) => `<label class="inline"><input type="radio" name="lu-fcb" data-lu="fcb" value="${v}"${LU.fcb === v ? ' checked' : ''}> ${l}</label>`).join('')}
      <input type="text" data-lu="fcbOther" value="${esc(LU.fcbOther || '')}" placeholder="e.g. +1/6 rage power" aria-label="Other favored class bonus"${LU.fcb === 'other' ? '' : ' disabled'} style="max-width:16em"></div>`;
    const featStep = next % 2 === 1 ? `<section class="lu-step"><h3>Feat</h3><p class="small">Every odd level gives a feat (${ord(next)} level does).</p>
      <input type="text" data-lu="feat" list="lu-feats" value="${esc(LU.feat || '')}" placeholder="Type or pick a feat (or leave blank and add it on the Feats tab)" aria-label="New feat" style="max-width:28em">
      <datalist id="lu-feats">${featNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist></section>` : '';
    const boostStep = next % 4 === 0 ? `<section class="lu-step"><h3>Ability score increase</h3><p class="small">+1 to one ability score at ${ord(next)} level.</p>
      <select data-lu="boost" aria-label="Ability to raise" style="width:auto"><option value="">Choose…</option>${ABIL.map(a => `<option value="${a}"${LU.boost === a ? ' selected' : ''}>${U().M.ABILITY_NAMES[a]} (${esc(d.abilities[a].score)} → ${(+d.abilities[a].score || 0) + 1})</option>`).join('')}</select></section>` : '';
    const XPT = U().M.XP.table[ch.info.xpTrack] || U().M.XP.table.Medium;
    const xpStep = (+ch.info.xp || 0) < XPT[next - 1] ? `<label class="inline small"><input type="checkbox" data-lu="xp"${LU.xp ? ' checked' : ''}> Raise XP to ${XPT[next - 1].toLocaleString()} (the least for ${ord(next)} level)</label>` : '';
    dlg.innerHTML = `<h2>Level up: ${ord(next)} level</h2>
      <section class="lu-step"><h3>Class</h3><div class="lu-classes">${clsRows}<label class="inline"><input type="radio" name="lu-ci" data-lu="ci" value="-1"${LU.ci < 0 ? ' checked' : ''}> ${newSel}</label></div></section>
      <section class="lu-step"><h3>Hit points</h3>${hpLine}<p class="small">${after ? `${hd ? `d${hd} hit die, ` : ''}${esc(ch.info.hpFormula)}: <strong>${hpDiff >= 0 ? '+' : ''}${hpDiff} HP</strong> (${d.hp.max} → ${after.hp.max})` : 'Choose a class.'}</p></section>
      <section class="lu-step"><h3>Favored class bonus</h3>${fcb}</section>
      ${featStep}${boostStep}
      ${after ? `<section class="lu-step"><h3>What changes</h3>${diffs ? `<table class="mini lu-diff"><tbody>${diffs}</tbody></table>` : '<p class="small muted">No other numbers change.</p>'}${feats}</section>` : ''}
      ${xpStep}
      <div class="actions"><button class="btn" data-lu-act="cancel">Cancel</button><button class="btn primary" data-lu-act="apply"${r ? '' : ' disabled'}>Apply level ${next}</button></div>`;
  }
  function featNames() {
    const S = window.PF_SRD;
    return S && S.loaded('feats') ? S.list('feats').filter(x => U().srdOn(x)).map(x => x.n).sort() : [];
  }
  function luClick(e) {
    const b = e.target.closest('[data-lu-act]');
    if (!b) return;
    e.preventDefault();
    const act = b.dataset.luAct, dlg = dialogEl();
    if (act === 'cancel') { dlg.close(); return; }
    if (act === 'roll-hp') { LU.hpRoll = String(1 + Math.floor(Math.random() * (+b.dataset.hd || 8))); luDraw(); return; }
    if (act === 'apply') luFinish();
    if (act === 'goto') { dlg.close(); U().setTab(b.dataset.tab); }
  }
  function luFinish() {
    const { App, changed, toast, addClassFeatures, esc } = U();
    const ch = App.ch, d0 = App.d;
    const ranksBefore = d0.skillRanks.available;
    const r = luApply(ch);
    if (!r) { toast('Choose a class first.'); return; }
    let featAdded = '';
    const fname = String(LU.feat || '').trim();
    if (fname && r.next % 2 === 1) {
      const it = window.PF_SRD && window.PF_SRD.loaded('feats') ? window.PF_SRD.find('feats', fname) : null;
      const f = { name: it ? it.n : fname, text: it ? (it.p ? `Prerequisites: ${it.p}\n` : '') + (it.b || it.d || '') : '', bonuses: [] };
      try { U().standardBonuses(f, 'feat', f.name); } catch (err) { /* no standard bonuses for it */ }
      ch.feats.push(f);
      featAdded = it ? it.n : fname;
    }
    changed(true);
    addClassFeatures(true);
    const d = App.d;
    const todo = [];
    const ranks = d.skillRanks.available - d.skillRanks.used;
    if (d.skillRanks.available > ranksBefore || ranks > 0) todo.push(['skills', `Spend ${ranks} skill rank${ranks === 1 ? '' : 's'} on the Skills tab`]);
    if (r.next % 2 === 1 && !featAdded) todo.push(['feats', 'Add your new feat on the Feats tab']);
    if (featAdded) todo.push(['feats', `Check ${featAdded} on the Feats tab (its bonuses and choices)`]);
    if (d.spells && d.spells.data) todo.push(['spells', 'Add new spells known or prepared on the Spells tab']);
    if ((ch.companions || []).length) todo.push(['companion', 'Check your companion: it may get new tricks, feats or an ability increase']);
    todo.push(['character', 'Check Class Features for new choices (talents, rage powers, domains…)']);
    const dlg = dialogEl();
    dlg.innerHTML = `<h2>${esc(ch.info.name || 'Character')} is now ${ord(r.next)} level</h2>
      <p>${esc(r.cls)} ${r.level}. Hit points ${d0.hp.max} → ${d.hp.max}.</p>
      <h3>Still to do</h3><ul class="lu-todo">${todo.map(([tab, t]) => `<li>${esc(t)} <button class="btn small" data-lu-act="goto" data-tab="${tab}">Go</button></li>`).join('')}</ul>
      <div class="actions"><button class="btn primary" data-lu-act="cancel">Done</button></div>`;
  }
  async function openLevelUp() {
    const { App, toast } = U();
    if (!App.ch) return;
    if (levelOf(App.ch) >= 20) { toast('Already 20th level.'); return; }
    const S = window.PF_SRD;
    if (S) S.ensure(['classes', 'feats']).then(() => { if (LU && dialogEl().open) luDraw(); });
    const first = firstClassIndex();
    LU = { ci: App.ch.classes[first] && App.ch.classes[first].name ? first : -1, newClass: '', fcb: 'hp', fcbOther: '', boost: '', hpRoll: '', feat: '', xp: false };
    luDraw();
    dialogEl().showModal();
  }

  // Click actions and the prestige class picker
  function init() {
    const UI = U();
    if (!UI) return;
    UI.actions['level-up'] = () => openLevelUp();
    document.addEventListener('change', e => {
      if (e.target.classList && e.target.classList.contains('prereq-pick')) { U().App.prereqPick = e.target.value; U().render(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  window.PF_BUILD = { pointBuyCard, prereqCard, classNotes, wblHtml, wealth, weaponPrice, armorPrice, alignCode, checkPrestige, pointBuy, openLevelUp, WBL, COST, BUDGETS, CLASS_ALIGN };
})();
