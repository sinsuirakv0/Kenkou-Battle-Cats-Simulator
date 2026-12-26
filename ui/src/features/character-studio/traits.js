// 列は0起点。kbcs-dataの import.rs / view.rs と resources/enemy-fields.json に対応。
const chance = (a,e)=>['確率 (%)',1,100,20,a,e];
const duration = (a,e)=>['持続 (F)',1,2147483647,60,a,e];
const level = (a,e)=>['レベル',1,2147483647,1,a,e];
const flag=(key,label,ally,enemy)=>({key,label,ally,enemy});
const ability=(key,label,fields)=>({key,label,fields,ally:fields[0][4],enemy:fields[0][5]});
const wave=(key,label,fields,variant)=>({...ability(key,label,fields),family:'wave',variant,variantCols:[94,86]});
const traitList=[
  flag('strong','めっぽう強い',23),flag('resistant','打たれ強い',29),flag('massive','超ダメージ',30),
  flag('target-only','ターゲット限定',32),flag('money','撃破時お金2倍',33),
  flag('castle','城破壊',34,26),flag('metal-body','メタル',43),flag('zombie-killer','ゾンビキラー',52),
  flag('super-resistant','超打たれ強い',80),flag('extreme','極ダメージ',81),
  flag('colossus','超生命体特効',97),flag('soul-killer','魂攻撃',98),flag('sage','超賢者特効',111),
  flag('wave-block','波動ストッパー',47,38),flag('surge-counter','烈波反射',109,103),
  ability('knockback','ふっとばす',[chance(24,20)]),ability('stop','動きを止める',[chance(25,21),duration(26,22)]),
  ability('slow','動きを遅くする',[chance(27,23),duration(28,24)]),ability('critical','クリティカル',[chance(31,25)]),
  ability('weaken','攻撃力ダウン',[chance(37,29),duration(38,30),['攻撃力 (%)',0,100,50,39,31]]),
  ability('survive','生き残る',[chance(42,34)]),ability('barrier','バリアブレイカー',[chance(70)]),
  ability('dodge','攻撃無効',[chance(84,77),duration(85,78)]),ability('curse','呪い',[chance(92,73),duration(93,74)]),
  ability('shield','シールドブレイカー',[chance(95)]),
  wave('wave','波動',[chance(35,27),level(36,28)],false),
  wave('mini-wave','小波動',[chance(35,27),level(36,28)],true),
];
// 部分耐性は味方の本能に存在する。基本CSVの無効フラグとは区別する。
const defenses=[
  ['wave','波動',46,37,22],['knockback','ふっとばす',48,39,21],['stop','動きを止める',49,40,19],
  ['slow','動きを遅くする',50,41,20],['weaken','攻撃力ダウン',51,42,18],['shock','衝撃波',56],
  ['warp','ワープ',75,70,24],['curse','古代の呪い',79,105,30],['toxic','毒撃',90,undefined,52],
  ['surge','烈波',91,85,54],['blast','爆波',116,109],['delay','再生産遅延',117],
];
export function definitionsFor(side){
  const defs=traitList.filter(d=>Number.isInteger(d[side])).map(d=>({...d,group:'特性'}));
  for(const [effect,label,ally,enemy,talentId] of defenses){
    if(Number.isInteger(side==='ally'?ally:enemy))defs.push({...flag(effect+'-immune',label+'無効',ally,enemy),family:'defense-'+effect,group:'無効'});
    if(side==='ally'&&talentId!=null)defs.push({key:effect+'-resist',label:label+'耐性',family:'defense-'+effect,
      group:'耐性',talentId,fields:[['軽減 (%)',1,99,50]]});
  }
  return defs;
}
export const defaultsFor=definition=>(definition.fields??[]).map(field=>field[3]);
const bad=message=>{throw Error(message);};
export function checkedTraits(side,value){
  if(value==null)return {};
  if(!value||typeof value!=='object'||Array.isArray(value))bad('特性の設定を確認してください。');
  const definitions=new Map(definitionsFor(side).map(d=>[d.key,d]));
  const result={},families=new Set();
  for(const [key,values] of Object.entries(value)){
    const def=definitions.get(key),fields=def?.fields??[];
    if(!def||!Array.isArray(values)||values.length!==fields.length)bad('この陣営では使用できない特性があります。');
    if(def.family&&families.has(def.family))bad('同じ効果の組み合わせは設定できません。');
    families.add(def.family);
    if(!values.every((v,i)=>Number.isSafeInteger(v)&&v>=fields[i][1]&&v<=fields[i][2]))bad(def.label+'の数値範囲を確認してください。');
    result[key]=[...values];
  }
  return result;
}
const colIndex=(side)=>(side==='ally'?4:5);
const intValue=(raw)=> Number(raw?.trim()||0);
function variantCol(side,d){return d.variantCols?.[side==='ally'?0:1];}
function active(side,d,cells){
  if(!Number.isInteger(d[side])||intValue(cells[d[side]])<=0)return false;
  const c=variantCol(side,d);
  return c==null||(intValue(cells[c])!==0)===d.variant;
}
export function nativeTraits(side,cells){
  const out={};
  for(const d of definitionsFor(side)){
    if(!active(side,d,cells))continue;
    const values=(d.fields??[]).map(f=>intValue(cells[f[colIndex(side)]]));
    // 規格外・解釈できない値は有効な対として見せず、CSV上で維持します。
    try{Object.assign(out,checkedTraits(side,{[d.key]:values}));}catch{/* preserve source */}
  }
  return out;
}
export function nativeTraitEdits(side,cells,desired){
  const defs=definitionsFor(side),before=nativeTraits(side,cells);
  const after=checkedTraits(side,desired),out=new Map();
  for(const d of defs){
    const old=before[d.key],value=after[d.key],p=d[side],variant=variantCol(side,d);
    if(value&&d.talentId!=null)bad('耐性は本能側の値です。耐性つきの設定は作品ファイルに保存してください。');
    if(!value&&!old)continue;
    if(!value){
      if(!d.family||!defs.some(other=>other.family===d.family&&Object.hasOwn(after,other.key)))out.set(p,0);
      continue;
    }
    if(!old&&intValue(cells[p])>0&&!defs.some(other=>other[side]===p&&Object.hasOwn(before,other.key)))
      bad(d.label+'の元の値を安全に置き換えられません。');
    if(old&&old.every((v,i)=>v===value[i]))continue;
    if(variant!=null&&(intValue(cells[variant])!==0)!==d.variant)out.set(variant,d.variant?1:0);
    if(d.fields)for(const [i,field] of d.fields.entries())out.set(field[colIndex(side)],value[i]);
    else out.set(p,1);
  }
  for(const [col] of out)if(col>=cells.length)bad('元CSVの版に、この特性の列がありません。');
  return out;
}
