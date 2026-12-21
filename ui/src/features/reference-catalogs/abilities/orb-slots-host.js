import {mountOrbSlots} from './orb-slots.js';

const root=document.querySelector('[data-orb-slots]');
if(root)void mountOrbSlots(root,async()=>{
 const result=await fetch('/api/catalog',{cache:'no-store',redirect:'error'});
 if(!result.ok)throw Error('枠データを読み込めません。');
 return result.json();
});
