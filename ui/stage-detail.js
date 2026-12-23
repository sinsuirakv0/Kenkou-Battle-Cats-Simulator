import {loadStageSearchIndex} from './search-index.js';
import {loadStageVariant} from './src/shared/game/stages.js';
import {stageMapUrl} from './src/features/stages/model.js';
import {loadStageDisplay,stageGroups} from './src/features/stages/display-fields.js';
import {loadStageDetailPage} from './stage-detail-data.js';
import {loadUnitSearchIndex} from './native-unit-search.js';
import {mountStageSheets} from './src/features/stages/display-sheet.js';
import {activeDisplayPreset} from './src/shared/ui/display-settings.js';
import {escapeHtml} from './src/shared/game/database-view.js';
import {readGameSettings} from './src/shared/browser/game-settings.js';
import {readPageParams,writeStageDetailParams} from './native-state.js';
import {fieldVisible,mountSheetSkeleton} from './src/shared/ui/data-sheet.js';

const element=id=>document.getElementById(id),params=readPageParams('stage-detail');
const settings=readGameSettings(),message=text=>element('stage-message').textContent=text;
const detailMode=element('stage-display-mode'),detailSettingsButton=element('stage-detail-settings-open');
const detailDialog=element('stage-detail-settings'),detailFields=element('stage-detail-settings-fields');
const detailStorageKey='kbcs:stage-detail:hidden-fields';
const omittedInNormal=new Set(['map.difficulty','stage.difficulty','stage.spawnInterval',
  'media.background','media.castle','media.bgm','enemy.id','reward.materials','reward.materialDetails','source.materials']);
let hiddenFields=readHiddenFields();
const xpDialog=element('stage-xp-dialog'),xpForm=xpDialog.querySelector('form');
const xpInputs={clears:element('stage-xp-clears'),combo:element('stage-xp-combo'),okame:element('stage-xp-okame')};
const xpSettings={clears:Math.max(0,Math.min(2147483647,Math.trunc(Number(params.get('clears')))||0)),
  combo:Math.max(0,Math.min(100,Math.trunc(Number(params.get('combo')))||0)),okame:Number(params.get('okame')==='true')};
let data,ledger,configuration,stages=[],selected=params.get('stage')??'',crown=1,xpOrigin;
const variantRequests=new Map();
const sheets=mountStageSheets(element('stage-map-info'),element('stage-output'),{
  onCrown(value){crown=value;refresh();},
  async onPattern(stage,source){
    const request=loadStageVariant(data.map.key,stage.index,source);
    variantRequests.set(stage.id,request);
    try{
      const variant=await request;
      if(variantRequests.get(stage.id)!==request)return;
      // 候補APIの旧版では難易度の出典がないため、取得済みの面情報も維持する。
      stages=stages.map(item=>item.id===stage.id?{...item,...variant}:item);
      await render();
    }finally{if(variantRequests.get(stage.id)===request)variantRequests.delete(stage.id);}
  },
  onXpSettings(button){
    xpOrigin=button.closest('.stage-display-entry');
    xpInputs.clears.value=xpSettings.clears;xpInputs.combo.value=xpSettings.combo;xpInputs.okame.checked=Boolean(xpSettings.okame);
    element('stage-xp-profile').textContent='勉強力Lv'+settings.studyLevel+' / お宝＋'+settings.studyTreasureBonus+'%';
    xpDialog.showModal();
  },
  onMessage:message,
});
detailMode.checked=false;
element('stage-time').checked=params.has('time')?params.get('time')==='frames':!settings.seconds;
element('stage-enemy-stats').checked=params.get('enemyStats')==='true';
xpForm.addEventListener('submit',()=>{
  Object.assign(xpSettings,{clears:xpInputs.clears.valueAsNumber,combo:xpInputs.combo.valueAsNumber,okame:Number(xpInputs.okame.checked)});
  refresh();
});
xpDialog.addEventListener('close',()=>xpOrigin?.querySelector('[data-stage-xp-settings]')?.focus({preventScroll:true}));

function readHiddenFields(){
  try{
    const stored=JSON.parse(localStorage.getItem(detailStorageKey));
    if(Array.isArray(stored))return new Set(stored.filter(id=>typeof id==='string'));
  }catch{}
  return new Set();
}
function resolveDisplay(){return configuration.resolve(activeDisplayPreset(configuration.read().value));}
detailSettingsButton.addEventListener('click',()=>{
  detailFields.innerHTML=Object.entries(resolveDisplay()).map(([group,settings])=>{
    const choices=settings.filter(setting=>fieldVisible(setting,{active:true},false)).map(({field,label})=>
      '<label><input type="checkbox" value="'+escapeHtml(field.id)+'"'+(hiddenFields.has(field.id)?' checked':'')+'>'+escapeHtml(label||field.id)+'</label>').join('');
    return choices?'<fieldset><legend>'+escapeHtml(stageGroups[group])+'</legend>'+choices+'</fieldset>':'';
  }).join('');
  detailDialog.showModal();
});
detailDialog.querySelector('form').addEventListener('submit',event=>{
  if(event.submitter?.value!=='apply')return;
  for(const checkbox of detailFields.querySelectorAll('input')){
    if(checkbox.checked)hiddenFields.add(checkbox.value);
    else hiddenFields.delete(checkbox.value);
  }
  try{localStorage.setItem(detailStorageKey,JSON.stringify([...hiddenFields]));}
  catch{message('詳細表示設定を保存できませんでした。');}
  refresh();
});

function saveState(){
  const state=new URLSearchParams({crown:String(crown),stage:selected,time:settings.seconds?'seconds':'frames',
    enemyStats:String(element('stage-enemy-stats').checked),clears:String(xpSettings.clears),combo:String(xpSettings.combo),okame:String(Boolean(xpSettings.okame))});
  const pattern=selected&&stages.find(stage=>String(stage.index)===selected)?.patternSource;
  writeStageDetailParams(state,pattern);
}
let displayedMapBackground='',mapBackgroundRequest=0,backgroundCatalog;
async function renderMapBackground(database,map,show){
  const target=element('stage-map-background');if(!target)return;
  const key=show&&map?.key?database.buildId+' '+database.revision+' '+map.key:'';
  if(displayedMapBackground===key)return;
  displayedMapBackground=key;const request=++mapBackgroundRequest;target.hidden=true;target.replaceChildren();if(!key)return;
  try{
    const [{loadBackgroundCatalog,sameBackgroundVersion,backgroundAssetUrl},{mountMapDetailPreview}]=await Promise.all([
      import('/src/features/reference-catalogs/backgrounds/data.js'),import('/src/features/reference-catalogs/backgrounds/view.js'),
    ]);
    if(!backgroundCatalog||!sameBackgroundVersion(backgroundCatalog,database))backgroundCatalog=await loadBackgroundCatalog('map');
    if(mapBackgroundRequest!==request||!sameBackgroundVersion(backgroundCatalog,database))return;
    const catalog=backgroundCatalog;let row=catalog.rows.find(r=>r.layout&&r.uses?.some(use=>use.map===map.key));
    if(map.key==='DM000'&&['16.0.3','16.1.1'].includes(catalog.gameVersion)){
      const [{chapterMapPin,demonTerrainRow},{dm000Markers}]=await Promise.all([import('/src/features/reference-catalogs/backgrounds/legacy-chapter-layouts.js'),import('/src/features/reference-catalogs/backgrounds/demon-map-markers.js')]);
      if(mapBackgroundRequest!==request)return;
      const oldPin={gameVersion:'16.0.3',buildId:'jp-1600030-3f1fecfdfc1e6ba3-7b2fca2f1e665d1d',revision:'20ad363ab0b96125100ab9ad8a02f17806deef95'};
      const editionMatches=[chapterMapPin,oldPin].some(pin=>Object.entries(pin).every(([k,v])=>catalog[k]===v));
      const source=catalog.rows.find(r=>r.id===30&&r.uses?.some(use=>use.map==='DM000')&&demonTerrainRow.parts.every(p=>r.parts?.some(q=>q.path===p.path)));
      if(editionMatches&&source)row={...source,...demonTerrainRow,name:'魔界編',sourceScope:'地形（動く演出なし）',uses:source.uses,stageMarkers:{DM000:dm000Markers}};
    }
    if(!row)return;
    mountMapDetailPreview(target,row,{assetUrl:path=>backgroundAssetUrl(catalog,path),mapKey:map.key,lineEdition:catalog});target.hidden=false;
  }catch{
    // 同じ版で照合できない場合は、ステージ詳細を背景プレビューなしで表示する。
    if(mapBackgroundRequest===request)displayedMapBackground='';
  }
}
function render(){
  const {map,database}=data,visible=selected===''?stages:stages.filter(stage=>String(stage.index)===selected);
  settings.seconds=!element('stage-time').checked;
  void renderMapBackground(database,map,detailMode.checked);
  const simplified=!detailMode.checked,stats=element('stage-enemy-stats').checked;
  detailSettingsButton.hidden=simplified;
  const condition={...xpSettings,studyLevel:settings.studyLevel,treasure:settings.studyTreasureBonus};
  const omitted=simplified?omittedInNormal:hiddenFields;
  const display=Object.fromEntries(Object.entries(resolveDisplay()).map(([group,fields])=>
    [group,fields.filter(setting=>!omitted.has(setting.field.id))]));
  for(const button of element('stage-navigation').querySelectorAll('[data-stage-choice]'))button.setAttribute('aria-current',button.dataset.stageChoice===selected?'page':'false');
  for(const [id,key] of [['stage-previous',data.navigation.previous],['stage-next',data.navigation.next]]){
    const link=element(id);if(link)link.href=stageMapUrl(key,crown);
  }
  saveState();
  // 両モードとも標準の表示条件を使い、すべての項目を強制表示しない。
  return sheets.render({...data,visible,stages,crown,settings:{...settings},condition,display,detail:false,simplified,stats,ledger,showXpSettings:true});
}
function refresh(){if(data)void render().catch(error=>message(error.message));}
element('stage-navigation').addEventListener('click',event=>{
  const button=event.target.closest('[data-stage-choice]');if(!button)return;
  selected=button.dataset.stageChoice;refresh();element('main').scrollTop=0;
  if(!document.querySelector('.workspace'))window.scrollTo(0,0);
});
for(const id of ['stage-time','stage-display-mode','stage-enemy-stats'])element(id).addEventListener('change',refresh);
window.addEventListener('kbcs:simulation-change',event=>{Object.assign(settings,event.detail);refresh();});
window.addEventListener('storage',event=>{
  if(event.key===detailStorageKey||event.key===null)hiddenFields=readHiddenFields();
  if(event.key===detailStorageKey||event.key==='kbcs:database-display:stages'||event.key===null)refresh();
});
window.addEventListener('pageshow',event=>{if(event.persisted){detailMode.checked=false;refresh();}});

async function load(){
  element('stage-retry').hidden=true;
  element('stage-content').hidden=false;
  element('stage-content').setAttribute('aria-busy','true');
  element('stage-status').hidden=false;
  element('stage-status').textContent='ステージデータを読み込んでいます。';
  const finishLoading=mountSheetSkeleton(element('stage-output'),[
    ['統率力','城体力'],['ステージ幅','獲得XP'],['出現する敵','クリア報酬'],
  ]);
  try{
    const [loaded,definition]=await Promise.all([loadStageDetailPage(params,loadStageSearchIndex,loadUnitSearchIndex),loadStageDisplay()]);
    data=loaded;({configuration,ledger}=definition);
    const {map,database}=data;stages=data.stages;
    selected=loaded.selected?String(stages.find(stage=>stage.id===loaded.selected).index):'';
    crown=Math.max(1,Math.min(map.stars.length,Math.trunc(Number(params.get('crown')))||1));
    document.title=map.name+' | KBCS';
    element('stage-version').textContent='JP データv'+database.gameVersion;
    const {previous,next}=data.navigation;
    element('stage-navigation').innerHTML='<div class="db-toolbar">'+[[previous,'前','previous'],[next,'次','next']]
      .map(([value,label,id])=>value?'<a id="stage-'+id+'" href="'+stageMapUrl(value,crown)+'">'+label+'のマップ</a>':'').join('')+'</div><div class="workspace-stage-list"><button type="button" data-stage-choice="">すべて（'+stages.length+'）</button>'+
      stages.map(stage=>'<button type="button" data-stage-choice="'+stage.index+'">'+(stage.index+1)+'. '+escapeHtml(stage.name)+'</button>').join('')+'</div>';
    const warnings=configuration.read().warnings;if(warnings.length)message(warnings.join(' / '));
    element('stage-content').hidden=false;
    const displayed=render();element('stage-status').hidden=true;
    await displayed;
    if(location.hash.startsWith('#stage-sheet-'))element(location.hash.slice(1))?.scrollIntoView();
  }catch(error){element('stage-content').hidden=true;element('stage-status').hidden=false;element('stage-status').textContent=error.message;element('stage-retry').hidden=false;}
  finally{finishLoading();element('stage-content').setAttribute('aria-busy','false');}
}
element('stage-retry').addEventListener('click',load);load();
