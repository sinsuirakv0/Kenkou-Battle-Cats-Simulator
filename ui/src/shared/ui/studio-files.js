import {createSessionId} from '../browser/session-id.js';
import {confirmReferences,referenceHint,transferData} from './studio-transfer.js';

// 自作データは公式DB・編成・表示設定のいずれとも別の領域に置く。
export const studioFileLimit=2*1024*1024;
const reserved=new Set(['__proto__','constructor','prototype']);
const bytes=text=>new TextEncoder().encode(text).length;
function checkSize(text){
  if(typeof text!=='string'||bytes(text)>studioFileLimit)throw Error('自作データはUTF-8で2 MiB以下にしてください。');
}
function checkKind(kind){
  if(!['character','stage'].includes(kind))throw Error('自作データの種類が不正です。');
}
function checkData(value,depth=0){
  if(depth>32)throw Error('データの階層が深すぎます。');
  if(typeof value==='number'&&!Number.isFinite(value))throw Error('数値の範囲を確認してください。');
  if(!value||typeof value!=='object')return;
  for(const key of Object.keys(value)){
    if(reserved.has(key))throw Error('許可されていない項目があります。');
    checkData(value[key],depth+1);
  }
}
function named(value){
  if(!value||typeof value.name!=='string'||!value.name.trim()||value.name.length>120||/[\u0000-\u001f]/.test(value.name))
    throw Error('名前を1〜120文字で入力してください。');
  return value;
}
function decode(text,kind){
  checkKind(kind);checkSize(text);
  let file;
  try{file=JSON.parse(text.replace(/^\uFEFF/,''));}catch{throw Error('JSONを読み取れません。ファイルの形式を確認してください。');}
  if(file?.schemaVersion!==1||file.kind!==kind)throw Error('自作データの種類またはバージョンが違います。');
  if(Object.keys(file).some(key=>!['schemaVersion','kind','data','updatedAt'].includes(key)))
    throw Error('未対応の自作データ項目があります。');
  checkData(file.data);named(file.data);
  return file;
}
export function parseStudioFile(text,kind,validate=value=>value){
  const file=decode(text,kind);
  if(Object.hasOwn(file,'updatedAt'))throw Error('内部の保存履歴は読み込めません。JSON書出を使用してください。');
  const value=named(validate(file.data));
  if(transferData(kind,value)!==value)throw Error('外部ファイルには既存キャラの参照だけを指定してください。');
  return value;
}
export function serializeStudioFile(kind,data,validate=value=>value){
  checkKind(kind);checkData(data);
  const value=transferData(kind,named(validate(data)));
  const text=JSON.stringify({schemaVersion:1,kind,data:value});
  checkSize(text);return text;
}

export function createStudioStore(kind,storage){
  checkKind(kind);
  const prefix='kbcs:studio:v1:'+kind+':';
  const local=()=>storage??globalThis.localStorage;
  function key(id){
    if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(id))throw Error('保存先を選択してください。');
    return prefix+id;
  }
  function record(id){
    const text=local().getItem(key(id));
    if(text==null)throw Error('この保存データは見つかりません。');
    const value=decode(text,kind);
    if(!Number.isSafeInteger(value.updatedAt))throw Error('保存日時が不正です。');
    return value;
  }
  function checkRevision(id,previous){
    if(previous===null){
      // パックからの追加時は、読めない既存データも上書きしない。
      if(local().getItem(key(id))!=null)throw Error('同じ保存IDが使われています。もう一度追加してください。');
      return;
    }
    if(previous!==undefined&&record(id).updatedAt!==previous)
      throw Error('別の画面で変更されています。「別名保存」で現在の編集を残してください。');
  }
  return {
    list({includeData=false}={}){
      const entries=[],area=local();
      for(let i=0;i<area.length;i++){
        const item=area.key(i);if(!item?.startsWith(prefix))continue;
        const id=item.slice(prefix.length);
        try{
          const {data,updatedAt}=record(id);
          entries.push({id,updatedAt,name:data.name,side:data.side,...(includeData?{data}:{})});
        }catch{ /* 他の正常なデータは開けるようにする。 */ }
      }
      return entries.sort((a,b)=>b.updatedAt-a.updatedAt||a.id.localeCompare(b.id));
    },
    open(id,expected){
      const entry=record(id);
      if(expected!==undefined&&expected!==entry.updatedAt)
        throw Error('保存データが変更されました。一覧を更新してから選び直してください。');
      return entry.data;
    },
    save(data,id=createSessionId(),previous){
      checkRevision(id,previous);
      const updatedAt=Math.max(Date.now(),(previous??0)+1);
      // 外部向けの変換は行わず、元の素材を編集したテキストもこの端末だけに残す。
      checkData(data);named(data);
      const text=JSON.stringify({schemaVersion:1,kind,data,updatedAt});
      checkSize(text);
      try{local().setItem(key(id),text);}
      catch{throw Error('端末に保存できません。空き容量と保存設定を確認するか、JSONを書き出してください。');}
      return {id,updatedAt};
    },
    remove(id,previous){checkRevision(id,previous);local().removeItem(key(id));},
  };
}

export function mountStudioFiles(root,{kind,read,write,validate,onNew,onStatus=()=>{},jsonActions=true}){
  const store=createStudioStore(kind);
  root.classList.add('studio-files');
  root.innerHTML=`<div class="studio-toolbar studio-file-main">
    <button type="button" data-file-action="new">新規</button>
    <button type="button" class="is-primary" data-file-action="save">保存</button>
    <button type="button" data-file-action="copy" title="別データとして保存">別名保存</button>
  </div>
  <label class="studio-file-list">端末の下書き
    <select data-studio-list size="4"></select>
  </label>
  <p class="studio-note" data-studio-chosen></p>
  <div class="studio-toolbar">
    <button type="button" data-file-action="open">開く</button>
    <button type="button" data-file-action="remove">削除</button>
  </div>
  ${jsonActions?'<div class="studio-toolbar"><button type="button" data-file-action="import">JSON読込</button>'+
    '<button type="button" data-file-action="export">JSON書出</button>'+
    '<input type="file" accept=".json,application/json" hidden data-studio-import></div>':''}
  <output class="studio-file-state" aria-live="polite"></output>`;
  const select=root.querySelector('[data-studio-list]'),input=root.querySelector('[data-studio-import]');
  const state=root.querySelector('.studio-file-state');
  document.querySelector('[data-studio-file-state]')?.append(state);
  const chosen=root.querySelector('[data-studio-chosen]');
  function showChoice(){
    chosen.textContent=select.value?select.selectedOptions[0].title:'';
    chosen.hidden=!select.value;
  }
  select.addEventListener('change',showChoice);
  const action=name=>root.querySelector('[data-file-action="'+name+'"]');
  let active,changed=false,busy=false,entries=[];
  function status(message,error=false){
    onStatus(message,error);
    root.dispatchEvent(new Event('kbcs:studio-file-done',{bubbles:true}));
  }
  function prevent(event){event.preventDefault();event.returnValue=true;}
  function mark(value){
    if(value&&!changed)onStatus('');
    changed=value;
    if(value)window.addEventListener('beforeunload',prevent);
    else window.removeEventListener('beforeunload',prevent);
    const description=(changed?'未保存 ／ ':'')+(active?'編集中：'+active.name:'新しいデータ');
    if(state.textContent!==description)state.textContent=description;
    state.dataset.dirty=String(changed);
  }
  function discard(){return !changed||window.confirm('未保存の変更を破棄しますか？');}
  function refresh(){
    try{entries=store.list();}
    catch{entries=[];status('端末内の保存を利用できません。JSONの読込・書出は可能です。',true);}
    const old=select.value;
    select.replaceChildren(...entries.map(({id,name,side,updatedAt})=>{
      const label=(side==='ally'?'味方：':side==='enemy'?'敵：':'')+name;
      const option=new Option(label,id);
      option.title=(label.length>12?label+' ／ ':'')+'更新：'+new Date(updatedAt).toLocaleString('ja-JP');
      return option;
    }));
    if(!entries.length)select.append(new Option('保存データなし',''));
    select.size=Math.max(2,Math.min(5,entries.length));
    select.value=entries.some(item=>item.id===old)?old:entries[0]?.id??'';
    showChoice();
    select.disabled=action('open').disabled=action('remove').disabled=!entries.length;
  }
  async function adopt(value,writer=write){
    if(!discard())return false;
    await writer(named(validate(value)));
    active=undefined;mark(true);
    return true;
  }
  function current(){return named(validate(read()));}
  function save(copy){
    const value=current();
    const dest=copy?undefined:active;
    const saved=store.save(value,dest?.id,dest?.updatedAt);
    active={...saved,name:value.name};mark(false);refresh();select.value=active.id;showChoice();
    status('この端末に保存しました。');
  }
  async function download(){
    const value=current(),text=serializeStudioFile(kind,value);
    if(value.catalogSource&&!await confirmReferences([value]))return;
    const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;
    link.download='KBCS-'+kind+'-'+value.name.replace(/[\\/:*?"<>|]/g,'_')+'.json';
    link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    status('JSONのダウンロードを開始しました。');
  }
  async function run(task){
    if(busy)return;
    busy=true;
    try{await task();}catch(error){status(error.message||'自作データを処理できません。',true);}
    finally{busy=false;}
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('[data-file-action]');if(!button||button.disabled)return;
    run(async()=>{
      const selected=entries.find(item=>item.id===select.value);
      switch(button.dataset.fileAction){
        case 'new':
          if(!discard())return;
          await onNew();active=undefined;mark(false);status('');break;
        case 'save':save(false);break;
        case 'copy':save(true);break;
        case 'open':{
          if(!selected||!discard())return;
          const value=named(validate(store.open(selected.id)));
          await write(value);active=selected;mark(false);status('下書きを開きました。');break;
        }
        case 'remove':
          if(!selected||!window.confirm('端末内の「'+selected.name+'」を削除しますか？ 編集画面の内容は残ります。'))return;
          store.remove(selected.id,selected.updatedAt);
          if(active?.id===selected.id){active=undefined;mark(true);}
          refresh();status('端末から削除しました。');break;
        case 'import':input.click();break;
        case 'export':await download();break;
      }
    });
  });
  input?.addEventListener('change',()=>{
    const file=input.files[0];input.value='';if(!file)return;
    run(async()=>{
      if(file.size>studioFileLimit)throw Error('JSONは2 MiB以下にしてください。');
      const bytes=await file.arrayBuffer();
      let text;
      try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
      catch{throw Error('UTF-8のJSONを指定してください。');}
      const value=parseStudioFile(text,kind,validate);
      if(!await adopt(value))return;
      status('JSONを開きました。端末に残すには保存してください。'+(value.catalogSource?referenceHint:''));
    });
  });
  window.addEventListener('storage',event=>{
    if(!event.key||event.key.startsWith('kbcs:studio:v1:'+kind+':'))refresh();
  });
  mark(false);refresh();
  return {dirty:()=>mark(true),refresh,adopt};
}
