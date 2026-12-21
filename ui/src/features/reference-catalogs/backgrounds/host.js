import {mount} from './view.js';
import {backgroundAssetUrl,loadBackgroundCatalog} from './data.js';
const container=document.querySelector('[data-background-kind]');
if(container)void (async()=>{
  try{
    const cat=await loadBackgroundCatalog(container.dataset.backgroundKind);
    const version=document.querySelector('[data-reference-background-version]');
    if(version)version.textContent='JP v'+cat.gameVersion+'（導入済みデータ）';
    if(!cat.rows.length){container.textContent='この版に背景情報は収録されていません。';return;}
    container.removeAttribute('role');
    mount(container,{kind:cat.kind,rows:cat.rows,assetUrl:path=>backgroundAssetUrl(cat,path)});
  }catch(error){container.textContent=error instanceof Error?error.message:'背景一覧を読み込めませんでした。';}
})();
