// 独立オフラインの神社・袋・オトート状態機械。JP16.1.1の解析根拠を使用。
// 固定版・導入済み原本の表だけを参照。外部サービスに接続しない。
// 原本で未確定の定数は明示入力のみに限定する。
import {OTOTO_RETURN_BODY_CLIPS,OTOTO_RETURN_BODY_FILES,campReturnBodySpans,advanceCampReturnBodyFrame} from './camp-return-motion.js';

export const CAMP_MISC_FILES = [
  'Data/jinja_saisen.csv','Data/jinja_saisen_exdrop.csv','res/jinja_level.csv',
  'Data/omikuji_reward.csv','res/omikuji_text.csv','res/omikuji_rewardtext.tsv',
  'Data/Adreward_table.csv','res/GatyaitemName.csv','Data/CastleCustomLimit.csv',
  'Data/CastleRecipeUnlockData.csv','Data/CastleRecipeUnlock.csv','Data/CastleMixRecipe.csv','res/CastleRecipeDescriptions.csv','res/localizable.tsv',
  ...Array.from({length:8}, (_,i)=>'Data/CastleRecipe_'+String(i).padStart(3,'0')+'.csv'),
  ...['Base','Deco'].flatMap(k=>Array.from({length:7},(_,i)=>'Data/'+k+'Recipe_'+String(i+1).padStart(3,'0')+'.csv'))
];
export const MATERIAL_IDS = [85,86,87,88,89,90,91,140,187,188,189,190,191,192,193,194];
const E = (reason,extra={})=>({ok:false,reason,error:reason,...extra});
const OK = (extra={})=>({ok:true,...extra});
const int = (v,d=0)=>Number.isSafeInteger(Number(v))?Number(v):d;
const nn = v=>Math.max(0,int(v));
const arr8 = ()=>Array(8).fill(0);
const clipEnd = grade=>({2:109,5:117}[grade]??89);
function csv(text,delimiter=',') {
  if(Array.isArray(text)) return text.map(row=>Array.isArray(row)?row.slice():String(row).split(delimiter));
  if(typeof text!=='string') return [];
  const out=[]; let row=[],field='',quoted=false;
  const s=text.replace(/^\uFEFF/,'');
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(c==='"' && (quoted||field==='')){
      if(quoted&&s[i+1]==='"'){field+='"';i++;}
      else quoted=!quoted;
    } else if(!quoted&&c===delimiter){row.push(field);field='';}
    else if(!quoted&&(c==='\r'||c==='\n')){
      if(c==='\r'&&s[i+1]==='\n')i++;
      row.push(field);if(row.some(v=>v!==''))out.push(row);row=[];field='';
    } else field+=c;
  }
  if(quoted) return [];
  row.push(field);if(row.some(v=>v!==''))out.push(row);
  return out;
}
function rows(data,path,delimiter=','){
  const v=data?.files?.[path]??data?.[path];
  return csv(v,delimiter);
}
function integerRow(r) {
  return r.map(v=>String(v).trim()===''?0:typeof v==='number'?v:Number(String(v).trim()));
}
const groups=(r,start,step,make)=>{
  const out=[];
  for(let j=start;j+step<=r.length;j+=step)out.push(make(r.slice(j,j+step)));
  return out;
};
const validNonnegative = n=>Number.isSafeInteger(n)&&n>=0;
export function parseMiscData(data={}) {
  const numeric=path=>rows(data,path).filter(r=>/^-?\d+$/.test(String(r[0]).trim())).map(integerRow);
  const offers=numeric('Data/jinja_saisen.csv').map((r,index)=>({index,cost:r[1],limit:r[2],
    choices:groups(r,3,3,([itemId,quantity,weight])=>({itemId,quantity,weight}))}));
  const levels=rows(data,'res/jinja_level.csv').map(r=>({required:int(r[0],-2),grade:int(r[1]),text:r.slice(2).join(',')}));
  const extra=numeric('Data/jinja_saisen_exdrop.csv').map(([index,mode,threshold,itemId])=>({index,mode,threshold,itemId}));
  const fortune=numeric('Data/omikuji_reward.csv').map(([rank,inari,large,item,itemId,quantity])=>({rank,weights:[inari,large,item],itemId,quantity}));
  const fortuneText=rows(data,'res/omikuji_text.csv').map(r=>({rank:int(r[0],-1),category:int(r[1],-1),text:r.slice(2).join(',')}));
  const blessingText=rows(data,'res/omikuji_rewardtext.tsv','\t').map(r=>({id:int(r[0],-1),text:r.slice(1).join('\t')}));
  const itemNames=rows(data,'res/GatyaitemName.csv').map(r=>r[0]);
  const descriptions=Object.fromEntries(rows(data,'res/CastleRecipeDescriptions.csv').filter(r=>/^\d+$/.test(String(r[0]))).map(r=>[int(r[0]),r]));
  const localizable=Object.fromEntries(rows(data,'res/localizable.tsv','\t').map(r=>[r[0],r[1]??'']));
  const mixDescription=localizable.Castle_mixitem00??'';
  const bags=numeric('Data/Adreward_table.csv').map(([large,rank,condition,...r])=>({large,rank,condition,
    choices:groups(r,0,2,([itemId,weight])=>({itemId,quantity:1,weight}))}));
  const unlock=numeric('Data/CastleRecipeUnlockData.csv').map(([id,recipe,devLv,stage,userRank,attackLevel,chargeLevel])=>({
    id,recipe,devLv,stage,userRank,attackLevel,chargeLevel}));
  const limits=numeric('Data/CastleRecipeUnlock.csv').map(([id,part,development,upgrade,cap])=>({id,part,development,upgrade,cap}));
  const mixtures=numeric('Data/CastleMixRecipe.csv').map(([id,hours,assistants,source,quantity])=>({
    id,hours,assistants,materials:[{itemId:source,quantity}],targetItemId:id}));
  const recipes={};
  for(let part=0;part<3;part++)for(let id=part===0?0:1;id<8;id++){
    const prefix=['Castle','Base','Deco'][part];
    const path='Data/'+prefix+'Recipe_'+String(id).padStart(3,'0')+'.csv';
    recipes[part+':'+id]=numeric(path).map(r=>({hours:r[0],assistants:r[1],
      materials:MATERIAL_IDS.map((itemId,j)=>({itemId,quantity:r[j+2]??0}))}));
  }
  const assistantCap=numeric('Data/CastleCustomLimit.csv')[0]?.[0]??null;
  const validChoices=choices=>choices?.length>0&&choices.every(c=>validNonnegative(c.itemId)&&validNonnegative(c.quantity)&&validNonnegative(c.weight))
    &&choices.reduce((s,c)=>s+c.weight,0)===10000;
  return {offers,levels,extra,fortune,fortuneText,blessingText,itemNames,descriptions,mixDescription,localizable,bags,unlock,limits,mixtures,recipes,assistantCap,
    valid:{offers:offers.length===4&&offers.every(o=>validNonnegative(o.cost)&&o.limit>0&&validChoices(o.choices)),
      levels:levels.length===70&&levels.slice(0,-1).every(r=>r.required>0&&r.grade>=1&&r.grade<=8)&&levels.at(-1)?.required===-1,
      fortune:fortune.length===6&&fortune.every(f=>f.weights.every(validNonnegative)&&f.weights.reduce((a,b)=>a+b,0)<=10000)&&fortuneText.length===180&&blessingText.length===4,
      bags:bags.length===3&&bags.every(b=>validChoices(b.choices)),
      recipes:Object.values(recipes).every((r,i)=>r.length===(i<8?32:20)&&r.every(x=>x.hours>0&&validNonnegative(x.assistants)&&x.materials.every(m=>validNonnegative(m.quantity)))),
      mixtures:mixtures.length===8&&mixtures.every(x=>x.hours>0&&validNonnegative(x.assistants)&&x.materials.every(m=>validNonnegative(m.quantity))),
      unlock:unlock.length===16&&limits.length===52&&assistantCap===5}};
}
export function weightedChoice(choices,draw) {
  if(!validNonnegative(draw))throw new RangeError('draw');
  let balance=draw;
  for(const c of choices){if(balance<c.weight)return c;balance-=c.weight;}
  return null;
}
export function shrineLevel(levels,amount) {
  let left=nn(amount);
  for(let i=0;i<levels.length;i++){
    const r=levels[i];
    if(r.required===-1)return {level:i+1,grade:r.grade,gauge:100,max:true,text:r.text};
    if(r.required<=0)return null;
    if(left<r.required){
      const gauge=Math.trunc(Math.fround(Math.fround(Math.fround(left)/Math.fround(r.required))*Math.fround(100)));
      return {level:i+1,grade:r.grade,gauge,max:false,text:r.text};
    }
    left-=r.required;
  }
  return null;
}
export function timeLabel(remaining) {
  let n=Math.max(0,Math.trunc(Number(remaining)||0));
  const h=Math.floor(n/3600);n%=3600;
  return [h,Math.floor(n/60),n%60].map(x=>String(x).padStart(2,'0')).join(':');
}
function seedState(old={}) {
  const shrine={visible:false,remaining:0,returnRemaining:0,counts:[0,0,0,0],
    fortuneAvailable:false,cumulativeXp:0,level:1,grade:1,gauge:0,state:0,frame:0,selector:0,
    modal:null,result:null,fortune:null,particle:null,pending:0,inariStatus:0,depart:false,
    returnCounter:0,extraCounts:{},levelTarget:null,levelCounter:0,priorGauge:0,bubbleFrame:0,
    ...old.shrine};
  if(!shrine.visible||![1,5].includes(shrine.state)){shrine.particle=null;shrine._particleSeed=null;}
  const bag={pending:0,remaining:0,visible:false,type:0,x:120,y:485,frame:0,result:null,
    modal:null,removing:false,removeCounter:0,openCounter:0,tableIndex:-1,pageOffset:0,scrollOffset:null,...old.bag};
  const ototo={state:10,frame:0,transition:0,cancelTransition:0,finishTransition:0,remaining:0,completionPending:false,
    job:null,development:[3,0,0,0,0,0,0,0],upgrade:arr8(),base:arr8(),deco:arr8(),
    equipment:[0,0,0],equipPart:0,equipOffset:0,materialMode:0,modal:null,selected:{id:0,part:0,mix:false},assistants:[],
    leader:null,completion:null,completionTapCounter:0,actorCount:null,...old.ototo};
  return {shrine,bag,ototo};
}
export function attachMisc(session,data={},config={}) {
  if(session.misc)return session.misc;
  const t=parseMiscData(data);
  const returnBodySpans=campReturnBodySpans(data,OTOTO_RETURN_BODY_CLIPS,OTOTO_RETURN_BODY_FILES);
  const assistantHappySpan=campReturnBodySpans(data,['happy'],['ImageData/castleCustom_researcher_happy.maanim']).happy;
  const state=session.state;
  const misc=state.misc=seedState(state.misc);
  const {shrine:s,bag:b,ototo:o}=misc;
  const width=()=>Math.max(240,int(config.width??state.width,960));
  const waitingOtotoLeader=()=>({x:width()+Math.floor(width()/2),y:460,clip:'waitR',frame:0,bubbleFrame:0,mode:0,vx:0,vy:0});
  // v7 already-saved cancelled jobs could leave the idle captain outside the room.
  // Heal only that pose; assistants, inventory and the RNG remain untouched.
  if(o.state===10&&!o.job&&!o.completion&&!o.transition&&(!o.cancelTransition||o.cancelTransition>=11&&o.cancelTransition<23)&&!o.finishTransition&&o.leader&&
    (o.leader.clip==='waitL_open'||o.leader.x>=2*width()))o.leader=waitingOtotoLeader();
  const count=id=>session.count(id);
  const consume=(id,n)=>session.consume(id,n);
  const gain=(id,n)=>session.gain(id,n);
  const R=(n,label)=>session.R(n,'misc.'+label);
  const log=(label,detail)=>session.record?.('misc',label,detail);
  const baseline=state.clock.baselines;
  const now=()=>state.clock.now;
  const scope='offline-candidate';
  // 未確認の来訪条件や原本不足は明示し、プレビュー値を原本確定値にしない。
  const cleared=code=>{
    const ids=config.clearedStages??state.clearedStages;
    return Array.isArray(ids)&&ids.includes(code);
  };
  const rank=()=>nn(state.userRank);
  const levelStat=name=>nn(config[name]??state[name]);
  const unlocked=()=>{
    if(config.ototoUnlocked===true)return true;
    return cleared(300047);
  };
  const readyShrine=()=>s.visible&&s.remaining>0&&!s.depart&&s.state===0&&(!s.modal||s.modal==='menu');
  function offerOptions(){
    if(!t.valid.offers||!t.valid.levels)return [];
    return t.offers.map(o=>{
      const used=nn(s.counts[o.index]);
      const extraUnknown=t.extra.some(e=>e.index===o.index&&e.threshold>0)&&!Object.hasOwn(s.extraCounts,String(o.index))&&!Number.isSafeInteger(config.exdropInitialCount);
      let reason= !readyShrine()?'not-visible':used>=o.limit?'visit-limit':count(6)<o.cost?'xp-shortage':null;
      return {...o,count:used,enabled:!reason,reason,executionBlocked:extraUnknown?'exdrop-counter-unverified':null};
    });
  }
  function visit(a){
    if(!t.valid.levels)return E('shrine-data-missing');
    if(!a.eligible)return E('offline-eligibility-not-provided');
    if(s.visible||s.returnRemaining>0||s.returnCounter>0)return E('visit-not-ready');
    const tz=Number(config.timezoneOffsetSeconds??a.timezoneOffsetSeconds);
    if(!Number.isSafeInteger(tz))return E('timezone-offset-required');
    const seconds=((Math.trunc(now())%86400)+86400)%86400;
    const rem=86400-seconds+tz;
    if(rem<=0)return E('visit-clock-boundary-unverified');
    const later=rem+172800+86400*R(3,'shrine.visit.delay');
    Object.assign(s,{visible:true,remaining:rem,returnRemaining:later,counts:[0,0,0,0],fortuneAvailable:true,
      depart:false,state:0,frame:0,bubbleFrame:0,selector:0,returnCounter:0,pending:0,modal:null});
    baseline['shrine.visible']=now();baseline['shrine.return']=now();
    const lv=shrineLevel(t.levels,s.cumulativeXp);
    if(lv){Object.assign(s,lv);s.priorGauge=s.gauge;}
    log('shrine.visit',{remaining:rem,returnRemaining:later});
    return OK();
  }
  function offer(index){
    const op=offerOptions().find(v=>v.index===index);
    if(!op)return E('shrine-data-missing');
    if(!op.enabled)return E(op.reason);
    if(s.modal!=='menu')return E('shrine-menu-closed');
    // 追加報酬カウンタの永続化寿命は未証明。初期値は明示した仮想条件のみ。
    const extras=t.extra.filter(e=>e.index===index&&e.threshold>0);
    const counterMissing=extras.some(x=>!Object.hasOwn(s.extraCounts,String(index)));
    if(counterMissing&&!Number.isSafeInteger(config.exdropInitialCount))return E('exdrop-counter-unverified');
    if(extras.length>1)return E('exdrop-multiple-unverified');
    const nextCount=(counterMissing?config.exdropInitialCount:nn(s.extraCounts[index]))+1;
    const picked=weightedChoice(op.choices,R(10000,'shrine.offer'));
    if(!picked)return E('table-invalid');
    let selected={itemId:picked.itemId,quantity:picked.quantity};
    if(extras.length){
      s.extraCounts[index]=nextCount;
      const candidates=extras.filter(e=>e.mode===1?nextCount===e.threshold:nextCount%e.threshold===0);
      // 008e5b6c calls bounded RNG even for a one-element candidate list.
      // JP16.1.1 has one extra rule; multiple-rule priority not proven.
      const replacement=candidates.length===1?candidates[R(1,'shrine.offer.extra')]:null;
      if(replacement)selected={itemId:replacement.itemId,quantity:1};
    }
    consume(6,op.cost);gain(selected.itemId,selected.quantity);s.counts[index]++;
    const nextXp=Math.min(Number.MAX_SAFE_INTEGER,s.cumulativeXp+op.cost);
    s.cumulativeXp=nextXp;
    s.levelTarget=shrineLevel(t.levels,nextXp);
    s.levelCounter=0;s.result=selected;s.modal=null;s.state=1;s.selector=1;s.frame=0;s.particle=null;
    s._particleSeed=[selected.itemId,selected.quantity];s.fortune=null;
    log('shrine.offer',{index,result:selected,exdropCounterSynthetic:counterMissing});
    return OK({result:selected});
  }
  const fortuneOrderReady=()=>{
    const order=config.fortuneCategoryOrder;
    return Array.isArray(order)&&order.length===10&&new Set(order).size===10&&
      order.every(x=>Number.isInteger(x)&&x>=0&&x<10)&&order[8]===8&&order[9]===9;
  };
  function fortune(){
    if(!t.valid.fortune)return E('fortune-data-missing');
    if(!readyShrine()||s.modal!=='menu'||!s.fortuneAvailable||count(6)<5)return E('fortune-unavailable');
    const order=config.fortuneCategoryOrder;
    if(!fortuneOrderReady())return E('fortune-category-order-unverified');
    const fortuneRank=R(6,'fortune.rank');const available=order.slice();
    const categories=[10,9,8].map(n=>available.splice(R(n,'fortune.category'),1)[0]);
    const variants=categories.map(()=>R(3,'fortune.variant'));
    const texts=categories.map((cat,i)=>t.fortuneText.filter(row=>row.rank===fortuneRank&&row.category===cat)[variants[i]]?.text??null);
    const row=t.fortune.find(f=>f.rank===fortuneRank);
    // 008e8d28: 特殊コラボ隊員の有無で臨時隊員候補のみ抑制、UR1600で大袋候補。
    // 待機中のいなり/大袋化がどちらか存在するなら全候補をゼロ（再正規化しない）。
    const enabled=[!Boolean(state.expedition?.specialMembers?.collabo),rank()>=1600,true];
    let weights=row.weights.map((w,i)=>enabled[i]&&config.fortuneEligibility?.[i]!==false?w:0);
    if(s.inariStatus||b.pending)weights=weights.map(()=>0);
    const target=weightedChoice(weights.map((weight,i)=>({i,weight})),R(10000,'fortune.blessing'));
    let blessing=2,reward=null;
    if(target?.i===0){s.inariStatus=1;blessing=0;}
    else if(target?.i===1){b.pending=1;blessing=1;}
    else if(target?.i===2){gain(row.itemId,row.quantity);reward={itemId:row.itemId,quantity:row.quantity};blessing=3;}
    R(1,'fortune.text');
    consume(6,5);
    s.fortuneAvailable=false;s.fortune={rank:fortuneRank,categories,variants,texts,blessing,reward,
      text:t.blessingText.find(row=>row.id===blessing)?.text??''};
    s.result=null;s.state=5;s.selector=1;s.frame=0;s.modal=null;s.particle=null;s._particleSeed=null;
    return OK({fortune:s.fortune});
  }
  function beginReturn(){
    if(s.state===4||!s.visible)return;
    s.state=4;s.selector=0;s.frame=0;s.returnCounter=0;s.modal=null;s.depart=true;s.pending=0;
  }
  function tickShrine(){
    if(!s.visible){
      if(s.returnCounter>0&&s.returnCounter<23)s.returnCounter++;
      if(s.returnCounter===23&&s.modal==null)s.modal='depart';
      return;
    }
    // 008ea1f0の補助カウンタは本体と別。huki001_omikuzi末尾F=40。
    s.bubbleFrame=(nn(s.bubbleFrame)+1)%40;
    s.frame++;
    if(s.state===0){
      if(s.pending>0&&++s.pending>5){s.pending=0;s.modal='menu';}
      if(s.remaining<=0&&!s.modal)beginReturn();
      return;
    }
    if(s.state===1||s.state===5){
      // 008ea1f0: clip終了時点ではstateを保ったままselectorを0にし、
      // コールバックで次の状態へ。結果再描画で新規抽選を発生させない。
      if(s.selector===1&&s.frame>=clipEnd(s.grade)) {
        s.frame=0;s.selector=0;s.modal=s.fortune?'fortune-result':'result';
      }
      return;
    }
    if(s.state===2){
      if(s.modal)return;
      const target=s.levelTarget;
      if(!target){s.state=0;return;}
      // 008ea1f0: clip2の終了境界31で初めてレベルアップ通知。
      // アニメーション中はゲージカウンタを進めない。
      if(s.selector===2){
        if(s.frame>=31){s.frame=0;s.selector=0;s.modal='levelup';}
        return;
      }
      const c=s.levelCounter++;
      const dest=target.level>s.level?100:target.gauge;
      if(c<20){
        const angle=Math.trunc((c+1)*450/100);
        const factor=Math.fround(Math.sin(Math.fround(angle*Math.PI/180)));
        s.gauge=Math.trunc(Math.fround(Math.fround(s._startGauge??0)+Math.fround(Math.fround(dest-(s._startGauge??0))*factor)));
        if(c===19)s._commitGauge=dest;
      } else if(c===20){
        s.gauge=dest;s.priorGauge=dest;
        if(target.level>s.level){
          s.level++;s.gauge=0;s.priorGauge=0;s.selector=2;s.frame=0;
          s._startGauge=0;
          // 次レベルの補間が必要なときだけ再始動。最終値0なら21から待機する。
          if(target.level>s.level||target.gauge!==0)s.levelCounter=0;
        }
      } else if(c>=88){
        const changed=target.grade!==s.grade;
        s.level=target.level;s.gauge=target.gauge;s.priorGauge=target.gauge;s.max=target.max;
        s.text=target.text;s.levelTarget=null;s.state=0;s.selector=0;s.frame=0;s.levelCounter=0;
        // モデル段階が変わった場合は旧モデルで帰宅。次回来訪時のみ新モデルを読む。
        if(changed)beginReturn();
      }
      return;
    }
    if(s.state===4&&++s.returnCounter===11){s.visible=false;s.selector=0;s.frame=0;}
  }
  function ackShrine(){
    const modal=s.modal;
    if(!modal)return E('shrine-modal-closed');
    s.modal=null;
    if(modal==='result'&&s.levelTarget){
      s.state=2;s.levelCounter=0;s._startGauge=s.priorGauge=s.gauge;s.frame=0;s.selector=0;
    } else if(modal==='fortune-result'){
      s.state=0;s.selector=0;s.frame=0;
      if(s.fortune?.blessing===3&&s.fortune.reward){s.result=s.fortune.reward;s.modal='fortune-reward';}
    } else if(modal==='fortune-reward'){
      s.result=null;s.state=0;
    }
    if(modal==='depart'){s.returnCounter=0;s.depart=false;s.state=0;}
    if(![1,5].includes(s.state)){s.particle=null;s._particleSeed=null;}
    return OK();
  }
  function drawShrine(){
    if(!s.visible||!(s.state===1||s.state===5)){s.particle=null;s._particleSeed=null;return;}
    if(s.state===5&&s.selector===1&&s.frame===49)s._particleSeed=[0,0];
    if((s.frame>48||s.selector===0)&&s._particleSeed){
      const [itemId,quantity]=s._particleSeed;s._particleSeed=null;
      const velocity=2+4*R(4,'shrine.particle.velocity1')+3*R(4,'shrine.particle.velocity2');
      const angle=106-R(16,'shrine.particle.angle');
      const x=Math.trunc(width()/2)-316;
      s.particle={itemId,quantity,fortune:s.state===5,velocity,angle,age:0,startX:x,baseH:110,x,y:297,cooldown:0};
    }
    const p=s.particle;
    if(!p)return;
    if(p.cooldown-->=1)return;
    // 008eb5ac: raw baseX, height offset initialized110, top-left sprite.
    // Render angle functions are float32, and coordinate storage truncates signed int.
    const radians=p.angle*Math.PI/180,f=Math.fround;
    const cos=f(Math.cos(radians)),sin=f(Math.sin(radians)),v=f(p.velocity),a=f(p.age);
    let h=p.velocity===0?0:Math.trunc(f(f(f(p.baseH??110)+f(f(a*sin)*v))+f(f(a*a)*-3)));
    p.x=Math.trunc(f(f(p.startX)+f(a*-f(cos*v))));p.age++;
    if(h<0){h=0;p.age=0;p.startX=p.x;p.baseH=0;p.velocity=Math.trunc(p.velocity*80/100);}
    p.y=417-h-10;
  }
  function enterCampWaiting(){if(s.inariStatus===1)s.inariStatus=2;return s.inariStatus;}
  function beginExpedition(hasSpecialMember=false){
    enterCampWaiting();
    if(s.inariStatus===2)s.inariStatus=hasSpecialMember?5:3;
    return s.inariStatus;
  }
  function returnExpedition(){
    if(s.inariStatus===3)s.inariStatus=4;
    if(s.inariStatus===5)s.inariStatus=6;
    return {inariStatus:s.inariStatus,multiplier:(s.inariStatus===4||s.inariStatus===6)?config.inariMultiplier??null:null};
  }
  function clearExpeditionBlessing(){if([3,4,5,6].includes(s.inariStatus))s.inariStatus=0;}
  function bagSpawn(a){
    if(!t.valid.bags)return E('bag-data-missing');
    if(!a.eligible||b.visible||b.removing||b.modal)return E('bag-unavailable');
    // 原本の外部条件はオフライン用に明示入力する。
    const cond=int(a.condition,-1);
    if(cond<0)return E('bag-condition-unverified');
    // 006f49b8: a pending blessing automatically converts the next
    // eligible spawn to a large bag; no separate user-selected flag required.
    const large=a.large===true||b.pending===1||b.pending===2;
    const eligible=t.bags.filter(row=>Boolean(row.large)===large&&row.rank<=rank()&&row.condition===cond);
    if(eligible.length!==1)return E('bag-condition-not-matched');
    const row=eligible[0];
    if(large&&b.pending!==2){b.pending=2;b.remaining=172800;baseline['bag.expiry']=now();}
    b.tableIndex=t.bags.indexOf(row);
    b.type=row.large?2:row.choices.some(c=>c.itemId!==22)?1:0;
    b.x=R(Math.max(0,width()-240),'bag.spawn.x')+120;
    Object.assign(b,{y:485,visible:true,frame:0,modal:null,result:null,removing:false,removeCounter:0,openCounter:0,pageOffset:0,scrollOffset:null});
    return OK();
  }
  function bagRoll(){
    if(!b.visible||b.removing||b.result||b.modal!=='confirm')return E('bag-not-ready');
    const row=t.bags[b.tableIndex];
    if(!row)return E('bag-data-missing');
    const chosen=weightedChoice(row.choices,R(10000,'bag.demo'));
    if(!chosen)return E('bag-table-invalid');
    b.result={itemId:chosen.itemId,quantity:1};b.modal='result';
    // 報酬は架空のKBCS内ローカル在庫にだけ反映する。
    gain(chosen.itemId,1);b.removing=true;b.removeCounter=1;b.frame=0;
    if(b.pending===2){b.pending=0;b.remaining=0;}
    return OK({result:b.result});
  }
  function tickBag(){
    if(!b.visible)return;
    b.frame=b.removing?b.frame+1:(b.frame+1)%200;
    if(b.openCounter>0&&++b.openCounter>=6){b.openCounter=0;b.modal='confirm';}
    if(b.removing&&++b.removeCounter>=47){
      b.removing=false;b.removeCounter=0;b.visible=b.pending===2;b.frame=9;
    }
  }
  function condition(id){
    const rule=t.unlock.find(x=>x.id===id);
    if(!rule)return false;
    return (rule.recipe<0||nn(o.development[rule.recipe])>=rule.devLv)&&
      (rule.stage<0||cleared(rule.stage))&&
      (rule.userRank<0||rank()>=rule.userRank)&&
      (rule.attackLevel<0||levelStat('attackLevel')>=rule.attackLevel)&&
      (rule.chargeLevel<0||levelStat('chargeLevel')>=rule.chargeLevel);
  }
  function recipe(sel=o.selected){
    if(!sel||!t.valid.unlock)return null;
    if(sel.mix){
      const rawId=int(sel.id,-1);const m=t.mixtures.find(x=>x.id===(rawId>=0&&rawId<8?187+rawId:rawId));
      if(!m||!t.valid.mixtures)return null;
      return {...m,mix:true,part:0,recipeIndex:0,cap:9999,level:count(m.targetItemId),
        unlocked:unlocked()&&condition(8),reason:null,
        materials:m.materials.map(x=>({...x,have:count(x.itemId)}))};
    }
    const id=int(sel.id,-1),part=int(sel.part,-1);
    if(![0,1,2].includes(part)||id<0||id>7||!t.valid.recipes)return null;
    const D=nn(o.development[id]),U=nn(o.upgrade[id]);
    const level=part===0?U+1:nn((part===1?o.base:o.deco)[id]);
    const recipeIndex=part===0?D+U:level;
    const caps=t.limits.filter(x=>x.id===id&&x.part===part).sort((a,b)=>a.cap-b.cap);
    if(!caps.length)return null;
    const capRule=caps.find(x=>level<x.cap)??caps.at(-1);
    const max=caps.at(-1).cap;
    const capReached=level>=max;
    const inDevelopment=part===0?D<3:level===0;
    const permission=inDevelopment?condition(capRule.development):
      (part===0&&D>0&&U<9)||condition(capRule.upgrade);
    const row=t.recipes[part+':'+id]?.[recipeIndex];
    if(!row&&!capReached)return null;
    const reason=capReached?'level-cap':!unlocked()||!permission?'locked':null;
    return {id,part,mix:false,recipeIndex,hours:row?.hours??0,assistants:row?.assistants??0,
      materials:(row?.materials??[]).map(x=>({...x,have:count(x.itemId)})),cap:max,level,
      development:D,unlocked:!reason,reason};
  }
  function recipeDescription(sel=o.selected){
    if(sel?.mix)return t.mixDescription;
    const id=int(sel?.id,-1),part=int(sel?.part,-1);
    const row=t.descriptions[id];
    if(!row||![0,1,2].includes(part))return '';
    // 0064016c: column0 key, column1 title; column2 onward vector.
    // 主砲開発は土台→装飾→主砲の3段階。別部位は改造→強化。
    let column;
    if(part===0)column=id===0?5:2+Math.min(3,nn(o.development[id]));
    else if(part===1)column=nn(o.base[id])===0?10:12;
    else column=nn(o.deco[id])===0?11:13;
    return row[column]??'';
  }
  function checkRecipe(sel=o.selected){
    const rec=recipe(sel);
    if(!rec)return E('recipe-data-missing');
    if(o.job||o.completionPending||o.state!==10||o.transition||o.cancelTransition||o.finishTransition)return E('job-active',{recipe:rec});
    if(!rec.unlocked)return E(rec.reason??'locked',{recipe:rec});
    if(!rec.mix&&rec.part===0&&rec.development<3&&
      !['attackLevel','rangeLevel','chargeLevel'].every(name=>levelStat(name)>=10))
      return E('cannon-level-prerequisite',{recipe:rec});
    if(rec.assistants>count(92))return E('assistant-shortage',{recipe:rec});
    if(rec.materials.some(x=>x.quantity>x.have))return E('material-shortage',{recipe:rec});
    return OK({recipe:rec});
  }
  function makeAssistant(mode=0,physicalIndex=0){
    const W=width(),r=R(50000,'ototo.assistant.x'),q=R(18,'ototo.assistant.y');
    let x=((W+Math.floor(W/2))*100+25000-r)/100,y=458-q;
    if(mode===1){x=-100;y=461;}
    if(mode===2){x=W+Math.floor(W/2)-360;y=461;}
    // 0063da90: 通常selector7 waitL、初期frameはclip span(45)。
    // 登場時も元のframeを初期値として保持する。
    return {x,y,frame:45,clip:mode?'runR':'waitL',mode,delay:0,physicalIndex,velocity:0,startRun:false};
  }
  function regenerateAssistants(mode=0){
    const n=Math.min(count(92),t.assistantCap??5);
    const physical=Array.from({length:n},(_,i)=>makeAssistant(0,i));
    // 0063ea28: generate all n first (RNG unchanged), remove the first,
    // append the transferring actor, then assign its original physical order.
    if(mode===2&&n){physical.shift();physical.push(makeAssistant(mode,n-1));}
    else if(mode===1)physical.push(makeAssistant(mode,n));
    physical.forEach((a,i)=>{a.physicalIndex=i;});
    o.assistants=physical.sort((a,b)=>a.y-b.y||a.physicalIndex-b.physicalIndex);
    o.actorCount=n;
  }
  function jobPresentation(job){
    const development=nn(o.development[job.id]);
    const level=job.mix?count(job.targetItemId):job.part===0?nn(o.upgrade[job.id])+1:nn((job.part===1?o.base:o.deco)[job.id]);
    const kind=job.mix?'mix':job.part===0&&development<3?'develop':job.part!==0&&level===0?'remodel':'upgrade';
    const displayPart=kind==='develop'?([1,2,0][development]??0):job.part;
    return {kind,displayPart,development,oldLevel:kind==='develop'?development:level};
  }
  function startJob(sel){
    const checked=checkRecipe(sel);
    if(!checked.ok)return checked;
    const r=checked.recipe;
    for(const item of r.materials)if(item.quantity>0)consume(item.itemId,item.quantity);
    if(r.assistants)consume(92,r.assistants);
    o.job={id:r.id,part:r.part,mix:r.mix,recipeIndex:r.recipeIndex,cap:r.cap,
      targetItemId:r.targetItemId??null,assistantCost:r.assistants,hours:r.hours};
    Object.assign(o.job,jobPresentation(o.job));
    o.remaining=r.hours*3600;o.completionPending=false;o.state=11;o.frame=0;o.transition=0;
    o.modal=null;o.completion=null;o.completionTapCounter=0;baseline['ototo']=now();
    // 初回更新に助手の開始演出待機時間を割り当てる。
    return OK({job:o.job});
  }
  function enterComplete(){
    if(o.state===13)return;
    // The departure wipe belongs to the shared scene and keeps ticking to 23.
    // When its midpoint enters state12 with an expired timer, state13 must not clear it.
    o.state=13;o.frame=0;o.leader={x:2*width()+100,y:460,clip:'runL',frame:0,mode:3};
    o.modal=null;o.completionTapCounter=0;
  }
  function arriveCompletion(){
    if(!o.completionPending||!o.job||o.state!==13)return E('no-completion-pending');
    const job=o.job;
    // Reconstruct legacy in-flight job metadata before mutating progression.
    Object.assign(job,jobPresentation(job));
    o.completionPending=false;
    if(job.mix)gain(job.targetItemId,1);
    else if(job.part===0){
      if(o.development[job.id]<3)o.development[job.id]++;
      else o.upgrade[job.id]=Math.min(job.cap-1,o.upgrade[job.id]+1);
    } else {
      const levels=job.part===1?o.base:o.deco;
      levels[job.id]=Math.min(job.cap,levels[job.id]+1);
    }
    job.newLevel=job.kind==='mix'?count(job.targetItemId):job.kind==='develop'?o.development[job.id]:job.part===0?nn(o.upgrade[job.id])+1:nn((job.part===1?o.base:o.deco)[job.id]);
    o.completion=job;o.job=null;o.remaining=0;
    o.leader={x:width()+Math.floor(width()/2),y:460,clip:'happy',frame:0,bubbleFrame:0,mode:2};
    o.modal=null;o.completionTapCounter=0;log('ototo.complete',job);
    return OK({job});
  }
  // 00651104: 工事完了表示は到達時の資源確定とは別。
  // 完了吹き出しを押し、初期1から6まで進んで説明modalを表示する。
  function tapCompletion(){
    if(o.state!==13||o.job||!o.completion||o.modal||o.completionTapCounter||o.transition||o.finishTransition)return E('completion-not-ready');
    o.completionTapCounter=1;
    return OK();
  }
  function cancelJob(){
    if(!o.job||o.completionPending||o.transition||o.cancelTransition||o.state!==12)return E('job-not-cancellable');
    // Through F10 the native wipe still draws the cancelled job on the old side.
    // Keep presentation data only: no job exists to grant or advance anymore.
    const {id,part,mix,kind,displayPart,development,oldLevel,newLevel,hours}=o.job;
    o.cancelJobVisual={id,part,mix,kind,displayPart,development,oldLevel,newLevel,hours};
    o.cancelTransition=1;o.remaining=0;o.completionPending=false;o.job=null;o.modal=null;
    baseline['ototo']=now();
    return OK();
  }
  function shortenJob(itemId){
    if(!o.job||o.completionPending||o.transition||o.cancelTransition||o.remaining<=0||o.state!==12)return E('job-not-active');
    if(![55,56,57].includes(itemId)||count(itemId)<1)return E('vitamin-unavailable');
    consume(itemId,1);o.remaining-=[1,3,6][itemId-55]*3600;
    if(o.remaining<=0)o.completionPending=true;
    return OK({remaining:o.remaining});
  }
  function tickOtotoActors(skipLeader=false){
    if(!skipLeader){
      if(!o.leader)o.leader=waitingOtotoLeader();
      if(o.state===13&&returnBodySpans[o.leader.clip])o.leader.frame=advanceCampReturnBodyFrame(o.leader.frame,returnBodySpans[o.leader.clip]);
      else o.leader.frame++;
      // DAT_002c5100 JP16.1.1 = fixed-point (-1000,0): move once per leader update.
      if(o.state===13&&o.job&&o.leader.mode===3)o.leader.x-=10;
      // JP16.1.1 DAT_002c5108 = (+1000,0); first runR update advances from the start next tick.
      else if(o.state===11&&o.leader.clip==='runR')o.leader.x+=10;
      // 0063d220: independent hammer bubble counter, state10 outside selection
      // or state13 selector2 completion. Both original clips have span40.
      if((o.state===10&&!o.modal)||(o.state===13&&o.leader.mode===2)){
        o.leader.bubbleFrame=((o.leader.bubbleFrame??0)+1)%40;
      }
    }
    // 00651104 L168-184: 描画順を逆に助手を更新。物理Indexは別に保存。
    // 0063e0f4 L124-146: 出発遅延が1以下ならR(24)を毎回引き、走行する。
    const assistantsByY=o.assistants.slice().sort((a,b)=>a.y-b.y||(a.physicalIndex??0)-(b.physicalIndex??0));
    for(const actor of assistantsByY.reverse()){
      if(o.state===10&&actor.mode===2){
        // 0063e0f4: run at 10px per update, then selector2 and frame0 raw
        // at W+C-180. The happy timer only reaches 120 on the Ototo side.
        if(actor.clip==='runR'){
          const target=width()+Math.floor(width()/2)-180;
          actor.x=Math.min(target,actor.x+10);actor.frame++;
          if(actor.x>=target){actor.clip='happy';actor.frame=0;}
        }else if(actor.clip==='happy'){
          if(onOtoto()){actor.frame++;if(actor.frame>=120)actor.mode=0;}
          else if(assistantHappySpan>0)actor.frame=(actor.frame+1)%assistantHappySpan;
        }
      }else if(o.state===11&&(actor.delay>0||actor.startRun)){
        const delay=actor.delay;actor.delay=Math.max(0,delay-1);
        if(delay<2){actor.velocity=(860+10*R(24,'ototo.start.assistantVelocity'))/100;actor.clip='runR';actor.startRun=true;}
        actor.x=Math.round((actor.x+(actor.velocity??0))*100)/100;
        const span=actor.clip==='runR'?12:45;
        actor.frame=actor.frame+1<span?actor.frame+1:0;
      }else actor.frame++;
    }
  }
  function enterOtotoWaiting(){
    // 006b5fec midpoints (cancel F11, completed F17) both call state10 006507c8.
    o.state=10;o.frame=0;o.leader=waitingOtotoLeader();regenerateAssistants();
  }
  function tickOtoto(){
    if(o.finishTransition){
      if(++o.finishTransition===17){
        o.completion=null;o.completionTapCounter=0;enterOtotoWaiting();
      }
      if(o.finishTransition>=29)o.finishTransition=0;
      return;
    }
    // 00651104 returns after equipment screen input; timers are independent.
    if(o.modal==='equipment')return;
    if(o.cancelTransition){
      if(++o.cancelTransition===11){delete o.cancelJobVisual;enterOtotoWaiting();}
      if(o.cancelTransition>=23)o.cancelTransition=0;
      return;
    }
    tickOtotoActors();
    const transitioning=o.transition>0;
    if(o.state===11){
      if(o.frame===0&&o.job){
        const physical=o.assistants.slice().sort((a,b)=>(a.physicalIndex??0)-(b.physicalIndex??0));
        for(let i=0;i<o.job.assistantCost;i++){
          const delay=R(30,'ototo.start.assistantDelay')+15;
          if(physical[i])physical[i].delay=delay;
        }
        o.leader.clip='runR';o.leader.frame=0;
      }
      o.frame++;
      if(!o.transition&&o.frame>=88)o.transition=1;
    } else o.frame++;
    if(transitioning){
      if(++o.transition===11){o.state=12;o.frame=0;o.leader.clip='waitL_open';o.leader.frame=0;regenerateAssistants();}
      if(o.transition>=23)o.transition=0;
    }
    if(o.state===12&&o.completionPending)enterComplete();
    // 00651104 L599–623: arrival uses screen x; the camera is aligned to the Ototo page here.
    if(o.state===13&&o.job&&o.leader.mode===3&&Math.trunc(o.leader.x)-width()<=Math.floor(width()/2))arriveCompletion();
    if(o.state===13&&!o.job&&o.completion&&o.completionTapCounter>0&&++o.completionTapCounter>=6){
      o.completionTapCounter=0;o.modal='complete';
    }
  }
  function transfer({memberIndex,memberId,mode='transfer'}){
    if(mode==='visual'){regenerateAssistants(1);return OK();}
    if(!unlocked())return E('ototo-locked');
    if(t.assistantCap!==5)return E('assistant-cap-data-missing');
    if(count(92)>=t.assistantCap)return E('assistant-full');
    if(mode==='discover'){
      gain(92,1);regenerateAssistants();return OK();
    }
    const id=memberId??state.expedition?.members?.[memberIndex]?.id;
    if(id==null||!session.expedition?.removeMember)return E('member-unavailable');
    const r=session.expedition.removeMember(id);
    if(r===false||r?.ok===false)return E('member-unavailable');
    gain(92,1);regenerateAssistants(2);
    return OK();
  }
  // 0065d18c's 3 vectors are ordered native [main,deco,base]. Camp uses
  // [main,base,deco]. Development stages unlock base, deco, main respectively.
  function equipmentOptions(part=o.equipPart){
    if(![0,1,2].includes(part)||!t.valid.recipes)return [];
    const stage=[3,1,2][part];
    return Array.from({length:8},(_,id)=>id).filter(id=>id===0||nn(o.development[id])>=stage)
      .map(id=>({id,part,level:part===0?nn(o.upgrade[id])+1:nn((part===1?o.base:o.deco)[id]),equipped:o.equipment[part]===id}));
  }
  function equipmentAvailable(){return unlocked()&&t.valid.recipes&&o.development.some((d,i)=>i!==0&&nn(d)>0);}
  function equipmentScrollMax(part=o.equipPart){return Math.max(0,(Math.ceil(equipmentOptions(part).length/3)-2)*98);}
  function equipmentPart(part){
    if(![0,1,2].includes(part))return E('part-invalid');
    const items=equipmentOptions(part);
    if(items.length<2)return E('part-locked');
    o.equipPart=part;
    const row=Math.floor(items.findIndex(x=>x.equipped)/3);
    o.equipOffset=row>=2?Math.min(equipmentScrollMax(part),(row-1)*98):0;
    return OK({part,offset:o.equipOffset});
  }
  function equipmentOpen(){
    if(!equipmentAvailable())return E('part-locked');
    if((o.state!==10&&o.state!==12)||o.modal||o.transition||o.cancelTransition||o.finishTransition||o.completionPending||s.modal||s.pending||b.modal||b.openCounter)return E('job-animation');
    const part=[0,2,1].find(p=>equipmentOptions(p).length>1);
    if(part==null)return E('part-locked');
    o.modal='equipment';
    return equipmentPart(part);
  }
  function equipmentClose(){
    if(o.modal!=='equipment')return E('equipment-closed');
    // 00660648/00661350: immediate event4 close, selections are already saved.
    o.modal=null;return OK({equipment:o.equipment.slice()});
  }
  function equip(part,id){
    if(![0,1,2].includes(part)||!Number.isInteger(id)||id<0||id>7)return E('part-invalid');
    if(o.modal!=='equipment'||part!==o.equipPart)return E('equipment-closed');
    if(!equipmentOptions(part).some(x=>x.id===id))return E('part-locked');
    // 00661568/00661c04 event4 writes one byte immediately and updates panel.
    o.equipment[part]=id;
    log('ototo.equip',{part,id});
    return OK({equipment:o.equipment.slice()});
  }
  function equipAll(id){
    if(o.state!==10||o.modal!=='select'||o.selected.mix)return E('job-animation');
    if(!Number.isInteger(id)||id<0||id>7)return E('part-invalid');
    // 00657e3c: request4, only development stage3 required;
    // default base/deco equipment do not require separate modification levels.
    if(o.development[id]!==3)return E('part-locked');
    o.equipment=[id,id,id];
    return OK({equipment:o.equipment.slice(),message:t.localizable.Castle_AutoChange??''});
  }
  // Independent debug profile, not a native save editor. Never edits an in-flight job.
  function profileEditView(){
    const cap=(id,part)=>Math.max(0,...t.limits.filter(x=>x.id===id&&x.part===part).map(x=>x.cap));
    const ototoRows=Array.from({length:8},(_,id)=>({id,development:nn(o.development[id]),
      level:nn(o.upgrade[id])+1,base:nn(o.base[id]),deco:nn(o.deco[id]),
      maxLevel:cap(id,0),maxBase:cap(id,1),maxDeco:cap(id,2)}));
    const id=!o.selected.mix&&Number.isInteger(o.selected.id)?o.selected.id:0;
    return {shrineLevel:s.level,shrineCumulativeXp:s.cumulativeXp,maxLevel:t.valid.levels?t.levels.length:0,
      shrineRemaining:s.remaining,ototoRemaining:o.remaining,ototo:ototoRows[id]??ototoRows[0],ototoRows};
  }
  function planProfileEdit(patch={}){
    if(!patch||typeof patch!=='object'||Array.isArray(patch))return E('profile-field-invalid');
    if(Object.keys(patch).some(k=>!['shrineLevel','shrineCumulativeXp','ototo'].includes(k)))return E('profile-field-invalid');
    if(!Object.keys(patch).length)return OK({apply(){}});
    // Explicit offline profile fields are independent. A paused hidden shrine
    // retreat or bag-removal animation must not lock an otherwise idle Ototo
    // settings panel. Common modal/input guards and each edited machine's
    // own progression checks still prevent conflicts.
    if(s.pending||s.modal||o.modal||b.modal||b.openCounter||
       (state.expedition?.phase&&state.expedition.phase!=='idle'))return E('profile-edit-busy');
    let shrine=null,ototo=null;
    if('shrineLevel'in patch||'shrineCumulativeXp'in patch){
      if(s.state!==0||s.depart)return E('profile-edit-busy');
      if(!t.valid.levels)return E('shrine-data-missing');
      const hasLevel='shrineLevel'in patch,requested=patch.shrineLevel;
      if(hasLevel&&(!Number.isSafeInteger(requested)||requested<1||requested>t.levels.length))return E('profile-shrine-level');
      const xp='shrineCumulativeXp'in patch?patch.shrineCumulativeXp:
        t.levels.slice(0,requested-1).reduce((n,row)=>n+row.required,0);
      if(!validNonnegative(xp))return E('profile-shrine-xp');
      const lv=shrineLevel(t.levels,xp);
      if(!lv||(hasLevel&&lv.level!==requested))return E('profile-shrine-inconsistent');
      shrine={...lv,cumulativeXp:xp,priorGauge:lv.gauge,levelTarget:null,levelCounter:0,frame:0,selector:0};
    }
    if('ototo'in patch){
      if(o.state!==10||o.job||o.completionPending||o.transition||o.cancelTransition||o.finishTransition)return E('profile-edit-busy');
      const req=patch.ototo;
      if(!req||typeof req!=='object'||Array.isArray(req)||Object.keys(req).some(k=>!['id','development','level','base','deco'].includes(k)))return E('profile-field-invalid');
      if(!t.valid.unlock||!t.valid.recipes)return E('recipe-data-missing');
      const id=req.id;
      if(!Number.isSafeInteger(id)||id<0||id>7)return E('profile-ototo-id');
      const cur=profileEditView().ototoRows[id];
      const next={id,development:req.development??cur.development,level:req.level??cur.level,base:req.base??cur.base,deco:req.deco??cur.deco};
      if(!Number.isSafeInteger(next.development)||next.development<0||next.development>3||(id===0&&next.development!==3)||
         !Number.isSafeInteger(next.level)||next.level<1||next.level>cur.maxLevel||
         !Number.isSafeInteger(next.base)||next.base<0||next.base>cur.maxBase||
         !Number.isSafeInteger(next.deco)||next.deco<0||next.deco>cur.maxDeco)return E('profile-ototo-level');
      if(next.development<3&&(next.level>1||next.base||next.deco))return E('profile-ototo-inconsistent');
      ototo=next;
    }
    return OK({apply(){
      if(shrine)Object.assign(s,shrine);
      if(ototo){
        const {id,development,level,base,deco}=ototo;
        o.development[id]=development;o.upgrade[id]=level-1;o.base[id]=base;o.deco[id]=deco;
        o.equipment=o.equipment.map((v,part)=>v===id&&development<[3,1,2][part]?0:v);
      }
      log('profile.misc.edit',{shrine:shrine?{level:shrine.level,cumulativeXp:shrine.cumulativeXp}:null,ototo});
    }});
  }
  function editProfile(patch={},options={}){
    const plan=planProfileEdit(patch);
    if(!plan.ok)return plan;
    if(!options.validateOnly)plan.apply();
    return OK();
  }
  function syncProfileActors(){
    const n=Math.min(count(92),t.assistantCap??5);
    const actors=o.assistants.filter(a=>a.mode===0).slice().sort((a,b)=>(a.physicalIndex??0)-(b.physicalIndex??0)).slice(0,n);
    // Explicit synthetic initial conditions: deterministic position, no gameplay random draws.
    for(let i=actors.length;i<n;i++)actors.push({x:width()+Math.floor(width()/2)+(i-2)*58,
      y:448+i*2,frame:45,clip:'waitL',mode:0,delay:0,physicalIndex:i,velocity:0,startRun:false});
    o.assistants=actors.sort((a,b)=>a.y-b.y);o.actorCount=n;
  }
  function scrollBag(offset){
    if(b.modal!=='confirm'||b.type===0||!Number.isSafeInteger(offset))return E('bag-not-ready');
    const max=Math.max(0,(t.bags[b.tableIndex]?.choices?.length??0)*44-228);
    b.scrollOffset=Math.max(0,Math.min(max,offset));b.pageOffset=Math.floor(b.scrollOffset/44);
    return OK({offset:b.scrollOffset});
  }
  const act=(type,fn)=>session.registerAction(type,fn);
  act('shrine.visit',a=>visit(a));act('shrine.open',()=>{if(!readyShrine()||s.modal||s.pending||b.modal||b.openCounter||o.modal)return E('not-visible');s.pending=1;return OK();});
  act('shrine.tap',()=>{if(!readyShrine()||s.modal||s.pending||b.modal||b.openCounter||o.modal)return E('not-ready');s.pending=1;return OK();});
  act('shrine.close',()=>{if(s.modal==='result'||s.modal==='fortune-result'||s.modal==='fortune-reward'||s.modal==='levelup'||s.modal==='depart')return ackShrine();s.modal=null;return OK();});
  act('shrine.info',()=>{if(s.modal!=='menu')return E('shrine-menu-closed');s.modal='info';return OK();});
  act('shrine.offer',a=>offer(int(a.index,-1)));
  act('shrine.fortune',fortune);act('shrine.ack',ackShrine);
  act('bag.spawn',bagSpawn);act('bag.open',()=>{if(!b.visible||b.removing||b.result||b.modal||b.openCounter||s.modal||s.pending||s.state!==0||o.modal)return E('bag-not-ready');b.openCounter=1;return OK();});
  act('bag.close',()=>{
    if(b.modal==='result')return E('use-bag-ack');
    if(b.modal==='confirm'){b.removing=true;b.removeCounter=1;b.frame=1;}
    b.openCounter=0;b.modal=null;return OK();
  });act('bag.scrollTo',a=>scrollBag(a.offset));act('bag.page',a=>scrollBag((b.scrollOffset??b.pageOffset*44)+44*Math.sign(int(a.delta))));act('bag.roll',bagRoll);act('bag.ack',()=>{if(b.modal!=='result'||!b.result)return E('bag-not-ready');b.modal=null;return OK();});
  act('ototo.select',a=>{
    if(o.state!==10||o.job||o.transition||o.cancelTransition||o.finishTransition||s.modal||s.pending||b.modal||b.openCounter)return E('job-active');
    const selected={id:int(a.id,-1),part:int(a.part,0),mix:a.mix===true};
    if(![0,1,2].includes(selected.part)||selected.id<0||selected.id>7)return E('part-invalid');
    o.selected=selected;o.modal='select';return OK({recipe:recipe()});
  });
  act('ototo.open',()=>{if((o.state!==10&&o.state!==12)||o.transition||o.cancelTransition||o.finishTransition||s.modal||s.pending||b.modal||b.openCounter)return E('job-animation');o.modal=o.state===12?'busy':'select';return OK();});
  act('ototo.close',()=>{if(o.modal==='complete')return E('use-ototo-ack');if(o.modal==='equipment')return equipmentClose();o.modal=null;return OK();});
  act('ototo.start',a=>startJob(a.id==null?o.selected:{id:int(a.id,-1),part:int(a.part,0),mix:a.mix===true}));
  act('ototo.cancel',cancelJob);
  act('ototo.shorten',a=>shortenJob(int(a.itemId,-1)));
  act('ototo.skip',()=>{
    if(o.transition||o.cancelTransition||o.finishTransition)return E('job-animation');
    if(o.state===11){if(o.frame===0)tickOtoto();o.transition=o.transition||1;return OK();}
    if(o.state===13&&o.job&&o.leader?.mode===3&&!o.modal){
      // 00651104 L585–664: release during the run opens the completion popup immediately.
      const result=arriveCompletion();if(result.ok)o.modal='complete';return result;
    }
    return E('skip-not-available');
  });
  act('ototo.finish',tapCompletion);
  act('ototo.ack',()=>{
    if(o.job||o.completionPending||o.state!==13||o.transition||o.finishTransition||o.modal!=='complete'||!o.completion)return E('job-not-finished');
    // 0065a34c / 006b5fec: acknowledge starts the result wipe.
    o.modal=null;o.finishTransition=1;return OK();
  });
  act('ototo.equipmentOpen',equipmentOpen);
  act('ototo.equipmentClose',equipmentClose);
  act('ototo.equipmentPart',a=>o.modal==='equipment'?equipmentPart(int(a.part,-1)):E('equipment-closed'));
  act('ototo.equipmentScrollTo',a=>{if(o.modal!=='equipment'||!Number.isSafeInteger(a.offset))return E('equipment-closed');o.equipOffset=Math.max(0,Math.min(equipmentScrollMax(),a.offset));return OK({offset:o.equipOffset});});
  act('ototo.equipmentScroll',a=>{if(o.modal!=='equipment'||!Number.isFinite(a.delta))return E('equipment-closed');o.equipOffset=Math.max(0,Math.min(equipmentScrollMax(),nn(o.equipOffset)+Math.trunc(a.delta)));return OK({offset:o.equipOffset});});
  act('ototo.equip',a=>equip(int(a.part,-1),int(a.id,-1)));
  act('ototo.equipAll',a=>equipAll(int(a.id??o.selected.id,-1)));
  act('ototo.materialToggle',()=>{o.materialMode=o.materialMode===1?0:1;return OK({mode:o.materialMode});});
  act('ototo.transfer',transfer);
  const timer=(key,field,obj,priority,opts={})=>{
    session.registerTimer(key,(n)=>{
      if(!Number.isFinite(baseline[key]))baseline[key]=n;
      if(opts.pause?.())return;
      if(obj[field]<=0||opts.inactive?.()){baseline[key]=n;return;}
      const elapsed=n-baseline[key];
      if(elapsed<1)return;
      obj[field]-=elapsed;baseline[key]=n;
      if(obj[field]<=0)opts.onZero?.();
    },priority);
  };
  timer('shrine.visible','remaining',s,10);timer('shrine.return','returnRemaining',s,11);
  timer('bag.expiry','remaining',b,20,{pause:()=>state.scene==null||state.scene===0xC||state.scene==='camp',
    onZero:()=>{b.pending=0;}});
  timer('ototo','remaining',o,40,{inactive:()=>!o.job||o.cancelTransition>0,
    onZero:()=>{o.remaining=0;o.completionPending=true;}});
  // 006b4fac uses side-specific state machine calls. Virtual timers continue
  // independently; completion animation waits until the Ototo side is active.
  const inSlide=()=>session.presentation?.slide===true;
  const onOtoto=()=>!inSlide()&&(session.presentation==null||session.presentation.view==='ototo');
  const onGama=()=>!inSlide()&&(session.presentation==null||session.presentation.view==='expedition');
  session.registerUpdate('ototo',()=>{if(onOtoto()&&!session.presentation?.modal)tickOtoto();},10);
  session.registerUpdate('ototo.slideActors',()=>{if(inSlide()&&!session.presentation?.modal)tickOtotoActors(o.completionPending);},15);
  session.registerUpdate('bags',()=>{if(onGama()&&!s.modal&&!session.presentation?.modal)tickBag();},25);
  session.registerUpdate('ototo.passive',()=>{if(!onOtoto()&&onGama()&&!s.modal&&!session.presentation?.modal)tickOtotoActors();},26);
  session.registerUpdate('shrine',()=>{if(onGama()||inSlide()&&!state.expedition?.returnReady)tickShrine();},30);
  session.registerUpdate('bags.slideActor',()=>{if(inSlide()&&!session.presentation?.modal)tickBag();},35);
  session.registerDraw('shrine.particle',drawShrine,30);
  // 保存中の工事開始では助手在庫を消費済みだが走行actorはまだ残る。
  // 既存actorCountは復元し、初回だけ生成する（復元時の余分なRNGを防止）。
  if(o.actorCount==null)regenerateAssistants();
  session.misc={scope,tables:t,equipmentOptions,equipmentAvailable,equipmentScrollMax,offerOptions,fortuneOrderReady,recipe,recipeDescription,checkRecipe,planProfileEdit,editProfile,profileSettings:profileEditView,profileEditView,syncProfileActors,timeLabel,beginExpedition,returnExpedition,
    clearExpeditionBlessing,enterCampWaiting,regenerateAssistants,unlocked,condition,bagChoices:()=>t.bags[b.tableIndex]?.choices??[],bagOptions:()=>t.bags[b.tableIndex]?.choices??[],itemName:id=>t.itemNames[id]??'ID '+id,
    fidelityLimits:['fortuneCategoryOrder','exdropCounterLifetime','bagExternalCondition','actorMotionAndIndirectRng','nativeUiFrameParity','clockRestore']};
  return session.misc;
}
