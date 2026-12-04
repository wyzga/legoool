// EN dictionary: Polish source text -> English. Split by area; later parts win on a duplicate key.
import menus from './en/menus.js';
import hud from './en/hud.js';
import main from './en/main.js';
import qte from './en/qte.js';
import supers from './en/supers.js';
import online from './en/online.js';
import scene from './en/scene.js';

export default { ...menus, ...hud, ...main, ...qte, ...supers, ...online, ...scene };
