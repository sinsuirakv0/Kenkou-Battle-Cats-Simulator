// JP16.1.1 006b4fac / 0046ff84. Camera coordinates are 10× logical pixels.
export function createCampSlide(width,view='expedition'){
 const max=Math.max(1,Math.trunc(width))*10,side=view==='ototo'?1:0;
 return {max,side,x:side*max,v:0,active:false};
}
export function campSwipeAngle(dx,dy){
 if(!dx&&!dy)return false;
 const degrees=Math.atan2(dy,dx)*180/Math.PI;
 const a=Math.trunc(dy<0?degrees+360:degrees);
 return a>134&&a<226||a>314||a<46;
}
export function campSlideOffset(s){return Math.trunc(s.x/10);}
function move(s,delta){
 s.x+=delta;
 if(s.x<0){s.x=0;s.v=0;s.side=0;s.active=false;}
 else if(s.x>s.max){s.x=s.max;s.v=0;s.side=1;s.active=false;}
}
export function holdCampSlide(s,dx){
 s.v=Math.trunc(dx);
 s.active=true;
 // A held finger can cross an endpoint and continue in the other direction.
 // Native side commits on the strict overshoot, not on exact equality.
 move(s,-10*s.v);
}
export function releaseCampSlide(s){
 if(s.x!==0&&s.x!==s.max&&Math.abs(s.v)<80)
   s.v=s.x<s.max-s.x?80:s.v>20?80:-80;
 if(Math.abs(s.v)<=10){s.v=0;s.active=false;}
 else s.active=true;
}
export function advanceCampSlide(s){
 if(!s.active||Math.abs(s.v)<=10)return false;
 const before=s.x;
 move(s,-5*s.v);
 return before!==s.x||!s.active;
}
export function requestCampSlide(s,view){
 const side=view==='ototo'?1:0;
 if(s.active||side===s.side)return false;
 // Tap/keyboard convenience uses the ordinary native release speed.
 s.v=side?-80:80;s.active=true;
 return true;
}
