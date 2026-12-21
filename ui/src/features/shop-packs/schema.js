import {PACKS,PACKS_PATH,PACK_ORIGIN,PACK_OFFICIAL_INFO,PACK_ANNOUNCEMENTS} from './data.js';
export const KIND=Object.freeze({unit:'キャラ付き',seasonal:'記念・期間限定',rank:'ランク',progress:'進行・初心者',ticket:'チケット'});
export const STATUS=Object.freeze({archive:'販売履歴',unknown:'販売状況未確認'});
const safeSlug=/^[a-z0-9]+(?:-[a-z0-9]+){0,12}$/;
const known=(map,key)=>typeof key==='string'&&Object.hasOwn(map,key);
const text=(v,max=240)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const jst=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/;
const isJst=v=>typeof v==='string'&&jst.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)+9*3600000).toISOString().slice(0,16)===v.slice(0,16);
const dateOnly=/^\d{4}-\d{2}-\d{2}$/;
export function assertPacks(document){
  if(document?.schemaVersion!==1||document.region!=='jp'||!text(document.release,80)||!Array.isArray(document.rows)||document.rows.length>2000)throw TypeError('パックデータの版を確認できません。');
  const ids=new Set();
  for(const row of document.rows){
    if(!row||typeof row.id!=='string'||!safeSlug.test(row.id)||ids.has(row.id)||!text(row.label)
      ||!known(KIND,row.kind)||!known(STATUS,row.availability)||('official' in row&&!known(PACK_OFFICIAL_INFO,row.official))
      ||('source' in row&&!known(PACK_ANNOUNCEMENTS,row.source))||(!row.official&&!row.source)
      ||!Array.isArray(row.units)||row.units.length>20||!Array.isArray(row.contents)||row.contents.length>30||row.contents.some(item=>!text(item))
      ||('platform' in row&&!text(row.platform,60))||('condition' in row&&!text(row.condition))
      ||('reported' in row&&(!dateOnly.test(row.reported)||!isJst(row.reported+'T00:00:00+09:00')))
      ||row.availability==='archive'&&(!row.source||!row.reported)
      ||row.period!=null&&(!Array.isArray(row.period)||row.period.length!==2||row.period.some(p=>!isJst(p))||Date.parse(row.period[0])>Date.parse(row.period[1]))
      ||row.priceYen!=null&&(!Number.isSafeInteger(row.priceYen)||row.priceYen<1||row.priceYen>1e6)||'url' in row||'href' in row)throw TypeError('不正なパック記録: '+String(row?.id));
    const units=new Set();
    for(const unit of row.units){
      if(!Number.isSafeInteger(unit?.id)||unit.id<0||unit.id>99999||!text(unit.name)||units.has(unit.id))throw TypeError('不正なキャラ照合: '+row.id);
      units.add(unit.id);
    }
    ids.add(row.id);
  }
  return document;
}
assertPacks(PACKS);

export function catalogPath(row){
  if(!row||typeof row.id!=='string'||!safeSlug.test(row.id))return null;
  return PACKS_PATH+'?'+new URLSearchParams({pack:row.id});
}
export function officialInfoHref(row,platform='web'){
  if(!known(PACK_OFFICIAL_INFO,row?.official))return null;
  return (platform==='desktop'?PACK_ORIGIN:'')+PACK_OFFICIAL_INFO[row.official];
}
export function sourceHref(row,platform='web'){
  // The corporate press site is not within the existing proxy allowlist.
  // The desktop opens the KBC detail in its default browser instead of
  // broadening Wry navigation to an arbitrary publisher or payment page.
  if(!known(PACK_ANNOUNCEMENTS,row?.source))return null;
  return platform==='desktop'?PACK_ORIGIN+catalogPath(row):PACK_ANNOUNCEMENTS[row.source];
}
export function unitDetailHref(unit,form='f'){
  if(!Number.isSafeInteger(unit?.id)||unit.id<0||unit.id>99999||form!=='f')return null;
  return '/pages/unit-detail/?'+new URLSearchParams({id:unit.id,form});
}
export function matchingAcquisition(unit,database=null,catalog=PACKS){
  if(!unit||!Number.isSafeInteger(unit.id)||typeof unit.forms?.[0]?.name!=='string')return [];
  // Creator/custom unit IDs are not a positive identity match. Known DB
  // versions can independently record acquisition; name + ID is minimum.
  if(unit.custom||unit.isSpirit||unit.source==='custom'||database?.region&&database.region!=='jp')return [];
  return catalog.rows.filter(row=>row.units.some(match=>match.id===unit.id&&match.name===unit.forms[0].name));
}
function normalized(s){return String(s).normalize('NFKC').toLocaleLowerCase('ja').trim();}
export function filterPacks(document,filter={}){
  const terms=normalized(filter.query??'').split(/\s+/).filter(Boolean).slice(0,16);
  return document.rows.filter(row=>{
    if(filter.kind&&row.kind!==filter.kind||filter.status&&row.availability!==filter.status||filter.unitOnly&&row.units.length===0)return false;
    if(filter.pack&&row.id!==filter.pack)return false;
    const hay=normalized([row.label,KIND[row.kind],STATUS[row.availability],row.condition??'',row.platform??'',row.reported??'',
      ...row.contents,...row.units.flatMap(unit=>[unit.name,String(unit.id)])].join(' '));
    return terms.every(term=>hay.includes(term));
  });
}
export function parsePackFilters(params,catalog=PACKS){
  return {query:(params.get('q')??'').slice(0,120),kind:known(KIND,params.get('kind'))?params.get('kind'):'',status:known(STATUS,params.get('status'))?params.get('status'):'',
    unitOnly:params.get('character')==='1',pack:catalog.rows.some(row=>row.id===params.get('pack'))?params.get('pack'):''};
}
