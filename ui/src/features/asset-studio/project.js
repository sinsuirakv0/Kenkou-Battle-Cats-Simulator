import {parseImgCut,parseMaAnim,parseMaModel,createMotionProject,buildNativeDrawPackets} from '../motion/motion-engine.js';

export const assetTypes=['mamodel','imgcut','maanim'];
const textLimit=1024*1024, maxPixels=16*1024*1024, maxFrame=18000;
const bytes=new TextEncoder();
const labels={
  part:['親','画像ID','分割','重なり','X','Y','基準X','基準Y','拡縮X','拡縮Y','角度','不透明度','合成'],
  units:['拡縮単位','角度単位','不透明度単位'],
  config:['対象部位','列2','位置X','位置Y','列5','列6'],
  cut:['左端','上端','幅','高さ'],
  track:['部位','操作番号','反復'],
  key:['フレーム','値','補間','指数'],
};

// 下書きには書きかけの文も残す。個別ファイルの読込・書き出しと描画は別途検証する。
export function validateAssetTexts(value){
  if(value==null)value={};
  if(typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!assetTypes.includes(key))){
    throw Error('素材にはmamodel・imgcut・maanimのテキストだけを指定してください。');
  }
  const texts={};let size=0;
  for(const type of assetTypes){
    const text=Object.hasOwn(value,type)?value[type]:'';
    if(typeof text!=='string'||text.includes('\0'))throw Error('.'+type+' のテキストが不正です。');
    if(text.length>textLimit||(size+=bytes.encode(text).length)>textLimit)throw Error('素材テキストは合計1 MiB以内にしてください。');
    texts[type]=text;
  }
  return texts;
}

// 共通デコーダーへ渡す前に件数と整数範囲を制限し、フォーム用に元の行番号を残す。
export function parseAssetText(type,text){
  if(!assetTypes.includes(type))throw Error('未対応の素材形式です。');
  validateAssetTexts({[type]:text});
  let start=0,countLines=1;
  for(let i=0;i<text.length;i++){
    if(i-start>=4096&&text[i]!=='\n')throw Error('.'+type+' '+countLines+'行目：各行は4096文字までです。');
    if(text[i]==='\n'){
      if(++countLines>32768)throw Error('.'+type+' は32768行までです。');
      start=i+1;
    }
  }
  const lines=text.split('\n').map((line,index)=>({text:line.trim(),index})).filter(line=>line.text);
  let cursor=0;
  const rows=[];
  function error(message){
    throw Error('.'+type+' '+((lines[cursor-1]?.index??0)+1)+'行目：'+message);
  }
  function read(){
    if(cursor>=lines.length)error('この後の行が不足しています。件数を確認してください。');
    return lines[cursor++];
  }
  function integer(token){
    const n=Number(token);
    if(!/^[+-]?\d+$/.test(token?.trim())||!Number.isInteger(n)||n<-2147483648||n>2147483647)error('32ビット整数を入力してください。');
    return n;
  }
  function count(label,limit){
    const n=integer(read().text);
    if(n<0||n>limit)error(label+'は0〜'+limit+'で指定してください。');
    return n;
  }
  function row(title,names){
    const line=read(),cells=line.text.split(',');
    if(cells.length<names.length)error(title+'の列が不足しています。');
    const values=names.map((_,i)=>integer(cells[i]));
    rows.push({title,names,line:line.index,values});
    return values;
  }
  read();
  const version=count('バージョン',32);
  let parsed;
  if(type==='mamodel'){
    const parts=count('部位数',512);
    for(let i=0;i<parts;i++){
      const [,id]=row('部位 #'+i,labels.part);
      if(id< -1)error('画像IDは非表示の-1、または0以上の値を指定してください。');
    }
    if(version>=1)row('基準値',labels.units);
    if(version>=3){
      const configs=count('設定数',512);
      for(let i=0;i<configs;i++)row('設定 #'+i,labels.config);
    }
    parsed=parseMaModel(text);
  }else if(type==='imgcut'){
    read(); // 画像名は記述のまま保持し、URLやファイルパスとしては使わない。
    const cuts=count('分割数',8192);
    for(let i=0;i<cuts;i++){
      const area=row('分割 #'+i,labels.cut);
      if(area.some(value=>value<0))error('分割の座標・寸法は0以上にしてください。');
    }
    parsed=parseImgCut(text);
  }else{
    const tracks=count('トラック数',2048);
    let remaining=16384;
    for(let i=0;i<tracks;i++){
      const title='トラック #'+i;
      const [part,property,loop]=row(title,labels.track);
      if(part<0||part>=512)error('部位番号は0〜511で指定してください。');
      if(property<0||property>14)error('このプレビューで使える操作番号は0〜14です。');
      if(loop< -1||loop>maxFrame)error('反復回数が範囲外です。');
      const keys=count('キー数（合計上限16384）',remaining);
      remaining-=keys;
      let previous,first,sequence=0;
      for(let j=0;j<keys;j++){
        const [frame,value,easing]=row('#'+i+' のキー #'+j,version<1?labels.key.slice(0,3):labels.key);
        if(property===1&&(value< -1||value>32767))error('画像IDのキーは-1〜32767で指定してください。');
        if(property===2&&(value<0||value>=8192))error('分割のキーは0〜8191で指定してください。');
        if(Math.abs(frame)>maxFrame||frame<previous)error('フレームは±18000以内の昇順で指定してください。');
        first??=frame;previous=frame;
        sequence=easing===3?sequence+1:0;
        if(sequence>48)error('連続した補間3は48キーまで表示できます。');
      }
      if(keys&&first+(previous-first)*Math.max(1,loop)>maxFrame)error('反復後の末尾は18000Fまで表示できます。');
    }
    parsed=parseMaAnim(text);
  }
  if(cursor!==lines.length){cursor++;error('件数を超える行があります。');}
  return {rows,parsed};
}

export function updateCell(source,row,column,value){
  const lines=source.split('\n'),cells=lines[row.line].split(',');
  cells[column]=cells[column].replace(/[+-]?\d+/,String(value));
  lines[row.line]=cells.join(',');
  return lines.join('\n');
}

export function createAssetProject(value,image=null){
  const texts=validateAssetTexts(value);
  const files={};
  for(const type of assetTypes)if(texts[type].trim())files[type]=parseAssetText(type,texts[type]);
  const model=files.mamodel?.parsed,imgcut=files.imgcut?.parsed;
  const motion=files.maanim?.parsed??{tracks:[],maxFrame:0,totalFrames:1};
  let width=1,height=1;
  if(imgcut)for(const cut of imgcut.cuts){
    width=Math.max(width,cut.x+cut.width);height=Math.max(height,cut.y+cut.height);
    if(image&&(width>image.naturalWidth||height>image.naturalHeight))throw Error('分割 #'+cut.index+' がPNGの範囲を超えています。');
  }
  if(model&&motion.tracks.some(track=>track.partIndex>=model.parts.length))throw Error('maanim が存在しない部位を参照しています。');
  if(!model||!imgcut)return {files,project:null};
  const validCut=index=>index>=0&&index<imgcut.cuts.length;
  for(const part of model.parts){
    if(part.id!==-1&&!validCut(part.imageIndex))throw Error('部位 #'+part.index+' の分割番号 '+part.imageIndex+' は未登録です。');
  }
  for(const track of motion.tracks){
    if(track.property===2&&track.keys.some(key=>!validCut(key.value)))throw Error('部位 #'+track.partIndex+' の分割キーが範囲外です。');
    if(track.property===1&&!validCut(model.parts[track.partIndex].imageIndex)&&track.keys.some(key=>key.value!==-1)){
      throw Error('部位 #'+track.partIndex+' は画像切替前に有効な分割を指定してください。');
    }
    // 無効cutが補間中だけ生じる場合、以前の姿勢を再構築する。編集時の処理量を抑える。
    if([1,2].includes(track.property)&&track.keys.some(key=>key.easing===3)&&motion.maxFrame*(model.parts.length+motion.tracks.length)>50000){
      throw Error('画像ID・分割番号の補間3を含む長い動作は、短い区間に分けて確認してください。');
    }
  }
  const project=createMotionProject({model,imgcut,image:image??{width,height},motions:{local:motion}});
  return {files,project};
}

export function assetPose(project,frame,facing=1){
  const at=Math.max(0,Math.min(project.motions.local.maxFrame,Math.floor(frame)||0));
  return buildNativeDrawPackets(project,'local',at,{loop:false,facing}).packets;
}

// WebGLに依存せず解析画面と共有する簡易描画。頂点と表示順は既存の整数姿勢評価から取る。
export function paintPackets(ctx,packets,image,{x=0,y=0,zoom=1,outline=false}={}){
  ctx.save();
  try{
    ctx.translate(x,y);ctx.scale(zoom,zoom);
    for(const {positions:p,uvs:u,opacity,blendMode} of packets){
      if(image){
        const w=image.naturalWidth,h=image.naturalHeight;
        const sx=Math.round(u[0]*w),sy=Math.round(u[1]*h);
        const sw=Math.round(u[4]*w)-sx,sh=Math.round(u[5]*h)-sy;
        if(sw<=0||sh<=0)continue;
        ctx.save();
        try{
          ctx.globalAlpha*=Math.min(1,Math.max(0,opacity));
          ctx.globalCompositeOperation=['source-over','lighter','multiply','screen'][blendMode]??'source-over';
          ctx.transform((p[6]-p[0])/sw,(p[7]-p[1])/sw,(p[2]-p[0])/sh,(p[3]-p[1])/sh,p[0],p[1]);
          ctx.drawImage(image,sx,sy,sw,sh,0,0,sw,sh);
        }finally{ctx.restore();}
      }
      if(outline||!image){
        ctx.beginPath();ctx.moveTo(p[0],p[1]);
        for(let i=2;i<8;i+=2)ctx.lineTo(p[i],p[i+1]);
        ctx.closePath();ctx.lineWidth=1.5/zoom;ctx.stroke();
      }
    }
  }finally{ctx.restore();}
}

export function starterTexts(image,preset='rotate'){
  const w=image?.naturalWidth??64,h=image?.naturalHeight??64;
  const x=Math.floor(w/2),y=Math.floor(h/2);
  return {
    mamodel:'[mamodel]\n0\n1\n-1,0,0,0,0,0,'+x+','+y+',100,100,0,255,0\n',
    imgcut:'[imgcut]\n0\ncharacter.png\n1\n0,0,'+w+','+h+'\n',
    maanim:preset==='still'?'':'[maanim]\n0\n1\n0,'+(preset==='jump'?5:11)+',1\n3\n0,0,0\n15,'+
      (preset==='jump'?-Math.max(1,Math.round(h/4)):30)+',0\n30,0,0\n',
  };
}

export async function readLocalFiles(files,{strictExtension=false,preserveBom=false}={}){
  const result={},decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:preserveBom});
  let total=0;
  for(const file of files){
    const type=(strictExtension?(/.+\.([^.]+)$/.exec(file.name)?.[1]??''):file.name.split('.').at(-1)).toLowerCase();
    if(![...assetTypes,'png'].includes(type))throw Error('対応形式は .mamodel・.imgcut・.maanim・.png です。');
    if(Object.hasOwn(result,type))throw Error('各形式につき1ファイルずつ選択してください。');
    if(type==='png'){
      if(file.size>8*textLimit)throw Error('PNGは8 MiBまでです。');
      const header=new DataView(await file.slice(0,24).arrayBuffer());
      if(header.byteLength<24||header.getUint32(0)!==0x89504e47||header.getUint32(4)!==0x0d0a1a0a||
        header.getUint32(8)!==13||header.getUint32(12)!==0x49484452)throw Error('PNG形式を確認してください。');
      const w=header.getUint32(16),h=header.getUint32(20);
      if(!w||!h||w>8192||h>8192||w*h>maxPixels)throw Error('PNGは一辺8192px、合計16777216画素までです。');
      result.png=file;
    }else{
      if((total+=file.size)>textLimit)throw Error('素材テキストは合計1 MiB以内にしてください。');
      try{result[type]=decoder.decode(await file.arrayBuffer());}
      catch{throw Error('.'+type+' はUTF-8で読み込んでください。');}
      if(!result[type].trim())throw Error('.'+type+' が空です。');
    }
  }
  return result;
}
