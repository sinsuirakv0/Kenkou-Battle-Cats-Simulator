import {stageHref} from './extras-view.js';
const categories=['メイン','ウィークリー','スペシャル','マンスリー'];
export const missionCategories=Object.freeze(categories);

export function missionTargetHref(kind,target,crown){
  if(kind==='s')return stageHref(target);
  if(kind!=='m'||!Array.isArray(target)||!/^[A-Z][0-9A-Z-]{0,17}$/.test(target[0]??''))return null;
  const extra=Number.isSafeInteger(crown)&&crown>1&&crown<=4?{crown:String(crown)}:{};
  return '/pages/stage-detail/?'+new URLSearchParams({map:target[0],...extra});
}

export function renderMissionTargets(root,row,audit,{el,link}){
  function entries(parent,records,crown){
    const list=el('ul',null,parent);list.className='reference-mission-conditions';
    for(const [kind,id,negative] of records){
      const t=(kind==='s'?audit.stages:audit.maps)?.[id];
      const href=missionTargetHref(kind,t,crown);
      const label=t?(kind==='s'?t[2]+' / '+t[3]:t[1]):((kind==='s'?'ステージ':'マップ')+' #'+id+'（名称未収録）');
      const name=label+(negative?'の未クリア':'');
      const li=el('li',null,list);
      if(href)link(name,href,li);else el('span',name,li);
    }
  }
  if(row.targets?.length){
    const detail=el('details',null,root);
    const label=row.targets.every(x=>x[0]==='m')?'対象マップ':row.targets.every(x=>x[0]==='s')?'対象ステージ':'対象';
    el('summary',label+' '+row.targets.length+'件'+(row.crown>1?'（ステージレベル'+row.crown+'）':''),detail);
    detail.addEventListener('toggle',()=>{if(detail.open&&!detail.querySelector('ul'))entries(detail,row.targets,row.crown);});
    if(row.ruleIds?.length)el('small','編成条件ID '+row.ruleIds.join('・'),detail);
  }
  if(row.group?.targets?.length){
    const d=el('details',null,root);
    el('summary','追加のステージ条件'+(row.group.count?'（'+row.group.count+'条件以上）':''),d);
    entries(d,row.group.targets,null);
  }
}
