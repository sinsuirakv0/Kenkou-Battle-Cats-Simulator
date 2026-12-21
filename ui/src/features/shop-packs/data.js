// Only facts supported by public PONOS help/product information and dated
// PONOS announcements. IDs are KBC slugs, not inferred in-app SKU IDs.
const intro='https://www.ponos.jp/news/2026/04/%E3%80%8E%E3%81%AB%E3%82%83%E3%82%93%E3%81%93%E5%A4%A7%E6%88%A6%E4%BA%89%E3%80%8F13%E3%81%A81-2%E5%91%A8%E5%B9%B4%E8%A8%98%E5%BF%B5%E3%82%A4%E3%83%99%E3%83%B3%E3%83%88%E7%AC%AC1%E5%BC%BE%E9%96%8B/';
const school='https://www.ponos.jp/news/2023/03/06nyanko-10/';
const school2022='https://www.ponos.jp/news/2022/02/28nyanko-2/';
export const PACK_ORIGIN='https://kbc-rakv0.pages.dev';
export const PACKS_PATH='/pages/shop-packs/';
export const PACK_OFFICIAL_INFO=Object.freeze({
  rankup:'/information/appli/battlecats/purchase/android/rankup_1.html',
  rare:'/information/appli/battlecats/purchase/android/rare_ticket2_1.html',
  support:'/information/appli/battlecats/purchase/android/otasuke_sale.html',
  premium:'/information/appli/battlecats/purchase/android/premium_sale.html',
  platinum:'/information/appli/battlecats/purchase/android/platinum_ticket.html',
  help:'/information/appli/battlecats/help/index.html',
});
export const PACK_ANNOUNCEMENTS=Object.freeze({
  half13:intro, school2023:school, school2022,
  anniversary12:'https://www.ponos.jp/news/2024/11/15nyanko-17/',
  anniversary10:'https://www.ponos.jp/news/2022/12/13nyanko-10/',
  anniversary8:'https://www.ponos.jp/news/2020/11/15nyanko-5/',
});
const rare=Object.freeze({id:558,name:'レアガチャネコ'});
const gummy=Object.freeze({id:479,name:'グミネコ'});
const catalogRows = [
  {id:'anniversary-13-5-rare-cat',kind:'unit',label:'ネコカンパック（レアガチャネコ・13と1/2周年）',source:'half13',reported:'2026-04-17',availability:'archive',units:[rare],contents:['ネコカン（個数未確認）','レアガチャネコ']},
  {id:'anniversary-13-5-thanks-1',kind:'seasonal',label:'大感謝パック（13と1/2周年 第1弾）',source:'half13',reported:'2026-04-17',availability:'archive',period:['2026-04-17T11:00:00+09:00','2026-05-01T10:59:00+09:00']},
  {id:'anniversary-13-5-limited-1',kind:'seasonal',label:'超限定セール（13と1/2周年 第1弾）',source:'half13',reported:'2026-04-17',availability:'archive',period:['2026-04-17T11:00:00+09:00','2026-05-01T10:59:00+09:00']},
  {id:'anniversary-12-rare-cat',kind:'unit',label:'ネコカンパック（レアガチャネコ・12周年）',source:'anniversary12',reported:'2024-11-15',availability:'archive',units:[rare],contents:['ネコカン（個数未確認）','レアガチャネコ']},
  {id:'school-2023-gummy-cat',kind:'unit',label:'ネコカンパック（グミネコ・トキメキにゃんこ学園2023）',source:'school2023',reported:'2023-03-06',availability:'archive',units:[gummy],contents:['ネコカン（個数未確認）','グミネコ']},
  {id:'school-2022-gummy-cat',kind:'unit',label:'ネコカンパック（グミネコ・トキメキにゃんこ学園2022）',source:'school2022',reported:'2022-02-28',availability:'archive',units:[gummy],contents:['ネコカン（個数未確認）','グミネコ']},
  {id:'anniversary-10-rare-cat',kind:'unit',label:'ネコカンパック（レアガチャネコ・10周年）',source:'anniversary10',reported:'2022-12-13',availability:'archive',units:[rare],contents:['ネコカン（個数未確認）','レアガチャネコ']},
  {id:'anniversary-8-rare-cat',kind:'unit',label:'ネコカンパック（レアガチャネコ・8周年）',source:'anniversary8',reported:'2020-11-15',availability:'archive',units:[rare],contents:['ネコカン（個数未確認）','レアガチャネコ']},
  {id:'rank-up-sale',kind:'rank',label:'ランクアップセール',official:'rankup',platform:'Android案内',availability:'unknown',condition:'ユーザーランクが100上がるごと。'},
  {id:'beginner-support',kind:'progress',label:'初心者応援パック',official:'help',availability:'unknown',condition:'ゲーム開始後の期間限定。'},
  {id:'premium-sale',kind:'progress',label:'プレミアムセール',official:'premium',platform:'Android案内',availability:'unknown',condition:'対象の章をクリアすると販売終了。'},
  {id:'support-sale',kind:'progress',label:'おたすけセール',official:'support',platform:'Android案内',availability:'unknown',condition:'使い放題の有効時間は購入後3時間。'},
  {id:'catseye-rare-ticket',kind:'ticket',label:'キャッツアイ＆レアチケットセット',official:'rare',platform:'Android案内',availability:'unknown',contents:['キャッツアイ','レアチケット'],condition:'ユーザーランク1600以上。'},
  {id:'platinum-ticket',kind:'ticket',label:'プラチナチケット',official:'platinum',platform:'Android案内',availability:'unknown',contents:['プラチナチケット']},
];
export const PACKS=Object.freeze({
  schemaVersion:1,release:'jp-public-notices-2026-12-22',region:'jp',
  rows:Object.freeze(catalogRows.map(row=>Object.freeze({...row,units:Object.freeze(row.units??[]),contents:Object.freeze(row.contents??[]),period:row.period?Object.freeze(row.period):undefined}))),
});
