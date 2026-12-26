import test from 'node:test';
import assert from 'node:assert/strict';
import {holdCreatorDrag,creatorMoveReleased} from '../src/features/character-studio/pointer-drag.js';

test('same primary mouse only keeps an active drag through held capture loss',()=>{
 const drag={id:3,pointerType:'mouse'};
 const event=(pointerId=3,pointerType='mouse',buttons=1)=>({pointerId,pointerType,buttons});
 assert.equal(holdCreatorDrag(drag,event()),true);
 assert.equal(holdCreatorDrag(drag,event(4)),false);
 assert.equal(holdCreatorDrag(drag,event(3,'mouse',0)),false);
 assert.equal(holdCreatorDrag(drag,event(3,'mouse',2)),false);
 assert.equal(holdCreatorDrag(drag,event(3,'touch')),false);
 assert.equal(holdCreatorDrag({id:3,pointerType:'pen'},event(3,'pen')),false);
 assert.equal(creatorMoveReleased(drag,event()),false);
 assert.equal(creatorMoveReleased(drag,event(3,'mouse',0)),true);
 assert.equal(creatorMoveReleased(drag,event(4,'mouse',0)),false);
 assert.equal(creatorMoveReleased({id:3,pointerType:'touch'},event(3,'touch',0)),false);
});
