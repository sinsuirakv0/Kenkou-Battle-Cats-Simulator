import {studioFileLimit} from './src/shared/ui/studio-files.js';

export const studioPackLimit=16*1024*1024;
export const studioPackCount=128;
export const studioPngLimit=4*1024*1024;
const maxFiles=1+2*studioPackCount;
const fileLimit=path=>/^(images|Number)\//.test(path)?studioPngLimit:studioFileLimit;
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const table=Uint32Array.from({length:256},(_,value)=>{
  for(let i=0;i<8;i++)value=(value>>>1)^((value&1)?0xedb88320:0);
  return value;
});
export function crc32(bytes){
  let crc=0xffffffff;
  for(let i=0;i<bytes.length;i++)crc=(crc>>>8)^table[(crc^bytes[i])&255];
  return (crc^0xffffffff)>>>0;
}
function check(ok){
  if(!ok)throw Error('作品パックのZIPが壊れているか、対応していない形式です。');
}
function checkPath(path,index,seen){
  check(typeof path==='string'&&(index===0?path==='manifest.json':
    /^(characters|stages)\/[0-9]{3}\.json$/.test(path)||/^images\/[0-9]{3}\.png$/.test(path)||
    /^Number\/[0-9]{3,6}_[fcsume]\.png$/.test(path)||
    /^ImageData\/[0-9]{3,6}_[fcsume](?:\.(?:imgcut|mamodel)|0[0-3]\.maanim)$/.test(path)||
    /^Data\/(?:unit[0-9]{3,6}|t_unit)\.csv$/.test(path)));
  check(!seen.has(path));seen.add(path);
}

// ZIP32、無圧縮、UTF-8。時刻・権限・余分なフィールドは固定して端末情報を含めない。
function header(path,bytes,crc,offset,central){
  const length=central?46:30;
  const buffer=new Uint8Array(length+path.length),view=new DataView(buffer.buffer);
  view.setUint32(0,central?0x02014b50:0x04034b50,true);
  const base=central?6:4;
  if(central){
    view.setUint16(4,20,true);
    view.setUint32(42,offset,true);
  }
  view.setUint16(base,20,true);
  view.setUint16(base+2,0x800,true);
  view.setUint16(base+8,0x21,true); // 1980-01-01
  view.setUint32(base+10,crc,true);
  view.setUint32(base+14,bytes.length,true);
  view.setUint32(base+18,bytes.length,true);
  view.setUint16(base+22,path.length,true);
  buffer.set(encoder.encode(path),length);
  return buffer;
}
function endRecord(count,start,end){
  const buffer=new Uint8Array(22),view=new DataView(buffer.buffer);
  view.setUint32(0,0x06054b50,true);
  view.setUint16(8,count,true);
  view.setUint16(10,count,true);
  view.setUint32(12,end-start,true);
  view.setUint32(16,start,true);
  return buffer;
}

export function storedSize(files){
  check(files.length>=2&&files.length<=maxFiles);
  const seen=new Set();
  let size=22;
  files.forEach(({path,bytes},index)=>{
    checkPath(path,index,seen);
    check(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=fileLimit(path));
    size+=30+46+2*path.length+bytes.length;
  });
  if(size>studioPackLimit)throw Error('作品パックは16 MiB以下にしてください。');
  return size;
}
export function writeStoredZip(files){
  const archive=new Uint8Array(storedSize(files)),directory=[];
  let cursor=0;
  function append(bytes){archive.set(bytes,cursor);cursor+=bytes.length;}
  for(const {path,bytes} of files){
    const crc=crc32(bytes);
    directory.push(header(path,bytes,crc,cursor,true));
    append(header(path,bytes,crc,cursor,false));append(bytes);
  }
  const start=cursor;
  for(const record of directory)append(record);
  append(endRecord(directory.length,start,cursor));
  return archive;
}

// 読込は自作パックの固定書式だけ。展開やファイル操作は行わず、内容から両ヘッダーを照合する。
export function readStoredZip(source){
  const archive=source instanceof ArrayBuffer?new Uint8Array(source):source;
  check(archive instanceof Uint8Array&&archive.length>=22);
  if(archive.length>studioPackLimit)throw Error('作品パックは16 MiB以下にしてください。');
  const view=new DataView(archive.buffer,archive.byteOffset,archive.byteLength);
  const end=archive.length-22,start=view.getUint32(end+16,true),count=view.getUint16(end+10,true);
  function match(offset,record){
    check(record.every((byte,i)=>archive[offset+i]===byte));
    return offset+record.length;
  }
  check(count>=2&&count<=maxFiles&&start<end);
  match(end,endRecord(count,start,end));
  const files=[],seen=new Set();
  let local=0,central=start;
  for(let i=0;i<count;i++){
    check(local+30<=start);
    const nameSize=view.getUint16(local+26,true),size=view.getUint32(local+22,true);
    const begin=local+30+nameSize;
    check(nameSize<=40&&size>0&&size<=studioPngLimit&&begin+size<=start);
    const name=archive.subarray(local+30,begin);
    check(name.every(byte=>byte<128));
    const path=decoder.decode(name);
    checkPath(path,i,seen);
    check(size<=fileLimit(path));
    const bytes=archive.subarray(begin,begin+size),crc=crc32(bytes);
    match(local,header(path,bytes,crc,local,false));
    central=match(central,header(path,bytes,crc,local,true));
    files.push({path,bytes});
    local=begin+size;
  }
  check(local===start&&central===end);
  return files;
}
