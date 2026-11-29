"""Write every feat's full rules text to data/srd/feat-text.json, from the same PSRD-Data SQLite books as
tools/build_srd.py (Open Game Content under the OGL 1.0a, see OGL.txt).

feats.json keeps short versions (the benefit is cut at 700 characters); feat-text.json maps each feat's name to its
whole text, one labelled part per line: "Prerequisites: ...", "Benefit: ...", "Normal: ...", "Special: ...", and a
story feat's "Goal: ..." and "Completion Benefit: ...". The Feat Finder (js/featbook.js) searches and shows it; it's a
separate file so the rest of the sheet doesn't load it.

Usage:
    python tools/build_feat_text.py <folder with book-*.db files> data/srd
"""
import html, json, os, re, sqlite3, sys

SRC, OUT = sys.argv[1], sys.argv[2]
BOOKS = ['cr', 'apg', 'um', 'uc', 'arg', 'acg', 'ucampaign', 'ue', 'b1', 'b2', 'b3', 'b4', 'tech', 'ma', 'mc', 'npc', 'gmg']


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


LABEL = {'prerequisite': 'Prerequisites', 'prerequisites': 'Prerequisites', 'benefit': 'Benefit', 'benefits': 'Benefit'}
known = {f['n'].lower() for f in json.load(open(os.path.join(OUT, 'feats.json'), encoding='utf-8'))}
full = {}
for book in BOOKS:
    path = os.path.join(SRC, f'book-{book}.db')
    if not os.path.exists(path):
        print('missing', path)
        continue
    c = sqlite3.connect(path)
    c.row_factory = sqlite3.Row
    for r in c.execute("select section_id, name, description, body, lft, rgt from sections where type='feat'"):
        name = clean(r['name'])
        k = name.lower()
        if not k or k in full:
            continue
        parts = []
        intro = text(r['body'])
        if intro:
            parts.append(intro)
        for kid in c.execute('select name, description, body from sections where lft > ? and rgt < ? order by lft', (r['lft'], r['rgt'])):
            body = text(kid['body']) or text(kid['description'])
            if not body:
                continue
            label = clean(kid['name'])
            label = LABEL.get(label.lower(), label)
            parts.append(f'{label}: {body}' if label else body)
        if parts:
            full[k] = (name, '\n'.join(parts))

texts = {name: t for name, t in sorted(full.values())}
json.dump(texts, open(os.path.join(OUT, 'feat-text.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'full text for {len(texts)} feats ({sum(1 for k in known if k in full)} of {len(known)} in feats.json)')
