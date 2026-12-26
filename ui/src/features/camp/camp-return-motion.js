import {parseMaAnim} from '../motion/motion-engine.js';

export const GAMA_RETURN_BODY_CLIPS=Object.freeze(['runR','success00','success01']);
export const OTOTO_RETURN_BODY_CLIPS=Object.freeze(['runL','happy']);
export const GAMA_RETURN_BODY_FILES=Object.freeze(GAMA_RETURN_BODY_CLIPS.map(c=>'ImageData/gamatoto_'+c+'.maanim'));
export const OTOTO_RETURN_BODY_FILES=Object.freeze(OTOTO_RETURN_BODY_CLIPS.map(c=>'ImageData/castleCustom_mainChara_'+c+'.maanim'));
export function campReturnBodySpans(data,clips,files){
 const spans=Object.create(null);
 files.forEach((p,i)=>{
  try{
   const m=parseMaAnim(data?.files?.[p]??data?.[p]);
   const span=Math.max(0,...m.tracks.filter(t=>t.keys.length).map(t=>t.lastFrame));
   if(Number.isSafeInteger(span)&&span>0)spans[clips[i]]=span;
  }catch{/* absent optional asset: avoid inventing a clip span */}
 });
 return spans;
}
// For return poses, the actor advances through two loops before counter reset.
// Frame is sent straight into the motion engine; do not halve it.
export function advanceCampReturnBodyFrame(frame,span){
 const next=(Number.isSafeInteger(frame)&&frame>=0?frame:0)+1;
 return span>0&&next>=span*2?0:next;
}

// The completion taps use the same per-update scale table for both captains.
// JP15.7.2〜15.7.4 raw .data: 0,0,6,-10,0,0,0. JP16.1.1 006e0380 / 0063d7fc
// have the same indexed lookup and signed /5; that revision’s table bytes are not confirmed.
const RETURN_TAP_SCALE_OFFSETS=Object.freeze([0,0,6,-10,0,0,0]);
export function campLegacyPressDelta(counter){return RETURN_TAP_SCALE_OFFSETS[counter]??0;}
export function campReturnTapScale(counter){
 return (100+Math.trunc(campLegacyPressDelta(counter)/5))/100;
}
