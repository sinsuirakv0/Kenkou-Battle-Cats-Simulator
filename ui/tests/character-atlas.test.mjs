import assert from 'node:assert/strict';
import test from 'node:test';
import {atlasPoint,atlasDragArea,parseAtlasText,rewriteAtlas,decodeAtlasCut,decodeAtlasPng} from '../src/features/character-studio/atlas.js';

const bounds={width:200,height:100};
const sprite='[imgcut]\r\n2\r\npicture.png\r\n+2\r\n\r\n 03, 4, 20, 12,顔, 左\r\n0,15,40,50,\r\n';
const area={x:3,y:4,width:20,height:12};

test('分割を追加しても元の行・名前・バージョンと行番号を保つ',()=>{
  const next=rewriteAtlas(sprite,{index:2,area:{x:170,y:70,width:30,height:30},name:'尾, 右',bounds});
  assert.equal(next,sprite.replace('+2\r\n','+3\r\n')+'170,70,30,30,尾, 右\r\n');
  const {imageName,version,cuts}=parseAtlasText(next,bounds);
  assert.equal(version,2);
  assert.equal(imageName,'picture.png');
  assert.deepEqual(cuts.map(cut=>[cut.index,cut.name]),[[0,'顔, 左'],[1,''],[2,'尾, 右']]);
  assert.equal(rewriteAtlas(next,{index:2,remove:true}),sprite);
  assert.throws(()=>rewriteAtlas(next,{index:0,remove:true}),/番号/);
});

test('選択行の座標か名前だけを編集し、名前変更で座標の書式を壊さない',()=>{
  const moved=rewriteAtlas(sprite,{index:0,area:{...area,x:9},bounds});
  assert.equal(moved,sprite.replace(' 03,',' 9,'));
  const named=rewriteAtlas(moved,{index:0,area:{...area,x:9},name:'あし, 前',bounds});
  assert.equal(named,moved.replace('顔, 左','あし, 前'));
  assert.equal(rewriteAtlas(named,{index:0,area:{...area,x:9},name:'あし, 前',bounds}),named);
  assert.equal(rewriteAtlas(named,{index:0,area:{...area,x:9},name:'',bounds}),named.replace(',あし, 前',''));
});

test('未作成から既存モデルと同形式で保存し、画像を指すヘッダーをURLとして開かない',()=>{
  const text=rewriteAtlas('',{fileName:'自作PNG.png',index:0,area,name:'顔',bounds});
  assert.equal(text,'[imgcut]\n0\n自作PNG.png\n1\n3,4,20,12,顔\n');
  assert.equal(parseAtlasText(text.replace('自作PNG.png','https://invalid.example/no-fetch.png')).imageName,'https://invalid.example/no-fetch.png');
  assert.throws(()=>rewriteAtlas('',{fileName:'line\ninvalid.png',index:0,area}),/ファイル名/);
  assert.throws(()=>rewriteAtlas(text,{index:0,area,name:'改行\n不正'}),/名前/);
  assert.throws(()=>rewriteAtlas(text,{index:0,area:{...area,width:0},bounds}),/幅/);
  assert.throws(()=>parseAtlasText(text,{width:10,height:40}),/範囲外/);
  assert.throws(()=>parseAtlasText(text.replace('3,4,20,12','3,4,-1,12')),/0以上/);
});

test('狭幅・拡大・逆向きドラッグが元PNGの同じ整数画素になる',()=>{
  const compact={left:15.5,top:800,width:280,height:140};
  const zoom={left:-128.5,top:-100,width:1120,height:560};
  const sample=(rect,x,y)=>atlasPoint({clientX:rect.left+rect.width*x,clientY:rect.top+rect.height*y},rect,bounds);
  const result=rect=>atlasDragArea('new',null,sample(rect,.75,.8),sample(rect,.1,.3),bounds);
  assert.deepEqual(result(compact),{x:20,y:30,width:130,height:50});
  assert.deepEqual(result(zoom),result(compact));
  assert.deepEqual(sample(zoom,2,-10),{x:200,y:0});
  assert.equal(atlasPoint({clientX:0,clientY:0},{...compact,width:0},bounds),null);
});

test('移動と4隅のサイズ変更を画像端と最低1画素に制限する',()=>{
  assert.deepEqual(atlasDragArea('move',area,{x:10,y:10},{x:-20,y:200},bounds),{x:0,y:88,width:20,height:12});
  assert.deepEqual(atlasDragArea('se',area,{x:23,y:16},{x:-20,y:200},bounds),{x:3,y:4,width:1,height:96});
  assert.deepEqual(atlasDragArea('nw',area,{x:3,y:4},{x:40,y:-20},bounds),{x:22,y:0,width:1,height:16});
  assert.deepEqual(atlasDragArea('ne',area,{x:23,y:4},{x:250,y:12},bounds),{x:3,y:12,width:197,height:4});
  assert.deepEqual(atlasDragArea('sw',area,{x:3,y:16},{x:-50,y:26},bounds),{x:0,y:4,width:23,height:22});
});


test('単独選択は実際の拡張子だけを読み、imgcutの元ファイル名と書式を保つ',async()=>{
  const input={name:'000_f.json',get size(){throw Error('読み込み禁止');}};
  await assert.rejects(decodeAtlasCut(input,bounds),/imgcutファイル/);
  await assert.rejects(decodeAtlasPng(input),/PNGファイル/);
  const text='\uFEFF'+sprite;
  const file=new File([text],'000_f.imgcut');
  const imported=await decodeAtlasCut(file,bounds);
  assert.equal(imported.fileName,'000_f.imgcut');
  assert.equal(imported.text,text);
  assert(rewriteAtlas(imported.text,{index:0,area:{...area,x:11},bounds}).startsWith('\uFEFF[imgcut]\r\n'));
  assert.equal(imported.parsed.cuts[0].name,'顔, 左');
  await assert.rejects(decodeAtlasCut(file,{width:22,height:100}),/範囲外/);
});
