import {normalize} from './abilities-model.js';

const validatedSlotSources=new Set([
 'jp-1600030-3f1fecfdfc1e6ba3-7b2fca2f1e665d1d:20ad363ab0b96125100ab9ad8a02f17806deef95',
 'jp-1601010-a203b30526928308-19677f9f5e7482f4:5214dd99dfce8ce9f01e33df0904df61cf49c73c'
]);
const validForm=f=>Number.isSafeInteger(f?.index)&&f.index>=0&&/^[a-z]$/.test(f?.code??'')&&typeof f.name==='string'&&!!f.name.trim();
const fmt=new Intl.NumberFormat('ja-JP');

export function orbSlotRows(db){
 if(db?.region!=='jp'||!/^\d+\.\d+\.\d+$/.test(db.gameVersion??'')||!Array.isArray(db.units))throw Error('本能玉の枠データを照合できません。');
 // Every two-slot row in these two pinned Data/equipmentslot.csv files has conditions 0,1.
 // KBCS equipment::Catalog maps code 1 to total level 60. Other revisions get counts only.
 const verified=validatedSlotSources.has(db.buildId+':'+db.revision),rows=[],seen=new Set();
 for(const u of db.units){
  if(!Number.isSafeInteger(u?.id)||u.id<0||seen.has(u.id))continue;
  const source=u.orbSlots;
  // The legacy same-generation catalog carries required levels per slot; current data carries the count.
  const slots=Array.isArray(source)&&source.every(n=>Number.isSafeInteger(n)&&n>=0)?source.length:source;
  if(![1,2].includes(slots))continue;
  const forms=Array.isArray(u.forms)?u.forms.filter(validForm):[];
  const form=forms.reduce((last,f)=>!last||f.index>last.index?f:last,null);
  if(!form)continue;
  seen.add(u.id);
  rows.push({id:u.id,slots,name:form.name,form:form.code,formNumber:form.index+1,icon:form.icon,
   extraLevel:verified&&slots===2?60:null,
   query:normalize([...forms.map(f=>f.name),...(Array.isArray(u.aliases)?u.aliases.filter(s=>typeof s==='string'):[])].join(' '))});
 }
 return rows.sort((a,b)=>a.id-b.id);
}

export function filterOrbSlots(rows,q,slots){
 const terms=normalize(q).split(/\s+/).filter(Boolean);
 return rows.filter(r=>(!slots||r.slots===+slots)&&terms.every(t=>/^\d+$/.test(t)?r.id===+t:r.query.includes(t)));
}

function iconUrl(base,path,here){
 if(typeof base!=='string'||!base||!/^Unit\/uni\d{3,5}_[a-z]\d{2}\.png$/i.test(path??''))return null;
 try{
  const u=new URL(base+path,here);
  return !u.username&&!u.password&&(u.protocol==='https:'||u.origin===new URL(here).origin&&u.protocol==='http:'||u.protocol==='kbcs:'&&u.hostname==='localhost')?u.href:null;
 }catch{return null;}
}

export async function mountOrbSlots(root,load){
 const d=root.ownerDocument;
 const el=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const heading=el('h1','本能玉装着枠一覧'),back=el('a','本能玉一覧');back.href='/pages/talent-orbs/';
 const status=el('p','データを読み込み中…','kbc-slots-status');status.setAttribute('role','status');
 root.classList.add('kbc-slots');root.replaceChildren(heading,back,status);
 let db,rows;
 try{db=await load();rows=orbSlotRows(db);}
 catch{
  status.textContent='枠データを読み込めませんでした。';
  const retry=el('button','再読み込み');retry.type='button';retry.addEventListener('click',()=>d.location.reload(),{once:true});
  root.append(retry);return;
 }
 const filters=el('div',null,'kbc-slots-filters');
 const query=el('input');query.type='search';query.placeholder='キャラ名・ID';query.setAttribute('aria-label','キャラ検索');
 const scope=el('select');scope.setAttribute('aria-label','枠数');
 for(const [key,label] of [['','全枠数'],['1','1枠'],['2','2枠']]){
  const o=el('option',label);o.value=key;scope.append(o);
 }
 filters.append(query,scope);
 const list=el('ul',null,'kbc-slots-list');list.setAttribute('role','list');
 const nav=el('nav',null,'kbc-ref-pagination');nav.setAttribute('aria-label','一覧ページ');
 const prev=el('button','前へ'),next=el('button','次へ'),page=el('span');prev.type=next.type='button';nav.append(prev,page,next);
 const notes=el('p','データ：JP v'+db.gameVersion+' ／ 枠数は最大数です。玉ごとの装着可否とは異なります。','kbc-slots-status');
 root.replaceChildren(heading,back,filters,status,list,nav,notes);
 const params=new URLSearchParams(d.location.search);query.value=params.get('q')??'';
 if(['1','2'].includes(params.get('slots')))scope.value=params.get('slots');
 const per=30;let index=0;
 const entry=(r)=>{
  const row=el('li',null,'kbc-slots-row'),link=el('a',null,'kbc-slots-character');
  link.href='/pages/unit-detail/?'+new URLSearchParams({id:r.id,form:r.form});
  const thumb=el('span',null,'kbc-slots-thumb');thumb.setAttribute('aria-hidden','true');
  const src=iconUrl(db.imageBase,r.icon,d.location.href);
  if(src){
   const img=el('img');img.alt='';img.width=44;img.height=34;img.loading='lazy';img.decoding='async';
   img.addEventListener('error',()=>img.remove(),{once:true});img.src=src;thumb.append(img);
  }
  const text=el('span',null,'kbc-slots-label');
  text.append(el('strong',r.name),el('small','第'+r.formNumber+'形態 ／ ID '+r.id));
  link.append(thumb,text);
  const slots=el('span',null,'kbc-slots-capacity');slots.append(el('strong',r.slots+'枠'));
  if(r.extraLevel)slots.append(el('small','追加枠 Lv'+r.extraLevel+'（合計）'));
  row.append(link,slots);return row;
 };
 function render(){
  const found=filterOrbSlots(rows,query.value,scope.value),pages=Math.max(1,Math.ceil(found.length/per));
  index=Math.min(index,pages-1);list.replaceChildren(...found.slice(index*per,(index+1)*per).map(entry));
  status.textContent=found.length?fmt.format(found.length)+'体':'条件に合うキャラがありません。';
  page.textContent=(index+1)+' / '+pages;prev.disabled=index<=0;next.disabled=index+1>=pages;nav.hidden=pages<=1;list.hidden=!found.length;
 }
 const reset=()=>{index=0;render();};
 query.addEventListener('input',reset);scope.addEventListener('change',reset);
 prev.addEventListener('click',()=>{index=Math.max(0,index-1);render();});next.addEventListener('click',()=>{index++;render();});
 render();
}
