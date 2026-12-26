import {mountStudioGuide} from './studio-guide-dialog.js';
mountStudioGuide();

// 作業パネルは既存の入力・操作を移すだけ。編集中の値は各作成画面が所有する。
const id=name=>document.getElementById(name);
const find=selector=>document.querySelector(selector);
const panel=side=>id('workspace-'+side);
const compact=()=>id('workspace-body').classList.contains('workspace-compact');
function focusEditor(target){
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function reveal(side,target){
  if(panel(side).hidden)find('[data-workspace-toggle="'+side+'"]').click();
  const node=target?.getClientRects().length&&!target.disabled?target:panel(side).querySelector('.workspace-close');
  node.focus({preventScroll:true});
  node.scrollIntoView({block:'nearest',inline:'nearest'});
}

function mountEditor(){
  for(const button of document.querySelectorAll('[data-studio-open]')){
    button.addEventListener('click',()=>{
      if(button.hasAttribute('data-character-edit')){
        if(!['stats','analysis'].some(tab=>id('tab-'+tab)?.getAttribute('aria-selected')==='true'))id('tab-stats')?.click();
        focusEditor(id('character-editor')?.elements.namedItem('name'));
        return;
      }
      const side=button.dataset.studioOpen;
      let target;
      if(button.hasAttribute('data-character-assets')){
        const picker=find('[data-asset=easyPick]:not([hidden]) select:not(:disabled)');
        target=picker||find('[data-asset=type]');
      }else if(side==='left'){
        const hasWork=id('character-workbench')?.hidden!==true;
        target=hasWork?find('[data-file-action=save]'):find('[data-studio-list]:enabled')||find('[data-file-action=import]');
      }else if(id('tab-assets')?.getAttribute('aria-selected')==='true'){
        target=find('[data-asset=easyControls]:not([hidden]) input:enabled, [data-asset=inspector]:not([hidden]) [data-asset=fields] input:enabled');
      }else{
        target=id('scenario-spawn-name')||id('character-editor')?.elements.namedItem('name');
      }
      reveal(side,target);
    });
  }
  // ドロワーで開いた直後に、新しい作品や検査結果を覆わない。
  document.addEventListener('kbcs:studio-file-done',()=>{
    if(compact()&&!panel('left').hidden)panel('left').querySelector('.workspace-close').click();
  });
}

function watchErrors(error,fix){
  const repair=find('[data-studio-fix]');
  const update=()=>{repair.hidden=error.hidden||!error.textContent;};
  new MutationObserver(update).observe(error,{childList:true,attributes:true,attributeFilter:['hidden']});
  repair.addEventListener('click',fix);
  update();
}

function mountCharacter(){
  const choose=tab=>{
    if(id('tab-'+tab).getAttribute('aria-selected')!=='true')id('tab-'+tab).click();
  };
  const editor=id('character-editor');
  watchErrors(id('character-validation'),()=>{
    if(!['stats','analysis'].some(tab=>id('tab-'+tab)?.getAttribute('aria-selected')==='true'))choose('stats');
    const target=editor.querySelector('[aria-invalid=true]');
    const hit=id('character-hit-index');
    if(hit&&target?.name.startsWith('attacks.')){
      hit.value=target.name.split('.')[1];
      hit.dispatchEvent(new Event('input'));
    }
    focusEditor(target||editor);
  });
  find('[data-catalog-open]').addEventListener('click',()=>{
    choose('assets');
    reveal('left');
  },true);

  const asset=key=>find('[data-asset="'+key+'"]');
  const fix=id('studio-fix-asset');
  const update=()=>{id('studio-asset-help').hidden=asset('status').dataset.error!=='true';};
  new MutationObserver(update).observe(asset('status'),{attributes:true,attributeFilter:['data-error']});
  update();
  fix.addEventListener('click',()=>{
    choose('assets');
    const detail=asset('detailMode');
    if(detail&&detail.getAttribute('aria-pressed')!=='true')detail.click();
    asset('source').focus();
  });
}

function mountStage(){
  const edit=()=>{if(id('scenario-editor').hidden)id('scenario-view').click();};
  // 既存のフォーカス移動より先に、選択中の敵が編集できるよう右欄を開く。
  id('scenario-rows').addEventListener('click',event=>{
    if(event.target.closest('[data-row]'))reveal('right');
  },true);
  for(const action of ['add','undo']){
    id('scenario-'+action).addEventListener('click',()=>reveal('right'),true);
  }
  find('[data-scenario-return]').addEventListener('click',()=>{
    edit();
    if(id('scenario-selected').hidden)id('scenario-add').focus();
    else reveal('right',id('scenario-spawn-name'));
  });
  const error=id('scenario-error');
  watchErrors(error,()=>{
    edit();
    const {row,field}=error.dataset;
    if(row!==''){
      id('scenario-rows').rows[Number(row)]?.querySelector('[data-row]').click();
      reveal('right',id('scenario-spawn-'+field));
    }else{
      const limit=id('scenario-limits-'+field);
      if(limit)id('scenario-rules').open=true;
      reveal('left',limit||id('scenario-basic-'+field));
    }
  });
}

function mountPack(){
  const list=id('pack-list');
  new ResizeObserver(()=>{list.tabIndex=list.scrollWidth>list.clientWidth?0:-1;}).observe(list);
  // 作品パックの絞り込み・書き出しは、パネルを閉じたら本文の元の位置へ戻す。
  for(const side of ['left','right']){
    const dock=document.createElement('div');
    dock.className='studio-pack-dock';
    panel(side).querySelector('.workspace-panel-content').prepend(dock);
    const parts=Array.from(document.querySelectorAll('[data-studio-move="'+side+'"]'),node=>{
      const origin=document.createComment('作品パック');
      node.before(origin);
      return {node,origin};
    });
    const move=()=>{
      for(const {node,origin} of parts){
        if(panel(side).hidden){if(dock.contains(node))origin.after(node);}
        else if(!dock.contains(node))dock.append(node);
      }
    };
    new MutationObserver(move).observe(panel(side),{attributes:true,attributeFilter:['hidden']});
    move();
  }
}

document.addEventListener('DOMContentLoaded',()=>{
  if(id('pack-drafts'))mountPack();
  else{
    mountEditor();
    if(id('character-editor'))mountCharacter();
    else mountStage();
  }
});
