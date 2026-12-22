import {PACKS} from './data.js';
import {packSkuForUnit} from '../reference-catalogs/plain-lists/unit-pack-links.js';
import {KIND,STATUS,assertPacks,catalogPath,officialInfoHref,sourceHref,unitDetailHref,matchingAcquisition,filterPacks,parsePackFilters} from './schema.js';
const jpy=new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0});
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const date=(d)=>d.slice(0,10).replaceAll('-','/');
const period=t=>date(t)+' '+t.slice(11,16);
const names=(row)=>row.contents.length?row.contents.join('、'):'内容の詳細は未確認';
const statusLabel=(row)=>STATUS[row.availability];

export function packAcquisitionHtml(unit,{database=null,catalog=PACKS,basePath=null}={}){
  const items=matchingAcquisition(unit,database,catalog);
  const base=typeof basePath==='string'&&/^\/pages\/[a-z0-9-]+\/$/.test(basePath)?basePath:null;
  if(!items.length){
    const sku=packSkuForUnit(unit,database);
    if(sku===null)return '';
    const path=(base??'/pages/shop-packs/')+'?'+new URLSearchParams({sku});
    return '<p class="pack-acquisition"><a href="'+escape(path)+'">収録パックを見る</a></p>';
  }
  const href=(item)=>base?base+new URLSearchParams({pack:item.id}).toString().replace(/^/,'?'):catalogPath(item);
  return '<p class="pack-acquisition">販売履歴：'+items.map(item=>'<a href="'+escape(href(item))+'">'+escape(item.reported?date(item.reported):item.label)+'</a>').join(' / ')+'</p>';
}
export function mount(container,{catalog=PACKS,platform='web',syncUrl=true}={}){
  const doc=container.ownerDocument, win=doc.defaultView;
  assertPacks(catalog);
  const initial=()=>parsePackFilters(new URLSearchParams(win.location.search),catalog);
  const state=initial();
  const node=(tag,value)=>{const e=doc.createElement(tag);if(value!=null)e.textContent=value;return e;};
  const label=(value,input)=>{const e=node('label');e.append(node('span',value),input);return e;};
  const link=(name,href,ext=false)=>{
    if(!href)return node('span',name);
    const a=node('a',name);a.href=href;
    if(ext){a.target='_blank';a.rel='noopener noreferrer';}
    return a;
  };
  const root=node('section');
  root.className='pack-catalog';
  root.setAttribute('aria-label','課金パック一覧');
  const controls=node('form');
  controls.className='pack-controls panel'; controls.setAttribute('role','search');
  const q=node('input'); q.type='search';q.placeholder='パック名・キャラ名・ID';q.maxLength=120;
  const select=(options,all)=>{const el=node('select');for(const [key,title] of [['',all],...Object.entries(options)]){const opt=node('option',title);opt.value=key;el.append(opt);}return el;};
  const type=select(KIND,'すべて');const status=select(STATUS,'すべて');
  const unitOnly=node('input');unitOnly.type='checkbox';const unitOnlyLabel=node('label');unitOnlyLabel.className='pack-check';unitOnlyLabel.append(unitOnly,node('span','キャラ付きだけ'));
  const reset=node('button','リセット');reset.type='reset';
  controls.append(label('検索',q),label('分類',type),label('販売状況',status),unitOnlyLabel,reset);
  const detailBar=node('div');detailBar.className='pack-picked';
  const back=node('button','すべてのパックを表示');back.type='button';
  detailBar.append(node('span','キャラ詳細または共有リンクから選択中'),back);
  const lead=node('p','日本版の公開案内で確認できる分を掲載しています。販売中かどうかは、アプリ内でご確認ください。');
  lead.className='pack-about';
  const live=node('p');live.className='pack-count';live.role='status';live.setAttribute('aria-live','polite');
  const list=node('div');list.className='pack-results';
  const empty=node('p','条件に合うパックが見つかりません。');empty.className='pack-empty panel';
  const table=node('table');table.className='pack-table';
  const thead=node('thead'), header=node('tr'),tbody=node('tbody');
  for(const t of ['パック・分類','内容・入手キャラ','販売履歴・条件','資料']){const cell=node('th',t);cell.scope='col';header.append(cell);}
  thead.append(header);table.append(thead,tbody);list.append(table,empty);
  root.append(controls,detailBar,live,list,lead);container.replaceChildren(root);
  function setUrl(){
    if(!syncUrl)return;
    const url=new URL(win.location.href);
    for(const name of ['q','kind','status','character','pack'])url.searchParams.delete(name);
    for(const [name,value]of Object.entries({q:state.query,kind:state.kind,status:state.status,character:state.unitOnly?'1':'',pack:state.pack}))if(value)url.searchParams.set(name,value);
    try {win.history.replaceState(win.history.state,'',url.pathname+url.search+url.hash);} catch { /* strict WebView may disable history mutation */ }
  }
  function cell(labelText){
    const el=node('td');el.dataset.label=labelText;return el;
  }
  function rowElement(row){
    const tr=node('tr');tr.id='pack-'+row.id;
    const title=node('th');title.scope='row';
    const titleLink=link(row.label,catalogPath(row));
    titleLink.addEventListener('click',e=>{
      if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return;
      e.preventDefault();Object.assign(state,{query:'',kind:'',status:'',unitOnly:false,pack:row.id});
      syncControls();render(true);back.focus();
    });
    title.append(titleLink,node('small',KIND[row.kind]+(row.platform?' ・ '+row.platform:'')));
    const contents=cell('内容・入手キャラ');
    contents.append(node('span',names(row)));
    if(row.units.length){
      const unitList=node('ul');
      for(const unit of row.units){const li=node('li');li.append(link(unit.name,unitDetailHref(unit)));unitList.append(li);}
      contents.append(unitList);
    }
    contents.append(node('small',row.priceYen?'公表価格：'+jpy.format(row.priceYen):'価格未確認'));
    const sales=cell('販売履歴・条件');
    const status=node('span',statusLabel(row));status.className='pack-badge';sales.append(status);
    if(row.period)sales.append(node('small','告知期間（JST）：'+row.period.map(period).join(' ～ ')));
    else if(row.reported)sales.append(node('small','発表日：'+date(row.reported)+' ・ パック個別期間未確認'));
    if(row.condition)sales.append(node('small',row.condition));
    const info=cell('資料'), href=officialInfoHref(row,platform), source=sourceHref(row,platform);
    if(href)info.append(link(row.official==='help'?'公式ヘルプ':'公式案内',href,true));
    if(source)info.append(link(platform==='desktop'?'KBCで告知を見る':'公式発表',source,true));
    tr.append(title,contents,sales,info);
    return tr;
  }
  function syncControls(){q.value=state.query;type.value=state.kind;status.value=state.status;unitOnly.checked=state.unitOnly;}
  function render(update=false){
    const rows=filterPacks(catalog,state);tbody.replaceChildren(...rows.map(rowElement));
    table.hidden=!rows.length;empty.hidden=!!rows.length;detailBar.hidden=!state.pack;
    live.textContent=rows.length+'件 / '+catalog.rows.length+'件';
    if(update)setUrl();
  }
  function readControls(){
    Object.assign(state,{query:q.value,kind:type.value,status:status.value,unitOnly:unitOnly.checked,pack:''});render(true);
  }
  function clear(){
    Object.assign(state,{query:'',kind:'',status:'',unitOnly:false,pack:''});syncControls();render(true);
  }
  function pop(){Object.assign(state,initial());syncControls();render();}
  controls.addEventListener('submit',e=>{e.preventDefault();readControls();});
  controls.addEventListener('reset',e=>{e.preventDefault();clear();q.focus();});
  q.addEventListener('input',readControls);
  for(const input of [type,status,unitOnly])input.addEventListener('change',readControls);
  back.addEventListener('click',()=>{clear();q.focus();});
  if(syncUrl)win.addEventListener('popstate',pop);
  syncControls();render();
  return ()=>{if(syncUrl)win.removeEventListener('popstate',pop);root.remove();};
}
