import {buildCatalog,selectRows,facets,facetValue,FORM_GUIDE} from './abilities-model.js';
const labels={orbs:'本能玉一覧',talents:'本能一覧',combos:'コンボ一覧'};
const text=x=>String(x??'');
const fmt=new Intl.NumberFormat('ja-JP');
const columns={orbs:['本能玉・効果','対象／等級','効果値','条件・計算'],talents:['本能・効果','対象キャラ','最大Lv／合計NP','条件・各Lv'],combos:['コンボ','効果量','必要キャラ','解放条件']};
export async function mount(root,options={}){
 const {kind='orbs',load,unitHref=(c)=>'/pages/unit-detail/?'+new URLSearchParams({id:c.id,...(c.form?{form:c.form}:{})}),
  imageUrl,orbIcon,comboHref=(id)=>'/pages/combos/?q='+encodeURIComponent(id),pageSize=25}=options;
 if(!labels[kind])throw Error('一覧の種類が不正です。');
 const d=root.ownerDocument;
 const el=(tag,content,cls)=>{const n=d.createElement(tag);if(content!=null)n.textContent=text(content);if(cls)n.className=cls;return n;};
 function link(href,label){
  try{const u=new URL(href,d.location.href),here=new URL(d.location.href);if(u.protocol!==here.protocol||u.host!==here.host||u.username||u.password||!['http:','https:','kbcs:'].includes(u.protocol))return el('span',label);
   const n=el('a',label);n.href=u.href;return n;
  }catch{return el('span',label);}
 }
 const sourceMedia=(path,data)=>{
  // Asset location is supplied by the host's checked catalog adapter, not by a displayed label.
  if(typeof path!=='string'||!path||!imageUrl)return null;
  try{const u=new URL(imageUrl(path,data),d.location.href);if((!['http:','https:'].includes(u.protocol)&&!(u.protocol==='kbcs:'&&u.hostname==='localhost'))||u.username||u.password)return null;return u.href;}catch{return null;}
 };
 const details=(title,content)=>{
  const n=el('details');n.append(el('summary',title));for(const part of content)if(part)n.append(part);return n;
 };
 const line=(content,cls='kbc-ref-muted')=>el('span',content,cls);
 const names=(row,db)=>{
  const box=el('div',null,'kbc-ref-members');
  for(const c of row.chars??[]){
   const member=c.known?link(unitHref(c),c.name):el('span',c.name);
   const url=sourceMedia(c.icon,db);
   if(url){const i=el('img');i.src=url;i.alt='';i.loading='lazy';i.decoding='async';i.width=34;i.height=26;i.addEventListener('error',()=>i.remove(),{once:true});member.prepend(i);}
   if(c.formNumber)member.append(line('第'+c.formNumber+'形態'));
   box.append(member);
  }
  return box;
 };
 function picture(row,db){
  const custom=typeof orbIcon==='function'?orbIcon(row,db,d):null;
  if(custom?.nodeType===1)return custom;
  const layers=row.layers;
  if(!Array.isArray(layers)||!layers.length)return null;
  const n=el('span',null,'kbc-ref-orb-icon');n.setAttribute('aria-hidden','true');
  for(const layer of layers){
   const url=sourceMedia(layer.path,db),[x,y,w,h]=Array.isArray(layer.rect)?layer.rect:[];
   if(!url||![x,y,w,h,layer.width,layer.height].every(Number.isSafeInteger)||w<=0||h<=0||x<0||y<0||x+w>layer.width||y+h>layer.height)continue;
   const tile=el('span');const scale=27/Math.max(w,h);
   tile.style.backgroundImage='url('+JSON.stringify(url)+')';tile.style.width=w*scale+'px';tile.style.height=h*scale+'px';
   tile.style.backgroundSize=layer.width*scale+'px '+layer.height*scale+'px';
   tile.style.backgroundPosition=-x*scale+'px '+(-y*scale)+'px';n.append(tile);
  }
  return n.childNodes.length?n:null;
 }
 root.classList.add('kbc-ref-abilities');
 const heading=el('h1',labels[kind]),status=el('p','データを読み込み中…','kbc-ref-muted');
 status.setAttribute('role','status');
 root.replaceChildren(heading,status);
 let db;
 try{db=typeof load==='function'?await load(kind):options.data;if(!db||typeof db!=='object')throw Error();}
 catch{status.textContent='一覧データを読み込めませんでした。';const retry=el('button','再読み込み');retry.type='button';retry.addEventListener('click',()=>void mount(root,options),{once:true});root.append(retry);return null;}
 const model=buildCatalog(kind,db),bar=el('div',null,'kbc-ref-filters');
 const search=el('input');search.type='search';search.placeholder=kind==='orbs'?'効果名・属性・ID':kind==='talents'?'本能名・キャラ名・ID':'コンボ名・キャラ名・ID';
 const searchLab=el('label','検索');searchLab.append(search);bar.append(searchLab);
 const params=new URLSearchParams(d.location.search);search.value=params.get('q')??'';
 const controls=new Map();
 for(const [key,lab] of facets[kind]){
  const label=el('label',lab),select=el('select'),values=[...new Map(model.rows.map(row=>[facetValue(row,key),key==='effect'?row.name.replace(/【[^】]+】\s*$/,''):key==='size'?row.chars.length+'体':facetValue(row,key)])).entries()];
  if(key==='grade'&&kind==='orbs')values.sort(([a],[b])=>'DCBAS'.indexOf(b)-'DCBAS'.indexOf(a));
  const none=el('option','すべて');none.value='';select.append(none);
  for(const [v,name] of values){if(!v)continue;const o=el('option',name);o.value=v;select.append(o);}
  select.value=values.some(([v])=>v===params.get(key))?params.get(key):'';
  label.append(select);bar.append(label);controls.set(key,select);
 }
 const region=el('div',null,'kbc-ref-overflow');region.setAttribute('role','region');region.setAttribute('aria-label',labels[kind]);region.tabIndex=0;
 const table=el('table',null,'db-table kbc-ref-table'),head=el('thead'),tr=el('tr'),body=el('tbody');head.append(tr);
 for(const label of columns[kind]){const th=el('th',label);th.scope='col';tr.append(th);}
 table.append(head,body);region.append(table);
 const nav=el('nav',null,'kbc-ref-pagination');nav.setAttribute('aria-label','一覧ページ');
 const previous=el('button','前へ'),next=el('button','次へ'),current=el('span');previous.type=next.type='button';nav.append(previous,current,next);
 const source=el('p','データ：JP v'+model.version+(kind==='orbs'?' ／ '+FORM_GUIDE:''),'kbc-ref-muted');
 root.replaceChildren(heading,bar,status,region,nav,source,...model.warnings.map(w=>el('p',w,'kbc-ref-muted')));
 let i=0;
 const cells=(r)=>{
  const name=el('span',null,'kbc-ref-name');name.append(el('strong',r.name));
  if(r.id!=null)name.append(line('ID '+r.id));
  if(r.support==='unsupported')name.append(line('未実装'));
  if(kind==='orbs'){
   const icon=picture(r,db);if(icon)name.prepend(icon);
   return [name,line(r.target+' ／ '+r.grade),line(r.valueText,'kbc-ref-number'),details('効果と計算',[
    el('p',r.description),el('p',r.active+' ／ '+r.stacking),el('p',r.formula)])];
  }
  if(kind==='combos'){
   const info=el('div');info.append(line(r.description,'kbc-ref-number'),line(r.valueText));
   return [name,info,names(r,db),details(r.state,[r.group&&el('p',r.group),...r.requirements.map(q=>{
    const n=el('p',q.level!=null?'本能 Lv'+q.level+'：':'本能：');n.append(link(unitHref(q.character),q.character.name));return n;
   }),el('p','編成の先頭5枠で条件を満たすキャラ・形態をそろえる。')])];
  }
  const levels=el('ol');
  for(const l of r.levels){const row=el('li','Lv'+l.level+' ／ '+(l.np==null?'NP未収録':fmt.format(l.np)+' NP'));if(l.values)row.append(el('div',l.values));levels.append(row);}
  const unlock=r.combo!=null?link(comboHref(r.combo),'解放するコンボ（ID '+r.combo+'）'):null;
  const stat=el('div');stat.append(line('Lv'+(r.maxLevel??'—'),'kbc-ref-number'),line(r.total==null?'NP未収録':fmt.format(r.total)+' NP'));
  return [name,names(r,db),stat,details(r.category,[el('p',r.description),r.targets?.length&&el('p','対象：'+r.targets.join('・')),unlock,r.levels.length&&levels])];
 };
 const limit=Math.max(5,Math.min(100,Math.trunc(pageSize)||25));
 function render(){
  const unitId=params.get('unit');const filters={q:search.value,...Object.fromEntries([...controls].map(([k,n])=>[k,n.value]))};
  if(/^\d+$/.test(unitId??''))filters.unitId=+unitId;
  const rows=selectRows(model,filters),max=Math.max(1,Math.ceil(rows.length/limit));i=Math.min(Math.max(i,0),max-1);
  body.replaceChildren(...rows.slice(i*limit,(i+1)*limit).map(row=>{
   const tr=el('tr');for(const [index,cell] of cells(row).entries()){
    const td=el(index?'td':'th');if(!index)td.scope='row';td.append(cell);tr.append(td);
   }return tr;
  }));
  status.textContent=rows.length?fmt.format(rows.length)+'件':'条件に合う項目がありません。';region.hidden=!rows.length;nav.hidden=max<=1;
  previous.disabled=i===0;next.disabled=i>=max-1;current.textContent=(i+1)+' / '+max;
 }
 const reset=()=>{i=0;render();};
 search.addEventListener('input',reset);for(const n of controls.values())n.addEventListener('change',reset);
 previous.addEventListener('click',()=>{i--;render();});next.addEventListener('click',()=>{i++;render();});
 render();
 return {model,destroy(){root.replaceChildren();root.classList.remove('kbc-ref-abilities');}};
}
