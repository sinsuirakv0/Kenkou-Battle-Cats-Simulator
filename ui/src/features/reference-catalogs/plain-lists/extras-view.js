const format=new Intl.NumberFormat('ja-JP');
export function rewardTotals(days){
  const index=new Map();
  for(const day of days)for(const [cat,id,quantity] of day){
    if(!Number.isSafeInteger(quantity)||quantity<0)continue;
    const key=cat+':'+id;
    const record=index.get(key)??[cat,id,0];
    record[2]+=quantity;index.set(key,record);
  }
  return [...index.values()];
}
export function packGroups(rows){
  const out=new Map();
  for(const row of rows){
    // An absent campaign is not evidence that two SKUs are related.
    const group=row.serverId>=0?'campaign:'+row.serverId:'sku:'+row.id;
    if(!out.has(group))out.set(group,{group,serverId:row.serverId,rows:[]});
    out.get(group).rows.push(row);
  }
  return [...out.values()].sort((a,b)=>(a.serverId<0?Infinity:a.serverId)-(b.serverId<0?Infinity:b.serverId));
}
export function stageHref(stage){
  if(!Array.isArray(stage)||!/^[A-Z][0-9A-Z-]{0,17}$/.test(stage[0]??'')||
     !Number.isSafeInteger(stage[1])||stage[1]<0||stage[1]>99)return null;
  return '/pages/stage-detail/?'+new URLSearchParams({map:stage[0],stage:stage[1]});
}
export function renderMissionExtras(root,details,{el,link}){
  if(!details)return;
  const list=el('ul',null,root);
  list.className='reference-mission-conditions';
  for(const [k,label] of [['unlockStage','解放に必要なステージ'],['lockStage','クリアすると終了するステージ']]){
    const [native,stage]=details[k]??[];
    if(!Number.isSafeInteger(native))continue;
    const li=el('li',label+'：',list),href=stageHref(stage);
    if(href)link(stage[2]+' / '+stage[3],href,li);
    else el('span','#'+native+'（名称未収録）',li);
  }
  for(const [k,label] of [['unlockMission','解放に必要なミッション'],['lockMission','達成すると終了するミッション']]){
    const [id,exists]=details[k]??[];
    if(!Number.isSafeInteger(id))continue;
    const li=el('li',label+'：',list);
    if(exists)link('#'+id,'?mission='+id,li);
    else el('span','#'+id+'（詳細未収録）',li);
  }
  if(details.unlockRank>0)el('li','必要ユーザーランク：'+format.format(details.unlockRank),list);
  if(details.lockRank>0)el('li','終了ユーザーランク：'+format.format(details.lockRank),list);
  if(details.additional)el('li','一部の追加条件は詳細未収録',list);
}
