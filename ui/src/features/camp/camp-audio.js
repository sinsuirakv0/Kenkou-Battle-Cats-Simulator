// Original sound IDs and trigger metadata only. Never download a distant sound source.
export const CAMP_SOUND_IDS=Object.freeze([7,10,11,14,15,16,29,42,52,53,54,55]);
const ALLOWED=new Set(CAMP_SOUND_IDS),volume=[0,.25,.5,1];
export function campSoundUrl(id,pin){
 if(!ALLOWED.has(id)||typeof pin?.buildId!=='string'||!/^[-a-zA-Z0-9_.]{1,150}$/.test(pin.buildId)||!/^([a-fA-F0-9]{40})$/.test(pin.revision??''))throw Error('音源ID・版が不正');
 return '/api/stage-audio/'+id+'?'+new URLSearchParams({source:'installed',localBuild:pin.buildId,localRevision:pin.revision});
}
export function campAudioSnapshot(s){
 const e=s.expedition, m=s.misc,sh=m.shrine,o=m.ototo,b=m.bag;
 return {view:s.chrome?.view??'expedition',phase:e.phase,frame:e.frame,expGauge:e.gaugeDisplay,expGaugeStart:e.gaugeStart,level:e.level,levelNotice:!!e.levelNotice,diaryIndex:e.diaryIndex,diaryPickup:!!e.diaryPickup,lineup:!!e.lineup,
  shrineState:sh.state,shrineFrame:sh.frame,shrineSelector:sh.selector,shrineModal:sh.modal,shrineLevel:sh.level,shrineCounter:sh.levelCounter,shrineGauge:sh.gauge,shrineGaugeStart:sh._startGauge,
  bagModal:b.modal,bagVisible:b.visible,ototoState:o.state,ototoModal:o.modal,ototoFinishTransition:o.finishTransition};
}
// Compare only logical state changes, not Canvas paints. Original 52 loop, 7 departure SE, 29 result,
// 53 gauge update, 54 diary advance, and 16/54 shrine frame49/completion verified in native calls.
export function campAudioEvents(a,b,{userAction=null,accepted=false}={}){
 const ids=[];
 if(!a)return ids;
 if((a.phase!==b.phase&&b.phase==='departing')||(b.view==='ototo'&&b.ototoState===11&&a.ototoState!==11))ids.push(7);
 if(a.phase!==b.phase&&b.phase==='success')ids.push(29);
 if(b.phase==='level'&&b.frame===20&&a.frame!==20&&b.expGauge!==b.expGaugeStart)ids.push(53);
 if(b.levelNotice&&!a.levelNotice)ids.push(29);
 // 006eca6c L972–1170; 006f49b8 L1150–1329: entry and subsequent input are different cues.
 if(b.phase==='diary'&&a.phase!=='diary')ids.push(54);
 else if(b.phase==='diary'&&b.diaryPickup&&!a.diaryPickup)ids.push(29);
 else if(b.phase==='diary'&&b.diaryIndex>a.diaryIndex)ids.push(10);
 else if(a.phase==='diary'&&b.phase==='result'&&userAction!=='skipDiary')ids.push(11); // skip's button already emitted release 11
 if(a.phase==='result'&&accepted&&userAction==='claim')ids.push(11);
 if(b.lineup&&!a.lineup)ids.push(55);
 if(b.view==='ototo'&&b.ototoModal==='complete'&&a.ototoModal!=='complete')ids.push(29);
 if([1,5].includes(b.shrineState)&&b.shrineSelector===1&&b.shrineFrame===49&&(a.shrineFrame!==49||a.shrineState!==b.shrineState))ids.push(16);
 if([1,5].includes(b.shrineState)&&b.shrineSelector===0&&b.shrineModal&&!a.shrineModal)ids.push(54);
 if(b.shrineState===2&&b.shrineCounter===20&&a.shrineCounter!==20&&b.shrineGauge!==b.shrineGaugeStart)ids.push(53);
 if(b.shrineState===2&&b.shrineLevel!==a.shrineLevel)ids.push(29);
 if(a.shrineModal==='fortune-result'&&b.shrineModal==='fortune-reward')ids.push(29);
 return ids;
}
const bgmFor=(state,departureActive)=> {
 if(!state)return null;
 if(state.view==='ototo'){
  if(state.ototoState===11||state.ototoModal==='complete'||(state.ototoState===13&&state.ototoFinishTransition))return null;
  if(state.ototoState===12&&departureActive)return null;
  return 52;
 }
 return ['idle','exploring','returning','return-arrived','force-return'].includes(state.phase)?52:null;
};
const Context=globalThis.AudioContext??globalThis.webkitAudioContext;
export function createCampAudio(pin,{
 fetcher=globalThis.fetch,makeContext,makeAudio,makeUrl=blob=>URL.createObjectURL(blob),
 revokeUrl=url=>URL.revokeObjectURL(url),report=()=>{},levels=[3,3],clock=()=>performance.now()
}={}){
 const createContext=makeContext??(typeof makeAudio!=='function'&&Context?()=>new Context():null);
 // The injectable element transport is used in conformance tests. The native
 // host normally uses Web Audio so that its activation can happen inside click.
 const sources=new Map(),uploads=new Map(),voices=new Map(),effectsPending=new Map(),controller=new AbortController();
 let ctx=null,ready=Promise.resolve(false),enabled=false,suspended=false,closed=false,activation=0;
 let musicEpoch=0,effectEpoch=0,lastPlayedCue=0,nextCue=0,desired=null,attempted=false,bgm=null,last=null,bgmLevel=levels[0],seLevel=levels[1];
 const say=message=>{if(!closed)report(message);};
 const canPlay=()=>enabled&&!suspended&&!closed;
 const effectActive=id=>voices.has(id)||(effectsPending.get(id)??0)>0;
 function revoke(result){if(result?.value&&typeof result.value==='string')revokeUrl(result.value);}
 function forget(id){
  const p=sources.get(id);sources.delete(id);if(p)void p.then(revoke);
 }
 function stopAll(){
  ++musicEpoch;++effectEpoch;attempted=false;desired=null;
  bgm?.stop();bgm=null;
  for(const a of voices.values())a.stop();
  voices.clear();effectsPending.clear();
 }
 async function bytes(id){
  const file=uploads.get(id);
  if(file)return file;
  const r=await fetcher(campSoundUrl(id,pin),{signal:controller.signal,cache:'no-store',redirect:'error'});
  if(!r.ok){
   const missing=r.status==null||r.status===404||r.status===410;
   throw Object.assign(Error(missing?'導入済み音源なし':'音源の読み込みに失敗しました'),{retryable:!missing});
  }
  if(!String(r.headers.get('Content-Type')??'').startsWith('audio/'))throw Error('導入済み音源なし');
  const blob=await r.blob();
  if(blob.size>32*1024*1024)throw Error('音源が大きすぎます');
  return blob;
 }
 function source(id){
  if(!sources.has(id)){
   sources.set(id,(async()=>{
    try{
     const blob=await bytes(id);
     if(ctx){
      try{return {value:await ctx.decodeAudioData(await blob.arrayBuffer())};}
      catch{throw Error('このローカル音源をデコードできません');}
     }
     return {value:makeUrl(blob)};
    }catch(error){
     return {value:null,reason:error.name==='AbortError'?null:error.message,retryable:error.retryable===true||error instanceof TypeError};
    }
   })());
  }
  return sources.get(id);
 }
 function startVoice(value,loop,level,onEnd,onError){
  if(ctx){
   const input=ctx.createBufferSource(),gain=ctx.createGain();
   input.buffer=value;input.loop=loop;gain.gain.value=volume[level];
   input.connect(gain);gain.connect(ctx.destination);
   const cleanup=()=>{input.disconnect();gain.disconnect();};
   input.onended=()=>{cleanup();onEnd();};
   try{input.start();}catch(error){input.onended=null;cleanup();throw error;}
   return {stop(){input.onended=null;try{input.stop();}catch{/* already ended */}cleanup();},setLevel(n){gain.gain.value=volume[n];}};
  }
  const element=makeAudio(value);
  const stop=()=>{element.onended=null;element.pause();element.removeAttribute?.('src');element.load?.();};
  element.loop=loop;element.volume=volume[level];element.onended=()=>{stop();onEnd();};
  try{void Promise.resolve(element.play()).catch(onError);}catch(error){stop();throw error;}
  return {stop,setLevel(n){element.volume=volume[n];}};
 }
 function music(){
  const id=canPlay()&&bgmLevel?bgmFor(last,effectActive(7)):null;
  if(id!==desired){++musicEpoch;desired=id;attempted=false;bgm?.stop();bgm=null;}
  if(id===null||attempted||bgm)return;
  attempted=true;
  const token=musicEpoch;
  void (async()=>{
   if(!await ready||token!==musicEpoch||!canPlay())return;
   const {value,reason}=await source(id);
   if(token!==musicEpoch||!canPlay()||desired!==id)return;
   if(!value){if(reason)say('音源 '+id+'：'+reason+'（ローカル音源を選択できます）');return;}
   const failed=()=>{if(token===musicEpoch){bgm?.stop();bgm=null;say('BGMを再生できません。音声を開始ボタンから再試行できます。');}};
   try{bgm=startVoice(value,true,bgmLevel,()=>{if(token===musicEpoch)bgm=null;},failed);}
   catch{failed();}
  })();
 }
 async function effect(id){
  if(!ALLOWED.has(id)||id===52||!canPlay()||!seLevel)return;
  const token=effectEpoch,sequence=++nextCue,at=clock();
  effectsPending.set(id,(effectsPending.get(id)??0)+1);
  const current=()=>token===effectEpoch&&canPlay()&&seLevel;
  let voice;
  const ended=()=>{if(voices.get(id)===voice){voices.delete(id);music();}};
  const failed=()=>{if(voices.get(id)===voice){voice?.stop();voices.delete(id);music();say('効果音 '+id+' を再生できません');}};
  try{
   if(!await ready||!current())return;
   const {value,reason}=await source(id);
   if(!current())return;
   if(!value){if(reason)say('音源 '+id+'：'+reason+'（ローカル音源を選択できます）');return;}
   // Native cues use resident samples. In the browser a cold decode can be
   // late; never play a press after its release or a stale cue after 100 ms.
   if(sequence<lastPlayedCue||(ctx&&clock()-at>100))return;
   const old=voices.get(id);if(old){old.stop();voices.delete(id);}
   voice=startVoice(value,false,seLevel,ended,failed);
   lastPlayedCue=sequence;
   voices.set(id,voice);
  }catch{if(current())say('効果音 '+id+' を再生できません');}
  finally{
   if(token===effectEpoch){
    const left=(effectsPending.get(id)??1)-1;
    if(left>0)effectsPending.set(id,left);else effectsPending.delete(id);
    music();
   }
  }
 }
 function enable(){
  if(closed)return;
  if(!createContext&&!makeAudio){say('この環境では音声を再生できません');return;}
  const token=++activation;
  enabled=true;
  // Invoke resume synchronously inside the trusted click, before fetching or
  // decoding any file. A later source resolution does not need user activation.
  let unlocking;
  try{
   if(createContext)ctx??=createContext();
   unlocking=ctx&&ctx.state!=='running'?ctx.resume():undefined;
  }catch(error){unlocking=Promise.reject(error);}
  ready=Promise.resolve(unlocking).then(()=>{
   if(closed||token!==activation)return false;
   if(ctx&&ctx.state!=='running')throw Error('音声コンテキストが停止中です');
   return true;
  }).catch(()=>{
   if(token===activation&&!closed){enabled=false;stopAll();say('この画面で音声を開始ボタンを押して再試行してください');}
   return false;
  });
  say('音声を準備しています（導入済み・ローカル音源のみ）');
  void ready.then(async ok=>{
   if(!ok)return;
   for(const [id,promise] of sources){
    if((await promise).retryable&&sources.get(id)===promise)forget(id);
   }
   if(token!==activation||closed)return;
   if(!bgm){++musicEpoch;attempted=false;}
   say('音声を有効にしました（導入済み・ローカル音源のみ）');music();
   if(ctx&&seLevel)for(const id of CAMP_SOUND_IDS)if(id!==52)void source(id);
  });
 }
 return {
  effect(id){void effect(id);},
  observe(s,{userAction=null,accepted=false,explicitInput=false}={}){
   const next=campAudioSnapshot(s),prev=last;last=next;
   // BGM must be stopped before the confirmed start/completion cue on the same update.
   music();
   for(const id of campAudioEvents(prev,next,{userAction,accepted}))void effect(id);
   // Controls without an independently verified native sequence retain the legacy cue.
   if(!explicitInput&&accepted&&userAction&&['shorten','forceReturn','cycleCostume','dismissMember','shrine.ack','bag.open','bag.roll','bag.close','bag.ack','ototo.open','ototo.close','ototo.cancel','ototo.finish','ototo.ack','ototo.equipmentOpen','ototo.equipmentPart','ototo.equip','ototo.equipmentClose','ui.confirm','ui.dialog.cancel','ui.notice','ui.notification','ui.view'].includes(userAction))void effect(11);
  },
  reset(s){stopAll();last=campAudioSnapshot(s);music();},
  enable,
  suspend(value){if(closed||suspended===!!value)return;suspended=!!value;if(suspended)stopAll();else music();},
  setLevels(b,s){
   if(!Number.isInteger(b)||!Number.isInteger(s)||b<0||b>3||s<0||s>3)return;
   if(!s&&seLevel){++effectEpoch;for(const a of voices.values())a.stop();voices.clear();effectsPending.clear();}
   bgmLevel=b;seLevel=s;
   bgm?.setLevel(b);for(const a of voices.values())a.setLevel(s);
   music();
  },
  installFile(id,file){
   if(!ALLOWED.has(id)||!file||!(file.size>0&&file.size<=32*1024*1024)||!(/\.(?:ogg|wav|mp3|m4a)$/i.test(file.name??'')))throw Error('ローカル音源形式が不正です');
   stopAll();forget(id);uploads.set(id,file);music();
  },
  dispose(){
   if(closed)return;
   closed=true;stopAll();controller.abort();
   for(const id of sources.keys())forget(id);
   uploads.clear();if(ctx)void Promise.resolve(ctx.close()).catch(()=>{});
  }
 };
}
