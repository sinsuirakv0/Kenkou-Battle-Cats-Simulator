// 実際のゲームデータ・アカウントと独立したキャンプのページ入口。
import {createCampSession,formatCampSeconds,shouldPersistCampFrame} from './camp-state.js';
import {attachExpedition} from './camp-expedition.js';
import {attachMisc,MATERIAL_IDS} from './camp-misc.js';
import {loadCampData,createCampAssets} from './camp-assets.js';
import {mountCamp} from './camp-render.js';
import {prepareBattleText} from '../../../native-text.js';
import {mountCampSettings} from './camp-settings.js';
import {openCampProfileStore} from './camp-profile-store.js';
import {campCrewMemberInfo,campAssistantInfo,campSpecialInfo,campDismissRoute,campDismissPrompt} from './camp-person.js';
import {createCampAudio,CAMP_SOUND_IDS} from './camp-audio.js';

const W=1312,H=640,STEP=1000/30,STORAGE='kbcs:camp:offline:1:';
const id=name=>document.getElementById(name);
let campAudio=null,audioLevels=[3,3],audioLevelsTouched=false;
const audioStatus=id('camp-audio-status');
for(const soundId of CAMP_SOUND_IDS){
 const opt=document.createElement('option');opt.value=String(soundId);
 opt.textContent=String(soundId)+(soundId===52?' ガマトト探検':'');if(soundId===52)opt.selected=true;
 id('camp-audio-id').append(opt);
}
function audioReport(message){audioStatus.textContent=message;}
function mountAudio(){
 campAudio??=createCampAudio(loaded.pin,{levels:audioLevels,report:audioReport});
 if(session)campAudio.reset(session.state);
 campAudio.suspend(paused||document.hidden);
}
id('camp-audio-enable').addEventListener('click',()=>campAudio?.enable());
for(const name of ['camp-bgm-level','camp-se-level'])id(name).addEventListener('change',()=>{
 audioLevelsTouched=true;audioLevels=[Number(id('camp-bgm-level').value),Number(id('camp-se-level').value)];
 campAudio?.setLevels(...audioLevels);
});
id('camp-audio-file').addEventListener('change',event=>{
 const file=event.target.files?.[0];if(!file||!campAudio)return;
 try{campAudio.installFile(Number(id('camp-audio-id').value),file);audioReport('選択したローカル音源を使用します（この画面内のみ）');}
 catch(error){audioReport(error.message);}
});
void fetch('/api/battle-options',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(v=>{
 if(audioLevelsTouched||!v||![v.bgmLevel,v.seLevel].every(n=>Number.isInteger(n)&&n>=0&&n<=3))return;
 audioLevels=[v.bgmLevel,v.seLevel];id('camp-bgm-level').value=String(v.bgmLevel);id('camp-se-level').value=String(v.seLevel);campAudio?.setLevels(...audioLevels);
}).catch(()=>{});
const form=id('camp-profile'), canvas=id('camp-canvas'), status=id('camp-status');
const control=id('camp-controls'), diagnostics=id('camp-diagnostics'), hitList=id('camp-actions');
const campJumpButtons=[...control.querySelectorAll('[data-camp-jump]')];
let loaded=null,session=null,assets=null,view=null,controller=null,request=0,paused=false,frameRequest=0,last=0,carry=0,timeIndex=0,timeAnchor=0,key='',profileConfig=null,profileStore=null,diag=[],lastHitKey='',dirty=false,lastPersistFrame=-1,lastPersistPhase='';
const canWriteProfile=()=>profileStore?.writable===true;
const liveSettings=mountCampSettings(id('camp-live-settings'),{
 read:()=>canWriteProfile()?session?.profileSettings?.():null,itemName:itemId=>session?.misc?.itemName?.(itemId),
 onApply:patch=>{
   if(!session||dialogOpen)return {ok:false,error:'確認画面を閉じてから変更してください'};
   const result=dispatch({type:'profile.edit',patch});
   if(result?.ok===true){
     if('now'in patch){assets.resetScene?.();resetClock();}
     // No tick/draw hook; edited state is already atomically applied.
     paint();persist();
   }
   return result;
 }
});
const settingsPanel=id('workspace-right');
let lastSettingsKey='';
function syncSettingsIfChanged(){
 if(!session||!settingsPanel||settingsPanel.hidden||liveSettings.hasChanges()||settingsPanel.contains(document.activeElement))return;
 const s=session.state,e=s.expedition,m=s.misc,o=m.ototo,sh=m.shrine;
 // Only actual state/value transitions refresh controls; don't rebuild the roster for every RNG draw or clock tick.
 const next=JSON.stringify([e.topState,Boolean(e.transition),Boolean(e.returnReady),e.level,e.points,e.costume,e.members.map(v=>v.id),s.userRank,s.inventory,sh.state,sh.level,sh.cumulativeXp,o.state,o.development,o.upgrade,o.base,o.deco,m.bag.modal]);
 if(next===lastSettingsKey)return;
 if(liveSettings.refresh(false,{clearMessage:false}))lastSettingsKey=next;
}
if(settingsPanel)new MutationObserver(()=>{if(!settingsPanel.hidden)liveSettings.refresh(false);}).observe(settingsPanel,{attributes:true,attributeFilter:['hidden']});
const isInt=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const int=(input,min,max,label)=>{
 const text=String(input??'').trim(),n=Number(text);
 if(!/^\d+$/.test(text)||!isInt(n,min,max))throw Error(label+'の指定が不正です');
 return n;
};
// fieldsetがロード中無効でも初期仮想入力を取得する。
function profileInput(){const out=new FormData();for(const el of form.elements){if(el.name&&(el.type!=='checkbox'||el.checked))out.append(el.name,el.value);}return out;}
const reasons={
 'fortune-category-order-unverified':'おみくじの初期カテゴリ順は原本未確認のため保留しています。',
 'fortune-eligibility-unverified':'おみくじのご利益条件は原本未確認のため保留しています。',
 'exdrop-counter-unverified':'奉納の追加報酬カウンタの初期値は未確認のため保留しています。',
 'bag-condition-unverified':'袋の出現条件を指定してください。','bag-condition-not-matched':'選択した仮想プロフィールではこの袋の条件を満たしません。',
 'offline-eligibility-not-provided':'来訪の仮想条件を指定してください。','visit-not-ready':'神社の来訪待ち時間が残っています。',
 'recipe-data-missing':'導入済み原本レシピが不足しています。','assistant-shortage':'助手が不足しています。','material-shortage':'素材が不足しています。',
 'job-active':'工事・合成が進行中です。','locked':'解放条件を満たしていません。','level-cap':'上限に達しています。',
 'cannon-level-prerequisite':'砲のレベル条件を満たしていません。','not-visible':'神社は来訪中ではありません。','xp-shortage':'XP が不足しています。','visit-limit':'今回の訪問での奉納上限に達しています。'
};
const notify=(message,error=false,code='')=>{
 status.textContent=String(message);status.dataset.error=error?'true':'false';status.dataset.code=String(code);
 id('camp-retry').hidden=!['camp-load-failed','profile-read-only'].includes(code);
};
const appendDiag=(message)=>{if(!diag.includes(message)&&diag.length<200){diag.push(String(message));updateDiagnostics();}};
function updateDiagnostics(){
 const lines=[
  ...diag,
  ...session?.state.expedition?.limitations??[],
  ...session?.misc?.fidelityLimits?.map(v=>'未確定：'+v)??[],
  ...view?.status?.notes??[]
 ];
 const unique=[...new Set(lines)], fragment=document.createDocumentFragment();
 for(const line of unique){const li=document.createElement('li');li.textContent=line;fragment.append(li);}
 diagnostics.replaceChildren(fragment);
}
function validationConfig(){
 const cfg={width:W,timezoneOffsetSeconds:0,activeEvents:[],clearedStages:[],attackLevel:0,chargeLevel:0,rangeLevel:0};
 const data=profileInput();
 const eventIds=String(data.get('events')??'').trim();
 if(eventIds){cfg.activeEvents=eventIds.split(/[,、\s]+/).map(v=>int(v,5000,5015,'イベントID'));if(new Set(cfg.activeEvents).size!==cfg.activeEvents.length)throw Error('イベントIDの重複');}
 if(data.has('unlockOtoto')){cfg.clearedStages=[300047,4800];cfg.ototoUnlocked=true;cfg.attackLevel=int(data.get('attackLevel'),0,60,'攻撃力Lv');cfg.chargeLevel=int(data.get('chargeLevel'),0,60,'チャージLv');cfg.rangeLevel=int(data.get('rangeLevel'),0,60,'射程Lv');}
 const member=String(data.get('memberAttempts')??'').trim();
 if(member){cfg.memberAttempts=member.split(/[,、\s]+/).map(v=>int(v,0,1000,'隊員試行数'));if(cfg.memberAttempts.length!==3)throw Error('隊員試行数は1,3,6時間の3個');}
 if(data.has('previewUnknown')){
  // 調査の未知値を本家仕様として扱わない。検証入力時のみ仮想の枝を試す。
  cfg.fortuneCategoryOrder=[0,1,2,3,4,5,6,7,8,9];
  cfg.fortuneEligibility=[true,true,true];
  cfg.exdropInitialCount=0;
 }
 return cfg;
}
function newProfile(){
 const input=profileInput(),inventory={};
 inventory[6]=int(input.get('xp'),0,999999999,'XP');
 inventory[22]=int(input.get('catfood'),0,9999999,'ネコカン');
 for(const n of [55,56,57])inventory[n]=int(input.get('vitamin'),0,9999,'ネコビタン');
 for(const n of MATERIAL_IDS)inventory[n]=int(input.get('material'),0,9999,'素材');
 inventory[92]=int(input.get('assistant'),0,5,'助手');
 return {seed:int(input.get('seed'),1,4294967295,'シード'),userRank:int(input.get('rank'),0,999999,'ユーザーランク'),now:3600*int(input.get('hour'),0,23,'仮想の開始時刻'),inventory};
}
function checkpointPhase(){const s=session.state,m=s.misc;return [s.expedition?.phase,m.shrine?.state,m.shrine?.modal,m.bag?.visible,m.bag?.modal,m.ototo?.state,m.ototo?.modal,m.ototo?.completionPending].join('|');}
const profileProblems={
 held:'別の画面で同じ仮想プロフィールを使用中です。そちらを閉じ、素材を再読込すると操作できます。',
 'no-lock':'この環境では安全な排他保存を使えないため、仮想プロフィールは閲覧専用です。',
 stale:'別の画面でプロフィールが更新されたため、古い状態の保存を止めました。素材を再読込してください。',
 invalid:'保存済みプロフィールを読めないため、上書きせず閲覧専用にしました。',
 unavailable:'保存領域を読み込めないため、仮想プロフィールは閲覧専用です。',
 'write-failed':'プロフィールの保存に失敗したため、操作を停止しました。必要なら状態・乱数記録JSONを保存してください。'
};
function syncProfileAccess(){
 const readOnly=!canWriteProfile();
 form.querySelector('fieldset').disabled=readOnly;
 for(const button of document.querySelectorAll('[data-camp-view],#camp-pause,#camp-step,[data-camp-jump],#camp-shrine-fixture,#camp-bag-fixture'))
  button.disabled=readOnly;
 if(readOnly){
  pending=null;pendingNo=null;dialogOpen=false;view?.setDialog(null);view?.setInteractive(false);liveSettings.clear();
  const message=profileProblems[profileStore?.reason]??'プロフィールを書き込めません';
  appendDiag(message);notify(message,true,'profile-read-only');syncHits();
 }
}
function persist(){
 if(!session||!loaded||!dirty||!canWriteProfile())return;
 try{
  const value=JSON.stringify({schema:1,revision:loaded.pin.revision,buildId:loaded.pin.buildId,profile:session.snapshot(),config:profileConfig});
  if(!profileStore.write(value)){syncProfileAccess();return;}
  dirty=false;lastPersistFrame=session.state.frame;lastPersistPhase=checkpointPhase();
 }catch(error){appendDiag('仮想プロフィールを保存できません：'+error.message);}
}
function readProfile(){
 const raw=profileStore.read();if(raw===null)return null;
 try{
  const value=JSON.parse(raw);
  if(value?.schema!==1||value.revision!==loaded.pin.revision||value.buildId!==loaded.pin.buildId||value.config?.width!==W||!value.profile)
   throw Error('保存形式・導入済み版が一致しません');
  return value;
 }catch(error){profileStore.block('invalid');appendDiag('保存済み仮想プロフィールを読み込めません：'+error.message);return null;}
}
function resetClock(){timeAnchor=session.state.clock.now;timeIndex=0;carry=0;last=performance.now();}
function install(profile,config,{save=false}={}){
 const next=createCampSession({...profile,data:loaded}),nextConfig={...config,width:W};
 // 初期状態の作成時に助手/人物の乱数が発生するため順序を固定。
 attachExpedition(next,loaded,nextConfig);
 attachMisc(next,loaded,nextConfig);
 view?.dispose();view=null;session=next;profileConfig=nextConfig;
 session.state.scene=0xC;
 session.state.chrome??={notify:true};
 const ototo=session.state.misc.ototo;
 const initialView=session.state.chrome.view==='ototo'||[11,13].includes(ototo.state)||ototo.modal?'ototo':'expedition';
 session.state.chrome.view=initialView;
 dirty=save;lastPersistFrame=session.state.frame;lastPersistPhase=checkpointPhase();
 view=mountCamp(canvas,session,assets,handle,{width:W,height:H,initialView,interactive:canWriteProfile(),onViewCommit:committedCampView,onHitsChange:syncHits});
 for(const b of document.querySelectorAll('[data-camp-view]'))b.setAttribute('aria-pressed',String(b.dataset.campView===initialView));
 mountAudio();
 assets.resetScene?.();resetClock();paint();
 persist();lastSettingsKey='';liveSettings.refresh(true);
}
const phases={idle:'待機中',departing:'出発中',exploring:'探検中',returning:'帰宅中','return-arrived':'帰宅済み',success:'結果待ち',diary:'探検日誌',result:'結果',level:'レベルアップ','force-return':'中止中'};
const readout=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
function summary(){
 if(!session)return;
 const e=session.state.expedition,m=session.state.misc,clock=session.state.clock;
 const phase=phases[e.phase]??'—';
 readout(id('camp-phase'),phase);
 readout(id('camp-level'),String(e.level));
 const ototo=m.ototo,exploring=e.phase==='exploring'&&e.remaining>0,building=Boolean(ototo.job)&&ototo.remaining>0;
 const t=id('camp-timer'),o=id('camp-ototo-timer');
 const work=ototo.cancelTransition?'中止中':ototo.modal==='complete'||ototo.finishTransition?'完了':ototo.completion?'帰宅済み':ototo.completionPending||ototo.state===13?'帰宅中':ototo.job?'作業中':'待機中';
 readout(t,exploring?formatCampSeconds(e.remaining):phase);
 readout(o,building?formatCampSeconds(ototo.remaining):work);
 for(const [node,active] of [[t,exploring],[o,building]])if(node.parentElement.dataset.active!==String(active))node.parentElement.dataset.active=String(active);
 readout(id('camp-clock'),formatCampSeconds(clock.now));
 readout(id('camp-rng'),String(session.state.rng.seed)+' / '+session.state.rng.draws);
 readout(id('camp-xp'),String(session.count(6)));
 readout(id('camp-members'),e.members.length+' / '+session.count(92));
}
function syncHits(){
 if(!view)return;
 const hits=view.getHits(),signature=JSON.stringify(hits.map(h=>[h.label,h.action]));
 if(signature===lastHitKey)return;
 lastHitKey=signature;
 const focus=document.activeElement?.dataset?.campAction;
 const fragment=document.createDocumentFragment();
 for(const h of hits){
  const button=document.createElement('button');button.type='button';
  button.textContent=h.label||h.action.type;
  button.dataset.campAction=JSON.stringify(h.action);
  button.addEventListener('click',()=>{if(button.isConnected&&view){view.activate(h.action);paint();}});
  fragment.append(button);
 }
 hitList.replaceChildren(fragment);
 if(focus!==undefined){const found=[...hitList.children].find(el=>el.dataset.campAction===focus);found?.focus({preventScroll:true});}
}
function paint(){
 if(!view)return;
 view.paint();summary();syncSettingsIfChanged();
 const missing=view.status?.missing??[];
 id('camp-missing').textContent=missing.length?('表示確認待ち '+missing.length+' 件'): '使用中のアトラス読み込み済み';
}
function resize(){
 if(!canvas.clientWidth)return;
 const ratio=Math.min(2,devicePixelRatio||1);
 const w=Math.max(1,Math.round(canvas.clientWidth*ratio)),h=Math.max(1,Math.round(canvas.clientHeight*ratio));
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;paint();}
}
let pending=null,pendingNo=null,dialogOpen=false;
function confirmAction(label,action=null,title='確認',{explicitInput=false,nativeChoices=false,nativeReturnGuide=false,personInfo=null,onNo=null}={}){
 if(dialogOpen||!view||!canWriteProfile())return {ok:false};
 // A wipe clears its underlying hits while this modal pauses simulation. Never
 // start the modal during that transition or neither could dismiss the other.
 if(!view.canOpenDialog()){notify('画面の切り替えや演出の終了後に操作してください',true);return {ok:false,reason:'camp-navigating'};}
 pending=action;pendingNo=onNo;dialogOpen=true;
 const nativeShrine=action?.type==='shrine.offer'||action?.type==='shrine.fortune';
 view.setDialog({label:String(label),confirm:Boolean(action),title,nativeShrine,nativeChoices,nativeReturnGuide,personInfo});
 campAudio?.observe(session.state,{userAction:'ui.confirm',accepted:true,explicitInput});
 notify(String(label));canvas.scrollIntoView({block:'nearest'});paint();return {ok:true};
}
function closeDialog(accept,{explicitInput=false,escape=false}={}){
 if(!dialogOpen||!canWriteProfile())return {ok:false};
 const selected=accept?pending:escape?null:pendingNo;pending=null;pendingNo=null;dialogOpen=false;view.setDialog(null);
 if(typeof selected==='function')selected();else if(selected)dispatch(selected,{explicitInput});
 if(!accept)campAudio?.observe(session.state,{userAction:'ui.dialog.cancel',accepted:true,explicitInput});
 paint();return {ok:true};
}
function dispatch(action,{explicitInput=false}={}){
 if(!canWriteProfile())return {ok:false,reason:'profile-read-only'};
 if(view?.isNavigating()){notify('画面の切り替え後に操作してください',true);return {ok:false,reason:'camp-navigating'};}
 try{
  const value=session.dispatch(action);
  if(value?.ok===false){const code=value.reason??'';notify(reasons[code]??value.error??value.reason??'この操作は未対応です',true,code);}
  else notify('操作を反映しました');
  campAudio?.observe(session.state,{userAction:action.type,accepted:value?.ok!==false&&action.type!=='profile.edit',explicitInput});
  dirty=true;updateDiagnostics();paint();persist();
  return value;
 }catch(error){notify(error.message,true);appendDiag(error.message);return {ok:false,error:error.message};}
}
function openMemberDismissal(id,stage='first'){
 const info=campDismissPrompt(session,id,stage);if(!info)return {ok:false};
 const remove={type:'dismissMember',id};
 let accept=remove,onNo=null;
 if(stage==='first')accept=()=>{
  const route=campDismissRoute({unlocked:session.misc?.unlocked?.(),assistants:session.count(92),cap:session.misc?.tables?.assistantCap});
  if(route==='remove')dispatch(remove,{explicitInput:true});
  else if(route==='unknown')confirmAction('助手の定員を確認できないため、脱退処理を止めました。',null,'隊員');
  else openMemberDismissal(id,route);
 };
 if(stage==='transfer'){accept={type:'ototo.transfer',memberId:id};onNo=remove;}
 return confirmAction(info.lines.join('\n'),accept,'隊員',{explicitInput:true,personInfo:info,onNo});
}
function handle(action,{explicitInput=false}={}){
 if(!session||!canWriteProfile()||!action||typeof action.type!=='string')return {ok:false};
 if(action.type==='ui.audio'){campAudio?.effect(action.id);return {ok:true};}
 if(action.type==='ui.dialog.accept')return closeDialog(true,{explicitInput});
 if(action.type==='ui.dialog.cancel')return closeDialog(false,{explicitInput});
 if(dialogOpen)return {ok:false};
 if(action.type==='ui.view')return switchCampView(action.view);
 if(action.type==='ui.back'){persist();location.assign('/');return {ok:true};}
 if(action.type==='ui.notification'){session.state.chrome.notify=!session.state.chrome.notify;dirty=true;notify(session.state.chrome.notify?'仮想の通知をONにしました（OS通知は送信しません）':'仮想の通知をOFFにしました');paint();persist();return {ok:true};}
 if(action.type==='ui.confirm')return confirmAction(action.label,action.action,'確認',{explicitInput,nativeChoices:true});
 if(action.type==='ui.notice')return confirmAction(action.label??'この操作の原本仕様は未確定です',null,'情報',{explicitInput});
 if(action.type==='ui.zone'){
  const zone=session.state.expedition.zone;
  return confirmAction('ゾーン残時間 '+formatCampSeconds(zone.remaining)+'／残り '+zone.runs+'回／累積 '+zone.hours+'時間',null,'ゾーン');
 }
 if(action.type==='ui.member'||action.type==='ui.assistant'||action.type==='ui.specialMember'){
  const info=action.type==='ui.member'?campCrewMemberInfo(session,action.memberId):action.type==='ui.assistant'?campAssistantInfo(session,action.index):campSpecialInfo(session,action.kind);
  if(!info)return {ok:false};
  const accept=info.dismissible?()=>openMemberDismissal(info.id):null;
  return confirmAction(info.heading,accept,info.heading,{explicitInput:true,personInfo:info});
 }
 return dispatch(action,{explicitInput});
}
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape'||event.repeat||!view)return;
 if(dialogOpen){
  event.preventDefault();
  // In the transfer question 'No' performs the previously confirmed dismissal.
  // Escape is still a non-destructive way back, distinct from clicking that No.
  if(pendingNo)closeDialog(false,{escape:true});
  else if(view.activate({type:'ui.dialog.cancel'})?.ok)paint();
 }
 else{
  const close=view.getHits().find(h=>h.action.type==='ototo.equipmentClose'||h.action.type==='shrine.close');
  if(close){event.preventDefault();view.activate(close.action,{noPress:true});}
 }
});
function frame(){
 if(!session||!view||!canWriteProfile())return;
 // 論理更新1回→描画hook1回。画面再表示とリサイズは乱数を消費しない。
 if(dialogOpen){if(view.tickInput())paint();return;}
 view.tickNavigation(false);
 session.tick(timeAnchor+(++timeIndex)/30);
 view.tickInput();
 session.draw('camp:'+view.getView());
 campAudio?.observe(session.state);
 // 006b5fec: first arrival shows the native two-line guide and marks bit2 on opening.
 const guide=session.state.expedition.returnGuideText;
 if(guide&&view.getView()==='expedition'&&confirmAction(guide,null,'ガマトト',{explicitInput:true,nativeReturnGuide:true}).ok){
  session.dispatch({type:'markReturnGuideSeen'});campAudio?.effect(42);dirty=true;persist();
 }
 dirty=true;
 paint();
}
function animate(now){
 frameRequest=requestAnimationFrame(animate);
 if(!session||!canWriteProfile()||document.hidden){last=now;carry=0;return;}
 const elapsed=Math.max(0,Math.min(250,now-last));last=now;carry+=elapsed;
 try{
  let steps=0;
  while(carry>=STEP&&steps<4){
   carry-=STEP;
   // UI counters continue independently of the paused simulator clock.
   if(paused||dialogOpen){if(!dialogOpen)view?.tickNavigation();if(view?.tickInput())paint();}else frame();
   steps++;
  }
  if(steps===4)carry=Math.min(carry,STEP);
  // 複数tickの一括更新で30の倍数を飛び越えても定期保存する。
  if(dirty&&shouldPersistCampFrame(session.state.frame,lastPersistFrame,checkpointPhase(),lastPersistPhase))persist();
 }catch(error){setPaused(true);notify(error.message,true);}
}
frameRequest=requestAnimationFrame(animate);
function setPaused(value){if(!session||!canWriteProfile())return;paused=value;campAudio?.suspend(paused||document.hidden);id('camp-pause').textContent=paused?'再開':'一時停止';id('camp-pause').setAttribute('aria-pressed',String(paused));resetClock();}
id('camp-pause').addEventListener('click',()=>{setPaused(!paused);persist();});
id('camp-step').addEventListener('click',()=>{if(!session)return;setPaused(true);frame();persist();});
for(const button of campJumpButtons)button.addEventListener('click',()=>{
 if(!session||!canWriteProfile())return;const hours=Number(button.dataset.campJump);
 if(![1,3,6].includes(hours))return;
 confirmAction('仮想時刻を'+hours+'時間進めます。演出の更新は1回のみです。',()=>{
  timeAnchor=session.state.clock.now+3600*hours;timeIndex=0;frame();resetClock();persist();
 });
});
function switchCampView(target){
 if(!view||dialogOpen||!canWriteProfile())return {ok:false};
 if(!view.requestView(target)){notify('演出または確認画面の終了後に切り替えてください',true);return {ok:false};}
 return {ok:true};
}
function committedCampView(target){
 for(const b of document.querySelectorAll('[data-camp-view]'))b.setAttribute('aria-pressed',String(b.dataset.campView===target));
 session.state.chrome.view=target;dirty=true;campAudio?.observe(session.state,{userAction:'ui.view',accepted:true,explicitInput:true});persist();
}
for(const button of document.querySelectorAll('[data-camp-view]'))button.addEventListener('click',()=>switchCampView(button.dataset.campView));
id('camp-shrine-fixture').addEventListener('click',()=>confirmAction('仮想の来訪条件をONにして神社を表示します。実際の開催状況とは連動しません。',{type:'shrine.visit',eligible:true,timezoneOffsetSeconds:0},'検証条件'));
id('camp-bag-fixture').addEventListener('click',()=>{
 const value=String(id('camp-bag-choice').value).split(':');
 const condition=Number(value[0]),large=value[1]==='1';
 if(!Number.isSafeInteger(condition))return;
 confirmAction('仮想の出現条件で袋を配置します。広告は再生しません。',{type:'bag.spawn',eligible:true,condition,large,width:W},'検証条件');
});
function fillBagChoices(){
 const select=id('camp-bag-choice'),fragment=document.createDocumentFragment();
 for(const b of session.misc.tables.bags){const option=document.createElement('option');option.value=b.condition+':'+b.large;option.textContent=(b.large?'大袋':'小袋')+'（条件 '+b.condition+'・UR '+b.rank+'）';fragment.append(option);}
 select.replaceChildren(fragment);
}
form.addEventListener('submit',event=>{
 event.preventDefault();if(!loaded)return;
 try{const values=newProfile(),cfg=validationConfig();confirmAction('現在の独立したキャンププロフィールを置き換えます。ゲーム本体や保存データは変更しません。',()=>{
   try{install(values,cfg,{save:true});fillBagChoices();updateDiagnostics();notify('新しい仮想プロフィールを作成しました');}
   catch(error){notify(error.message,true);}
 });}catch(error){notify(error.message,true);}
});
id('camp-export').addEventListener('click',()=>{
 if(!session)return;
 const text=JSON.stringify({schema:1,profile:session.snapshot(),config:profileConfig,pin:loaded.pin,trace:session.getTrace()},null,2);
 const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download='kbcs-offline-camp.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
async function boot(){
 const generation=++request;controller?.abort();controller=new AbortController();
 const signal=controller.signal;
 let fontBlocked=false;
 const released=profileStore?.release();profileStore=null;dirty=false;
 control.disabled=true;id('camp-audio-enable').disabled=true;form.querySelector('fieldset').disabled=true;campAudio?.dispose();campAudio=null;session=null;loaded=null;dialogOpen=false;pending=null;pendingNo=null;liveSettings.clear();
 view?.dispose();assets?.dispose();view=null;assets=null;diag=[];lastHitKey='';hitList.replaceChildren();
 id('camp-source').textContent='統合データを確認中…';
 notify('導入済み統合データを確認しています…');
 try{
  const [result]=await Promise.all([
   loadCampData({signal,onProgress:(n,total)=>{if(generation===request&&!signal.aborted)notify('キャンプ原本 '+n+' / '+total);}}),
   prepareBattleText().then(({fonts})=>{
    const failures=fonts.filter(font=>font.status!=='loaded');
    if(!failures.length||generation!==request)return;
    fontBlocked=true;
    for(const font of failures)appendDiag('戦闘フォントを読み込めません：'+font.family+' ('+font.status+')');
    updateDiagnostics();
    const failure=failures.some(font=>font.status==='timeout')?'戦闘フォントの読み込みが時間内に完了しませんでした。':'戦闘フォントを読み込めませんでした。';
    throw Error(failure+'「素材を再読込」で再試行できます。');
   })
  ]);
  if(generation!==request)return;
  loaded=result;key=STORAGE+W+'x'+H+':'+loaded.pin.buildId+':'+loaded.pin.revision;
  id('camp-source').textContent='JP '+loaded.pin.version+' / '+loaded.pin.revision.slice(0,12);
  if(loaded.pin.version!=='16.1.1')appendDiag('処理の解析基準はJP16.1.1です。導入済み版との動的同値は未確認。');
  for(const p of loaded.missing)appendDiag('未読込：'+p);
  assets=createCampAssets(loaded.pin,{signal:controller.signal,itemTable:loaded.files['Data/Gatyaitembuy.csv'],backgroundTable:loaded.files['Data/bg.csv'],W,H,onDiagnostic:v=>appendDiag(v.key+'：'+v.message)});
  await Promise.all(['img060_01','img005_ja','img005_1','img006_ja','img008_ja','img024_ja','img021','img102','castleCustom_map_00'].map(name=>assets.preloadSheet(name)));
  if(generation!==request)return;
  let storage;try{storage=localStorage;}catch{/* read-only without storage */}
  await released;
  if(generation!==request)return;
  const store=await openCampProfileStore({storage,key,locks:navigator.locks});
  if(generation!==request){store.release();return;}
  profileStore=store;
  const saved=readProfile();
  // Wait for the same pinned motion project used by the first interactive frame.
  await assets.preloadCampMotions({costume:saved?.profile?.expedition?.costume,shrineGrade:saved?.profile?.misc?.shrine?.grade});
  if(generation!==request)return;
  if(saved){try{install({profile:saved.profile},saved.config??{});}catch(error){store.block('invalid');appendDiag('保存済みプロフィールを復元できません。上書きしません：'+error.message);install(newProfile(),validationConfig());}}
  else install(newProfile(),validationConfig(),{save:store.writable});
  fillBagChoices();updateDiagnostics();resetClock();resize();
  control.disabled=false;id('camp-audio-enable').disabled=false;syncProfileAccess();
  if(canWriteProfile())notify(loaded.missingRequired.length?'一部原本が不足しています。対応範囲のみ利用できます。':'オフラインキャンプを起動しました',Boolean(loaded.missingRequired.length));
 }catch(error){
  if(generation!==request)return;
  controller.abort();profileStore?.release();profileStore=null;loaded=null;
  notify(error.message,true,'camp-load-failed');
  id('camp-source').textContent=fontBlocked?'戦闘フォント未準備':'導入済み素材を確認できません';
 }
}
for(const name of ['camp-reload','camp-retry'])id(name).addEventListener('click',()=>{if(view?.isNavigating()){notify('画面の切り替え後に再読込してください',true);return;}persist();void boot();});
new ResizeObserver(resize).observe(canvas);
document.addEventListener('visibilitychange',()=>{campAudio?.suspend(paused||document.hidden);if(document.hidden)persist();else if(session)resetClock();});
window.addEventListener('storage',event=>{
 if((event.key===key||event.key===null)&&canWriteProfile()&&!profileStore.check())syncProfileAccess();
});
window.addEventListener('pagehide',event=>{
 persist();profileStore?.release();campAudio?.suspend(true);
 if(event.persisted)return;
 ++request;campAudio?.dispose();controller?.abort();view?.dispose();assets?.dispose();cancelAnimationFrame(frameRequest);
});
window.addEventListener('pageshow',event=>{if(event.persisted)void boot();});
void boot();
