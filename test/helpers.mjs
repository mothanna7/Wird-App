import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const WWW = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'www');
/** Loads the classic-script data.js (SURAHS, JUZ_START ...) into a sandbox. */
export function loadDataJs() {
  const c = {}; vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(WWW, 'data.js'), 'utf8') + ';this.SURAHS=SURAHS;this.JUZ_START=JUZ_START;', c);
  return c;
}
export const pagesData = () => JSON.parse(fs.readFileSync(path.join(WWW, 'data', 'pages.json'), 'utf8'));
