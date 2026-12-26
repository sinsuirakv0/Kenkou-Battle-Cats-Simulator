import test from 'node:test';
import assert from 'node:assert/strict';
import {campAssetUrl,campAssetPath,loadCampData,CAMP_REQUIRED_TABLES,CAMP_TABLES,actorFiles,campStartupMotionRequests} from '../src/features/camp/camp-assets.js';
import {createCampSession,shouldPersistCampFrame} from '../src/features/camp/camp-state.js';
import {attachMisc,MATERIAL_IDS} from '../src/features/camp/camp-misc.js';
const pin={revision:'a'.repeat(40),buildId:'fixture'},metadata={region:'jp',version:'16.1.1',revision:pin.revision,build_id:pin.buildId};
test('local snapshotの素材URL・path境界',()=>{
 assert.equal(campAssetUrl('Data/bg.csv',pin),'/api/asset/Data/bg.csv?localBuild=fixture&localRevision='+pin.revision);
 for(const path of ['/Data/bg.csv','Data/../bg.csv','Data/%2E%2E.csv','https://site.example/test.csv','foo/Data/x.csv','Data/x.mp3','Image/a.png?remote=1'])
  assert.throws(()=>campAssetPath(path));
 assert.throws(()=>campAssetUrl('Data/bg.csv',{...pin,revision:'latest'}));
 assert.throws(()=>campAssetUrl('Data/bg.csv',{...pin,buildId:'a/b'}));
});
test('同一snapshotを全ファイルに指定・欠損表は明示・途中更新拒否',async()=>{
 const calls=[];let status=0;
 const fake=async(url)=>{
  if(url==='/api/status'){status++;return new Response(JSON.stringify({metadata}),{status:200});}
  calls.push(url);assert.match(url,/^\/api\/asset\//);
  const u=new URL(url,'https://localhost');
  assert.equal(u.searchParams.get('localBuild'),'fixture');assert.equal(u.searchParams.get('localRevision'),pin.revision);
  return new Response('0,1,2',{status:url.includes('Gamatoto_Bonus.csv')?404:200});
 };
 const data=await loadCampData({fetcher:fake});assert.equal(status,2);
 assert.equal(calls.length,CAMP_TABLES.length);assert.ok(data.missingRequired.includes('Data/Gamatoto_Bonus.csv'));
 assert.equal(CAMP_REQUIRED_TABLES.length,42);
 let check=0;
 await assert.rejects(loadCampData({fetcher:async url=>url==='/api/status'?new Response(JSON.stringify({metadata:{...metadata,revision:(check++===0?'a':'b').repeat(40)}})):new Response('ok')}),/途中で変更/);
});
test('原本モーションtexture slotとaliasの接続',()=>{
 const g=actorFiles('gamatoto','waitL',{costume:2});
 assert.equal(g.model,'ImageData/gamatoto_002.mamodel');assert.equal(g.animation,'ImageData/gamatoto_waitL.maanim');
 assert.deepEqual(g.textures[1],{image:'Number/gamatoto_001.png',cut:'ImageData/gamatoto_001.imgcut'});
 assert.deepEqual(g.textures[2],{image:'Number/gamatoto_002.png',cut:'ImageData/gamatoto_002.imgcut'});
 const m=actorFiles('gamatotoMembers','waitL',{rarity:4});assert.equal(m.textures[2].image,'Number/gamatotoMembers_006.png');
 const b=actorFiles('img060_2','img060_2_remove');assert.equal(b.textures[60].image,'Image/img060_01.png');
 assert.equal(actorFiles('castleCustom_mainChara_001','castleCustom_mainChara_waitL').model,'ImageData/castleCustom_mainChara_001.mamodel');
 assert.equal(actorFiles('gamatoto_LvUp_000','levelUp').animation,'ImageData/gamatoto_LvUp_000.maanim');
 assert.equal(actorFiles('gamatoto','../../bad'),null);
});
// 原本を同梱しない境界試験：8種合成のうち最後を #140→#194 に設定。
const mixFixture={
 'Data/CastleCustomLimit.csv':[[5]],
 'Data/CastleRecipeUnlockData.csv':Array.from({length:16},(_,i)=>[i,-1,-1,-1,-1,-1,-1]),
 'Data/CastleRecipeUnlock.csv':Array.from({length:8},(_,id)=>[[id,0,0,0,10],[id,0,0,0,20],[id,0,0,0,30],...(id===0?[]:[[id,1,8,9,10],[id,1,0,0,20],[id,2,8,9,10],[id,2,0,0,20]])]).flat(),
 'Data/CastleMixRecipe.csv':Array.from({length:8},(_,i)=>[187+i,1,1,MATERIAL_IDS[i],5])
};
const config={ototoUnlocked:true,attackLevel:10,chargeLevel:10,rangeLevel:10};
const mixSession=profile=>{const s=createCampSession({now:0,seed:1,inventory:{140:5,92:1,194:9998},profile});attachMisc(s,mixFixture,config);s.setPresentation({view:'ototo'});return s;};
const act=(s,type,extra={})=>s.dispatch({type,...extra});
function start(s){
 assert.equal(act(s,'ototo.select',{id:7,part:0,mix:true}).ok,true);
 const x=act(s,'ototo.start');assert.equal(x.ok,true,JSON.stringify(x));
 assert.equal(act(s,'ototo.start').ok,false);
 assert.equal(s.count(140),0);assert.equal(s.count(92),0);assert.equal(s.count(194),9998);
 assert.equal(act(s,'ototo.skip').ok,true);
 for(let i=0;i<22;i++)s.tick(0);
 assert.equal(s.state.misc.ototo.state,12);
}
test('アンモナイトZ合成：重複開始・保存復元・残秒・完了一度・中断',()=>{
 let s=mixSession();start(s);
 s=mixSession(JSON.parse(s.serialize()));
 assert.equal(s.count(140),0);assert.equal(s.count(92),0);assert.equal(s.count(194),9998);
 s.tick(3600);assert.equal(s.state.misc.ototo.state,13);assert.equal(act(s,'ototo.finish').ok,false);
 assert.equal(act(s,'ototo.skip').ok,true);assert.equal(s.count(194),9999);
 assert.equal(s.state.misc.ototo.modal,'complete');assert.equal(act(s,'ototo.finish').ok,false);s.tick(3600);s.tick(3600);
 s=mixSession(JSON.parse(s.serialize()));for(let i=0;i<3;i++)s.tick(3600);
 assert.equal(s.state.misc.ototo.modal,'complete');assert.equal(act(s,'ototo.finish').ok,false);
 const restored=mixSession(JSON.parse(s.serialize()));
 assert.equal(restored.count(194),9999);assert.equal(act(restored,'ototo.finish').ok,false);
 const cancelled=mixSession();start(cancelled);
 assert.equal(act(cancelled,'ototo.cancel').ok,true);
 for(let i=0;i<23;i++)cancelled.tick(i);
 assert.equal(cancelled.count(140),0);assert.equal(cancelled.count(92),0);assert.equal(cancelled.count(194),9998);
});

test('一括frame更新でも定期保存し、状態遷移は即保存',()=>{let frame=1,last=1;const saves=[];for(let n=0;n<40;n++){frame+=4;if(shouldPersistCampFrame(frame,last,'work','work')){saves.push(frame);last=frame;}}assert.deepEqual(saves,[33,65,97,129,161]);assert.equal(shouldPersistCampFrame(3,1,'work','start'),true);assert.equal(shouldPersistCampFrame(3,1,'work','work'),false);});



test('キャンプ先読みは既知の画像とモーションだけ。初回の走行と保存済み衣装も同じ版',()=>{
 const requests=campStartupMotionRequests({costume:17,shrineGrade:4});
 for(const [model,clip,options] of requests){
  const spec=actorFiles(model,clip,options);assert(spec,model+':'+clip);
  for(const p of [spec.model,spec.animation,...spec.textures.filter(Boolean).flatMap(t=>[t.image,t.cut])])
    assert.match(campAssetPath(p),/\.(png|imgcut|mamodel|maanim)$/);
 }
 assert(requests.some(([m,c,o])=>m==='gamatoto'&&c==='runL'&&o.textureIndex===17));
 assert(requests.some(([m,c,o])=>m==='gamatoto'&&c==='runL'&&o.textureIndex===2));
 assert(requests.some(([m,c])=>m==='castleCustom_mainChara_001'&&c==='runL'));
 assert(requests.some(([m,c])=>m==='jinja_004'&&c==='jinja_004_02'));
 assert.equal(actorFiles('gamatoto_bonus','gamatoto_bonus').textures[0].image,'Number/gamatoto_bonus.png');
 assert(campStartupMotionRequests({costume:-1}).every(([m,c,o])=>m!=='gamatoto'||o.textureIndex===2));
});
