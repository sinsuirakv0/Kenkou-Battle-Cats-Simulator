import {readStoredZip,writeStoredZip} from '../../../studio-pack-zip.js';
import {validateStudioPng,decodeStudioPack} from '../../../studio-pack-format.js';
import {createAssetProject,validateAssetTexts} from '../asset-studio/project.js';
import {validateCharacter} from './model.js';
import {cleanMotionFiles,motionSlots,validateNativeIdentity,nativeMotionText,nativeModelText,nativeCutText} from './motion-slots.js';
import {validateNativeSource,exportNativeStats} from './native-stats.js';

const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const format='kbcs-native-character';
const encode=(path,text)=>({path,bytes:encoder.encode(text)});
const fail=()=>{throw Error('キャラパックの目録と素材の内容が一致しません。');};
const imagePath=stem=>'Number/'+stem+'.png';
const assetPath=(stem,ext)=>'ImageData/'+stem+'.'+ext;
const motionPath=(stem,{slot})=>assetPath(stem+slot,'maanim');
export function encodeCharacterPack(value,{stem,png,csv=null}){
  const data=validateCharacter(value,validateAssetTexts);
  stem=validateNativeIdentity(data.side,stem);
  if(data.catalogSource?.types.length)throw Error('既存キャラを元にした素材はパックにできません。該当形式を自作素材に置き換えてください。');
  if(!png)throw Error('自作PNGを開いてください。');
  const size=validateStudioPng(png);
  const assets=validateAssetTexts(data.assets),motions=cleanMotionFiles(data.motions,assets.maanim);
  const missing=motionSlots.filter(({key})=>!motions[key]?.trim());
  if(missing.length)throw Error('未設定のモーション：'+missing.map(({label})=>label).join('・'));
  if(!assets.imgcut||!assets.mamodel)throw Error('切り出しとモデルを作成してください。');
  for(const {key} of motionSlots){
    createAssetProject({...assets,maanim:motions[key]},{naturalWidth:size.width,naturalHeight:size.height});
  }
  let native=null,csvText;
  if(csv){
    const source=validateNativeSource(data.side,csv);
    // 敵の一括テーブルは単体の配布パックに複製しない。
    if(data.side!=='ally')throw Error('敵の一括CSVは個別に書き出してください。');
    if(Number(source.fileName.match(/\d+/)[0])-1!==Number(stem.split('_')[0]))
      throw Error('元CSVのキャラIDと素材IDを揃えてください。');
    const form='fcsu'.indexOf(stem.at(-1));
    if(form>=0&&source.row!==form)throw Error('元CSVで選んだ行と素材の形態を揃えてください。');
    native={name:source.fileName.toLowerCase(),row:source.row};
    csvText=exportNativeStats(data.side,source,data);
  }
  const {assets:assetData,motions:motionData,assetStem,catalogSource,...metadata}=data;
  const manifest={format,schemaVersion:1,stem,data:metadata,csv:native};
  const files=[
    encode('manifest.json',JSON.stringify(manifest)),{path:imagePath(stem),bytes:png},
    encode(assetPath(stem,'imgcut'),nativeCutText(assets.imgcut,stem)),encode(assetPath(stem,'mamodel'),nativeModelText(assets.mamodel)),
    ...motionSlots.map(slot=>encode(motionPath(stem,slot),nativeMotionText(motions[slot.key]))),
  ];
  if(native)files.push(encode('Data/'+native.name,csvText));
  return writeStoredZip(files);
}

export function decodeCharacterPack(bytes){
  if(bytes instanceof ArrayBuffer)bytes=new Uint8Array(bytes);
  const files=readStoredZip(bytes);
  let manifest;
  try{manifest=JSON.parse(decoder.decode(files[0].bytes));}catch{fail();}
  if(manifest?.format==='kbcs-studio-pack'){
    const legacy=decodeStudioPack(bytes).entries;
    if(legacy.length!==1||legacy[0].kind!=='character')throw Error('1体分のキャラパックを選択してください。複数の作品は「作品パック」で開けます。');
    return {data:legacy[0].data,png:legacy[0].png,pngName:'sprite.png',csv:null};
  }
  if(manifest?.format!==format||manifest.schemaVersion!==1||Object.keys(manifest).length!==5||
    Object.keys(manifest.data??{}).some(k=>['assetStem','assets','catalogSource','motions'].includes(k)))fail();
  const stem=validateNativeIdentity(manifest.data?.side,manifest.stem);
  const csvMeta=manifest.csv;
  if(csvMeta!==null&&(!csvMeta||Object.keys(csvMeta).length!==2||
    !/^unit[0-9]{3,6}\.csv$/.test(csvMeta.name??'')||!Number.isInteger(csvMeta.row)))fail();
  const paths=[imagePath(stem),assetPath(stem,'imgcut'),assetPath(stem,'mamodel'),
    ...motionSlots.map(slot=>motionPath(stem,slot)),...(csvMeta?['Data/'+csvMeta.name]:[])];
  if(files.length!==paths.length+1||!paths.every((path,i)=>files[i+1].path===path))fail();
  const png=Uint8Array.from(files[1].bytes),motions={};
  for(const [index,{key}] of motionSlots.entries())motions[key]=decoder.decode(files[index+4].bytes);
  const assets={imgcut:decoder.decode(files[2].bytes),mamodel:decoder.decode(files[3].bytes),maanim:motions.attack};
  const data=validateCharacter({...manifest.data,assets,motions,assetStem:stem},validateAssetTexts);
  const csv=csvMeta?{fileName:csvMeta.name,row:csvMeta.row,text:decoder.decode(files.at(-1).bytes)}:null;
  const roundTrip=encodeCharacterPack(data,{stem,png,csv});
  if(roundTrip.length!==bytes.length||!roundTrip.every((byte,i)=>bytes[i]===byte))fail();
  return {data,png,pngName:stem+'.png',csv};
}
