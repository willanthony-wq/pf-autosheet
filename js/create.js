// New-character wizard: race, class, ability scores, skills, feats and traits, starting gold and details, then a review.
// It builds a draft character from its answers on every change (so the numbers on the side are the sheet's own), and
// Create hands the draft to the sheet. Uses the sheet's internals through window.PF_UI.
(function () {
  'use strict';
  const U = () => window.PF_UI;
  const S = () => window.PF_SRD;
  const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const SHORT = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };
  const STEPS = ['Name', 'Race', 'Class', 'Abilities', 'Skills', 'Feats & traits', 'Gold & details', 'Review'];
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
    return { step: 0, name: '', player: '', race: '', flex: '', cls: '', arch: '', choices: {}, align: '', deity: '', fcb: 'hp',
      method: 'pb', budget: 15, pb: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, rolls: [], assign: {}, manual: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      skills: {}, spec: [{ detail: '', rank: false }, { detail: '', rank: false }, { detail: '', rank: false }], feats: {}, traits: ['', ''],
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
  function startingGold() {
    const dice = GOLD[baseClass(W.cls)];
    if (W.gold === 'custom' || !dice) return Math.max(0, Math.round(+W.goldCustom || 0));
    if (W.gold === 'roll' && +W.goldRoll) return +W.goldRoll;
    return dice * 35;
  }
  function draft() {
    const { M } = U();
    const ch = M.blankCharacter();
    const i = ch.info;
    i.name = W.name.trim() || 'New character';
    Object.assign(i, { player: W.player, alignment: W.align, deity: W.deity, gender: W.gender, ageYears: W.age, height: W.height, weight: W.weight, hpFormula: W.hpFormula, xpTrack: W.xpTrack });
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
    for (const slot of featSlots(ch)) {
      const n = String(W.feats[slot.key] || '').trim();
      if (n) ch.feats.push({ level: '1', name: slot.fixed ? `${slot.fixed} (${n})` : n, text: '', bonuses: [] });
    }
    for (const t of W.traits) if (String(t || '').trim()) ch.traits.push({ kind: 'Trait', text: t.trim(), bonuses: [] });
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
    }
    return dlg;
  }
  function confirmLeave() { return W && (W.step === 0 && !W.name && !W.race && !W.cls) ? true : confirm('Close the new-character wizard? Your answers will be lost.'); }

  function draw() {
    const { E, esc } = U();
    const dlg = dialogEl();
    const focus = document.activeElement && dlg.contains(document.activeElement) && document.activeElement.dataset.cw ? { k: document.activeElement.dataset.cw, s: document.activeElement.selectionStart, e: document.activeElement.selectionEnd } : null;
    const scroll = (dlg.querySelector('.cw-main') || {}).scrollTop || 0;
    const ch = draft();
    let d = null;
    try { d = E.compute(ch); } catch (err) { console.error(err); }
    // Steps draw with the draft as the sheet's current character (class lists, prerequisite and trait checks read it)
    let body = '<p class="warn-text">Something went wrong working out the numbers. Try another choice.</p>';
    if (d) {
      try { body = withDraft(ch, d, () => [stepName, stepRace, stepClass, stepAbilities, stepSkills, stepFeats, stepDetails, stepReview][W.step](ch, d)); } catch (err) {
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
      case 0: return !!W.name.trim();
      case 1: return !!W.race && (!ch.race.flex || !!W.flex);
      case 2: return !!W.cls && !!W.align;
      case 3: return W.method === 'pb' ? pbSpent() === +W.budget : W.method === 'roll' ? ABIL.every(a => W.assign[a] !== undefined && W.assign[a] !== '') : true;
      case 4: return d.skillRanks.used >= d.skillRanks.available && d.skillRanks.available > 0;
      case 5: return featSlots(ch).every(s => String(W.feats[s.key] || '').trim());
      case 6: return !!W.cls && (W.gold !== 'custom' || W.goldCustom !== '');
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
    const { esc } = U();
    return `<h3>Who are you making?</h3>
      <p class="small muted">This wizard builds a 1st-level character one step at a time. The numbers on the right are worked out by the sheet as you go. You can jump between steps with the tabs above, and change anything on the sheet afterwards.</p>
      <div class="fields">
        <label class="field">Character name<input type="text" data-cw="name" value="${esc(W.name)}" placeholder="e.g. Seoni" autocomplete="off"></label>
        <label class="field">Player<input type="text" data-cw="player" value="${esc(W.player)}" autocomplete="off"></label>
      </div>
      <p class="small muted">Already have a character? Close this and use <strong>Import</strong> for a Google Sheets Autosheet (.xlsx), a Hero Lab portfolio (.por) or a saved .json file.</p>`;
  }

  function stepRace(ch) {
    const { esc, M } = U();
    const R = window.PF_RACES;
    if (!R.loaded()) { R.load().then(() => { if (W && W.step === 1) draw(); }); }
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
    return `<h3>Race</h3>
      <label class="field">Race<select data-cw="race"><option value="">— choose a race —</option>${opts}</select></label>
      ${R.loaded() ? '' : '<p class="small muted">Loading more races…</p>'}
      ${info || '<p class="small muted">The core races come first, then the Advanced Race Guide races (switch books on or off on the Settings tab).</p>'}`;
  }

  function stepClass(ch, d) {
    const { esc, classOptions } = U();
    const sp = S();
    if (sp && !(sp.loaded('classes') && sp.loaded('archetypes') && sp.loaded('choices'))) sp.ensure(['classes', 'archetypes', 'choices']).then(() => { if (W && W.step === 2) draw(); });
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
    // Alignment (with what the class allows)
    const req = window.PF_BUILD.CLASS_ALIGN[W.cls];
    const al = ALIGNS.map(([c, l]) => {
      const bad = req && !req[0].includes(c);
      return `<label class="cw-al${W.align === c ? ' on' : ''}${bad ? ' bad' : ''}" title="${esc(l)}${bad ? `: a ${esc(W.cls)} must be ${esc(req[1])}` : ''}"><input type="radio" name="cw-al" data-cw="align" value="${c}"${W.align === c ? ' checked' : ''}${bad ? ' disabled' : ''}> ${c}</label>`;
    }).join('');
    const alWarn = req && W.align && !req[0].includes(W.align) ? `<p class="small warn-text">⚠ A ${esc(W.cls)} must be ${esc(req[1])}.</p>` : req ? `<p class="small muted">A ${esc(W.cls)} must be ${esc(req[1])}.</p>` : '';
    const fcb = [['hp', '+1 hit point'], ['skills', '+1 skill rank'], ['none', 'Neither (I\'ll pick another bonus later)']].map(([v, l]) => `<label class="inline"><input type="radio" name="cw-fcb" data-cw="fcb" value="${v}"${W.fcb === v ? ' checked' : ''}> ${l}</label>`).join('');
    return `<h3>Class</h3>
      <label class="field">Class<select data-cw="cls"><option value="">— choose a class —</option>${sel}</select></label>
      ${info}${arch}${choices}
      ${W.cls ? `<div class="field"><span>Favored class bonus <span class="muted small">(${esc(W.cls)} is your favored class)</span></span><div class="inline">${fcb}</div></div>` : ''}
      <h3>Alignment and faith</h3>
      <div class="cw-align" role="radiogroup" aria-label="Alignment">${al}</div>${alWarn}
      <label class="field">Deity <span class="muted small">(optional${/^(cleric|warpriest|inquisitor|paladin|antipaladin)/i.test(W.cls) ? ', but your class serves one' : ''})</span><input type="text" data-cw="deity" value="${esc(W.deity)}" autocomplete="off"></label>`;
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
    const row = (s, ctl, label) => `<tr class="${s.ranks ? 'on' : ''}"><td class="cw-ck">${ctl}</td><td class="l">${label}${s.isClass ? ' <span class="tag" title="Class skill: +3 once it has a rank">class</span>' : ''}${s.trained && !s.ranks ? ' <span class="small muted" title="Can\'t be used without a rank">trained only</span>' : ''}</td><td class="small muted">${esc(s.ability)}</td><td>${s.total === null ? '—' : sg(s.total)}</td></tr>`;
    const shown = s => !W.classOnly || s.isClass || s.ranks;
    const main = d.skills.filter(shown).map(s => row(s, `<input type="checkbox" data-cw="skill:${esc(s.name)}"${s.ranks ? ' checked' : ''} aria-label="A rank in ${esc(s.name)}">`, esc(s.label || s.name))).join('');
    const spec = (d.specialty || []).map((s, k) => (shown(s) ? row(s, `<input type="checkbox" data-cw="spec:${k}"${s.ranks ? ' checked' : ''} aria-label="A rank in ${esc(s.name)}">`,
      `${esc(s.name)} <input type="text" class="cw-spec" data-cw="specd:${k}" value="${esc(W.spec[k].detail)}" placeholder="which?" aria-label="${esc(s.name)} what">`) : '')).join('');
    return `<h3>Skills</h3>
      <p>You have <strong>${r.available}</strong> skill rank${r.available === 1 ? '' : 's'} at 1st level: ${left === 0 ? '<span class="ok-text">✓ all spent</span>' : left > 0 ? `<strong>${left}</strong> left` : `<span class="warn-text">${-left} too many</span>`}.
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
    if (sp && !(sp.loaded('feats') && sp.loaded('traits') && sp.loaded('classes'))) sp.ensure(['feats', 'traits', 'classes']).then(() => { if (W && W.step === 5) draw(); });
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
    // Traits: two, from different categories
    const traits = sp && sp.loaded('traits') ? sp.list('traits').filter(x => U().srdOn(x)) : [];
    const TB = window.PF_TRAITBOOK;
    const tdl = `<datalist id="cw-traits">${traits.map(x => `<option value="${esc(x.n)}">${esc(x.t || '')}</option>`).join('')}</datalist>`;
    const tslots = W.traits.map((t, k) => {
      const it = t && sp && sp.loaded('traits') ? sp.find('traits', String(t).split(':')[0].trim()) : null;
      const why = it && TB && TB.blocked ? withDraft(ch, d, () => TB.blocked(it)) : '';
      return `<div class="cw-feat"><label class="field">Trait ${k + 1}<input type="text" data-cw="trait:${k}" list="cw-traits" value="${esc(t)}" placeholder="Type a trait or pick from the list" autocomplete="off"></label>
        ${it ? `${why ? `<span class="warn-text small">⚠ ${esc(why)}</span> ` : ''}<span class="small muted">${esc(it.t || '')}</span><div class="small">${esc(String(it.d || '').slice(0, 300))}${String(it.d || '').length > 300 ? '…' : ''}</div>` : t ? '<span class="small muted">Not in the rules data: it\'s added as typed.</span>' : ''}</div>`;
    }).join('');
    return `<h3>Feats</h3>
      <p class="small muted">The list shows the feats you qualify for with the choices so far (scores, skills, race, class).
        <label class="inline"><input type="checkbox" data-cw="allFeats"${W.allFeats ? ' checked' : ''}> Show all feats</label>
        ${opts ? '' : ' Loading feats…'} After you create the character, the <strong>Feat Finder</strong> on the Feats tab searches them all by what they do.</p>
      ${slots}${dl}
      <h3>Traits</h3>
      <p class="small muted">Most games start with two traits, from different categories (ask your GM). The Trait Finder on the Character tab searches them by what they do.</p>
      ${tslots}${tdl}`;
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
    return `<h3>Starting gold</h3><div class="inline">${gold}</div>${custom}
      <p class="small muted">You'll spend it on the Gear tab: the <strong>Item Finder</strong> adds weapons, armor and gear from the rules, and puts each one in the right place.</p>
      <h3>Languages</h3>
      <label class="field">Languages<input type="text" data-cw="languages" value="${esc(langs)}" autocomplete="off"></label>
      <p class="small muted">Your race's languages, plus ${intMod > 0 ? `<strong>${intMod}</strong> bonus language${intMod === 1 ? '' : 's'} for your Intelligence (your race lists which)` : 'no bonus languages (Intelligence modifier 0 or less)'}.</p>
      <h3>Hit points and XP</h3>
      <div class="fields">
        <label class="field">Hit points<select data-cw="hpFormula">${M.HP_FORMULAS.map(f => `<option${f === W.hpFormula ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></label>
        <label class="field">XP track<select data-cw="xpTrack">${M.XP.tracks.map(f => `<option${f === W.xpTrack ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></label>
      </div>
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
    if (!W.race) out.push([1, 'No race chosen']);
    else if (ch.race.flex && !W.flex) out.push([1, 'Pick the ability for your race\'s +2']);
    if (!W.cls) out.push([2, 'No class chosen']);
    if (!W.align) out.push([2, 'No alignment chosen']);
    const req = window.PF_BUILD.CLASS_ALIGN[W.cls];
    if (req && W.align && !req[0].includes(W.align)) out.push([2, `A ${W.cls} must be ${req[1]}`]);
    if (W.method === 'pb' && pbSpent() !== +W.budget) out.push([3, `Point buy: ${pbSpent()} of ${W.budget} points spent`]);
    if (W.method === 'roll' && !ABIL.every(a => W.assign[a] !== undefined && W.assign[a] !== '')) out.push([3, W.rolls.length ? 'Put a roll on every ability' : 'Roll your ability scores']);
    const left = d.skillRanks.available - d.skillRanks.used;
    if (left > 0) out.push([4, `${left} skill rank${left === 1 ? '' : 's'} not spent`]);
    if (left < 0) out.push([4, `${-left} skill rank${left === -1 ? '' : 's'} too many`]);
    const fs = featSlots(ch).filter(s => !String(W.feats[s.key] || '').trim());
    if (fs.length) out.push([5, `${fs.length} feat${fs.length === 1 ? '' : 's'} not chosen`]);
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
        <tr><td class="l">Traits</td><td>${esc(ch.traits.map(t => t.text).join(', ') || '—')}</td></tr>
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
    if ((m = /^trait:(\d+)$/.exec(k))) { W.traits[+m[1]] = v; return; }
    if (k === 'classOnly' || k === 'allFeats') { W[k] = t.checked; return; }
    if (k === 'cls' && v !== W.cls) { W.arch = ''; W.choices = {}; W.feats.class = ''; W.align = window.PF_BUILD.CLASS_ALIGN[v] && W.align && !window.PF_BUILD.CLASS_ALIGN[v][0].includes(W.align) ? '' : W.align; }
    if (k === 'race' && v !== W.race) { W.flex = ''; W.languages = null; W.feats.race = ''; W.feats.adapt = ''; }
    if (k === 'budget') v = +v;
    W[k] = v;
  }
  // Text boxes redraw when you leave them (or pick from a list); everything else redraws at once
  const TYPED = /^(name|player|deity|languages|gender|age|height|weight|goldCustom|feat:\w+|trait:\d+|specd:\d+|manual:\w+)$/;
  function onInput(e) {
    const t = e.target, k = t.dataset && t.dataset.cw;
    if (!k || !W) return;
    setVal(k, t.type === 'checkbox' ? t.checked : t.value, t);
    // A pick from a datalist arrives as an input event without a keystroke
    const picked = (k.startsWith('feat:') || k.startsWith('trait:')) && (!e.inputType || e.inputType === 'insertReplacementText');
    if (!TYPED.test(k) || picked) draw();
    else if (k === 'name') { const who = dialogEl().querySelector('.cw-who strong'); if (who) who.textContent = W.name.trim() || 'New character'; }
  }
  function onChange(e) {
    const t = e.target, k = t.dataset && t.dataset.cw;
    if (!k || !W || !TYPED.test(k)) return;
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
      for (let i = 0; i < App.ch.traits.length; i++) { try { await UI.srdAutofill(`traits/${i}/text`, true); } catch (e) { /* stays as typed */ } }
      await UI.addClassFeatures(true);
    } catch (e) { console.error(e); }
    UI.changed(true);
    const d = App.d;
    const todo = [];
    for (const [k, t] of left) todo.push([['character', 'character', 'character', 'character', 'skills', 'feats', 'character', 'character'][k], t]);
    todo.push(['features', `Buy your gear with ${App.ch.money.gp} gp: the Item Finder on the Gear tab adds weapons, armor and kit`]);
    if (d.spells && d.spells.data) todo.push(['spells', 'Choose your spells (0-level and 1st-level) on the Spells tab: the Spellbook finds and adds them']);
    if (/^(druid|ranger|hunter|cavalier|wizard|witch|summoner)/i.test(W.cls)) todo.push(['companion', 'Set up your companion, familiar or eidolon on the Companion tab, if your class gives one']);
    todo.push(['character', 'Check Class Features for any other 1st-level choices']);
    todo.push(['notes', 'Write a little about your background (Notes tab)']);
    dlg.innerHTML = `<h2>${esc(App.ch.info.name)} is ready</h2>
      <p>${esc([App.ch.info.race, W.cls ? `${W.cls} 1` : '', App.ch.info.alignment].filter(Boolean).join(' · '))}. ${d.hp.max} hit points, AC ${d.ac.total}.</p>
      <h3>Still to do</h3><ul class="lu-todo">${todo.map(([tab, t]) => `<li>${esc(t)} <button class="btn small" data-cw-done="${tab}">Go</button></li>`).join('')}</ul>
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
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  window.PF_CREATE = { open };
})();
