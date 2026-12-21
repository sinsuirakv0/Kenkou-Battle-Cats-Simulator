import {mount} from './reference-abilities.js';
import {desktopAbilities,imageUrl} from './abilities-adapters.js';
const root=document.querySelector('[data-abilities-kind]');
if(root) void mount(root,{kind:root.dataset.abilitiesKind,load:desktopAbilities,imageUrl});
