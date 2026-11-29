// The GM's party view (everyone in this browser's character list at a glance, with group rolls) and the printable
// character sheet. Uses the sheet's internals through window.PF_UI (set up by app.js).
(function () {
  'use strict';
  const U = () => window.PF_UI;
  const sg = x => (x === null || x === undefined || x === '' ? '—' : (x >= 0 ? '+' : '') + x);

  // ----- Party view
  function partyMembers() {
    const { App, M, E, lsGet, LS } = U();
    const skip = new Set((App.settings.partySkip || []));
    return App.roster.ids.map(id => {
      const raw = id === (App.ch && App.ch.id) ? App.ch : lsGet(LS.char(id), null);
      if (!raw) return null;
      let ch, d;
      try { ch = id === App.ch.id ? App.ch : M.normalize(JSON.parse(JSON.stringify(raw))); d = id === App.ch.id ? App.d : E.compute(ch); } catch (e) { return null; }
      const skill = n => { const s = d.skills.find(x => x.name === n); return s ? s.total : null; };
      return { id, ch, d, on: !skip.has(id), skill };
    }).filter(Boolean);
  }
  const ROLLS = [
    { k: 'init', l: 'Initiative', v: m => m.d.initiative.total }, { k: 'per', l: 'Perception', v: m => m.skill('Perception') },
    { k: 'sm', l: 'Sense Motive', v: m => m.skill('Sense Motive') }, { k: 'stealth', l: 'Stealth', v: m => m.skill('Stealth') },
    { k: 'fort', l: 'Fortitude', v: m => m.d.saves.fort.total }, { k: 'ref', l: 'Reflex', v: m => m.d.saves.ref.total }, { k: 'will', l: 'Will', v: m => m.d.saves.will.total },
  ];
  function render() {
    const { App, esc, card } = U();
    const list = partyMembers();
    const classLine = m => m.d.classes.filter(c => c.data && c.level).map(c => `${c.name} ${c.level}`).join(' / ');
    const rows = list.map(m => {
      const d = m.d, hpPct = d.hp.max > 0 ? Math.round(d.hp.current / d.hp.max * 100) : 0;
      return `<tr class="${m.on ? '' : 'muted'}">
        <td><input type="checkbox" class="party-on" data-id="${esc(m.id)}"${m.on ? ' checked' : ''} aria-label="Include ${esc(m.ch.info.name)} in group rolls"></td>
        <td class="l"><button class="link-btn" data-action="party-open" data-id="${esc(m.id)}" title="Open this character">${esc(m.ch.info.name || 'Unnamed')}</button><div class="sub">${esc([m.ch.info.race, classLine(m)].filter(Boolean).join(' · '))}</div></td>
        <td><strong class="${hpPct < 50 ? 'warn-text' : ''}">${esc(d.hp.current)}</strong><span class="muted"> / ${esc(d.hp.max)}</span>${m.ch.hp.temp ? `<div class="sub">+${esc(m.ch.hp.temp)} temp</div>` : ''}</td>
        <td><strong>${esc(d.ac.total)}</strong></td><td>${esc(d.ac.touch)}</td><td>${esc(d.ac.flat)}</td><td>${esc(d.cmd)}</td>
        <td>${sg(d.initiative.total)}</td><td>${sg(d.saves.fort.total)}</td><td>${sg(d.saves.ref.total)}</td><td>${sg(d.saves.will.total)}</td>
        <td>${sg(m.skill('Perception'))}</td><td>${sg(m.skill('Sense Motive'))}</td><td>${esc(d.speed && d.speed.land)} ft</td>
        <td class="l small">${esc([...m.ch.conditions, ...m.ch.effects.filter(e => e.active).map(e => e.name)].filter(Boolean).slice(0, 6).join(', '))}</td></tr>`;
    }).join('');
    const buttons = ROLLS.map(r => `<button class="btn small" data-action="party-roll" data-k="${r.k}" title="Roll ${r.l} for everyone ticked (Shift-click: private)">${r.l}</button>`).join('');
    return `<div class="grid">${card('Party', `<p class="small muted" style="margin-top:0">Everyone in this browser's character list. Import your players' exported .json files to see their numbers here. Untick someone to leave them out of group rolls.</p>
      <div class="inline" style="margin-bottom:8px"><strong class="small">Roll for everyone:</strong>${buttons}</div>
      <div class="scroll-x"><table class="party-table"><thead><tr><th></th><th class="l">Character</th><th>HP</th><th>AC</th><th>Touch</th><th>Flat</th><th>CMD</th><th>Init</th><th>Fort</th><th>Ref</th><th>Will</th><th title="Perception">Perc.</th><th title="Sense Motive">S. Motive</th><th>Speed</th><th class="l">Conditions & effects</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="15" class="muted">No characters yet.</td></tr>'}</tbody></table></div>`, { cls: 'span-all' })}</div>`;
  }
  function partyRoll(k, priv) {
    const { DICE, emit, toast } = U();
    const R = ROLLS.find(r => r.k === k);
    const list = partyMembers().filter(m => m.on);
    if (!R || !list.length) { toast('Tick at least one character.'); return; }
    const res = list.map(m => { const mod = R.v(m); if (mod === null || mod === undefined) return { m, txt: `${m.ch.info.name}: can't (trained only)`, total: -99 };
      const r = DICE.check(mod); return { m, total: r.total, txt: `**${m.ch.info.name}: ${r.total}** (d20 ${r.nat} ${DICE.signed(mod)})${r.nat === 20 ? ' natural 20' : r.nat === 1 ? ' natural 1' : ''}` }; });
    res.sort((a, b) => b.total - a.total);
    emit({ title: `Party: ${R.l}`, total: null, kind: 'info', lines: res.map(x => x.txt) }, priv);
  }

  // ----- Printable character sheet: opens in a new window and prints (or save as PDF)
  function printSheet() {
    const { App, esc, M, toast } = U();
    const ch = App.ch, d = App.d;
    if (!ch) return;
    const cls = d.classes.filter(c => c.data && c.level).map((c, i) => `${c.name}${(ch.classes[i] && (ch.classes[i].archetypes || []).length) ? ` (${ch.classes[i].archetypes.join(', ')})` : ''} ${c.level}`).join(' / ');
    const sec = (title, body, cls2) => body ? `<section class="${cls2 || ''}"><h2>${esc(title)}</h2>${body}</section>` : '';
    const abil = M.ABILITIES.map(a => `<tr><th>${a.toUpperCase()}</th><td class="big">${esc(d.abilities[a].score)}</td><td>${sg(d.abilities[a].mod)}</td></tr>`).join('');
    const box = (l, v) => `<div class="box"><div class="lbl">${l}</div><div class="val">${v}</div></div>`;
    const attacks = ch.weapons.map((w, i) => { const x = d.weapons[i] || {}; return `<tr><td class="l">${esc(w.name)}</td><td>${esc(x.attackText || '')}</td><td>${esc(x.damageText || '')}</td><td>${esc((x.crit || w.crit || '20') + '/' + (w.mult || 'x2'))}</td><td>${esc(w.range || '')}</td><td>${esc(w.type || '')}</td></tr>`; }).join('');
    const skills = d.skills.concat(d.specialty || []).filter(s => s.total !== null && s.total !== undefined && (s.ranks || s.isClass || !s.untrained))
      .map(s => `<tr><td class="l">${s.isClass ? '● ' : ''}${esc(s.label)}</td><td>${sg(s.total)}</td><td class="muted">${s.ranks || ''}</td></tr>`).join('');
    const names = list => (list || []).filter(x => String(x.name || x.text || '').trim()).map(x => `<li><strong>${esc(x.name || String(x.text).split(':')[0])}</strong>${x.text && x.name ? ` <span class="muted">${esc(String(x.text).replace(/\s+/g, ' ').slice(0, 160))}${String(x.text).length > 160 ? '…' : ''}</span>` : ''}</li>`).join('');
    const spellLv = ch.spellcasting.levels.map((lv, L) => {
      const info = d.spells.levels[L], sp = lv.spells.filter(s => s.name);
      if (!sp.length && info.perDay === null) return '';
      return `<tr><th>${L}</th><td>${esc(info.perDay === null ? '—' : info.perDay)}</td><td>${esc(info.dc)}</td><td class="l">${sp.map(s => esc(s.name) + (s.prepared ? ` <span class="muted">${esc(s.prepared)}</span>` : '')).join(', ')}</td></tr>`;
    }).join('');
    const sla = (ch.spellcasting.sla || []).filter(g => g.items.some(x => x.name)).map(g => `<p><strong>${esc(g.label)}:</strong> ${g.items.filter(x => x.name).map(x => esc(x.name)).join(', ')}</p>`).join('');
    const worn = (ch.slots || []).filter(s => String(s.item || '').trim()).map(s => `<tr><td class="l muted">${esc(s.slot)}</td><td class="l">${esc(s.item)}</td></tr>`).join('');
    const inv = (ch.inventory || []).filter(x => x.name).map(x => `${esc(x.name)}${x.qty && +x.qty !== 1 ? ` ×${esc(x.qty)}` : ''}`).concat((ch.miscItems || []).filter(x => x.name).map(x => `${esc(x.name)}${x.max ? ` (${esc(x.uses)}/${esc(x.max)})` : ''}`)).join(', ');
    const money = ['pp', 'gp', 'sp', 'cp'].filter(k => +ch.money[k]).map(k => `${ch.money[k]} ${k}`).join(', ');
    const comps = (ch.companions || []).map((c, i) => { const dc = d.companions[i] || {}; return `<p><strong>${esc(c.name || c.species || c.kind)}</strong> <span class="muted">${esc([c.kind, c.species].filter(Boolean).join(', '))}</span>: HP ${esc(dc.hp && dc.hp.max)}, AC ${esc(dc.ac && dc.ac.total)}, Fort ${sg(dc.saves && dc.saves.fort && dc.saves.fort.total)}, Ref ${sg(dc.saves && dc.saves.ref && dc.saves.ref.total)}, Will ${sg(dc.saves && dc.saves.will && dc.saves.will.total)}${(dc.attacks || []).length ? '; ' + dc.attacks.map((a, k) => `${esc((c.attacks[k] || {}).name || 'Attack')} ${esc(a.attackText || '')} (${esc(a.damageText || '')})`).join(', ') : ''}</p>`; }).join('');
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(ch.info.name || 'Character')} · PF Autosheet</title><style>
      body { font: 10.5px/1.35 Georgia, "Times New Roman", serif; color: #111; margin: 14px; }
      h1 { font-size: 20px; margin: 0; } h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; border-bottom: 1.5px solid #333; margin: 10px 0 4px; }
      .sub { color: #444; margin: 2px 0 8px; } .muted { color: #666; } table { border-collapse: collapse; width: 100%; } th, td { padding: 1px 4px; text-align: center; vertical-align: top; }
      td.l, th.l { text-align: left; } tr:nth-child(even) td { background: #f3f3f3; } .big { font-size: 15px; font-weight: bold; }
      .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; } .cols3 { display: grid; grid-template-columns: 150px 1fr; gap: 0 14px; }
      .boxes { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; } .box { border: 1px solid #333; border-radius: 4px; text-align: center; padding: 2px; }
      .box .lbl { font-size: 8.5px; text-transform: uppercase; color: #444; } .box .val { font-size: 15px; font-weight: bold; }
      ul { margin: 0; padding-left: 14px; } li { margin: 1px 0; } section { break-inside: avoid; } p { margin: 2px 0; }
      @page { margin: 12mm; } @media print { body { margin: 0; } }
    </style></head><body>
      <h1>${esc(ch.info.name || 'Unnamed')}</h1>
      <div class="sub">${esc([ch.info.race, cls, ch.info.alignment, d.size.name, ch.info.deity ? 'Deity: ' + ch.info.deity : '', ch.info.player ? 'Player: ' + ch.info.player : ''].filter(Boolean).join(' · '))}</div>
      <div class="cols3"><div>${sec('Abilities', `<table>${abil}</table>`)}</div><div>
        ${sec('Defense', `<div class="boxes">${box('HP', `${d.hp.current} / ${d.hp.max}`)}${box('AC', d.ac.total)}${box('Touch', d.ac.touch)}${box('Flat-footed', d.ac.flat)}${box('CMD', d.cmd)}
          ${box('Fort', sg(d.saves.fort.total))}${box('Reflex', sg(d.saves.ref.total))}${box('Will', sg(d.saves.will.total))}${box('Initiative', sg(d.initiative.total))}${box('Speed', (d.speed && d.speed.land) + ' ft')}
          ${box('BAB', sg(d.bab))}${box('CMB', sg(d.cmb))}${box('Load', esc(d.armor.encumbrance))}${box('Level', d.level)}${box('XP', esc(ch.info.xp || 0))}</div>
          ${[ch.hp.dr, ch.hp.resist].concat(d.magicDefenses || []).filter(Boolean).length ? `<p>${esc([ch.hp.dr, ch.hp.resist].concat(d.magicDefenses || []).filter(Boolean).join(' · '))}</p>` : ''}
          ${ch.armor.item || ch.shield.item ? `<p>Armor: ${esc([ch.armor.name || ch.armor.item, ch.shield.name || ch.shield.item].filter(Boolean).join(', '))}${d.armor.acp ? ` · ACP ${d.armor.acp}` : ''}</p>` : ''}`)}
      </div></div>
      ${sec('Attacks', attacks ? `<table><tr><th class="l">Weapon</th><th>Attack</th><th>Damage</th><th>Crit</th><th>Range</th><th>Type</th></tr>${attacks}</table>` : '')}
      <div class="cols"><div>${sec('Skills', `<table>${skills}</table><p class="muted">● class skill · last column: ranks</p>`)}</div>
        <div>${sec('Feats', `<ul>${names(ch.feats)}</ul>`)}${sec('Traits', `<ul>${names(ch.traits)}</ul>`)}${sec('Racial traits', `<ul>${(ch.racialFeatures || []).map(f => `<li>${esc(f.name || String(f.text || '').split(':')[0])}</li>`).join('')}</ul>`)}</div></div>
      ${sec('Class features', `<ul>${names(ch.classFeatures)}</ul>`)}
      ${spellLv || sla ? sec(`Spells${d.spells.className ? ' · ' + d.spells.className : ''}`, `${d.spells.data ? `<p>Caster level ${d.spells.cl} · Concentration ${sg(d.spells.concentration)}</p>` : ''}${spellLv ? `<table><tr><th>Lvl</th><th>Per day</th><th>DC</th><th class="l">Spells</th></tr>${spellLv}</table>` : ''}${sla}`) : ''}
      <div class="cols"><div>${sec('Worn items', worn ? `<table>${worn}</table>` : '')}</div><div>${sec('Gear', `${inv ? `<p>${inv}</p>` : ''}${money ? `<p><strong>Money:</strong> ${esc(money)}</p>` : ''}`)}</div></div>
      ${sec('Companions', comps)}
      ${ch.languages ? sec('Languages', `<p>${esc(ch.languages)}</p>`) : ''}
      ${ch.notes ? sec('Notes', `<p>${esc(ch.notes).replace(/\n/g, '<br>')}</p>`) : ''}
      <p class="muted" style="margin-top:10px">PF Autosheet · based on the Pathfinder Autosheet v6.2.1 by /u/darthmarth28</p>
      <script>window.onload = () => setTimeout(() => window.print(), 300);<\/script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) { toast('Your browser blocked the print window: allow pop-ups for this site and try again.'); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }

  function init() {
    const UI = U();
    if (!UI) return;
    UI.actions['party-roll'] = (el, e, priv) => partyRoll(el.dataset.k, priv);
    UI.actions['party-open'] = el => {
      const sel = document.getElementById('roster');
      if (sel) { sel.value = el.dataset.id; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      U().setTab('play');
    };
    document.addEventListener('change', e => {
      if (!e.target.classList || !e.target.classList.contains('party-on')) return;
      const { App, lsSet, LS, render } = U();
      const skip = new Set(App.settings.partySkip || []);
      if (e.target.checked) skip.delete(e.target.dataset.id); else skip.add(e.target.dataset.id);
      App.settings.partySkip = [...skip];
      lsSet(LS.settings, App.settings);
      render();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  window.PF_PARTY = { render, printSheet, partyRoll };
})();
