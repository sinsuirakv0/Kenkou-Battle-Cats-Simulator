import test from 'node:test';
import assert from 'node:assert/strict';
test('戦闘フォントの失敗は次の起動で再試行し、同時呼び出しと正常結果をまとめる',async()=>{
 const before=Object.getOwnPropertyDescriptor(globalThis,'document');
 let fail=true,calls=0;
 Object.defineProperty(globalThis,'document',{configurable:true,value:{fonts:{
  async load(spec){calls++;if(fail)throw Error('temporary failure');return [{status:'loaded',family:spec.match(/"(.+)"/)[1]}];}
 }}});
 try{
  const {prepareBattleText}=await import('../native-text.js');
  const a=prepareBattleText();assert.equal(prepareBattleText(),a);assert.equal(calls,2);
  assert.deepEqual((await a).fonts.map(f=>f.status),['error','error']);
  fail=false;
  const b=prepareBattleText();assert.notEqual(b,a);assert.equal(prepareBattleText(),b);
  const good=await b;assert.equal(calls,4);
  assert.deepEqual(good.fonts.map(f=>[f.family,f.status]),[['KBCS Roboto','loaded'],['KBCS Noto CJK JP Bold','loaded']]);
  assert.equal(prepareBattleText(),b);
 }finally{
  if(before)Object.defineProperty(globalThis,'document',before);else delete globalThis.document;
 }
});

test('戦闘フォントの保留は期限で解除し、復旧済みFaceを保持して古いロードを登録しない',async t=>{
 const original=Object.fromEntries(['document','FontFace','fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 t.after(()=>{
  for(const [key,descriptor] of Object.entries(original)){
   if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
  }
 });
 t.mock.timers.enable({apis:['setTimeout']});
 t.mock.method(console,'warn',()=>{});
 const {nativeFontDeadlineMs}=await import('../native-font.js');
 const {prepareBattleText}=await import('../native-text.js?deadline');
 const roboto={family:'KBCS Roboto',status:'loaded'},bold='KBCS Noto CJK JP Bold';
 const lateCSS=Promise.withResolvers(),lateDecode=Promise.withResolvers();
 const searches=[],requests=[],decoded=[],registered=[];
 const fonts={
  load(spec){searches.push(spec);return spec.includes(bold)?lateCSS.promise:Promise.resolve([roboto]);},
  has(face){return face===roboto||registered.includes(face);},
  add(face){registered.push(face);}
 };
 Object.defineProperty(globalThis,'document',{configurable:true,value:{fonts}});
 Object.defineProperty(globalThis,'fetch',{configurable:true,value:async (url,options)=>{
  requests.push({url,options});
  return {ok:true,arrayBuffer:async()=>new ArrayBuffer(2)};
 }});
 Object.defineProperty(globalThis,'FontFace',{configurable:true,value:class {
  constructor(family,bytes,style){Object.assign(this,{family,bytes,style,status:'loading'});decoded.push(this);}
  async load(){
   if(this===decoded[0])await lateDecode.promise;
   this.status='loaded';return this;
  }
 }});
 const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
 const a=prepareBattleText();assert.equal(prepareBattleText(),a);
 let completed=false;a.then(()=>completed=true);
 t.mock.timers.tick(nativeFontDeadlineMs-1);await flush();assert.equal(completed,false);
 t.mock.timers.tick(1);
 assert.deepEqual((await a).fonts.map(f=>f.status),['loaded','timeout']);
 const b=prepareBattleText();assert.notEqual(a,b);assert.equal(prepareBattleText(),b);
 await flush();
 assert.equal(decoded.length,1);assert.deepEqual(registered,[]);
 t.mock.timers.tick(nativeFontDeadlineMs);
 assert.deepEqual((await b).fonts.map(f=>f.status),['loaded','timeout']);
 assert.equal(requests[0].options.signal.aborted,true);
 const c=prepareBattleText();assert.notEqual(b,c);
 assert.deepEqual((await c).fonts.map(f=>f.status),['loaded','loaded']);
 assert.equal(searches.length,2);
 assert.equal(requests.length,2);
 for(const req of requests){assert.equal(req.url,'/fonts/NotoSansCJKJP-Bold.woff2');assert.equal(req.options.cache,'reload');}
 assert.deepEqual(registered,[decoded[1]]);
 assert.deepEqual(registered[0].style,{weight:'700',style:'normal',display:'swap'});
 lateCSS.resolve([{family:bold,status:'loaded'}]);lateDecode.resolve();
 await flush();t.mock.timers.tick(nativeFontDeadlineMs);await flush();
 assert.deepEqual(registered,[decoded[1]]);
 assert.equal(prepareBattleText(),c);
});
