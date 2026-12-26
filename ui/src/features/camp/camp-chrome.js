// 共通キャンプUI。JP16.1.1 静的コードと公式静止画に基づく。
// 006b2688 atlas slots: 0x2e0 img006,0x300 img008,0x330 img024,0x370 img060_01.
// 006b7854 footer、006b58d0 矢印/木板、006f3b6c/0065098c 通知。
// 画像がない場合は欠損を報告するsprite()へ委譲。購入/公式通知は接続しない。
import {CAMP_NATIVE_INPUT} from './camp-input-spec.js';
import {campLegacyPressDelta} from './camp-return-motion.js';
const C='img060_01',COMMON='img006_ja',BAR='img008_ja',MONEY='img024_ja';
const rect=(x,y,w,h)=>({x,y,w,h});
const misc=r=>r.snapshot.misc??{};
const modal=r=>Boolean(misc(r).shrine?.modal||misc(r).bag?.modal||misc(r).ototo?.modal);
function blockNavigation(r){
 const e=r.snapshot.expedition??{},o=misc(r).ototo??{};
 return modal(r)||Boolean(r.ui?.selection)||e.topState!==undefined&&![0,2].includes(e.topState)||Boolean(e.transition||o.transition&&o.state===11)||o.state===13;
}
// 006b7854→0046d4ac / 0046d4c0: base glyph 30×42, spacing -1,
// param13=2 (right alignment). Virtual profiles are not constrained to
// the native save's (still unproved) catfood maximum, so only if a value
// exceeds the verified decorative frame's available area do we shrink.
export function campCatfoodDigits(W,raw){
 const amount=Number(raw);
 const value=String(Number.isSafeInteger(amount)&&amount>=0?amount:0);
 const nativeWidth=value.length*29+1;
 const right=W-6,available=194,k=Math.min(1,available/nativeWidth);
 const left=right-nativeWidth*k,dw=30*k,dh=42*k;
 const y=592+(42-dh)/2;
 return [...value].map((ch,i)=>({cut:Number(ch),x:left+29*k*i,y,w:dw,h:dh}));
}
export function drawCampFooter(r) {
 const W=r.W,y=585;
 // 006b7854: mode2 draw, then mode0 reset. 0048d230 confirms mode2 vertical
 // flip applies to BOTH lower bar and money decoration.
 r.sprite(BAR,0,0,y+55,W,-55);
 r.sprite(MONEY,11,W-290,y+55,290,-55);
 // 0077d9a0 L44–52; unpressed button scale offset 0.
 r.sprite(COMMON,22,W-554,590,247,48);
 // 0077e140 L11–33: param4=W-290, press size offset 0, static
 // ordinary item-shop enabled icon. Actual native atlas is img006_ja.
 r.sprite(COMMON,21,W-272,588,55,42);
 r.sprite(COMMON,18,W-230,588,27,26);
 // Native y617. The fixed 640h simulator viewport removes its last opaque
 // row; accept at most a 1px lift to retain all visible label texels.
 r.sprite(COMMON,24,W-280,Math.min(617,r.H-24),76,25);
 for(const d of campCatfoodDigits(W,r.snapshot.inventory?.[22]))
   r.sprite(MONEY,d.cut,d.x,d.y,d.w,d.h);
 // Native footer's return latch remains lit after release until the callback.
 const d=campLegacyPressDelta(r.backPressFrame),ofs=Math.trunc(d/2);
 r.sprite(COMMON,9,3-ofs,540-ofs,95+d,95+d);r.sprite(COMMON,3,7-ofs,557-ofs,84+d,60+d);
 if(!blockNavigation(r)){
  const back=rect(3,540,95,95);
  if(r.backPressFrame||r.heldOver?.('ui.back',back))r.sprite(COMMON,12+((Math.trunc(r.snapshot.frame??0)&3)>>1),3,540,96,96);
  r.hit(back,{type:'ui.back'},'戻る',CAMP_NATIVE_INPUT.back);
  r.hit(rect(W-554,590,247,48),{type:'ui.notice',label:'このキャンプは独立した仮想状態です。実際のアイテム購入には接続しません。'},'アイテムショップ');
  r.hit(rect(W-290,585,290,55),{type:'ui.notice',label:'このネコカンの残高は仮想プロフィールです。実際の購入には接続しません。'},'ネコカン');
 }
}
export function drawCampNotification(r){
 // 006f3b6c/0065098c : x=W−125,y10,114×45; cut9/10、ベル12 x+16 y+10、振動13 x+14 y+5、文字11 x+49 y+10.
 const x=r.W-125,y=10,on=r.snapshot.chrome?.notify!==false;
 // 006b4b3c + 006faee4/00653ef0: the old side's notification stays fixed and darkens, not fades.
 const tint=r.moving&&r.cameraScroll!==0&&r.cameraScroll!==r.W?'#acacac':null;
 const style=tint?{tint}:undefined;
 r.sprite(C,on?9:10,x,y,114,45,style);
 r.sprite(C,12,x+16,y+10,29,29,style);
 if(on)r.sprite(C,13,x+14,y+5,18,20,style);
 r.sprite(C,11,x+49,y+10,48,27,style);
 if(!blockNavigation(r))r.hit(rect(x,y,114,45),{type:'ui.notification'},'通知設定');
}
export function drawCampNavigation(r){
 // 006b4880: the arrow hides while a retired actor is walking offscreen.
 if(blockNavigation(r)||r.view!=='ototo'&&r.snapshot.expedition?.retiringMembers?.length)return;
 const left=r.view==='ototo',phase=(r.snapshot.frame??0)*Math.PI/6;
 const offset=Math.sin(phase)*10,x=left?24+offset:r.W-86-offset;
 // 006b58d0 L50–72: img006 cut8、alpha114/255, left/right flip. Original gate includes many platform modal states.
 if(left)r.sprite(COMMON,8,x,255,62,97,{alpha:114/255});
 else r.sprite(COMMON,8,x+62,255,-62,97,{alpha:114/255});
 r.hit(rect(x-8,250,78,107),{type:'ui.view',view:left?'expedition':'ototo'},left?'ガマトト探検隊へ':'オトート開発隊へ');
}
export function drawCampHeader(r){
 // 006b58d0 L74–94 : header drawn after modal content, y correction H640 basis=0.
 const e=r.snapshot.expedition??{},m=misc(r),shrine=Boolean(m.shrine?.modal);
 const top=Number(e.topState??0),inJob=m.ototo?.state===12;
 const cut=shrine?352:r.view==='ototo'?(inJob?225:224):top===2?87:r.ui?.selection?86:85;
 r.sprite(C,84,8,3,295,80);r.sprite(C,88,27,-49,15,61);r.sprite(C,88,262,-50,15,61);
 r.sprite(C,cut,40,23,cut===87?164:cut===225?161:222,40);
}

// 008bd878 -> 0046b6e4: the inner cuts define only the leading inset.
// Use the original 36×65 outline, not a second independently composited sprite.
export function campPopupOutlinePackets(b){
 const W=b.w+2,H=b.h+2,sx=[0,12,24],sy=[0,16,49],sh=[16,33,16],
  dx=[b.x-1,b.x+17,b.x+W-19],dy=[b.y-1,b.y+23,b.y+H-25],dw=[18,W-36,18],dh=[24,H-48,24];
 return sy.flatMap((y,j)=>sx.map((x,i)=>({src:{x,y,w:12,h:sh[j]},x:dx[i],y:dy[j],w:dw[i],h:dh[j]})));
}
export function campPopupBasePackets(b){
 // 008bd878/0046b6e4: cut1, native leading inset 32×16. The center
 // samples the 10px overlap in reverse; the corner bands remain unchanged.
 const sx=[0,32,22],sw=[32,-10,32],sy=[0,16,49],sh=[16,33,16],
  dx=[b.x,b.x+32,b.x+b.w-32],dy=[b.y,b.y+16,b.y+b.h-16],dw=[32,b.w-64,32],dh=[16,b.h-32,16];
 return sy.flatMap((y,j)=>sx.map((x,i)=>({src:{x,y,w:sw[i],h:sh[j]},x:dx[i],y:dy[j],w:dw[i],h:dh[j]})));
}
function drawPopupOutline(r,b,frame){
 const cut=2+((Math.trunc(frame)&3)>>1);
 for(const p of campPopupOutlinePackets(b))r.spritePart?.('img005_1',cut,p.src,p.x,p.y,p.w,p.h);
}

function drawFirstReturnGuide(r,dialog){
 // 006c5660 -> 006c6818 mode0. The stage dim is present even before the box scales in.
 r.overlay();
 const remaining=r.ui?.dialogReadyIn??0,frame=Math.max(0,Math.min(5,5-remaining));
 const scale=[0,.5,.8,.9,1,1][frame]; // raw values from three older matching JP ARM64 versions
 const cx=Math.trunc(r.W/2),cy=Math.trunc(r.H/2);
 if(scale>0)r.nativePopup(scaledPanel(cx,cy,690,179,scale));
 if(remaining>0)return;
 const rows=String(dialog.label??'').split('\n').slice(0,2);
 rows.forEach((line,i)=>r.text(line,cx,cy-36*(rows.length-1)+i*36,{size:30,align:'center',baseline:'top',color:'#fff',maxWidth:650}));
 r.hit(rect(0,0,r.W,r.H),{type:'ui.dialog.cancel'},'初帰宅の案内を閉じる',CAMP_NATIVE_INPUT.guideDismiss);
}
function scaledPanel(C,Y,w,h,scale){
 return rect(C-Math.trunc(w*scale/2),Y-Math.trunc(h*scale/2),Math.trunc(w*scale),Math.trunc(h*scale));
}
export function campPersonLayout(W,H=640){
 const C=Math.trunc(W/2),Y=Math.trunc(H/2);
 return {C,Y,panel:rect(C-414,Y-89,828,179),close:rect(C+369,190,88,88),
  dismiss:rect(C-414,414,144,47),dismissHit:rect(C-424,394,164,87),
  yes:rect(C-229,424,168,72),no:rect(C+61,424,168,72)};
}
function drawCampPerson(r,info){
 const {C:center,Y,panel,close,dismiss,dismissHit,yes,no}=campPersonLayout(r.W,r.H),
  remaining=r.ui?.dialogReadyIn??0,ready=remaining===0,scale=[0,.5,.8,.9,1,1][Math.max(0,Math.min(5,5-remaining))];
 r.overlay();
 if(scale>0)r.nativePopup(scaledPanel(center,Y,panel.w,info.kind==='inari'?info.lines.length*36+72:panel.h,scale));
 if(!ready)return;
 if(info.pose)r.actor(info.pose.model,info.pose.clip,0,center,178,{...info.pose.opts,label:info.heading});
 r.text(info.heading,center,188,{size:30,align:'center',baseline:'top',color:'#fff'});
 info.lines.slice(0,3).forEach((line,i,list)=>r.text(line,center,Y-(info.kind==='inari'?list.length*18:36)+i*36,
  {size:30,align:'center',baseline:'top',maxWidth:796,color:info.kind==='member'&&i===1?'#ffff00':'#fff'}));
 if(info.count){
  const q=info.count,style={size:24,align:'right',baseline:'top'};
  let x=center+414;
  const line=[[q.label,'#fff'],[q.display,q.overflow?'#ff0000':'#fff']];
  for(const [text,color] of line.reverse())if(text){r.text(text,x,409,{...style,color});x-=r.measureText(text,{size:24});}
 }
 if(info.kind==='member-confirm'){
  for(const [b,glyph,label,type] of [[yes,4,'はい','ui.dialog.accept'],[no,5,'いいえ','ui.dialog.cancel']]){
   r.sprite(COMMON,2,b.x,b.y,b.w,b.h);
   if(!r.sprite(COMMON,glyph,b.x+9,b.y+8,150,55))r.text(label,b.x+84,b.y+36,{size:28,align:'center',color:'#fff'});
   r.hit(rect(b.x-10,b.y-20,188,112),{type},label,CAMP_NATIVE_INPUT.common);
  }
  return;
 }
 r.sprite(COMMON,9,close.x,close.y,88,88);
 if(!r.sprite(COMMON,11,close.x+5,close.y+16,78,56))r.text('×',close.x+44,close.y+44,{size:40,align:'center',color:'#fff'});
 if(r.heldOver?.('ui.dialog.cancel',close))r.sprite(COMMON,12+((r.popupFlashFrame>>1)&1),close.x,close.y,88,88);
 if(info.dismissible){
  r.sprite(C,7,dismiss.x,dismiss.y,dismiss.w,dismiss.h);
  if(!r.sprite(C,201,dismiss.x+43,dismiss.y+7,58,33))r.text('脱退',dismiss.x+72,dismiss.y+23,{size:26,align:'center',color:'#fff'});
  r.hit(dismissHit,{type:'ui.dialog.accept'},'脱退',CAMP_NATIVE_INPUT.common);
 }
 r.hit(close,{type:'ui.dialog.cancel'},'閉じる',CAMP_NATIVE_INPUT.common);
}
export function drawCampDialog(r,dialog){
 if(!dialog)return;
 if(dialog.personInfo){drawCampPerson(r,dialog.personInfo);return;}
 if(dialog.nativeReturnGuide){drawFirstReturnGuide(r,dialog);return;}
 // 008bbea0 + 0047005c: min width670, textWidth+54,1/2 lines 144/162, >=3 36*n+72. yes/no center y−40.
 // Dialog string here can be app-specific; line wrapping and final button anchor are visual adaptation, not native text identity.
 const c=r.ctx,limit=Math.min(r.W-80,960),rows=[];
 const measure=value=>r.measureText(value,{size:28});
 for(const raw of String(dialog.label??'').split('\n')){
   let line='';
   for(const ch of raw){if(line&&measure(line+ch)>limit-54){rows.push(line);line='';}line+=ch;}
   rows.push(line);
 }
 const measured=Math.max(0,...rows.map(measure));
 const n=rows.length,w=Math.min(limit,Math.max(670,Math.ceil(measured)+54)),h=n===1?144:n===2?162:36*n+72;
 const x=Math.trunc(r.W/2)-Math.trunc(w/2),y=Math.trunc(r.H/2)-Math.trunc(h/2)-40;
 r.clearHits?.();
 c.save();c.fillStyle='rgba(0,0,0,0.6980392157)';c.fillRect(0,0,r.W,r.H);c.restore();
 if(r.nativePopup)r.nativePopup(rect(x,y,w,h));
 else r.sprite('img005_ja',0,x,y,w,h);
 rows.forEach((line,i)=>r.text(line,r.W/2,y+h/2+(i-(n-1)/2)*36,{size:28,bold:true,color:'#fff',align:'center',maxWidth:w-54}));
 const button=(label,action,cx,glyph)=>{
  const b=rect(cx-84,y+h+8,168,72);
  const nativeBase=dialog.nativeChoices&&!dialog.nativeShrine&&campPopupBasePackets(b).every(p=>r.spritePart?.('img005_1',1,p.src,p.x,p.y,p.w,p.h));
  if(!nativeBase)r.sprite(COMMON,2,b.x,b.y,b.w,b.h);
  const nativeGlyph=(dialog.nativeShrine||dialog.nativeChoices)&&glyph!==null;
  const width=action==='ui.dialog.accept'?146:137;
  const visible=nativeGlyph?r.sprite('img005_1',action==='ui.dialog.accept'?5:4,cx-Math.trunc(width/2),b.y+10,width,53):glyph!==null&&r.sprite(COMMON,glyph,cx-75,b.y+8,150,55);
  if(!visible)r.text(label,cx,b.y+36,{size:28,bold:true,color:'#fff',stroke:'#000',align:'center'});
  if(r.popupHeld?.(action))drawPopupOutline(r,b,r.popupFlashFrame);
  const input=dialog.nativeShrine?(action==='ui.dialog.accept'?CAMP_NATIVE_INPUT.shrineYes:CAMP_NATIVE_INPUT.shrineNo):CAMP_NATIVE_INPUT.popupConfirm;
  r.hit(b,{type:action},label,input);
 };
 if(dialog.confirm&&(dialog.nativeShrine||dialog.nativeChoices)){const cx=Math.trunc(r.W/2);button('はい','ui.dialog.accept',cx-134,4);button('いいえ','ui.dialog.cancel',cx+134,5);}
 else if(dialog.confirm){button('いいえ','ui.dialog.cancel',r.W/2-134,5);button('はい','ui.dialog.accept',r.W/2+134,4);}
 else button('閉じる','ui.dialog.cancel',r.W/2,null);
}
