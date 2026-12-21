const REVISION='f76704c1beff33d598b671afa58ff5ac3cc70841';
const BUILD='jp-1601010-a203b30526928308-19677f9f5e7482f4';
const VERSION='16.1.1';
const kinds=['login','packs'];
const filename={login:/^loginbg_[0-9]{3}\.png$/,packs:/^itemPack_bnr_[0-9]{3}\.png$/};

function valueOf(doc,kind,id){
  if(!kinds.includes(kind)||!Number.isSafeInteger(id)||id<0||
     doc?.revision!==REVISION||doc.buildId!==BUILD||doc.version!==VERSION||doc.kind!==kind||
     !Object.hasOwn(doc.records??{},id))return null;
  const row=doc.records[id];
  if(!Array.isArray(row)||row.length!==7||!filename[kind].test(row[0]))return null;
  const [path,width,height,x,y,w,h]=row;
  if(!row.slice(1).every(v=>Number.isSafeInteger(v)&&v>=0&&v<4096)||
    !width||!height||!w||!h||x+w>width||y+h>height)return null;
  return {file:path,width,height,x,y,w,h};
}
export function makePreviewLoader(kind,platform,load,request=fetch){
  let memo;
  return async id=>{
    const record=valueOf(await (memo??=load().catch(error=>{memo=null;throw error;})),kind,id);
    if(!record)return null;
    const path='Image/'+record.file;
    let href;
    if(platform==='web'){
      href='/api/asset-explorer?'+new URLSearchParams({op:'download',dataset:'Integrated-data',version:BUILD,revision:REVISION,path});
    }else if(platform==='desktop'){
      // Never substitute a present-day asset with the same numeric ID.
      // The native endpoint rechecks this exact installed metadata and reads locally.
      const response=await request('/api/status',{redirect:'error'});
      if(!response.ok)return null;
      const {metadata}=await response.json();
      if(metadata?.region!=='jp'||metadata?.version!==VERSION||metadata?.revision!==REVISION||metadata?.build_id!==BUILD)return null;
      href='/api/asset/'+path+'?'+new URLSearchParams({localBuild:BUILD,localRevision:REVISION});
    }else return null;
    return {...record,href,alt:kind==='login'?'ログインスタンプの背景':'課金パックの案内画像'};
  };
}

export function addPreviewOnOpen(details,summary,id,loader){
  if(typeof loader!=='function'||!Number.isSafeInteger(id)||id<0)return;
  let requested=false,pending=false,rendered=false;
  // Search may programmatically expand several results. Only an explicit
  // interaction with this row's summary authorizes an image request.
  summary.addEventListener('click',()=>{if(!details.open)requested=true;});
  details.addEventListener('toggle',async()=>{
    if(!details.open||!requested||pending||rendered)return;
    requested=false;pending=true;
    try{
      const value=await loader(id);
      if(!value||!details.open||!details.isConnected)return;
      const doc=details.ownerDocument, image=doc.createElement('img');
      image.alt=value.alt;
      image.decoding='async';
      image.referrerPolicy='no-referrer';
      const loaded=await new Promise(resolve=>{
        image.addEventListener('load',()=>resolve(true),{once:true});
        image.addEventListener('error',()=>resolve(false),{once:true});
        image.src=value.href;
      });
      if(!loaded||!details.open||!details.isConnected||image.naturalWidth!==value.width||image.naturalHeight!==value.height)return;
      const frame=doc.createElement('figure');frame.className='reference-original-preview';
      frame.style.width=value.w+'px';
      frame.style.aspectRatio=value.w+' / '+value.h;
      image.style.width=(100*value.width/value.w)+'%';
      image.style.left=(-100*value.x/value.w)+'%';
      image.style.top=(-100*value.y/value.h)+'%';
      frame.append(image);
      details.querySelector('summary').after(frame);
      rendered=true;
    }catch{
      // Preview failure never changes the catalog data, layout, or page state.
    }finally{pending=false;}
  });
}
