// 導入済み統合データに限定したキャンプ素材アダプタ。外部取得経路を持たない。
import {parseImgCut,parseMaModel,parseMaAnim,createMotionProject,buildNativeDrawPackets,modelConfigPoint} from '../motion/motion-engine.js';
import {NativeWebGLRenderer} from '../motion/native-webgl-renderer.js';
import {GAMA_RETURN_BODY_FILES,OTOTO_RETURN_BODY_FILES} from './camp-return-motion.js';
import {MAP_ACTOR_FILES,MEMBER_ACTOR_FILES,ZONE_ACTOR_FILE,GAMA_BUBBLE_FILES,INARI_MODEL,INARI_CLIPS,INARI_FILES} from './camp-expedition.js';

const numbered=(base,start,end)=>Array.from({length:end-start+1},(_,i)=>'Data/'+base+'_'+String(i+start).padStart(3,'0')+'.csv');
export const CAMP_REQUIRED_TABLES=Object.freeze([
 'Data/GamatotoExpedition.csv','Data/GamatotoExpedition_Limit.csv','Data/GamatotoExpedition_Members.csv',
 'Data/GamatotoUnlockData.tsv','Data/GamatotoExpedition_Stage.csv','Data/GamatotoExpedition_Stage_EVENT.csv',
 'Data/GamatotoExpedition_SpecialDropItem.csv','Data/Gamatoto_Bonus.csv','res/GamatotoExpedition_Members_name_ja.csv',
 'Data/jinja_saisen.csv','Data/jinja_saisen_exdrop.csv','res/jinja_level.csv','Data/omikuji_reward.csv','res/omikuji_text.csv','res/omikuji_rewardtext.tsv',
 'Data/Adreward_table.csv','Data/CastleMixRecipe.csv','Data/CastleCustomLimit.csv','Data/CastleRecipeUnlockData.csv','Data/CastleRecipeUnlock.csv',
 ...numbered('CastleRecipe',0,7),...numbered('BaseRecipe',1,7),...numbered('DecoRecipe',1,7)
]);
export const CAMP_OPTIONAL_TABLES=Object.freeze([
 'Data/Gatyaitembuy.csv','Data/bg.csv','res/GatyaitemName.csv','Data/GamatotoCollabo.tsv','Data/jinja_member.tsv',
 'res/GamatotoExpedition_Log_1_ja.csv','res/GamatotoExpedition_Log_2_ja.csv','res/GamatotoExpedition_Log_3_ja.csv','res/GamatotoExpedition_Message_ja.csv',
 'res/localizable.tsv','res/CastleRecipeDescriptions.csv','Data/drop_chara.csv','res/GamatotoExpedition_Stage_Free_ja.csv',
 ...MAP_ACTOR_FILES,...MEMBER_ACTOR_FILES,ZONE_ACTOR_FILE,...GAMA_BUBBLE_FILES,...GAMA_RETURN_BODY_FILES,...OTOTO_RETURN_BODY_FILES,'ImageData/castleCustom_researcher_happy.maanim',...INARI_FILES
]);
export const CAMP_TABLES=Object.freeze([...CAMP_REQUIRED_TABLES,...CAMP_OPTIONAL_TABLES]);

export function campAssetPath(path){
 if(typeof path!=='string'||path.length>180||!/^(?:Data|res|Image|ImageData|Number|Map)\/[a-zA-Z0-9_]+\.(?:csv|tsv|png|imgcut|mamodel|maanim)$/.test(path))throw new Error('素材パスが不正です');
 return path;
}
export function campAssetUrl(path,pin){
 campAssetPath(path);
 if(typeof pin?.buildId!=='string'||!/^[-a-zA-Z0-9_.]{1,150}$/.test(pin.buildId)||!/^([a-fA-F0-9]{40})$/.test(pin.revision??''))throw new Error('統合データの版が不正です');
 return '/api/asset/'+path+'?'+new URLSearchParams({localBuild:pin.buildId,localRevision:pin.revision});
}
function statusPin(raw){
 const m=raw?.metadata;
 if(!m||typeof m.version!=='string'||m.region!=='jp')throw new Error('日本版の導入済み統合データが必要です');
 const pin={buildId:m.build_id,revision:m.revision,version:m.version,region:m.region};
 campAssetUrl(CAMP_REQUIRED_TABLES[0],pin);return Object.freeze(pin);
}
async function bounded(response,max){
 const declared=response.headers?.get('content-length');
 if(declared!==null&&declared!==undefined&&Number.isFinite(Number(declared))&&Number(declared)>max)throw new Error('素材サイズ上限を超えています');
 const bytes=await response.arrayBuffer();
 if(bytes.byteLength>max)throw new Error('素材サイズ上限を超えています');
 return bytes;
}
async function readResponse(fetcher,url,signal){
 const response=await fetcher(url,{signal,cache:'no-store',redirect:'error'});
 if(!response.ok)throw new Error('導入済み素材を確認できません ('+response.status+')');
 return response;
}
function makeQueue(limit=6){
 let active=0;const list=[];
 function next(){while(active<limit&&list.length){
  const item=list.shift();active++;
  Promise.resolve().then(item.run).then(item.resolve,item.reject).finally(()=>{active--;next();});
 }}
 return run=>new Promise((resolve,reject)=>{list.push({run,resolve,reject});next();});
}
export async function loadCampData({fetcher=fetch,signal,onProgress=()=>{}}={}){
 const pin=statusPin(await (await readResponse(fetcher,'/api/status',signal)).json());
 const read=async path=>new TextDecoder('utf-8',{fatal:true}).decode(await bounded(await readResponse(fetcher,campAssetUrl(path,pin),signal),4*1024*1024));
 const files=Object.create(null), missing=[],queue=makeQueue();
 let done=0;
 await Promise.all(CAMP_TABLES.map(path=>queue(async()=>{try{files[path]=await read(path);}catch(error){if(signal?.aborted)throw error;missing.push(path);}finally{onProgress(++done,CAMP_TABLES.length);}})));
 const current=statusPin(await (await readResponse(fetcher,'/api/status',signal)).json());
 if(pin.buildId!==current.buildId||pin.revision!==current.revision)throw new Error('統合データが途中で変更されました。再読込してください');
 return {pin,files,missing:missing.sort(),missingRequired:missing.filter(p=>CAMP_REQUIRED_TABLES.includes(p)).sort()};
}

const namedSheets=/^(?:bg00[012]|img005_1|img00[15689]_ja|img0(?:24|29)_ja|img021|img102|img060_0[1-4](?:_(?:C_\d{3}|S_\d{3}|jinja_\d{3}))?|gama_map_(?:\d{2}|event_\d{2})|nyankoCastle_00[023]_0[0-7]|castleCustom_map_00|(?:castle|DecoBase)Custom_name_0[0-7])$/;
function sheetFiles(base){
 if(!namedSheets.test(base))return null;
 if(/^nyankoCastle_00[023]_0[0-7]$/.test(base))return {image:'Number/'+base+'.png',cut:'ImageData/'+base+'.imgcut'};
 if(base==='img005_ja')return {image:'Image/img005.png',cut:'ImageData/img005.imgcut'};
 const isMap=base.startsWith('gama_map_')||base==='castleCustom_map_00';
 const isName=/Custom_name_/.test(base);
 const cut=/^bg00[012]$/.test(base)?'bg00':isMap?'gama_map_ALL':isName?base.slice(0,-2)+'ALL':base;
 return {image:(isName?'Map/':'Image/')+base+'.png',cut:'ImageData/'+cut+'.imgcut'};
}
const standardMotion=/^(?:actionL|actionR|waitL|waitR|walkL|walkR|runL|runR|happy|success00|success01)(?:_open)?$/;
const to3=n=>String(n).padStart(3,'0');
const imageTexture=(folder,stem,cut=stem)=>({image:folder+'/'+stem+'.png',cut:'ImageData/'+cut+'.imgcut'});
// modelのidは配置されるテクスチャslot。解析で未確認のslotを勝手に補わない。
export function actorFiles(model,clip,options={}){
 if(typeof model!=='string'||typeof clip!=='string'||model.length>90||clip.length>90)return null;
 const out={model:'',animation:'',textures:[]};
 const tex=(id,folder,stem,cut)=>out.textures[id]=imageTexture(folder,stem,cut);
 const arena=base=>tex(60,'Image',base);
 if(/^jinja_00[1-8]$/.test(model)){
   if(![model+'_00',model+'_01',model+'_02','00','01','02'].includes(clip))return null;
   out.model=model;out.animation=clip.length===2?model+'_'+clip:clip;tex(1,'Image',model);
 }else if(/^img060_[012]$/.test(model)){
   if(![model,model+'_remove','idle','remove'].includes(clip))return null;out.model=model;out.animation=clip==='idle'?model:clip==='remove'?model+'_remove':clip;arena('img060_01');
 }else if(model==='castleCustom_mainChara_001'||model==='castleCustom_researcher_001'){
   const base=model.slice(0,-4),short=clip.startsWith(base+'_')?clip.slice(base.length+1):clip;
   if(!standardMotion.test(short))return null;out.model=model;out.animation=base+'_'+short;tex(1,'Number',model);
 }else if(model==='gamatoto'||model==='gamatotoMembers'){
   const short=clip.startsWith(model+'_')?clip.slice(model.length+1):clip;
   if(!standardMotion.test(short))return null;
   out.model=model+'_002';out.animation=model+'_'+short;
   // 006dee38 と 006f2b38：body slot1=001、costume slot2。隊員rarity0..4→002..006、Lv1衣装は002。
   const index=Number(options.textureIndex??(model==='gamatoto'?options.costume??2:Number.isInteger(options.rarity)?options.rarity+2:NaN));
   if(!Number.isInteger(index)||index<2||index>(model==='gamatoto'?23:6))return null;
   tex(1,'Number',model+'_001');tex(2,'Number',model+'_'+to3(index),model+'_002');
 }else if(/^gamatotoMembers_(?:C_(?:008|058|098|126|224)|S_403|jinja_000)$/.test(model)){
   const short=clip.startsWith(model+'_')?clip.slice(model.length+1):clip;
   if(!standardMotion.test(short))return null;
   out.model=model;out.animation=model+'_'+short;
   // コラボ画像とimgcutの対応は固定版の根拠が揃ったモデルのみ。
   if(options.textureVerified!==true||!/^gamatotoMembers_(?:C_\d{3}|S_\d{3}|jinja_000)$/.test(options.textureStem??''))return null;
   tex(0,'Number',options.textureStem);
 }else if(['gamatoto_LvUp_000','img060_gamatoto_camp_001','img060_gamatoto_fire_001','img060_success01_effect01','huki001'].includes(model)){
   const allowed=model==='huki001'?['huki001_hammerL','huki001_hammerR','huki001_omikuzi','huki001_tizu','huki001_kinkai','hammerL','hammerR','omikuzi','tizu','kinkai']:[model,...(model==='gamatoto_LvUp_000'?['levelUp']:model==='img060_success01_effect01'?['success01']:[])];
   if(!allowed.includes(clip))return null;out.model=model;out.animation=model==='huki001'&&!clip.startsWith('huki001_')?'huki001_'+clip:clip==='levelUp'||clip==='success01'?model:clip;arena('img060_01');
 }else if(model==='gamatoto_bonus'){
   if(clip!==model)return null;out.model=model;out.animation=model;tex(0,'Number',model);
 }else return null;
 return {model:'ImageData/'+out.model+'.mamodel',animation:'ImageData/'+out.animation+'.maanim',textures:out.textures};
}

// Prepare the non-audio projects that can appear on the first logical frames.
export function campStartupMotionRequests({costume=2,shrineGrade=1}={}){
 const verifiedCostume=Number.isInteger(costume)&&costume>=2&&costume<=23?costume:2;
 const grade=Number.isInteger(shrineGrade)&&shrineGrade>=1&&shrineGrade<=8?shrineGrade:1;
 const shrine='jinja_'+to3(grade),list=[];
 for(const skin of new Set([2,verifiedCostume]))for(const clip of ['waitL','runL','runR','success00','success01'])
   list.push(['gamatoto',clip,{costume:skin,textureIndex:skin,textureVerified:true}]);
 for(const clip of ['waitR','runR','runL','waitL_open','happy'])list.push(['castleCustom_mainChara_001',clip,{}]);
 for(const selector of ['00','01','02'])list.push([shrine,shrine+'_'+selector,{}]);
 for(const clip of ['tizu','kinkai','hammerL','hammerR','omikuzi'])list.push(['huki001',clip,{}]);
 for(let rarity=0;rarity<5;rarity++)for(const clip of ['runR','waitL'])list.push(['gamatotoMembers',clip,{textureVerified:true,textureIndex:rarity+2}]);
 for(const clip of ['waitL','runR','happy'])list.push(['castleCustom_researcher_001',clip,{}]);
 for(const clip of INARI_CLIPS)list.push([INARI_MODEL,clip,{textureVerified:true,textureStem:INARI_MODEL}]);
 for(const type of [0,1,2])for(const suffix of ['','_remove'])list.push(['img060_'+type,'img060_'+type+suffix,{}]);
 for(const model of ['gamatoto_bonus','img060_gamatoto_camp_001','img060_gamatoto_fire_001'])list.push([model,model,{}]);
 return list;
}

export function createCampAssets(pin,{fetcher=fetch,signal,onDiagnostic=()=>{},itemTable='',backgroundTable='',W=960,H=640}={}){
 const queue=makeQueue(),texts=new Map(),images=new Map(),sheets=new Map(),projects=new Map(),reported=new Set();let glCanvas,renderer,bgCanvas,bgKey='',disposed=false,backgroundIndex=null,rendererRetryAt=0,rendererFailures=0;
 const report=(key,error)=>{if(!disposed&&!reported.has(key)){reported.add(key);onDiagnostic({key,message:String(error?.message??error)});}};
 function entry(cache,key,load){
  if(!cache.has(key)){
   const e={status:'loading',value:null,promise:null};cache.set(key,e);
   e.promise=Promise.resolve().then(load).then(v=>{if(!disposed){e.status='ready';e.value=v;}return v;},error=>{e.status='error';report(key,error);return null;});
  }
  return cache.get(key);
 }
 const response=path=>queue(()=>readResponse(fetcher,campAssetUrl(path,pin),signal));
 const backgrounds=Array(3).fill(null);
 for(const line of String(backgroundTable).replace(/^\uFEFF/,'').split(/\r?\n/)){
  const cells=line.split(',');if(!/^[0-2]$/.test(cells[0]))continue;
  const v=cells.map(Number);if(v.slice(1,13).length===12&&v.slice(1,13).every(x=>Number.isInteger(x)&&x>=0&&x<=255))backgrounds[v[0]]=Array.from({length:4},(_,i)=>v.slice(1+i*3,4+i*3));
 }
 const itemImages=String(itemTable).replace(/^\uFEFF/,'').split(/\r?\n/).slice(1).map(line=>{const field=line.split(',')[11];return /^\d+$/.test(field??'')?Number(field):null;});
 async function textFile(path){
  const v=await entry(texts,path,async()=>new TextDecoder('utf-8',{fatal:true}).decode(await bounded(await response(path),4*1024*1024))).promise;
  if(v===null)throw new Error('テキスト素材なし: '+path);return v;
 }
 function imageEntry(path){
  return entry(images,path,async()=>{
   const bytes=await bounded(await response(path),32*1024*1024);
   const view=new Uint8Array(bytes);
   if(![137,80,78,71,13,10,26,10].every((b,i)=>view[i]===b))throw new Error('PNGの形式が不正です');
   const url=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));
   try{const image=new Image();image.src=url;await image.decode();
    if(!(image.naturalWidth>0&&image.naturalHeight>0&&image.naturalWidth<=8192&&image.naturalHeight<=8192&&image.naturalWidth*image.naturalHeight<=20000000))throw new Error('画像寸法が不正です');
    return image;
   }finally{URL.revokeObjectURL(url);}
  });
 }
 async function imageFile(path){const v=await imageEntry(path).promise;if(v===null)throw new Error('画像素材なし: '+path);return v;}
 async function texture(spec){
  const [image,cut]=await Promise.all([imageFile(spec.image),textFile(spec.cut)]);
  return {image,imgcut:parseImgCut(cut)};
 }
 function getSheet(base){
  const spec=sheetFiles(base);
  if(!spec){report(base,'確認済みのアトラス名ではありません');return null;}
  const e=entry(sheets,base,async()=>{const v=await texture(spec);return {image:v.image,cuts:v.imgcut.cuts,imgcut:v.imgcut};});
  return e.value;
 }
 async function preloadSheet(base){getSheet(base);return sheets.get(base)?.promise??null;}
 // 009d101c による3時間帯、006b8614 の960×640タイル。仮想時計の時刻で選ぶ。
 function drawCampBackground(ctx,scene={}){
  const hour=Math.floor(((scene.clock?.now??0)%86400+86400)%86400/3600);
  const index=backgroundIndex??=(hour>=6&&hour<=15?0:hour>=16&&hour<=18?1:2);
  const sheet=getSheet('bg00'+index),cut=sheet?.cuts?.[0];
  if(!sheet||!cut)return false;
  const w=scene.W??W,h=scene.H??H,scroll=((Math.trunc(scene.scroll??0)%960)+960)%960;
  // 原本のbg.csv固定値。カメラ補正0での補間・アンカーは暫定表示。
  const colors=backgrounds[index];
  if(!colors){report('Data/bg.csv','背景色の原本不足');return false;}
  // 物理pixel端の分数化でtile境界に縦線が出ないよう論理整数座標で先に単一面へ合成する。
  const cacheKey=[index,w,h,scroll].join(':');
  if(!bgCanvas||cacheKey!==bgKey){
   if(!bgCanvas)bgCanvas=document.createElement('canvas');
   if(bgCanvas.width!==w)bgCanvas.width=w;
    if(bgCanvas.height!==h)bgCanvas.height=h;
   const b=bgCanvas.getContext('2d');if(!b)return false;
   const rgb=v=>'rgb('+v.join(',')+')';
   const sky=b.createLinearGradient(0,-40,0,520);sky.addColorStop(0,rgb(colors[0]));sky.addColorStop(1,rgb(colors[1]));b.fillStyle=sky;b.fillRect(0,0,w,520);
   const ground=b.createLinearGradient(0,520,0,680);ground.addColorStop(0,rgb(colors[2]));ground.addColorStop(1,rgb(colors[3]));b.fillStyle=ground;b.fillRect(0,520,w,h-520);
   for(let x=-scroll-960;x<w;x+=960)b.drawImage(sheet.image,cut.x,cut.y,cut.width,cut.height,x,0,960,h);
   bgKey=cacheKey;
  }
  ctx.drawImage(bgCanvas,0,0,w,h);
  return true;
 }
 function drawItem(ctx,id,x,y,w,h,options={}){
  if(!Number.isInteger(id)||id<0||id>9999)return false;
  // Gatyaiの内部行番号と公開報酬IDを混同しない。原本col11が非負なら画像ID。
  if(id>=itemImages.length)return false;
  const icon=itemImages[id]??id;
  const path='Image/gatyaitemD_'+String(icon).padStart(2,'0')+'_f.png';
  const e=imageEntry(path);
  if(!e.value)return false;
  if(w===undefined&&h===undefined&&Number.isFinite(options.scale)&&options.scale>0){w=Math.trunc(e.value.naturalWidth*options.scale);h=Math.trunc(e.value.naturalHeight*options.scale);}
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)return false;
  ctx.drawImage(e.value,x,y,w,h);return true;
 }
 const drawItemNative=(ctx,id,x,y,scale)=>drawItem(ctx,id,x,y,undefined,undefined,{scale});
 function actorEntry(model,clip,options={}){
  if(disposed)return null;
  const spec=actorFiles(model,String(clip),options);
  if(!spec){report(model+':'+clip,'素材対応が未確定です');return false;}
  const key=JSON.stringify(spec);
  const e=entry(projects,key,async()=>{
   const [modelText,animationText]=await Promise.all([textFile(spec.model),textFile(spec.animation)]);
   const [m,a]=[parseMaModel(modelText),parseMaAnim(animationText)];
   const slots=[];
   await Promise.all(spec.textures.map(async(t,i)=>{if(t)slots[i]=await texture(t);}));
   for(const p of m.parts){if(p.id>=0&&!slots[p.id])throw new Error('原本テクスチャslot未対応: '+p.id);}
   return createMotionProject({image:slots.find(Boolean)?.image,imgcut:slots.find(Boolean)?.imgcut,model:m,motions:{clip:a},textures:slots});
  });
  return e;
 }
 async function preloadCampMotions(options={}){
  return Promise.all(campStartupMotionRequests(options).map(args=>actorEntry(...args)?.promise??null));
 }
 function actorConfigPoint(model,clip,frame,options={}){
  if(!Number.isFinite(frame))return null;
  const e=actorEntry(model,clip,options);if(!e?.value)return null;
  if(options.rawConfig===true){const values=e.value.model.configs?.[options.configIndex??0]?.values;return values&&Number.isFinite(values[2])&&Number.isFinite(values[3])?{x:values[2],y:values[3]}:null;}
  const p=modelConfigPoint(e.value,options.configIndex??0,'clip',Math.max(0,Math.floor(frame)));
  return p&&Number.isFinite(p.x)&&Number.isFinite(p.y)?p:null;
 }
 function resetActorRenderer(){
  // A lost canvas is not a valid transparent actor render. Release its resources
  // once and retry with a fresh canvas, not a new context for every actor/frame.
  try{renderer?.dispose();}finally{renderer=null;glCanvas=null;}
 }
 function deferActorRenderer(error){
  resetActorRenderer();rendererFailures=Math.min(4,rendererFailures+1);
  rendererRetryAt=performance.now()+250*2**(rendererFailures-1);
  report('camp-webgl',error);
 }
 function actorRenderer(){
  if(renderer?.gl?.isContextLost()){deferActorRenderer('描画接続が切れました。キャンプ内の人物描画を再接続します。');return false;}
  if(renderer)return true;
  if(performance.now()<rendererRetryAt)return false;
  try{
   glCanvas=document.createElement('canvas');glCanvas.width=W;glCanvas.height=H;
   renderer=new NativeWebGLRenderer(glCanvas,{alpha:true,trackTextures:true});
   return true;
  }catch(error){deferActorRenderer(error);return false;}
 }
 function drawActor(ctx,model,clip,frame,x,y,options={}){
  if(disposed||!Number.isFinite(frame)||!Number.isFinite(x)||!Number.isFinite(y))return false;
  const e=actorEntry(model,clip,options);if(!e?.value)return false;
  try{
   if(!actorRenderer())return false;
   const scale=Number(options.scale??1);
   if(!(scale>0&&scale<=10))return false;
   const alpha=Math.max(0,Math.min(1,Number(options.alpha??1)));
   const packets=buildNativeDrawPackets(e.value,'clip',Math.max(0,Math.floor(frame)),{originX:x,originY:y,scale,alpha,loop:false,useModelAnchor:false,facing:options.facing===-1?-1:1});
   renderer.beginFrame(W,H,[0,0,0,0]);renderer.drawPackets(e.value.image,packets.packets);
   if(renderer.gl.isContextLost()){deferActorRenderer('人物を描画中に描画接続が切れました。再接続します。');return false;}
   ctx.drawImage(glCanvas,0,0,W,H);rendererFailures=0;
   return true;
  }catch(error){report(model+':'+clip,error);return false;}
 }
 // 006b7854→005e668c custom 3 parts. Whole PNG at 127%, unlike card cut0.
 function castleStem(layer,id){return [0,2,3].includes(layer)&&Number.isInteger(id)&&id>=0&&id<=7?'nyankoCastle_'+String(layer).padStart(3,'0')+'_'+String(id).padStart(2,'0'):null;}
 function drawWorldCastle(ctx,{W:width=W,scroll=0,equipment=[0,0,0]}={}){
  const x=Math.trunc(Math.trunc(width*1.5+267-scroll)+(width-960)*.5);
  if(x>=width||x+200<0)return true;
  // camp part enum main=0,base=1,deco=2. Native texture slot is main=000,base=003,deco=002.
  const layers=[[3,equipment[1]??0,279],[2,equipment[2]??0,279],[0,equipment[0]??0,116]];
  const ready=layers.map(([layer,id,y])=>{const stem=castleStem(layer,id);return stem?{image:imageEntry('Number/'+stem+'.png').value,y}:null;});
  if(ready.some(v=>!v?.image))return false;
  for(const {image,y} of ready)ctx.drawImage(image,x,y,Math.trunc(image.naturalWidth*1.27),Math.trunc(image.naturalHeight*1.27));
  return true;
 }
 // 0065fa7c: 127/200 scale; 81px layer offset approximates missing raw rodata.
 function drawCastlePreview(ctx,equipment=[0,0,0],x=286,y=208,scale=.635){
  const layers=[[3,equipment[1]??0,81],[2,equipment[2]??0,81],[0,equipment[0]??0,0]];
  const ready=layers.map(([layer,id,dy])=>{const stem=castleStem(layer,id);return stem?{image:imageEntry('Number/'+stem+'.png').value,dy}:null;});
  if(ready.some(v=>!v?.image))return false;
  for(const {image,dy} of ready)ctx.drawImage(image,x,y+dy,Math.trunc(image.naturalWidth*scale),Math.trunc(image.naturalHeight*scale));
  return true;
 }
 // 0064cae4: f=145/cut width; clamps source x/y at0, source w/h to image dimensions; negative crop offset adds destination padding.
 function drawCannonPart(ctx,selected,x,y,w=145,h=145){
  const layer=[0,3,2][selected?.part??0],stem=castleStem(layer,selected?.id??0);
  if(!stem||!Number.isFinite(w)||w<=0)return false;
  const sheet=getSheet(stem),cut=sheet?.cuts?.[0],image=sheet?.image;
  if(!cut||!image||!(cut.width>0&&cut.height>0))return false;
  const sx=Math.max(0,cut.x),sy=Math.max(0,cut.y);
  const sw=Math.min(image.naturalWidth-sx,cut.width),sh=Math.min(image.naturalHeight-sy,cut.height);
  if(sw<=0||sh<=0)return false;
  const f=145/cut.width,k=w/145;
  const dx=Math.max(0,Math.trunc(-f*cut.x))*k,dy=Math.max(0,Math.trunc(-f*cut.y))*k;
  ctx.drawImage(image,sx,sy,sw,sh,x+dx,y+dy,Math.trunc(f*sw)*k,Math.trunc(f*sh)*k);
  return true;
 }
 function resetScene(){backgroundIndex=null;bgKey='';}
 function dispose(){disposed=true;resetActorRenderer();bgCanvas=null;bgKey='';texts.clear();images.clear();sheets.clear();projects.clear();}
 return {pin,getSheet,preloadSheet,preloadCampMotions,drawItem,drawItemNative,drawActor,actorConfigPoint,drawWorldCastle,drawCastlePreview,drawCannonPart,drawCampBackground,resetScene,dispose};
}
