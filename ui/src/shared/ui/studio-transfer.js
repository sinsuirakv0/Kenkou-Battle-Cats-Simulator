// 端末の下書きと外部ファイルは区別する。編集後も元の素材由来の形式を移さない。
export function transferData(kind,data){
  if(kind!=='character'||!Object.hasOwn(data,'catalogSource'))return data;
  const types=data.catalogSource?.types;
  if(!Array.isArray(types)||!types.length||types.some(type=>!['mamodel','imgcut','maanim','png'].includes(type)))
    throw Error('既存キャラの素材参照を確認してください。');
  const suppressMotions=types.includes('maanim')&&Object.hasOwn(data,'motions');
  if((!data.assets||!types.some(type=>data.assets[type]))&&!suppressMotions)return data;
  const clean={...data};
  if(suppressMotions)delete clean.motions;
  const assets={...data.assets};
  for(const type of types)if(Object.hasOwn(assets,type))assets[type]='';
  return {...clean,assets:Object.values(assets).some(Boolean)?assets:null};
}

export function referenceLabel(source){
  const motion=source.motion==='static'?'静止画':'動き '+source.motion;
  return source.region.toUpperCase()+' '+source.version+'（'+source.revision.slice(0,7)+'） ／ '+
    (source.kind==='unit'?'味方':'敵')+' ID '+source.id+(source.kind==='unit'?'・第'+(source.form+1)+'形態':'')+
    '・'+motion+' ／ '+
    source.types.map(type=>type==='png'?'PNG':'.'+type).join('・');
}

export const referenceHint='元の素材とその編集内容は含みません。同じ版の素材が端末にある場合だけ、素材編集の「参照素材を補う」で元の素材を読み込めます。';

// 長い名前や複数の作品でも、対象を省略せず確認してから書き出す。
export async function confirmReferences(values){
  const affected=values.filter(value=>value.catalogSource);
  if(!affected.length)return true;
  const dialog=document.createElement('dialog');
  dialog.className='studio-reference-dialog';
  dialog.setAttribute('aria-labelledby','studio-reference-title');
  dialog.innerHTML=`<h2 id="studio-reference-title">既存キャラの素材は参照だけを書き出します</h2>
    <p>次の素材を元にした編集は、この端末の下書きに保存してください。移動先で編集後の見た目は復元できません。</p>
    <ul></ul><p>自作の素材と能力値は書き出せます。同じ版の既存素材は、移動先で手動で読み込みます。</p>
    <form method="dialog" class="studio-toolbar">
      <button type="submit" value="cancel" autofocus>キャンセル</button>
      <button type="submit" value="share" class="is-primary">既存素材を除いて書き出す</button>
    </form>`;
  for(const {name,catalogSource} of affected){
    const item=document.createElement('li');
    item.textContent=name+'：'+referenceLabel(catalogSource);
    dialog.querySelector('ul').append(item);
  }
  const closed=new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='share'),{once:true}));
  document.body.append(dialog);
  try{dialog.showModal();return await closed;}
  finally{dialog.remove();}
}
