#!/usr/bin/env python3
"""Read only pinned JP catalog and reference stage data, producing static targets."""
import argparse
import collections
import csv
import hashlib
import json
from pathlib import Path

REV = 'f76704c1beff33d598b671afa58ff5ac3cc70841'
STAGE_REV = '20ad363ab0b96125100ab9ad8a02f17806deef95'
PINS = {
    'Mission_Condition.csv':'7011b5407282d261eb3a2f738e7df82c59d620a7',
    'Mission_Data.csv':'89ab532be918cdad67a599f2d1a5f5fb93b787a3',
    'Mission_LimitOption.json':'fbb51dfd2c7fa3e93bcf94d636841716c4e72bef',
    'Mission_Unlock_Condition.csv':'a341d0ad8967e03ef710c592bccabce4725ae7dd',
    'MapConditions.json':'851a4924ff3e9240a681428b0f9c50d10985a59b',
    'DailyLoginEventGrade.json':'773392c1299b0a6d0aea6f328150007fa8627cec',
    'Mission_Monthly.csv':'789b2ba4713d691347543f47e341a6de91529afe',
    'Mission_Group.csv':'af4b7dafa5392f90b35f8ae1307ba6e269f2ba83',
}

def read(asset, name):
    raw=(asset/'Data'/name).read_bytes()
    pin=hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest()
    if pin!=PINS.get(name):
        raise ValueError('wrong revision: '+name)
    return raw.decode('utf-8-sig')

def build(asset, database):
    if database.get('revision')!=STAGE_REV:
        raise ValueError('the map labels and keys require the pinned stage data')
    cols=list(csv.reader(read(asset,'Mission_Condition.csv').splitlines()))
    if cols[0]!=['id','mission_type','conditions_type','shortcut_id','progress_count','conditions_value']:
        raise ValueError('unsupported mission columns')
    conds={int(r[0]):[int(v) for v in r[1:]] for r in cols[1:]}
    if len(conds)!=len(cols)-1: raise ValueError('duplicated native mission ID')
    limits=json.loads(read(asset,'Mission_LimitOption.json'))['limitID']
    gates=json.loads(read(asset,'MapConditions.json'))['data']
    prereq={int(r['id']):r for r in csv.DictReader(read(asset,'Mission_Unlock_Condition.csv').splitlines())}
    missions={int(r['mission_id']):r for r in csv.DictReader(read(asset,'Mission_Data.csv').splitlines())}
    monthly=list(csv.DictReader(read(asset,'Mission_Monthly.csv').splitlines()))
    groups=list(csv.reader(read(asset,'Mission_Group.csv').splitlines()))
    monthly_type_check=[int(v) for r in groups[1:] for v in r[1:]]
    if not monthly or not all(conds[i][0]==3 for i in monthly_type_check):
        raise ValueError('monthly mission group and type disagreed')
    raw_grades=json.loads(read(asset,'DailyLoginEventGrade.json'))['DailyLoginStampID']
    grades={int(i):[v['DailyLoginStampGroupID'],v['DailyLoginStampGrade']] for i,v in raw_grades.items()}
    maps_index=collections.defaultdict(list)
    stage_index=collections.defaultdict(list)
    by_key={m['key']:m for m in database['maps']}
    for m in database['maps']:
        if isinstance(m.get('nativeId'),int):
            maps_index[m['nativeId']].append([m['key'],m['name']])
    for s in database['stages']:
        m=by_key.get(s.get('map'))
        if m and isinstance(m.get('nativeId'),int) and 0<=s['index']<100:
            stage_index[m['nativeId']*100+s['index']].append([m['key'],s['index'],m['name'],s['name']])

    maps={};stages={}
    def classify(code, kind):
        if not isinstance(code,int) or code<0:
            raise ValueError('unexpected mission target')
        source=maps_index if kind=='m' else stage_index
        target=maps if kind=='m' else stages
        candidates=source.get(code,[])
        if len(candidates)==1:
            target[code]=candidates[0]
        return [kind,code]

    rows={}
    for ident,r in sorted(conds.items()):
        category,typ,_,count,*values=r
        row={'category':category}
        targets=[]
        if typ in (0,25):
            targets=[classify(v,'m') for v in values]
        elif typ in (1,21):
            targets=[classify(v,'s') for v in values]
        elif typ==22:
            if len(values)<4 or values[0]!=-1 or not 0<=values[1]<=3:
                raise ValueError('unverified mission type 22 shape: '+str(ident))
            row['crown']=values[1]+1 if values[1] else None
            targets=[classify(v,'m') for v in values[3:]]
        elif typ==24:
            for v in values:
                if v<0:continue
                option=limits[str(v)]
                ms=option.get('Map',[])
                ss=option.get('Stage',[])
                if ss and (len(ms),len(ss))!=(1,1):
                    raise ValueError('unverified pair cardinality: '+str(ident))
                if ss: targets.append(classify(100*ms[0]+ss[0],'s'))
                else: targets.extend(classify(x,'m') for x in ms)
            # Exact parameters only; do not infer all allowed/forbidden combinations.
            row['ruleIds']=[v for v in values if v>=0]
        if targets:
            row['targets']=[list(x) for x in dict.fromkeys(tuple(x) for x in targets)]
        gate=prereq.get(int(missions[ident]['unlock_condition_id']))
        if gate:
            code=int(gate['MapConditions'])
            if code>=0:
                group=gates[str(code)]
                alternatives=[]
                for n in group.get('condition',[]):
                    if not 100000<=abs(n)<200000:
                        raise ValueError('unverified group condition encoding: '+str(n))
                    native_map=abs(n)-100000
                    slot=group.get('stage')
                    if isinstance(slot,int): kind,tgt=classify(native_map*100+slot,'s')
                    else:kind,tgt=classify(native_map,'m')
                    alternatives.append([kind,tgt,n<0])
                if alternatives:
                    row['group']={'id':code,'targets':alternatives}
                    if group.get('count',0)>0: row['group']['count']=group['count']
        rows[ident]=row
    return {'revision':REV,'stageRevision':STAGE_REV,'rows':rows,'maps':maps,'stages':stages,'loginGrades':grades}

def main():
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('asset_root',type=Path)
    args.add_argument('stage_database',type=Path)
    args.add_argument('output',type=Path)
    p=args.parse_args()
    data=build(p.asset_root,json.loads(p.stage_database.read_text(encoding='utf-8-sig')))
    def enc(value):
        return json.dumps(value,ensure_ascii=False,separators=(',',':'))
    text=['"revision":'+enc(data['revision']),'"stageRevision":'+enc(data['stageRevision'])]
    for section in ['rows','maps','stages']:
        text.append(enc(section)+':{\n'+',\n'.join(enc(str(k))+':'+enc(v) for k,v in data[section].items())+'\n}')
    p.output.write_text('{'+',\n'.join(text)+'\n}\n',encoding='utf-8')
    p.output.with_name('login-grades.json').write_text(enc({'revision':REV,'records':data['loginGrades']})+'\n',encoding='utf-8')
    print('targets',sum(bool(r.get('targets')) for r in data['rows'].values()),'group gates',sum(bool(r.get('group')) for r in data['rows'].values()),'maps',len(data['maps']),'stages',len(data['stages']),'login grades',len(data['loginGrades']))

if __name__=='__main__':
    main()
