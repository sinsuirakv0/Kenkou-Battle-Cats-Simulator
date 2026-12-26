// KBCSオフライン探検。データはインストール済スナップショットのみ。
// 確認済み原本値と注入・未確定値を分ける。
import {parseMaAnim} from '../motion/motion-engine.js';
import {GAMA_RETURN_BODY_CLIPS,GAMA_RETURN_BODY_FILES,campReturnBodySpans,advanceCampReturnBodyFrame} from './camp-return-motion.js';
const MAP_CLIPS=['actionL','actionR','waitL','waitR','walkL','walkR'];
const MEMBER_CLIPS=['actionL','actionR','runL','runR','success00','success01','waitL','waitR','walkL','walkR'];
export const MEMBER_ACTOR_FILES=Object.freeze(MEMBER_CLIPS.map(c=>'ImageData/gamatotoMembers_'+c+'.maanim'));
export const MAP_ACTOR_FILES=Object.freeze(MAP_CLIPS.map(c=>'ImageData/gamatoto_'+c+'.maanim'));
export const ZONE_ACTOR_FILE='ImageData/gamatoto_bonus.maanim';
export const INARI_MODEL='gamatotoMembers_jinja_000';
export const INARI_IDLE_CLIPS=Object.freeze(['waitL','waitR','walkL','walkR','actionL','actionR','runL']);
export const INARI_RETURN_CLIPS=Object.freeze(['waitL','waitR','runR','success00','success01']);
export const INARI_RETURN_FILES=Object.freeze(INARI_RETURN_CLIPS.map(c=>'ImageData/'+INARI_MODEL+'_'+c+'.maanim'));
export const INARI_CLIPS=Object.freeze([...new Set([...INARI_RETURN_CLIPS,...INARI_IDLE_CLIPS])]);
export const INARI_FILES=Object.freeze(INARI_CLIPS.map(c=>'ImageData/'+INARI_MODEL+'_'+c+'.maanim'));
const GAMA_BUBBLE_CLIPS=['tizu','kinkai'];
export const GAMA_BUBBLE_FILES=Object.freeze(GAMA_BUBBLE_CLIPS.map(c=>'ImageData/huki001_'+c+'.maanim'));
function actorSpans(data,clips,files){
  const spans={};
  for(let i=0;i<clips.length;i++){
    try{const m=parseMaAnim(read(data,files[i]));
      const last=m.tracks.filter(t=>t.keys.length).map(t=>t.lastFrame);
      const span=Math.max(0,...last)-Math.min(0,...last);
      if(span<=0)throw Error('empty span');spans[clips[i]]=span;
    }catch{}
  }
  return spans;
}
export function mapActorSpans(data){return actorSpans(data,MAP_CLIPS,MAP_ACTOR_FILES);}
export function zoneActorSpan(data){return actorSpans(data,['bonus'],[ZONE_ACTOR_FILE]).bonus??0;}
export function createMapActor(width){return {rawX:Math.floor(width/2)*100,x:Math.floor(width/2),y:295,clip:'waitL',mode:0,frame:0,targetX:Math.floor(width/2)};}
// JP16.1.1 FUN_006dfc1c flag=true。scroll補正の -trunc(scroll/10)+trunc(scroll/10) は相殺する。
export function updateMapActor(a,width,span,R){
  const center=Math.floor(width/2),s=span[a.clip];
  if(!Number.isInteger(s)||s<=0)return false;
  const state=(clip,mode,target)=>{a.clip=clip;a.mode=mode;a.frame=0;if(target!==undefined)a.targetX=target;};
  const sync=()=>{a.x=a.rawX/100;return true;};
  a.frame++;
  if(a.mode===1||a.mode===2){
    const left=a.mode===1;a.rawX+=left?-50:50;
    const x=Math.trunc(a.rawX/100);
    if(left?x>=a.targetX:x<=a.targetX)return sync();
    a.rawX=a.targetX*100;
    const roll=R(4,'map-arrive');
    if(roll!==0&&a.targetX!==center)state(left?'actionL':'actionR',3);
    else state(left?'waitL':'waitR',0);
    return sync();
  }
  if(a.frame<s)return sync();
  if(a.mode===3){
    if(R(100,'map-action')<25)a.frame=0;
    else if(a.clip==='actionL'||a.clip==='actionR')state(a.clip==='actionL'?'waitL':'waitR',0);
    return sync();
  }
  if(a.mode!==0)return sync();
  const roll=R(4,'map-wait'),x=Math.trunc(a.rawX/100);
  if(roll===3){a.frame=0;return sync();}
  if(roll===2){
    if(x===center-50)state('actionR',3);
    else if(x===center+50)state('actionL',3);
    else a.frame=s;
    return sync();
  }
  const target=center+(roll===0?-50:50);
  if(x===center)state(roll===0?'walkL':'walkR',roll+1,target);
  else if(x===center-50)state('walkR',2,roll===0?center:center+50);
  else if(x===center+50)state('walkL',1,roll===0?center-50:center);
  return sync();
}
export const EXPEDITION_HOURS = Object.freeze([1,3,6]);
export const EXPEDITION_FILES = Object.freeze([
  'Data/GamatotoExpedition.csv','Data/GamatotoExpedition_Limit.csv',
  'Data/GamatotoExpedition_Members.csv','Data/GamatotoUnlockData.tsv',
  'Data/GamatotoExpedition_Stage.csv','Data/GamatotoExpedition_Stage_EVENT.csv',
  'Data/GamatotoExpedition_SpecialDropItem.csv','Data/Gamatoto_Bonus.csv',
  'res/GamatotoExpedition_Members_name_ja.csv','Data/GamatotoCollabo.tsv',
  'Data/Gatyaitembuy.csv','res/GamatotoExpedition_Log_1_ja.csv',
  'res/GamatotoExpedition_Log_2_ja.csv','res/GamatotoExpedition_Log_3_ja.csv',
  'res/GamatotoExpedition_Message_ja.csv','res/GatyaitemName.csv',
   'res/GamatotoExpedition_Stage_Free_ja.csv'
]);
const fail = error => ({ok:false,error});
const ok = value => ({ok:true,...value});
const finiteInt = n => typeof n === 'number' && Number.isSafeInteger(n);
const read = (data,path) => data?.files?.[path] ?? data?.[path];
const cleanRows = (text,separator=',') => typeof text==='string' ? text.replace(/^\uFEFF/,'').split(/\r?\n/).map(line=> {
  const [body,comment='']=line.split('//',2);
  const cells=body.split(separator).map(s=>s.trim());
  while(cells.length && cells.at(-1)==='')cells.pop();
  return {cells,comment:comment.trim()};
}).filter(r=>r.cells.length):[];
function ints(row,n) {
  if(row.cells.length<n || row.cells.slice(0,n).some(v=>!/^[-+]?\d+$/.test(v) || !Number.isSafeInteger(Number(v)))) throw new Error('整数表の列不足または不正な値');
  return row.cells.slice(0,n).map(Number);
}
function numeric(data,path,n) {
  return cleanRows(read(data,path)).filter(r=>/^[+-]?\d+$/.test(r.cells[0])).map(r=>ints(r,n));
}
function stages(data,path,event) {
  return cleanRows(read(data,path)).map((r,index)=>{
    const values=ints(r,45);
    const id=event ? values[6]:index, name=r.comment.replace(/^\d+\s*[:：]\s*/,'');
    if(!name || !finiteInt(id) || id<0)throw new Error('エリア情報不足');
    return {id,name,event,assetNumber:values[2],values,sortKey:values[44]};
  });
}
export function parseExpeditionData(data={}) {
  const path=EXPEDITION_FILES;
  const errors=[], out={areas:[],levels:[],bonuses:[],unlock:{},members:[],special:[],zone:null,itemNames:{},logs:[],messages:[],unlockNotices:[]};
  for(const p of path.slice(0,9)) if(typeof read(data,p)!=='string')errors.push(p+' が未読込');
  if(errors.length) return {...out,errors};
  try {
    const limits=numeric(data,path[1],3)[0]; if(!limits || limits.some(v=>v<=0))throw new Error('上限表が不正');
    out.maxLevel=limits[0];out.maxAreaCount=limits[1];out.maxMembers=limits[2];
    // 終端 -1 はレベル行から除く。
    out.levels=cleanRows(read(data,path[0])).filter(r=>r.cells[0]!=='-1').map(r=>ints(r,3));
    if(out.levels.length<out.maxLevel || out.levels.some((r,i)=>r[0]<=0||r[1]<0||(i>0&&r[0]<=out.levels[i-1][0])))throw new Error('レベル表が不足または不正');
    out.bonuses=numeric(data,path[2],1).map(row=>row[0]);
    out.unlock=Object.fromEntries(cleanRows(read(data,path[3]),'\t').filter(r=>/^\d+$/.test(r.cells[0])).map(r=>{
      const [id,type,userRank,level]=ints(r,4);return [id,{type,userRank,level}];
    }));
    out.areas=[...stages(data,path[4],false),...stages(data,path[5],true)].sort((a,b)=>a.sortKey-b.sortKey);
    if(out.areas.filter(x=>!x.event).length!==out.maxAreaCount||new Set(out.areas.map(a=>a.id)).size!==out.areas.length)throw new Error('エリアID・通常エリア数不一致');
    for(const a of out.areas){
      const v=a.values;
      if(v[0]<0||v[1]<0||v[2]<0||v[3]<=0||v[3]>1000||v[4]<0||v[7]<0)throw new Error('エリアの抽選・時間定義が不正');
      for(let b=8;b<38;b+=6){
        if(v[b+1]>=0&&(v[b+2]<0||v[b+3]<v[b+2]||v[b+5]<0||v[b+3]>0x7fffffff))throw new Error('報酬の数量定義が不正');
      }
      if(v[9]<0)throw new Error('全不発補完アイテムがありません');
    }
    for(const a of out.areas)if(!Object.hasOwn(out.unlock,a.values[5]))throw new Error('解放条件がありません');
    out.special=numeric(data,path[6],7).map(([id,category,index,dropId,weight,quantity,pity])=>({id,areaId:index+(category?5000:0),dropId,weight,quantity,pity}));
    const b=cleanRows(read(data,path[7]));if(b.length<2)throw new Error('ゾーン表が不足');
    const [minutes,runs]=ints(b[0],2);const thresholds=ints(b[1],b[1].cells.length);
    if(thresholds.length%2||minutes<=0||runs<=0)throw new Error('ゾーン表不正');
    out.zone={seconds:minutes*60,runs,thresholds:thresholds.filter((_,i)=>i%2===0).map((hours,i)=>({hours,weight:thresholds[i*2+1]}))};
    out.members=cleanRows(read(data,path[8])).filter(r=>/^\d+$/.test(r.cells[0]) && Number(r.cells[0])>0).map(r=>{
      const [id,rarity,points]=ints(r,3);
      if(!r.cells[3])throw new Error('隊員名がありません');
      return {id,rarity,points,name:r.cells[3],rankName:r.cells[4]||'',description:r.cells[5]||'',effectText:r.cells[6]||''};
    });
    const items=cleanRows(read(data,path[10])).filter(r=>/^\d+$/.test(r.cells[0]));
    out.itemNames=Object.fromEntries(items.map((r,i)=>[i,r.cells[12]||'']));
    const names=cleanRows(read(data,path[15]));
    for(let i=0;i<names.length;i++)if(names[i].cells[0])out.itemNames[i]=names[i].cells[0];
    out.logs=[path[11],path[12],path[13]].map(p=>cleanRows(read(data,p)).map(r=>r.cells[0]).filter(v=>v&&v!=='＠'));
    out.messages=cleanRows(read(data,path[14])).map(r=>r.cells.filter(v=>v!=='＠'));
    // 00b169b4 retains the physical row index, including placeholder row 0.
    const info=read(data,path[16]);
    if(typeof info==='string')out.unlockNotices=info.replace(/^\uFEFF/,'').split(/\r?\n/).map(line=>line.split('//',1)[0].split(',').slice(0,3).map(v=>v.trim()).filter(v=>v&&v!=='＠').join('\n'));
  } catch(error){errors.push(String(error.message));}
  return {...out,errors};
}
export function chooseExpeditionItem(values,bonus,levelCorrection,roll) {
  const q=values[7]+bonus===0?0:Math.trunc(values[7]*100/(values[7]+bonus));
  const weights=Array.from({length:5},(_,i)=>values[8+i*6]+Math.trunc(levelCorrection*values[12+i*6]/100));
  let total=0;
  for(let i=0;i<5;i++){
    const id=values[9+i*6], w=weights[i];
    if(id===22)total+=Math.trunc(w*q/100);
    else {
      total+=w;
      if(i+1<5 && values[9+(i+1)*6]===22)total+=Math.trunc(weights[i+1]*(100-q)/100);
    }
    if(roll<total)return i;
  }
  return -1;
}
const areaEligible=(a,tables,rank,level,events)=>{
  const condition=tables.unlock[a.values[5]];
  if(!condition)return false;
  const r=rank>=condition.userRank,l=level>=condition.level;
  return (condition.type===0 ? r||l : condition.type===1 ? r&&l : false) && (!a.event || events.has(a.id));
};
function levelFor(points,tables) {
  let l=1;
  while(l<tables.maxLevel && points>=tables.levels[l-1]?.[0])l++;
  return l;
}
const blank=()=>({topState:0,phase:'idle',frame:0,remaining:0,areaId:null,mode:0,transition:null,points:0,level:1,great:false,members:[],memberFound:null,actors:[],leader:{id:0,x:480,y:457,clip:'waitL',frame:0,delay:0},specialActors:[],specialMembers:{},zone:{hours:0,remaining:0,runs:0},reports:[],rewards:{},rawRewards:{},unresolvedRewards:[],limitations:[],diaryIndex:0,areas:[],last:null,serial:0,resolvedSerial:0,claimedSerial:0,specialPity:{},specialUnlocked:{},history:[]});
function requireState(e,tables){
  if(!e || !finiteInt(e.topState)||e.topState<0||e.topState>6||!Number.isFinite(e.remaining)||!finiteInt(e.points)||e.points<0||!Array.isArray(e.members)||e.members.length>(tables.maxMembers||10)+1||!finiteInt(e.serial)||!finiteInt(e.resolvedSerial)||e.resolvedSerial>e.serial)throw new Error('保存済探検状態が不正');
  if(!e.zone||!Number.isFinite(e.zone.remaining)||!finiteInt(e.zone.runs)||!finiteInt(e.zone.hours))throw new Error('保存済ゾーン状態が不正');
}
// JP15.7.2/.3/.4 ARM64 state3 006c1208 loads 4 signed fixed-point i32:
// -10000, 46000, +1000, 0. JP16.1.1 006eca6c retains the same load and
// field layout; its own rodata bytes weren't captured. Keep that distinction.
const RETURN_LEADER_BASE=Object.freeze({x:-100,y:460,vx:10,vy:0});
export function attachExpedition(session,data={},config={}) {
  const tables=parseExpeditionData(data),s=session.state;
  if(s.expedition==null)s.expedition=blank();
  const e=s.expedition;requireState(e,tables);
  e.diaryEntries??=e.reports.filter(r=>r.kind!=='special');
  e.resultItems??=[];e.diaryPickup??=null;e.levelNotice??=null;
  // Older offline profiles have no tutorial flag. Preserve established repeat
  // access after a previously settled trip; never infer it from an unfinished trip.
  e.returnTutorialSeen??=(config.returnTutorialSeen===true||e.resolvedSerial>0||e.claimedSerial>0);
  const disabled=tables.errors.length>0;
  const mapSpans=mapActorSpans(data),mapMotionReady=MAP_CLIPS.every(c=>mapSpans[c]>0),bonusSpan=zoneActorSpan(data);
  const bubbleSpans=actorSpans(data,GAMA_BUBBLE_CLIPS,GAMA_BUBBLE_FILES);
  const inariReturnSpans=actorSpans(data,INARI_CLIPS,INARI_FILES);
  const inariIdleReady=INARI_IDLE_CLIPS.every(clip=>inariReturnSpans[clip]>0);
  const returnBodySpans=campReturnBodySpans(data,GAMA_RETURN_BODY_CLIPS,GAMA_RETURN_BODY_FILES);
  e.zoneBonusVisible??=e.topState===0&&e.zone.remaining>0&&e.zone.runs>0;
  e.zoneBonusFrame=bonusSpan>0&&finiteInt(e.zoneBonusFrame)&&e.zoneBonusFrame>=0?e.zoneBonusFrame%bonusSpan:0;
  const latchZonePresentation=()=>{e.zoneBonusVisible=e.zone.remaining>0&&e.zone.runs>0;};
  const memberSpans=actorSpans(data,MEMBER_CLIPS,MEMBER_ACTOR_FILES),memberMotionReady=MEMBER_CLIPS.every(c=>memberSpans[c]>0);
  const memberWaitSpan=memberSpans.waitL??45,memberReturnWaitSpan=memberSpans.waitR??45;
  const width=finiteInt(config.width)&&config.width>=320&&config.width<=4000?config.width:960;
  // Saved transient departure silhouettes never restore as active members.
  const savedRetirements=Array.isArray(e.retiringMembers)?e.retiringMembers:[],retiredSlots=new Set();
  e.retiringMembers=savedRetirements.slice(0,20).filter(a=>{
    if(!a||!finiteInt(a.slot)||a.slot<0||a.slot>=20||retiredSlots.has(a.slot)||!finiteInt(a.rarity)||a.rarity<0||a.rarity>4||
      !finiteInt(a.x)||a.x< -200||a.x>width+80||!finiteInt(a.y)||a.y<0||a.y>640||!finiteInt(a.frame)||a.frame<0||a.frame>500)return false;
    retiredSlots.add(a.slot);return true;
  });
  const activeEvents=new Set((config.activeEvents??data.activeEvents??[]).map(Number));
  const counts=config.memberAttempts;
  const knownAttempts=Array.isArray(counts)&&counts.length===3&&counts.every(x=>finiteInt(x)&&x>=0&&x<=1000);
  const conversion=config.xpConversion??{};
  const addLimit=(x)=>{if(!e.limitations.includes(x))e.limitations.push(x);};
  const baseLimits=()=>{
    e.limitations=[];
    if(disabled)for(const x of tables.errors)addLimit(x);
    if(!memberMotionReady)addLimit('通常隊員モーションスパン不足：通常待機の追加乱数を保留');
    if(!mapMotionReady)addLimit('探索地図内6モーションの原本スパン不足：地図人物乱数を保留');
    if(!knownAttempts)addLimit('隊員抽選回数の原本定数未確定：隊員抽選は保留（設定注入可能）');
    addLimit('自然帰還の初期値はJP15.7.2〜15.7.4の同処理を採用。JP16.1.1の定数そのものと全フレーム一致は未検証');
    addLimit('お宝ゲージ・ミッション進行の加算時点/量は未確定：実際のプロフィールへ反映しない');
    if(!tables.logs.every(a=>a.length))addLimit('日記素材未読込');
  };
  baseLimits();
  if(!disabled) {
    const derivedLevel=levelFor(e.points,tables);
    // 結果演出途中の復元では表示レベルと確定ポイントを独立に保持する。
    if(e.topState===0&&!e.transition)e.level=derivedLevel;
    else if(!finiteInt(e.level)||e.level<1||e.level>derivedLevel)e.level=derivedLevel;
    // 保存済みのレア度・効果値に頼らず、同じ版の原本から隊員を解決する。
    const ids=e.members.map(m=>m.id);
    if(new Set(ids).size!==ids.length || ids.some(id=>!tables.members.some(m=>m.id===id)))throw new Error('保存済隊員が不正');
    e.members=ids.map(id=>tables.members.find(m=>m.id===id));
  }
  const R=(n,label)=>session.R(n,'gamatoto:'+label);
  const refreshPresentation=()=>{
    e.courseNames=EXPEDITION_HOURS.map((h,i)=>tables.messages[i+1]?.[0]||h+'時間');
    e.successTexts=e.great?tables.messages[14]??[]:tables.messages[13]??[];
    e.returnGuideText=e.phase==='return-arrived'&&!e.returnTutorialSeen?(tables.messages[11]?.slice(0,2).filter(Boolean).join('\n')||'ガマトトをタップして探検結果を確認してください。'):'';
    if(e.level>=tables.maxLevel)e.successTexts=e.successTexts.slice(0,1);
    e.resultReady=e.topState===5&&e.frame>=31&&!e.transition&&e.claimedSerial!==e.serial;
    const lower=e.level>1?tables.levels[e.level-2]?.[0]??0:0;
    const upper=tables.levels[e.level-1]?.[0]??0;
    const fraction=disabled?0:e.level>=tables.maxLevel?0:upper>lower?Math.max(0,Math.min(100,Math.trunc((e.points-lower)*100/(upper-lower))))/100:0;
    e.levelFraction=e.topState===6?(e.gaugeDisplay??fraction):e.topState===3&&e.resolvedSerial===e.serial?(e.gaugeBefore??fraction):fraction;
    e.costumeCap=tables.levels[e.level-1]?.[2]??2;
    if(!finiteInt(e.costume)||e.costume<2||e.costume>e.costumeCap)e.costume=2;
    e.canCycleCostume=e.topState===0&&e.costumeCap>2;
    if(e.leader)e.leader.costume=e.costume;
    e.diaryReady=e.topState===4&&e.frame>=4;

  };
  // FUN_006e78cc: native vector includes first locked regular area, then ends;
  // independently sorted event vector is placed before the regular vector.
  const refreshAreas=()=>{
    const eligible=a=>areaEligible(a,tables,s.userRank,e.level,activeEvents);
    let prefix=true,visible=new Set();
    for(const a of tables.areas.filter(a=>!a.event).sort((a,b)=>a.id-b.id)){
      if(!prefix)break;
      visible.add(a.id);prefix=eligible(a);
    }
    e.areas=[...tables.areas].sort((a,b)=>Number(b.event)-Number(a.event)||a.sortKey-b.sortKey).map(a=>({
      id:a.id,name:a.name,event:a.event,assetNumber:a.assetNumber,
      rewardItemIds:[9,15,21,27,33].map(i=>a.values[i]),
      condition:{...tables.unlock[a.values[5]]},
       unlockNotice:tables.unlockNotices[a.values[5]]||null,
      locked:!eligible(a)||(!a.event&&!visible.has(a.id)),
      available:a.event?activeEvents.has(a.id):visible.has(a.id)
    }));
    return e.areas;
  };
  refreshAreas();refreshPresentation();
  const phase=(n,label)=>{e.topState=n;e.phase=label;e.frame=0;if(n===0)latchZonePresentation();refreshPresentation();};
  const actor=(id,slot,x=width/2,y=457,clip='waitL',frame=0,delay=0)=>({id,slot,x,y,clip,frame,delay,vx:0,xTarget:x});
  function tickMapActor(){
    if(e.topState!==2||!mapMotionReady)return;
    e.mapActor??=createMapActor(width);updateMapActor(e.mapActor,width,mapSpans,R);
  }
  function fixedActors(nativeEntry=false) {
    // 空きを含む20枠。表示は有効IDのみ。原本 state0 再入は R50000/R18/RwaitL。
    // サイドバー編集による新規隊員は別系統の仮想配置とし乱数を消費しない。
    const old=new Map((e.actors??[]).filter(validSlot).map(a=>[a.id,a]));
    const first=e.members.map((m,i)=>{
      if(nativeEntry)return actor(m.id,i,(Math.floor(width/2)*100-R(50000,'idle-init-x')+25000)/100,457-R(18,'idle-init-y'),'waitL',R(memberWaitSpan,'idle-init-frame'));
      const previous=old.get(m.id);
      return previous?{...previous,slot:i}:actor(m.id,i,Math.floor(width/2)+((i%5)-2)*60,445+Math.floor(i/5)*6);
    });
    while(first.length<20)first.push(actor(-1,first.length));
    e.actors=first;
    e.leader=actor(0,-1,width/2,460,'waitL',0);e.leader.costume=e.costume;e.leader.bubbleFrame=0;
  }
  function validSlot(a){return a.id>0;}
  const hasReturnVelocity=motion=>motion&&['x','y','vx'].every(k=>Number.isFinite(motion[k]))&&Math.round(motion.vx*100)>0;
  function setReturnLeader(){
    const injected=hasReturnVelocity(config.returnLeader),motion=injected?config.returnLeader:RETURN_LEADER_BASE;
    const {x,y,vx}=motion,vy=Number.isFinite(motion.vy)?motion.vy:0;
    Object.assign(e.leader??={id:0,slot:-1},{x,y,vx,vy,clip:'runR',frame:0,bubbleFrame:0});
    e.returnMotionKnown=Boolean(injected);
    e.returnMotionSource=injected?'fixture':'jp15.7.x-native';
  }
  // Resume v7 saves that got stuck off-screen. Recover only the leader motion;
  // member initialization already consumed RNG and must never run again here.
  if(e.topState===3&&e.phase==='returning'&&(!hasReturnVelocity(e.leader)||!e.returnMotionSource&&!e.returnMotionKnown))setReturnLeader();
  const activeInari=()=>e.specialActors.some(a=>a.kind==='collabo')?null:e.specialActors.find(a=>a.kind==='inari'&&a.model===INARI_MODEL);
  function prepareWaitingInari(){
    const status=s.misc?.shrine?.inariStatus;
    if(status!==2||e.specialMembers.collabo?.model||!inariIdleReady){e.waitingInari=null;return;}
    if(e.waitingInari?.model===INARI_MODEL&&Number.isFinite(e.waitingInari.x)&&e.waitingInari.y===459&&INARI_IDLE_CLIPS.includes(e.waitingInari.clip))return;
    const x=Math.floor(width/2)+(R(2,'inari-idle-side')?1:-1)*(5000+R(20000,'inari-idle-x'))/100;
    e.waitingInari={...actor(-2,-2,x,459),kind:'inari',model:INARI_MODEL,nativeIdle:true,clip:'waitL',frame:R(inariReturnSpans.waitL,'inari-idle-wait')};
  }
  function setInariReturnPose(a){
    // JP16.1.1 006e5750 -> 002c4cc8: +45900 y and +0 vx. Final x is from 006eca6c.
    Object.assign(a,{x:-100,y:459,vx:0,xTarget:0,clip:'runR',nativeReturn:true});
  }
  const restoredInari=activeInari();
  if(e.topState===3&&e.phase==='returning'&&restoredInari&&!restoredInari.nativeReturn&&inariReturnSpans.waitR>0)setInariReturnPose(restoredInari);
  function initReturn() {
    phase(3,'returning');e.returnSubstate=4;e.zoneReturnEligible=e.zone.remaining>0&&e.zone.runs>0;
    setReturnLeader();e.successCounter=0;
    // 臨時隊員の初期化は個別乱数を消費。確認済みspanのモデルのみ扱う。
    for(const a of e.specialActors) {
      const spans={gamatotoMembers_jinja_000:64,gamatotoMembers_C_058:45,gamatotoMembers_C_098:70,gamatotoMembers_C_008:30,gamatotoMembers_C_126:30,gamatotoMembers_S_403:45,gamatotoMembers_C_224:160};
      const span=a.model===INARI_MODEL?(inariReturnSpans.waitL??spans[a.model]):spans[a.model];if(!span){addLimit('臨時隊員モデルの初期化未確定');continue;}
      a.x=(Math.floor(width/2)*100+(R(2,'special-side')?1:-1)*(5000+R(20000,'special-x')))/100;
      a.frame=R(span,'special-wait');a.delay=R(10,'special-delay')+5;
      // x is overwritten, but the two pose RNG draws above must remain.
      if(a===activeInari()&&inariReturnSpans.waitR>0)setInariReturnPose(a);
    }
    for(const a of e.actors) {
      if(validSlot(a)){
        a.x=(Math.floor(width/2)*100-R(50000,'return-init-x')+25000)/100;
        a.y=457-R(18,'return-init-y');
        a.clip='runR';a.frame=R(memberWaitSpan,'return-init-frame');a.x=-100;
      }
    }
    for(const a of e.actors){a.delay=R(10,'return-delay')+5;a.vx=0;}

  }
  function start(areaId,mode) {
    if(disabled)return fail('探検データ不足');
    if(e.topState!==0||e.transition||e.members.length>tables.maxMembers)return fail('別の探検または隊員整理が進行中です');
    if(!finiteInt(mode)||mode<0||mode>2)return fail('探検時間が不正です');
    const a=tables.areas.find(x=>x.id===areaId);
    if(!a || !refreshAreas().some(v=>v.id===areaId&&v.available&&!v.locked))return fail('エリアが未解放または開催外です');
    baseLimits();
    e.serial++;e.areaId=areaId;e.mode=mode;e.remaining=EXPEDITION_HOURS[mode]*3600;e.last={areaId,mode};
    e.mapActor=null;e.zoneReturnEligible=false;e.zoneTriggered=false;e.greatEffectFrame=-1;e.reports=[];e.diaryEntries=[];e.diaryPickup=null;e.resultItems=[];e.levelNotice=null;e.rewards={};e.rawRewards={};e.awardAudit={};e.unresolvedRewards=[];e.great=false;e.memberFound=null;e.diaryIndex=0;
    e.transition=null;e.returnReady=false;e.levelBefore=e.level;e.pointsBefore=e.points;e.pendingLevel=e.level;e.gaugeBefore=e.levelFraction;e.lineup=false;e.specialActors=[];
    if(!e.actors.length)fixedActors();
    const blessing=session.misc?.beginExpedition?.(Boolean(e.specialMembers.collabo));
    const inari=session.state.misc?.shrine?.inariStatus;
    const collab=e.specialMembers.collabo;
    if(collab?.model)e.specialActors.push({...actor(-3,-3,width/2,457),model:collab.model,kind:'collabo'});
    if([3,5].includes(inari)){
      const pose=inari===3&&e.waitingInari?.nativeIdle?{...e.waitingInari,nativeIdle:false,nativeDeparture:true}:actor(-2,-2,width/2,457);
      e.specialActors.push({...pose,model:INARI_MODEL,kind:'inari'});
    }
    e.waitingInari=null;
    s.clock.baselines.expedition=s.clock.now;
    phase(1,'departing');
    session.record('expedition-start','gamatoto',{serial:e.serial,areaId,mode,blessing:blessing??null});
    return ok();
  }
  function departSkip(){
    if(e.topState!==1||e.transition)return fail('出発演出中のみ実行できます');
    if(e.frame===0){departureInitial();departureLeaderPose();}
    e.transition={kind:'departure',counter:1};
    return ok();
  }
  function departureLeaderPose(){
    // 006f49b8 L1733–1793 switches pose after the first actor update.
    // DAT_002c5100 JP16.1.1 complete_static_bytes 18fcffff00000000 -> (-1000,0)/100.
    if(e.leader){e.leader.clip='runL';e.leader.frame=0;e.leader.bubbleFrame=0;e.leader.vx=-10;}
  }
  function departureInitial(){
    if(e.departureSerial===e.serial)return;
    e.departureSerial=e.serial;
    for(const a of e.actors)a.delay=R(30,'departure-delay')+15;
    if(e.specialActors.length)e.specialActors[0].delay=R(30,'departure-special-delay')+15;
  }
  function timer(name,value,now,elapsed,enabled,onExpire){
    if(value>0 && enabled) {
      if(elapsed>=1){s.clock.baselines[name]=now;const next=Math.max(0,value-elapsed);if(next===0)onExpire?.();return next;}
    } else s.clock.baselines[name]=now;
    return value;
  }
  session.registerTimer('expedition',(now,elapsed)=>{
    e.remaining=timer('expedition',e.remaining,now,elapsed,!(e.transition?.kind==='force'),()=>{e.returnReady=true;});
  },30);
  session.registerTimer('expedition-zone',(now,elapsed)=>{
    e.zone.remaining=timer('expedition-zone',e.zone.remaining,now,elapsed,true);
  },50);
  function shorten(mode){
    if(e.topState!==2||e.returnReady||e.remaining<=0||!finiteInt(mode)||mode<0||mode>2)return fail('探検中のみ有効な操作です');
    if(!session.consume(55+mode,1))return fail('ネコビタンが不足しています');
    e.remaining-=EXPEDITION_HOURS[mode]*3600;
    if(e.remaining<=0)e.returnReady=true;
    return ok({remaining:e.remaining});
  }
  function forceReturn(){
    if(e.topState!==2||e.remaining<=0||e.returnReady||e.transition)return fail('探検中のみ中断できます');
    e.remaining=0;e.returnReady=false;e.transition={kind:'force',counter:1};
    e.phase='force-return';
    session.record('expedition-force','gamatoto',{serial:e.serial});
    return ok();
  }
  function awardRaw(rawId,count,skipConversion=false,multiplier=1,zone=false){
    e.rawRewards[rawId]=(e.rawRewards[rawId]||0)+count;
    const audit=(e.awardAudit??={})[rawId]??={rawId,requested:0,credited:0,inventoryId:null,unresolved:false};
    audit.requested+=count;
    let id=rawId,n=count;
    if(!skipConversion&&rawId!==22){
      if(multiplier===null){
        audit.unresolved=true;e.unresolvedRewards.push({itemId:rawId,quantity:count,reason:'臨時隊員倍率未確定'});
        addLimit('臨時隊員倍率を要する報酬は保留');return;
      }
      if(multiplier!==1)n=Math.trunc(Math.fround(Math.fround(n)*Math.fround(multiplier)));
    }
    if(!skipConversion && rawId>=10&&rawId<=18){
      const factor=(zone?config.zoneXpConversion??{}:conversion)[rawId];
      if(!finiteInt(factor)||factor<=0){
        audit.unresolved=true;e.unresolvedRewards.push({itemId:rawId,quantity:count,reason:zone?'ゾーンXP換算の原本定数未確定':'XP換算の原本定数未確定'});
        addLimit('XP換算対象の報酬は生数量のまま保留');return;
      }
      id=6;n*=factor;
    }
    if(!Number.isSafeInteger(n)||n<0){audit.unresolved=true;e.unresolvedRewards.push({itemId:rawId,quantity:count,reason:'報酬が範囲外'});return;}
    const credited=session.gain(id,n);e.rewards[id]=(e.rewards[id]||0)+credited;
    if(audit.inventoryId!==null&&audit.inventoryId!==id)audit.unresolved=true;
    audit.inventoryId=id;audit.credited+=credited;
  }
  function drawSpecial(area,hours){
    for(const def of tables.special){
      if(def.areaId!==area.id||e.specialUnlocked[def.dropId])continue;
      for(let i=0;i<hours;i++){
        const success=R(10000,'special-drop')<def.weight;
        if(success||(e.specialPity[def.id]=(e.specialPity[def.id]||0)+1)>=def.pity){
          delete e.specialPity[def.id];e.specialUnlocked[def.dropId]=true;
          e.reports.push({kind:'special',itemId:def.dropId,quantity:def.quantity,minute:60*(i+1)});
          break;
        }
      }
    }
  }
  function memberDiscovery(area,mode,points){
    if(!knownAttempts)return;
    const v=area.values;
    for(let i=0;i<counts[mode];i++){
      if(R(10000,'member-trigger')>=v[1])continue;
      const rarities=[0,1,2,points<60?3:4,5], roll=R(10000,'member-rarity');
      let sum=0, selected=-1;
      for(const r of rarities){sum+=v[38+r];if(roll<sum){selected=r;break;}}
      if(selected===5){
        if(session.misc?.unlocked?.()&&session.count(92)<5){
          session.gain(92,1);session.misc?.regenerateAssistants?.(0);
          e.memberFound={kind:'assistant',itemId:92,name:'助手'};
        }
      } else if(selected>=0&&e.members.length<=tables.maxMembers){
        const available=tables.members.filter(m=>m.rarity===selected&&!e.members.some(x=>x.id===m.id));
        if(available.length){
          const m=available[R(available.length,'member-choice')];
          e.members.push(m);e.memberFound={kind:'member',...m};
        }
      }
      if(e.memberFound)break;
    }
  }
  function zoneApply(area,multiplier){
    if(e.zoneReturnEligible) {
      for(let i=0;i<5;i++){
        const id=area.values[9+i*6];
        if(id===-1||id===6||id===22)continue;
        awardRaw(id,1,false,1,true);
      }
      e.zone.runs=Math.max(0,e.zone.runs-1);
    }
  }
  function zoneProgress(hours){
    if(e.zoneReturnEligible)return false;
    const old=e.zone.hours;e.zone.hours+=hours;
    for(const t of tables.zone.thresholds){
      if(old<t.hours && t.hours<=e.zone.hours && R(1000,'zone-threshold')<t.weight){
        e.zone.hours=0;e.zone.runs=tables.zone.runs;e.zone.remaining=tables.zone.seconds;
        s.clock.baselines['expedition-zone']=s.clock.now;return true;
      }
    }
    return false;
  }
  function settle(){
    if(disabled||e.topState!==3||e.resolvedSerial===e.serial)return fail('既に帰還結果を計算済みです');
    const area=tables.areas.find(a=>a.id===e.areaId);
    if(!area)return fail('探検エリアの表がありません');
    const v=area.values,hours=EXPEDITION_HOURS[e.mode], n=hours*v[3];
    const points=e.members.reduce((sum,m)=>sum+m.points,0),bonus=tables.bonuses[points]??0, levelCorrection=tables.levels[e.level-1][1];
    const blessing=session.misc?.returnExpedition?.();
    let multiplier=1;
    if (e.specialActors.length) {
      const candidate=blessing?.multiplier??config.specialMultiplier??config.inariMultiplier;
      multiplier=typeof candidate==='number'&&Number.isFinite(candidate)&&candidate>0?candidate:null;
    }
    // 原本の結果と受取表示を区別し、独立プロフィールにも別マーカーを保存する。
    // 付与の前に結果確定マーカーを設定し、再表示で二重抽選・付与しない。
    e.resolvedSerial=e.serial;
    // 上限レベルは大成功を抑制。Rを先に評価する順を保つ。
    e.great=R(10000,'great-success')>=v[0]&&e.level<tables.maxLevel;e.greatEffectFrame=e.great?0:-1;
    drawSpecial(area,hours);
    const itemRows=[], totals={};
    let any=false;
    for(let i=0;i<n;i++){
      let block=-1;
      if(R(10000,'item-discovery')<v[7]+bonus)block=chooseExpeditionItem(v,bonus,levelCorrection,R(10000,'item-choice'));
      if(block<0 || v[9+6*block]<0){
        itemRows.push({kind:'miss',itemId:-1,quantity:0,minute:R(hours*60,'diary-minute')+1});continue;
      }
      const b=8+block*6,id=v[b+1],min=v[b+2],max=v[b+3],cap=v[b+5];
      let qty=min+R(max-min+1,'item-quantity');
      if(cap!==0)qty=Math.min(qty,cap-(totals[id]||0));
      if(qty<=0){itemRows.push({kind:'invalid',itemId:-1,quantity:0,minute:null});continue;}
      any=true;totals[id]=(totals[id]||0)+qty;
      itemRows.push({kind:'item',itemId:id,quantity:qty,minute:R(hours*60,'diary-minute')+1});
    }
    if(!any&&n){
      const id=v[9],qty=v[10]+R(v[11]-v[10]+1,'item-fallback');
      itemRows[n-1]={kind:'item',itemId:id,quantity:qty,minute:itemRows[n-1].minute,fallback:true};
    }
    for(const row of itemRows)if(row.kind==='item')awardRaw(row.itemId,row.quantity,Boolean(row.fallback),multiplier);
    e.reports.push(...itemRows);
    let p=v[4];
    if(e.great)p=Math.trunc(p*150/100);
    if(e.mode===1)p=Math.trunc(p*275/100);
    if(e.mode===2)p=Math.trunc(p*550/100);
    e.earnedPoints=e.level>=tables.maxLevel?0:p;
    // FUN_006ef008: max-level points stop rising; penultimate threshold is capped.
    e.points=Math.min(e.points+e.earnedPoints,tables.maxLevel>1?tables.levels[tables.maxLevel-2][0]:0);
    e.pendingLevel=levelFor(e.points,tables);
    // 隊員試行数が確定した表から注入された場合のみ抽選する。
    memberDiscovery(area,e.mode,points);
    zoneApply(area,multiplier);e.zoneTriggered=zoneProgress(hours);
    if(e.great)e.returnSubstate=R(100,'great-return')<50?5:6;else e.returnSubstate=5;
    // Native minute array is separate from results, fixed 256 slots with zero at absent timestamps.
    // FUN_006f1190 sorts timestamps alone, retaining diary item order and the no-draw zero boundary.
    const minutes=itemRows.map(r=>r.minute??0);
    for(let i=0;i<minutes.length-1;i++)for(let j=minutes.length-1;j>i;j--)if(minutes[j]!==0&&minutes[j]<minutes[j-1])[minutes[j],minutes[j-1]]=[minutes[j-1],minutes[j]];
    e.diaryEntries=itemRows.map((row,i)=>({...row,minute:minutes[i]}));

    e.diaryEntries.push({kind:'end',itemId:-2,quantity:0,minute:null});
    if(e.zoneTriggered)e.diaryEntries.push({kind:'zone',itemId:-3,quantity:0,minute:null});
    e.resultItems=[9,15,21,27,33].map((i,slot)=>{
      const itemId=v[i],audit=e.awardAudit?.[itemId];
      const known=!!audit&&!audit.unresolved&&audit.inventoryId!==null;
      const after=known?session.count(audit.inventoryId):null;
      return {itemId,itemIconId:itemId,slot,quantity:e.rawRewards[itemId]||0,name:tables.itemNames[itemId]||'',
        inventoryId:known?audit.inventoryId:null,creditedQuantity:known?audit.credited:null,
        before:known?after-audit.credited:null,after,unit:known?(audit.inventoryId===6?'':'個'):null};
    }).filter(row=>row.itemId>=0&&row.quantity>0);

    e.diaryIndex=0;e.phase='return-arrived';e.frame=0;e.leader.x=Math.floor(width/2);e.leader.clip=e.returnSubstate===6?'success01':'success00';e.leader.frame=0;e.leader.bubbleFrame=0;e.leader.vx=0;e.leader.vy=0;
    refreshPresentation();
    session.record('expedition-result','gamatoto',{serial:e.serial,rawRewards:e.rawRewards,unresolved:e.unresolvedRewards.length});
    return ok();
  }
  function skipReturn(){
    if(e.topState!==3||e.phase!=='returning'||e.returnSubstate!==4||!e.returnTutorialSeen)return fail('帰還演出のスキップはチュートリアル確認後に利用できます');
    if(e.returnSkipSerial!==e.serial){
      e.returnSkipSerial=e.serial;
      for(const a of [...e.actors,...e.specialActors.filter(x=>x.kind==='collabo')]){
        a.vx=(860+20*R(12,'skip-return-vx'))/100;
        a.xTarget=Math.floor(width/2)-R(240,'skip-return-x')-80;
        a.x=a.xTarget;a.delay=0;a.clip='runR';
      }
    }
    const result=settle();if(result.ok)phase(3,'success');return result;
  }
  function revealDiary(){
    const row=e.diaryEntries[e.diaryIndex];
    if(!row){phase(5,'result');return ok();}
    const nameBranch=R(2,'diary-subject');
    const subject=nameBranch&&e.members.length ? e.members[R(e.members.length,'diary-member')].name:'ガマトト';
    if(row.kind==='miss'&&tables.logs.every(a=>a.length))row.text=subject+tables.logs.map((a,i)=>a[R(a.length,'diary-word-'+i)]).join('');
    else if(row.kind==='item')row.text=subject+'は'+(tables.areas.find(a=>a.id===e.areaId)?.name||'')+'で'+(tables.itemNames[row.itemId]||'ID '+row.itemId)+'をゲットした！';
    else if(row.kind==='end'){const a=tables.areas.find(a=>a.id===e.areaId);row.text=(tables.messages[21]?.[0]||'ガマトトは')+(a?.name||'')+(tables.messages[21]?.[1]||'から帰還しました');}
    else row.text=row.kind==='zone'?'ボーナスゾーン':'成果なし';
    e.diaryIndex++;e.frame=0;refreshPresentation();return ok();
  }
  function enterDiary(){phase(4,'diary');e.diaryIndex=0;e.diaryPickup=null;return revealDiary();}
  function diaryStep(){
    if(e.diaryPickup){e.diaryPickup=null;e.frame=0;return revealDiary();}
    if(e.frame<4)return fail('日記演出中です');
    const row=e.diaryEntries[e.diaryIndex-1];
    if(row?.kind==='item'&&!row.pickupShown){
      row.pickupShown=true;e.diaryPickup={...row,name:tables.itemNames[row.itemId]||'ID '+row.itemId};return ok();
    }
    return revealDiary();
  }
  function skipDiary(){
    if(e.topState!==4||e.transition||e.diaryPickup||e.frame<4)return fail('日誌スキップの受付前です');
    // 006f49b8 L1333–35 enters state5 directly, not through diary row callbacks.
    // The already-settled rewards remain intact; claiming is still a separate step.
    e.diaryPickup=null;phase(5,'result');return ok();
  }
  function advance(){
    if(e.transition)return fail('画面切替中です');
    switch(e.topState){
      case 1:return departSkip();
      case 2:if(e.returnReady||e.remaining<=0){
        if(session.presentation?.view==='ototo'||session.presentation?.modal||s.misc?.shrine?.modal||s.misc?.bag?.modal)return fail('帰還表示待機中です');
        initReturn();return ok();}break;
      case 3:if(e.phase==='returning')return skipReturn();
        if(e.phase==='return-arrived'){if(!e.returnTutorialSeen)return fail('帰還案内を確認してください');if(!e.successCounter)e.successCounter=1;return ok();}
        if(e.phase==='success'){
          if(e.level<tables.maxLevel){phase(6,'level');e.gaugeDisplay=e.gaugeBefore??0;e.gaugeStart=e.gaugeDisplay;return ok();}
          return enterDiary();
        }break;
      case 4:return diaryStep();
      case 5:return claim();
      case 6:if(e.levelNotice){e.levelNotice=null;return ok();}break;
    }
    return fail('次へ進める状態ではありません');
  }
  function claim(){
    if(e.topState!==5||e.transition||e.frame<31)return fail('報酬表示が完了するまでお待ちください');
    if(e.claimedSerial===e.serial)return fail('受取済みです');
    e.claimedSerial=e.serial;
    e.history.push({serial:e.serial,areaId:e.areaId,mode:e.mode,rewards:{...e.rewards},unresolved:e.unresolvedRewards.length});
    if(e.history.length>100)e.history.shift();
    e.transition={kind:'result',counter:1};refreshPresentation();
    return ok();
  }
  function cycleCostume(){
    if(!e.canCycleCostume||e.transition)return fail('衣装変更できません');
    e.costume=e.costume<e.costumeCap?e.costume+1:2;refreshPresentation();return ok({costume:e.costume});
  }
  function lineup(){
    if(e.topState!==0||e.transition)return fail('待機中のみ操作できます');
    const columns=e.members.length<=tables.maxMembers?5:6,base=columns===5?112:52;
    let i=0;
    for(const a of [...e.actors,...e.specialActors].filter(a=>a.id>0||a.kind)){
      a.xTarget=base+i*60+(width-960)/2;a.lineup=true;a.vx=0;
      i=i+1===columns?columns+3:i+1;
    }
    e.lineup=true;e.lineupFrame=0;return ok();
  }
  function removeMember(id){
    if(e.topState!==0||e.transition)return false;
    const index=e.members.findIndex(x=>x.id===id);
    if(index<0)return false;
    const a=e.actors.find(a=>a.id===id),member=e.members[index];
    if(a){
      // 006f02c8: detach the physical slot without resetting the leader,
      // any other follower, or the camp-local RNG. The retired actor owns no hit.
      const slot=a.slot;
      if(finiteInt(slot)&&slot>=0&&slot<20&&finiteInt(member.rarity)&&member.rarity>=0&&member.rarity<5&&Number.isFinite(a.x)&&Number.isFinite(a.y)){
        e.retiringMembers=e.retiringMembers.filter(v=>v.slot!==slot);
        e.retiringMembers.push({slot,x:Math.trunc(a.x),y:Math.trunc(a.y),rarity:member.rarity,frame:0});
      }
      a.id=-1;a.lineup=false;
    }
    e.members.splice(index,1);return true;
  }
  function tickRetirements(){
    // 006f49b8: test the old X once, then advance exactly +10 px and +1F.
    e.retiringMembers=e.retiringMembers.filter(a=>a.x<width+70);
    for(const a of e.retiringMembers){a.x+=10;a.frame++;}
  }
  function orderedMembers(){return e.actors.filter(validSlot).slice().sort((a,b)=>a.y-b.y||a.slot-b.slot);}
  function updateMemberIdle(a,spans=memberSpans,label='member'){
    const center=Math.floor(width/2);
    const raw=Math.round(a.x*100)+Math.round((a.vx??0)*100);
    a.x=raw/100;
    if(raw<8000){a.x=80;a.clip='waitL';a.vx=0;a.frame=R(spans.waitL,label+'-boundary');}
    else if(Math.trunc(raw/100)>width-80){a.x=width-80;a.clip='waitR';a.vx=0;a.frame=R(spans.waitR,label+'-boundary');}
    const span=spans[a.clip];if(!span){a.frame++;return;}
    a.frame++;
    if(a.frame<span*(['waitL','waitR'].includes(a.clip)?4:1))return;
    a.frame=0;
    const roll=R(3,label+'-idle');
    if(roll===1){a.clip='walkL';a.vx=-3;if(Math.round(a.x*100)<=8099){a.x=80;a.clip='waitL';a.vx=0;}return;}
    if(roll===2){a.clip='walkR';a.vx=3;if(Math.trunc(a.x)>=width-80){a.x=width-80;a.clip='waitR';a.vx=0;}return;}
    const x=Math.trunc(a.x);
    if(x>=center-90&&x<=center+90){
      a.clip=a.vx<0?'walkL':'walkR';a.vx=a.vx<0?-3:3;return;
    }
    if(a.vx===0){if(a.clip==='actionL')a.clip='waitL';else if(a.clip==='actionR')a.clip='waitR';}
    else a.clip=a.vx<0?'waitL':'waitR';
    a.vx=0;
  }
  function tickInariReturn(){
    const a=activeInari();if(!a?.nativeReturn||!inariReturnSpans.waitR)return;
    // 006e5818: delayed special follower runs before the ordinary member slots.
    if(a.delay>0&&--a.delay===0){
      a.vx=(860+20*R(12,'inari-return-vx'))/100;
      a.xTarget=Math.floor(width/2)-80-R(240,'inari-return-x');
      a.x=a.xTarget-Math.floor(width/2)-100;
    }
    if(a.xTarget&&Math.trunc(a.x)>=a.xTarget){
      a.x=a.xTarget;a.xTarget=0;a.vx=0;a.clip='waitR';a.frame=R(inariReturnSpans.waitR,'inari-return-arrive');
    }
    if(a.clip==='waitR'&&[5,6].includes(e.returnSubstate))a.clip=e.returnSubstate===5?'success00':'success01';
    a.x=(Math.round(a.x*100)+Math.round(a.vx*100))/100;
    const span=inariReturnSpans[a.clip];
    a.frame=span>0?(a.frame+1<span?a.frame+1:0):a.frame+1;
  }
  function updateActors(){
    if(e.topState===1){
      const temp=activeInari();
      if(temp?.nativeDeparture){
        if(temp.delay>0&&--temp.delay===0){temp.vx=-(860+10*R(24,'inari-depart-vx'))/100;temp.clip='runL';}
        if(temp.clip==='runL')temp.x=(Math.round(temp.x*100)+Math.round(temp.vx*100))/100;
        const span=inariReturnSpans[temp.clip]??1;temp.frame=(temp.frame+1)%span;
      }
      for(const a of orderedMembers()){
        if(a.delay>0){a.delay--;if(a.delay===0&&validSlot(a)){a.vx=(-860-10*R(24,'depart-run-vx'))/100;a.clip='runL';}}
        if(validSlot(a)&&a.clip==='runL')a.x+=a.vx;
        if(validSlot(a))a.frame++;
      }
    }else if([3,4,5,6].includes(e.topState)&&!e.transition){
      tickInariReturn();
      for(const a of orderedMembers()){
        if(a.delay>0){a.delay--;if(a.delay===0&&validSlot(a)){a.vx=(860+20*R(12,'return-vx'))/100;a.xTarget=Math.floor(width/2)-R(240,'return-x')-80;a.x=a.xTarget-Math.floor(width/2)-100;a.clip='runR';}}
        if(a.xTarget&&Math.trunc(a.x)>=a.xTarget){a.x=a.xTarget;a.xTarget=0;a.vx=0;a.clip='waitR';a.frame=R(memberReturnWaitSpan,'return-arrive-wait');}
        if(a.clip==='waitR'&&[5,6].includes(e.returnSubstate))a.clip=e.returnSubstate===5?'success00':'success01';
        else if(['success00','success01'].includes(a.clip)&&[5,6].includes(e.returnSubstate)){
          const clip=e.returnSubstate===5?'success00':'success01';
          if(a.clip!==clip){a.clip=clip;a.frame=R(10,'member-success-sync');}
        }
        a.x=(Math.round(a.x*100)+Math.round(a.vx*100))/100;
        const span=memberSpans[a.clip];a.frame=span>0?(a.frame+1<span?a.frame+1:0):a.frame+1;
      }
    }else if(e.topState===0){
      let arrived=true;
      for(const a of orderedMembers()){
        if(e.lineup&&a.lineup){
          const delta=a.xTarget-a.x;
          if(delta){a.x+=Math.sign(delta)*Math.min(10,Math.abs(delta));a.clip=delta<0?'runL':'runR';arrived=false;}
          else a.clip=a.x<width/2?'waitR':'waitL';
        }else if(memberMotionReady){updateMemberIdle(a);continue;}
        a.frame++;
      }
      if(e.lineup&&arrived&&++e.lineupFrame>=25){e.lineup=false;for(const a of e.actors)a.lineup=false;}
      if(inariIdleReady&&e.waitingInari?.nativeIdle)updateMemberIdle(e.waitingInari,inariReturnSpans,'inari-waiting');
    }
    if(e.leader){
      if(e.topState===1&&e.leader.clip==='runL')e.leader.x-=10;
      if(e.topState===3&&returnBodySpans[e.leader.clip])e.leader.frame=advanceCampReturnBodyFrame(e.leader.frame,returnBodySpans[e.leader.clip]);
      else e.leader.frame++;
    }
  }
  function tickOffscreenMembers(){
    for(const a of orderedMembers()){const span=memberSpans[a.clip];a.frame=span>0?(a.frame+1<span?a.frame+1:0):a.frame+1;}
  }
  function tickLeaderBubble(){
    if(!e.leader||e.transition||session.presentation?.modal||s.misc?.shrine?.modal||s.misc?.bag?.modal||s.misc?.ototo?.modal)return;
    // 006dfc1c: independent map/loot bubble time, not the leader body track clock.
    const clip=e.topState===0&&!session.presentation?.selection?'tizu':e.topState===3&&['success00','success01'].includes(e.leader.clip)?'kinkai':null;
    const span=bubbleSpans[clip];
    if(span>0)e.leader.bubbleFrame=((e.leader.bubbleFrame??0)+1)%span;
  }
  function onUpdate(){
    if(disabled)return;
    tickLeaderBubble();
    // 006dfc1c increments one shared independent leader overlay frame on both views;
    // 006ec348 draws this same model at half size on the active expedition map.
    if(bonusSpan>0&&!(session.presentation?.slide&&e.returnReady)&&!session.presentation?.modal&&!s.misc?.shrine?.modal&&!s.misc?.bag?.modal&&!s.misc?.ototo?.modal)
      e.zoneBonusFrame=(e.zoneBonusFrame+1)%bonusSpan;
    // 006b4fac: interior offsets run world actors but not either main scene reducer.
    if(session.presentation?.slide){
      if(!e.returnReady){
        if(e.topState===2){tickMapActor();tickOffscreenMembers();}
        else if(e.leader)updateActors();
      }
      return;
    }
    // Common update calls the expedition state machine only on its own side.
    if(session.presentation?.view==='ototo'){
      // Common scene function does not tick idle regular members on the Ototo endpoint.
      if(e.topState===2)tickMapActor();
      else if(e.leader)e.leader.frame++;
      return;
    }
    // An actual native overlay suppresses its underlying action update; timers are registered independently.
    if(session.presentation?.modal||session.state.misc?.shrine?.modal||session.state.misc?.bag?.modal)return;
    if(e.retiringMembers.length)tickRetirements();
    if(e.topState===0&&!e.transition){session.misc?.enterCampWaiting?.();prepareWaitingInari();}
    e.frame++;
    if(!e.levelNotice&&!e.diaryPickup&&[4,5,6].includes(e.topState)&&e.great&&e.greatEffectFrame>=0){e.greatEffectFrame++;if(e.greatEffectFrame>=70)e.greatEffectFrame=-1;}
    if(e.transition){
      const tr=e.transition;tr.counter++;
      if(tr.kind==='departure'&&tr.counter===11){
        phase(2,'exploring');e.mapActor=createMapActor(width);session.misc?.regenerateAssistants?.();
        for(const a of e.actors)if(validSlot(a)){
          R(50000,'explore-init-x');a.y=457-R(18,'explore-init-y');a.frame=R(memberWaitSpan,'explore-init-frame');a.x=-100;a.clip='waitL';
        }
      }
      if(tr.kind==='force'&&tr.counter===11){phase(0,'idle');session.misc?.clearExpeditionBlessing?.();e.specialActors=[];e.waitingInari=null;fixedActors(true);}
      if(tr.kind==='result'&&tr.counter===17){phase(0,'idle');session.misc?.clearExpeditionBlessing?.();e.specialActors=[];e.waitingInari=null;e.level=e.pendingLevel;fixedActors(true);refreshAreas();}
      if(tr.counter===(tr.kind==='result'?29:23))e.transition=null;
      return;
    }
    switch(e.topState){
      case 1:{
        const first=e.departureSerial!==e.serial;
        updateActors();
        if(first){departureInitial();departureLeaderPose();}
        if(e.frame===88)e.transition={kind:'departure',counter:1};
        break;
      }
      case 2:
        tickMapActor();
        // Off-screen regular actor counters loop without movement or draws in state2.
        tickOffscreenMembers();
        if(e.returnReady||e.remaining<=0)initReturn();
        break;
      case 3:
        updateActors();
        if(e.phase==='returning'){
          e.leader.x=(Math.round(e.leader.x*100)+Math.round(e.leader.vx*100))/100;
          e.leader.y=(Math.round(e.leader.y*100)+Math.round((e.leader.vy??0)*100))/100;
          if(Math.trunc(e.leader.x)>=Math.floor(width/2))settle();
        }
        else if(e.phase==='return-arrived'&&e.successCounter>0&&++e.successCounter>=6)phase(3,'success');
        break;
      case 4:if(!e.diaryPickup)updateActors();break;
      case 5:updateActors();break;
      case 6:{
        if(!e.levelNotice)updateActors();
        if(e.levelNotice){e.frame--;break;}
        const lo=e.level>1?tables.levels[e.level-2]?.[0]??0:0;
        const hi=tables.levels[e.level-1]?.[0]??0;
        const target=e.level>=tables.maxLevel?0:e.level<e.pendingLevel?100:hi>lo?Math.max(0,Math.min(100,Math.trunc((e.points-lo)*100/(hi-lo)))):100;
        if(e.frame<=20){const from=Math.trunc((e.gaugeStart??0)*100),angle=Math.trunc(e.frame*450/100);e.gaugeDisplay=Math.trunc(Math.fround(Math.fround(from)+Math.fround(Math.fround(Math.sin(angle*Math.PI/180))*Math.fround(target-from))))/100;}
        if(e.frame===21&&e.level<e.pendingLevel){
          const cap=tables.levels[e.level-1]?.[2]??2;e.level++;
          const newCap=tables.levels[e.level-1]?.[2]??2;
          if(newCap!==cap)e.costume=newCap;
          e.levelNotice={level:e.level,costume:newCap!==cap?newCap:null};e.gaugeStart=0;e.gaugeDisplay=0;
          if(e.level<tables.maxLevel||e.level<e.pendingLevel)e.frame=0;
          refreshAreas();
        }
        if(e.frame>90){enterDiary();refreshAreas();}
        break;
      }
      default:updateActors();
    }
  }
  session.registerUpdate('expedition',()=>{onUpdate();refreshPresentation();},20);
  function markReturnGuideSeen(){
    if(e.topState!==3||e.phase!=='return-arrived'||e.returnTutorialSeen)return fail('初回案内の表示条件が成立していません');
    e.returnTutorialSeen=true;refreshPresentation();return ok();
  }
  const actions={
    start:a=>start(a.areaId,a.mode),repeat:()=>e.returnTutorialSeen&&e.last?start(e.last.areaId,e.last.mode):fail('再探検の条件が成立していません'),markReturnGuideSeen,
    shorten:a=>shorten(a.mode),forceReturn,skipDeparture:departSkip,skipReturn,skipDiary,advance,claim,cycleCostume,lineup,
    return:()=>advance(),dismissMember:a=>removeMember(Number(a.id))?ok():fail('隊員を除外できません')
  };
  for(const [name,fn] of Object.entries(actions))session.registerAction(name,fn);
  function profileSettings(){
    return {
      level:e.level,points:e.points,maxLevel:tables.maxLevel??0,
      pointsMax:tables.maxLevel>1?tables.levels[tables.maxLevel-2][0]:0,
      levelThresholds:tables.levels.map(v=>v[0]),costume:e.costume,costumeCap:e.costumeCap,
      costumeCaps:tables.levels.map(v=>v[2]),remaining:Math.max(0,e.remaining),
      remainingMax:e.topState===2?EXPEDITION_HOURS[e.mode]*3600:0,
      memberIds:e.members.map(m=>m.id),maxMembers:tables.maxMembers??0,
      memberOptions:tables.members.map(m=>({...m})),expeditionIdle:e.topState===0&&!e.transition,
      expeditionActive:e.topState===2&&!e.transition&&!e.returnReady
    };
  }
  function planProfileEdit(patch){
    if(disabled)return fail('探検データが未読込です');
    const levelEdit='level'in patch||'points'in patch;
    const idleEdit=levelEdit||'costume'in patch||'members'in patch;
    if(idleEdit&&(e.topState!==0||e.transition))return fail('探検待機中のみ変更できます');
    const maxPoints=tables.maxLevel>1?tables.levels[tables.maxLevel-2][0]:0;
    let level=e.level,points=e.points,costume=e.costume,members=null;
    if('points'in patch){
      if(!finiteInt(patch.points)||patch.points<0||patch.points>maxPoints)return fail('探索Pが範囲外です');
      points=patch.points;level=levelFor(points,tables);
    }
    if('level'in patch){
      if(!finiteInt(patch.level)||patch.level<1||patch.level>tables.maxLevel)return fail('レベルが範囲外です');
      if('points'in patch&&level!==patch.level)return fail('探索Pとレベルが一致しません');
      if(!('points'in patch)&&level!==patch.level){level=patch.level;points=level===1?0:tables.levels[level-2][0];}
    }
    const costumeCap=tables.levels[level-1][2];
    if('costume'in patch){
      if(!finiteInt(patch.costume)||patch.costume<2||patch.costume>costumeCap)return fail('衣装がレベルによる解放範囲外です');
      costume=patch.costume;
    }else if(levelEdit&&(costume>costumeCap||costume<2))costume=costumeCap;
    if('members'in patch){
      if(!Array.isArray(patch.members)||patch.members.length>tables.maxMembers||new Set(patch.members).size!==patch.members.length||
        patch.members.some(id=>!finiteInt(id)||!tables.members.some(m=>m.id===id)))return fail('隊員ID、重複、人数を確認してください');
      members=patch.members.map(id=>tables.members.find(m=>m.id===id));
    }
    if('remaining'in patch){
      if(e.topState!==2||e.transition||e.returnReady||e.remaining<=0)return fail('探検中のみ残り時間を変更できます');
      if(!finiteInt(patch.remaining)||patch.remaining<0||patch.remaining>EXPEDITION_HOURS[e.mode]*3600)return fail('残り時間が探検コースの範囲外です');
    }
    return {ok:true,apply(){
      if(levelEdit){e.level=level;e.points=points;e.pendingLevel=level;e.levelBefore=level;e.pointsBefore=points;}
      if(idleEdit)e.costume=costume;
      if(members){e.members=members;fixedActors();e.lineup=false;}
      if('remaining'in patch){e.remaining=patch.remaining;e.returnReady=e.remaining===0;s.clock.baselines.expedition=s.clock.now;}
      refreshAreas();refreshPresentation();
    }};
  }
  const refreshProfilePresentation=()=>{refreshAreas();refreshPresentation();};
  const crewText={maxMembers:tables.maxMembers,rank:tables.messages[27]?.[0],countLabel:tables.messages[28]?.[0],countFormat:tables.messages[28]?.[1],
    first:tables.messages[25],transfer:tables.messages[31],full:tables.messages[32]};
  session.expedition={areas:refreshAreas,latchZonePresentation,removeMember,state:e,crewText,profileSettings,planProfileEdit,refreshProfilePresentation,start,shorten,forceReturn,advance,claim,skipReturn,skipDeparture:departSkip};
  if(!e.actors.length && !disabled)fixedActors();
  if(e.topState===2&&!e.mapActor)e.mapActor=createMapActor(width);
  return session.expedition;
}
