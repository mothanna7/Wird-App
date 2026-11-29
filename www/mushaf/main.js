/* Entry point: plugs the Mushaf/listening module into app.js through window.Wird. */
import { cleanMushaf, mergeMushaf } from '../core/ext.js';
import { createReader } from './reader.js';
import { purgeOrphans } from '../audio/store.js';
import { RECITERS } from '../audio/reciters.js';
import { accuracyOn } from '../core/accuracy.js';

const W = window.Wird;
if (W) {
  W.ext.clean = cleanMushaf;
  W.ext.merge = mergeMushaf;
  W.state().mushaf = cleanMushaf(W.state().mushaf);
  W.accuracy = accuracyOn;
  W.mushaf = createReader(W);
  W.refresh();
  purgeOrphans(RECITERS).catch(() => {});
}
