const supportedExtension=/\.(?:aac|flac|m4a|mp3|oga|ogg|opus|wav|webm)$/i;
const maxAudioBytes=32*1024*1024;
const safeId=id=>Number.isSafeInteger(id)&&id>=0;
const escapeText=(text,max=160)=>typeof text==='string'?text.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
export function bgmEntries(index){
 const tracks=index?.musicCatalog?.tracks??index?.tracks;
 if(!tracks||typeof tracks!=='object'||!escapeText(index?.gameVersion,30)||!escapeText(index?.buildId))throw Error('BGMの版を確認できません。');
 const seen=new Set();
 const rows=[];
 for(const [key,item] of Object.entries(tracks)){
  const id=item?.id??(/^(0|[1-9]\d*)$/.test(key)?Number(key):-1);
  if(!item||!safeId(id)||seen.has(id))continue;
  seen.add(id);
  rows.push({id,name:escapeText(item.name)||'名称未収録'});
 }
 return rows.sort((a,b)=>a.id-b.id);
}
export function acceptAudioFile(file){
 return file&&file.size>0&&file.size<=maxAudioBytes&&supportedExtension.test(file.name)
  &&(!file.type||file.type.startsWith('audio/')||['application/ogg','video/webm','application/octet-stream'].includes(file.type));
}
export async function fetchBgmBlob(url,signal){
 const response=await fetch(url,{signal,credentials:'same-origin',redirect:'error'});
 const type=(response.headers.get('content-type')?.split(';')[0]??'').trim().toLowerCase();
 if(!response.ok||!response.body||Number(response.headers.get('content-length'))>maxAudioBytes
    ||(!type.startsWith('audio/')&&!['application/octet-stream','application/ogg','binary/octet-stream'].includes(type))){
  await response.body?.cancel();
  throw Error('音源を読み込めませんでした。');
 }
 const reader=response.body.getReader();
 let size=0;
 const chunks=[];
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>maxAudioBytes){await reader.cancel();throw Error('音源が32 MBを超えています。');}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 signal?.throwIfAborted();
 if(!size)throw Error('音源が空です。');
 return new Blob(chunks,{type});
}
export async function mountBgm(container,{loadIndex,loadTrack,unavailable='音源を読み込めませんでした。'}){
 const doc=container.ownerDocument;
 const el=(tag,text,parent)=>{const e=doc.createElement(tag);if(text)e.textContent=text;parent?.append(e);return e;};
 container.classList.add('catalog-event-media','catalog-bgm');
 container.replaceChildren();
 el('h1','BGM一覧',container);
 const bar=el('div','',container);bar.className='catalog-event-media-controls';
 const searchLabel=el('label','',bar);el('span','検索',searchLabel);
 const search=el('input','',searchLabel);search.type='search';search.placeholder='曲名・BGM IDで検索';search.maxLength=120;
 const fileLabel=el('label','',bar);el('span','ローカル音源を開く',fileLabel);
 const file=el('input','',fileLabel);file.type='file';file.accept='audio/*,.mp3,.ogg,.oga,.wav,.flac,.opus,.m4a,.aac,.webm';
 const player=el('section','',container);player.className='catalog-bgm-player';
 const playingTitle=el('strong','',player);
 const message=el('p','',player);message.setAttribute('role','status');
 const audio=el('audio','',player);audio.controls=true;audio.preload='none';audio.hidden=true;
 let current=null,url=null;
 function clear(){
  current?.abort();current=null;
  if(url){audio.pause();audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);url=null;}
  audio.hidden=true;
 }
 function play(blob,name){
  url=URL.createObjectURL(blob);audio.src=url;audio.hidden=false;
  audio.setAttribute('aria-label',name);message.textContent='';
  // タップの有効時間が過ぎた端末でも、標準プレイヤーから再生できる。
  const startedUrl=url;
  void audio.play().catch(()=>{if(url===startedUrl&&!audio.error)message.textContent='プレイヤーの再生ボタンを押してください。';});
 }
 audio.addEventListener('error',()=>{if(url)message.textContent='この音源を再生できませんでした。';});
 file.addEventListener('change',()=>{
  const chosen=file.files?.[0];if(!chosen)return;file.value='';
  clear();playingTitle.textContent='';
  if(!acceptAudioFile(chosen)){message.textContent='32 MB以下の音声ファイルを選んでください。';return;}
  playingTitle.textContent=escapeText(chosen.name);play(chosen,playingTitle.textContent);
 });
 window.addEventListener('pagehide',event=>{if(!event.persisted)clear();});
 async function select(track){
  clear();playingTitle.textContent=track.name+'（BGM '+track.id+'）';message.textContent='音源を読み込み中…';
  const turn=new AbortController();current=turn;
  try{
   const blob=await loadTrack(track.id,turn.signal);
   if(current===turn){current=null;play(blob,playingTitle.textContent);}
  }catch{if(current===turn){current=null;message.textContent=unavailable;}}
 }
 const count=el('p','読み込み中…',container);count.setAttribute('role','status');
 const table=el('table','',container);table.setAttribute('role','table');
 const header=el('tr','',el('thead','',table));header.setAttribute('role','row');
 const columns=['BGM ID','曲名','試聴'];
 for(const name of columns){const th=el('th',name,header);th.scope='col';}
 const list=el('tbody','',table),more=el('button','さらに表示',container);more.type='button';more.hidden=true;
 const norm=text=>text.normalize('NFKC').toLocaleLowerCase('ja');
 let rows=[],version='',limit=50;
 function render(){
  const query=norm(search.value).trim().split(/\s+/).filter(Boolean);
  const filtered=rows.filter(r=>query.every(q=>norm(r.id+' '+r.name).includes(q)));
  count.textContent='JP '+version+' ／ '+filtered.length+'件';
  list.replaceChildren();more.hidden=filtered.length<=limit;
  for(const row of filtered.slice(0,limit)){
   const tr=el('tr','',list);tr.setAttribute('role','row');
   const cells=[el('td',String(row.id).padStart(3,'0'),tr),el('td',row.name,tr),el('td','',tr)];
   cells.forEach((td,i)=>{td.setAttribute('role','cell');td.dataset.label=columns[i];});
   const button=el('button','試聴',cells[2]);button.type='button';
   button.setAttribute('aria-label',row.name+'（BGM '+row.id+'）を試聴');
   button.addEventListener('click',()=>{void select(row);});
  }
 }
 search.addEventListener('input',()=>{limit=50;render();});
 more.addEventListener('click',()=>{limit+=50;render();});
 try{const index=await loadIndex();rows=bgmEntries(index);version=escapeText(index.gameVersion,30);render();}
 catch{count.textContent='BGM一覧を読み込めませんでした。';table.hidden=true;}
}
