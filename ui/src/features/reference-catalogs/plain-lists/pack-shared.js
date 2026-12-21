import {makePreviewLoader} from './preview-view.js';
const jpy=new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0});
export async function openPackList(container,{mount,PACKS,PACK_OFFICIAL_INFO,platform,site,officialInfoHref,sourceHref,unitDetailHref}){
  const doc=container.ownerDocument;
  const params=new URLSearchParams(doc.defaultView.location.search);
  const picked=PACKS.rows.find(row=>row.id===params.get('pack'));
  function el(tag,text,parent){const item=doc.createElement(tag);if(text!=null)item.textContent=text;parent?.append(item);return item;}
  function link(text,href,parent){
    if(!href)return;
    const item=el('a',text,parent);item.href=href;
  }
  function archive(element,rows){
    const list=el('ul',null,element);list.className='reference-pack-archive';
    for(const row of rows){
      const item=el('li',null,list);item.id='pack-'+row.id;
      el('strong',row.label,item);
      if(row.contents.length)el('p',row.contents.join('、'),item);
      if(row.priceYen)el('small','公表価格：'+jpy.format(row.priceYen),item);
      for(const unit of row.units)link(unit.name,unitDetailHref(unit),item);
      link('公式案内',officialInfoHref(row,platform),item);
      link(platform==='desktop'?'KBCで資料を見る':'公式発表',sourceHref(row,platform),item);
    }
  }
  if(picked){
    container.classList.add('reference-list');
    container.replaceChildren();
    el('h1','課金パック一覧',container);
    link('すべてのパックを表示','/pages/shop-packs/',container);
    archive(container,[picked]);
    return;
  }
  const labels=new Map(PACKS.rows.flatMap(row=>{
    const href=row.official&&PACK_OFFICIAL_INFO[row.official];
    return typeof href==='string'&&href.includes('/purchase/android/')?[[href.split('/').pop().replace(/\.html$/,''),row.label]]:[];
  }));
  container.dataset.plainCatalog='packs';
  const load=async()=>{
    const response=await fetch(new URL('./packs.json',import.meta.url),{redirect:'error',headers:{Accept:'application/json'}});
    if(!response.ok)throw new Error('パック一覧を読み込めませんでした。');
    const document=await response.json();
    // In Wry only the pinned list of confirmed KBC documents can be opened.
    const docs=await fetch(new URL('./pack-docs.txt',import.meta.url),{redirect:'error'});
    document.approvedDocs=docs.ok?(await docs.text()).trim().split(/\s+/):[];
    return document;
  };
  const loadUnitNames=async()=>{
    const response=await fetch(new URL('./unit-names.json',import.meta.url),{redirect:'error'});
    return response.ok?response.json():null;
  };
  const previewImage=makePreviewLoader('packs','desktop',async()=>{
  const response=await fetch(new URL('./packs-previews.json',import.meta.url),{redirect:'error'});
  if(!response.ok)return null;
  return response.json();
});
  return mount(container,{load,loadUnitNames,previewImage,site,packLabel:key=>labels.get(key),packArchives:element=>archive(element,PACKS.rows)});
}
