import {nativeTraits,nativeTraitEdits} from './traits.js';

const limit=256*1024;
export const nativeCsvLimit=limit;
const common={hp:0,knockbacks:1,speed:2,intervalRaw:4,range:5};
const mappings={
  ally:{...common,cost:6,respawn:7,area:12},
  enemy:{...common,drop:6,area:11},
};
const attacks={
  ally:{damage:[3,59,60],frame:[13,61,62],rangeFlags:[99,102],range:[44,100,103],ability:63,scale:1},
  enemy:{damage:[3,55,56],frame:[12,57,58],rangeFlags:[95,98],range:[35,96,99],ability:59,scale:4},
};
const pattern={ally:/^unit\d+\.csv$/i,enemy:/^t_unit\.csv$/i};
const cellPattern=/^[\t ]*(?:[+-]?\d+|"[\t ]*[+-]?\d*[\t ]*")?[\t ]*$/;
const strNumber=value=>value.trim().replace(/^"|"$/g,'').trim();
const get=(cells,col)=>Number(strNumber(cells[col]??'')||0);
const err=message=>{throw Error(message);};
// 数値CSVに限る。コメント・空行・改行、未確認セルをそのまま残す。
function linesFor(side,text){
  if(!mappings[side]||typeof text!=='string'||new TextEncoder().encode(text).length>limit||/\u0000/.test(text))
    err('256 KiB以下の数値CSVを選択してください。');
  const lines=text.split(/(\r\n|\r|\n)/),rows=[];
  for(let i=0;i<lines.length;i+=2){
    const line=lines[i],comment=line.indexOf('//'),end=comment<0?line.length:comment;
    const body=line.slice(0,end).replace(/^\uFEFF/,'');
    if(!body.trim())continue;
    const cells=body.split(',');
    if(!cells.every(cell=>cellPattern.test(cell)&&(!strNumber(cell)||Number.isSafeInteger(Number(strNumber(cell))))))
      err('数値以外の列またはこの画面で扱えない数値があります。');
    rows.push({line:i,cells,comment,mark:line.startsWith('\uFEFF')});
  }
  const items=rows.slice(side==='enemy'?2:0);
  if(!items.length||items.some(row=>row.cells.length<(side==='enemy'?13:14)))err('キャラ本体の行を確認できません。');
  return {lines,items};
}
export function nativeCsvRows(side,fileName,text){
  if(typeof fileName!=='string'||!pattern[side]?.test(fileName))err(side==='enemy'?'t_unit.csvを選択してください。':'unitNNN.csvを選択してください。');
  return linesFor(side,text).items.map(({cells},index)=>({index,hp:get(cells,0),attack:get(cells,3)}));
}
function rowFor(side,source){
  if(!source||!Number.isSafeInteger(source.row)||source.row<0)err('編集する行が選ばれていません。');
  nativeCsvRows(side,source.fileName,source.text);
  const file=linesFor(side,source.text),record=file.items[source.row];
  if(!record)err('選択行が見つかりません。');
  return {file,record};
}
export function validateNativeSource(side,source){
  if(!source||Object.keys(source).some(k=>!['fileName','text','row'].includes(k)))err('元CSVの参照が不正です。');
  rowFor(side,source);
  return {fileName:source.fileName,text:source.text,row:source.row};
}
export function readNativeStats(side,source,animationLength=45){
  const {record:{cells}}=rowFor(side,source),map=attacks[side];
  const result=Object.fromEntries(Object.entries(mappings[side]).map(([key,index])=>[key,get(cells,index)]));
  result.area=result.area!==0;
  if(side==='ally')result.respawn*=2;
  if(get(cells,map.damage[1])<=0&&get(cells,map.damage[2])>0)err('攻撃段の途中が空の行は、この画面では編集できません。');
  result.attacks=map.damage.flatMap((column,i)=>{
    const damage=get(cells,column);
    if(i&&damage<=0)return [];
    const start=map.range[i&&get(cells,map.rangeFlags[i-1])?i:0];
    const width=get(cells,start+1),from=get(cells,start)/map.scale,to=from+width/map.scale;
    const representable=Number.isInteger(from)&&Number.isInteger(to)&&from>=-100000&&to<=100000&&to>=from;
    return [{damage,frame:get(cells,map.frame[i]),from:width&&representable?from:0,to:width&&representable?to:result.range,ability:map.ability+i>=cells.length||get(cells,map.ability+i)!==0}];
  });
  result.animationLength=Math.max(animationLength,...result.attacks.map(a=>a.frame+1));
  result.traits=nativeTraits(side,cells);
  return result;
}
export function exportNativeStats(side,source,draft){
  const {file,record}=rowFor(side,source),{cells}=record,map=attacks[side];
  const baseline=readNativeStats(side,source,draft.animationLength);
  const next=[...cells];
  function set(col,value){
    if(col>=cells.length||!Number.isSafeInteger(value))err('この版の元CSVには書き戻せない数値があります。');
    if(get(cells,col)===value)return;
    next[col]=cells[col].replace(/^([\t ]*).*?([\t ]*)$/,(_,before,after)=>before+value+after);
  }
  for(const [key,col] of Object.entries(mappings[side])){
    let value=draft[key];
    if(key==='area'){if(value===baseline.area)continue;value=+value;}
    if(key==='respawn'){if(value%2)err('味方の再生産は偶数フレームのみ元CSVに書き出せます。');value/=2;}
    set(col,value);
  }
  // 射程モード・独立した段の距離は元の設定を壊さない。変更は作品側だけに保存する。
  if(draft.attacks.length!==baseline.attacks.length||draft.attacks.some(({from,to},i)=>from!==baseline.attacks[i]?.from||to!==baseline.attacks[i]?.to))
    err('攻撃段の増減・判定範囲の変更は元CSVへの書き出し対象外です。作品ファイルに保存してください。');
  for(const [i,hit] of draft.attacks.entries()){
    if(i&&hit.damage<=0)err('連続攻撃の2段目以降は攻撃力1以上が必要です。');
    set(map.damage[i],hit.damage);set(map.frame[i],hit.frame);
    if(hit.ability!=null&&hit.ability!==baseline.attacks[i].ability)set(map.ability+i,+hit.ability);
  }
  for(const [col,value] of nativeTraitEdits(side,cells,draft.traits))set(col,value);
  const original=file.lines[record.line];
  file.lines[record.line]=(record.mark?'\uFEFF':'')+next.join(',')+(record.comment<0?'':original.slice(record.comment));
  return file.lines.join('');
}
