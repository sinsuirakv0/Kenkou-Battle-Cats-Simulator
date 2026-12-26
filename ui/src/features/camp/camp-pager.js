// JP 16.1.1: pager render 00acddc4, hit capture 00accb08; in Gamatoto
// 006e97f8 uses this selected index to set the 626px card offset.
const CAP_ALPHA=200/255,DOT=12;
const trunc=Math.trunc,f32=Math.fround;
export const CAMP_OTOTO_PAGER=Object.freeze({y:73,railSpan:600,fixedGap:true});
export function campOtotoPagerCards(selected={}){
 const num=(n,max)=>Math.max(0,Math.min(max,trunc(Number(n)||0)));
 selected??={};
 const mixId=selected.id>=187?selected.id-187:selected.id;
 return [{id:selected.mix?num(mixId,7):0,part:0,mix:true},...Array.from({length:8},(_,id)=>({id,part:id===0?0:num(selected.part,2),mix:false}))];
}
export function campPagerGeometry(width,count,{y=86,railSpan=460,fixedGap=false}={}){
  if(!Number.isInteger(count)||count<1||!Number.isFinite(width))return null;
  const center=trunc(width/2),rail=count>=24;
  const stride=rail?railSpan/count:fixedGap||count<=10?22:trunc(5148/(22*count));
  const span=rail?railSpan:(count-1)*stride+DOT;
  return {count,y,stride,span,rail,left:center-span/2,center};
}
export function campPagerHit(geometry,point){
  if(!geometry||!Number.isFinite(point?.x)||!Number.isFinite(point?.y))return false;
  const {left,span,y}=geometry;
  return point.x>left&&point.x<left+span&&point.y>y-10&&point.y<y+20;
}
export function campPagerIndex(geometry,x){
  if(!geometry||!Number.isFinite(x))return null;
  const {left,span,count}=geometry;
  return Math.max(0,Math.min(count-1,trunc(f32(f32((x-left)/span)*count))));
}
export function campPagerPieces(width,{tint,alpha=1}){
  // img102 crop 30 surrounds crop 31 with a 4px border on each edge.
  // Compose at integer logical resolution so CSS/DPR scaling can't open seams.
  const xs=[0,4,15],ws=[4,11,4],yt=[0,4,8],dx=[0,4,width-4],dw=[4,width-8,4];
  return yt.flatMap(y=>xs.map((x,i)=>[30,dx[i],y,dw[i],4,{part:{x,y,w:ws[i],h:4},tint,alpha}]));
}
export function drawCampPager(r,geometry,selected,{isEvent=()=>false}={}){
  if(!geometry)return;
  const {count,y,rail,left,stride,span}=geometry;
  if(!rail){
    for(let i=0;i<count;i++){
      const marked=i===selected,event=!marked&&isEvent(i);
      r.sprite('img021',0,trunc(left+i*stride),y,DOT,DOT,marked?{}:event?{tint:'#ffff00'}:{tint:'#000000',alpha:CAP_ALPHA});
    }
    return;
  }
  const bar=(x,width,opts)=>{
    const packets=campPagerPieces(width,opts);
    if(r.compositePanel?.({key:'camp-pager',sheet:'img102',width,height:DOT,packets},x,y))return;
    for(const [id,dx,dy,w,h,{part,...color}] of packets)r.spritePart?.('img102',id,part,x+dx,y+dy,w,h,color);
  };
  bar(trunc(left-6),span+DOT,{tint:'#000000',alpha:CAP_ALPHA});
  const segment=f32(f32(stride)+DOT),step=f32(segment-DOT);
  if(selected>=0&&selected<count)bar(trunc(f32(left-6+selected*step)),trunc(segment),{});
}
