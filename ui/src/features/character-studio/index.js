import {mountStudioFiles} from '../../shared/ui/studio-files.js';
import {escapeHtml,formatNumber,formatTime} from '../../shared/game/database-view.js';
import {attackDetails} from '../units/sheet.js';
import {mountAssetStudio,validateAssetTexts} from '../asset-studio/index.js';
import {readLocalFiles,parseAssetText,createAssetProject} from '../asset-studio/project.js';
import {studioPackLimit} from '/studio-pack-format.js';
import {encodeCharacterPack,decodeCharacterPack} from './creator-package.js';
import {motionSlots,cleanMotionFiles,nativeMotionSelection,validateNativeIdentity,nativeMotionText,nativeModelText,nativeCutText} from './motion-slots.js';
import {basicCatTemplate,basicCatMotionLength} from './native-template.js';
import {mountCreatorAtlas,decodeAtlasPng,parseAtlasText} from './atlas.js';
import {mountCreatorRig} from './rig.js';
import {definitionsFor,defaultsFor,checkedTraits} from './traits.js';
import {nativeCsvRows,readNativeStats,exportNativeStats,nativeCsvLimit} from './native-stats.js';
import {createCharacter,validateCharacter,analyzeCharacter,fields,hitFields,sideName} from './model.js';
import {createCharacterAnalysis} from './analysis.js';
import {mountCatalogSource} from './catalog-source.js';

const byId=id=>document.getElementById('character-'+id);
const form=byId('editor'),field=key=>form.elements.namedItem(key);
const tabs=[...document.querySelectorAll('.character-tabs [role=tab]')];
const rows=byId('hits'),hitIndex=byId('hit-index'),useLength=byId('use-length');
let side,analysis,lastValid,assetTexts,assetTimer,visualTimer;
let png=null,projectEpoch=0,openEpoch=0,traits={},nativeSource=null,nativeAvailable=null;
let atlas,rig,motionFiles={},nativeTemplate,traitCategory='all';
const currentTab=()=>tabs.find(tab=>tab.getAttribute('aria-selected')==='true')?.id;
const isVisual=()=>['tab-atlas','tab-rig'].includes(currentTab());

function status(message,error=false){
  byId('status').dataset.error=String(error);
  byId('status').textContent=message;
}

function updateLength(){
  const end=assets.getMaxFrame();
  const hasMotion=assetTexts?.maanim?.trim()&&end!=null;
  byId('asset-length').textContent=hasMotion?'素材 '+(end+1)+'F':'';
  useLength.disabled=!hasMotion||end+1>fields.animationLength[2];
}

const assets=mountAssetStudio(byId('asset-editor'),{
  onStatus:status,localIO:false,
  canExport:type=>!catalog.metadata().catalogSource?.types.includes(type),
  onChange:(value,meta)=>{
    ++openEpoch;
    catalog.changed(meta);
    if(meta?.source){
      const selected=motionSlots.find(slot=>slot.slot===meta.source.motion);
      motionFiles=selected&&value.maanim?{[selected.key]:value.maanim}:{};
      assetTexts={...value,maanim:motionFiles.attack??''};
      clearTimeout(visualTimer);
      visualTimer=setTimeout(syncAssets,0);
    }else{
      try{motionFiles=cleanMotionFiles({...motionFiles,attack:value.maanim});}
      catch(error){
        status(error.message,true);clearTimeout(visualTimer);
        visualTimer=setTimeout(syncAssets,0);return;
      }
      assetTexts=value;
    }
    if(meta?.replaced?.includes('png')){
      const image=assets.getImage();
      png=image?{fileName:meta.localPng?.name??'',image,width:image.naturalWidth,height:image.naturalHeight}:null;
      const token=++projectEpoch;
      if(meta.localPng)decodeAtlasPng(meta.localPng).then(next=>{
        if(token===projectEpoch){
          png={...next,image};
          if(isVisual())refreshVisual();
        }
      }).catch(error=>status(error.message,true));
    }
    if(isVisual())refreshVisual();
    files.dirty();
    clearTimeout(assetTimer);
    // テキスト入力中は毎回モデル全体を解析せず、最後の変更をまとめて反映する。
    assetTimer=setTimeout(()=>{assetTimer=undefined;updateLength();refresh();},180);
  },
});
assets.setVisible(false);
const catalog=mountCatalogSource(document.querySelector('[data-catalog-source]'),{assets,onStatus:status});
const validate=value=>validateCharacter(value,validateAssetTexts);
const files=mountStudioFiles(byId('files'),{
  kind:'character',read,write:load,validate,onStatus:status,onNew:reset,jsonActions:false,
});

function getProject(){
  return {png,imgcutText:assetTexts?.imgcut??'',modelText:assetTexts?.mamodel??'',
    motionFiles:{...motionFiles}};
}
function refreshVisual(){
  if(currentTab()==='tab-atlas')atlas?.refresh?.();
  if(currentTab()==='tab-rig')rig?.refresh?.();
}
function syncAssets(){
  clearTimeout(visualTimer);visualTimer=undefined;
  assets.setValue(assetTexts,png?.image??null);
  updateLength();
}
function updateProject(patch,meta={}){
  try{
    const nextMotion=patch.motionFiles?cleanMotionFiles(patch.motionFiles):motionFiles;
    const all=validateAssetTexts({
      imgcut:patch.imgcutText??assetTexts?.imgcut??'',
      mamodel:patch.modelText??assetTexts?.mamodel??'',
      maanim:nextMotion.attack??'',
    });
    ++openEpoch;motionFiles=nextMotion;assetTexts=all;files.dirty();
    const imported=meta.fileNames?.imgcut?.replace(/\.imgcut$/,'')??patch.png?.fileName?.replace(/\.png$/,'');
    if(imported){try{byId('asset-stem').value=validateNativeIdentity(side,imported);}catch{/* 自作ファイルの名前をIDと解釈しない。 */}}
    if(Object.hasOwn(patch,'png')){
      png=patch.png;
      const current=png,epoch=++projectEpoch;
      if(png?.sourceUrl&&!png.image){
        const image=new Image();
        image.src=png.sourceUrl;
        image.decode().then(()=>{
          if(epoch===projectEpoch&&png===current){png={...current,image};syncAssets();refresh();}
        }).catch(()=>{if(epoch===projectEpoch)status('PNGを読み込めませんでした。',true);});
      }
    }
    if(meta.replaced){syncAssets();catalog.changed(meta);}
    else{
      clearTimeout(visualTimer);
      visualTimer=setTimeout(()=>{syncAssets();catalog.changed();},150);
    }
    return true;
  }catch(error){status(error.message,true);return false;}
}

function showTab(tab){
  for(const button of tabs){
    const active=button===tab;
    button.setAttribute('aria-selected',String(active));
    button.tabIndex=active?0:-1;
    document.getElementById(button.getAttribute('aria-controls')).hidden=!active;
  }
  const editing=tab.id==='tab-assets';
  const performance=['tab-stats','tab-analysis'].includes(tab.id);
  byId('layout').hidden=!performance;
  form.hidden=!performance;
  byId('stats-tools').hidden=tab.id!=='tab-stats';
  byId('analysis-tools').hidden=tab.id!=='tab-analysis';
  const section=performance?byId('performance-tools'):document.getElementById(tab.getAttribute('aria-controls'));
  const filesDock=section?.querySelector('[data-creator-file-dock]')??byId('transfer-home');
  if(!filesDock.contains(byId('transfer')))filesDock.append(byId('transfer'));
  if(tab.id!=='tab-rig')rig?.suspend?.();
  if(tab.id!=='tab-atlas')atlas?.suspend?.();
  if(visualTimer&&(performance||editing))syncAssets();
  assets.setVisible(editing);
  refreshVisual();
  if(editing)updateLength();
  else if(assetTimer){
    clearTimeout(assetTimer);assetTimer=undefined;
    refresh();
  }
  analysis?.setVisible(tab.id==='tab-analysis');
  if(performance)refresh();
}
tabs.forEach((tab,index)=>{
  tab.addEventListener('click',()=>showTab(tab));
  tab.addEventListener('keydown',event=>{
    const target={ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,
      Home:0,End:tabs.length-1}[event.key];
    if(target==null)return;
    event.preventDefault();
    tabs[target].focus();
    showTab(tabs[target]);
  });
});

function numberInput(name,value,[label,min,max],prefix=''){
  const input=document.createElement('input');
  input.type='number';input.name=name;input.min=min;input.max=max;input.step=1;input.required=true;
  input.setAttribute('aria-label',prefix+label);
  input.value=value;
  return input;
}

function selectHit(index){
  if(!rows.children[index])return;
  hitIndex.selectedIndex=index;
  Array.from(rows.children).forEach((row,i)=>row.hidden=i!==index);
}
// 右欄に選択中の段だけを出す。非表示の段も同じフォーム内に残して入力値を保つ。
hitIndex.addEventListener('input',event=>{
  event.stopPropagation();
  selectHit(hitIndex.selectedIndex);
});
function appendHit(hit){
  const i=rows.children.length,row=document.createElement('fieldset');
  const title='第'+(i+1)+'段';
  row.setAttribute('aria-label',title+'の攻撃設定');
  hitIndex.add(new Option(title,String(i)));
  for(const [key,spec] of Object.entries(hitFields)){
    const label=document.createElement('label');
    label.append(spec[0],numberInput('attacks.'+i+'.'+key,hit[key],spec,(i+1)+'段目の'));
    row.append(label);
  }
  const proc=document.createElement('label'),enabled=document.createElement('input');
  enabled.type='checkbox';enabled.name='attacks.'+i+'.ability';
  enabled.checked=hit.ability!==false;enabled.setAttribute('aria-label',title+'で特性を発動');
  proc.append('特性の発動',enabled);row.append(proc);
  rows.append(row);
  selectHit(i);
}

function reset(){
  clearTimeout(assetTimer);assetTimer=undefined;
  clearTimeout(visualTimer);visualTimer=undefined;
  ++projectEpoch;++openEpoch;
  atlas?.suspend?.();rig?.suspend?.();
  png=null;traits={};motionFiles={};nativeAvailable=nativeSource=null;nativeTemplate=undefined;
  byId('pack-csv').disabled=true;byId('pack-csv').checked=false;
  byId('csv-status').textContent='';byId('csv-row').replaceChildren();
  byId('csv-row').disabled=byId('csv-apply').disabled=byId('csv-export').disabled=true;
  byId('native').open=false;
  byId('trait-search').value='';
  traitCategory='all';byId('transfer-home').append(byId('transfer'));
  analysis?.dispose();analysis=undefined;
  side=lastValid=assetTexts=undefined;
  atlas?.refresh?.({reset:true});
  catalog.reset();
  assets.setVisible(false);assets.setValue(null);
  byId('kind').hidden=true;
  byId('start').hidden=false;
  byId('workbench').hidden=true;
  document.querySelector('[data-character-edit]').hidden=true;
  byId('validation').textContent='';
  byId('start').querySelector('button').focus();
}

function load(draft,localPng=null,csv=null){
  reset();
  side=draft.side;
  byId('kind').textContent=sideName[side];
  byId('kind').hidden=false;
  byId('start').hidden=true;
  byId('workbench').hidden=false;
  document.querySelector('[data-character-edit]').hidden=false;
  for(const key of ['name','description'])field(key).value=draft[key];
  field('area').value=draft.area?'area':'single';
  byId('numbers').replaceChildren();
  byId('timing').replaceChildren();
  for(const [key,spec] of Object.entries(fields)){
    if(!Object.hasOwn(draft,key))continue;
    const label=document.createElement('label');
    label.append(spec[0],numberInput(key,draft[key],spec));
    byId(key==='intervalRaw'||key==='animationLength'?'timing':'numbers').append(label);
  }
  rows.replaceChildren();hitIndex.replaceChildren();
  draft.attacks.forEach(appendHit);
  selectHit(0);
  traits=checkedTraits(side,draft.traits);
  renderTraits();
  motionFiles=cleanMotionFiles(draft.motions,draft.assets?.maanim??'');
  assetTexts=validateAssetTexts({...draft.assets,maanim:motionFiles.attack??''});
  byId('asset-stem').value=draft.assetStem??(side==='ally'?'000_f':'000_e');
  byId('csv-cat').hidden=side!=='ally';
  png=localPng;
  assets.setValue(assetTexts,png?.image??null);
  catalog.reset(draft.catalogSource,assetTexts);
  nativeTemplate=draft.nativeTemplate;
  if(csv||nativeTemplate)attachNative(csv??basicCatTemplate(),{keepTemplate:true});
  byId('distance').value=draft.range;
  analysis=createCharacterAnalysis(byId('analysis'),assets,side==='enemy'?1:-1,selectHit,byId('analysis-tools'));
  showTab(tabs[0]);
  refresh();
  tabs[0].focus({preventScroll:true});
}

function read(){
  if(!side)throw new Error('味方または敵を選んでください。');
  const value={
    side,name:field('name').value,description:field('description').value,
    area:field('area').value==='area',assets:assetTexts,traits,motions:motionFiles,
    assetStem:byId('asset-stem').value.trim(),...(nativeTemplate?{nativeTemplate}:{}),...catalog.metadata(),
    attacks:Array.from(rows.children,(_,i)=>({
      ...Object.fromEntries(Object.keys(hitFields).map(key=>[key,field('attacks.'+i+'.'+key).valueAsNumber])),
      ability:field('attacks.'+i+'.ability').checked,
    })),
  };
  for(const key of Object.keys(fields)){
    if(field(key))value[key]=field(key).valueAsNumber;
  }
  return value;
}

function renderSummary(){
  if(!lastValid)return;
  const {draft,data}=lastValid;
  const time=frames=>formatTime(frames,byId('seconds').checked);
  byId('readout').textContent='攻撃力 '+formatNumber(data.total)+' ／ DPS '+formatNumber(data.dps)+' ／ '+time(data.cycle);
  const hits=attackDetails({
    foreswings:draft.attacks.map(hit=>hit.frame),
    hitRanges:draft.attacks.map(hit=>[hit.from,hit.to]),
  },{attacks:draft.attacks.map(hit=>hit.damage),attack:data.total},time,true);
  const table=entries=>'<table class="character-sheet"><tbody>'+entries.map(([label,value,key])=>
    '<tr><th scope="row">'+label+'</th><td'+(key?' class="character-important" data-stat="'+key+'"':'')+'>'+
    escapeHtml(value)+'</td></tr>').join('')+'</tbody></table>';
  const base=[
    ['体力',formatNumber(draft.hp),'hp'],['攻撃力',formatNumber(data.total),'total'],
    ['DPS',formatNumber(data.dps),'dps'],['KB',formatNumber(draft.knockbacks)],
    ['速度',formatNumber(draft.speed)],['感知射程',formatNumber(draft.range)],
    side==='ally'?['コスト',formatNumber(draft.cost)]:['お金',formatNumber(draft.drop)],
  ];
  const action=[
    ['攻撃対象',draft.area?'範囲':'単体'],['攻撃頻度',time(data.cycle),'cycle'],
    ['攻撃発生',time(draft.attacks[0].frame)],['攻撃後',time(data.backswing)],
    ['待機時間',time(data.wait)],['攻撃待機',time(Math.max(0,draft.intervalRaw*2-1))],
    side==='ally'?['再生産',time(draft.respawn)]:['モーション長',time(draft.animationLength)],
  ];
  byId('summary').innerHTML='<h3>'+escapeHtml(draft.name)+'</h3><div class="character-values">'+
    table(base)+table(action)+'</div><table class="character-sheet"><tbody><tr><th scope="col">攻撃の内訳</th></tr>'+
    '<tr><td class="character-long">'+hits+'</td></tr></tbody></table>'+
    (draft.description?'<p class="character-long">'+escapeHtml(draft.description)+'</p>':'');
}

function refresh(){
  if(!side)return;
  byId('add').disabled=rows.children.length>=3;
  byId('remove').disabled=rows.children.length<=1;
  for(const input of form.querySelectorAll('[aria-invalid]'))input.removeAttribute('aria-invalid');
  let draft;
  try{draft=validate(read());}
  catch(error){
    if(error.field){
      field(error.field)?.setAttribute('aria-invalid','true');
      if(error.field.startsWith('attacks.'))selectHit(Number(error.field.split('.')[1]));
    }
    byId('validation').textContent=error.message+(lastValid?' 直前の有効な設定を表示しています。':'');
    return;
  }
  byId('validation').textContent='';
  lastValid={draft,data:analyzeCharacter(draft)};
  renderSummary();
  analysis?.update(draft,lastValid.data);
}

function change(){
  ++openEpoch;
  catalog.cancel();
  files.dirty();
  status('');
  refresh();
}

for(const button of byId('start').querySelectorAll('[data-side]')){
  button.addEventListener('click',()=>{
    const nextSide=button.dataset.side;
    const draft=createCharacter(nextSide);
    if(nextSide==='ally'){
      const csv=basicCatTemplate();
      load({...draft,...readNativeStats(nextSide,csv,basicCatMotionLength),nativeTemplate:'cat-jp-16.1.1'},null,csv);
      status('ネコ（第1形態）の基本性能を読み込みました。');
    }else{
      load(draft);
      status('敵の性能を作る場合は、「性能」で手元の元CSVを選んでください。');
    }
  });
}
form.addEventListener('submit',event=>event.preventDefault());
form.addEventListener('input',change);
byId('asset-stem').addEventListener('change',change);
byId('seconds').addEventListener('change',renderSummary);
byId('add').addEventListener('click',()=>{
  refresh();
  if(byId('validation').textContent||rows.children.length>=3)return;
  const {attacks,animationLength}=lastValid.draft;
  const last=attacks.at(-1);
  if(last.frame+1>=animationLength){
    status('発生を追加するには、モーション長を伸ばすか最終段を早めてください。',true);return;
  }
  appendHit({...last,frame:Math.min(animationLength-1,last.frame+10)});
  change();
  field('attacks.'+attacks.length+'.frame').focus();
});
byId('remove').addEventListener('click',()=>{
  if(rows.children.length<=1)return;
  rows.lastElementChild.remove();hitIndex.remove(hitIndex.length-1);
  selectHit(Math.max(0,hitIndex.selectedIndex));
  change();
});
useLength.addEventListener('click',()=>{
  const end=assets.getMaxFrame();
  if(end==null||end+1>fields.animationLength[2])return;
  const last=field('attacks.'+(rows.children.length-1)+'.frame').valueAsNumber;
  if(!Number.isFinite(last)||last>end){
    status('最終段の発生が素材の長さに収まりません。先に発生を調整してください。',true);return;
  }
  field('animationLength').value=end+1;
  change();
  status('モーション長を'+(end+1)+'Fに変更しました。');
});

// 選択状態だけを保存し、チェックのない項目に数値を残さない。
const traitNodes=new Map();
function renderTraits(){
  const target=byId('traits');
  target.replaceChildren();traitNodes.clear();
  const defs=definitionsFor(side);
  for(const group of ['特性','無効','耐性']){
    const choices=defs.filter(def=>def.group===group);
    if(!choices.length)continue;
    const fieldset=document.createElement('fieldset'),legend=document.createElement('legend');
    fieldset.className='creator-trait-group';legend.textContent=group;
    const grid=document.createElement('div');grid.className='creator-trait-grid';
    for(const def of choices){
      const row=document.createElement('div'),label=document.createElement('label');
      const checkbox=document.createElement('input'),values=document.createElement('div');
      row.className='creator-trait';row.dataset.trait=def.key;
      checkbox.type='checkbox';checkbox.checked=Object.hasOwn(traits,def.key);
      label.append(checkbox,def.label);row.append(label);
      values.className='creator-trait-values';values.hidden=!checkbox.checked;
      const inputs=(def.fields??[]).map(([name,min,max,fallback],i)=>{
        const param=document.createElement('label');
        const input=numberInput(def.key+'-'+i,traits[def.key]?.[i]??fallback,[name,min,max],def.label+' ');
        input.addEventListener('change',()=>{
          if(!input.validity.valid||!input.value){input.value=traits[def.key]?.[i]??fallback;return;}
          if(!traits[def.key])return;
          traits[def.key][i]=input.valueAsNumber;change();
        });
        param.append(name,input);values.append(param);return input;
      });
      if(inputs.length)row.append(values);
      checkbox.addEventListener('change',()=>{
        if(checkbox.checked){traits[def.key]=defaultsFor(def);inputs.forEach((input,i)=>{input.value=traits[def.key][i];});}
        else delete traits[def.key];
        values.hidden=!checkbox.checked;updateTraitConflicts();change();
      });
      traitNodes.set(def.key,{def,row,checkbox});
      grid.append(row);
    }
    fieldset.append(legend,grid);target.append(fieldset);
  }
  for(const button of byId('trait-groups').querySelectorAll('button')){
    const {traitGroup}=button.dataset;
    button.disabled=traitGroup!=='all'&&!defs.some(def=>def.group===traitGroup);
    button.setAttribute('aria-pressed',String(traitGroup===traitCategory));
  }
  updateTraitConflicts();filterTraits();
}
function updateTraitConflicts(){
  const active=new Map([...traitNodes.values()].filter(({checkbox})=>checkbox.checked)
    .filter(({def})=>def.family).map(({def})=>[def.family,def]));
  for(const {def,checkbox,row} of traitNodes.values()){
    const conflict=active.get(def.family);
    checkbox.disabled=Boolean(conflict&&conflict!==def);
    row.title=checkbox.disabled?'「'+conflict.label+'」を解除すると選べます。':'';
  }
}
function filterTraits(){
  const query=byId('trait-search').value.trim().normalize('NFKC').toLowerCase();
  let matches=0;
  for(const {def,row} of traitNodes.values()){
    row.hidden=!(def.label+' '+def.key).normalize('NFKC').toLowerCase().includes(query)||
      (traitCategory!=='all'&&traitCategory!==def.group);
    if(!row.hidden)++matches;
  }
  for(const group of byId('traits').children)group.hidden=!group.querySelector('.creator-trait:not([hidden])');
  byId('trait-empty').hidden=matches>0;
  const count=matches+'件表示';
  if(byId('trait-count').textContent!==count)byId('trait-count').textContent=count;
}
byId('trait-search').addEventListener('input',filterTraits);
byId('trait-groups').addEventListener('click',event=>{
  const button=event.target.closest('[data-trait-group]');
  if(!button||button.disabled)return;
  traitCategory=button.dataset.traitGroup;
  for(const candidate of byId('trait-groups').querySelectorAll('button'))
    candidate.setAttribute('aria-pressed',String(candidate===button));
  filterTraits();
});
byId('workbench').addEventListener('click',event=>{
  const link=event.target.closest('a[data-creator-jump]');
  if(!link)return;
  const target=document.getElementById(link.getAttribute('href').slice(1));
  if(!target||target.hidden)return;
  event.preventDefault();
  if(target instanceof HTMLDetailsElement)target.open=true;
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'start',inline:'nearest'});
});

function saveBlob(data,fileName,type){
  const url=URL.createObjectURL(new Blob([data],{type}));
  const link=document.createElement('a');link.href=url;link.download=fileName;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function safeName(name){return name.replace(/[\\/:*?"<>|]/g,'_');}
function fileInput(button,input,process){
  byId(button).addEventListener('click',()=>byId(input).click());
  byId(input).addEventListener('change',async event=>{
    const chosen=[...event.target.files];event.target.value='';
    if(!chosen.length)return;
    const epoch=++openEpoch;
    try{await process(chosen,()=>epoch===openEpoch);}
    catch(error){if(epoch===openEpoch)status(error.message,true);}
  });
}
async function preparePng(file){
  if(!file)return null;
  const next=await decodeAtlasPng(file);
  const image=new Image();
  image.src=next.sourceUrl;await image.decode();
  return {...next,image};
}

function pngBytes(){
  const source=png?.sourceUrl;
  return source?.startsWith('data:image/png;base64,')?
    Uint8Array.from(atob(source.slice('data:image/png;base64,'.length)),ch=>ch.charCodeAt(0)):null;
}
fileInput('open-materials','material-files',async (selected,current)=>{
  if(selected.length>7)throw Error('PNG・imgcut・mamodel各1点と、4種類のmaanimまで選べます。');
  const animations=selected.filter(file=>/\.maanim$/i.test(file.name));
  const original=selected.filter(file=>!animations.includes(file));
  const {png:local,...texts}=original.length?await readLocalFiles(original,{strictExtension:true,preserveBom:true}):{};
  const nextPng=local?await preparePng(local):png;
  const incoming={},stems=new Set();
  for(const file of animations){
    const {stem,key}=nativeMotionSelection(file.name,side);
    if(Object.hasOwn(incoming,key))throw Error('同じ種類のモーションが2点以上あります。');
    if(file.size>1024*1024||!file.size)throw Error('モーションは1 MiB以下のUTF-8ファイルを選択してください。');
    incoming[key]=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
    parseAssetText('maanim',incoming[key]);stems.add(stem);
  }
  for(const file of original){
    if(!/^\d{3,6}_[fcsume]\.(?:imgcut|mamodel|png)$/.test(file.name))continue;
    stems.add(validateNativeIdentity(side,file.name.replace(/\.[^.]+$/,'')));
  }
  if(stems.size>1)throw Error('素材IDや形態が異なるファイルを同時に開けません。');
  const nextMotion=cleanMotionFiles({...motionFiles,...incoming});
  const next=validateAssetTexts({...assetTexts,...texts,maanim:nextMotion.attack??''});
  for(const [type,text] of Object.entries(texts))parseAssetText(type,text);
  if(next.imgcut&&nextPng)parseAtlasText(next.imgcut,nextPng);
  if(next.imgcut&&next.mamodel){
    createAssetProject(next,nextPng?.image??null);
    for(const text of Object.values(nextMotion))if(text)createAssetProject({...next,maanim:text},nextPng?.image??null);
  }
  if(!current())return;
  const replaced=[...Object.keys(texts),...(local?['png']:[])];
  const oldRef=catalog.metadata().catalogSource;
  if(animations.length&&(!oldRef?.types.includes('maanim')||motionSlots.some(({slot,key})=>slot===oldRef.motion&&Object.hasOwn(incoming,key))))replaced.push('maanim');
  if((Object.keys(incoming).some(key=>motionFiles[key]&&motionFiles[key]!==incoming[key])||
    replaced.some(type=>type==='png'?png:type!=='maanim'&&assetTexts?.[type]&&assetTexts[type]!==texts[type]))&&
    !window.confirm('同じ形式の編集中の素材を選択ファイルで置き換えますか？'))return;
  ++projectEpoch;
  assetTexts=next;png=nextPng;motionFiles=nextMotion;
  const [stem]=stems;
  if(stem)byId('asset-stem').value=stem;
  syncAssets();catalog.changed({replaced});files.dirty();refreshVisual();refresh();
  status('素材を開きました。');
});
fileInput('open-pack','pack-file',async ([file],current)=>{
  if(!file.name.toLowerCase().endsWith('.kbczip')||file.size>studioPackLimit)throw Error('16 MiB以下のキャラパックを選択してください。');
  const {data,png:bytes,pngName,csv}=decodeCharacterPack(new Uint8Array(await file.arrayBuffer()));
  const picture=bytes?await preparePng(new File([bytes],pngName,{type:'image/png'})):null;
  if(!current())return;
  if(await files.adopt(data,draft=>load(draft,picture,csv)))status('キャラパックを開きました。');
});
byId('export').addEventListener('click',()=>{
  try{
    const draft=validate(read()),type=byId('format').value,stem=draft.assetStem;
    if(type==='pack'){
      const csv=byId('pack-csv').checked?nativeSource:null;
      const pack=encodeCharacterPack(draft,{stem,png:pngBytes(),csv});
      saveBlob(pack,safeName(draft.name)+'.kbczip','application/zip');
      status('4モーションのキャラパックを書き出しました。'+(csv?'':' 元CSVは同梱していません。'));
      return;
    }
    const slot=motionSlots.find(slot=>slot.key===type),ext=slot?'maanim':type;
    if(draft.catalogSource?.types.includes(ext))throw Error('端末の既存キャラを元にした素材は書き出せません。');
    if(type==='png'){
      const bytes=pngBytes();
      if(!bytes)throw Error('書き出す自作PNGがありません。');
      saveBlob(bytes,stem+'.png','image/png');
    }else{
      const text=slot?motionFiles[slot.key]:assetTexts?.[type];
      if(!text)throw Error('書き出す .'+ext+' がありません。');
      const output=slot?nativeMotionText(text):type==='imgcut'?nativeCutText(text,stem):nativeModelText(text);
      if(assetTexts?.imgcut&&assetTexts?.mamodel)createAssetProject({...assetTexts,maanim:slot?text:assetTexts.maanim},png?.image??null);
      saveBlob(output,stem+(slot?.slot??'')+'.'+ext,'text/plain;charset=utf-8');
    }
    status('ダウンロードを開始しました。');
  }catch(error){status(error.message,true);}
});
function chooseNative(source){
  const records=nativeCsvRows(side,source.fileName,source.text);
  if(records.length>5000)throw Error('行の多いCSVはこの画面で開けません。');
  nativeAvailable={fileName:source.fileName,text:source.text};
  const list=byId('csv-row');
  list.replaceChildren(...records.map(({index,hp,attack})=>new Option((side==='ally'?'形態 '+(index+1):'敵ID '+index)+' | 体力 '+hp+' / 攻撃 '+attack,String(index))));
  list.disabled=byId('csv-apply').disabled=false;
  if(Number.isInteger(source.row))list.value=String(source.row);
}
function attachNative(source,{keepTemplate=false}={}){
  if(!keepTemplate)nativeTemplate=(side==='ally'&&source.row===0&&source.fileName.toLowerCase()==='unit001.csv'&&
    source.text===basicCatTemplate().text)?'cat-jp-16.1.1':undefined;
  chooseNative(source);
  nativeSource=source;
  byId('csv-export').disabled=false;
  byId('pack-csv').disabled=side==='enemy';
  byId('pack-csv').checked=side==='ally';
  byId('csv-status').textContent=source.fileName+'・選択行を編集中';
}
function applyNative(source,motionLength){
  const stats=readNativeStats(side,source,motionLength??(field('animationLength').valueAsNumber||45));
  const draft=validate({...read(),...stats});
  if(!window.confirm('選んだ行の能力値・特性で、現在の設定を置き換えますか？'))return;
  for(const key of Object.keys(fields))if(field(key))field(key).value=draft[key];
  field('area').value=draft.area?'area':'single';
  rows.replaceChildren();hitIndex.replaceChildren();draft.attacks.forEach(appendHit);selectHit(0);
  traits=checkedTraits(side,draft.traits);renderTraits();
  attachNative(source);change();
}
fileInput('csv-open','csv-file',async ([file],current)=>{
  if(file.size>nativeCsvLimit)throw Error('256 KiB以下の元CSVを選択してください。');
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
  if(!current())return;
  chooseNative({fileName:file.name,text});
  byId('csv-status').textContent=file.name+'・取り込む行を選択';
});
byId('csv-apply').addEventListener('click',()=>{
  try{if(nativeAvailable)applyNative({...nativeAvailable,row:Number(byId('csv-row').value)});}
  catch(error){status(error.message,true);}
});
byId('csv-cat').addEventListener('click',()=>{
  try{if(side==='ally')applyNative(basicCatTemplate(),basicCatMotionLength);}
  catch(error){status(error.message,true);}
});
byId('csv-export').addEventListener('click',()=>{
  try{
    if(!nativeSource)return;
    const result=exportNativeStats(side,nativeSource,validate(read()));
    saveBlob(result,nativeSource.fileName,'text/csv;charset=utf-8');
    status('元CSVのコピーを書き出しました。');
  }catch(error){status(error.message,true);}
});
atlas=mountCreatorAtlas(byId('atlas'),{getProject,updateProject});
rig=mountCreatorRig(byId('rig'),{getProject,updateProject});
