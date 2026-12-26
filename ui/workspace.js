import {mountUnitSearchForm} from './src/features/units/search-controls.js';
const element=id=>document.getElementById(id);
const icons={left:'M3 3h18v18H3zM9 3v18',right:'M3 3h18v18H3zM15 3v18',bottom:'M3 3h18v18H3zM3 15h18',close:'m6 6 12 12M6 18 18 6'};
const icon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[name]+'"/></svg>';
const create=(tag,className,html='')=>{const node=document.createElement(tag);node.className=className;node.innerHTML=html;return node;};
const move=(selector,target)=>{const node=typeof selector==='string'?document.querySelector(selector):selector;if(node)target.append(node);return node;};

import {createSimulationSettings} from './simulation-settings.js';
import {openSiteSettings} from './src/shared/browser/game-settings.js';

export function initializeWorkspace(){
  const shell=document.querySelector('.site-shell'),main=element('main');
  if(!shell||!main)return;
  const header=shell.querySelector('.site-header');
  header.querySelector('.theme-switcher')?.remove();
  const favicon=document.querySelector('link[rel=icon]');if(favicon)favicon.href='/images/brand/app-icon.png';
  const navigation=header.querySelector('.site-nav');
  navigation.innerHTML='<a href="/">ホーム</a><a href="/pages/events/" data-event-nav aria-label="イベントスケジュール" title="イベントスケジュール">日程</a><button type="button" data-page-back aria-label="戻る" title="戻る">←</button><button type="button" data-page-forward aria-label="次へ" title="次へ">→</button><button type="button" data-page-reload aria-label="ページを再読み込み" title="ページを再読み込み">↻</button>';
  navigation.querySelector('[data-page-back]').addEventListener('click',()=>history.back());
  navigation.querySelector('[data-page-forward]').addEventListener('click',()=>history.forward());
  navigation.querySelector('[data-page-reload]').addEventListener('click',()=>location.reload());
  const page=location.pathname.replace(/\/index\.html$/,'').split('/').filter(Boolean).at(-1)||'home';
  const events=page==='events';
  const campSettingsButton=page==='gamatoto'?element('camp-open-settings'):null;
  const referenceCatalog=main.hasAttribute('data-reference-catalog');
  if(events)navigation.querySelector('[data-event-nav]').setAttribute('aria-current','page');
  const studioPages=['character-studio','stage-studio','studio-pack','studio-guide'];
  const forgeryPages=['forgery','nyanko-club-forgery'];
  const forgery=forgeryPages.includes(page);
  const studio=studioPages.includes(page)||forgery;
  const centeredDetail=['unit-detail','tunit-detail','stage-detail'].includes(page);
  const characterWorkbench=page==='character-studio';
  // 出撃準備も表示倍率適用後の幅で判定し、両パネルで命令表を潰さない。
  const useDrawers=studio||page==='stage-sortie'||events||page==='gamatoto';
  const reserveCenter=centeredDetail||useDrawers;
  shell.classList.add('workspace');
  const compactLayout=()=>characterWorkbench||innerWidth<800||(reserveCenter&&shell.clientWidth<(studio?900:780));
  const detailPanelLimit=()=>Math.min(440,Math.floor((shell.clientWidth-370)/2));
  const titles={'forgery':'偽造','nyanko-club-forgery':'にゃんこクラブ偽造','character-studio':'キャラ作成','stage-studio':'ステージ作成','studio-pack':'作品パック','studio-guide':'素材ガイド','settings':'設定','inventory':'持ち物','stage-sortie':'出撃準備','formation':'キャラクター編成','stage-play':'ステージ Play','unit-motion':'キャラモーション','enemy-motion':'敵モーション','effect-motion':'その他モーション','unit-search':'キャラ検索','unit-detail':'キャラ詳細','tunit-search':'敵検索','tunit-detail':'敵詳細','stage-search':'ステージ検索','stage-detail':'ステージ詳細','display-settings':'DBの表示設定',home:'ホーム'};
  const title=page==='gacha'?'ガチャ一覧':titles[page]||main.querySelector('h1')?.textContent||'KBCS';
  let saved={};
  try{saved=JSON.parse(localStorage.getItem('kbcs:workspace')||'{}')||{};}catch{}
  const boundedWidth=(value,fallback)=>Math.max(200,Math.min(440,Number(value)||fallback));
  const state={left:saved.left!==false,right:saved.right!==false,leftWidth:boundedWidth(saved.leftWidth,272),rightWidth:boundedWidth(saved.rightWidth,236)};
  if(!useDrawers&&compactLayout()&&state.left&&state.right)state.right=false;
  // 一時ドロワーは、左右の保存幅・通常表示の開閉設定を変えない。
  let drawer=null,returnTarget;
  const store=()=>{try{localStorage.setItem('kbcs:workspace',JSON.stringify(state));}catch{}};
  const body=create('div','workspace-body');body.id='workspace-body';
  body.classList.toggle('workspace-centered-detail',centeredDetail);
  // キャラ作成は本文側に常設の作業欄がある。アプリ共通欄は一時ドロワーだけ。
  body.classList.toggle('workspace-character-creator',characterWorkbench);
  const editor=create('section','workspace-editor');editor.setAttribute('aria-label',title);
  const viewbar=create('div','workspace-viewbar','<span class="workspace-tab">'+title+'</span>');
  editor.append(viewbar,main);
  const left=createPanel('left',page.endsWith('search')?'絞り込み':'このページ');
  const right=createPanel('right','計算・表示');
  const separators=['left','right'].map(side=>{
    const separator=create('div','workspace-separator workspace-separator-'+side);
    separator.tabIndex=0;separator.setAttribute('role','separator');separator.setAttribute('aria-orientation','vertical');
    separator.setAttribute('aria-label',(side==='left'?'左':'右')+'パネルの幅');
    separator.setAttribute('aria-controls','workspace-'+side);
    return separator;
  });
  body.append(left.panel,separators[0],editor,separators[1],right.panel);shell.append(body);
  const edges={};
  for(const side of ['left','right']){
    const button=create('button','workspace-edge workspace-edge-'+side,'<span>サイドバーを開く</span>');button.type='button';
    button.setAttribute('aria-label',(side==='left'?'左':'右')+'サイドバーを開く');button.setAttribute('aria-controls','workspace-'+side);
    button.addEventListener('click',()=>controls.querySelector('[data-workspace-toggle="'+side+'"]').click());
    edges[side]=button;body.append(button);
  }
  const bottom=create('details','workspace-bottom','<summary><span>情報</span><span id="workspace-status" role="status"></span><span id="workspace-version"></span></summary><div class="workspace-information"></div>');
  const information=bottom.querySelector('.workspace-information');editor.append(bottom);
  const controls=create('div','workspace-controls');
  for(const side of ['left','right','bottom']){
    const button=create('button','workspace-toggle',icon(side));button.type='button';button.dataset.workspaceToggle=side;
    button.setAttribute('aria-controls',side==='bottom'?'workspace-information':'workspace-'+side);
    controls.append(button);
    button.addEventListener('click',()=>{
      if(side==='bottom')bottom.open=!bottom.open;
      else if(useDrawers&&compactLayout()){
        drawer=drawer===side?null:side;
        if(drawer&&!body.querySelector('.workspace-panel:focus-within'))returnTarget=document.activeElement;
        apply();
        if(drawer)element('workspace-'+side).querySelector('.workspace-close').focus();
        else (returnTarget?.getClientRects().length?returnTarget:button).focus();
        return;
      }else{
        state[side]=!state[side];
        if(compactLayout()&&state[side])state[side==='left'?'right':'left']=false;
        if(useDrawers&&!state[side])button.focus();
        store();
      }
      apply();
    });
  }
  information.id='workspace-information';header.append(controls);
  const settingsGroup=create('div','workspace-settings');right.content.append(settingsGroup);

  // 要素は複製せず移動し、元WebのIDと状態をそのまま利用する。
  if(studio){
    body.classList.add('workspace-studio');
    const headings={
      'forgery':['偽造','素材と設定'],'nyanko-club-forgery':['会員・記録','画像・保存'],
      'character-studio':['作品・素材','設定・編集'],'stage-studio':['作品・基本設定','出現行の編集'],
      'studio-pack':['作品の絞り込み','書き出し'],'studio-guide':['作成ツール','ガイドの目次'],
    }[page];
    for(const [index,side] of ['left','right'].entries()){
      const target=side==='left'?left:right;
      target.panel.querySelector('h2').textContent=headings[index];
      edges[side].firstChild.textContent=headings[index];
      edges[side].setAttribute('aria-label',headings[index]+'を開く');
      for(const node of main.querySelectorAll('[data-studio-panel="'+side+'"]'))target.content.append(node);
    }
    move('#studio-guide-outline',right.content);
    const group=forgery?'偽造':'作成ツール';
    if(page!=='studio-guide'&&page!=='forgery')left.content.append(sectionHeading(group));
    const links=create('nav','workspace-outline');
    links.setAttribute('aria-label',group);
    for(const name of forgery?forgeryPages:studioPages){
      const link=document.createElement('a');link.href='/pages/'+name+'/';link.textContent=titles[name];
      if(page===name)link.setAttribute('aria-current','page');
      else if(name==='studio-guide')link.dataset.studioGuide='';
      links.append(link);
    }
    left.content.append(links);
    right.content.addEventListener('click',event=>{
      if(drawer&&event.target.closest('#studio-guide-outline a[href^="#"]')){drawer=null;apply();}
    });
  }
  if(useDrawers){
    // 入力欄を覆ったままにしない。ダイアログ内のEscはそのダイアログが扱う。
    body.addEventListener('keydown',event=>{
      if(!drawer||event.defaultPrevented||event.isComposing||event.key!=='Escape'||event.target.closest('dialog'))return;
      event.preventDefault();element('workspace-'+drawer).querySelector('.workspace-close').click();
    });
    const leavePanel=event=>{
      if(!drawer||event.target.closest('.workspace-panel,dialog,.workspace-edge,.workspace-controls,#camp-open-settings'))return;
      drawer=null;apply();
    };
    document.addEventListener('focusin',leavePanel);
    document.addEventListener('pointerdown',leavePanel);
  }
  if(page==='gamatoto'){
    // キャンプの独立仮想設定だけを右パネルへ移動。戦闘プロフィールと共有しない。
    right.panel.querySelector('h2').textContent='キャンプ設定';
    edges.right.firstChild.textContent='キャンプ設定';
    edges.right.setAttribute('aria-label','キャンプ設定を開く');
    move('#camp-live-settings',right.content);
    move('#camp-profile-reset',right.content);
    campSettingsButton?.addEventListener('click',()=>{
      if(right.panel.hidden)controls.querySelector('[data-workspace-toggle="right"]').click();
      else right.panel.querySelector('.workspace-close').focus();
    });
  }else if(events){
    left.panel.querySelector('h2').textContent='イベント関連';move('#event-navigation',left.content);
  }else if(page==='settings'){
    left.panel.querySelector('h2').textContent='設定';move('#settings-navigation',left.content);
    right.panel.querySelector('h2').textContent='状態';move('#settings-context',right.content);
  }else if(page==='unit-search'){
    main.classList.add('workspace-search');
    mountUnitSearchForm();
    const form=move('#unit-search-form',left.content);
    // 形態・種類は検索側、Lv・時間・本能反映は計算側へ配置する。
    for(const id of ['unit-level','unit-time','unit-apply-talents'])moveLabel(id,settingsGroup);
    const calculation=move(element('unit-health-treasure')?.closest('details'),settingsGroup);if(calculation)calculation.hidden=true;
    const display=create('div','workspace-settings');right.content.append(sectionHeading('一覧の表示'),display);
    // 履歴を復元するとき、比較用チェック欄と属性・特性の表示設定を区別する。
    element('unit-show-properties').name='unit-show-properties';
    for(const id of ['unit-page-size','unit-show-properties'])moveLabel(id,display);
    associateForm(settingsGroup,form.id);
    const note=element('unit-search-calculation-note')?.closest('details');if(note)information.append(note);
    move('#unit-active-filters',information);
  }else if(page==='tunit-search'){
    main.classList.add('workspace-search');
    const form=move('#enemy-filters',left.content);
    const conditions=element('enemy-health')?.closest('fieldset');if(conditions)settingsGroup.append(conditions);
    const display=create('div','workspace-settings');right.content.append(sectionHeading('一覧の表示'),display);
    for(const id of ['enemy-page-size','enemy-show-properties'])moveLabel(id,display);
    associateForm(settingsGroup,form.id);
  }else if(page==='stage-search'){
    main.classList.add('workspace-search');
    move('#stage-filters',left.content);
    for(const id of ['stage-page-size','stage-show-enemies'])moveLabel(id,settingsGroup);
  }else if(page==='formation'){
    left.panel.querySelector('h2').textContent='絞り込み';
    right.panel.querySelector('h2').textContent='キャラ・城砲設定';
    mountUnitSearchForm(left.content);
    move('#formation-member',right.content);move('#formation-profile',right.content);
    right.content.classList.add('formation-options');
  }else if(page==='stage-sortie'){
    move('#sortie-stage-navigation',left.content);move('#sortie-details',right.content);move('#battle-controls',viewbar);
    move('#battle-actor-list',left.content);move('#battle-actor-detail',right.content);move('#sortie-load-info',information);move('#battle-details',information);
    right.panel.querySelector('h2').textContent='ステージ詳細';
    let previousBottom,aspectRatio=1422/640;
    function fitBattleView(){
      const active=body.classList.contains('workspace-battle'),shelf=active&&bottom.open;
      body.classList.toggle('workspace-battle-shelf',shelf);
      if(shelf){
        const available=editor.clientHeight-viewbar.offsetHeight,reserve=Math.min(260,Math.floor(available*.38));
        const height=Math.max(1,Math.floor(Math.min(aspectRatio?editor.clientWidth/aspectRatio:Infinity,available-reserve)));
        main.style.height=height+'px';
      }
      else main.style.removeProperty('height');
    }
    const battleObserver=new ResizeObserver(fitBattleView);battleObserver.observe(editor);battleObserver.observe(viewbar);
    bottom.addEventListener('toggle',fitBattleView);
    document.addEventListener('kbcs:battle-view',event=>{aspectRatio=event.detail.ratio;fitBattleView();});
    document.addEventListener('kbcs:battle-mode',event=>{
      const active=event.detail;body.classList.toggle('workspace-battle',active);
      if(active){previousBottom=bottom.open;bottom.open=true;}
      else if(previousBottom!==undefined){bottom.open=previousBottom;previousBottom=undefined;}
      element('battle-actor-list').hidden=!active;element('battle-actor-detail').hidden=!active;
      element('battle-details').hidden=!active;bottom.querySelector('summary > span').textContent=active?'戦闘詳細':'情報';
      left.panel.querySelector('h2').textContent=active?'敵':'このページ';
      right.panel.querySelector('h2').textContent=active?'味方':'ステージ詳細';
      for(const panel of [left.panel,right.panel]){const label=panel.querySelector('h2').textContent;panel.setAttribute('aria-label',label);panel.querySelector('.workspace-close').setAttribute('aria-label',label+'を閉じる');}
      viewbar.querySelector('.workspace-tab').textContent=active?'操作盤':'出撃準備';element('battle-controls').hidden=!active;for(const button of element('battle-controls').querySelectorAll('button:not(#battle-plan-record *)'))button.disabled=active;viewbar.classList.toggle('battle-viewbar',active);
      fitBattleView();apply();
    });
  }else if(page==='stage-detail'){
    move('#stage-navigation',left.content);
    move('#stage-message',information);
  }else if(page==='unit-motion'||page==='enemy-motion'||page==='effect-motion'){
    left.panel.querySelector('h2').textContent='モーション';
    right.panel.querySelector('h2').textContent='パーツ詳細';
    move('#motion-explorer',left.content);move('#motion-inspector',right.content);
    move('#motion-message',information);
    main.classList.add('workspace-motion');
  }else if(page==='unit-detail'){
    move('#unit-form-tabs',left.content);
    const outline=create('nav','workspace-outline');outline.setAttribute('aria-label','キャラ詳細の項目');left.content.append(outline);
    for(const [id,label] of [['unit-action-panel','キャラクター解析'],['unit-growth-panel','成長'],['unit-form-comparison-panel','形態比較'],['unit-combo-section','にゃんコンボ'],['unit-source-panel','元データ']])addOutline(outline,id,label);
    move('#unit-detail-settings',settingsGroup);
    move('#unit-capture-status',information);
  }else if(page==='tunit-detail'){
    const outline=create('nav','workspace-outline');outline.setAttribute('aria-label','敵詳細の項目');left.content.append(outline);
    for(const [id,label] of [['enemy-sheet-output','ステータス'],['enemy-action-panel','キャラクター解析'],['enemy-growth-panel','倍率と体力・攻撃力'],['enemy-comparison','敵比較'],['enemy-source-panel','元データ']])addOutline(outline,id,label);
    move('#enemy-detail-settings',settingsGroup);
    move('#enemy-capture-status',information);
  }
  for(const panel of [left.panel,right.panel]){const label=panel.querySelector('h2').textContent;panel.setAttribute('aria-label',label);panel.querySelector('.workspace-close').setAttribute('aria-label',label+'を閉じる');}
  const profileEditor=referenceCatalog||studio||events||page.endsWith('-motion')||['formation','stage-play','stage-sortie','inventory','settings','gamatoto'].includes(page)?null:createSimulationSettings(right.content);
  window.addEventListener('kbcs:open-simulation-settings',()=>{state.right=true;if(compactLayout())state.left=false;store();apply();profileEditor?.open();});
  if(!settingsGroup.childElementCount)settingsGroup.remove();
  if(!left.content.childElementCount){
    const outline=create('nav','workspace-outline');outline.setAttribute('aria-label','このページの項目');left.content.append(outline);
    for(const [index,target]of [...main.querySelectorAll('h1,h2,details>summary')].entries()){
      const anchor=target.tagName==='SUMMARY'?target.parentElement:target;
      if(page==='gamatoto'&&anchor.parentElement.closest('details'))continue;
      if(!anchor.id)anchor.id='workspace-section-'+index;addOutline(outline,anchor.id,target.textContent);
    }
  }
  const displayButton=create('button','workspace-display-settings','表示設定');displayButton.type='button';displayButton.addEventListener('click',()=>openSiteSettings());right.content.append(displayButton);
  const available={left:!referenceCatalog,right:!events&&!referenceCatalog};

  function apply(){
    const compact=compactLayout();
    if(!compact)drawer=null;
    body.classList.toggle('workspace-compact',compact);
    const maximum=!compact&&reserveCenter?detailPanelLimit():440;
    for(const [side,panel] of [['left',left.panel],['right',right.panel]]){
      const shown=available[side]&&(useDrawers&&compact?drawer===side:state[side]);
      if(useDrawers&&!shown&&panel.contains(document.activeElement))controls.querySelector('[data-workspace-toggle="'+side+'"]').focus();
      panel.hidden=!shown;
      edges[side].hidden=shown||!available[side];
      const width=Math.min(state[side+'Width'],maximum);
      shell.style.setProperty('--workspace-'+side,shown?width+'px':available[side]?'24px':'0px');
      shell.style.setProperty('--workspace-'+side+'-handle',shown?'5px':'0px');
      const separator=separators[side==='left'?0:1];separator.hidden=!shown;
      separator.setAttribute('aria-valuemin','200');separator.setAttribute('aria-valuemax',String(maximum));separator.setAttribute('aria-valuenow',String(width));
      const button=controls.querySelector('[data-workspace-toggle="'+side+'"]');button.disabled=!available[side];button.setAttribute('aria-expanded',String(shown));
      button.title=((studio||page==='gamatoto'&&side==='right')?panel.getAttribute('aria-label'):side==='left'?'左パネル':'右パネル')+'を'+(shown?'閉じる':'開く');button.setAttribute('aria-label',button.title);
    }
    campSettingsButton?.setAttribute('aria-expanded',String(!right.panel.hidden));
    const button=controls.querySelector('[data-workspace-toggle="bottom"]');button.setAttribute('aria-expanded',String(bottom.open));button.title='情報パネルを'+(bottom.open?'閉じる':'開く');button.setAttribute('aria-label',button.title);
  }
  new ResizeObserver(apply).observe(shell);
  bottom.addEventListener('toggle',apply);
  for(const separator of separators){
    const side=separator.classList.contains('workspace-separator-left')?'left':'right';
    const panel=side==='left'?left.panel:right.panel;
    const displayedWidth=()=>reserveCenter?panel.offsetWidth:state[side+'Width'];
    const resize=width=>{
      const other=side==='left'?'right':'left';
      const maximum=reserveCenter?detailPanelLimit():body.clientWidth-(state[other]&&available[other]?state[other+'Width']+5:0)-330;
      state[side+'Width']=Math.round(Math.max(200,Math.min(440,maximum,width)));apply();
    };
    separator.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;
      const start=event.clientX,width=displayedWidth(),scale=Number(getComputedStyle(shell).zoom)||1;
      separator.setPointerCapture(event.pointerId);
      const drag=event=>resize(width+(event.clientX-start)*(side==='left'?1:-1)/scale);
      const stop=()=>{separator.removeEventListener('pointermove',drag);store();};
      separator.addEventListener('pointermove',drag);separator.addEventListener('lostpointercapture',stop,{once:true});
    });
    separator.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();resize(displayedWidth()+(event.key==='ArrowRight'?10:-10)*(side==='left'?1:-1));store();});
  }
  const updateStatus=()=>{
    const count=element('unit-result-count')||element('enemy-count')||element('unit-summary')||element('stage-count')||element('data-state');
    const version=element('unit-data-version')||element('unit-detail-version')||element('enemy-version')||element('stage-version');
    element('workspace-status').textContent=count?.textContent||document.title.replace(/ \| KBCS$/,'');
    element('workspace-version').textContent=version?.textContent||'';
    const ready=page==='unit-search'?!element('unit-search-form').inert:page==='tunit-search'?!element('enemy-filters').inert:page==='unit-detail'?!element('unit-detail-content').hidden:page==='tunit-detail'?!element('enemy-content').hidden:true;
    left.content.inert=!ready;right.content.inert=!ready;
    const current=page.endsWith('detail')?document.title.replace(/ \| KBCS$/,''):title;
    viewbar.firstElementChild.textContent=current;
  };
  const observer=new MutationObserver(updateStatus);
  for(const id of ['unit-result-count','unit-data-version','unit-detail-version','unit-summary','enemy-count','enemy-version','stage-count','stage-version','data-state','unit-detail-content','enemy-content']){
    const node=element(id);if(node)observer.observe(node,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','disabled']});
  }
  for(const id of ['unit-search-form','enemy-filters']){
    const form=element(id);if(form)observer.observe(form,{attributes:true,attributeFilter:['inert']});
  }
  observer.observe(document.querySelector('title'),{childList:true});updateStatus();apply();
}

function createPanel(side,title){
  const panel=create('aside','workspace-panel workspace-'+side);panel.id='workspace-'+side;panel.setAttribute('aria-label',title);
  const heading=create('div','workspace-panel-heading','<h2>'+title+'</h2>');
  const close=create('button','workspace-close',icon('close'));close.type='button';close.setAttribute('aria-label',title+'を閉じる');
  close.addEventListener('click',()=>document.querySelector('[data-workspace-toggle="'+side+'"]').click());
  heading.append(close);const content=create('div','workspace-panel-content');panel.append(heading,content);
  return {panel,content};
}
function moveLabel(id,target){const label=element(id)?.closest('label');if(label)target.append(label);}
function associateForm(container,id){for(const control of container.querySelectorAll('input,select,textarea'))control.setAttribute('form',id);}
function sectionHeading(title){return create('h3','workspace-section-heading',title);}
function addOutline(container,id,label){
  const target=element(id);if(!target)return;
  const link=create('a','',label);link.href='#'+id;
  if(target.hidden){link.hidden=true;new MutationObserver(()=>{link.hidden=target.hidden;}).observe(target,{attributes:true,attributeFilter:['hidden']});}
  link.addEventListener('click',()=>{if(target.tagName==='DETAILS')target.open=true;});container.append(link);
}
