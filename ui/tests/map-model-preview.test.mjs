import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mapModelPin,addModelPreviewList,loadMapModel} from '../src/features/reference-catalogs/backgrounds/map-model-index.js';
import {validMapPacket} from '../src/features/reference-catalogs/backgrounds/map-model-preview.js';
test('model-only projections are pinned and two patterns remain independent',async()=>{
 const rows=[{id:22},{id:25},{id:27},{id:30},{id:1002}];
 assert.strictEqual(addModelPreviewList(rows,{...mapModelPin,revision:'other'}),rows);
 const current=addModelPreviewList(rows,mapModelPin);
 assert.deepEqual(current.map(x=>x.modelPreviews?.map(p=>p.key)??[]),[['MapData_022'],['Map025Clouds'],['MapData_027_00','MapData_027_01'],[],['MapSpaceStars','MapData_space']]);
 const expected={MapData_022:[115,48,[316,240,4954,2407]],MapData_027_00:[50,3,[-117,15,1161,1328]],MapData_027_01:[88,20,[-117,-791,1161,1823]],MapData_space:[37,48,[46,19,3917,2863]]};
 for(const row of current)for(const preview of row.modelPreviews??[]){
  if(['Map025Clouds','MapSpaceStars'].includes(preview.key)){await assert.rejects(()=>loadMapModel(preview.key));continue;}
  const data=await loadMapModel(preview.key), want=expected[preview.key];
  assert.equal(data.packets.length,want[0]);assert.equal(data.points,undefined);assert.deepEqual(data.bounds,want[2]);
  assert(data.packets.every(validMapPacket));
 }
 await assert.rejects(()=>loadMapModel('../other'));
});
test('invalid packet paths and UV fail closed',async()=>{
 const {packets}=await loadMapModel('MapData_022'),p=packets[0];
 assert.equal(validMapPacket({...p,path:'Map/map030_00.png'}),false);
 assert.equal(validMapPacket({...p,uvs:[0,0,0,1,2,1,2,0]}),false);
 assert.equal(validMapPacket({...p,opacity:2}),false);
});
