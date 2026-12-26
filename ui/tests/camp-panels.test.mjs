import assert from 'node:assert/strict';
import test from 'node:test';
import {campPopupBasePackets,campPopupOutlinePackets,drawCampNotification} from '../src/features/camp/camp-chrome.js';
import {drawShrineBackground,drawBagActors,drawOtotoActors,drawShrineEffects,drawMiscPanels,ototoAnimationLetters,equipmentNineSlice,ototoCompletionLines} from '../src/features/camp/camp-panels.js';

function fixture(){
  let depth=0;
  const ctx={save(){depth++},restore(){depth--},fillRect(){},strokeRect(){},setLineDash(){},beginPath(){},arc(){},fill(){}};
  const bag={visible:true,type:1,x:350,y:485,frame:5,modal:null,pageOffset:3};
  const shrine={visible:true,grade:2,selector:1,frame:49,bubbleFrame:12,level:15,gauge:30,fortuneAvailable:true,state:0,pending:0,modal:null,particle:{x:100,y:100,itemId:44},cumulativeXp:3000000};
  const ototo={state:10,frame:0,selected:{id:1,part:0,mix:false},leader:{x:1440,y:460,clip:'waitL',frame:3},assistants:[{x:1500,y:452,clip:'waitL',frame:2},{x:1460,y:450,clip:'waitR',frame:1}]};
  const v={hits:[],calls:[],texts:[],popups:[],ctx,bag,shrine,ototo};
  const r={ctx,W:960,H:640,frame:1,view:'expedition',scroll:0,snapshot:{inventory:{6:1000000,55:2,92:1},misc:{shrine,bag,ototo}},session:{misc:{offerOptions:()=>[0,1,2,3].map(index=>({index,cost:[100000,1000000,3000000,5000000][index],limit:5,count:1,enabled:index<2})),bagOptions:()=>Array.from({length:12},(_,i)=>({itemId:i+31,quantity:1})),recipe:q=>({...q,unlocked:true,hours:12,development:3,level:2,assistants:1,materials:[{itemId:85,quantity:5,have:6}]}),checkRecipe:()=>({ok:true}),timeLabel:()=> '00:30:00'}},
    sprite:(...a)=>{v.calls.push(a);return true},actor:(...a)=>{v.calls.push(a);return true},
    assets:{drawItem:()=>true,actorConfigPoint:()=>({y:-200}),drawCannonPart:(ctx,q,x,y,w,h)=>{v.calls.push(['part',q.part,x,y,w,h]);return true}},
    text:(...a)=>v.texts.push(a),nativePopup:rect=>v.popups.push(rect),hit:(...a)=>v.hits.push(a),clearHits:()=>v.hits.length=0};
  v.r=r;
  v.rendered=()=>{v.hits.length=v.calls.length=v.texts.length=v.popups.length=0;drawShrineBackground(r);drawBagActors(r);drawOtotoActors(r);drawShrineEffects(r);drawMiscPanels(r);assert.equal(depth,0,'Canvas save/restore');};
  return v;
}
const spriteAt=(v,id,x,y,w,h,sheet='img060_01')=>v.calls.some(a=>a[0]===sheet&&a[1]===id&&a[2]===x&&a[3]===y&&a[4]===w&&a[5]===h);
const hasHit=(v,type)=>v.hits.some(a=>a[1].type===type);
test('神社・袋の背面hitをmodalで遮断、原本画像の閉じる・XP・寸法',()=>{
  const v=fixture(),{shrine,bag}=v;v.rendered();
  assert(hasHit(v,'bag.open'));assert(hasHit(v,'shrine.tap'));
  assert(v.calls.some(a=>a[0]==='huki001'&&a[1]==='huki001_omikuzi'&&a[2]===12&&a[3]===296&&a[4]===403));
  shrine.modal='menu';v.rendered();
  assert.equal(v.hits.filter(a=>a[1].type==='ui.confirm'&&a[1].action.type==='shrine.offer').length,2);
  assert(!hasHit(v,'bag.open'));assert(!hasHit(v,'shrine.tap'));
  assert(spriteAt(v,1,743,96,-20,375));
  assert(spriteAt(v,9,727.9,71.9,72.2,72.2,'img006_ja'));
  assert(spriteAt(v,365,200,195,152,38));
  assert(!v.texts.some(a=>String(a[0]).includes('あと ')));
  shrine.modal=null;bag.modal='confirm';v.rendered();
  assert(v.hits.some(a=>a[1].type==='bag.page'&&a[1].delta===1));
  assert.deepEqual(v.popups[0],{x:134,y:80,w:693,h:401});assert(hasHit(v,'bag.roll'));assert(hasHit(v,'bag.close'));assert(v.hits.some(a=>a[1].type==='bag.roll'&&a[0].x===262&&a[0].y===489&&a[0].w===168&&a[0].h===72));
  assert(spriteAt(v,5,273,499,146,53,'img005_1'));
  assert(spriteAt(v,4,546,499,137,53,'img005_1'));
  bag.type=0;v.rendered();assert(!hasHit(v,'bag.page'));
});
test('オトート中央カード606×345、周辺80%、時間と開始ボタンの元座標',()=>{
  const v=fixture(),{r,ototo}=v;r.view='ototo';r.scroll=960;ototo.modal='select';v.rendered();
  assert(spriteAt(v,228,209,173,104,173));assert(spriteAt(v,228,414,173,-104,173));
  assert(spriteAt(v,7,471,355,256,67));assert(spriteAt(v,303,519,364,161,49));
  assert(spriteAt(v,233,209,380,207,44));
  assert(v.hits.some(a=>a[1].type==='ui.confirm'&&a[1].action.type==='ototo.start'));
  assert(hasHit(v,'ototo.close'));assert(hasHit(v,'ototo.select'));assert(hasHit(v,'ototo.equipAll'));
  assert.equal(v.calls.filter(a=>a[0]==='img060_01'&&a[1]===228&&Math.abs(a[4])===83.2).length,4);
  ototo.modal=null;ototo.state=12;ototo.remaining=1800;v.rendered();
  assert(spriteAt(v,3,346,72,268,426));assert(spriteAt(v,3,614,72,-45,426));
  assert(spriteAt(v,45,381,408,51,52));
  assert(v.hits.some(a=>a[1].action?.type==='ototo.shorten'&&a[0].x===370&&a[0].y===381&&a[0].w===73&&a[0].h===88));
  assert(v.hits.some(a=>a[1].action?.type==='ototo.cancel'&&a[0].x===542&&a[0].y===118&&a[0].w===88&&a[0].h===88));
  assert(spriteAt(v,38,570,157,32,32));
  assert(v.hits.some(a=>a[1].type==='ui.notice'&&a[0].x===447&&a[0].y===381));
  assert(v.calls.some(a=>a[0]==='img060_01'&&a[1]===46&&a[6]?.tint==null));
  assert(v.calls.some(a=>a[0]==='img060_01'&&a[1]===27&&a[6]?.tint==='#c4c4c4'));
  ototo.state=11;ototo.frame=31;v.rendered();assert(hasHit(v,'ototo.skip'));
  ototo.state=13;ototo.modal='complete';v.rendered();assert(hasHit(v,'ototo.ack'));
});
test('原本共通popupは本文を描画して操作盤を遮断。おみくじ追加報酬も独立モーダル',()=>{
 const v=fixture(),{shrine}=v;shrine.result={itemId:85,quantity:2};shrine.modal='result';v.rendered();
 assert.deepEqual(v.popups[0],{x:145,y:248,w:670,h:144});assert(hasHit(v,'shrine.ack'));assert(!hasHit(v,'bag.open'));
 shrine.modal='fortune-reward';v.rendered();assert.deepEqual(v.popups[0],{x:145,y:239,w:670,h:162});assert(hasHit(v,'shrine.ack'));
 assert(v.texts.some(a=>String(a[0]).includes('ご利益あり！')));
});

test('素材合成・開発：本家の時間ラベルが帯の後、説明文と在庫矢印、縮小前の原本パネル合成',()=>{
  const v=fixture(),{r,ototo}=v;r.view='ototo';r.scroll=960;ototo.modal='select';ototo.selected={id:0,part:0,mix:true};
  const composed=[];r.compositePanel=(spec,x,y,k)=>{composed.push({spec,x,y,k});return true};v.rendered();
  const bar=v.calls.findIndex(a=>a[0]==='img060_01'&&a[1]===248&&a[2]===489&&a[3]===318);
  const label=v.calls.findIndex(a=>a[0]==='img060_01'&&a[1]===374&&a[2]===491&&a[3]===307);
  assert(bar>=0&&label>bar,'時間ラベルは下地の後');
  assert(v.texts.some(a=>String(a[0]).includes('土台」「装飾')));assert(spriteAt(v,247,209,108,34,35));assert(hasHit(v,'ototo.materialToggle'));
  assert(v.calls.some(a=>a[0]==='img060_01'&&a[1]===299&&a[2]===714&&a[3]===179));
  assert(v.calls.some(a=>a[0]==='img060_03'&&a[1]===17&&a[4]===128&&a[5]===128));
  assert(composed.some(a=>a.spec.key==='ototo-card-606'&&a.spec.width===606&&a.k===1));
  assert(composed.some(a=>a.spec.key==='ototo-card-606'&&a.spec.width===606&&a.k===.8));
  assert(composed.some(a=>a.spec.key==='ototo-description-890'&&a.spec.height===126));
  ototo.selected={id:1,part:0,mix:false};
  for(let stage=0;stage<3;stage++){
    r.session.misc.recipe=q=>({...q,hours:1,development:stage,level:1,assistants:4,materials:[{itemId:85,quantity:5,have:2}]});
    v.rendered();
    assert(v.calls.some(a=>a[0]==='part'&&a[1]===[1,2,0][stage]&&a[2]===238&&a[3]===193));
    assert(v.calls.some(a=>a[0]==='img060_01'&&a[1]===308));
    assert(v.calls.some(a=>a[6]?.tint==='red'));
  }
});


test('神社粒子の残留防止、原本状態1/5と描画座標および袋モーダル',()=>{
  const v=fixture(),{r,shrine,bag}=v;
  const items=[];
  r.assets.drawItemNative=(ctx,id,x,y,scale)=>{items.push({id,x,y,scale});return true;};
  shrine.particle={x:164,y:297,itemId:85,quantity:1};
  shrine.visible=true;shrine.state=0;shrine.selector=0;bag.modal='confirm';
  drawShrineEffects(r);assert.equal(items.length,0,'奉納完了後、袋確認背後には粒子が無い');
  for(const state of [2,4]){shrine.state=state;drawShrineEffects(r)}assert.equal(items.length,0);
  shrine.state=1;shrine.selector=1;shrine.frame=48;drawShrineEffects(r);assert.equal(items.length,0);
  shrine.frame=49;drawShrineEffects(r);assert.deepEqual(items,[{id:85,x:164,y:297,scale:.6}]);
  r.scroll=10;drawShrineEffects(r);assert.deepEqual(items.at(-1),{id:85,x:154,y:297,scale:.6});
  shrine.state=5;shrine.particle={x:173,y:298,itemId:0};drawShrineEffects(r);
  assert(spriteAt(v,3,163,298,49,59,'img060_04'));assert.equal(items.length,2);
  shrine.visible=false;drawShrineEffects(r);assert.equal(items.length,2);
});


test('神社の原本当たり判定・おみくじ結果のcallback座標とlocalizable見出し',()=>{
 const v=fixture(),{r,shrine}=v;v.rendered();
 assert(v.hits.some(a=>a[1].type==='shrine.tap'&&a[0].x===94&&a[0].y===217&&a[0].w===120&&a[0].h===200));
 assert(v.hits.some(a=>a[1].type==='shrine.tap'&&a[0].x===214&&a[0].y===282&&a[0].w===90&&a[0].h===60));
 shrine.state=5;shrine.selector=0;shrine.modal='fortune-result';shrine.fortune={rank:2,categories:[0,7,8],texts:['あ','い','う'],text:'<color=255,255,0>次回に期待！</color>'};v.rendered();
 assert.deepEqual(v.popups[0],{x:136,y:168,w:689,h:315});
 assert(spriteAt(v,0,321,116,315,86,'img060_04'));assert(spriteAt(v,6,338,210,288,87,'img060_04'));
 assert(v.texts.some(a=>String(a[0]).includes('願望：あ')));assert(v.texts.some(a=>String(a[0]).includes('争事：い')));assert(v.texts.some(a=>a[0]==='展望：'));
 shrine.modal='levelup';shrine.level=2;r.session.misc.tables={levels:[{}, {text:'世界が平和になった気がした'}]};v.rendered();assert(v.texts.some(a=>a[0]==='世界が平和になった気がした'));
});
test('オトート原本開始文字・吹き出し・完了種別と新旧値色分け',()=>{
 const v=fixture(),{r,ototo}=v;r.view='ototo';r.scroll=960;ototo.state=10;ototo.leader.bubbleFrame=17;v.rendered();
 assert(v.calls.some(a=>a[0]==='huki001'&&a[1]==='hammerR'&&a[2]===17&&a[3]===480&&a[4]===460));
 assert.deepEqual(ototoAnimationLetters(12,960,'mix'),[{cut:370,x:-28,y:-1,size:504}]);
 assert.deepEqual(ototoAnimationLetters(31,960,'develop').map(a=>a.cut),[179,317,179,180,181]);
 assert.deepEqual(ototoAnimationLetters(31,960,'remodel').map(a=>a.cut),[372,373,179,180,181]);
 assert.deepEqual(ototoAnimationLetters(31,960,'upgrade').map(a=>a.cut),[318,316,179,180,181]);
 ototo.state=13;ototo.leader.mode=2;ototo.leader.bubbleFrame=31;ototo.completion={kind:'upgrade',id:1,part:1,displayPart:1,oldLevel:2,newLevel:3};ototo.modal='complete';ototo.frame=3;v.rendered();
 assert(v.calls.some(a=>a[0]==='huki001'&&a[1]==='hammerL'&&a[2]===31));
 assert(v.texts.some(a=>a[0]==='スロウ砲の土台強化が完了しました！'&&a[3].color==='#ff00ff'));
 assert(v.texts.some(a=>a[0]==='LEVEL 2 → '&&a[3].color==='#fff'));
 assert(v.texts.some(a=>a[0]==='3'&&a[3].color==='rgb(255,255,0)'));
});

test('小袋・大袋候補の原本callback座標・5行clipと受取文',()=>{
 const v=fixture(),{r,bag}=v,items=[],clip=[];
 r.assets.drawItem=(ctx,id,x,y,w,h)=>{items.push({id,x,y,w,h});return true};
 r.ctx.rect=(...a)=>clip.push(a);r.ctx.clip=()=>{};
 bag.modal='confirm';bag.type=1;bag.pageOffset=0;v.rendered();
 assert.deepEqual(clip.at(-1),[134,220,693,227]);
 assert(items.some(a=>a.id===31&&a.x===252&&a.y===223&&a.w===40&&a.h===40));
 assert(items.some(a=>a.id===35&&a.x===252&&a.y===399&&a.w===40&&a.h===40));
 assert(v.texts.some(a=>String(a[0]).includes('+1')&&a[1]===323&&a[2]===228));
 assert(v.hits.some(a=>a[1].type==='bag.page'&&a[0].x===697&&a[0].w===36));
 bag.type=2;bag.modal='result';bag.result={itemId:1,quantity:1};v.rendered();
 assert(v.texts.some(a=>a[0]==='ゲットしました！'));assert(hasHit(v,'bag.ack'));
});

test('砲装備専用パネル・原本atlas九分割・タブ選択と装備当たり判定',()=>{
 const v=fixture(),{r,ototo}=v;r.view='ototo';r.scroll=960;ototo.state=10;ototo.equipment=[1,1,0];
 r.session.misc.equipmentAvailable=()=>true;
 r.session.misc.equipmentOptions=p=>Array.from({length:p===0?2:p===1?3:1},(_,id)=>({id,part:p,level:p===0?2:0,equipped:ototo.equipment[p]===id}));
 r.session.misc.equipmentScrollMax=()=>0;v.rendered();
 assert(hasHit(v,'ototo.equipmentOpen'));
 ototo.modal='equipment';ototo.equipPart=0;ototo.equipOffset=0;v.rendered();
 assert(hasHit(v,'ototo.equipmentClose'));assert(!hasHit(v,'ototo.start'));
 assert(v.hits.some(a=>a[1].type==='ototo.equip'&&a[1].id===1&&a[0].x===519&&a[0].y===205));
 assert(v.hits.some(a=>a[1].type==='ototo.equipmentPart'&&a[1].part===1));assert(!v.hits.some(a=>a[1].type==='ototo.equipmentPart'&&a[1].part===2));
 assert(spriteAt(v,99,685,94,68,68,'img029_ja'));assert(spriteAt(v,86,399,129,162,32,'img029_ja'));
 assert(v.calls.some(a=>a[0]==='img024_ja'&&a[1]===2));
 const packets=equipmentNineSlice({x:219,y:1,width:59,height:305},{x:246,y:58,width:4,height:219},509,305);
 assert.equal(packets.length,9);assert.deepEqual(packets[4],{row:1,col:1,sx:246,sy:58,sw:4,sh:219,dx:27,dy:57,dw:454,dh:219});
});


test('作業画面の隊長は世界座標100%の描画を出さず、カードに50%で描画する',()=>{
 const v=fixture();v.r.view='ototo';v.r.scroll=960;v.ototo.state=12;v.ototo.frame=12;v.ototo.leader.frame=8;
 v.rendered();
 const actor=v.calls.filter(a=>a[0]==='castleCustom_mainChara_001');
 assert.deepEqual(actor,[['castleCustom_mainChara_001','castleCustom_mainChara_waitL_open',8,480,289,{scale:.5}]]);
});

test('横スライド中は固定通知を原本RGB172で描き、素材帯は論理カメラがオトート端まで描かない',()=>{
 const v=fixture(),{r}=v;r.view='ototo';r.scroll=960;r.moving=true;r.cameraScroll=820;
 v.rendered();assert.equal(v.calls.some(a=>a[0]==='img060_01'&&a[1]===251),false);
 drawCampNotification(r);
 assert.deepEqual(v.calls.filter(a=>a[6]?.tint==='#acacac').map(a=>a[1]),[9,12,13,11]);
 assert(v.calls.some(a=>a[1]===9&&a[2]===835&&a[3]===10));
 r.cameraScroll=960;v.rendered();assert(v.calls.some(a=>a[0]==='img060_01'&&a[1]===251));
 v.calls.length=0;drawCampNotification(r);assert(v.calls.every(a=>a[6]===undefined));
});

test('共通確認の押下枠は原本36×65の9分割。外側だけ1px足して内寸は別画像としない',()=>{
 const p=campPopupOutlinePackets({x:20,y:40,w:168,h:72});
 assert.equal(p.length,9);
 assert.deepEqual(p[0],{src:{x:0,y:0,w:12,h:16},x:19,y:39,w:18,h:24});
 assert.deepEqual(p[4],{src:{x:12,y:16,w:12,h:33},x:37,y:63,w:134,h:26});
 assert.deepEqual(p[8],{src:{x:24,y:49,w:12,h:16},x:171,y:89,w:18,h:24});
 const base=campPopupBasePackets({x:20,y:40,w:168,h:72});
 assert.deepEqual(base[4],{src:{x:32,y:16,w:-10,h:33},x:52,y:56,w:104,h:40});
 assert.deepEqual(base[8],{src:{x:22,y:49,w:32,h:16},x:156,y:96,w:32,h:16});
});

test('オトート帰宅完了の5種類は導入済み翻訳上のテンプレートと完了後の値を使う',()=>{
 const t=k=>'$'+'{'+k+'}';
 const table={Castle_dev_finish00:'castle'+t('level1')+'→'+t('level2'),Castle_dev_finish01:'develop '+t('recipeName')+' '+t('partsName'),
  Castle_dev_finish02:'upgrade '+t('recipeName')+' '+t('partsName')+'<br>Lv'+t('level1')+'→'+t('level2'),
  Castle_dev_finish03:'remodel '+t('recipeName')+' '+t('partsName'),Castle_dev_finish04:'mix '+t('itemName')+' '+t('value1')+'→'+t('value2')};
 const r={session:{misc:{tables:{localizable:table},itemName:()=> '素材A'}}},job={targetItemId:187};
 const V=(id,kind)=>({id,kind,name:'名前',partName:'部位',oldLevel:4,newLevel:5});
 for(const [id,kind,expected] of [[0,'upgrade',['castle4→5']],[1,'develop',['develop 名前 部位']],
  [1,'upgrade',['upgrade 名前 部位','Lv4→5']],[1,'remodel',['remodel 名前 部位']],[1,'mix',['mix 素材A 4→5']]])
  assert.deepEqual(ototoCompletionLines(r,job,V(id,kind)),expected);
});

test('オトート開始ボタン：押下中だけ原本cut184、黄色3Fと桃1F、解放時は消灯',()=>{
  const v=fixture(),{r,ototo}=v;r.view='ototo';r.scroll=960;ototo.modal='select';
  r.held=type=>type==='ui.confirm';
  for(let f=0;f<4;f++){
    r.snapshot.frame=f;v.rendered();
    const overlay=v.calls.find(a=>a[0]==='img060_01'&&a[1]===184);
    assert.deepEqual(overlay.slice(2,6),[471,355,256,67]);assert.equal(overlay[6]?.tint,f===3?'#ff00ff':'#ffff00');
    const start=v.hits.find(h=>h[1].action?.type==='ototo.start');assert.equal(start[3].updates,6);
  }
  r.held=()=>false;v.rendered();assert(!v.calls.some(a=>a[0]==='img060_01'&&a[1]===184));
  r.held=type=>type==='ui.notice';r.session.misc.checkRecipe=()=>({ok:false,reason:'material-shortage'});v.rendered();
  assert(v.calls.some(a=>a[0]==='img060_01'&&a[1]===184));
  const disabled=v.hits.find(h=>h[0].x===471&&h[0].y===355);assert.equal(disabled[3].release,15);assert.equal(disabled[3].updates,6);
});

test('オトート工事中は全作業で専用地図、非先頭ゼロ時、原本部位レベルと中央寄せ在庫',()=>{
 for(const W of [960,1312]){
  const v=fixture(),{r,ototo}=v,A=(W-960)/2;
  Object.assign(r,{W,view:'ototo',scroll:W});r.snapshot.inventory[55]=12;
  Object.assign(ototo,{state:12,remaining:30,job:{id:2,part:0,development:3,oldLevel:9,kind:'upgrade',hours:12}});
  r.session.misc.timeLabel=()=> '00:00:30';
  v.rendered();
  assert(spriteAt(v,0,A+348,149,265,160,'castleCustom_map_00'));
  assert(!v.calls.some(a=>a[0]==='part'),'工事前の部品画像と混同しない');
  assert(spriteAt(v,255,A+347,323,65,26));
  assert(spriteAt(v,39,A+576,322,39,23));
  assert.deepEqual(v.calls.filter(x=>x[0]==='img060_01'&&x[3]===364).map(x=>x[2]-A),[421,490,506,555,571]);
  assert(spriteAt(v,37,A+392,463,11,14));
  const a=v.calls.findIndex(x=>x[0]==='castleCustom_map_00');
  const b=v.calls.findIndex(x=>x[0]==='img060_01'&&x[1]===38&&x[3]===157);
  const c=v.calls.findIndex(x=>x[0]==='img060_01'&&x[1]===45&&x[3]===408);
  const d=v.calls.findIndex(x=>x[0]==='castleCustom_mainChara_001'&&x[4]===289);
  assert(a<b&&b<c&&c<d);
  ototo.job={id:3,part:0,development:1,kind:'develop',hours:8};v.rendered();
  assert(spriteAt(v,305,A+357,316,146,32));
  assert(spriteAt(v,0,A+348,149,265,160,'castleCustom_map_00'));
  ototo.cancelJobVisual=ototo.job;ototo.job=null;ototo.cancelTransition=10;v.rendered();
  assert(spriteAt(v,305,A+357,316,146,32));
 }
});
