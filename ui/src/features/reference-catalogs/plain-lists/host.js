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
if(target)void mount(target,{load});
