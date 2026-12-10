// EN dictionary: Polish source text -> English. Split by area; later parts win on a duplicate key.
import menus from './en/menus.js';
import hud from './en/hud.js';
import main from './en/main.js';
import qte from './en/qte.js';
import supers from './en/supers.js';
import online from './en/online.js';
import scene from './en/scene.js';
import venue from './en/venue.js';
import cards from './en/cards.js';

// venue first: an existing key elsewhere keeps its translation
export default { ...venue, ...menus, ...hud, ...main, ...qte, ...supers, ...online, ...scene, ...cards };
