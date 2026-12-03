// New-character wizard: race and background (alignment, deity, traits), class, ability scores, feats, skills, starting
// gold and details, then a review.
// It builds a draft character from its answers on every change (so the numbers on the side are the sheet's own), and
// Create hands the draft to the sheet. Uses the sheet's internals through window.PF_UI.
(function () {
  'use strict';
  const U = () => window.PF_UI;
  const S = () => window.PF_SRD;
  const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const SHORT = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };
  // Feats come before skills: feats and traits change skill bonuses and add class skills
  const STEPS = ['Start', 'Race & background', 'Class', 'Abilities', 'Feats', 'Skills', 'Gold & details', 'Review'];
  const ST = { name: 0, race: 1, cls: 2, abil: 3, feats: 4, skills: 5, gold: 6, review: 7 };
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

  function fresh() {
    return { step: 0, name: '', player: '', off: [], skillSystem: 'Standard Skills', minSkillRanks: false, woundThresholds: false, race: '', flex: '', cls: '', arch: '', choices: {}, align: '', deity: '', fcb: 'hp',
      method: 'pb', budget: 15, pb: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, rolls: [], assign: {}, manual: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      skills: {}, spec: [{ detail: '', rank: false }, { detail: '', rank: false }, { detail: '', rank: false }], feats: {},
      // Traits: { n: name, pick: the choice it asks for }; a drawback (when the GM allows one) gives a third
      traits: [], drawback: false, drawbackText: '', tq: '', tcat: '', ttopic: '', tcan: 'yes', tlimit: TRAIT_PAGE,
      gold: 'avg', goldRoll: '', goldCustom: '', hpFormula: 'Average round up (1st level max)', languages: null, gender: '', age: '', height: '', weight: '', xpTrack: 'Medium' };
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
  function classGold() {
    const dice = GOLD[baseClass(W.cls)];
    if (W.gold === 'custom' || !dice) return Math.max(0, Math.round(+W.goldCustom || 0));
    if (W.gold === 'roll' && +W.goldRoll) return +W.goldRoll;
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
    Object.assign(ch.settings, { disabledSources: W.off.slice(), skillSystem: W.skillSystem, minSkillRanks: !!W.minSkillRanks, woundThresholds: !!W.woundThresholds });
    const hit = racePreset();
    if (hit) {
      U().applyRaceTo(ch, hit.preset, hit.name, 'all');
      if (ch.race.flex && ABIL.includes(W.flex)) ch.race.flexAbility = W.flex;
    }
    const sc = scores();
    for (const a of ABIL) ch.abilities[a].base = sc[a];
    if (W.method === 'pb') ch.build.pointBuy = W.budget;
    if (W.cls) {
      ch.classes[0] = { name: W.cls, level: 1, archetypes: W.arch ? [W.arch] : [], choices: Object.entries(W.choices).flatMap(([g, ns]) => ns.filter(Boolean).map(n => ({ g, n }))) };
      if (W.fcb === 'hp') ch.fcb.hp = 1; else if (W.fcb === 'skills') ch.fcb.skills = 1;
      const cd = classData(ch);
      if (cd && cd.perDay && cd.stat) { ch.spellcasting.className = W.cls; ch.spellcasting.ability = String(cd.stat).toLowerCase(); }
    }
    for (const [n, on] of Object.entries(W.skills)) if (on) ch.skills[n] = { ranks: 1, misc: 0 };
    W.spec.forEach((s, k) => { if (ch.specialty[k]) { ch.specialty[k].detail = s.detail; ch.specialty[k].ranks = s.rank ? 1 : 0; } });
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
      ch.feats.push({ level: '1', name: keepTyped ? name : it.n, text: '', bonuses });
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
    ch.languages = W.languages !== null ? W.languages : ch.languages;
    ch.money.gp = startingGold();
    return ch;
  }
  // Run fn with the sheet looking at the draft (prerequisite and trait checks read App.ch / App.d)
  function withDraft(ch, d, fn) {
    const { App } = U();
    const keep = [App.ch, App.d];
    App.ch = ch; App.d = d;
    try { return fn(); } finally { App.ch = keep[0]; App.d = keep[1]; }
  }

  // Feats at 1st level: the usual one, plus a race's or class's bonus feat
  function featSlots(ch) {
    const slots = [{ key: 'lvl1', label: '1st-level feat' }];
    const hit = racePreset();
    const rf = hit ? hit.preset.features.map(f => String(f[0]).toLowerCase()) : [];
    if (rf.includes('bonus feat')) slots.push({ key: 'race', label: `${hit.name} bonus feat` });
    if (rf.includes('adaptability')) slots.push({ key: 'adapt', label: 'Adaptability (Skill Focus as a bonus feat)', fixed: 'Skill Focus', skill: true });
    const sp = S();
    if (W.cls && sp && sp.loaded('classes')) {
      const cf = sp.classFeatures(W.cls, 1);
      const bonus = cf ? cf.features.find(f => f.level === 1 && /^bonus feats?\b/i.test(f.name)) : null;
      if (bonus) slots.push({ key: 'class', label: `${W.cls} bonus feat${/^fighter/i.test(W.cls) ? ' (a combat feat)' : /^monk/i.test(W.cls) ? ' (from the monk list)' : ''}` });
    }
    return slots;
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
      try { body = withDraft(ch, d, () => [stepName, stepRace, stepClass, stepAbilities, stepFeats, stepSkills, stepDetails, stepReview][W.step](ch, d)); } catch (err) {
        console.error(err);
        body = `<p class="warn-text">This step couldn't be drawn (${esc(err.message)}). Try another step.</p>`;
      }
    }
    const nav = STEPS.map((s, k) => `<button class="cw-tab${k === W.step ? ' on' : ''}${done(k, ch, d) ? ' done' : ''}" data-cw-act="go" data-k="${k}"${k === W.step ? ' aria-current="step"' : ''}>${k + 1}. ${esc(s)}</button>`).join('');
    dlg.innerHTML = `<div class="cw-head"><h2>New character</h2><button class="icon-btn" data-cw-act="close" aria-label="Close">✕</button></div>
      <nav class="cw-steps" aria-label="Steps">${nav}</nav>
      <div class="cw-body"><div class="cw-main">${body}</div><aside class="cw-side">${d ? side(ch, d) : ''}</aside></div>
      <div class="actions cw-actions">${W.step === 0 ? '<button class="btn ghost" data-cw-act="blank" title="Skip the wizard and fill in the sheet yourself">Blank sheet instead</button>' : `<button class="btn" data-cw-act="back">← Back</button>`}
        <span class="cw-spacer"></span>
        ${W.step < STEPS.length - 1 ? `<button class="btn primary" data-cw-act="next">Next: ${esc(STEPS[W.step + 1])} →</button>` : `<button class="btn primary" data-cw-act="create">Create ${esc(W.name.trim() || 'character')}</button>`}</div>`;
    const main = dlg.querySelector('.cw-main');
    if (main) main.scrollTop = scroll;
    if (focus) {
      const el = dlg.querySelector(`[data-cw="${CSS.escape(focus.k)}"]`);
      if (el) { el.focus(); try { if (focus.s !== null && focus.s !== undefined) el.setSelectionRange(focus.s, focus.e); } catch (err) { /* not a text box */ } }
    }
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
      case ST.gold: return !!W.cls && (W.gold !== 'custom' || W.goldCustom !== '');
      default: return false;
    }
  }

  function side(ch, d) {
    const { esc } = U();
    const cls = W.cls ? `${W.cls}${W.arch ? ` (${W.arch})` : ''} 1` : 'no class yet';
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
        <tr><td class="l">Gold</td><td>${ch.money.gp} gp</td></tr>
      </tbody></table>
      ${W.method === 'pb' ? pbStatus() : ''}`;
  }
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
      </div>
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
      ${traitsSection(ch)}`;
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
    const fcb = [['hp', '+1 hit point'], ['skills', '+1 skill rank'], ['none', 'Neither (I\'ll pick another bonus later)']].map(([v, l]) => `<label class="inline"><input type="radio" name="cw-fcb" data-cw="fcb" value="${v}"${W.fcb === v ? ' checked' : ''}> ${l}</label>`).join('');
    return `<h3>Class</h3>
      <label class="field">Class<select data-cw="cls"><option value="">— choose a class —</option>${sel}</select></label>
      ${alNote}${deityNote}${info}${arch}${choices}
      ${W.cls ? `<div class="field"><span>Favored class bonus <span class="muted small">(${esc(W.cls)} is your favored class)</span></span><div class="inline">${fcb}</div></div>` : ''}`;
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
    return `<h3>Ability scores</h3><div class="chips">${method}</div>${tools}${table}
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
    const main = d.skills.filter(shown).map(s => row(s, `<input type="checkbox" data-cw="skill:${esc(s.name)}"${s.ranks ? ' checked' : ''} aria-label="A rank in ${esc(s.name)}">`, esc(s.label || s.name))).join('');
    const spec = (d.specialty || []).map((s, k) => (shown(s) ? row(s, `<input type="checkbox" data-cw="spec:${k}"${s.ranks ? ' checked' : ''} aria-label="A rank in ${esc(s.name)}">`,
      `${esc(s.name)} <input type="text" class="cw-spec" data-cw="specd:${k}" value="${esc(W.spec[k].detail)}" placeholder="which?" aria-label="${esc(s.name)} what">`) : '')).join('');
    const bgLeft = r.background ? r.bgAvailable - r.bgUsed : 0;
    const bg = r.background ? `<p>Background skills (<span class="tag">background</span>): <strong>${r.bgAvailable}</strong> more ranks for those only: ${bgLeft > 0 ? `<strong>${bgLeft}</strong> left` : '<span class="ok-text">✓ all spent</span>'}. Background ranks beyond these come out of your ${r.available} adventuring ranks.</p>` : '';
    return `<h3>Skills</h3>
      <p>You have <strong>${r.available}</strong> ${r.background ? 'adventuring ' : ''}skill rank${r.available === 1 ? '' : 's'} at 1st level: ${left === 0 ? '<span class="ok-text">✓ all spent</span>' : left > 0 ? `<strong>${left}</strong> left` : `<span class="warn-text">${-left} too many</span>`}.${r.background ? '' : ''}
      ${bg}
        <span class="small muted">At 1st level a skill can have one rank. A class skill gets +3 once it has a rank.</span></p>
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

  function stepDetails(ch, d) {
    const { esc, M } = U();
    const dice = GOLD[baseClass(W.cls)];
    const intMod = d.abilities.int.mod;
    const gold = dice ? [['avg', `Average: ${dice * 35} gp`], ['roll', `Roll ${dice}d6 × 10${+W.goldRoll ? `: <strong>${W.goldRoll} gp</strong>` : ''}`], ['custom', 'Another amount']]
      .map(([v, l]) => `<label class="inline"><input type="radio" name="cw-gold" data-cw="gold" value="${v}"${W.gold === v ? ' checked' : ''}> ${l}</label>`).join('') + (W.gold === 'roll' ? ` <button class="btn small" data-cw-act="roll-gold">${+W.goldRoll ? 'Roll again' : 'Roll'}</button>` : '')
      : '<span class="small muted">The sheet doesn\'t know this class\'s starting gold: type it below.</span>';
    const custom = !dice || W.gold === 'custom' ? `<label class="field" style="max-width:12em">Gold (gp)<input type="number" class="n" min="0" data-cw="goldCustom" value="${esc(W.goldCustom)}"></label>` : '';
    const langs = W.languages !== null ? W.languages : ch.languages;
    const tg = pickedTraits().find(t => t.info && t.info.gold);
    const goldNote = tg ? `<p class="small">${tg.info.gold > classGold() ? `<span class="ok-text">✓</span> <strong>${esc(tg.it.n)}</strong>: you start with ${tg.info.gold} gp instead.` : `${esc(tg.it.n)} gives ${tg.info.gold} gp, less than this, so your class's gold is used.`}</p>` : '';
    const sentenceWith = (txt, re) => (String(txt).replace(/([.!?])\s+/g, '$1\n').split('\n').find(x => re.test(x)) || '').trim();
    const tl = pickedTraits().filter(t => t.info && t.info.lang);
    const langNote = tl.length ? `<p class="small">${tl.map(t => `<strong>${esc(t.it.n)}</strong>: ${esc(sentenceWith(t.it.d, /language/i))}`).join('<br>')}</p>` : '';
    return `<h3>Starting gold</h3><div class="inline">${gold}</div>${custom}${goldNote}
      <p class="small muted">You'll spend it on the Gear tab: the <strong>Item Finder</strong> adds weapons, armor and gear from the rules, and puts each one in the right place.</p>
      <h3>Languages</h3>
      <label class="field">Languages<input type="text" data-cw="languages" value="${esc(langs)}" autocomplete="off"></label>
      <p class="small muted">Your race's languages, plus ${intMod > 0 ? `<strong>${intMod}</strong> bonus language${intMod === 1 ? '' : 's'} for your Intelligence (your race lists which)` : 'no bonus languages (Intelligence modifier 0 or less)'}.</p>${langNote}
      <h3>About you <span class="small muted">(optional)</span></h3>
      <div class="fields">
        <label class="field">Gender<input type="text" data-cw="gender" value="${esc(W.gender)}" autocomplete="off"></label>
        <label class="field">Age<input type="text" data-cw="age" value="${esc(W.age)}" autocomplete="off"></label>
        <label class="field">Height<input type="text" data-cw="height" value="${esc(W.height)}" autocomplete="off"></label>
        <label class="field">Weight<input type="text" data-cw="weight" value="${esc(W.weight)}" autocomplete="off"></label>
      </div>`;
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
    return out;
  }
  function stepReview(ch, d) {
    const { esc } = U();
    const probs = problems(ch, d);
    const skills = d.skills.concat(d.specialty || []).filter(s => s.ranks).map(s => `${s.label || s.name} ${s.total === null ? '' : sg(s.total)}`);
    return `<h3>Review</h3>
      ${probs.length ? `<div class="cw-card warn"><p class="small"><strong>Not finished</strong> (you can still create the character and finish on the sheet):</p><ul class="small">${probs.map(([k, t]) => `<li>${esc(t)} <button class="btn small ghost" data-cw-act="go" data-k="${k}">Go</button></li>`).join('')}</ul></div>` : '<p class="ok-text">✓ Everything the wizard asks for is filled in.</p>'}
      <table class="mini cw-review"><tbody>
        <tr><td class="l">Race</td><td>${esc(W.race || '—')}${ch.race.flex && W.flex ? ` (+2 ${esc(SHORT[W.flex])})` : ''}</td></tr>
        <tr><td class="l">Class</td><td>${esc(W.cls ? `${W.cls} 1` : '—')}${W.arch ? ` · ${esc(W.arch)}` : ''}${Object.values(W.choices).flat().filter(Boolean).length ? ` · ${esc(Object.values(W.choices).flat().filter(Boolean).join(', '))}` : ''}</td></tr>
        <tr><td class="l">Alignment</td><td>${esc(W.align || '—')}${W.deity ? ` · ${esc(W.deity)}` : ''}</td></tr>
        <tr><td class="l">Skills</td><td>${esc(skills.join(', ') || '—')}</td></tr>
        <tr><td class="l">Feats</td><td>${esc(ch.feats.map(f => f.name).join(', ') || '—')}</td></tr>
        <tr><td class="l">Traits</td><td>${esc(ch.traits.map(t => (t.kind === 'Drawback' ? 'Drawback: ' : '') + String(t.text).split(':')[0]).join(', ') || '—')}</td></tr>
        <tr><td class="l">Languages</td><td>${esc(ch.languages || '—')}</td></tr>
        <tr><td class="l">Gold</td><td>${ch.money.gp} gp</td></tr>
      </tbody></table>
      <p class="small muted">Create adds the character to this browser's list, fills in class features, feat and trait text with their standard bonuses, and lists what's left (gear, spells…).</p>`;
  }

  // ----- Events
  function setVal(k, v, t) {
    let m;
    if ((m = /^choice:(.+):(\d+)$/.exec(k))) { const a = (W.choices[m[1]] || []).slice(); a[+m[2]] = v; W.choices[m[1]] = a; return; }
    if ((m = /^assign:(\w+)$/.exec(k))) { W.assign[m[1]] = v; return; }
    if ((m = /^manual:(\w+)$/.exec(k))) { W.manual[m[1]] = Math.max(1, Math.min(30, Math.round(+v || 0))) || 10; return; }
    if ((m = /^skill:(.+)$/.exec(k))) { W.skills[m[1]] = t.checked; return; }
    if ((m = /^spec:(\d+)$/.exec(k))) { W.spec[+m[1]].rank = t.checked; return; }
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
    if (k === 'race' && v !== W.race) { W.flex = ''; W.languages = null; W.feats.race = ''; W.feats.adapt = ''; }
    if (k === 'budget') v = +v;
    W[k] = v;
  }
  // Text boxes redraw when you leave them (or pick from a list); everything else redraws at once
  const TYPED = /^(name|player|deity|languages|gender|age|height|weight|goldCustom|drawbackText|feat:\w+|specd:\d+|manual:\w+)$/;
  // A trait's choice is a list (redraws at once) or a text box (redraws when you leave it)
  const typed = (k, t) => TYPED.test(k) || (/^tpick:/.test(k) && t.tagName === 'INPUT');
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
    if (act === 'next') W.step = Math.min(STEPS.length - 1, W.step + 1);
    if (act === 'back') W.step = Math.max(0, W.step - 1);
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
    if (act === 'roll-gold') { const n = GOLD[baseClass(W.cls)] || 0; let t = 0; for (let k = 0; k < n; k++) t += d6(); W.goldRoll = String(t * 10); }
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
      await S().ensure(['feats', 'traits', 'classes', 'archetypes', 'choices']);
      for (let i = 0; i < App.ch.feats.length; i++) { try { await UI.srdAutofill(`feats/${i}/name`, true); } catch (e) { /* stays as typed */ } }
      await UI.addClassFeatures(true);
    } catch (e) { console.error(e); }
    UI.changed(true);
    const d = App.d;
    const todo = [];
    const TAB = { [ST.race]: 'race', [ST.feats]: 'feats', [ST.skills]: 'skills' };
    for (const [k, t] of left) todo.push([TAB[k] || 'character', t]);
    todo.push(['features', `Buy your gear with ${App.ch.money.gp} gp: the Item Finder on the Gear tab adds weapons, armor and kit`]);
    if (d.spells && d.spells.data) todo.push(['spells', 'Choose your spells (0-level and 1st-level) on the Spells tab: the Spellbook finds and adds them']);
    if (/^(druid|ranger|hunter|cavalier|wizard|witch|summoner)/i.test(W.cls)) todo.push(['companion', 'Set up your companion, familiar or eidolon on the Companion tab, if your class gives one']);
    todo.push(['character', 'Check Class Features for any other 1st-level choices']);
    todo.push(['notes', 'Write a little about your background (Notes tab)']);
    App.ch.build = Object.assign({}, App.ch.build, { todo: todo.map(([tab, t]) => ({ tab, t, done: false })) });
    UI.changed(true);
    dlg.innerHTML = `<h2>${esc(App.ch.info.name)} is ready</h2>
      <p>${esc([App.ch.info.race, W.cls ? `${W.cls} 1` : '', App.ch.info.alignment].filter(Boolean).join(' · '))}. ${d.hp.max} hit points, AC ${d.ac.total}.</p>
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
