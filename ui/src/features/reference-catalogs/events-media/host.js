import {mount} from './index.js';
const container=document.querySelector('[data-catalog]');
const publicSnapshot=new URL('./public-event-snapshot.json',import.meta.url);
async function local(path){
  const response=await fetch(path,{method:'GET',redirect:'error',headers:{Accept:'application/json'}});
  if(!response.ok)throw Error('一覧データを読み込めませんでした。');
  return response.json();
}
if(container)void mount(container,{loadSchedule:()=>local(publicSnapshot),loadStageIndex:()=>local('/api/stages')});
