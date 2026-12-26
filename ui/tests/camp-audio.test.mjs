import test from 'node:test';
import assert from 'node:assert/strict';
import {campSoundUrl,campAudioSnapshot,campAudioEvents,createCampAudio} from '../src/features/camp/camp-audio.js';
const pin={buildId:'fixture',revision:'0'.repeat(40)};
const state=()=>({expedition:{phase:'idle',frame:0,level:1,diaryIndex:0},misc:{shrine:{state:0,frame:0,selector:0},bag:{},ototo:{}}});
const flush=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));};
test('only allowlisted installed pin URLs; no remote path',()=>{
 assert.equal(campSoundUrl(52,pin),'/api/stage-audio/52?source=installed&localBuild=fixture&localRevision='+'0'.repeat(40));
 assert.throws(()=>campSoundUrl(999,pin));assert.throws(()=>campSoundUrl(52,{...pin,buildId:'../x'}));
});
test('sound transitions: frame49/clip-end/lineup/departure and dedup',()=>{
 const s=state(),a=campAudioSnapshot(s);s.expedition.phase='departing';const b=campAudioSnapshot(s);
 assert.deepEqual(campAudioEvents(a,b),[7]);assert.deepEqual(campAudioEvents(b,b),[]);
 s.misc.shrine={state:1,selector:1,frame:48};const p=campAudioSnapshot(s);s.misc.shrine.frame=49;const q=campAudioSnapshot(s);
 assert.deepEqual(campAudioEvents(p,q),[16]);assert.deepEqual(campAudioEvents(q,q),[]);
 s.misc.shrine.selector=0;s.misc.shrine.modal='result';assert.deepEqual(campAudioEvents(q,campAudioSnapshot(s)),[54]);
});
test('audio uses injected mock and remains independent of state; no fetch before enable, no duplicate or stale sound',async()=>{
 const urls=[],played=[],voices=[],revoked=[];
 const makeAudio=url=>{const a={url,paused:false,play(){played.push(url);return Promise.resolve();},pause(){this.paused=true;},removeAttribute(){},load(){}};voices.push(a);return a;};
 const api=createCampAudio(pin,{fetcher:async url=>{urls.push(url);return {ok:true,headers:{get:()=> 'audio/wav'},blob:async()=>({size:2,tag:url.split('/').at(-1).split('?')[0]})};},makeAudio,makeUrl:blob=>'mock:'+blob.tag,revokeUrl:url=>revoked.push(url)});
 const s=state();api.observe(s);await flush();assert.equal(urls.length,0);api.enable();await flush();assert.deepEqual(played,['mock:52']);
 const before=JSON.stringify(s);api.observe(s);api.observe(s);await flush();assert.deepEqual(played,['mock:52']);assert.equal(JSON.stringify(s),before);
 s.expedition.phase='departing';api.observe(s);await flush();assert.deepEqual(played,['mock:52','mock:7']);assert.equal(voices[0].paused,true);
 api.observe(s);await flush();assert.equal(played.length,2);api.suspend(true);assert.equal(voices[1].paused,true);
 s.expedition.phase='exploring';api.observe(s);await flush();assert.equal(played.length,2);api.suspend(false);await flush();assert.equal(played.at(-1),'mock:52');
 api.dispose();await flush();assert.ok(voices.every(a=>a.paused));assert.deepEqual(revoked.sort(),['mock:52','mock:7']);
 assert.ok(urls.every(u=>u.startsWith('/api/stage-audio/')&&u.includes('source=installed')));
});
test('missing media stays silent, no network fallback; explicit local file overrides',async()=>{
 const requests=[],messages=[],played=[];
 const api=createCampAudio(pin,{fetcher:async url=>{requests.push(url);return{ok:false};},report:m=>messages.push(m),makeUrl:file=>'mock:'+file.name,revokeUrl:()=>{},makeAudio:url=>({play(){played.push(url);return Promise.resolve()},pause(){},removeAttribute(){},load(){}})});
 api.observe(state());api.enable();await flush();
 assert.equal(played.length,0);assert.equal(requests.length,1);assert.ok(messages.some(v=>v.includes('導入済み音源なし')));
 api.enable();await flush();assert.equal(requests.length,1);
 api.installFile(52,{name:'user-owned.wav',size:1});await flush();assert.deepEqual(played,['mock:user-owned.wav']);assert.equal(requests.length,1);
 api.dispose();
});

test('ototo completion stops BGM, plays 29 once, closing restores BGM',async()=>{
 const played=[],voices=[];
 const api=createCampAudio(pin,{fetcher:async url=>({ok:true,headers:{get:()=> 'audio/wav'},blob:async()=>({size:2,tag:url.split('/').at(-1).split('?')[0]})}),makeUrl:blob=>'mock:'+blob.tag,revokeUrl:()=>{},makeAudio:url=>{const a={url,paused:false,play(){played.push(url);return Promise.resolve();},pause(){this.paused=true;},removeAttribute(){},load(){}};voices.push(a);return a;}});
 const s=state();s.chrome={view:'ototo'};s.misc.ototo.state=13;api.observe(s);api.enable();await flush();
 assert.deepEqual(played,['mock:52']);
 s.misc.ototo.modal='complete';api.observe(s);api.observe(s);await flush();
 assert.deepEqual(played,['mock:52','mock:29']);assert.equal(voices[0].paused,true);
 const signature=JSON.stringify(s);api.observe(s);await flush();assert.equal(played.length,2);assert.equal(JSON.stringify(s),signature);
 s.misc.ototo.modal=null;s.misc.ototo.state=10;api.observe(s);await flush();
 assert.deepEqual(played,['mock:52','mock:29','mock:52']);
 api.dispose();
});


test('WebAudioのresumeは許可クリック内、未到着の押下音が離し音より後から鳴らない',async()=>{
 let gesture=false,now=0,release10,resumes=0;
 const played=[],requested=[];
 const context={
  state:'suspended',destination:{},
  resume(){assert(gesture,'resume must be inside the activation');resumes++;this.state='running';return Promise.resolve();},
  close(){this.state='closed';return Promise.resolve();},
  createGain:()=>({gain:{value:1},connect(){},disconnect(){}}),
  createBufferSource:()=>({connect(){},disconnect(){},stop(){},start(){played.push(this.buffer);}}),
  async decodeAudioData(bytes){return Number(new TextDecoder().decode(bytes));}
 };
 const api=createCampAudio(pin,{
  makeContext:()=>context,clock:()=>now,
  fetcher:async url=>{
   const n=Number(url.split('/').at(-1).split('?')[0]);requested.push(n);
   if(n===10)await new Promise(r=>{release10=r;});
   return new Response(String(n),{headers:{'Content-Type':'audio/wav'}});
  }
 });
 api.observe(state());assert.deepEqual(requested,[]);
 gesture=true;api.enable();gesture=false;assert.equal(resumes,1);
 await flush();assert.equal(requested.filter(id=>id===10).length,1);
 api.effect(10);api.effect(11);
 await flush();assert.deepEqual(played,[52,11]);
 now=250;release10();await flush();assert.deepEqual(played,[52,11]);
 api.effect(10);api.effect(11);await flush();assert.deepEqual(played,[52,11,10,11]);
 api.dispose();
});
test('オトート開始・作業・完了のBGMとSE: 7終了まで52を再開せず、完了29は一度',async()=>{
 const played=[],sounds=[];
 const api=createCampAudio(pin,{
  fetcher:async url=>({ok:true,headers:{get:()=> 'audio/wav'},blob:async()=>({size:2,tag:Number(url.split('/').at(-1).split('?')[0])})}),
  makeUrl:blob=>blob.tag,revokeUrl(){},
  makeAudio:id=>{const a={id,play(){played.push(id);return Promise.resolve();},pause(){},removeAttribute(){},load(){}};sounds.push(a);return a;}
 });
 const s=state();s.chrome={view:'ototo'};s.misc.ototo.state=10;
 api.observe(s);api.enable();await flush();assert.deepEqual(played,[52]);
 s.misc.ototo.state=11;api.observe(s,{userAction:'ototo.start',accepted:true});await flush();assert.deepEqual(played,[52,7]);
 s.misc.ototo.state=12;api.observe(s);await flush();assert.deepEqual(played,[52,7]);
 sounds.find(v=>v.id===7).onended();await flush();assert.deepEqual(played,[52,7,52]);
 s.misc.ototo.state=13;s.misc.ototo.modal='complete';api.observe(s);api.observe(s);await flush();assert.deepEqual(played,[52,7,52,29]);
 api.dispose();
});
test('日誌入口・追記・明細・結果と承認のSEを別の遷移に割り当て',()=>{
 const s=state(),a=campAudioSnapshot(s);s.expedition.phase='diary';s.expedition.diaryIndex=1;
 const b=campAudioSnapshot(s);assert.deepEqual(campAudioEvents(a,b),[54]);
 s.expedition.diaryIndex=2;const c=campAudioSnapshot(s);assert.deepEqual(campAudioEvents(b,c),[10]);
 s.expedition.diaryPickup={itemId:1};const d=campAudioSnapshot(s);assert.deepEqual(campAudioEvents(c,d),[29]);
 s.expedition.phase='result';s.expedition.diaryPickup=null;const e=campAudioSnapshot(s);assert.deepEqual(campAudioEvents(d,e),[11]);
 assert.deepEqual(campAudioEvents(d,e,{userAction:'skipDiary',accepted:true}),[],'skip 11 is already dispatched by its release');
 assert.deepEqual(campAudioEvents(e,e,{userAction:'claim',accepted:true}),[11]);
 assert.deepEqual(campAudioEvents(e,e,{userAction:'claim',accepted:false}),[]);
});
