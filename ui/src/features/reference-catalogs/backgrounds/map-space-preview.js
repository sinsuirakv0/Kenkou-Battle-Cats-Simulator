import {mountModelPreview} from './map-model-preview.js';
import {mapModelPin} from './map-model-index.js';
const expected={base:'Image/img019_space.png',stars:'Image/img018_space.png'};
const bounds=[3871,2844],tile=[1020,453],offset=[-46,-19];
const validCut=(r,w,h)=>Array.isArray(r)&&r.length===4&&r.every(Number.isInteger)&&r[0]>=0&&r[1]>=0&&r[2]>0&&r[3]>0&&r[0]+r[2]<=w&&r[1]+r[3]<=h;
const exact=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
export function validSpaceSample(data){
 return Object.entries(mapModelPin).every(([k,v])=>data?.pin?.[k]===v)&&exact(data?.size,bounds)&&exact(data?.tile,tile)&&exact(data?.offset,offset)&&data.base?.path===expected.base&&exact(data.base.cut,[2,569,1020,453])&&data.starPath===expected.stars&&Array.isArray(data.stars)&&data.stars.length===10&&
 data.stars.every(s=>s&&Number.isInteger(s.x)&&Number.isInteger(s.y)&&s.x>=0&&s.y>=0&&s.x+30<=tile[0]&&s.y+30<=tile[1]&&validCut(s.cut,1024,1024)&&s.cut[2]===30&&s.cut[3]===30)&&
 Array.isArray(data.alpha)&&data.alpha.length===180&&data.alpha.every(row=>Array.isArray(row)&&row.length===10&&row.every(a=>Number.isInteger(a)&&a>=185&&a<=255));
}
export function mountSpacePreview(layer,bar,assetUrl,ready,{cors=false}={}){
 const doc=layer.ownerDocument,win=doc.defaultView,notice=doc.createElement('p');notice.textContent='宇宙編の背景演出を読み込み中…';layer.append(notice);
 let closed=false,raf=0,playing=false,frame=0,start,button,range,label,disposeModel,controls=[];
 const stop=()=>{playing=false;win.cancelAnimationFrame(raf);raf=0;if(button)button.textContent='再生';};
 const visibility=()=>{if(doc.hidden)stop();};doc.addEventListener('visibilitychange',visibility);
 const load=path=>new Promise((resolve,reject)=>{
  const src=assetUrl(path);if(!src)return reject(Error('背景画像未収録'));
  const image=doc.createElement('img');if(cors)image.crossOrigin='anonymous';
  image.onload=()=>image.naturalWidth===1024&&image.naturalHeight===1024?resolve(image):reject(Error('背景画像の寸法不一致'));
  image.onerror=()=>reject(Error('背景画像を読み込めません'));image.src=src;
 });
 void(async()=>{try{
  const data=(await import('./map-space-stars-data.js')).default;if(closed)return;
  if(!validSpaceSample(data))throw Error('宇宙編の背景演出データ不一致');
  const [baseImage,starImage]=await Promise.all([load(data.base.path),load(data.starPath)]);if(closed)return;
  const root=doc.createElement('div');root.className='kbc-bg-space-preview';root.setAttribute('role','img');root.setAttribute('aria-label','宇宙編の星空演出（固定ワールド原点の全体プレビュー）');
  Object.assign(root.style,{position:'absolute',inset:'0',overflow:'hidden',pointerEvents:'none'});
  // Rasterize static individual source cuts once. The browser repeats the transparent
  // tiles; animation only changes ten opacity values, with no per-frame image copies.
  const tileLayer=(image,cut,x,y,name)=>{
   const cv=doc.createElement('canvas');cv.width=tile[0];cv.height=tile[1];
   const ctx=cv.getContext('2d');if(!ctx)throw Error('描画機能が利用できません');
   ctx.drawImage(image,...cut,x,y,cut[2],cut[3]);
   const bitmap=cv.toDataURL('image/png'); if(bitmap==='data:,')throw Error('背景画像を展開できません');
   const node=doc.createElement('div');node.className=name;
   Object.assign(node.style,{position:'absolute',inset:'0',backgroundImage:'url("'+bitmap+'")',backgroundRepeat:'repeat',backgroundSize:tile[0]+'px '+tile[1]+'px',backgroundPosition:offset[0]+'px '+offset[1]+'px',pointerEvents:'none'});
   root.append(node);cv.width=cv.height=1;return node;
  };
  tileLayer(baseImage,data.base.cut,0,0,'kbc-bg-space-base');
  const layers=data.stars.map(s=>tileLayer(starImage,s.cut,s.x,s.y,'kbc-bg-space-star'));
  const planet=doc.createElement('div');planet.className='kbc-bg-space-model';Object.assign(planet.style,{position:'absolute',inset:'0',pointerEvents:'none'});root.append(planet);
  const draw=f=>{frame=f;for(let i=0;i<layers.length;i++)layers[i].style.opacity=String(data.alpha[f][i]/255);range.value=String(f);label.textContent='F'+f+' / 179';};
  range=doc.createElement('input');range.type='range';range.min='0';range.max='179';range.step='1';range.setAttribute('aria-label','星空演出の更新フレーム');
  button=doc.createElement('button');button.type='button';button.textContent='再生';label=doc.createElement('output');
  const hint=doc.createElement('small');hint.textContent='固定原点・180更新の周期プレビュー／30サンプル/秒（実機時間・進行状況は未再現）';
  controls=[button,range,label,hint];
  const animate=now=>{if(!playing||closed)return;if(doc.hidden){stop();return;}const f=Math.max(0,Math.floor((now-start)*30/1000))%data.alpha.length;if(f!==frame)draw(f);raf=win.requestAnimationFrame(animate);};
  const play=()=>{if(doc.hidden||closed||playing)return;playing=true;button.textContent='停止';start=win.performance.now()-frame*1000/30;raf=win.requestAnimationFrame(animate);};
  button.addEventListener('click',()=>{if(playing)stop();else play();});range.addEventListener('input',()=>{stop();draw(Number(range.value));});
  bar.append(...controls);draw(0);layer.replaceChildren(root);ready({w:bounds[0],h:bounds[1]});
  disposeModel=mountModelPreview(planet,{key:'MapData_space'},assetUrl,({w,h})=>{if(w!==bounds[0]||h!==bounds[1]){disposeModel?.();planet.replaceChildren();const msg=doc.createElement('p');msg.textContent='モデルの寸法不一致';planet.append(msg);}});
  if(!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches)play();
 }catch(e){stop();if(!closed){controls.forEach(n=>n.remove());notice.textContent=e instanceof Error?e.message:'宇宙編の背景演出を表示できません';layer.replaceChildren(notice);}}})();
 return ()=>{closed=true;stop();disposeModel?.();controls.forEach(n=>n.remove());doc.removeEventListener('visibilitychange',visibility);};
}
