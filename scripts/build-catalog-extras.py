#!/usr/bin/env python3
"""Normalize public owner-pinned catalog extras. No schedule or host is read."""
import argparse
import csv
import hashlib
import json
import re
import runpy
from pathlib import Path

UNLOCK_HASH = 'a341d0ad8967e03ef710c592bccabce4725ae7dd'
REV = 'f76704c1beff33d598b671afa58ff5ac3cc70841'

def gb(raw):
    return hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest()

def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))

def plain(text):
    tagged=re.sub(r'<br\s*/?>','\n',text,flags=re.I)
    return re.sub(r'<[^>]+>','',tagged).strip()

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('asset_root',type=Path,help='jp/Integrated-data at the pinned revision')
    ap.add_argument('stage_database',type=Path)
    ap.add_argument('output',type=Path)
    args=ap.parse_args()
    r=args.asset_root
    base=Path(__file__).resolve().parent
    catalog=runpy.run_path(str(base/'build-plain-reference.py'))['build'](r)
    # The pinned full stage catalog supplies stable native-map/slot keys, not mission conditions.
    stages=read(args.stage_database)
    assert stages['revision']=='20ad363ab0b96125100ab9ad8a02f17806deef95',stages['revision']
    by_native={}
    maps={m['key']:m for m in stages['maps']}
    for e in stages['stages']:
        m=maps.get(e.get('map'))
        if m and isinstance(m.get('nativeId'),int) and 0<=e['index']<100:
            by_native.setdefault(m['nativeId']*100+e['index'],[]).append([m['key'],e['index'],m['name'],e['name']])
    raw=(r/'Data/Mission_Unlock_Condition.csv').read_bytes()
    assert gb(raw)==UNLOCK_HASH
    unlock={int(e['id']):e for e in csv.DictReader(raw.decode('utf-8-sig').splitlines())}
    missions=catalog['missions']
    native_data=dict((int(x['mission_id']),x) for x in csv.DictReader((r/'Data/Mission_Data.csv').read_text(encoding='utf-8-sig').splitlines()))
    ids={row[0] for row in missions}
    mission_extras={}
    for ident in sorted(ids):
        row=unlock.get(int(native_data[ident]['unlock_condition_id']))
        if not row: continue
        details={}
        for k,dest in [('unlock_stage_id','unlockStage'),('lock_stage_id','lockStage')]:
            i=int(row[k])
            if i>=0:
                opts=by_native.get(i,[])
                details[dest]=[i,opts[0] if len(opts)==1 else None]
        for k,dest in [('unlock_mission_id','unlockMission'),('lock_mission_id','lockMission')]:
            i=int(row[k])
            if i>=0:
                details[dest]=[i,i in ids]
        for k,dest in [('unlock_userrank','unlockRank'),('lock_userrank','lockRank')]:
            i=int(row[k])
            if i>0: details[dest]=i
        if any(int(row[k])>=0 for k in ['MapConditions','Unlock_Condition','challenge_days','Invitefriends_days']):
            details['additional']=True
        if details: mission_extras[ident]=details

    login=catalog['login']
    login_byid=dict((int(row[0]),row) for row in csv.reader((r/'Data/DailyLoginEventData.csv').read_text(encoding='utf-8-sig').splitlines()))
    login_extras={i:{'repeat':login_byid[i][6]=='1'} for i,_ in login}
    unit_names={}
    for pathname,expected,_ in (line.split() for line in (base/'reward-text-blobs.tsv').read_text(encoding='utf-8').splitlines()):
        if not pathname.startswith('jp/Integrated-data/res/'):
            raise ValueError(f'unexpected manifest path: {pathname}')
        p=r/pathname.removeprefix('jp/Integrated-data/')
        if not p.exists(): continue
        raw=p.read_bytes()
        if gb(raw)!=expected: continue
        if p.suffix=='.tsv':
            ident=int(p.stem.removeprefix('DailyLoginEventText_').removesuffix('_ja'))
            line=[plain(fields[0]) if fields else '' for fields in csv.reader(raw.decode('utf-8-sig').splitlines(),delimiter='\t')]
            days=dict(login)[ident]
            if len(line)==len(days):
                login_extras[ident]['texts']=line
        else:
            ident=int(p.stem.removeprefix('Unit_Explanation').removesuffix('_ja'))-1
            parsed=list(csv.reader(raw.decode('utf-8-sig').splitlines()))
            if parsed and parsed[0]:
                name=plain(parsed[0][0]).replace('\n',' ')
                if name and name not in ('＠','@','-') and len(name)<120:
                    unit_names[ident]=name
    for key,records in [('mission-extras',mission_extras),('login-extras',login_extras),('unit-names',unit_names)]:
        dest=args.output/(key+'.json')
        dest.parent.mkdir(exist_ok=True,parents=True)
        enc=lambda a:json.dumps(a,ensure_ascii=False,separators=(',',':'))
        content='{"revision":'+enc(REV)+',"records":{\n'+',\n'.join(enc(str(k))+':'+enc(v) for k,v in records.items())+'\n}}\n'
        dest.write_text(content,encoding='utf-8')
    print('mission details',len(mission_extras),'login per-day text',sum('texts'in r for r in login_extras.values()),'unit names',len(unit_names))

if __name__=='__main__':
    main()
