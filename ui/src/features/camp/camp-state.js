// KBCS独立オフラインプロフィール。公式データと通信へ接続しない。
const clone = value => JSON.parse(JSON.stringify(value));
const uint = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const finite = n => typeof n === 'number' && Number.isFinite(n);
const qty = n => Number.isSafeInteger(n) && n >= 0;
const MATERIAL_IDS = new Set([85,86,87,88,89,90,91,140,187,188,189,190,191,192,193,194]);
export const CAMP_EDIT_ITEM_IDS=Object.freeze([6,22,55,56,57,92,...MATERIAL_IDS]);
const itemCap = id => id === 92 ? 5 : MATERIAL_IDS.has(id) ? 9999 : Number.MAX_SAFE_INTEGER;
const editCap=id=>id===6?999999999:id===22?9999999:[55,56,57].includes(id)?9999:Math.min(itemCap(id),0x7fffffff);
function idOf(value) {
  const id = typeof value === 'number' ? value : /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(id) || id < 0) throw new RangeError('仮想アイテムIDが不正です');
  return id;
}
function sanitizeInventory(input = {}) {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw new TypeError('仮想在庫が不正です');
  const out = {};
  for (const [key, value] of Object.entries(input)) {
    const id = idOf(key);
    if (!qty(value)) throw new RangeError('仮想在庫の数値が不正です');
    if (value) out[id] = Math.min(value, itemCap(id));
  }
  return out;
}
export function xorshift32(seed) {
  if (!uint(seed) || seed === 0) throw new RangeError('seedは1～4294967295で指定');
  let s = seed >>> 0;
  s ^= s << 13; s ^= s >>> 17; s ^= s << 15;
  return s >>> 0;
}
export function formatCampSeconds(seconds) {
  const n = Math.max(0, Math.trunc(seconds || 0));
  return [Math.trunc(n / 3600), Math.trunc(n % 3600 / 60), n % 60].map(v=>String(v).padStart(2,'0')).join(':');
}
export function createCampSession(options = {}) {
  const {seed = 1, now = 0, profile, data = {}, inventory = {}, userRank = 0, traceLimit = 1024} = options;
  if (!finite(now)) throw new RangeError('仮想時刻が不正です');
  if (!uint(seed) || seed === 0) throw new RangeError('seedは1～4294967295で指定');
  if (profile && profile.schema !== 1) throw new RangeError('対応外のキャンプ仮想プロフィール');
  const state = profile ? clone(profile) : {schema:1, inventory:sanitizeInventory(inventory), userRank, rng:{seed,draws:0}, clock:{now,baselines:{}}, expedition:null, misc:{}};
  if (!uint(state.rng?.seed) || !state.rng.seed || !qty(state.rng.draws)) throw new RangeError('保存済乱数状態が不正です');
  if (!finite(state.clock?.now)) throw new RangeError('保存済時計が不正です');
  state.clock.baselines ||= {};
  for (const b of Object.values(state.clock.baselines)) if (!finite(b)) throw new RangeError('保存済時計基準が不正です');
  state.inventory = sanitizeInventory(state.inventory);
  state.userRank = qty(state.userRank) ? state.userRank : 0;
  state.frame = qty(state.frame) ? state.frame : 0;
  state.draws = qty(state.draws) ? state.draws : 0;
  state.misc ||= {};
  // 006f3b6c: JP16.1.1 DAT_002c4ed8 i32[60,0]. Older local saves have no ambient counters.
  const props=state.campProps??{};
  state.campProps={tent:qty(props.tent)&&props.tent<=900?props.tent:60,fire:qty(props.fire)&&props.fire<=80?props.fire:0};
  const presentation={view:'expedition',selection:false,modal:false,slide:false};
  const trace=[], actions=new Map(), timers=[], updates=[], draws=[];
  const normalizedLimit = Number.isInteger(traceLimit) ? Math.max(0, Math.min(20000,traceLimit)) : 1024;
  let traceSeq=0, currentTick=false, currentDraw=false;
  function record(kind, label='', detail={}) {
    if (!normalizedLimit) return;
    trace.push({seq:++traceSeq,frame:state.frame,now:state.clock.now,kind:String(kind),label:String(label),detail:clone(detail)});
    if (trace.length > normalizedLimit) trace.splice(0,trace.length-normalizedLimit);
  }
  function register(list,name,fn,priority=0) {
    if (typeof fn !== 'function' || typeof name !== 'string') throw new TypeError('invalid camp hook');
    if (list.some(x=>x.name===name)) throw new Error('duplicate camp hook '+name);
    list.push({name,fn,priority:Number(priority)||0});
    list.sort((a,b)=>a.priority-b.priority);
  }
  const api={
    state,profile:state,data,presentation,
    setPresentation(next={}) {
      if(next.view==='expedition'||next.view==='ototo')presentation.view=next.view;
      if(typeof next.selection==='boolean')presentation.selection=next.selection;
      if(typeof next.modal==='boolean')presentation.modal=next.modal;
      if(typeof next.slide==='boolean')presentation.slide=next.slide;
      return {...presentation};
    },
    R(bound,label='') {
      if (!Number.isInteger(bound)) throw new TypeError('R bound must be integer');
      if (bound <= 0) {record('rng-skip',label,{bound,seed:state.rng.seed});return 0;}
      if (bound > 0xffffffff) throw new RangeError('R bound exceeds u32');
      const previous=state.rng.seed, next=xorshift32(previous);
      state.rng.seed=next; state.rng.draws++;
      const value=next % bound;
      record('rng',label,{bound,previous,next,value});
      return value;
    },
    count(id) {return state.inventory[idOf(id)] || 0;},
    gain(id,n) {
      id=idOf(id);if (!qty(n)) throw new RangeError('不正なアイテム付与数');
      const before=api.count(id), amount=Math.min(n,itemCap(id)-before);
      if (amount) state.inventory[id]=before+amount;
      record('inventory-gain',String(id),{requested:n,amount});
      return amount;
    },
    consume(id,n) {
      id=idOf(id); if (!qty(n)) throw new RangeError('不正なアイテム消費数');
      const before=api.count(id);if(before<n) return false;
      if (before===n) delete state.inventory[id]; else state.inventory[id]=before-n;
      record('inventory-consume',String(id),{amount:n});return true;
    },
    record,
    registerAction(type,fn) {
      if(typeof type!=='string' || typeof fn!=='function' || actions.has(type)) throw new Error('invalid or duplicate camp action '+type);
      actions.set(type,fn);
    },
    dispatch(action) {
      if (!action || typeof action.type!=='string' || !actions.has(action.type)) return {ok:false,error:'未対応の操作です'};
      record('action',action.type,action);
      // アクションは副作用前に検査し、失敗時は結果を返す。
      const result=actions.get(action.type)(action,api);
      return result===undefined ? {ok:true}:result;
    },
    registerTimer(name,fn,priority=0) {
      if (!Object.hasOwn(state.clock.baselines,name)) state.clock.baselines[name]=state.clock.now;
      register(timers,name,fn,priority);
    },
    registerUpdate(name,fn,priority=0) {register(updates,name,fn,priority);},
    registerDraw(name,fn,priority=0) {register(draws,name,fn,priority);},
    tick(nextNow=state.clock.now) {
      if (!finite(nextNow) || currentTick || currentDraw) throw new Error('不正なtick');
      currentTick=true;
      try {
        state.clock.now=nextNow;state.frame++;
        record('update','camp',{frame:state.frame});
        for(const t of timers)t.fn(nextNow,nextNow-state.clock.baselines[t.name],api);
        for(const h of updates)h.fn(nextNow,api);
      } finally {currentTick=false;}
      return state;
    },
    draw(label='camp') {
      if (currentTick || currentDraw) throw new Error('描画hookの再入');
      currentDraw=true;
      try {
        state.draws++;
        record('draw',label,{draw:state.draws});
        for(const h of draws)h.fn(label,api);
      } finally {currentDraw=false;}
      return state;
    },
    // All edited values are local fictional profile values, not real game/account state.
    profileSettings(){
      return {seed:state.rng.seed,now:state.clock.now,userRank:state.userRank,
        inventory:Object.fromEntries(CAMP_EDIT_ITEM_IDS.map(id=>[id,api.count(id)])),
        inventoryCaps:Object.fromEntries(CAMP_EDIT_ITEM_IDS.map(id=>[id,editCap(id)])),
        ...api.expedition?.profileSettings?.(),misc:api.misc?.profileSettings?.()??null};
    },
    snapshot(){return clone(state);},getSnapshot(){return clone(state);},
    serialize(){return JSON.stringify(state);},
    getTrace(){return clone(trace);}
  };
  api.registerUpdate('camp.environment',()=>{
    const e=state.expedition,m=state.misc,o=m?.ototo;
    // 006b5fec skips 006b4fac beneath the common pop-up and forced/result wipes.
    // The local shrine menu and the card carousel are not common pop-ups.
    if(presentation.modal||m?.bag?.modal||m?.shrine?.modal&&m.shrine.modal!=='menu'||
      o?.cancelTransition||o?.finishTransition||o?.modal==='complete'||
      e?.transition&&e.transition.kind!=='departure')return;
    const env=state.campProps;
    // 006b4fac L205–220 runs before the side-specific/slide actor updates.
    if(env.tent++>=900)env.tent=api.R(5,'camp:environment:tent')===0?0:60;
    env.fire=env.fire>=80?0:env.fire+1;
  },-10);
  api.registerAction('profile.edit',({patch})=>{
    const E=error=>({ok:false,error});
    if(!patch||typeof patch!=='object'||Array.isArray(patch))return E('変更項目が不正です');
    const allowed=new Set(['seed','now','userRank','level','points','costume','members','remaining','inventory','misc']);
    if(Object.keys(patch).some(k=>!allowed.has(k)))return E('未対応の変更項目です');
    const e=state.expedition,m=state.misc;
    const idle=!e||e.topState===0&&!e.transition;
    const stable=idle||e?.topState===2&&!e.transition&&!e.returnReady&&e.remaining>0;
    if(!stable||presentation.modal||presentation.selection||presentation.slide||m?.shrine?.modal||m?.bag?.modal||m?.ototo?.modal||
      m?.shrine?.pending||m?.bag?.openCounter||m?.ototo?.transition||m?.ototo?.cancelTransition||
      m?.ototo?.completionPending||m?.ototo?.state===11||m?.ototo?.state===13)
      return E('画面演出または確認を終えてから変更してください');
    if(('seed'in patch||'level'in patch||'points'in patch||'userRank'in patch||'costume'in patch||'members'in patch)&&
       (!idle||m?.ototo?.job||m?.shrine?.state>0))return E('探検・工事・奉納の待機中のみ変更できます');
    if('seed'in patch&&(!uint(patch.seed)||!patch.seed))return E('シードは1～4294967295で指定してください');
    if('now'in patch&&(!finite(patch.now)||patch.now<0||patch.now>253402300799))return E('仮想日時が範囲外です');
    if('userRank'in patch&&(!qty(patch.userRank)||patch.userRank>999999))return E('ユーザーランクが範囲外です');
    const inv=[];
    if('inventory'in patch){
      if(!patch.inventory||typeof patch.inventory!=='object'||Array.isArray(patch.inventory))return E('仮想在庫が不正です');
      for(const [raw,n] of Object.entries(patch.inventory)){
        if(!/^\d+$/.test(raw)||String(Number(raw))!==raw)return E('アイテムIDが不正です');
        const id=Number(raw);
        if(!CAMP_EDIT_ITEM_IDS.includes(id)||!qty(n)||n>editCap(id))return E('在庫が範囲外です');
        if(id===92&&n!==api.count(id)&&(!idle||m?.ototo?.job))return E('助手人数は待機中のみ変更できます');
        inv.push([id,n]);
      }
    }
    const expKeys=['level','points','costume','members','remaining'];
    const expPatch=Object.fromEntries(expKeys.filter(k=>Object.hasOwn(patch,k)).map(k=>[k,patch[k]]));
    const expPlan=Object.keys(expPatch).length?api.expedition?.planProfileEdit?.(expPatch):{ok:true,apply:()=>{}};
    if(!expPlan?.ok)return expPlan??E('探検データ未読込');
    const miscPlan='misc'in patch?api.misc?.planProfileEdit?.(patch.misc):{ok:true,apply:()=>{}};
    if(!miscPlan?.ok)return miscPlan??E('詳細設定未対応');
    // No mutation occurs until all patches have passed prevalidation.
    if('now'in patch){
      const d=patch.now-state.clock.now;
      for(const k of Object.keys(state.clock.baselines))state.clock.baselines[k]+=d;
      state.clock.now=patch.now;
    }
    if('userRank'in patch)state.userRank=patch.userRank;

    let assistantsChanged=false;
    for(const [id,n] of inv){
      if(id===92&&n!==api.count(id))assistantsChanged=true;
      if(n)state.inventory[id]=n;else delete state.inventory[id];
    }
    expPlan.apply();miscPlan.apply();
    if(assistantsChanged)api.misc?.syncProfileActors?.();
    if('seed'in patch&&patch.seed!==state.rng.seed){state.rng.seed=patch.seed;state.rng.draws=0;}
    api.expedition?.refreshProfilePresentation?.();
    record('profile-edit','camp',{fields:Object.keys(patch)});
    return {ok:true,settings:api.profileSettings()};
  });
  // 復元時の基準時刻を維持。現在の論理秒はtickで受け取る。
  return api;
}

// まとめて更新した際も30フレーム以上の経過と状態遷移で保存する。
export function shouldPersistCampFrame(frame,last,phase,lastPhase){return frame-last>=30||phase!==lastPhase;}
