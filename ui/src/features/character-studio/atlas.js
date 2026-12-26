import {parseAssetText,readLocalFiles} from '../asset-studio/project.js';
import {holdCreatorDrag,creatorMoveReleased} from './pointer-drag.js';

const maxCuts=8192, pageSize=24, axisLimit=2147483647;
const coords=['x','y','width','height'];
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const noBounds={width:axisLimit,height:axisLimit};
const hasText=text=>typeof text==='string'&&Boolean(text.trim());
const localSource=source=>typeof source==='string'&&(/^(data:image\/png;base64,|blob:)/i).test(source);

function validArea(area,bounds=noBounds,allowEmpty=false){
  return coords.every(key=>Number.isInteger(area[key]))&&area.x>=0&&area.y>=0&&
    area.width>=(allowEmpty?0:1)&&area.height>=(allowEmpty?0:1)&&
    area.x+area.width<=bounds.width&&area.y+area.height<=bounds.height;
}

export function parseAtlasText(text,bounds){
  const {parsed}=parseAssetText('imgcut',text);
  if(bounds){
    const bad=parsed.cuts.find(cut=>!validArea(cut,bounds,true));
    if(bad)throw Error('切り出し #'+bad.index+' がPNGの範囲外です。');
  }
  return parsed;
}

function newAtlas(fileName){
  if(typeof fileName!=='string'||!fileName.trim()||/[\x00-\x1f\x7f]/.test(fileName))
    throw Error('PNGのファイル名を確認してください。');
  return '[imgcut]\n0\n'+fileName.trim()+'\n0\n';
}

// 番号はモデルやモーションから参照されるため、追加は末尾だけ。編集していない行は原文を保持する。
export function rewriteAtlas(text,{fileName,index,area,name,remove=false,bounds}){
  const original=hasText(text)?text:newAtlas(fileName);
  const {rows,parsed}=parseAssetText('imgcut',original);
  const isNew=index===rows.length;
  if(!Number.isInteger(index)||index<0||index>rows.length||(remove&&index!==rows.length-1))
    throw Error('切り出し番号を確認してください。');
  const lines=original.split('\n');
  const populated=lines.map((line,i)=>line.trim()?i:-1).filter(i=>i>=0);
  const countLine=populated[3],crlf=lines[countLine].endsWith('\r');
  if(remove){
    lines.splice(rows[index].line,1);
    lines[countLine]=lines[countLine].replace(/\d+/,String(rows.length-1));
  }else{
    if(!validArea(area,bounds))throw Error('幅と高さは1px以上にして、画像の内側に収めてください。');
    if(name!==undefined&&(typeof name!=='string'||name.length>120||/[\x00-\x1f\x7f]/.test(name)))
      throw Error('名前を改行なしの120文字以内で入力してください。');
    if(isNew){
      if(rows.length>=maxCuts)throw Error('切り出しは8192個までです。');
      const label=name?.trim();
      const part=coords.map(key=>area[key]).join(',')+(label?','+label:'')+(crlf?'\r':'');
      lines.splice(populated.at(-1)+1,0,part);
      lines[countLine]=lines[countLine].replace(/\d+/,String(rows.length+1));
    }else{
      const row=rows[index],line=lines[row.line],cells=line.split(',');
      coords.forEach((key,column)=>{
        if(area[key]!==row.values[column])cells[column]=cells[column].replace(/[+-]?\d+/,String(area[key]));
      });
      let next=cells.join(',');
      if(name!==undefined&&name.trim()!==parsed.cuts[index].name){
        const label=name.trim();
        next=cells.slice(0,4).join(',').replace(/\r$/,'')+(label?','+label:'')+(line.endsWith('\r')?'\r':'');
      }
      lines[row.line]=next;
    }
  }
  const next=lines.join('\n');
  parseAtlasText(next,bounds);
  return next;
}

// 座標を表示倍率に依存させず、元PNGのピクセル境界として扱う。
export function atlasPoint(client,{left,top,width,height},bounds){
  if(!width||!height)return null;
  return {
    x:Math.round(clamp((client.clientX-left)/width,0,1)*bounds.width),
    y:Math.round(clamp((client.clientY-top)/height,0,1)*bounds.height),
  };
}

export function atlasDragArea(kind,rect,start,end,bounds){
  if(kind==='new'){
    const x=Math.min(start.x,end.x),y=Math.min(start.y,end.y);
    return {x,y,width:Math.abs(start.x-end.x),height:Math.abs(start.y-end.y)};
  }
  if(kind==='move'){
    return {...rect,x:clamp(rect.x+end.x-start.x,0,bounds.width-rect.width),
      y:clamp(rect.y+end.y-start.y,0,bounds.height-rect.height)};
  }
  const dx=end.x-start.x,dy=end.y-start.y;
  let {x,y}=rect,right=x+rect.width,bottom=y+rect.height;
  if(kind.includes('w'))x=clamp(x+dx,0,right-1);
  if(kind.includes('e'))right=clamp(right+dx,x+1,bounds.width);
  if(kind.includes('n'))y=clamp(y+dy,0,bottom-1);
  if(kind.includes('s'))bottom=clamp(bottom+dy,y+1,bounds.height);
  return {x,y,width:right-x,height:bottom-y};
}

async function loadImage(source){
  const image=new Image();
  image.src=source;
  try{await image.decode();return image;}catch{throw Error('PNGを表示できません。画像を確認してください。');}
}

export async function decodeAtlasCut(file,bounds){
  if(!/\.imgcut$/i.test(file?.name??''))throw Error('imgcutファイルを選んでください。');
  if(file.size>1024*1024)throw Error('素材テキストは1 MiB以内にしてください。');
  let text;
  // 元のimgcutがBOMを含む場合もそのまま編集する。
  try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}
  catch{throw Error('.imgcut はUTF-8で読み込んでください。');}
  return {fileName:file.name,text,parsed:parseAtlasText(text,bounds)};
}

export async function decodeAtlasPng(file){
  if(!/\.png$/i.test(file?.name??''))throw Error('PNGファイルを選んでください。');
  const {png}=await readLocalFiles([file]); // PNGヘッダー・サイズ・解像度の共通制限を使う。
  if(!png)throw Error('PNGファイルを選んでください。');
  const sourceUrl=await new Promise((resolve,reject)=>{
    const read=new FileReader();
    read.onload=()=>resolve(read.result);
    read.onerror=()=>reject(Error('PNGを読み込めません。'));
    read.readAsDataURL(new Blob([file],{type:'image/png'}));
  });
  const image=await loadImage(sourceUrl);
  newAtlas(file.name);
  return {fileName:file.name,sourceUrl,width:image.naturalWidth,height:image.naturalHeight};
}

const rectanglePath=({x,y,width,height})=>'M'+x+' '+y+'h'+width+'v'+height+'h-'+width+'Z';
const trueMotion=files=>Array.isArray(files)?files.some(file=>hasText(file?.text??'')):Object.values(files??{}).some(file=>hasText(typeof file==='string'?file:file?.text??''));
const layoutInUse=project=>hasText(project?.modelText)||trueMotion(project?.motionFiles);
const coordinateLabel=['左 X','上 Y','幅','高さ'];

// 画素範囲と名前だけを変更し、他タブの作業値や親子関係には触らない。
export function mountCreatorAtlas(host,{getProject,updateProject}){
  const doc=host.ownerDocument;
  const listeners=[];
  const listen=(target,name,fn)=>{target.addEventListener(name,fn);listeners.push(()=>target.removeEventListener(name,fn));};
  host.classList.add('creator-atlas');
  host.innerHTML='<nav class="creator-section-jumps" aria-label="切り出し内の移動">'+
    '<a href="#creator-atlas-parts" data-creator-jump>素材・パーツ</a><a href="#creator-atlas-image" data-creator-jump>画像</a>'+
    '<a href="#creator-atlas-inspector" data-creator-jump>パーツ設定</a></nav>'+
    '<div class="creator-atlas-columns">'+
    '<section class="creator-atlas-list-section" id="creator-atlas-parts" aria-label="素材・パーツ" tabindex="-1">'+
    '<h3>パーツ <span data-atlas="count"></span></h3><div class="creator-atlas-tools" aria-label="切り出し操作">'+
    '<button type="button" data-atlas="openPng">PNGを開く</button><input type="file" data-atlas="png" accept=".png,image/png" hidden>'+
    '<button type="button" data-atlas="openCut">imgcutを開く</button><input type="file" data-atlas="cut" accept=".imgcut" hidden>'+
    '<button type="button" data-atlas="new" aria-pressed="false">範囲を追加</button>'+
    '<button type="button" data-atlas="pan" aria-pressed="false">表示位置を動かす</button><button type="button" data-atlas="undo">直前の編集を戻す</button>'+
    '</div><div class="creator-atlas-list" data-atlas="list"></div><div class="creator-atlas-pager" data-atlas="pager" hidden>'+
    '<button type="button" data-atlas="prev" aria-label="前のパーツ一覧">前</button><span data-atlas="page"></span>'+
    '<button type="button" data-atlas="next" aria-label="次のパーツ一覧">次</button></div><div data-creator-file-dock></div></section>'+
    '<section class="creator-atlas-work" id="creator-atlas-image" aria-label="スプライト画像" tabindex="-1"><div class="creator-atlas-sheetbar"><h3>スプライト画像</h3>'+
    '<label>表示 <select data-atlas="zoom"><option value="1">全体</option><option value="2">拡大 ×2</option><option value="4">拡大 ×4</option></select></label></div>'+
    '<div class="creator-atlas-scroll" data-atlas="scroll" tabindex="0" aria-label="画像の表示範囲"><p class="creator-atlas-empty" data-atlas="empty">自作のPNGを開いてください。</p>'+
    '<div class="creator-atlas-sheet" data-atlas="sheet" hidden><canvas data-atlas="image" aria-hidden="true" width="1" height="1"></canvas>'+
    '<svg data-atlas="overlay" aria-label="元のPNG上の切り出し位置" role="img" preserveAspectRatio="none">'+
    '<path data-atlas="boxes"></path><rect data-atlas="selected" hidden></rect><rect data-atlas="draft" hidden></rect>'+
    '<g data-atlas="handles" aria-hidden="true" hidden><circle></circle><circle></circle><circle></circle><circle></circle></g></svg></div></div>'+
    '<p data-atlas="asset" class="creator-atlas-file"></p></section>'+
    '<section class="creator-atlas-inspector" id="creator-atlas-inspector" aria-label="選択したパーツの編集" tabindex="-1"><h3 data-atlas="partTitle">パーツ設定</h3>'+
    '<p data-atlas="noPart">一覧か画像から選択できます。</p>'+
    '<form data-atlas="form" hidden><label class="creator-atlas-name">名前 <input data-atlas="name" type="text" maxlength="120"></label>'+
    '<div class="creator-atlas-coords">'+coords.map((key,i)=>'<label>'+coordinateLabel[i]+'<input data-atlas="'+key+
    '" type="number" inputmode="numeric" step="1" min="'+(i<2?'0':'1')+'" required></label>').join('')+
    '</div><div class="creator-atlas-tools"><button type="submit">適用</button>'+
    '<button type="button" data-atlas="remove">最後の範囲を削除</button></div>'+
    '<p class="creator-atlas-note" data-atlas="deleteHint" hidden>モデルや動きがある間は、番号を変える削除はできません。</p>'+
    '</form><button type="button" data-atlas="full">PNG全体を追加</button></section></div>'+
    '<p class="creator-atlas-status" data-atlas="status" role="status" aria-live="polite"></p>';
  const el=name=>host.querySelector('[data-atlas="'+name+'"]');
  let cuts=[],text='',parseError='',undo=null,index=-1,newMode=false,panMode=false,drag=null,page=0;
  let serial=0,imageSerial=0,pendingToken=0,sourcePng,image,bounds,destroyed=false,pending=false;
  const fitObserver=new ResizeObserver(fit);
  fitObserver.observe(el('scroll'));

  function message(text,error=false){
    const status=el('status');
    status.textContent=text;
    status.dataset.error=String(error);
  }

  function fit(){
    if(!bounds)return;
    const clientWidth=el('scroll').clientWidth;
    if(!clientWidth)return;
    const fit=Math.min(clientWidth/bounds.width,510/bounds.height,6);
    const scale=fit*Number(el('zoom').value);
    el('sheet').style.width=bounds.width*scale+'px';
    el('sheet').style.height=bounds.height*scale+'px';
    for(const dot of el('handles').children)dot.setAttribute('r',3.25/scale);
  }

  function drawRect(node,area){
    node.toggleAttribute('hidden',!area);
    if(!area)return;
    for(const key of coords)node.setAttribute(key,area[key]);
  }

  function refreshButtons(){
    el('new').disabled=!image||Boolean(parseError)||cuts.length>=maxCuts;
    el('new').setAttribute('aria-pressed',String(newMode));
    el('pan').disabled=!image;
    el('pan').setAttribute('aria-pressed',String(panMode));
    el('undo').disabled=!undo;
    el('zoom').disabled=!image;
    el('full').disabled=!image||Boolean(parseError)||cuts.length>=maxCuts;
    const locked=layoutInUse(getProject());
    el('remove').disabled=index<0||index!==cuts.length-1||locked;
    el('deleteHint').hidden=!locked;
  }

  function drawList(focus=false){
    const old=el('list').contains(doc.activeElement)?doc.activeElement.dataset.cut:undefined;
    const list=el('list'),fragment=doc.createDocumentFragment();
    page=clamp(page,0,Math.max(0,Math.ceil(cuts.length/pageSize)-1));
    for(const cut of cuts.slice(page*pageSize,(page+1)*pageSize)){
      const row=doc.createElement('button'),preview=doc.createElement('canvas'),label=doc.createElement('span');
      row.type='button';row.dataset.cut=cut.index;row.setAttribute('aria-pressed',String(cut.index===index));
      preview.width=44;preview.height=34;preview.setAttribute('aria-hidden','true');
      if(image&&bounds&&cut.width&&cut.height&&validArea(cut,bounds)){
        const ratio=Math.min(44/cut.width,34/cut.height),w=cut.width*ratio,h=cut.height*ratio;
        const ctx=preview.getContext('2d');
        ctx.imageSmoothingEnabled=false;
        ctx.drawImage(image,cut.x,cut.y,cut.width,cut.height,(44-w)/2,(34-h)/2,w,h);
      }
      label.textContent='#'+cut.index+' '+(cut.name||'名前なし');
      row.append(preview,label);
      fragment.append(row);
    }
    if(!cuts.length){
      const empty=doc.createElement('p');empty.className='creator-atlas-note';
      empty.textContent='範囲を追加すると、ここに並びます。';fragment.append(empty);
    }
    list.replaceChildren(fragment);
    const restore=focus?index:old;
    if(restore!==undefined&&restore>=0){
      const button=list.querySelector('[data-cut="'+Number(restore)+'"]');
      if(button&&Number(doc.activeElement?.dataset.cut)!==Number(restore))button.focus({preventScroll:true});
    }
    const pages=Math.max(1,Math.ceil(cuts.length/pageSize));
    el('pager').hidden=pages===1;
    el('prev').disabled=page===0;
    el('next').disabled=page===pages-1;
    el('page').textContent=(page+1)+' / '+pages;
    el('count').textContent=cuts.length+'個';
  }

  function render({drawPaths=true,focusList=false}={}){
    if(drawPaths)el('boxes').setAttribute('d',cuts.filter(cut=>cut.width&&cut.height).map(rectanglePath).join(''));
    const cut=cuts[index];
    drawRect(el('selected'),cut);
    el('handles').toggleAttribute('hidden',!image||!cut?.width||!cut?.height);
    if(cut)Array.from(el('handles').children).forEach((dot,i)=>{
      dot.setAttribute('cx',cut.x+(i%2)*cut.width);
      dot.setAttribute('cy',cut.y+Math.floor(i/2)*cut.height);
    });
    drawRect(el('draft'),null);
    drawList(focusList);
    el('form').hidden=!cut;
    el('noPart').hidden=Boolean(cut);
    el('partTitle').textContent=cut?'パーツ #'+cut.index:'パーツ設定';
    if(cut){
      el('name').value=cut.name;
      for(const key of coords)el(key).value=cut[key];
    }
    refreshButtons();
  }

  function parseText(next){
    try{
      cuts=hasText(next)?parseAtlasText(next).cuts:[];
      parseError='';
      if(index>=cuts.length)index=cuts.length-1;
      if(index===-1&&cuts.length)index=0;
    }catch(error){cuts=[];index=-1;parseError=error.message;}
  }

  function drawWarning(){
    if(parseError){message(parseError+' imgcutの差し替えか、詳細タブでの修正が必要です。',true);return;}
    if(bounds){
      const bad=cuts.find(cut=>!validArea(cut,bounds,true));
      if(bad)message('範囲 #'+bad.index+' が画像の外にあります。座標を修正するか、対応するPNGを開いてください。',true);
    }
  }

  async function showImage(png){
    const token=++imageSerial;
    image=bounds=undefined;
    el('sheet').hidden=true;
    el('empty').hidden=false;
    el('asset').textContent='';
    el('image').width=el('image').height=1;
    if(!png){
      el('empty').textContent='自作のPNGを開いてください。';
      render();
      return;
    }
    el('empty').textContent='画像を読み込み中…';
    render();
    try{
      // 既存のプレビューが既にデコードした画像は再取得しない。
      const decoded=png.image?.naturalWidth?png.image:localSource(png.sourceUrl)?await loadImage(png.sourceUrl):null;
      if(!decoded)throw Error('表示するには自作のPNGを開いてください。');
      if(destroyed||token!==imageSerial)return;
      const width=decoded.naturalWidth,height=decoded.naturalHeight;
      if(width>8192||height>8192||width*height>16*1024*1024)throw Error('画像がPNGの作業上限を超えています。');
      image=decoded;bounds={width,height};
      // 渡されたデコード済み画像はCanvasにコピーし、srcの再取得を起こさない。
      const canvas=el('image');
      canvas.width=width;canvas.height=height;
      canvas.getContext('2d').drawImage(decoded,0,0);
      el('overlay').setAttribute('viewBox','0 0 '+width+' '+height);
      el('empty').hidden=true;el('sheet').hidden=false;
      el('asset').textContent=(png.fileName||'PNG')+'  '+width+' × '+height+' px';
      fit();render();drawWarning();
    }catch(error){
      if(destroyed||token!==imageSerial)return;
      el('empty').textContent=error.message;
      message(error.message,true);
      render();
    }
  }

  function setNewMode(value){
    newMode=value;
    if(value)setPanMode(false);
    el('sheet').dataset.add=String(value);
    refreshButtons();
    if(value)message('画像上で切り出す範囲をドラッグしてください。');
  }

  function setPanMode(value){
    panMode=value;
    if(value)setNewMode(false);
    el('sheet').dataset.pan=String(value);
    refreshButtons();
    if(value)message('ドラッグで画像の表示位置を動かせます。');
  }

  function refresh({reset=false}={}){
    if(reset){++serial;undo=null;index=-1;page=0;setNewMode(false);setPanMode(false);}
    const project=getProject()??{},next=project.imgcutText??'',png=project.png;
    const sameImage=(sourcePng?.sourceUrl===png?.sourceUrl&&sourcePng?.image===png?.image&&sourcePng?.fileName===png?.fileName);
    cancelDrag();
    if(next!==text){++serial;undo=null;text=next;parseText(text);message('');}
    else if(reset&&cuts.length)index=0;
    if(!sameImage){++serial;sourcePng=png;undo=null;setNewMode(false);setPanMode(false);message('');showImage(png);}
    else{render();drawWarning();}
  }

  function select(at,options={}){
    if(!cuts[at])return;
    index=at;page=Math.floor(index/pageSize);
    render({drawPaths:false,...options});
  }

  function commit(next,selected,metadata){
    if(updateProject({imgcutText:next},metadata)===false)throw Error('範囲を反映できませんでした。素材の容量や状態を確認してください。');
    ++serial;
    text=next;parseText(text);
    index=clamp(selected,-1,cuts.length-1);
    page=index<0?0:Math.floor(index/pageSize);
    render();
  }

  function edit(area,at=index,name,remove=false){
    const previous=text,selected=index;
    // 既存の範囲を直している途中なら、他の不正範囲があっても一つずつ修正できる。
    if(!remove&&!validArea(area,bounds))throw Error('幅と高さは1px以上にして、画像の内側に収めてください。');
    if(remove&&layoutInUse(getProject()))throw Error('モデルや動きがある間は最後の範囲も削除できません。');
    const next=rewriteAtlas(previous,{fileName:sourcePng?.fileName||'character.png',index:at,area,name,remove});
    if(next===previous)return;
    commit(next,remove?at-1:at);
    undo={previous,selected};
    refreshButtons();
    message(remove?'最後の範囲を削除しました。':'#'+at+' の範囲を反映しました。');
    drawWarning();
  }

  function create(area){
    try{
      edit(area,cuts.length,'パーツ '+(cuts.length+1));
      setNewMode(false);
    }catch(error){message(error.message,true);}
  }

  async function openPicked(input,type){
    const file=input.files?.[0];
    input.value='';
    if(!file)return;
    const previous=serial,token=++pendingToken;
    const stale=()=>destroyed||previous!==serial||token!==pendingToken;
    pending=true;
    host.setAttribute('aria-busy','true');
    message((type==='png'?'PNG':'imgcut')+'を読み込み中…');
    try{
      if(type==='png'){
        const png=await decodeAtlasPng(file);
        if(stale())return;
        if(cuts.length&&image&&!window.confirm('画像を置き換えますか？ 切り出し範囲とパーツ番号は保持します。')){message('');return;}
        if(!parseError&&hasText(text))parseAtlasText(text,png);
        if(updateProject({png},{replaced:['png']})===false)throw Error('PNGを反映できませんでした。');
      }else{
        const {text:imgcut,parsed:next,fileName}=await decodeAtlasCut(file,bounds);
        if(stale())return;
        if(layoutInUse(getProject())&&(!cuts.length||next.cuts.length<cuts.length))
          throw Error('組み立て済みの番号を減らせません。先にモデル・動きの構成を確認してください。');
        if(hasText(text)&&text!==imgcut&&!window.confirm('切り出しを置き換えますか？ パーツ番号が同じ画像に対応することを確認してください。')){message('');return;}
        if(imgcut!==text&&updateProject({imgcutText:imgcut},{replaced:['imgcut'],fileNames:{imgcut:fileName}})===false)
          throw Error('imgcutを反映できませんでした。素材の容量や状態を確認してください。');
      }
      refresh();
      message(type==='png'?'PNGを開きました。 範囲を追加できます。':'imgcutを開きました。');
    }catch(error){if(!stale())message(error.message,true);}
    finally{
      // 読み込み中に新しい選択へ進んだ場合は、その操作の状態を上書きしない。
      if(token===pendingToken){pending=false;host.removeAttribute('aria-busy');}
    }
  }

  function resizeKind(point,cut,rect){
    if(!cut?.width||!cut?.height)return null;
    const dx=8*bounds.width/rect.width,dy=8*bounds.height/rect.height;
    const corner=(x,y)=>Math.abs(point.x-x)<=dx&&Math.abs(point.y-y)<=dy;
    if(corner(cut.x,cut.y))return 'nw';
    if(corner(cut.x+cut.width,cut.y))return 'ne';
    if(corner(cut.x,cut.y+cut.height))return 'sw';
    if(corner(cut.x+cut.width,cut.y+cut.height))return 'se';
    return null;
  }
  function cancelDrag(){
    if(!drag)return;
    const id=drag.id;
    drag=null;
    drawRect(el('draft'),null);
    if(el('sheet').hasPointerCapture(id))el('sheet').releasePointerCapture(id);
  }

  function point(event){
    return bounds?atlasPoint(event,el('sheet').getBoundingClientRect(),bounds):null;
  }
  listen(el('sheet'),'pointerdown',event=>{
    if(event.button!==0||!image||drag||pending)return;
    if(panMode){
      const scroller=el('scroll');
      drag={id:event.pointerId,pointerType:event.pointerType,kind:'pan',clientX:event.clientX,clientY:event.clientY,left:scroller.scrollLeft,top:scroller.scrollTop};
      el('sheet').setPointerCapture(event.pointerId);
      event.preventDefault();return;
    }
    if(parseError)return;
    const start=point(event);
    if(!start)return;
    let active=cuts[index],kind='new';
    if(!newMode){
      const hits=cut=>cut.width&&cut.height&&start.x>=cut.x&&start.x<cut.x+cut.width&&start.y>=cut.y&&start.y<cut.y+cut.height;
      kind=resizeKind(start,active,el('sheet').getBoundingClientRect());
      if(!kind){
        active=(active&&hits(active)?active:cuts.findLast(hits));
        kind=active?'move':'new';
      }
    }
    if(kind==='new'&&cuts.length>=maxCuts)return;
    if(kind!=='new')select(active.index);
    drag={id:event.pointerId,pointerType:event.pointerType,kind,active,start,clientX:event.clientX,clientY:event.clientY};
    el('sheet').setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  function move(event){
    if(drag?.id!==event.pointerId)return;
    if(creatorMoveReleased(drag,event)){cancelDrag();return;}
    if(drag.kind==='pan'){
      const scroller=el('scroll');
      const scale=scroller.offsetWidth?scroller.getBoundingClientRect().width/scroller.offsetWidth:1;
      scroller.scrollLeft=drag.left+(drag.clientX-event.clientX)/scale;
      scroller.scrollTop=drag.top+(drag.clientY-event.clientY)/scale;
      return;
    }
    const end=point(event);
    drag.moved=drag.moved||Math.hypot(event.clientX-drag.clientX,event.clientY-drag.clientY)>=3;
    if(drag.moved&&end)drawRect(el('draft'),atlasDragArea(drag.kind,drag.active,drag.start,end,bounds));
  }
  function up(event){
    if(drag?.id!==event.pointerId)return;
    const {kind,active,start}=drag,end=point(event);
    const moved=drag.moved||Math.hypot(event.clientX-drag.clientX,event.clientY-drag.clientY)>=3;
    cancelDrag();
    if(kind==='pan'||!moved||!end)return;
    const area=atlasDragArea(kind,active,start,end,bounds);
    if(!area.width||!area.height)return;
    if(kind==='new')create(area);
    else try{edit(area,active.index);}catch(error){message(error.message,true);}
  }
  function cancel(event){if(drag?.id===event.pointerId)cancelDrag();}
  function lost(event){
    if(drag?.id!==event.pointerId)return;
    if(holdCreatorDrag(drag,event)){drag.captureLost=true;return;}
    cancelDrag();
  }
  const outside=handler=>event=>{if(drag?.captureLost&&!el('sheet').contains(event.target))handler(event);};
  listen(el('sheet'),'pointermove',move);
  listen(el('sheet'),'pointerup',up);
  listen(el('sheet'),'pointercancel',cancel);
  listen(el('sheet'),'lostpointercapture',lost);
  listen(doc.defaultView,'pointermove',outside(move));
  listen(doc.defaultView,'pointerup',outside(up));
  listen(doc.defaultView,'pointercancel',outside(cancel));
  listen(doc.defaultView,'blur',cancelDrag);
  listen(doc,'keydown',event=>{
    if(event.key!=='Escape'||event.isComposing||(!drag&&!host.contains(doc.activeElement)))return;
    if(drag||newMode||panMode){cancelDrag();setNewMode(false);setPanMode(false);message('画像の操作を取り消しました。');}
  });

  listen(el('new'),'click',()=>setNewMode(!newMode));
  listen(el('pan'),'click',()=>setPanMode(!panMode));
  listen(el('full'),'click',()=>{if(bounds)create({x:0,y:0,...bounds});});
  listen(el('zoom'),'change',fit);
  listen(el('openPng'),'click',()=>el('png').click());
  listen(el('openCut'),'click',()=>el('cut').click());
  listen(el('png'),'change',()=>openPicked(el('png'),'png'));
  listen(el('cut'),'change',()=>openPicked(el('cut'),'imgcut'));
  listen(el('list'),'click',event=>{
    const button=event.target.closest('[data-cut]');
    if(button)select(Number(button.dataset.cut),{focusList:true});
  });
  listen(el('prev'),'click',()=>{page--;drawList();});
  listen(el('next'),'click',()=>{page++;drawList();});
  listen(el('form'),'submit',event=>{
    event.preventDefault();
    if(index<0)return;
    const area=Object.fromEntries(coords.map(key=>[key,el(key).valueAsNumber]));
    try{edit(area,index,el('name').value);}catch(error){message(error.message,true);}
  });
  listen(el('undo'),'click',()=>{
    if(!undo)return;
    const {previous,selected}=undo;
    if((hasText(previous)?parseAtlasText(previous).cuts.length:0)<cuts.length&&layoutInUse(getProject())){
      message('組み立て済みのパーツ番号を消す操作は戻せません。',true);return;
    }
    try{commit(previous,selected);undo=null;refreshButtons();message('直前の範囲・名前の編集を戻しました。');}
    catch(error){message(error.message,true);}
  });
  listen(el('remove'),'click',()=>{
    if(!cuts[index]||index!==cuts.length-1)return;
    try{edit(cuts[index],index,undefined,true);}catch(error){message(error.message,true);}
  });

  refresh();
  return {refresh,suspend:cancelDrag,destroy(){destroyed=true;++serial;++imageSerial;cancelDrag();fitObserver.disconnect();listeners.splice(0).forEach(remove=>remove());el('image').width=el('image').height=1;}};
}
