// 公開JP 16.1.1 の unit001.csv（Git blob 0385070b1ae517d41cbb88507466f3cb2c134983）。
// 元の3形態・52列・改行を保持。ネコ自身の素材や能力追加列は含めない。
const cat=[100,3,10,8,15,140,50,75,0,320,0,0,0,8,0,9,...Array(36).fill(0)];
const third=cat.map((value,index)=>index===0?200:index===3?16:value);
export function basicCatTemplate(){
  return {fileName:'unit001.csv',row:0,
    text:cat.join(',')+', // ネコ\r\n'+cat.join(',')+',\r\n'+third.join(',')+',\r\n'};
}
export const basicCatMotionLength=18;
