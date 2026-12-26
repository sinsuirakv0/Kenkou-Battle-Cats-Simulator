// A camp profile is an indivisible snapshot, including the RNG. Never merge copies.
export async function openCampProfileStore({storage,key,locks}){
 let raw=null,problem='',exclusive=false,unhold=()=>{},leaseComplete=Promise.resolve();
 if(typeof locks?.request==='function'){
  await new Promise(resolve=>{
   const hold=new Promise(end=>{unhold=end;});
   const unavailable=()=>{problem='no-lock';resolve();};
   try{
    leaseComplete=Promise.resolve(locks.request(key,{mode:'exclusive',ifAvailable:true},lock=>{
     if(!lock){problem='held';resolve();return;}
     exclusive=true;resolve();
     return hold;
    })).catch(unavailable);
   }catch{unavailable();}
  });
 }else problem='no-lock';
 try{raw=storage.getItem(key);}catch{problem='unavailable';}
 function block(reason){if(!problem)problem=reason;unhold();return leaseComplete;}
 function check(){
  if(problem)return false;
  try{if(storage.getItem(key)===raw)return true;block('stale');}
  catch{block('unavailable');}
  return false;
 }
 return {
  get reason(){return problem;},
  get writable(){return !problem;},
  get exclusive(){return exclusive&&!problem;},
  read:()=>raw,
  check,
  write(value){
   if(!check())return false;
   if(value===raw)return true;
   try{storage.setItem(key,value);raw=value;return true;}catch{block('write-failed');return false;}
  },
  block,
  release(){return block('closed');}
 };
}
