import {mountActionControls} from '../motion/unit-action-controls.js';
import {actionProjection,createUnitActionOverlays} from '../motion/unit-action-overlays.js';
import {initializeSceneGestures} from '../stages/scene-controls.js';
import {formatNumber} from '../../shared/game/database-view.js';

// 素材エディターと同じ2D描画先に、既存の解析レイヤーが出力する面と輪郭を描く。
function canvasBands(ctx){
  const gl={TRIANGLE_FAN:0,TRIANGLE_STRIP:1};
  return {gl,drawColorGeometry(points,[r,g,b,a],primitive){
    ctx.beginPath();
    if(primitive===gl.TRIANGLE_STRIP){
      // 輪郭は外周と内周を交互に列挙した閉じた帯。
      for(let start=0;start<4;start+=2){
        ctx.moveTo(points[start],points[start+1]);
        for(let i=start+4;i<points.length;i+=4)ctx.lineTo(points[i],points[i+1]);
        ctx.closePath();
      }
    }else{
      ctx.moveTo(points[0],points[1]);
      for(let i=2;i<points.length;i+=2)ctx.lineTo(points[i],points[i+1]);
      ctx.closePath();
    }
    ctx.fillStyle='rgba('+[r*255,g*255,b*255,a].join(',')+')';
    ctx.fill('evenodd');
  }};
}

export function createCharacterAnalysis(root,assets,forward,selectHit=()=>{},controls=root){
  const panel=root.querySelector('#character-canvas');
  panel.replaceChildren();
  mountActionControls(panel,forward===1?'enemy':'unit');
  const el=key=>panel.querySelector('[data-action-'+key+']');
  // DBに登録された個体が必要な機能を除き、攻撃1周期の操作に絞る。
  panel.querySelector('#unit-action-form')?.remove();
  el('mode').parentElement.remove();
  el('stage').parentElement.hidden=true;
  for(const layer of ['background','secondary','hurt']){
    const checkbox=panel.querySelector('[data-action-layer="'+layer+'"]');
    checkbox.checked=false;
    checkbox.parentElement.hidden=true;
  }
  const mirror=document.createElement('input'),label=document.createElement('label');
  mirror.type='checkbox';
  label.append(mirror,'素材を左右反転');
  el('fit').after(label);
  const placeholder=document.createElement('span');
  placeholder.className='muted';placeholder.textContent='判定のみ表示中';placeholder.hidden=true;
  el('name').after(placeholder);
  const canvas=el('sprite'),ctx=canvas.getContext('2d'),renderer=canvasBands(ctx);
  const overlays=createUnitActionOverlays(panel,schedule,forward);
  const slider=el('frame'),play=el('play'),note=root.querySelector('#character-render-note');
  const probe=controls.querySelector('#character-distance'),damage=controls.querySelector('#character-damage');
  const jump=controls.querySelector('#character-jump');
  let draft,data,camera,visible=false,playing=false,frame=0,animation=0,dirty=true;
  let previous,carry=0,manualCamera=false;
  const gestures=initializeSceneGestures(canvas,
    ()=>camera&&{...camera,minimum:.001,maximum:8,viewport_width:canvas.clientWidth},
    next=>{manualCamera=true;camera=next;schedule();});
  const observer=new ResizeObserver(()=>{if(!manualCamera)fit();else schedule();});
  observer.observe(canvas);

  function fit(){
    if(!data||!canvas.clientWidth)return;
    const values=[0,forward*data.geometry.range/10,...data.geometry.ranges.flat().map(raw=>raw/10)];
    const bounds=assets.getBounds();
    let maxZoom=2.5;
    if(bounds){
      const x=mirror.checked?-bounds.x:bounds.x;
      values.push(x-bounds.width/2,x+bounds.width/2);
      // 素材の基準点を解析用の原点に合わせ、上端・下端にも余裕を取る。
      const foot=actionProjection(canvas.clientWidth,canvas.clientHeight,{zoom:1,center:0},305,0).y(0);
      maxZoom=Math.min(maxZoom,(foot-12)/Math.max(1,bounds.height/2-bounds.y),
        (canvas.clientHeight-foot-8)/Math.max(1,bounds.y+bounds.height/2));
    }
    const left=Math.min(...values),right=Math.max(...values);
    const zoom=Math.max(.001,Math.min(maxZoom,canvas.clientWidth*.82/Math.max(1,right-left)));
    camera={center:(left+right)/2,zoom};
    manualCamera=false;
    schedule();
  }
  function inspect(){
    const distance=probe.valueAsNumber;
    damage.textContent=Number.isFinite(distance)&&probe.validity.valid
      ?'合計 '+formatNumber(data.at(distance))+' ダメージ':'距離は±100,000以内、0.25刻みです。';
  }
  function paint(){
    const width=canvas.clientWidth,height=canvas.clientHeight,ratio=Math.min(2,devicePixelRatio||1);
    if(!width||!height||!data||!camera)return;
    const pixels=[Math.round(width*ratio),Math.round(height*ratio)];
    if(canvas.width!==pixels[0]||canvas.height!==pixels[1])[canvas.width,canvas.height]=pixels;
    ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
    ctx.clearRect(0,0,width,height);
    const view=actionProjection(width,height,camera,305,0);
    const hit=data.rows[frame]?.hit;
    slider.value=frame;
    el('time').textContent=frame+'F / '+data.cycle+'F'+(hit?'・第'+hit+'撃':'');
    ctx.save();
    let drawn;
    try{
      drawn=assets.drawPose(ctx,{
        frame:Math.min(frame,draft.animationLength-1),x:view.x(0),y:view.y(0),
        zoom:view.zoom,facing:mirror.checked?-1:1,
      });
    }finally{ctx.restore();}
    const message=drawn?'素材の末尾以降は最後の姿勢を保持します。':
      '判定のみ表示中。「素材編集」でモデル・画像・切り出し・モーションを確認してください。';
    if(note.textContent!==message)note.textContent=message;
    placeholder.hidden=drawn;
    overlays.paint(renderer,view,pixels,{x:0,y:0},data.geometry,data.rows,frame,data.distribution,null);
  }
  function setPlaying(value){
    playing=value;previous=undefined;carry=0;
    play.textContent=value?'一時停止':'再生';
    play.setAttribute('aria-pressed',String(value));
    schedule();
  }
  function tick(now){
    animation=0;
    if(!visible||!data)return;
    if(playing){
      carry+=(now-(previous??now))*.03*Number(el('speed').value);
      previous=now;
      const steps=Math.floor(carry);
      if(steps){
        carry-=steps;
        if(frame+steps>=data.cycle&&!el('loop').checked){
          frame=data.cycle-1;setPlaying(false);
        }else frame=(frame+steps)%data.cycle;
        dirty=true;
      }
    }
    if(dirty){
      dirty=false;
      try{paint();}
      catch(error){
        playing=false;play.textContent='再生';play.setAttribute('aria-pressed','false');
        note.textContent='解析プレビューを表示できません。'+error.message;
      }
    }
    if(playing&&!animation)animation=requestAnimationFrame(tick);
  }
  function schedule(){
    dirty=true;
    if(visible&&!animation)animation=requestAnimationFrame(tick);
  }
  function seek(next){
    frame=Math.min(data.cycle-1,Math.max(0,next));
    setPlaying(false);
  }
  function update(next,summary){
    draft=next;data=summary;
    frame=Math.min(frame,data.cycle-1);
    slider.max=data.cycle-1;
    el('name').textContent=draft.name+'　'+(forward===1?'敵 →':'← 味方')+'　'+
      (draft.area?'範囲':'単体')+'・DPS '+formatNumber(data.dps);
    el('hits').replaceChildren();jump.replaceChildren();
    draft.attacks.forEach((hit,i)=>{
      const title='第'+(i+1)+'撃 '+hit.frame+'F';
      for(const parent of [el('hits'),jump]){
        const button=document.createElement('button');
        button.type='button';
        if(parent===jump)button.textContent=title;
        else{
          button.style.left=(hit.frame/Math.max(1,data.cycle-1))*100+'%';
          button.setAttribute('aria-label',title+'へ移動');button.title=title;
        }
        button.addEventListener('click',()=>{seek(hit.frame);selectHit(i);});
        parent.append(button);
      }
    });
    inspect();
    if(!manualCamera)fit();
    schedule();
  }
  function setVisible(show){
    visible=show;
    if(show){
      if(!manualCamera)fit();
      schedule();
    }else{
      setPlaying(false);cancelAnimationFrame(animation);animation=0;
    }
  }
  function pause(){if(document.hidden)setPlaying(false);}
  probe.addEventListener('input',inspect);
  document.addEventListener('visibilitychange',pause);
  mirror.addEventListener('change',()=>manualCamera?schedule():fit());
  el('fit').addEventListener('click',fit);
  slider.addEventListener('input',()=>seek(slider.valueAsNumber));
  play.addEventListener('click',()=>{
    if(!playing&&frame===data.cycle-1)frame=0;
    setPlaying(!playing);
  });
  for(const button of panel.querySelectorAll('[data-action-step]')){
    button.addEventListener('click',()=>seek(frame+Number(button.dataset.actionStep)));
  }
  return {update,setVisible,dispose(){
    setVisible(false);
    observer.disconnect();gestures.dispose();
    probe.removeEventListener('input',inspect);
    document.removeEventListener('visibilitychange',pause);
  }};
}
