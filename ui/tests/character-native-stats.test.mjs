import assert from 'node:assert/strict';
import test from 'node:test';
import {createCharacter,validateCharacter} from '../src/features/character-studio/model.js';
import {validateAssetTexts} from '../src/features/asset-studio/project.js';
import {serializeStudioFile,parseStudioFile} from '../src/shared/ui/studio-files.js';
import {nativeCsvRows,readNativeStats,exportNativeStats} from '../src/features/character-studio/native-stats.js';
import {definitionsFor,checkedTraits,nativeTraitEdits} from '../src/features/character-studio/traits.js';

const sample=(side='ally')=>{
  const row=Array.from({length:130},()=> '0');
  for(const [idx,val] of Object.entries({0:' 00200 ',1:'1',2:'8',3:'80',4:'18',5:'95',6:'110',7:'15',
    [side==='ally'?12:11]:'1',[side==='ally'?13:12]:'7',120:' -1234 ',129:'"12"'}))row[idx]=val;
  return row;
};
const fileFor=(side,row)=>side==='ally'?{fileName:'unit123.csv',text:'\uFEFF'+row.join(',')+' // memo\r\n'+sample(side).join(',')+'\r\n',row:0}
  :{fileName:'t_unit.csv',text:'123\n456\n// intro\n'+row.join(',')+'\n',row:0};
const input=(side,source)=>({...createCharacter(side),...readNativeStats(side,source)});

test('味方：停止と波動を既存CSVに反映し、未知列・別形態・BOM・改行を維持する',()=>{
  const row=sample(),src=fileFor('ally',row),draft=input('ally',src);
  assert.equal(draft.respawn,30);
  assert.equal(exportNativeStats('ally',src,draft),src.text);
  draft.hp=320;draft.traits={'stop':[30,90],'mini-wave':[22,3],'curse-immune':[]};
  const text=exportNativeStats('ally',src,draft);
  const first=text.split('\r\n')[0].split('//')[0].split(',');
  assert.equal(first[0],'\uFEFF 320 ');
  assert.equal(first[120],' -1234 ');
  assert(header(text).endsWith(' // memo'));
  assert.equal(text.split('\r\n')[1],src.text.split('\r\n')[1]);
  const decoded=readNativeStats('ally',{...src,text});
  assert.deepEqual(decoded.traits,draft.traits);assert.equal(decoded.hp,320);
});
function header(str){return str.split('\r\n')[0];}

test('敵：先頭2行を保護し、味方と違う列に停止・波動無効を書く',()=>{
  const src=fileFor('enemy',sample('enemy')),draft=input('enemy',src);
  draft.traits={'stop':[33,45],'wave-immune':[]};draft.drop=980;
  const text=exportNativeStats('enemy',src,draft);
  assert.match(text,/^123\n456\n\/\/ intro\n/);
  const out=readNativeStats('enemy',{...src,text});
  assert.deepEqual(out.traits,draft.traits);assert.equal(out.drop,980);
  assert.throws(()=>checkedTraits('enemy',{'wave-resist':[30]}),/陣営/);
});

test('真正の共有フラグだけを排他にし、同一の攻撃効果と免疫は両立する',()=>{
  assert.throws(()=>checkedTraits('ally',{'mini-wave':[30,2],wave:[30,2]}),/組み合わせ/);
  assert.throws(()=>checkedTraits('ally',{'stop-immune':[],'stop-resist':[30]}),/組み合わせ/);
  assert.throws(()=>checkedTraits('ally',{'stop-resist':[100]}),/範囲/);
  assert.deepEqual(checkedTraits('ally',{stop:[30,50],'stop-immune':[]}),{stop:[30,50],'stop-immune':[]});
  assert(definitionsFor('ally').some(d=>d.key==='stop-resist'&&d.talentId===19));
});

test('元CSVへの書き出しに対象外の耐性や範囲変更を混ぜない',()=>{
  const src=fileFor('ally',sample()),draft=input('ally',src);
  assert.throws(()=>exportNativeStats('ally',src,{...draft,traits:{'warp-resist':[30]}}),/本能/);
  assert.throws(()=>exportNativeStats('ally',src,{...draft,respawn:33}),/偶数/);
  assert.throws(()=>exportNativeStats('ally',src,{...draft,attacks:[{...draft.attacks[0],from:5}]}),/判定範囲/);
  assert.throws(()=>nativeCsvRows('ally','t_unit.csv',src.text),/unitNNN/);
  assert.throws(()=>nativeTraitEdits('ally',sample().slice(0,70),{'surge-immune':[]}),/版/);
});

test('既存JSONを正規化し直さず開け、特性は作品に往復できる',()=>{
  const seal=value=>validateCharacter(value,validateAssetTexts),draft=createCharacter('ally');
  const legacy=serializeStudioFile('character',draft,seal);
  assert.equal(serializeStudioFile('character',parseStudioFile(legacy,'character',seal),seal),legacy);
  const traits={'warp-resist':[35],wave:[15,2]};
  const text=serializeStudioFile('character',{...draft,traits},seal);
  assert.deepEqual(parseStudioFile(text,'character',seal).traits,traits);
});
