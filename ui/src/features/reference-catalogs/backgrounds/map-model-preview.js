import {loadMapModel,mapModelPin} from './map-model-index.js';
const expectedSize={"Map/map022_00.png":[513,525],"Map/map027_00.png":[775,505],"Image/img018_space.png":[1024,1024],"Image/img030_space.png":[1024,1024]};
const allowed=p=>typeof p==='string'&&Object.hasOwn(expectedSize,p);
const finite=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
export function validMapPacket(p){return p&&allowed(p.path)&&[0,1,2,3].includes(p.blendMode)&&Number.isFinite(p.opacity)&&p.opacity>=0&&p.opacity<=1&&Number.isFinite(p.rgbOpacity)&&p.rgbOpacity>=0&&p.rgbOpacity<=1&&finite(p.positions,8)&&finite(p.uvs,8)&&p.uvs.every(x=>x>=0&&x<=1);}
export function mountModelPreview(layer,choice,assetUrl,ready){
 let ended=false,renderer;
 const doc=layer.ownerDocument,notice=doc.createElement('p');notice.textContent='モデル配置を読み込み中…';layer.append(notice);
 const loadImage=(path)=>new Promise((resolve,reject)=>{
  if(!allowed(path))return reject(Error('画像パス不明'));
  const href=assetUrl(path);if(!href)return reject(Error('画像未収録'));
  const image=doc.createElement('img');image.decoding='async';
  
  image.onload=()=>{const [w,h]=expectedSize[path];if(image.naturalWidth!==w||image.naturalHeight!==h)return reject(Error('画像の版が一致しません'));resolve(image);};image.onerror=()=>reject(Error('画像を読み込めません'));image.src=href;
 });
 void(async()=>{
  try{
   const data=await loadMapModel(choice.key);if(ended)return;
   if(!Object.entries(mapModelPin).every(([key,value])=>data[key]===value))throw Error('モデルの版が一致しません');
   if(!finite(data.bounds,4)||!Array.isArray(data.packets)||data.packets.length>512||!data.packets.every(validMapPacket))throw Error('モデル配置の検証に失敗しました');
   const [x0,y0,x1,y1]=data.bounds,w=x1-x0,h=y1-y0;
   if(w<=0||h<=0||w>8192||h>8192||w*h>32_000_000)throw Error('モデル寸法が範囲外です');
   const paths=[...new Set(data.packets.map(p=>p.path))],images=new Map(await Promise.all(paths.map(async path=>[path,await loadImage(path)])));
   // Game renderer semantics; only already-computed packets are passed to the browser.
   const {NativeWebGLRenderer}=await import('../../motion/native-webgl-renderer.js');if(ended)return;
   const canvas=doc.createElement('canvas');canvas.width=1;canvas.height=1;canvas.style.width='100%';canvas.style.height='100%';canvas.setAttribute('role','img');canvas.setAttribute('aria-label','モデル配置プレビュー（背景演出未確認）');
   renderer=new NativeWebGLRenderer(canvas,{alpha:true,trackTextures:true});
   const maximum=renderer.gl.getParameter(renderer.gl.MAX_RENDERBUFFER_SIZE);const ratio=Math.min(1,maximum/w,maximum/h);
   if(!Number.isFinite(ratio)||ratio<=0)throw Error('端末の描画可能範囲を確認できません');
   canvas.width=Math.max(1,Math.floor(w*ratio));canvas.height=Math.max(1,Math.floor(h*ratio));
   renderer.beginFrame(w,h,[0,0,0,0]);renderer.drawPackets(null,data.packets.map(p=>({...p,image:images.get(p.path)})),[-x0,-y0,1]);
   if(ended){renderer.dispose();renderer=null;return;}layer.replaceChildren(canvas);ready({w,h});
  }catch(error){if(!ended){renderer?.dispose();renderer=null;notice.textContent=error instanceof Error?error.message:'モデル配置を読み込めませんでした';}}
 })();
 return ()=>{ended=true;renderer?.dispose();renderer=null;};
}

