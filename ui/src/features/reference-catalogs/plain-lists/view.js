import {addPreviewOnOpen} from './preview-view.js';
import {requestedPackSku} from './unit-pack-links.js';
import {missionCategories,renderMissionTargets} from './targets-view.js';
import {rewardTotals,packGroups,renderMissionExtras} from './extras-view.js';
const collator=new Intl.Collator('ja',{numeric:true,sensitivity:'base'});
const number=new Intl.NumberFormat('ja-JP');
const config={
  missions:['ミッション一覧','名前・ミッションID・報酬',['ID','ミッション','報酬']],
  login:['スタンプ・ログインボーナス一覧','配布ID・報酬',['ID','スタンプ・ログインボーナス']],
  packs:['課金パック一覧','パックID・商品名・内容',['ID','パック','内容']],
};
const ids={
  missions:r=>r[0],
  login:r=>r[0],
  packs:r=>r[0],
};
const txt=(value)=>String(value??'').normalize('NFKC').trim();
const normalized=(value)=>txt(value).toLocaleLowerCase('ja');
const YBC_INFO='/information/appli/battlecats/purchase/android/';

export function packPath(page,site=''){
  return typeof page==='string'&&/^[A-Za-z0-9_]{1,70}$/.test(page)?site+YBC_INFO+page+'.html':null;
}
export function rewardText(row,itemNames,unitNames={}){
  const[c,id,n]=row;
  const name=c===0||c===3?(itemNames[id]||'アイテム #'+id)
    :c===1?(unitNames[id]||'キャラ #'+id):c===2?'地図グループ #'+id:'報酬 #'+c+':'+id;
  return name+' × '+number.format(n);
}
export function validateCatalog(data,kind){
  const rev=/^[0-9a-f]{40}$/;
  const isInt=x=>Number.isSafeInteger(x);
  const isId=x=>isInt(x)&&x>=0;
  const isReward=r=>Array.isArray(r)&&r.length===3&&r.every(isInt);
  const isRewards=r=>Array.isArray(r)&&r.every(isReward);
  if(!Object.hasOwn(config,kind)||data?.schema!==1||!rev.test(data.revision??'')||
     !data.itemNames||!Array.isArray(data.rows)||data.rows.length>10000)throw new TypeError('不明な一覧データです。');
  const seen=new Set();
  for(const row of data.rows){
    if(!Array.isArray(row)||!isId(row[0])||seen.has(row[0]))throw new TypeError('一覧IDが不正です。');
    seen.add(row[0]);
    const ok=kind==='missions'?row.length===3&&typeof row[1]==='string'&&isReward(row[2])
      :kind==='login'?row.length===2&&Array.isArray(row[1])&&row[1].every(isRewards)
      :row.length===5&&isInt(row[1])&&typeof row[2]==='string'&&(row[3]===null||packPath(row[3])!==null)&&isRewards(row[4]);
    if(!ok)throw new TypeError('一覧行が不正です。');
  }
  return data;
}

export async function mount(container,{kind=container.dataset.plainCatalog,load,loadExtras,loadUnitNames,loadAudit,previewImage,site='',packLabel=()=>null,packArchives}={}){
  const [title,placeholder,headers]=config[kind]??[];
  if(!title)throw new TypeError('一覧の種類を確認できません。');
  const doc=container.ownerDocument;
  const params=new URLSearchParams(doc.defaultView.location.search);
  const missionQuery=params.get('mission');
  const requestedSku=kind==='packs'?requestedPackSku(params):null;
  function el(tag,text,parent){const item=doc.createElement(tag);if(text!=null)item.textContent=text;parent?.append(item);return item;}
  function link(text,href,parent){const item=el('a',text,parent);item.href=href;return item;}
  container.classList.add('reference-list');
  container.replaceChildren();
  el('h1',title,container);
  const browse=kind==='packs'?link('すべてのパックを表示','/pages/shop-packs/',container):null;
  if(browse)browse.hidden=true;
  const heading=el('label',null,container); heading.className='reference-search';
  const search=el('input',null,heading);search.type='search';search.placeholder=placeholder;search.maxLength=160;search.setAttribute('aria-label',placeholder+'で検索');
  let category=-1;
  const tabs=kind==='missions'?el('div',null,container):null;
  if(tabs){
    tabs.className='reference-category-tabs';
    tabs.setAttribute('role','group');
    tabs.setAttribute('aria-label','ミッション分類');
    tabs.hidden=true;
    ['すべて',...missionCategories].forEach((name,index)=>{
      const b=el('button',name,tabs);
      b.type='button';b.setAttribute('aria-pressed',String(index===0));
      b.addEventListener('click',()=>{
        category=index-1;limit=50;
        for(const button of tabs.children)button.setAttribute('aria-pressed',String(button===b));
        render();
      });
    });
  }
  const status=el('p','読み込み中…',container);status.setAttribute('role','status');
  const table=el('table',null,container),head=el('tr',null,el('thead',null,table));
  for(const header of headers)el('th',header,head).scope='col';
  const body=el('tbody',null,table);
  const more=el('button','さらに表示',container);more.hidden=true;more.type='button';
  const archives=packArchives?el('details',null,container):null;
  if(archives){
    el('summary','公式告知で確認したパック',archives);
    packArchives(el('div',null,archives));
  }
  let limit=50, records=[], audit={}, activeSku=null;
  const cell=(tr,text,index)=>{const td=el('td',text,tr);td.dataset.label=headers[index];return td;};
  function render(){
    const terms=normalized(search.value).split(/\s+/).filter(Boolean);
    const exact=kind==='missions'&&missionQuery&&search.value.trim()===missionQuery;
    const filtered=records.filter(r=>(category<0||r.target?.category===category)&&
      (exact?String(r.id)===missionQuery:terms.every(t=>r.hay.includes(t))));
    const groups=kind==='packs'?(activeSku!==null?packGroups(records.filter(r=>r.id===activeSku))
      :packGroups(records).filter(g=>g.rows.some(r=>filtered.includes(r)))):null;
    status.textContent=groups?number.format(groups.length)+'件（'+number.format(groups.reduce((count,g)=>count+g.rows.length,0))+'商品）':number.format(filtered.length)+'件';
    body.replaceChildren();
    if(groups){
      for(const group of groups.slice(0,limit)){
        const tr=el('tr',null,body),record=group.rows[0];
        cell(tr,group.serverId>=0?group.serverId:'—',0);
        const main=cell(tr,null,1),items=cell(tr,null,2);
        const label=group.rows.find(r=>r.displayLabel)?.displayLabel;
        el('strong',label||(group.rows.length===1?record.name:'パック #'+group.serverId),main);
        const details=el('details',null,items);
        details.open=activeSku!==null||terms.length>0;
        const summary=el('summary',group.rows.length+'商品',details);
        addPreviewOnOpen(details,summary,group.serverId,previewImage);
        const list=el('ul',null,details);
        list.className='reference-pack-archive';
        for(const row of group.rows){
          const li=el('li',null,list);
          el('strong','#'+row.id+' '+row.product,li);
          if(row.href)link('公式案内',row.href,li);
          el('p',row.rewards.join('、')||'内容未収録',li);
          for(const unit of row.units)link(unit.name,'/pages/unit-detail/?'+new URLSearchParams({id:unit.id,form:'f'}),li);
        }
      }
      table.hidden=!groups.length;
      more.hidden=groups.length<=limit;
      return;
    }
    for(const record of filtered.slice(0,limit)){
      const tr=el('tr',null,body);
      cell(tr,record.id,0);
      const main=cell(tr,null,1);
      if(kind==='login'){
        const details=el('details',null,main);
        const summary=el('summary',record.repeat?'繰り返し報酬':record.days.length+'日分の報酬',details);
        addPreviewOnOpen(details,summary,record.id,previewImage);
        if(record.grade)el('small','報酬グレード '+record.grade[1]+'（グループ '+record.grade[0]+'）',details);
        const list=el('ol',null,details);
        list.className='reference-days';
        for(const [i,day] of record.days.entries()){
          const li=el('li',day.length?day.join('、'):'報酬の記録なし',list);
          if(record.texts?.[i])el('small',record.texts[i],li).className='reference-login-text';
        }
        el('strong',record.repeat?'記録分の内訳':'報酬合計',details);
        el('p',record.totals.join('、')||'報酬の記録なし',details);
      }else{
        if(record.extra||record.target?.targets||record.target?.group){
          const detail=el('details',null,main);
          detail.open=missionQuery===String(record.id);
          el('summary',record.name,detail);
          renderMissionExtras(detail,record.extra,{el,link});
          if(record.target)renderMissionTargets(detail,record.target,audit,{el,link});
        }else el('strong',record.name,main);
        cell(tr,record.rewards.join('、')||'報酬未収録',2);
      }
    }
    table.hidden=!filtered.length;
    more.hidden=filtered.length<=limit;
  }
  search.addEventListener('input',()=>{limit=50;render();});
  more.addEventListener('click',()=>{limit+=50;render();});
  try{
    const {rows,itemNames,revision,approvedDocs}=validateCatalog(await load(kind),kind);
    const approved=new Set(approvedDocs);
    const [extras,unitDoc,auditDoc]=await Promise.all([loadExtras?.(kind),loadUnitNames?.(),loadAudit?.(kind)].map(p=>Promise.resolve(p).catch(()=>null)));
    audit=auditDoc?.revision===revision?auditDoc:{};
    if(tabs)tabs.hidden=!audit.rows;
    const data=(doc)=>doc?.revision===revision&&doc.records&&typeof doc.records==='object'?doc.records:{};
    const enrich=data(extras),unitNames=data(unitDoc);
    const reward=(r)=>rewardText(r,itemNames,unitNames);
    if(kind==='missions'&&/^[0-9]{1,7}$/.test(missionQuery??''))search.value=missionQuery;
    for(const row of rows){
      const id=ids[kind](row);
      let record, terms;
      if(kind==='login'){
        const extra=enrich[id]??{};
        record={id,days:row[1].map(day=>day.map(reward)),repeat:extra.repeat===true,
          texts:extra.texts,grade:audit.records?.[id],totals:rewardTotals(row[1]).map(reward)};
        terms=['スタンプ ログインボーナス',...record.days.flat(),...(record.texts??[])];
      }else if(kind==='packs'){
        const candidate=packPath(row[3],site);
        const displayLabel=packLabel(row[3]);
        const units=row[4].filter(r=>r[0]===1&&typeof unitNames[r[1]]==='string').map(r=>({id:r[1],name:unitNames[r[1]]}));
        record={id,product:row[2],displayLabel,units,serverId:row[1],name:displayLabel||row[2]||'名称未収録',href:approved.has(candidate)?candidate:null,rewards:row[4].map(reward)};
        terms=[record.serverId,record.name,row[2],row[3],...record.rewards];
      }else{
        record={id,extra:enrich[id],target:audit.rows?.[id],name:row[1]||'名称未収録',rewards:row[2][0]<0||row[2][2]<=0?[]:[reward(row[2])]};
        terms=[record.name,...record.rewards];
      }
      record.hay=normalized([id,...terms].join(' '));records.push(record);
    }
    records.sort((a,b)=>a.id-b.id||collator.compare(a.name??'',b.name??''));
    if(requestedSku!==null&&records.some(record=>record.id===requestedSku)){
      activeSku=requestedSku;
      browse.hidden=false;
      heading.hidden=true;
      if(archives)archives.hidden=true;
    }
    render();
    const note=el('small','日本版 統合データ · '+revision.slice(0,7),container);
    note.className='reference-revision';
  }catch{status.textContent='一覧データを読み込めませんでした。';table.hidden=true;}
}
