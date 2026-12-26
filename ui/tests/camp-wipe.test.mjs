import test from 'node:test';
import assert from 'node:assert/strict';
import {campWipeGeometry,campExpeditionWipe,drawCampWipe} from '../src/features/camp/camp-wipe.js';
test('出発・強制帰還ワイプ F1..22、F11/12同位置と40枚の原本三角',()=>{
 assert.deepEqual([1,5,10,11,12,15,20,22].map(f=>campWipeGeometry(f,1312,640).rect.x),[1181,656,0,-131,-131,-524,-1180,-1443]);
 const f=campWipeGeometry(11,1312,640);
 assert.deepEqual(f.rect,{x:-131,y:0,w:1422,h:640});
 assert.equal(f.triangles.length,40);
 assert.deepEqual([0,10,20,30].map(i=>f.triangles[i]),[
  [[-241,-329],[-131,-384],[-131,-274]],[[1401,-329],[1291,-384],[1291,-274]],
  [[-186,-250],[-131,-274],[-131,-226]],[[1346,-250],[1291,-274],[1291,-226]]
 ]);
 assert.equal(campWipeGeometry(0,1312,640),null);assert.equal(campWipeGeometry(23,1312,640),null);
 assert.deepEqual([0,1,11,22,23].map(counter=>campExpeditionWipe({kind:'force',counter})),[0,1,11,22,0]);
});
test('結果終了ワイプはcounter7..28のみ、最後に黒矩形',()=>{
 assert.deepEqual([0,6,7,17,28,29].map(counter=>campExpeditionWipe({kind:'result',counter})),[0,0,1,11,22,0]);
 const packets=[];let depth=0;
 const ctx={save(){depth++;},restore(){depth--;},beginPath(){packets.push('begin');},moveTo(){packets.push('triangle');},lineTo(){},closePath(){},fill(){packets.push('fill');},rect(...args){packets.push(args);}};
 assert.equal(drawCampWipe(ctx,0,1312,640),false);assert.equal(packets.length,0);
 assert.equal(drawCampWipe(ctx,11,1312,640),true);assert.equal(depth,0);
 assert.deepEqual(packets,['begin',...Array(40).fill('triangle'),[-131,0,1422,640],'fill']);
});
