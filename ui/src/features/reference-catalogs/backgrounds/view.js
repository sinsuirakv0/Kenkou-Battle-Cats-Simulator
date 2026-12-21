import {clampCamera,filterRows,isBackgroundPath,validLayout} from './model.js';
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
 const n=el(doc,'div','kbc-bg-board');n.style.aspectRatio=row.layout.width+'/'+row.layout.height;n.style.setProperty('--kbc-bg-ratio',String(row.layout.width/row.layout.height));
 for(const box of row.layout.layers){const p=row.parts.find(x=>x.id===box.part),im=picture(doc,p.path,opts,lazy,box.crop);im.style.left=100*box.x/row.layout.width+'%';im.style.top=100*box.y/row.layout.height+'%';im.style.width=100*box.width/row.layout.width+'%';im.style.height=100*box.height/row.layout.height+'%';n.append(im);}
 return n;
}
function openViewer(doc,row,part,opts,anchor){
 const viewport=el(doc,'div','kbc-bg-viewport');viewport.tabIndex=0;viewport.setAttribute('aria-label','拡大画像。矢印で移動、プラスとマイナスで拡大縮小、0で全体');
 const layer=el(doc,'div','kbc-bg-layer'), dlg=el(doc,'dialog','kbc-bg-viewer');
 const title=el(doc,'h2','',row.name+(part?' / '+part.label:''));title.id='kbc-bg-overlay-'+(++serial);dlg.setAttribute('aria-labelledby',title.id);
 const bar=el(doc,'div','kbc-bg-tools'), status=el(doc,'output','kbc-bg-muted');status.setAttribute('aria-live','polite');
 let size={w:0,h:0}, view={w:0,h:0}, camera={x:0,y:0,scale:1}, min=1, max=16;
 const pointers=new Map();let resize;
 const commit=()=>{camera=clampCamera(camera,view,size);layer.style.transform='translate('+camera.x+'px,'+camera.y+'px) scale('+camera.scale+')';status.value=Math.round(camera.scale/min*100)+'%';};
 const fit=()=>{if(!size.w||!size.h)return;view={w:viewport.clientWidth,h:viewport.clientHeight};if(!view.w||!view.h)return;min=Math.min(view.w/size.w,view.h/size.h,1);max=Math.max(min*16,4);layer.style.width=size.w+'px';layer.style.height=size.h+'px';camera={x:0,y:0,scale:min};commit();};
 const zoom=(factor,x=view.w/2,y=view.h/2)=>{const s=Math.min(max,Math.max(min,camera.scale*factor));camera={x:x-(x-camera.x)*s/camera.scale,y:y-(y-camera.y)*s/camera.scale,scale:s};commit();};
 const pan=(x,y)=>{camera.x+=x;camera.y+=y;commit();};
 const meter=()=>{const [a,b]=[...pointers.values()];return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}:a;};
 const point=e=>{const bounds=viewport.getBoundingClientRect();return {x:e.clientX-bounds.left,y:e.clientY-bounds.top};};
 bar.append(title,button(doc,'−',()=>zoom(1/1.3)),button(doc,'＋',()=>zoom(1.3)),button(doc,'全体',fit),status,button(doc,'閉じる',()=>dlg.close()));
 viewport.append(layer);dlg.append(bar,viewport);doc.body.append(dlg);
 viewport.addEventListener('pointerdown',e=>{if(pointers.size===2||e.pointerType==='mouse'&&e.button!==0)return;viewport.setPointerCapture(e.pointerId);pointers.set(e.pointerId,point(e));});
 viewport.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;const a=meter();pointers.set(e.pointerId,point(e));const b=meter();if(a.d&&b.d)zoom(b.d/a.d,a.x,a.y);pan(b.x-a.x,b.y-a.y);});
 for(const name of ['pointerup','pointercancel','lostpointercapture'])viewport.addEventListener(name,e=>pointers.delete(e.pointerId));
 viewport.addEventListener('wheel',e=>{e.preventDefault();const p=point(e);zoom(Math.exp(Math.max(-100,Math.min(100,-e.deltaY))*.006),p.x,p.y);},{passive:false});
 viewport.addEventListener('keydown',e=>{const step=e.shiftKey?140:45;const fn=({'ArrowLeft':()=>pan(step,0),'ArrowRight':()=>pan(-step,0),'ArrowUp':()=>pan(0,step),'ArrowDown':()=>pan(0,-step),'+':()=>zoom(1.3),'=':()=>zoom(1.3),'-':()=>zoom(1/1.3),'0':fit})[e.key];if(fn){e.preventDefault();fn();}});
 let outside=false;dlg.addEventListener('pointerdown',e=>outside=e.target===dlg); dlg.addEventListener('click',e=>{if(outside&&e.target===dlg)dlg.close();});
 dlg.addEventListener('close',()=>{resize?.disconnect();dlg.remove();anchor?.focus();},{once:true});
 if(part){const im=picture(doc,part.path,opts,false);layer.append(im);if(im.tagName==='IMG'){const ready=()=>{size={w:im.naturalWidth,h:im.naturalHeight};fit();};im.addEventListener('load',ready,{once:true});if(im.complete)ready();}}
 else {size={w:row.layout.width,h:row.layout.height};layer.append(board(doc,row,opts,false));}
 dlg.showModal();fit();viewport.focus();
 if(doc.defaultView.ResizeObserver){resize=new doc.defaultView.ResizeObserver(fit);resize.observe(viewport);}
 return dlg;
}
function usage(doc,row,opts){
 if(!row.uses)return el(doc,'span','kbc-bg-muted','使用マップ未確認');
 if(!row.uses.length)return el(doc,'span','kbc-bg-muted','収録範囲内で未使用');
 const d=el(doc,'details','kbc-bg-uses'),summary=el(doc,'summary','',(opts.kind==='map'?'使用マップ ':opts.kind==='stage'?'使用ステージ ':'使用先 ')+row.uses.length+'件'),list=el(doc,'ul');let count=0;
 const more=button(doc,'さらに表示',load);function load(){for(const use of row.uses.slice(count,count+30)){const li=el(doc,'li'),url=href(use,opts,doc),label=[use.mapName,use.name].filter(Boolean).join(' / ')||use.map;if(url){const a=el(doc,'a','',label);a.href=url;li.append(a);}else li.textContent=label;if(use.alternate)li.append(el(doc,'small','kbc-bg-muted','（別パターン・詳細で選択）'));list.append(li);count++;}more.hidden=count>=row.uses.length;}
 d.append(summary,list,more);d.addEventListener('toggle',()=>{if(d.open&&!count)load();});return d;
}
function thumbs(doc,row,opts,whole){
 const container=el(doc,'div','kbc-bg-parts');
 const imageButton=(n,p)=>{const b=button(doc,'',()=>openViewer(doc,row,p,opts,b));b.className='kbc-bg-thumb';b.setAttribute('aria-label',row.name+' '+(p?.label??'全体')+'を拡大');b.append(n,el(doc,'small','',p?.label??'全体を拡大'));return b;};
 if(whole&&validLayout(row.parts,row.layout))container.append(imageButton(board(doc,row,opts,true)));
 else {if(whole)container.append(el(doc,'div','kbc-bg-muted','全体配置は未確認'));for(const p of row.parts)container.append(imageButton(picture(doc,p.path,opts),p));if(!row.parts.length)container.append(el(doc,'span','kbc-bg-muted','画像未収録'));}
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
 const render=()=>{active=filterRows(options.rows,{query:query.value,mode:mode.value,sort:sort.value});const pages=Math.max(1,Math.ceil(active.length/32));page=Math.min(pages-1,Math.max(0,page));prev.disabled=!page;next.disabled=page+1===pages;summary.value=active.length+'件 · '+(page+1)+' / '+pages;body.replaceChildren();for(const row of active.slice(page*32,page*32+32)){const tr=el(doc,'tr'),name=el(doc,'th','',row.name),img=el(doc,'td'),uses=el(doc,'td');name.scope='row';if(row.reference!=null)name.append(el(doc,'small','kbc-bg-muted',' 元画像 '+row.reference));if(row.sceneSource)name.append(el(doc,'small','kbc-bg-muted',' 演出定義ファイルあり'));img.append(thumbs(doc,row,options,isMap&&whole.checked));uses.append(usage(doc,row,options));tr.append(name,img,uses);body.append(tr);}};
 for(const n of [query,mode,sort,whole])n.addEventListener(n===query?'input':'change',()=>{page=0;render();});
 const section=el(doc,'section','kbc-bg-catalog');section.append(tools,table,nav);container.replaceChildren(section);render();return ()=>section.remove();
}
export function mountMapDetailPreview(container,row,opts){
 const doc=container.ownerDocument;if(!row||!validLayout(row.parts,row.layout)){container.replaceChildren();return ()=>{};}
 const section=el(doc,'section','kbc-bg-map-detail');section.append(el(doc,'h3','','マップ全体'),thumbs(doc,row,opts,true));container.replaceChildren(section);return ()=>section.remove();
}
