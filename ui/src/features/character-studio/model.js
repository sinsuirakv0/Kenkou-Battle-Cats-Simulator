import {buildDistanceDamage} from '../motion/unit-action-damage.js';
import {validateCatalogSource} from './catalog-reference.js';
import {checkedTraits} from './traits.js';
import {cleanMotionFiles,validateNativeIdentity} from './motion-slots.js';

// 作業中の入力を制限するための上限。元データの規格やエンジンの上限ではない。
export const fields={
  hp:['体力',1,2147483647],knockbacks:['KB回数',1,100000],
  speed:['移動速度',0,100000],range:['感知射程',0,100000],
  cost:['生産コスト',0,10000000],respawn:['再生産 (F)',0,1000000],
  drop:['ドロップ金額',0,10000000],
  animationLength:['モーション長 (F)',1,18000],intervalRaw:['攻撃間隔 (生値)',0,18000],
};
export const hitFields={
  frame:['発生 (F)',0,17999],damage:['攻撃力',0,100000000],
  from:['始点',-100000,100000],to:['終点',-100000,100000],
};
export const sideName={ally:'味方',enemy:'敵'};

export function createCharacter(side){
  if(side!=='ally'&&side!=='enemy')throw new Error('味方または敵を選んでください。');
  return {
    side,name:'新しい'+sideName[side]+'キャラ',description:'',hp:1000,knockbacks:3,speed:10,range:150,
    ...(side==='ally'?{cost:100,respawn:90}:{drop:50}),
    animationLength:45,intervalRaw:20,area:false,
    attacks:[{frame:10,damage:250,from:0,to:150}],assets:null,
  };
}

function check(valid,message,field){
  if(!valid)throw Object.assign(new Error(message),{field});
}

function record(value,keys){
  check(value&&typeof value==='object'&&!Array.isArray(value),'キャラの設定を読み取れません。');
  check(Object.keys(value).every(key=>keys.includes(key)),'未対応の項目があります。元のJSONを確認してください。');
}

function integer(value,[label,min,max],field,prefix=''){
  check(Number.isSafeInteger(value)&&value>=min&&value<=max,
    prefix+label+'は'+min+'〜'+max+'の整数を指定してください。',field);
  return value;
}

export function validateCharacter(value,validateAssetTexts){
  const draft=createCharacter(value?.side);
  record(value,[...Object.keys(draft),'catalogSource','traits','motions','assetStem','nativeTemplate']);
  check(typeof value.name==='string'&&value.name.trim()&&value.name.length<=80&&!/[\u0000-\u001f]/.test(value.name),
    'キャラ名は空白以外の文字を含む80文字以内で入力してください。','name');
  draft.name=value.name.trim();
  check(typeof value.description==='string'&&value.description.length<=500,
    '説明は500文字以内で入力してください。','description');
  draft.description=value.description;
  for(const [key,spec] of Object.entries(fields)){
    if(Object.hasOwn(draft,key))draft[key]=integer(value[key],spec,key);
  }
  check(typeof value.area==='boolean','攻撃対象の設定が不正です。','area');
  draft.area=value.area;
  check(Array.isArray(value.attacks)&&value.attacks.length>=1&&value.attacks.length<=3,'攻撃は1〜3段で指定してください。');
  draft.attacks=Array.from(value.attacks,(input,i)=>{
    record(input,[...Object.keys(hitFields),'ability']);
    const prefix=(i+1)+'段目の',path='attacks.'+i+'.',hit={};
    for(const [key,spec] of Object.entries(hitFields))hit[key]=integer(input[key],spec,path+key,prefix);
    check(hit.frame<draft.animationLength,prefix+'発生はモーション長未満にしてください。',path+'frame');
    check(!i||hit.frame>value.attacks[i-1].frame,prefix+'発生は前の段より後にしてください。',path+'frame');
    check(hit.from<=hit.to,prefix+'終点は始点以上にしてください。',path+'to');
    if(Object.hasOwn(input,'ability')){
      check(typeof input.ability==='boolean',prefix+'の特性設定を確認してください。');
      hit.ability=input.ability;
    }
    return hit;
  });
  if(value.assets!=null){
    const assets=validateAssetTexts(value.assets);
    if(assets.mamodel||assets.imgcut||assets.maanim)draft.assets=assets;
  }
  if(Object.hasOwn(value,'motions')){
    const motions=cleanMotionFiles(value.motions,draft.assets?.maanim??'');
    // 攻撃の旧キーと新キーが矛盾した作品を自動で片方に寄せない。
    if(draft.assets?.maanim&&motions.attack!==draft.assets.maanim)throw Error('攻撃モーションの参照が一致しません。');
    if(Object.keys(motions).length)draft.motions=motions;
  }
  if(Object.hasOwn(value,'nativeTemplate')){
    check(value.nativeTemplate==='cat-jp-16.1.1'&&draft.side==='ally','基本性能の参照を確認してください。');
    draft.nativeTemplate=value.nativeTemplate;
  }
  if(Object.hasOwn(value,'assetStem'))draft.assetStem=validateNativeIdentity(draft.side,value.assetStem);
  if(Object.hasOwn(value,'traits')){
    const traits=checkedTraits(draft.side,value.traits);
    if(Object.keys(traits).length)draft.traits=traits;
  }
  if(Object.hasOwn(value,'catalogSource'))draft.catalogSource=validateCatalogSource(value.catalogSource);
  return draft;
}

// 味方・敵インポートと同じ周期式を使い、明示的な判定帯を解析の内部座標に変換する。
export function analyzeCharacter(draft){
  const {attacks,animationLength,intervalRaw}=draft;
  const forward=draft.side==='enemy'?1:-1;
  const last=attacks.at(-1).frame;
  const cycle=Math.max(animationLength,last+intervalRaw*2-1);
  const damage=attacks.map(hit=>hit.damage);
  const total=damage.reduce((a,b)=>a+b,0);
  // 味方の詳細は表示時に四捨五入、敵の詳細は計算時に切り捨てる。
  const dps=total*30/cycle;
  const geometry={
    hitCount:attacks.length,range:draft.range*4,castleRange:draft.range*4,
    ranges:attacks.map(({from,to})=>[from*4*forward,to*4*forward].sort((a,b)=>a-b)),
  };
  const rows=[];
  attacks.forEach(({frame},index)=>{rows[frame]={hit:index+1,bands:[]};});
  const distribution=buildDistanceDamage(geometry,[[0,100,damage]],[],0);
  return {
    cycle,total,dps:draft.side==='enemy'?Math.floor(dps):dps,backswing:animationLength-last,wait:cycle-animationLength+1,
    geometry,rows,forward,distribution,at:distance=>distribution.at(distance*4*forward).total,
  };
}
