"""Build data/srd/kits.json: the class kits (Ultimate Equipment, Advanced Class Guide) with their price, weight and
contents, from the sheet's own items.json and item-text.json, for the new-character wizard's Gear step.

Usage:
    python tools/build_kits.py data/srd
"""
import json, os, re, sys

OUT = sys.argv[1]
items = json.load(open(os.path.join(OUT, 'items.json'), encoding='utf-8'))
text = json.load(open(os.path.join(OUT, 'item-text.json'), encoding='utf-8'))

kits = []
for it in items:
    m = re.match(r"^(.+?)['’]s Kit$", it['n'])
    if not m:
        continue
    t = text.get(it['n']) or it.get('d') or ''
    contents = re.search(r'(?:kit|it|this) (?:includes|contains|consists of) (.+?)\.(?:\s|$)', t, re.I)
    price = re.search(r'Price:\s*([\d,.]+)\s*gp', t)
    weight = re.search(r'Weight:\s*([\d,.]+)\s*lbs?', t)
    if not contents:
        continue
    kits.append({
        'n': it['n'], 's': it['s'], 'who': m.group(1),
        'cost': float(price.group(1).replace(',', '')) if price else it.get('p'),
        'w': float(weight.group(1).replace(',', '')) if weight else it.get('w'),
        'has': contents.group(1).strip(),
    })

with open(os.path.join(OUT, 'kits.json'), 'w', encoding='utf-8') as f:
    json.dump(kits, f, ensure_ascii=False, separators=(',', ':'))
print(f'{len(kits)} kits')
