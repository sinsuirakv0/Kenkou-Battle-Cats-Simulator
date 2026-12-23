// Generated from same-edition native KBCS motion-engine static poses. No source model calculations shipped.
export const mapModelPin={gameVersion:"16.1.1",revision:"5214dd99dfce8ce9f01e33df0904df61cf49c73c",buildId:"jp-1601010-a203b30526928308-19677f9f5e7482f4"};
export function addModelPreviewList(rows,catalog){
 if(!Object.entries(mapModelPin).every(([key,value])=>catalog?.[key]===value))return rows;
 const names={22:[['MapData_022','モデル配置']],25:[['Map025Clouds','雲の動き（固定初期状態）']],27:[['MapData_027_00','モデル配置（パターン0）'],['MapData_027_01','モデル配置（パターン1）']],1002:[['MapSpaceStars','星空演出'],['MapData_space','モデル配置']]};
 return rows.map(row=>names[row.id]?{...row,modelPreviews:names[row.id].map(([key,label])=>({key,label}))}:row);
}
const loaders={
 MapData_022:()=>import('./map-model-MapData_022.js'),
 MapData_027_00:()=>import('./map-model-MapData_027_00.js'),
 MapData_027_01:()=>import('./map-model-MapData_027_01.js'),
 MapData_space:()=>import('./map-model-MapData_space.js'),
};
export async function loadMapModel(key){if(!Object.hasOwn(loaders,key))throw Error('マップモデルを確認できません');return (await loaders[key]()).default;}
