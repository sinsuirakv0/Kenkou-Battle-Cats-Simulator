// JP16.1.1 006e97f8 / DAT_002c4e90 (f64 0.9). Keep the ARM shifts signed
// except the verified positive branch. x is the first card's logical offset.
export const AREA_SPACING=626;
const S=AREA_SPACING,half=S/2,trunc=Math.trunc;
const div=(x,d)=>trunc(x/d);
export function campAreaIndex(x,count){
 return Math.max(0,Math.min(count-1,Math.floor((half-x)/S)));
}
export function campAreaRestIndex(x,count){
 return x%S===0?campAreaIndex(x,count):null;
}
export function advanceCampArea(x,v,count,held=false){
 const lower=(1-count)*S-half+20,upper=half-20;
 const previous=x;
 x+=v;v=trunc(v*.9);
 if(x>=upper){x=upper;v=0;}else if(x<lower){x=lower;v=0;}
 if(!held&&Math.abs(v)<=7){
   v=0;
   const q=div(x,S),r=x-q*S;
   if(r!==0){
     if(x>0&&-r<half){
       x-=(r+4)>>>2;
       const rem=x%S;if(rem>=-7&&rem<0)x-=rem;
     }else if(x<=0&&-r<half){
       x-=(r>3?r-4:r-1)>>2;
       const rem=x%S;if(rem>0&&rem<=7)x-=rem;
     }else if(x<=0){
       const t=r+S;
       x-=(t+4<0?t+7:t+4)>>2;
       const q1=div(x,S),short=x-q1*S+S;
       if(short>=-7&&short<0)x=(q1-1)*S;
     }else{
       const t=r+S;
       x-=(t-4<0?t-1:t-4)>>2;
       const q1=div(x,S),short=x-q1*S+S;
       if(short>0&&short<=7)x=(q1-1)*S;
     }
   }
 }
 const settled=!held&&v===0&&x%S===0;
 const cue=v<0?div(x,S)!==div(previous,S):v>0?div(x+100*S,S)!==div(previous+100*S,S):settled;
 return {x,v,index:campAreaIndex(x,count),settled,cue};
}
