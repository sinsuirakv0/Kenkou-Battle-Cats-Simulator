import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {PACKS,PACK_OFFICIAL_INFO,PACK_ORIGIN} from '../src/features/shop-packs/data.js';
import {officialInfoHref,sourceHref,unitDetailHref} from '../src/features/shop-packs/schema.js';
import {packAcquisitionHtml} from '../src/features/shop-packs/index.js';
import {unitPackLinks,packSkuForUnit,requestedPackSku} from '../src/features/reference-catalogs/plain-lists/unit-pack-links.js';
import {mount,packPath} from '../src/features/reference-catalogs/plain-lists/view.js';
import {openPackList} from '../src/features/reference-catalogs/plain-lists/pack-shared.js';

const root=new URL('../src/features/reference-catalogs/plain-lists/',import.meta.url);
const read=name=>readFileSync(new URL(name,root),'utf8');
const native=JSON.parse(read('packs.json'));
const names=JSON.parse(read('unit-names.json'));
const docs=read('pack-docs.txt');
const db={schemaVersion:9,region:'jp',gameVersion:'16.1.1',revision:native.revision};
const sample=(id,name)=>({id,forms:[{index:0,name}]});

test('six reverse links are exactly derived from same-snapshot original rewards and approved documents',()=>{
  assert.equal(names.revision,native.revision);
  assert.equal(native.revision,'f76704c1beff33d598b671afa58ff5ac3cc70841');
  const approved=new Set(docs.trim().split(/\s+/)),expected={};
  for(const [sku,,,doc,rewards] of native.rows){
    for(const [kind,id,count] of rewards){
      const name=names.records[id];
      if(kind!==1||count<1||id===479||id===558||!name||/^\d+[_-]\d+$/.test(name)||
         doc!=='intro_chara'+id||!approved.has(packPath(doc,PACK_ORIGIN)))continue;
      assert.equal(expected[id],undefined,'ambiguous unit '+id);
      expected[id]=[sku,name];
    }
  }
  assert.deepEqual(unitPackLinks,expected);
  assert.equal(Object.keys(expected).length,6);
  for(const [id,[sku,name]] of Object.entries(expected)){
    const unit=sample(Number(id),name);
    assert.equal(packSkuForUnit(unit,db),sku);
    assert.match(packAcquisitionHtml(unit,{database:db}),new RegExp('/pages/shop-packs/\\?sku='+sku+'"'));
    assert.equal(packAcquisitionHtml(sample(Number(id),name+'違い'),{database:db}),'');
  }
});

test('native identity rejects fake and unknown data; existing public archive links stay intact',()=>{
  const unit=sample(866,'パックマン');
  for(const state of [null,{}, {...db,region:'en'}])assert.equal(packAcquisitionHtml(unit,{database:state}),'');
  for(const flags of [{custom:true},{source:'custom'},{kind:'custom'},{isSpirit:true},{kind:'spirit'}]){
    assert.equal(packAcquisitionHtml({...unit,...flags},{database:db}),'');
  }
  assert.equal(packSkuForUnit(sample(498,'499_1'),db),null);
  assert.equal(packSkuForUnit(sample(498,undefined),db),null);
  assert.equal(packSkuForUnit({id:866,forms:[{index:1,name:'パックマン'}]},db),null);
  assert.match(packAcquisitionHtml(sample(479,'グミネコ'),{database:db}),/pack=school-2023-gummy-cat/);
  assert.match(packAcquisitionHtml(sample(558,'レアガチャネコ'),{database:db}),/pack=anniversary-13-5-rare-cat/);
});

test('SKU parser allows only one canonical nonnegative decimal without an archive selector',()=>{
  assert.equal(requestedPackSku(new URLSearchParams('sku=0')),0);
  assert.equal(requestedPackSku(new URLSearchParams('sku=92')),92);
  for(const q of ['', 'sku=', 'sku=092','sku=-92','sku=9e1','sku=%EF%BC%99%EF%BC%92','sku=92%20','sku=+92',
    'sku=92&sku=92','sku=92&sku=93','sku=92&pack=','sku=92&pack=anniversary-13-5-rare-cat','sku=9999999999']){
    assert.equal(requestedPackSku(new URLSearchParams(q)),null,q);
  }
});

// Minimal DOM harness to exercise the real native pack entrypoint including its
// embedded asset fetches, without invoking platform Wry or external documents.
async function renderPack(query,rows=native.rows){
  const doc={defaultView:{location:{search:query}}};
  function create(tag){
    return {tag,children:[],dataset:{},classList:{add(){}},setAttribute(){},
      ownerDocument:doc,addEventListener(){},append(item){this.children.push(item);},
      replaceChildren(...items){this.children=items;}};
  }
  doc.createElement=create;
  const root=create('div'),previous=globalThis.fetch,requests=[];
  globalThis.fetch=async input=>{
    const name=new URL(input).pathname.split('/').at(-1);
    requests.push(name);
    if(name==='packs.json')return {ok:true,json:async()=>({...native,rows})};
    if(name==='unit-names.json')return {ok:true,json:async()=>names};
    if(name==='pack-docs.txt')return {ok:true,text:async()=>docs};
    throw Error('unexpected fetch '+input);
  };
  try{await openPackList(root,{mount,PACKS,PACK_OFFICIAL_INFO,platform:'desktop',site:PACK_ORIGIN,officialInfoHref,sourceHref,unitDetailHref});}
  finally{globalThis.fetch=previous;}
  const entries=(node,tag)=>[...(node.tag===tag?[node]:[]),...node.children.flatMap(i=>entries(i,tag))];
  return {find:tag=>entries(root,tag),requests,root};
}

test('native pack entry opens one exact SKU, excluding same-campaign siblings, and links back locally',async()=>{
  const sibling=[9200,853,'fixture-same-campaign',null,[[0,6,123]]];
  const {find,requests}=await renderPack('?sku=92',[...native.rows,sibling]);
  assert.deepEqual(requests.sort(),['pack-docs.txt','packs.json','unit-names.json']);
  const products=find('strong').filter(node=>node.textContent.startsWith('#'));
  assert.deepEqual(products.map(i=>i.textContent),['#92 chara_866']);
  assert.equal(find('td').find(i=>i.dataset.label==='内容').children[0].open,true);
  const links=find('a');
  assert.equal(links.find(i=>i.textContent==='すべてのパックを表示').href,'/pages/shop-packs/');
  assert.equal(links.find(i=>i.textContent==='パックマン').href,'/pages/unit-detail/?id=866&form=f');
  assert.equal(links.find(i=>i.textContent==='公式案内').href,PACK_ORIGIN+'/information/appli/battlecats/purchase/android/intro_chara866.html');
  assert.equal(find('input')[0].type,'search');
});

test('unknown and ambiguous SKU queries return the ordinary browse view, while archive routing is unchanged',async()=>{
  for(const q of ['?sku=999999','?sku=92&sku=93']){
    const {find}=await renderPack(q);
    assert.equal(find('a').find(i=>i.textContent==='すべてのパックを表示').hidden,true);
    assert.equal(find('tbody')[0].children.length,50);
  }
  const {find,requests}=await renderPack('?pack=school-2023-gummy-cat');
  assert.deepEqual(requests,[]);
  assert.equal(find('li')[0].id,'pack-school-2023-gummy-cat');
});
