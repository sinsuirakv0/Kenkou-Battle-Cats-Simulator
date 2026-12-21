import {makePreviewLoader} from './preview-view.js';
import {mount} from './view.js';
const target=document.querySelector('[data-plain-catalog]');
const resources={
  missions:new URL('./missions.json',import.meta.url),
  login:new URL('./login.json',import.meta.url),
};
async function load(kind){
  const resource=resources[kind];
  if(!resource)throw new TypeError('一覧データを確認できません。');
  const response=await fetch(resource,{redirect:'error',headers:{Accept:'application/json'}});
  if(!response.ok)throw new Error('一覧データを読み込めませんでした。');
  return response.json();
}
const extraResources={missions:new URL('./mission-extras.json',import.meta.url),login:new URL('./login-extras.json',import.meta.url)};
const names=new URL('./unit-names.json',import.meta.url);
async function extra(url){
  const response=await fetch(url,{redirect:'error'});
  return response.ok?response.json():null;
}
const auditResources={missions:new URL('./mission-targets.json',import.meta.url),login:new URL('./login-grades.json',import.meta.url)};
const previewImage=makePreviewLoader('login','desktop',async()=>{
  const response=await fetch(new URL('./login-previews.json',import.meta.url),{redirect:'error'});
  if(!response.ok)return null;
  return response.json();
});
if(target)void mount(target,{load,loadExtras:kind=>extra(extraResources[kind]),loadUnitNames:()=>extra(names),loadAudit:kind=>extra(auditResources[kind]),previewImage});
