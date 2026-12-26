// Native camp cards, using only the current pinned snapshot and the virtual profile.
const rows=v=>typeof v==='string'?v.split(/\r?\n|<br\s*\/?\s*>/i).map(x=>x.trim()).filter(Boolean):[];
const pattern=(format,key,value)=>String(format??'').replace(key,String(value));
const sheet=(session,p)=>String(session.data?.files?.[p]??'').replace(/^\uFEFF/,'').split(/\r?\n/).slice(1).map(s=>s.split('\t'));
const loc=session=>session.misc?.tables?.localizable??{};
export function campCrewMemberInfo(session,id){
 const e=session.state.expedition;
 if(e.topState!==0||e.transition||session.presentation?.view==='ototo'||!Number.isSafeInteger(id))return null;
 const m=e.members.find(v=>v.id===id),actor=e.actors.find(v=>v.id===id);if(!m||!actor)return null;
 const text=session.expedition?.crewText??{},cnt=e.members.length,cap=text.maxMembers;
 const rarity=Number(m.rarity),texture=Number.isInteger(rarity)&&rarity>=0&&rarity<5?{textureIndex:rarity+2,textureVerified:true}:null;
 return {kind:'member',id,heading:m.name+(m.rankName?pattern(text.rank??'【%s】','%s',m.rankName):''),lines:[m.description,m.effectText].filter(x=>x&&x!=='＠'),
  pose:texture?{model:'gamatotoMembers',clip:'waitL',opts:texture}:null,
  count:{label:text.countLabel??'隊員数',display:pattern(text.countFormat??'%d','%d',cnt),value:cnt,cap,overflow:Number.isInteger(cap)&&cnt>cap},
  dismissible:true};
}
export function campAssistantInfo(session,index){
 const o=session.state.misc?.ototo;
 if(o?.state!==10||o.modal||o.cancelTransition||o.finishTransition||o.transition||o.job||session.presentation?.view!=='ototo')return null;
 const actor=o.assistants?.find(v=>v.physicalIndex===index&&v.mode===0);if(!actor)return null;
 const tr=loc(session),n=session.count(92),cap=session.misc?.tables?.assistantCap;
 return {kind:'assistant',index,heading:pattern(tr.Castle_researcher_name00??'助手 その%d','%d',index+1),
  lines:rows(tr.Castle_researcher_desc),pose:{model:'castleCustom_researcher_001',clip:'waitL',opts:{}},
  count:{label:tr.Castle_researcher_counter??'助手数',display:String(n),value:n,cap,overflow:Number.isInteger(cap)&&n>=cap}};
}
export function campSpecialInfo(session,kind){
 const e=session.state.expedition;if(e.topState!==0||e.transition||session.presentation?.view==='ototo')return null;
 const actor=kind==='inari'&&session.state.misc?.shrine?.inariStatus===2?e.waitingInari:null;if(!actor?.nativeIdle)return null;
 const mapping=sheet(session,'Data/jinja_member.tsv').find(v=>v[0]===actor.model);
 const key=mapping?.[1];if(!key||!/^[a-zA-Z0-9_]+$/.test(key))return null;
 const tr=loc(session),heading=tr[key+'_name'],lines=rows(tr[key+'_charatext']);
 if(typeof heading!=='string'||!heading||!lines.length)return null;
 // Inari has a verified slot-0 sheet; collaboration poses remain opt-in only
 // when their current asset mapping was independently verified.
 const pose=kind==='inari'&&actor.model==='gamatotoMembers_jinja_000'?
  {model:actor.model,clip:actor.clip??'waitL',opts:{textureVerified:true,textureStem:actor.model}}:null;
 return {kind,heading,lines,pose};
}
export function campDismissRoute({unlocked,assistants,cap}){
 if(!unlocked)return 'remove';
 if(!Number.isSafeInteger(assistants)||!Number.isSafeInteger(cap)||cap<=0)return 'unknown';
 return assistants<cap?'transfer':'full';
}
export function campDismissPrompt(session,id,stage){
 const info=campCrewMemberInfo(session,id);if(!info)return null;
 const member=session.state.expedition.members.find(m=>m.id===id),text=session.expedition?.crewText??{};
 const defaults={first:['%s隊員とお別れします','よろしいですか？'],transfer:['%s隊員をオトート開発隊の助手として','引きとめますか？'],full:['にゃんこ城開発の助手定員オーバーのため','本当にお別れすることになります','よろしいですか？']};
 if(!defaults[stage])return null;
 return {...info,kind:'member-confirm',stage,dismissible:false,count:null,lines:(text[stage]?.length?text[stage]:defaults[stage]).map(v=>pattern(v,'%s',member.name))};
}
