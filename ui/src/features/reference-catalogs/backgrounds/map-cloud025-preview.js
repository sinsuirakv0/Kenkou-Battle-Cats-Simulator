// Source-backed finite cloud-motion sample. Draw results only, no game formula or RNG in this module.
const path='Map/map025_00.png';
const boxes=[[1,1,1700,1870],[1,1873,58,39],[61,1873,103,48],[166,1873,114,77]];
const pin={gameVersion:'16.1.1',revision:'5214dd99dfce8ce9f01e33df0904df61cf49c73c',buildId:'jp-1601010-a203b30526928308-19677f9f5e7482f4'};
export function mountCloudPreview(layer,bar,assetUrl,ready,{cors=false}={}){
 const d=layer.ownerDocument,win=d.defaultView,notice=d.createElement('p');notice.textContent='雲の動きを読み込み中…';layer.append(notice);
 let closed=false,raf=0,playing=false,frame=0,start=0,range,label,button;
 const stop=()=>{playing=false;win.cancelAnimationFrame(raf);raf=0;if(button)button.textContent='再生';};
 const onVisibility=()=>{if(d.hidden)stop();};d.addEventListener('visibilitychange',onVisibility);
 void(async()=>{try{
  const data=(await import('./map-cloud025-data.js')).default;if(closed)return;
  if(!Object.entries(pin).every(([k,v])=>data.pin?.[k]===v)||data.maxFrame!==360||data.shown!==20||!Array.isArray(data.cuts)||data.cuts.length!==20||data.cuts.some(c=>!Number.isInteger(c)||c<1||c>3))throw Error('雲データ不一致');
  const bin=atob(data.frames),buf=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)buf[i]=bin.charCodeAt(i);
  if(buf.length!==(data.maxFrame+1)*data.shown*6)throw Error('雲データ長不一致');
  const frames=new DataView(buf.buffer);
  for(let o=0;o<buf.length;o+=6){const x=frames.getFloat32(o,true),y=frames.getUint16(o+4,true);if(!Number.isFinite(x)||x<-500||x>2300||y>1999)throw Error('雲座標不一致');}
  const src=assetUrl(path);if(!src)throw Error('画像未収録');
  const image=d.createElement('img');if(cors)image.crossOrigin='anonymous';
  await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error('背景画像を読み込めません'));image.src=src;});if(closed)return;
  if(image.naturalWidth!==1702||image.naturalHeight!==1951)throw Error('背景画像の寸法不一致');
  const cv=d.createElement('canvas');cv.width=1700;cv.height=1870;cv.style.width='100%';cv.style.height='100%';cv.setAttribute('role','img');cv.setAttribute('aria-label','雲の動き：固定初期状態のサンプル');
  const ctx=cv.getContext('2d');if(!ctx)throw Error('描画機能が利用できません');
  const draw=f=>{frame=f;ctx.fillStyle='#dadac2';ctx.fillRect(0,0,1700,1870);ctx.drawImage(image,...boxes[0],0,0,1700,1870);
   for(let i=0;i<20;i++){const o=(f*20+i)*6, x=frames.getFloat32(o,true),y=frames.getUint16(o+4,true),cut=boxes[data.cuts[i]];
    if(!Number.isFinite(x)||x<-500||x>2300||y>1999)throw Error('雲座標不一致');
    ctx.drawImage(image,...cut,x,y,cut[2],cut[3]);}
   range.value=String(f);label.textContent='F'+f+' / '+data.maxFrame;
  };
  range=d.createElement('input');range.type='range';range.min='0';range.max=String(data.maxFrame);range.step='1';range.setAttribute('aria-label','雲の更新フレーム');
  label=d.createElement('output');button=d.createElement('button');button.type='button';button.textContent='再生';
  const animate=now=>{if(closed||!playing)return;if(d.hidden){stop();return;}const f=Math.max(0,Math.min(data.maxFrame,Math.floor((now-start)*30/1000)));if(f!==frame)draw(f);if(f>=data.maxFrame){stop();return;}raf=win.requestAnimationFrame(animate);};
  const play=()=>{if(d.hidden||closed)return;if(frame===data.maxFrame)draw(0);playing=true;button.textContent='停止';start=win.performance.now()-frame*1000/30;raf=win.requestAnimationFrame(animate);};
  button.addEventListener('click',()=>{if(playing){stop();return;}play();});
  range.addEventListener('input',()=>{stop();draw(Number(range.value));});
  const tooltip=d.createElement('small');tooltip.textContent='初期状態固定・1更新単位の再現／再生速度30サンプル/秒（実機時間未確定）';
  bar.append(button,range,label,tooltip);
  layer.replaceChildren(cv);draw(0);ready({w:1700,h:1870});if(!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches)play();
 }catch(error){stop();if(!closed){notice.textContent=error instanceof Error?error.message:'雲を描画できません';layer.replaceChildren(notice);}}})();
 return ()=>{closed=true;stop();d.removeEventListener('visibilitychange',onVisibility);};
}
