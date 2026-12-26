// JP16.1.1 00acd4a4 / 00acd70c / 00acd728.
// The UI offset is positive; the original stores its negative.
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
export function campScrollbar(track,view,content,offset){
 const range=content-view,thumb=Math.max(14,track.h*view/content);
 if(!(range>0&&thumb<track.h))return null;
 const p=clamp(offset/range,0,1),n=Math.trunc(thumb);
 const y=track.y+p*(track.h-n);
 return {n,y,thumb,thumbTravel:Math.trunc(track.h-thumb),range};
}
export function campTrackOffset(track,view,content,currentY){
 const g=campScrollbar(track,view,content,0);
 if(!g||g.thumbTravel<1)return 0;
 return Math.trunc(clamp((currentY-track.y-g.thumb/2)/g.thumbTravel,0,1)*g.range);
}
