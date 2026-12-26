import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {inflateSync,deflateSync} from 'node:zlib';
import {decodeCharacterPack,encodeCharacterPack} from '../src/features/character-studio/creator-package.js';
import {basicCatTemplate,basicCatMotionLength} from '../src/features/character-studio/native-template.js';
import {readNativeStats,exportNativeStats} from '../src/features/character-studio/native-stats.js';
import {createCharacter} from '../src/features/character-studio/model.js';
import {nativeMotionSelection,nativeMotionText,motionSlots} from '../src/features/character-studio/motion-slots.js';
import {addRigPart,editRigKeys} from '../src/features/character-studio/rig-model.js';
import {crc32,readStoredZip,writeStoredZip} from '../studio-pack-zip.js';
import {encodeStudioPack} from '../studio-pack-format.js';

function chunk(kind,data){
  const out=Buffer.alloc(12+data.length);out.writeUInt32BE(data.length);out.write(kind,4);
  data.copy(out,8);out.writeUInt32BE(crc32(out.subarray(4,8+data.length)),8+data.length);return out;
}
function png(){
  const magic=Buffer.from([137,80,78,71,13,10,26,10]),header=Buffer.alloc(13);
  header.writeUInt32BE(16,0);header.writeUInt32BE(16,4);header[8]=8;header[9]=6;
  const scan=Buffer.alloc(16*(1+16*4));
  const idat=deflateSync(scan);assert.deepEqual(inflateSync(idat),scan);
  return Buffer.concat([magic,chunk('IHDR',header),chunk('IDAT',idat),chunk('IEND',Buffer.alloc(0))]);
}
function source(){
  const stem='000_f',csv=basicCatTemplate();
  const imgcut='[imgcut]\n0\noriginal-name.png\n1\n0,0,16,16,手\n';
  const mamodel=addRigPart('',imgcut,0).text;
  const motions=Object.fromEntries(motionSlots.map(({key},i)=>[key,editRigKeys(mamodel,'',1,i+3,{x:14+i})]));
  const data={...createCharacter('ally'),...readNativeStats('ally',csv,basicCatMotionLength),nativeTemplate:'cat-jp-16.1.1',motions,
    assets:{imgcut,mamodel,maanim:motions.attack},assetStem:stem};
  return {data,options:{stem,png:png(),csv}};
}

test('基本ネコのCSVは確認済みJPのGit blobとバイト一致、1形態目の生値を保持',()=>{
  const {data,options}=source(),raw=Buffer.from(options.csv.text);
  assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'0385070b1ae517d41cbb88507466f3cb2c134983');
  assert.deepEqual([data.hp,data.knockbacks,data.attacks[0].damage,data.cost,data.respawn,data.animationLength],[100,3,8,50,150,18]);
  assert.equal(exportNativeStats('ally',options.csv,data),options.csv.text);
});
test('ネイティブ名4モーション + 切り出し・モデル・画像・CSVを作品パックで完全に再読込する',()=>{
  const {data,options}=source(),bytes=encodeCharacterPack(data,options),files=readStoredZip(bytes);
  assert.deepEqual(files.map(f=>f.path),['manifest.json','Number/000_f.png','ImageData/000_f.imgcut','ImageData/000_f.mamodel',
    'ImageData/000_f00.maanim','ImageData/000_f01.maanim','ImageData/000_f02.maanim','ImageData/000_f03.maanim','Data/unit001.csv']);
  const decoded=decodeCharacterPack(bytes);
  const normalized=(bytes)=>Buffer.from(bytes).toString('utf8');
  assert(Buffer.from(decoded.png).equals(options.png));
  assert.equal(decoded.csv.text,options.csv.text);
  assert.equal(decoded.data.nativeTemplate,'cat-jp-16.1.1');
  assert.match(decoded.data.assets.imgcut,/\n000_f\.png\n/);
  assert.match(decoded.data.assets.mamodel,/^\[modelanim:model\]/);
  assert.equal(new Set(Object.values(decoded.data.motions)).size,4);
  for(const entry of files.filter(f=>f.path.endsWith('.maanim')))assert.match(normalized(entry.bytes),/^\[modelanim:animation\]/);
  assert.deepEqual(encodeCharacterPack(decoded.data,{...options,csv:decoded.csv}),bytes);
});
test('欠落・混在する種類・元CSVの形態不一致・古い1モーションを静かに補い直さない',()=>{
  const {data,options}=source(),{idle,...short}=data.motions;
  assert.throws(()=>encodeCharacterPack({...data,motions:short},options),/待機/);
  assert.throws(()=>encodeCharacterPack(data,{...options,stem:'000_c'}),/形態/);
  assert.throws(()=>encodeCharacterPack(data,{...options,stem:'001_f'}),/ID/);
  assert.throws(()=>nativeMotionSelection('anything.maanim','ally'),/00〜03/);
  assert.throws(()=>nativeMotionSelection('000_f04.maanim','ally'),/00〜03/);
  assert.throws(()=>nativeMotionSelection('000_e03.maanim','ally'),/形態/);
  assert.deepEqual(nativeMotionSelection('001_e03.maanim','enemy'),{stem:'001_e',key:'knockback'});
  const old=encodeStudioPack([{kind:'character',id:'legacy',data:{...createCharacter('ally'),assets:data.assets},png:options.png}]);
  assert.equal(decodeCharacterPack(old).data.assets.maanim,data.motions.attack);
  assert(!decodeCharacterPack(old).data.motions);
});
test('ケース違いの互換ヘッダーを本家に揃え、ZIP内部の差し替えを拒否する',()=>{
  const {data,options}=source();
  assert.match(nativeMotionText('\uFEFF[MODELANIM:ANIMATION]\r\n1\r\n0\r\n'),/^\uFEFF\[modelanim:animation\]/);
  const files=readStoredZip(encodeCharacterPack(data,options));
  const second={...files[4],bytes:files[5].bytes};
  const contradictory=writeStoredZip([...files.slice(0,4),second,...files.slice(5)]);
  // 名前が正しい別モーションとして同じ内容が使われること自体は禁止しない。目録・順序のすり替えを拒否する。
  assert.equal(decodeCharacterPack(contradictory).data.motions.walk,decodeCharacterPack(contradictory).data.motions.idle);
  assert.throws(()=>decodeCharacterPack(writeStoredZip([files[0],files[1],files[2],files[3],files[5],files[4],...files.slice(6)])),/一致/);
});
