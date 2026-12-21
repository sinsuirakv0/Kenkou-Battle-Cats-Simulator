const cfg={
 missions:['ミッション一覧','目標・ミッションIDで検索',['ミッション','配信期間・状態','条件・報酬']],
 login:['スタンプ・ログインボーナス一覧','名称・配布IDで検索',['スタンプ・ログインボーナス','配信期間・状態','報酬']],
 bgm:['BGM一覧','曲名・BGM IDで検索',['BGM ID','曲名','再生']],
};
const labels={active:'開催中',scheduled:'予定',inactive:'時間外',ended:'終了',archive:'収録データ',unknown:'未確認'};
const filters={missions:['active','scheduled','inactive','ended','archive','unknown'],login:['active','scheduled','inactive','ended','archive','unknown'],bgm:['available','unavailable']};
const filterLabels={...labels,stamp:'スタンプ・連続ログイン',login:'ログイン配布',available:'再生可',unavailable:'音源なし'};
const dateFmt=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const collator=new Intl.Collator('ja',{numeric:true,sensitivity:'base'});
const s=(x,max=500)=>typeof x==='string'?x.replace(/<br\s*\/?>/gi,' ').replace(/<[^>\n]{1,180}>/g,'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
const norm=x=>s(x,2000).normalize('NFKC').toLocaleLowerCase('ja');
const i=x=>Number.isSafeInteger(x)&&x>=0?x:null;
const date=x=>{if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(x))return null;const t=Date.parse(x);return Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===x.slice(0,19)?t:null;};
function jst(d,t){
 if(typeof d!=='string'||typeof t!=='string'||!/^\d{8}$/.test(d)||!/^\d{1,4}$/.test(t))return null;
 const [hh,mm]=[Math.floor(+t/100),+t%100];if(mm>59||hh>24||(hh===24&&mm!==0))return null;
 const y=+d.slice(0,4),m=+d.slice(4,6)-1,day=+d.slice(6),z=new Date(Date.UTC(y,m,day));
 if(z.getUTCFullYear()!==y||z.getUTCMonth()!==m||z.getUTCDate()!==day)return null;
 return z.getTime()+(hh*60+mm-540)*60000;
}
const period=(a,b)=>a!==null&&b!==null&&b>a?dateFmt.format(a)+' ～ '+dateFmt.format(b)+'（JST）':'期間未確認';
const missionId=x=>Number.isSafeInteger(x)&&((x>=8000&&x<=9999)||(x>=15000&&x<=15999)||(x>=17000&&x<=17999));
function loginKind(gift,title,note){
 if(gift!==null&&((gift>=900&&gift<=999)||(gift>=35000&&gift<=35999)))return 'stamp';
 if(gift!==null&&gift>=800&&gift<=899)return null;
 return /スタンプ|連続ログイン/.test(title+' '+note)?'stamp':/ログイン/.test(title+' '+note)?'login':null;
}
const authId=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{0,52}$/i.test(x)?x:null;
function status(entry,snapshot){
 const group=entry.kind==='mission'?'stage':'item';
 if(snapshot.categories?.[group]?.status!=='ready'||entry.sourceStatus!=='ready'||date(snapshot.evaluatedAt)===null)return 'unknown';
 return ['active','scheduled','inactive','ended'].includes(entry.state)?entry.state:'unknown';
}
export function scheduleRows(kind,doc){
 if(!['missions','login'].includes(kind))throw TypeError('unsupported catalog');
 if(doc?.schemaVersion===1&&doc.region==='jp'&&Array.isArray(doc.entries)){
  const rows=[];for(const e of doc.entries.slice(0,8000)){
   const key=authId(e?.id);if(!key||e.kind!==(kind==='missions'?'mission':'item'))continue;
   const id=i(e.sourceId),name=s(e.title,180),desc=s(e.detail?.description||e.detail?.message);
   const subtype=kind==='login'?loginKind(i(e.detail?.giftId),name,desc):'mission';if(!subtype)continue;
   rows.push({key,id,title:name||(kind==='missions'?'ミッションの名称未確認':'ログボの名称未確認'),subtype,
    state:status(e,doc),period:period(date(e.startsAt),date(e.endsAt)),desc,
    reward:subtype==='stamp'?'':s(e.detail?.giftName,180),quantity:subtype==='stamp'?null:i(e.detail?.quantity),url:'/pages/events/?event='+encodeURIComponent(key)});
  }
  const seen=new Set();return rows.filter(r=>!seen.has(r.key)&&seen.add(r.key));
 }
 // A checked-in, version-pinned snapshot of the owner's public JSON, never the private event service.
 if(doc?.schema!=='kbc-catalog-public-event/v1'||!/^[0-9a-f]{40}$/.test(doc.revision??''))throw TypeError('イベント一覧の形式を確認できません。');
 const src=kind==='missions'?doc.sale:doc.item;if(!Array.isArray(src?.data))throw TypeError('イベントデータなし');
 const out=[];
 for(const [idx,e] of src.data.slice(0,8000).entries()){
  const a=jst(e?.header?.startDate,e?.header?.startTime),b=jst(e?.header?.endDate,e?.header?.endTime);
  const p=period(a,b);
  if(kind==='missions'){
   for(const id of Array.isArray(e?.stageIds)?e.stageIds.slice(0,128):[]){
    if(!missionId(id))continue;
    const row=Object.hasOwn(doc.missionLabels??{},id)?doc.missionLabels[id]:null;
    out.push({key:idx+'-'+id,id,title:s(row?.name,180)||'ミッション '+id,subtype:'mission',state:'archive',period:p,desc:s(row?.description),reward:s(row?.reward,180)});
   }
  }else{
   const g=e?.gift,id=i(g?.eventId),gift=i(g?.giftType),title=s(g?.title,180),desc=s(g?.message);
   const subtype=loginKind(gift,title,desc);if(id===null||!subtype)continue;
   const row=Object.hasOwn(doc.itemLabels??{},gift)?doc.itemLabels[gift]:null;
   out.push({key:idx+'-'+id,id,title:title||'ログボ '+id,subtype,state:'archive',period:p,desc,
    reward:subtype==='login'?s(row?.name,180):'',
    quantity:subtype==='login'&&row?i(g?.giftAmount):null});
  }
 }
 const seen=new Set();
 return out.filter(r=>{const key=JSON.stringify([r.id,r.period,r.title,r.desc]);return !seen.has(key)&&seen.add(key);});
}
export function bgmRows(index,{audioFor}={}){
 const tracks=index?.musicCatalog?.tracks??index?.tracks;
 if(!tracks||typeof tracks!=='object'||!s(index?.gameVersion,30)||!s(index?.buildId,160))throw TypeError('BGMカタログの版を確認できません。');
 const seen=new Set(),out=[];
 for(const [k,entry] of Object.entries(tracks).slice(0,2500)){
  const id=i(entry?.id??(/^(0|[1-9]\d*)$/.test(k)?Number(k):null));if(id===null||seen.has(id)||!entry)continue;seen.add(id);
  // Never promote URLs from imported data. Only the host adapter may opt in to a trusted user-local Blob URL.
  const candidate=typeof audioFor==='function'?audioFor(id):null;
  const src=typeof candidate==='string'&&candidate.startsWith('blob:')?candidate:null;
  out.push({key:String(id),id,title:s(entry.name,180)||'名称未収録',src,state:src?'available':'unavailable'});
 }
 return out;
}
export function filterRows(rows,{kind,query='',filter='',sort='id'}={}){
 const terms=norm(query).split(/\s+/).filter(Boolean);
 return rows.filter(r=>(!filter||r.state===filter)&&terms.every(t=>norm([r.id,r.title,r.desc,r.reward].filter(v=>v!=null).join(' ')).includes(t)))
  .sort(sort==='name'?(a,b)=>collator.compare(a.title,b.title)||(a.id??Infinity)-(b.id??Infinity):(a,b)=>(a.id??Infinity)-(b.id??Infinity)||collator.compare(a.title,b.title));
}
export async function mount(container,{kind=container.dataset.catalog,loadSchedule,loadStageIndex,audioFor}={}){
 if(!Object.hasOwn(cfg,kind))throw TypeError('一覧の種類を確認できません。');
 const [title,placeholder,cols]=cfg[kind],doc=container.ownerDocument;
 function el(tag,text,parent){const e=doc.createElement(tag);if(text)e.textContent=text;parent?.append(e);return e;}
 container.classList.add('catalog-event-media');container.replaceChildren();
 el('h1',title,container);const bar=el('div','',container);bar.className='catalog-event-media-controls';
 const field=(label,type)=>{const group=el('label','',bar);el('span',label,group);return el(type,'',group);};
 const input=field('検索','input');input.type='search';input.placeholder=placeholder;input.maxLength=200;
 const fac=field('絞り込み','select'),order=field('並べ替え','select');
 const opt=(select,value,label)=>{el('option',label,select).value=value;};
 opt(fac,'','すべて');for(const x of filters[kind])opt(fac,x,filterLabels[x]);opt(order,'id','ID順');opt(order,'name','名前順');
 const note=el('p','読み込み中…',container);note.setAttribute('role','status');
 const table=el('table','',container);table.setAttribute('role','table');const head=el('tr','',el('thead','',table));head.setAttribute('role','row');
 for(const x of cols){const th=el('th',x,head);th.scope='col';}
 const body=el('tbody','',table),more=el('button','さらに表示',container);more.type='button';more.hidden=true;
 let rows=[],limit=50,playing=null,source='';
 const cell=(row,value,index)=>{const c=el('td',value,row);c.setAttribute('role','cell');c.dataset.label=cols[index];return c;};
 function render(){
  if(playing){playing.pause();playing=null;}body.replaceChildren();
  const set=filterRows(rows,{kind,query:input.value,filter:fac.value,sort:order.value});
  note.textContent=(source?source+' ／ ':'')+(set.length?set.length+'件':'一致する項目がありません。');
  for(const r of set.slice(0,limit)){
   const tr=el('tr','',body);tr.setAttribute('role','row');
   if(kind==='bgm'){
    cell(tr,String(r.id),0);cell(tr,r.title,1);const slot=cell(tr,r.src?'':'音源はこの一覧では配布しません',2);
    if(r.src){const btn=el('button','試聴',slot);btn.type='button';btn.setAttribute('aria-label',r.title+'を試聴');btn.addEventListener('click',()=>{
     if(playing){playing.pause();playing.remove();}playing=el('audio','',slot);playing.controls=true;playing.preload='none';playing.src=r.src;
     playing.addEventListener('error',()=>{slot.querySelector('[data-audio-error]')?.remove();el('small','音源を読み込めませんでした。',slot).dataset.audioError='1';},{once:true});
     void playing.play().catch(()=>{});
    });}
   }else{
    const summary=cell(tr,'',0);if(r.url){el('a',r.title,summary).href=r.url;}else el('strong',r.title,summary);
    if(r.id!==null)el('small','ID '+r.id,summary);
    const time=cell(tr,'',1);el('strong',labels[r.state]||labels.unknown,time);el('small',r.period,time);
    const detail=cell(tr,'',2);
    if(r.desc){const disclosure=el('details','',detail);el('summary',kind==='missions'?'条件・案内':'配布案内',disclosure);el('p',r.desc,disclosure);}
    el('small',r.reward?(r.reward+(r.quantity!=null?' × '+r.quantity:'')):'報酬詳細は未確認',detail);
   }
  }
  more.hidden=set.length<=limit;
 }
 for(const [control,event] of [[input,'input'],[fac,'change'],[order,'change']])control.addEventListener(event,()=>{limit=50;render();});
 more.addEventListener('click',()=>{limit+=50;render();});
 try{
  if(kind==='bgm'){const index=await loadStageIndex();rows=bgmRows(index,{audioFor});source='JP '+s(index.gameVersion,30);}
  else{const model=await loadSchedule();rows=scheduleRows(kind,model);const stamp=date(model?.evaluatedAt);source=model?.schema==='kbc-catalog-public-event/v1'?'JP 公開スナップショット '+model.revision.slice(0,7):'JP イベント配信'+(stamp===null?'':' · 判定 '+dateFmt.format(stamp)+' JST');}
  render();
 }catch{note.textContent='一覧のデータを読み込めませんでした。ゲームデータの版を確認してください。';table.hidden=true;bar.hidden=true;}
 return ()=>{playing?.pause();container.replaceChildren();};
}
