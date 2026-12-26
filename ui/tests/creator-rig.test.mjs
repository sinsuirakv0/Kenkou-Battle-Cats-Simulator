import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAssetText} from '../src/features/asset-studio/project.js';
import {buildNativeDrawPackets,evaluateMaAnimTrackValue} from '../src/features/motion/motion-engine.js';
import {addRigPart,buildRigProject,buildRigTransition,canParent,editRigKeys,editRigRest,
  hasAnimatedParents,readRigParents,rigLocalDelta,rigMotionPatch,rigMotionTexts,rigSources,rigTransitionFrame} from '../src/features/character-studio/rig-model.js';
import {rigHitQuad} from '../src/features/character-studio/rig.js';

const imgcutText='[imgcut]\n0\nsynthetic.png\n2\n0,0,32,32,胴\n32,0,16,16,腕\n';
const starter=()=>addRigPart(addRigPart('',imgcutText,0).text,imgcutText,1).text;
const parse=(type,source)=>parseAssetText(type,source).parsed;
const packet=(modelText,key,index,at=0)=>{
  const {project}=buildRigProject({imgcutText,modelText,motionFiles:{maanim:key}},null,true);
  return buildNativeDrawPackets(project,'local',at,{loop:false,useModelAnchor:false}).packets.find(p=>p.partIndex===index);
};
test('blank model uses a hidden root; named cuts become independently movable game-format model parts',()=>{
  const text=starter();
  assert.match(text,/^\[modelanim:model\]\n3\n/);
  const parts=parse('mamodel',text).parts;
  assert.deepEqual(parts.map(p=>[p.parent,p.id,p.imageIndex,p.name]),
    [[-1,-1,0,'基準点'],[0,0,0,'胴'],[0,0,1,'腕']]);
  assert.equal(parts[2].pivotX,8);
  assert.equal(parts[2].pivotY,8);
  assert.deepEqual(packet(text,'',2).positions,[-8,-8,-8,8,8,8,8,-8]);
});
test('append preserves the model version, exact units/config rows, trailing fields and CRLF',()=>{
  const original='[mamodel]\r\n3\r\n1\r\n-1,0,0,0,0,0,4,5,200,200,0,128,0,元の名前\r\n200,720,128,そのまま\r\n1\r\n0,0,6,7,0,0,特別な設定\r\n';
  const next=addRigPart(original,imgcutText,1).text;
  assert.match(next,/200,720,128,そのまま\r\n1\r\n0,0,6,7,0,0,特別な設定\r\n$/);
  const part=parse('mamodel',next).parts[1];
  assert.deepEqual([part.scaleX,part.scaleY,part.opacity,part.name],[200,200,128,'腕']);
  const moved=editRigRest(next,1,{x:25,angle:180});
  assert.match(moved,/0,0,1,1,25,0,8,8,200,200,180,128,0,腕\r\n/);
});
test('parent carries children, descendants cannot become parents, and animated-parent files lock reparenting',()=>{
  let text=starter();
  text=editRigRest(text,2,{parent:1,x:25,y:0});
  assert.equal(canParent(parse('mamodel',text).parts,1,2),false);
  assert.throws(()=>editRigRest(text,1,{parent:2}),/子孫/);
  const before=packet(text,'',2).positions;
  text=editRigRest(text,1,{x:11,y:5});
  const after=packet(text,'',2).positions;
  assert.deepEqual(after.map((p,i)=>p-before[i]),[11,5,11,5,11,5,11,5]);
  assert.equal(hasAnimatedParents({motionFiles:{maanim:'[maanim]\n0\n1\n1,0,1\n1\n0,0,1\n'}}),true);
  assert.throws(()=>editRigRest(text,2,{parent:0},{parentTracked:true}),/親を切り替える/);
});
test('frame edits map absolute UI pose to mamodel-relative native maanim keys and carry children',()=>{
  let model=editRigRest(starter(),1,{x:10,y:3});
  model=editRigRest(model,2,{parent:1,x:25,y:0});
  let maanim=editRigKeys(model,'',1,8,{x:50,y:13,angle:0});
  assert.match(maanim,/^\[modelanim:animation\]\n1\n/);
  assert.deepEqual(parse('maanim',maanim).tracks[0].keys.map(k=>[k.frame,k.value,k.easing]),[[0,0,1],[8,40,1]]);
  assert.deepEqual(packet(model,maanim,2,7).positions,packet(model,'',2).positions);
  const before=packet(model,maanim,2,7).positions;
  const after=packet(model,maanim,2,8).positions;
  assert.deepEqual(after.map((p,i)=>p-before[i]),[40,10,40,10,40,10,40,10]);
  maanim=editRigKeys(model,maanim,1,8,{x:null,y:null,angle:null});
  assert.deepEqual(packet(model,maanim,2,8).positions,before);
});
test('v1 import and key edits preserve unknown track names/columns/lines and existing interpolation',()=>{
  const existing='[maanim]\r\n1\r\n2\r\n1,4,1,位置キー\r\n2\r\n0,0,0,12,t0\r\n20,40,2,3,t20\r\n2,12,3,変更しない\r\n2\r\n0,255,1,2,k0\r\n1,250,1,2,k1\r\n';
  const name='2,12,3,変更しない\r\n2\r\n0,255,1,2,k0\r\n1,250,1,2,k1\r\n';
  let next=editRigKeys(starter(),existing,1,10,{x:12,angle:30});
  assert.ok(next.includes(name));
  assert.ok(next.includes('0,0,0,12,t0\r\n10,12,1,0\r\n20,40,2,3,t20\r\n'));
  next=editRigKeys(starter(),next,1,20,{x:42});
  assert.ok(next.includes('20,42,2,3,t20\r\n'));
  assert.equal(parse('maanim',next).version,1);
  assert.equal(rigMotionPatch({motionFiles:{maanim:existing}},next).motionFiles.attack,next);
});
test('repeating or ambiguous imported transform tracks are never silently rewritten',()=>{
  const repeat='[maanim]\n0\n1\n1,4,-1\n2\n0,0,0\n10,10,0\n';
  assert.equal(editRigKeys(starter(),repeat,1,4,{x:null}),repeat);
  assert.throws(()=>editRigKeys(starter(),repeat,1,10,{x:30}),/反復/);
  const duplicate='[maanim]\n0\n2\n1,4,1\n1\n0,0,1\n1,4,1\n1\n0,0,1\n';
  assert.throws(()=>editRigKeys(starter(),duplicate,1,4,{x:30}),/複数/);
});
test('canvas geometry selects transformed sprite bounds and moves in rotated/scaled parent coordinates',()=>{
  assert.equal(rigHitQuad([0,-10,10,0,0,10,-10,0],3,2),true);
  assert.equal(rigHitQuad([0,-10,10,0,0,10,-10,0],9,9),false);
  assert.equal(rigHitQuad([0,0,0,0,0,0,0,0],0,0),false);
  assert.deepEqual(rigLocalDelta({matrix:[0,-1,0,1,0,0],nativeScaleX:200,nativeScaleY:50},100,-10,20),[10,20]);
  assert.throws(()=>rigLocalDelta({matrix:[1,0,0,0,1,0],nativeScaleX:0,nativeScaleY:1},100,5,5),/拡縮/);
});


test('four native slots are independent and legacy attack data follows an atomic patch',()=>{
  const modelText=starter();
  const current={imgcutText,modelText,motionFiles:{maanim:editRigKeys(modelText,'',1,4,{x:9})}};
  const attack=rigMotionTexts(current).attack;
  assert.equal(rigSources(current,'idle').maanim,'');
  assert.match(attack,/^\[modelanim:animation\]/);
  const walk=editRigKeys(modelText,'',1,2,{y:10});
  const patched={...current,...rigMotionPatch(current,walk,'walk')};
  assert.deepEqual(Object.keys(patched.motionFiles),['walk','idle','attack','knockback']);
  assert.equal(patched.motionFiles.attack,attack);
  assert.equal(patched.motionFiles.walk,walk);
  assert.equal(patched.motionFiles.idle,'');
  assert.equal(patched.motionFiles.knockback,'');
  assert.notDeepEqual(buildRigProject(patched,null,true,'walk').project.motions,
    buildRigProject(patched,null,true,'attack').project.motions);
  assert.throws(()=>rigMotionPatch(current,walk,'__proto__'),/未対応/);
});

test('a two-slot preview cuts source frame to target 0F, with exact independent native packets',()=>{
  const modelText=starter();
  const project={imgcutText,modelText,motionFiles:{
    walk:editRigKeys(modelText,'',1,8,{x:22}),
    attack:editRigKeys(modelText,'',1,0,{angle:45}),
  }};
  const transition=buildRigTransition(project,null,'walk','attack',5);
  assert.equal(transition.sourceFrame,5);
  for(const [cursor,slot,frame] of [[0,'walk',0],[5,'walk',5],[6,'attack',0],[7,'attack',1]]){
    const selected=rigTransitionFrame(transition,cursor);
    assert.deepEqual([selected.slot,selected.frame],[slot,frame]);
    assert.deepEqual(buildNativeDrawPackets(selected.project,'local',selected.frame,{loop:false,useModelAnchor:false}).packets.find(p=>p.partIndex===1),
      packet(modelText,project.motionFiles[slot],1,frame));
  }
  assert.throws(()=>buildRigTransition(project,null,'attack','attack'),/別の/);
  assert.throws(()=>buildRigTransition(project,null,'walk','idle'),/読み込み/);
  assert.throws(()=>buildRigTransition(project,null,'walk','attack',9),/切り替え元フレーム/);
});

test('active parent inspection uses native interpolation and ordered last-writer, rejects repair-worthy cycles',()=>{
  const model=parse('mamodel',starter());
  const safe=parse('maanim','[maanim]\n0\n2\n2,0,1\n2\n0,0,1\n8,1,1\n2,0,1\n1\n10,0,1\n');
  assert.deepEqual(readRigParents(model,safe,7),[-1,0,0]);
  assert.deepEqual(readRigParents(model,safe,8),[-1,0,1]);
  assert.deepEqual(readRigParents(model,safe,10),[-1,0,0]);
  const line=parse('maanim','[maanim]\n0\n1\n2,0,1\n2\n0,-1,0\n4,1,0\n').tracks[0];
  assert.deepEqual([0,1,2,3,4].map(frame=>evaluateMaAnimTrackValue(line,frame)),[-1,-1,0,0,1]);
  const cyclic=parse('maanim','[maanim]\n0\n2\n1,0,1\n1\n0,2,1\n2,0,1\n1\n0,1,1\n');
  const bad=parse('maanim','[maanim]\n0\n1\n2,0,1\n1\n4,512,1\n');
  assert.throws(()=>readRigParents(model,cyclic,0),/循環/);
  assert.deepEqual(readRigParents(model,bad,3),[-1,0,0]);
  assert.throws(()=>readRigParents(model,bad,4),/範囲外/);
});
