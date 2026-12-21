import {isBackgroundPath} from './model.js';

export const sameBackgroundVersion=(a,b)=>['gameVersion','revision','buildId'].every(k=>typeof a?.[k]==='string'&&a[k]===b?.[k]);
export async function loadBackgroundCatalog(kind,request=fetch){
  if(!['map','stage'].includes(kind))throw Error('背景一覧の種類を確認できません。');
  const response=await request('/api/reference-backgrounds?'+new URLSearchParams({kind}),{redirect:'error'});
  if(!response.ok)throw Error('背景一覧を読み込めませんでした。データ管理で統合データを確認してください。');
  const value=await response.json();
  if(value?.schemaVersion!==1||value.kind!==kind||value.region!=='jp'||!Array.isArray(value.rows)
    ||!sameBackgroundVersion(value,value)||!/^\d+\.\d+\.\d+$/.test(value.gameVersion))throw Error('背景一覧のデータ版を確認できません。');
  return value;
}
export function backgroundAssetUrl(catalog,path){
  if(!isBackgroundPath(path)||!sameBackgroundVersion(catalog,catalog))throw Error('元画像の版を確認できません。');
  return '/api/asset/'+path.split('/').map(encodeURIComponent).join('/')+'?'+new URLSearchParams({
    localBuild:catalog.buildId,localRevision:catalog.revision,
  });
}
