import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceCampArea,campAreaIndex,campAreaRestIndex} from '../src/features/camp/camp-area-scroll.js';

test('006e97f8: x−650 の離し速度差で着地点が異なり、原本整数Fで停止する',()=>{
 const cases=[[-38,[-688,-722,-752,-779,-803,-824],29,-626],[-80,[-730,-802,-866,-923,-974,-1019],28,-1252]];
 for(const [v,first,last,x] of cases){
   let state={x:-650,v},frames=[];
   for(let i=1;i<=last;i++){state=advanceCampArea(state.x,state.v,5);frames.push(state.x);assert.equal(state.settled,i===last);}
   assert.deepEqual(frames.slice(0,6),first);assert.equal(state.x,x);
   assert.equal(campAreaRestIndex(state.x,5),-x/626);
 }
});
test('整数全座標でスナップが収束し、左右端はnativeより越えない',()=>{
 const count=5,min=(1-count)*626-293,max=293;
 assert.equal(advanceCampArea(0,1000,count,true).x,max);
 assert.equal(advanceCampArea(0,-10000,count,true).x,min);
 for(let x=min;x<=max;x++){
   let state={x,v:0};
   for(let frame=0;frame<300&&!state.settled;frame++)state=advanceCampArea(state.x,state.v,count);
   assert.equal(state.settled,true,JSON.stringify({x,state}));
   assert.equal(state.index,campAreaIndex(x,count));
 }
});

import {campPagerGeometry,campPagerIndex,campPagerHit,drawCampPager,CAMP_OTOTO_PAGER} from '../src/features/camp/camp-pager.js';
test('JP16.1.1 pager uses original positions, colors, and strict initial capture rectangle',()=>{
 const drawn=[];
 const g=campPagerGeometry(1312,4);
 assert.deepEqual(g,{count:4,y:86,stride:22,span:78,rail:false,left:617,center:656});
 drawCampPager({sprite:(...args)=>drawn.push(args)},g,1,{isEvent:i=>i===0});
 assert.deepEqual(drawn.map(x=>x.slice(0,6)),[617,639,661,683].map(x=>['img021',0,x,86,12,12]));
 assert.deepEqual(drawn.map(x=>x[6]),[{tint:'#ffff00'},{},{tint:'#000000',alpha:200/255},{tint:'#000000',alpha:200/255}]);
 for(const p of [{x:617,y:86},{x:695,y:86},{x:640,y:76},{x:640,y:106}])assert(!campPagerHit(g,p));
 assert(campPagerHit(g,{x:635,y:85}),'space between dots remains touchable');
 assert.equal(campPagerIndex(g,635),0);assert.equal(campPagerIndex(g,640),1);
 assert.equal(campPagerIndex(g,-200),0);assert.equal(campPagerIndex(g,2000),3);
 assert.equal(campPagerGeometry(960,0),null);
 assert.equal(campPagerGeometry(960,16).stride,14);
 assert.equal(campPagerGeometry(1312,23).stride,10);
 assert.equal(campPagerGeometry(1313,4).left,617);
 assert.equal(campPagerGeometry(1312,9,CAMP_OTOTO_PAGER).left,562);
});
test('At >=24 the nine-slice rail and highlight use native f32 arithmetic',()=>{
 const packets=[],g=campPagerGeometry(1312,30);
 drawCampPager({compositePanel:(l,x,y)=>{packets.push({l,x,y});return true}},g,27,{isEvent:()=>true});
 assert.deepEqual(packets.map(p=>[p.x,p.y,p.l.width,p.l.height,p.l.sheet,p.l.packets.length]),[[420,86,472,12,'img102',9],[833,86,27,12,'img102',9]]);
 assert(packets[0].l.packets.every(p=>p[0]===30&&p[5].tint==='#000000'&&p[5].alpha===200/255));
 assert(packets[1].l.packets.every(p=>p[0]===30&&p[5].tint===undefined&&p[5].alpha===1));
 assert.deepEqual(packets[0].l.packets[4][5].part,{x:4,y:4,w:11,h:4});
});
