import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {connectionSprite,connectionDots} from '../src/features/reference-catalogs/backgrounds/map-connection-packets.js';
import {dm000Markers} from '../src/features/reference-catalogs/backgrounds/demon-map-markers.js';

test('exact original JP connector sprite has the verified 16x16 crop',()=>{
 const png=Buffer.from(connectionSprite.replace(/^data:image\/png;base64,/,''),'base64');
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.equal(png.toString('ascii',12,16),'IHDR');
 assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[16,16]);
 assert.equal(createHash('sha256').update(png).digest('hex'),'ee4057cc93196f08bb049bbf85385d212f434e0dd99d417a200c4087bbb0d7fe');
});
test('all verified edge packets contain only bounded integer draw positions',()=>{
 assert.equal(Object.keys(connectionDots).length,1537);
 assert.equal(Object.values(connectionDots).reduce((n,p)=>n+p.length,0),15667);
 for(const [key,positions] of Object.entries(connectionDots)){
  const coords=key.split(',').map(Number);
  assert.equal(coords.length,4);assert(coords.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=100000));
  assert(positions.length>=1&&positions.length<=200);
  for(const xy of positions)assert(xy.length===2&&xy.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=100000));
 }
 assert.deepEqual(connectionDots['263,2469,320,2374'],[[267,2440],[277,2423],[287,2406],[298,2388]]);
 assert.deepEqual(connectionDots['1124,2412,1094,2353'],[[1105,2382],[1096,2364]]);
 const north=connectionDots['2766,1165,3270,589'];
 assert.equal(north.length,37);assert.deepEqual(north.at(-1),[3247,597]);
});
test('all 46 Demon map edges have 423 original-sprite placements',()=>{
 assert.equal(dm000Markers.lines.length,46);
 const by=new Map(dm000Markers.points.map(p=>[p.index,p]));
 let count=0;
 for(const [i,j] of dm000Markers.lines){
  const a=by.get(i),b=by.get(j),dots=connectionDots[[a.x,a.y,b.x,b.y].join(',')];
  assert(Array.isArray(dots));count+=dots.length;
 }
 assert.equal(count,423);
});
