import test from 'node:test';
import assert from 'node:assert/strict';
import {campViewport,mountCamp,campCoursePressTint} from '../src/features/camp/camp-render.js';

function fixture({areas,bagOptions,equipmentOptions,equipmentScrollMax,initialView,atlas}={}){
 const W=1312,H=640,rect={left:40,top:30,width:800,height:400};
 const handlers=new Map(),captured=new Set(),actions=[],transforms=[],draws=[];
 const context=new Proxy({globalAlpha:1,measureText:s=>({width:s.length*12}),setTransform:(...args)=>transforms.push(args),drawImage:(...args)=>draws.push(args)},{
  get:(target,prop)=>Reflect.has(target,prop)?target[prop]:()=>{}
 });
 const canvas={width:1600,height:800,style:{touchAction:'pan-y'},getContext:()=>context,getBoundingClientRect:()=>rect,
  addEventListener(type,fn){handlers.set(type,fn);},removeEventListener(type){handlers.delete(type);},
  setPointerCapture(id){captured.add(id);},hasPointerCapture:id=>captured.has(id),
  releasePointerCapture(id){captured.delete(id);handlers.get('lostpointercapture')?.({pointerId:id});}};
 const state={frame:0,clock:{now:0},rng:{seed:1,draws:0},inventory:{},misc:{},
  expedition:{topState:0,phase:'idle',leader:{x:W/2,y:460,clip:'waitL'},last:{areaId:1},areas:areas??[{id:1,name:'one'},{id:2,name:'two'}]}};
 const presentations=[];
 const view=mountCamp(canvas,{state,setPresentation:v=>presentations.push(v),misc:{bagOptions,equipmentOptions,equipmentScrollMax}},{drawCampBackground:()=>true,drawActor:()=>true,getSheet:sheet=>sheet==='img060_01'?atlas:undefined},action=>{
  actions.push(action);
  if(action.type==='ui.confirm')view.setDialog({label:action.label,confirm:true,nativeShrine:action.action?.type==='shrine.offer'});
  if(action.type==='ui.dialog.cancel')view.setDialog(null);
  return {ok:true};
 },{width:W,height:H,initialView});
 const pointer=(type,x,y,id=1,extra={})=>{
  const v=campViewport(canvas.width,canvas.height,W,H);
  const ev={clientX:rect.left+(x*v.scale+v.x)*rect.width/canvas.width,clientY:rect.top+(y*v.scale+v.y)*rect.height/canvas.height,
   pointerType:'touch',pointerId:id,button:0,isPrimary:true,preventDefault(){},...extra};
  handlers.get(type)?.(ev);
 };
 const hit=predicate=>view.getHits().find(h=>predicate(h.action));
 const pick=type=>hit(a=>a.type===type);
 const click=({rect:r},id=1)=>{const x=r.x+r.w/2,y=r.y+r.h/2;pointer('pointerdown',x,y,id);pointer('pointerup',x,y,id);};
 const course=()=>hit(a=>a.type==='ui.confirm'&&a.action?.type==='start');
 const ticks=n=>{for(let i=0;i<n;i++)view.tickInput();};
 const showSelection=()=>{click(pick('_camp.open'));ticks(5);assert.equal(course().action.action.areaId,1);actions.length=0;};
 view.paint();
 return {actions,canvas,captured,click,course,draws,handlers,hit,pick,pointer,presentations,showSelection,state,ticks,view};
}
test('確認モーダルを横スワイプしても、背後のカルーセル・SE・乱数は変化しない',()=>{
 const t=fixture();t.showSelection();const old=t.course();t.click(old);t.ticks(5);assert(t.pick('ui.dialog.cancel'));
 t.actions.length=0;t.pointer('pointerdown',680,200);t.pointer('pointermove',590,201);t.pointer('pointerup',590,201);
 assert.deepEqual(t.actions,[]);
 assert.equal(t.view.activate(old.action).ok,false,'古いキーボード操作も拒否');
 assert.equal(t.view.activate({type:'_camp.page',delta:1}).ok,false);
 t.click(t.pick('ui.dialog.cancel'));t.ticks(4);assert.equal(t.course(),undefined);t.ticks(1);
 assert.equal(t.course().action.action.areaId,1);
 assert.deepEqual(t.actions,[{type:'ui.audio',id:10},{type:'ui.audio',id:11},{type:'ui.dialog.cancel'}]);
 assert.deepEqual(t.state.rng,{seed:1,draws:0});
});
test('異なるpointerのdown/cancel/lostcaptureは主pointerを壊さない',()=>{
 const t=fixture();t.showSelection();
 const r=t.course().rect,x=r.x+r.w/2,y=r.y+r.h/2;
 t.pointer('pointerdown',x,y,9);
 t.pointer('pointerdown',200,450,7,{isPrimary:false});
 t.pointer('pointercancel',200,450,7);
 t.pointer('lostpointercapture',200,450,7);
 assert.deepEqual([...t.captured],[9]);
 t.pointer('pointerup',x,y,9);t.ticks(5);
 assert.deepEqual(t.actions.map(a=>a.type),['ui.audio','ui.audio','ui.confirm']);
 assert.equal(t.captured.size,0);
});
test('ドラッグを元に戻すと当たり判定が復帰し、releaseで誤タップしない',()=>{
 const t=fixture();t.showSelection();
 const r=t.course().rect,x=r.x+r.w/2,y=r.y+r.h/2;
 t.pointer('pointerdown',x,y);
 t.pointer('pointermove',x-40,y);t.ticks(1);assert.equal(t.course(),undefined,'移動中はコースhitを隠す');
 t.pointer('pointermove',x,y);t.ticks(2);assert.equal(t.course(),undefined,'保持中は元に戻してもコースhitなし');
 t.pointer('pointerup',x,y);t.ticks(1);assert(t.course(),'静止と離しを経てhit復帰');
 assert(t.actions.length>=1&&t.actions.every(a=>a.type==='ui.audio'&&a.id===10));
 t.click(t.course());t.ticks(5);assert.equal(t.actions.at(-1).type,'ui.confirm');
});
test('通常の横スワイプは一度だけ切替、状態変更・廃棄・閲覧専用では入力を落とす',()=>{
 const t=fixture();t.showSelection();t.pointer('pointerdown',680,510);t.pointer('pointermove',520,511);t.pointer('pointerup',520,511);
 assert.equal(t.course(),undefined);t.ticks(75);
 assert.equal(t.course().action.action.areaId,2);
 assert(t.actions.length>=1&&t.actions.every(a=>a.type==='ui.audio'&&a.id===10));const cues=t.actions.length;
 t.pointer('pointerdown',590,510,3);assert(t.captured.has(3));
 t.view.setDialog({label:'modal',confirm:false});assert.equal(t.captured.size,0);
 t.pointer('pointerup',660,510,3);assert.equal(t.actions.length,cues);
 t.view.setDialog(null);t.pointer('pointerdown',600,510,3);
 t.view.setInteractive(false);assert.equal(t.captured.size,0);assert.deepEqual(t.view.getHits(),[]);
 assert.equal(t.view.activate({type:'_camp.close'}).ok,false);
 t.view.setInteractive(true);t.pointer('pointerdown',600,510,3);
 t.view.dispose();assert.equal(t.captured.size,0);assert.equal(t.handlers.size,0);assert.equal(t.canvas.style.touchAction,'pan-y');
});

test('オトート保存復元でカメラを動かせないときも初回tick前に正しい側を同期する',()=>{
 const t=fixture({initialView:'ototo'});
 t.state.misc.ototo={state:13,finishTransition:4};t.view.paint();
 assert.equal(t.view.getView(),'ototo');
 assert.deepEqual(t.presentations[0],{view:'ototo',selection:false,modal:false,slide:false});
 assert.equal(t.view.tickNavigation(),false);
 assert.equal(t.presentations.at(-1).view,'ototo');
 assert.deepEqual(t.state.rng,{seed:1,draws:0});
});

test('ガマトト・オトートのワイプ中は確認を開かない。背面入力なし、終了と通常取消は可能',()=>{
 const t=fixture(),dialog={label:'sidebar',confirm:true};
 for(const kind of ['departure','force','result']){
  const end=kind==='result'?29:23;
  for(let counter=1;counter<end;counter++){
   t.state.expedition.transition={kind,counter};t.view.paint();
   assert.equal(t.view.canOpenDialog(),false,kind+':'+counter);
   assert.equal(t.view.setDialog(dialog),false);
   assert.deepEqual(t.view.getHits(),[]);
   assert.notEqual(t.presentations.at(-1)?.modal,true);
  }
 }
 t.state.expedition.transition=null;t.view.paint();
 assert.equal(t.view.canOpenDialog(),true);
 assert.equal(t.view.setDialog(dialog),true);
 assert(t.pick('ui.dialog.cancel'));
 assert.equal(t.view.activate({type:'ui.dialog.cancel'},{noPress:true}).ok,true);
 t.ticks(5);assert(t.pick('_camp.open'));
 t.state.misc.ototo={state:10};assert(t.view.setView('ototo'));
 for(const key of ['transition','cancelTransition','finishTransition']){
  const end=key==='finishTransition'?29:23;
  for(let frame=1;frame<end;frame++){
   t.state.misc.ototo[key]=frame;t.view.paint();
   assert.equal(t.view.canOpenDialog(),false,key+':'+frame);
   assert.equal(t.view.setDialog(dialog),false);
   assert.deepEqual(t.view.getHits(),[]);
  }
  t.state.misc.ototo[key]=0;
 }
 assert.equal(t.view.setDialog(dialog),true);
 assert(t.pick('ui.dialog.cancel'));
 assert.equal(t.view.activate({type:'ui.dialog.cancel'},{noPress:true}).ok,true);
 t.ticks(5);assert(t.actions.some(a=>a.type==='ui.dialog.cancel'));
 assert.equal(t.view.canOpenDialog(),true);
});

test('初帰宅の案内は5F待つ。全画面の離し1回で即閉じてSE11、一般確認はゲーム順',()=>{
 const t=fixture();t.view.setDialog({label:'案内\n結果を確認',nativeReturnGuide:true});
 assert.deepEqual(t.view.getHits(),[]);t.ticks(4);assert.deepEqual(t.view.getHits(),[]);
 t.ticks(1);const close=t.pick('ui.dialog.cancel');assert.deepEqual(close.rect,{x:0,y:0,w:1312,h:640});
 t.click(close);assert.deepEqual(t.actions,[{type:'ui.audio',id:11},{type:'ui.dialog.cancel'}]);
 assert(t.pick('_camp.open'));
 t.view.setDialog({label:'探検へ?',confirm:true,nativeChoices:true});
 assert(t.pick('ui.dialog.accept').rect.x<t.pick('ui.dialog.cancel').rect.x);
});

test('ガマトト隊長: 同じ原本hitの両端なら距離に関係なく、押10/離11の5更新後に開く',()=>{
 const t=fixture(),r=t.pick('_camp.open').rect;
 t.pointer('pointerdown',r.x+4,r.y+2);t.pointer('pointerup',r.x+r.w-3,r.y+r.h-3);
 assert.deepEqual(t.actions.map(a=>a.id),[10,11]);assert.equal(t.course(),undefined);
 t.ticks(4);assert.equal(t.course(),undefined);t.ticks(1);assert(t.course());
 const u=fixture(),b=u.pick('_camp.open').rect;
 u.pointer('pointerdown',b.x+b.w/2,b.y+b.h/2);u.pointer('pointerup',b.x+b.w+3,b.y+b.h/2);
 u.ticks(8);assert.equal(u.course(),undefined);assert.deepEqual(u.actions.map(a=>a.id),[10]);
});
test('神社の確認窓は5更新で入力受付、はいSE14と5更新後の成立を別にする',()=>{
 const t=fixture();
 t.view.setDialog({label:'test',confirm:true,nativeShrine:true});
 assert.equal(t.pick('ui.dialog.accept'),undefined);t.ticks(4);assert.equal(t.pick('ui.dialog.accept'),undefined);
 t.ticks(1);const yes=t.pick('ui.dialog.accept');assert(yes);assert(yes.rect.x<t.pick('ui.dialog.cancel').rect.x);
 t.click(yes);assert.deepEqual(t.actions.map(a=>a.id),[10,14]);
 t.ticks(4);assert.equal(t.actions.length,2);t.ticks(1);
 assert.equal(t.actions.at(-1).type,'ui.dialog.accept');
});

test('原本エリアhitは描画より10px広く、解放・未解放の成立FとSEを区別',()=>{
 const t=fixture();t.showSelection();
 const h=t.course();assert.deepEqual(h.rect,{x:658,y:187,w:276,h:87});
 // Stay within one hit, beyond the former 12px rejection radius and outside painted button.
 t.pointer('pointerdown',659,189);t.pointer('pointerup',921,268);
 assert.deepEqual(t.actions,[{type:'ui.audio',id:10},{type:'ui.audio',id:11}]);
 t.ticks(4);assert.equal(t.pick('ui.dialog.cancel'),undefined);
 t.ticks(1);assert(t.pick('ui.dialog.cancel'));
 const u=fixture({areas:[{id:1,name:'locked',locked:true,unlockNotice:'one\ntwo\nthree'}]});
 u.click(u.pick('_camp.open'));u.ticks(5);u.actions.length=0;
 const locked=u.hit(a=>a.type==='ui.notice'&&a.label.includes('one'));
 u.click(locked);assert.deepEqual(u.actions.map(a=>a.id),[10,15]);
 u.ticks(3);assert.equal(u.actions.length,2);
 u.ticks(1);assert.equal(u.actions.at(-1).label,'one\ntwo\nthree');
 const close=u.pick('_camp.close');
 assert.deepEqual(close.rect,{x:904,y:74,w:88,h:88});
 u.click(close);u.ticks(4);assert.equal(u.presentations.at(-1).selection,true);
 u.ticks(1);assert.equal(u.pick('_camp.close'),undefined);
 assert.deepEqual(u.actions.slice(-2).map(a=>a.id),[10,11]);
});

test('袋の候補ドラッグ・6件から表示のレールは別入力、離し座標で追加移動しない',()=>{
 const t=fixture({bagOptions:()=>Array.from({length:6},(_,i)=>({itemId:i+31,quantity:1}))});
 t.state.misc.bag={type:1,modal:'confirm',scrollOffset:0};t.view.paint();t.ticks(5);
 assert(t.pick('bag.roll').rect.x<t.pick('bag.close').rect.x);
 t.pointer('pointerdown',620,340);t.pointer('pointermove',620,310);t.pointer('pointerup',620,295);
 assert.deepEqual(t.actions,[{type:'bag.scrollTo',offset:30}]);
 t.actions.length=0;
 // Track spans x873..909 and y219..447 at W1312; a press near its tail maps directly.
 t.pointer('pointerdown',890,445);t.pointer('pointerup',890,445);
 assert.deepEqual(t.actions,[{type:'bag.scrollTo',offset:36}]);
 assert.deepEqual(t.state.rng,{seed:1,draws:0});
});

test('砲装備の上下ドラッグは9pxで装備成立、10px以上は押音だけでスクロール',()=>{
 const t=fixture({equipmentOptions:part=>Array.from({length:8},(_,id)=>({id,part,level:2,equipped:id===0})),equipmentScrollMax:()=>98});
 t.state.misc.ototo={state:10,leader:{x:1968,y:460,clip:'waitR'},equipPart:0,equipOffset:0,equipment:[0,0,0],assistants:[]};
 assert.equal(t.view.setView('ototo'),true);
 t.state.misc.ototo.modal='equipment';t.view.paint();t.actions.length=0;
 const option=t.hit(a=>a.type==='ototo.equip'&&a.id===1),x=option.rect.x+10,y=option.rect.y+34;
 t.pointer('pointerdown',x,y);t.pointer('pointermove',x,y-9);t.pointer('pointerup',x,y-9);
 assert.deepEqual(t.actions.map(a=>a.id),[10,11]);
 t.ticks(5);assert.equal(t.actions.length,2);
 t.ticks(1);assert.equal(t.actions.at(-1).type,'ototo.equip');
 t.actions.length=0;
 t.pointer('pointerdown',x,y);t.pointer('pointermove',x,y-14);t.pointer('pointerup',x,y-28);
 assert.deepEqual(t.actions,[{type:'ui.audio',id:10},{type:'ototo.equipmentScrollTo',offset:14}]);
});

test('日誌とスキップはreleaseのみ。指の移動距離制限・汎用SEを追加しない',()=>{
 const t=fixture();
 for(const [topState,phase,action] of [[1,'departing','skipDeparture'],[3,'returning','skipReturn'],[4,'diary','advance'],[5,'result','claim']]){
  Object.assign(t.state.expedition,{topState,phase,diaryReady:true,resultReady:true,frame:32});
  t.view.paint();t.actions.length=0;
  t.pointer('pointerdown',600,220);t.pointer('pointerup',880,340);
  assert.deepEqual(t.actions,[{type:action}]);
 }
});

test('両陣営を同じカメラで表示し、区間内は背面hitなし、端で1回だけview変更',()=>{
 const t=fixture();const o={state:10,leader:{x:1968,y:460,frame:0,clip:'waitR'},assistants:[]};
 t.state.misc.ototo=o;t.view.paint();
 t.pointer('pointerdown',1000,520);t.pointer('pointermove',300,523);
 assert.equal(t.view.tickNavigation(),true);
 assert.equal(t.view.getCamera().x,7000);
 assert.deepEqual(t.presentations.at(-1),{view:'expedition',selection:false,modal:false,slide:true});
 assert.deepEqual(t.view.getHits(),[]);
 t.view.tickNavigation(); // one stationary held logical frame, then use native low-speed snap
 t.pointer('pointerup',300,523);
 for(let i=1;i<=15;i++){t.view.tickNavigation();assert.equal(t.view.getCamera().x,7000+i*400);assert.equal(t.view.getView(),'expedition');}
 t.view.tickNavigation();assert.equal(t.view.getCamera().x,13120);
 assert.equal(t.view.getView(),'ototo');
 assert.deepEqual(t.presentations.at(-1),{view:'ototo',selection:false,modal:false,slide:false});
 assert(t.pick('ototo.open'));assert.deepEqual(t.actions,[]);
 assert.deepEqual(t.state.rng,{seed:1,draws:0});
});

test('不意のcancelと背面モーダル、途中発火する古い遅延アクションを拒否',()=>{
 const t=fixture();t.pointer('pointerdown',950,520);t.pointer('pointermove',250,520);t.view.tickNavigation();
 assert.equal(t.view.getCamera().x,7000);t.pointer('pointercancel',250,520);
 assert.equal(t.view.getCamera().x,0);assert.equal(t.view.getView(),'expedition');
 assert.equal(t.captured.size,0);
 t.view.setDialog({label:'停止',confirm:false});
 t.pointer('pointerdown',900,200);t.pointer('pointermove',300,200);t.view.tickNavigation();
 assert.equal(t.view.getCamera().x,0);
 t.view.setDialog(null);
 t.click(t.pick('_camp.open'));t.ticks(4);
 t.state.misc.bag={modal:'confirm',type:1};t.ticks(1);
 assert.equal(t.presentations.some(p=>p.selection),false);
});

test('砲装備ドラッグの縦閾値未満なら、横隣の現座標ボタンで押音と装備成立',()=>{
 const t=fixture({equipmentOptions:part=>Array.from({length:8},(_,id)=>({id,part,level:2,equipped:id===0})),equipmentScrollMax:()=>98});
 t.state.misc.ototo={state:10,leader:{x:1968,y:460,clip:'waitR'},equipPart:0,equipOffset:0,equipment:[0,0,0],assistants:[]};
 assert.equal(t.view.setView('ototo'),true);
 t.state.misc.ototo.modal='equipment';t.view.paint();t.actions.length=0;
 const a=t.hit(h=>h.type==='ototo.equip'&&h.id===0).rect,b=t.hit(h=>h.type==='ototo.equip'&&h.id===1).rect;
 t.pointer('pointerdown',a.x+30,a.y+20);t.pointer('pointermove',b.x+18,b.y+22);t.pointer('pointerup',b.x+18,b.y+22);
 assert.deepEqual(t.actions.map(v=>v.id),[10,10,11]);
 t.ticks(5);assert.equal(t.actions.length,3);
 t.ticks(1);assert.deepEqual(t.actions.at(-1),{type:'ototo.equip',part:0,id:1});
});

test('おみくじ結果は開いて5F受付待ち、離しSE11のあと更に5Fで受取へ',()=>{
 const t=fixture();
 t.state.misc.shrine={modal:'fortune-result',state:5,selector:0,fortune:{rank:2}};
 t.view.paint();assert.equal(t.pick('shrine.ack'),undefined);
 t.ticks(4);assert.equal(t.pick('shrine.ack'),undefined);
 t.ticks(1);assert(t.pick('shrine.ack'));
 t.pointer('pointerdown',600,210);t.pointer('pointerup',1000,430);
 assert.deepEqual(t.actions,[{type:'ui.audio',id:11}]);
 t.ticks(4);assert.equal(t.actions.length,1);
 t.ticks(1);assert.deepEqual(t.actions.at(-1),{type:'shrine.ack'});
});

test('神社Xは元の88px範囲で押10離11、6更新。報酬・帰宅・Lv結果の受付は5+5F',()=>{
 const t=fixture();t.state.misc.shrine={modal:'menu',state:0};
 t.view.paint();const close=t.pick('shrine.close');
 assert.deepEqual(close.rect,{x:896,y:64,w:88,h:88});
 t.click(close);assert.deepEqual(t.actions.map(a=>a.id),[10,11]);
 t.ticks(5);assert.equal(t.actions.length,2);t.ticks(1);assert.equal(t.actions.at(-1).type,'shrine.close');
 for(const modal of ['result','depart','levelup','fortune-reward']){
  t.state.misc.shrine.modal=modal;t.view.paint();t.actions.length=0;
  assert.equal(t.pick('shrine.ack'),undefined);t.ticks(5);t.click(t.pick('shrine.ack'));
  assert.deepEqual(t.actions,[{type:'ui.audio',id:11}]);
  t.ticks(5);assert.equal(t.actions.at(-1).type,'shrine.ack');
 }
});

test('エリアの held は旧速度を先に加算し、離し時の速度−38で29F目にエリア2確定',()=>{
 const t=fixture({areas:Array.from({length:5},(_,i)=>({id:i+1,name:'area '+(i+1)}))});
 t.showSelection();
 t.pointer('pointerdown',1180.2,520);t.pointer('pointermove',530.2,520);t.ticks(1);
 assert.deepEqual([t.view.getAreaCamera().x,t.view.getAreaCamera().v],[0,-650]);
 assert.equal(t.course(),undefined);
 t.pointer('pointermove',492.2,520);t.ticks(1);
 assert.deepEqual([t.view.getAreaCamera().x,t.view.getAreaCamera().v],[-650,-38]);
 t.pointer('pointerup',492.2,520);
 t.ticks(6);assert.equal(t.view.getAreaCamera().x,-824);
 t.ticks(22);assert(t.view.getAreaCamera());assert.equal(t.course(),undefined);
 t.ticks(1);assert.equal(t.view.getAreaCamera(),null);assert.equal(t.course().action.action.areaId,2);
 assert(t.actions.every(a=>a.type==='ui.audio'&&a.id===10));assert.deepEqual(t.state.rng,{seed:1,draws:0});
});

test('原本のエリア報酬アイコン帯を開始点にすると、横に動かしてもカルーセルは起動しない',()=>{
 const t=fixture();t.showSelection();
 t.pointer('pointerdown',550,425);t.pointer('pointermove',270,425);t.ticks(1);
 t.pointer('pointerup',270,425);t.ticks(15);
 assert.equal(t.view.getAreaCamera(),null);assert.equal(t.course().action.action.areaId,1);
 assert.deepEqual(t.actions,[]);
});

test('袋の取得結果は原本位置のOKだけ。開5F、押10・離11、閉じ5F',()=>{
 const t=fixture();t.state.misc.bag={modal:'result',type:1,result:{itemId:31,quantity:1}};
 t.view.paint();t.ticks(4);assert.equal(t.pick('bag.ack'),undefined);
 t.ticks(1);const ok=t.pick('bag.ack');
 assert.deepEqual(ok.rect,{x:741,y:369,w:168,h:72});
 t.pointer('pointerdown',600,260);t.pointer('pointerup',600,260);
 assert.deepEqual(t.actions,[]);
 t.click(ok);assert.deepEqual(t.actions.map(a=>a.id),[10,11]);
 t.ticks(4);assert.equal(t.actions.length,2);
 t.ticks(1);assert.deepEqual(t.actions.at(-1),{type:'bag.ack'});
});

test('探検コースの点滅は有効な押下範囲だけ、2Fずつ桃/黄。離し・場外・未解放は消灯',()=>{
 const img={width:256,height:67},atlas={image:img,cuts:{184:[0,0,256,67]}};
 assert.deepEqual(Array.from({length:8},(_,i)=>campCoursePressTint(i)),['#ff00ff','#ff00ff','#ffff00','#ffff00','#ff00ff','#ff00ff','#ffff00','#ffff00']);
 const t=fixture({atlas});t.showSelection();t.draws.length=0;t.view.paint();assert.equal(t.draws.length,0);
 const r=t.course().rect,x=r.x+r.w/2,y=r.y+r.h/2;
 t.pointer('pointerdown',x,y);assert(t.draws.some(d=>d[0]===img&&d.at(-2)===256&&d.at(-1)===67));
 t.draws.length=0;t.ticks(4);assert(t.draws.length>=4);
 t.draws.length=0;t.pointer('pointermove',x,y+r.h);t.ticks(1);assert.equal(t.draws.length,0);
 t.pointer('pointerup',x,y+r.h);t.draws.length=0;t.view.paint();assert.equal(t.draws.length,0);
 const u=fixture({atlas,areas:[{id:1,name:'locked',locked:true}]});
 u.click(u.pick('_camp.open'));u.ticks(5);u.draws.length=0;
 const l=u.hit(a=>a.type==='ui.notice'&&a.label==='この探検エリアは未解放です').rect;
 u.pointer('pointerdown',l.x+l.w/2,l.y+l.h/2);u.ticks(5);assert.equal(u.draws.length,0);
});
test('日誌スキップが背景より優先。4Fで受付、離しから5F後、発見ポップアップ中は受け付けない',()=>{
 const t=fixture(),e=t.state.expedition;e.topState=4;e.phase='diary';e.frame=3;e.diaryReady=false;
 t.view.paint();assert.equal(t.pick('skipDiary'),undefined);
 e.frame=4;e.diaryReady=true;t.view.paint();
 assert.deepEqual(t.pick('skipDiary').rect,{x:912,y:33,w:216,h:116});
 t.click(t.pick('skipDiary'));assert.deepEqual(t.actions.map(a=>a.id),[10,11]);
 t.ticks(4);assert.equal(t.actions.length,2);t.ticks(1);
 assert.deepEqual(t.actions.at(-1),{type:'skipDiary'});
 assert(!t.actions.some(a=>a.type==='advance'));
 e.diaryPickup={itemId:6,quantity:1};e.frame=5;t.view.paint();
 assert(!t.pick('skipDiary'));assert(t.pick('advance'));
});

test('area pager captures held movement, clamps the ends and ignores a release-only position',()=>{
 const t=fixture({areas:[1,2,3,4].map(id=>({id,name:'area '+id}))});t.showSelection();
 t.pointer('pointerdown',645,90);
 assert(t.captured.has(1));
 assert.equal(t.course().action.action.areaId,2);
 t.pointer('pointermove',800,90);t.ticks(1);
 assert.equal(t.course().action.action.areaId,4);
 t.pointer('pointerup',625,90);t.ticks(3);
 assert.equal(t.course().action.action.areaId,4);
 assert.equal(t.captured.size,0);
 assert.deepEqual(t.actions,[{type:'ui.audio',id:10},{type:'ui.audio',id:10}]);
 assert.deepEqual(t.state.rng,{seed:1,draws:0});
 const old=t.actions.length;
 t.pointer('pointerdown',645,76);t.pointer('pointerup',645,76);
 assert.equal(t.course().action.action.areaId,4);
 assert.equal(t.actions.length,old);
});

test('WebView2 lost mouse capture while pager button stays held is not a release or a drag cancellation',()=>{
 const t=fixture({areas:[1,2,3,4].map(id=>({id,name:'area '+id}))});t.showSelection();
 const drag={pointerType:'mouse',buttons:1};
 t.pointer('pointerdown',645,90,1,drag);
 t.captured.delete(1); // WebView2 emitted lostpointercapture before first pointermove.
 t.pointer('lostpointercapture',667,90,1,drag);
 t.pointer('pointermove',667,90,1,drag);t.ticks(1);
 assert.equal(t.course().action.action.areaId,3);
 t.pointer('pointerup',623,90,1,{...drag,buttons:0});t.ticks(1);
 assert.equal(t.course().action.action.areaId,3);
 t.pointer('pointermove',689,90,1,{...drag,buttons:0});t.ticks(1);
 assert.equal(t.course().action.action.areaId,3);
 assert.deepEqual(t.actions,[{type:'ui.audio',id:10},{type:'ui.audio',id:10}]);
 assert.equal(t.state.rng.draws,0);
});
