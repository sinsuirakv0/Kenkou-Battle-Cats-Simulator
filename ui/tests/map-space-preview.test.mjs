import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import data from '../src/features/reference-catalogs/backgrounds/map-space-stars-data.js';
import {validSpaceSample} from '../src/features/reference-catalogs/backgrounds/map-space-preview.js';
import {mapModelPin} from '../src/features/reference-catalogs/backgrounds/map-model-index.js';

test('space star projection retains verified atlas bounds, positions and sample values',()=>{
 assert(validSpaceSample(data));assert.deepEqual(data.pin,mapModelPin);
 assert.deepEqual(data.size,[3871,2844]);assert.deepEqual(data.tile,[1020,453]);assert.deepEqual(data.offset,[-46,-19]);
 assert.deepEqual(data.base,{path:'Image/img019_space.png',cut:[2,569,1020,453]});
 assert.deepEqual(data.stars.map(s=>[s.x,s.y]),[[0,0],[174,58],[348,116],[522,174],[696,232],[870,290],[24,348],[198,406],[372,11],[546,69]]);
 assert.deepEqual(data.stars.map(s=>s.cut[1]),[557,557,557,589,557,557,557,621,557,557]);
 assert.equal(data.alpha.length,180);
 assert.deepEqual(data.alpha[0],[220,240,253,253,240,220,199,186,186,199]);
 assert.deepEqual(data.alpha[45],[255,248,230,209,191,185,191,209,230,248]);
 assert.deepEqual(data.alpha[90],[220,199,186,186,199,220,240,253,253,240]);
 assert.deepEqual(data.alpha[135],[185,191,209,230,248,255,248,230,209,191]);
 assert.equal(createHash('sha256').update(Buffer.from(data.alpha.flat())).digest('hex'),'a50b69b08ee4a507ef725543813d02b62c36b1c9a67980ef4c78f72af9edfc8d');
});
test('mismatched generations, out-of-bounds tiles and malformed alpha fail closed',()=>{
 for(const mutate of [
  d=>d.pin.revision='other',
  d=>d.base.path='Image/img018_space.png',
  d=>d.stars[0].x=1020,
  d=>d.stars[1].cut[0]=1000,
  d=>d.alpha.pop(),
  d=>d.alpha[0][0]=256,
  d=>d.alpha[0].pop(),
 ]){
  const wrong=structuredClone(data);mutate(wrong);assert.equal(validSpaceSample(wrong),false);
 }
});
