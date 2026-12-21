import {filterRewards,rewardKind,searchRows} from './model.js';

export async function mountStageRewards(container,load){
 const el=(tag,text,parent)=>{const e=container.ownerDocument.createElement(tag);if(text)e.textContent=text;parent?.append(e);return e;};
 const bar=el('div','',container);bar.className='stage-reward-toolbar';
 const label=el('label','報酬・ステージを検索',bar);
 const search=el('input','',label);search.type='search';search.maxLength=120;search.placeholder='例：ネコカン、伝説のはじまり';
 const quick=el('div','',bar);quick.className='stage-reward-kinds';quick.setAttribute('aria-label','報酬の種類');quick.setAttribute('role','group');
 const controls=new Map();
 for(const [kind,text] of Object.entries({'':'すべて',...rewardKind})){
  const b=el('button',text,quick);b.type='button';b.setAttribute('aria-pressed',String(!kind));controls.set(kind,b);
 }
 const note=el('p','読み込み中…',container);note.setAttribute('role','status');note.className='stage-reward-status';
 const table=el('table','',container);table.className='stage-reward-table';table.setAttribute('role','table');table.hidden=true;
 const head=el('tr','',el('thead','',table));head.setAttribute('role','row');
 ['報酬','ステージ','条件'].forEach(text=>el('th',text,head).scope='col');
 const body=el('tbody','',table);
 const navigation=el('div','',container);navigation.className='stage-reward-pagination';
 const prev=el('button','前へ',navigation),next=el('button','次へ',navigation);prev.type=next.type='button';navigation.hidden=true;
 let all=[],version='',kind='',offset=0,pending=false;
 const limit=40;
 function render(){
  const found=filterRewards(all,search.value,kind,offset,limit);
  body.replaceChildren();
  note.textContent='JP '+version+' ／ '+(found.count?found.count.toLocaleString('ja')+'件（'+(offset+1).toLocaleString('ja')+'–'+Math.min(offset+limit,found.count).toLocaleString('ja')+'件）':'一致する報酬がありません。');
  table.hidden=!found.rows.length;navigation.hidden=found.count<=limit;prev.disabled=offset===0;next.disabled=offset+limit>=found.count;
  for(const row of found.rows){
   const tr=el('tr','',body);tr.setAttribute('role','row');
   const cell=()=>{const td=el('td','',tr);td.setAttribute('role','cell');return td;};
   const item=cell();el('strong',row.item+(row.count!=null?' ×'+row.count.toLocaleString('ja'):''),item);el('small','報酬 '+row.id,item);
   const stage=cell(),link=el('a',row.stageName,stage);link.href=row.target;el('small',row.mapName,stage);
   const condition=cell();el('span',row.condition,condition);el('small',rewardKind[row.kind],condition);
  }
 }
 for(const [k,b] of controls)b.addEventListener('click',()=>{if(!version)return;kind=k;offset=0;for(const [key,btn] of controls)btn.setAttribute('aria-pressed',String(key===k));render();});
 search.addEventListener('input',()=>{if(!version||pending)return;pending=true;requestAnimationFrame(()=>{pending=false;offset=0;render();});});
 prev.addEventListener('click',()=>{offset=Math.max(0,offset-limit);render();note.scrollIntoView({block:'start'});});
 next.addEventListener('click',()=>{offset+=limit;render();note.scrollIntoView({block:'start'});});
 try{const index=await load();all=searchRows(index);version=index.gameVersion;render();}
 catch{note.textContent='報酬一覧を読み込めませんでした。ゲームデータを確認して、ページを開き直してください。';}
}
