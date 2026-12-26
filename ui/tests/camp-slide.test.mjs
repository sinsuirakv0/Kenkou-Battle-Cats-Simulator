import test from 'node:test';
import assert from 'node:assert/strict';
import {createCampSlide,campSwipeAngle,campSlideOffset,holdCampSlide,releaseCampSlide,advanceCampSlide,requestCampSlide} from '../src/features/camp/camp-slide.js';

test('006b4fac: 10×オフセットと±40px/F、ちょうど端ではsideを変更せず次の越境で成立',()=>{
 const s=createCampSlide(960);
 assert.equal(requestCampSlide(s,'ototo'),true);
 for(let i=1;i<=24;i++){assert.equal(advanceCampSlide(s),true);assert.equal(campSlideOffset(s),40*i);assert.equal(s.side,0);}
 assert.equal(advanceCampSlide(s),true);assert.deepEqual([s.x,s.side,s.v,s.active],[9600,1,0,false]);
 assert.equal(requestCampSlide(s,'expedition'),true);
 for(let i=1;i<=24;i++){advanceCampSlide(s);assert.equal(s.x,9600-400*i);assert.equal(s.side,1);}
 advanceCampSlide(s);assert.deepEqual([s.x,s.side,s.v,s.active],[0,0,0,false]);
});
test('006b4fac: ±45度内のみ、低速releaseの離し位置とoldVで向きが決まる',()=>{
 assert.equal(campSwipeAngle(20,19),true);assert.equal(campSwipeAngle(-20,19),true);
 assert.equal(campSwipeAngle(18,20),false);assert.equal(campSwipeAngle(-18,-20),false);
 const run=(initial,dx,move)=>{const s=createCampSlide(1312,initial);for(const d of dx)holdCampSlide(s,d);assert.equal(campSlideOffset(s),move);releaseCampSlide(s);return s;};
 assert.equal(run('expedition',[-650,0],650).v,80);
 assert.equal(run('expedition',[-700,0],700).v,-80);
 assert.equal(run('expedition',[-700,30],670).v,80);
 assert.equal(run('expedition',[-700,20],680).v,-80);
 assert.equal(run('expedition',[-700],700).v,-700);
});
