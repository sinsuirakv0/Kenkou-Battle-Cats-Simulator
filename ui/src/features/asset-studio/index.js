import {
  assetTypes, validateAssetTexts, parseAssetText, updateCell, createAssetProject, starterTexts,
  readLocalFiles, assetPose, paintPackets,
} from './project.js';
import {editEasy,mountEasyEditor} from './easy.js';
import {DEFAULT_FRAME_RATE} from '../motion/motion-engine.js';

export {validateAssetTexts};

function loadStyles(){
  if(document.querySelector('link[data-asset-studio-style]'))return;
  const link=document.createElement('link');
  link.rel='stylesheet';link.href=new URL('./style.css',import.meta.url).href;
  link.dataset.assetStudioStyle='';document.head.append(link);
}

export async function decodeImage(file){
  const url=URL.createObjectURL(file),image=new Image();
  image.src=url;
  try{await image.decode();return image;}
  catch{throw Error('PNGを開けません。画像を確認してください。');}
  finally{URL.revokeObjectURL(url);}
}

function exportText(type,text){
  parseAssetText(type,text);
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');
  link.download='character.'+type;link.href=url;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function bounds(project){
  const end=project.motions.local.maxFrame;
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const frame of new Set([0,Math.floor(end/2),end])){
    for(const packet of assetPose(project,frame)){
      for(let i=0;i<8;i+=2){
        const x=packet.positions[i],y=packet.positions[i+1];
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);
        minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      }
    }
  }
  if(!Number.isFinite(minX))return {x:0,y:0,width:100,height:100};
  return {x:(minX+maxX)/2,y:(minY+maxY)/2,width:Math.max(1,maxX-minX),height:Math.max(1,maxY-minY)};
}

export function mountAssetStudio(root,{onChange=()=>{},onStatus=()=>{},onFrame=()=>{},canExport=()=>true,localIO=true}={}){
  loadStyles();
  root.classList.add('asset-studio');
  root.innerHTML=`<div class="asset-columns">
    <div class="asset-studio asset-dock studio-panel" data-asset="left">
      <h3 class="studio-heading">手元の素材</h3>
      <div class="studio-toolbar">
        <button type="button" data-asset="open">素材を開く</button>
        <input data-asset="files" type="file" hidden multiple accept=".mamodel,.imgcut,.maanim,.png">
        <span data-asset="image">PNG未選択</span>
        <button type="button" data-asset="detach" hidden>画像を外す</button>
      </div>
      <label>ひな形の動き<select data-asset="preset">
        <option value="rotate">回転</option><option value="jump">上下移動</option><option value="still">静止画</option>
      </select></label>
      <button type="button" data-asset="new">ひな形を作成</button>
      <p class="studio-note">PNGを先に開くと、その大きさで作成します。下書きに画像は残りません。</p>
      <label>編集対象<select data-asset="type">
        <option value="mamodel">部位 .mamodel</option><option value="imgcut">分割 .imgcut</option><option value="maanim">動き .maanim</option>
      </select></label>
      <div data-asset="easyPick" hidden></div>
      <button type="button" data-asset="export">このファイルを書き出す</button>
      <p class="studio-note">各形式1点。テキスト計1 MiB、PNG 8 MiBまで。</p>
    </div>
    <div class="studio-panel" data-asset="center">
      <div class="studio-toolbar">
        <span class="asset-modes" role="group" aria-label="素材の編集方法">
          <button type="button" data-asset="easyMode" aria-pressed="true">かんたん</button>
          <button type="button" data-asset="detailMode" aria-pressed="false">詳細（元テキスト）</button>
        </span>
        <a href="/pages/studio-guide/#mamodel" data-asset="guide" data-studio-guide>部位の書き方</a>
      </div>
      <p class="studio-status" role="status" data-asset="status"></p>
      <p class="studio-note" data-asset="hint"></p>
      <div data-asset="easyCrop" hidden></div>
      <label class="asset-source-label" data-asset="detail" hidden>元テキスト（UTF-8）
        <textarea data-asset="source" rows="7" wrap="off" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ファイルを開くか、ひな形から始めてください。"></textarea>
      </label>
      <h3 class="studio-heading">プレビュー <span data-asset="summary"></span></h3>
      <div class="asset-stage">
        <canvas data-asset="canvas" aria-label="編集中のモデル・動きの簡易プレビュー"></canvas>
        <span data-asset="placeholder"></span>
      </div>
      <input type="range" data-asset="scrub" aria-label="表示フレーム" min="0" value="0" max="0">
      <div class="studio-toolbar">
        <button type="button" data-asset="play">再生</button>
        <button type="button" data-asset="prev" aria-label="前のフレーム">−1F</button>
        <label><input type="number" data-asset="frame" min="0" value="0" max="0" step="1" aria-label="フレーム番号">F</label>
        <button type="button" data-asset="next" aria-label="次のフレーム">＋1F</button>
        <span data-asset="end"></span>
      </div>
      <div class="studio-toolbar">
        <button type="button" data-asset="fit">全体表示</button>
        <label>倍率 <select data-asset="zoom">
          <option value="0.5">50%</option><option value="1" selected>100%</option><option value="2">200%</option><option value="4">400%</option>
        </select></label>
        <label><input type="checkbox" data-asset="outline">輪郭</label>
      </div>
      <p class="studio-note">30F/秒。PNG未選択時は輪郭のみ。JSでの編集用表示で、戦闘中の描画・合成とは異なる場合があります。</p>
    </div>
    <div class="asset-studio asset-dock studio-panel" data-asset="right">
      <div data-asset="easyControls" hidden></div>
      <div data-asset="inspector" hidden>
        <div class="studio-toolbar">
          <button type="button" data-asset="prevRow">前の行</button>
          <label>行 <input type="number" data-asset="line" min="1" step="1"></label>
          <button type="button" data-asset="nextRow">次の行</button>
          <strong data-asset="row"></strong>
        </div>
        <div class="asset-fields" data-asset="fields"></div>
      </div>
      <p class="studio-note" data-asset="empty"></p>
    </div>
  </div>`;
  // 左右へ移設しても、入力とイベントは初期化時の同じ要素を参照する。
  const nodes=new Map([...root.querySelectorAll('[data-asset]')].map(node=>[node.dataset.asset,node]));
  const el=key=>nodes.get(key);
  if(!localIO){el('open').remove();el('files').remove();el('export').remove();}
  function setPanels({left,right}={}){
    const docked=Boolean(left&&right);
    root.classList.toggle('asset-docked',docked);
    if(docked){
      if(el('left').parentNode!==left)left.append(el('left'));
      if(el('right').parentNode!==right)right.append(el('right'));
    }else{
      el('center').before(el('left'));el('center').after(el('right'));
    }
  }
  setPanels({left:document.querySelector('[data-studio-assets="left"]'),right:document.querySelector('[data-studio-assets="right"]')});
  const abort=new AbortController();
  const listen=(node,event,fn)=>node.addEventListener(event,fn,{signal:abort.signal});
  const click=(key,fn)=>listen(el(key),'click',fn);
  const source=el('source'),canvas=el('canvas'),ctx=canvas.getContext('2d');
  let texts=validateAssetTexts(),type=assetTypes[0],frame=0,project=null,image=null,view=null;
  let rows=[],record=0,visible=true,valid=false,revision=0,pending,pendingFields=true,playback,disposed=false;
  let poseBounds=null,screen;
  let detail=false,files={},previous=null;
  const easy=mountEasyEditor({el,listen,edit,undo,getFrame:()=>frame,select(index,at){
    record=index;
    if(at!==null){stop();seek(at);}
    else if(type==='mamodel'&&project)redraw();
  }});
  function editor(edited=false){
    const file=valid&&!detail?files[type]:null;
    el('detail').hidden=!detail;
    el('easyMode').setAttribute('aria-pressed',String(!detail));
    el('detailMode').setAttribute('aria-pressed',String(detail));
    el('guide').href='/pages/studio-guide/#'+type;
    el('guide').textContent={mamodel:'部位',imgcut:'分割',maanim:'動き'}[type]+'の書き方';
    if(!detail)el('inspector').hidden=true;
    easy.show({type,file,record,image:detail?null:image,project:detail?null:project,canUndo:!!previous,edited});
    const empty=detail?el('inspector').hidden:el('easyPick').hidden;
    el('empty').textContent=!empty?'':!valid?'詳細でエラーを修正してください。':
      '編集中の .'+type+' に調整できる行がありません。';
    canvas.classList.toggle('asset-pickable',!detail&&valid&&type==='mamodel'&&project?.model.parts.length>1);
    el('hint').textContent=detail?'':!valid?'「詳細（元テキスト）」で修正すると、かんたんに戻れます。':
      !Object.values(texts).some(Boolean)?'「ひな形を作成」で始められます。PNGなしでも試せます。':
      empty?'「編集対象」で別のファイルを選ぶか、素材を開いてください。':
      canvas.classList.contains('asset-pickable')?'部位はプレビューのクリックでも選べます。':'';
  }
  function changeMode(value){
    if(detail===value)return;
    flush();detail=value;
    if(detail){el('detail').hidden=false;showRecord(record);scrollSource();}
    editor();redraw();
  }
  function applyEdit(next,result,edited=true){
    ++revision;texts=next;source.value=texts[type];
    if(type==='maanim')frame=result.files.maanim.rows[record].values[0];
    compile({fields:false,result,edited});
    onChange({...texts});
  }
  function edit(group,index,row,changes){
    if(detail||!valid||record!==index||rows[index]!==row)return;
    try{
      const update=editEasy(texts,type,group,index,row,changes,image);
      if(!update)return;
      previous={text:texts[type],record};
      applyEdit(update.next,update.result);
    }catch(error){
      const message=error.message+' 変更は反映していません。';
      status(message,true);return message;
    }
  }
  function undo(){
    if(!previous||detail)return;
    const next={...texts,[type]:previous.text};
    const result=createAssetProject(next,image);
    const jump=record!==previous.record;
    record=previous.record;previous=null;
    applyEdit(next,result,!jump);
  }

  const max=()=>project?.motions.local.maxFrame??0;
  function status(message,error=false,notify=false){
    const node=el('status');
    node.dataset.error=String(error);node.textContent=message;
    if(notify)onStatus(message,error);
  }
  function stop(){
    cancelAnimationFrame(playback);playback=undefined;el('play').textContent='再生';
  }
  function refreshImage(){
    el('image').textContent=image?'PNG '+image.naturalWidth+'×'+image.naturalHeight:'PNG未選択';
    el('detach').hidden=!image;
  }
  function redraw(){
    if(!visible||disposed||!canvas.clientWidth||!canvas.clientHeight)return;
    const width=canvas.clientWidth,height=canvas.clientHeight,ratio=Math.min(2,devicePixelRatio||1);
    if(canvas.width!==Math.round(width*ratio))canvas.width=Math.round(width*ratio);
    if(canvas.height!==Math.round(height*ratio))canvas.height=Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);
    screen=null;
    if(!project){
      if(image){
        const fit=Math.min(width/image.naturalWidth,height/image.naturalHeight);
        const w=image.naturalWidth*fit,h=image.naturalHeight*fit;
        ctx.drawImage(image,(width-w)/2,(height-h)/2,w,h);
      }
      return;
    }
    const zoom=Math.min(width*.8/view.width,height*.8/view.height)*Number(el('zoom').value);
    const style=getComputedStyle(root),packets=assetPose(project,frame);
    const transform={x:width/2-view.x*zoom,y:height/2-view.y*zoom,zoom};
    ctx.strokeStyle=style.getPropertyValue('--color-primary');
    // 分割境界の外の画素が混ざらないよう、素材の拡大表示中だけ補間を切る。
    ctx.save();
    try{
      if(zoom>1)ctx.imageSmoothingEnabled=false;
      paintPackets(ctx,packets,image,{...transform,outline:el('outline').checked});
    }finally{ctx.restore();}
    if(!detail&&valid&&type==='mamodel'&&project.model.parts.length>1){
      screen={packets,...transform};
      const chosen=packets.find(packet=>packet.partIndex===record);
      if(chosen){
        ctx.strokeStyle=style.getPropertyValue('--color-accent');
        paintPackets(ctx,[chosen],null,transform);
      }
    }
  }
  // 描画済みの頂点を前面から調べる。空白や面積のない部位では選択を変えない。
  listen(canvas,'click',event=>{
    if(!screen||detail||!valid||type!=='mamodel')return;
    const {packets,x,y,zoom}=screen,rect=canvas.getBoundingClientRect();
    const px=((event.clientX-rect.left)*canvas.clientWidth/rect.width-x)/zoom;
    const py=((event.clientY-rect.top)*canvas.clientHeight/rect.height-y)/zoom;
    ctx.save();ctx.resetTransform();
    try{
      for(let i=packets.length-1;i>=0;i--){
        const {positions:p,partIndex}=packets[i];
        if((p[2]-p[0])*(p[5]-p[1])===(p[3]-p[1])*(p[4]-p[0]))continue;
        const path=new Path2D();path.moveTo(p[0],p[1]);
        for(let j=2;j<8;j+=2)path.lineTo(p[j],p[j+1]);
        path.closePath();
        if(ctx.isPointInPath(path,px,py)){stop();easy.choosePart(partIndex);break;}
      }
    }finally{ctx.restore();}
  });
  function seek(value,notify=true){
    frame=Math.min(max(),Math.max(0,Math.floor(value)||0));
    el('frame').value=el('scrub').value=frame;
    redraw();if(notify)onFrame(frame,max());
  }
  function controls(){
    for(const key of ['scrub','frame','prev','next','play'])el(key).disabled=!valid||!max();
    for(const key of ['fit','zoom','outline'])el(key).disabled=!valid||!project;
    el('scrub').max=el('frame').max=max();
    el('end').textContent=project?'/ '+max()+'F':'';
    el('summary').textContent=project?project.model.parts.length+'部位・'+project.imgcut.cuts.length+'分割':'';
    el('placeholder').textContent=image||project?'':'素材未選択';
    el('export').disabled=!texts[type].trim();
  }
  function showRecord(index){
    record=Math.max(0,Math.min(rows.length-1,index));
    const row=rows[record];
    el('inspector').hidden=!row;
    if(!row)return;
    el('prevRow').disabled=record===0;el('nextRow').disabled=record===rows.length-1;
    el('line').value=row.line+1;el('line').max=rows.at(-1).line+1;
    el('row').textContent=row.title;
    const fields=el('fields');fields.replaceChildren();
    row.names.forEach((name,i)=>{
      const label=document.createElement('label'),input=document.createElement('input');
      label.textContent=name;input.type='number';input.step=1;input.min=-2147483648;input.max=2147483647;
      input.value=row.values[i];input.dataset.cell=i;label.append(input);fields.append(label);
    });
  }
  function chooseLine(line){
    const index=rows.findIndex(row=>row.line>=line);
    const next=index<0?rows.length-1:index;
    if(next!==record)showRecord(next);
    if(rows[record])el('line').value=rows[record].line+1;
  }
  function scrollSource(){
    const row=rows[record];
    if(!row)return;
    const lines=source.value.split('\n');
    const start=lines.slice(0,row.line).join('\n').length+(row.line?1:0);
    source.setSelectionRange(start,start+lines[row.line].length);
    source.scrollTop=row.line*parseFloat(getComputedStyle(source).lineHeight)-source.clientHeight/2;
  }
  function inspect(){
    try{rows=texts[type].trim()?parseAssetText(type,texts[type]).rows:[];}
    catch{rows=[];}
    showRecord(0);
  }
  function compile({fit=false,fields=true,notify=true,result,edited=false}={}){
    clearTimeout(pending);pending=undefined;
    stop();
    try{
      result??=createAssetProject(texts,image);
      files=result.files;rows=files[type]?.rows??[];
      if(fields&&detail){
        showRecord(record);
        chooseLine(source.value.slice(0,source.selectionStart).split('\n').length-1);
      }
      const next=result.project;
      poseBounds=next&&(!view||fit)?bounds(next):null;
      if(!next||poseBounds)view=poseBounds;
      project=next;valid=true;
      if(!project)status('表示には .mamodel と .imgcut が必要です。動きを付ける場合は .maanim も開きます。');
      else status((texts.maanim.trim()?'動作':'静止画')+'を表示中。'+(image?'':'PNGを開くと画像に切り替わります。'));
    }catch(error){
      valid=false;
      files={};
      if(fields)inspect();
      status(error.message+(project?'（直前の有効な表示を保持）':''),true);
    }
    controls();editor(edited&&valid);seek(frame,notify);
  }
  function flush(){if(pending!==undefined)compile({fields:pendingFields});}
  function changed(next,fields){
    try{texts=validateAssetTexts({...texts,[type]:next});}
    catch(error){source.value=texts[type];status(error.message,true);return false;}
    ++revision;previous=null;stop();clearTimeout(pending);
    pendingFields=fields;
    if(fields)el('inspector').hidden=true;
    pending=setTimeout(flush,100);
    onChange({...texts});return true;
  }
  function load(next,nextImage,name,notify,metadata){
    const checked=validateAssetTexts(next);
    ++revision;previous=null;frame=0;view=null;project=null;image=nextImage;
    texts=checked;type=el('type').value=name;record=0;
    source.value=texts[type];source.setSelectionRange(0,0);
    el('zoom').value='1';refreshImage();compile({fit:true,notify});
    if(notify)onChange({...texts},metadata);
  }
  function applyCatalog({texts:next,image:nextImage=image,source,restore=false}){
    if(disposed)return false;
    if(restore&&((image&&image!==nextImage)||assetTypes.some(key=>texts[key]&&texts[key]!==next?.[key]))){
      throw Error('編集中の素材が変わりました。もう一度「参照素材を補う」を選んでください。');
    }
    createAssetProject(next,nextImage);
    const question=restore?'編集中のテキストはそのまま、不足している参照素材だけを補いますか？':
      '編集中の素材を既存キャラの素材に置き換えますか？';
    if((image||Object.values(texts).some(Boolean))&&!window.confirm(question))return false;
    load(next,nextImage,'mamodel',true,{replaced:[...assetTypes,'png'],source});
    return true;
  }
  function setValue(next,nextImage=null){load(next,nextImage,'mamodel',false);}
  function drawPose(context,{frame:at=0,x=0,y=0,zoom=1,facing=1}={}){
    flush();
    if(!project||!image||!valid||disposed)return false;
    paintPackets(context,assetPose(project,at,facing),image,{x,y,zoom});
    return true;
  }
  click('easyMode',()=>changeMode(false));click('detailMode',()=>changeMode(true));
  click('open',()=>el('files').click());
  listen(el('files'),'change',async event=>{
    const input=event.target,files=Array.from(input.files);
    input.value='';if(!files.length)return;
    const token=++revision;
    try{
      const {png,...updates}=await readLocalFiles(files);
      const nextImage=png?await decodeImage(png):image;
      if(disposed||token!==revision)return;
      const next={...texts,...updates};
      createAssetProject(next,nextImage);
      if(Object.keys(updates).some(key=>texts[key]&&texts[key]!==updates[key])&&!window.confirm('選択した形式の編集中テキストを置き換えますか？'))return;
      load(next,nextImage,Object.keys(updates)[0]??type,true,{replaced:[...Object.keys(updates),...(png?['png']:[])],localPng:png});
    }catch(error){if(token===revision)status('読込を中止しました。'+error.message,true,true);}
  });
  click('new',()=>{
    if(Object.values(texts).some(Boolean)&&!window.confirm('編集中の3形式をひな形に置き換えますか？'))return;
    load(starterTexts(image,el('preset').value),image,'mamodel',true,{replaced:[...assetTypes]});
  });
  click('detach',()=>load(texts,null,type,true,{replaced:['png']}));
  click('export',()=>{
    if(!canExport(type)){status('既存キャラを元にした素材はこの端末の下書き専用です。',true,true);return;}
    try{flush();exportText(type,texts[type]);status('character.'+type+' のダウンロードを開始しました。',false,true);}
    catch(error){status(error.message,true,true);}
  });
  listen(el('type'),'change',event=>{
    flush();previous=null;record=0;type=event.target.value;source.value=texts[type];source.setSelectionRange(0,0);
    if(valid){rows=files[type]?.rows??[];if(detail)showRecord(0);}else inspect();
    controls();editor();redraw();
  });
  listen(source,'input',()=>changed(source.value,true));
  for(const event of ['click','keyup'])listen(source,event,()=>{
    if(pending===undefined)chooseLine(source.value.slice(0,source.selectionStart).split('\n').length-1);
  });
  listen(el('fields'),'input',event=>{
    const input=event.target;
    if(!input.matches('input[data-cell]')||!input.validity.valid||!Number.isInteger(input.valueAsNumber))return;
    const row=rows[record],column=Number(input.dataset.cell);
    const next=updateCell(texts[type],row,column,input.valueAsNumber);
    source.value=next;
    if(changed(next,false)){row.values[column]=input.valueAsNumber;scrollSource();}
    else input.value=row.values[column];
  });
  listen(el('fields'),'focusout',event=>{
    const input=event.target;
    if(input.matches('input[data-cell]')&&(!input.validity.valid||input.value===''))inspect();
  });
  click('prevRow',()=>{showRecord(record-1);scrollSource();});
  click('nextRow',()=>{showRecord(record+1);scrollSource();});
  listen(el('line'),'change',event=>{chooseLine(Number(event.target.value)-1);scrollSource();});
  click('play',()=>{
    if(playback!==undefined){stop();return;}
    const start=performance.now(),initial=frame===max()?0:frame;
    el('play').textContent='停止';
    const tick=now=>{
      const at=(initial+Math.floor(Math.max(0,now-start)*DEFAULT_FRAME_RATE/1000))%(max()+1);
      if(at!==frame)seek(at);
      playback=requestAnimationFrame(tick);
    };
    playback=requestAnimationFrame(tick);
  });
  for(const key of ['scrub','frame'])listen(el(key),'input',event=>{
    stop();if(event.target.value!=='')seek(event.target.valueAsNumber);
  });
  listen(el('frame'),'change',()=>seek(frame));
  click('prev',()=>{stop();seek(frame-1);});click('next',()=>{stop();seek(frame+1);});
  click('fit',()=>{if(project){view=poseBounds??=bounds(project);el('zoom').value='1';redraw();}});
  for(const key of ['zoom','outline'])listen(el(key),'change',redraw);
  listen(document,'visibilitychange',()=>{if(document.hidden)stop();});
  const observer=new ResizeObserver(redraw);observer.observe(canvas);
  setValue(null);
  return {
    getValue:()=>({...texts}),getImage:()=>image,setValue,applyCatalog,setPanels,hasImage:()=>!!image,
    setVisible(value){
      visible=value;el('left').hidden=el('right').hidden=!visible;
      if(!visible){stop();easy.cancelDrag();}
      flush();redraw();
    },
    setFrame(value){flush();stop();seek(value,false);},drawPose,
    getMaxFrame(){flush();return valid&&project?max():null;},
    getBounds(){flush();return valid&&project&&image?{...(poseBounds??=bounds(project))}:null;},
    dispose(){disposed=true;++revision;stop();clearTimeout(pending);observer.disconnect();abort.abort();project=image=null;el('left').remove();el('right').remove();root.replaceChildren();},
  };
}
