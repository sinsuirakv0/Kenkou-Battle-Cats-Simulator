// JP16.1.1 006b8aa0 -> 006b8b38 / 0046a59c. No RNG or time changes.
export function campWipeGeometry(frame,W,H){
 if(!Number.isInteger(frame)||frame<1||frame>22)return null;
 const d=frame<12?frame:frame-1,left=W-Math.trunc(W*d/10),right=left+W+110;
 const triangles=[];
 for(const [x,dx,origin,half,height] of [[left,-110,-384,55,110],[right,110,-384,55,110],[left,-55,-274,24,48],[right,55,-274,24,48]])
  for(let i=0;i<10;i++){const y=origin+158*i;triangles.push([[x+dx,y+half],[x,y],[x,y+height]]);}
 return {triangles,rect:{x:left,y:0,w:W+110,h:H}};
}
export function campExpeditionWipe(transition){
 if(!transition||!['departure','force','result'].includes(transition.kind))return 0;
 const value=transition.counter-(transition.kind==='result'?6:0);
 return Number.isInteger(value)&&value>=1&&value<=22?value:0;
}
export function campOtotoWipe(ototo){
 const frame=ototo?.finishTransition?ototo.finishTransition-6:ototo?.cancelTransition||ototo?.transition||0;
 return Number.isInteger(frame)&&frame>=1&&frame<=22?frame:0;
}
// The whole scene transition owns input, including the opening frames before the wipe is visible.
export function campTransitionBlocksInput(view,state){
 if(view!=='ototo')return Boolean(state?.expedition?.transition);
 const o=state?.misc?.ototo;
 return Boolean(o?.transition||o?.cancelTransition||o?.finishTransition);
}
export function drawCampWipe(ctx,frame,W,H){
 const geometry=campWipeGeometry(frame,W,H);if(!geometry)return false;
 ctx.save();
 try{
  // Rasterize the union as one opaque path: separate fills leave a fractional
  // anti-aliasing seam where the native triangles share the rectangle's edge.
  ctx.fillStyle='#000';ctx.beginPath();
  for(const [[x0,y0],[x1,y1],[x2,y2]] of geometry.triangles){
   ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.lineTo(x2,y2);ctx.closePath();
  }
  const {x,y,w,h}=geometry.rect;ctx.rect(x,y,w,h);ctx.fill();
 }finally{ctx.restore();}
 return true;
}
