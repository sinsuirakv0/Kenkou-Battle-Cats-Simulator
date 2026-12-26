import {parseAssetText,paintPackets} from '../asset-studio/project.js';
import {holdCreatorDrag,creatorMoveReleased} from './pointer-drag.js';
import {buildNativeDrawPackets} from '../motion/motion-engine.js';
import {addRigPart,animatedFields,buildRigProject,buildRigTransition,canParent,defaultRigMotion,editRigKeys,editRigRest,
  hasAnimatedParents,maxRigFrame,readRigParents,restFields,rigLocalDelta,rigMotionPatch,rigMotionSlots,
  rigMotionTexts,rigSources,rigTransitionFrame} from './rig-model.js';

const number=(input,fallback=0)=>input.value===''?fallback:Math.floor(input.valueAsNumber);
const clamp=(value,lo,hi)=>Math.max(lo,Math.min(hi,value));
const partTitle=(part,cuts)=>part.name||(part.id<0?'基準点':cuts[part.imageIndex]?.name||'部位 '+part.index);
const cutTitle=cut=>cut.name||'パーツ '+cut.index;
const slotTitle=key=>rigMotionSlots.find(([slot])=>slot===key)?.[1]??'';

export function rigHitQuad(points,x,y){
  let side=0,area=0;
  for(let i=0;i<8;i+=2){
    const j=(i+2)%8,cross=(points[j]-points[i])*(y-points[i+1])-(points[j+1]-points[i+1])*(x-points[i]);
    area+=points[i]*points[j+1]-points[j]*points[i+1];
    if(Math.abs(cross)<1e-7)continue;
    const sign=Math.sign(cross);
    if(side&&side!==sign)return false;
    side=sign;
  }
  return side!==0&&Math.abs(area)>1e-6;
}

export function mountCreatorRig(host,{getProject,updateProject}){
  const controller=new AbortController();
  const on=(node,event,handler)=>node.addEventListener(event,handler,{signal:controller.signal});
  host.classList.add('creator-rig');
  host.innerHTML='<nav class="creator-section-jumps" aria-label="組み立て内の移動">'+
    '<a href="#creator-rig-parts" data-creator-jump>パーツ</a><a href="#creator-rig-preview" data-creator-jump>キャンバス</a>'+
    '<a href="#creator-rig-inspector" data-creator-jump>部位設定</a><a href="#creator-rig-timeline" data-creator-jump>タイムライン</a></nav>'+
    '<div class="rig-workspace"><aside class="rig-panel rig-parts" id="creator-rig-parts" aria-label="切り出したパーツ" tabindex="-1"><h3>切り出したパーツ</h3>'+
    '<input class="rig-search" type="search" placeholder="パーツを検索" aria-label="パーツを検索" data-rig="search">'+
    '<div class="rig-cuts" data-rig="cuts"></div><button type="button" data-rig="more" hidden>さらに表示</button>'+
    '<button type="button" data-rig="duplicate" disabled>同じ画像の部位を追加</button><div data-creator-file-dock></div></aside>'+
    '<section class="rig-center" id="creator-rig-preview" aria-label="キャラ組み立てキャンバス" tabindex="-1">'+
    '<div class="rig-toolbar"><div class="rig-modes" role="group" aria-label="操作する姿勢">'+
    '<button type="button" data-mode="rest" aria-pressed="true">組み立て</button><button type="button" data-mode="motion" aria-pressed="false">モーション</button></div>'+
    '<button type="button" data-rig="fit">全体表示</button>'+
    '<label class="rig-zoom">拡大 <input type="range" min="10" max="400" value="100" step="5" data-rig="zoom" aria-label="キャンバスの拡大率"> <output data-rig="zoomLabel"></output></label></div>'+
    '<div class="rig-stage" data-rig="stage"><canvas data-rig="canvas" tabindex="0" aria-label="キャラ組み立てキャンバス。選択中の部位は矢印キーで移動できます。"></canvas>'+
    '<div class="rig-stage-note" data-rig="stageNote"></div></div></section>'+
    '<aside class="rig-panel rig-inspector" id="creator-rig-inspector" aria-label="部位の設定" tabindex="-1"><h3>部位の設定</h3><label>部位 <select data-rig="part"></select></label>'+
    '<label>親 <select data-rig="parent"></select></label><p class="rig-note" data-rig="parentNote"></p><div class="rig-fields" data-rig="fields"></div></aside>'+
    '<section class="rig-timeline" id="creator-rig-timeline" data-rig="timeline" aria-label="モーションのタイムライン" tabindex="-1">'+
    '<div class="rig-timeline-slots"><span>モーション</span><div role="group" aria-label="編集中のモーション" data-rig="slots"></div>'+
    '<span data-rig="slotStatus"></span></div>'+
    '<div data-rig="frameEditor" hidden><div class="rig-timeline-actions">'+
    '<button type="button" data-rig="previous" aria-label="前のフレーム">−1F</button><button type="button" data-rig="play">再生</button>'+
    '<button type="button" data-rig="next" aria-label="次のフレーム">＋1F</button>'+
    '<label><input type="number" value="0" min="0" max="18000" step="1" data-rig="frame" aria-label="フレーム番号"> F</label>'+
    '<button type="button" data-rig="addKey">位置・回転のキーを追加</button><button type="button" data-rig="removeKey">このFのキーを削除</button></div>'+
    '<div class="rig-track"><input type="range" value="0" min="0" max="30" step="1" data-rig="seek" aria-label="タイムラインのフレーム"><div data-rig="markers" class="rig-markers"></div></div></div>'+
    '<div class="rig-transition"><div class="rig-transition-controls"><strong>切り替えプレビュー</strong>'+
    '<label>元 <select data-rig="transitionFrom" aria-label="切り替え元モーション"></select></label>'+
    '<label>先 <select data-rig="transitionTo" aria-label="切り替え先モーション"></select></label>'+
    '<label>切替 <input type="number" min="0" max="18000" step="1" placeholder="末尾" data-rig="transitionCut" aria-label="切り替え元フレーム"> F</label>'+
    '<button type="button" data-rig="transitionStart">続けて再生</button></div>'+
    '<p class="rig-note">元の指定F（空欄は末尾）から先の0Fへ。補間と戦闘中の移動・待ち時間は加えません。</p>'+
    '<div class="rig-transition-preview" data-rig="transitionPreview" hidden>'+
    '<button type="button" data-rig="transitionPrevious" aria-label="切り替えプレビューの前のフレーム">−1F</button>'+
    '<button type="button" data-rig="transitionPlay">停止</button>'+
    '<button type="button" data-rig="transitionNext" aria-label="切り替えプレビューの次のフレーム">＋1F</button>'+
    '<input type="range" min="0" max="0" step="1" value="0" data-rig="transitionSeek" aria-label="切り替えプレビューの位置">'+
    '<output data-rig="transitionAt"></output><button type="button" data-rig="transitionClose">編集に戻る</button></div></div></div></section></div>'+
    '<p class="studio-status rig-status" data-rig="status" role="status"></p>';
  const el=name=>host.querySelector('[data-rig="'+name+'"]');
  const canvas=el('canvas'),ctx=canvas.getContext('2d'),stage=el('stage');
  let mode='rest',slot=defaultRigMotion,contents,rig,cuts=[],model,anim,selection=-1,cutSelection=-1,image,imageSource='',imageRequest=0;
  let transition=null,activeGraph=null;
  const slotFrames=new Map();
  let cutLimit=80;
  let frame=0,zoom=1,followFit=true,center={x:0,y:0},viewport={width:1,height:1},drawing,drag,pendingFrame=0,lastTick=null,carry=0;
  const options=(select,entries,value)=>{
    select.replaceChildren(...entries.map(([id,title,disabled])=>{
      const option=new Option(title,String(id));option.disabled=!!disabled;return option;
    }));
    select.value=String(value);
  };
  for(const [key,title] of rigMotionSlots){
    const button=document.createElement('button');button.type='button';button.dataset.slot=key;button.textContent=title;
    el('slots').append(button);
  }
  const slotOptions=rigMotionSlots.map(([key,title])=>[key,title]);
  options(el('transitionFrom'),slotOptions,'attack');
  options(el('transitionTo'),slotOptions,'idle');
  const setStatus=(message,error=false)=>{
    el('status').textContent=message;el('status').dataset.error=String(error);
  };
  const stop=()=>{
    if(pendingFrame)cancelAnimationFrame(pendingFrame);
    pendingFrame=0;lastTick=null;carry=0;el('play').textContent='再生';el('transitionPlay').textContent='再生';
  };
  const showError=error=>setStatus(error?.message||String(error),true);

  function decodeSources(usePreview=true){
    contents=getProject()??{};
    const {imgcut,mamodel,maanim}=rigSources(contents,slot);
    cuts=[];model=null;anim=null;rig=null;
    if(imgcut.trim())cuts=parseAssetText('imgcut',imgcut).parsed.cuts;
    if(mamodel.trim())model=parseAssetText('mamodel',mamodel).parsed;
    if(maanim.trim()&&mode==='motion')anim=parseAssetText('maanim',maanim).parsed;
    if(usePreview&&model&&cuts.length)rig=buildRigProject(contents,image,mode==='motion',slot).project;
    if(!model?.parts[selection])selection=-1;
    if(!cuts[cutSelection])cutSelection=-1;
  }

  function refresh(){
    stop();
    transition=null;
    drag=null;
    const png=getProject()?.png;
    const provided=png?.image instanceof HTMLImageElement&&png.image.complete&&png.image.naturalWidth>0?png.image:null;
    const next=provided??png?.sourceUrl??'';
    const imageChanged=next!==imageSource;
    if(imageChanged){image=provided;imageSource=next;}
    setStatus('');
    try{decodeSources();}catch(error){showError(error);}
    if(imageChanged){
      const request=++imageRequest;
      if(typeof next==='string'&&next){
        const pending=new Image();
        pending.onload=()=>{
          if(request!==imageRequest||controller.signal.aborted)return;
          image=pending;setStatus('');
          try{decodeSources();}catch(error){showError(error);}
          renderAll();
        };
        pending.onerror=()=>{
          if(request===imageRequest&&!controller.signal.aborted)setStatus('PNGを表示できません。切り出しタブから画像を確認してください。',true);
        };
        pending.src=next;
      }
    }
    renderAll();
  }

  const origin=()=>({x:viewport.width/2-center.x*zoom,y:viewport.height/2-center.y*zoom});
  function applyFit(packets){
    if(!packets.length){center={x:0,y:0};zoom=1;return;}
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const {positions:p} of packets)for(let i=0;i<8;i+=2){
      x0=Math.min(x0,p[i]);y0=Math.min(y0,p[i+1]);x1=Math.max(x1,p[i]);y1=Math.max(y1,p[i+1]);
    }
    if(!Number.isFinite(x0+x1+y0+y1))return;
    center={x:(x0+x1)/2,y:(y0+y1)/2};
    zoom=clamp(Math.min((viewport.width-36)/Math.max(1,x1-x0),(viewport.height-36)/Math.max(1,y1-y0)),0.1,4);
  }

  function draw(temporaryProject){
    const ratio=Math.min(2,window.devicePixelRatio||1);
    const width=Math.round(stage.clientWidth),height=Math.round(stage.clientHeight);
    if(!width||!height)return;
    viewport={width,height};
    if(canvas.width!==Math.round(width*ratio)||canvas.height!==Math.round(height*ratio)){
      canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
    }
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);ctx.imageSmoothingEnabled=false;
    drawing=null;activeGraph=null;
    try{
      const current=transition?rigTransitionFrame(transition.plan,transition.cursor):
        {project:temporaryProject??rig,frame:mode==='motion'?frame:0};
      if(current.project){
        activeGraph=readRigParents(current.project.model,current.project.motions.local,current.frame);
        drawing=buildNativeDrawPackets(current.project,'local',current.frame,{loop:false,useModelAnchor:false});
      }
      if(followFit&&!drag&&!pendingFrame&&!transition)applyFit(drawing?.packets??[]);
      const {x,y}=origin();
      el('zoom').value=String(Math.round(zoom*100));
      el('zoomLabel').textContent=Math.round(zoom*100)+'%';
      ctx.strokeStyle='rgba(148,163,184,.4)';
      ctx.beginPath();ctx.moveTo(x-7,y);ctx.lineTo(x+7,y);ctx.moveTo(x,y-7);ctx.lineTo(x,y+7);ctx.stroke();
      if(drawing){
        ctx.strokeStyle='#94a3b8';
        paintPackets(ctx,drawing.packets,image,{x,y,zoom});
        const packet=drawing.packets.find(packet=>packet.partIndex===selection);
        const part=drawing.parts.find(part=>part.index===selection);
        if(packet||part?.matrix){
          ctx.strokeStyle='#22d3ee';ctx.lineWidth=2;ctx.beginPath();
          if(packet){
            const p=packet.positions;
            ctx.moveTo(x+p[0]*zoom,y+p[1]*zoom);
            for(let i=2;i<8;i+=2)ctx.lineTo(x+p[i]*zoom,y+p[i+1]*zoom);
            ctx.closePath();
          }else{
            ctx.arc(x+part.matrix[2]*zoom,y+part.matrix[5]*zoom,7,0,2*Math.PI);
          }
          ctx.stroke();
        }
      }
    }catch(error){showError(error);}
    el('stageNote').textContent=!cuts.length?'「切り出し」でパーツを作成してください。':
      !model?'左からパーツを選ぶと、キャンバスに追加されます。':
      !image?'PNG未読込：枠線のみ表示':'';
  }

  function renderCuts(){
    const holder=el('cuts');
    const focused=holder.contains(document.activeElement)?document.activeElement.dataset.cut:null;
    const query=el('search').value.trim().normalize('NFKC').toLocaleLowerCase();
    const matching=query?cuts.filter(cut=>(cutTitle(cut)+' #'+cut.index).normalize('NFKC').toLocaleLowerCase().includes(query)):cuts;
    const shown=matching.slice(0,cutLimit);
    const arranged=new Set(model?.parts.filter(part=>part.id!==-1).map(part=>part.imageIndex)??[]);
    holder.replaceChildren(...shown.map(cut=>{
      const button=document.createElement('button');
      button.type='button';button.dataset.cut=String(cut.index);button.title=cutTitle(cut);button.disabled=!!transition;
      const found=arranged.has(cut.index);
      button.setAttribute('aria-pressed',String(cutSelection===cut.index));
      if(image&&cut.width>0&&cut.height>0&&cut.x+cut.width<=image.naturalWidth&&cut.y+cut.height<=image.naturalHeight){
        const icon=document.createElement('canvas');
        icon.width=36;icon.height=32;icon.setAttribute('aria-hidden','true');
        const ic=icon.getContext('2d'),scale=Math.min(36/cut.width,32/cut.height);
        ic.imageSmoothingEnabled=false;
        ic.drawImage(image,cut.x,cut.y,cut.width,cut.height,(36-cut.width*scale)/2,(32-cut.height*scale)/2,cut.width*scale,cut.height*scale);
        button.append(icon);
      }
      const name=document.createElement('span');
      name.textContent=cutTitle(cut);
      const tag=document.createElement('small');tag.textContent=found?'配置済み':'＋';
      button.append(name,tag);return button;
    }));
    if(!shown.length)holder.textContent=query?'一致するパーツがありません。':'パーツはまだありません。';
    el('more').hidden=matching.length<=cutLimit;
    if(focused!=null)holder.querySelector('[data-cut="'+focused+'"]')?.focus({preventScroll:true});
    el('duplicate').disabled=!!transition||!cuts[cutSelection];
  }

  function animatedParentLock(){
    if(mode==='motion'||!model||transition)return mode==='motion'||!!transition;
    try{return hasAnimatedParents(contents);}
    catch{return true;}
  }

  function renderFields(temporary=null){
    const active=model?.parts[selection];
    const drawn=temporary??drawing?.parts.find(part=>part.index===selection);
    const parts=model?.parts??[];
    options(el('part'),[[-1,'部位を選択'],...parts.map(part=>[part.index,'#'+part.index+' '+partTitle(part,cuts)])],selection);
    const locked=animatedParentLock();
    const effective=activeGraph?.[selection];
    const previewing=mode==='motion'||!!transition;
    options(el('parent'),[[-1,'なし'],...parts.map(part=>[part.index,'#'+part.index+' '+partTitle(part,cuts),
      !previewing&&!canParent(parts,selection,part.index)])],previewing?(effective??active?.parent??-1):(active?.parent??-1));
    el('parent').disabled=!active||locked;
    const baseParent=active?.parent>=0?('#'+active.parent+' '+partTitle(parts[active.parent],cuts)):'なし';
    el('parentNote').textContent=active&&previewing?(effective===undefined?'基本の親：'+baseParent+'／現在の親は確認できません。':
      effective!==active.parent?'表示はこのFの親（基本：'+baseParent+'）。':'基本姿勢とこのFの親は同じです。'):
      active&&locked?'親の切替を含むモーションは詳細編集から変更できます。':
      active?.parent===-1?'親なしの位置はモーションで移動できます。':'';
    el('fields').replaceChildren(...(active?(previewing?animatedFields:restFields):[]).map(([key,title])=>{
      const label=document.createElement('label');
      const suffix=key.startsWith('scale')?' （'+model.scaleUnit+' = 等倍）':
        key==='angle'?' （'+model.angleUnit+' = 1周）':key==='opacity'?' （最大 '+model.opacityUnit+'）':'';
      label.append(title+suffix);
      const input=document.createElement('input');input.type='number';input.step='1';input.dataset.rigField=key;
      input.value=String(mode==='motion'||transition?(drawn?.[key]??active[key]):active[key]);
      input.disabled=!!transition||mode==='rest'&&active.parent<0&&(key==='x'||key==='y');
      if(key==='opacity'){input.min='0';input.max=String(model.opacityUnit);}
      label.append(input);return label;
    }));
  }
  function updateFieldValues(){
    const active=model?.parts[selection],drawn=drawing?.parts.find(part=>part.index===selection);
    if(!active)return;
    if(mode==='motion'||transition){
      const effective=activeGraph?.[selection];
      if(effective!==undefined)el('parent').value=String(effective);
      else el('parent').value=String(active.parent);
      const parent=active.parent<0?'なし':('#'+active.parent+' '+partTitle(model.parts[active.parent],cuts));
      el('parentNote').textContent=effective===undefined?'基本の親：'+parent+'／現在の親は確認できません。':
        effective!==active.parent?'表示はこのFの親（基本：'+parent+'）。':'基本姿勢とこのFの親は同じです。';
    }
    for(const input of el('fields').querySelectorAll('input'))if(input!==document.activeElement||drag){
      const key=input.dataset.rigField;
      input.value=String(mode==='motion'||transition?(drawn?.[key]??active[key]):active[key]);
    }
  }

  function marks(){
    return [...new Set((anim?.tracks??[]).filter(track=>selection<0||track.partIndex===selection)
      .flatMap(track=>track.keys.map(key=>key.frame)).filter(at=>at>=0))].sort((a,b)=>a-b);
  }
  function renderTimeline(rebuild=false){
    el('frameEditor').hidden=mode!=='motion'||!!transition;
    const data=rigMotionTexts(contents);
    for(const button of el('slots').children){
      const key=button.dataset.slot;
      const present=Boolean(data[key].trim());
      button.textContent=slotTitle(key)+(present?' ·':'');
      button.setAttribute('aria-label',slotTitle(key)+(present?'（設定済み）':'（未設定）'));
      button.setAttribute('aria-pressed',String(mode==='motion'&&key===slot));
    }
    el('slotStatus').textContent=mode==='motion'?(data[slot].trim()?slotTitle(slot)+'を編集中':slotTitle(slot)+'：未設定'):'';
    el('transitionPreview').hidden=!transition;
    if(transition){
      const {plan,cursor}=transition,current=rigTransitionFrame(plan,cursor);
      el('transitionSeek').max=String(plan.length-1);el('transitionSeek').value=String(cursor);
      el('transitionAt').textContent=slotTitle(current.slot)+' '+current.frame+'F';
      el('transitionPrevious').disabled=cursor===0;
      el('transitionNext').disabled=cursor===plan.length-1;
    }
    if(mode!=='motion'||transition)return;
    const end=Math.max(30,anim?.maxFrame??1,frame);
    el('seek').max=String(end);el('seek').value=String(frame);
    if(el('frame')!==document.activeElement)el('frame').value=String(frame);
    const active=model?.parts[selection];
    el('addKey').disabled=!active;
    el('play').disabled=!rig;
    el('removeKey').disabled=!active||!anim?.tracks.some(track=>track.partIndex===selection&&[4,5,11].includes(track.property)&&track.keys.some(key=>key.frame===frame));
    if(rebuild){
      const propertyFrames=marks().filter(at=>at<=end),visible=propertyFrames.slice(0,400);
      el('markers').replaceChildren(...visible.map(at=>{
        const button=document.createElement('button');button.type='button';button.dataset.frame=String(at);
        button.style.left=(100*at/end)+'%';button.title=at+'F';button.setAttribute('aria-label',at+'フレームのキー');return button;
      }));
    }
    for(const key of el('markers').children)key.classList.toggle('is-current',Number(key.dataset.frame)===frame);
  }
  function renderAll(){
    draw();renderCuts();renderFields();renderTimeline(true);
  }

  function tryPatch(patch,commit=true){
    const preview={...contents,...patch};
    const {imgcut,mamodel}=rigSources(preview,slot);
    if(mamodel.trim()){
      if(!imgcut.trim())parseAssetText('mamodel',mamodel);
      else if(commit&&Object.hasOwn(patch,'modelText')){
        // 基本モデルは4つのファイルで共有。全スロットとの参照を確かめる。
        for(const [key] of rigMotionSlots)buildRigProject(preview,image,true,key);
      }
    }
    const projected=buildRigProject(preview,image,mode==='motion',slot).project;
    if(projected&&mode==='motion')readRigParents(projected.model,projected.motions.local,frame);
    if(!commit)return projected;
    if(updateProject(patch)===false)throw Error('素材を保存できませんでした。ファイルのサイズや入力内容を確認してください。');
    setStatus('');
    decodeSources();
  }
  function reselect(index,{paint=true}={}){
    selection=index;
    const part=model?.parts[index];
    cutSelection=part?.id>=0?part.imageIndex:-1;
    if(paint)renderAll();
  }
  function addCut(index,duplicate=false){
    if(transition)return;
    stop();
    try{
      const existing=model?.parts.find(part=>part.id!==-1&&part.imageIndex===index);
      if(existing&&!duplicate){reselect(selection>=0&&model.parts[selection]?.imageIndex===index?selection:existing.index);return;}
      const alreadyPlaced=!!model;
      const {text,index:added}=addRigPart(rigSources(contents).mamodel,rigSources(contents).imgcut,index);
      tryPatch({modelText:text});
      if(!model||!model.parts[added])throw Error('部位の追加を保存できませんでした。');
      if(alreadyPlaced)followFit=false;
      reselect(added);
    }catch(error){showError(error);}
  }
  function makePatch(values){
    const {mamodel,maanim}=rigSources(contents,slot);
    if(mode==='motion')return rigMotionPatch(contents,editRigKeys(mamodel,maanim,selection,frame,values),slot);
    return {modelText:editRigRest(mamodel,selection,values,{parentTracked:Object.hasOwn(values,'parent')&&animatedParentLock()})};
  }
  function saveValues(values){
    if(transition)return;
    stop();
    try{
      followFit=false;
      tryPatch(makePatch(values));
      draw();renderTimeline(true);
      if(Object.hasOwn(values,'parent'))renderFields();
      else updateFieldValues();
    }catch(error){showError(error);draw();renderFields();}
  }
  function seek(at,{pause=true}={}){
    if(pause)stop();
    const beforeEnd=Math.max(30,anim?.maxFrame??1,frame);
    frame=clamp(Math.round(at)||0,0,maxRigFrame);slotFrames.set(slot,frame);
    setStatus('');followFit=false;draw();updateFieldValues();renderTimeline(Math.max(30,anim?.maxFrame??1,frame)!==beforeEnd);
  }
  function tick(at){
    if(lastTick!==null)carry+=Math.min(1000,at-lastTick);
    lastTick=at;
    const consume=Math.floor(carry/(1000/30));
    carry-=consume*(1000/30);
    if(consume){
      if(transition){
        const end=transition.plan.length-1,next=Math.min(end,transition.cursor+consume);
        seekTransition(next,{pause:false});
        if(next===end){stop();return;}
      }else{
        const end=anim?.maxFrame??30;
        seek((frame+consume)%(end+1),{pause:false});
      }
    }
    if(pendingFrame)pendingFrame=requestAnimationFrame(tick);
  }
  function setMode(next){
    if(next===mode&&!transition)return;
    stop();drag=null;transition=null;mode=next;setStatus('');
    for(const button of host.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
    try{decodeSources();}catch(error){showError(error);}
    renderAll();
  }

  function changeSlot(next){
    if(!rigMotionSlots.some(([key])=>key===next))return;
    stop();drag=null;transition=null;
    slotFrames.set(slot,frame);slot=next;frame=slotFrames.get(next)??0;
    if(mode!=='motion'){setMode('motion');return;}
    setStatus('');try{decodeSources();}catch(error){showError(error);}
    renderAll();
  }
  function seekTransition(at,{pause=true}={}){
    if(!transition)return;
    if(pause)stop();
    transition.cursor=clamp(Math.round(at)||0,0,transition.plan.length-1);
    setStatus('');draw();updateFieldValues();renderTimeline();
  }
  function startTransition(){
    stop();
    try{
      const cut=el('transitionCut');
      const plan=buildRigTransition(contents,image,el('transitionFrom').value,el('transitionTo').value,
        cut.value.trim()?cut.valueAsNumber:null);
      transition={plan,cursor:0};
      followFit=false;setStatus('');renderAll();
      el('transitionPlay').textContent='停止';pendingFrame=requestAnimationFrame(tick);
    }catch(error){showError(error);}
  }
  function endTransition(){
    if(!transition)return;
    stop();transition=null;setStatus('');renderAll();
  }

  on(host,'click',event=>{
    const button=event.target.closest('button');
    if(!button||!host.contains(button))return;
    if(button.dataset.mode){setMode(button.dataset.mode);return;}
    if(button.dataset.slot){changeSlot(button.dataset.slot);return;}
    if(button.dataset.cut!==undefined){addCut(Number(button.dataset.cut));return;}
    if(button.dataset.frame!==undefined){seek(Number(button.dataset.frame));return;}
    switch(button.dataset.rig){
    case 'fit':followFit=true;draw();break;
    case 'duplicate':if(cutSelection>=0)addCut(cutSelection,true);break;
    case 'more':{
      const oldIndex=cutLimit;cutLimit+=80;renderCuts();
      el('cuts').children[oldIndex]?.focus({preventScroll:true});break;
    }
    case 'previous':seek(frame-1);break;
    case 'next':seek(frame+1);break;
    case 'play':
      if(pendingFrame){stop();break;}
      el('play').textContent='停止';pendingFrame=requestAnimationFrame(tick);break;
    case 'addKey':{
      const p=drawing?.parts.find(part=>part.index===selection)??model?.parts[selection];
      if(p)saveValues({x:p.x,y:p.y,angle:p.angle});
      break;
    }
    case 'removeKey':saveValues({x:null,y:null,angle:null});break;
    case 'transitionStart':startTransition();break;
    case 'transitionClose':endTransition();break;
    case 'transitionPrevious':seekTransition((transition?.cursor??0)-1);break;
    case 'transitionNext':seekTransition((transition?.cursor??0)+1);break;
    case 'transitionPlay':
      if(!transition)break;
      if(pendingFrame){stop();break;}
      if(transition.cursor===transition.plan.length-1)seekTransition(0);
      el('transitionPlay').textContent='停止';pendingFrame=requestAnimationFrame(tick);break;
    }
  });
  on(el('search'),'input',()=>{cutLimit=80;renderCuts();});
  on(el('part'),'change',event=>reselect(Number(event.target.value)));
  on(el('parent'),'change',event=>saveValues({parent:Number(event.target.value)}));
  on(el('seek'),'input',event=>seek(Number(event.target.value)));
  on(el('transitionSeek'),'input',event=>seekTransition(Number(event.target.value)));
  on(el('frame'),'change',event=>seek(number(event.target,frame)));
  on(el('zoom'),'input',event=>{followFit=false;zoom=Number(event.target.value)/100;draw();});
  on(el('fields'),'change',event=>{
    const key=event.target.dataset.rigField;if(!key)return;
    if(!event.target.value||!Number.isInteger(event.target.valueAsNumber)){
      showError(Error('整数を指定してください。'));renderFields();return;
    }
    saveValues({[key]:event.target.valueAsNumber});
  });

  function point(event){
    const box=canvas.getBoundingClientRect(),o=origin();
    return {x:(event.clientX-box.left-o.x)/zoom,y:(event.clientY-box.top-o.y)/zoom};
  }
  on(canvas,'pointerdown',event=>{
    if(transition||event.button!==0||!event.isPrimary||!drawing)return;
    stop();canvas.focus({preventScroll:true});
    const at=point(event);
    const hit=[...drawing.packets].reverse().find(packet=>rigHitQuad(packet.positions,at.x,at.y));
    if(!hit)return;
    reselect(hit.partIndex,{paint:false});renderCuts();renderFields();renderTimeline(true);
    const part=drawing.parts.find(part=>part.index===selection);
    followFit=false;draw();
    if(!part||mode==='rest'&&part.parent<0)return;
    const parent=drawing.parts.find(item=>item.index===part.parent);
    try{rigLocalDelta(parent,model.scaleUnit,0,0);}
    catch(error){showError(error);return;}
    canvas.setPointerCapture(event.pointerId);
    drag={id:event.pointerId,pointerType:event.pointerType,start:point(event),part,parent,values:null};
  });
  function move(event,release=false){
    if(!drag||event.pointerId!==drag.id)return;
    if(!release&&creatorMoveReleased(drag,event)){endDrag(event,false);return;}
    const at=point(event);
    try{
      const [dx,dy]=rigLocalDelta(drag.parent,model.scaleUnit,at.x-drag.start.x,at.y-drag.start.y);
      const values={x:drag.part.x+Math.round(dx),y:drag.part.y+Math.round(dy)};
      if(drag.values?.x===values.x&&drag.values?.y===values.y)return;
      drag.values=values;
      const sample=tryPatch(makePatch(values),false);
      draw(sample);updateFieldValues();
    }catch(error){drag.values=null;showError(error);}
  }
  function endDrag(event,save){
    if(!drag||event?.pointerId!==undefined&&event.pointerId!==drag.id)return;
    const {id,values,part}=drag;
    drag=null;
    if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    if(save&&values&&(part.x!==values.x||part.y!==values.y))saveValues(values);
    else{draw();updateFieldValues();}
  }
  function up(event){
    if(!drag||event.pointerId!==drag.id)return;
    move(event,true);endDrag(event,true);
  }
  function cancel(event){endDrag(event,false);}
  function lost(event){
    if(drag?.id!==event.pointerId)return;
    if(holdCreatorDrag(drag,event)){drag.captureLost=true;return;}
    cancel(event);
  }
  const outside=handler=>event=>{if(drag?.captureLost&&event.target!==canvas)handler(event);};
  on(canvas,'pointermove',event=>move(event));
  on(canvas,'pointerup',up);
  on(canvas,'pointercancel',cancel);
  on(canvas,'lostpointercapture',lost);
  on(window,'pointermove',outside(event=>move(event)));
  on(window,'pointerup',outside(up));
  on(window,'pointercancel',outside(cancel));
  on(window,'blur',()=>endDrag(null,false));
  on(canvas,'keydown',event=>{
    if(transition)return;
    if(event.key==='Escape'&&drag){event.preventDefault();endDrag(null,false);return;}
    const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if(!dir||event.ctrlKey||event.metaKey||event.altKey)return;
    const p=drawing?.parts.find(part=>part.index===selection);
    if(!p||mode==='rest'&&p.parent<0)return;
    event.preventDefault();
    const step=event.shiftKey?10:1;
    saveValues({x:p.x+dir[0]*step,y:p.y+dir[1]*step});
  });

  const observer=new ResizeObserver(()=>draw());observer.observe(stage);
  refresh();
  return {refresh,suspend(){stop();endDrag(null,false);},destroy(){stop();endDrag(null,false);observer.disconnect();controller.abort();imageRequest++;host.replaceChildren();}};
}
