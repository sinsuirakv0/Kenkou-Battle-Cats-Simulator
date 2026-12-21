import {fetchBgmBlob,mountBgm} from './bgm.js';
const container=document.querySelector('[data-catalog="bgm"]');
if(container)void mountBgm(container,{
 loadIndex:async()=>{
  const response=await fetch('/api/stages',{redirect:'error',headers:{Accept:'application/json'}});
  if(!response.ok)throw Error('BGM一覧を読み込めませんでした。');
  return response.json();
 },
 loadTrack:(id,signal)=>fetchBgmBlob('/api/stage-audio/'+id+'?source=local',signal),
 unavailable:'使用できるローカル音源がありません。手元の音源を選んでください。',
});
