// Corrections applied on top of the audit decisions when tools/build_rules.js runs, each with its reason.
// out: the built entries ({ k, o, c, n, r }); items: every audited item (to add a rule to an item decided null).
module.exports = function fixups(out, items) {
  const log = [];
  const find = (k, o, n) => out.find(e => e.k === k && e.o.toLowerCase() === o.toLowerCase() && e.n.toLowerCase() === n.toLowerCase());
  const ensure = (k, o, n, r) => {
    let e = find(k, o, n);
    if (!e) { const it = items.find(x => x.kind === k && x.owner.toLowerCase() === o.toLowerCase() && x.name.toLowerCase() === n.toLowerCase()); if (!it) return null; e = { k, o: it.owner, c: it.cls || '', n: it.name, r: {} }; out.push(e); }
    Object.assign(e.r, r);
    return e;
  };
  // Extra feats: the numbers the feats' own text gives (verify.js compares them)
  const extraFix = { 'extra arcane pool': 2, 'extra summons': 1 };
  for (const e of out) for (const x of (e.r.uses && e.r.uses.extra) || []) {
    const want = extraFix[x[0].toLowerCase()];
    if (want !== undefined && x[1] !== want) { log.push(`${e.n}: ${x[0]} ${x[1]} -> ${want}`); x[1] = want; }
  }
  // Warpriest blessings share one pool: 3 + 1/2 warpriest level uses per day, in any combination (Advanced Class Guide).
  // The class feature holds the counter; each blessing power spends one use of it.
  if (ensure('class', 'Warpriest', 'Blessings', { uses: { max: '3 + floor(cls / 2)', unit: 'uses', per: 'day', note: 'Shared by all blessing powers' } })) log.push('Warpriest Blessings: shared pool 3 + 1/2 level');
  let n = 0;
  for (const e of out) if (/\(Blessing\)$/.test(e.o) && e.r.uses) { delete e.r.uses; e.r.cost = { from: 'Blessings', n: 1 }; n++; }
  if (n) log.push(`${n} blessing powers spend 1 use of Blessings`);
  // Natural armor bonuses don't stack with each other: type them Natural Armor (the dragon disciple's increase stacks, so it
  // stays untyped)
  let nat = 0;
  for (const e of out) for (const b of e.r.bonuses || []) if (b.target === 'nat' && b.type === 'Untyped (stacks)' && !/increase/i.test(b.text || '')) {
    b.type = 'Natural Armor'; nat++;
    if (/typed Untyped because no natural type/i.test(e.r.note || '')) delete e.r.note;   // the audit's note from before the type existed
  }
  if (nat) log.push(`${nat} natural armor bonuses typed Natural Armor`);
  const S = 'Shield';
  // Shield bonuses the audit could only note (no Shield type then), from the full text
  const sa = find('class', 'Summoner', 'Shield Ally');
  if (sa) { sa.r.bonuses = (sa.r.bonuses || []).filter(b => b.target !== 'note').concat({ target: 'ac', value: 'cls >= 12 ? 4 : 2', type: S, situational: true, text: "Within eidolon's reach" }); delete sa.r.note; log.push('Shield Ally: shield bonus to AC'); }
  for (const [n, v] of [['Shielded Meld', 2], ['Greater Shielded Meld', 4]]) { const e = find('archetype', 'Synthesist', n); if (e) for (const b of e.r.bonuses || []) if (b.target === 'ac') { b.type = S; log.push(`${n}: Shield type`); } }
  const il = find('archetype', 'Monk of the Sacred Mountain', 'Iron Limb Defense');
  if (il) { il.r.bonuses = [{ target: 'ac', value: 2, type: S, situational: true, text: 'Started and ended the turn in the same space' }, { target: 'cmd', value: 2, type: S, situational: true, text: 'Started and ended the turn in the same space' },
    { target: 'ac', value: 4, type: S, situational: true, text: 'Same space, 1 ki spent (swift)' }, { target: 'cmd', value: 4, type: S, situational: true, text: 'Same space, 1 ki spent (swift)' }]; il.r.note = 'The 1 ki cost is only for the +4 option'; log.push('Iron Limb Defense: shield bonus to AC and CMD (+2, or +4 for 1 ki)'); }
  const ss = find('choice', 'magus / Magus arcana', 'Spell Shield');
  if (ss) { ss.r.bonuses = [{ target: 'ac', value: 'max(0, int)', type: S, situational: true, text: 'Until the end of your next turn' }]; log.push('Spell Shield: shield bonus equal to Int'); }
  // Inherent bonus, from the full text: "+2 inherent bonus to your Strength at 9th, +4 at 13th, +6 at 17th"
  if (ensure('choice-power', 'Abyssal (Bloodline)', 'Strength of the Abyss', { bonuses: [{ target: 'str', value: 'cls >= 17 ? 6 : cls >= 13 ? 4 : 2', type: 'Inherent', situational: false, text: 'Abyssal bloodline' }] })) log.push('Strength of the Abyss: inherent Strength');
  // Pools counted in skill ranks (formulas can name a skill's ranks since ranks_<skill> was added)
  // ----- From the owner's review of the audit's judgment calls (November 2026)
  // Shaman hexes: the class rule is 10 + 1/2 shaman level + Wisdom (Charisma in some hex texts is only a duration);
  // a hex with no saving throw has no DC
  let sh = 0;
  for (const e of out) {
    if (!((e.k === 'choice-pick' && /\(Spirit\)$/.test(e.o)) || /^shaman \/ /.test(e.o))) continue;
    for (const o of [e.r, e.r.roll]) if (o && typeof o.dc === 'string' && /\bcha\b/.test(o.dc)) { o.dc = o.dc.replace(/\bcha\b/, 'wis'); sh++; }
    if (e.r.note) e.r.note = e.r.note.replace(/\+ Cha\)/, '+ Wis)');
  }
  if (sh) log.push(`${sh} shaman hex DCs use Wisdom`);
  const ww = find('choice-pick', 'Wind (Spirit)', 'Wind Ward');
  if (ww && ww.r.dc) { delete ww.r.dc; ww.r.note = 'The ward allows no saving throw'; log.push('Wind Ward: no save DC'); }
  // Snow shroud: once per day at 9th, twice at 17th, three times at 20th; each use lasts up to sorcerer level rounds
  const sn = find('choice-power', 'Boreal (Bloodline)', 'Snow Shroud');
  if (sn) { sn.r.uses = { max: 'cls >= 20 ? 3 : cls >= 17 ? 2 : 1', unit: 'uses', per: 'day', note: 'Each use lasts up to sorcerer level rounds' }; delete sn.r.note; log.push('Snow Shroud: 1/2/3 uses per day, each up to sorcerer level rounds'); }
  // Divine retribution: Reflex half, DC 10 + 1/2 inquisitor level + Wisdom
  const dr = find('choice-power', 'Vengeance Inquisition (Inquisition)', 'Divine Retribution');
  if (dr) { dr.r.dc = '10 + floor(cls / 2) + wis'; dr.r.note = 'Reflex half'; log.push('Divine Retribution: DC 10 + 1/2 level + Wis'); }
  // Touch of Serenity: at least once per day
  const ts = find('feat', 'Feat', 'Touch of Serenity');
  if (ts && ts.r.uses) { ts.r.uses.max = 'max(1, floor(level / 4))'; delete ts.r.uses.note; log.push('Touch of Serenity: at least 1 use'); }
  // Swift Foot: "can be selected up to three times; its effects stack": each copy's +5 ft. stacks
  const sf = find('choice', 'barbarian / Rage power', 'Swift Foot');
  if (sf) { for (const b of sf.r.bonuses || []) if (b.target === 'speed') { b.type = 'Untyped (stacks)'; b.text = 'While raging (+5 ft. per copy, up to 3)'; } sf.r.note = 'Add the rage power once per copy taken (up to 3): each adds 5 ft.'; log.push('Swift Foot: stacks per copy'); }
  // Divine anger: rage as a barbarian of inquisitor level - 3 (greater rage at barbarian 11 = inquisitor 14), like the Rage subdomain
  const da = find('choice-power', 'Anger Inquisition (Inquisition)', 'Divine Anger');
  if (da) {
    const w = 'While raging (divine anger)';
    da.r.bonuses = [{ target: 'str', value: 'cls >= 14 ? 6 : 4', type: 'Morale', situational: true, text: w }, { target: 'con', value: 'cls >= 14 ? 6 : 4', type: 'Morale', situational: true, text: w },
      { target: 'will', value: 'cls >= 14 ? 3 : 2', type: 'Morale', situational: true, text: w }, { target: 'ac', value: -2, type: 'Untyped (stacks)', situational: true, text: w }];
    da.r.note = 'Rage as a barbarian of inquisitor level - 3; rounds stack with barbarian rage rounds';
    log.push('Divine Anger: rage bonuses (barbarian level = inquisitor level - 3)');
  }
  // Savage sailor: Profession (sailor) too, now that a bonus can name one profession
  const ss2 = find('archetype', 'Sea Reaver', 'Savage Sailor');
  if (ss2 && !(ss2.r.bonuses || []).some(b => /prof/i.test(b.skill || ''))) {
    const tmpl = (ss2.r.bonuses || []).find(b => b.target === 'skill');
    if (tmpl) { ss2.r.bonuses.push(Object.assign({}, tmpl, { skill: 'Prof: sailor' })); delete ss2.r.note; log.push('Savage Sailor: Profession (sailor)'); }
  }
  // ----- Paizo FAQ changes the owner approved (November 2026)
  // Vindicator's shield ends when an opponent's attack roll hits the vindicator's AC (APG FAQ)
  const vs = find('class', 'Holy Vindicator', "Vindicator's Shield");
  if (vs) for (const b of vs.r.bonuses || []) if (b.target === 'note') b.text = "Sacred/profane AC bonus equal to your channel energy dice, until an opponent hits your AC with an attack roll (touch attacks count; spells with no attack roll don't), or 24 hours";
  if (vs) log.push("Vindicator's Shield: ends on a hit against AC (FAQ)");
  // Slayer studied target: its +1 (rising at 5, 10, 15, 20) also applies to Bluff, Knowledge, Perception, Sense Motive and Survival (ACG FAQ)
  const KN = ['Arcana', 'Dungeoneering', 'Engineering', 'Geography', 'History', 'Local', 'Nature', 'Nobility', 'Planes', 'Religion'].map(k => 'Kn. ' + k);
  const stSkills = ['Bluff', 'Perception', 'Sense Motive', 'Survival'].concat(KN);
  if (ensure('class', 'Slayer', 'Studied Target', { bonuses: stSkills.map(skill => ({ target: 'skill', skill, value: '1 + floor(cls / 5)', type: 'Untyped (stacks)', situational: true, text: 'Against your studied target (skills)' })), note: 'Attack and damage come from the Studied Target effect; these are its skill bonuses (Paizo FAQ)' })) log.push('Slayer Studied Target: skill bonuses (FAQ)');
  // Ragechemist rage mutagen: the Strength mutagen gives +6 instead of +4 (UC FAQ, in the data's text)
  if (!find('archetype', 'Ragechemist', 'Rage Mutagen')) {
    out.push({ k: 'archetype', o: 'Ragechemist', c: 'alchemist', n: 'Rage Mutagen', r: { bonuses: [{ target: 'str', value: 6, type: 'Alchemical', situational: true, text: 'Strength mutagen (rage mutagen: +6 instead of +4)' }], note: 'Replaces the Strength mutagen\'s +4 (alchemical bonuses don\'t stack, so the +6 counts)' } });
    log.push('Ragechemist Rage Mutagen: Strength mutagen +6 (FAQ)');
  }
  // ----- Abilities that count something other than plain uses (owner asked for each to be checked on its own)
  // Teleports in 5-foot increments: count 5-ft steps (10 ft. per level = 2 steps per level); each extra creature costs the same
  const steps = (k, o, n, perLevel, extra) => {
    const e = find(k, o, n);
    if (!e) return;
    e.r.uses = { max: `${perLevel / 5} * cls`, unit: '5-ft steps', per: 'day' };
    e.r.note = `${perLevel} ft. of teleport per level a day, as 5-ft steps; bringing a willing creature costs the same distance again${extra ? '; ' + extra : ''}`;
    log.push(`${n}: counted in 5-ft steps`);
  };
  steps('choice-power', 'Travel Domain (Domain)', 'Dimensional Hop', 10, 'move action, line of sight needed');
  steps('choice-pick', 'Time (Mystery)', 'Time Hop', 10, 'move action, line of sight needed; oracle level 7 to select');
  steps('choice-power', 'Conjuration School (Arcane school)', 'Dimensional Steps', 30, 'standard action');
  // Lightning lord works as call lightning: 3d6 electricity per bolt (3d10 in stormy weather), Reflex half; DC as a 3rd-level
  // spell (Paizo FAQ: 10 + spell level + the class's casting ability)
  const ll = find('choice-power', 'Weather Domain (Domain)', 'Lightning Lord');
  if (ll) { ll.r.uses = { max: 'cls', unit: 'bolts', per: 'day' }; ll.r.roll = { count: 3, die: 6, label: 'electricity per bolt (3d10 in stormy weather)', dc: '13 + wis' }; ll.r.note = 'Bolts a day = cleric level; any number per standard action, one per creature, targets within 30 ft. of each other; works as call lightning (Reflex half, DC as a 3rd-level spell)'; log.push('Lightning Lord: bolts, 3d6, DC 13 + Wis'); }
  // Aquatic telepathy: suggestion (2nd level) on aquatic or swimming creatures, Cha modifier times a day
  const at = find('choice-power', 'Aquatic (Bloodline)', 'Aquatic Telepathy');
  if (at) { at.r.uses = { max: 'max(0, cha)', unit: 'suggestions', per: 'day' }; at.r.dc = '12 + cha'; at.r.note = 'Suggestion on creatures with a swim speed or the aquatic or water type, Cha modifier times a day (DC as a 2nd-level spell); at 15th level also one demand / greater planar ally request a day (not counted)'; log.push('Aquatic Telepathy: suggestion DC 12 + Cha'); }
  // Tea ceremony: 4 rounds of bardic performance per creature
  const tc = find('archetype', 'Geisha', 'Tea Ceremony');
  if (tc) { tc.r.cost = { from: 'Bardic Performance', n: 4 }; tc.r.note = 'Use once for each creature affected: each spends 4 rounds of bardic performance; 10 minutes to prepare, the effect lasts 10 minutes'; log.push('Tea Ceremony: 4 rounds per creature'); }
  // The rest: what they count and their limits, stated plainly
  const say = (k, o, n, unit, note) => { const e = find(k, o, n); if (e && e.r.uses) { e.r.uses.unit = unit; delete e.r.uses.note; e.r.note = note; } };
  say('archetype', 'Street Performer', 'Quick Change', 'take-20s', 'Take 20 on a Bluff or Disguise check: once a day, +1 per 6 levels beyond 5th. Taking 10 on them and the quick disguise are always available');
  say('class', 'Battle Herald', 'Easy March', 'hours', 'Hours a day allies within 60 ft. can hustle or force march without ill effects = your inspiring command bonus');
  say('choice-power', 'Fey (Bloodline)', 'One with Nature', 'tree strides', 'Tree stride at half range, three times a day, as a move action');
  say('archetype', 'Mobile Fighter', 'Fleet Footed', 'take-20s', 'Take 20 on an Acrobatics check once a day per 5 fighter levels; +10 ft. speed and taking 10 on Acrobatics are always on');
  say('archetype', 'Roughrider', 'Relentless Steed', 'rerolls', 'Reroll a Ride check or one of the mount\'s saving throws (you must keep the second roll): once a day, +1 per 4 levels beyond 11th');
  say('archetype', 'Mysterious Stranger', "Stranger's Fortune", 'misfires ignored', 'Ignore a firearm misfire (free action), Charisma bonus times a day');
  for (const o of ['Guardian', 'Hierophant']) say('mythic', o, 'Mythic Companion', 'companion surges', 'Your chosen companion, cohort, eidolon, familiar or mount can surge this many times a day, with your surge die');
  say('choice-power', 'Ancestor (Mystery)', 'Final Revelation', 'astral projections', 'Astral projection once a day (no material components); the Will bonus is always on; +4 caster level is a switch for when you cast a divination');
  // Owner's review: the +4 caster level for divination spells counts too, as a switch (the sheet has no per-school caster level)
  const afr = find('choice-power', 'Ancestor (Mystery)', 'Final Revelation');
  if (afr && !(afr.r.bonuses || []).some(b => b.target === 'cl')) {
    afr.r.bonuses = (afr.r.bonuses || []).concat({ target: 'cl', value: 4, type: 'Untyped (stacks)', situational: true, text: 'Casting a divination spell' }, { target: 'note', value: '', type: 'Untyped (stacks)', text: 'Blindsense 60 ft.' });
    log.push('Ancestor Final Revelation: +4 caster level for divinations (switch), blindsense');
  }
  say('archetype', 'Animist', 'Spirit Shaman', 'astral projections', 'Astral projection once a day; ethereal jaunt is at will');
  say('choice', 'witch / Major hex', 'Speak in Dreams', 'creatures', 'Creatures a day you can contact (as dream) = Intelligence bonus; you can speak to them as often as you like that day. The text gives no minimum; the sheet allows at least 1');
  say('choice-power', 'Abjuration School (Arcane school)', 'Energy Absorption', 'points', 'Energy damage absorbed a day = 3 x wizard level, after immunity, vulnerability and resistance; type how many points are left after a hit');
  if (ensure('archetype', 'Chameleon', 'Misdirection', { uses: { max: 'ranks_bluff', unit: 'points', per: 'day', note: 'Stealth points equal to ranks in Bluff' } })) log.push('Misdirection: stealth points = Bluff ranks');
  // The sheet's Monk Flurry attack type already applies the chained monk's -2: no separate switch for it
  const fl = find('class', 'Monk', 'Flurry of Blows');
  if (fl && fl.r.bonuses) { delete fl.r.bonuses; if (!Object.keys(fl.r).some(k => k !== 'note')) out.splice(out.indexOf(fl), 1); log.push('Monk Flurry of Blows: -2 left to the Monk Flurry attack type'); }
  return log;
};
