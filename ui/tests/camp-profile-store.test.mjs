import test from 'node:test';
import assert from 'node:assert/strict';
import {openCampProfileStore} from '../src/features/camp/camp-profile-store.js';
const key='kbcs:camp:offline:1:1312x640:fixture:aaa';
const initial=JSON.stringify({schema:1,profile:{inventory:{140:5,92:1},rng:{seed:10,draws:3},misc:{ototo:{state:10}}}});
const inProgress=JSON.stringify({schema:1,profile:{inventory:{},rng:{seed:42,draws:8},misc:{ototo:{state:12}}}});
function fixture(){
 const records=new Map([[key,initial]]),held=new Set();let writes=0;
 const storage={getItem:k=>records.get(k)??null,setItem:(k,v)=>{writes++;records.set(k,v);}};
 const locks={async request(name,options,fn){
  assert.deepEqual(options,{mode:'exclusive',ifAvailable:true});
  if(held.has(name))return fn(null);
  held.add(name);
  try{return await fn({name});}finally{held.delete(name);}
 }};
 return {storage,locks,writes:()=>writes};
}
test('2画面：古いプロフィールは使用中の工事・在庫・RNGを保存し直せない',async()=>{
 const v=fixture();
 const A=await openCampProfileStore({...v,key}),B=await openCampProfileStore({...v,key});
 assert(A.exclusive);assert.equal(B.reason,'held');assert.equal(B.read(),initial);
 assert(A.write(inProgress));assert(!B.write(initial));await B.release();await A.release();
 const C=await openCampProfileStore({...v,key});
 assert(C.exclusive);assert.equal(C.read(),inProgress);
 assert(C.write(inProgress));assert.equal(v.writes(),1,'同じ内容を書き直さない');
 C.release();
});
test('Web Locks不在・拒否の場合は2画面とも読取のみで、競合しない',async()=>{
 const v=fixture();
 const A=await openCampProfileStore({storage:v.storage,key});
 const B=await openCampProfileStore({storage:v.storage,key,locks:{request(){return Promise.reject(Error('no lock'));}}});
 assert.equal(A.reason,'no-lock');assert.equal(B.reason,'no-lock');
 assert.equal(A.read(),initial);assert.equal(B.read(),initial);
 assert(!A.write(inProgress));assert(!B.write(initial));assert.equal(v.writes(),0);
});
test('ロックを知らない旧クライアントが値を置換した場合も古い書き込みを中止',async()=>{
 const v=fixture(),A=await openCampProfileStore({...v,key});
 v.storage.setItem(key,inProgress);
 assert(!A.write(initial));assert.equal(A.reason,'stale');
 assert.equal(v.storage.getItem(key),inProgress);assert.equal(v.writes(),1);
});
test('保存形式不明・容量エラー・保存領域の遮断は上書きしない',async()=>{
 const v=fixture();
 const unknown=await openCampProfileStore({...v,key});unknown.block('invalid');
 assert.equal(unknown.read(),initial);assert(!unknown.write(inProgress));assert.equal(v.writes(),0);
 const denied=await openCampProfileStore({key,storage:{getItem(){throw Error('denied');}}});
 assert.equal(denied.reason,'unavailable');assert(!denied.write(inProgress));
 const full=await openCampProfileStore({key,locks:v.locks,storage:{getItem:()=>initial,setItem(){throw Error('full');}}});
 assert(!full.write(inProgress));assert.equal(full.reason,'write-failed');assert.equal(full.read(),initial);
});
