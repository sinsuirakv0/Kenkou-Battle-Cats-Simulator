const needed=(kind,db)=>kind==='talents'?db?.units?.some?.(u=>Array.isArray(u.talents)):kind==='combos'?Array.isArray(db?.combos)&&Array.isArray(db?.units):Array.isArray(db?.orbItems);
const validate=(kind,db)=>{
 if(!needed(kind,db)||(typeof db.gameVersion!=='string'||!/^\d+\.\d+\.\d+$/.test(db.gameVersion)))throw Error('一覧データを照合できません。');
 return db;
};
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
export async function webAbilities(kind, {ensureCatalog,read,fallback,pin,request=fetch,crypto=globalThis.crypto}){
 if(kind!=='orbs'){
  try{await ensureCatalog();return validate(kind,await read('units'));}
  catch{return validate(kind,await fallback('/api/catalog'));}
 }
 const p=pin?.parts?.equipment;
 if(!p||!/^kbcs-detail-runtime\/equipment-[0-9a-f]{16}\.json$/.test(p.name)||!Number.isSafeInteger(p.size)||p.size<1||p.size>2_000_000)
  throw Error('本能玉の配信指定が不正です。');
 const [raw,baked]=await Promise.all([request('/'+p.name,{mode:'same-origin',redirect:'error'}),fallback('/api/catalog')]);
 if(!raw.ok)throw Error('本能玉データを読み込めません。');
 const bytes=await raw.arrayBuffer();
 if(bytes.byteLength!==p.size||hex(await crypto.subtle.digest('SHA-256',bytes))!==p.hash)
  throw Error('本能玉データを照合できません。');
 const envelope=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 for(const k of ['buildId','datasetId','revision','version','sourceCommit'])if(envelope[k]!==pin[k])throw Error('本能玉の配信版が一致しません。');
 if(['buildId','datasetId','revision'].some(k=>baked[k]!==envelope[k])||baked.gameVersion!==envelope.version||envelope.key!=='equipment'||typeof baked.imageBase!=='string')
  throw Error('本能玉のデータと画像の版が一致しません。');
 return validate(kind,{region:'jp',gameVersion:envelope.version,buildId:envelope.buildId,revision:envelope.revision,imageBase:baked.imageBase,targets:baked.targets,orbItems:envelope.value?.items});
}
export async function desktopAbilities(kind,{request=fetch}={}){
 async function get(path){
  const reply=await request(path,{cache:'no-store',redirect:'error'});
  if(!reply.ok)throw Error('一覧データを読み込めませんでした。');
  return reply.json();
 }
 if(kind!=='orbs')return validate(kind,await get('/api/catalog'));
 const before=(await get('/api/status')).metadata;
 const [db,orb]=await Promise.all([get('/api/catalog'),get('/api/formation-equipment')]);
 const after=(await get('/api/status')).metadata;
 if(!before||!after||before.build_id!==db.buildId||after.build_id!==db.buildId||before.revision!==db.revision||after.revision!==db.revision||before.version!==db.gameVersion||after.version!==db.gameVersion)
  throw Error('本能玉の取得中にデータが更新されました。');
 return validate(kind,{...db,units:[],orbItems:orb.items});
}
export const imageUrl=(path,db)=>typeof db.imageBase==='string'&&db.imageBase?db.imageBase+path:null;
