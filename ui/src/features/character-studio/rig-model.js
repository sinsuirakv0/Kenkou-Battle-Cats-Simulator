import {createAssetProject, parseAssetText, updateCell} from '../asset-studio/project.js';
import {evaluateMaAnimTrackValue} from '../motion/motion-engine.js';

const MAX_INT=2147483647;
const MIN_INT=-2147483648;
export const maxRigFrame=18000;
export const rigMotionSlots=[
  ['walk','移動','00'],['idle','待機','01'],['attack','攻撃','02'],['knockback','KB','03'],
];
const motionSlotKeys=new Set(rigMotionSlots.map(([key])=>key));
export const defaultRigMotion='attack';
const emptyModel='[modelanim:model]\n3\n1\n-1,-1,0,0,0,0,0,0,100,100,0,255,0,基準点\n100,360,255\n0\n';
const emptyAnimation='[modelanim:animation]\n1\n0\n';

export const restFields=[
  ['x','位置 X',4],['y','位置 Y',5],['pivotX','支点 X',6],['pivotY','支点 Y',7],
  ['scaleX','拡縮 X',8],['scaleY','拡縮 Y',9],['angle','回転',10],['opacity','不透明度',11],['zIndex','重なり順',3],
];
export const animatedFields=[['x','位置 X',4],['y','位置 Y',5],['angle','回転',11]];
const motionFields=new Map(animatedFields.map(([field,,operation])=>[field,operation]));
const restColumns=new Map(restFields.map(([field,,column])=>[field,column]));

function integer(value,label,min=MIN_INT,max=MAX_INT){
  if(!Number.isSafeInteger(value)||value<min||value>max)throw Error(label+'は '+min+'〜'+max+' の整数にしてください。');
  return value;
}

function lines(source){
  return source.split('\n').map((line,index)=>({line,index})).filter(({line})=>line.trim());
}

function replaceIntegerLine(content,index,value){
  content[index]=content[index].replace(/[+-]?\d+/,String(value));
}

function insertLine(content,index,text){
  const cr=content.some(line=>line.endsWith('\r'))?'\r':'';
  content.splice(index,0,text+cr);
}

// 旧下書きの単独 maanim は従来の攻撃モーションとして保持する。
export function rigMotionTexts(project){
  const source=project?.motionFiles??{};
  return Object.fromEntries(rigMotionSlots.map(([key])=>[key,
    typeof source[key]==='string'?source[key]:key===defaultRigMotion&&typeof source.maanim==='string'?source.maanim:'']));
}

function checkedSlot(slot){
  if(!motionSlotKeys.has(slot))throw Error('未対応のモーションです。');
  return slot;
}

export function rigSources(project,slot=defaultRigMotion){
  return {
    imgcut:project?.imgcutText??'',
    mamodel:project?.modelText??'',
    maanim:rigMotionTexts(project)[checkedSlot(slot)],
  };
}

export function rigMotionPatch(project,text,slot=defaultRigMotion){
  const motionFiles=rigMotionTexts(project);
  motionFiles[checkedSlot(slot)]=text;
  return {motionFiles};
}

export function buildRigProject(project,image,animated,slot=defaultRigMotion){
  const {imgcut,mamodel,maanim}=rigSources(project,slot);
  return createAssetProject({imgcut,mamodel,maanim:animated?maanim:''},image);
}

export function readRigParents(model,motion,frame){
  const parents=model.parts.map(part=>part.parent);
  for(const track of motion?.tracks??[]){
    if(track.property!==0||!model.parts[track.partIndex])continue;
    const value=evaluateMaAnimTrackValue(track,frame);
    if(value!==undefined)parents[track.partIndex]=Math.trunc(value);
  }
  const completed=new Set([-1]);
  for(let index=0;index<parents.length;index++){
    if(completed.has(index))continue;
    const chain=new Set();
    let current=index;
    while(!completed.has(current)){
      if(!Number.isInteger(current)||current<0||current>=parents.length)
        throw Error(frame+'F：部位 #'+index+' の親番号が範囲外です。');
      if(chain.has(current))
        throw Error(frame+'F：部位 #'+current+' の親関係が循環しています。詳細編集で親のキーを確認してください。');
      chain.add(current);current=parents[current];
    }
    for(const visited of chain)completed.add(visited);
  }
  return parents;
}

export function buildRigTransition(project,image,from,to,cutFrame=null){
  if(from===to)throw Error('切り替え先には別のモーションを指定してください。');
  const texts=rigMotionTexts(project);
  if(!texts[checkedSlot(from)].trim()||!texts[checkedSlot(to)].trim())
    throw Error('切り替え元と先にモーションを作成・読み込みしてください。');
  const source=buildRigProject(project,image,true,from).project;
  const target=buildRigProject(project,image,true,to).project;
  if(!source||!target)throw Error('切り出しと組み立てを済ませてください。');
  const sourceFrame=cutFrame==null?source.motions.local.maxFrame:
    integer(cutFrame,'切り替え元フレーム',0,source.motions.local.maxFrame);
  const targetFrame=target.motions.local.maxFrame;
  return {from,to,source,target,sourceFrame,targetFrame,length:sourceFrame+targetFrame+2};
}

export function rigTransitionFrame(plan,cursor){
  const at=Math.max(0,Math.min(plan.length-1,Math.floor(cursor)||0));
  return at<=plan.sourceFrame?{slot:plan.from,project:plan.source,frame:at}:
    {slot:plan.to,project:plan.target,frame:at-plan.sourceFrame-1};
}

export function addRigPart(modelText,imgcutText,index){
  const cuts=parseAssetText('imgcut',imgcutText).parsed.cuts;
  integer(index,'切り出し番号',0,cuts.length-1);
  const cut=cuts[index];
  if(cut.width<1||cut.height<1)throw Error('幅と高さのある切り出しを選んでください。');
  const source=modelText.trim()?modelText:emptyModel;
  const {rows,parsed}=parseAssetText('mamodel',source);
  const count=parsed.parts.length;
  if(count>=512)throw Error('部位は512個までです。');
  const root=parsed.parts.find(part=>part.parent===-1&&part.id===-1)??parsed.parts.find(part=>part.parent===-1);
  const highest=Math.max(0,...parsed.parts.map(part=>part.zIndex));
  const name=cut.name?','+cut.name:'';
  const values=[root.index,0,index,Math.min(highest+1,MAX_INT),0,0,
    Math.floor(cut.width/2),Math.floor(cut.height/2),parsed.scaleUnit,parsed.scaleUnit,0,parsed.opacityUnit,0];
  const content=source.split('\n');
  replaceIntegerLine(content,lines(source)[2].index,count+1);
  insertLine(content,rows[count-1].line+1,values.join(',')+name);
  const text=content.join('\n');
  parseAssetText('mamodel',text);
  return {text,index:count};
}

export function canParent(parts,child,parent){
  if(!parts[child]||parent< -1||parent>=parts.length||!Number.isInteger(parent))return false;
  let remaining=parts.length;
  while(parent>=0&&remaining-->0){
    if(parent===child)return false;
    parent=parts[parent]?.parent??-1;
  }
  return parent<0;
}

export function hasAnimatedParents(project){
  return Object.values(rigMotionTexts(project)).some(value=>value.trim()&&
    parseAssetText('maanim',value).parsed.tracks.some(track=>track.property===0));
}

export function editRigRest(source,index,changes,{parentTracked=false}={}){
  const {rows,parsed}=parseAssetText('mamodel',source);
  const part=parsed.parts[index];
  if(!part)throw Error('キャンバスか部位一覧から部位を選択してください。');
  let result=source;
  for(const [field,value] of Object.entries(changes)){
    const parent=field==='parent';
    const column=parent?0:restColumns.get(field);
    if(column===undefined)throw Error('未対応の部位設定です。');
    integer(value,'設定値');
    if(value===part[field])continue;
    if(parent&&(parentTracked||!canParent(parsed.parts,index,value)))throw Error(parentTracked?
      '親を切り替えるモーションがあるため、基本姿勢の親を変更できません。':'自分や子孫を親に指定することはできません。');
    if((field==='x'||field==='y')&&(changes.parent??part.parent)<0)throw Error('親なしの部位はモーションで移動できます。');
    if(field==='opacity')integer(value,'不透明度',0,Math.max(0,parsed.opacityUnit));
    result=updateCell(result,rows[index],column,value);
  }
  parseAssetText('mamodel',result);
  return result;
}

// maanim の位置と回転は mamodel の基本値に加算される。未編集の行はそのまま残す。
function editOneKey(text,partIndex,property,frame,delta){
  const source=text.trim()?text:emptyAnimation;
  const {rows,parsed}=parseAssetText('maanim',source);
  const matches=parsed.tracks.map((track,index)=>({track,index})).filter(({track})=>track.partIndex===partIndex&&track.property===property);
  if(matches.length>1)throw Error('同じ部位・操作のトラックが複数あります。詳細編集を使ってください。');
  const content=source.split('\n');
  const nonblank=lines(source);
  const cr=content.some(line=>line.endsWith('\r'))?'\r':'';
  const makeKey=(f,d)=>[f,d,1,...(parsed.version>=1?[0]:[])].join(',');
  if(matches.length===0){
    if(delta==null)return text;
    const frames=frame===0?[makeKey(frame,delta)]:[makeKey(0,0),makeKey(frame,delta)];
    const insertAt=nonblank.at(-1).index+1;
    replaceIntegerLine(content,nonblank[2].index,parsed.tracks.length+1);
    content.splice(insertAt,0,...[[partIndex,property,1].join(','),String(frames.length),...frames].map(line=>line+cr));
    return content.join('\n');
  }
  const {track,index}=matches[0];
  const at=track.keys.findIndex(key=>key.frame>=frame);
  const same=at>=0&&track.keys[at].frame===frame;
  if(delta==null&&!same)return text;
  if(![0,1].includes(track.loop)||track.keys.some((key,i)=>i>0&&key.frame===track.keys[i-1].frame))
    throw Error('反復または重複フレームのあるトラックは詳細編集を使ってください。');
  const rowIndex=parsed.tracks.slice(0,index).reduce((sum,t)=>sum+t.keys.length+1,0);
  const trackLine=rows[rowIndex].line;
  const countLine=nonblank[nonblank.findIndex(({index})=>index===trackLine)+1].index;
  if(same&&delta!=null)return updateCell(source,rows[rowIndex+1+at],1,delta);
  if(delta==null){
    content.splice(rows[rowIndex+1+at].line,1);
    replaceIntegerLine(content,countLine,track.keys.length-1);
    return content.join('\n');
  }
  const insertion=at>=0?rows[rowIndex+1+at].line:track.keys.length?rows[rowIndex+track.keys.length].line+1:countLine+1;
  replaceIntegerLine(content,countLine,track.keys.length+1);
  insertLine(content,insertion,makeKey(frame,delta));
  return content.join('\n');
}

export function editRigKeys(modelText,motionText,index,frame,changes){
  integer(frame,'フレーム',0,maxRigFrame);
  const part=parseAssetText('mamodel',modelText).parsed.parts[index];
  if(!part)throw Error('キーを追加する部位を選択してください。');
  let result=motionText;
  for(const [field,value] of Object.entries(changes)){
    const property=motionFields.get(field);
    if(property===undefined)throw Error('このモーション設定は詳細編集を使ってください。');
    const delta=value===null?null:integer(integer(value,'設定値')-part[field],'キーの差分');
    result=editOneKey(result,index,property,frame,delta);
  }
  if(result.trim())parseAssetText('maanim',result);
  return result;
}

// 親の回転と継承スケールを逆変換して、画面上の移動を親ローカルに戻す。
export function rigLocalDelta(parent,scaleUnit,dx,dy){
  if(!parent)return [dx,dy];
  const [a,b,,c,d]=parent.matrix??[];
  const sx=parent.nativeScaleX/scaleUnit,sy=parent.nativeScaleY/scaleUnit,det=a*d-b*c;
  if(!Number.isFinite(det)||Math.abs(det)<1e-6||sx===0||sy===0)
    throw Error('親の拡縮が 0 のためドラッグできません。');
  return [(d*dx-b*dy)/det/sx,(-c*dx+a*dy)/det/sy];
}
