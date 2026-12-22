// JP 16.1.1 itemPack.tsv snapshot f76704c1beff33d598b671afa58ff5ac3cc70841.
// The test derives these rows from the exact approved products, unit names,
// and document allowlist. #479 and #558 retain their dated archive links.
export const unitPackLinks=Object.freeze({
  567:Object.freeze([28,'チビクロプスネコタマゴ']),
  608:Object.freeze([35,'ネコウエハース']),
  735:Object.freeze([77,'ネコ校長']),
  784:Object.freeze([88,'チョコサプネコC']),
  866:Object.freeze([92,'パックマン']),
  890:Object.freeze([93,'チョコボックスネコ']),
});

export function packSkuForUnit(unit,database){
  if(database?.region!=='jp'||!Number.isSafeInteger(unit?.id)||unit.custom||unit.isSpirit||
     unit.source==='custom'||unit.kind==='custom'||unit.kind==='spirit')return null;
  const form=unit.forms?.[0],entry=unitPackLinks[unit.id];
  return entry&&form?.index===0&&entry[1]===form.name?entry[0]:null;
}

export function requestedPackSku(params){
  const values=params.getAll('sku');
  const raw=values[0];
  return !params.has('pack')&&values.length===1&&/^(?:0|[1-9][0-9]{0,8})$/.test(raw)
    ?Number(raw):null;
}
