import {dropChances} from '../../stages/drop-chances.js';
import {mountStageRewards} from './view.js';
import {rewardProjection} from './model.js';
const container=document.querySelector('[data-stage-rewards]');
if(container)void mountStageRewards(container,async()=>{
 const result=await fetch('/api/stage-rewards',{redirect:'error',headers:{Accept:'application/json'}});
 if(!result.ok)throw Error('ステージ報酬の取得に失敗しました。');
 return rewardProjection(await result.json(),dropChances);
});
