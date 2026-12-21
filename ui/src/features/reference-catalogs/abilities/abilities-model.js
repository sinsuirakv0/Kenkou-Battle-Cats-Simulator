export const FORM_GUIDE='JP v15.7.2 ARM64 照合済みのKBCS仕様。掲載データの版とは別です。';
export const grades=['D','C','B','A','S'];
const targetKeys=['red','floating','black','metal','angel','alien','zombie','relic','white','witch','eva','aku','none'];
const defaultTargets=Object.fromEntries(targetKeys.map((k,i)=>[k,['赤い敵','浮いてる敵','黒い敵','メタル','天使','エイリアン','ゾンビ','古代種','無属性','魔女','使徒','悪魔','属性なし'][i]]));
const highest=new Set([5,9,10,11,13,16,17,18,19,22,24]), sum=new Set([6,7,8,12,14,15,20,21,23,25]);
const periodic=new Set([5,7,10,11,13,17,19,22,24]);
const defensive=new Set([6,8,12,14,15,20,21,23,25]);
const num=x=>Number.isSafeInteger(x), group=(n,prefix)=>n??prefix, list=x=>Array.isArray(x)?x:[];
const plain=x=>String(x??'').replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]*>/g,'').trim();
export const normalize=x=>plain(x).normalize('NFKC').toLocaleLowerCase('ja').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60)).trim();
const titleStat={attackPercent:'攻撃力補正',healthPercent:'体力補正',speed:'移動速度',respawn:'再生産短縮',cost:'生産コスト割引',intervalPercent:'攻撃間隔短縮',alternateRespawnPercent:'生産回数条件つき再生産短縮'};
const abilityFields={probability:'発動率',duration:'持続F',resistance:'耐性',immune:'無効',percent:'効果値',healthReduction:'残り体力条件（減少分）',strengthenPercent:'攻撃補正',savagePercent:'渾身の一撃補正',weakenPercent:'攻撃力低下量',surgeStart:'烈波範囲・開始座標（原値）',surgeWidth:'烈波範囲幅（原値）',blastStart:'爆波範囲・開始座標（原値）',blastWidth:'爆波範囲幅（原値）'};
const comboUnits=['%','%','%','%','Lv','円','%','%','%','%','%','%','%','%','%','%','%','%','%','%','%','pt',null,null,'pt',null,null,'%',null];
export function orbValues(id,v){
 if(!v.length)return '数値未収録';
 if(!v.every(num))return '数値未確認';
 const a=v[0],b=v[1];
 if(id===0)return '各段のLv1攻撃力の '+a+'% を加算';
 if(id===1)return '受けるダメージ −'+a+'%';
 if(id===2&&num(b))return '与ダメージ倍率 +'+(a/1000).toFixed(3)+' ／ 被ダメージ −'+b+'%';
 if(id===3)return '与ダメージ倍率 +'+(a/300).toFixed(2);
 if(id===4)return '被ダメージ −'+a+'%（特性補正後）';
 if(id===5)return '発動100% ／ 小烈波の持続設定 '+(a*5)+'F';
 if(defensive.has(id))return '耐性値 +'+a+'pt';
 if((id===9||id===16)&&num(b))return '体力 +'+a+'% ／ 攻撃力 +'+b+'%';
 if(id===10&&num(b))return '対超生命体：与ダメージ '+a+'% ／ 被ダメージ '+b+'%';
 if(id===13&&num(b))return '確率 '+a+'% ／ '+b+'F';
 if(id===17)return '反射確率 '+a+'%';
 if(id===18)return '発動後の攻撃力 +'+a+'%';
 if([19,22].includes(id))return '割引率 '+a+'%';
 return '原本値 '+v.join(' ／ ')+'（適用時の単位・丸めは未掲載）';
}
export function orbFormula(id){
 const detail={
  0:'命中の各攻撃段ごとに、補正を受ける前のLv1攻撃力 × 属性が一致する玉の率の合計 ÷ 100 を整数化して加算。レベル成長後の攻撃力に加算率を掛けない。',
  1:'被ダメージ = 現在値 × (100 − 一致玉の軽減率合計) ÷ 100 を整数化。この計算段は妨害耐性の後に実行。',
  2:'特性が有効な場合。与ダメージは玉原値を特性倍率の分子に加算（分母1000）、その後にコンボ。被ダメージは特性 → コンボ → 玉の軽減の順。各段階で整数化。',
  3:'特性が有効な場合。玉原値を特性倍率の分子に加算（分母300）、その後にコンボ。各段階で整数化。',
  4:'特性が有効な場合。被ダメージに特性 → コンボ → 一致玉の軽減率合計を順に適用し、各段階で整数化。',
  5:'対象の生産回に、死亡時小烈波を付与。持続設定 = 原本値 × 5F。命中タイミングや総ダメージは別条件。',
  7:'死亡時の還元用の値。発動時に生産回数と乱数の条件を通るため、原本値だけから実際の還元額を断定しない。',
  9:'対象のレジェンドステージでは、体力と各攻撃段について、対応する玉の値を本能補正率に加算してから整数化。別の倍率として連続乗算しない。',
  10:'超生命体を相手にした与ダメージ率と被ダメージ率。既に同じ特効を持つ場合の上乗せではない。',
  13:'対象の生産回に付与。第1値が発動率、第2値が持続フレーム。',
  16:'対象の真レジェンドステージのみ。本能補正率に玉の値を加算してから整数化。別の倍率として連続乗算しない。',
  17:'対象の生産回に付与される、一度限りの烈波反射。既に反射を持つ場合の上乗せではない。',
  18:'所定の撃破数を満たすと、命中処理のこの段で攻撃値 × (100 + 効果率) ÷ 100 を整数化（別効果なしの場合）。',
  19:'対象の生産回の次回待ち時間。max(⌊基準F × (100 − 率) ÷ 100⌋, min(基準F, 60))。固定再生産の面では適用せず、キャラ固有の正の短縮率があればそちらを優先。',
  22:'対象の生産回のみ。章や元倍率を反映した価格から玉割引を先に処理し、次に各コンボ割引。価格の各段でゲーム内の整数単位に切り捨て、固定価格は割引を迂回。'
 }[id];
 if(detail)return detail;
 if(defensive.has(id))return '対応する被弾・妨害の耐性値に加算。完全無効や別耐性との処理順は個別の戦闘条件による。';
 return 'データの値のみ掲載。処理順・丸めは未確認。';
}
export function buildCatalog(kind, db={}){
 if(!['orbs','talents','combos'].includes(kind))throw Error('一覧の種類が不正です。');
 const warnings=[], rows=[];
 const labels={...defaultTargets,...Object.fromEntries(list(db.targets).filter(x=>x?.key).map(x=>[x.key,plain(x.label)]))};
 const units=new Map(list(db.units).map(u=>[u.id,u])), combos=list(db.combos), effects=new Map(list(db.comboEffects).map((e,i)=>[e.index??i,e]));
 const unit=(id,idx,minimum=false)=>{
  const u=units.get(id), forms=list(u?.forms);
  const f=forms.find(x=>x.index===idx), chosen=f??(!minimum?forms.at(-1):null);
  return {id,form:chosen?.code,formNumber:chosen?.index!=null?chosen.index+1:null,name:plain(chosen?.name??u?.name??'ID '+id),icon:chosen?.icon,known:!!chosen};
 };
 if(kind==='orbs'){
  const add=(id,effect,name,description,grade,target,values,layers,typeKey,support)=>{
   if(!num(effect)||!num(grade))return;
   const category=target&&target!=='none'?'属性本能玉':'能力本能玉';
   const active=periodic.has(effect)?'生産回数条件あり':effect===9?'レジェンドストーリー':effect===16?'真レジェンドストーリー':'条件に合う場合';
   const stacking=effect>=0&&effect<=4?'一致した玉の値を加算':highest.has(effect)?'最高等級のみ（同率は先の枠）':sum.has(effect)?'同じ効果値を加算':'未確認';
   rows.push({id,key:id??[effect,target,grade].join(':'),name:plain(name),category,description:plain(description).replaceAll('%@',labels[target]??target??'対象属性'),target:labels[target]??target??labels.none,grade:grades[grade]??'ID '+grade,effect,values:list(values),valueText:orbValues(effect,list(values)),active,stacking,formula:orbFormula(effect),layers,listIcon:{type:typeKey,target,grade},support});
  };
  if(Array.isArray(db.orbItems))for(const i of db.orbItems){
    const e=i.equipment;if(!e)continue;
    add(i.id,e.content,i.kindName??i.name,i.description,e.gradeID,e.attribute==null?'none':targetKeys[e.attribute]??('属性ID '+e.attribute),e.value,i.layers,undefined,i.support);
  }
  else if(Array.isArray(db.equipment?.types))for(const t of db.equipment.types)for(const v of list(t.variants))
    add(undefined,t.id,t.name,t.description,v.grade,v.target,v.values,undefined,t.key,t.support);
  else warnings.push('この版に本能玉の一覧データがありません。');
 }
 if(kind==='talents'){
  for(const u of units.values())for(const t of list(u.talents)){
   const chars=list(u.forms).filter(f=>f.index>=2).map(f=>unit(u.id,f.index,true));
   if(!chars.length)chars.push(unit(u.id,null));
   const special=!!t.limit, combo=Number.isInteger(t.comboUnlock);
   const levels=Array.from({length:Math.max(0,Math.min(99,t.maxLevel??0))},(_,i)=>{
    const columns=list(t.effect?.fields), values=list(t.values?.[i]);
    const meaningful=columns.length?columns.map((x,j)=>[abilityFields[x]??x,values[j]]).filter(x=>num(x[1])).map(([k,v])=>k+' '+v).join(' ／ '):
     (t.effect?.kind==='stat'&&num(values[0])?(titleStat[t.effect.key]??t.effect.key)+' '+values[0]:!combo&&values.length?'原本値 '+values.join(' ／ '):'');
    return {level:i+1,np:num(t.costs?.[i])?t.costs[i]:null,values:meaningful};
   });
   rows.push({id:t.id,key:u.id+':'+t.index,name:plain(t.name),category:combo?'コンボ解放':special?'超本能':'本能',description:plain(t.description),group:t.effect?.kind==null?'未分類':({ability:'特性',stat:'基本性能',target:'対象属性',combo:'コンボ'}[t.effect.kind]??'その他'),targets:list(t.targets).map(x=>labels[x]??x),combo:t.comboUnlock,chars,levels,support:t.support,aliases:list(u.forms).map(f=>plain(f.name)),total:levels.length&&levels.every(l=>l.np!=null)?levels.reduce((s,l)=>s+l.np,0):null,maxLevel:t.maxLevel});
  }
  if(!rows.length)warnings.push('この版に本能の一覧データがありません。');
 }
 if(kind==='combos'){
  if(!Array.isArray(db.combos))warnings.push('この版にコンボ情報がありません。');
  for(const c of combos){
   const e=effects.get(c.type),value=e?.values?.[c.grade],unitName=comboUnits[c.type];
   const grade=plain(c.effect).match(/【([^】]+)】\s*$/)?.[1]??'ID '+c.grade;
   const state=c.support==='unsupported'?'未実装':c.requiresTalent||list(c.unlock).length?'本能解放':c.active===false?'通常では未公開':'通常';
   rows.push({id:c.id,key:c.id,name:plain(c.name),category:plain(e?.label)||'効果ID '+c.type,grade,group:plain(c.groupName),state,support:c.support,description:plain(c.effect),
    valueText:!num(value)?'効果量未収録':unitName==null?'原本値 '+value:(value>0?'+':'')+value+' '+unitName,
    chars:list(c.members).map(m=>unit(m.id,m.form,true)), requirements:list(c.unlock).map(u=>({character:unit(u.unitId,null),level:u.minimumLevel,index:u.talentIndex}))});
  }
 }
 return {kind,version:db.gameVersion??db.version??'不明',calculationVersion:db.calculationVersion??null,rows:rows.sort((a,b)=>kind==='orbs'?(a.effect-b.effect||a.target.localeCompare(b.target,'ja')||grades.indexOf(b.grade)-grades.indexOf(a.grade)):kind==='combos'?a.id-b.id:a.chars[0].id-b.chars[0].id||String(a.key).localeCompare(String(b.key),'ja',{numeric:true})),warnings};
}
export const facets={
 orbs:[['category','種類'],['target','対象属性'],['grade','等級'],['effect','効果'],['active','発動条件']],
 talents:[['category','区分'],['group','効果分類']],
 combos:[['category','効果'],['grade','効果段階'],['state','解放条件'],['size','必要キャラ数']]
};
export const facetValue=(row,key)=>key==='size'?String(row.chars.length):String(row[key]??'');
export function selectRows(model,filters={}){
 const q=normalize(filters.q).split(/\s+/).filter(Boolean);
 return model.rows.filter(row=>{
  if(facets[model.kind].some(([name])=>filters[name]&&facetValue(row,name)!==String(filters[name])))return false;
  if(filters.unitId!=null&&!row.chars?.some(c=>c.id===Number(filters.unitId)))return false;
  const ids=[row.id,...(row.chars??[]).map(c=>c.id)].filter(num);
  const tokens=normalize([row.name,row.category,row.description,row.target,row.grade,row.state,row.group,
   row.active,row.stacking,...(row.aliases??[]),...(row.chars??[]).map(c=>c.name)].filter(Boolean).join(' '));
  return q.every(t=>/^\d+$/.test(t)?ids.includes(Number(t)):tokens.includes(t));
 });
}
