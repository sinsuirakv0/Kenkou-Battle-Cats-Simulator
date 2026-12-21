#!/usr/bin/env python3
"""Offline generator using hash-verified owner asset files and exact public mirror samples."""
import argparse
import collections
import csv
import hashlib
import json
import struct
from pathlib import Path

REV='f76704c1beff33d598b671afa58ff5ac3cc70841'
BUILD='jp-1601010-a203b30526928308-19677f9f5e7482f4'
VERSION='16.1.1'
PINS={
    'Data/DailyLoginEventData.csv':'56f65def8fb4cd50a5c427cb24c9d88053b7d028',
    'Data/itemPack.tsv':'c9aedfc4ce44770fbaa4e013ad011125701992e0',
    'ImageData/loginbg.imgcut':'5f247caea0c00c226a0c1986057d07b2315ee5db',
}
def git_blob(raw):
    return hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest()

def source(root,name):
    p=root/name
    if not p.is_file():raise ValueError(f'original file missing: {name}')
    raw=p.read_bytes()
    if git_blob(raw)!=PINS[name]:raise ValueError(f'blob mismatched: {name}')
    return raw.decode('utf-8-sig')

def verified_png(asset,mirror,file,pins):
    sourcep=asset/'Image'/file
    mirrorp=mirror/file
    if file not in pins or not sourcep.is_file() or not mirrorp.is_file(): return None
    payload=sourcep.read_bytes()
    expected,byte_len=pins[file]
    if (git_blob(payload),len(payload))!=(expected,byte_len) or payload!=mirrorp.read_bytes():return None
    if not payload.startswith(b'\x89PNG\r\n\x1a\n') or payload[12:16]!=b'IHDR':return None
    return struct.unpack('>II',payload[16:24])

def build(asset,mirror,manifest,output):
    pins={f:(h,int(n)) for f,h,n in (row.split() for row in manifest.read_text().splitlines())}
    login={int(r[0]):int(r[5]) for r in csv.reader(source(asset,'Data/DailyLoginEventData.csv').splitlines()) if int(r[5])>=0}
    reader=csv.DictReader(source(asset,'Data/itemPack.tsv').splitlines(),delimiter='\t')
    campaigns={int(r['server']) for r in reader if int(r['server'])>=0}
    crop=source(asset,'ImageData/loginbg.imgcut').splitlines()
    if crop[:4]!=['[imgcut]','0','loginbg_001.png','1']:raise ValueError('unexpected crop template')
    x,y,w,h=map(int,crop[4].split(','))
    output.mkdir(parents=True,exist_ok=True)
    for kind,mapping in [('login',login),('packs',{i:i for i in campaigns})]:
        found={}
        for i,asset_id in sorted(mapping.items()):
            f=f'{"loginbg_" if kind=="login" else "itemPack_bnr_"}{asset_id:03d}.png'
            size=verified_png(asset,mirror,f,pins)
            if not size:continue
            if kind=='login':
                # Verify the shared template dimensions, but preserve the full PNG as
                # original art rather than assuming the in-game crop applies to every variant.
                if size!=(w+2*x,h+2*y):continue
                found[i]=[f,*size,0,0,*size]
            # Native pack art is a standalone banner. No resizing/crop inferred.
            elif size==(263,52):
                found[i]=[f,*size,0,0,*size]
        obj={'revision':REV,'buildId':BUILD,'version':VERSION,'kind':kind,'records':found}
        (output/(kind+'-previews.json')).write_text(json.dumps(obj,separators=(',',':'))+'\n',encoding='utf-8')
        print(kind,len(found),'records',len({a[0] for a in found.values()}),'verified PNGs')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('asset_root',type=Path)
    parser.add_argument('mirror_pngs',type=Path)
    parser.add_argument('pin_manifest',type=Path)
    parser.add_argument('output',type=Path)
    a=parser.parse_args()
    build(a.asset_root,a.mirror_pngs,a.pin_manifest,a.output)

if __name__=='__main__':
    main()
