import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chapterMapPin,mergeLegacyChapterLayouts} from '../src/features/reference-catalogs/backgrounds/legacy-chapter-layouts.js';
import {validLayout,isBackgroundPath} from '../src/features/reference-catalogs/backgrounds/model.js';
const rows=[{id:30,parts:[0,1,2].map(n=>({id:String(n).padStart(2,'0'),path:'Map/map030_0'+n+'.png'})),layout:null,uses:[{map:'ND',name:'魔界編'}]}];
test('exact stage terrain projections and source boundaries',()=>{
 assert.strictEqual(mergeLegacyChapterLayouts(rows,{...chapterMapPin,revision:'other'}),rows);
 const list=mergeLegacyChapterLayouts(rows,chapterMapPin);
 assert.deepEqual(list.map(x=>x.id),[30,1000,1001,1002]);
 assert.equal(list[0].uses,rows[0].uses);
 const expected=[[18,3890,3092,'#393b52'],[18,3890,3092,'#dcdfd1'],[23,4851,2414,'#cbd1c7']];
 for(const [i,[count,w,h,color]] of expected.entries()){const row=list[i];assert(validLayout(row.parts,row.layout));assert.deepEqual([row.layout.layers.length,row.layout.width,row.layout.height,row.layout.backgroundColor],[count,w,h,color]);assert(row.parts.every(p=>isBackgroundPath(p.path)));}
 assert.match(list[2].sourceScope,/演出なし/);
 assert.equal(list[3].layout,null);assert(list[3].parts.every(p=>isBackgroundPath(p.path)));
});
test('desktop must have all listed original chapter source paths',()=>{
 const one=mergeLegacyChapterLayouts(rows,chapterMapPin,{local:true});
 assert.deepEqual(one.map(r=>r.id),[30]);
 const all=mergeLegacyChapterLayouts(rows,{...chapterMapPin,legacyChapterParts:['Image/img018.png','Image/img019_ja.png','Image/img030.png']},{local:true});
 assert.deepEqual(all.map(r=>r.id),[30,1000]);
 assert.deepEqual(mergeLegacyChapterLayouts([{id:30,parts:[]}],chapterMapPin,{local:true})[0].parts,[]);
 assert.equal(isBackgroundPath('Image/img019.png'),false);
 assert.equal(isBackgroundPath('Image/img018.png?bad=1'),false);
});
