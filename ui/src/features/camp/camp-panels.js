// KBCSのオフラインキャンプ：神社・袋・オトート開発隊UI。
// 根拠：JP16.1.1 静的解析 008eaf14、008e7894、006f49b8、
// 00653e58、00653ef0、00653bbc、0064e2d4。一部描画アンカーは未確定。
// セッションの論理draw()処理後の状態を描画する。
// ここでセッション状態を変更したり乱数を再消費したりしない。

import {campReturnTapScale} from './camp-return-motion.js';
import {CAMP_NATIVE_INPUT} from './camp-input-spec.js';
import {campScrollbar} from './camp-list-scroll.js';
import {AREA_SPACING} from './camp-area-scroll.js';
import {campPagerGeometry,drawCampPager,campOtotoPagerCards,CAMP_OTOTO_PAGER} from './camp-pager.js';
const CAMP_SHEET = 'img060_01';
const FORTUNE_SHEET = 'img060_04';
const MATERIALS = [85,86,87,88,89,90,91,140,187,188,189,190,191,192,193,194];
const CANNON_NAMES = ['基本砲','スロウ砲','鉄壁砲','かみなり砲','水鉄砲','エンジェル砲','キャノンブレイク砲','呪い砲'];
const PART_NAMES = ['主砲','土台','装飾'];
const VITAMINS = ['ネコビタンA','ネコビタンB','ネコビタンC'];
const REASONS={'not-visible':'神社が来訪していません','visit-limit':'今回の奉納上限に達しました','xp-shortage':'XPが不足しています','level-cap':'レベル上限に達しました','locked':'解放条件を満たしていません','assistant-shortage':'助手が不足しています','material-shortage':'素材が不足しています','job-active':'工事中です','recipe-data-missing':'レシピデータ未取得','cannon-level-prerequisite':'にゃんこ砲の基礎レベル条件が未成立'};
const reasonText=v=>REASONS[v]??String(v??'条件未成立');
const fmt = n => Number.isFinite(Number(n)) ? Math.trunc(Number(n)).toLocaleString('ja-JP') : '—';
const finite = (n,f=0) => Number.isFinite(Number(n)) ? Number(n) : f;
const clamp = (n,a,b) => Math.max(a,Math.min(b,finite(n,a)));
const box = (x,y,w,h) => ({x,y,w,h});
const misc = r => r.snapshot?.misc ?? r.session?.state?.misc ?? {};
const inventory = r => r.snapshot?.inventory ?? r.session?.state?.inventory ?? {};
const count = (r,id) => r.session?.count?.(id) ?? finite(inventory(r)[id]);
const phase = r => r.view ?? r.snapshot?.view ?? (finite(r.scroll)>=finite(r.W,960)/2?'ototo':'expedition');
const scroll = r => finite(r.scroll);
const mid = r => Math.trunc(finite(r.W,960)/2);
const center = r => Math.trunc((finite(r.W,960)-960)/2);
const activeModal = r => { const m=misc(r); return m.shrine?.modal || m.bag?.modal || m.ototo?.modal; };
const dispatch = (r,rect,type,payload={},label=type,input=null) => r.hit(rect,{type,...payload},label,input);
const confirm = (r,rect,label,action,caption=label,input=null) => r.hit(rect,{type:'ui.confirm',label:caption,action},label,input);

function rect(r,x,y,w,h,color) {
  const c=r.ctx;
  c.save(); c.fillStyle=color; c.fillRect(x,y,w,h); c.restore();
}
function text(r,value,x,y,options={}) {
  // 共通の戦闘用フォント。原本文字画像を持つ部分はspriteで描画。
  r.text(value,x,y,{...options,bold:options.bold!==false,
    color:options.color??'#fff',stroke:options.outline===false?false:(options.stroke??'#20190e')});
}
function fallback(r, x,y,w,h,label) {
  const c=r.ctx; c.save(); c.strokeStyle='#e4cc95'; c.lineWidth=1;
  c.setLineDash?.([5,4]); c.strokeRect(x,y,w,h); c.restore();
  rect(r,x,y,w,h,'rgba(65,42,21,.45)');
  text(r,label,x+w/2,y+h/2,{size:12,align:'center',maxWidth:Math.max(1,w-6)});
}
function sprite(r, sheet,id,x,y,w,h,options) {
  return r.sprite(sheet,id,x,y,w,h,options);
}
function assetOrFallback(r,sheet,id,x,y,w,h,label,options) {
  const ok=sprite(r,sheet,id,x,y,w,h,options);
  if(ok===false)fallback(r,x+(w<0?w:0),y,Math.abs(w),Math.abs(h),label);
  return ok;
}
function labelButton(r,rect,label,{enabled=true,type,payload={},confirmation,cut=null}={}) {
  const {x,y,w,h}=rect;
  const opts={tint:enabled?null:'gray'};
  if(!sprite(r,CAMP_SHEET,7,x,y,w,h,opts))r.button?.(label,rect,null,{disabled:!enabled});
  else if(cut!==null)sprite(r,CAMP_SHEET,cut,x+(w-161)/2,y+(h-49)/2,161,49,opts);
  else text(r,label,x+w/2,y+h/2,{size:Math.min(22,h*.42),align:'center',maxWidth:w-12});
  if(type&&enabled) {
    if(confirmation)confirm(r,rect,label,{type,...payload},confirmation);
    else dispatch(r,rect,type,payload,label);
  }
}
function composed(r,key,width,height,packets,x,y,scale=1){
  if(r.compositePanel?.({key,sheet:CAMP_SHEET,width,height,packets},x,y,scale))return;
  for(const [id,dx,dy,w,h] of packets)sprite(r,CAMP_SHEET,id,x+dx*scale,y+dy*scale,w*scale,h*scale);
}
function panel(r,x,y,w,h,variant=0) {
  // selection cards are composited at integer logical dimensions before scaling.
  const k=h/345,W=Math.round(w/k),H=345,end=41;
  const p=[[1,end,0,W-2*end,H],[1,W-end,0,-20,H],[0,0,0,end,H],[0,W,0,-end,H]];
  composed(r,'ototo-card-'+W,W,H,p,x,y,k);
}
function header(r,x,y,w,h,id=350,scale=1) {
  const W=Math.round(w/scale),H=Math.round(h/scale),e=41;
  const p=[[id+1,e,0,W-2*e,H],[id+1,W-e,0,-20,H],[id,0,0,e,H],[id,W,0,-e,H]];
  composed(r,'camp-header-'+id+'-'+W+'-'+H,W,H,p,x,y,scale);
}
function digits(r,value,x,y,{set=17,w=18,h=27,step=15,align='right',scale=1,pad=0,tint=null}={}) {
  let v=String(Math.max(0,Math.trunc(finite(value)))).padStart(pad,'0');
  const width=(v.length-1)*step+w;
  const start=x-(align==='left'?0:align==='center'?width/2:width)*scale;
  for(let i=0;i<v.length;i++)sprite(r,CAMP_SHEET,set+Number(v[i]),start+i*step*scale,y,w*scale,h*scale,{tint});
  return start;
}
function closeButton(r,cx,cy,type,input=null){
  centerSprite(r,'img006_ja',9,cx,cy,72.2,72.2,'閉じる');
  centerSprite(r,'img006_ja',11,cx,cy,63.84,45.6,'×');
  if(type==='shrine.close'&&r.held?.(type)){
    const id=12+((Math.trunc(r.snapshot.frame??0)&3)>>1),crop=r.assets?.getSheet?.('img006_ja')?.cuts?.[id];
    // 008ece80 toggles this third (12/13) sprite while held. Host phase is a logical-frame adapter.
    if(crop)centerSprite(r,'img006_ja',id,cx,cy,crop.width*1.5,crop.height*1.5,'×');
  }
  dispatch(r,box(cx-44,cy-44,88,88),type,{},'閉じる',input);
}
function deepTint(r){rect(r,0,0,finite(r.W,960),finite(r.H,640),'rgba(0,0,0,0.498)');r.clearHits?.();}
function nameOf(r,id) { return r.session?.misc?.itemName?.(id) ?? r.session?.itemName?.(id) ?? 'アイテム #' + id; }
function item(r,id,x,y,w=44,h=44) {
  // アイテムIDからアトラスを推測しない。既設の原本画像ヘルパーのみ使用。
  if(typeof r.assets?.drawItem==='function' && r.assets.drawItem(r.ctx,id,x,y,w,h)!==false)return;
  fallback(r,x,y,w,h,'#'+id);
}
function centerSprite(r,sheet,id,cx,cy,w,h,label,options) {
  return assetOrFallback(r,sheet,id,cx-w/2,cy-h/2,w,h,label,options);
}
function visibleOnScreen(r,x,m=180){return x>=-m && x<=finite(r.W,960)+m;}

// 008eaf14：ガマトト・オトート人物より先に神社場景を描画。
export function drawShrineBackground(r) {
  const s=misc(r).shrine;if(!s?.visible)return;
  const x=mid(r)-316-scroll(r),y=417;
  if(!visibleOnScreen(r,x))return;
  const grade=Math.trunc(clamp(s.grade,1,8)), base='jinja_'+String(grade).padStart(3,'0');
  const selector=Math.trunc(clamp(s.selector,0,2));
  const clip=base+'_'+String(selector).padStart(2,'0');
  const f=Math.max(0,finite(s.frame));
  const rendered=r.actor(base,clip,f,x,y,{scale:1});
  if(rendered===false)fallback(r,x-70,y-200,120,200,'神社 素材未準備');
  // 006f2b38: huki001.omikuzi (slot60 -> runtime img060_01 slot9).
  // 008eaf14: independent bubble counter and original world anchor.
  if(s.fortuneAvailable)r.actor('huki001','huki001_omikuzi',finite(s.bubbleFrame),x+132,y-14,{scale:1});
  // 008eaf14: 配置点はモデルconfig。取得不能なら誤った足元表示をしない。
  const cp=r.assets?.actorConfigPoint?.(base,clip,f,{scale:1,rawConfig:true});
  const rootHeight=Number.isFinite(s.rootHeight)?s.rootHeight:
    Number.isFinite(cp?.y)?cp.y:Number.isFinite(cp?.[1])?cp[1]:null;
  if(rootHeight!==null){
    const d=digits(r,s.level,x+12.5,y+rootHeight-25,{w:18,h:27,step:16,align:'center'});
    sprite(r,CAMP_SHEET,14,d-35,y+rootHeight-25,35,27);
    const left=x-48,top=y+rootHeight+7;
    if(s.level>=70 || s.gauge==='MAX')sprite(r,CAMP_SHEET,186,x-34,y+rootHeight+3,59,25);
    else {
      const previous=clamp(s.priorGauge??s.gauge,0,100);
      const current=clamp(s.interpolatedGauge??s.gauge,0,100);
      rect(r,left,top,86,17,'rgba(0,0,0,.247)');
      rect(r,left,top,Math.trunc(current*86/100),17,'rgb(80,215,0)');
      rect(r,left,top,Math.trunc(previous*86/100),17,'rgb(120,247,7)');
      sprite(r,CAMP_SHEET,15,left-2,top-2,90,19);
    }
  }
  if(!activeModal(r) && phase(r)==='expedition' && !s.state && !s.pending) {
    // 008ea1f0 body and omikuji are separate native hit boxes.
    dispatch(r,box(x-70,y-200,120,200),'shrine.tap',{},'にゃんこ神社',CAMP_NATIVE_INPUT.shrine);
    if(s.fortuneAvailable)dispatch(r,box(x+50,y-135,90,60),'shrine.tap',{},'にゃんこ神社 おみくじ',CAMP_NATIVE_INPUT.shrine);
  }
}

// 006f49b8：袋の位置はセッションが共有乱数で決定済み。
export function drawBagActors(r) {
  const b=misc(r).bag;if(!b?.visible)return;
  const x=finite(b.x)-scroll(r),y=finite(b.y,485);
  if(!visibleOnScreen(r,x))return;
  const t=Math.trunc(clamp(b.type,0,2)), base='img060_'+t;
  // 袋モデル名とimg060_0/1/2テクスチャの名前が重なるため、ホスト側で正しい対応を明示する。
  if(r.actor(base,b.removing?base+'_remove':base,finite(b.removing?b.removeCounter:b.frame),x,y,{scale:1})===false)
    fallback(r,x-44,y-44,88,88,(t===0?'ネコカン':t===1?'小袋':'大袋')+' 素材未準備');
  if(!activeModal(r)&&!b.removing&&!b.openCounter&&phase(r)==='expedition')
    dispatch(r,box(x-44,y-44,88,88),'bag.open',{},t===0?'ネコカン':t===1?'小袋':'大袋',CAMP_NATIVE_INPUT.bag);
}

// 00653e58：助手をY昇順の安定順序で描画し、続けて隊長を描く。
// 論理座標を用い、描画側で乱数や人物生成をしない。
export function drawOtotoActors(r) {
  const o=misc(r).ototo;if(!o)return;
  const actors=Array.isArray(o.assistants)?o.assistants.slice().sort((a,b)=>finite(a.y)-finite(b.y)):[];
  for(const a of actors){
    const x=finite(a.x)-scroll(r),y=finite(a.y,458);
    if(!visibleOnScreen(r,x))continue;
    const clip=typeof a.clip==='string'?a.clip:'waitL';
    if(r.actor('castleCustom_researcher_001','castleCustom_researcher_'+clip,finite(a.frame),x,y,{scale:1})===false)
      fallback(r,x-30,y-75,60,75,'助手');
    if(phase(r)==='ototo'&&o.state===10&&!o.modal&&!activeModal(r)&&!o.transition&&!o.cancelTransition&&!o.finishTransition&&a.mode===0&&Number.isSafeInteger(a.physicalIndex))
      dispatch(r,box(x-60,y-120,120,120),'ui.assistant',{index:a.physicalIndex},'助手 '+(a.physicalIndex+1),CAMP_NATIVE_INPUT.common);
  }
  if(o.state===12&&(phase(r)==='ototo'||o.completionPending))return;
  if(!o.leader)return;
  const a=o.leader,x=finite(a.x)-scroll(r),y=finite(a.y,460);
  if(!visibleOnScreen(r,x))return;
  const clip=typeof a.clip==='string'?a.clip:'waitL';
  if(r.actor('castleCustom_mainChara_001','castleCustom_mainChara_'+clip,finite(a.frame),x,y,{scale:o.state===13&&a.mode===2?campReturnTapScale(o.completionTapCounter):1})===false)
    fallback(r,x-45,y-120,90,120,'オトート');
  // 0063d7fc: independent 40F bubble, same world anchor as leader.
  const hammer=o.state===10&&!o.modal?'hammerR':o.state===13&&a.mode===2?'hammerL':null;
  if(hammer)r.actor('huki001',hammer,finite(a.bubbleFrame),x,y,{scale:1});
  if(activeModal(r)||phase(r)!=='ototo')return;
  const type=o.state===13&&a.mode===2&&o.completion&&!o.completionPending&&!o.completionTapCounter?'ototo.finish':o.state===10?'ototo.open':null;
  if(type){
    const input=type==='ototo.finish'?CAMP_NATIVE_INPUT.ototoFinish:CAMP_NATIVE_INPUT.ototoOpen;
    dispatch(r,box(x-60,y-120,120,120),type,{},'オトート',input);
    if(hammer)dispatch(r,box(x+(hammer==='hammerL'?-105:80),y-130,60,60),type,{},'オトート 吹き出し',input);
  }
}

// 008eb5ac: render only in shrine reward state 1 or fortune state 5.
// Native position is the top-left of the texture (not centred) at
// shrine.y - computed_height - 10. Position was evaluated by session.draw().
export function drawShrineEffects(r) {
  const s=misc(r).shrine,p=s?.particle;
  if(!s?.visible||(s.state!==1&&s.state!==5)||!p)return;
  if(s.selector!==0&&finite(s.frame)<=48)return;
  if(!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
  const x=p.x-scroll(r),y=p.y;
  if(s.state===5){
    // Original slot 0x390, img060_04 cut3=49×59, not item ID 0.
    sprite(r,FORTUNE_SHEET,3,x,y,49,59);
  }else if(Number.isInteger(p.itemId)&&p.itemId>=0){
    // Original ordinary reward sprite is 60% of the actual loaded image.
    // Never show a placeholder item or arbitrary square while source image is unavailable.
    if(typeof r.assets?.drawItemNative==='function'){
      r.assets.drawItemNative(r.ctx,p.itemId,x,y,.6);
    }else if(typeof r.assets?.drawItem==='function'){
      r.assets.drawItem(r.ctx,p.itemId,x,y,undefined,undefined,{scale:.6});
    }
  }
}
function drawShrineMenu(r,s) {
  const x0=mid(r)-303;
  deepTint(r);
  // 008e7894: same source sequence, integer offscreen composition before WebView scaling.
  composed(r,'shrine-card',606,375,[[1,41,0,524,375],[1,566,0,-20,375],[0,0,0,41,375],[0,606,0,-41,375]],x0,96);
  header(r,x0,96,606,65,350);
  assetOrFallback(r,CAMP_SHEET,354,x0+183,108,212,40,'お賽銭を入れる');
  assetOrFallback(r,CAMP_SHEET,353,x0+207,194,193,134,'賽銭箱');
  assetOrFallback(r,CAMP_SHEET,360,x0+23,167,70,26,'所持XP');
  assetOrFallback(r,CAMP_SHEET,365,x0+23,195,152,38,'所持XP');
  digits(r,count(r,6),x0+99,200,{align:'center'});
  const xpStart=digits(r,s.cumulativeXp,x0+582,474);
  sprite(r,CAMP_SHEET,357,xpStart-121,475);
  const options=r.session?.misc?.offerOptions?.()??[];
  for(let i=0;i<4;i++){
    const offer=options.find(v=>v.index===i);
    const x=x0+24+142*i;
    const enabled=Boolean(offer?.enabled&&!offer.executionBlocked);
    centerSprite(r,CAMP_SHEET,361+i,x0+89+142*i,388,131,95,
      offer?fmt(offer.cost)+' XP':'未取得',{tint:enabled?null:'gray'});
    if(!offer)text(r,'データ未取得',x+65,414,{size:12,align:'center'});
    else {
      if(enabled)confirm(r,box(x,341,131,94),'お賽銭',{type:'shrine.offer',index:i},
        ['にゃんこ城開発素材を祈って\nお賽銭100,000XPを投入しますか？','マタタビを祈って\nお賽銭1,000,000XPを投入しますか？','キャッツアイを祈って\nお賽銭3,000,000XPを投入しますか？','何かすごく良さそうなアイテムを祈って\nお賽銭5,000,000XPを投入しますか？'][i],CAMP_NATIVE_INPUT.shrineChoice);
      else dispatch(r,box(x,341,131,94),'ui.notice',{label:offer.enabled&&offer.executionBlocked?'解析未確定：追加報酬のカウンター初期値。XPと乱数は変化しません。':reasonText(offer.reason)},'奉納条件',CAMP_NATIVE_INPUT.shrineChoice);
    }
  }
  closeButton(r,center(r)+764,108,'shrine.close',CAMP_NATIVE_INPUT.shrineChoice);
  centerSprite(r,CAMP_SHEET,247,x0+41,130,34,35,'i');
  dispatch(r,box(x0+14,103,54,55),'ui.notice',{label:'神社・奉納のオフライン再現です。'},'神社について');
  const orderKnown=r.session?.misc?.fortuneOrderReady?.()!==false;
  const available=s.fortuneAvailable&&count(r,6)>=5,canFortune=available&&orderKnown;
  centerSprite(r,FORTUNE_SHEET,1,x0+554,210,76,90,'おみくじ',{tint:canFortune?null:'#808080'});
  if(canFortune)confirm(r,box(x0+506,155,96,110),'おみくじ',{type:'shrine.fortune'},'お賽銭5XPを投入しておみくじを引きますか？',CAMP_NATIVE_INPUT.shrineChoice);
  else dispatch(r,box(x0+506,155,96,110),'ui.notice',{label:available&&!orderKnown?'解析未確定：おみくじのカテゴリ初期順。XPと乱数は変化しません。':'おみくじ利用条件未成立'},'おみくじ条件',CAMP_NATIVE_INPUT.shrineChoice);
}
// 008be3b4 -> 008bbea0 mode0: original common text popup; one line=144px,
// two lines=162px, n>=3 height=36*n+72. Text width+54, lower bound 670.
function taggedLine(value,frame=0){
  const out=[],stack=['#fff'];let prev=0;
  const color=()=>stack[stack.length-1];
  const re=/<(\/?)(flash|color)(?:=(\d+),(\d+),(\d+))?>/g;
  for(const m of String(value).matchAll(re)){
    if(m.index>prev)out.push({value:String(value).slice(prev,m.index),color:color()});
    if(m[1]){if(stack.length>1)stack.pop();}
    else if(m[2]==='flash')stack.push(Math.trunc(frame)%4<2?'#ffff00':'#ff00ff');
    else stack.push('rgb('+[m[3],m[4],m[5]].map(n=>clamp(n,0,255)).join(',')+')');
    prev=m.index+m[0].length;
  }
  if(prev<String(value).length)out.push({value:String(value).slice(prev),color:color()});
  return out;
}
function lineWidth(r,value,size){
  const measured=r.measureText?.(value,{size,bold:false});
  if(Number.isFinite(measured))return measured;
  if(Number.isFinite(measured?.width))return measured.width;
  return Array.from(String(value)).reduce((sum,ch)=>sum+(/[\x00-\x7f]/.test(ch)?size*.55:size),0);
}
function taggedText(r,value,x,y,{size=27,maxWidth=800,frame=0,align='center',baseline='middle'}={}){
  const runs=taggedLine(value,frame),widths=runs.map(run=>lineWidth(r,run.value,size));
  const total=widths.reduce((a,b)=>a+b,0),k=total>maxWidth?maxWidth/total:1;
  let cursor=x-(align==='center'?total*k/2:align==='right'?total*k:0);
  for(let i=0;i<runs.length;i++){
    text(r,runs[i].value,cursor,y,{size:size*k,align:'left',baseline,bold:false,outline:false,color:runs[i].color});
    cursor+=widths[i]*k;
  }
}
function commonPopup(r,lines,action,{height=null,width=null,offsetY=0,flashFrame=0,input=null,button=false}={}){
  const list=Array.isArray(lines)?lines:String(lines??'').split(/\r?\n|<br\s*\/?\s*>/i);
  const H=height??(list.length<3?126+18*list.length:36*list.length+72);
  const widest=Math.max(0,...list.map(v=>taggedLine(v).map(run=>lineWidth(r,run.value,27)).reduce((a,b)=>a+b,0)));
  const W=width??Math.max(670,Math.min(800,Math.ceil(widest))+54),x=mid(r)-Math.trunc(W/2),y=Math.trunc(r.H/2)-Math.trunc(H/2)+offsetY-(button?40:0);
  r.overlay?.();if(!r.overlay){rect(r,0,0,r.W,r.H,'rgba(0,0,0,.698)');r.clearHits?.();}
  if(typeof r.nativePopup==='function')r.nativePopup(box(x,y,W,H));
  else r.panel?.(box(x,y,W,H),{fill:'#201d14',stroke:'#f5dd9b',radius:10,lineWidth:4});
  for(let i=0;i<list.length;i++)
    taggedText(r,list[i],mid(r),y+H/2+(i-(list.length-1)/2)*36,{size:27,maxWidth:W-54,frame:flashFrame});
  const opening=(input===CAMP_NATIVE_INPUT.popupAck||input===CAMP_NATIVE_INPUT.ototoAck||button)&&r.ui?.ackReadyIn>0;
  if(button){
    // 00701b1c -> 008be814 mode1 flags 0x24: index0 is right-aligned, outside the frame.
    const b=box(x+W-250,y+H+8,168,72),c=r.assets?.getSheet?.('img005_1')?.cuts?.[6];
    sprite(r,'img006_ja',2,b.x,b.y,b.w,b.h);
    if(!c||!sprite(r,'img005_1',6,b.x+84-Math.trunc(c.width/2),b.y+36-Math.trunc(c.height/2),c.width,c.height))
      text(r,'OK',b.x+84,b.y+36,{size:27,align:'center',color:'#fff'});
    if(action&&!opening)dispatch(r,b,action,{},'OK',input);
  }else if(action&&!opening)dispatch(r,box(0,0,r.W,r.H),action,{},'閉じる',input);
}
function resultPanel(r,title,reward,action){
  const lines=[title];
  if(reward)lines.push(nameOf(r,reward.itemId)+' × '+fmt(reward.quantity));
  commonPopup(r,lines,action);
}
function drawShrineResult(r,s) {
  if(s.modal==='fortune-reward'){
    const v=s.result??s.fortune?.reward;
    return commonPopup(r,['<flash>にゃんこみくじのご利益あり！</flash>',v?nameOf(r,v.itemId)+'を'+fmt(v.quantity)+'個ゲット！':''], 'shrine.ack',{input:CAMP_NATIVE_INPUT.popupAck});
  }
  if(s.modal==='result'){
    const v=s.result;
    return commonPopup(r,[v?nameOf(r,v.itemId)+(v.quantity>1?' ×'+fmt(v.quantity):'')+'をゲットしました！':'ご利益をゲットしました！'],'shrine.ack',{input:CAMP_NATIVE_INPUT.popupAck});
  }
  if(s.modal==='fortune-result'){
    const x=mid(r)-344,y=Math.trunc(r.H/2)-157+5,f=s.fortune??{};
    r.overlay?.();if(!r.overlay){rect(r,0,0,r.W,r.H,'rgba(0,0,0,.698)');r.clearHits?.();}
    if(typeof r.nativePopup==='function')r.nativePopup(box(x,y,689,315));
    else r.panel?.(box(x,y,689,315),{fill:'#201d14',stroke:'#f5dd9b',radius:10,lineWidth:4});
    // 008eeb10 callback: original title top-left x+185,y-52; rank enlarged 288×87 at +202,+42.
    sprite(r,FORTUNE_SHEET,0,x+185,y-52,315,86);
    if(Number.isInteger(f.rank)&&f.rank>=0&&f.rank<=5)
      sprite(r,FORTUNE_SHEET,4+f.rank,x+202,y+42,288,87);
    else text(r,'結果未確定',mid(r),y+85,{size:18,align:'center'});
    // 008e8d28 uses localizable omikuji_fortuneNN prefixes and omikuji_outlook.
    const labels=['願望：','学業：','待人：','商売：','失物：','金運：','旅行：','争事：','病気：','恋愛：'];
    const rows=(Array.isArray(f.texts)?f.texts:[]).slice(0,3).map((line,i)=>(labels[f.categories?.[i]]??'')+String(line??''));
    if(f.text)rows.push('<color=255,255,0>展望：</color>'+String(f.text));
    const width=Math.min(600,Math.max(0,...rows.map(v=>taggedLine(v).reduce((w,a)=>w+lineWidth(r,a.value,26),0))));
    rows.forEach((line,i)=>taggedText(r,line,x+345-Math.trunc(width/2),y+150+32*i,{size:26,baseline:'top',align:'left',maxWidth:600}));
    if(!(r.ui?.ackReadyIn>0))dispatch(r,box(0,0,r.W,r.H),'shrine.ack',{},'閉じる',CAMP_NATIVE_INPUT.popupAck);
    return;
  }
  if(s.modal==='levelup'||s.modal==='depart'||s.modal==='info'){
    if(s.modal==='levelup'){
      // 008ea1f0 appends the exact reached level row text, not previous level state.
      const detail=r.session?.misc?.tables?.levels?.[s.level-1]?.text;
      const lines=['<flash>レベルアップ！</flash>','にゃんこ神社がレベル'+fmt(s.level)+'になった'];
      if(detail)lines.push(...String(detail).split(/<br\s*\/?\s*>|\r?\n/i));
      return commonPopup(r,lines,'shrine.ack',{flashFrame:finite(s.frame),input:CAMP_NATIVE_INPUT.popupAck});
    }
    commonPopup(r,[s.modal==='depart'?'神社はどこかへ帰っていった':'にゃんこ神社'],'shrine.ack',{input:s.modal==='depart'?CAMP_NATIVE_INPUT.popupAck:null});
  }
}
function drawBagModal(r,b) {
  if(b.modal==='result'){
    const reward=b.result;
    if(reward)return commonPopup(r,[nameOf(r,reward.itemId)+'+'+fmt(reward.quantity)+'個','ゲットしました！'],'bag.ack',{button:true,input:CAMP_NATIVE_INPUT.popupButtonAck});
    return commonPopup(r,['発掘したアイテム'],'bag.ack',{button:true,input:CAMP_NATIVE_INPUT.popupButtonAck});
  }
  if(b.modal!=='confirm')return;
  const h=b.type===0?162:401,w=b.type===0?670:693,x=mid(r)-Math.trunc(w/2),y=Math.trunc(r.H/2)-Math.trunc(h/2)-40;
  r.overlay?.();if(!r.overlay){rect(r,0,0,r.W,r.H,'rgba(0,0,0,.698)');r.clearHits?.();}
  if(typeof r.nativePopup==='function')r.nativePopup(box(x,y,w,h));
  else r.panel?.(box(x,y,w,h),{fill:'#201d14',stroke:'#f5dd9b',radius:10,lineWidth:4});
  const title=b.type===2?'大袋発見！':b.type===1?'小袋発見！':'ネコカン1個発見にゃ！';
  // Real ads are never invoked. Preserve local-only status in the prompt.
  const prompt='掘り起こしますか？（ローカル再現・広告なし）';
  if(b.type===0){
    // Common two-line mode2 frame; no candidate list.
    text(r,title,mid(r),y+h/2-18,{size:27,align:'center',color:'#fff',outline:false});
    text(r,prompt,mid(r),y+h/2+18,{size:26,align:'center',color:'#fff',outline:false,maxWidth:620});
  }else{
    // 00702a20 callback draws title block at y+33 and clips list y+140..367.
    [title,prompt,'※以下のアイテムがランダムで貰えます'].forEach((line,i)=>
      text(r,line,mid(r),y+33+33*i,{size:26,baseline:'top',align:'center',outline:false,color:'#fff',maxWidth:600}));
    const choices=r.session?.misc?.bagOptions?.()??[];
    const content=choices.length*44,maxOffset=Math.max(0,content-228);
    const saved=Math.trunc(clamp(b.scrollOffset??(b.pageOffset??0)*44,0,maxOffset));
    const offset=r.scrollOffset?.('bag',saved)??saved,clip=box(x,y+140,w,227),dragRect=box(mid(r)-229,y+140,454,227);
    const c=r.ctx;c.save();c.beginPath();c.rect?.(clip.x,clip.y,clip.w,clip.h);c.clip?.();
    try{
      for(let i=0;i<choices.length;i++){
        const choice=choices[i],rowY=y+148+i*44-offset;
        if(rowY+35<=clip.y||rowY-5>=clip.y+clip.h)continue;
        item(r,choice.itemId,mid(r)-228,rowY-5,40,40);
        text(r,nameOf(r,choice.itemId)+'+'+fmt(choice.quantity??1),mid(r)-157,rowY,{size:24,baseline:'top',maxWidth:450,color:'#fff',outline:false});
      }
    }finally{c.restore();}
    if(!choices.length)text(r,'報酬候補は読み込み後に表示',mid(r),y+210,{size:18,align:'center'});
    else if(choices.length>5){
      // 006f49b8 L2429–2440 forces the rail from 6 items, even when 00acd458 initializes it hidden.
      const track=box(mid(r)+217,y+139,36,228);
      nativeScrollThumb(r,track,228,content,offset,r.scrollRail?.('bag'));
      r.scrollZone?.({id:'bag',rect:dragRect,track,view:228,content,max:maxOffset,offset:saved,threshold:0,action:'bag.scrollTo'});
      // Keyboard equivalents; the physical rail uses the verified absolute Y rule.
      if(offset>0)dispatch(r,box(track.x,track.y,36,114),'bag.page',{delta:-1},'前の候補');
      if(offset<maxOffset)dispatch(r,box(track.x,track.y+114,36,114),'bag.page',{delta:1},'次の候補');
    }
  }
  // 008bce38/008bd878: mode2 choice 0 (left) is yes, choice 1 (right) is no.
  const by=y+h+8;
  for(const [i,type] of ['bag.roll','bag.close'].entries()){
    const bx=mid(r)+(i===0?-218:50);
    // common small window cut2 (112×48, native 1.5x) matching 168×72 area.
    sprite(r,'img006_ja',2,bx,by,168,72);
    const yes=i===0,label=yes?'はい':'いいえ',w=yes?146:137;
    if(!sprite(r,'img005_1',yes?5:4,bx+84-Math.trunc(w/2),by+10,w,53))text(r,label,bx+84,by+36,{size:28,align:'center',color:'#fff'});
    if(!r.scrollHeld?.('bag')&&!(r.ui?.bagDialogReadyIn>0))dispatch(r,box(bx,by,168,72),type,{},label,yes?CAMP_NATIVE_INPUT.shrineYes:CAMP_NATIVE_INPUT.shrineNo);
  }
}
function materialIcon(r,id,x,y,w,h,small=false){
  const idx=MATERIALS.indexOf(id);
  if(idx>=0&&sprite(r,'img060_03',idx*2+(small?0:1),x,y,w,h))return;
  item(r,id,x,y,w,h);
}
function materialBar(r,o){
  // 00653bbc JP16.1.1 L25 gates the whole band by trunc(globalOffset10/10)==W.
  // The Ototo panel is rendered in translated local coordinates during a slide.
  if(Number.isInteger(r.cameraScroll)&&r.cameraScroll!==r.W)return;
  // 00653bbc: native 295/336 center body. Expanded set is available after mix unlock.
  const wide=o.materialWide??Boolean(r.session?.misc?.recipe?.({mix:true,id:0,part:0})?.unlocked);
  const w=wide?336:295,x=mid(r)-Math.trunc((w+48)/2),y=12;
  const baseId=(o.materialMode??(o.selected?.mix||o.selected?.part>0?1:0))===1?8:0;
  sprite(r,CAMP_SHEET,251,x,y,24,44,{alpha:.502});
  sprite(r,CAMP_SHEET,252,x+24,y,w,44,{alpha:.502});
  sprite(r,CAMP_SHEET,253,x+24+w,y,24,44,{alpha:.502});
  for(let i=0;i<8;i++){
    const id=MATERIALS[i+baseId],xx=x+48+40*i;
    materialIcon(r,id,xx-34,20,30,30,true);
    digits(r,count(r,id),xx,36,{set:27,w:10,h:14,step:9});
  }
  if(wide){
    // 00653bbc / 0065a08c: wide preset, material band’s current origin.
    sprite(r,CAMP_SHEET,379,mid(r)+153,28,18,12);
    dispatch(r,box(mid(r)+140,12,55,44),'ototo.materialToggle',{},'素材切替',CAMP_NATIVE_INPUT.equipmentButton);
  }
}
function timeLabel(r,value){
  const lab=r.session?.misc?.timeLabel?.(value);if(typeof lab==='string')return lab;
  const s=Math.max(0,Math.trunc(finite(value)));
  return [Math.trunc(s/3600),Math.trunc(s%3600/60),s%60].map(q=>String(q).padStart(2,'0')).join(':');
}
function cannonName(r,sel,x,y,w=241,h=41){
  if(sel.mix)return sprite(r,CAMP_SHEET,380,x,y,w,h);
  if(!sprite(r,'castleCustom_name_'+String(sel.id??0).padStart(2,'0'),0,x,y,w,h))
    text(r,CANNON_NAMES[sel.id]??'開発',x+w/2,y+h/2,{size:24,align:'center',maxWidth:w});
}
function cannonImage(r,sel,x,y,w,h){
  if(sel.mix){
    const id=sel.targetItemId??MATERIALS[8+Math.trunc(clamp(sel.id>=187?sel.id-187:sel.id,0,7))];
    materialIcon(r,id,x+(w-Math.min(w,h))/2,y,Math.min(w,h),Math.min(w,h));
  }else if(!r.assets?.drawCannonPart?.(r.ctx,sel,x,y,w,h)){
    // 未取得の部位ファイルを他の画像と混同しない。青グリッドだけを保つ。
    text(r,'素材未取得',x+w/2,y+h/2,{size:14,align:'center'});
  }
}
// JP16.1.1 0064e2d4: the active job panel uses a fixed map, NOT the
// cannon-part/material preview shown on the preceding selection screen.
function ototoBusy(r,o){
  const A=center(r),x=A+301,y=72,job=o.job??(o.cancelTransition>0&&o.cancelTransition<11?o.cancelJobVisual:null)??{};
  composed(r,'ototo-busy-body',358,426,[[3,45,0,268,426],[3,313,0,-45,426],[2,0,0,45,426],[2,358,0,-45,426]],x,y);
  if(job.mix||job.id===0)header(r,x,y,358,65,job.mix?376:309);
  cannonName(r,job,A+360,86);
  assetOrFallback(r,'castleCustom_map_00',0,A+348,149,265,160,'開発中の背景素材未取得');
  sprite(r,CAMP_SHEET,38,A+570,157,32,32);
  confirm(r,box(A+542,118,88,88),'中断',{type:'ototo.cancel'},'作業を中断しますか？\n※中断しても助手と素材は戻って来ません',CAMP_NATIVE_INPUT.common);
  const visual=jobVisual(r,o,job),dev=Number.isFinite(job.development)?job.development:finite(o.development?.[visual.id]);
  if(job.mix){
    sprite(r,CAMP_SHEET,381+Math.trunc(clamp(job.id>=187?job.id-187:job.id,0,7)),A+357,316,146,32);
  }else if(visual.id===0){
    sprite(r,CAMP_SHEET,315,A+357,316,146,32);
  }else if(dev>2&&(visual.displayPart===0||visual.oldLevel>0)){
    sprite(r,CAMP_SHEET,255,A+347,323,65,26);
    digits(r,visual.oldLevel,A+436,315,{set:257,w:24,h:34,step:20,align:'center'});
    sprite(r,CAMP_SHEET,256,A+457,315,23,34);
    digits(r,visual.newLevel,A+500,315,{set:257,w:24,h:34,step:20,align:'center'});
  }else{
    // Initial development stage directly maps 0..2 to cuts 306..304.
    // Remodelling uses the same named cuts as the directly recovered JP15.7.2–4 table.
    const cut=visual.kind==='develop'?306-Math.trunc(clamp(dev,0,2)):[304,306,305][visual.displayPart];
    sprite(r,CAMP_SHEET,cut,A+357,316,146,32);
  }
  sprite(r,CAMP_SHEET,40,A+527,323,23,23);
  const hourDigits=String(Math.max(0,Math.trunc(finite(job.hours)))).length;
  // A 14.4px scaled glyph with a 1px gap (not a .8px scaled gap).
  digits(r,job.hours,A+549,323,{align:'left',scale:.8,step:16.75});
  sprite(r,CAMP_SHEET,39,Math.trunc(A+549+14.4*hourDigits-(hourDigits-1)),322,39,23);
  sprite(r,CAMP_SHEET,300,A+340,355,83,45);
  sprite(r,CAMP_SHEET,301,A+423,355,199,45);
  const [h,m,sec]=timeLabel(r,o.remaining).split(':');
  digits(r,Number(h),A+439,364,{step:16});digits(r,m,A+490,364,{step:16,align:'left',pad:2});
  digits(r,sec,A+555,364,{step:16,align:'left',pad:2});
  for(let i=0;i<3;i++){
    const n=Math.max(0,Math.trunc(count(r,55+i))),xx=A+381+i*77;
    // The × and digits are centered together. At zero only the count is tinted.
    const tint=n>0?null:'#c4c4c4',rect=box(A+370+i*77,381,73,88);
    const width=11+String(n).length*8+2,left=xx+26-width/2;
    sprite(r,CAMP_SHEET,45+i,xx,408,51,52);
    sprite(r,CAMP_SHEET,50,xx-4,462,59,16);
    sprite(r,CAMP_SHEET,37,Math.trunc(left),463,11,14,{tint});
    digits(r,n,left+11,463,{set:27,w:10,h:14,step:8,align:'left',tint});
    if(n>0)confirm(r,rect,VITAMINS[i],{type:'ototo.shorten',itemId:55+i},VITAMINS[i]+'を使用しますか？\n作業時間を'+[1,3,6][i]+'時間短くします',CAMP_NATIVE_INPUT.common);
    else r.hit(rect,{type:'ui.notice',label:VITAMINS[i]+'が不足しています\nこの仮想プロフィールでは購入機能はありません'},VITAMINS[i],CAMP_NATIVE_INPUT.common);
  }
  // 0064e2d4 L380–385/0064ceb0: a 50% card instance, painted last.
  r.actor('castleCustom_mainChara_001','castleCustom_mainChara_waitL_open',finite(o.leader?.frame),mid(r),289,{scale:.5});
}

function jobVisual(r,o,job={},finished=false){
  const id=Math.trunc(clamp(job.id,0,7)),part=Math.trunc(clamp(job.part,0,2));
  let stage=Number.isFinite(job.development)?job.development:finite(o.development?.[id]);
  if(finished&&!Number.isFinite(job.development)&&id!==0&&part===0&&Number.isFinite(job.recipeIndex)&&job.recipeIndex<3)stage=Math.max(0,stage-1);
  const current=job.mix?count(r,job.targetItemId):part===0?finite(o.upgrade?.[id])+1:finite((part===1?o.base:o.deco)?.[id]);
  const kind=job.kind??(job.mix?'mix':id===0?'upgrade':part===0&&stage<3?'develop':part!==0&&(finished?current===1:current===0)?'remodel':'upgrade');
  const displayPart=job.displayPart??(kind==='develop'?[1,2,0][Math.trunc(clamp(stage,0,2))]:part);
  const oldLevel=job.oldLevel??(finished?Math.max(0,current-1):current),newLevel=job.newLevel??(finished?current:current+1);
  const name=r.session?.misc?.tables?.descriptions?.[id]?.[1]??CANNON_NAMES[id]??'にゃんこ城';
  return {id,kind,displayPart,oldLevel,newLevel,name,partName:PART_NAMES[displayPart]??'主砲'};
}
export function ototoAnimationLetters(frame,W,kind){
  // 0074df78 selects four arrays; final cut181 literal. First four array values are
  // matched to the uniquely named original atlas cuts, not unextracted rodata bytes.
  const pair={mix:[370,371],develop:[179,317],remodel:[372,373],upgrade:[318,316]}[kind]??[318,316];
  const cuts=[...pair,179,180,181],items=[],A=Math.trunc((W-960)/2);
  for(let j=0;j<cuts.length;j++){
    const f=finite(frame)-12-4*j;if(f<0)continue;
    const i=Math.min(3,Math.trunc(f)),size=[504,378,252,126][i],x=A+[-28,35,98,161][i]+128*j,y=[-1,62,125,188][i];
    items.push({cut:cuts[j],x,y,size});
  }
  return items;
}
export function ototoCompletionLines(r,job,v){
  const key='Castle_dev_finish'+(v.kind==='mix'?'04':v.id===0?'00':({develop:'01',upgrade:'02',remodel:'03'}[v.kind]??'02'));
  const values={recipeName:v.name,partsName:v.partName,level1:fmt(v.oldLevel),level2:fmt(v.newLevel),
   itemName:v.kind==='mix'?nameOf(r,job.targetItemId):'',value1:fmt(v.oldLevel),value2:fmt(v.newLevel)};
  const template=r.session?.misc?.tables?.localizable?.[key];
  if(typeof template==='string'&&template&&[...template.matchAll(/\$\{([^}]+)\}/g)].every(m=>Object.hasOwn(values,m[1])))
    return template.replace(/\$\{([^}]+)\}/g,(_,name)=>values[name]).split(/<br\s*\/?\s*>/i).map(v=>v.trim());
  const title=v.kind==='mix'?'素材合成が完了しました！':v.id===0?'にゃんこ城の強化が完了しました！':
    v.name+'の'+v.partName+({develop:'開発',remodel:'改造',upgrade:'強化'}[v.kind]??'強化')+'が完了しました！';
  const lines=['<flash>'+title+'</flash>'];
  if(v.kind==='mix')lines.push(values.itemName+'　'+values.value1+' → <color=255,255,0>'+values.value2+'</color>');
  else if(v.kind==='upgrade')lines.push('LEVEL '+values.level1+' → <color=255,255,0>'+values.level2+'</color>');
  return lines;
}
function ototoStartAnimation(r,o){
  const visual=jobVisual(r,o,o.job);
  for(const p of ototoAnimationLetters(o.frame,r.W,visual.kind))
    sprite(r,CAMP_SHEET,p.cut,p.x,p.y,p.size,p.size);
  dispatch(r,box(0,0,r.W,r.H),'ototo.skip',{},'開始演出スキップ',CAMP_NATIVE_INPUT.releaseOnly);
}
function ototoSelection(r,o){
  deepTint(r);
  const sel=o.selected??{id:0,part:0,mix:false};
  const selectedIndex=sel.mix?0:Math.trunc(clamp(sel.id,0,7))+1;
  const cards=campOtotoPagerCards(sel),selected=cards[selectedIndex],p=selected.part;
  const pager=campPagerGeometry(r.W,cards.length,CAMP_OTOTO_PAGER);
  drawCampPager(r,pager,selectedIndex);
  const pitch=AREA_SPACING; // JP16.1.1 00645544 initializes the same 626px spacing.
  for(let i=Math.max(0,selectedIndex-1);i<=Math.min(8,selectedIndex+1);i++){
    const active=i===selectedIndex,q=cards[i],scale=active?1:.8;
    const x=mid(r)-303*scale+(i-selectedIndex)*pitch,y=441-345*scale;
    const S=(id,dx,dy,w,h,opts)=>sprite(r,CAMP_SHEET,id,x+dx*scale,y+dy*scale,w*scale,h*scale,opts);
    const recipe=r.session?.misc?.recipe?.(q)??null,check=r.session?.misc?.checkRecipe?.(q)??{ok:false};
    panel(r,x,y,606*scale,345*scale);
    if(q.mix||q.id===0||!recipe?.unlocked)header(r,x,y,606*scale,60*scale,q.mix?376:q.id===0?220:222,scale);
    cannonName(r,q,x+182.5*scale,y+12*scale,241*scale,41*scale);
    S(228,32,77,104,173);S(228,237,77,-104,173);
    const stage=Math.trunc(clamp(recipe?.development,0,3));
    const imagePart=!q.mix&&q.id!==0&&q.part===0&&stage<3?[1,2,0][stage]:q.part;
    // Native 00648a04: synthesis icon is fixed 128² in the centre of the scaled grid.
    // Cannon development cycles base→deco→main; after completion, the chosen part is shown.
    if(q.mix)cannonImage(r,{...q,...recipe},x+(32+205/2)*scale-64,y+(77+173/2)*scale-64,128,128);
    else cannonImage(r,{...q,...recipe,part:imagePart},x+61*scale,y+97*scale,145*scale,145*scale);
    S(q.mix?381+q.id:q.id===0?315:[304,306,305][imagePart],32+30/scale,66,146,32);
    const develop=!q.mix&&q.id!==0&&q.part===0&&stage<3;
    const remodel=!q.mix&&q.part!==0&&(recipe?.level??0)===0;
    const capReached=!q.mix&&recipe?.reason==='level-cap';
    if(!q.mix&&q.id!==0&&stage>=3&&recipe?.level>0){
      S(255,32,230,65,26);
      digits(r,recipe.level,x+129*scale,y+222*scale,{set:257,w:24,h:34,step:20,align:'center',scale});
      if(!capReached){S(256,156,222,23,34);digits(r,recipe.level+1,x+201*scale,y+222*scale,{set:257,w:24,h:34,step:20,align:'center',scale});}
      else S(186,162,229,59,25);
    }
    if(capReached)S(349,323,134,195,36);
    else {
    S(q.mix?375:develop?231:remodel?390:302,262,77,83,26);
    S(237,255,107,12,86);S(238,267,107,310,86);S(239,577,107,12,86);
    S(240,481,75,25,29);
    const assistantStock=count(r,92),assistantNeed=finite(recipe?.assistants);
    if(assistantStock<assistantNeed){
      S(308,537,82,28,19);
      digits(r,assistantNeed-assistantStock,x+565*scale,y+81*scale,{set:277,w:15,h:21,step:14,align:'left',scale,tint:'red'});
    }else{
      digits(r,assistantStock,x+537*scale,y+81*scale,{set:277,w:15,h:21,step:14,scale});
      S(299,537,83,16,16);
      digits(r,assistantStock-assistantNeed,x+553*scale,y+81*scale,{set:277,w:15,h:21,step:14,align:'left',scale});
    }
    const materials=(recipe?.materials??[]).filter(m=>m.quantity>0);
    for(let j=0;j<Math.min(4,materials.length);j++){
      const m=materials[j],dx=82*j;
      materialIcon(r,m.itemId,x+(269+dx)*scale,y+111*scale,55*scale,55*scale);
      const start=digits(r,m.quantity,x+(329+dx)*scale,y+145*scale,{set:277,w:15,h:21,step:14,scale});
      sprite(r,CAMP_SHEET,297,start-18*scale,y+145*scale,18*scale,18*scale);
      S(248,263+dx,167,11,20,{alpha:85/255});S(249,274+dx,167,49,20,{alpha:85/255});S(250,323+dx,167,12,20,{alpha:85/255});
      if(m.have>=m.quantity){
        const arrowW=String(m.have).length<3?16:12,half=arrowW/2;
        S(299,329+dx-half-30,169,arrowW,16);
        const small=String(m.have).length<4?scale:scale*.8;
        const Y=y+(String(m.have).length<4?169:171)*scale;
        digits(r,m.have,x+(329+dx-half-29)*scale,Y,{set:287,w:12,h:17,step:9,scale:small});
        digits(r,m.have-m.quantity,x+(329+dx+half-31)*scale,Y,{set:287,w:12,h:17,step:9,scale:small,align:'left'});
      }else{
        const need=m.quantity-m.have,start=digits(r,need,x+(329+dx-33+14)*scale,y+169*scale,{set:287,w:12,h:17,step:9,scale,align:'center',tint:'red'});
        sprite(r,CAMP_SHEET,308,start-28*scale,y+167*scale,28*scale,19*scale);
      }
    }
    S(248,312,222,11,18);S(249,323,222,192,18);S(250,515,222,12,18);
    S(q.mix?374:develop?230:remodel?389:307,314,211,85,26);
    S(242,410,205,31,31);
    digits(r,recipe?.hours??0,x+478*scale,y+205*scale,{set:267,w:22,h:31,step:18,scale});
    S(39,475,208,48,27);
    }
    const btn=q.mix?368:develop?229:remodel?369:303;
    S(check.ok?7:8,294,259,256,67);S(btn,342,268,161,49,{tint:check.ok?null:'gray'});
    if(active&&r.held?.(check.ok?'ui.confirm':'ui.notice')){
      // 006559ec event2 also flashes the insufficient-material control. The
      // work button uses 3 yellow frames and 1 pink,
      // not the Gamatoto course's equal-duration cycle.
      const phase=finite(r.snapshot?.frame,r.frame)&3;
      S(184,294,259,256,67,{tint:phase===3?'#ff00ff':'#ffff00'});
    }
    if(!q.mix&&q.id!==0){
      S(233,32,284,207,44);
      for(let j=0;j<3;j++)S((recipe?.development??0)>j?235:234,38+j*65,289,63,26);
      const xs=[83,149,214],ix=[89,153,219],iw=[28,32,30],ih=[29,30,28];
      for(let j=0;j<3;j++){
        S(241,xs[j],265,40,48,{tint:(recipe?.development??0)<=j?'gray':null});
        S(243+j,ix[j],270,iw[j],ih[j]);
      }
    }
    if(!active){
      dispatch(r,box(Math.max(0,x),y,Math.min(r.W,x+606*scale)-Math.max(0,x),345*scale),'ototo.select',q,'選択');
      continue;
    }
    const prevPart=q.mix?{...q,id:(q.id+7)%8}:{...q,part:(p+2)%3};
    const nextPart=q.mix?{...q,id:(q.id+1)%8}:{...q,part:(p+1)%3};
    if(q.mix||(!q.mix&&q.id!==0&&stage>=3)){
      S(378,32,140,-32,48);S(378,237,140,32,48);
      dispatch(r,box(x,y+129,50,70),'ototo.select',prevPart,'前の部位');
      dispatch(r,box(x+221,y+129,50,70),'ototo.select',nextPart,'次の部位');
    }
    if(check.ok){
      const visual=jobVisual(r,o,{...q,...recipe});
      const wording=visual.kind==='mix'?'素材合成を開始します':visual.id===0?'にゃんこ城強化を開始します':
        visual.name+'の'+visual.partName+({develop:'開発',remodel:'改造',upgrade:'強化'}[visual.kind]??'強化')+'を開始します';
      confirm(r,box(x+294,y+259,256,67),'開始',{type:'ototo.start'},wording,CAMP_NATIVE_INPUT.ototoWorkStart);
    }
    else dispatch(r,box(x+294,y+259,256,67),'ui.notice',{label:reasonText(check.reason??recipe?.reason)},'開始条件',CAMP_NATIVE_INPUT.ototoWorkUnavailable);
    if(q.mix){
      // 00645544 button8: center−254, y125; hit [center−271,108,34,35].
      S(247,32,12,34,35);
      dispatch(r,box(x+32,y+12,34,35),'ui.notice',{label:'にゃんこ砲「土台」「装飾」の改造や強化で\n使用できる素材を合成します'},'素材合成について');
    }else if(q.id!==0&&stage>=3){
      // 00645544 button4: center−227, y127; hit [center−271,108,88,39].
      S(338,32,12,88,39);
      dispatch(r,box(x+32,y+12,88,39),'ototo.equipAll',{id:q.id},'一括装備');
    }
    closeButton(r,x+582,y+3,'ototo.close');
  }
  // Source 006484d4: explanation panel spans x35..W-35 at y457. Only local row descriptions.
  const panelWidth=r.W-70,half=Math.floor((r.W-135)/2);
  composed(r,'ototo-description-'+panelWidth,panelWidth,126,[[313,0,0,21,126],[313,panelWidth,0,-21,126],[314,21,0,half,126],[314,panelWidth-21,0,-half,126],[314,Math.floor(panelWidth/2)-50,0,100,126]],35,457);
  const description=r.session?.misc?.recipeDescription?.(selected)||(selected.mix?'にゃんこ砲「土台」「装飾」の改造や強化で<br>使用できる素材を合成します':'');
  if(description)String(description).split(/\r?\n|<br\s*\/?\s*>/i).slice(0,3).forEach((line,i)=>text(r,line,mid(r),467+36*i,{size:30,align:'center',baseline:'top',outline:false,color:'#fff',maxWidth:r.W-120}));
  // Keyboard equivalent of the continuous pointer pager, without painting a second dot.
  for(let i=0;i<cards.length;i++){
    const left=pager.left+i*pager.span/cards.length;
    dispatch(r,box(left,pager.y-10,pager.span/cards.length,30),'ototo.select',cards[i],'カード '+(i+1));
  }
}
const EQUIP_SHEET='img029_ja',equipTiles=new WeakMap();
// 0046bbfc (stretch) / 0046c8ac (repeat): outer and inner source cuts
// define all nine regions. Compose integer native packets once to avoid seams.
export function equipmentNineSlice(outer,inner,w,h){
  if(!outer||!inner)return [];
  const sx=[outer.x,inner.x,inner.x+inner.width],sy=[outer.y,inner.y,inner.y+inner.height];
  const sw=[inner.x-outer.x,inner.width,outer.x+outer.width-inner.x-inner.width];
  const sh=[inner.y-outer.y,inner.height,outer.y+outer.height-inner.y-inner.height];
  const dw=[sw[0],w-sw[0]-sw[2],sw[2]],dh=[sh[0],h-sh[0]-sh[2],sh[2]];
  if([...sw,...sh,...dw,...dh].some(x=>!Number.isInteger(x)||x<=0))return [];
  const dx=[0,dw[0],dw[0]+dw[1]],dy=[0,dh[0],dh[0]+dh[1]],out=[];
  for(let row=0;row<3;row++)for(let col=0;col<3;col++)
    out.push({row,col,sx:sx[col],sy:sy[row],sw:sw[col],sh:sh[row],dx:dx[col],dy:dy[row],dw:dw[col],dh:dh[row]});
  return out;
}
function equipFrame(r,x,y,w,h,outerId,innerId,tile=false){
  const sheet=r.assets?.getSheet?.(EQUIP_SHEET),im=sheet?.image;
  if(!im)return sprite(r,EQUIP_SHEET,outerId,x,y,w,h);
  let cache=equipTiles.get(im);
  if(!cache){cache=new Map();equipTiles.set(im,cache);}
  const key=[outerId,innerId,w,h,tile].join(':');
  if(!cache.has(key)){
    const pieces=equipmentNineSlice(sheet.cuts?.[outerId],sheet.cuts?.[innerId],w,h);
    if(!pieces.length)return false;
    const cv=typeof OffscreenCanvas==='function'?new OffscreenCanvas(w,h):typeof document!=='undefined'?document.createElement('canvas'):null;
    if(!cv)return false;cv.width=w;cv.height=h;
    const c=cv.getContext('2d');
    if(!c)return false;c.imageSmoothingEnabled=false;
    for(const p of pieces){
      if(!tile)c.drawImage(im,p.sx,p.sy,p.sw,p.sh,p.dx,p.dy,p.dw,p.dh);
      else {
        // Native blue grid uses the inner tiles, not a stretched pattern.
        for(let yy=0;yy<p.dh;yy+=p.sh)for(let xx=0;xx<p.dw;xx+=p.sw){
          const tw=Math.min(p.sw,p.dw-xx),th=Math.min(p.sh,p.dh-yy);
          c.drawImage(im,p.sx,p.sy,tw,th,p.dx+xx,p.dy+yy,tw,th);
        }
      }
    }
    if(cache.size>=16)cache.delete(cache.keys().next().value);cache.set(key,cv);
  }
  r.ctx.drawImage(cache.get(key),x,y,w,h);return true;
}
function nativeScrollThumb(r,track,view,content,offset,active=false){
  const g=campScrollbar(track,view,content,offset);if(!g)return;
  const {y,h}=track,x=track.x+4,w=active?13:9;
  const rail={alpha:100/255},thumb={tint:'#999999'};
  sprite(r,EQUIP_SHEET,96,x,y,w,7,rail);
  sprite(r,EQUIP_SHEET,97,x,y+7,w,h-14,rail);
  sprite(r,EQUIP_SHEET,98,x,y+h-7,w,7,rail);
  sprite(r,EQUIP_SHEET,96,x,Math.trunc(g.y),w,7,thumb);
  sprite(r,EQUIP_SHEET,97,x,Math.trunc(g.y+6),w,g.n-12,thumb);
  sprite(r,EQUIP_SHEET,98,x,Math.trunc(g.y+g.n-7),w,7,thumb);
}
function drawEquipment(r,o){
  deepTint(r);
  const A=center(r),part=Math.trunc(clamp(o.equipPart,0,2)),eq=o.equipment??[0,0,0],options=r.session?.misc?.equipmentOptions?.(part)??[];
  const tabOrder=[0,2,1];
  const T=(id,x,y,w,h,opts)=>sprite(r,EQUIP_SHEET,id,A+x,y,w,h,opts);
  // 0065fa7c: inactive tabs behind primary panel, selected tab in front.
  for(const [native,p] of tabOrder.entries()){
    if(p===part)continue;
    const list=r.session?.misc?.equipmentOptions?.(p)??[];
    const tint=list.length<2?'gray':null;
    T(89+native,723,177+72*native,71,69,{tint});
    const labels=[48,49,46],icons=[30,32,28],heights=[28,29,29];
    T(104+native,723+(71-icons[native])/2,177+72*native+24-heights[native]/2,icons[native],heights[native],{tint});
    T(92+native,723+(71-labels[native])/2,177+72*native+40,labels[native],27,{tint});
  }
  equipFrame(r,A+220,118,509,305,76,77);
  T(86,399,129,162,32);
  equipFrame(r,A+242,191,170,210,78,79,true);
  r.assets?.drawCastlePreview?.(r.ctx,eq,A+286,208,.635);
  const nameId=eq[part]??0,stem=(part===0?'castleCustom_name_':'DecoBaseCustom_name_')+String(nameId).padStart(2,'0');
  const nameCut=part===2?0:1,nameSheet=r.assets?.getSheet?.(stem),nameRect=nameSheet?.cuts?.[nameCut];
  if(nameRect)sprite(r,stem,nameCut,A+327-Math.floor(nameRect.width/2),192-Math.floor(nameRect.height/2),nameRect.width,nameRect.height);
  else text(r,part===0?(CANNON_NAMES[nameId]??'にゃんこ砲'):(CANNON_NAMES[nameId]??'にゃんこ砲')+'の'+PART_NAMES[part],A+327,192,{size:22,align:'center'});
  equipFrame(r,A+423,194,285,204,80,81);
  const maxOffset=r.session?.misc?.equipmentScrollMax?.(part)??0,saved=clamp(o.equipOffset,0,maxOffset);
  const offset=r.scrollOffset?.('equipment',saved)??saved;
  const c=r.ctx;c.save();c.beginPath();c.rect?.(A+423,196,285,201);c.clip?.();
  try{
    for(let i=0;i<options.length;i++){
      const option=options[i],x=A+433+86*(i%3),y=205+98*Math.floor(i/3)-offset;
      if(y+80<=196||y>=397)continue;
      equipFrame(r,x,y,79,80,82,83);
      if(typeof r.assets?.drawCastlePartThumb==='function')
        r.assets.drawCastlePartThumb(r.ctx,option,x,y,79,80);
      else r.assets?.drawCannonPart?.(r.ctx,option,x+8,y+2,63,70);
      if(option.equipped)T(87,x-A+26,y-2,55,38);
      if(option.id!==0&&option.level>0){
        const cap=r.session?.misc?.recipe?.({id:option.id,part,mix:false})?.cap;
        if(Number.isFinite(cap)&&option.level>=cap)T(95,x-A+44,y+67,35,15);
        else {
          // 0065e278: slot0x510 copied from slot0x330 by scene loader006b2688;
          // img024_ja cut0..9 at float0.47619048, 12px digit step, original Lv cut88.
          const v=String(option.level),start=x+79-(v.length-1)*12-14;
          T(88,start-A-23,y+69,23,19);
          for(let j=0;j<v.length;j++)sprite(r,'img024_ja',Number(v[j]),start+j*12,y+68,30*.47619048,42*.47619048);
        }
      }
      const top=Math.max(196,y),bottom=Math.min(397,y+80);
      if(bottom>top&&y>193&&y<318)dispatch(r,box(x,top,79,bottom-top),'ototo.equip',{part,id:option.id},'装備 '+(CANNON_NAMES[option.id]??'にゃんこ砲'),CAMP_NATIVE_INPUT.equipmentButton);
    }
  }finally{c.restore();}
  // Native selected tab is composited last (0065fa7c).
  const native=tabOrder.indexOf(part),y=177+72*native;
  const tint=options.length<2?'gray':null;
  T(89+native,723,y,71,69,{tint});const labels=[48,49,46],icons=[30,32,28],heights=[28,29,29];
  T(104+native,723+(71-icons[native])/2,y+24-heights[native]/2,icons[native],heights[native],{tint});
  T(92+native,723+(71-labels[native])/2,y+40,labels[native],27,{tint});
  for(const [n,p] of tabOrder.entries()){
    const enabled=(r.session?.misc?.equipmentOptions?.(p)??[]).length>=2;
    dispatch(r,box(A+723,177+72*n,71,69),enabled?'ototo.equipmentPart':'_camp.noop',{part:p},PART_NAMES[p],enabled?CAMP_NATIVE_INPUT.equipmentTab:CAMP_NATIVE_INPUT.equipmentDisabledTab);
  }
  if(maxOffset>0){
    const track=box(A+690,206,36,182);
    nativeScrollThumb(r,track,196,294,offset,r.scrollRail?.('equipment'));
    r.scrollZone?.({id:'equipment',rect:box(A+403,173,345,265),track,view:196,content:294,max:maxOffset,offset:saved,threshold:9,action:'ototo.equipmentScrollTo'});
    if(offset>0)dispatch(r,box(track.x,track.y,track.w,91),'ototo.equipmentScroll',{delta:-98},'前の装備');
    if(offset<maxOffset)dispatch(r,box(track.x,track.y+91,track.w,91),'ototo.equipmentScroll',{delta:98},'次の装備');
  }
  T(99,685,94,68,68);dispatch(r,box(A+685,94,68,68),'ototo.equipmentClose',{},'砲装備 閉じる',CAMP_NATIVE_INPUT.equipmentButton);
  T(103,242,134,26,26);dispatch(r,box(A+222,114,66,66),'ui.notice',{label:'右側のタブで装備するパーツを切り替えます。\n中央のアイコンから装備を変更できます。'},'砲装備について');
  equipFrame(r,A+30,453,899,126,84,85);
  const d=r.session?.misc?.tables?.descriptions??{};
  const opt=(p)=>r.session?.misc?.equipmentOptions?.(p)?.find(v=>v.id===eq[p]);
  const desc=[d[eq[0]]?.[9],(opt(2)?.level??0)>0?d[eq[2]]?.[15]:d[eq[2]]?.[8],(opt(1)?.level??0)>0?d[eq[1]]?.[14]:d[eq[1]]?.[7]];
  for(let i=0;i<desc.length;i++){
    const line=String(desc[i]??'').split(/<br\s*\/?\s*>/i)[0];if(!line)continue;
    const sz=30,w=Math.min(810,lineWidth(r,line,sz)),xx=A+479-w/2;
    T(104+i,xx-A-30,467+36*i,30,29);
    text(r,line,xx,465+36*i,{size:sz,baseline:'top',align:'left',outline:false,color:'#fff',maxWidth:810});
  }
}

export function drawOtotoPanels(r,o){
  if(phase(r)!=='ototo')return;
  const isSelection=o.modal==='select'||o.modal==='equip',isEquipment=o.modal==='equipment';
  if(!isSelection)materialBar(r,o);
  if(o.state===11)ototoStartAnimation(r,o);
  else if(o.state===12 && !o.completionPending)ototoBusy(r,o);
  else if(o.state===13&&o.completionPending&&o.job&&o.leader?.mode===3&&!o.modal){
    // 00651104 L585–664: a release anywhere on the camp skips the run.
    r.clearHits?.();dispatch(r,box(0,0,r.W,r.H),'ototo.skip',{},'完了演出スキップ',CAMP_NATIVE_INPUT.releaseOnly);
  }
  // idle / completed leader is the actual hit target; no generic floating square button.
  if((o.state===10||o.state===12)&&r.session?.misc?.equipmentAvailable?.()){
    sprite(r,CAMP_SHEET,326,r.W-88,68,64,71);
    if(!o.modal)dispatch(r,box(r.W-98,68,85,71),'ototo.equipmentOpen',{},'砲装備',CAMP_NATIVE_INPUT.equipmentButton);
  }
  if(isSelection){ototoSelection(r,o);materialBar(r,o);}
  if(isEquipment)drawEquipment(r,o);
  if(o.modal==='complete'){
    const job=o.completion??{},v=jobVisual(r,o,job,true);
    commonPopup(r,ototoCompletionLines(r,job,v),'ototo.ack',{flashFrame:finite(o.frame),input:CAMP_NATIVE_INPUT.ototoAck});
  }
  if(o.modal==='info')resultPanel(r,'オトート開発隊',null,'ototo.close');
}
// オトートUIの後、最後に神社モーダルを描画。
export function drawMiscPanels(r) {
  const m=misc(r);
  if(m.ototo)drawOtotoPanels(r,m.ototo);
  if(m.bag?.modal&&!m.shrine?.modal)drawBagModal(r,m.bag);
  if(m.shrine?.modal==='menu')drawShrineMenu(r,m.shrine);
  else if(m.shrine?.modal)drawShrineResult(r,m.shrine);
}
export const campPanelKnownLimits = Object.freeze([
  '画面の全ピクセル・全フレーム実機照合は未実施',
  '一部画像アンカー・オトート開始の5cut配列は未確定。神社rootHeightはraw config[3]で確定、補助huki001_omikuziは原本対応済み',
  '未入手素材は代替イラストを生成せず、枠・文字で状態を表示',
  'オトート原本の606×345カード、隣接80%縮小、材料・ヘッダー・操作位置を復元。送り間隔、点、説明・砲素材・全装備画面は未証明',
  '袋と砲装備は原本範囲のドラッグ・スクロールバーに対応。指を離した後の慣性挙動は未実装',
  '音は導入済み・ユーザー指定のローカル素材のみ。外部ゲーム・広告・決済とは通信しない'
]);
