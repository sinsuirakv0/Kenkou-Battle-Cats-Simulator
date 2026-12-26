// KBCSキャンプの仮想プロフィール編集。既存戦闘プロフィールと分離。
// 画面の操作・抽選を実行せず、変更済み入力だけを原子的 profile.edit に渡す。
const labels={6:'XP',22:'ネコカン',55:'ネコビタンA',56:'ネコビタンB',57:'ネコビタンC',92:'助手'};
const cannonNames=['にゃんこ城','スロウ砲','鉄壁砲','かみなり砲','水鉄砲','エンジェル砲','キャノンブレイク砲','呪い砲'];
function element(tag,attrs={},text=''){const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(v!==null&&v!==undefined)n.setAttribute(k,String(v));}if(text)n.textContent=text;return n;}
function group(root,name,open=false){const d=element('details',{class:'camp-live-group',open:open?'':null});d.append(element('summary',{},name));const grid=element('div',{class:'camp-live-grid'});d.append(grid);root.append(d);return grid;}
function setField(parent,label,field){const wrapper=element('label',{class:'camp-live-row'});wrapper.append(element('span',{},label),field);parent.append(wrapper);return field;}
function integerField(parent,label,path,value,min,max,editable=true){
 const i=element('input',{type:'number',step:'1',min,max,'data-camp-edit':path,'aria-label':label,required:''});
 i.value=String(Math.floor(Number(value)||0));i.disabled=!editable;return setField(parent,label,i);
}
function setValue(obj,path,value){let v=obj;const parts=path.split('.');for(const key of parts.slice(0,-1))v=v[key]??={};v[parts.at(-1)]=value;}
function readInteger(i){const v=i.valueAsNumber;if(!Number.isSafeInteger(v)||v<Number(i.min)||v>Number(i.max))throw Error(i.getAttribute('aria-label')+' の値が範囲外です');return v;}
export function mountCampSettings(root,{read,onApply,itemName=()=>null}){
 const form=root.querySelector('form'),fields=root.querySelector('#camp-live-fields'),output=root.querySelector('#camp-live-status'),refreshButton=root.querySelector('#camp-live-refresh'),submit=root.querySelector('#camp-live-apply');
 let baseline=new Map(),snapshot=null,activeOtoto=0,ototoFields=null,ototoSelect=null,dirty=false;
 const msg=(text,error=false)=>{output.textContent=String(text);output.dataset.error=String(error);};
 const disabled=state=>{fields.inert=state;refreshButton.disabled=state;submit.disabled=state;if(state)refreshButton.textContent='現在値に更新';};
 const fieldValue=i=>i.type==='number'?i.value:String(i.value);
 const controls=()=>[...fields.querySelectorAll('[data-camp-edit]')];
 function collect(){
  const patch={};
  for(const i of controls()){if(i.disabled||i.dataset.campEdit.startsWith('member.')||fieldValue(i)===baseline.get(i.dataset.campEdit))continue;setValue(patch,i.dataset.campEdit,readInteger(i));}
  const members=controls().filter(i=>i.dataset.campEdit.startsWith('member.'));
  if(members.some(i=>!i.disabled&&fieldValue(i)!==baseline.get(i.dataset.campEdit))){
    const ids=members.map(i=>i.value).filter(v=>v!=='').map(Number);
    if(new Set(ids).size!==ids.length)throw Error('同じ隊員を複数選択できません');
    patch.members=ids;
  }
  if(patch.misc?.ototo)patch.misc.ototo.id=activeOtoto;
  return patch;
 }
 function updateDirty(){dirty=controls().some(i=>!i.disabled&&fieldValue(i)!==baseline.get(i.dataset.campEdit));submit.disabled=!snapshot||!dirty;refreshButton.textContent=dirty?'変更を破棄':'現在値に更新';msg(dirty?'未反映の変更があります':'');}
 function capture(){baseline=new Map(controls().map(i=>[i.dataset.campEdit,fieldValue(i)]));dirty=false;submit.disabled=true;refreshButton.textContent='現在値に更新';}
 function drawOtoto(row){
  ototoFields.replaceChildren();
  if(!row)return;
  activeOtoto=row.id;
  const editable=Boolean(snapshot.expeditionIdle);
  integerField(ototoFields,'開発段階','misc.ototo.development',row.development,0,3,editable&&row.id>0);
  integerField(ototoFields,'主砲Lv','misc.ototo.level',row.level,1,row.maxLevel??30,editable);
  integerField(ototoFields,'土台Lv','misc.ototo.base',row.base,0,row.maxBase??20,editable&&row.id>0);
  integerField(ototoFields,'装飾Lv','misc.ototo.deco',row.deco,0,row.maxDeco??20,editable&&row.id>0);
 }
 function refresh(force=false,{clearMessage=true}={}){
  if(dirty&&!force)return false;
  const values=read();
  if(!values){snapshot=null;fields.replaceChildren();disabled(true);msg('キャンプデータを確認中');return false;}
  snapshot=values;
  const openGroups=new Set([...fields.querySelectorAll('details[open]>summary')].map(n=>n.textContent));
  const first=!fields.childElementCount;
  fields.replaceChildren();disabled(false);
  const g=group(fields,'基本',first||openGroups.has('基本'));
  integerField(g,'ネコカン','inventory.22',values.inventory?.[22],0,values.inventoryCaps?.[22]??9999999);
  integerField(g,'XP','inventory.6',values.inventory?.[6],0,values.inventoryCaps?.[6]??999999999);
  integerField(g,'ユーザーランク','userRank',values.userRank,0,999999,Boolean(values.expeditionIdle));
  integerField(g,'乱数シード','seed',values.seed,1,4294967295,Boolean(values.expeditionIdle));
  integerField(g,'仮想時刻（秒）','now',values.now,0,253402300799);
  const exp=group(fields,'ガマトト',first||openGroups.has('ガマトト'));
  integerField(exp,'レベル','level',values.level,1,Math.max(1,values.maxLevel??1),Boolean(values.expeditionIdle));
  integerField(exp,'探検P','points',values.points,0,values.pointsMax??0,Boolean(values.expeditionIdle));
  integerField(exp,'衣装番号','costume',values.costume,2,Math.max(2,...(values.costumeCaps??[2])),Boolean(values.expeditionIdle));
  integerField(exp,'探検残秒','remaining',values.remaining,0,values.remainingMax??0,Boolean(values.expeditionActive));
  for(const id of [55,56,57])integerField(exp,labels[id],'inventory.'+id,values.inventory?.[id],0,values.inventoryCaps?.[id]??9999);
  const roster=group(fields,'隊員',openGroups.has('隊員'));
  for(let slot=0;slot<(values.maxMembers??0);slot++){
    const i=element('select',{'data-camp-edit':'member.'+slot,'aria-label':'隊員 '+(slot+1)});
    const empty=element('option',{value:''},'なし');i.append(empty);
    for(const m of values.memberOptions??[])i.append(element('option',{value:m.id},(m.name??'隊員')+' #'+m.id));
    i.value=String(values.memberIds?.[slot]??'');i.disabled=!values.expeditionIdle;
    setField(roster,String(slot+1),i);
  }
  const misc=values.misc;
  if(misc){
   const sh=group(fields,'神社',openGroups.has('神社'));
   integerField(sh,'レベル','misc.shrineLevel',misc.shrineLevel,1,misc.maxLevel??70,Boolean(values.expeditionIdle));
   integerField(sh,'累計お布施XP','misc.shrineCumulativeXp',misc.shrineCumulativeXp,0,Number.MAX_SAFE_INTEGER,Boolean(values.expeditionIdle));
   const o=group(fields,'オトート',openGroups.has('オトート'));
   integerField(o,'助手','inventory.92',values.inventory?.[92],0,values.inventoryCaps?.[92]??5,Boolean(values.expeditionIdle));
   ototoSelect=element('select',{'aria-label':'編集する砲種','id':'camp-edit-cannon'});
   for(const row of misc.ototoRows??[])ototoSelect.append(element('option',{value:row.id},cannonNames[row.id]??'砲 '+row.id));
   if(!(misc.ototoRows??[]).some(row=>row.id===activeOtoto))activeOtoto=misc.ototo?.id??0;
   ototoSelect.value=String(activeOtoto);
   setField(o,'砲種',ototoSelect);
   ototoFields=element('div',{class:'camp-live-subgrid'});o.append(ototoFields);
   drawOtoto((misc.ototoRows??[]).find(row=>row.id===activeOtoto)??misc.ototo);
   ototoSelect.addEventListener('change',()=>{
     // Changing cannon with pending edits would silently discard them.
     if(dirty){ototoSelect.value=String(activeOtoto);msg('入力を反映するか変更を破棄してから砲種を切り替えてください',true);return;}
     const row=(snapshot.misc?.ototoRows??[]).find(v=>v.id===Number(ototoSelect.value));if(!row)return;
     drawOtoto(row);capture();
   });
  }
  const inv=group(fields,'開発素材',openGroups.has('開発素材'));
  for(const [raw,n] of Object.entries(values.inventory??{})){
    const id=Number(raw);if([6,22,55,56,57,92].includes(id))continue;
    integerField(inv,itemName(id)??('素材 #'+id),'inventory.'+id,n,0,values.inventoryCaps?.[id]??9999);
  }
  capture();if(clearMessage)msg('現在値を取得しました');
  return true;
 }
 fields.addEventListener('input',updateDirty);
 fields.addEventListener('change',event=>{if(event.target!==ototoSelect)updateDirty();});
 refreshButton.addEventListener('click',()=>refresh(true));
 form.addEventListener('submit',event=>{
  event.preventDefault();
  if(!snapshot||!dirty)return;
  try{
    const patch=collect();
    if(!Object.keys(patch).length){capture();msg('変更はありません');return;}
    const result=onApply(patch);
    if(result?.ok!==true){msg(result?.error??result?.reason??'変更できませんでした',true);return;}
    const focus=document.activeElement,focusPath=focus?.dataset?.campEdit,restoreFocus=form.contains(focus);
    refresh(true,{clearMessage:false});msg('反映しました');
    if(restoreFocus)(controls().find(c=>focusPath&&c.dataset.campEdit===focusPath&&!c.disabled)??refreshButton).focus({preventScroll:true});
  }catch(error){msg(error.message,true);}
 });
 disabled(true);
 return {refresh,hasChanges:()=>dirty,clear:()=>{dirty=false;snapshot=null;baseline.clear();fields.replaceChildren();disabled(true);msg('キャンプデータを確認中');}};
}
