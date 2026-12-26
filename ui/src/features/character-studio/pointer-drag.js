// WebView2がマウスボタンを押したままpointer captureを解除する場合がある。
// タッチ・ペンには適用せず、別のポインタやボタンを離した操作も引き継がない。
export function holdCreatorDrag(drag,event){
  return drag?.id===event.pointerId&&drag.pointerType==='mouse'&&event.pointerType==='mouse'&&Boolean(event.buttons&1);
}

export function creatorMoveReleased(drag,event){
  return drag?.id===event.pointerId&&drag.pointerType==='mouse'&&event.pointerType==='mouse'&&!(event.buttons&1);
}
