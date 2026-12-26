import assert from 'node:assert/strict';
import test from 'node:test';
import {attachMisc,parseMiscData,weightedChoice,shrineLevel,MATERIAL_IDS,timeLabel} from '../src/features/camp/camp-misc.js';

// 原本ではない検証用の最小表。同一形状の境界を作り資産を同梱しない。
function fixture(){
 const f={
  'Data/jinja_saisen.csv':Array.from({length:4},(_,i)=>[i,(i+1)*100000,5,85,1,5000,86,1,5000]),
  'Data/jinja_saisen_exdrop.csv':[[1,0,30,44]],
  'res/jinja_level.csv':Array.from({length:70},(_,i)=>[i===69?-1:100000,Math.min(8,1+Math.floor(i/10))]),
  'Data/omikuji_reward.csv':Array.from({length:6},(_,i)=>[i,4000,4000,2000,105,1]),
  'res/omikuji_text.csv':Array.from({length:180},(_,i)=>[Math.floor(i/30),Math.floor(i/3)%10,'fixture']),
  'res/omikuji_rewardtext.tsv':Array.from({length:4},(_,i)=>[i,'fixture']),
  'Data/Adreward_table.csv':[[0,0,300022,22,10000],[0,1600,300047,85,5000,86,5000],[1,1600,300547,22,5000,50,5000]],
  'Data/CastleCustomLimit.csv':[[5]],
  'Data/CastleRecipeUnlockData.csv':Array.from({length:16},(_,i)=>[i,-1,-1,-1,-1,-1,-1]),
  'Data/CastleRecipeUnlock.csv':Array.from({length:8},(_,id)=>[[id,0,0,0,10],[id,0,0,0,20],[id,0,0,0,30],...(id===0?[]:[[id,1,8,9,10],[id,1,0,0,20],[id,2,8,9,10],[id,2,0,0,20]])]).flat(),
  'Data/CastleMixRecipe.csv':Array.from({length:8},(_,i)=>[187+i,1,1,MATERIAL_IDS[i],5])
 };
 for(let i=0;i<8;i++)f['Data/CastleRecipe_'+String(i).padStart(3,'0')+'.csv']=Array.from({length:32},()=>[1,1,5,3,4,0,0,0,0,0]);
 for(const kind of ['Base','Deco'])for(let i=1;i<8;i++)f['Data/'+kind+'Recipe_'+String(i).padStart(3,'0')+'.csv']=Array.from({length:20},()=>[1,1,0,0,0,0,0,0,0,0,3,2,2,1,0,0,0,0]);
 return f;
}
function harness(opts={}){
 const actions=new Map(),updates=[],draws=[],timers=[],inventory={6:99_000_000,92:5,55:5,56:5,57:5,...Object.fromEntries(MATERIAL_IDS.map(i=>[i,100]))};
 const state={clock:{now:100,baselines:{}},inventory,userRank:2000,scene:0xC,...opts.state};
 const rtrace=[];
 const sess={state,profile:state,count:id=>state.inventory[id]??0,
  gain(id,n){state.inventory[id]=Math.min(id===92?5:MATERIAL_IDS.includes(id)?9999:Number.MAX_SAFE_INTEGER,(state.inventory[id]??0)+n)},
  consume(id,n){assert.ok(state.inventory[id]>=n);state.inventory[id]-=n;return true},
  R(n,label){rtrace.push([n,label]);return opts.roll?.(n,label)??0},
  registerAction(type,fn){assert.ok(!actions.has(type));actions.set(type,fn)},
  registerUpdate(name,fn,p){updates.push({fn,p})},registerDraw(name,fn,p){draws.push({fn,p})},
  registerTimer(name,fn,p){timers.push({fn,p})},
  dispatch(a){return actions.get(a.type)(a)},
  tick(now=state.clock.now){state.clock.now=now;for(const a of timers.slice().sort((a,b)=>a.p-b.p))a.fn(now);for(const a of updates.slice().sort((a,b)=>a.p-b.p))a.fn()},
  draw(){for(const a of draws.slice().sort((a,b)=>a.p-b.p))a.fn()},
  record(){}
 };
 attachMisc(sess,opts.data??fixture(),{timezoneOffsetSeconds:0,fortuneCategoryOrder:[0,1,2,3,4,5,6,7,8,9],fortuneEligibility:[true,true,true],exdropInitialCount:0,ototoUnlocked:true,attackLevel:10,rangeLevel:10,chargeLevel:10,...opts.config});
 return {sess,state,m:state.misc,rtrace,action:(type,fields={})=>sess.dispatch({type,...fields})};
}
test('表形状・重み境界・ゼロ埋め・時刻表示',()=>{
 const t=parseMiscData(fixture());
 assert.deepEqual(Object.values(t.valid),[true,true,true,true,true,true,true]);
 assert.equal(Object.values(t.recipes).flat().length,536);
 assert.equal(t.recipes['0:1'][0].materials.length,16);
 assert.equal(t.recipes['0:1'][0].materials[15].quantity,0);
 for(let i=0;i<10000;i++)assert.equal(weightedChoice(t.offers[0].choices,i).itemId,i<5000?85:86);
 assert.equal(shrineLevel(t.levels,99999).level,1);
 assert.equal(shrineLevel(t.levels,100000).level,2);
 assert.equal(shrineLevel(t.levels,6900000).max,true);
 assert.equal(timeLabel(-44),'00:00:00');
 assert.equal(timeLabel(3661),'01:01:01');
});
test('神社来訪・入力待機・奉納・二重確定防止・追加報酬置換',()=>{
 const {sess,state,m,rtrace,action}=harness({config:{exdropInitialCount:29}});
 assert.equal(action('shrine.visit',{eligible:true}).ok,true);
 assert.equal(m.shrine.returnRemaining-m.shrine.remaining,172800);
 assert.equal(action('shrine.tap').ok,true);
 for(let i=0;i<4;i++)sess.tick();assert.equal(m.shrine.modal,null);sess.tick();assert.equal(m.shrine.modal,'menu');
 const xp=state.inventory[6],brick=state.inventory[85];
 const beforeOffer=rtrace.length;
 assert.equal(action('shrine.offer',{index:1}).result.itemId,44);
 assert.deepEqual(rtrace.slice(beforeOffer).map(x=>x[0]),[10000,1]);
 assert.equal(state.inventory[85],brick);assert.equal(state.inventory[44],1);
 assert.equal(state.inventory[6],xp-200000);
 assert.equal(action('shrine.offer',{index:1}).ok,false);
 assert.equal(state.inventory[44],1);
 for(let i=0;i<49;i++)sess.tick();
 const before=rtrace.length;sess.draw();sess.draw();assert.equal(rtrace.length-before,3);
 for(let i=49;i<89;i++)sess.tick();assert.equal(m.shrine.modal,'result');
 assert.equal(action('shrine.ack').ok,true);
});
test('おみくじ9回抽選・同一49Fの描画ごと3回・カテゴリ定数未確認は無変更',()=>{
 const {sess,state,m,rtrace,action}=harness();
 action('shrine.visit',{eligible:true});action('shrine.tap');for(let i=0;i<5;i++)sess.tick();
 const before=rtrace.length;
 assert.equal(action('shrine.fortune').ok,true);
 assert.deepEqual(rtrace.slice(before).map(x=>x[0]),[6,10,9,8,3,3,3,10000,1]);
 for(let i=0;i<49;i++)sess.tick();const drawBefore=rtrace.length;
 sess.draw();sess.draw();assert.equal(rtrace.length-drawBefore,6);
 sess.tick();sess.draw();assert.equal(rtrace.length-drawBefore,6);
 assert.equal(m.shrine.inariStatus,1);
 assert.equal(sess.misc.beginExpedition(false),3);
 assert.equal(sess.misc.returnExpedition().inariStatus,4);
 sess.misc.clearExpeditionBlessing();assert.equal(m.shrine.inariStatus,0);
 const invalid=harness({config:{fortuneCategoryOrder:null}});invalid.action('shrine.visit',{eligible:true});invalid.action('shrine.tap');for(let i=0;i<5;i++)invalid.sess.tick();
 const rolls=invalid.rtrace.length,xp=invalid.state.inventory[6];
 assert.equal(invalid.action('shrine.fortune').ok,false);assert.equal(invalid.rtrace.length,rolls);assert.equal(invalid.state.inventory[6],xp);
});
test('袋の仮想条件・候補・キャンセル・二重付与',()=>{
 const {sess,state,m,action}=harness();
 assert.equal(action('bag.spawn',{eligible:true,width:960,condition:300047}).ok,true);
 assert.equal(m.bag.type,1);assert.equal(m.bag.x,120);
 assert.equal(action('bag.roll').ok,false);
 action('bag.open');action('bag.close');assert.equal(action('bag.roll').ok,false);
 action('bag.open');for(let i=0;i<4;i++)sess.tick();assert.equal(m.bag.modal,null);sess.tick();assert.equal(m.bag.modal,'confirm');const n=state.inventory[85];assert.equal(action('bag.roll').ok,true);
 assert.equal(state.inventory[85],n+1);assert.equal(action('bag.roll').ok,false);
});
test('オトート独立秒カウンタ・遷移初期1から10更新・素材消費・完了一回',()=>{
 const {sess,state,m,action}=harness();
 action('ototo.select',{id:1,part:0});
 assert.equal(action('ototo.start').ok,true);
 assert.equal(state.inventory[85],95);assert.equal(state.inventory[92],4);
 assert.equal(action('ototo.start').ok,false);
 for(let i=0;i<88;i++)sess.tick();
 assert.equal(m.ototo.transition,1);assert.equal(m.ototo.state,11);
 for(let i=0;i<9;i++)sess.tick();assert.equal(m.ototo.state,11);
 sess.tick();assert.equal(m.ototo.state,12);
 sess.tick(100.5);assert.equal(m.ototo.remaining,3600);
 sess.tick(101.5);assert.equal(m.ototo.remaining,3598.5);
 assert.equal(action('ototo.shorten',{itemId:55}).ok,false,'出発ワイプ中はUIと同様に操作を拒否');
 for(let i=0;i<10;i++)sess.tick(101.5);
 assert.equal(action('ototo.shorten',{itemId:55}).ok,true);
 assert.equal(m.ototo.completionPending,true);
 assert.equal(m.ototo.remaining,-1.5);
 sess.tick(101.5);assert.equal(m.ototo.state,13);
 assert.equal(action('ototo.finish').ok,false);assert.equal(m.ototo.development[1],0);
 assert.equal(action('ototo.skip').ok,true);assert.equal(m.ototo.development[1],1);assert.equal(m.ototo.modal,'complete');
 assert.equal(action('ototo.finish').ok,false);assert.equal(action('ototo.skip').ok,false);
 for(let i=0;i<5;i++)sess.tick();assert.equal(m.ototo.modal,'complete');assert.equal(m.ototo.development[1],1);
});
test('合成上限・中止無返却・不足時無変更',()=>{
 const {sess,state,m,action}=harness();
 action('ototo.select',{id:0,part:0,mix:true});
 assert.equal(action('ototo.start').ok,true);assert.equal(state.inventory[85],95);
 action('ototo.skip');for(let i=0;i<22;i++)sess.tick();
 assert.equal(m.ototo.state,12);
 state.inventory[187]=9999;
 assert.equal(action('ototo.shorten',{itemId:55}).ok,true);sess.tick();
 assert.equal(action('ototo.skip').ok,true);assert.equal(state.inventory[187],9999);
 assert.equal(action('ototo.finish').ok,false);assert.equal(action('ototo.ack').ok,true);
 for(let i=0;i<28;i++)sess.tick();
 action('ototo.select',{id:1,part:0});assert.equal(action('ototo.start').ok,true);
 action('ototo.skip');for(let i=0;i<22;i++)sess.tick();
 assert.equal(action('ototo.cancel').ok,true);assert.equal(state.inventory[85],90);
 for(let i=0;i<22;i++)sess.tick();
 state.inventory[85]=0;const assistants=state.inventory[92];
 assert.equal(action('ototo.start').ok,false);assert.equal(state.inventory[92],assistants);
});

test('実セッションとの連携：共有RNG・独立タイマー・再入場・保存の二重消費防止',async()=>{
 const {createCampSession}=await import('../src/features/camp/camp-state.js');
 const opts={data:{},seed:123,now:100,userRank:2000,inventory:{6:10000000,92:5,55:1,85:100,86:100,87:100}};
 const config={timezoneOffsetSeconds:0,fortuneCategoryOrder:[0,1,2,3,4,5,6,7,8,9],fortuneEligibility:[true,true,true],exdropInitialCount:0,ototoUnlocked:true,attackLevel:10,rangeLevel:10,chargeLevel:10};
 const sess=createCampSession(opts);attachMisc(sess,fixture(),config);
 assert.equal(sess.state.rng.draws,10);
 assert.ok(sess.state.misc.ototo.assistants.every(a=>a.x>=1190&&a.x<=1690));
 assert.equal(sess.dispatch({type:'shrine.visit',eligible:true}).ok,true);
 sess.setPresentation({view:'ototo'});
 assert.equal(sess.dispatch({type:'ototo.select',id:1,part:0}).ok,true);
 assert.equal(sess.dispatch({type:'ototo.start'}).ok,true);
 sess.dispatch({type:'ototo.skip'});
 for(let i=0;i<10;i++)sess.tick(100);
 sess.tick(102);
 assert.equal(sess.state.misc.ototo.state,12);
 assert.equal(sess.state.misc.ototo.remaining,3598);
 assert.equal(sess.state.misc.shrine.remaining,86298);
 const serialized=sess.serialize();
 const restored=createCampSession({profile:JSON.parse(serialized)});
 attachMisc(restored,fixture(),config);restored.setPresentation({view:'ototo'});
 assert.equal(restored.state.rng.draws,sess.state.rng.draws);
 restored.tick(103);
 assert.equal(restored.state.misc.ototo.remaining,3597);
 for(let i=0;i<10;i++)restored.tick(103);
 assert.equal(restored.dispatch({type:'ototo.shorten',itemId:55}).ok,true);
 restored.tick(103);
 assert.equal(restored.state.misc.ototo.state,13);
 assert.equal(restored.dispatch({type:'ototo.skip'}).ok,true);
 const done=restored.state.misc.ototo.development[1];
 assert.equal(restored.state.misc.ototo.modal,'complete');assert.equal(restored.dispatch({type:'ototo.finish'}).ok,false);
 assert.equal(restored.state.misc.ototo.development[1],done);
});

test('神社レベルアップはゲージ21更新→clip2の31F→通知、段階変更は旧モデルで帰宅',()=>{
 const {sess,m,action}=harness();
 m.shrine.cumulativeXp=900000;
 action('shrine.visit',{eligible:true});assert.equal(m.shrine.level,10);assert.equal(m.shrine.grade,1);
 action('shrine.tap');for(let i=0;i<5;i++)sess.tick();
 action('shrine.offer',{index:0});for(let i=0;i<89;i++)sess.tick();
 assert.equal(m.shrine.state,1);assert.equal(m.shrine.modal,'result');
 assert.equal(action('shrine.fortune').ok,false);
 action('shrine.ack');assert.equal(m.shrine.state,2);assert.equal(m.shrine.selector,0);
 for(let i=0;i<20;i++)sess.tick();assert.equal(m.shrine.level,10);assert.equal(m.shrine.gauge,100);
 sess.tick();assert.equal(m.shrine.level,11);assert.equal(m.shrine.selector,2);assert.equal(m.shrine.modal,null);
 for(let i=0;i<30;i++)sess.tick();assert.equal(m.shrine.modal,null);
 sess.tick();assert.equal(m.shrine.modal,'levelup');assert.equal(m.shrine.grade,1);action('shrine.ack');
 for(let i=21;i<=88;i++)sess.tick();
 assert.equal(m.shrine.state,4);assert.equal(m.shrine.grade,1);
 for(let i=0;i<11;i++)sess.tick();assert.equal(m.shrine.visible,false);
});
test('おみくじUR1600と特殊隊員条件は再正規化なし、アイテムは別通知のみ',()=>{
 const {sess,state,m,action}=harness({state:{userRank:1599,expedition:{specialMembers:{collabo:{id:7}}}},roll:(n,label)=>label==='misc.fortune.blessing'?1000:0});
 action('shrine.visit',{eligible:true});action('shrine.tap');for(let i=0;i<5;i++)sess.tick();
 const before=state.inventory[105]??0;
 assert.equal(action('shrine.fortune').fortune.blessing,3);assert.equal(state.inventory[105],before+1);
 for(let i=0;i<89;i++)sess.tick();assert.equal(m.shrine.state,5);assert.equal(m.shrine.modal,'fortune-result');
 action('shrine.ack');assert.equal(m.shrine.modal,'fortune-reward');assert.equal(m.shrine.result.itemId,105);
 action('shrine.ack');assert.equal(m.shrine.modal,null);assert.equal(state.inventory[105],before+1);
});
test('W1312の袋範囲・隊長完成の世界座標',()=>{
 const {sess,m,action}=harness({config:{width:1312,previewActorMotion:true}});
 assert.ok(m.ototo.assistants.every(a=>a.x>=1718&&a.x<=2218));
 assert.equal(action('bag.spawn',{eligible:true,condition:300047,width:1312}).ok,true);assert.equal(m.bag.x,120);
 assert.equal(action('ototo.select',{id:1,part:0}).ok,true);
 assert.equal(action('ototo.start').ok,true);action('ototo.skip');for(let i=0;i<22;i++)sess.tick();
 action('ototo.shorten',{itemId:55});sess.tick();
 assert.equal(m.ototo.state,13);
 for(let i=0;i<100&&m.ototo.job;i++)sess.tick();
 assert.equal(m.ototo.job,null);assert.equal(m.ototo.leader.x,1968);assert.equal(m.ototo.modal,null);
});

test('助手物理並び・出発delayの乱数とrunR、吹き出し独立40F',()=>{
 const {sess,m,rtrace,action}=harness({roll:(n,label)=>label==='misc.ototo.assistant.y'?9:0});
 assert.ok(m.ototo.assistants.every(a=>a.clip==='waitL'&&a.frame===45));
 action('shrine.visit',{eligible:true});for(let i=0;i<39;i++)sess.tick();
 assert.equal(m.shrine.bubbleFrame,39);sess.tick();assert.equal(m.shrine.bubbleFrame,0);
 action('ototo.select',{id:1,part:0});action('ototo.start');sess.tick();
 const target=m.ototo.assistants.find(a=>a.physicalIndex===0),x=target.x;
 assert.equal(target.delay,15);
 for(let i=0;i<14;i++)sess.tick();assert.equal(target.delay,1);
 assert.equal(rtrace.filter(r=>r[1]==='misc.ototo.start.assistantVelocity').length,0);
 sess.tick();assert.equal(target.clip,'runR');assert.equal(target.x,x+8.6);
 sess.tick();assert.equal(rtrace.filter(r=>r[1]==='misc.ototo.start.assistantVelocity').length,2);
});

test('未確定の追加報酬カウンタは本家の奉納ボタンを灰色にしない',()=>{
 const {sess,state,m,rtrace,action}=harness({config:{exdropInitialCount:undefined}});
 action('shrine.visit',{eligible:true});action('shrine.tap');for(let i=0;i<5;i++)sess.tick();
 const option=sess.misc.offerOptions().find(x=>x.index===1);
 assert.equal(option.enabled,true);assert.equal(option.executionBlocked,'exdrop-counter-unverified');
 const xp=state.inventory[6],before=rtrace.length;
 assert.equal(action('shrine.offer',{index:1}).reason,'exdrop-counter-unverified');
 assert.equal(state.inventory[6],xp);assert.equal(rtrace.length,before);assert.equal(m.shrine.counts[1],0);
});

test('オトート説明は選択部位と開発段階に対応する原本列を選ぶ',()=>{
 const data=fixture();
 data['res/CastleRecipeDescriptions.csv']=Array.from({length:8},(_,id)=>[id,...Array.from({length:15},(_,i)=>'desc'+id+':'+(i+1))]);
 data['res/localizable.tsv']='Castle_mixitem00\tfixture mix';
 const {sess,m}=harness({data});
 const pick=(part,id=1)=>sess.misc.recipeDescription({id,part});
 assert.equal(pick(0,0),'desc0:5');
 for(let i=0;i<4;i++){m.ototo.development[1]=i;assert.equal(pick(0),'desc1:'+(2+i));}
 assert.equal(pick(1),'desc1:10');assert.equal(pick(2),'desc1:11');
 m.ototo.base[1]=m.ototo.deco[1]=1;assert.equal(pick(1),'desc1:12');assert.equal(pick(2),'desc1:13');
 assert.equal(sess.misc.recipeDescription({mix:true}),'fixture mix');
});

test('一括装備は開発率100%のとき全3部位を原子的に設定し、素材表示切替は消費しない',()=>{
 const {sess,state,m,action,rtrace}=harness();
 action('ototo.open');action('ototo.select',{id:1,part:0});
 assert.equal(action('ototo.equipAll',{id:1}).ok,false);assert.deepEqual(m.ototo.equipment,[0,0,0]);
 m.ototo.development[1]=3;
 assert.equal(action('ototo.equipAll',{id:1}).ok,true);assert.deepEqual(m.ototo.equipment,[1,1,1]);
 const before=rtrace.length;
 assert.equal(action('ototo.materialToggle').mode,1);assert.equal(action('ototo.materialToggle').mode,0);
 assert.equal(rtrace.length,before);
});

test('オトート待機トンカチ吹き出しは独立40F、開発選択中は停止',()=>{
 const {sess,m,action}=harness();
 for(let i=0;i<39;i++)sess.tick();assert.equal(m.ototo.leader.bubbleFrame,39);
 sess.tick();assert.equal(m.ototo.leader.bubbleFrame,0);
 action('ototo.open');sess.tick();assert.equal(m.ototo.leader.bubbleFrame,0);
 action('ototo.close');sess.tick();assert.equal(m.ototo.leader.bubbleFrame,1);
});

test('奉納粒子は神社Y−110−10から始まり結果承認後に消去、袋の確認画面に残らない',()=>{
 const {sess,m,action}=harness();
 action('shrine.visit',{eligible:true});action('shrine.tap');for(let i=0;i<5;i++)sess.tick();
 action('shrine.offer',{index:0});for(let i=0;i<49;i++)sess.tick();sess.draw();
 assert.equal(m.shrine.particle?.y,297);assert.equal(m.shrine.particle?.x,164);
 for(let i=49;i<89;i++)sess.tick();assert.equal(m.shrine.modal,'result');sess.draw();
 action('shrine.ack');assert.equal(m.shrine.particle,null);assert.equal(m.shrine._particleSeed,null);
 sess.draw();assert.equal(m.shrine.particle,null);
});

test('仮想プロフィールは神社XP閾値とLvを整合させ、オトート原本上限を原子的に検査',()=>{
 const {sess,m,state,action,rtrace}=harness();
 const misc=sess.misc,before=rtrace.length;
 assert.equal(misc.editProfile({shrineLevel:11,shrineCumulativeXp:0}).ok,false);
 assert.equal(misc.editProfile({shrineLevel:11,ototo:{id:1,development:3,level:31}}).ok,false);
 assert.equal(m.shrine.level,1);
 const planned=misc.planProfileEdit({shrineLevel:11,ototo:{id:1,development:3,level:20,base:1,deco:2}});
 assert.equal(planned.ok,true);assert.equal(m.shrine.level,1);
 planned.apply();assert.equal(m.shrine.level,11);assert.equal(m.shrine.cumulativeXp,1000000);
 assert.equal(m.ototo.upgrade[1],19);assert.equal(m.ototo.deco[1],2);
 action('ototo.open');assert.equal(misc.editProfile({shrineLevel:2}).ok,false);action('ototo.close');
 state.inventory[92]=2;misc.syncProfileActors();assert.equal(m.ototo.assistants.length,2);
 state.inventory[92]=5;misc.syncProfileActors();assert.equal(m.ototo.assistants.length,5);
 assert.equal(rtrace.length,before);
});

test('オトート出発中保存復元は消費済み助手と走行actorの不一致を保持し余分なRNGを引かない',async()=>{
 const {createCampSession}=await import('../src/features/camp/camp-state.js');
 const initial={seed:123,now:100,userRank:2000,inventory:{92:5,85:100,86:100,87:100}};
 const config={ototoUnlocked:true,attackLevel:10,rangeLevel:10,chargeLevel:10};
 const a=createCampSession(initial);attachMisc(a,fixture(),config);a.setPresentation({view:'ototo'});
 a.dispatch({type:'ototo.select',id:1,part:0});
 assert.equal(a.dispatch({type:'ototo.start'}).ok,true);
 for(let i=0;i<8;i++)a.tick(100);
 assert.equal(a.state.misc.ototo.state,11);assert.equal(a.count(92),4);
 assert.equal(a.state.misc.ototo.actorCount,5);
 const b=createCampSession({profile:JSON.parse(a.serialize())});attachMisc(b,fixture(),config);b.setPresentation({view:'ototo'});
 assert.deepEqual(b.snapshot(),a.snapshot());
 for(let i=0;i<40;i++){a.tick(100);b.tick(100);assert.deepEqual(b.snapshot(),a.snapshot());}
});
test('大袋scene0xC中は残時間とbaselineを保持、離脱後に未反映経過を減算',()=>{
 const {sess,m,state}=harness({state:{scene:0xC}});
 m.bag.pending=2;m.bag.remaining=172800;state.clock.baselines['bag.expiry']=100;
 sess.tick(101);sess.tick(500);assert.equal(m.bag.remaining,172800);assert.equal(state.clock.baselines['bag.expiry'],100);
 state.scene=1;sess.tick(500);assert.equal(m.bag.remaining,172400);
 assert.equal(state.clock.baselines['bag.expiry'],500);
 state.scene=0xC;sess.tick(173000);assert.equal(m.bag.pending,2);
 state.scene=1;sess.tick(173000);assert.equal(m.bag.pending,0);
});

test('大袋pending1は次の該当配置で自動変換、固定内部幅、結果未確認時は再配置不可',()=>{
 const {sess,m,state,action,rtrace}=harness({config:{width:1312}});
 m.bag.pending=1;
 assert.equal(action('bag.spawn',{eligible:true,condition:300547,width:960}).ok,true);
 assert.equal(m.bag.type,2);assert.equal(m.bag.pending,2);assert.equal(m.bag.remaining,172800);
 assert.equal(rtrace.at(-1)[0],1072);
 action('bag.open');for(let i=0;i<5;i++)sess.tick();assert.equal(action('bag.roll').ok,true);
 for(let i=0;i<46;i++)sess.tick();assert.equal(m.bag.visible,false);
 assert.equal(action('bag.spawn',{eligible:true,condition:300047}).ok,false);
 assert.equal(action('bag.ack').ok,true);
 assert.equal(action('bag.spawn',{eligible:true,condition:300047}).ok,true);
});
test('内部操作を直接呼んでも未完了modalが別画面で上書きされない',()=>{
 const {sess,m,action}=harness();
 action('shrine.visit',{eligible:true});action('shrine.tap');for(let i=0;i<5;i++)sess.tick();
 assert.equal(action('bag.spawn',{eligible:true,condition:300047}).ok,true);
 assert.equal(action('bag.open').ok,false);
 assert.equal(action('ototo.open').ok,false);
 assert.equal(action('shrine.offer',{index:0}).ok,true);
 assert.equal(action('shrine.info').ok,false);
 assert.equal(action('bag.open').ok,false);
 for(let i=0;i<89;i++)sess.tick();assert.equal(m.shrine.modal,'result');
 assert.equal(action('bag.open').ok,false);assert.equal(action('shrine.ack').ok,true);
});

test('開発段階・改造・強化・合成の完了表示情報は実際の完了前後値を保持',()=>{
 const {sess,m,state,action}=harness();
 const doJob=(id,part,mix=false)=>{
  action('ototo.select',{id,part,mix});assert.equal(action('ototo.start').ok,true);
  action('ototo.skip');for(let i=0;i<22;i++)sess.tick();sess.tick(state.clock.now+3600);
  action('ototo.skip');const c={...m.ototo.completion};
  assert.equal(action('ototo.ack').ok,true);assert.equal(m.ototo.finishTransition,1);
  assert.equal(action('ototo.finish').ok,false,'完了承ワイプ中の重複タップ不可');
  for(let i=0;i<15;i++)sess.tick();assert.equal(m.ototo.state,13);sess.tick();assert.equal(m.ototo.state,10);
  for(let i=0;i<12;i++)sess.tick();assert.equal(m.ototo.finishTransition,0);return c;
 };
 // Independent synthetic inspector provisions enough resources in this fixture.
 const fill=()=>{state.inventory[92]=5;for(const id of MATERIAL_IDS)state.inventory[id]=100;};
 for(let stage=0;stage<3;stage++){fill();const c=doJob(1,0);assert.equal(c.kind,'develop');assert.equal(c.displayPart,[1,2,0][stage]);assert.equal(c.oldLevel,stage);assert.equal(c.newLevel,stage+1);}
 fill();let c=doJob(1,0);assert.equal(c.kind,'upgrade');assert.deepEqual([c.oldLevel,c.newLevel],[1,2]);
 fill();c=doJob(1,1);assert.equal(c.kind,'remodel');assert.deepEqual([c.oldLevel,c.newLevel],[0,1]);
 fill();c=doJob(1,1);assert.equal(c.kind,'upgrade');assert.deepEqual([c.oldLevel,c.newLevel],[1,2]);
 fill();c=doJob(0,0,true);assert.equal(c.kind,'mix');assert.deepEqual([c.oldLevel,c.newLevel],[100,101]);
});

test('原本の画面側ごとの更新：工事秒だけ経過しガマトト側では完了演出を開始しない',async()=>{
 const {createCampSession}=await import('../src/features/camp/camp-state.js');
 const session=createCampSession({now:0,seed:123,userRank:2000,inventory:{92:5,85:100,86:100,87:100}});
 const cfg={ototoUnlocked:true,attackLevel:10,rangeLevel:10,chargeLevel:10};
 attachMisc(session,fixture(),cfg);session.setPresentation({view:'ototo'});
 session.dispatch({type:'ototo.select',id:1,part:0});session.dispatch({type:'ototo.start'});session.dispatch({type:'ototo.skip'});
 for(let i=0;i<22;i++)session.tick(0);assert.equal(session.state.misc.ototo.state,12);
 session.setPresentation({view:'expedition'});session.tick(3600);
 assert.equal(session.state.misc.ototo.completionPending,true);assert.equal(session.state.misc.ototo.state,12);
 session.setPresentation({view:'ototo'});session.tick(3600);
 assert.equal(session.state.misc.ototo.state,13);
});

test('砲装備専用画面：開発段階ごとの選択vector、即時装備、閉じても維持・未解放拒否',()=>{
 const {sess,m,action,rtrace}=harness();const o=m.ototo;
 assert.equal(sess.misc.equipmentAvailable(),false);
 assert.equal(action('ototo.equipmentOpen').ok,false);
 o.development[1]=1;o.development[2]=2;o.development[3]=3;
 assert.equal(sess.misc.equipmentAvailable(),true);
 assert.deepEqual(sess.misc.equipmentOptions(0).map(x=>x.id),[0,3]);
 assert.deepEqual(sess.misc.equipmentOptions(1).map(x=>x.id),[0,1,2,3]);
 assert.deepEqual(sess.misc.equipmentOptions(2).map(x=>x.id),[0,2,3]);
 const n=rtrace.length;
 assert.equal(action('ototo.equipmentOpen').ok,true);assert.equal(o.modal,'equipment');assert.equal(o.equipPart,0);
 assert.equal(action('ototo.equip',{part:0,id:1}).ok,false);
 assert.equal(action('ototo.equip',{part:0,id:3}).ok,true);
 action('ototo.equipmentPart',{part:1});assert.equal(action('ototo.equip',{part:1,id:1}).ok,true);
 action('ototo.equipmentPart',{part:2});assert.equal(action('ototo.equip',{part:2,id:2}).ok,true);
 assert.deepEqual(o.equipment,[3,1,2]);assert.equal(rtrace.length,n);
 assert.equal(action('ototo.equipmentClose').ok,true);assert.deepEqual(o.equipment,[3,1,2]);
 assert.equal(action('ototo.equip',{part:2,id:3}).ok,false);
});
test('砲装備のscroll・復元・数値編集降格との整合',async()=>{
 const {createCampSession}=await import('../src/features/camp/camp-state.js');
 const cfg={ototoUnlocked:true,attackLevel:10,rangeLevel:10,chargeLevel:10};
 const a=createCampSession({now:0,seed:123});attachMisc(a,fixture(),cfg);
 a.state.misc.ototo.development.fill(3);
 a.dispatch({type:'ototo.equipmentOpen'});assert.equal(a.misc.equipmentScrollMax(),98);
 a.dispatch({type:'ototo.equip',part:0,id:7});a.dispatch({type:'ototo.equipmentScroll',delta:1000});
 assert.equal(a.state.misc.ototo.equipOffset,98);
 const b=createCampSession({profile:JSON.parse(a.serialize())});attachMisc(b,fixture(),cfg);
 assert.deepEqual(b.snapshot(),a.snapshot());assert.equal(b.misc.editProfile({ototo:{id:7,development:1}}).ok,false);
 b.dispatch({type:'ototo.equipmentClose'});
 b.state.misc.ototo.equipment=[7,7,7];
 assert.equal(b.misc.editProfile({ototo:{id:7,development:1}}).ok,true);
 assert.deepEqual(b.state.misc.ototo.equipment,[0,7,0]);
});

test('非表示側の神社帰宅・袋除去は待機オトートの設定をロックしない（対象処理中は拒否）',async()=>{
 const {createCampSession}=await import('../src/features/camp/camp-state.js');
 const cfg={ototoUnlocked:true,attackLevel:10,rangeLevel:10,chargeLevel:10};
 const session=createCampSession({now:0,seed:123});attachMisc(session,fixture(),cfg);session.setPresentation({view:'ototo'});
 const m=session.state.misc;
 m.shrine.state=4;m.shrine.depart=true;m.shrine.returnCounter=3;m.shrine.visible=true;
 m.bag.removing=true;m.bag.removeCounter=17;m.bag.visible=true;
 const before=JSON.stringify({shrine:m.shrine,bag:m.bag,rng:session.state.rng});
 const r=session.dispatch({type:'profile.edit',patch:{misc:{ototo:{id:1,development:3,level:12}}}});
 assert.equal(r.ok,true,JSON.stringify(r));assert.equal(m.ototo.upgrade[1],11);
 assert.equal(JSON.stringify({shrine:m.shrine,bag:m.bag,rng:session.state.rng}),before);
 assert.equal(session.dispatch({type:'profile.edit',patch:{misc:{shrineLevel:3}}}).ok,false);
 assert.equal(session.dispatch({type:'ototo.equipmentOpen'}).ok,true);
 assert.equal(session.dispatch({type:'ototo.equipmentClose'}).ok,true);
 m.ototo.state=12;m.ototo.job={id:1,part:0};
 assert.equal(session.dispatch({type:'profile.edit',patch:{misc:{ototo:{id:1,development:3,level:13}}}}).ok,false);
 assert.equal(m.ototo.upgrade[1],11);
});

test('自然到着のオトートは完了タップから5更新、走行スキップとは別',()=>{
 const {sess,m,action}=harness({config:{previewActorMotion:true}});
 action('ototo.select',{id:1,part:0});assert.equal(action('ototo.start').ok,true);
 action('ototo.skip');for(let i=0;i<22;i++)sess.tick();
 assert.equal(action('ototo.shorten',{itemId:55}).ok,true);sess.tick();
 assert.equal(m.ototo.state,13);assert.equal(m.ototo.leader.mode,3);
 m.ototo.leader.x=960+480+1;sess.tick();
 assert.equal(m.ototo.leader.mode,2);assert.equal(m.ototo.development[1],1);assert.equal(m.ototo.modal,null);
 assert.equal(action('ototo.finish').ok,true);assert.equal(action('ototo.finish').ok,false);
 for(let i=0;i<4;i++)sess.tick();assert.equal(m.ototo.modal,null);
 sess.tick();assert.equal(m.ototo.modal,'complete');
});

test('オトートの自然帰走は通常設定でW960/F58、W1312/F76。次の5更新でポップアップ',async()=>{
 const {createCampSession}=await import('../src/features/camp/camp-state.js');
 for(const [width,last,start,center] of [[960,58,2020,1440],[1312,76,2724,1968]]){
  const s=createCampSession({now:0,seed:123,userRank:2000,inventory:{92:5,85:100,86:100,87:100}});
  attachMisc(s,fixture(),{width,ototoUnlocked:true,attackLevel:10,rangeLevel:10,chargeLevel:10});
  s.setPresentation({view:'ototo'});const o=s.state.misc.ototo,dispatch=(type,a={})=>s.dispatch({type,...a});
  dispatch('ototo.select',{id:1,part:0});assert.equal(dispatch('ototo.start').ok,true);
  const x=width+Math.floor(width/2);s.tick(0);assert.deepEqual([o.leader.x,o.leader.clip,o.leader.frame],[x,'runR',0]);
  s.tick(0);assert.equal(o.leader.x,x+10);
  dispatch('ototo.skip');for(let i=0;i<22;i++)s.tick(0);
  s.tick(3600);assert.deepEqual([o.state,o.frame,o.leader.x,o.leader.mode],[13,0,start,3]);
  const rng={...s.state.rng};
  for(let i=1;i<last;i++){s.tick(3600);assert.equal(o.leader.x,start-10*i);}
  assert.equal(o.development[1],0);assert.equal(o.modal,null);
  s.tick(3600);assert.deepEqual([o.leader.x,o.leader.mode,o.development[1],o.modal],[center,2,1,null]);
  assert.deepEqual(s.state.rng,rng);
  assert.equal(dispatch('ototo.skip').ok,false);assert.equal(dispatch('ototo.finish').ok,true);
  for(let i=0;i<4;i++)s.tick(3600);
  assert.equal(o.modal,null);s.tick(3600);assert.equal(o.modal,'complete');assert.equal(o.development[1],1);
 }
});

test('袋を断ると取得なしで退場、通常/小袋は46更新後に消え、大袋状態2は維持',()=>{
 for(const type of [0,1,2]){
  const {sess,m,state,action,rtrace}=harness();const b=m.bag;
  Object.assign(b,{type,visible:true,modal:'confirm',pending:type===2?2:0,remaining:type===2?172800:0});
  const before=JSON.stringify(state.inventory),rngCount=rtrace.length;
  assert.equal(action('bag.close').ok,true);
  assert.deepEqual([b.modal,b.removeCounter,b.removing],[null,1,true]);
  assert.equal(action('bag.open').ok,false);
  for(let i=0;i<45;i++){sess.tick();assert.equal(b.removing,true);}
  sess.tick();
  assert.deepEqual([b.removeCounter,b.frame,b.removing,b.visible],[0,9,false,type===2]);
  assert.equal(JSON.stringify(state.inventory),before);assert.equal(rtrace.length,rngCount);
 }
});

test('完了時刻を出発ワイプ中に越えてもF11から23までワイプ継続、帰着報酬一度',async()=>{
 const {createCampSession}=await import('../src/features/camp/camp-state.js');
 const s=createCampSession({now:0,seed:123,userRank:2000,inventory:{92:5,85:100,86:100,87:100}});
 attachMisc(s,fixture(),{width:1312,ototoUnlocked:true,attackLevel:10,rangeLevel:10,chargeLevel:10});
 s.setPresentation({view:'ototo'});const o=s.state.misc.ototo,d=(type,a={})=>s.dispatch({type,...a});
 d('ototo.select',{id:1,part:0});assert(d('ototo.start').ok);s.tick(0);assert(d('ototo.skip').ok);
 const later=o.job.hours*3600+1;for(let i=0;i<10;i++)s.tick(later);
 assert.equal(o.state,13);assert.equal(o.transition,11);assert(o.job);assert.equal(o.leader.x,2724);
 assert.equal(d('ototo.skip').ok,false,'出発幕の裏で帰宅を飛ばさない');
 for(let f=12;f<=22;f++){s.tick(later);assert.equal(o.transition,f);assert(o.job);}
 s.tick(later);assert.equal(o.transition,0);assert(o.job);
 for(let j=0;j<64;j++)s.tick(later);
 assert.equal(o.leader.x,1968);assert.equal(o.job,null);assert(o.completion);
 const level=o.development[1];s.tick(later);assert.equal(o.development[1],level);assert.equal(level,1);
});

test('オトート出発して自然開始した後も中止F11で隊長と開発ボタンの座標が戻る',async()=>{
 const {createCampSession}=await import('../src/features/camp/camp-state.js');
 const config={width:1312,ototoUnlocked:true,attackLevel:10,rangeLevel:10,chargeLevel:10};
 const s=createCampSession({now:0,seed:123,userRank:2000,inventory:{92:5,85:100,86:100,87:100}});
 attachMisc(s,fixture(),config);s.setPresentation({view:'ototo'});const o=s.state.misc.ototo,d=(type,a={})=>s.dispatch({type,...a});
 d('ototo.select',{id:1,part:0});assert(d('ototo.start').ok);for(let i=0;i<110;i++)s.tick(0);
 assert.equal(o.state,12);assert.equal(o.transition,0);assert(o.leader.x>=2624);
 const active=structuredClone(o.job);
 assert(d('ototo.cancel').ok);assert.equal(o.job,null);assert.equal(o.cancelJobVisual.id,active.id);assert.equal(o.cancelJobVisual.hours,active.hours);
 for(let i=0;i<9;i++)s.tick(0);assert.equal(o.state,12);assert.equal(o.cancelJobVisual.hours,active.hours);
 s.tick(0);assert.deepEqual([o.state,o.cancelTransition,o.leader.x,o.leader.y,o.leader.clip,o.leader.frame,o.leader.bubbleFrame],[10,11,1968,460,'waitR',0,0]);assert.equal(o.cancelJobVisual,undefined);
 for(let i=0;i<12;i++)s.tick(0);assert.equal(o.cancelTransition,0);assert(d('ototo.open').ok);d('ototo.close');
 const legacy=s.snapshot();legacy.misc.ototo.leader={x:2938,y:460,clip:'waitL_open',mode:0,frame:1098};
 const reload=createCampSession({profile:legacy});attachMisc(reload,fixture(),config);
 assert.deepEqual(reload.state.rng,legacy.rng);assert.deepEqual(reload.state.inventory,legacy.inventory);
 assert.deepEqual(reload.state.misc.ototo.assistants,legacy.misc.ototo.assistants);
 assert.equal(reload.state.misc.ototo.leader.x,1968);assert.equal(reload.state.misc.ototo.leader.clip,'waitR');
});

test('v7中止ワイプF11～22の旧保存を読み込んでも完走・開発再開し、余分な乱数を使わない',async()=>{
 const {createCampSession}=await import('../src/features/camp/camp-state.js');
 for(const width of [960,1312]){
  const config={width,ototoUnlocked:true};
  const src=createCampSession({seed:583,now:0,inventory:{92:2}});
  attachMisc(src,fixture(),config);
  for(const cancelTransition of [11,16,22]){
   const p=src.snapshot(),before=p.misc.ototo.assistants;
   Object.assign(p.misc.ototo,{cancelTransition,state:10,job:null,completion:null,leader:{x:2*width+258,y:460,clip:'waitL_open',frame:349,mode:0}});
   const s=createCampSession({profile:p});attachMisc(s,fixture(),config);s.setPresentation({view:'ototo'});
   assert.deepEqual(s.state.rng,p.rng);assert.deepEqual(s.state.inventory,p.inventory);assert.deepEqual(s.state.misc.ototo.assistants,before);
   for(let f=cancelTransition;f<23;f++)s.tick(0);
   const o=s.state.misc.ototo;assert.equal(o.cancelTransition,0);assert.equal(o.leader.x,width+width/2);
   assert.equal(o.leader.clip,'waitR');assert(s.dispatch({type:'ototo.open'}).ok);
  }
 }
});
