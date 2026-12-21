// Data/equipmentgrade.csv from the two checked JP owner asset snapshots has
// the same SHA-256: c3a0ab0fedf8f4d170b2de688818f2b243d74877b92272cc3fd9a3315cecf352.
// The file labels the first column 必要な個数. Do not interpret it as extra copies.
const versions=Object.freeze({
 '16.0.3':Object.freeze(['jp-1600030-3f1fecfdfc1e6ba3-7b2fca2f1e665d1d','20ad363ab0b96125100ab9ad8a02f17806deef95']),
 '16.1.1':Object.freeze(['jp-1601010-a203b30526928308-19677f9f5e7482f4','5214dd99dfce8ce9f01e33df0904df61cf49c73c'])
});
const gradeRows=Object.freeze([
 ['D',2,1,10],['C',2,1,10],['B',3,2,10],['A',3,7,10],['S',-1,25,10]
].map(Object.freeze));

export const orbHelp='https://ponosgames.com/information/appli/battlecats/instinct/plus.html';

export function orbGradeGuide(db){
 const entry=Object.hasOwn(versions,db?.gameVersion)?versions[db.gameVersion]:null;
 return db?.region==='jp'&&entry&&entry[0]===db.buildId&&entry[1]===db.revision?gradeRows:null;
}
