import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {backgroundAssetUrl,loadBackgroundCatalog,sameBackgroundVersion} from '../src/features/reference-catalogs/backgrounds/data.js';
import {scheduleRows} from '../src/features/reference-catalogs/events-media/index.js';
const html=path=>readFile(new URL(path,import.meta.url),'utf8');
test('ホームの一覧グリッドには11種類を重複なく掲載する', async()=>{
  const home=await html('../index.html');
  const menu=home.match(/<section aria-labelledby="reference-catalog-heading">[\s\S]*?<\/section>/)?.[0];
  const routes=[...menu.matchAll(/href="\/pages\/([^/]+)\//g)].map(([,id])=>id);
  assert.deepEqual(new Set(routes),new Set(['talent-orbs','orb-slots','stage-rewards','talents','combos','map-backgrounds','stage-backgrounds','bgm-list','shop-packs','mission-list','login-bonus-list']));
  assert.equal(routes.length,11);
  for(const id of routes)assert.match(await html('../pages/'+id+'/index.html'),/data-reference-catalog/);
});
test('背景一覧は現在の導入データに合わせ、画像を同じ版に固定する',async()=>{
  const exact={schemaVersion:1,kind:'map',region:'jp',rows:[],gameVersion:'16.1.1',buildId:'build-A',revision:'r-A'};
  const value=await loadBackgroundCatalog('map',async(url,init)=>{
    assert.equal(url,'/api/reference-backgrounds?kind=map');assert.equal(init.redirect,'error');
    return Response.json(exact);
  });
  assert.equal(backgroundAssetUrl(value,'Map/map000_01.png'),'/api/asset/Map/map000_01.png?localBuild=build-A&localRevision=r-A');
  assert.throws(()=>backgroundAssetUrl(value,'https://example.test/map000_01.png'));
  assert.equal(sameBackgroundVersion(value,{...value,revision:'r-B'}),false);
  await assert.rejects(loadBackgroundCatalog('stage',()=>Response.json(exact)));
  await assert.rejects(loadBackgroundCatalog('map',()=>Response.json({...exact,region:'en'})));
});
test('スタンプとログボは公開スナップショットを使うひとつの一覧',async()=>{
  const raw=JSON.parse(await html('../src/features/reference-catalogs/events-media/public-event-snapshot.json'));
  assert.equal(raw.schema,'kbc-catalog-public-event/v1');
  assert.equal(scheduleRows('login',raw).length,9);
  assert.equal(scheduleRows('missions',raw).length,185);
});
