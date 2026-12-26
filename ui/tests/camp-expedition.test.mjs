import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCampSession, xorshift32, formatCampSeconds} from '../src/features/camp/camp-state.js';
import {parseExpeditionData, attachExpedition, chooseExpeditionItem, createMapActor, updateMapActor, mapActorSpans, MAP_ACTOR_FILES, zoneActorSpan, ZONE_ACTOR_FILE, GAMA_BUBBLE_FILES, INARI_RETURN_FILES, INARI_MODEL} from '../src/features/camp/camp-expedition.js';

import {GAMA_RETURN_BODY_FILES,campReturnTapScale} from '../src/features/camp/camp-return-motion.js';

// 原本素材を複製しない架空の計算試験。構造はJP16.1.1の表と同じ。
const row=[8000,750,1,6,100,0,0,3200,
  8360,6,75,120,-120,0,1500,22,1,2,80,9,140,0,1,1,40,0,
  -1,-1,-1,-1,-1,0,-1,-1,-1,-1,-1,0,973,213,107,40,40,8667,1];
const table=(arr)=>arr.join(',');
function fixture(extraRow={}) {
  const a=row.slice();
  for(const [i,n] of Object.entries(extraRow))a[i]=n;
  const event=a.slice();event[6]=5014;event[2]=14;
  return {files:{
    'Data/GamatotoExpedition.csv':'600,0,2\n2400,2,2\n-1,',
    'Data/GamatotoExpedition_Limit.csv':'2,1,10',
    'Data/GamatotoExpedition_Members.csv':Array.from({length:71},(_,i)=>i*27).join('\n'),
    'Data/GamatotoUnlockData.tsv':'id\ttype\tuserrank\tlevel\n0\t0\t0\t0',
    'Data/GamatotoExpedition_Stage.csv':table(a)+',//架空エリア',
    'Data/GamatotoExpedition_Stage_EVENT.csv':table(event)+',//5014:架空イベント',
    'Data/GamatotoExpedition_SpecialDropItem.csv':'0,1,14,1073,500,-1,30',
    'Data/Gamatoto_Bonus.csv':'1440,3\n10,50,20,1000',
    'res/GamatotoExpedition_Members_name_ja.csv':'0,-1,0,仮リーダー\n1,0,1,仮隊員\n-1,',
    'res/GamatotoExpedition_Log_1_ja.csv':'は,\n＠,',
    'res/GamatotoExpedition_Log_2_ja.csv':'試験で,\n＠,',
    'res/GamatotoExpedition_Log_3_ja.csv':'待機した,\n＠,'
  }};
}
function setup({config={},data=fixture(),profile,seed=1}={}) {
  const session=createCampSession({now:0,seed,inventory:{55:3,56:3,57:3},profile});
  attachExpedition(session,data,{returnTutorialSeen:true,...config});return session;
}
const run=(s,type,extra={})=>s.dispatch({type,...extra});
const tickN=(s,n,t=s.state.clock.now)=>{for(let i=0;i<n;i++)s.tick(t);};
function depart(s,areaId=0,mode=0){
  assert.equal(run(s,'start',{areaId,mode}).ok,true);
  s.tick(s.state.clock.now);
  assert.equal(run(s,'skipDeparture').ok,true);
  tickN(s,22);
  assert.equal(s.state.expedition.topState,2);
}
function complete(s,mode=0){
  assert.equal(run(s,'shorten',{mode}).ok,true);
  assert.equal(run(s,'advance').ok,true);
  assert.equal(run(s,'skipReturn').ok,true);
}
test('共有RNGはR(0)を非消費、R(1)を消費、固定20/40draw列と一致',()=>{
  const s=createCampSession({seed:1});
  assert.equal(s.R(0),0);assert.equal(s.state.rng.draws,0);assert.equal(s.R(1),0);assert.equal(s.state.rng.seed,xorshift32(1));
  const t=createCampSession({seed:1});
  const draws=Array.from({length:20},()=>t.R(30));assert.deepEqual(draws.slice(0,5),[27,27,29,7,17]);assert.equal(t.state.rng.seed,19518366);
  const u=createCampSession({seed:1});for(let i=0;i<20;i++){u.R(12);u.R(240)}
  assert.equal(u.state.rng.seed,1422920106);
});
test('独立タイマと描画hook、素材・助手上限',()=>{
  const s=createCampSession();
  const order=[];s.registerTimer('b',(now)=>{order.push('b');s.state.clock.baselines.b=now},20);
  s.registerTimer('a',(now,d)=>{order.push('a');assert.equal(d,1.5)},10);
  s.registerUpdate('update',()=>order.push('update'));
  s.registerDraw('draw',()=>{order.push('draw');s.R(1)});
  s.tick(1.5);s.draw();assert.deepEqual(order,['a','b','update','draw']);
  assert.equal(s.state.clock.baselines.b,1.5);assert.equal(s.state.clock.baselines.a,0);
  assert.equal(s.state.rng.draws,1);assert.equal(s.gain(92,9),5);assert.equal(s.gain(140,15000),9999);
  assert.equal(s.consume(92,6),false);assert.equal(s.count(92),5);
});
test('表欠損は開始拒否・イベントは明示的に開催指定',()=>{
  const bad=setup({data:{}});assert.equal(run(bad,'start',{areaId:0,mode:0}).ok,false);
  const s=setup();assert.equal(run(s,'start',{areaId:5014,mode:0}).ok,false);
  assert.equal(parseExpeditionData(fixture()).errors.length,0);
  const event=setup({config:{activeEvents:[5014]}});assert.equal(run(event,'start',{areaId:5014,mode:0}).ok,true);
});
test('出発確認時の秒時計・1秒境界・時短負値・強制帰還は報酬なし',()=>{
  const s=setup();depart(s);
  assert.equal(s.state.rng.draws,20);
  s.tick(0.5);assert.equal(s.state.expedition.remaining,3600);
  s.tick(1.5);assert.equal(s.state.expedition.remaining,3598.5);
  assert.equal(run(s,'shorten',{mode:1}).ok,true);assert.equal(s.state.expedition.remaining,-7201.5);
  assert.equal(formatCampSeconds(s.state.expedition.remaining),'00:00:00');
  const t=setup();depart(t);assert.equal(run(t,'forceReturn').ok,true);
  tickN(t,10);assert.equal(t.state.expedition.topState,0);tickN(t,12);
  assert.equal(t.state.expedition.transition,null);assert.equal(t.count(6),0);
  assert.equal(t.state.expedition.resolvedSerial,0);
});
test('帰還結果は再描画・再入場・再受取でも重複付与されない',()=>{
  let s=setup();depart(s);complete(s);
  const state=s.state.expedition,credited=s.count(6),draws=s.state.rng.draws;
  assert.ok(credited>0);assert.equal(state.resolvedSerial,state.serial);assert.equal(run(s,'skipReturn').ok,false);
  s.draw();s.draw();assert.equal(s.count(6),credited);assert.equal(s.state.rng.draws,draws);
  s=setup({profile:JSON.parse(s.serialize())});assert.equal(run(s,'skipReturn').ok,false);
  assert.equal(run(s,'advance').ok,true);
  tickN(s,91);
  assert.equal(s.state.expedition.topState,4);
  while(s.state.expedition.topState===4){tickN(s,4);assert.equal(run(s,'advance').ok,true);}
  tickN(s,30);assert.equal(run(s,'claim').ok,false);s.tick(0);assert.equal(run(s,'claim').ok,true);
  assert.equal(run(s,'claim').ok,false);tickN(s,28);
  assert.equal(s.state.expedition.topState,0);assert.equal(s.count(6),credited);
});
test('不発補完、XP換算の未知値は保留、未確認補正を推測しない',()=>{
  const noHit=fixture({7:0});const s=setup({data:noHit});depart(s);complete(s);
  assert.equal(s.state.expedition.reports.filter(x=>x.kind==='item').length,1);
  assert.equal(s.state.expedition.reports.at(-1).fallback,true);assert.ok(s.count(6)>0);
  const xp=fixture({7:10000,8:10000,9:10,10:1,11:1});
  const unknown=setup({data:xp});depart(unknown);complete(unknown);
  assert.equal(unknown.count(6),0);assert.ok(unknown.state.expedition.unresolvedRewards.length>0);
  const known=setup({data:xp,config:{xpConversion:{10:5000}}});depart(known);complete(known);
  assert.equal(known.count(6),30000);
});
test('抽選重み境界およびゾーン閾値を整数で比較',()=>{
  assert.equal(chooseExpeditionItem(row,0,0,8359),0);
  assert.equal(chooseExpeditionItem(row,0,0,8360),1);
  const s=setup();s.state.expedition.zone.hours=19;depart(s);complete(s);
  assert.equal(s.state.expedition.zone.runs,3);assert.equal(s.state.expedition.zone.remaining,86400);
});
test('特殊キャラの連続失敗天井は仮想フラグ、取得済みに再抽選しない',()=>{
  const s=setup({config:{activeEvents:[5014]}});s.state.expedition.specialPity[0]=29;depart(s,5014);complete(s);
  assert.equal(s.state.expedition.specialUnlocked[1073],true);
  assert.equal(s.state.expedition.specialPity[0],undefined);
  assert.equal(s.state.expedition.reports[0].kind,'special');
  assert.equal(s.state.expedition.reports[0].quantity,-1);
  assert.equal(s.count(1073),0);
});

test('満了時は操作を要求せず帰還。原本の状態6と日誌4F受付・取得ポップアップ',()=>{
  const s=setup({data:fixture({7:10000,8:10000,9:6,10:1,11:1})});
  depart(s);s.tick(3600);
  assert.equal(s.state.expedition.phase,'returning');
  assert.equal(run(s,'skipReturn').ok,true);
  assert.equal(s.state.expedition.phase,'success');
  assert.equal(run(s,'advance').ok,true);
  assert.equal(s.state.expedition.topState,6);
  tickN(s,20);
  assert.equal(s.state.expedition.levelFraction,Math.trunc(s.state.expedition.points*100/600)/100);
  tickN(s,71);
  assert.equal(s.state.expedition.topState,4);
  assert.equal(s.state.expedition.diaryIndex,1);
  assert.equal(run(s,'advance').ok,false);
  tickN(s,4);assert.equal(run(s,'advance').ok,true);
  assert.equal(s.state.expedition.diaryPickup.itemId,6);
  assert.equal(run(s,'advance').ok,true);
  assert.equal(s.state.expedition.diaryIndex,2);
});
test('Lv上昇時のみ原本衣装上限の更新・通知・衣装循環',()=>{
  const d=fixture({7:10000,8:10000,4:700});
  d.files['Data/GamatotoExpedition.csv']='600,0,2\n2400,2,4\n-1,';
  const s=setup({data:d});assert.equal(run(s,'cycleCostume').ok,false);
  depart(s);complete(s);run(s,'advance');tickN(s,21);
  const e=s.state.expedition;
  assert.equal(e.level,2);assert.deepEqual(e.levelNotice,{level:2,costume:4});
  assert.equal(e.costume,4);assert.equal(run(s,'advance').ok,true);
});
test('初期注入fixtureで自然到着後の6F成功演出を境界検証',()=>{
  const s=setup({config:{returnLeader:{x:470,y:460,vx:10}}});
  depart(s);s.tick(3600);s.tick(3600);
  assert.equal(s.state.expedition.phase,'return-arrived');
  run(s,'advance');tickN(s,4);
  assert.equal(s.state.expedition.phase,'return-arrived');
  tickN(s,1);assert.equal(s.state.expedition.phase,'success');
});
test('ネイティブ選択順: イベント先頭、通常の最初の未解放まで、その先を直接指定しても拒否',()=>{
  const d=fixture();
  d.files['Data/GamatotoExpedition_Limit.csv']='2,3,10';
  d.files['Data/GamatotoUnlockData.tsv']+='\n1\t1\t200\t2';
  const vals=idx=>{const v=row.slice();v[5]=idx===1?1:0;v[44]=idx+1;return v.join(',')+',//架空'+idx;};
  d.files['Data/GamatotoExpedition_Stage.csv']=[0,1,2].map(vals).join('\n');
  const s=setup({data:d,config:{activeEvents:[5014]}});
  const list=s.expedition.areas().filter(a=>a.available);
  assert.deepEqual(list.map(a=>[a.id,a.locked]),[[5014,false],[0,false],[1,true]]);
  assert.equal(run(s,'start',{areaId:2,mode:0}).ok,false);
});
test('オトート側/モーダル中は独立秒タイマーが進むが帰還状態を開始しない',()=>{
  const s=setup();depart(s);
  const before=s.state.rng.draws;
  s.setPresentation({view:'ototo'});s.tick(3600);
  assert.equal(s.state.expedition.topState,2);
  assert.equal(s.state.expedition.remaining,0);assert.equal(s.state.rng.draws,before);
  assert.equal(run(s,'advance').ok,false);
  s.setPresentation({view:'expedition',modal:true});s.tick(3600);assert.equal(s.state.expedition.topState,2);
  s.setPresentation({modal:false});s.tick(3600);assert.equal(s.state.expedition.topState,3);
});
test('W960/W1312 中央アンカー、物理CSS resizeとpresentation更新は乱数不消費',()=>{
  for(const w of [960,1312]){
    const s=setup({config:{width:w}});
    assert.equal(s.state.expedition.leader.x,w/2);
    const before=s.state.rng.draws;
    s.setPresentation({selection:true});s.setPresentation({selection:false});s.snapshot();s.draw();
    assert.equal(s.state.rng.draws,before);
    depart(s);assert.equal(s.state.expedition.leader.x,w/2);
    complete(s);assert.equal(s.state.expedition.leader.x,w/2);
  }
});
test('最大Lvは探索ポイントを増やさずゲージ0%、成功確認後ゲージ演出を省略',()=>{
  const s=setup({data:fixture({4:700})});depart(s);complete(s);
  run(s,'advance');tickN(s,21);run(s,'advance');tickN(s,70);
  while(s.state.expedition.topState===4){tickN(s,4);run(s,'advance');}
  tickN(s,31);run(s,'claim');tickN(s,28);
  assert.equal(s.state.expedition.level,2);assert.equal(s.state.expedition.points,600);assert.equal(s.state.expedition.levelFraction,0);
  depart(s);complete(s);assert.equal(s.state.expedition.points,600);assert.equal(s.state.expedition.earnedPoints,0);
  run(s,'advance');assert.equal(s.state.expedition.topState,4);
});
test('取得成功も時刻R60消費、日誌の時刻のみ並べ替える（報酬順序そのまま）',()=>{
  const s=setup({data:fixture({7:10000,8:10000,9:6,10:1,11:3})});
  depart(s);complete(s);
  const e=s.state.expedition;
  const rows=e.reports.filter(r=>r.kind==='item');
  const diary=e.diaryEntries.filter(r=>r.kind==='item');
  const draws=s.getTrace().filter(r=>r.kind==='rng'&&r.label==='gamatoto:diary-minute');
  assert.equal(rows.length,6);assert.equal(draws.length,6);
  assert.deepEqual(rows.map(r=>r.minute),draws.map(r=>r.detail.value+1));
  assert.deepEqual(diary.map(r=>r.quantity),rows.map(r=>r.quantity));
  assert.deepEqual(diary.map(r=>r.minute),rows.map(r=>r.minute).sort((a,b)=>a-b));
});
test('サイドバー: Lv/P/seed/隊員/在庫の同時変更を原子適用し再読込みでも保持',()=>{
  const d=fixture(),s=setup({data:d});
  const edit=patch=>run(s,'profile.edit',{patch});
  assert.equal(edit({level:2,points:0,inventory:{22:10}}).ok,false);
  assert.equal(s.count(22),0);
  assert.equal(edit({seed:123,userRank:700,level:2,points:600,members:[1],inventory:{22:10,55:4,85:9999}}).ok,true);
  const e=s.state.expedition;
  assert.equal(e.level,2);assert.equal(e.points,600);assert.equal(e.members[0].id,1);assert.equal(e.actors[0].id,1);
  assert.equal(s.state.rng.seed,123);assert.equal(s.state.rng.draws,0);
  assert.equal(s.count(22),10);assert.equal(s.count(85),9999);
  const p=s.profileSettings();assert.equal(p.level,2);assert.equal(p.pointsMax,600);assert.equal(p.memberOptions[0].id,1);
  const restored=setup({data:d,profile:JSON.parse(s.serialize())});assert.equal(restored.state.expedition.members[0].id,1);assert.equal(restored.count(22),10);
  const before=s.snapshot();
  assert.equal(edit({members:[1,1],inventory:{22:0}}).ok,false);assert.deepEqual(s.snapshot(),before);
  assert.equal(edit({inventory:{85:10000}}).ok,false);assert.deepEqual(s.snapshot(),before);
  assert.equal(edit({inventory:{99999:1}}).ok,false);assert.deepEqual(s.snapshot(),before);
});
test('サイドバー: 探検中の時計移動と残秒変更は経過二重加算を起こさない',()=>{
  const s=setup();depart(s);s.tick(10);
  const e=s.state.expedition,remaining=e.remaining;
  const edit=patch=>run(s,'profile.edit',{patch});
  assert.equal(edit({now:86400,seed:3}).ok,false);assert.equal(s.state.clock.now,10);
  assert.equal(edit({now:86400,inventory:{55:9}}).ok,true);assert.equal(e.remaining,remaining);
  s.tick(86401);assert.equal(e.remaining,remaining-1);
  assert.equal(edit({remaining:180}).ok,true);s.tick(86402);assert.equal(e.remaining,179);
  assert.equal(edit({remaining:0}).ok,true);s.tick(86402);assert.equal(e.topState,3);
  assert.equal(edit({inventory:{55:0}}).ok,false);assert.equal(s.count(55),9);
});

test('原本006dfc1c 地図人物: 待機→0.5px/F歩行→到着抽選→行動/待機',()=>{
 const W=1312,a=createMapActor(W),spans={waitL:2,waitR:2,actionL:2,actionR:2,walkL:6,walkR:6};
 const draws=[],values=[0,1,24,90],rng=(n,label)=>{draws.push([n,label]);return values.shift();};
 updateMapActor(a,W,spans,rng);assert.equal(a.frame,1);assert.equal(draws.length,0);
 updateMapActor(a,W,spans,rng);assert.equal(a.clip,'walkL');assert.equal(a.mode,1);
 updateMapActor(a,W,spans,rng);assert.equal(a.x,655.5);
 for(let i=0;i<99;i++)updateMapActor(a,W,spans,rng);
 assert.equal(a.x,606);assert.equal(a.clip,'walkL');assert.equal(draws.length,1);
 updateMapActor(a,W,spans,rng);assert.equal(a.x,606);assert.equal(a.clip,'actionL');
 updateMapActor(a,W,spans,rng);updateMapActor(a,W,spans,rng);assert.equal(a.frame,0);assert.equal(a.mode,3);
 updateMapActor(a,W,spans,rng);updateMapActor(a,W,spans,rng);assert.equal(a.clip,'waitL');
 assert.deepEqual(draws.map(x=>x[0]),[4,4,100,100]);
});
test('地図人物6原本モーション構造を満たす場合だけRNG消費、保存復元/表示切替一致',()=>{
 const d=fixture(),clip='[modelanim:animation]\n1\n1\n0,11,-1,0,0\n2\n0,0,0,0\n2,0,0,0\n';
 for(const p of MAP_ACTOR_FILES)d.files[p]=clip;
 assert.equal(Object.keys(mapActorSpans(d)).length,6);
 let s=setup({data:d,config:{width:1312}});depart(s);
 assert.ok(s.state.expedition.mapActor);tickN(s,8);
 assert.ok(s.getTrace().some(x=>x.label==='gamatoto:map-wait'));
 const saved=JSON.parse(s.serialize()),other=setup({data:d,config:{width:1312},profile:saved});
 for(let i=0;i<50;i++){s.tick(0);other.tick(0);}
 assert.deepEqual(s.state.expedition.mapActor,other.state.expedition.mapActor);
 assert.deepEqual(s.state.rng,other.state.rng);
});
test('結果枠はraw数量と仮想実付与/在庫前後を分離、未知換算null',()=>{
 const d=fixture({7:10000,8:10000,9:6,10:1,11:1}),s=setup({data:d});
 s.gain(6,70);depart(s);complete(s);
 const e=s.state.expedition,r=e.resultItems[0];
 assert.equal(r.quantity,6);assert.equal(r.creditedQuantity,6);assert.equal(r.before,70);assert.equal(r.after,76);
 assert.equal(r.itemIconId,6);assert.equal(r.unit,'');
 assert.equal(e.leader.clip,e.returnSubstate===6?'success01':'success00');
 const u=setup({data:fixture({7:10000,8:10000,9:10,10:1,11:1})});
 depart(u);complete(u);
 const unknown=u.state.expedition.resultItems[0];assert.equal(unknown.creditedQuantity,null);
 assert.equal(unknown.before,null);assert.equal(unknown.after,null);
});
test('ゾーン最後の1回は通常XP換算とは別、同じ帰還で累積抽選しない',()=>{
 const s=setup({data:fixture({7:10000,8:10000,9:10,10:1,11:1}),config:{xpConversion:{10:100},zoneXpConversion:{10:50}}});
 s.state.expedition.zone={hours:19,remaining:300,runs:1};
 depart(s);complete(s);
 assert.equal(s.state.expedition.zone.runs,0);assert.equal(s.state.expedition.zone.hours,19);assert.equal(s.state.expedition.zoneTriggered,false);
 assert.equal(s.count(6),650);assert.equal(s.state.expedition.resultItems[0].creditedQuantity,650);
});
test('大成功effectは結果状態4/5/6を跨いで70Fで停止しloopしない',()=>{
 const s=setup({data:fixture({0:0})});depart(s);complete(s);
 assert.equal(s.state.expedition.greatEffectFrame,0);
 run(s,'advance');tickN(s,69);
 const e=s.state.expedition;assert.equal(e.greatEffectFrame,69);
 tickN(s,1);assert.equal(e.greatEffectFrame,-1);
 tickN(s,30);assert.equal(e.greatEffectFrame,-1);
});

test('ゾーン重ね: 最終キーのspan・独立frame・最後の1回からstate0までのラッチ',()=>{
 const d=fixture(),clip='[modelanim:animation]\n1\n2\n0,11,-1,0,0\n2\n-31,0,0,0\n-11,0,0,0\n0,12,-1,0,0\n2\n0,0,0,0\n20,0,0,0\n';
 d.files[ZONE_ACTOR_FILE]=clip;assert.equal(zoneActorSpan(d),31);
 const s=setup({data:d});const e=s.state.expedition;
 e.zone={hours:19,remaining:300,runs:1};s.expedition.latchZonePresentation();
 assert.equal(e.zoneBonusVisible,true);tickN(s,30);assert.equal(e.zoneBonusFrame,30);
 tickN(s,1);assert.equal(e.zoneBonusFrame,0);e.zone.runs=0;
 tickN(s,1);assert.equal(e.zoneBonusVisible,true);assert.equal(e.zoneBonusFrame,1);
 s.expedition.latchZonePresentation();assert.equal(e.zoneBonusVisible,false);
});

test('出発本体はF1でrunL0、F2から10pxずつ。ワイプF1のF88まで移動',()=>{
 const s=setup({config:{width:1312}}),e=s.state.expedition;
 assert.equal(run(s,'start',{areaId:0,mode:0}).ok,true);
 const x=e.leader.x;
 assert.equal(e.leader.clip,'waitL');s.tick(0);
 assert.deepEqual([e.leader.clip,e.leader.frame,e.leader.x],['runL',0,x]);
 const r=s.state.rng.draws;s.tick(0);
 assert.deepEqual([e.leader.frame,e.leader.x,s.state.rng.draws],[1,x-10,r]);
 tickN(s,4);assert.equal(e.leader.x,x-50);
 tickN(s,82);assert.equal(e.frame,88);assert.equal(e.leader.x,x-870);
 assert.deepEqual(e.transition,{kind:'departure',counter:1});
});

test('解放説明の行番号を維持し、不明列・コメントを表示しない',()=>{
 const d=fixture({5:1});
 d.files['Data/GamatotoUnlockData.tsv']+='\n1\t0\t200\t3';
 d.files['res/GamatotoExpedition_Stage_Free_ja.csv']='＠,＠,＠,//reserved\nfirst,second,third,hidden';
 const s=setup({data:d});const a=s.expedition.areas().find(v=>v.id===0);
 assert.equal(a.locked,true);assert.equal(a.unlockNotice,'first\nsecond\nthird');
});

test('連続スライド中は時計のみ進め、メイン探索状態機械のFや抽選を重ねない',()=>{
 const s=setup(),e=s.state.expedition;depart(s);
 const before={f:e.frame,remaining:e.remaining,rng:{...s.state.rng}};
 s.setPresentation({view:'expedition',slide:true});s.tick(10);
 assert.equal(e.frame,before.f);assert.equal(e.remaining,before.remaining-10);
 assert.deepEqual(s.state.rng,before.rng);
 assert.equal(run(s,'profile.edit',{patch:{remaining:100}}).ok,false);
 s.setPresentation({view:'expedition',slide:false});s.tick(10);
 assert.equal(e.frame,before.f+1);
});

test('共通テントの841回目だけR(5)、意図的な移動とは独立。焚火F80→F0、保存復元も同位相',()=>{
 const zeroSeed=Array.from({length:100},(_,i)=>i+1).find(n=>xorshift32(n)%5===0);
 assert(zeroSeed);
 for(const [seed,expected] of [[1,60],[zeroSeed,0]]){
  const s=createCampSession({seed});
  assert.deepEqual(s.state.campProps,{tent:60,fire:0});
  tickN(s,80);assert.deepEqual(s.state.campProps,{tent:140,fire:80});
  s.tick(0);assert.deepEqual(s.state.campProps,{tent:141,fire:0});
  tickN(s,759);
  assert.deepEqual(s.state.campProps,{tent:900,fire:30});assert.equal(s.state.rng.draws,0);
  const restored=createCampSession({profile:JSON.parse(s.serialize())});
  restored.setPresentation({slide:true});
  s.setPresentation({modal:true});s.tick(0);
  assert.equal(s.state.campProps.tent,900);assert.equal(s.state.rng.draws,0);
  restored.tick(0);assert.deepEqual(restored.state.campProps,{tent:expected,fire:31});
  assert.equal(restored.state.rng.draws,1);
  assert.equal(restored.getTrace().find(v=>v.label==='camp:environment:tent')?.detail.bound,5);
 }
});

test('既定値の自然帰宅は連続フレームで左端から到着し、報酬を一度だけ確定',()=>{
 for(const [width,moves] of [[960,58],[1312,76]]){
  const s=setup({config:{width}});depart(s);s.tick(3600);
  const e=s.state.expedition,start=s.count(6);
  assert.deepEqual([e.phase,e.leader.x,e.leader.y,e.leader.vx,e.leader.vy,e.leader.frame],['returning',-100,460,10,0,0]);
  for(let f=1;f<moves;f++){
   tickN(s,1);
   assert.equal(e.phase,'returning',String(f));assert.equal(e.leader.x,-100+10*f);assert.equal(e.leader.y,460);assert.equal(e.leader.frame,f);
   assert.equal(s.count(6),start);
  }
  tickN(s,1);
  assert.equal(e.phase,'return-arrived');assert.equal(e.leader.x,width/2);assert.equal(e.leader.frame,0);
  assert.equal(e.resolvedSerial,e.serial);assert.equal(run(s,'skipReturn').ok,false);
  const after=s.count(6);tickN(s,12);assert.equal(s.count(6),after);
 }
});
test('v7自然帰宅停止の保存を再開しても隊員初期化乱数・報酬を重複させない',()=>{
 const s=setup();depart(s);s.tick(3600);const old=s.snapshot();
 delete old.expedition.returnMotionSource;old.expedition.returnMotionKnown=false;old.expedition.leader.vx=-10;old.expedition.leader.frame=600;
 const restored=setup({profile:old});const e=restored.state.expedition;
 assert.deepEqual(restored.state.rng,old.rng);
 assert.deepEqual(e.actors,old.expedition.actors);
 assert.equal(e.leader.frame,0);assert.equal(e.leader.vx,10);
 tickN(restored,58);assert.equal(e.phase,'return-arrived');assert.equal(e.resolvedSerial,e.serial);
 const amount=restored.count(6);tickN(restored,4);assert.equal(restored.count(6),amount);
});

test('日誌短縮は報酬・乱数を再計算せず通常結果へ。連打と早すぎる受け取りは拒否',()=>{
 const s=setup({data:fixture({7:10000,8:10000,9:6,10:1,11:1})});
 depart(s);complete(s);assert(run(s,'advance').ok);tickN(s,91);
 const e=s.state.expedition;assert.equal(e.phase,'diary');assert.equal(e.frame,0);
 assert.equal(run(s,'skipDiary').ok,false);tickN(s,4);
 const before=s.snapshot();assert.equal(run(s,'skipDiary').ok,true);
 assert.equal(e.phase,'result');assert.equal(e.diaryPickup,null);assert.equal(e.resultReady,false);
 assert.deepEqual(s.state.rng,before.rng);assert.deepEqual(s.state.inventory,before.inventory);
 assert.deepEqual(e.resultItems,before.expedition.resultItems);assert.deepEqual(e.diaryEntries,before.expedition.diaryEntries);
 assert.equal(run(s,'skipDiary').ok,false);assert.equal(run(s,'claim').ok,false);
 tickN(s,31);assert(run(s,'claim').ok);assert.equal(run(s,'claim').ok,false);
 assert.equal(e.history.length,1);assert.deepEqual(s.state.inventory,before.inventory);
});

test('未経験の初帰宅案内を表示するまではスキップ・結果入口をロック、一度だけ解放',()=>{
 const s=setup({config:{returnTutorialSeen:false}});depart(s);s.tick(3600);
 const e=s.state.expedition;assert.equal(run(s,'skipReturn').ok,false);
 tickN(s,58);assert.equal(e.phase,'return-arrived');assert(e.returnGuideText);
 assert.equal(run(s,'advance').ok,false);const rng={...s.state.rng};
 assert(run(s,'markReturnGuideSeen').ok);assert.equal(run(s,'markReturnGuideSeen').ok,false);
 assert.equal(e.returnGuideText,'');assert.equal(e.returnTutorialSeen,true);assert.deepEqual(s.state.rng,rng);
 assert(run(s,'advance').ok);tickN(s,5);assert.equal(e.phase,'success');
});
test('帰宅本体は原本spanの2周でリセットし、吹き出しは独立周期、タップ変形と結果は別',()=>{
 const a=n=>['[modelanim:animation]',1,1,'0,11,-1,0,0',2,'0,0,0,0',n+',0,0,0',''].join('\n');
 const d=fixture();GAMA_RETURN_BODY_FILES.forEach((p,i)=>d.files[p]=a(i===0?12:15));
 GAMA_BUBBLE_FILES.forEach(p=>d.files[p]=a(40));
 const s=setup({data:d});tickN(s,39);assert.equal(s.state.expedition.leader.bubbleFrame,39);tickN(s,1);assert.equal(s.state.expedition.leader.bubbleFrame,0);
 depart(s);s.tick(3600);const e=s.state.expedition;tickN(s,23);assert.equal(e.leader.frame,23);
 tickN(s,1);assert.equal(e.leader.frame,0);assert.equal(e.leader.x,140);
 tickN(s,34);assert.deepEqual([e.phase,e.leader.frame,e.leader.bubbleFrame],['return-arrived',0,0]);
 tickN(s,39);assert.deepEqual([e.leader.frame,e.leader.bubbleFrame],[9,39]);
 tickN(s,1);assert.deepEqual([e.leader.frame,e.leader.bubbleFrame],[10,0]);
 assert.deepEqual([1,2,3,4,5].map(campReturnTapScale),[1,1.01,.98,1,1]);
});

test('いなり単独帰宅：初期乱数4回、左端y459、遅延後の加速と別枠の待機・成功、skipで隊員再初期化なし',()=>{
 const m=n=>['[modelanim:animation]',1,1,'0,11,-1,0,0',2,'0,0,0,0',n+',0,0,0',''].join('\n');
 const d=fixture();INARI_RETURN_FILES.forEach((p,i)=>d.files[p]=m([64,32,12,15,15][i]));
 const s=setup({data:d,config:{width:1312}});
 s.state.misc.shrine={inariStatus:3};depart(s);s.tick(3600);const e=s.state.expedition,actor=e.specialActors[0];
 assert.equal(actor.model,INARI_MODEL);assert.deepEqual([actor.x,actor.y,actor.vx,actor.xTarget,actor.clip],[-100,459,0,0,'runR']);
 const seeds=s.getTrace().filter(p=>p.kind==='rng').map(p=>p.label);
 assert(seeds.includes('gamatoto:special-side')&&seeds.includes('gamatoto:special-x'));
 const wait=actor.delay;tickN(s,wait-1);assert.equal(actor.x,-100);tickN(s,1);
 assert(actor.vx>=8.6&&actor.vx<=10.8);assert.equal(actor.x,Math.round((actor.xTarget-656-100+actor.vx)*100)/100);
 const before={...actor};assert(run(s,'skipReturn').ok);assert.deepEqual(actor,before,'原本はskipでいなりを再配置しない');
 for(let i=0;i<100&&actor.clip==='runR';i++)tickN(s,1);
 assert(['success00','success01'].includes(actor.clip));assert.equal(actor.vx,0);assert.equal(actor.y,459);
});
