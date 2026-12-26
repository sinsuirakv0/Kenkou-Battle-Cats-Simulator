// JP16.1.1 verified controls only. Delay counts updates after release.
const rule=(edge,press,release,updates=0)=>Object.freeze({edge,press,release,updates});
export const CAMP_NATIVE_INPUT=Object.freeze({
 common:rule('both',10,11,5), // 006c336c type0 / Gama leader's independent 1→6 counter
 returnLeader:rule('both',10,null), // 006f49b8: action starts successCounter
 shrine:rule('both',10,11), // 008ea1f0: action starts pending=1
 bag:rule('both',10,11), // 006c32d0 type99: action starts openCounter=1
 ototoOpen:rule('both',null,11,4), // 00651104 state10: release update already advances 1→2
 ototoWorkStart:rule('current',10,11,6), // 006559ec / 008ba5a8
 ototoWorkUnavailable:rule('current',10,15,6),
 ototoFinish:rule('both',10,11), // 00651104 state13: action starts completionTapCounter
 ototoAck:rule('current',null,11,5), // 0065a34c event2 then event5
 releaseOnly:rule('current',null,null), // 00651104/006f49b8: release anywhere
 repeat:rule('current',10,11,6), // 00700ae0 OO callback after completed pulse
 repeatUnavailable:rule('current',10,15,6),
 areaCourse:rule('both',10,11,5), // type6, with cut184 pressed overlay
 areaLocked:rule('both',10,15,4), // 006e8268: disabled counter 5 opens info, not active callback at 6
 popupAck:rule('current',null,11,5), // 008bd3ac mode0: event2 closes, event5 commits
 popupButtonAck:rule('current',10,11,5),
 guideDismiss:rule('current',null,11), // 006c666c mode0: an eligible release closes immediately
 popupConfirm:rule('current',10,11,5), // 008bd3ac; user-facing close/commit adapter
 back:rule('both',10,11,5), // 006b5fec press, release, then 5 updates before exit // 00702314 mode1 index0: OK only
 shrineChoice:rule('current',10,11,6), // 008ba5a8 OO animation
 shrineYes:rule('current',10,14,5), // 008bd3ac / 008ed7d0 / 008ede00
 shrineNo:rule('current',10,11,5),
 equipmentTab:rule('current',10,11), // 00661abc selection is immediate on release
 equipmentDisabledTab:rule('current',10,15),
 equipmentButton:rule('current',10,11,6) // 00661350 / 00661c04 OO callbacks
});
