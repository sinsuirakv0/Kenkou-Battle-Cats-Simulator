import {mount} from '../reference-catalogs/plain-lists/view.js';
import {openPackList} from '../reference-catalogs/plain-lists/pack-shared.js';
import {PACKS,PACK_OFFICIAL_INFO,PACK_ORIGIN} from './data.js';
import {officialInfoHref,sourceHref,unitDetailHref} from './schema.js';
const target=document.getElementById('shop-packs');
if(target)void openPackList(target,{mount,PACKS,PACK_OFFICIAL_INFO,platform:'desktop',site:PACK_ORIGIN,officialInfoHref,sourceHref,unitDetailHref});
