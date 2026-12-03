"""Build data/srd/race-options.json: alternate racial traits and racial favored class options from the
Advanced Race Guide in PSRD-Data (https://github.com/devonjones/PSRD-Data, release branch, book-arg.db), which
converts Paizo's Pathfinder RPG Reference Document (Open Game Content under the OGL 1.0a, see OGL.txt).

Usage:
    python tools/build_race_options.py <folder with book-arg.db> data/srd

Output, keyed by the race names in races.json ("Dwarf", "Half-Elf"):
    { "Dwarf": { "alt": [{ "n": name, "d": text, "r": [racial traits it replaces], "m": [ones it modifies] }],
                 "fcb": [{ "c": class, "d": text }] } }
"""
import html, json, os, re, sqlite3, sys

SRC, OUT = sys.argv[1], sys.argv[2]


def text(h):
    if not h:
        return ''
    t = re.sub(r'<br\s*/?>|</p>|</li>|</tr>', '\n', h)
    t = re.sub(r'<[^>]+>', '', t)
    t = html.unescape(t).replace('\xa0', ' ')
    t = re.sub(r'[ \t]+', ' ', t)
    return re.sub(r'\n\s*\n+', '\n', t).strip()


def traits_named(sentence):
    """'the skilled and spell-like ability racial traits' -> ['skilled', 'spell-like ability']"""
    s = re.sub(r'\b(racial traits?|traits?|the|an?|racial)\b', ' ', sentence, flags=re.I)
    parts = re.split(r',\s*(?:and|or)?\s*|\s+and\s+|\s+or\s+', s)
    return [re.sub(r'\s+', ' ', p).strip(' .;:') for p in parts if p.strip(' .;:')]


def replaces(body):
    rep, mod = [], []
    for m in re.finditer(r'(?:This|These) (?:alternate )?racial traits? (replaces?|modif(?:y|ies)) ([^.]+)\.', body, re.I):
        (rep if m.group(1).lower().startswith('replace') else mod).extend(traits_named(m.group(2)))
    return rep, mod


races = [x['n'] for x in json.load(open(os.path.join(OUT, 'races.json'), encoding='utf-8'))]
PLURAL = {'Dwarf': 'Dwarves', 'Elf': 'Elves', 'Half-Elf': 'Half-Elves', 'Gillman': 'Gillmen'}


def race_for(plural):
    for n in races:
        if plural in (n, n + 's', PLURAL.get(n)):
            return n
    return None


db = sqlite3.connect(os.path.join(SRC, 'book-arg.db'))
db.row_factory = sqlite3.Row
by_id = {r['section_id']: r for r in db.execute('select * from sections')}


def race_of(row):
    while row is not None:
        if row['type'] == 'race':
            return race_for(row['name'])
        row = by_id.get(row['parent_id'])
    return None


out = {}
for sec in [r for r in by_id.values() if r['name'] in ('Alternate Racial Traits', 'Favored Class Options')]:
    race = race_of(sec)
    if not race:
        continue
    entry = out.setdefault(race, {'alt': [], 'fcb': []})
    kids = db.execute('select * from sections where lft > ? and rgt < ? and parent_id = ? order by lft', (sec['lft'], sec['rgt'], sec['section_id'])).fetchall()
    for k in kids:
        body = text(k['body']) or text(k['description'])
        if not k['name'] or not body:
            continue
        if sec['name'] == 'Alternate Racial Traits':
            rep, mod = replaces(body)
            item = {'n': k['name'], 'd': body}
            if rep:
                item['r'] = rep
            if mod:
                item['m'] = mod
            entry['alt'].append(item)
        else:
            entry['fcb'].append({'c': k['name'], 'd': body})

with open(os.path.join(OUT, 'race-options.json'), 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
print(f"{len(out)} races, {sum(len(v['alt']) for v in out.values())} alternate racial traits, {sum(len(v['fcb']) for v in out.values())} favored class options")
