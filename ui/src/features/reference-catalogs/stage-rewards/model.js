const integer=n=>Number.isSafeInteger(n)&&n>=0;
const rate=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=100?n:null;
const owns=(object,key)=>Object.hasOwn(object??{},key);
const safeMap=map=>typeof map==='string'&&/^[A-Z0-9][A-Z0-9-]{0,23}$/.test(map);
const name=value=>typeof value==='string'?value.trim().slice(0,150):'';
const radarOnly=(s,d)=>s.rewardMode===-1&&d.length===1&&d[0]?.kind==='normal'&&d[0].weight===0&&d[0].id===1&&d[0].count===1;

export function rewardProjection({gameVersion,buildId,revision,datasetId,maps,stages,rewards},calculate){
 if(!name(gameVersion)||!name(buildId)||!name(revision)||!Array.isArray(maps)||!Array.isArray(stages)||!rewards)throw Error('報酬データの版を確認できません。');
 const mapIndex=new Map(maps.filter(x=>safeMap(x.key)).map(row=>[row.key,row]));
 const usedMaps={},usedItems={},out=[];
 for(const s of stages){
  const map=mapIndex.get(s.map);
  if(!map||!integer(s.index)||s.missing||s.webMissing)continue;
  const dropRows=Array.isArray(s.drops)?s.drops:[];
  const rows=[];
  function add(item,kind,condition=null,alternative=null,limit=null){
   if(!integer(item?.id))return;
   if(!owns(usedItems,item.id))usedItems[item.id]=name(rewards[item.id]?.name)||'報酬 '+item.id;
   rows.push([item.id,integer(item.count)&&item.count>0?item.count:null,kind,condition,alternative,limit]);
  }
  if(dropRows.length&&!radarOnly(s,dropRows)){
   const odds=calculate(s,map);
   for(const [i,d] of dropRows.entries()){
    const exact=odds?.[i],item=owns(rewards,d.id)?rewards[d.id]:null;
    const limited=item?.evolution===true||(integer(item?.unit)&&d.id>=1000&&d.id<1100);
    const c=rate(exact?.chance??d.chance),alt=rate(exact?.repeatChance);
    // 既存詳細と同じ条件。重み・比較値・未検証のモードは確率に置き換えない。
    const limit=['first','owned','crown','shared'].includes(exact?.limit)?exact.limit:limited?'owned':null;
    add(d,'drop',c,alt,limit);
   }
  }
  for(const d of s.scoreRewards??[])if(integer(d.score))add(d,'score',d.score);
  for(const d of s.clearRewards??[])if(integer(d.clear)&&d.clear>0)add(d,'clear',d.clear,null,s.abyss===true?'owned':null);
  if(rows.length){usedMaps[s.map]=name(map.name)||s.map;out.push([s.map,s.index,name(s.name)||s.map+'-'+s.index,rows]);}
 }
 return {schemaVersion:1,gameVersion,buildId,revision,...(datasetId?{datasetId}:{}),maps:usedMaps,items:usedItems,stages:out};
}

export const rewardKind={drop:'ドロップ',score:'採点',clear:'クリア回数'};
const limits={first:'初回のみ',owned:'1回のみ',crown:'冠ごとに1回',shared:'全冠で1回'};
const decimals=new Intl.NumberFormat('ja-JP',{maximumFractionDigits:5});
const p=n=>n===100?'確定':n>0&&Number(decimals.format(n))===0?'0%超':n<100&&decimals.format(n)==='100'?'100%未満':decimals.format(n)+'%';
export function conditionText(kind,value,alternative,limit){
 if(kind==='score')return decimals.format(value)+'点以上';
 if(kind==='clear')return (value===1?'初回クリア':decimals.format(value)+'回クリア')+(limit==='owned'?'（1回のみ）':'');
 let label=value===null?'確率未確認':p(value);
 if(alternative!==null&&alternative!==value)label='先頭報酬 未取得 '+label+' ／ 取得後 '+p(alternative);
 return label+(limits[limit]?'（'+limits[limit]+'）':'');
}
const norm=v=>String(v??'').normalize('NFKC').toLocaleLowerCase('ja').replace(/\s+/g,' ');
// Interpret only explicit digit tokens as reward IDs and stage-shaped tokens as
// full IDs. In particular, the Japanese long-vowel mark stays part of names.
function rewardQuery(query){
 const terms=[],stageIds=[],itemIds=[];
 const rest=norm(query).trim().replace(/(^| )報酬(?: *: *| *)([0-9]+)(?= |$)/g,(_,space,id)=>{
  itemIds.push(Number(id));return space;
 });
 for(const term of rest.split(' ').filter(Boolean)){
  const id=term.replace(/[‐‑‒–—―−]/g,'-');
  if(/^[a-z]+(?:[0-9]+|-[a-z]+)(?:-[a-z0-9]+)*-[0-9]+$/.test(id))stageIds.push(id);
  else terms.push(term);
 }
 return {terms,stageIds,itemIds};
}
export function searchRows(index){
 if(index?.schemaVersion!==1||!name(index.gameVersion)||!name(index.revision)||!name(index.buildId)||!Array.isArray(index.stages))throw Error('報酬一覧の形式を確認できません。');
 return index.stages.flatMap(([map,stage,title,rows])=>{
  const target='/pages/stage-detail/?'+new URLSearchParams({map,stage:String(stage)});
  return rows.map(([id,count,kind,condition,alternative,limit])=>{
   const item=index.items[id],mapName=index.maps[map],stageId=norm(map+'-'+stage);
   return {id,count,kind,condition:conditionText(kind,condition,alternative,limit),item,mapName,stageName:title,stageId,target,
    search:norm([item,'報酬 '+id,mapName,map,map+'-'+stage,title].join(' '))};
  });
 });
}
export function filterRewards(rows,query,kind,offset=0,limit=40){
 const {terms,stageIds,itemIds}=rewardQuery(query);let count=0;const result=[];
 for(const row of rows)if((!kind||row.kind===kind)&&itemIds.every(id=>row.id===id)&&stageIds.every(id=>row.stageId===id)&&terms.every(term=>row.search.includes(term))){
  if(count>=offset&&result.length<limit)result.push(row);++count;
 }
 return {rows:result,count};
}
