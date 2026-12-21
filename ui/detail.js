import {packAcquisitionHtml} from './src/features/shop-packs/index.js';
import {pictureBookHtml,isUnknownColumn} from './picture-book.js';
import {rawTraitsHtml,battlePrecisionReasons,isUnsupported,partialCalculation,talentMaximum,unsupportedTalentHtml} from './effect-support.js';
import {unitSheetHtml,unitInformationRow as information,unitStatHelp} from './src/features/units/sheet.js';
import {loadUnitDatabase} from './src/shared/game/units.js';
import {readUnitSettings,unitDetailUrl} from './src/shared/game/unit-stats.js';
import {createUnitDetailCalculation} from './unit-detail-calculation.js';
import {readSimulationProfile} from './simulation-store.js';
import {createUnitDetailEquipment} from './unit-detail-equipment.js';
import {createLevelControl} from './src/shared/browser/level-control.js';
import {createDamageCalculator,createActionTargets} from './damage-calculator.js';
import {deferActionPreview,deferDetailSource} from './src/features/motion/deferred-action-preview.js';
import {bindStatHelp} from './src/shared/browser/stat-help.js';
import {createUnitGrowth} from './src/features/units/growth.js';
import {comparisonHtml} from './src/features/units/view.js';
import {stageDetailUrl} from './src/features/stages/model.js';
import {setupDetailCombos} from './unit-detail-combos.js';
import {saveElementImage} from './src/shared/browser/capture.js';
import {readGameSettings} from './src/shared/browser/game-settings.js';
import {readPageParams,writePageParams,bindDetailNavigation} from './native-state.js';
import {mountSheetSkeleton} from './src/shared/ui/data-sheet.js';
import {createUnitGachaPanel} from './gacha.js';
import {escapeHtml,formatNumber,formatTime,propertyIconHtml,handleUnitImages,imageHtml} from './src/features/units/view.js';

const element=id=>document.getElementById(id),params=readPageParams('unit-detail');
const settings=readUnitSettings(params,readGameSettings());
const levelInput=element('detail-level');
const levelControl=createLevelControl(levelInput,'キャラLv',{symbols:['▼','▽','△','▲'],editableIn:element('unit-detail-level-readout')});
let database,unit,calculator,prepared;
let renderVersion=0;
let damageCalculator;
let levelFrame=0,damageTimer=0;

let talentLevels={};
const disabledTalents=new Set();
let growthPanel,growthForm,readCombos,equipmentPicker,actionPreview,gachaPanel;
const restore=key=>{try{const value=JSON.parse(params.get(key)||'{}');return value&&typeof value==='object'?value:{};}catch{return {};}};
const restored={...restore('calc'),...restore('display')};
const orbs={orbs:[]};

bindStatHelp(element('unit-form-sheets'),unitStatHelp);

function progressionHtml(value){
  const lines=[],description=value.description.trim();
  if(/^[？?]+$/.test(description))lines.push('<li>図鑑では非表示</li>');
  else if(description&&!/^Lv\d+で進化$/.test(description)&&!/^合計Lv\d+到達後\n必要数のXP、(?:マタタビ|獣石)を使用で進化$/.test(description))lines.push('<li class="unit-description">'+escapeHtml(description)+'</li>');
  const materials=[...(value.level>0?['合計Lv'+value.level]:[]),...(value.xp>0?['XP '+formatNumber(value.xp)]:[]),...(value.materials||[]).map(item=>'<span class="unit-material" title="'+escapeHtml(item.name)+'">'+(item.icon?'<img src="'+escapeHtml(database.imageBase+item.icon)+'" alt="'+escapeHtml(item.name)+'" loading="lazy">':escapeHtml(item.name))+'×'+item.count+'</span>')];
  if(materials.length)lines.push('<li>'+materials.join(' / ')+'</li>');
  const stageLink=stage=>{
    const label=escapeHtml((stage.series?stage.series+' / ':'')+stage.mapName+'「'+stage.stageName+'」');
    return stage.mapKey?'<a href="'+escapeHtml(stageDetailUrl({map:stage.mapKey,index:stage.stage}))+'">'+label+'</a>':label;
  };
  if(value.unlockStages?.length)lines.push('<li>進化の解放：'+value.unlockStages.map(stage=>stageLink(stage)+'をクリア').join(' / ')+'</li>');
  if(value.stages.length)lines.push('<li>'+(value.stages.length>1?'対象ステージ（いずれか）：':'対象ステージ：')+'<ul>'+value.stages.map(stage=>
    '<li>'+stageLink(stage)+'の報酬</li>').join('')+'</ul></li>');
  return lines.length?'<ul class="unit-progression">'+lines.join('')+'</ul>':'条件の記載なし';
}

function sheet(form){
  const profile=prepared.calculate(form);
  const last=form.index===unit.forms.at(-1).index;
  const evolution=unit.evolution.find(value=>value.form===form.index);
  return unitSheetHtml(database,unit,profile,settings,
    information('説明','<span class="unit-description">'+escapeHtml(form.description)+'</span>',true)+
    (form.index===0?information('入手条件',progressionHtml(unit.acquisition)+packAcquisitionHtml(unit,{database}),true):'')+
    (evolution?information('進化条件',progressionHtml(evolution),true):'')+
    (last?information('排出ガチャ','<div id="unit-gacha-host"></div>',true):'')+
    (last&&(unit.talents.length||unit.orbSlots)?
      information('<div class="unit-talent-label">本能<div id="unit-orb-host"></div></div>','<div id="unit-talent-host"></div>'):'')+
    '<tr><td colspan="6" class="unit-information" data-estimate-host="'+form.code+'"></td></tr>'+
    information('リンク','<a href="/pages/unit-motion/?id='+unit.id+'&form='+form.code+'">モーション</a>'),
    {detail:true,showLevel:last});
}

function renderSheets(){
  const host=element('unit-form-sheets');
  host.querySelector('[data-raw-traits]')?.remove();
  const first=host.firstElementChild;
  const markup=document.createElement('template');
  markup.innerHTML=unit.forms.slice().reverse().map(sheet).join('');
  if(first){
    // ドラッグ中も先頭表の見出し行を保持し、レベル操作のDOMを移動させない。
    const next=markup.content.firstElementChild;
    first.tBodies[0].replaceWith(next.tBodies[0]);
    next.remove();
    while(first.nextElementSibling)first.nextElementSibling.remove();
  }
  host.append(markup.content);
  if(!first){
    element('unit-sheet-level').append(element('unit-detail-level-readout'));
    element('unit-detail-capture').disabled=false;
  }
}

function selectForm(form){
  growthForm=form;
  for(const button of element('unit-action-form')?.children??[])button.setAttribute('aria-pressed',String(Number(button.dataset.form)===form.index));
  for(const link of element('unit-form-tabs').children){
    if(Number(link.dataset.form)===form.index)link.setAttribute('aria-current','true');
    else link.removeAttribute('aria-current');
  }
  const capture=element('unit-detail-capture');
  capture.dataset.capture='unit-sheet-'+form.code;
  capture.title=form.name+'の表を画像保存';
  growthPanel?.update();
  actionPreview?.update();
  damageCalculator?.select(form);
}

// ステータス本能は、img015の能力別アイコンを参照する。
const talentIcons={25:'talent-cost',26:'talent-respawn',27:'talent-speed',28:'talent-knockbacks',
  31:'talent-attack',32:'talent-health',61:'talent-interval',70:'talent-attack-plus',
  71:'talent-health-plus',72:'alternate-respawn',73:'talent-combo'};

function talentFields(){
  element('unit-calc-talents').innerHTML=unit.talents.map(talent=>{
    if(isUnsupported(talent))return unsupportedTalentHtml(talent,database);
    const {key,fields}=talent.effect;
    const iconKey=talentIcons[talent.id]??(fields?.includes('resistance')?key.replace(/-immune$/,'-resist'):key);
    const icon=database.propertyAtlas.icons[iconKey]?propertyIconHtml(database,iconKey,talent.name,18,false):'';
    const name=escapeHtml((talent.limit?'超本能：':'')+talent.name);
    const levels=Array.from({length:talentMaximum(talent)+1},(_,level)=>'<option value="'+level+'"'+(level===talentLevels[talent.index]?' selected':'')+'>'+(Number.isInteger(talent.comboUnlock)?(level?'解放':'未解放'):(level?'Lv'+level:'なし'))+'</option>').join('');
    return '<div class="unit-talent-entry"><div class="unit-talent-heading"><strong class="unit-talent-name">'+icon+name+'</strong>'+
      '<input type="checkbox" data-talent-enabled="'+talent.index+'" aria-label="'+name+'を反映"'+(disabledTalents.has(talent.index)?'':' checked')+'>'+
      '<select data-talent="'+talent.index+'" aria-label="'+name+'のレベル">'+levels+'</select><span class="db-meta" data-talent-status="'+talent.index+'"></span></div><small data-talent-detail>'+escapeHtml(talent.description)+'</small>'+(Number.isInteger(talent.comboUnlock)?'':'<small data-np-cost>NP ('+talent.costs.join(',')+') / 最大 '+talent.costs.reduce((total,value)=>total+value,0)+' / 設定 <span data-talent-np="'+talent.index+'">0</span></small>')+'</div>';
  }).join('');
}

function updateTalents(){
  const enabled=element('detail-apply-talents').checked;
  const profile=prepared.forms.at(-1);
  let selectedNp=0,appliedNp=0;
  for(const talent of unit.talents){
    if(isUnsupported(talent))continue;
    const level=talentLevels[talent.index],applied=profile.applied.includes(talent.index);
    const active=enabled&&!disabledTalents.has(talent.index);
    const cost=talent.costs.slice(0,level).reduce((total,value)=>total+value,0);
    selectedNp+=cost;if(applied)appliedNp+=cost;
    element('unit-calc-talents').querySelector('[data-talent-status="'+talent.index+'"]').textContent=applied?'反映中':!active?'反映OFF':Number.isInteger(talent.comboUnlock)&&level&&profile.stats.level>=60?'解放済み':!level?'なし':talent.limit&&profile.stats.level<60?'Lv60以上':'第3形態以上';
    const np=element('unit-calc-talents').querySelector('[data-talent-np="'+talent.index+'"]');
    if(np)np.textContent=cost;
    const select=element('unit-calc-talents').querySelector('[data-talent="'+talent.index+'"]');
    select.disabled=!active;
    element('unit-calc-talents').querySelector('[data-talent-enabled="'+talent.index+'"]').disabled=!enabled;
    select.title=talent.description;
  }
  element('unit-talent-total').textContent='設定Lvの合計NP：'+selectedNp+'（表に適用中：'+appliedNp+'）';
}

async function render(){
  const version=++renderVersion;
  settings.level=levelInput.valueAsNumber;
  levelControl.sync();
  settings.seconds=!element('detail-time').checked;
  try {
    const result=calculator.prepare({
      level:settings.level,talents:element('detail-apply-talents').checked?
        Object.fromEntries(Object.entries(talentLevels).filter(([index])=>!disabledTalents.has(Number(index)))):{},
      orbs:[...orbs.orbs],comboForms:{},comboGrades:readCombos(),assumeOrbEffects:true,
      profile:readSimulationProfile(readGameSettings()),treasureEnabled:element('table-treasure').checked,
      chapter:Number(element('detail-chapter').value),
    });
    const response=result instanceof Promise?await result:result;
    if(version!==renderVersion)return;
    prepared=response;
    const partial=prepared.forms.some(form=>form.partial)||unit.forms.some(form=>form.abilities.some(isUnsupported))||element('detail-apply-talents').checked&&unit.talents.some(isUnsupported);
    element('unit-detail-status').hidden=!partial;
    if(partial){
      const pending=unit.forms.flatMap(form=>form.abilities.filter(isUnsupported));
      const columns=new Set(pending.filter(isUnknownColumn).map(item=>item.column));
      // 戦闘の精度診断は保ったまま、図鑑で無効組として除いた列を特性扱いしない。
      const issues=prepared.forms.flatMap(form=>form.issues).filter(issue=>issue.domain!=='unitColumn'||columns.has(issue.id));
      const reasons=battlePrecisionReasons(issues,{
        dataVersion:database.gameVersion,calculationVersion:database.calculationVersion,combos:database.combos,
      });
      const effects=pending.filter(item=>!isUnknownColumn(item)).map(item=>item.label);
      if(element('detail-apply-talents').checked)effects.push(...unit.talents.filter(isUnsupported).map(talent=>talent.name));
      if(effects.length)reasons.push('未確認のため計算対象外：'+[...new Set(effects)].join('、'));
      element('unit-detail-status').textContent=[...new Set(reasons)].filter(Boolean).join('。')||partialCalculation;
    }
  } catch(error) {
    if(version!==renderVersion)return;
    finishInitialLoading();
    if(!prepared)element('unit-form-sheets').innerHTML=rawTraitsHtml(database,unit.forms.slice().reverse(),unit.talents);
    element('unit-detail-content').hidden=false;
    element('unit-detail-status').hidden=false;element('unit-detail-status').textContent=error.message;return;
  }
  const focused=document.activeElement;
  const movable=['unit-talent-controls','unit-detail-orbs'].map(element);
  element('unit-talent-staging').append(...movable);
  renderSheets();
  finishInitialLoading();
  element('unit-detail-content').hidden=false;
  for(const [index,id] of ['unit-talent-host','unit-orb-host'].entries())element(id)?.append(movable[index]);
  damageCalculator?.mount();
  const expanded=element('detail-expanded').checked;
  element('unit-form-sheets').classList.toggle('is-expanded',expanded);
  gachaPanel.mount(element('unit-gacha-host'),expanded);
  if(focused?.isConnected&&focused!==document.body&&focused!==document.activeElement)focused.focus({preventScroll:true});
  updateTalents();
  equipmentPicker?.update(prepared.forms.at(-1).equipment);
  renderComparison();
  growthPanel?.update();
  actionPreview?.update();
  damageCalculator?.updateHealth();
  clearTimeout(damageTimer);
  if(damageCalculator)damageTimer=setTimeout(()=>damageCalculator.update(),90);
  const stored=new URLSearchParams({...settings,chapter:element('detail-chapter').value,setup:'1'});
  stored.set('calc',JSON.stringify({talentLevels,disabledTalents:[...disabledTalents],orbs:orbs.orbs,comboGrades:readCombos(),treasureEnabled:element('table-treasure').checked}));
  writePageParams('unit-detail',stored);
}

function renderComparison(){
  if(!prepared||!element('unit-form-comparison-panel').open)return;
  element('unit-form-comparison').innerHTML=comparisonHtml(database,prepared.forms.map(({form,stats})=>({unit,form,stats})),settings,{formChanges:true});
}
element('unit-form-comparison-panel').addEventListener('toggle',renderComparison);

function raiseTalentLevel(){
  if(unit.talents.some(talent=>talent.limit&&!disabledTalents.has(talent.index)&&talentLevels[talent.index]>0))levelInput.value=Math.max(60,levelInput.valueAsNumber);
}

const finishInitialLoading=mountSheetSkeleton(element('unit-detail-content'),[
  ['攻撃特性','体力','KB'],['','攻撃力','速度'],['','DPS','射程'],
  ['コスト','攻撃頻度','攻撃発生'],['再生産','待機時間','攻撃後'],
]);
try{
  database=await loadUnitDatabase();unit=database.units.find(unit=>unit.id===Number(params.get('id')||0));if(!unit)throw Error('キャラが見つかりません');
  element('unit-form-sheets').insertAdjacentHTML('afterend',pictureBookHtml(database,{includeSupported:false}));
  gachaPanel=createUnitGachaPanel(database,unit);
  const selected=unit.forms.find(form=>form.code===params.get('form'))||unit.forms.at(-1);
  const actionTargets=createActionTargets(database);
  actionPreview=deferActionPreview(element('unit-action-panel'),()=>{
    const calculation=prepared,form=growthForm;
    const profile=calculation?.calculate(form);
    if(!profile)return;
    const targets=actionTargets.forForm(profile.form);
    return {
      id:unit.id,form,level:profile.stats.level,abilities:profile.form.abilities,key:[calculation.growthKey,targets],attackCycle:profile.stats.attackCycle,
      attack:(options,signal)=>calculation.action(form,{...options,targets},signal),
    };
  },{onMount:mountActionForm});
  selectForm(selected);
  calculator=createUnitDetailCalculation(database,unit);
  orbs.orbs=Array.isArray(restored.orbs)?restored.orbs.slice(0,unit.orbSlots).map(id=>Number.isInteger(id)&&id>=0?id:null):[];
  element('detail-chapter').value=Math.trunc(settings.chapter);
  readCombos=setupDetailCombos(database,element('unit-detail-combo-effects'),restored.comboGrades);
  const orbHost=element('unit-detail-orbs');
  if(unit.orbSlots){
    orbHost.hidden=false;
    equipmentPicker=createUnitDetailEquipment(database,orbHost,orbs,render);
  }
  element('unit-talent-options').hidden=!unit.talents.length;
  element('unit-title').textContent=selected.name;document.title=selected.name+' | KBCS';
  element('unit-detail-version').textContent='JP データv'+database.gameVersion;
  const maxLevel=unit.maxLevel+unit.plusLevel||1;
  levelInput.max=Math.min(200,maxLevel);
  levelInput.value=settings.level;
  element('unit-detail-levelbar').hidden=false;
  element('detail-time').checked=!settings.seconds;
  element('table-treasure').checked=restored.treasureEnabled!==false;
  element('detail-apply-talents').checked=true;
  if(Array.isArray(restored.disabledTalents))for(const index of restored.disabledTalents){
    if(unit.talents.some(talent=>talent.index===index))disabledTalents.add(index);
  }
  talentLevels=Object.fromEntries(unit.talents.map(talent=>[talent.index,Math.max(0,Math.min(talentMaximum(talent),Math.trunc(Number(restored.talentLevels?.[talent.index]??talent.maxLevel)||0)))]));
  talentFields();
  element('unit-summary').textContent='上限'+unit.maxLevel+'+'+unit.plusLevel+' ('+maxLevel+')';
  element('unit-form-tabs').innerHTML=unit.forms.map(form=>'<a href="#unit-sheet-'+form.code+'" data-form="'+form.index+'"'+(form.index===selected.index?' aria-current="true"':'')+'>'+imageHtml(database,form,32,25)+'<span>'+escapeHtml(form.name)+'<small>第'+(form.index+1)+'形態</small></span></a>').join('');
  function changeForm(index){
    const form=unit.forms.find(form=>form.index===Number(index));
    if(form)selectForm(form);
  }
  element('unit-form-tabs').addEventListener('click',event=>{const link=event.target.closest('[data-form]');if(link)changeForm(link.dataset.form);});
  function mountActionForm(){
    actionTargets.mount(element('unit-action-panel'),()=>actionPreview.update());
    const actionForm=element('unit-action-form');
    actionForm.replaceChildren(...unit.forms.map(form=>{
      const button=document.createElement('button');
      button.type='button';
      button.dataset.form=form.index;
      button.textContent='第'+(form.index+1)+'形態';
      button.title=form.name;
      button.setAttribute('aria-pressed',String(form.index===growthForm.index));
      return button;
    }));
    actionForm.addEventListener('click',event=>{const button=event.target.closest('[data-form]');if(button)changeForm(button.dataset.form);});
  }
  const combos=unit.combos.map(id=>database.combos.find(combo=>combo.id===id)).filter(Boolean);
  element('unit-combo-section').hidden=!combos.length;
  element('unit-combo-summary').textContent='にゃんコンボ（'+combos.length+'）';
  element('unit-combo-list').innerHTML=combos.map(combo=>'<li><strong>'+escapeHtml(combo.name)+'</strong> / '+escapeHtml(combo.effect)+(isUnsupported(combo)?'（未実装）':combo.active===false?'（本能で解放）':'')+'<div class="unit-combo-members">'+combo.members.map(member=>{
    const peer=database.units.find(value=>value.id===member.id),form=peer?.forms[member.form];
    return form?'<a href="'+escapeHtml(unitDetailUrl(peer,form,settings))+'" title="'+escapeHtml(form.name)+'">'+imageHtml(database,form,40,31)+'<span>'+escapeHtml(form.name)+'・第'+(member.form+1)+'以上</span></a>':'<span>ID '+member.id+'・第'+(member.form+1)+'以上</span>';
  }).join('')+'</div></li>').join('');
  growthPanel=createUnitGrowth(()=>prepared&&{
    form:growthForm,level:prepared.calculate(growthForm).stats.level,key:prepared.growthKey,
    buildRows:()=>prepared.growth(growthForm),
  });
  damageCalculator=createDamageCalculator(database,unit.forms,selected,()=>prepared,ids=>equipmentPicker?.readItems(ids));
  await render();
  document.addEventListener('input',event=>{
    if(event.target===levelInput){
      if(!levelFrame)levelFrame=requestAnimationFrame(()=>{levelFrame=0;render();});
    }else if(event.target.form===element('unit-detail-settings'))render();
  });
  element('unit-detail-settings').addEventListener('submit',event=>event.preventDefault());
  element('unit-talent-controls').addEventListener('input',event=>{
    if(event.target.id==='unit-show-np'){element('unit-talent-controls').classList.toggle('show-details',event.target.checked);return;}
    if(event.target.dataset.talent!=null){const index=Number(event.target.dataset.talent),level=Number(event.target.value);talentLevels[index]=level;if(level>0&&unit.talents.find(talent=>talent.index===index)?.limit)raiseTalentLevel();}
    if(event.target.dataset.talentEnabled!=null){
      const index=Number(event.target.dataset.talentEnabled);
      if(event.target.checked){disabledTalents.delete(index);raiseTalentLevel();}
      else disabledTalents.add(index);
    }
    if(event.target.id==='detail-apply-talents'&&event.target.checked)raiseTalentLevel();
    const focused=document.activeElement;
    render();focused?.focus({preventScroll:true});
  });
  deferDetailSource(element('unit-source-panel'),element('source-text'),element('source-metadata'),'/api/source?id='+unit.id);
}catch(error){finishInitialLoading();element('unit-detail-status').hidden=false;element('unit-detail-status').textContent=error.message;}
handleUnitImages();
window.addEventListener('kbcs:simulation-change',event=>{Object.assign(settings,event.detail);if(unit)render();});
bindDetailNavigation('unit-detail','/pages/unit-detail/',()=>new URLSearchParams({...settings,chapter:element('detail-chapter')?.value??settings.chapter,setup:'1'}));
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-capture]');if(!button||button.disabled)return;
  button.disabled=true;const status=element('unit-capture-status');status.textContent='画像を作成しています。';
  try{await saveElementImage(element(button.dataset.capture),'KBCS-unit-'+unit.id+'-'+button.dataset.capture,{expandTarget:button.dataset.capture==='unit-form-comparison'});status.textContent='画像を保存しました。';}
  catch(error){status.textContent=error.message;}
  finally{button.disabled=false;}
});
