"""Add spell details to data/srd/spells.json and write every spell's full rules text to data/srd/spell-text.json,
from the same PSRD-Data SQLite books as tools/build_srd.py (Open Game Content under the OGL 1.0a, see OGL.txt).

Added to each spell in spells.json (only when the book has them):
    ss  subschool ("creation", "charm"), ds  descriptors ("fire", "mind-affecting"), cp  components ("V, S, M (a ball of bat guano)"),
    tg  target, area or effect ("Area: 20-ft.-radius spread")
spell-text.json maps each spell's name to its full text, tables included. The Spellbook card searches it and shows it;
it's a separate file so the rest of the sheet doesn't load it.

Usage:
    python tools/build_spell_text.py <folder with book-*.db files> data/srd
Books are read in build_srd.py's order (earlier books win when a name repeats).
"""
import html, json, os, re, sqlite3, sys

SRC, OUT = sys.argv[1], sys.argv[2]
BOOKS = ['cr', 'apg', 'um', 'uc', 'arg', 'acg', 'ucampaign', 'ue', 'b1', 'b2', 'b3', 'b4', 'tech', 'ma', 'mc', 'npc', 'gmg']


def text(h):
    if not h:
        return ''
    t = re.sub(r'</(b|strong|i|em)>(?=[A-Z])', ': ', h)   # "<i>5 or more HD</i>The creature" -> "5 or more HD: The creature"
    t = re.sub(r'<br\s*/?>|</p>|</li>|</h\d>', '\n', t)
    t = re.sub(r'</t[dh]>', ' | ', t)
    t = re.sub(r'</tr>', '\n', t)
    t = re.sub(r'<[^>]+>', '', t)
    t = html.unescape(t).replace('\xa0', ' ')
    t = re.sub(r'[ \t]+', ' ', t)
    t = re.sub(r' \| *\n', '\n', t)
    return re.sub(r'\n\s*\n+', '\n', t).strip()


def clean(n):
    return re.sub(r'\s+', ' ', html.unescape(n or '')).strip()


extra, full = {}, {}
for book in BOOKS:
    path = os.path.join(SRC, f'book-{book}.db')
    if not os.path.exists(path):
        print('missing', path)
        continue
    c = sqlite3.connect(path)
    c.row_factory = sqlite3.Row
    for r in c.execute("select s.section_id, s.name, s.body, s.lft, s.rgt, d.subschool_text, d.descriptor_text, d.component_text "
                       "from sections s join spell_details d on d.section_id=s.section_id where s.type='spell'"):
        name = clean(r['name'])
        k = name.lower()
        if not k or k in full:
            continue
        sid = r['section_id']
        # Everything under the spell (tables such as Summon Monster's), in order
        parts = [text(r['body'])]
        for kid in c.execute('select name, type, body from sections where lft > ? and rgt < ? order by lft', (r['lft'], r['rgt'])):
            body = text(kid['body'])
            if body:
                parts.append((clean(kid['name']) + '\n' if kid['name'] and kid['type'] in ('table', 'section') else '') + body)
        full[k] = (name, '\n'.join(p for p in parts if p))
        effects = [f"{e['name']}: {clean(e['description'])}" for e in c.execute('select name, description from spell_effects where section_id=?', (sid,)) if e['description']]
        x = {}
        for key, val in (('ss', r['subschool_text']), ('ds', r['descriptor_text']), ('cp', r['component_text']), ('tg', '; '.join(effects))):
            v = clean(val)
            if v and v.lower() != 'none':
                x[key] = v
        extra[k] = x

sp_path = os.path.join(OUT, 'spells.json')
spells = json.load(open(sp_path, encoding='utf-8'))
added = 0
for s in spells:
    x = extra.get(s['n'].lower())
    if x:
        s.update(x)
        added += 1
json.dump(spells, open(sp_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
texts = {name: t for name, t in sorted(full.values())}
json.dump(texts, open(os.path.join(OUT, 'spell-text.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'details added to {added} of {len(spells)} spells; full text for {len(texts)} spells')
