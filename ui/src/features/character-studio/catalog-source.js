import {decodeImage} from '../asset-studio/index.js';
import {validateCatalogSource,motionLabels} from './catalog-reference.js';
import {catalogChoices,filterChoices,catalogMotions,selectMotion,prepareMaterials,changedSource} from './catalog-data.js';

export function mountCatalogSource(root,{assets,onStatus=()=>{}}){
  const style=document.createElement('link');
  style.rel='stylesheet';style.href=new URL('./catalog-source.css',import.meta.url).href;
  document.head.append(style);
  root.innerHTML=`<details>
    <summary>既存キャラの素材</summary>
    <div class="catalog-content">
      <section data-cat="reference" hidden>
        <b>参照元</b> <span data-cat="origin"></span>
        <p class="studio-note">既存の素材とその編集は端末の下書き用です。キャラパックへの書き出しには自作素材へ置き換えてください。PNGは保存しません。</p>
        <button type="button" data-cat="restore">参照素材を補う</button>
      </section>
      <div class="studio-toolbar">
        <label>対象<select data-cat="kind"><option value="unit">味方</option><option value="enemy">敵</option></select></label>
        <button type="button" data-cat="reload">一覧を更新</button>
      </div>
      <label>名前・ID<input type="search" data-cat="query" maxlength="80" autocomplete="off"></label>
      <label>キャラ<select data-cat="character"></select></label>
      <label data-cat="forms">形態<select data-cat="form"></select></label>
      <p class="studio-note" data-cat="selected"></p>
      <button type="button" data-cat="inspect" disabled>素材を確認</button>
      <label data-cat="motions" hidden>動き<select data-cat="motion"></select></label>
      <div data-cat="result" hidden>
        <p data-cat="files"></p>
        <p class="studio-note" data-cat="note"></p>
        <button type="button" data-cat="apply" class="is-primary">編集中の素材に反映</button>
      </div>
      <p class="studio-status" role="status" data-cat="status"></p>
      <button type="button" data-cat="cancel" hidden>キャンセル</button>
    </div>
  </details>`;
  const el=key=>root.querySelector('[data-cat="'+key+'"]');
  const details=root.querySelector('details'),kind=el('kind'),character=el('character'),form=el('form'),motion=el('motion');
  let catalog,manifest,source,active,prepared,absent=[];
  const entry=()=>catalog?.entries.find(item=>String(item.id)===character.value);
  const versionText=value=>value.region.toUpperCase()+' '+value.version+'・'+value.revision.slice(0,7);
  const identity=value=>(value.kind==='unit'?'味方 '+value.id+' 第'+(value.form+1)+'形態':'敵 '+value.id)+'・'+motionLabels[value.motion];
  function status(text,error=false){
    el('status').dataset.error=String(error);el('status').textContent=text;
  }
  function controls(){
    el('inspect').disabled=!!active||!entry();
    el('reload').disabled=!!active;
    el('restore').disabled=!!active;
    el('result').hidden=!prepared;
    el('result').setAttribute('aria-busy',String(!!active));
    el('cancel').hidden=!active&&!prepared;
    el('motions').hidden=!manifest;
  }
  function cancel(message='編集を続けたため、素材の確認を中止しました。'){
    active?.abort();
    if(active||prepared)status(message);
    active=prepared=undefined;
    controls();
  }
  async function run(task){
    cancel('');
    const operation=new AbortController(),signal=operation.signal;
    active=operation;controls();
    try{await task(signal);}
    catch(error){
      if(!signal.aborted)status(error instanceof TypeError?
        '読み込めませんでした。一覧を更新するか、手元の素材を開いてください。':error.message,true);
    }finally{
      if(active===operation){active=undefined;controls();}
    }
  }
  function reference(){
    el('reference').hidden=!source;
    if(!source)return;
    el('origin').textContent=[identity(source),versionText(source),source.types.join('・')].join('\n');
    el('origin').title=source.buildId+' '+source.revision;
    const texts=assets.getValue();
    el('restore').hidden=!source.types.some(type=>type==='png'?!assets.hasImage():!texts[type]);
  }
  function changed(meta){
    cancel('');
    if(meta?.source)absent=[];
    source=changedSource(source,meta);
    // 参照だけで届いた未入力の形式に自分で書き始めた場合は、自作ファイルとして残す。
    if(source&&absent.length){
      const texts=assets.getValue();
      const replaced=absent.filter(type=>texts[type]);
      if(replaced.length)source=changedSource(source,{replaced});
    }
    reference();
  }
  function reset(value,texts=assets.getValue()){
    cancel('');details.open=false;
    catalog=manifest=undefined;source=value?validateCatalogSource(value):undefined;
    absent=source?.types.filter(type=>type!=='png'&&!texts?.[type])??[];
    kind.value=source?.kind??'unit';
    el('query').value=source?String(source.id):'';
    character.replaceChildren();form.replaceChildren();motion.replaceChildren();
    el('selected').textContent='';status('');controls();reference();
  }
  function selection(){
    cancel('');manifest=undefined;status('');
    const item=entry(),identity=item?.forms.find(row=>String(row.index)===form.value);
    el('selected').textContent=identity?(item.id+' '+identity.name+'／'+versionText(catalog)):'';
    controls();
  }
  function forms(){
    const item=entry();
    const query=el('query').value.normalize('NFKC').trim().toLowerCase();
    form.replaceChildren(...(item?.forms??[]).map(({index,name})=>new Option('第'+(index+1)+'形態　'+name,index)));
    const hit=item?.forms.find(row=>row.name.normalize('NFKC').toLowerCase().includes(query));
    if(query&&hit)form.value=String(hit.index);
    else if(item&&source?.kind===kind.value&&source.id===item.id&&item.forms.some(row=>row.index===source.form))
      form.value=String(source.form);
    el('forms').hidden=kind.value==='enemy'||!item;
    selection();
  }
  function filter(){
    if(!catalog)return;
    const items=filterChoices(catalog.entries,el('query').value);
    character.replaceChildren(...items.map(({id,name})=>new Option(String(id).padStart(3,'0')+' '+name,id)));
    const key=el('query').value.normalize('NFKC').trim();
    if(/^\d+$/.test(key)&&items.some(item=>item.id===Number(key)))character.value=String(Number(key));
    character.disabled=!items.length;
    forms();
    if(!items.length)status(catalog.entries.length?'該当なし。名前・IDを変えてください。':'この種類の素材はありません。');
  }
  function reload(){
    catalog=undefined;character.replaceChildren();character.disabled=true;forms();
    run(async signal=>{
      status('導入済みの一覧を確認中…');
      const next=await catalogChoices(kind.value,signal);
      if(signal.aborted)return;
      catalog=next;active=undefined;filter();
    });
  }
  async function prepare(next,signal,restore){
    const result=await prepareMaterials(next,{signal,decodeImage,restore,progress:text=>{
      if(!signal.aborted)status(text);
    }});
    if(signal.aborted)return;
    prepared=result;
    el('files').textContent=[identity(next),result.loaded.map(file=>'.'+file).join('・'),
      result.parts+'部位・'+result.cuts+'分割'].join('\n');
    el('note').textContent=restore?'不足分だけを補います。編集済みのテキストは残ります。':
      '名前・能力値はそのまま、素材一式を入れ替えます。'+(source?'':'既存素材とその編集は端末内のみ。PNGは保存しません。');
    status(result.missingImage?'PNGは未導入です。画像なしで反映できます。':
      next.motion==='static'?'静止画のため .maanim は読み込みません。':'確認しました。まだ反映していません。');
  }
  function inspect(restore=false){
    manifest=undefined;
    const item=entry();
    if(!restore&&!item)return;
    const target=restore?source:{...catalog,id:item.id,form:Number(form.value)};
    run(async signal=>{
      status('版・形態・動きを確認中…');
      const result=await catalogMotions(target,signal);
      if(signal.aborted)return;
      if(restore){
        selectMotion(result,source.motion);
        return prepare(source,signal,{texts:assets.getValue(),hasImage:assets.hasImage()});
      }
      manifest=result;
      motion.replaceChildren(...result.motions.filter(key=>['00','01','02','03','static'].includes(key)).map(key=>new Option(motionLabels[key],key)));
      if(result.motions.includes('02'))motion.value='02';
      if(!motion.value)throw Error('移動・待機・攻撃・KBの素材がありません。');
      controls();
      return prepare(selectMotion(manifest,motion.value),signal);
    });
  }
  function apply(){
    if(!prepared||active)return;
    const candidate=prepared;
    try{
      if(!assets.applyCatalog(candidate)){status('置換を中止しました。編集中の素材を残しました。');return;}
      cancel('');
      const message='素材を反映しました。名前・能力値は変更していません。';
      status(message);onStatus(message);
      details.querySelector('summary').focus({preventScroll:true});
    }catch(error){status(error.message,true);}
  }
  details.addEventListener('toggle',()=>{
    if(!details.open)cancel('閉じたため確認を中止しました。');
    else if(!catalog&&!active)reload();
  });
  root.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&(prepared||active)){
      event.stopPropagation();event.preventDefault();cancel('確認を中止しました。');el('query').focus();
    }
  });
  for(const button of document.querySelectorAll('[data-catalog-open]')){
    button.addEventListener('click',()=>queueMicrotask(()=>{
      details.open=true;el('query').focus();el('query').select();
    }));
  }
  kind.addEventListener('change',()=>{el('query').value='';reload();});
  el('reload').addEventListener('click',reload);
  el('query').addEventListener('input',event=>{if(!event.isComposing)filter();});
  el('query').addEventListener('compositionend',filter);
  character.addEventListener('change',forms);form.addEventListener('change',selection);
  el('inspect').addEventListener('click',()=>inspect());
  el('restore').addEventListener('click',()=>inspect(true));
  motion.addEventListener('change',()=>run(signal=>prepare(selectMotion(manifest,motion.value),signal)));
  el('apply').addEventListener('click',apply);
  el('cancel').addEventListener('click',()=>{cancel('確認を中止しました。');el('query').focus();});
  return {reset,changed,cancel,metadata:()=>source?{catalogSource:source}:{}};
}
