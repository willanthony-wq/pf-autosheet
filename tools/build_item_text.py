"""Add categories and construction details to data/srd/items.json and write items' full rules text to
data/srd/item-text.json, from the same PSRD-Data SQLite books as tools/build_srd.py (Open Game Content under the
OGL 1.0a, see OGL.txt).

Added to each item in items.json (only when the book has them):
    k   category ("Wondrous item", "Ring", "Staff", "Magic weapon", "Weapon ability", "Adventuring gear"...),
        from the section of the book the item sits in
    au  aura ("moderate transmutation"), rq  construction requirements ("Craft Wondrous Item, bull's strength"),
    cc  cost to create ("2,000 gp (+2), 8,000 gp (+4)")
item-text.json maps an item's name to its whole text (tables such as the Bag of Holding's included), for items whose
text is longer than the summary in items.json. The Item Finder (js/itembook.js) searches and shows it; it's a separate
file so the rest of the sheet doesn't load it.

Usage:
    python tools/build_item_text.py <folder with book-*.db files> data/srd
"""
import html, json, os, re, sqlite3, sys
from collections import Counter

SRC, OUT = sys.argv[1], sys.argv[2]
BOOKS = [('cr', 'CRB'), ('apg', 'APG'), ('um', 'UM'), ('uc', 'UC'), ('arg', 'ARG'), ('acg', 'ACG'), ('ucampaign', 'UCa'), ('ue', 'UE'),
         ('b1', 'B1'), ('b2', 'B2'), ('b3', 'B3'), ('b4', 'B4'), ('tech', 'TG'), ('ma', 'MA'), ('mc', 'MC'), ('npc', 'NPC'), ('gmg', 'GMG')]


def text(h):
    if not h:
        return ''
    t = re.sub(r'</(b|strong|i|em)>(?=[A-Z])', ': ', h)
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


# The book sections above an item, joined ("magic items / wondrous items / ...") -> its category; first match wins
CATS = [
    (r'cursed', 'Cursed item'), (r'intelligent item', 'Intelligent item'), (r'artifact', 'Artifact'),
    (r'weapon special abilit', 'Weapon ability'), (r'armor special abilit|shield special abilit', 'Armor ability'),
    (r'specific (magic )?weapons|magic items / weapons', 'Magic weapon'),
    (r'specific (magic )?(armors?|shields)|magic items / armor', 'Magic armor'),
    (r'\brings\b', 'Ring'), (r'\brods\b', 'Rod'), (r'\bstaves\b', 'Staff'), (r'wondrous', 'Wondrous item'),
    (r'special materials', 'Special material'),
    (r'cybertech', 'Cybertech'), (r'pharmaceutical', 'Pharmaceutical'),
    (r'firearm|weapon descriptions|equipment / weapons|arms and armor / weapons|technology.* / weapons|(^|/ )weapons$', 'Weapon'),
    (r'armor descriptions|armor and shields|equipment / armor|(^|/ )armor$|eastern armor', 'Armor'),
    (r'alchemical', 'Alchemical'), (r'tools and skill kits', 'Tools and kits'), (r'clothing', 'Clothing'),
    (r'mounts|animals|transport', 'Animals, mounts and transport'),
    (r'adventuring gear|special substances|entertainment|trade goods', 'Adventuring gear'),
    (r'food|lodging|spellcasting and services', 'Food, lodging and services'),   # not "Goods and Services" itself
    (r'technolog|on signals|power generator', 'Technology'),
    (r'gear', 'Adventuring gear'),
]


def category(c, pid, book):
    names = []
    while pid:
        a = c.execute('select parent_id, name from sections where section_id=?', (pid,)).fetchone()
        if not a:
            break
        names.append(clean(a[1]).lower())
        pid = a[0]
    path = ' / '.join(n for n in names[::-1][1:] if n and n != 'none')   # without the book's "Rules" list
    for rx, cat in CATS:
        if re.search(rx, path):
            return cat, path
    return ('Technology' if book == 'TG' else ''), path


# No section that says (racial equipment, mythic items, Eastern and primitive arms): the weapon and armor tables, then
# the item's slot and caster level
WEAPONS = {w['n'].lower() for w in json.load(open(os.path.join(OUT, 'weapons.json'), encoding='utf-8'))}
ARMOR = {a['n'].lower() for a in json.load(open(os.path.join(OUT, 'armor.json'), encoding='utf-8'))}
WORN = {'belt', 'body', 'chest', 'eyes', 'feet', 'hands', 'head', 'headband', 'neck', 'shoulders', 'wrists', 'wrist'}


def guess(k, slot, cl, where):
    slot = (slot or '').lower().strip()
    if k in WEAPONS:
        return 'Magic weapon' if cl else 'Weapon'
    if k in ARMOR:
        return 'Magic armor' if cl else 'Armor'
    if 'construct' in where:
        return 'Construct modification'
    if not cl:
        return 'Special material' if 'material' in where else 'Adventuring gear'
    if slot == 'ring':
        return 'Ring'
    if slot in ('armor', 'shield'):
        return 'Magic armor'
    if re.search(r'\bstaff\b', k):
        return 'Staff'
    if re.search(r'\brod\b', k):
        return 'Rod'
    return 'Wondrous item'


seen, extra, full, unknown = set(), {}, {}, Counter()
for book, abbr in BOOKS:
    path = os.path.join(SRC, f'book-{book}.db')
    if not os.path.exists(path):
        print('missing', path)
        continue
    c = sqlite3.connect(path)
    c.row_factory = sqlite3.Row
    for r in c.execute("select s.section_id, s.parent_id, s.name, s.description, s.body, s.lft, s.rgt, d.aura, d.slot, d.cl "
                       "from sections s join item_details d on d.section_id=s.section_id where s.type='item'"):
        name = clean(r['name'])
        k = name.lower()
        if not k or k in seen:
            continue
        seen.add(k)
        cat, where = category(c, r['parent_id'], abbr)
        if not cat:
            unknown[where] += 1
            cat = guess(k, r['slot'], clean(r['cl']), where)
        misc = {(m['subsection'] or '', m['field'] or ''): clean(text(m['value'])) for m in
                c.execute('select field, subsection, value from item_misc where section_id=?', (r['section_id'],))}
        x = {'k': cat} if cat else {}
        au = clean(r['aura'])
        if au and au.lower() not in ('none', '—', '-'):
            x['au'] = au
        rq = next((v for (sub, f), v in misc.items() if f.lower().startswith('requirement')), '')
        cc = next((v for (sub, f), v in misc.items() if f.lower() == 'cost' and sub.lower().startswith('construct')), '')
        if rq:
            x['rq'] = rq
        if cc:
            x['cc'] = cc
        extra[k] = x
        parts = [text(r['description']) if not r['body'] else '', text(r['body'])]
        for kid in c.execute('select name, type, body, description from sections where lft > ? and rgt < ? order by lft', (r['lft'], r['rgt'])):
            body = text(kid['body']) or text(kid['description'])
            if body:
                label = clean(kid['name'])
                parts.append((label + '\n' if label and kid['type'] == 'table' else '') + body)
        other = [f'{f}: {v}' for (sub, f), v in misc.items() if v and not f.lower().startswith('requirement') and f.lower() != 'cost']
        full[k] = (name, '\n'.join([p for p in parts if p] + other))

items_path = os.path.join(OUT, 'items.json')
items = json.load(open(items_path, encoding='utf-8'))
added, texts = 0, {}
for it in items:
    k = it['n'].lower()
    for key in ('k', 'au', 'rq', 'cc'):
        it.pop(key, None)
    x = extra.get(k)
    if x:
        it.update(x)
        added += 1
    if k in full:
        name, t = full[k]
        if len(t) > len(it.get('d') or '') + 20:
            texts[it['n']] = t
json.dump(items, open(items_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
json.dump(dict(sorted(texts.items())), open(os.path.join(OUT, 'item-text.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'details added to {added} of {len(items)} items; full text for {len(texts)} items')
print('categories:', Counter(it.get('k', '') for it in items).most_common())
if unknown:
    print('category guessed from slot and caster level for:', unknown.most_common(8))
