// New-character wizard: the game's rules and starting level, race and background (alternate racial traits, alignment,
// deity, traits), class, ability scores, feats, skills, spells, a companion, gear, details, then a review.
// It builds a draft character from its answers on every change (so the numbers on the side are the sheet's own), and
// Create hands the draft to the sheet. Uses the sheet's internals through window.PF_UI.
(function () {
  'use strict';
  const U = () => window.PF_UI;
  const S = () => window.PF_SRD;
  const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const SHORT = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };
  // Feats come before skills: feats and traits change skill bonuses and add class skills
  // Spells and Companion show only for a class that has them by the starting level
  const STEPS = ['Start', 'Race & background', 'Class', 'Abilities', 'Feats', 'Skills', 'Spells', 'Companion', 'Gear', 'Details', 'Review'];
  const ST = { name: 0, race: 1, cls: 2, abil: 3, feats: 4, skills: 5, spells: 6, comp: 7, gear: 8, details: 9, review: 10 };
  const BOOST_LEVELS = [4, 8, 12, 16, 20];
  const TRAIT_PAGE = 25;
  // Skill systems, explained on the Start step
  const SKILL_HELP = {
    'Standard Skills': 'The Core Rulebook skills.',
    'Background Skills': 'Pathfinder Unchained: 2 extra ranks each level, only for background skills (Appraise, Artistry, Craft, Handle Animal, Knowledge (engineering, geography, history, nobility), Linguistics, Lore, Perform, Profession, Sleight of Hand).',
    'Consolidated Skills': 'Pathfinder Unchained: fewer, broader skills (Athletics, Finesse, Perception, Society…), with half as many ranks.',
    'Ultimate Psionics (Autohypnosis + Kn. Psionics)': 'Dreamscarred Press psionics: adds Autohypnosis and Knowledge (psionics).',
    'Ultimate Psionics + Background Skills': 'Psionics skills plus Unchained background skills.',
  };
  // Book presets on the Start step: which sources stay on
  const PAIZO = ['CRB', 'APG', 'UM', 'UC', 'ARG', 'ACG', 'UCa', 'UE', 'MA', 'TG', 'PU', 'OA', 'UI', 'UW', 'CS', 'B1', 'B2', 'B3', 'B4', 'MC', 'Monstrous'];
  const ALIGNS = [['LG', 'Lawful good'], ['NG', 'Neutral good'], ['CG', 'Chaotic good'], ['LN', 'Lawful neutral'], ['N', 'Neutral'], ['CN', 'Chaotic neutral'],
    ['LE', 'Lawful evil'], ['NE', 'Neutral evil'], ['CE', 'Chaotic evil']];
  // The scores each class leans on, best first (a hint on the Abilities step, and the order Auto-assign uses)
  const KEY = { Alchemist: 'int dex con', Antipaladin: 'cha str con', Arcanist: 'int dex con', Barbarian: 'str con dex', Bard: 'cha dex con', Bloodrager: 'str con cha',
    Brawler: 'str dex con', Cavalier: 'str cha con', Cleric: 'wis cha con', Druid: 'wis con dex', Fighter: 'str con dex', Gunslinger: 'dex wis con',
    Hunter: 'wis dex con', Inquisitor: 'wis str con', Investigator: 'int dex con', Kineticist: 'con dex wis', Magus: 'int str dex', Medium: 'cha con dex',
    Mesmerist: 'cha dex con', Monk: 'wis dex str', Ninja: 'dex cha con', Occultist: 'int con dex', Oracle: 'cha dex con', Paladin: 'cha str con',
    Psychic: 'int dex con', Ranger: 'str dex wis', Rogue: 'dex int con', Samurai: 'str cha con', Shaman: 'wis con dex', Shifter: 'wis str con',
    Skald: 'cha str con', Slayer: 'str dex con', Sorcerer: 'cha dex con', Spiritualist: 'wis con dex', Summoner: 'cha dex con', Swashbuckler: 'dex cha con',
    Vigilante: 'str dex cha', Warpriest: 'wis str con', Witch: 'int dex con', Wizard: 'int dex con' };
  // Starting wealth: number of d6 × 10 gp (Core Rulebook, APG, Ultimate Magic and Combat, Advanced Class Guide)
  const GOLD = { Alchemist: 3, Antipaladin: 5, Arcanist: 2, Barbarian: 3, Bard: 3, Bloodrager: 3, Brawler: 3, Cavalier: 5, Cleric: 4, Druid: 2, Fighter: 5,
    Gunslinger: 5, Hunter: 4, Inquisitor: 4, Investigator: 3, Magus: 4, Monk: 1, Ninja: 4, Oracle: 3, Paladin: 5, Ranger: 5, Rogue: 4, Samurai: 5, Shaman: 2,
    Skald: 3, Slayer: 4, Sorcerer: 2, Summoner: 2, Swashbuckler: 5, Warpriest: 4, Witch: 3, Wizard: 2 };
  const COST = () => window.PF_BUILD.COST;
  const ord = n => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
  const baseClass = n => String(n || '').replace(/\s*\(.*\)\s*$/, '');
  const d6 = () => 1 + Math.floor(Math.random() * 6);
  const sg = x => (x >= 0 ? '+' : '') + x;

  let W = null;           // the wizard's answers
  let featCache = null;   // { sig, list: [{ n, t, ok }] }
  // Alternate racial traits and racial favored class options (data/srd/race-options.json), and class kits (kits.json)
  let RO = null, KITS = null;
  function loadExtras() {
    const get = f => fetch(`data/srd/${f}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (!RO) get('race-options.json').then(j => { RO = j || {}; if (W) draw(); });
    if (!KITS) get('kits.json').then(j => { KITS = j || []; if (W) draw(); });
  }
  const raceOpts = () => (RO && W.race && RO[W.race]) || { alt: [], fcb: [] };

  function fresh() {
    return { step: 0, name: '', player: '', level: 1, off: [], skillSystem: 'Standard Skills', minSkillRanks: false, woundThresholds: false,
      race: '', flex: '', alt: [], dual: ['', ''], cls: '', arch: '', choices: {}, align: '', deity: '', fcb: 'hp', fcbHp: 0, fcbText: '', fav2: '', boosts: {},
      spells: {}, sq: '', bond: '', comp: { kind: '', species: '', name: '', form: 'Biped' },
      // Gear: weapons and items are { n, q, how, cost }; kit, armor and shield keep how/cost in acq
      gear: { kit: '', armor: '', shield: '', weapons: [], items: [], acq: {} }, gq: '', gtab: 'weapons', glimit: 30,
      langPick: [], background: ['', '', '', '', '', ''], sex: '',
      method: 'pb', budget: 15, pb: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, rolls: [], assign: {}, manual: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      skills: {}, spec: [{ detail: '', rank: false }, { detail: '', rank: false }, { detail: '', rank: false }], feats: {},
      // Traits: { n: name, pick: the choice it asks for }; a drawback (when the GM allows one) gives a third
      traits: [], drawback: false, drawbackText: '', tq: '', tcat: '', ttopic: '', tcan: 'yes', tlimit: TRAIT_PAGE,
      gold: 'auto', goldRoll: '', goldCustom: '', hpFormula: 'Average round up (1st level max)', languages: null, gender: '', age: '', height: '', weight: '', xpTrack: 'Medium' };
  }

  // ----- The draft: a whole character made from the answers
  function scores() {
    if (W.method === 'pb') return Object.assign({}, W.pb);
    if (W.method === 'manual') return Object.assign({}, W.manual);
    const out = {};
    for (const a of ABIL) { const i = W.assign[a]; out[a] = i !== undefined && i !== '' && W.rolls[i] ? W.rolls[i].v : 10; }
    return out;
  }
  function racePreset() { return W.race && window.PF_RACES ? window.PF_RACES.find(W.race) : null; }
  function classData(ch) { return W.cls ? U().E.getClass(ch, W.cls) : null; }
  const wbl = () => (W.level > 1 ? window.PF_BUILD.WBL[W.level] || 0 : 0);
  function goldMode() { return W.gold === 'auto' ? (W.level > 1 ? 'wbl' : 'avg') : W.gold; }
  function classGold() {
    const dice = GOLD[baseClass(W.cls)], mode = goldMode();
    if (mode === 'custom') return Math.max(0, Math.round(+W.goldCustom || 0));
    if (mode === 'wbl') return wbl();
    if (!dice) return Math.max(0, Math.round(+W.goldCustom || 0));
    if (mode === 'roll' && +W.goldRoll) return +W.goldRoll;
    return dice * 35;
  }
  // A trait that sets your starting money (Rich Parents: 900 gp) wins when it's more
  function traitGold() { return Math.max(0, ...pickedTraits().map(t => (t.info && t.info.gold) || 0)); }
  function startingGold() { return Math.max(classGold(), traitGold()); }

  // ----- Traits: what each one does, read from its rules text
  const SPEC_WORD = { 'Craft:': 'craft', 'Prof:': 'profession', 'Perform:': 'perform', 'Artistry:': 'artistry', 'Lore:': 'lore' };
  function skillWords() {
    const D = window.PF_DATA;
    return ((D && D.skillLists && D.skillLists['Standard Skills']) || []).map(s => ({
      s, w: SPEC_WORD[s] || s.toLowerCase().replace(/^kn\. (\w+)$/, 'knowledge ($1)'),
    }));
  }
  // The skills a piece of text names, in the order it names them (sheet names: "Kn. Local", "Perform:")
  function skillsIn(text) {
    const t = String(text || '').toLowerCase(), out = [];
    for (const { s, w } of skillWords()) {
      const pat = w.replace(/[.*+?^$|()[\]{}\\]/g, '\\$&');
      const m = new RegExp('\\b' + pat + '(?![a-z])').exec(t);
      if (m) out.push({ s, at: m.index });
    }
    return out.sort((a, b) => a.at - b.at).map(x => x.s);
  }
  const skillLabel = s => SPEC_WORD[s] ? s.replace(/:$/, '') : s.replace(/^Kn\. (\w+)$/, (m, w) => `Knowledge (${w.toLowerCase()})`);
  const infoCache = new Map();
  // { cs: class skills it adds, csPick: the chosen skill becomes a class skill, options: skills to choose from,
  //   ask: what to choose when it isn't a skill, pickBonus: the bonus goes on the chosen skill, gold, lang }
  function traitInfo(it) {
    if (infoCache.has(it.n)) return infoCache.get(it.n);
    const text = String(it.d || '');
    // (no regex lookbehind: older Safari can't parse it, and the whole file would fail to load)
    const sentences = text.replace(/([.!?])\s+/g, '$1\n').split('\n');
    const cs = [];
    let csPick = false;
    for (const s of sentences.filter(x => /class skills?\b/i.test(x))) {
      if (/all perform skills/i.test(s)) { cs.push('Perform:'); continue; }
      if (/one of these skills|the one you choose|that (knowledge )?skill|\bit is (always )?a class skill/i.test(s)) { csPick = true; continue; }
      const part = s.split(/,\s*and\s+|;\s*|,\s*(?=you\b)/i).find(p => /class skills?\b/i.test(p)) || s;
      cs.push(...skillsIn(part));
    }
    const chooses = /\b(choose|select|pick)\s+(a|an|one|two|your|the)\b|\byour choice\b|\bone of the following\b/i.test(text);
    let options = [];
    if (chooses || csPick) {
      options = [...new Set(skillsIn(text))];
      if (csPick && options.length < 2) options = skillWords().map(x => x.s);   // "Choose one Str-, Dex- or Con-based skill"
    }
    const askSentence = sentences.find(x => /\b(choose|select|pick)\b|your choice|one of the following/i.test(x)) || '';
    const ask = options.length >= 2 ? '' : chooses ? askSentence : '';
    const pickBonus = /\b(that skill|that knowledge skill|the one you choose|your choice of either|single \w+ skill \(your choice\))/i.test(text) && options.length >= 2;
    const gm = /starting (cash|gold|wealth|money)[^.]*?(\d[\d,]*)\s*gp/i.exec(text);
    const info = { cs: [...new Set(cs)], csPick, options: options.length >= 2 ? options : [], ask, pickBonus,
      gold: gm ? +gm[2].replace(/,/g, '') : 0, lang: /\blanguages?\b/i.test(text) };
    infoCache.set(it.n, info);
    return info;
  }
  // The traits chosen so far, with their rules entries
  function pickedTraits() {
    const sp = S();
    return W.traits.map((t, k) => {
      const it = t.n && sp && sp.loaded('traits') ? sp.find('traits', t.n) : null;
      return { k, n: t.n, pick: t.pick || '', it, info: it ? traitInfo(it) : null };
    }).filter(t => t.n);
  }
  const traitSlots = () => (W.drawback ? 3 : 2);
  // A trait as the sheet keeps it: "Criminal (Intimidate): text", with its bonuses
  function traitRow(t, skills, cls) {
    if (!t.it) return { kind: 'Trait', text: t.n, bonuses: [] };
    const pickName = t.pick ? (t.info.options.length ? skillLabel(t.pick) : t.pick) : '';
    const shown = pickName ? `${t.it.n} (${pickName})` : t.it.n;
    let bonuses = [];
    try { bonuses = (window.PF_FEATS && window.PF_FEATS.suggest('trait', t.info.pickBonus && t.pick ? `${t.it.n} (${t.pick})` : t.it.n, skills, cls, t.it.d)) || []; } catch (e) { bonuses = []; }
    return { kind: 'Trait', text: `${shown}: ${t.it.d}`, bonuses };
  }
  function draft() {
    const { M } = U();
    const ch = M.blankCharacter();
    const i = ch.info;
    i.name = W.name.trim() || 'New character';
    Object.assign(i, { player: W.player, alignment: W.align, deity: W.deity, gender: W.gender, ageYears: W.age, height: W.height, weight: W.weight, hpFormula: W.hpFormula, xpTrack: W.xpTrack });
    const L = W.level;
    i.xp = ((M.XP.table[W.xpTrack] || M.XP.table.Medium)[L - 1]) || 0;
    W.background.forEach((a, k) => { if (ch.background[k]) ch.background[k].a = a; });
    Object.assign(ch.settings, { disabledSources: W.off.slice(), skillSystem: W.skillSystem, minSkillRanks: !!W.minSkillRanks, woundThresholds: !!W.woundThresholds });
    const hit = racePreset();
    if (hit) {
      U().applyRaceTo(ch, hit.preset, hit.name, 'all');
      if (ch.race.flex && ABIL.includes(W.flex)) ch.race.flexAbility = W.flex;
      applyAlt(ch);
      // Half-elf Multitalented: two favored classes
      const mt = ch.racialFeatures.find(f => /^multitalented$/i.test(f.name));
      if (mt && W.cls && W.fav2) mt.text = `Favored classes: ${W.cls} and ${W.fav2}. ${mt.text}`;
    }
    const sc = scores();
    for (const a of ABIL) ch.abilities[a].base = sc[a];
    if (W.method === 'pb') ch.build.pointBuy = W.budget;
    // Ability increases at 4th, 8th… level: the base score goes up and the build records which
    for (const lv of BOOST_LEVELS.filter(x => x <= L)) {
      const a = W.boosts[lv];
      if (!ABIL.includes(a)) continue;
      ch.abilities[a].base += 1;
      ch.build.boosts[lv] = a;
    }
    if (W.cls) {
      ch.classes[0] = { name: W.cls, level: L, archetypes: W.arch ? [W.arch] : [], choices: Object.entries(W.choices).flatMap(([g, ns]) => ns.filter(Boolean).map(n => ({ g, n }))) };
      // Favored class bonus, once per level: hit points, skill ranks, a split of the two, or the race's option
      if (W.fcb === 'hp') ch.fcb.hp = L;
      else if (W.fcb === 'skills') ch.fcb.skills = L;
      else if (W.fcb === 'split') { const h = Math.max(0, Math.min(L, Math.round(+W.fcbHp || 0))); ch.fcb.hp = h; ch.fcb.skills = L - h; }
      else if (W.fcb === 'racial' && W.fcbText) ch.fcb.other = `${W.cls} ×${L}: ${W.fcbText}`;
      const cd = classData(ch);
      if (cd && cd.perDay && cd.stat) { ch.spellcasting.className = W.cls; ch.spellcasting.ability = String(cd.stat).toLowerCase(); }
    }
    const rk = v => Math.max(0, Math.min(L, v === true ? 1 : Math.round(+v || 0)));
    for (const [n, v] of Object.entries(W.skills)) if (rk(v)) ch.skills[n] = { ranks: rk(v), misc: 0 };
    W.spec.forEach((s, k) => { if (ch.specialty[k]) { ch.specialty[k].detail = s.detail; ch.specialty[k].ranks = rk(s.rank); } });
    // Feats and traits with their usual bonuses, so the skill bonuses and other numbers show them
    const sp = S(), F = window.PF_FEATS;
    const skills = ((window.PF_DATA.skillLists || {})['Standard Skills'] || []).filter(s => !/:$/.test(s));
    const cls = W.cls ? U().E.classSlug(W.cls) : undefined;
    for (const slot of featSlots(ch)) {
      const n = String(W.feats[slot.key] || '').trim();
      if (!n) continue;
      const name = slot.fixed ? `${slot.fixed} (${n})` : n;
      const it = sp && sp.loaded('feats') ? sp.find('feats', name) : null;
      let bonuses = [];
      try { bonuses = (F && F.suggest('feat', name, skills, cls, it ? it.b || it.d : '')) || []; } catch (e) { bonuses = []; }
      // The rules data's spelling, unless the name carries a choice ("Skill Focus (Stealth)", "Weapon Focus (longsword)")
      const keepTyped = slot.fixed || !it || /\(.+\)\s*$/.test(name) && !/\(.+\)\s*$/.test(it.n);
      ch.feats.push({ level: String(slot.lv || 1), name: keepTyped ? name : it.n, text: '', bonuses });
    }
    for (const t of pickedTraits()) {
      ch.traits.push(traitRow(t, skills, cls));
      // Class skills a trait adds (Perception for Seeker, the chosen skill for Vagabond Child…)
      if (!t.info) continue;
      const add = t.info.cs.concat(t.info.csPick && t.pick && t.info.options.includes(t.pick) ? [t.pick] : []);
      for (const s of add) {
        if (SPEC_WORD[s]) ch.specialty.filter(r => r.base === s).forEach(r => { r.classSkill = true; });
        else ch.skills[s] = Object.assign({ ranks: 0, misc: 0 }, ch.skills[s], { classSkill: true });
      }
    }
    if (W.drawback && W.drawbackText.trim()) ch.traits.push({ kind: 'Drawback', text: W.drawbackText.trim(), bonuses: [] });
    ch.languages = W.languages !== null ? W.languages : [ch.languages].concat(W.langPick).filter(Boolean).join(', ');
    // Spells chosen on the Spells step
    for (const [lv, names] of Object.entries(W.spells)) {
      const row = ch.spellcasting.levels[+lv];
      if (row) row.spells = names.map(n => ({ id: M.uid(), name: n, prepared: '' }));
    }
    // A companion, familiar or eidolon
    const ci = compInfo();
    if (ci && W.comp.kind && (W.comp.species || W.comp.kind === 'Eidolon')) {
      const CP = window.PF_COMPANION, c = CP.blankCompanion(W.comp.kind);
      c.name = W.comp.name || ''; c.species = W.comp.kind === 'Eidolon' ? '' : W.comp.species;
      if (W.comp.kind === 'Eidolon') { c.baseForm = W.comp.form || 'Biped'; c.unchained = /unchained/i.test(W.cls); if (CP.applyBaseForm) { try { CP.applyBaseForm(c); } catch (e) { /* keep the defaults */ } } }
      ch.companions.push(c);
    }
    // Gear bought on the Gear step, paid from the starting money
    const g = W.gear;
    const armorRow = name => {
      const A = (S() && S().loaded('armor') && S().list('armor').find(x => x.n === name)) || null;
      if (!A) return null;
      const D = U().D, shield = A.k === 'shield';
      const k = name.toLowerCase().replace(/^shield, (light|heavy|tower)\b.*$/, '$1 shield').replace(/^buckler.*/, 'buckler');
      const table = shield ? D.shields : D.armor;
      const base = (table.find(x => x.name.toLowerCase() === k) || table.find(x => x.name.toLowerCase().split(' (')[0] === k) || {}).name || '';
      return { name: A.n, item: base, material: '', enh: 0, mSkill: 0, mDex: 0, weight: base ? '' : (A.w || ''), abilities: [] };
    };
    // How each piece was got and what it cost go with it (the Gear tab's Got and Paid)
    const lineOf = new Map(gearLines().map(l => [l.key, l]));
    const got = key => { const l = lineOf.get(key); return l ? { how: l.how, paid: l.cost } : {}; };
    if (g.armor) { const r = armorRow(g.armor); if (r) Object.assign(ch.armor, r, got('armor')); }
    if (g.shield) { const r = armorRow(g.shield); if (r) Object.assign(ch.shield, r, got('shield')); }
    g.weapons.forEach((x, i) => { const w = M.blankWeapon(); w.name = x.n; ch.weapons.push(Object.assign(w, got(`w${i}`))); });
    const kit = g.kit && KITS ? KITS.find(k => k.n === g.kit) : null;
    if (kit) ch.inventory.push(Object.assign({ name: kit.n, qty: 1, weight: kit.w || '', value: kit.cost || '', carried: true, notes: kit.has }, got('kit')));
    g.items.forEach((it, i) => ch.inventory.push(Object.assign({ name: it.n, qty: it.q || 1, weight: '', value: '', carried: true, notes: '' }, got(`g${i}`))));
    // Money left. Coins weigh 50 to the pound, so a large sum (wealth by level) is held as platinum, keeping 100 gp
    // in gold: 16,000 gp in gold would weigh 320 lb.
    const left = Math.round(Math.max(0, startingGold() - gearCost()) * 100) / 100;
    const pp = left >= 1000 ? Math.floor((left - 100) / 10) : 0;
    const rest = Math.round((left - pp * 10) * 100) / 100;
    ch.money.pp = pp;
    ch.money.gp = Math.floor(rest);
    ch.money.sp = Math.floor((rest * 10) % 10);
    ch.money.cp = Math.round((rest * 100) % 10);
    return ch;
  }
  // Run fn with the sheet looking at the draft (prerequisite and trait checks read App.ch / App.d)
  function withDraft(ch, d, fn) {
    const { App } = U();
    const keep = [App.ch, App.d];
    App.ch = ch; App.d = d;
    try { return fn(); } finally { App.ch = keep[0]; App.d = keep[1]; }
  }

  // Feats by the starting level: one at 1st level and every odd level, a race's bonus feat (unless an alternate racial
  // trait replaced it), and the class's bonus feats
  function featSlots(ch) {
    const L = W.level, slots = [];
    for (let lv = 1; lv <= L; lv += 2) slots.push({ key: lv === 1 ? 'lvl1' : `g${lv}`, lv, label: `${ord(lv)}-level feat` });
    const rf = (ch.racialFeatures || []).map(f => String(f.name).toLowerCase());
    if (rf.includes('bonus feat')) slots.push({ key: 'race', lv: 1, label: `${W.race} bonus feat` });
    if (rf.includes('adaptability')) slots.push({ key: 'adapt', lv: 1, label: 'Adaptability (Skill Focus as a bonus feat)', fixed: 'Skill Focus', skill: true });
    const sp = S();
    if (W.cls && sp && sp.loaded('classes')) {
      const kind = /^fighter/i.test(W.cls) ? ' (a combat feat)' : /^monk/i.test(W.cls) ? ' (from the monk list)' : /^wizard/i.test(W.cls) ? ' (metamagic, item creation or Spell Mastery)' : '';
      let before = 0;
      for (let lv = 1; lv <= L; lv++) {
        const cf = sp.classFeatures(W.cls, lv);
        const b = cf ? cf.features.find(f => /^bonus feats?$/i.test(f.base || f.name.replace(/\s*\(.*$/, ''))) : null;
        const n = b ? (+((/\(×(\d+)\)/.exec(b.name) || [])[1]) || 1) : 0;
        for (let k = before; k < n; k++) slots.push({ key: k === 0 ? 'class' : `class${lv}`, lv, label: `${W.cls} bonus feat, ${ord(lv)} level${kind}` });
        before = Math.max(before, n);
      }
    }
    return slots;
  }

  // ----- Alternate racial traits: each replaces (or changes) standard racial traits
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9+ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  function altClash(a, chosen) {
    const mine = (a.r || []).map(norm);
    return chosen.filter(n => n !== a.n).map(n => raceOpts().alt.find(x => x.n === n)).filter(Boolean).find(b => (b.r || []).map(norm).some(r => mine.includes(r)));
  }
  function applyAlt(ch) {
    const r = ch.race, F = window.PF_FEATS;
    for (const n of W.alt) {
      const a = raceOpts().alt.find(x => x.n === n);
      if (!a) continue;
      const gone = (a.r || []).map(norm);
      const hits = name => gone.some(g => { const k = norm(name); return k === g || k.startsWith(g + ' ') || g.startsWith(k + ' ') || k.replace(/s$/, '') === g.replace(/s$/, ''); });
      ch.racialFeatures = ch.racialFeatures.filter(f => !hits(f.name));
      r.bonuses = r.bonuses.filter(b => !hits(b.label));
      if (gone.some(g => /^skilled$/.test(g)) && /human/i.test(W.race)) r.skillRanksPerLevel = 0;
      if (gone.some(g => /ability score/.test(g))) { r.flex = false; r.flexAbility = ''; }
      if (gone.some(g => /vision|darkvision/.test(g))) r.senses = r.senses.split(/,\s*/).filter(x => !gone.some(g => norm(x).startsWith(g))).join(', ');
      ch.racialFeatures.push({ name: a.n, text: a.d });
      // Dual Talent: +2 to two ability scores instead of one
      if (/^dual talent$/i.test(a.n)) W.dual.filter(x => ABIL.includes(x)).forEach(x => { r.abilityMods[x] = (r.abilityMods[x] || 0) + 2; });
      let found = [];
      try { found = F ? F.detect(a.d, 'Racial', a.n) : []; } catch (e) { found = []; }
      r.bonuses = r.bonuses.concat(found.map(b => Object.assign({ label: a.n, skill: '', weapon: '', text: '', active: true }, b)));
    }
  }

  // ----- What the class has by the starting level
  function casterLevels(d) {
    if (!d || !d.spells || !d.spells.data || !W.cls || d.spells.className !== W.cls) return [];
    return d.spells.levels.filter(l => (l.perDay !== null && (l.level === 0 || l.perDay === '∞' || +l.perDay > 0)) || (typeof l.known === 'number' && l.known > 0));
  }
  const FAMILIARS = ['Bat', 'Cat', 'Hawk', 'Lizard', 'Monkey', 'Owl', 'Rat', 'Raven', 'Toad', 'Viper', 'Weasel', 'Fox', 'Goat', 'Hedgehog', 'Pig', 'Rabbit', 'Scorpion', 'Spider', 'Thrush', 'Turtle'];
  // { kinds: the companions it can have, choice: a bond that's a companion or something else, label }
  function compInfo() {
    const sp = S();
    if (!W.cls || !sp || !sp.loaded('classes')) return null;
    const cf = sp.classFeatures(W.cls, W.level);
    const has = re => cf && cf.features.some(f => re.test(f.name));
    if (has(/^eidolon/i)) return { kinds: ['Eidolon'], label: 'Eidolon' };
    if (has(/^witch's familiar/i)) return { kinds: ['Familiar'], label: "Witch's familiar" };
    if (has(/^arcane bond/i)) return { kinds: ['Familiar'], choice: ['Familiar', 'Bonded object'], label: 'Arcane bond' };
    if (has(/^nature bond/i)) return { kinds: ['Animal Companion'], choice: ['Animal companion', 'Domain'], label: 'Nature bond' };
    if (has(/^hunter's bond/i)) return { kinds: ['Animal Companion'], choice: ['Animal companion', 'Allies'], label: "Hunter's bond" };
    if (has(/^animal companion/i)) return { kinds: ['Animal Companion'], label: 'Animal companion' };
    if (has(/^mount$/i)) return { kinds: ['Animal Companion'], label: 'Mount' };
    if (has(/^divine bond/i)) return { kinds: ['Animal Companion'], choice: ['Mount', 'Weapon'], label: 'Divine bond' };
    return null;
  }
  const bondIsCompanion = ci => !ci.choice || (W.bond || ci.choice[0]) === ci.choice[0];

  // ----- Gear: what it costs, and what the class (and race) is proficient with
  function priceOf(kind, name) {
    const sp = S();
    const it = sp && sp.loaded(kind) ? sp.list(kind).find(x => x.n === name) : null;
    return it && typeof it.cost === 'number' ? it.cost : 0;
  }
  // How you got a piece of gear: bought at its price, crafted (raw materials are a third of the price, Core Rulebook),
  // or free / found; a cost typed in wins
  const HOW = [['buy', 'Bought'], ['craft', 'Crafted (⅓ price)'], ['free', 'Free / found']];
  const round2 = x => Math.round(x * 100) / 100;
  function defaultCost(price, how) { return how === 'free' ? 0 : how === 'craft' ? round2(price / 3) : price; }
  // Every piece of gear chosen: { key, n, q, price (for all of them), how, cost (what you pay), set (typed in) }
  function gearLines() {
    const g = W.gear, out = [];
    const line = (key, n, price, a, q) => {
      const how = (a && a.how) || 'buy', typed = a && a.cost !== undefined && a.cost !== '' && a.cost !== null;
      out.push({ key, n, q: q || 1, price: round2(price), how, cost: typed ? Math.max(0, +a.cost || 0) : defaultCost(round2(price), how), set: typed });
    };
    const kit = g.kit && KITS ? KITS.find(k => k.n === g.kit) : null;
    if (kit) line('kit', kit.n, +kit.cost || 0, g.acq.kit);
    if (g.armor) line('armor', g.armor, priceOf('armor', g.armor), g.acq.armor);
    if (g.shield) line('shield', g.shield, priceOf('armor', g.shield), g.acq.shield);
    g.weapons.forEach((x, i) => line(`w${i}`, x.n, priceOf('weapons', x.n), x));
    g.items.forEach((x, i) => line(`g${i}`, x.n, priceOf('gear', x.n) * (x.q || 1), x, x.q));
    return out;
  }
  function gearCost() { return round2(gearLines().reduce((t, l) => t + l.cost, 0)); }
  // The answers behind a line's key, where its how/cost live
  function acqOf(key) {
    const g = W.gear;
    if (/^w\d+$/.test(key)) return g.weapons[+key.slice(1)];
    if (/^g\d+$/.test(key)) return g.items[+key.slice(1)];
    g.acq[key] = g.acq[key] || {};
    return g.acq[key];
  }
  const SIMPLE = ['gauntlet', 'unarmed strike', 'dagger', 'dagger, punching', 'gauntlet, spiked', 'mace, light', 'sickle', 'club', 'mace, heavy', 'morningstar', 'shortspear',
    'longspear', 'quarterstaff', 'spear', 'blowgun', 'crossbow, heavy', 'crossbow, light', 'dart', 'javelin', 'sling', 'boar spear', 'wooden stake', 'brass knuckles'];
  const EXOTIC = ['axe, orc double', 'bolas', 'chain, spiked', 'crossbow, hand', 'crossbow, repeating heavy', 'crossbow, repeating light', 'curve blade, elven', 'flail, dire',
    'hammer, gnome hooked', 'kama', 'net', 'nunchaku', 'sai', 'shuriken (5)', 'siangham', 'sling staff, halfling', 'sword, bastard', 'sword, two-bladed', 'urgrosh, dwarven',
    'waraxe, dwarven', 'whip', 'katana', 'wakizashi', 'nodachi', 'double crossbow', 'chakram', 'kusarigama (sickle and chain)', 'kyoketsu shoge', 'urumi', 'meteor hammer'];
  const isAmmo = n => /^(arrows?|bolts?|bullets?|darts, blowgun|bamboo shaft|kestros dart|atlatl dart)\b/i.test(n);
  function weaponGroup(w) {
    const n = w.n.toLowerCase();
    if (SIMPLE.includes(n)) return 'simple';
    if (EXOTIC.includes(n) || /pistol|musket|rifle|shotgun|blunderbuss|pepperbox|revolver|culverin|hackbut|buckler gun|fire lance/.test(n)) return 'exotic';
    return w.s === 'CRB' || w.s === 'APG' ? 'martial' : '';
  }
  // "Crossbow, light" -> "light crossbow"
  const plainName = n => String(n).toLowerCase().replace(/\s*\(.*$/, '').replace(/^([^,]+),\s*(.+)$/, '$2 $1');
  function proficiency(ch) {
    const sp = S(), out = { simple: false, martial: false, named: [], armor: [], shields: false, tower: false, text: '' };
    const cls = sp && sp.loaded('classes') ? sp.classFeatureText('weapon and armor proficiency', [W.cls]) : '';
    const t = String(cls || '');
    out.text = t;
    out.simple = /all simple|simple and martial|simple weapons/i.test(t);
    out.martial = /martial weapons/i.test(t) && !/not .{0,20}martial/i.test(t);
    // Only the sentences that grant proficiency ("…can cast while wearing medium armor" isn't one), without weapon names
    const armorTxt = t.replace(/([.!?])\s+/g, '$1\n').split('\n').filter(x => /proficient (with|in)/i.test(x) && !/not proficient with any (type of )?armor|but not with any type of armor/i.test(x)).join(' ')
      .replace(/(heavy|light) (crossbow|mace|pick|hammer|shield)s?/gi, '');
    if (/all (types of )?armor/i.test(armorTxt)) out.armor = ['light', 'medium', 'heavy'];
    else ['light', 'medium', 'heavy'].forEach(k => { if (new RegExp(`\\b${k}\\b[^.]*armor|\\b${k} armor`, 'i').test(armorTxt)) out.armor.push(k); });
    out.shields = /shields/i.test(t) && !/(not|nor) (proficient )?with (any )?(type of )?(armor or )?shields?|but not (with )?shields|not with any type of armor or shield|not proficient with any armor or shields/i.test(t);
    out.buckler = out.shields || /\bbucklers\b/i.test(t);
    out.tower = /including tower|tower shields?\)/i.test(t) && !/except tower/i.test(t);
    // Weapons named by the class, the race's weapon familiarity, or a trait
    const named = t + ' ' + (ch.racialFeatures || []).map(f => f.text).join(' ');
    out.named = named.toLowerCase();
    return out;
  }
  function weaponOk(w, pr) {
    const pn = plainName(w.n), base = pn.split(' ').pop().replace(/s$/, '');
    // Weapon familiarity: "'dwarven' weapons are martial weapons" (for you)
    const fam = [...String(pr.named).matchAll(/["“']([a-z-]+)["”'] weapons are martial/g)].map(m => m[1]);
    const g = fam.some(x => w.n.toLowerCase().includes(x)) && weaponGroup(w) === 'exotic' ? 'martial' : weaponGroup(w);
    if (pr.named && (pr.named.includes(pn) || pr.named.includes(pn + 's') || pr.named.includes(w.n.toLowerCase()))) return true;
    if (g === 'simple') return pr.simple;
    if (g === 'martial') return pr.martial || null;
    if (g === 'exotic') return false;
    return pr.martial ? null : pr.simple ? null : (pr.named.includes(base) ? null : false);
  }
  function armorOk(a, pr) {
    if (a.k === 'shield') return /tower/i.test(a.n) ? pr.tower : /buckler/i.test(a.n) ? pr.buckler : pr.shields;
    return pr.armor.includes(a.k);
  }

  // ----- Drawing
  function dialogEl() {
    let dlg = document.getElementById('create-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'create-dialog';
      dlg.className = 'create-dialog';
      document.body.appendChild(dlg);
      dlg.addEventListener('input', onInput);
      dlg.addEventListener('change', onChange);
      dlg.addEventListener('click', onClick);
      dlg.addEventListener('cancel', e => { if (!confirmLeave()) e.preventDefault(); });
      dlg.addEventListener('close', () => { const sp = S(), A = U().App; if (sp && sp.setDisabled) sp.setDisabled((A.ch && A.ch.settings.disabledSources) || []); });
    }
    return dlg;
  }
  function confirmLeave() { return W && (W.step === 0 && !W.name && !W.race && !W.cls) ? true : confirm('Close the new-character wizard? Your answers will be lost.'); }

  function draw() {
    const { E, esc } = U();
    const dlg = dialogEl();
    const focus = document.activeElement && dlg.contains(document.activeElement) && document.activeElement.dataset.cw ? { k: document.activeElement.dataset.cw, s: document.activeElement.selectionStart, e: document.activeElement.selectionEnd } : null;
    const scroll = (dlg.querySelector('.cw-main') || {}).scrollTop || 0;
    if (S() && S().setDisabled && S().setDisabled(W.off)) featCache = null;
    const ch = draft();
    let d = null;
    try { d = E.compute(ch); } catch (err) { console.error(err); }
    // Steps draw with the draft as the sheet's current character (class lists, prerequisite and trait checks read it)
    let body = '<p class="warn-text">Something went wrong working out the numbers. Try another choice.</p>';
    if (d) {
      if (!shown(W.step, ch, d)) W.step = nextStep(W.step, 1, ch, d);
      try { body = withDraft(ch, d, () => [stepName, stepRace, stepClass, stepAbilities, stepFeats, stepSkills, stepSpells, stepComp, stepGear, stepDetails, stepReview][W.step](ch, d)); } catch (err) {
        console.error(err);
        body = `<p class="warn-text">This step couldn't be drawn (${esc(err.message)}). Try another step.</p>`;
      }
    }
    let num = 0;
    const nav = STEPS.map((s, k) => (shown(k, ch, d) ? `<button class="cw-tab${k === W.step ? ' on' : ''}${done(k, ch, d) ? ' done' : ''}" data-cw-act="go" data-k="${k}"${k === W.step ? ' aria-current="step"' : ''}>${++num}. ${esc(s)}</button>` : '')).join('');
    const nx = nextStep(W.step, 1, ch, d);
    dlg.innerHTML = `<div class="cw-head"><h2>New character</h2><button class="icon-btn" data-cw-act="close" aria-label="Close">✕</button></div>
      <nav class="cw-steps" aria-label="Steps">${nav}</nav>
      <div class="cw-body"><div class="cw-main">${body}</div><aside class="cw-side">${d ? side(ch, d) : ''}</aside></div>
      <div class="actions cw-actions">${W.step === 0 ? '<button class="btn ghost" data-cw-act="blank" title="Skip the wizard and fill in the sheet yourself">Blank sheet instead</button>' : `<button class="btn" data-cw-act="back">← Back</button>`}
        <span class="cw-spacer"></span>
        ${W.step < ST.review ? `<button class="btn primary" data-cw-act="next" data-k="${nx}">Next: ${esc(STEPS[nx])} →</button>` : `<button class="btn primary" data-cw-act="create">Create ${esc(W.name.trim() || 'character')}</button>`}</div>`;
    const back = dlg.querySelector('[data-cw-act="back"]');
    if (back) back.dataset.k = nextStep(W.step, -1, ch, d);
    const main = dlg.querySelector('.cw-main');
    if (main) main.scrollTop = scroll;
    if (focus) {
      const el = dlg.querySelector(`[data-cw="${CSS.escape(focus.k)}"]`);
      if (el) { el.focus(); try { if (focus.s !== null && focus.s !== undefined) el.setSelectionRange(focus.s, focus.e); } catch (err) { /* not a text box */ } }
    }
  }
  // Spells and Companion only for a class that has them by the starting level
  function shown(k, ch, d) {
    if (k === ST.spells) return casterLevels(d).length > 0;
    if (k === ST.comp) return !!compInfo();
    return true;
  }
  function nextStep(k, dir, ch, d) {
    let n = k + dir;
    while (n > 0 && n < ST.review && !shown(n, ch, d)) n += dir;
    return Math.max(0, Math.min(ST.review, n));
  }
  // A step counts as done when its main choice is made
  function done(k, ch, d) {
    if (!d) return false;
    switch (k) {
      case ST.name: return !!W.name.trim();
      case ST.race: return !!W.race && (!ch.race.flex || !!W.flex) && !!W.align;
      case ST.cls: return !!W.cls && !alignClash();
      case ST.abil: return W.method === 'pb' ? pbSpent() === +W.budget : W.method === 'roll' ? ABIL.every(a => W.assign[a] !== undefined && W.assign[a] !== '') : true;
      case ST.feats: return featSlots(ch).every(s => String(W.feats[s.key] || '').trim());
      case ST.skills: return d.skillRanks.used >= d.skillRanks.available && d.skillRanks.available > 0;
      case ST.spells: return spellProblems(d).length === 0;
      case ST.comp: { const ci = compInfo(); return !!ci && (!bondIsCompanion(ci) || !!(W.comp.kind && (W.comp.species || W.comp.kind === 'Eidolon'))); }
      case ST.gear: return !!W.cls && (W.gear.armor || W.gear.weapons.length || W.gear.kit) && gearCost() <= startingGold();
      case ST.details: return !!(W.age || W.height || W.background.some(Boolean));
      default: return false;
    }
  }

  function side(ch, d) {
    const { esc } = U();
    const cls = W.cls ? `${W.cls}${W.arch ? ` (${W.arch})` : ''} ${W.level}` : 'no class yet';
    const ab = ABIL.map(a => `<div class="cw-ab"><span class="muted small">${SHORT[a]}</span><strong>${d.abilities[a].score}</strong><span class="small">${sg(d.abilities[a].mod)}</span></div>`).join('');
    const left = d.skillRanks.available - d.skillRanks.used;
    const fs = featSlots(ch), fdone = fs.filter(s => String(W.feats[s.key] || '').trim()).length;
    return `<div class="cw-who"><strong>${esc(W.name.trim() || 'New character')}</strong><div class="small muted">${esc([W.race, cls, W.align].filter(Boolean).join(' · '))}</div></div>
      <div class="cw-abs">${ab}</div>
      <table class="mini cw-stats"><tbody>
        <tr><td class="l">Hit points</td><td><strong>${d.hp.max}</strong></td></tr>
        <tr><td class="l">AC</td><td>${d.ac.total} <span class="small muted">touch ${d.ac.touch}, flat ${d.ac.flat}</span></td></tr>
        <tr><td class="l">Fort / Ref / Will</td><td>${sg(d.saves.fort.total)} / ${sg(d.saves.ref.total)} / ${sg(d.saves.will.total)}</td></tr>
        <tr><td class="l">BAB · CMB · CMD</td><td>${sg(d.bab)} · ${sg(d.cmb)} · ${d.cmd}</td></tr>
        <tr><td class="l">Initiative</td><td>${sg(d.initiative.total)}</td></tr>
        <tr><td class="l">Speed</td><td>${d.speed.land} ft.</td></tr>
        <tr><td class="l">Skill ranks</td><td>${!W.cls ? '<span class="muted">pick a class</span>' : left === 0 ? '<span class="ok-text">all spent</span>' : left > 0 ? `${left} left` : `<span class="warn-text">${-left} over</span>`}</td></tr>
        <tr><td class="l">Feats</td><td>${fdone} of ${fs.length}</td></tr>
        <tr><td class="l">Traits</td><td>${pickedTraits().length} of ${traitSlots()}</td></tr>
        ${casterLevels(d).length ? `<tr><td class="l">Spells</td><td>${Object.values(W.spells).reduce((a, x) => a + x.length, 0)} chosen</td></tr>` : ''}
        <tr><td class="l">Money left</td><td>${moneyText(ch)}</td></tr>
      </tbody></table>
      ${W.method === 'pb' ? pbStatus() : ''}`;
  }
  const moneyText = ch => [['pp', ch.money.pp], ['gp', ch.money.gp], ['sp', ch.money.sp], ['cp', ch.money.cp]].filter(([k, v], i) => v || k === 'gp').map(([k, v]) => `${(+v || 0).toLocaleString()} ${k}`).join(' ');
  function pbSpent() { return ABIL.reduce((t, a) => t + (COST()[W.pb[a]] || 0), 0); }
  function pbStatus() {
    const left = W.budget - pbSpent();
    return `<p class="small" style="margin:6px 0 0">Point buy: ${left === 0 ? '<span class="ok-text">✓ all points spent</span>' : left > 0 ? `<strong>${left}</strong> of ${W.budget} left` : `<span class="warn-text">${-left} over ${W.budget}</span>`}</p>`;
  }

  // ----- Steps
  function stepName() {
    const { esc, M } = U();
    const SOURCES = U().SOURCES || [];
    const off = new Set(W.off);
    const all = SOURCES.flatMap(([, l]) => l.map(([k]) => k));
    const preset = (label, keep) => {
      const on = all.filter(k => keep(k));
      const same = all.every(k => on.includes(k) === !off.has(k));
      return `<button class="chip${same ? ' on' : ''}" data-cw-act="books" data-keep="${esc(on.join(' '))}" aria-pressed="${same}">${label}</button>`;
    };
    const books = SOURCES.map(([g, list]) => `<h4 class="cw-h4">${esc(g)}</h4><div class="source-grid">${list.map(([k, n]) => `<label class="inline small"><input type="checkbox" data-cw="book:${esc(k)}"${off.has(k) ? '' : ' checked'}> ${esc(n)}</label>`).join('')}</div>`).join('');
    return `<h3>Who are you making?</h3>
      <p class="small muted">This wizard builds a 1st-level character one step at a time. The numbers on the right are worked out by the sheet as you go. You can jump between steps with the tabs above, and change anything on the sheet afterwards.</p>
      <div class="fields">
        <label class="field">Character name<input type="text" data-cw="name" value="${esc(W.name)}" placeholder="e.g. Seoni" autocomplete="off"></label>
        <label class="field">Player<input type="text" data-cw="player" value="${esc(W.player)}" autocomplete="off"></label>
        <label class="field">Starting level<select data-cw="level">${Array.from({ length: 20 }, (_, k) => `<option value="${k + 1}"${W.level === k + 1 ? ' selected' : ''}>${ord(k + 1)}</option>`).join('')}</select></label>
      </div>
      ${W.level > 1 ? `<p class="small muted">Starting at ${ord(W.level)} level in one class: the steps give you every feat, ability increase, skill rank, favored class bonus and spell up to there, and gold by the Core Rulebook's wealth by level (${(window.PF_BUILD.WBL[W.level] || 0).toLocaleString()} gp). For more than one class, create the character at the level of your first class, then use <strong>Level up</strong>.</p>` : ''}
      <h3>Your game's rules</h3>
      <p class="small muted">Set these first: they decide which races, classes, archetypes, feats and traits the later steps offer, and how skills work. Ask your GM if you're not sure. They're on the Settings tab afterwards.</p>
      <div class="fields">
        <label class="field">Skill system<select data-cw="skillSystem">${M.SKILL_SYSTEMS.map(x => `<option${x === W.skillSystem ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <label class="field">Hit points<select data-cw="hpFormula">${M.HP_FORMULAS.map(f => `<option${f === W.hpFormula ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></label>
        <label class="field">XP track<select data-cw="xpTrack">${M.XP.tracks.map(f => `<option${f === W.xpTrack ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></label>
      </div>
      <p class="small muted">${esc(SKILL_HELP[W.skillSystem] || '')}</p>
      <p class="inline small"><label class="inline"><input type="checkbox" data-cw="minSkillRanks"${W.minSkillRanks ? ' checked' : ''}> Minimum 4 + Int skill ranks per level</label>
        <label class="inline"><input type="checkbox" data-cw="woundThresholds"${W.woundThresholds ? ' checked' : ''}> Unchained wound thresholds</label></p>
      <details class="cw-books"${W.booksOpen ? ' open' : ''}><summary><strong>Books</strong> <span class="small muted">${off.size ? `${all.length - off.size} of ${all.length} on` : 'all on'}</span></summary>
        <div class="chips" style="margin:6px 0">${preset('Core Rulebook only', k => k === 'CRB')}${preset('Paizo books', k => PAIZO.includes(k))}${preset('Everything', () => true)}</div>
        ${books}</details>
      <p class="small muted">Already have a character? Close this and use <strong>Import</strong> for a Google Sheets Autosheet (.xlsx), a Hero Lab portfolio (.por) or a saved .json file.</p>`;
  }

  function stepRace(ch) {
    const { esc, M } = U();
    const R = window.PF_RACES;
    if (!R.loaded()) { R.load().then(() => { if (W && W.step === ST.race) draw(); }); }
    const groups = R.groups(W.race);
    const opts = groups.map(([g, ns]) => `<optgroup label="${esc(g)}">${ns.map(n => `<option value="${esc(n)}"${n === W.race ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
    const hit = racePreset();
    let info = '';
    if (hit) {
      const p = hit.preset;
      const mods = Object.entries(p.abilityMods || {}).filter(([, v]) => v).map(([a, v]) => `${sg(v)} ${M.ABILITY_NAMES[a]}`);
      const flex = p.flex ? `<label class="field cw-flex">+2 to one ability score of your choice<select data-cw="flex"><option value="">— pick one —</option>${ABIL.map(a => `<option value="${a}"${W.flex === a ? ' selected' : ''}>${M.ABILITY_NAMES[a]}</option>`).join('')}</select></label>` : '';
      const traits = (p.features || []).map(f => `<li><strong>${esc(f[0])}</strong>: ${esc(f[1])}</li>`).concat((p.bonuses || []).filter(b => b.label).map(b => `<li><strong>${esc(b.label)}</strong>${b.text ? ': ' + esc(b.text) : b.target === 'skill' ? `: ${sg(+b.value)} ${esc(b.skill)}` : ''}</li>`));
      const seen = new Set();
      info = `<div class="cw-card">
        <p><strong>${esc(hit.name)}</strong>${p.source ? ` <span class="small muted">${esc(p.source)}</span>` : ''}: ${esc(p.size)}, speed ${p.speed} ft.${p.senses ? ', ' + esc(String(p.senses).replace(/\.$/, '')) + '.' : ''}
          ${mods.length ? `<br>Ability scores: ${esc(mods.join(', '))}.` : ''}${p.languages ? `<br>Languages: ${esc(p.languages)}.` : ''}</p>
        ${flex}
        ${traits.length ? `<ul class="small cw-list">${traits.filter(t => (seen.has(t) ? false : seen.add(t))).join('')}</ul>` : ''}</div>`;
    }
    // Alignment: any class's requirement shows on the Class step
    const al = ALIGNS.map(([c, l]) => `<label class="cw-al${W.align === c ? ' on' : ''}" title="${esc(l)}"><input type="radio" name="cw-al" data-cw="align" value="${c}"${W.align === c ? ' checked' : ''}> ${c}</label>`).join('');
    const req = window.PF_BUILD.CLASS_ALIGN[W.cls];
    return `<h3>Race</h3>
      <label class="field">Race<select data-cw="race"><option value="">— choose a race —</option>${opts}</select></label>
      ${R.loaded() ? '' : '<p class="small muted">Loading more races…</p>'}
      ${info || '<p class="small muted">The core races come first, then the Advanced Race Guide races (switch books on or off on the Settings tab).</p>'}
      <h3>Alignment and faith</h3>
      <div class="cw-align" role="radiogroup" aria-label="Alignment">${al}</div>
      ${alignClash() ? `<p class="small warn-text">⚠ A ${esc(W.cls)} must be ${esc(req[1])}.</p>` : '<p class="small muted">Some classes need a particular alignment (a paladin is lawful good, a monk lawful, a barbarian not lawful, a druid partly neutral): the Class step tells you.</p>'}
      <label class="field">Deity <span class="muted small">(optional: clerics, warpriests, inquisitors and paladins serve one, and faith traits often name one)</span><input type="text" data-cw="deity" value="${esc(W.deity)}" autocomplete="off"></label>
      ${altSection(ch)}
      ${traitsSection(ch)}`;
  }
  function altSection(ch) {
    const { esc, M } = U();
    if (!W.race) return '';
    if (!RO) return '<h3>Alternate racial traits</h3><p class="small muted">Loading…</p>';
    const alts = raceOpts().alt;
    if (!alts.length) return '';
    const rows = alts.map(a => {
      const on = W.alt.includes(a.n), clash = !on && altClash(a, W.alt);
      return `<li class="${on ? 'on' : ''}"><label class="inline"><input type="checkbox" data-cw="alt:${esc(a.n)}"${on ? ' checked' : ''}${clash ? ' disabled' : ''}> <strong>${esc(a.n)}</strong></label>
        ${a.r ? `<span class="small muted">replaces ${esc(a.r.join(', '))}</span>` : a.m ? `<span class="small muted">changes ${esc(a.m.join(', '))}</span>` : ''}${clash ? `<span class="small warn-text">already replaced by ${esc(clash.n)}</span>` : ''}
        <div class="small muted">${esc(a.d)}</div>
        ${on && /^dual talent$/i.test(a.n) ? `<div class="inline small">+2 to <select data-cw="dual:0">${['', ...ABIL].map(x => `<option value="${x}"${W.dual[0] === x ? ' selected' : ''}>${x ? M.ABILITY_NAMES[x] : '—'}</option>`).join('')}</select> and <select data-cw="dual:1">${['', ...ABIL].map(x => `<option value="${x}"${W.dual[1] === x ? ' selected' : ''}>${x ? M.ABILITY_NAMES[x] : '—'}</option>`).join('')}</select></div>` : ''}</li>`;
    }).join('');
    return `<details class="cw-books"${W.alt.length || W.altOpen ? ' open' : ''}><summary><strong>Alternate racial traits</strong> <span class="small muted">${W.alt.length ? `${W.alt.length} chosen` : `${alts.length} for ${esc(W.race)}: trade a standard racial trait for another (Advanced Race Guide)`}</span></summary>
      <ul class="cw-tlist cw-alts">${rows}</ul></details>`;
  }
  function alignClash() { const req = window.PF_BUILD.CLASS_ALIGN[W.cls]; return !!(req && W.align && !req[0].includes(W.align)); }

  // ----- Traits: two (three with a drawback), each explained: the choice it asks for, the class skill and bonuses it
  // gives, starting money or a language; then a browser to find them
  function describeBonus(b) {
    const { M, esc } = U();
    if (b.target === 'note') return esc(b.text || '');
    const tl = b.target === 'skill' ? skillLabel(b.skill || '') : b.target === 'weapon' ? `attacks with ${b.weapon || 'a chosen weapon'}` : ((M.BONUS_TARGETS.find(x => x.v === b.target) || {}).l || b.target);
    const val = /^-?\d+$/.test(String(b.value)) ? sg(+b.value) : esc(String(b.value));
    return `${val} ${b.type === 'Trait' ? 'trait bonus' : 'bonus'} on ${esc(tl)}${b.situational ? ` <span class="muted">(only ${esc(String(b.text || 'sometimes').replace(/^.*?\b(against|when|while|to|on)\b/i, '$1'))}: a switch on the Play tab)</span>` : ''}`;
  }
  function traitCard(t, k, ch) {
    const { esc } = U();
    const TB = window.PF_TRAITBOOK;
    const rm = `<button class="icon-btn" data-cw-act="trait-remove" data-k="${k}" aria-label="Remove ${esc(t.n)}">✕</button>`;
    if (!t.it) return `<div class="cw-card cw-trait"><div class="inline"><strong>${esc(t.n)}</strong><span class="small muted">not in the rules data: added as typed, with no bonuses</span><span class="cw-spacer"></span>${rm}</div></div>`;
    const info = t.info, why = TB && TB.blocked ? TB.blocked(t.it) : '';
    const cat = (TB && TB.FILTERS ? '' : '') + String(t.it.t || '').replace(/^racial /, 'race: ');
    const fx = [];
    if (info.options.length) {
      const lab = info.pickBonus ? 'Your skill' : 'Class skill of your choice';
      fx.push(`<label class="inline">${lab}: <select data-cw="tpick:${k}" aria-label="${esc(t.n)}: ${lab}"><option value="">— choose —</option>${info.options.map(s => `<option value="${esc(s)}"${t.pick === s ? ' selected' : ''}>${esc(skillLabel(s))}</option>`).join('')}</select></label>`);
    } else if (info.ask) {
      fx.push(`<label class="field">Your choice <span class="small muted">(${esc(info.ask.trim())})</span><input type="text" data-cw="tpick:${k}" value="${esc(t.pick)}" autocomplete="off"></label>`);
    }
    const cs = info.cs.concat(info.csPick && t.pick && info.options.includes(t.pick) ? [t.pick] : []);
    if (cs.length) fx.push(`<span class="ok-text">✓</span> Class skill: ${cs.map(s => esc(skillLabel(s))).join(', ')}${cs.includes('Perform:') ? ' (all Perform skills)' : ''}`);
    else if (info.csPick) fx.push('<span class="muted">Choose a skill above: it becomes a class skill.</span>');
    const skills = ((window.PF_DATA.skillLists || {})['Standard Skills'] || []).filter(s => !/:$/.test(s));
    const row = traitRow(t, skills, W.cls ? U().E.classSlug(W.cls) : undefined);
    for (const b of row.bonuses) fx.push(describeBonus(b));
    if (info.gold) fx.push(`Starting money: <strong>${info.gold} gp</strong>${info.gold > classGold() ? ' (more than your class gives, so it\'s used)' : ''}`);
    if (info.lang) fx.push('Languages: see its text; add the language on the Gold & details step.');
    if (!fx.length) fx.push('<span class="muted">Nothing the sheet works out: its effect is in its rules text, which goes on your sheet.</span>');
    return `<div class="cw-card cw-trait${why ? ' warn' : ''}"><div class="inline"><strong>${esc(t.it.n)}</strong><span class="tag">${esc(cat)}</span><span class="small muted">${esc(t.it.s || '')}</span><span class="cw-spacer"></span>${rm}</div>
      ${why ? `<p class="small warn-text">⚠ ${esc(why)}</p>` : ''}
      <ul class="small cw-list cw-fx">${fx.map(x => `<li>${x}</li>`).join('')}</ul>
      <details class="small"><summary>Rules text</summary><p>${esc(t.it.d)}</p></details></div>`;
  }
  function traitsSection(ch) {
    const { esc } = U();
    const sp = S(), TB = window.PF_TRAITBOOK;
    if (sp && !sp.loaded('traits')) { sp.ensure(['traits']).then(() => { if (W && W.step === ST.race) draw(); }); return '<h3>Traits</h3><p class="small muted">Loading traits…</p>'; }
    const n = traitSlots();
    const slots = Array.from({ length: n }, (_, k) => {
      const t = pickedTraits().find(x => x.k === k);
      return t ? traitCard(t, k, ch) : `<div class="cw-card cw-empty small muted">Trait ${k + 1}: pick one from the list below.</div>`;
    }).join('');
    const drawback = `<label class="inline small"><input type="checkbox" data-cw="drawback"${W.drawback ? ' checked' : ''}> My GM allows a drawback (Ultimate Campaign): it gives a third trait</label>
      ${W.drawback ? `<label class="field">Drawback<input type="text" data-cw="drawbackText" value="${esc(W.drawbackText)}" placeholder="e.g. Paranoid: -2 on Diplomacy checks…" autocomplete="off"></label>` : ''}`;
    // The browser
    const F = k => (TB && TB.FILTERS || []).find(x => x.k === k);
    const fcat = F('cat'), ftopic = F('topic'), fcan = F('can');
    const words = String(W.tq || '').toLowerCase().split(/\s+/).filter(Boolean);
    const full = pickedTraits().length >= n;
    const list = sp.list('traits').filter(it => U().srdOn(it))
      .filter(it => !words.length || words.every(w => (it.n + ' ' + it.t + ' ' + it.d).toLowerCase().includes(w)))
      .filter(it => !W.tcat || !fcat || fcat.t(it, W.tcat))
      .filter(it => !W.ttopic || !ftopic || ftopic.t(it, W.ttopic))
      .filter(it => W.tcan !== 'yes' || !fcan || fcan.t(it, 'yes'))
      .sort((a, b) => a.n.localeCompare(b.n));
    const rows = list.slice(0, W.tlimit).map(it => {
      const why = TB && TB.blocked ? TB.blocked(it) : '', taken = W.traits.some(t => t.n === it.n);
      const info = traitInfo(it);
      const hint = [info.cs.length ? `class skill: ${info.cs.map(skillLabel).join(', ')}` : info.csPick ? 'a class skill of your choice' : '', info.gold ? `${info.gold} gp` : ''].filter(Boolean).join(' · ');
      return `<li><div class="inline"><strong>${esc(it.n)}</strong><span class="tag">${esc(String(it.t || '').replace(/^racial /, 'race: '))}</span>${hint ? `<span class="small ok-text">${esc(hint)}</span>` : ''}<span class="cw-spacer"></span>
        ${taken ? '<span class="small muted">taken</span>' : `<button class="btn small" data-cw-act="trait-take" data-n="${esc(it.n)}"${full ? ' disabled title="Both trait slots are used: remove one first"' : why ? ` title="${esc(why)}"` : ''}>+ Take</button>`}</div>
        ${why ? `<div class="small warn-text">⚠ ${esc(why)}</div>` : ''}<div class="small muted">${esc(String(it.d).slice(0, 170))}${String(it.d).length > 170 ? '…' : ''}</div></li>`;
    }).join('');
    const sel = (key, f, blank) => f ? `<select data-cw="${key}" aria-label="${esc(f.l)}"><option value="">${blank}</option>${f.o.map(([v, l]) => `<option value="${esc(v)}"${W[key] === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>` : '';
    return `<h3>Traits</h3>
      <p class="small muted">Most games start with two traits from different categories (ask your GM). Race traits are for your race only, faith traits usually tie to your deity, and campaign traits come from your GM's adventure. A trait's class skill and bonuses count in the numbers right away.</p>
      ${slots}${drawback}
      <div class="cw-tfind">
        <div class="inline cw-tfilters"><input type="search" data-cw="tq" value="${esc(W.tq)}" placeholder="Search traits: initiative, Perception, gold…" aria-label="Search traits" autocomplete="off">
          ${sel('tcat', fcat, 'Any category')}${sel('ttopic', ftopic, 'Does anything')}
          <select data-cw="tcan" aria-label="Which traits"><option value="yes"${W.tcan === 'yes' ? ' selected' : ''}>Ones I can take</option><option value=""${W.tcan !== 'yes' ? ' selected' : ''}>All traits</option></select></div>
        <p class="small muted" style="margin:4px 0">${list.length} trait${list.length === 1 ? '' : 's'}</p>
        <ul class="cw-tlist">${rows}</ul>
        ${list.length > W.tlimit ? `<button class="btn small ghost" data-cw-act="trait-more">Show more (${list.length - W.tlimit} left)</button>` : ''}
      </div>`;
  }

  function stepClass(ch, d) {
    const { esc, classOptions } = U();
    const sp = S();
    if (sp && !(sp.loaded('classes') && sp.loaded('archetypes') && sp.loaded('choices'))) sp.ensure(['classes', 'archetypes', 'choices']).then(() => { if (W && W.step === ST.cls) draw(); });
    const opts = classOptions().filter(o => !/prestige|monstrous/i.test(o.g || ''));
    let g = null;
    const sel = opts.map(o => { let h = ''; if (o.g !== g) { h += (g !== null ? '</optgroup>' : '') + `<optgroup label="${esc(o.g || '')}">`; g = o.g; } return h + `<option value="${esc(o.v)}"${o.v === W.cls ? ' selected' : ''}>${esc(o.l)}</option>`; }).join('') + (g !== null ? '</optgroup>' : '');
    const cd = classData(ch);
    let info = '';
    if (cd) {
      const good = k => /good/i.test(cd[k]) ? 'good' : 'poor';
      const bab = +cd.bab === 1 ? 'full' : +cd.bab >= 0.75 ? '¾' : '½';
      const cls1 = d.skills.concat(d.specialty || []).filter(s => s.fromClass).map(s => s.label || s.name);
      const cf = sp && sp.loaded('classes') ? sp.classFeatures(W.cls, 1) : null;
      const at1 = cf ? cf.features.filter(f => f.level === 1).map(f => f.name) : [];
      info = `<div class="cw-card"><p>d${cd.hd} hit die, ${bab} base attack bonus, ${good('fort')} Fortitude, ${good('ref')} Reflex, ${good('will')} Will, ${cd.skills} + Int skill ranks per level.
        ${cd.perDay ? `Casts spells with ${esc(cd.stat)}.` : ''}${GOLD[baseClass(W.cls)] ? ` Starting gold ${GOLD[baseClass(W.cls)]}d6 × 10 gp.` : ''}</p>
        ${at1.length ? `<p class="small"><strong>1st level:</strong> ${at1.map(esc).join(', ')}.</p>` : ''}
        ${cls1.length ? `<p class="small muted"><strong>Class skills:</strong> ${cls1.map(s => esc(String(s).replace(/:$/, ''))).join(', ')}.</p>` : ''}</div>`;
    }
    // Archetype
    let arch = '';
    if (W.cls && sp && sp.loaded('archetypes')) {
      const list = sp.archetypesFor(W.cls).filter(x => U().srdOn(x));
      if (list.length) {
        const A = W.arch ? sp.archetype(W.cls, W.arch) : null;
        const rep = A ? [...new Set(A.a.flatMap(x => x.r))].filter(Boolean) : [];
        arch = `<label class="field">Archetype <span class="muted small">(optional)</span><select data-cw="arch"><option value="">— none —</option>${list.map(x => `<option value="${esc(x.n)}"${x.n === W.arch ? ' selected' : ''}>${esc(x.n)} (${esc(x.s)})</option>`).join('')}</select></label>
          ${A ? `<p class="small">${A.d ? esc(String(A.d).slice(0, 320)) + (String(A.d).length > 320 ? '…' : '') : ''}${rep.length ? ` <span class="muted">Replaces: ${esc(rep.join(', '))}.</span>` : ''}</p>` : ''}`;
      }
    }
    // Domains, bloodline, school, mystery, patron, order…
    let choices = '';
    if (W.cls && sp && sp.loaded('choices')) {
      const groups = new Map();
      for (const x of sp.choicesFor(W.cls)) {
        if (x.k !== 'path' || x.g === 'Subdomain' || !U().srdOn(x)) continue;
        if (!groups.has(x.g)) groups.set(x.g, []);
        groups.get(x.g).push(x);
      }
      for (const [grp, xs] of groups) {
        const n = (grp === 'Domain' && /^cleric/i.test(W.cls)) || grp === 'Blessing' ? 2 : 1;
        const picked = (W.choices[grp] || []).slice(0, n);
        const sels = Array.from({ length: n }, (_, k) => `<select data-cw="choice:${esc(grp)}:${k}" aria-label="${esc(grp)} ${k + 1}"><option value="">— ${esc(grp.toLowerCase())} —</option>${xs.filter(x => x.n === picked[k] || !picked.includes(x.n)).map(x => `<option value="${esc(x.n)}"${x.n === picked[k] ? ' selected' : ''}>${esc(x.n)}</option>`).join('')}</select>`).join('');
        const desc = picked.filter(Boolean).map(p => { const x = xs.find(y => y.n === p); return x && x.d ? `<li><strong>${esc(x.n)}</strong>: ${esc(String(x.d).slice(0, 220))}${String(x.d).length > 220 ? '…' : ''}</li>` : ''; }).join('');
        choices += `<div class="field"><span>${esc(grp)}${n > 1 ? ` <span class="muted small">(pick ${n})</span>` : ''}</span><div class="inline">${sels}</div></div>${desc ? `<ul class="small cw-list">${desc}</ul>` : ''}`;
      }
      if (/^inquisitor/i.test(W.cls) && groups.size > 1) choices = `<p class="small muted">An inquisitor picks a domain or an inquisition, not both.</p>${choices}`;
      if (/^druid/i.test(W.cls) && groups.size) choices = `<p class="small muted">Nature bond: a domain or an animal companion (add a companion on the Companion tab).</p>${choices}`;
    }
    // Alignment was chosen with the race: say when the class doesn't allow it
    const req = window.PF_BUILD.CLASS_ALIGN[W.cls];
    const alNote = alignClash() ? `<div class="cw-card warn small"><span class="warn-text">⚠ A ${esc(W.cls)} must be ${esc(req[1])}; you picked ${esc(W.align)}.</span> <button class="btn small ghost" data-cw-act="go" data-k="${ST.race}">Change alignment</button></div>`
      : req ? `<p class="small muted">A ${esc(W.cls)} must be ${esc(req[1])}${W.align ? `: ${esc(W.align)} is fine` : ''}.</p>` : '';
    const deityNote = W.cls && /^(cleric|warpriest|inquisitor)/i.test(W.cls) && !W.deity.trim() ? `<p class="small muted">A ${esc(W.cls)} serves a deity: add one on the Race & background step.</p>` : '';
    const racial = raceOpts().fcb.filter(f => baseClass(W.cls).toLowerCase() === f.c.toLowerCase());
    const per = W.level > 1 ? ' each level' : '';
    const fcb = [['hp', `+1 hit point${per}`], ['skills', `+1 skill rank${per}`]].concat(W.level > 1 ? [['split', 'Some of each']] : [], racial.length ? [['racial', `${W.race} option`]] : [], [['none', 'None for now']])
      .map(([v, l]) => `<label class="inline"><input type="radio" name="cw-fcb" data-cw="fcb" value="${v}"${W.fcb === v ? ' checked' : ''}> ${esc(l)}</label>`).join('')
      + (W.fcb === 'split' ? ` <label class="inline small"><input type="number" class="n" min="0" max="${W.level}" data-cw="fcbHp" value="${W.fcbHp}"> levels for hit points, ${W.level - Math.max(0, Math.min(W.level, +W.fcbHp || 0))} for skill ranks</label>` : '')
      + (W.fcb === 'racial' && racial.length ? `<div>${racial.map(f => `<label class="inline small"><input type="radio" name="cw-fcbt" data-cw="fcbText" value="${esc(f.d)}"${W.fcbText === f.d ? ' checked' : ''}> ${esc(f.d)}</label>`).join('<br>')}</div><p class="small muted">The sheet notes it; adjust the numbers it changes yourself.</p>` : '');
    const multi = (ch.racialFeatures || []).some(f => /^multitalented$/i.test(f.name)) ? `<label class="field">Second favored class <span class="muted small">(half-elf Multitalented)</span><select data-cw="fav2"><option value="">— choose —</option>${opts.filter(o => o.v !== W.cls).map(o => `<option${o.v === W.fav2 ? ' selected' : ''}>${esc(o.v)}</option>`).join('')}</select></label>` : '';
    return `<h3>Class</h3>
      <label class="field">Class<select data-cw="cls"><option value="">— choose a class —</option>${sel}</select></label>
      ${alNote}${deityNote}${info}${arch}${choices}
      ${W.cls ? `<div class="field"><span>Favored class bonus <span class="muted small">(${esc(W.cls)} is your favored class)</span></span><div class="inline cw-wrap">${fcb}</div></div>${multi}` : ''}
      ${W.level > 1 && W.cls ? `<p class="small muted">Talents, powers, exploits and other picks after 1st level are on your Getting started list: choose them on the Character tab's Classes card.</p>` : ''}`;
  }

  function stepAbilities(ch, d) {
    const { esc, M } = U();
    const key = (KEY[baseClass(W.cls)] || '').split(' ').filter(Boolean);
    const race = a => d.abilities[a].race;
    const method = [['pb', 'Point buy'], ['roll', 'Roll 4d6'], ['manual', 'Enter scores']].map(([v, l]) => `<button class="chip${W.method === v ? ' on' : ''}" data-cw-act="method" data-v="${v}" aria-pressed="${W.method === v}">${l}</button>`).join('');
    const final = a => `<td><strong>${d.abilities[a].score}</strong></td><td>${sg(d.abilities[a].mod)}</td>`;
    const raceCell = a => `<td>${race(a) ? sg(race(a)) : ''}</td>`;
    const name = a => `<td class="l">${M.ABILITY_NAMES[a]}${key.includes(a) ? ` <span class="tag" title="${esc(W.cls)} leans on ${M.ABILITY_NAMES[a]}">${key.indexOf(a) === 0 ? 'key' : 'useful'}</span>` : ''}</td>`;
    let table = '', tools = '';
    if (W.method === 'pb') {
      const budgets = window.PF_BUILD.BUDGETS || [{ v: 10 }, { v: 15 }, { v: 20 }, { v: 25 }];
      tools = `<label class="field" style="max-width:18em">Budget<select data-cw="budget">${budgets.map(b => `<option value="${b.v}"${+W.budget === b.v ? ' selected' : ''}>${esc(b.l || b.v + ' points')}</option>`).join('')}</select></label>
        ${key.length ? `<button class="btn small" data-cw-act="pb-suggest" title="A common spread for a ${esc(W.cls)} with this budget">Suggest for ${esc(W.cls)}</button>` : ''} <button class="btn small ghost" data-cw-act="pb-reset">All 10s</button>`;
      table = ABIL.map(a => `<tr>${name(a)}<td class="cw-pb"><button class="icon-btn" data-cw-act="pb" data-a="${a}" data-v="-1" aria-label="Lower ${M.ABILITY_NAMES[a]}"${W.pb[a] <= 7 ? ' disabled' : ''}>−</button><span>${W.pb[a]}</span><button class="icon-btn" data-cw-act="pb" data-a="${a}" data-v="1" aria-label="Raise ${M.ABILITY_NAMES[a]}"${W.pb[a] >= 18 ? ' disabled' : ''}>+</button></td><td>${COST()[W.pb[a]]}</td>${raceCell(a)}${final(a)}</tr>`).join('');
      table = `<table class="cw-abtable"><thead><tr><th class="l">Ability</th><th>Base</th><th>Cost</th><th>Race</th><th>Score</th><th>Mod</th></tr></thead><tbody>${table}</tbody></table>${pbStatus()}`;
    } else if (W.method === 'roll') {
      const pool = W.rolls.map((r, i) => `<span class="chip${Object.values(W.assign).map(String).includes(String(i)) ? ' on' : ''}" title="${r.dice.join(', ')}: drop the lowest">${r.v}</span>`).join('');
      tools = `<div class="inline"><button class="btn small" data-cw-act="roll">${W.rolls.length ? 'Roll again' : 'Roll six scores'}</button>${W.rolls.length ? `<span class="small">Rolled: ${pool}</span><button class="btn small ghost" data-cw-act="auto-assign" title="Highest roll to the ${esc(W.cls || 'class')}'s key ability, and so on">Auto-assign</button>` : ''}</div>
        <p class="small muted">4d6 for each score, dropping the lowest die. Then put each roll on an ability.</p>`;
      if (W.rolls.length) {
        const used = a => Object.entries(W.assign).filter(([b, v]) => b !== a && v !== '' && v !== undefined).map(([, v]) => String(v));
        table = ABIL.map(a => `<tr>${name(a)}<td><select data-cw="assign:${a}" aria-label="Roll for ${M.ABILITY_NAMES[a]}"><option value="">—</option>${W.rolls.map((r, i) => used(a).includes(String(i)) ? '' : `<option value="${i}"${String(W.assign[a]) === String(i) ? ' selected' : ''}>${r.v}</option>`).join('')}</select></td>${raceCell(a)}${final(a)}</tr>`).join('');
        table = `<table class="cw-abtable"><thead><tr><th class="l">Ability</th><th>Roll</th><th>Race</th><th>Score</th><th>Mod</th></tr></thead><tbody>${table}</tbody></table>`;
      }
    } else {
      tools = '<p class="small muted">Type the scores your group agreed on (a standard array, rolled at the table…), before racial modifiers.</p>';
      table = ABIL.map(a => `<tr>${name(a)}<td><input type="number" class="n" min="1" max="30" data-cw="manual:${a}" value="${W.manual[a]}" aria-label="${M.ABILITY_NAMES[a]}"></td>${raceCell(a)}${final(a)}</tr>`).join('');
      table = `<table class="cw-abtable"><thead><tr><th class="l">Ability</th><th>Base</th><th>Race</th><th>Score</th><th>Mod</th></tr></thead><tbody>${table}</tbody></table>`;
    }
    const boosts = BOOST_LEVELS.filter(x => x <= W.level).map(lv => `<label class="field">${ord(lv)} level<select data-cw="boost:${lv}"><option value="">— +1 to —</option>${ABIL.map(a => `<option value="${a}"${W.boosts[lv] === a ? ' selected' : ''}>${M.ABILITY_NAMES[a]}</option>`).join('')}</select></label>`).join('');
    return `<h3>Ability scores</h3><div class="chips">${method}</div>${tools}${table}
      ${boosts ? `<h3>Ability increases</h3><p class="small muted">+1 to one score at 4th level and every 4 levels after. The table above shows your scores with them.</p><div class="fields">${boosts}</div>` : ''}
      ${key.length ? `<p class="small muted">A ${esc(W.cls)} leans on ${key.map(a => M.ABILITY_NAMES[a]).join(', then ')}.</p>` : ''}`;
  }
  // A usual point-buy spread: the key ability high, the next two decent, the rest at 10 or a little lower
  function suggestPb() {
    const key = (KEY[baseClass(W.cls)] || '').split(' ').filter(Boolean);
    if (!key.length) return;
    // Each plan spends the whole budget on the three scores the class leans on
    const plans = { 10: [15, 12, 11], 15: [16, 14, 10], 20: [17, 14, 12], 25: [18, 14, 13] };
    const plan = plans[W.budget] || plans[15];
    const pb = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
    key.forEach((a, k) => { pb[a] = plan[k] || 10; });
    let spent = ABIL.reduce((t, a) => t + COST()[pb[a]], 0);
    // Make up the difference on the scores the class doesn't need: drop them to 8 or 9 to pay, or raise the third key score
    const rest = ABIL.filter(a => !key.includes(a)).sort((x, y) => ['cha', 'int', 'str', 'wis', 'dex', 'con'].indexOf(x) - ['cha', 'int', 'str', 'wis', 'dex', 'con'].indexOf(y));
    for (const a of rest) { if (spent <= W.budget) break; pb[a] = 8; spent = ABIL.reduce((t, b) => t + COST()[pb[b]], 0); }
    while (spent < W.budget) {
      const a = key.slice().reverse().find(b => pb[b] < 18 && COST()[pb[b] + 1] - COST()[pb[b]] <= W.budget - spent) || rest.slice().reverse().find(b => pb[b] < 14 && COST()[pb[b] + 1] - COST()[pb[b]] <= W.budget - spent);
      if (!a) break;
      pb[a]++; spent = ABIL.reduce((t, b) => t + COST()[pb[b]], 0);
    }
    W.pb = pb;
  }

  function stepSkills(ch, d) {
    const { esc } = U();
    const r = d.skillRanks, left = r.available - r.used;
    const row = (s, ctl, label) => `<tr class="${s.ranks ? 'on' : ''}"><td class="cw-ck">${ctl}</td><td class="l">${label}${s.isClass ? ` <span class="tag" title="Class skill: +3 once it has a rank${s.fromClass ? '' : ' (from a trait)'}">${s.fromClass ? 'class' : 'class: trait'}</span>` : ''}${s.background ? ' <span class="tag" title="A background skill: background ranks can go here">background</span>' : ''}${s.trained && !s.ranks ? ' <span class="small muted" title="Can\'t be used without a rank">trained only</span>' : ''}</td><td class="small muted">${esc(s.ability)}</td><td>${s.total === null ? '—' : sg(s.total)}</td></tr>`;
    const shown = s => !W.classOnly || s.isClass || s.ranks;
    // One rank each at 1st level (a tick box); up to your level in each after that (a number)
    const ctl = (key, s) => W.level === 1 ? `<input type="checkbox" data-cw="${key}"${s.ranks ? ' checked' : ''} aria-label="A rank in ${esc(s.name)}">`
      : `<input type="number" class="n" min="0" max="${W.level}" data-cw="${key}" value="${s.ranks || 0}" aria-label="Ranks in ${esc(s.name)}">`;
    const main = d.skills.filter(shown).map(s => row(s, ctl(`skill:${s.name}`, s), esc(s.label || s.name))).join('');
    const spec = (d.specialty || []).map((s, k) => (shown(s) ? row(s, ctl(`spec:${k}`, s),
      `${esc(s.name)} <input type="text" class="cw-spec" data-cw="specd:${k}" value="${esc(W.spec[k].detail)}" placeholder="which?" aria-label="${esc(s.name)} what">`) : '')).join('');
    const bgLeft = r.background ? r.bgAvailable - r.bgUsed : 0;
    const bg = r.background ? `<p>Background skills (<span class="tag">background</span>): <strong>${r.bgAvailable}</strong> more ranks for those only: ${bgLeft > 0 ? `<strong>${bgLeft}</strong> left` : '<span class="ok-text">✓ all spent</span>'}. Background ranks beyond these come out of your ${r.available} adventuring ranks.</p>` : '';
    return `<h3>Skills</h3>
      <p>You have <strong>${r.available}</strong> ${r.background ? 'adventuring ' : ''}skill rank${r.available === 1 ? '' : 's'}${W.level === 1 ? ' at 1st level' : ` by ${ord(W.level)} level`}: ${left === 0 ? '<span class="ok-text">✓ all spent</span>' : left > 0 ? `<strong>${left}</strong> left` : `<span class="warn-text">${-left} too many</span>`}.${r.background ? '' : ''}
      ${bg}
        <span class="small muted">${W.level === 1 ? 'At 1st level a skill can have one rank.' : `A skill can have up to ${W.level} ranks (your level).`} A class skill gets +3 once it has a rank.</span></p>
      <label class="inline small"><input type="checkbox" data-cw="classOnly"${W.classOnly ? ' checked' : ''}> Class skills only</label>
      <div class="scroll-x"><table class="cw-skills"><thead><tr><th></th><th class="l">Skill</th><th>Ability</th><th>Bonus</th></tr></thead>
        <tbody>${main}${spec}</tbody></table></div>`;
  }

  // Feats you could take: a list made once per draft (prerequisites are checked against the draft)
  function featOptions(ch, d) {
    const sp = S();
    if (!sp || !sp.loaded('feats')) return null;
    const sig = JSON.stringify([ch.race, ch.classes[0], ch.abilities, ch.skills, ch.specialty, ch.feats.map(f => f.name)]);
    if (featCache && featCache.sig === sig) return featCache.list;
    const { featPrereqs, srdOn } = U();
    const list = withDraft(ch, d, () => sp.list('feats').filter(x => srdOn(x) && !/mythic|monster/i.test(x.t || '')).map(x => {
      const p = featPrereqs(x);
      return { n: x.n, t: x.t || '', ok: !p.unmet.length };
    }));
    featCache = { sig, list };
    return list;
  }
  function stepFeats(ch, d) {
    const { esc, featPrereqs } = U();
    const sp = S();
    if (sp && !(sp.loaded('feats') && sp.loaded('classes'))) sp.ensure(['feats', 'classes']).then(() => { if (W && W.step === ST.feats) draw(); });
    const opts = featOptions(ch, d);
    const show = opts ? opts.filter(x => W.allFeats || x.ok) : [];
    const dl = `<datalist id="cw-feats">${show.map(x => `<option value="${esc(x.n)}">${esc(x.t)}</option>`).join('')}</datalist>`;
    const skillNames = d.skills.map(s => s.name.replace(/^Kn\. (\w+)/, (m, w) => `Knowledge (${w.toLowerCase()})`));
    const slots = featSlots(ch).map(s => {
      const v = String(W.feats[s.key] || '');
      if (s.skill) {
        return `<div class="cw-feat"><label class="field">${esc(s.label)}<select data-cw="feat:${s.key}"><option value="">— a skill —</option>${skillNames.map(n => `<option value="${esc(n)}"${n === v ? ' selected' : ''}>Skill Focus (${esc(n)})</option>`).join('')}</select></label></div>`;
      }
      const it = v && sp && sp.loaded('feats') ? sp.find('feats', v) : null;
      let status = '';
      if (v && !it) status = '<span class="small muted">Not in the rules data: it\'s added as typed.</span>';
      if (it) {
        // Check it against the draft without this feat in it
        const others = JSON.parse(JSON.stringify(ch));
        others.feats = others.feats.filter(f => f.name !== it.n);
        let od = d;
        try { od = U().E.compute(others); } catch (e) { /* use the draft's */ }
        const p = withDraft(others, od, () => featPrereqs(it));
        status = `${p.unmet.length ? `<span class="warn-text small">⚠ needs ${esc(p.unmet.join('; '))}</span>` : it.p ? '<span class="ok-text small">✓ you qualify</span>' : '<span class="ok-text small">✓ no prerequisites</span>'}
          <span class="small muted">${esc(it.t || '')}</span>
          <div class="small">${esc(it.d || '')}</div>${it.p ? `<div class="small muted">Prerequisites: ${esc(it.p)}</div>` : ''}`;
      }
      return `<div class="cw-feat"><label class="field">${esc(s.label)}<input type="text" data-cw="feat:${s.key}" list="cw-feats" value="${esc(v)}" placeholder="Type a feat or pick from the list" autocomplete="off"></label>${status}</div>`;
    }).join('');
    return `<h3>Feats</h3>
      <p class="small muted">The list shows the feats you qualify for with your race, class, scores and traits.
        <label class="inline"><input type="checkbox" data-cw="allFeats"${W.allFeats ? ' checked' : ''}> Show all feats</label>
        ${opts ? '' : ' Loading feats…'} Feats come before skills because many add to skills (Skill Focus, Alertness…); a feat that needs skill ranks is checked again on the Review step. After you create the character, the <strong>Feat Finder</strong> on the Feats tab searches them all by what they do.</p>
      ${slots}${dl}`;
  }

  // ----- Spells: what a caster knows or keeps in a spellbook at the starting level
  // { mode: 'known' (spontaneous, a count), 'book' (spellbook, witch familiar, formula book), 'prepared' (knows the whole list) }
  function spellMode(d) {
    const data = d.spells && d.spells.data;
    if (!data) return 'none';
    if (data.known === 'Spellbook' || /^witch|^occultist/i.test(W.cls)) return 'book';
    if (data.known && data.known !== 'Divine') return 'known';
    return 'prepared';
  }
  // How many spells of a level the step asks for (null: no set number)
  function spellTarget(d, l) {
    const mode = spellMode(d), intMod = d.abilities.int.mod;
    if (mode === 'known') return typeof l.known === 'number' ? l.known : null;
    if (mode === 'book') {
      if (l.level === 0) return null;   // every cantrip
      if (/^alchemist|^investigator/i.test(W.cls)) return l.level === 1 ? 2 + intMod : null;
      return l.level === 1 ? 3 + intMod + (W.level > 1 ? 0 : 0) : null;
    }
    return null;
  }
  function classSpells(L) {
    const sp = S();
    if (!sp || !sp.loaded('spells')) return [];
    const has = sp.hasSpellList(W.cls);
    return sp.list('spells').filter(x => U().srdOn(x) && (has ? sp.spellLevel(x, W.cls) === L : false)).sort((a, b) => a.n.localeCompare(b.n));
  }
  function spellProblems(d) {
    const out = [];
    for (const l of casterLevels(d)) {
      const want = spellTarget(d, l), have = (W.spells[l.level] || []).length;
      if (want !== null && have < want) out.push(`${want - have} ${l.level ? ord(l.level) + '-level' : '0-level'} spell${want - have === 1 ? '' : 's'} to choose`);
    }
    return out;
  }
  function stepSpells(ch, d) {
    const { esc } = U();
    const sp = S();
    if (sp && !sp.loaded('spells')) { sp.ensure(['spells']).then(() => { if (W && W.step === ST.spells) draw(); }); return '<h3>Spells</h3><p class="small muted">Loading spells…</p>'; }
    const mode = spellMode(d), levels = casterLevels(d), intMod = d.abilities.int.mod;
    const intro = mode === 'known' ? `A ${esc(W.cls)} knows a set number of spells and casts any of them with the day's slots. Pick the ones you know.`
      : mode === 'book' ? (/^witch/i.test(W.cls) ? 'A witch keeps her spells in her familiar: every 0-level spell, plus 3 + Int 1st-level spells at 1st level (and 2 more each level after).'
        : /^alchemist|^investigator/i.test(W.cls) ? `A${/^a/i.test(W.cls) ? 'n' : 'n'} ${esc(W.cls)}'s formula book starts with ${2 + intMod} 1st-level formulae (2 + Int), and gains one each time a new formula level opens.`
        : `A ${esc(W.cls)}'s spellbook starts with every 0-level spell and ${3 + intMod} 1st-level spells (3 + Int); each level after adds 2 spells of levels you can cast.`)
      : `A ${esc(W.cls)} can prepare any ${esc(W.cls.toLowerCase())} spell each day. Pick the ones you usually prepare (up to your slots), or leave this for the Spells tab.`;
    const q = String(W.sq || '').toLowerCase();
    const blocks = levels.map(l => {
      const L = l.level, mine = W.spells[L] || [], want = spellTarget(d, l);
      const all = classSpells(L);
      const list = all.filter(x => !mine.includes(x.n) && (!q || (x.n + ' ' + (x.d || '') + ' ' + (x.sc || '')).toLowerCase().includes(q)));
      const slots = l.perDay === null ? '' : l.perDay === '∞' ? 'at will' : `${l.perDay}/day`;
      const head = `${L ? ord(L) + '-level' : '0-level'} <span class="small muted">${[slots, want !== null ? `pick ${want}` : mode === 'book' && L === 0 ? 'every one' : ''].filter(Boolean).join(' · ')}</span>`;
      const chips = mine.map(n => `<span class="chip on arch-chip">${esc(n)}<button class="icon-btn" data-cw-act="spell-rm" data-l="${L}" data-n="${esc(n)}" aria-label="Remove ${esc(n)}">✕</button></span>`).join('');
      const full = want !== null && mine.length >= want;
      const allBtn = mode === 'book' && L === 0 && all.length > mine.length ? `<button class="btn small" data-cw-act="spell-all" data-l="0">Add all ${all.length}</button>` : '';
      const rows = list.slice(0, q ? 40 : 25).map(x => `<li><div class="inline"><strong>${esc(x.n)}</strong><span class="tag">${esc(x.sc || '')}</span><span class="cw-spacer"></span><button class="btn small" data-cw-act="spell-add" data-l="${L}" data-n="${esc(x.n)}"${full ? ' disabled title="That\'s all for this level: remove one first"' : ''}>+ Add</button></div><div class="small muted">${esc(x.d || '')}</div></li>`).join('');
      return `<div class="cw-card"><h4 class="cw-h4" style="margin-top:0">${head}</h4>
        <div class="arch-cell">${chips || '<span class="small muted">None yet.</span>'}${allBtn}</div>
        ${all.length ? `<ul class="cw-tlist">${rows}</ul>${list.length > (q ? 40 : 25) ? `<p class="small muted">${list.length - (q ? 40 : 25)} more: search to narrow them down.</p>` : ''}` : '<p class="small muted">No spells of this level in the rules data for this class.</p>'}</div>`;
    }).join('');
    const extra = /^cleric|^warpriest|^druid/i.test(W.cls) ? '<p class="small muted">Domain and bloodline spells come with your class choices: Create adds them.</p>' : /^sorcerer|^bloodrager/i.test(W.cls) ? '<p class="small muted">Bloodline spells are added with your bloodline when you create the character.</p>' : '';
    return `<h3>Spells</h3><p class="small">${intro}</p>${extra}
      <input type="search" data-cw="sq" value="${esc(W.sq)}" placeholder="Search spells: fire, heal, invisibility…" aria-label="Search spells" autocomplete="off" style="max-width:24em;margin-bottom:6px">
      ${blocks}`;
  }

  // ----- Companion: an animal companion, mount, familiar or eidolon
  function stepComp(ch, d) {
    const { esc } = U();
    const ci = compInfo(), sp = S();
    if (!ci) return '<h3>Companion</h3><p class="small muted">Your class has no companion at this level.</p>';
    if (sp && !sp.loaded('companions')) sp.ensure(['companions']).then(() => { if (W && W.step === ST.comp) draw(); });
    const bond = ci.choice ? `<div class="field"><span>${esc(ci.label)}</span><div class="inline">${ci.choice.map((c, k) => `<label class="inline"><input type="radio" name="cw-bond" data-cw="bond" value="${esc(c)}"${(W.bond || ci.choice[0]) === c ? ' checked' : ''}> ${esc(c)}</label>`).join('')}</div></div>` : '';
    if (!bondIsCompanion(ci)) {
      const other = W.bond;
      return `<h3>${esc(ci.label)}</h3>${bond}<p class="small muted">${other === 'Domain' ? 'Pick the domain on the Class step.' : other === 'Bonded object' ? 'A bonded object (amulet, ring, staff, wand or weapon) lets you cast one spell from your spellbook once a day. Add it on the Gear tab after you create the character.' : 'Its rules are in your class features.'}</p>`;
    }
    const kind = ci.kinds[0];
    if (W.comp.kind !== kind) W.comp.kind = kind;
    let pick = '';
    if (kind === 'Animal Companion') {
      const list = sp && sp.loaded('companions') ? sp.list('companions').filter(x => U().srdOn(x)).map(x => x.n) : [];
      const mount = /mount/i.test(ci.label) || /^cavalier|^samurai|^paladin/i.test(W.cls);
      const good = mount ? list.filter(n => /horse|pony|camel|wolf|dog|boar|bird|dinosaur|elk|deinonychus|velociraptor/i.test(n)) : list;
      pick = `<label class="field">${mount ? 'Mount' : 'Animal'}<select data-cw="comp:species"><option value="">— choose —</option>${(good.length ? good : list).map(n => `<option${n === W.comp.species ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        ${mount ? '<p class="small muted">A Medium rider usually takes a horse (or a camel); a Small one a pony or a wolf.</p>' : ''}`;
      const it = W.comp.species && sp && sp.loaded('companions') ? sp.find('companions', W.comp.species) : null;
      if (it && it.start) pick += `<div class="cw-card small"><strong>${esc(it.n)}</strong>: ${esc(it.start.size)}, speed ${esc(it.start.speed)}, AC ${esc(it.start.ac)}, ${esc(it.start.atk)}; ${esc(it.start.ab)}; ${esc(it.start.sq || '')}${it.adv ? `<br>At ${ord(it.adv.l || 7)} level: ${esc(it.adv.size || '')} ${esc(it.adv.atk || '')} ${esc(it.adv.ab || '')} ${esc(it.adv.sq || '')}` : ''}</div>`;
    } else if (kind === 'Familiar') {
      pick = `<label class="field">Familiar<select data-cw="comp:species"><option value="">— choose —</option>${FAMILIARS.map(n => `<option${n === W.comp.species ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <p class="small muted">Each familiar grants its master a bonus (a cat +3 Stealth, a toad +3 hit points, a rat +2 Fortitude…): it's added with the familiar.</p>`;
    } else {
      const forms = Object.keys((window.PF_COMPANION && window.PF_COMPANION.BASE_FORMS) || { Biped: 1, Quadruped: 1, Serpentine: 1 });
      pick = `<label class="field">Base form<select data-cw="comp:form">${forms.map(n => `<option${n === W.comp.form ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <p class="small muted">Spend its evolution points on the Companion tab after you create the character.</p>`;
    }
    return `<h3>${esc(ci.label)}</h3>${bond}${pick}
      <label class="field">Name <span class="muted small">(optional)</span><input type="text" data-cw="comp:name" value="${esc(W.comp.name)}" autocomplete="off"></label>
      <p class="small muted">Its statistics, saves and tricks are worked out on the Companion tab, which follows your level.</p>`;
  }

  // ----- Gear: starting money, a class kit, armor, a shield, weapons and other gear, with proficiency checks
  function stepGear(ch, d) {
    const { esc } = U();
    const sp = S();
    if (sp && !(sp.loaded('weapons') && sp.loaded('armor') && sp.loaded('gear'))) { sp.ensure(['weapons', 'armor', 'gear']).then(() => { if (W && W.step === ST.gear) draw(); }); return '<h3>Gear</h3><p class="small muted">Loading gear…</p>'; }
    const dice = GOLD[baseClass(W.cls)], mode = goldMode(), budget = startingGold(), cost = gearCost(), left = budget - cost;
    const radio = (v, l) => `<label class="inline"><input type="radio" name="cw-gold" data-cw="gold" value="${v}"${mode === v ? ' checked' : ''}> ${l}</label>`;
    const goldOpts = [W.level > 1 ? radio('wbl', `Wealth by level: ${wbl().toLocaleString()} gp`) : '',
      dice ? radio('avg', `Average for a ${esc(W.cls)}: ${dice * 35} gp`) : '',
      dice ? radio('roll', `Roll ${dice}d6 × 10${+W.goldRoll ? `: <strong>${W.goldRoll} gp</strong>` : ''}`) : '', radio('custom', 'Another amount')].join('');
    const tg = pickedTraits().find(t => t.info && t.info.gold);
    const goldNote = tg ? `<p class="small">${tg.info.gold > classGold() ? `<span class="ok-text">✓</span> <strong>${esc(tg.it.n)}</strong>: you start with ${tg.info.gold} gp instead.` : `${esc(tg.it.n)} gives ${tg.info.gold} gp, less than this, so it doesn't change anything.`}</p>` : '';
    const pr = proficiency(ch);
    const prText = [pr.simple ? (pr.martial ? 'simple and martial weapons' : 'simple weapons') : 'only the weapons your class names',
      pr.armor.length ? `${pr.armor.join(', ')} armor` : 'no armor', pr.tower ? 'all shields' : pr.shields ? 'shields (not tower shields)' : pr.buckler ? 'bucklers' : 'no shields'].join('; ');
    // Kit
    const myKit = KITS ? KITS.find(k => k.who.toLowerCase() === baseClass(W.cls).toLowerCase()) : null;
    const kitSel = KITS ? `<label class="field">Kit<select data-cw="gear:kit"><option value="">— no kit —</option>${KITS.filter(k => U().srdOn(k)).map(k => `<option value="${esc(k.n)}"${k.n === W.gear.kit ? ' selected' : ''}>${esc(k.n)} (${k.cost || '?'} gp)${myKit && k.n === myKit.n ? ' ★ your class' : ''}</option>`).join('')}</select></label>` : '';
    const kit = W.gear.kit && KITS ? KITS.find(k => k.n === W.gear.kit) : null;
    // Armor and shield
    const armors = sp.list('armor').filter(a => U().srdOn(a) && !/spikes|gauntlet/i.test(a.n));
    const opt = (a, cur) => { const ok = armorOk(a, pr); return `<option value="${esc(a.n)}"${a.n === cur ? ' selected' : ''}>${esc(a.n)}: ${a.cost} gp, +${a.ac}${a.md !== null && a.md !== undefined && a.k !== 'shield' ? `, max Dex +${a.md}` : ''}${a.acp ? `, ${a.acp} ACP` : ''}${a.asf ? `, ${a.asf}% ASF` : ''}${ok ? '' : ' ⚠ not proficient'}</option>`; };
    const armorSel = `<label class="field">Armor<select data-cw="gear:armor"><option value="">— none —</option>${['light', 'medium', 'heavy'].map(k => `<optgroup label="${k}">${armors.filter(a => a.k === k).map(a => opt(a, W.gear.armor)).join('')}</optgroup>`).join('')}</select></label>`;
    const shieldSel = `<label class="field">Shield<select data-cw="gear:shield"><option value="">— none —</option>${armors.filter(a => a.k === 'shield').map(a => opt(a, W.gear.shield)).join('')}</select></label>`;
    const warn = [];
    const A = W.gear.armor && armors.find(a => a.n === W.gear.armor), Sh = W.gear.shield && armors.find(a => a.n === W.gear.shield);
    if (A && !armorOk(A, pr)) warn.push(`Not proficient with ${A.k} armor: its armor check penalty applies to attack rolls and to Str- and Dex-based skills.`);
    if (Sh && !armorOk(Sh, pr)) warn.push(`Not proficient with ${Sh.n.toLowerCase()}: its armor check penalty applies to attack rolls.`);
    if ((A && A.asf || Sh && Sh.asf) && d.spells && d.spells.data && /^(wizard|sorcerer|witch|arcanist|summoner|magus|bard|bloodrager|skald)/i.test(W.cls)) warn.push(`Arcane spell failure: ${(A ? A.asf : 0) + (Sh ? Sh.asf : 0)}% (bards, magi, bloodragers and skalds ignore it in light armor).`);
    if (/^druid/i.test(W.cls) && A && !/hide|leather|padded|wooden|studded/i.test(A.n)) warn.push('Druids may not wear metal armor.');
    if (/^monk/i.test(W.cls) && (A || Sh)) warn.push('A monk in armor or with a shield loses the AC bonus, fast movement and flurry of blows.');
    // Weapons and other gear: a search list
    const q = String(W.gq || '').toLowerCase();
    let rows = '';
    if (W.gtab === 'weapons') {
      const ws = sp.list('weapons').filter(w => U().srdOn(w) && !isAmmo(w.n) && (!q || w.n.toLowerCase().includes(q))).map(w => ({ w, ok: weaponOk(w, pr) }))
        .sort((a, b) => (b.ok === true) - (a.ok === true) || a.w.n.localeCompare(b.w.n));
      rows = ws.slice(0, W.glimit).map(({ w, ok }) => `<li><div class="inline"><strong>${esc(w.n)}</strong><span class="small">${esc(w.dm || '')} ${esc(w.cr && w.cr !== '20' ? w.cr + '/' : '')}${esc(w.x || '')}${w.rg ? `, ${esc(w.rg)} ft.` : ''}, ${esc(w.ty || '')}</span><span class="tag">${esc(weaponGroup(w) || w.s)}</span>
        ${ok === true ? '<span class="small ok-text">✓ proficient</span>' : ok === false ? '<span class="small warn-text">⚠ not proficient (−4)</span>' : '<span class="small muted">? check</span>'}<span class="cw-spacer"></span><span class="small">${w.cost === null || w.cost === undefined ? '—' : w.cost + ' gp'}</span>
        <button class="btn small" data-cw-act="gear-add" data-kind="weapon" data-n="${esc(w.n)}">+ Buy</button></div></li>`).join('') + (ws.length > W.glimit ? `<li><button class="btn small ghost" data-cw-act="gear-more">Show more (${ws.length - W.glimit})</button></li>` : '');
    } else {
      const gs = sp.list('gear').filter(x => U().srdOn(x) && (!q || x.n.toLowerCase().includes(q)));
      rows = gs.slice(0, W.glimit).map(x => `<li><div class="inline"><strong>${esc(x.n)}</strong><span class="cw-spacer"></span><span class="small">${x.cost === null || x.cost === undefined ? '—' : x.cost + ' gp'}${x.w ? `, ${x.w} lb.` : ''}</span>
        <button class="btn small" data-cw-act="gear-add" data-kind="gear" data-n="${esc(x.n)}">+ Buy</button></div></li>`).join('') + (gs.length > W.glimit ? `<li><button class="btn small ghost" data-cw-act="gear-more">Show more (${gs.length - W.glimit})</button></li>` : '');
    }
    const lines = gearLines();
    const yours = lines.length ? `<div class="scroll-x"><table class="cw-gear"><thead><tr><th class="l">Your gear</th><th>Price</th><th>How you got it</th><th>Cost</th><th></th></tr></thead><tbody>
      ${lines.map(l => `<tr><td class="l">${esc(l.n)}${l.q > 1 ? ` ×${l.q}` : ''}</td><td>${l.price.toLocaleString()} gp</td>
        <td><select data-cw="gacq:${l.key}" aria-label="How you got ${esc(l.n)}">${HOW.map(([v, t]) => `<option value="${v}"${l.how === v ? ' selected' : ''}>${t}</option>`).join('')}</select></td>
        <td><input type="number" class="n" min="0" step="0.01" data-cw="gcost:${l.key}" value="${l.set ? l.cost : ''}" placeholder="${defaultCost(l.price, l.how)}" aria-label="What ${esc(l.n)} cost you" title="What it cost you, in gp: leave blank for the usual amount"></td>
        <td><button class="icon-btn" data-cw-act="gear-rm" data-key="${l.key}" aria-label="Remove ${esc(l.n)}">✕</button></td></tr>`).join('')}
      <tr class="cw-total"><td class="l">Total</td><td>${round2(lines.reduce((t, l) => t + l.price, 0)).toLocaleString()} gp</td><td></td><td><strong>${gearCost().toLocaleString()} gp</strong></td><td></td></tr></tbody></table></div>
      <p class="small muted">Only the cost comes out of your money; the price is what it's worth (it counts toward wealth by level). Crafting: raw materials cost a third of the price, and you make the Craft checks yourself.</p>`
      : '<p class="small muted">Nothing chosen yet.</p>';
    return `<h3>Starting money</h3><div class="inline cw-wrap">${goldOpts}${goldOpts && W.gold === 'roll' || mode === 'roll' ? ` <button class="btn small" data-cw-act="roll-gold">${+W.goldRoll ? 'Roll again' : 'Roll'}</button>` : ''}</div>
      ${mode === 'custom' || !dice && W.level === 1 ? `<label class="field" style="max-width:12em">Gold (gp)<input type="number" class="n" min="0" data-cw="goldCustom" value="${esc(W.goldCustom)}"></label>` : ''}${goldNote}
      <div class="cw-card cw-budget"><strong>${budget.toLocaleString()} gp</strong> to spend · bought <strong>${cost.toLocaleString()} gp</strong> · ${left >= 0 ? `<span class="ok-text">${(Math.round(left * 100) / 100).toLocaleString()} gp left</span>` : `<span class="warn-text">${(Math.round(-left * 100) / 100).toLocaleString()} gp over</span>`}</div>
      <p class="small"><strong>You're proficient with:</strong> ${esc(prText)}.${/^cleric|^warpriest/i.test(W.cls) ? ' Also your deity\'s favored weapon.' : ''}</p>
      <h3>Kit</h3>${kitSel}${kit ? `<p class="small muted">${esc(kit.has)}.</p>` : myKit ? `<p class="small muted">The ${esc(myKit.n)} has the basics for a ${esc(W.cls)} (${myKit.cost} gp).</p>` : ''}
      <h3>Armor and shield</h3><div class="fields cw-wide">${armorSel}${shieldSel}</div>
      ${warn.map(w => `<p class="small warn-text">⚠ ${esc(w)}</p>`).join('')}
      <h3>Weapons and gear</h3>
      <div class="inline cw-tfilters"><div class="chips"><button class="chip${W.gtab === 'weapons' ? ' on' : ''}" data-cw-act="gtab" data-v="weapons">Weapons</button><button class="chip${W.gtab === 'gear' ? ' on' : ''}" data-cw-act="gtab" data-v="gear">Adventuring gear</button></div>
        <input type="search" data-cw="gq" value="${esc(W.gq)}" placeholder="${W.gtab === 'weapons' ? 'Search weapons: sword, bow…' : 'Search gear: rope, torch, healer…'}" aria-label="Search" autocomplete="off"></div>
      <ul class="cw-tlist">${rows}</ul>
      <h3>What you have</h3>${yours}
      <p class="small muted">Magic items, ammunition and anything else: the <strong>Item Finder</strong> on the Gear tab, after you create the character.</p>`;
  }

  // ----- Details: languages, looks, age and background
  // Core Rulebook: bonus languages each race may pick, starting age and height/weight (Tables 7-1 to 7-3)
  const LANGS = ['Abyssal', 'Aklo', 'Aquan', 'Auran', 'Celestial', 'Common', 'Draconic', 'Druidic', 'Dwarven', 'Elven', 'Giant', 'Gnoll', 'Gnome', 'Goblin', 'Halfling', 'Ignan', 'Infernal', 'Orc', 'Sylvan', 'Terran', 'Undercommon'];
  const RACE_LANGS = { Dwarf: 'Giant Gnome Goblin Orc Terran Undercommon', Elf: 'Celestial Draconic Gnoll Gnome Goblin Orc Sylvan', Gnome: 'Draconic Dwarven Elven Giant Goblin Orc',
    'Half-Orc': 'Abyssal Draconic Giant Gnoll Goblin', Halfling: 'Dwarven Elven Gnome Goblin' };
  const AGE = { Human: [15, '1d4', '1d6', '2d6'], Dwarf: [40, '3d6', '5d6', '7d6'], Elf: [110, '4d6', '6d6', '10d6'], Gnome: [40, '4d6', '6d6', '9d6'],
    'Half-Elf': [20, '1d6', '2d6', '3d6'], 'Half-Orc': [14, '1d4', '1d6', '2d6'], Halfling: [20, '2d4', '3d6', '4d6'] };
  // [base height in inches, base weight, height dice, weight multiplier] for male, then female
  const HW = { Human: [[58, 120, '2d10', 5], [53, 85, '2d10', 5]], Dwarf: [[45, 150, '2d4', 7], [43, 120, '2d4', 7]], Elf: [[64, 100, '2d8', 3], [64, 90, '2d6', 3]],
    Gnome: [[36, 35, '2d4', 1], [34, 30, '2d4', 1]], 'Half-Elf': [[58, 110, '2d8', 5], [55, 90, '2d8', 5]], 'Half-Orc': [[58, 150, '2d12', 7], [53, 110, '2d12', 7]],
    Halfling: [[32, 30, '2d4', 1], [30, 25, '2d4', 1]] };
  const INTUITIVE = /^(barbarian|oracle|rogue|sorcerer|bloodrager|swashbuckler|kineticist|vigilante|slayer)/i, TRAINED = /^(alchemist|cleric|druid|inquisitor|magus|monk|wizard|arcanist|investigator|occultist|psychic|warpriest|shaman|hunter)/i;
  const rollDice = spec => { const m = /^(\d+)d(\d+)$/.exec(spec); let t = 0; for (let k = 0; k < +m[1]; k++) t += 1 + Math.floor(Math.random() * +m[2]); return t; };
  const feetIn = x => `${Math.floor(x / 12)} ft. ${x % 12} in.`;
  function stepDetails(ch, d) {
    const { esc, M } = U();
    const intMod = d.abilities.int.mod;
    const raceLangs = String(racePreset() ? racePreset().preset.languages || '' : '').split(/,\s*/).filter(Boolean);
    const allowed = RACE_LANGS[W.race] ? RACE_LANGS[W.race].split(' ') : LANGS.filter(l => !['Druidic'].includes(l));
    const lin = (ch.skills.Linguistics && ch.skills.Linguistics.ranks) || 0;
    const extra = Math.max(0, intMod) + lin + (/^cleric/i.test(W.cls) ? 0 : 0);
    const free = /^druid/i.test(W.cls) ? ['Druidic'] : [];
    const picks = W.langPick.length;
    const langBoxes = allowed.filter(l => !raceLangs.includes(l)).map(l => `<label class="inline small"><input type="checkbox" data-cw="lang:${esc(l)}"${W.langPick.includes(l) ? ' checked' : ''}${!W.langPick.includes(l) && picks >= extra ? ' disabled' : ''}> ${esc(l)}</label>`).join('');
    const tl = pickedTraits().filter(t => t.info && t.info.lang);
    const sentenceWith = (txt, re) => (String(txt).replace(/([.!?])\s+/g, '$1\n').split('\n').find(x => re.test(x)) || '').trim();
    const classLang = /^cleric/i.test(W.cls) ? 'Clerics may also take Abyssal, Celestial or Infernal.' : /^wizard/i.test(W.cls) ? 'Wizards may also take Draconic.' : /^druid/i.test(W.cls) ? 'Druids also speak Druidic (added for you) and may take Sylvan.' : '';
    const canRoll = !!AGE[W.race];
    const hwBtn = canRoll ? `<button class="btn small" data-cw-act="roll-look" title="Core Rulebook tables for your race${W.sex ? '' : ' (pick male or female for height and weight)'}">Roll age, height and weight</button>` : '<span class="small muted">Random age, height and weight tables are for the core races.</span>';
    return `<h3>Languages</h3>
      <p class="small">You speak ${esc(raceLangs.concat(free).join(', ') || 'your race\'s languages')}${extra ? `, and can learn <strong>${extra}</strong> more (${intMod > 0 ? `Int +${intMod}` : ''}${intMod > 0 && lin ? ' and ' : ''}${lin ? `${lin} Linguistics rank${lin === 1 ? '' : 's'}` : ''}): ${picks} of ${extra} chosen` : ' (no bonus languages: Intelligence modifier 0 or less)'}.${RACE_LANGS[W.race] ? ` A ${esc(W.race)} picks from these.` : ''} ${esc(classLang)}</p>
      ${extra ? `<div class="source-grid">${langBoxes}</div>` : ''}
      ${tl.length ? `<p class="small">${tl.map(t => `<strong>${esc(t.it.n)}</strong>: ${esc(sentenceWith(t.it.d, /language/i))}`).join('<br>')}</p>` : ''}
      <label class="field">Languages as they'll appear<input type="text" data-cw="languages" value="${esc(W.languages !== null ? W.languages : [raceLangs.join(', ')].concat(free, W.langPick).filter(Boolean).join(', '))}" autocomplete="off"></label>
      <h3>About you</h3>
      <div class="inline small">${['male', 'female'].map(x => `<label class="inline"><input type="radio" name="cw-sex" data-cw="sex" value="${x}"${W.sex === x ? ' checked' : ''}> ${x === 'male' ? 'Male' : 'Female'} build</label>`).join('')} ${hwBtn}</div>
      <div class="fields">
        <label class="field">Gender<input type="text" data-cw="gender" value="${esc(W.gender)}" autocomplete="off"></label>
        <label class="field">Age<input type="text" data-cw="age" value="${esc(W.age)}" autocomplete="off"></label>
        <label class="field">Height<input type="text" data-cw="height" value="${esc(W.height)}" autocomplete="off"></label>
        <label class="field">Weight<input type="text" data-cw="weight" value="${esc(W.weight)}" autocomplete="off"></label>
      </div>
      <h3>Background <span class="small muted">(optional: it goes on the Notes tab)</span></h3>
      ${M.BACKGROUND_QUESTIONS.map((q, k) => `<label class="field">${esc(q)}<textarea data-cw="bg:${k}" rows="2">${esc(W.background[k] || '')}</textarea></label>`).join('')}`;
  }
  // Age by class type, then height and weight (Core Rulebook)
  function rollLook() {
    const a = AGE[W.race], hw = HW[W.race];
    if (!a) return;
    const col = INTUITIVE.test(W.cls) ? 1 : TRAINED.test(W.cls) ? 3 : 2;
    W.age = String(a[0] + rollDice(a[col]));
    if (hw) {
      const [bh, bw, dice, mult] = hw[W.sex === 'female' ? 1 : 0];
      const h = rollDice(dice);
      W.height = feetIn(bh + h);
      W.weight = `${bw + h * mult} lbs.`;
    }
  }

  // What's missing before (or after) Create
  function problems(ch, d) {
    const out = [];
    if (!W.race) out.push([ST.race, 'No race chosen']);
    else if (ch.race.flex && !W.flex) out.push([ST.race, 'Pick the ability for your race\'s +2']);
    if (!W.align) out.push([ST.race, 'No alignment chosen']);
    const TB = window.PF_TRAITBOOK;
    for (const t of pickedTraits()) {
      if (!t.it) continue;
      const why = TB && TB.blocked ? withDraft(ch, d, () => TB.blocked(t.it)) : '';
      if (why) out.push([ST.race, `${t.it.n}: ${why}`]);
      if ((t.info.options.length || t.info.ask) && !String(t.pick || '').trim()) out.push([ST.race, `${t.it.n}: make its choice`]);
    }
    if (!W.cls) out.push([ST.cls, 'No class chosen']);
    if (alignClash()) out.push([ST.cls, `A ${W.cls} must be ${window.PF_BUILD.CLASS_ALIGN[W.cls][1]}`]);
    if (W.method === 'pb' && pbSpent() !== +W.budget) out.push([ST.abil, `Point buy: ${pbSpent()} of ${W.budget} points spent`]);
    if (W.method === 'roll' && !ABIL.every(a => W.assign[a] !== undefined && W.assign[a] !== '')) out.push([ST.abil, W.rolls.length ? 'Put a roll on every ability' : 'Roll your ability scores']);
    const fs = featSlots(ch).filter(s => !String(W.feats[s.key] || '').trim());
    if (fs.length) out.push([ST.feats, `${fs.length} feat${fs.length === 1 ? '' : 's'} not chosen`]);
    // Feats checked again now the skills are in (a feat that needs ranks)
    const sp = S(), { featPrereqs } = U();
    for (const f of ch.feats) {
      const it = sp && sp.loaded('feats') ? sp.find('feats', f.name) : null;
      if (!it || !it.p) continue;
      const others = JSON.parse(JSON.stringify(ch));
      others.feats = others.feats.filter(x => x.name !== f.name);
      let od = d;
      try { od = U().E.compute(others); } catch (e) { /* use the draft's */ }
      const p = withDraft(others, od, () => featPrereqs(it));
      if (p.unmet.length) out.push([ST.feats, `${it.n} needs ${p.unmet.join('; ')}`]);
    }
    const left = d.skillRanks.available - d.skillRanks.used;
    if (left > 0) out.push([ST.skills, `${left} skill rank${left === 1 ? '' : 's'} not spent`]);
    if (left < 0) out.push([ST.skills, `${-left} skill rank${left === -1 ? '' : 's'} too many`]);
    if (W.alt.some(n => /^dual talent$/i.test(n)) && W.dual.filter(x => ABIL.includes(x)).length < 2) out.push([ST.race, 'Dual Talent: pick two ability scores']);
    const missingBoosts = BOOST_LEVELS.filter(x => x <= W.level && !ABIL.includes(W.boosts[x]));
    if (missingBoosts.length) out.push([ST.abil, `Ability increase at ${missingBoosts.map(ord).join(', ')} level not chosen`]);
    for (const t of spellProblems(d)) out.push([ST.spells, t]);
    const ci = compInfo();
    if (ci && bondIsCompanion(ci) && !(W.comp.species || W.comp.kind === 'Eidolon')) out.push([ST.comp, `${ci.label}: choose ${ci.kinds[0] === 'Familiar' ? 'a familiar' : 'an animal'}`]);
    const over = gearCost() - startingGold();
    if (over > 0) out.push([ST.gear, `Gear costs ${Math.round(over * 100) / 100} gp more than you have`]);
    return out;
  }
  function stepReview(ch, d) {
    const { esc } = U();
    const probs = problems(ch, d);
    const skills = d.skills.concat(d.specialty || []).filter(s => s.ranks).map(s => `${s.label || s.name} ${s.total === null ? '' : sg(s.total)}`);
    return `<h3>Review</h3>
      ${probs.length ? `<div class="cw-card warn"><p class="small"><strong>Not finished</strong> (you can still create the character and finish on the sheet):</p><ul class="small">${probs.map(([k, t]) => `<li>${esc(t)} <button class="btn small ghost" data-cw-act="go" data-k="${k}">Go</button></li>`).join('')}</ul></div>` : '<p class="ok-text">✓ Everything the wizard asks for is filled in.</p>'}
      <table class="mini cw-review"><tbody>
        <tr><td class="l">Race</td><td>${esc(W.race || '—')}${ch.race.flex && W.flex ? ` (+2 ${esc(SHORT[W.flex])})` : ''}${W.alt.length ? ` · ${esc(W.alt.join(', '))}` : ''}</td></tr>
        <tr><td class="l">Class</td><td>${esc(W.cls ? `${W.cls} ${W.level}` : '—')}${W.arch ? ` · ${esc(W.arch)}` : ''}${Object.values(W.choices).flat().filter(Boolean).length ? ` · ${esc(Object.values(W.choices).flat().filter(Boolean).join(', '))}` : ''}</td></tr>
        <tr><td class="l">Alignment</td><td>${esc(W.align || '—')}${W.deity ? ` · ${esc(W.deity)}` : ''}</td></tr>
        <tr><td class="l">Skills</td><td>${esc(skills.join(', ') || '—')}</td></tr>
        <tr><td class="l">Feats</td><td>${esc(ch.feats.map(f => f.name).join(', ') || '—')}</td></tr>
        <tr><td class="l">Traits</td><td>${esc(ch.traits.map(t => (t.kind === 'Drawback' ? 'Drawback: ' : '') + String(t.text).split(':')[0]).join(', ') || '—')}</td></tr>
        ${casterLevels(d).length ? `<tr><td class="l">Spells</td><td>${esc(Object.entries(W.spells).filter(([, v]) => v.length).map(([L, v]) => `${+L ? ord(+L) : '0'}: ${v.join(', ')}`).join(' · ') || '—')}</td></tr>` : ''}
        ${ch.companions.length ? `<tr><td class="l">Companion</td><td>${esc(ch.companions.map(c => [c.name, c.species || c.baseForm, c.kind].filter(Boolean).join(', ')).join('; '))}</td></tr>` : ''}
        <tr><td class="l">Gear</td><td>${esc([ch.armor.name, ch.shield.name].concat(ch.weapons.map(w => w.name), ch.inventory.map(x => x.name + (x.qty > 1 ? ` ×${x.qty}` : ''))).filter(Boolean).join(', ') || '—')}</td></tr>
        <tr><td class="l">Languages</td><td>${esc(ch.languages || '—')}</td></tr>
        <tr><td class="l">Money left</td><td>${moneyText(ch)}</td></tr>
      </tbody></table>
      <p class="small muted">Create adds the character to this browser's list, fills in class features, feat, spell, weapon and companion details with their standard bonuses, and lists what's left.</p>`;
  }

  // ----- Events
  function setVal(k, v, t) {
    let m;
    if ((m = /^choice:(.+):(\d+)$/.exec(k))) { const a = (W.choices[m[1]] || []).slice(); a[+m[2]] = v; W.choices[m[1]] = a; return; }
    if ((m = /^assign:(\w+)$/.exec(k))) { W.assign[m[1]] = v; return; }
    if ((m = /^manual:(\w+)$/.exec(k))) { W.manual[m[1]] = Math.max(1, Math.min(30, Math.round(+v || 0))) || 10; return; }
    const rank = () => (t.type === 'checkbox' ? (t.checked ? 1 : 0) : Math.max(0, Math.min(W.level, Math.round(+v || 0))));
    if ((m = /^skill:(.+)$/.exec(k))) { W.skills[m[1]] = rank(); return; }
    if ((m = /^spec:(\d+)$/.exec(k))) { W.spec[+m[1]].rank = rank(); return; }
    if ((m = /^alt:(.+)$/.exec(k))) { W.alt = t.checked ? W.alt.concat([m[1]]) : W.alt.filter(x => x !== m[1]); W.altOpen = true; featCache = null; return; }
    if ((m = /^dual:(\d)$/.exec(k))) { W.dual[+m[1]] = v; return; }
    if ((m = /^boost:(\d+)$/.exec(k))) { W.boosts[+m[1]] = v; return; }
    if ((m = /^comp:(\w+)$/.exec(k))) { W.comp[m[1]] = v; return; }
    if ((m = /^gear:(\w+)$/.exec(k))) { if (W.gear[m[1]] !== v) delete W.gear.acq[m[1]]; W.gear[m[1]] = v; return; }
    if ((m = /^gacq:(\w+)$/.exec(k))) { const a = acqOf(m[1]); if (a) { a.how = v; a.cost = ''; } return; }
    if ((m = /^gcost:(\w+)$/.exec(k))) { const a = acqOf(m[1]); if (a) a.cost = v === '' ? '' : Math.max(0, +v || 0); return; }
    if ((m = /^lang:(.+)$/.exec(k))) { W.langPick = t.checked ? W.langPick.concat([m[1]]) : W.langPick.filter(x => x !== m[1]); W.languages = null; return; }
    if ((m = /^bg:(\d)$/.exec(k))) { W.background[+m[1]] = v; return; }
    if (k === 'level') { W.level = Math.max(1, Math.min(20, +v || 1)); featCache = null; return; }
    if (k === 'fcbHp') { W.fcbHp = Math.max(0, Math.min(W.level, Math.round(+v || 0))); return; }
    if (k === 'gq') W.glimit = 30;
    if ((m = /^specd:(\d+)$/.exec(k))) { W.spec[+m[1]].detail = v; return; }
    if ((m = /^feat:(\w+)$/.exec(k))) { W.feats[m[1]] = v; return; }
    if ((m = /^book:(.+)$/.exec(k))) { W.off = t.checked ? W.off.filter(x => x !== m[1]) : W.off.concat([m[1]]); W.booksOpen = true; featCache = null; return; }
    if (k === 'minSkillRanks' || k === 'woundThresholds') { W[k] = t.checked; return; }
    if (k === 'skillSystem' && v !== W.skillSystem) W.skills = {};   // the skill names change with the system
    if ((m = /^tpick:(\d+)$/.exec(k))) { if (W.traits[+m[1]]) W.traits[+m[1]].pick = v; return; }
    if (k === 'classOnly' || k === 'allFeats' || k === 'drawback') {
      W[k] = t.checked;
      if (k === 'drawback' && !t.checked) W.traits = W.traits.slice(0, 2);   // the third trait goes with the drawback
      return;
    }
    if (['tq', 'tcat', 'ttopic', 'tcan'].includes(k)) W.tlimit = TRAIT_PAGE;
    if (k === 'cls' && v !== W.cls) { W.arch = ''; W.choices = {}; W.feats.class = ''; }
    if (k === 'race' && v !== W.race) { W.flex = ''; W.languages = null; W.feats.race = ''; W.feats.adapt = ''; W.alt = []; W.dual = ['', '']; W.langPick = []; if (W.fcb === 'racial') W.fcb = 'hp'; W.fcbText = ''; }
    if (k === 'cls' && v !== W.cls) { W.spells = {}; W.bond = ''; W.comp = { kind: '', species: '', name: '', form: 'Biped' }; W.fav2 = W.fav2 === v ? '' : W.fav2; if (W.fcb === 'racial') W.fcb = 'hp'; W.fcbText = ''; }
    if (k === 'budget') v = +v;
    W[k] = v;
  }
  // Text boxes redraw when you leave them (or pick from a list); everything else redraws at once
  const TYPED = /^(name|player|deity|languages|gender|age|height|weight|goldCustom|drawbackText|fcbHp|feat:\w+|specd:\d+|manual:\w+|comp:name|bg:\d|gcost:\w+)$/;
  // A trait's choice is a list (redraws at once) or a text box (redraws when you leave it)
  const typed = (k, t) => TYPED.test(k) || (/^tpick:/.test(k) && t.tagName === 'INPUT') || (/^(skill|spec):/.test(k) && t.type === 'number');
  function onInput(e) {
    const t = e.target, k = t.dataset && t.dataset.cw;
    if (!k || !W) return;
    setVal(k, t.type === 'checkbox' ? t.checked : t.value, t);
    // A pick from a datalist arrives as an input event without a keystroke
    const picked = k.startsWith('feat:') && (!e.inputType || e.inputType === 'insertReplacementText');
    if (!typed(k, t) || picked) draw();
    else if (k === 'name') { const who = dialogEl().querySelector('.cw-who strong'); if (who) who.textContent = W.name.trim() || 'New character'; }
  }
  function onChange(e) {
    const t = e.target, k = t.dataset && t.dataset.cw;
    if (!k || !W || !typed(k, t)) return;
    setVal(k, t.value, t);
    draw();
  }
  function onClick(e) {
    const b = e.target.closest('[data-cw-act]');
    if (!b || !W) return;
    e.preventDefault();
    const act = b.dataset.cwAct;
    if (act === 'close') { if (confirmLeave()) dialogEl().close(); return; }
    if (act === 'blank') { dialogEl().close(); U().newBlankCharacter(); return; }
    if (act === 'go') W.step = +b.dataset.k;
    if (act === 'next' || act === 'back') W.step = +b.dataset.k;
    if (act === 'method') W.method = b.dataset.v;
    if (act === 'pb') { const a = b.dataset.a; W.pb[a] = Math.max(7, Math.min(18, W.pb[a] + +b.dataset.v)); }
    if (act === 'pb-reset') ABIL.forEach(a => { W.pb[a] = 10; });
    if (act === 'pb-suggest') suggestPb();
    if (act === 'roll') {
      W.rolls = Array.from({ length: 6 }, () => { const dice = [d6(), d6(), d6(), d6()]; const v = dice.reduce((x, y) => x + y, 0) - Math.min(...dice); return { v, dice }; });
      W.assign = {};
    }
    if (act === 'auto-assign') {
      const order = (KEY[baseClass(W.cls)] || 'str dex con').split(' ');
      const rest = ['con', 'dex', 'wis', 'str', 'int', 'cha'].filter(a => !order.includes(a));
      const byVal = W.rolls.map((r, i) => ({ v: r.v, i })).sort((x, y) => y.v - x.v);
      W.assign = {};
      order.concat(rest).forEach((a, k) => { W.assign[a] = String(byVal[k].i); });
    }
    if (act === 'roll-gold') { const n = GOLD[baseClass(W.cls)] || 0; let t = 0; for (let k = 0; k < n; k++) t += d6(); W.goldRoll = String(t * 10); W.gold = 'roll'; }
    if (act === 'roll-look') rollLook();
    if (act === 'spell-add') { const L = +b.dataset.l; W.spells[L] = (W.spells[L] || []).concat([b.dataset.n]); }
    if (act === 'spell-rm') { const L = +b.dataset.l; W.spells[L] = (W.spells[L] || []).filter(n => n !== b.dataset.n); }
    if (act === 'spell-all') { const L = +b.dataset.l; W.spells[L] = classSpells(L).map(x => x.n); }
    if (act === 'gtab') { W.gtab = b.dataset.v; W.gq = ''; W.glimit = 30; }
    if (act === 'gear-more') W.glimit += 30;
    if (act === 'gear-add') {
      if (b.dataset.kind === 'weapon') W.gear.weapons = W.gear.weapons.concat([{ n: b.dataset.n, how: 'buy', cost: '' }]);
      else { const it = W.gear.items.find(x => x.n === b.dataset.n); if (it) it.q = (it.q || 1) + 1; else W.gear.items = W.gear.items.concat([{ n: b.dataset.n, q: 1, how: 'buy', cost: '' }]); }
    }
    if (act === 'gear-rm') {
      const key = b.dataset.key || '', i = +key.slice(1);
      if (/^w\d+$/.test(key)) W.gear.weapons = W.gear.weapons.filter((x, j) => j !== i);
      else if (/^g\d+$/.test(key)) W.gear.items = W.gear.items.filter((x, j) => j !== i);
      else if (['kit', 'armor', 'shield'].includes(key)) { W.gear[key] = ''; delete W.gear.acq[key]; }
    }
    if (act === 'trait-take' && W.traits.filter(x => x.n).length < traitSlots()) W.traits = W.traits.filter(x => x.n).concat([{ n: b.dataset.n, pick: '' }]);
    if (act === 'trait-remove') W.traits = W.traits.filter((x, k) => k !== +b.dataset.k);
    if (act === 'trait-more') W.tlimit += TRAIT_PAGE;
    if (act === 'books') { const keep = new Set(String(b.dataset.keep || '').split(' ')); W.off = (U().SOURCES || []).flatMap(([, l]) => l.map(([x]) => x)).filter(x => !keep.has(x)); W.booksOpen = true; featCache = null; }
    if (act === 'create') { finish(); return; }
    if (['go', 'next', 'back'].includes(act)) { const m = dialogEl().querySelector('.cw-main'); if (m) m.scrollTop = 0; }
    draw();
  }

  // ----- Create: the draft becomes the character, then the sheet fills in rules text, bonuses and class features
  async function finish() {
    const UI = U(), { App, esc } = UI;
    const ch = draft();
    const d0 = UI.E.compute(ch);
    const left = problems(ch, d0);
    if (App.ch) UI.saveNow();
    UI.adoptCharacter(ch);
    App.tab = 'character';
    const dlg = dialogEl();
    dlg.innerHTML = '<h2>Creating…</h2><p class="small muted">Adding class features and rules text.</p>';
    try {
      await S().ensure(['feats', 'traits', 'classes', 'archetypes', 'choices', 'weapons', 'gear', 'spells', 'companions', 'monsters']);
      const fill = async path => { try { await UI.srdAutofill(path, true); } catch (e) { /* stays as typed */ } };
      for (let i = 0; i < App.ch.feats.length; i++) await fill(`feats/${i}/name`);
      for (let i = 0; i < App.ch.weapons.length; i++) await fill(`weapons/${i}/name`);
      for (let i = 0; i < App.ch.inventory.length; i++) if (!App.ch.inventory[i].notes) await fill(`inventory/${i}/name`);
      for (let L = 0; L < 10; L++) for (let i = 0; i < App.ch.spellcasting.levels[L].spells.length; i++) await fill(`spellcasting/levels/${L}/spells/${i}/name`);
      for (let i = 0; i < App.ch.companions.length; i++) if (App.ch.companions[i].species) await fill(`companions/${i}/species`);
      await UI.addClassFeatures(true);
    } catch (e) { console.error(e); }
    UI.changed(true);
    const d = App.d;
    const todo = [];
    const TAB = { [ST.race]: 'race', [ST.feats]: 'feats', [ST.skills]: 'skills' };
    for (const [k, t] of left) todo.push([TAB[k] || 'character', t]);
    const bought = App.ch.weapons.length || App.ch.armor.name || App.ch.inventory.length;
    todo.push(['features', bought ? `Spend the rest of your money (${moneyText(App.ch)}) on the Gear tab: the Item Finder has ammunition, potions and the rest` : `Buy your gear with ${moneyText(App.ch)}: the Item Finder on the Gear tab adds weapons, armor and kit`]);
    if (App.ch.weapons.length) todo.push(['combat', 'Check your weapons on the Combat tab (a deity\'s favored weapon, ammunition, which hand)']);
    if (d.spells && d.spells.data && !Object.values(W.spells).some(x => x.length)) todo.push(['spells', 'Choose your spells on the Spells tab: the Spellbook finds and adds them']);
    else if (d.spells && d.spells.data && spellMode(d0) === 'prepared') todo.push(['spells', 'Prepare your spells for the day on the Spells tab']);
    if (App.ch.companions.length) todo.push(['companion', W.comp.kind === 'Eidolon' ? 'Spend your eidolon\'s evolution points on the Companion tab' : 'Check your companion on the Companion tab (tricks, feats, skills)']);
    if (W.level > 1) todo.push(['character', `Pick the class choices you gained from 2nd to ${ord(W.level)} level (talents, powers, exploits…) on the Classes card`]);
    if (W.level > 1 && W.hpFormula === 'Custom Rolled') todo.push(['character', `Roll hit points for levels 2 to ${W.level} (Classes card)`]);
    todo.push(['character', `Check Class Features for any other choices`]);
    if (!W.background.some(Boolean)) todo.push(['notes', 'Write a little about your background (Notes tab)']);
    App.ch.build = Object.assign({}, App.ch.build, { todo: todo.map(([tab, t]) => ({ tab, t, done: false })) });
    UI.changed(true);
    dlg.innerHTML = `<h2>${esc(App.ch.info.name)} is ready</h2>
      <p>${esc([App.ch.info.race, W.cls ? `${W.cls} ${W.level}` : '', App.ch.info.alignment].filter(Boolean).join(' · '))}. ${d.hp.max} hit points, AC ${d.ac.total}.</p>
      <h3>Still to do</h3><ul class="lu-todo">${todo.map(([tab, t]) => `<li>${esc(t)} <button class="btn small" data-cw-done="${tab}">Go</button></li>`).join('')}</ul>
      <p class="small muted">This list stays at the top of the Character tab (<strong>Getting started</strong>): tick things off as you go, and dismiss it when you're done.</p>
      <div class="actions"><button class="btn primary" data-cw-done="">Done</button></div>`;
    W = null;
    dlg.onclick = e => {
      const b = e.target.closest('[data-cw-done]');
      if (!b) return;
      dlg.onclick = null;
      dlg.close();
      if (b.dataset.cwDone) UI.setTab(b.dataset.cwDone);
    };
  }

  // ----- Getting started (Character tab): the to-do list Create left, until it's dismissed
  function todoCard() {
    const { App, esc, card } = U();
    const list = App.ch && App.ch.build && App.ch.build.todo;
    if (!Array.isArray(list) || !list.length) return '';
    const left = list.filter(x => !x.done).length;
    const rows = list.map((x, i) => `<li class="${x.done ? 'done' : ''}"><label class="inline"><input type="checkbox" data-action="cw-todo-tick" data-i="${i}"${x.done ? ' checked' : ''}> <span>${esc(x.t)}</span></label>
      ${x.done ? '' : `<button class="btn small" data-action="cw-todo-go" data-tab="${esc(x.tab)}">Go</button>`}</li>`).join('');
    return card('Getting started', `<ul class="cw-todo">${rows}</ul>
      <p class="inline small" style="margin:6px 0 0"><span class="muted">${left ? `${left} of ${list.length} left.` : '✓ All done.'}</span><button class="btn small ghost" data-action="cw-todo-dismiss">${left ? 'Dismiss this list' : 'Done: remove this list'}</button></p>`,
      { cls: 'span-2', fold: 'char:gettingstarted', summary: left ? `${left} left` : 'all done' });
  }

  function open() {
    const UI = U();
    if (!UI) return;
    W = fresh();
    featCache = null;
    const sp = S();
    if (sp) sp.ensure(['classes', 'archetypes', 'choices']).then(() => { if (W) draw(); });
    loadExtras();
    if (window.PF_RACES && !window.PF_RACES.loaded()) window.PF_RACES.load().then(() => { if (W) draw(); });
    const dlg = dialogEl();
    dlg.onclick = null;
    draw();
    dlg.showModal();
    const first = dlg.querySelector('[data-cw="name"]');
    if (first) first.focus();
  }

  function init() {
    const UI = U();
    if (!UI) return;
    UI.actions['new-char'] = () => open();
    const todo = () => (UI.App.ch && UI.App.ch.build && UI.App.ch.build.todo) || [];
    UI.actions['cw-todo-tick'] = el => { const x = todo()[+el.dataset.i]; if (x) { x.done = !!el.checked; UI.changed(true); } };
    UI.actions['cw-todo-go'] = el => UI.setTab(el.dataset.tab);
    UI.actions['cw-todo-dismiss'] = () => { if (UI.App.ch && UI.App.ch.build) { delete UI.App.ch.build.todo; UI.changed(true); } };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  window.PF_CREATE = { open, todoCard };
})();
