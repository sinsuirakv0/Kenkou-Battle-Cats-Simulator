import test from 'node:test';
import assert from 'node:assert/strict';
import {drawCampDialog,campPersonLayout} from '../src/features/camp/camp-chrome.js';
import {createCampSession} from '../src/features/camp/camp-state.js';
import {attachExpedition,INARI_FILES,INARI_MODEL} from '../src/features/camp/camp-expedition.js';
import {attachMisc} from '../src/features/camp/camp-misc.js';
import {campAssistantInfo,campCrewMemberInfo,campDismissPrompt,campDismissRoute,campSpecialInfo} from '../src/features/camp/camp-person.js';
import {mountCamp} from '../src/features/camp/camp-render.js';

const m=n=>['[modelanim:animation]',1,1,'0,11,-1,0,0',2,'0,0,0,0',n+',0,0,0',''].join('\n');
function make(W,{n=0,unlocked=true,profile}={}){
 const stage=[8000,750,1,6,100,0,0,3200,8360,6,75,120,-120,0,1500,22,1,2,80,9,140,0,1,1,40,0,-1,-1,-1,-1,-1,0,-1,-1,-1,-1,-1,0,973,213,107,40,40,8667,1];
 const event=stage.slice();event[6]=5014;event[2]=14;
 const msg=Array(33).fill('fixture,');
 Object.assign(msg,{25:'%sを脱退,よいですか',27:'〔%s〕',28:'隊員数,%d,',31:'%sを移籍,よいですか',32:'助手が満員,最後の質問,よいですか'});
 const data={files:{
  'Data/GamatotoExpedition.csv':'600,0,2\n2400,2,2\n-1,',
  'Data/GamatotoExpedition_Limit.csv':'2,1,10',
  'Data/GamatotoExpedition_Members.csv':Array.from({length:71},(_,i)=>i*27).join('\n'),
  'Data/GamatotoUnlockData.tsv':'id\ttype\tuserrank\tlevel\n0\t0\t0\t0',
  'Data/GamatotoExpedition_Stage.csv':stage.join(',')+',//fixture',
  'Data/GamatotoExpedition_Stage_EVENT.csv':event.join(',')+',//fixture',
  'Data/GamatotoExpedition_SpecialDropItem.csv':'0,1,14,1073,500,-1,30',
  'Data/Gamatoto_Bonus.csv':'1440,3\n10,50,20,1000',
  'res/GamatotoExpedition_Members_name_ja.csv':'0,-1,0,仮リーダー\n1,0,1,仮隊員,仮ランク,仮本文,仮効果\n-1,',
  'res/GamatotoExpedition_Log_1_ja.csv':'は,\n＠,','res/GamatotoExpedition_Log_2_ja.csv':'試験で,\n＠,','res/GamatotoExpedition_Log_3_ja.csv':'待機した,\n＠,',
  'res/GamatotoExpedition_Message_ja.csv':msg.join('\n'),
  'Data/CastleCustomLimit.csv':'5',
  'ImageData/castleCustom_researcher_happy.maanim':m(18),
  'Data/jinja_member.tsv':'asset\tlocalize\n'+INARI_MODEL+'\tfixture_inari',
  'res/localizable.tsv':'Castle_researcher_counter\t助手数\nCastle_researcher_desc\t仮の助手説明<br>２行目\nCastle_researcher_name00\t助手%d\nfixture_inari_name\t仮いなり\nfixture_inari_charatext\t仮の一行目<br>二行目<br>三行目'
 }};
 INARI_FILES.forEach(p=>data.files[p]=m(p.endsWith('_waitL.maanim')?64:20));
 const s=createCampSession({now:0,seed:222,data,inventory:{92:n},profile});
 attachMisc(s,data,{width:W,ototoUnlocked:unlocked});
 attachExpedition(s,data,{width:W,returnTutorialSeen:true});
 if(!profile){const result=s.dispatch({type:'profile.edit',patch:{members:[1]}});assert(result.ok,JSON.stringify({result,limits:s.state.expedition.limitations}));}
 return s;
}
function fixture(W,remaining=0){
 const calls={hits:[],boxes:[],texts:[],sprites:[],actors:[]};
 const r={W,H:640,ui:{dialogReadyIn:remaining},overlay:()=>{calls.hits=[];},
  nativePopup:b=>calls.boxes.push(b),sprite:(...a)=>{calls.sprites.push(a);return true;},
  actor:(...a)=>calls.actors.push(a),text:(...a)=>calls.texts.push(a),
  hit:(...a)=>calls.hits.push(a),measureText:(v)=>v.length*13};
 return {r,calls};
}
for(const W of [960,1312]){
 test('隊員カードの原本座標・ドラフトではなく各ネイティブボタン '+W,()=>{
  const session=make(W,{n:2}),info=campCrewMemberInfo(session,1);
  assert.equal(info.heading,'仮隊員〔仮ランク〕');assert.deepEqual(info.lines,['仮本文','仮効果']);
  const {r,calls}=fixture(W,5);const c=W/2;
  drawCampDialog(r,{personInfo:info});assert.deepEqual(calls.boxes,[]);assert.deepEqual(calls.hits,[]);
  r.ui.dialogReadyIn=1;drawCampDialog(r,{personInfo:info});assert.deepEqual(calls.boxes[0],campPersonLayout(W).panel);assert.deepEqual(calls.hits,[]);
  r.ui.dialogReadyIn=0;drawCampDialog(r,{personInfo:info});
  assert.deepEqual(calls.hits.map(([rect,a])=>[rect,a.type]),[[{x:c-424,y:394,w:164,h:87},'ui.dialog.accept'],[{x:c+369,y:190,w:88,h:88},'ui.dialog.cancel']]);
  assert(calls.sprites.some(a=>a[0]==='img060_01'&&a[1]===201&&a[2]===c-371));
  assert(calls.actors.some(a=>a[0]==='gamatotoMembers'&&a[2]===0&&a[3]===c&&a[4]===178));
  assert(calls.texts.some(a=>a[0]==='仮本文'&&a[2]===284&&a[3].baseline==='top'));
  assert(calls.texts.some(a=>a[0]==='仮効果'&&a[2]===320&&a[3].color==='#ffff00'));
  assert(calls.texts.some(a=>a[0]==='1'&&a[1]===c+414&&a[2]===409&&a[3].baseline==='top'));
  assert(!calls.texts.some(a=>a[0].startsWith('/')));
  drawCampDialog(r,{personInfo:campDismissPrompt(session,1,'transfer')});
  assert.deepEqual(calls.hits.map(([rect,a])=>[rect,a.type]),[[{x:c-239,y:404,w:188,h:112},'ui.dialog.accept'],[{x:c+51,y:404,w:188,h:112},'ui.dialog.cancel']]);
  assert.equal(session.state.expedition.members.length,1);assert.equal(session.count(92),2);
 });
 test('助手カードは助手数と原本文だけ、脱退の入力無し '+W,()=>{
  const s=make(W,{n:5});assert.equal(campAssistantInfo(s,0),null);
  s.setPresentation({view:'ototo'});
  const info=campAssistantInfo(s,0);assert.equal(info.heading,'助手1');assert.equal(info.count.overflow,true);
  const {r,calls}=fixture(W);drawCampDialog(r,{personInfo:info});
  assert.deepEqual(calls.hits.map(h=>h[1].type),['ui.dialog.cancel']);
  assert(calls.texts.some(a=>a[0]==='5'&&a[3].color==='#ff0000'));
  assert.deepEqual(info.lines,['仮の助手説明','２行目']);
  s.state.misc.ototo.modal='select';assert.equal(campAssistantInfo(s,0),null);
  assert.equal(campCrewMemberInfo(s,1),null);
 });
 test('いなりは待機開始の3乱数だけを初期化し、単独表示と5F後情報。出発設定Fは待機のまま '+W,()=>{
  const s=make(W);s.state.misc.shrine.inariStatus=1;s.tick(0);
  const {expedition:e,misc}=s.state;
  assert.equal(misc.shrine.inariStatus,2);assert(e.waitingInari.nativeIdle);assert.equal(e.waitingInari.y,459);assert.equal(e.waitingInari.clip,'waitL');
  const getTrace=(session,prefix)=>session.getTrace().filter(x=>x.kind==='rng'&&x.label.startsWith(prefix)).map(x=>x.detail);
  assert.deepEqual(getTrace(s,'gamatoto:inari-idle-').map(x=>x.bound),[2,20000,64]);
  const info=campSpecialInfo(s,'inari');assert.equal(info.heading,'仮いなり');assert.equal(info.pose.opts.textureStem,INARI_MODEL);
  assert.equal(info.lines.length,3);assert.equal(info.dismissible,undefined);
  const {r,calls}=fixture(W);drawCampDialog(r,{personInfo:info});assert.equal(calls.boxes[0].h,180);
  assert.deepEqual(calls.hits.map(h=>h[1].type),['ui.dialog.cancel']);
  const reload=make(W,{profile:s.snapshot()});reload.tick(0);assert.deepEqual(getTrace(reload,'gamatoto:inari-idle-'),[]);
  const before=e.waitingInari.x;
  assert(s.dispatch({type:'start',areaId:0,mode:0}).ok);assert.equal(e.waitingInari,null);
  const a=e.specialActors.find(v=>v.kind==='inari');assert.equal(a.x,before);
  s.tick(0);
  const roll=getTrace(s,'gamatoto:departure-special-delay').at(-1);assert.equal(a.delay,roll.value+15);
  for(let i=0;i<roll.value+14;i++)s.tick(0);
  assert.equal(a.x,before);s.tick(0);assert.equal(a.clip,'runL');assert(a.x<before);
 });
 test('いなりのpressは幅120、releaseは幅60。外縁releaseでは情報を開かない '+W,()=>{
  const s=make(W);s.state.misc.shrine.inariStatus=1;s.tick(0);
  const a=s.state.expedition.waitingInari;
  a.x=300;a.y=459;
  // Keep competing member sprites and shrine outside the tested hit.
  s.state.expedition.actors.forEach(v=>v.x=50);
  const handlers=new Map(), actions=[];
  const ctx=new Proxy({globalAlpha:1,measureText:()=>({width:15})},{get:(o,k)=>Reflect.has(o,k)?o[k]:()=>{}});
  const canvas={width:W,height:640,style:{},getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:W,height:640}),
   addEventListener:(t,fn)=>handlers.set(t,fn),removeEventListener:t=>handlers.delete(t)};
  const view=mountCamp(canvas,s,{drawActor:()=>true,drawCampBackground:()=>true},action=>{actions.push(action);return {ok:true};},{width:W,height:640});
  function click(x1,x2){
   const ev=x=>({clientX:x,clientY:390,pointerId:1,isPrimary:true,pointerType:'touch',button:0,preventDefault(){}});
   handlers.get('pointerdown')(ev(x1));handlers.get('pointerup')(ev(x2));
  }
  view.paint();
  assert(view.getHits().some(v=>v.action.type==='ui.specialMember'&&v.rect.w===120&&v.input.releaseRect.w===60));
  click(252,252);for(let i=0;i<6;i++)view.tickInput();
  assert.deepEqual(actions,[{type:'ui.audio',id:10}]);actions.length=0;
  click(301,301);for(let i=0;i<4;i++)view.tickInput();
  assert.deepEqual(actions,[{type:'ui.audio',id:10},{type:'ui.audio',id:11}]);view.tickInput();
  assert.equal(actions.at(-1).type,'ui.specialMember');
  view.dispose();
 });
}
test('脱退と移籍は同じ個体を一度だけ、助手満員なら在庫は不変',()=>{
 assert.equal(campDismissRoute({unlocked:false,assistants:0}), 'remove');
 assert.equal(campDismissRoute({unlocked:true,assistants:3,cap:null}), 'unknown');
 for(const [n,route] of [[0,'transfer'],[4,'transfer'],[5,'full']]){
  const s=make(1312,{n}),action={type:'ototo.transfer',memberId:1};
  assert.equal(campDismissRoute({unlocked:s.misc.unlocked(),assistants:n,cap:s.misc.tables.assistantCap}),route);
  assert(campDismissPrompt(s,1,'first'));assert(campDismissPrompt(s,1,route));assert.equal(s.count(92),n);
  if(route==='transfer'){assert(s.dispatch(action).ok);assert.equal(s.count(92),n+1);}
  else{assert.equal(s.dispatch(action).ok,false);assert.equal(s.count(92),5);assert.deepEqual(s.state.expedition.members.map(v=>v.id),[1]);assert(s.dispatch({type:'dismissMember',id:1}).ok);}
  assert.equal(s.state.expedition.members.length,0);
  assert.equal(s.dispatch(action).ok,false);assert.equal(campDismissPrompt(s,1,'first'),null);
 }
});

for(const W of [960,1312]){
 test('脱退隊員は元slotを空けて+10px/F。隊長と仲間をリセットせず、保存・modalも安全 '+W,()=>{
  const s=make(W),e=s.state.expedition;
  const leader={...e.leader,frame:53,bubbleFrame:18};
  Object.assign(e.leader,leader);
  const other={...e.actors[1],frame:3};
  Object.assign(e.actors[1],other);
  const a=e.actors.find(v=>v.id===1);
  assert(a);const px=Math.trunc(a.x),slot=a.slot,before={...s.state.rng};
  a.x+=.8;
  assert(s.dispatch({type:'dismissMember',id:1}).ok);
  assert.deepEqual(e.leader,leader);assert.deepEqual(e.actors[1],other);assert.deepEqual(s.state.rng,before);
  assert.equal(e.actors[slot].id,-1);assert.deepEqual(e.retiringMembers,[{x:px,y:Math.trunc(a.y),frame:0,slot,rarity:0}]);
  assert(!s.dispatch({type:'dismissMember',id:1}).ok);
  s.tick(0);assert.deepEqual(e.retiringMembers.map(v=>[v.x,v.frame]),[[px+10,1]]);
  s.setPresentation({modal:true});for(let i=0;i<9;i++)s.tick(0);
  assert.deepEqual(e.retiringMembers.map(v=>[v.x,v.frame]),[[px+10,1]]);
  const reload=make(W,{profile:s.snapshot()});
  assert.deepEqual(reload.state.rng,s.state.rng);assert.deepEqual(reload.state.expedition.retiringMembers,e.retiringMembers);
  const r=reload.state.expedition;r.retiringMembers[0].x=W+69;
  reload.tick(0);assert.equal(r.retiringMembers[0].x,W+79);
  reload.tick(0);assert.deepEqual(r.retiringMembers,[]);
 });
 test('移籍で助手を二重描画せず、同じRNGで18F登場・待機側ループ・表示中120F '+W,()=>{
  const s=make(W,{n:2}),o=s.state.misc.ototo;
  const rng=s.state.rng.draws;
  assert(s.dispatch({type:'ototo.transfer',memberId:1}).ok);
  assert.equal(s.state.rng.draws-rng,2*(3+1));
  assert.equal(o.assistants.length,3);assert.equal(s.count(92),3);
  assert.deepEqual(o.assistants.map(a=>a.physicalIndex).sort(),[0,1,2]);
  const a=o.assistants.find(v=>v.mode===2),C=W/2;
  assert.deepEqual([a.x,a.y,a.clip,a.frame],[W+C-360,461,'runR',45]);
  for(let i=0;i<17;i++)s.tick(0);
  assert.equal(a.x,W+C-190);s.tick(0);
  assert.deepEqual([a.x,a.clip,a.frame,a.mode],[W+C-180,'happy',0,2]);
  for(let i=0;i<135;i++)s.tick(0);
  assert.equal(a.mode,2);assert.equal(a.frame,135%18);
  s.setPresentation({view:'ototo'});
  const rem=120-a.frame;
  for(let i=1;i<rem;i++)s.tick(0);
  assert.equal(a.frame,119);assert.equal(a.mode,2);
  s.tick(0);assert.deepEqual([a.clip,a.frame,a.mode],['happy',120,0]);assert.equal(s.count(92),3);
 });
}
