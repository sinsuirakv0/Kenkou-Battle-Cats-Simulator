import {parseAssetText} from '../asset-studio/project.js';

export const motionSlots=Object.freeze([
  Object.freeze({key:'walk',slot:'00',label:'移動'}),
  Object.freeze({key:'idle',slot:'01',label:'待機'}),
  Object.freeze({key:'attack',slot:'02',label:'攻撃'}),
  Object.freeze({key:'knockback',slot:'03',label:'KB'}),
]);
const encoder=new TextEncoder();
export function cleanMotionFiles(value,legacy=''){
  if(value==null)value={};
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!motionSlots.some(slot=>slot.key===key)))
    throw Error('モーションは移動・待機・攻撃・KBの4種類を指定してください。');
  const out={};let size=0;
  for(const {key} of motionSlots){
    const text=Object.hasOwn(value,key)?value[key]:key==='attack'?legacy:'';
    if(typeof text!=='string'||text.includes('\0')||(size+=encoder.encode(text).length)>1024*1024)
      throw Error('4モーションは合計1 MiB以下のテキストにしてください。');
    if(text)out[key]=text;
  }
  return out;
}
export function validateNativeIdentity(side,stem){
  const match=/^([0-9]{3,6})_([fcsume])$/.exec(stem??'');
  if(!match||String(Number(match[1])).padStart(3,'0')!==match[1]||
      (side==='enemy'?match[2]!=='e':side==='ally'?match[2]==='e':true))
    throw Error('素材名は、味方なら 000_f、敵なら 000_e のようにIDと形態を指定してください。');
  return stem;
}
export function nativeMotionSelection(name,side){
  const match=/^([0-9]{3,6}_[fcsume])(0[0-3])\.maanim$/.exec(name);
  if(!match)throw Error('モーションは本家と同じ末尾00〜03（例：000_f02.maanim）の名前で選択してください。');
  const stem=validateNativeIdentity(side,match[1]);
  return {stem,key:motionSlots.find(entry=>entry.slot===match[2]).key};
}
export function validateMotionText(text){return parseAssetText('maanim',text);}
export function nativeMotionText(text){
  validateMotionText(text);
  return text.replace(/^(\s*?)\[(maanim|modelanim:animation2?)\]/i,(_all,space,tag)=>space+'['+(tag.toLowerCase()==='maanim'?'modelanim:animation':tag.toLowerCase())+']');
}
export function nativeModelText(text){
  parseAssetText('mamodel',text);
  return text.replace(/^(\s*?)\[(mamodel|modelanim:model2?)\]/i,(_all,space,tag)=>space+'['+(tag.toLowerCase()==='mamodel'?'modelanim:model':tag.toLowerCase())+']');
}
export function nativeCutText(text,stem){
  parseAssetText('imgcut',text);
  const lines=text.split('\n');
  const row=lines.map((line,index)=>({line,index})).filter(({line})=>line.trim())[2];
  lines[row.index]=row.line.replace(/^(\s*).*?(\s*)$/,(_all,left,right)=>left+stem+'.png'+right);
  return lines.join('\n').replace(/^(\s*?)\[imgcut\]/i,'$1[imgcut]');
}
