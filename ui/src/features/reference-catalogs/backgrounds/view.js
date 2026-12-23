import {clampCamera,filterRows,isBackgroundPath,validLayout} from './model.js';
import {mountCloudPreview} from './map-cloud025-preview.js';
import {mountSpacePreview} from './map-space-preview.js';
import {mountModelPreview} from './map-model-preview.js';
let serial=0;
const local=(u,b)=>u.origin!=="null"?u.origin===b.origin:u.protocol==="kbcs:"&&b.protocol==="kbcs:"&&u.host==="localhost"&&b.host===u.host;
const el=(doc,tag,cls='',text='')=>{const node=doc.createElement(tag);node.className=cls;node.textContent=text;return node;};
const button=(doc,text,click)=>{const n=el(doc,'button','',text);n.type='button';n.addEventListener('click',click);return n;};
function asset(path,opts,doc){
 if(!isBackgroundPath(path))return null;
 try{const href=new URL(opts.assetUrl(path),doc.baseURI);return !href.username&&!href.password&&(href.protocol==='https:'||(href.protocol==='http:'||href.protocol==='kbcs:')&&local(href,new URL(doc.baseURI)))?href.href:null;}catch{return null;}
}
function href(use,opts,doc){
 const f=opts.useHref??(x=>'/pages/stage-detail/?'+new URLSearchParams(x.index===undefined?{map:x.map}:{map:x.map,stage:x.index}));
 try{const u=new URL(f(use),doc.baseURI);return local(u,new URL(doc.baseURI))&&/^\/pages\/stage-(?:detail|search)\/$/.test(u.pathname)?u.href:null;}catch{return null;}
}
const cutValid=c=>Array.isArray(c)&&c.length===4&&c.every(Number.isSafeInteger)&&c[0]>=0&&c[1]>=0&&c[2]>0&&c[3]>0;
function picture(doc,path,opts,lazy=true,crop){
 const src=asset(path,opts,doc);if(!src)return el(doc,'span','kbc-bg-muted','画像未収録');
 const im=el(doc,'img');im.alt='';im.loading=lazy?'lazy':'eager';im.decoding='async';im.draggable=false;im.src=src;
 im.addEventListener('error',()=>{im.replaceWith(el(doc,'span','kbc-bg-muted','画像を読み込めません'));},{once:true});
 if(!cutValid(crop))return im;
 const [x,y,w,h]=crop,clip=el(doc,'span','kbc-bg-cut');clip.style.aspectRatio=w+'/'+h;clip.append(im);
 const ready=()=>{if(im.naturalWidth<x+w||im.naturalHeight<y+h){im.replaceWith(el(doc,'span','kbc-bg-muted','切り出し位置が画像範囲外'));return;}Object.assign(im.style,{width:100*im.naturalWidth/w+'%',height:100*im.naturalHeight/h+'%',left:-100*x/w+'%',top:-100*y/h+'%',visibility:'visible'});};
 im.style.visibility='hidden';im.addEventListener('load',ready,{once:true});if(im.complete&&im.naturalWidth)ready();return clip;
}
function board(doc,row,opts,lazy){
 const n=el(doc,'div','kbc-bg-board');n.style.aspectRatio=row.layout.width+'/'+row.layout.height;n.style.setProperty('--kbc-bg-ratio',String(row.layout.width/row.layout.height));if(/^#[0-9a-f]{6}$/i.test(row.layout.backgroundColor??''))n.style.backgroundColor=row.layout.backgroundColor;
 for(const box of row.layout.layers){const p=row.parts.find(x=>x.id===box.part),im=picture(doc,p.path,opts,lazy,box.crop);im.style.left=100*box.x/row.layout.width+'%';im.style.top=100*box.y/row.layout.height+'%';im.style.width=100*box.width/row.layout.width+'%';im.style.height=100*box.height/row.layout.height+'%';n.append(im);}
 return n;
}
// Exact matching data snapshot only: the original JP atlas is identical at these two revisions.
const connectionEdition=database=>[
 ['16.0.3','20ad363ab0b96125100ab9ad8a02f17806deef95','jp-1600030-3f1fecfdfc1e6ba3-7b2fca2f1e665d1d'],
 ['16.1.1','5214dd99dfce8ce9f01e33df0904df61cf49c73c','jp-1601010-a203b30526928308-19677f9f5e7482f4'],
].some(([v,r,b])=>database?.gameVersion===v&&database?.revision===r&&database?.buildId===b);
function markerControls(doc,layer,row,opts,bar){
 const selected=row.stageMarkers?.[opts.mapKey];if(!selected||!row.layout||!Array.isArray(selected.points))return null;
 const points=selected.points.filter(p=>Number.isSafeInteger(p.index)&&p.index>=0&&typeof p.name==='string'&&p.name
  &&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0&&p.x<row.layout.width&&p.y<row.layout.height);
 if(!points.length||new Set(points.map(p=>p.index)).size!==points.length)return null;
 const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');
 svg.setAttribute('viewBox','0 0 '+row.layout.width+' '+row.layout.height);svg.setAttribute('aria-hidden','true');
 svg.classList.add('kbc-bg-marker-lines');svg.style.display='none';layer.append(svg);
 const info=el(doc,'output','kbc-bg-marker-name');info.setAttribute('aria-live','polite');info.hidden=true;
 // A generous hit area may overlap nearby dots at fit scale. Resolve a pointer
 // to the closest visible centre, but preserve the focused button for keyboard use.
 const showNearest=(event,fallback)=>{
  const rect=layer.getBoundingClientRect();
  if(!rect.width||!rect.height){info.textContent=fallback.name;return;}
  let nearest=fallback,best=Infinity;
  for(const p of points){
   const dx=event.clientX-rect.left-p.x*rect.width/row.layout.width;
   const dy=event.clientY-rect.top-p.y*rect.height/row.layout.height;
   const distance=dx*dx+dy*dy;
   if(distance<best){nearest=p;best=distance;}
  }
  info.textContent=nearest.name;
 };
 const nodes=points.map(p=>{
  const n=button(doc,'',event=>{if(event.detail===0)info.textContent=p.name;else showNearest(event,p);});
  n.className='kbc-bg-stage-marker';n.setAttribute('aria-label',p.name);n.title=p.name;
  n.style.left=p.x+'px';n.style.top=p.y+'px';n.hidden=true;
  n.addEventListener('focus',()=>{info.textContent=p.name;});
  for(const ev of ['mouseenter','mousemove'])n.addEventListener(ev,event=>showNearest(event,p));
  layer.append(n);return n;
 });
 const pointBy=new Map(points.map(p=>[p.index,p]));
 const edges=(Array.isArray(selected.lines)?selected.lines:[]).filter(edge=>Array.isArray(edge)&&edge.length===2&&edge[0]!==edge[1]&&pointBy.has(edge[0])&&pointBy.has(edge[1]));
 let linesReady=false,loadingLines=false,linesWanted=false;
 const lineNote=el(doc,'small','kbc-bg-muted');
 lineNote.hidden=true;
 async function prepareLines(){
  if(linesReady||loadingLines)return;loadingLines=true;
  try{
   const {connectionDots,connectionSprite}=await import('./map-connection-packets.js');
   if(!svg.isConnected)return;
   const all=edges.map(([a,b])=>{
    const p=pointBy.get(a),q=pointBy.get(b);
    return connectionDots[[p.x,p.y,q.x,q.y].join(',')];
   });
   if(all.some(d=>!Array.isArray(d)||!d.length||d.length>200||d.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isSafeInteger))))throw Error('未確認の接続座標');
   const defs=doc.createElementNS(ns,'defs'), sprite=doc.createElementNS(ns,'image');
   const id='kbc-connector-'+serial;
   sprite.setAttribute('id',id);sprite.setAttribute('href',connectionSprite);sprite.setAttribute('width','16');sprite.setAttribute('height','16');defs.append(sprite);svg.append(defs);
   const placed=doc.createDocumentFragment();
   for(const edgeDots of all)for(const [x,y] of edgeDots){
    const dot=doc.createElementNS(ns,'use');dot.classList.add('kbc-bg-connection-dot');
    dot.setAttribute('href','#'+id);dot.setAttribute('x',x);dot.setAttribute('y',y);placed.append(dot);
   }
   svg.append(placed);linesReady=true;
  }catch{if(svg.isConnected&&linesWanted){lineNote.textContent='接続線を表示できません';lineNote.hidden=false;}}
  finally{loadingLines=false;}
 }
 const checkbox=(text,fn)=>{
  const label=el(doc,'label'),input=el(doc,'input');input.type='checkbox';input.addEventListener('change',()=>fn(input.checked));
  label.append(input,doc.createTextNode(text));bar.append(label);return input;
 };
 checkbox('ステージ位置',checked=>{for(const n of nodes)n.hidden=!checked;info.hidden=!checked;if(!checked)info.textContent='';});
 if(edges.length&&connectionEdition(opts.lineEdition)){
  checkbox('接続線',checked=>{linesWanted=checked;svg.style.display=checked?'':'none';lineNote.hidden=true;if(checked)void prepareLines();});
  bar.append(lineNote);
 }
 bar.append(info);
 return scale=>{for(const n of nodes)n.style.transform='translate(-50%, -50%) scale('+1/scale+')';};
}
function openViewer(doc,row,part,opts,anchor,modelChoice=null){
 const viewport=el(doc,'div','kbc-bg-viewport');viewport.tabIndex=0;viewport.setAttribute('aria-label','拡大画像。矢印で移動、プラスとマイナスで拡大縮小、0で全体');
 const layer=el(doc,'div','kbc-bg-layer'), dlg=el(doc,'dialog','kbc-bg-viewer');
 const title=el(doc,'h2','',row.name+(modelChoice?' / '+modelChoice.label+(animatedChoice(modelChoice)?'':'（背景演出なし）'):part?' / '+part.label:''));title.id='kbc-bg-overlay-'+(++serial);dlg.setAttribute('aria-labelledby',title.id);
 const bar=el(doc,'div','kbc-bg-tools'), status=el(doc,'output','kbc-bg-muted');status.setAttribute('aria-live','polite');
 let size={w:0,h:0}, view={w:0,h:0}, camera={x:0,y:0,scale:1}, min=1, max=16;
 let stopModel;const pointers=new Map();let resize, updateMarkers, suppressPointerClick=false;
 const commit=()=>{camera=clampCamera(camera,view,size);layer.style.transform='translate('+camera.x+'px,'+camera.y+'px) scale('+camera.scale+')';status.value=Math.round(camera.scale/min*100)+'%';updateMarkers?.(camera.scale);};
 const fit=()=>{if(!size.w||!size.h)return;view={w:viewport.clientWidth,h:viewport.clientHeight};if(!view.w||!view.h)return;min=Math.min(view.w/size.w,view.h/size.h,1);max=Math.max(min*16,4);layer.style.width=size.w+'px';layer.style.height=size.h+'px';camera={x:0,y:0,scale:min};commit();};
 const zoom=(factor,x=view.w/2,y=view.h/2)=>{const s=Math.min(max,Math.max(min,camera.scale*factor));camera={x:x-(x-camera.x)*s/camera.scale,y:y-(y-camera.y)*s/camera.scale,scale:s};commit();};
 const pan=(x,y)=>{camera.x+=x;camera.y+=y;commit();};
 const meter=()=>{const [a,b]=[...pointers.values()];return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}:a;};
 const point=e=>{const bounds=viewport.getBoundingClientRect();return {x:e.clientX-bounds.left,y:e.clientY-bounds.top};};
 bar.append(title,button(doc,'−',()=>zoom(1/1.3)),button(doc,'＋',()=>zoom(1.3)),button(doc,'全体',fit),status,button(doc,'閉じる',()=>dlg.close()));
 viewport.append(layer);dlg.append(bar,viewport);doc.body.append(dlg);
 const capture=id=>{try{viewport.setPointerCapture(id);}catch{/* detached or cancelled pointer */}};
 viewport.addEventListener('pointerdown',e=>{
  if(pointers.size===2||e.pointerType==='mouse'&&e.button!==0)return;
  if(!pointers.size)suppressPointerClick=false;
  const p=point(e),onMarker=!!e.target.closest?.('.kbc-bg-stage-marker');
  pointers.set(e.pointerId,{...p,startX:p.x,startY:p.y,pending:onMarker});
  if(!onMarker)capture(e.pointerId);
  if(pointers.size===2){suppressPointerClick=true;for(const [id,p] of pointers){p.pending=false;capture(id);}}
 });
 viewport.addEventListener('pointermove',e=>{
  const previous=pointers.get(e.pointerId);if(!previous)return;
  const p=point(e);
  if(previous.pending){
   if(Math.hypot(p.x-previous.startX,p.y-previous.startY)<5)return;
   previous.pending=false;suppressPointerClick=true;capture(e.pointerId);
  }else if(Math.hypot(p.x-previous.startX,p.y-previous.startY)>=5)suppressPointerClick=true;
  const a=meter();pointers.set(e.pointerId,{...previous,...p});const b=meter();
  if(a.d&&b.d)zoom(b.d/a.d,a.x,a.y);pan(b.x-a.x,b.y-a.y);
 });
 for(const name of ['pointerup','pointercancel'])viewport.addEventListener(name,e=>pointers.delete(e.pointerId));
 viewport.addEventListener('lostpointercapture',e=>{if(e.target===viewport)pointers.delete(e.pointerId);});
 viewport.addEventListener('pointerleave',e=>{if(pointers.get(e.pointerId)?.pending&&e.pointerType==='mouse')pointers.delete(e.pointerId);});
 viewport.addEventListener('click',e=>{if(suppressPointerClick&&e.detail!==0){e.preventDefault();e.stopPropagation();}},{capture:true});
 viewport.addEventListener('wheel',e=>{e.preventDefault();const p=point(e);zoom(Math.exp(Math.max(-100,Math.min(100,-e.deltaY))*.006),p.x,p.y);},{passive:false});
 viewport.addEventListener('keydown',e=>{const step=e.shiftKey?140:45;const fn=({'ArrowLeft':()=>pan(step,0),'ArrowRight':()=>pan(-step,0),'ArrowUp':()=>pan(0,step),'ArrowDown':()=>pan(0,-step),'+':()=>zoom(1.3),'=':()=>zoom(1.3),'-':()=>zoom(1/1.3),'0':fit})[e.key];if(fn){e.preventDefault();fn();}});
 let outside=false;dlg.addEventListener('pointerdown',e=>outside=e.target===dlg); dlg.addEventListener('click',e=>{if(outside&&e.target===dlg)dlg.close();});
 dlg.addEventListener('close',()=>{stopModel?.();resize?.disconnect();dlg.remove();anchor?.focus();},{once:true});
 if(modelChoice?.key==='Map025Clouds'){stopModel=mountCloudPreview(layer,bar,path=>asset(path,opts,doc),next=>{size=next;fit();},{cors:false});}
 else if(modelChoice?.key==='MapSpaceStars'){stopModel=mountSpacePreview(layer,bar,path=>asset(path,opts,doc),next=>{size=next;fit();},{cors:false});}
 else if(modelChoice){stopModel=mountModelPreview(layer,modelChoice,path=>asset(path,opts,doc),next=>{size=next;fit();});}
 else if(part){const im=picture(doc,part.path,opts,false);layer.append(im);if(im.tagName==='IMG'){const ready=()=>{size={w:im.naturalWidth,h:im.naturalHeight};fit();};im.addEventListener('load',ready,{once:true});if(im.complete)ready();}}
 else {size={w:row.layout.width,h:row.layout.height};layer.append(board(doc,row,opts,false));updateMarkers=markerControls(doc,layer,row,opts,bar);}
 dlg.showModal();fit();viewport.focus();
 if(doc.defaultView.ResizeObserver){resize=new doc.defaultView.ResizeObserver(()=>{
 if(!size.w||!size.h)return;const next={w:viewport.clientWidth,h:viewport.clientHeight};
 if(!next.w||!next.h||next.w===view.w&&next.h===view.h)return;
 if(!view.w||!view.h){fit();return;}
 const ratio=camera.scale/min,anchorX=(view.w/2-camera.x)/camera.scale,anchorY=(view.h/2-camera.y)/camera.scale;
 view=next;min=Math.min(view.w/size.w,view.h/size.h,1);max=Math.max(min*16,4);
 const s=Math.min(max,Math.max(min,min*ratio));camera={x:view.w/2-anchorX*s,y:view.h/2-anchorY*s,scale:s};commit();
 });resize.observe(viewport);}
 return dlg;
}
function usage(doc,row,opts){
 if(!row.uses)return el(doc,'span','kbc-bg-muted','使用マップ未確認');
 if(!row.uses.length)return el(doc,'span','kbc-bg-muted','収録範囲内で未使用');
 const d=el(doc,'details','kbc-bg-uses'),summary=el(doc,'summary','',(opts.kind==='map'?'使用マップ ':opts.kind==='stage'?'使用ステージ ':'使用先 ')+row.uses.length+'件'),list=el(doc,'ul');let count=0;
 const more=button(doc,'さらに表示',load);function load(){for(const use of row.uses.slice(count,count+30)){const li=el(doc,'li'),url=href(use,opts,doc),label=[use.mapName,use.name].filter(Boolean).join(' / ')||use.map;if(url){const a=el(doc,'a','',label);a.href=url;li.append(a);}else li.textContent=label;if(use.alternate)li.append(el(doc,'small','kbc-bg-muted','（別パターン・詳細で選択）'));list.append(li);count++;}more.hidden=count>=row.uses.length;}
 d.append(summary,list,more);d.addEventListener('toggle',()=>{if(d.open&&!count)load();});return d;
}
// Only a verified motion preview is promoted to the main list thumbnail.
const animatedChoice=choice=>choice?.key==='Map025Clouds'||choice?.key==='MapSpaceStars';
function thumbs(doc,row,opts,whole){
 const container=el(doc,'div','kbc-bg-parts');
 const choices=whole?(row.modelPreviews??[]):[],effects=choices.filter(animatedChoice);
 // Stage detail has coordinate overlays tied to the static terrain, so its
 // primary thumbnail stays static. The list opens the verified effect first.
 const primaryEffect=opts.kind==='map'?effects[0]:null;
 const imageButton=(n,p,choice=null)=>{
  const b=button(doc,'',()=>openViewer(doc,row,p,opts,b,choice));b.className='kbc-bg-thumb';
  b.setAttribute('aria-label',row.name+' '+(choice?'背景演出を表示':(p?.label??'全体')+'を拡大'));
  b.append(n,el(doc,'small','',choice?'背景演出を見る':p?.label??'全体を拡大'));return b;
 };
 const previewButton=(choice)=>{
  const b=button(doc,choice.label+(animatedChoice(choice)?'':'（背景演出なし）'),()=>openViewer(doc,row,null,opts,b,choice));
  b.className='kbc-bg-thumb';return b;
 };
 if(whole&&validLayout(row.parts,row.layout)){
  container.append(imageButton(board(doc,row,opts,true),null,primaryEffect));
  if(primaryEffect){
   const b=button(doc,'静止画を表示',()=>openViewer(doc,row,null,opts,b));
   b.className='kbc-bg-thumb';container.append(b);
  }
 }else{
  if(primaryEffect)container.append(previewButton(primaryEffect));
  if(whole&&!primaryEffect)container.append(el(doc,'div','kbc-bg-muted','全体配置は未確認'));
  for(const p of row.parts)container.append(imageButton(picture(doc,p.path,opts),p));
  if(!row.parts.length&&!choices.length)container.append(el(doc,'span','kbc-bg-muted','画像未収録'));
 }
 for(const choice of choices)if(choice!==primaryEffect)container.append(previewButton(choice));
 return container;
}
export function mount(container,options){
 const doc=container.ownerDocument, isMap=options.kind==='map';
 const tools=el(doc,'div','kbc-bg-tools'), query=el(doc,'input'), mode=el(doc,'select'), sort=el(doc,'select'), whole=el(doc,'input');let page=0, active;
 query.type='search';query.placeholder='ID・使用先で検索';query.setAttribute('aria-label','背景を検索');mode.setAttribute('aria-label','絞り込み');sort.setAttribute('aria-label','並べ替え');whole.type='checkbox';whole.checked=true;
 const add=(n,v,t)=>{const o=el(doc,'option','',t);o.value=v;n.append(o);};
 add(mode,'','すべて');for(const [v,t] of isMap?[['parts','分割あり'],['verified','全体確認済み'],['used','使用先あり']]:[['normal','通常 ID'],['special','特殊 ID'],['composite','上部・色重ねあり'],['scene','演出定義ファイルあり'],['used','使用先あり']])add(mode,v,t);
 add(sort,'id','ID順');if(!isMap)add(sort,'image','PNG順');add(sort,'uses','使用数順');if(isMap){const label=el(doc,'label');label.append(whole,doc.createTextNode('マップ全体を表示'));tools.append(label);}tools.append(query,mode,sort);
 const table=el(doc,'table','db-table kbc-bg-table'),thead=el(doc,'thead'),head=el(doc,'tr'),body=el(doc,'tbody'),nav=el(doc,'div','kbc-bg-tools'),summary=el(doc,'output','kbc-bg-muted');summary.setAttribute('aria-live','polite');
 for(const name of ['ID / 背景',isMap?'マップ画像':'背景画像',isMap?'使用マップ':'使用ステージ']){const th=el(doc,'th','',name);th.scope='col';head.append(th);}thead.append(head);table.append(thead,body);
 const prev=button(doc,'前へ',()=>{page--;render();}),next=button(doc,'次へ',()=>{page++;render();});nav.append(prev,summary,next);
 const render=()=>{active=filterRows(options.rows,{query:query.value,mode:mode.value,sort:sort.value});const pages=Math.max(1,Math.ceil(active.length/32));page=Math.min(pages-1,Math.max(0,page));prev.disabled=!page;next.disabled=page+1===pages;summary.value=active.length+'件 · '+(page+1)+' / '+pages;body.replaceChildren();for(const row of active.slice(page*32,page*32+32)){const tr=el(doc,'tr'),name=el(doc,'th','',row.name),img=el(doc,'td'),uses=el(doc,'td');name.scope='row';if(row.sourceScope)name.append(el(doc,'small','kbc-bg-muted',' '+row.sourceScope));if(row.reference!=null)name.append(el(doc,'small','kbc-bg-muted',' 元画像 '+row.reference));if(row.sceneSource)name.append(el(doc,'small','kbc-bg-muted',' 演出定義ファイルあり'));img.append(thumbs(doc,row,options,isMap&&whole.checked));uses.append(usage(doc,row,options));tr.append(name,img,uses);body.append(tr);}};
 for(const n of [query,mode,sort,whole])n.addEventListener(n===query?'input':'change',()=>{page=0;render();});
 const section=el(doc,'section','kbc-bg-catalog');section.append(tools,table,nav);container.replaceChildren(section);render();return ()=>section.remove();
}
export function mountMapDetailPreview(container,row,opts){
 const doc=container.ownerDocument;if(!row||!validLayout(row.parts,row.layout)){container.replaceChildren();return ()=>{};}
 const section=el(doc,'section','kbc-bg-map-detail');section.append(el(doc,'h3','','マップ全体'));if(row.sourceScope)section.append(el(doc,'small','kbc-bg-muted',row.sourceScope));section.append(thumbs(doc,row,opts,true));container.replaceChildren(section);return ()=>section.remove();
}
