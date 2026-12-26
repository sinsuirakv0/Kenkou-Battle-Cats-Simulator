// 旧経路のCanvasとCSSで配布フォントを優先する。
const roboto='KBCS Roboto',noto='KBCS Noto CJK JP',notoBold='KBCS Noto CJK JP Bold';
export const battleTextWeight=700;
export const nativeFont=size=>`400 ${size}px "${roboto}", "${noto}", sans-serif`;
export const battleFont=size=>`${battleTextWeight} ${size}px "${roboto}", "${notoBold}", "${noto}", sans-serif`;


const bundling={
 [roboto]:['Roboto.woff2','100 900'],
 [noto]:['NotoSansCJKJP.woff2','400'],
 [notoBold]:['NotoSansCJKJP-Bold.woff2','700']
};
export const nativeFontDeadlineMs=15_000;
class FontDeadlineError extends Error{
 constructor(){super('Local font did not finish within '+nativeFontDeadlineMs+' ms');}
}
const retry=Symbol('retry local font'),facesBySet=new WeakMap();
function retryState(fonts){
 let cache=facesBySet.get(fonts);
 if(!cache){cache=new Map();facesBySet.set(fonts,cache);}
 return cache;
}
function cssFace(fonts,family,sample,weight){
 return fonts.load(weight+' 16px "'+family+'"',sample).then(faces=>{
  const face=faces.find(value=>value.status==='loaded'&&value.family.replace(/^["']|["']$/g,'')===family);
  return face?{face,register:false}:null;
 });
}
async function freshFace(family,signal){
 const [file,weight]=bundling[family];
 // A CSS FontFace can be stuck in "loading", not just terminal "error".
 // Retrying its URL through the same FontFaceSet can share the old request.
 // Decode fresh same-origin bytes and register only the winning completed load.
 const reply=await fetch('/fonts/'+file,{cache:'reload',signal});
 if(!reply.ok)throw Error('Local font HTTP '+reply.status);
 const bytes=await reply.arrayBuffer();
 signal.throwIfAborted();
 const face=new FontFace(family,bytes,{weight,style:'normal',display:'swap'});
 await face.load();
 return face.status==='loaded'?{face,register:true}:null;
}
function loadFace(fonts,family,sample,weight){
 const cache=retryState(fonts),previous=cache.get(family);
 if(previous?.status==='loaded'&&(typeof fonts.has!=='function'||fonts.has(previous)))return Promise.resolve(true);
 if(previous&&typeof previous.then==='function')return previous;
 const controller=new AbortController();
 const fresh=previous===retry&&typeof globalThis.FontFace==='function'&&typeof fonts.add==='function'&&typeof globalThis.fetch==='function';
 let timer;
 const deadline=new Promise((_,reject)=>{
  timer=setTimeout(()=>{
   const error=new FontDeadlineError();
   reject(error);controller.abort(error);
  },nativeFontDeadlineMs);
 });
 let attempt;
 try{attempt=fresh?freshFace(family,controller.signal):cssFace(fonts,family,sample,weight);}
 catch(error){attempt=Promise.reject(error);}
 const pending=Promise.race([attempt,deadline]).then(result=>{
  if(result?.register)fonts.add(result.face);
  cache.set(family,result?.face??retry);
  return Boolean(result);
 }).catch(error=>{cache.set(family,retry);throw error;}).finally(()=>clearTimeout(timer));
 cache.set(family,pending);
 return pending;
}

export function loadNativeFonts(weight=400){
 const samples=[[roboto,'A'],[weight===battleTextWeight?notoBold:noto,'\u3042']];
 const fonts=globalThis.document?.fonts;
 if(!fonts)return Promise.resolve(samples.map(([family])=>({family,status:'unavailable'})));
 return Promise.all(samples.map(async ([family,sample])=>{
  try{
   const loaded=await loadFace(fonts,family,sample,weight);
   return {family,status:loaded?'loaded':'missing'};
  }catch(error){return {family,status:error instanceof FontDeadlineError?'timeout':'error',message:String(error?.message??error)};}
 }));
}
