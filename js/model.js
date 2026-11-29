// Character data model: defaults, migration, and shared constants.
(function () {
  'use strict';

  const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const ABILITY_NAMES = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
  const ABBR_TO_KEY = { Str: 'str', Dex: 'dex', Con: 'con', Int: 'int', Wis: 'wis', Cha: 'cha' };

  // Effect table columns, in the same order as the Autosheet's Effect Table.
  const EFFECT_COLS = [
    { key: 'ac', label: 'AC', group: 'Armor Class' },
    { key: 'nat', label: 'Nat', group: 'Armor Class' },
    { key: 'fort', label: 'Fort', group: 'Saves' },
    { key: 'ref', label: 'Ref', group: 'Saves' },
    { key: 'will', label: 'Will', group: 'Saves' },
    { key: 'str', label: 'Str', group: 'Abilities' },
    { key: 'dex', label: 'Dex', group: 'Abilities' },
    { key: 'con', label: 'Con', group: 'Abilities' },
    { key: 'int', label: 'Int', group: 'Abilities' },
    { key: 'wis', label: 'Wis', group: 'Abilities' },
    { key: 'cha', label: 'Cha', group: 'Abilities' },
    { key: 'mAtk', label: 'Atk', group: 'Melee' },
    { key: 'mDmg', label: 'Dmg', group: 'Melee' },
    { key: 'ohDmg', label: 'OHD', group: 'Melee', title: 'Off-hand damage' },
    { key: 'thDmg', label: '2HD', group: 'Melee', title: 'Two-handed damage' },
    { key: 'm1st', label: '1stA', group: 'Melee', title: 'Bonus on first melee attack only' },
    { key: 'rAtk', label: 'Atk', group: 'Ranged' },
    { key: 'rDmg', label: 'Dmg', group: 'Ranged' },
    { key: 'r1st', label: '1stA', group: 'Ranged', title: 'Bonus on first ranged attack only' },
    { key: 'cl', label: 'CL', group: 'Magic' },
    { key: 'twf', label: 'TWF', group: 'Extra Attacks', title: 'Off-hand attacks (Two-Weapon Fighting 1/2/3)' },
    { key: 'xMelee', label: 'Melee', group: 'Extra Attacks', title: 'Extra melee attacks at full bonus (e.g. Haste)' },
    { key: 'xRanged', label: 'Range', group: 'Extra Attacks', title: 'Extra ranged attacks at full bonus (e.g. Rapid Shot)' },
    { key: 'size', label: 'Size', group: 'Size', title: 'Relative size change in steps (+1 = one size larger)' },
    { key: 'speed', label: 'Base', group: 'Speed', title: 'Number adds; x0.5 multiplies' },
    { key: 'fly', label: 'Fly', group: 'Speed' },
    { key: 'swim', label: 'Swim', group: 'Speed' },
    { key: 'burrow', label: 'Burrow', group: 'Speed' },
    { key: 'climb', label: 'Climb', group: 'Speed' },
    { key: 'skills', label: 'All', group: 'Skills', title: 'Bonus to all skill checks' },
  ];

  // Natural Armor: bonuses to natural armor don't stack with each other (an enhancement to natural armor does);
  // Shield: the higher of the shield you carry and a shield bonus counts; Inherent: the higher of the ability's inherent
  // column and an inherent bonus counts
  const BONUS_TYPES = ['Alchemical', 'Armor', 'Circumstance (stacks)', 'Competence', 'Deflection', 'Dodge (stacks)', 'Enhancement',
    'Inherent', 'Insight', 'Luck', 'Morale', 'Natural Armor', 'Precision Damage', 'Racial', 'Resistance', 'Sacred / Profane', 'Shield', 'Size', 'Trait', 'Untyped (stacks)'];

  // What a bonus on a race, trait, feat or class feature can apply to.
  const BONUS_TARGETS = [
    { v: 'str', l: 'Strength' }, { v: 'dex', l: 'Dexterity' }, { v: 'con', l: 'Constitution' },
    { v: 'int', l: 'Intelligence' }, { v: 'wis', l: 'Wisdom' }, { v: 'cha', l: 'Charisma' },
    { v: 'skill', l: 'One skill…' }, { v: 'skills', l: 'All skills' },
    { v: 'saves', l: 'All saving throws' }, { v: 'fort', l: 'Fortitude' }, { v: 'ref', l: 'Reflex' }, { v: 'will', l: 'Will' },
    { v: 'ac', l: 'Armor Class' }, { v: 'nat', l: 'Natural armor' }, { v: 'cmd', l: 'CMD' },
    { v: 'hp', l: 'Max hit points' }, { v: 'init', l: 'Initiative' },
    { v: 'atk', l: 'All attack rolls' }, { v: 'mAtk', l: 'Melee attack' }, { v: 'rAtk', l: 'Ranged attack' },
    { v: 'dmg', l: 'All damage' }, { v: 'mDmg', l: 'Melee damage' }, { v: 'rDmg', l: 'Ranged damage' },
    { v: 'weapon', l: 'One weapon: attack' }, { v: 'weaponDmg', l: 'One weapon: damage' },
    { v: 'cmb', l: 'CMB' }, { v: 'cl', l: 'Caster level' }, { v: 'speed', l: 'Speed' },
    { v: 'note', l: 'Situational (note only)' },
  ];
  const STACKING_TYPES = ['Untyped (stacks)', 'Dodge (stacks)', 'Circumstance (stacks)'];

  const SIZES = [
    { key: 'F', name: 'Fine', atk: 8, cmb: -8, fly: 8, stealth: 16 },
    { key: 'D', name: 'Diminutive', atk: 4, cmb: -4, fly: 6, stealth: 12 },
    { key: 'T', name: 'Tiny', atk: 2, cmb: -2, fly: 4, stealth: 8 },
    { key: 'S', name: 'Small', atk: 1, cmb: -1, fly: 2, stealth: 4 },
    { key: 'M', name: 'Medium', atk: 0, cmb: 0, fly: 0, stealth: 0 },
    { key: 'L', name: 'Large', atk: -1, cmb: 1, fly: -2, stealth: -4 },
    { key: 'H', name: 'Huge', atk: -2, cmb: 2, fly: -4, stealth: -8 },
    { key: 'G', name: 'Gargantuan', atk: -4, cmb: 4, fly: -6, stealth: -12 },
    { key: 'C', name: 'Colossal', atk: -8, cmb: 8, fly: -8, stealth: -16 },
  ];

  const AGE = {
    categories: ['Young', 'Adult', 'Middle Age', 'Old', 'Venerable'],
    mods: {
      str: [-2, 0, -1, -3, -6], dex: [2, 0, -1, -3, -6], con: [-2, 0, -1, -3, -6],
      int: [0, 0, 1, 2, 3], wis: [-2, 0, 1, 2, 3], cha: [0, 0, 1, 2, 3],
    },
  };

  const XP = {
    tracks: ['Slow', 'Medium', 'Fast'],
    table: { // XP needed to reach level N (index N-1)
      Slow: [0, 3000, 7500, 14000, 23000, 35000, 53000, 77000, 115000, 160000, 235000, 330000, 475000, 665000, 955000, 1350000, 1900000, 2700000, 3850000, 5350000],
      Medium: [0, 2000, 5000, 9000, 15000, 23000, 35000, 51000, 75000, 105000, 155000, 220000, 315000, 445000, 635000, 890000, 1300000, 1800000, 2550000, 3600000],
      Fast: [0, 1300, 3300, 6000, 10000, 15000, 23000, 34000, 50000, 71000, 105000, 145000, 210000, 295000, 425000, 600000, 850000, 1200000, 1700000, 2400000],
    },
  };

  const HP_FORMULAS = ['Average', 'Average (1st level max)', 'Average round up', 'Average round up (1st level max)', 'Maximum', 'Custom Rolled'];
  const SKILL_SYSTEMS = ['Standard Skills', 'Background Skills', 'Consolidated Skills',
    'Ultimate Psionics (Autohypnosis + Kn. Psionics)', 'Ultimate Psionics + Background Skills'];
  const SPECIALTY_SKILLS = ['Artistry:', 'Craft:', 'Lore:', 'Perform:', 'Prof:'];
  const ITEM_SLOTS = ['head', 'headband', 'face/eyes', 'throat', 'shoulders', 'body', 'torso', 'arms', 'hands', 'waist', 'feet', 'ring', 'ring'];
  const BACKGROUND_QUESTIONS = [
    'How were you raised? Do you have any close family or friends?',
    'Where/From whom did you learn your skills?',
    'What are your personal life goals? What drives you?',
    'List your three most important personal values.',
    'What character flaw(s) is/are most likely to get you in trouble?',
    'What do you secretly fear, even in times of safety?',
  ];

  function blankEffect(name, type) {
    return { id: uid(), name: name || '', type: type || 'Untyped (stacks)', active: true, v: {}, text: '' };
  }

  // Common combat effects (the spreadsheet's "Combat Quick Toggles"). They are ordinary effect rows;
  // `preset` remembers which one a row came from. Values that scale are formulas.
  const STUDIED = '1 + floor(slayer/5)';
  const PA = 'floor(bab/4)+1';
  const COMMON_EFFECTS = [
    { preset: 'powerAttack', name: 'Power Attack', type: 'Untyped (stacks)', v: { mAtk: `-(${PA})`, mDmg: `2*(${PA})`, ohDmg: `-(${PA})`, thDmg: PA }, text: '' },
    { preset: 'combatExpertise', name: 'Combat Expertise', type: 'Dodge (stacks)', v: { ac: PA, mAtk: `-(${PA})` }, text: '' },
    { preset: 'deadlyAim', name: 'Deadly Aim', type: 'Untyped (stacks)', v: { rAtk: `-(${PA})`, rDmg: `2*(${PA})` }, text: '' },
    { preset: 'heroism', name: 'Heroism', type: 'Morale', v: { fort: 2, ref: 2, will: 2, mAtk: 2, rAtk: 2, skills: 2 }, text: '' },
    { preset: 'haste', name: 'Haste', type: 'Dodge (stacks)', v: { ac: 1, ref: 1, mAtk: 1, rAtk: 1, xMelee: 1, xRanged: 1, ...HASTE_SPEED() }, text: '' },
    { preset: 'rapidShot', name: 'Rapid Shot', type: 'Untyped (stacks)', v: { rAtk: -2, xRanged: 1 }, text: '' },
    // Slayer: +1 on weapon attack and damage rolls, +1 more at 5th level and every 5 levels after
    { preset: 'studiedTarget', name: 'Studied Target', type: 'Untyped (stacks)', v: { mAtk: STUDIED, mDmg: STUDIED, rAtk: STUDIED, rDmg: STUDIED }, text: '' },
  ];
  // Haste: +30 ft to each speed you have, at most doubling it
  function HASTE_SPEED() { return { speed: 'min(30, speed)', fly: 'min(30, fly)', swim: 'min(30, swim)', burrow: 'min(30, burrow)', climb: 'min(30, climb)' }; }
  function commonEffect(preset, active) {
    const t = COMMON_EFFECTS.find(x => x.preset === preset);
    return t ? Object.assign(JSON.parse(JSON.stringify(t)), { id: uid(), active: !!active }) : null;
  }
  // Switchable effects that come with a class feature (Rage, Smite Evil). Values scale with the class level.
  function classEffect(kind, cls) {
    const B = (label, target, value, type, text) => ({ label, target, value, type, skill: '', weapon: '', text: text || '', active: true });
    if (kind === 'rage') {
      const c = cls || 'barbarian', big = `${c} >= 20 ? 8 : ${c} >= 11 ? 6 : 4`, will = `${c} >= 20 ? 4 : ${c} >= 11 ? 3 : 2`;
      return { id: uid(), name: 'Rage', type: 'Morale', active: false, v: { str: big, con: big, will, ac: -2 }, text: '', preset: 'rage' };
    }
    if (kind === 'smite') {
      const good = cls === 'antipaladin';
      return { id: uid(), name: good ? 'Smite Good' : 'Smite Evil', type: 'Untyped (stacks)', active: false, v: {}, text: '', preset: 'smite', bonuses: [
        B('Smite: attack', 'atk', 'max(0, cha)', 'Untyped (stacks)'), B('Smite: damage', 'dmg', cls || 'paladin', 'Untyped (stacks)'),
        B('Smite: AC', 'ac', 'max(0, cha)', 'Deflection'),
        B('', 'note', '', 'Untyped (stacks)', 'Smite: only against the chosen target; the first hit\'s damage bonus doubles against evil outsiders, dragons and undead'),
      ] };
    }
    return null;
  }
  // Attack options for this swing (Play tab, Combat card). Each adds effect rows while it's ticked.
  // dodge: AC bonus (more with 3 or more Acrobatics ranks); skip: a feat that cancels it
  const SITUATIONS = [
    { key: 'flank', name: 'Flanking', v: { mAtk: 2 }, text: '+2 on melee attacks against a foe you flank' },
    { key: 'charge', name: 'Charging', v: { mAtk: 2, ac: -2 }, text: '+2 on the attack, -2 AC until your next turn; a single attack only' },
    { key: 'higher', name: 'Higher ground', v: { mAtk: 1 }, text: '+1 on melee attacks from higher ground' },
    { key: 'prone', name: 'Target prone', v: { mAtk: 4, rAtk: -4 }, text: '+4 on melee attacks, -4 on ranged attacks against a prone target' },
    { key: 'invisible', name: 'Unseen attacker', v: { mAtk: 2, rAtk: 2 }, text: '+2 on attacks while the target can’t see you (it loses its Dex bonus to AC)' },
    { key: 'intoMelee', name: 'Shooting into melee', v: { rAtk: -4 }, skip: /^precise shot$/i, text: '-4 on ranged attacks against a foe engaged in melee (Precise Shot removes it)' },
    { key: 'defensive', name: 'Fighting defensively', v: { mAtk: -4, rAtk: -4 }, dodge: [2, 3], text: '-4 on attacks this round, +2 dodge AC (+3 with 3 or more Acrobatics ranks)' },
    { key: 'totalDefense', name: 'Total defense', v: {}, dodge: [4, 6], text: '+4 dodge AC (+6 with 3 or more Acrobatics ranks); no attacks this round' },
  ];

  // Pre-merge saves kept these in ch.toggles; normalize() turns them into effects.
  function defaultToggles() {
    return [
      { id: 'powerAttack', name: 'Power Attack', type: 'Untyped (stacks)', active: false, auto: 'powerAttack', v: {}, text: '' },
      { id: 'combatExpertise', name: 'Combat Expertise', type: 'Dodge (stacks)', active: false, auto: 'combatExpertise', v: {}, text: '' },
      { id: 'deadlyAim', name: 'Deadly Aim', type: 'Untyped (stacks)', active: false, auto: 'deadlyAim', v: {}, text: '' },
      { id: 'heroism', name: 'Heroism', type: 'Morale', active: false, v: { fort: 2, ref: 2, will: 2, mAtk: 2, rAtk: 2, skills: 2 }, text: '' },
      { id: 'haste', name: 'Haste', type: 'Dodge (stacks)', active: false, auto: 'haste', v: { ac: 1, ref: 1, mAtk: 1, rAtk: 1, xMelee: 1, xRanged: 1 }, text: '' },
      { id: 'rapidShot', name: 'Rapid Shot', type: 'Untyped (stacks)', active: false, v: { rAtk: -2, xRanged: 1 }, text: '' },
      // Slayer: +1 on weapon attack and damage rolls, +1 more at 5th level and every 5 levels after
      { id: 'studiedTarget', name: 'Studied Target', type: 'Untyped (stacks)', active: false, v: { mAtk: STUDIED, mDmg: STUDIED, rAtk: STUDIED, rDmg: STUDIED }, text: '' },
      { id: 'custom8', name: '(Custom Effect 8)', type: 'Untyped (stacks)', active: false, v: {}, text: '' },
      { id: 'custom9', name: '(Custom Effect 9)', type: 'Untyped (stacks)', active: false, v: {}, text: '' },
      { id: 'custom10', name: '(Custom Effect 10)', type: 'Untyped (stacks)', active: false, v: {}, text: '' },
    ];
  }

  function blankWeapon() {
    return { name: '', mAtk: 0, mDmg: 0, enh: '0', category: '', formula: '', dice: '', crit: '20', mult: 'x2', range: '', type: '', special: '', dmgOverride: '', weight: '', carried: true };
  }

  function blankCharacter() {
    const abil = {};
    ABILITIES.forEach(a => { abil[a] = { base: 10, enh: 0, inh: 0, pen: 0 }; });
    return {
      schema: 2,
      source: '',               // 'autosheet-xlsx' when imported from the Google Sheet
      id: uid(),
      info: {
        name: '', alignment: '', race: '', deity: '', player: '', gender: '', ageYears: '', height: '', weight: '',
        xpTrack: 'Medium', xp: 0, size: 'Medium', age: 'Adult', hpFormula: 'Average round up (1st level max)',
        speeds: { base: 30, fly: '', swim: '', burrow: '', climb: '' },
      },
      classes: [{ name: '', level: 0 }, { name: '', level: 0 }, { name: '', level: 0 }],
      fcb: { hp: 0, skills: 0, other: '' },
      race: {
        preset: '',
        abilityMods: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
        flex: false, flexAbility: '',   // "+2 to one ability score of your choice" (Human, Half-Elf, Half-Orc)
        skillRanksPerLevel: 0,          // e.g. Human "Skilled"
        senses: '',
        bonuses: [],                    // { label, target, skill, value, text, active }
      },
      rolledHp: ['', '', ''],   // per class, e.g. "8, 5, 6"
      abilities: abil,
      hp: { damage: 0, temp: 0, nonlethal: 0, dr: '', sr: '', resist: '' },
      saves: { fort: { misc: 0 }, ref: { misc: 0 }, will: { misc: 0 }, notes: '' },
      ac: { misc: 0, notes: '' },
      initiative: { misc: 0 },
      movement: { ignoreArmor: '', flight: 'Average', runMult: '', chargeBonus: 0, encumbrance: 'Auto' },
      skills: {},          // name -> { ranks, misc }
      specialty: [         // Craft/Lore/Perform/Prof/Artistry rows
        { base: 'Craft:', detail: '', ranks: 0, misc: 0 },
        { base: 'Perform:', detail: '', ranks: 0, misc: 0 },
        { base: 'Prof:', detail: '', ranks: 0, misc: 0 },
      ],
      languages: '',
      weapons: [],
      attackNotes: '',
      armor: { name: '', item: '', material: '', enh: 0, mSkill: 0, mDex: 0, weight: '' },
      shield: { name: '', item: '', material: '', enh: 0, mSkill: 0, mDex: 0, weight: '' },
      armorSpare: [],           // armor and shields carried but not worn: like armor/shield plus kind ('armor' | 'shield') and carried
      inventory: [],            // { name, qty, weight (each), value (gp each), carried, notes }
      miscItems: [],            // magic items that aren't worn: { name, qty, uses, max, weight, value, carried, text, bonuses }
                                // (a wand, scroll or potion also has magic: { kind, spell, sl, cl, dc } and cast: its spell setup)
      money: { pp: 0, gp: 0, sp: 0, cp: 0 },
      carry: { strBonus: 0, mult: '', quadruped: false, coins: true },   // Muleback Cords: strBonus 8; Ant Haul: mult 3
      armorNotes: '',
      magicItems: [],           // legacy; moved into effects by normalize()
      // Common combat effects start in the Effects table, switched off
      effects: COMMON_EFFECTS.map(t => commonEffect(t.preset, false)),
      conditions: [],      // names from PF_DATA.conditions
      negativeLevels: 0,
      spellcasting: {
        className: '', ability: 'wis', classLevelMisc: 0, clMisc: 0, notes: '',
        levels: Array.from({ length: 10 }, () => ({ spells: [], used: 0, perDayOverride: '' })),
        sla: [
          { label: '1/day', items: [] }, { label: '3/day', items: [] },
          { label: 'At will', items: [] }, { label: 'Constant', items: [] },
        ],
      },
      traits: [], racialFeatures: [], classFeatures: [], feats: [],
      notes: '',
      resources: [], heroPoints: { current: 0, max: 3 },
      slots: ITEM_SLOTS.map(s => ({ slot: s, item: '', text: '', bonuses: [] })),
      background: BACKGROUND_QUESTIONS.map(q => ({ q, a: '' })),
      settings: { skillSystem: 'Standard Skills', woundThresholds: false, minSkillRanks: false },
      companions: [],           // animal companions, eidolons, familiars, others (see companion.js)
      customClasses: [],        // classes copied from an imported workbook's Class Charts
      customAttackOptions: [],  // attack formulas copied from an imported workbook
      // Mythic Adventures: path, tier, mythic power used today, the path's 1st-tier feature, the ability score
      // raised at tiers 2/4/6/8/10, and mythic abilities (base abilities and path abilities, with bonuses)
      mythic: { path: '', tier: 0, powerUsed: 0, feature: '', boosts: ['', '', '', '', ''], abilities: [] },
      // Character building: point-buy budget and which ability each 4th-level increase went to ({ 4: 'str', 8: 'dex' })
      build: { pointBuy: '', boosts: {} },
      // Play tab Combat card: the round (0 = not in combat) and the attack options ticked; timers on conditions (rounds left)
      combat: { round: 0, sit: {} },
      condRounds: {},
    };
  }

  // Fill in any fields missing from older saves or imports.
  function normalize(ch) {
    const base = blankCharacter();
    function merge(target, defaults) {
      for (const k of Object.keys(defaults)) {
        if (target[k] === undefined || target[k] === null) target[k] = defaults[k];
        else if (isPlainObject(defaults[k]) && isPlainObject(target[k])) merge(target[k], defaults[k]);
      }
      return target;
    }
    merge(ch, base);
    while (ch.classes.length < 3) ch.classes.push({ name: '', level: 0 });
    // Schema 1 always kept six weapon slots (like the spreadsheet). Drop the empty ones once.
    if ((ch.schema || 1) < 2) { ch.weapons = ch.weapons.filter(w => !isBlankWeapon(w)); ch.schema = 2; }
    // Magic abilities named in a weapon's or armor's name ("+1 keen flaming longsword") are picked once
    const MAG = window.PF_MAGIC;
    for (const w of ch.weapons) if (!Array.isArray(w.abilities)) w.abilities = MAG ? MAG.abilitiesInName(w.name) : [];
    for (const k of ['armor', 'shield']) if (ch[k] && !Array.isArray(ch[k].abilities)) ch[k].abilities = MAG ? MAG.abilitiesInName(ch[k].name, true) : [];
    togglesToEffects(ch);
    ch.effects.forEach(e => { if (!e.id) e.id = uid(); if (!e.v) e.v = {}; });
    migrateLegacyTypes(ch);
    magicItemsToEffects(ch);
    if (window.PF_COMPANION) ch.companions = (ch.companions || []).map(c => window.PF_COMPANION.normalize(c));
    for (const k of ['traits', 'feats', 'classFeatures', 'slots', 'miscItems']) (ch[k] || []).forEach(x => { if (!Array.isArray(x.bonuses)) x.bonuses = []; });
    if (!Array.isArray(ch.mythic.boosts)) ch.mythic.boosts = ['', '', '', '', ''];
    while (ch.mythic.boosts.length < 5) ch.mythic.boosts.push('');
    if (!Array.isArray(ch.mythic.abilities)) ch.mythic.abilities = [];
    ch.mythic.abilities.forEach(x => { if (!Array.isArray(x.bonuses)) x.bonuses = []; });
    while (ch.spellcasting.levels.length < 10) ch.spellcasting.levels.push({ spells: [], used: 0, perDayOverride: '' });
    ch.spellcasting.levels.forEach(l => (l.spells || []).forEach(s => { if (!s.id) s.id = uid(); }));
    (ch.spellcasting.sla || []).forEach(g => (g.items || []).forEach(s => { if (!s.id) s.id = uid(); }));
    return ch;
  }

  // The Autosheet used one combined "Deflect/Enhance/Resist" type. Split it: AC -> Deflection,
  // saves -> Resistance, anything else -> Enhancement. A row touching several groups is split into several rows.
  const LEGACY = 'Deflect/Enhance/Resist';
  function legacyGroup(key) { return key === 'ac' ? 'Deflection' : (key === 'fort' || key === 'ref' || key === 'will') ? 'Resistance' : 'Enhancement'; }
  function migrateLegacyTypes(ch) {
    const out = [];
    for (const e of ch.effects) {
      if (e.type !== LEGACY) { out.push(e); continue; }
      const groups = {};
      for (const [k, val] of Object.entries(e.v || {})) (groups[legacyGroup(k)] = groups[legacyGroup(k)] || {})[k] = val;
      const types = Object.keys(groups);
      if (types.length <= 1) { e.type = types[0] || 'Enhancement'; out.push(e); continue; }
      types.forEach((t, i) => out.push(Object.assign({}, e, { id: i === 0 ? e.id : uid(), type: t, v: groups[t], text: i === 0 ? e.text : '' })));
    }
    ch.effects = out;
    for (const t of ch.toggles || []) {
      if (t.type !== LEGACY) continue;
      const keys = Object.keys(t.v || {});
      t.type = keys.some(k => ['fort', 'ref', 'will'].includes(k)) ? 'Resistance' : keys.includes('ac') ? 'Deflection' : 'Enhancement';
    }
    for (const m of ch.magicItems) {
      if (m.type === LEGACY || !m.type) m.type = m.target === 'AC' ? 'Deflection' : m.target === 'NatAC' ? 'Enhancement' : 'Resistance';
    }
  }

  // Combat toggles used to be a separate table. Move them into the Effects table (at the top), keeping whether
  // each is on, its type and any edited values; the scaling ones become formulas.
  function togglesToEffects(ch) {
    if (!Array.isArray(ch.toggles)) return;
    const moved = [];
    for (const t of ch.toggles) {
      const v = Object.assign({}, t.v || {});
      const isCustom = /^custom/.test(t.id || '');
      if (isCustom && !t.active && !Object.keys(v).length && !String(t.text || '').trim() && /^\(Custom Effect/.test(t.name || '')) continue;
      const tpl = COMMON_EFFECTS.find(x => x.preset === t.id);
      if (t.id === 'studiedTarget' && JSON.stringify(v) === JSON.stringify({ mAtk: 1, mDmg: 1 })) Object.assign(v, tpl.v);
      let text = t.text || '';
      if (t.id === 'heroism' && text.trim() === 'Initiative +2') text = '';
      if (t.auto === 'powerAttack' || t.auto === 'combatExpertise' || t.auto === 'deadlyAim') Object.assign(v, tpl.v);
      if (t.auto === 'haste') Object.assign(v, HASTE_SPEED());
      const name = isCustom && /^\(Custom Effect/.test(t.name || '') ? (t.name || '').replace(/[()]/g, '') : t.name;
      const e = { id: uid(), name, type: t.type || 'Untyped (stacks)', active: !!t.active, v, text };
      if (tpl) e.preset = tpl.preset;
      moved.push(e);
    }
    ch.effects = moved.concat(ch.effects || []);
    delete ch.toggles;
  }

  // The spreadsheet had a small "Magic Item or Feature" block (Saves / AC / NatAC). Those are ordinary
  // effects, so they live on the Effects tab: move any into ch.effects.
  function magicItemsToEffects(ch) {
    const keep = [];
    for (const m of ch.magicItems || []) {
      const val = typeof m.value === 'number' ? m.value : parseFloat(m.value);
      if (!m.name && !Number.isFinite(val)) continue;
      if (!Number.isFinite(val)) { keep.push(m); continue; }
      const v = m.target === 'AC' ? { ac: val } : m.target === 'NatAC' ? { nat: val } : { fort: val, ref: val, will: val };
      ch.effects.push({ id: uid(), name: m.name || 'Magic item', type: m.type || 'Resistance', active: m.active !== false, v, text: '' });
    }
    ch.magicItems = keep.filter(m => m.name);
  }

  function isBlankWeapon(w) { return !w || (!String(w.name || '').trim() && !w.formula && !String(w.dmgOverride || '').trim()); }

  function isPlainObject(o) { return o && typeof o === 'object' && !Array.isArray(o); }
  function uid() { return Math.random().toString(36).slice(2, 10); }

  // Mythic paths: bonus hit points per tier; mythic power 3 + 2 x tier per day; surge die by tier
  const MYTHIC = {
    PATHS: ['Archmage', 'Champion', 'Guardian', 'Hierophant', 'Marshal', 'Trickster'],
    HP: { Archmage: 3, Champion: 5, Guardian: 5, Hierophant: 4, Marshal: 4, Trickster: 4 },
    // Base abilities every mythic character gains, and each path's 1st-tier feature choices (names as in the rules data)
    BASE: ['Hard to Kill', 'Mythic Power', 'Surge', 'Amazing Initiative', 'Recuperation', 'Mythic Saving Throws', 'Force of Will', 'Unstoppable', 'Immortal', 'Legendary Hero'],
    FEATURES: { Archmage: ['Arcane Surge', 'Mage Strike', 'Wild Arcana'], Champion: ['Distant Barrage', 'Fleet Charge', 'Sudden Attack'],
      Guardian: ['Absorb Blow', "Beast's Fury", 'Sudden Block'], Hierophant: ["Beast's Fury", 'Inspired Spell', 'Recalled Blessing'],
      Marshal: ['Advance', 'Decisive Strike', 'Rally'], Trickster: ['Deadly Throw', 'Fleet Charge', 'Surprise Strike'] },
    powerMax: t => (t > 0 ? 3 + 2 * t : 0),
    surgeDie: t => (t >= 10 ? 'd12' : t >= 7 ? 'd10' : t >= 4 ? 'd8' : 'd6'),
    feats: t => Math.ceil(Math.max(0, t) / 2),        // mythic feats at tiers 1, 3, 5, 7, 9
    boosts: t => Math.floor(Math.max(0, t) / 2),      // +2 to an ability score at tiers 2, 4, 6, 8, 10
  };
  window.PF_MODEL = {
    MYTHIC, SITUATIONS, ABILITIES, ABILITY_NAMES, ABBR_TO_KEY, EFFECT_COLS, BONUS_TYPES, BONUS_TARGETS, STACKING_TYPES, SIZES, AGE, XP,
    HP_FORMULAS, SKILL_SYSTEMS, SPECIALTY_SKILLS, ITEM_SLOTS, BACKGROUND_QUESTIONS,
    blankCharacter, blankEffect, COMMON_EFFECTS, commonEffect, classEffect, blankWeapon, isBlankWeapon, defaultToggles, normalize, uid,
  };
})();
