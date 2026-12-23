const num=(x)=>Number.isSafeInteger(x)&&x>=0;
const cmp=(a,b)=>Number(a.id)-Number(b.id)||String(a.id).localeCompare(String(b.id),'ja');
const assets=/^(?:Map\/map\d{3}_\d{2}\.png|Image\/bg\d+(?:_\d+)?\.png|Image\/img(?:018|030)(?:_w|_space)?\.png|Image\/img019_(?:ja|w|space)\.png)$/;
export const isBackgroundPath=p=>typeof p==='string'&&assets.test(p);
export function buildMapBackgroundRows(paths,verified={}){
 const groups=new Map();
 for(const path of new Set(paths)){
  const hit=/^Map\/map(\d{3})_(\d{2})\.png$/.exec(path); if(!hit)continue;
  const id=Number(hit[1]);if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push({id:hit[2],label:'パーツ '+hit[2],path});
 }
 return [...groups].map(([id,parts])=>{
  const has=Object.hasOwn(verified,id), candidate=has?verified[id]:null;
  const layout=validLayout(parts,candidate?.layout)?candidate.layout:null;
  const uses=has&&Array.isArray(candidate?.uses)?candidate.uses.filter(x=>typeof x?.map==='string'&&typeof x?.name==='string'):null;
  return {id,name:'マップ背景 '+String(id).padStart(3,'0'),parts:parts.sort(cmp),layout,uses};
 }).sort(cmp);
}
export function validLayout(parts,layout){
 if(!layout||!num(layout.width)||!num(layout.height)||!layout.width||!layout.height||layout.width>100000||layout.height>100000||!Array.isArray(layout.layers)||!layout.layers.length||layout.layers.length>512)return false;
 const ids=new Set(parts.filter(p=>isBackgroundPath(p.path)).map(p=>p.id));
 return layout.layers.every(p=>p&&ids.has(p.part)&&[p.x,p.y,p.width,p.height].every(num)&&p.width>0&&p.height>0&&(p.crop==null||Array.isArray(p.crop)&&p.crop.length===4&&p.crop.every(num)&&p.crop[2]>0&&p.crop[3]>0)&&p.x+p.width<=layout.width&&p.y+p.height<=layout.height);
}
export function buildStageBackgroundRows(database){
 const mapBy=new Map(database.maps.map(m=>[m.key,m]));
 const uses=new Map();
 for(const s of database.stages){
  if(!num(s.background)||!mapBy.has(s.map))continue;
  if(!uses.has(s.background))uses.set(s.background,[]);
  uses.get(s.background).push({map:s.map,index:s.index,name:s.name,mapName:mapBy.get(s.map).name,series:mapBy.get(s.map).series});
 }
 return Object.values(database.backgrounds).filter(r=>num(r.id)).map(r=>({id:r.id,name:'ステージ背景 '+String(r.id).padStart(3,'0'),reference:r.reference??null,overlay:!!r.overlay,hasTop:!!r.top,parts:isBackgroundPath(r.path)?[{id:'raw',label:'背景の元画像',path:r.path}]:[],uses:uses.get(r.id)??[]})).sort(cmp);
}
export function filterRows(rows,{query='',mode='',sort='id'}={}){
 const q=query.normalize('NFKC').trim().toLowerCase();
 return rows.filter(r=>{
  const hay=[r.id,String(r.id).padStart(3,'0'),r.name,r.reference,...(r.uses??[]).flatMap(x=>[x.map,x.mapName,x.name,x.series])].join(' ').normalize('NFKC').toLowerCase();
  return (!q||q.split(/\s+/).every(word=>hay.includes(word)))&&(!mode||({parts:r.parts.length>1,verified:!!r.layout,normal:r.id<1000,special:r.id>=1000,composite:r.overlay||r.hasTop,scene:r.sceneSource,used:!!r.uses?.length}[mode]??false));
 }).sort(sort==='uses'?(a,b)=>(b.uses?.length??0)-(a.uses?.length??0)||cmp(a,b):sort==='image'?(a,b)=>(a.reference??a.id)-(b.reference??b.id)||cmp(a,b):cmp);
}
export function clampCamera({x,y,scale},view,size){
 const maxX=view.w-size.w*scale,maxY=view.h-size.h*scale;
 return {scale,x:maxX>=0?maxX/2:Math.max(maxX,Math.min(0,x)),y:maxY>=0?maxY/2:Math.max(maxY,Math.min(0,y))};
}
