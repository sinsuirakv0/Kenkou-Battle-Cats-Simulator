import {battleFont} from '../../../native-font.js';
import {campReturnTapScale} from './camp-return-motion.js';
import {INARI_MODEL} from './camp-expedition.js';
import {CAMP_NATIVE_INPUT} from './camp-input-spec.js';
import {campExpeditionWipe,campOtotoWipe,campTransitionBlocksInput,drawCampWipe} from './camp-wipe.js';
import {campTrackOffset} from './camp-list-scroll.js';
import {AREA_SPACING,campAreaIndex,advanceCampArea} from './camp-area-scroll.js';
import {campPagerGeometry,campPagerHit,campPagerIndex,drawCampPager,campOtotoPagerCards,CAMP_OTOTO_PAGER} from './camp-pager.js';
import {createCampSlide,campSwipeAngle,campSlideOffset,holdCampSlide,releaseCampSlide,advanceCampSlide,requestCampSlide} from './camp-slide.js';
import {drawCampFooter,drawCampNotification,drawCampNavigation,drawCampHeader,drawCampDialog} from './camp-chrome.js';
import {drawShrineBackground, drawOtotoActors, drawBagActors, drawShrineEffects, drawMiscPanels, drawOtotoPanels} from './camp-panels.js';

const UI='img060_01';
const MODES=['ちょいと探検','ぼちぼち探検','じっくり探検'];
const HOURS=[1,3,6];
const CLIPS=['actionL','actionR','happy','runL','runR','success00','success01','waitL','waitR','walkL','walkR'];
const asInt=v=>Number.isFinite(Number(v))?Math.trunc(Number(v)):0;
const cap=(v,min,max)=>Math.min(max,Math.max(min,v));
const posRect=(x,y,w,h)=>({x,y,w,h});
const validRect=v=>v && [v.x,v.y,v.w,v.h].every(Number.isFinite) && v.w>0 && v.h>0;
export function formatCampTime(seconds){
  const s=asInt(seconds);
  const z=n=>String(Math.max(0,n)).padStart(2,'0');
  return [z(Math.trunc(s/3600)),z(Math.trunc((s%3600)/60)),z(s%60)].join(':');
}
export function campViewport(pixelWidth,pixelHeight,W=960,H=640){
  const s=Math.min(pixelWidth/W,pixelHeight/H);
  return {scale:s,x:(pixelWidth-W*s)/2,y:(pixelHeight-H*s)/2,W,H};
}
export function mapCampPointer(clientX,clientY,canvas,view){
  const r=canvas.getBoundingClientRect();
  if(!r.width||!r.height||!view.scale)return null;
  return {x:((clientX-r.left)*canvas.width/r.width-view.x)/view.scale,y:((clientY-r.top)*canvas.height/r.height-view.y)/view.scale};
}
const contains=(p,r,inclusive=false)=>p&&p.x>=r.x&&p.y>=r.y&&(inclusive?p.x<=r.x+r.w&&p.y<=r.y+r.h:p.x<r.x+r.w&&p.y<r.y+r.h);
const getMemberId=v=>v?.id??v?.memberId??v;
function crop(sheet,id){
  const rect=sheet?.cuts instanceof Map?sheet.cuts.get(id):sheet?.cuts?.[id];
  if(!rect)return null;
  const a=Array.isArray(rect)?rect:[rect.x,rect.y,rect.width??rect.w,rect.height??rect.h];
  if(!a.slice(0,4).every(Number.isFinite)||a.length<4||a[2]===0||a[3]===0)return null;
  return a.slice(0,4);
}
export function nativeCampSprite(ctx,sheet,id,x,y,w,h,options={}){
  const cut=crop(sheet,id);
  if(!cut||!sheet.image||![x,y].every(Number.isFinite))return false;
  const [sx,sy,sw,sh]=cut;
  w=w??Math.abs(sw);h=h??Math.abs(sh);
  if(![w,h].every(Number.isFinite)||!w||!h)return false;
  // 負の描画幅は原本の右アンカー。切り出し側の符号はサンプル方向を独立に反転する。
  const srcW=Math.abs(sw),srcH=Math.abs(sh);
  const left=Math.min(sx,sx+sw),top=Math.min(sy,sy+sh);
  const iw=sheet.image.naturalWidth||sheet.image.width,ih=sheet.image.naturalHeight||sheet.image.height;
  if(!iw||!ih)return false;
  // 原本の符号・範囲外切り出しの余白を保つ。
  const clipL=cap(left,0,iw),clipT=cap(top,0,ih);
  const clipR=cap(left+srcW,0,iw),clipB=cap(top+srcH,0,ih);
  if(clipL>=clipR||clipT>=clipB)return false;
  const dx=sw<0?(left+srcW-clipR)/srcW:(clipL-left)/srcW;
  const dy=sh<0?(top+srcH-clipB)/srcH:(clipT-top)/srcH;
  const dw=Math.abs(w),dh=Math.abs(h),clippedW=(clipR-clipL)/srcW*dw,clippedH=(clipB-clipT)/srcH*dh;
  ctx.save();
  try{
    ctx.globalAlpha*=Number.isFinite(options.alpha)?cap(options.alpha,0,1):1;
    ctx.translate(x,y);ctx.scale(Math.sign(w),Math.sign(h));
    ctx.translate(dx*dw,dy*dh);
    if(sw<0){ctx.translate(clippedW,0);ctx.scale(-1,1);}
    if(sh<0){ctx.translate(0,clippedH);ctx.scale(1,-1);}
    const tex=isolatedCrop(sheet.image,clipL,clipT,clipR-clipL,clipB-clipT);
    const color=normalizeTint(options.tint),tinted=color&&tex?tintedCrop(tex,color):null;
    if(color&&!tinted)ctx.filter=color[0]===color[1]&&color[1]===color[2]?'brightness('+color[0]/255+')':'grayscale(1) sepia(1) saturate(10000%) hue-rotate(322deg)';
    if(tex)ctx.drawImage(tinted??tex,0,0,clippedW,clippedH);
    else ctx.drawImage(sheet.image,clipL,clipT,clipR-clipL,clipB-clipT,0,0,clippedW,clippedH);
    return true;
  }catch{return false;}finally{ctx.restore();}
}
function makeRender(ctx,session,assets,ui,onHit,W,H){
  const snapshot=session.state,missing=new Set(),hits=[],scrollZones=[];
  const sprite=(sheet,id,x,y,w,h,opts={})=>{
    let entry;
    try{entry=assets?.getSheet?.(sheet);}catch{/* 読込診断はloader側 */}
    if(!nativeCampSprite(ctx,entry,id,x,y,w,h,opts)){
      missing.add(sheet+':'+id);return false;
    }
    return true;
  };
  const spritePart=(sheet,id,part,x,y,w,h,opts={})=>{
    const entry=assets?.getSheet?.(sheet),src=crop(entry,id);
    if(!src||!part||Math.min(part.x,part.x+part.w)<0||Math.min(part.y,part.y+part.h)<0||
      Math.max(part.x,part.x+part.w)>src[2]||Math.max(part.y,part.y+part.h)>src[3])return false;
    return nativeCampSprite(ctx,{image:entry.image,cuts:[[src[0]+part.x,src[1]+part.y,part.w,part.h]]},0,x,y,w,h,opts);
  };
  // Use the battle canvas font for every dynamically rendered camp glyph.
  // Atlas glyphs are sprites; they never pass through this adapter.
  const text=(value,x,y,opts={})=>{
    ctx.save();
    try{
      ctx.font=battleFont(opts.size??20);
      ctx.textAlign=opts.align??'left';ctx.textBaseline=opts.baseline??'middle';
      ctx.globalAlpha*=Number.isFinite(opts.alpha)?cap(opts.alpha,0,1):1;
      if(opts.stroke){ctx.strokeStyle=typeof opts.stroke==='string'?opts.stroke:'#111';ctx.lineWidth=opts.strokeWidth??3;ctx.lineJoin='round';ctx.strokeText(String(value??''),x,y,opts.maxWidth??1e5);}
      ctx.fillStyle=opts.color??'#222';ctx.fillText(String(value??''),x,y,opts.maxWidth??1e5);
    }finally{ctx.restore();}
  };
  const measureText=(value,opts={})=>{
    ctx.save();try{ctx.font=battleFont(opts.size??20);return ctx.measureText(String(value??'')).width;}finally{ctx.restore();}
  };
  const panel=(rect,opts={})=>{
    if(!validRect(rect))return;
    ctx.save();ctx.beginPath();
    const r=cap(opts.radius??6,0,Math.min(rect.w,rect.h)/2);
    if(typeof ctx.roundRect==='function')ctx.roundRect(rect.x,rect.y,rect.w,rect.h,r);
    else ctx.rect(rect.x,rect.y,rect.w,rect.h);
    ctx.fillStyle=opts.fill??'#fff7d9';ctx.fill();
    if(opts.stroke!==false){ctx.strokeStyle=opts.stroke??'#67482d';ctx.lineWidth=opts.lineWidth??2;ctx.stroke();}
    ctx.restore();
  };
  const hit=(rect,action,label='',input=null)=>{
    if(validRect(rect)&&action&&typeof action.type==='string'){
      hits.push({rect:{...rect},action:{...action},label:String(label||action.type),input});
    }
  };
  const actor=(model,clip,frame,x,y,opts={})=>{
    if(![frame,x,y].every(Number.isFinite))return false;
    try{
      if(assets?.drawActor?.(ctx,model,clip,frame,x,y,opts)===true)return true;
    }catch{/* 未取得・未対応素材は明示する */}
    missing.add(model+':'+clip);
    // 原画未取得状態を忠実な描画として扱わない。
    const label=opts.label??model;
    panel(posRect(x-35,y-64,70,52),{fill:'#ffffffaa',stroke:'#666',radius:8});
    text(label,x,y-40,{size:12,align:'center',maxWidth:66});
    return false;
  };
  const r={ctx,W,H,scrollZones,scroll:ui.view==='ototo'?W:0,view:ui.view,frame:asInt(snapshot.expedition?.frame??snapshot.clock?.frame),snapshot,session,assets,sprite,spritePart,text,measureText,panel,hit,actor,missing,hits,finalOverlays:[]};
  // モーダル表示中は背後の当たり判定を消す。
  r.clearHits=()=>{hits.length=0;scrollZones.length=0;};
  r.scrollZone=(zone)=>{if(zone?.max>0&&validRect(zone.rect))scrollZones.push(zone);};
  r.scrollOffset=(id,value)=>ui.scrollDrag?.zone.id===id?ui.scrollDrag.offset:value;
  r.scrollHeld=id=>ui.scrollDrag?.zone.id===id;
  r.scrollRail=id=>ui.scrollDrag?.zone.id===id&&ui.scrollDrag.rail;
  r.nativePopup=rect=>nativePopup(r,rect);
  r.compositePanel=(layout,left,top,k=1)=>compositeWindow(r,layout,left,top,k);
  r.button=(label,rect,action,opts={})=>{
    if(!sprite(UI,opts.disabled?8:7,rect.x,rect.y,rect.w,rect.h)){
      panel(rect,{fill:opts.disabled?'#b5b3ad':'#f5ce55',stroke:'#705628',radius:8});
    }
    text(label,rect.x+rect.w/2,rect.y+rect.h/2,{align:'center',bold:true,size:opts.size??21,maxWidth:rect.w-12,color:opts.disabled?'#555':'#352813'});
    if(!opts.disabled)hit(rect,action,label);
  };
  r.confirm=(label,action)=>({type:'ui.confirm',label,action});
  r.overlay=()=>{ctx.fillStyle='rgba(0,0,0,'+(178/255)+')';ctx.fillRect(0,0,W,H);r.clearHits();};
  return r;
}
const popupCache=new WeakMap();
function nativePopup(r,rect){
  // Native common window atlas slot +8 from 00b41728, cut0 vertically three-sliced.
  const sheet=r.assets?.getSheet?.('img005_ja'),c=crop(sheet,0);
  if(c&&sheet.image&&c[2]>0&&c[3]>10){
    const [sx,sy,sw,sh]=c;
    // Compose the three vertical slices at integer logical resolution. In particular,
    // popup text-width dependent resizing must not expose backdrop seams.
    const w=Math.max(1,Math.round(rect.w)),h=Math.max(1,Math.round(rect.h));
    let map=popupCache.get(sheet.image);
    if(!map){map=new Map();popupCache.set(sheet.image,map);}
    const key=w+'x'+h;let canvas=map.get(key);
    if(!canvas){
      try{
        canvas=integerCanvas(w,h);
        const g=canvas?.getContext('2d');
        const top=isolatedCrop(sheet.image,sx,sy,sw,5),body=isolatedCrop(sheet.image,sx,sy+5,sw,sh-10),bottom=isolatedCrop(sheet.image,sx,sy+sh-5,sw,5);
        const edge=Math.max(1,Math.min(Math.floor(h/2),Math.round(5*w/sw)));
        if(g&&top&&body&&bottom&&h>=2*edge){
          g.drawImage(top,0,0,w,edge);
          if(h>2*edge)g.drawImage(body,0,edge,w,h-2*edge);
          g.drawImage(bottom,0,h-edge,w,edge);
          if(map.size>=16)map.delete(map.keys().next().value);
          map.set(key,canvas);
        }else canvas=null;
      }catch{canvas=null;}
    }
    if(canvas){r.ctx.drawImage(canvas,rect.x,rect.y,rect.w,rect.h);return true;}
    // Canvas-less test fallback uses the original atlas.
    const edge=Math.max(1,Math.min(rect.h/2,5*rect.w/sw));
    r.ctx.drawImage(sheet.image,sx,sy,sw,5,rect.x,rect.y,rect.w,edge);
    r.ctx.drawImage(sheet.image,sx,sy+5,sw,sh-10,rect.x,rect.y+edge,rect.w,rect.h-2*edge);
    r.ctx.drawImage(sheet.image,sx,sy+sh-5,sw,5,rect.x,rect.y+rect.h-edge,rect.w,edge);
    return true;
  }
  r.missing.add('img005_ja:0');
  r.panel(rect,{fill:'#201d14',stroke:'#f5dd9b',radius:10,lineWidth:4});
  return false;
}
// Source packets are composed at integer logical resolution before a single filtered
// canvas draw. Separately scaled neighboring packets can expose the backdrop on a
// fractional destination pixel even when their mathematical coordinates meet exactly.
const frameCache=new WeakMap();
const rasterCropCache=new WeakMap();
const tintCropCache=new WeakMap();
function integerCanvas(w,h){
  if(typeof OffscreenCanvas==='function')return new OffscreenCanvas(w,h);
  if(typeof document!=='undefined'){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
  return null;
}
function isolatedCrop(image,x,y,w,h){
  if(!image||![x,y,w,h].every(Number.isInteger)||w<=0||h<=0||w*h>16*1024*1024)return null;
  let map=rasterCropCache.get(image);
  if(!map){map=new Map();rasterCropCache.set(image,map);}
  const key=[x,y,w,h].join(',');
  if(map.has(key))return map.get(key);
  const canvas=integerCanvas(w,h),ctx=canvas?.getContext('2d');
  if(!ctx)return null;
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(image,x,y,w,h,0,0,w,h);
  // Individual atlas caches bounded by both pixel budget and cut count. Avoid
  // repeated allocation while keeping runtime-specified crops bounded.
  let pixels=w*h;
  for(const v of map.values())pixels+=v.width*v.height;
  while(map.size&&(map.size>=512||pixels>16*1024*1024)){
    const first=map.keys().next().value,v=map.get(first);pixels-=v.width*v.height;map.delete(first);
  }
  map.set(key,canvas);return canvas;
}
function normalizeTint(tint){
  if(tint==='red')return [255,0,0];
  if(tint==='gray')return [128,128,128];
  if(Array.isArray(tint)&&tint.length===3&&tint.every(n=>Number.isInteger(n)&&n>=0&&n<=255))return tint;
  if(typeof tint==='string'&&/^#[\da-f]{6}$/i.test(tint))return [1,3,5].map(i=>parseInt(tint.slice(i,i+2),16));
  return null;
}
function tintedCrop(source,rgb){
  let map=tintCropCache.get(source);
  if(!map){map=new Map();tintCropCache.set(source,map);}
  const key=rgb.join(',');
  if(map.has(key))return map.get(key);
  try{
    const w=source.width,h=source.height;
    const canvas=integerCanvas(w,h),ctx=canvas?.getContext('2d',{willReadFrequently:true});
    if(!ctx||typeof ctx.getImageData!=='function'||typeof ctx.putImageData!=='function')return null;
    ctx.drawImage(source,0,0);
    const im=ctx.getImageData(0,0,w,h);
    if(!im?.data)return null;
    // Native modulation RGB × channel/255, original alpha untouched.
    const d=im.data;
    for(let i=0;i<d.length;i+=4)for(let j=0;j<3;j++)d[i+j]=Math.round(d[i+j]*rgb[j]/255);
    ctx.putImageData(im,0,0);
    if(map.size>=8)map.delete(map.keys().next().value);
    map.set(key,canvas);return canvas;
  }catch{return null;}
}
function isolatedFrameCut(sheet,id){
  const c=crop(sheet,id);
  if(!c||!c.every(Number.isInteger)||c[2]<=0||c[3]<=0)return null;
  return isolatedCrop(sheet.image,...c);
}
function compositePacket(ctx,sheet,[id,x,y,w,h,opts={}]){
  const c=opts.part&&crop(sheet,id),part=opts.part;
  const src=part?c&&isolatedCrop(sheet.image,c[0]+part.x,c[1]+part.y,part.w,part.h):isolatedFrameCut(sheet,id);
  if(!src)return false;
  const color=normalizeTint(opts.tint),cut=color?tintedCrop(src,color)??src:src;
  ctx.save();
  try{ctx.globalAlpha*=Number.isFinite(opts.alpha)?cap(opts.alpha,0,1):1;ctx.translate(x,y);ctx.scale(Math.sign(w),Math.sign(h));ctx.drawImage(cut,0,0,Math.abs(w),Math.abs(h));}
  finally{ctx.restore();}
  return true;
}
export const CAMP_WINDOW_LAYOUTS=Object.freeze({
  active:{width:358,height:426,packets:[[3,45,0,268,426],[3,313,0,-45,426],[2,0,0,45,426],[2,358,0,-45,426]]},
  activeEvent:{width:358,height:65,packets:[[212,41,0,276,65],[212,317,0,-20,65],[211,0,0,41,65],[211,358,0,-41,65]]},
  selection:{width:606,height:375,packets:[[1,41,0,524,375],[1,566,0,-20,375],[0,0,0,41,375],[0,606,0,-41,375]]},
  selectionEvent:{width:606,height:65,packets:[[212,41,0,524,65],[212,566,0,-20,65],[211,0,0,41,65],[211,606,0,-41,65]]},
  diary:{width:920,height:400,packets:[[5,25,0,780,400],[5,715,0,200,400],[4,0,0,25,400],[4,920,0,-25,400]]},
});
function compositeWindow(r,layout,left,top,k=1){
  const def=typeof layout==='string'?CAMP_WINDOW_LAYOUTS[layout]:layout;
  const name=def?.sheet??UI,sheet=r.assets?.getSheet?.(name);
  if(!def||!sheet?.image){r.missing.add(name+':'+(def?.key??layout));return false;}
  if(!Number.isInteger(def.width)||!Number.isInteger(def.height)||def.width<=0||def.height<=0||def.width*def.height>4*1024*1024||!Array.isArray(def.packets)||def.packets.length>64)return false;
  const cacheKey=JSON.stringify([def.key??layout,def.width,def.height,def.packets]);
  let byLayout=frameCache.get(sheet.image);
  if(!byLayout){byLayout=new Map();frameCache.set(sheet.image,byLayout);}
  let canvas=byLayout.get(cacheKey);
  if(!canvas){
    try{
      canvas=integerCanvas(def.width,def.height);
      const ctx=canvas?.getContext('2d');
      if(ctx&&def.packets.every(packet=>compositePacket(ctx,sheet,packet))){
        let pixels=def.width*def.height;
        for(const v of byLayout.values())pixels+=v.width*v.height;
        while(byLayout.size&&(byLayout.size>=32||pixels>16*1024*1024)){
          const first=byLayout.keys().next().value,v=byLayout.get(first);pixels-=v.width*v.height;byLayout.delete(first);
        }
        byLayout.set(cacheKey,canvas);
      }else canvas=null;
    }catch{canvas=null;}
  }
  if(canvas){
    r.ctx.drawImage(canvas,left,top,def.width*k,def.height*k);return true;
  }
  // Canvas-less unit mocks and obsolete hosts retain the same source packet coordinates.
  return def.packets.map(([id,x,y,w,h,opts])=>opts?.part?r.spritePart(name,id,opts.part,left+x*k,top+y*k,w*k,h*k,opts):r.sprite(name,id,left+x*k,top+y*k,w*k,h*k,opts)).every(Boolean);
}
function centeredSprite(r,sheet,id,x,y,w,h,opts={}){
  const entry=r.assets?.getSheet?.(sheet),row=crop(entry,id);
  w=w??Math.abs(row?.[2]??0);h=h??Math.abs(row?.[3]??0);
  if(w<=0||h<=0)return r.sprite(sheet,id,x,y,w,h,opts);
  return r.sprite(sheet,id,x-w/2,y-h/2,w,h,opts);
}
function atlasNumber(r,x,y,value,{small=false,min=1,right=true,step=small?10:16,alpha=1,tint}={}){
  const chars=String(Math.max(0,asInt(value))).padStart(min,'0');
  const w=small?10:18,h=small?14:27,first=small?27:17;
  const left=right?x-step*chars.length:x;
  for(let i=0;i<chars.length;i++){
    if(!r.sprite(UI,first+Number(chars[i]),left+i*step,y,w,h,{alpha,tint}))
      r.text(chars[i],left+i*step+w/2,y+h/2,{size:h,bold:true,align:'center',color:'#fff',stroke:true,alpha});
  }
}
function areaSheet(area){
  const number=Number(area?.assetNumber);
  if(!Number.isInteger(number)||number<0||number>99)return null;
  return 'gama_map_'+(area.event?'event_':'')+String(number).padStart(2,'0');
}
function allAreas(r){
  const e=r.snapshot.expedition??{};
  const a=r.session.expedition?.areas?.()??e.areas??[];
  return Array.isArray(a)?a:[];
}
function itemAmount(r,id){return asInt(r.snapshot.inventory?.[id]??r.snapshot.inventory?.get?.(id));}
function itemLabel(r,id){
  const source=r.session.expedition?.itemName?.(Number(id))??r.session.itemName?.(Number(id));
  return source??({6:'XP',22:'ネコカン',55:'ネコビタンA',56:'ネコビタンB',57:'ネコビタンC'}[id]??('アイテム '+id));
}
function statePhase(e){return e.phase??({0:'idle',1:'departing',2:e.remaining<=0?'return-ready':'exploring',3:'returning',4:'diary',5:'result',6:'level'}[e.topState]??'idle');}
function drawBackground(r){
  if(r.assets?.drawCampBackground?.(r.ctx,{W:r.W,H:r.H,scroll:r.scroll,view:r.view,clock:r.snapshot.clock})===true)return;
  // 原本背景・昼夜時刻が未確認の場合は明示した中立色だけを描画する。
  const g=r.ctx.createLinearGradient(0,0,0,r.H);
  g.addColorStop(0,'#66788a');g.addColorStop(.77,'#b6bec2');g.addColorStop(.78,'#818678');g.addColorStop(1,'#696b62');
  r.ctx.fillStyle=g;r.ctx.fillRect(0,0,r.W,r.H);
  r.missing.add('camp-background');
  r.text('背景素材・時刻別描画は未確認',r.W/2,r.H-18,{align:'center',size:13,color:'#fff',stroke:'#444'});
}
function drawCampProps(r){
  // 006b7854 JP16.1.1 DAT_002c50f8 complete bytes 9a9999999999e93f = f64 .8.
  const anchor=Math.trunc(.8*r.W-130-r.scroll);
  // Tent's original one-shot track ends at 45; fire's independent 0..80 counter loops.
  const env=r.snapshot.campProps??{tent:60,fire:0};
  r.actor('img060_gamatoto_camp_001','img060_gamatoto_camp_001',Math.min(45,Math.max(0,asInt(env.tent))),anchor+138,344,{label:'テント'});
  r.actor('img060_gamatoto_fire_001','img060_gamatoto_fire_001',Math.max(0,asInt(env.fire)),anchor,410,{label:'焚火'});
}
function drawGamaActors(r){
  if(r.view!=='expedition'&&!r.moving)return;
  const e=r.snapshot.expedition??{},top=asInt(e.topState),phase=statePhase(e);
  if(top===2)return; // 探検中は通常の隊員群を抑止し、地図内の隊長は別描画。
  if([4,5,6].includes(top)&&e.great&&Number.isInteger(e.greatEffectFrame)&&e.greatEffectFrame>=0&&e.greatEffectFrame<70){
    const a=e.leader??{x:r.W/2,y:460};
    r.actor('img060_success01_effect01','success01',e.greatEffectFrame,asInt(a.x)-2*r.scroll,asInt(a.y)+60,{label:'大成功'});
  }
  // Yの安定昇順。同じYは元slot順を保つ。
  const active=(e.actors??[]).filter(a=>Number.isFinite(a?.x)&&Number.isFinite(a?.y)&&asInt(a.id)>0).map((a,i)=>({...a,_i:i}));
  const occupied=new Set(active.map(a=>a.slot));
  const regular=[...active,...(e.retiringMembers??[]).filter(a=>!occupied.has(a.slot)).map(a=>({...a,retiring:true}))];
  regular.sort((a,b)=>a.y-b.y||asInt(a.slot??a._i)-asInt(b.slot??b._i));
  const members=e.members??[];
  const draw=(a,model,opts={})=>{
    const clip=typeof a.clip==='string'?a.clip:CLIPS[a.clip]??'waitL';
    const x=asInt(a.x)-r.scroll,y=asInt(a.y);
    r.actor(model,clip,Math.max(0,asInt(a.frame)),x,y,opts);
    if(top===0&&phase==='idle'&&!e.transition&&opts.memberId>0){
      const action={type:'ui.member',memberId:opts.memberId};
      r.hit(posRect(x-60,y-120,120,120),action,opts.label,CAMP_NATIVE_INPUT.common);
      const isSuccess=clip==='success00'||clip==='success01';
      r.hit(posRect(x+(isSuccess?80:-105),y-130,60,60),action,opts.label,CAMP_NATIVE_INPUT.common);
    }
  };
  for(const a of regular){
    if(a.retiring){
      draw({...a,clip:'runR'},'gamatotoMembers',{rarity:a.rarity,textureIndex:a.rarity+2,textureVerified:true,label:'退場中の隊員'});
      continue;
    }
    const member=members.find(m=>getMemberId(m)===a.id)??{};
    const rarity=Number(member.rarity??a.rarity);
    draw(a,'gamatotoMembers',{memberId:a.id,rarity,textureIndex:Number.isInteger(rarity)&&rarity>=0&&rarity<5?rarity+2:undefined,textureVerified:Number.isInteger(rarity)&&rarity>=0&&rarity<5,label:member.name??'隊員 '+a.id});
  }
  const special=top===0&&!e.transition&&e.waitingInari?[e.waitingInari]:e.specialActors??[];
  // 006faba4 emits a single special actor between regular followers and leader.
  const a=special.find(v=>v.kind==='collabo')??special.find(v=>v.kind==='inari');
  if(a&&Number.isFinite(a.x)&&Number.isFinite(a.y)){
    const inari=a.kind==='inari'&&a.model===INARI_MODEL&&(a.nativeReturn===true||top===0&&a.nativeIdle===true||top===1&&a.nativeDeparture===true);
    draw(a,a.model,{label:inari?'いなり':a.name??'臨時隊員',...(inari?{textureVerified:true,textureStem:INARI_MODEL}:{})});
    if(inari&&top===0&&phase==='idle'&&!e.transition&&!r.ui.selection){
      const x=asInt(a.x)-r.scroll,y=asInt(a.y);
      r.hit(posRect(x-60,y-120,120,120),{type:'ui.specialMember',kind:'inari'},'いなり',
        {...CAMP_NATIVE_INPUT.common,releaseRect:posRect(x-30,y-120,60,120)});
    }
  }
  const leader=e.leader;
  if(leader&&Number.isFinite(leader.x)&&Number.isFinite(leader.y))draw(leader,'gamatoto',{scale:phase==='return-arrived'?campReturnTapScale(e.successCounter):1,costume:leader.costume??e.costume??2,textureIndex:leader.costume??e.costume??2,textureVerified:true,label:'ガマトト'});
  else r.actor('gamatoto','waitL',0,r.W/2-r.scroll,450,{costume:e.costume??2,textureIndex:e.costume??2,textureVerified:true,label:'ガマトト'});
  if(leader&&e.zoneBonusVisible)r.actor('gamatoto_bonus','gamatoto_bonus',asInt(e.zoneBonusFrame),asInt(leader.x)-r.scroll,asInt(leader.y),{label:'ゾーン'});
  if(leader&&((top===0&&!e.transition&&!r.ui.selection)||(top===3&&['success00','success01'].includes(leader.clip)))){
    const clip=top===0?'huki001_tizu':'huki001_kinkai';
    // 006e0380: bubble pose uses leader x/y and its independent counter.
    r.actor('huki001',clip,Math.max(0,asInt(leader.bubbleFrame)),leader.x-r.scroll,leader.y,{label:'吹き出し'});
  }
  drawLeaderGauge(r);
  if(!e.transition&&(top===0||phase==='return-arrived'&&e.returnTutorialSeen!==false)&&!r.ui?.selection){
    const a=leader??{x:r.W/2,y:450,clip:'waitL'};
    const action=phase==='return-arrived'?{type:'advance'}:{type:'_camp.open'};
    const label=phase==='return-arrived'?'探検日誌へ':'探検エリア選択';
    const input=phase==='return-arrived'?CAMP_NATIVE_INPUT.returnLeader:CAMP_NATIVE_INPUT.common;
    r.hit(posRect(a.x-60,a.y-120,120,120),action,label,input);
    r.hit(posRect(a.x+(['success00','success01'].includes(a.clip)?80:-105),a.y-130,60,60),action,label,input);
  }
}
function drawLeaderGauge(r){
  const e=r.snapshot.expedition??{},top=asInt(e.topState);
  if(r.view!=='expedition'&&!r.moving||top===2)return;
  const a=e.leader??{x:r.W/2,y:460};
  const x=asInt(a.x)-r.scroll,y=asInt(a.y),level=asInt(e.level??1);
  // 006e0380/0046d4c0 centered level label plus digits, spacing -2.
  const digits=String(level).length,numberWidth=digits*16+2;
  const labelX=Math.trunc(x-(35+numberWidth)/2),digitX=x+35-(35+numberWidth)/2;
  r.sprite(UI,14,labelX,y-190,35,27);
  atlasNumber(r,digitX,y-190,level,{right:false,step:16});
  if(level>=130){r.sprite(UI,186,x-29,y-162,59,25);return;}
  // Native inner background, transient pulse overlay, yellow actual value, frame last.
  const gx=x-43,gy=y-158;
  r.sprite(UI,16,gx,gy,86,17,{tint:'#000000',alpha:63/255});
  const actual=Number(e.levelFraction);
  const target=Number(e.gaugeStart??e.gaugeBefore);
  function fill(fraction,tint){
    if(!(fraction>0))return;
    r.ctx.save();r.ctx.beginPath();r.ctx.rect(gx,gy,Math.trunc(86*cap(fraction,0,1)),17);r.ctx.clip();
    r.sprite(UI,16,gx,gy,86,17,{tint});r.ctx.restore();
  }
  if(top===6&&Number.isFinite(target))fill(target,(asInt(a.frame)&3)<2?'#ffce00':'#ffc000');
  if(Number.isFinite(actual))fill(actual,'#ffde00');
  r.sprite(UI,15,x-45,y-160,90,19);
}
function drawZone(r,e){
  if(!(e.zone?.remaining>0&&e.zone?.runs>0))return;
  if(!centeredSprite(r,UI,392,r.W/2,38,218,72))r.text('ゾーン発動中！',r.W/2,35,{align:'center',size:24,bold:true,color:'#fff',stroke:true});
  // 006f3b6c L334–422, 006faee4: original four child digit sprites inside the badge.
  const seconds=Math.max(0,asInt(e.zone.remaining));
  const digits=(String(Math.floor(seconds/3600)).padStart(2,'0')+String(Math.floor(seconds%3600/60)).padStart(2,'0')).slice(-4);
  [-35,-22,30,43].forEach((dx,i)=>r.sprite(UI,393+Number(digits[i]),r.W/2+dx,42,17,25));
  if(!r.ui.selection&&!e.transition)r.hit(posRect(r.W/2-119,2,238,72),{type:'ui.zone'},'ゾーン詳細');
}
function activeMap(r,e){
  // 006ec348 描画座標。元の切り出しと描画寸法は異なることがある。
  const base=Math.trunc((r.W-960)/2),C=base-r.scroll;
  if(!compositeWindow(r,'active',C+301,78))r.panel(posRect(C+301,78,358,426));
  const area=allAreas(r).find(a=>Number(a.id)===Number(e.areaId)),sheet=areaSheet(area);
  if(area?.event)compositeWindow(r,'activeEvent',C+301,78);
  if(!sheet||!r.sprite(sheet,1,C+360,92,241,41))r.text(area?.name??'探検エリア',C+480,112,{align:'center',size:19,bold:true});
  if(!sheet||!r.sprite(sheet,0,C+348,155,265,160)){
    r.panel(posRect(C+348,155,265,160),{fill:'#e8e3cb',stroke:'#958b70',radius:4});
    r.text('エリア画像未取得',C+480,220,{align:'center',size:16});
  }else{
    // 006eb114 L216–226: initial world X=floor(W/2)*100, Y=0x733c (295px).
    // 006eca6c state2 sets clip7=waitL. Further movement is logic-owned; no invented sine path.
    const a=e.mapActor??{x:Math.floor(r.W/2),y:295,clip:'waitL',frame:r.frame%50};
    r.actor('gamatoto',a.clip??'waitL',Math.max(0,asInt(a.frame)),asInt(a.x)-r.scroll,asInt(a.y),{scale:.5,costume:e.costume??2,textureIndex:e.costume??2,textureVerified:true,label:'ガマトト'});
    if(e.zoneBonusVisible)r.actor('gamatoto_bonus','gamatoto_bonus',asInt(e.zoneBonusFrame),asInt(a.x)-r.scroll,asInt(a.y),{scale:.5,label:'ゾーン'});
  }
  const mode=cap(asInt(e.mode),0,2);
  if(!r.sprite(UI,69+mode,C+357,322,158,34))r.text(MODES[mode],C+435,340,{align:'center',size:17,bold:true});
  r.sprite(UI,40,C+527,329,23,23);
  r.sprite(UI,17+HOURS[mode],C+549,329,15,21);
  r.sprite(UI,39,C+564,328,39,23);
  if(!r.sprite(UI,42,C+348,361,264,45))r.panel(posRect(C+348,361,264,45),{fill:'#eee3c5'});
  const seconds=Math.max(0,asInt(e.remaining));
  atlasNumber(r,C+414,370,Math.floor(seconds/3600),{right:false});
  atlasNumber(r,C+481,370,Math.floor(seconds%3600/60),{min:2,right:false});
  atlasNumber(r,C+546,370,seconds%60,{min:2,right:false});
  for(let i=0;i<3;i++){
    const available=itemAmount(r,55+i)>0;
    r.sprite(UI,45+i,C+381+77*i,414,51,52);
    if(!r.assets?.getSheet?.(UI))r.text('−'+HOURS[i]+'h',C+406+77*i,440,{align:'center',bold:true});
    if(!r.sprite(UI,50,C+377+77*i,468,59,16))r.panel(posRect(C+377+77*i,468,59,16),{fill:'#ffffff',radius:1});
    const quantity=itemAmount(r,55+i),numX=C+407+77*i;
    // 006ec348: center alignment of × and stock together, digit pitch 10−2.
    const countWidth=String(quantity).length*8+2,totalWidth=countWidth+11,left=numX-totalWidth/2;
    const tint=available?undefined:'#c4c4c4';
    r.sprite(UI,37,left,469,11,14,{tint});
    atlasNumber(r,left+11,469,quantity,{small:true,right:false,step:8,tint});
    if(e.remaining>0&&!e.transition){
      const action=available?r.confirm('ネコビタン'+String.fromCharCode(65+i)+'を使用しますか？\n探検時間を'+HOURS[i]+'時間短くします',{type:'shorten',mode:i})
        :{type:'ui.notice',label:'ネコビタンが不足しています\nこの仮想プロフィールでは購入機能はありません'};
      r.hit(posRect(base+370+77*i,396,73,88),action,'時短 '+HOURS[i]+'h',CAMP_NATIVE_INPUT.common);
    }
  }
  if(e.remaining>0){
    if(!r.sprite(UI,38,C+570,163,32,32))r.text('↩',C+585,179,{align:'center',bold:true,size:28});
    if(!e.transition)r.hit(posRect(base+542,133,88,88),r.confirm('探検を中断して帰還しますか？\n※中断すると報酬を受け取れません',{type:'forceReturn'}),'強制帰還',CAMP_NATIVE_INPUT.common);
  }
}
// 006c336c / 006c35d0: active type6 course buttons advance a four-update RGB pulse.
export function campCoursePressTint(frame){return (asInt(frame)&3)<2?'#ff00ff':'#ffff00';}
function selectionPanel(r,ui,e){
  // 006e9e88 L28-49: black alpha127, current area and one neighbor on each side.
  r.ctx.fillStyle='rgba(0,0,0,0.4980392)';r.ctx.fillRect(0,0,r.W,r.H);r.clearHits();
  const list=allAreas(r).filter(a=>a.available!==false);
  if(!list.length){r.text('利用可能なエリアがありません',r.W/2,300,{align:'center',color:'#fff',stroke:true});return;}
  const index=Math.max(0,list.findIndex(a=>a.id===ui.areaId));
  if(ui.areaId==null||!list.some(a=>a.id===ui.areaId))ui.areaId=list[index].id;
  // 006e7264 L83–88 initializes BYTE_ARRAY_00360461+0xb = 0x272 = 626.
  const spacing=AREA_SPACING,drag=ui.drag??0,base=Math.trunc((r.W-960)/2);
  drawCampPager(r,campPagerGeometry(r.W,list.length),index,{isEvent:i=>list[i].event===true});
  for(const j of [index-1,index,index+1]){
    const area=list[j];if(!area)continue;
    const offset=(j-index)*spacing+drag;
    const k=1-Math.abs(offset)*100/spacing/500;
    const left=Math.trunc(r.W/2)+offset-303*k,top=484-375*k;
    const P=(sheet,id,x,y,w,h,opts={})=>r.sprite(sheet,id,left+x*k,top+y*k,w*k,h*k,opts);
    if(!compositeWindow(r,'selection',left,top,k))r.panel(posRect(left,top,606*k,375*k));
    if(area.event)compositeWindow(r,'selectionEvent',left,top,k);
    const sheet=areaSheet(area),map=posRect(left+34*k,top+88*k,265*k,160*k);
    if(!sheet||!P(sheet,1,182.5,12,241,41))r.text(area.name,r.W/2+offset,top+32*k,{size:22*k,align:'center',bold:true,stroke:true,color:'#fff'});
    if(!sheet||!P(sheet,0,34,88,265,160))r.panel(map,{fill:'#ece9d5'});
    if(area.locked){
      // 006ea138 draws the same crop in black at alpha179, retaining its transparency.
      if(!sheet||!P(sheet,0,34,88,265,160,{tint:'#000000',alpha:179/255})){
        r.ctx.fillStyle='rgba(0,0,0,'+(179/255)+')';r.ctx.fillRect(map.x,map.y,map.w,map.h);
      }
      P(UI,183,136.5,131,60,74);
    }
    P(UI,43,39,257,25,28);P(UI,48,65,257,160,26);P(UI,41,34,287,265,53);
    const ids=area.rewardItemIds??[];
    if(e.zoneBonusVisible)ids.slice(0,5).forEach((id,i)=>{
      if(Number(id)>=0&&Number(id)!==6&&Number(id)!==22)P(UI,403,30+i*50,275,74,76);
    });
    ids.slice(0,5).forEach((id,i)=>{if(Number(id)>=0&&!P('img060_02',Number(id),45+i*50,291,44,44))r.assets?.drawItem?.(r.ctx,Number(id),left+(45+i*50)*k,top+291*k,44*k,44*k);});
    for(let i=0;i<3;i++){
      P(UI,area.locked?8:7,315,88+i*93,256,67);
      const courseRect=posRect(base+482,187+i*93,276,87);
      if(j===index&&!area.locked&&!ui.areaMotion&&!ui.dialog&&Math.abs(drag)<1&&r.courseHeld?.(courseRect))
        P(UI,184,315,88+i*93,256,67,{tint:campCoursePressTint(ui.courseFlashFrame)});
      P(UI,69+i,348,101+i*93,191,41);
      P(UI,40,467,73+i*93,26,26);
      P(UI,17+HOURS[i],493,72+i*93,18,27);
      P(UI,39,511,72+i*93,48,28);
      if(j===index&&!ui.areaMotion&&Math.abs(drag)<1){
        const cond=area.condition,notice=cond?'解放条件：ユーザーランク'+cond.userRank+'以上'+(cond.type===1?' かつ ':' または ')+'ガマトトLv'+cond.level+'以上':'この探検エリアは未解放です';
        const action=area.locked?{type:'ui.notice',label:area.unlockNotice??notice}:r.confirm(area.name+' '+(e.courseNames?.[i]??MODES[i]+' '+HOURS[i]+'時間')+'\nに出発します',{type:'start',areaId:area.id,mode:i});
        r.hit(courseRect,action,MODES[i]+' '+HOURS[i]+'時間',area.locked?CAMP_NATIVE_INPUT.areaLocked:CAMP_NATIVE_INPUT.areaCourse);
      }
    }
    if(j===index&&!ui.areaMotion&&area.locked)r.hit(map,{type:'ui.notice',label:'この探検エリアは未解放です'},'未解放');
  }
  // Native carousel supports swipe; side arrow touch aids keyboard/desktop and is based on native slide cut 214.
  if(!ui.areaMotion&&index>0){r.sprite(UI,214,28,259,62,96);r.hit(posRect(8,235,112,144),{type:'_camp.page',delta:-1},'前のエリア');}
  if(!ui.areaMotion&&index<list.length-1){r.sprite(UI,214,r.W-28,259,-62,96);r.hit(posRect(r.W-120,235,112,144),{type:'_camp.page',delta:1},'次のエリア');}
  if(!ui.areaMotion&&Math.abs(drag)<1){
    // 006c3148 / 006c35d0: same type5 cut table recovered in three earlier revisions.
    const hit=posRect(base+728,74,88,88);
    r.sprite('img006_ja',9,base+738,84,67,67);
    if(!r.sprite('img006_ja',11,base+742,96,58,42))r.text('×',base+771,117,{align:'center',size:42,bold:true,color:'#fff',stroke:true});
    if(r.heldOver?.('_camp.close',hit))r.sprite('img006_ja',12+((ui.courseFlashFrame&3)>>1),base+738,84,67,67);
    r.hit(hit,{type:'_camp.close'},'閉じる',CAMP_NATIVE_INPUT.common);
  }
}
export function campDiarySlots(shown,frame){
  const n=Math.min(7,Math.max(0,asInt(shown)));
  const scroll=shown===1?4:cap(asInt(frame),0,4);
  const shift=Math.trunc(-scroll*112/10);
  return Array.from({length:n},(_,i)=>({index:shown-n+i,slot:7-n+i,y:191+shift+(7-n+i)*45}));
}
function diarySkipButton(r,e,b,{hitOnly=false}={}){
  const ready=asInt(e.frame)>=4&&!e.transition;
  if(!hitOnly){
    const rect=posRect(b+748,61,192,50);
    if(!r.sprite(UI,7,rect.x,rect.y,rect.w,rect.h))r.panel(rect,{fill:'#f5ce55'});
    if(!centeredSprite(r,UI,74,b+844,86,158,34))r.text('報酬受け取り',b+844,86,{align:'center',size:22,bold:true,color:'#352813'});
  }
  if(hitOnly&&ready)r.hit(posRect(b+736,33,216,116),{type:'skipDiary'},'日誌をスキップ（報酬受け取り）',CAMP_NATIVE_INPUT.common);
}
function diaryRows(r,e){
  r.overlay();
  const b=Math.trunc((r.W-960)/2);
  diarySkipButton(r,e,b);
  if(!compositeWindow(r,'diary',b+20,120))r.panel(posRect(b+20,120,920,400));
  if(!r.sprite(UI,6,b+278,70,403,84))r.text('ガマトト探検日誌',r.W/2,107,{align:'center',size:29,bold:true,color:'#efe3a9',stroke:'#25221a'});
  const reports=Array.isArray(e.diaryEntries)?e.diaryEntries:[];
  const shown=cap(asInt(e.diaryIndex),0,reports.length);
  r.ctx.save();r.ctx.beginPath();r.ctx.rect(b+69,177,848,270);r.ctx.clip();
  // 006eca6c shifts seven texture slots, newest entry starts at bottom.
  // 006faee4 renders slot y191+45*i with -11.2/update shift (0..4), width780+68.
  for(const slot of campDiarySlots(shown,e.frame)){
    const v=reports[slot.index],y=slot.y;
    if(!v||y>=447||y+29<=177)continue;
    const minute=asInt(v.minute),t=v.minute==null?'':String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
    if(t)r.text(t,b+69,y,{size:24,bold:false,color:'#c0c0c0',baseline:'top'});
    const description=v.text??v.message??(v.kind==='miss'?'（発見なし）':v.kind==='special'?'特別報酬：'+itemLabel(r,v.itemId):itemLabel(r,v.itemId)+' × '+asInt(v.quantity));
    r.text(description,b+137,y,{size:24,color:v.kind==='item'||v.kind==='end'||v.kind==='zone'?'#ffff03':'#fff',baseline:'top'});
  }
  r.ctx.restore();
  if(shown<reports.length&&r.frame%20>10)r.sprite(UI,44,b+839,470,25,16);
  if(e.diaryPickup){
    // 006c54f0 stores standalone item texture; 006c6818 type6 draws 192x192 at
    // W/2-96,52 after ordinary log and header. The frame is 690×179.
    r.finalOverlays.push(()=>{
      r.overlay();
      nativePopup(r,posRect(r.W/2-345,231,690,179));
      const v=e.diaryPickup,name=v.name??itemLabel(r,v.itemId);
      r.text('アイテム発見！',r.W/2,284,{align:'center',size:30,color:'#fff',baseline:'top'});
      r.text('「'+name+'」'+v.quantity+(v.itemId===6?'':'個')+'ゲット！！',r.W/2,320,{align:'center',size:30,color:'#fff',baseline:'top',maxWidth:640});
      r.assets?.drawItem?.(r.ctx,Number(v.itemId),r.W/2-96,52,192,192);
      if(asInt(e.diaryPickup.frame??e.frame)>=5)r.hit(posRect(0,0,r.W,r.H),{type:'advance'},'発見アイテムを確認',CAMP_NATIVE_INPUT.releaseOnly);
    });
  }else{
    if(e.diaryReady)r.hit(posRect(0,0,r.W,r.H),{type:'advance'},shown<reports.length?'次の日誌':'結果へ',CAMP_NATIVE_INPUT.releaseOnly);
    diarySkipButton(r,e,b,{hitOnly:true});
  }
}
function nativeResultFrame(r,left,top,height){
  const sheet=r.assets?.getSheet?.('img005_ja'),c=crop(sheet,0);
  if(!sheet?.image||!c||c[2]<=0||c[3]<=10)return false;
  const [sx,sy,sw,sh]=c,bodyH=height-10,scale=690/sw,topH=Math.trunc(scale*5),bottomH=Math.trunc(scale*6);
  const total=topH+bodyH+bottomH;
  let cache=popupCache.get(sheet.image);if(!cache){cache=new Map();popupCache.set(sheet.image,cache);}
  const key='result690x'+height;let canvas=cache.get(key);
  if(!canvas)try{
    canvas=integerCanvas(690,total);const g=canvas?.getContext('2d');
    const a=isolatedCrop(sheet.image,sx,sy,sw,5),b=isolatedCrop(sheet.image,sx,sy+5,sw,sh-10),d=isolatedCrop(sheet.image,sx,sy+sh-5,sw,6);
    if(!g||!a||!b||!d)return false;
    g.drawImage(a,0,0,690,topH);g.drawImage(b,0,topH,690,bodyH);g.drawImage(d,0,topH+bodyH,690,bottomH);
    if(cache.size>=16)cache.delete(cache.keys().next().value);cache.set(key,canvas);
  }catch{return false;}
  r.ctx.drawImage(canvas,left,top,690,total);
  return true;
}
function resultPanel(r,e){
  // 006faee4 L390–508: backdrop opens first; title and contents start at F4.
  // The exact first four backdrop scales are unverified.
  r.overlay();
  const rewards=(e.resultItems??[]).filter(v=>Number(v.quantity)>0);
  const tall=rewards.length>3,height=tall?381:218;
  const left=r.W/2-345,top=tall?111:202;
  // Native result frame uses 5px upper border and 6px lower border, body height
  // (218/381)-10 at correlation width690/source238. Retain approximated
  // common-skin border widths while using the native full-height total.
  if(!nativeResultFrame(r,left,top,height))nativePopup(r,posRect(left,top,690,height-10+Math.trunc(5*690/238)+Math.trunc(6*690/238)));
  if(asInt(e.frame)<4)return;
  if(!r.sprite(UI,185,r.W/2-137,tall?70:164,274,84))r.text('探検結果',r.W/2,tall?111:195,{align:'center',size:34,bold:true,color:'#fff'});
  const rowY=320+Math.floor((6-rewards.length*56)/2);
  const iconW=44,measure=(t)=>r.measureText(t,{size:28});
  const fragments=(v)=>{
    if(v.creditedQuantity==null||v.before==null||v.after==null)return [[String(v.quantity),'#ffff00'],['（原本換算未確定）','#fff']];
    const unit=v.unit??(v.itemId===6?'':'個');
    return [[String(v.creditedQuantity),'#ffff00'],[unit+'ゲット！（'+v.before+' → ','#fff'],[String(v.after),'#ffff00'],[unit+'）','#fff']];
  };
  const rows=rewards.map(v=>({v,parts:fragments(v)}));
  const nativeWidth=Math.max(80,...rows.map(({parts})=>iconW+17+parts.reduce((sum,[t])=>sum+measure(t),0)));
  const width=Math.min(666,nativeWidth),k=Math.min(1,(width-iconW-17)/(nativeWidth-iconW-17));
  const x=r.W/2-width/2;
  for(let i=0;i<rows.length;i++){
    const {v,parts}=rows[i],y=rowY+i*56,id=Number(v.itemIconId??v.itemId);
    if(!r.sprite('img060_02',id,x,y,iconW,iconW))r.assets?.drawItem?.(r.ctx,id,x,y,iconW,iconW);
    let next=x+iconW+17;
    for(const [t,baseColor] of parts){
      const color=(v.zoneBonus||e.zoneReturnEligible&&id!==6&&id!==22)&&baseColor==='#ffff00'&&((asInt(r.snapshot.frame??r.snapshot.clock?.frame??r.frame)&3)<2)?'#ff00ff':baseColor;
      r.text(t,next,y+22,{size:28*k,color,maxWidth:measure(t)*k});
      next+=measure(t)*k;
    }
  }
  if(!rewards.length)r.text('獲得アイテムなし',r.W/2,318,{align:'center',size:22,color:'#fff'});
  if((e.unresolvedRewards??[]).length)r.text('未確定の報酬 '+e.unresolvedRewards.length+'件は保留',r.W/2,top+height-10,{align:'center',size:14,color:'#fff'});
  if(e.resultReady===true)r.hit(posRect(0,0,r.W,r.H),{type:'claim'},'報酬受け取り',CAMP_NATIVE_INPUT.releaseOnly);
}
// 0074d2c0：開始の5文字は各4更新ずつずらす。符号付きy=-1もそのまま保持。
export function campDepartureLetters(frame,W=960){
  const chars=['探','検','開','始','！！'];
  const sizes=[504,378,252,126],xs=[-28,35,98,161],ys=[-1,62,125,188];
  const result=[];
  for(let i=0;i<5;i++){
    const t=asInt(frame)-(12+i*4);
    if(t<0)continue;
    const phase=Math.min(3,t);
    result.push({cut:177+i,text:chars[i],x:Math.trunc((W-960)/2+xs[phase]+128*i),y:ys[phase],size:sizes[phase]});
  }
  return result;
}
function drawDeparture(r,e){
  for(const letter of campDepartureLetters(e.frame,r.W)){
    if(!r.sprite(UI,letter.cut,letter.x,letter.y,letter.size,letter.size))
      r.text(letter.text,letter.x+letter.size/2,letter.y+letter.size/2,{align:'center',size:Math.max(24,Math.round(letter.size*.66)),bold:true,color:'#ffe34d',stroke:'#6f3410',strokeWidth:5,maxWidth:letter.size});
  }
}
function drawMainUI(r,ui){
  if(r.view!=='expedition')return;
  const e=r.snapshot.expedition??{},top=asInt(e.topState),phase=statePhase(e);
  if(top===2){drawZone(r,e);activeMap(r,e);}
  if(top===0&&phase==='idle'&&!e.transition){
    if(!ui.selection)drawZone(r,e);
    if((e.members??[]).length>0){r.sprite(UI,206,r.W-256,6,59,54);r.hit(posRect(r.W-256,6,60,88),{type:'lineup'},'整列');}
    if(e.returnTutorialSeen!==false){
      const x=r.W-54,lastArea=allAreas(r).find(a=>a.id===e.last?.areaId&&a.available!==false&&!a.locked);
      const mode=e.last?.mode,valid=lastArea&&Number.isInteger(mode)&&mode>=0&&mode<3;
      if(!centeredSprite(r,UI,391,x,103,67,71,{tint:valid?null:'#7f7f7f'})){
        r.panel(posRect(x-40,68,80,71),{fill:valid?'#f5ce55':'#b5b3ad'});r.text('再探検',x,103,{align:'center',size:15,bold:true});
      }
      const action=valid?r.confirm(lastArea.name+' '+(e.courseNames?.[mode]??MODES[mode]+' '+HOURS[mode]+'時間')+'\nに出発します',{type:'repeat'}):{type:'ui.notice',label:'前回の探検エリア・時間で再出発できません。'};
      r.hit(posRect(r.W-97,68,87,71),action,'再探検',valid?CAMP_NATIVE_INPUT.repeat:CAMP_NATIVE_INPUT.repeatUnavailable);
    }
    if(e.canCycleCostume===true||(e.costumeCap??2)>2){
      r.sprite(UI,207,r.W-195,6,59,54);
      r.hit(posRect(r.W-195,6,60,88),{type:'cycleCostume'},'着せ替え');
    }
    if(ui.selection){selectionPanel(r,ui,e);drawZone(r,e);}
  }
  if(top===1){
    drawDeparture(r,e);
    if(phase==='departing'){r.clearHits();r.hit(posRect(0,0,r.W,r.H),{type:'skipDeparture'},'出発演出をスキップ',CAMP_NATIVE_INPUT.releaseOnly);}
  }
  if(top===3&&phase==='returning'){
    r.clearHits();if(e.returnTutorialSeen!==false)r.hit(posRect(0,0,r.W,r.H),{type:'skipReturn'},'帰還演出をスキップ',CAMP_NATIVE_INPUT.releaseOnly);
  }
  if(top===3&&phase==='success'){
    r.finalOverlays.push(()=>{
      r.overlay();
      const texts=e.successTexts?.length?e.successTexts:[e.great?'探検大成功！':'探検終了！',e.great?'探検P獲得量が通常の1.5倍！':'探検Pをゲット！'];
      nativePopup(r,posRect(r.W/2-345,231,690,179));
      texts.slice(0,2).forEach((t,i)=>r.text(t,r.W/2,320-texts.length*18+i*36,{align:'center',size:30,color:e.great&&i===0?((r.frame%5)<2?'#ffff00':'#ff00ff'):'#fff',baseline:'top'}));
      if(e.frame>=5)r.hit(posRect(0,0,r.W,r.H),{type:'advance'},'探検日誌へ');
    });
  }
  if(top===4)diaryRows(r,e);
  if(top===5)resultPanel(r,e);
  if(top===6&&e.levelNotice){
    r.actor('gamatoto_LvUp_000','levelUp',Math.max(0,r.frame%200),r.W/2,300,{label:'レベルアップ'});
    r.text('Lv. '+(e.level??1),r.W/2,385,{align:'center',bold:true,size:34,color:'#ffed83',stroke:true});
    r.hit(posRect(0,0,r.W,r.H),{type:'advance'},'次へ');
  }
}
/** hostが時計・更新・論理描画を管理。paintはRNGやtick/drawを進めず、素材読込後にも同じ状態を再表示できる。CSS表示幅と論理座標を分ける。 */
export function mountCamp(canvas,session,assets,onAction,options={}){
  if(!canvas?.getContext||!session?.state)throw new TypeError('キャンプ描画のcanvas/sessionが不足しています');
  const W=options.width??960,H=options.height??640,ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('Canvas2Dを利用できません。');
  const ui={view:options.initialView==='ototo'?'ototo':'expedition',selection:false,areaId:null,drag:0,areaMotion:null,courseFlashFrame:0,dialog:null,dialogReadyIn:0,popupFlashFrame:0,bagDialogReadyIn:0,bagConfirm:false,nativeAckPopup:null,ackReadyIn:0,scrollDrag:null};
  let camera=createCampSlide(W,ui.view);
  const cameraInterior=()=>camera.x>0&&camera.x<camera.max;
  const cameraMoving=()=>camera.active||camera.x!==camera.max*camera.side||Boolean(pressed?.board?.dragging);
  const syncPresentation=()=>session.setPresentation?.({view:ui.view,selection:ui.selection,modal:!!ui.dialog,slide:cameraInterior()});
  const oldTouch=canvas.style.touchAction;canvas.style.touchAction='none';
  let viewport=campViewport(canvas.width,canvas.height,W,H),hits=[],zones=[],pressed=null,pendingInput=null,disposed=false,interactive=options.interactive!==false;
  const blocked=()=>({ok:false,reason:'camp-input-unavailable'});
  const canSwipe=()=>{
    const e=session.state.expedition??{},m=session.state.misc??{};
    return interactive&&!disposed&&ui.view==='expedition'&&ui.selection&&!ui.dialog&&
      asInt(e.topState)===0&&statePhase(e)==='idle'&&!e.transition&&
      !m.shrine?.modal&&!m.bag?.modal&&!m.ototo?.modal;
  };
  function canBoardSlide(){
    const e=session.state.expedition??{},m=session.state.misc??{},o=m.ototo??{};
    return interactive&&!disposed&&!ui.selection&&!ui.dialog&&!pendingInput&&[0,2].includes(asInt(e.topState))&&
      (ui.view==='ototo'||!e.retiringMembers?.length)&&
      !e.transition&&!m.shrine?.modal&&!m.shrine?.pending&&!m.bag?.modal&&!m.bag?.openCounter&&
      !o.modal&&!o.transition&&!o.cancelTransition&&!o.finishTransition&&![11,13].includes(o.state);
  }
  const selectableAreas=()=>((session.expedition?.areas?.()??session.state.expedition?.areas)??[]).filter(a=>a.available!==false);
  function resetAreaMotion(){ui.areaMotion=null;ui.drag=0;}
  function syncAreaMotion(list){
    if(!ui.areaMotion||!list.length){resetAreaMotion();return;}
    const i=campAreaIndex(ui.areaMotion.x,list.length);ui.areaId=list[i].id;
    ui.drag=ui.areaMotion.x+i*AREA_SPACING;
  }
  function stepAreaHeld(gesture){
    const list=selectableAreas();if(!list.length)return false;
    const dx=Math.trunc(gesture.latest.x)-Math.trunc(gesture.sample.x);
    gesture.sample=gesture.latest;
    if(!gesture.dragged&&!ui.areaMotion&&Math.abs(dx)<10)return false;
    gesture.dragged=true;
    const index=Math.max(0,list.findIndex(v=>v.id===ui.areaId));
    const x=ui.areaMotion?.x??-index*AREA_SPACING;
    // 006e97f8 L97–108 applies the previous velocity before the held branch writes dx.
    const motion=advanceCampArea(x,ui.areaMotion?.v??0,list.length,true);
    motion.v=dx;
    const s=AREA_SPACING,newX=motion.x;
    const crossed=dx<0?Math.trunc(newX/s)!==Math.trunc(x/s):dx>0&&Math.trunc((newX+100*s)/s)!==Math.trunc((x+100*s)/s);
    ui.areaMotion=motion;if(crossed)cue(10);
    syncAreaMotion(list);
    return true;
  }
  const canOtotoPager=()=>{
    const m=session.state.misc??{},o=m.ototo;
    return interactive&&!disposed&&ui.view==='ototo'&&!ui.dialog&&!m.shrine?.modal&&!m.bag?.modal&&
      !cameraMoving()&&o?.state===10&&!o.job&&!o.transition&&!o.cancelTransition&&!o.finishTransition&&
      (o.modal==='select'||o.modal==='equip');
  };
  const pagerGeometry=()=>canSwipe()?campPagerGeometry(W,selectableAreas().length):canOtotoPager()?
    campPagerGeometry(W,campOtotoPagerCards(session.state.misc?.ototo?.selected).length,CAMP_OTOTO_PAGER):null;
  function moveAreaPager(gesture){
    if(gesture.view!==ui.view)return false;
    const geom=pagerGeometry(),index=campPagerIndex(geom,gesture.latest.x);
    if(index===null||index===gesture.applied)return false;
    gesture.applied=index;
    if(ui.view==='ototo'){
      const sel=session.state.misc?.ototo?.selected??{id:0,part:0,mix:false};
      const q=campOtotoPagerCards(sel)[index];
      if(q.mix===Boolean(sel.mix)&&q.id===Number(sel.id??0)&&q.part===Number(sel.part??0))return false;
      // The pager captures the continuous track; keyboard uses the same select action.
      const result=onAction?.({type:'ototo.select',...q},{explicitInput:true});
      if(result?.ok===false)return false;
      cue(10);return true;
    }
    const next=selectableAreas()[index].id;
    if(next===ui.areaId)return false;
    ui.areaId=next;resetAreaMotion();cue(10);
    return true;
  }
  function tickAreaMotion(){
    if(!canSwipe()){
      if(!ui.areaMotion)return false;
      resetAreaMotion();return true;
    }
    if(pressed?.area)return stepAreaHeld(pressed.area);
    if(!ui.areaMotion)return false;
    const list=selectableAreas();if(!list.length){resetAreaMotion();return true;}
    ui.areaMotion=advanceCampArea(ui.areaMotion.x,ui.areaMotion.v,list.length);
    if(ui.areaMotion.cue)cue(10);
    syncAreaMotion(list);
    if(ui.areaMotion?.settled)resetAreaMotion();
    return true;
  }
  const actionKey=action=>JSON.stringify(action);
  const pressVisual=hit=>(hit?.input===CAMP_NATIVE_INPUT.areaCourse||hit?.input===CAMP_NATIVE_INPUT.ototoWorkStart||hit?.input===CAMP_NATIVE_INPUT.ototoWorkUnavailable)||['_camp.close','ui.back','ui.dialog.accept','ui.dialog.cancel'].includes(hit?.action?.type);
  const sameHit=(a,b)=>a&&b&&a.label===b.label&&actionKey(a.action)===actionKey(b.action);
  const inBoard=p=>contains(p,{x:0,y:0,w:W,h:H});
  function release(id){
    if(id==null)return;
    try{if(canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);}catch{/* capture already ended */}
  }
  function clearGesture(){
    const id=pressed?.id,changed=!!pressed||ui.drag!==0||!!ui.scrollDrag;
    pressed=null;ui.drag=0;ui.scrollDrag=null;release(id);
    return changed;
  }
  function syncCamera(report=true){
    const view=camera.side?'ototo':'expedition',changed=ui.view!==view;
    ui.view=view;syncPresentation();
    if(changed&&report)options.onViewCommit?.(view);
  }
  function resetCamera(){camera=createCampSlide(W,ui.view);syncPresentation();}
  function sampleBoard(g){
    const prev=g.sample,next=g.latest;g.sample=next;
    const dx=Math.trunc(next.x)-Math.trunc(prev.x);
    if(!g.dragging){
      if(Math.abs(dx)<=9||!campSwipeAngle(Math.trunc(next.x)-Math.trunc(g.origin.x),Math.trunc(next.y)-Math.trunc(g.origin.y)))return false;
      g.dragging=true;
    }
    const before=camera.x;holdCampSlide(camera,dx);syncCamera();
    return camera.x!==before;
  }
  function tickNavigation(repaint=true){
    if(!canBoardSlide()){
      if(!cameraMoving())return false;
      clearGesture();resetCamera();if(repaint)paint();return true;
    }
    if(pressed?.board){const moved=sampleBoard(pressed.board);if(moved&&repaint)paint();return moved;}
    if(!advanceCampSlide(camera))return false;
    syncCamera();if(repaint)paint();return true;
  }
  const status={missing:[],notes:['背景・モデル横アンカー・演出カウンタなど未確認定数は暫定。実機とのピクセル一致は未証明。','帰還スキップは原本タップ操作。自然帰還の初期値は旧3版の同処理を根拠に採用。JP16.1.1の定数そのものは未確認。']};
  // Only current, visible (or keyboard-equivalent) hits can dispatch; a swipe
  // is the one synthetic action and has its own current-context gate.
  const cue=id=>{if(Number.isInteger(id))onAction?.({type:'ui.audio',id});};
  const invoke=(action,fromSwipe=false,explicitInput=false)=>{
    if(disposed||!interactive||!action||typeof action.type!=='string')return blocked();
    if(fromSwipe){
      if(action.type!=='_camp.page'||!canSwipe())return blocked();
    }else if(!hits.some(h=>actionKey(h.action)===actionKey(action)))return blocked();
    if(ui.dialog&&action.type!=='ui.dialog.accept'&&action.type!=='ui.dialog.cancel')return blocked();
    if(action.type==='_camp.page'&&!canSwipe())return blocked();
    switch(action.type){
      case '_camp.noop':return {ok:true};
      case '_camp.open':if(!ui.selection){session.expedition?.latchZonePresentation?.();ui.selection=true;ui.courseFlashFrame=0;ui.areaId=session.state.expedition?.last?.areaId??null;resetAreaMotion();syncPresentation();if(!explicitInput)cue(11);}break;
      case '_camp.close':if(ui.selection){ui.selection=false;resetAreaMotion();syncPresentation();if(!explicitInput)cue(11);}break;
      case '_camp.page':{
        const list=(session.expedition?.areas?.()??session.state.expedition?.areas??[]).filter(a=>a.available!==false);
        const i=Math.max(0,list.findIndex(a=>a.id===ui.areaId));
        const target=list[cap(i+action.delta,0,list.length-1)]?.id??null;
        if(target!==ui.areaId){ui.areaId=target;onAction?.({type:'ui.audio',id:10});}resetAreaMotion();break;
      }
      default:{
        // 確認取消で選択画面を失わない。状態が出発へ変わったフレームで閉じる。
        return onAction?.(action,{explicitInput});
      }
    }
    paint();return {ok:true};
  };
  const paint=()=>{
    if(disposed)return status;
    // 物理canvasのサイズはhost側で変更できる。描画と当たり判定は同じレターボックス変換。
    viewport=campViewport(canvas.width,canvas.height,W,H);
    ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#121820';ctx.fillRect(0,0,canvas.width,canvas.height);
    if(!(viewport.scale>0)){hits=[];zones=[];clearGesture();options.onHitsChange?.();return status;}
    const e=session.state.expedition??{};
    const bagConfirm=session.state.misc?.bag?.modal==='confirm';
    if(bagConfirm!==ui.bagConfirm){ui.bagConfirm=bagConfirm;ui.bagDialogReadyIn=bagConfirm?5:0;}
    const m=session.state.misc??{},shrine=m.shrine?.modal;
    const nativeAckPopup=['fortune-result','fortune-reward','result','levelup','depart'].includes(shrine)?'shrine:'+shrine:m.bag?.modal==='result'?'bag:result':m.ototo?.modal==='complete'?'ototo:complete':null;
    if(nativeAckPopup!==ui.nativeAckPopup){ui.nativeAckPopup=nativeAckPopup;ui.ackReadyIn=nativeAckPopup?5:0;}
    if(asInt(e.topState)!==0&&ui.selection){ui.selection=false;clearGesture();resetAreaMotion();syncPresentation();}
    if((pressed?.carousel&&!canSwipe())||(pressed?.areaPager&&!pagerGeometry()))clearGesture();
    ctx.setTransform(viewport.scale,0,0,viewport.scale,viewport.x,viewport.y);
    const r=makeRender(ctx,session,assets,ui,invoke,W,H);r.ui=ui;r.scroll=campSlideOffset(camera);r.cameraScroll=r.scroll;r.moving=cameraMoving();
    r.held=type=>pressed?.current?.action?.type===type&&pressed.holdUpdates>=2;
    r.courseHeld=rect=>pressed?.hit?.input===CAMP_NATIVE_INPUT.areaCourse&&!pressed.area?.dragged&&
      contains(pressed.point,rect,true)&&contains(pressed.latest,rect,true);
    r.heldOver=(type,rect)=>pressed?.hit?.action?.type===type&&!pressed.area?.dragged&&!pressed.board?.dragging&&
      contains(pressed.point,rect,true)&&contains(pressed.latest,rect,true);
    r.popupHeld=type=>pressed?.current?.action?.type===type&&pressed.holdUpdates>0;
    r.popupFlashFrame=ui.popupFlashFrame;
    r.backPressFrame=pendingInput?.hit?.action?.type==='ui.back'?6-pendingInput.remaining:0;
    ctx.save();ctx.beginPath();ctx.rect(0,0,W,H);ctx.clip();
    try{
      drawBackground(r);
      if(r.view==='ototo'||r.moving)r.assets?.drawWorldCastle?.(r.ctx,{W:r.W,H:r.H,scroll:r.scroll,equipment:r.snapshot.misc?.ototo?.equipment});
      drawCampProps(r);
      drawCampFooter(r);
      drawShrineBackground(r);
      drawGamaActors(r);
      drawBagActors(r);
      drawOtotoActors(r);
      drawShrineEffects(r);
      if(ui.view==='expedition'||r.moving){
        const list=allAreas(r);
        if(list.some(a=>a.event&&a.available!==false)){
          r.sprite(UI,210,65-r.scroll,445,24,60);r.sprite(UI,209,15-r.scroll,415,126,62);
        }
      }
      drawCampNotification(r);
      if(r.moving){
        // Both adjacent panels use the common world camera; chrome is emitted once.
        const {view,scroll}=r;
        ctx.save();ctx.translate(-scroll,0);r.view='expedition';r.scroll=0;
        try{drawMainUI(r,ui);}finally{ctx.restore();}
        ctx.save();ctx.translate(W-scroll,0);r.view='ototo';r.scroll=W;
        try{if(r.snapshot.misc?.ototo)drawOtotoPanels(r,r.snapshot.misc.ototo);}finally{ctx.restore();r.view=view;r.scroll=scroll;}
      }else{drawMainUI(r,ui);drawMiscPanels(r);}
      drawCampNavigation(r);
      drawCampHeader(r);
      for(const f of r.finalOverlays)f();
      if(ui.dialog){r.clearHits();drawCampDialog(r,ui.dialog);if(ui.dialogReadyIn>0)r.clearHits();}
      // 0085d450 draws the cutscene mask after the entire camp scene.
      const wipe=ui.view==='ototo'?campOtotoWipe(r.snapshot.misc?.ototo):campExpeditionWipe(e.transition);
      drawCampWipe(ctx,wipe,W,H);
      if(campTransitionBlocksInput(ui.view,r.snapshot))r.clearHits();
      hits=interactive&&!r.moving?r.hits.slice():[];
      zones=interactive&&!r.moving?r.scrollZones.slice():[];
      status.missing=[...r.missing];
      options.onHitsChange?.();
      return status;
    }finally{ctx.restore();}
  };
  function locate(ev){return mapCampPointer(ev.clientX,ev.clientY,canvas,viewport);}
  function pick(p){return inBoard(p)?[...hits].reverse().find(h=>contains(p,h.rect,h.input?.edge==='both')):undefined;}
  function releaseHit(hit){
    if(!hit?.input)return invoke(hit?.action);
    cue(hit.input.release);
    if(hit.input.updates===0)return invoke(hit.action,false,true);
    pendingInput={hit,remaining:hit.input.updates,view:ui.view,dialog:ui.dialog};
    options.onHitsChange?.();
    return {ok:true};
  }
  function activate(action,{noPress=false}={}){
    if(!interactive||disposed||pendingInput||ui.dialogReadyIn>0||!action)return blocked();
    const hit=hits.find(h=>actionKey(h.action)===actionKey(action));if(!hit)return blocked();
    if(!noPress)cue(hit.input?.press);return releaseHit(hit);
  }
  function tickInput(){
    let changed=pressed?.areaPager?moveAreaPager(pressed.areaPager):tickAreaMotion();
    if(canSwipe())ui.courseFlashFrame=(ui.courseFlashFrame+1)&3;
    if(ui.dialog)ui.popupFlashFrame=(ui.popupFlashFrame+1)&3;
    if(pressVisual(pressed?.hit)||pressVisual(pressed?.current)||pendingInput?.hit?.action?.type==='ui.back')changed=true;
    if(pressed&&++pressed.holdUpdates>=2&&pressed.current?.action.type==='shrine.close')changed=true;
    if(ui.dialogReadyIn>0){ui.dialogReadyIn--;if(ui.dialogReadyIn===0||ui.dialog?.nativeReturnGuide||ui.dialog?.personInfo)changed=true;}
    if(ui.bagDialogReadyIn>0&&--ui.bagDialogReadyIn===0)changed=true;
    if(ui.ackReadyIn>0&&--ui.ackReadyIn===0)changed=true;
    if(pendingInput&&--pendingInput.remaining<=0){
      const wait=pendingInput;pendingInput=null;
      // The model can transition before the delayed callback on this update.
      paint();
      if(wait.view===ui.view&&wait.dialog===ui.dialog&&hits.some(h=>sameHit(h,wait.hit)))
        invoke(wait.hit.action,false,true);
      changed=true;
    }
    if(changed)paint();
    return changed;
  }
  function startScroll(p,hit){
    for(const z of [...zones].reverse()){
      const rail=z.track&&contains(p,z.track,true);
      const item=hit?.action.type==='ototo.equip';
      if(!rail&&(!contains(p,z.rect)||(z.id==='equipment'&&hit&&!item)))continue;
      const offset=rail?campTrackOffset(z.track,z.view,z.content,p.y):z.offset;
      return {zone:z,rail,offset,lastY:p.y,originY:p.y,dragged:Boolean(rail)};
    }
    return null;
  }
  const isEquipmentHit=h=>['ototo.equip','ototo.equipmentPart','ototo.equipmentClose','_camp.noop'].includes(h?.action?.type);
  function moveScroll(g,y){
    if(g.rail)g.offset=campTrackOffset(g.zone.track,g.zone.view,g.zone.content,y);
    else {
      if(!g.dragged&&Math.abs(y-g.originY)>g.zone.threshold){g.dragged=true;g.lastY=g.originY;}
      if(g.dragged)g.offset=cap(Math.trunc(g.offset+g.lastY-y),0,g.zone.max);
      g.lastY=y;
    }
  }
  function down(ev){
    if(pressed?.areaPager?.captureLost&&pressed.id===ev.pointerId)clearGesture();
    if(!interactive||disposed||pressed||camera.active||pendingInput||ui.dialogReadyIn>0||ev.isPrimary===false||(ev.pointerType==='mouse'&&ev.button!==0))return;
    const point=locate(ev);if(!inBoard(point))return;
    const C=Math.trunc(W/2),rewardStrip=!ui.areaMotion&&point.x>=C-269&&point.x<C-4&&point.y>388&&point.y<455;
    const hit=pick(point),scroll=startScroll(point,hit),areaPager=!scroll&&campPagerHit(pagerGeometry(),point)?{view:ui.view,latest:point,applied:null}:null;
    const carousel=!scroll&&!areaPager&&canSwipe()&&!rewardStrip,trackCurrent=!scroll&&!areaPager&&hits.some(h=>h.input?.edge==='current');
    const area=carousel?{sample:point,latest:point,dragged:false}:null;
    const board=!scroll&&!carousel&&!areaPager&&canBoardSlide()?{origin:point,sample:point,latest:point,dragging:false}:null;
    if(!hit&&!carousel&&!trackCurrent&&!scroll&&!board&&!areaPager)return;
    pressed={id:ev.pointerId,point,latest:point,hit,carousel,trackCurrent,scroll,board,area,areaPager,current:hit?.input?.edge==='current'?hit:null,holdUpdates:0,dragged:false};
    try{canvas.setPointerCapture?.(ev.pointerId);}catch{/* pointer no longer active */}
    if(areaPager){if(moveAreaPager(areaPager))paint();}
    else if(scroll){ui.scrollDrag=scroll;paint();if(!scroll.rail&&isEquipmentHit(hit))cue(hit.input?.press);}
    else{cue(hit?.input?.press);if(pressVisual(hit))paint();}
    ev.preventDefault();
  }
  function move(ev){
    if(!pressed||pressed.id!==ev.pointerId)return;
    const p=locate(ev);if(!p)return;
    pressed.latest=p;
    if(pressed.areaPager){
      if(ev.pointerType==='mouse'&&Number.isInteger(ev.buttons)&&!(ev.buttons&1)){clearGesture();paint();return;}
      pressed.areaPager.latest=p;return;
    }
    if(pressed.area&&!pressed.area.dragged&&!pressed.hit&&campPagerHit(pagerGeometry(),p)){
      pressed.areaPager={view:ui.view,latest:p,applied:null};pressed.area=null;return;
    }
    if(pressed.scroll){
      const g=pressed.scroll;
      if(!zones.some(z=>z.id===g.zone.id)){if(clearGesture())paint();return;}
      moveScroll(g,p.y);
      if(g.zone.id==='equipment'&&!g.rail&&!g.dragged){
        const next=pick(p),item=isEquipmentHit(next)?next:null;
        if(item&&!sameHit(item,pressed.current))cue(item.input?.press);
        pressed.current=item;
      }
      paint();return;
    }
    if(pressed.board)pressed.board.latest=p;
    if(pressed.trackCurrent){
      const h=pick(p),next=h?.input?.edge==='current'?h:null;
      if(!sameHit(next,pressed.current)){
        const before=pressed.current;
        if(next)cue(next.input.press);
        pressed.current=next;pressed.holdUpdates=0;
        if(before?.action.type==='shrine.close'||next?.action.type==='shrine.close'||pressVisual(before)||pressVisual(next))paint();
      }
    }
    if(!pressed.area){if(pressVisual(pressed.hit))paint();return;}
    if(!canSwipe()){clearGesture();resetAreaMotion();paint();return;}
    pressed.area.latest=p;
    if(pressVisual(pressed.hit))paint();
  }
  function up(ev){
    if(!pressed||pressed.id!==ev.pointerId)return;
    const prev=pressed,end=locate(ev),hit=pick(end);
    if(prev.areaPager){
      // 00accb08 exits on release-only; a released coordinate is not sampled.
      clearGesture();paint();ev.preventDefault();return;
    }
    // Consume the last held sample if release arrived between logical updates.
    if(prev.board&&canBoardSlide()&&(prev.board.latest!==prev.board.sample||prev.board.dragging)){
      if(prev.board.latest!==prev.board.sample)sampleBoard(prev.board);
      if(prev.board.dragging){
        releaseCampSlide(camera);clearGesture();syncCamera();paint();ev.preventDefault();return;
      }
    }
    if(prev.area&&canSwipe()){
      if(prev.area.latest!==prev.area.sample)stepAreaHeld(prev.area);
      if(prev.area.dragged){clearGesture();syncAreaMotion(selectableAreas());paint();ev.preventDefault();return;}
    }
    const distance=end?end.x-prev.point.x:0;
    const edge=hit?.input?.edge;
    const click=edge==='current'?(prev.scroll?prev.scroll.zone.id==='equipment'&&!prev.scroll.rail&&!prev.scroll.dragged&&isEquipmentHit(hit):prev.trackCurrent):
      edge==='both'?!prev.dragged&&sameHit(hit,prev.hit)&&contains(prev.point,hit.rect,true)&&(!hit.input.releaseRect||contains(end,hit.input.releaseRect,true)):
      !prev.dragged&&end&&Math.hypot(distance,end.y-prev.point.y)<12&&sameHit(hit,prev.hit);
    const drag=prev.scroll,commit=drag?.dragged&&zones.some(z=>z.id===drag.zone.id);
    const redraw=ui.drag!==0||!!drag;
    clearGesture();
    if(commit){if(drag.offset!==drag.zone.offset)onAction?.({type:drag.zone.action,offset:drag.offset},{explicitInput:true});}
    else if(click&&!drag?.dragged)releaseHit(hit);
    if(redraw||prev.current?.action.type==='shrine.close'||pressVisual(prev.hit)||pressVisual(prev.current))paint();
    ev.preventDefault();
  }
  function cancel(ev){
    if(pressed?.id===ev.pointerId){const moving=pressed.board?.dragging,area=pressed.area;clearGesture();if(moving)resetCamera();if(area)resetAreaMotion();paint();}
  }
  // Windows WebView2 can emit lostpointercapture during the first held mouse
  // movement. Keep only this same pager pointer if the primary button is
  // still down; release, pointercancel, blur, and modal gates still end it.
  function lostCapture(ev){
    if(pressed?.id===ev.pointerId&&pressed.areaPager&&ev.pointerType==='mouse'&&(ev.buttons&1)&&pagerGeometry()){
      pressed.areaPager.captureLost=true;return;
    }
    cancel(ev);
  }
  const pointerWindow=canvas.ownerDocument?.defaultView;
  const outside=(handler)=>ev=>{if(ev.target!==canvas&&pressed?.areaPager?.captureLost&&pressed.id===ev.pointerId)handler(ev);};
  const outsideMove=outside(move),outsideUp=outside(up),outsideCancel=outside(cancel);
  const blurPager=()=>{if(pressed?.areaPager&&clearGesture())paint();};
  pointerWindow?.addEventListener('pointermove',outsideMove);pointerWindow?.addEventListener('pointerup',outsideUp);
  pointerWindow?.addEventListener('pointercancel',outsideCancel);pointerWindow?.addEventListener('blur',blurPager);
  canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',cancel);canvas.addEventListener('lostpointercapture',lostCapture);
  function setView(view){
    if(!interactive||disposed||(view!=='expedition'&&view!=='ototo'))return false;
    if(view===ui.view)return true;
    const e=session.state.expedition??{},phase=statePhase(e);
    const m=session.state.misc??{};
    if(view!==ui.view&&(e.transition||m.shrine?.modal||m.bag?.modal||m.ototo?.modal||m.ototo?.finishTransition||ui.selection||['departing','returning','success','diary','result','level','force-return'].includes(phase)))return false;
    clearGesture();pendingInput=null;ui.view=view;ui.selection=false;resetCamera();paint();return true;
  }
  function requestView(view){
    if(!canBoardSlide()||(view!=='expedition'&&view!=='ototo'))return false;
    if(view===ui.view&&!cameraMoving())return true;
    if(!requestCampSlide(camera,view))return false;
    clearGesture();syncCamera();paint();return true;
  }
  const canOpenDialog=()=>interactive&&!disposed&&!cameraMoving()&&!campTransitionBlocksInput(ui.view,session.state);
  function setDialog(dialog){
    if(dialog&&!canOpenDialog())return false;
    const moving=cameraMoving();clearGesture();resetAreaMotion();pendingInput=null;ui.dialog=dialog??null;
    if(moving)resetCamera();ui.dialogReadyIn=dialog?.nativeShrine||dialog?.nativeReturnGuide||dialog?.personInfo?5:0;ui.popupFlashFrame=0;syncPresentation();paint();return true;
  }
  function setInteractive(value){interactive=Boolean(value);if(!interactive){clearGesture();pendingInput=null;resetCamera();}paint();}
  function dispose(){
    disposed=true;clearGesture();pendingInput=null;hits=[];zones=[];canvas.style.touchAction=oldTouch;
    canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerdown',down);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointercancel',cancel);canvas.removeEventListener('lostpointercapture',lostCapture);
    pointerWindow?.removeEventListener('pointermove',outsideMove);pointerWindow?.removeEventListener('pointerup',outsideUp);
    pointerWindow?.removeEventListener('pointercancel',outsideCancel);pointerWindow?.removeEventListener('blur',blurPager);
  }
  // A restored Ototo wipe blocks camera movement, so no slide event will
  // synchronize its starting side. Set it before the first host tick.
  syncPresentation();
  return {paint,tickInput,tickNavigation,requestView,setView,setDialog,canOpenDialog,setInteractive,dispose,getView:()=>ui.view,isNavigating:cameraMoving,getCamera:()=>({...camera}),getAreaCamera:()=>ui.areaMotion?{...ui.areaMotion}:null,getHits:()=>pendingInput?[]:hits.map(h=>({...h,rect:{...h.rect},action:{...h.action}})),activate,status};
}
