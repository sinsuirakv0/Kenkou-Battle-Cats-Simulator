#!/usr/bin/env python3
"""Generate a static, schedule-free JP catalog from one pinned Integrated-data checkout."""
import argparse
import collections
import csv
import hashlib
import json
import re
from pathlib import Path

REV = 'f76704c1beff33d598b671afa58ff5ac3cc70841'
SOURCE = {
    'Data/Mission_Data.csv': '89ab532be918cdad67a599f2d1a5f5fb93b787a3',
    'Data/Mission_Condition.csv': '7011b5407282d261eb3a2f738e7df82c59d620a7',
    'res/Mission_Name.csv': 'fe92741309e13332470ede7235ef91517c9b0ab8',
    'Data/DailyLoginEventData.csv': '56f65def8fb4cd50a5c427cb24c9d88053b7d028',
    'res/GatyaitemName.csv': 'e201721f74efc614e66bf81d88e506b77ea98173',
    'Data/itemPack.tsv': 'c9aedfc4ce44770fbaa4e013ad011125701992e0',
}

def read(root, name, sep=','):
    raw = (root / name).read_bytes()
    if hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest() != SOURCE[name]:
        raise ValueError(f'wrong source blob: {name}')
    return list(csv.reader(raw.decode('utf-8-sig').splitlines(), delimiter=sep))

def by_id(rows, path):
    result = {}
    for row in rows:
        if not row or not row[0].isdigit():
            raise ValueError(f'ID missing: {path}')
        ident = int(row[0])
        if ident in result:
            raise ValueError(f'duplicate ID: {ident} {path}')
        result[ident] = row
    return result

def plain(raw):
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]*>', ' ', raw)).strip()

def reward(c, i, n):
    return [c, i, n]

def build(root):
    item_names = {i: plain(x[0]) for i, x in enumerate(read(root, 'res/GatyaitemName.csv'))
                  if x and plain(x[0]) not in ('', '@', '＠')}
    names = by_id(read(root, 'res/Mission_Name.csv'), 'mission name')
    cond_rows = read(root, 'Data/Mission_Condition.csv')
    assert cond_rows[0][:5] == ['id', 'mission_type', 'conditions_type', 'shortcut_id', 'progress_count']
    conditions = by_id(cond_rows[1:], 'mission condition')
    mission_rows = read(root, 'Data/Mission_Data.csv')
    assert mission_rows[0] == ['mission_id', 'unlock_condition_id', 'priority', 'popup_condition', 'item_category', 'item', 'item_count']
    missions = []
    for ident, row in by_id(mission_rows[1:], 'mission').items():
        condition = conditions[ident]
        count = int(condition[4])
        title = plain(names[ident][1])
        # The UI has no progress state. Remove only the known progress suffix,
        # render a single goal placeholder from the explicit game-data field.
        title = re.sub(r'[（(]進行度\s*%d\s*/\s*%d[）)]', '', title).strip()
        if title.count('%d') == 1 and count > 0:
            title = title.replace('%d', str(count))
        title = title.replace('%d', '—')
        missions.append([ident, title, reward(*map(int, row[4:7]))])

    login = []
    # YBC's public stamp.html parser confirms the 7 fixed header fields,
    # followed by groups: reward count, text selector, then one reward triple per item.
    for ident, row in by_id(read(root, 'Data/DailyLoginEventData.csv'), 'daily login').items():
        days = []
        idx = 7
        while idx < len(row):
            count, _ = map(int, row[idx:idx+2]); end = idx + 2 + count * 3
            if count < 0 or end > len(row):
                raise ValueError(f'truncated reward group: {ident} at {idx}')
            records = [reward(*map(int, row[i:i+3])) for i in range(idx+2, end, 3)]
            days.append([r for r in records if r[0] >= 0 and r[2] > 0])
            idx = end
        login.append([ident, days])

    packs = []
    pack_rows = read(root, 'Data/itemPack.tsv', '\t')
    assert pack_rows[0][:12] == ['id', 'enable', 'display', 'server', 'server set', 'limitid', 'productName', 'HTMLname', 'priority', 'limitid2', 'userrank', 'day']
    for ident, row in by_id(pack_rows[1:], 'pack').items():
        server = int(row[3])
        html = row[7] if re.fullmatch(r'[a-zA-Z0-9_]{1,70}', row[7]) else None
        if (len(row) - 12) % 3:
            raise ValueError(f'truncated pack items: {ident}')
        contents = [reward(*map(int, row[i:i+3])) for i in range(12, len(row), 3)]
        packs.append([ident, server, plain(row[6]), html, [r for r in contents if r[0] >= 0 and r[2] > 0]])
    item_ids = {r[1] for r in [m[2] for m in missions]+[r for _, days in login for rs in days for r in rs]+[r for _, _, _, _, rs in packs for r in rs] if r[0] in (0, 3)}
    return {'schema': 1, 'revision': REV,
            'itemNames': {i: item_names[i] for i in sorted(item_ids) if i in item_names},
            'missions': missions, 'login': login, 'packs': packs}

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('asset_root', type=Path)
    ap.add_argument('output_dir', type=Path)
    args = ap.parse_args()
    result = build(args.asset_root)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    # One record per line makes reviews and future revisions diff cleanly.
    for kind in ('missions', 'login', 'packs'):
        def enc(x):
            return json.dumps(x, ensure_ascii=False, separators=(',', ':'))
        metadata = {k: result[k] for k in ('schema', 'revision', 'itemNames')}
        record_rows = ',\n'.join(map(enc, result[kind]))
        (args.output_dir / f'{kind}.json').write_text(enc(metadata)[:-1] + ',"rows":[\n' + record_rows + '\n]}\n', encoding='utf-8')
    print(json.dumps({k: len(result[k]) for k in ('missions', 'login', 'packs')}))

if __name__ == '__main__':
    main()
