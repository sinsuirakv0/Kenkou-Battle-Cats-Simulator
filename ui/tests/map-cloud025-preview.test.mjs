import {test} from 'node:test';import assert from 'node:assert/strict';
import data from '../src/features/reference-catalogs/backgrounds/map-cloud025-data.js';
test('native cloud sample pin frames and wrap output',()=>{
 assert.equal(data.pin.gameVersion,'16.1.1');assert.equal(data.maxFrame,360);assert.equal(data.shown,20);
 const bytes=Buffer.from(data.frames,'base64'),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 assert.equal(bytes.length,361*20*6);for(let offset=0;offset<bytes.length;offset+=6){const x=view.getFloat32(offset,true),y=view.getUint16(offset+4,true);assert(x>=-500&&x<=2300&&y<=1999)}
 assert.notEqual(view.getFloat32(0,true),view.getFloat32(360*20*6,true));
});
