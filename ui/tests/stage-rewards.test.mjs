import assert from 'node:assert/strict';
import {test} from 'node:test';
import {conditionText,filterRewards,rewardProjection,searchRows} from '../src/features/reference-catalogs/stage-rewards/model.js';
import {dropChances} from '../src/features/stages/drop-chances.js';

const edition={gameVersion:'16.0.3',buildId:'one',revision:'same'};
const map={key:'S116',name:'にゃんこ配達',nativeMode:3,acquisitionId:10};
const normal=(id,weight)=>({id,count:1,kind:'normal',weight,sourceColumn:5});
const stage=(index,overrides={})=>({id:'S116-'+index,map:'S116',index,name:'差出人不明',rawRewards:['','','','','','100'],rewardMode:-1,drops:[normal(5,100)],...overrides});
const weighted={id:6,count:3,kind:'weight',weight:2,sourceColumn:5};

test('既存の確率処理を再利用し、原本未検証の条件を補完しない',()=>{
 const stages=[
  stage(0),
  stage(1,{rewardMode:8}),
  stage(2,{rewardMode:-3,drops:[weighted,{...weighted,id:7,weight:6,sourceColumn:9}],rawRewards:['','','','','','2','','','','6']}),
  stage(3,{drops:[normal(1,0)],rawRewards:['','','','','','0']}),
  stage(4,{drops:[],scoreRewards:[{id:5,count:2,score:500}],clearRewards:[{id:5,count:4,clear:1}]}),
  stage(5,{missing:true}),
  stage(6,{webMissing:true}),
 ];
 const index=rewardProjection({...edition,maps:[map],stages,rewards:{1:{name:'レーダー'},5:{name:'ネコカン'},6:{name:'XP'},7:{name:'チケット'}}},dropChances);
 assert.deepEqual(Object.keys(index.items),['5','6','7']);
 assert.deepEqual(index.stages.map(s=>s[1]),[0,1,2,4]);
 const rows=searchRows(index);
 assert.deepEqual(rows.map(r=>r.condition),['確定','確率未確認','25%（初回のみ）','75%（初回のみ）','500点以上','初回クリア']);
 assert.equal(rows[0].target,'/pages/stage-detail/?map=S116&stage=0');
 assert.equal(rows[4].target,'/pages/stage-detail/?map=S116&stage=4');
 assert.equal(filterRewards(rows,'ネコカン Ｓ１１６−４','score').count,1);
 assert.equal(filterRewards(rows,'ネコカン Ｓ１１６-４','score').count,1);
 assert.equal(filterRewards(rows,'にゃんこ配達','',1,2).rows.length,2);
});

test('先頭報酬の条件差とほぼ100%の確率を確定と混同しない',()=>{
 assert.match(conditionText('drop',0,100,null),/未取得 0%.*取得後 確定/);
 assert.equal(conditionText('drop',99.9999999,null,null),'100%未満');
 assert.equal(conditionText('drop',100,null,'owned'),'確定（1回のみ）');
 assert.equal(conditionText('clear',5,null,null),'5回クリア');
});


const idRows=searchRows({schemaVersion:1,...edition,maps:{S116:'にゃんこ配達','COTC-I':'宇宙編'},items:{5:'ネコカン',50:'キャットフード'},stages:[
 ['S116',4,'差出人不明',[[5,1,'drop',100,null,null]]],
 ['S116',40,'差出人不明２',[[50,1,'score',500,null,null]]],
 ['COTC-I',4,'太陽系',[[5,2,'clear',1,null,null]]],
]});

test('面IDを完全一致で絞り込み、4と40を混同しない',()=>{
 assert.deepEqual(filterRewards(idRows,'S116-4','').rows.map(r=>r.id),[5]);
 assert.deepEqual(filterRewards(idRows,'S116-40','').rows.map(r=>r.id),[50]);
 assert.equal(filterRewards(idRows,'s116-4','score').count,0);
 assert.equal(filterRewards(idRows,'S116-4 S116-40','').count,0);
});

test('報酬IDを明示した検索は5と50を区別し、種類や名前と組み合わせられる',()=>{
 assert.deepEqual(filterRewards(idRows,'報酬 5','').rows.map(r=>r.id),[5,5]);
 assert.deepEqual(filterRewards(idRows,'報酬：５０','').rows.map(r=>r.id),[50]);
 assert.deepEqual(filterRewards(idRows,'差出人 報酬:5','drop').rows.map(r=>r.id),[5]);
 assert.equal(filterRewards(idRows,'報酬 5 報酬:50','').count,0);
});

test('全角やダッシュ入りの面IDを扱っても日本語名の検索は変わらない',()=>{
 assert.deepEqual(filterRewards(idRows,'ネコ Ｓ１１６−４','').rows.map(r=>r.id),[5]);
 assert.deepEqual(filterRewards(idRows,'ＣＯＴＣ－Ｉ―４','').rows.map(r=>r.id),[5]);
 assert.deepEqual(filterRewards(idRows,'キャットフード','').rows.map(r=>r.id),[50]);
 assert.equal(filterRewards(idRows,'キャットフ−ド','').count,0);
 assert.equal(filterRewards(idRows,'差出人 にゃんこ配達','').count,2);
 assert.equal(filterRewards(idRows,'5','').count,3);
});
