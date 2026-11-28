/* Entry point: plugs the Mushaf/listening module into app.js through window.Wird. */
import { cleanMushaf, mergeMushaf } from '../core/ext.js';
import { createReader } from './reader.js';

const W = window.Wird;
if (W) {
  W.ext.clean = cleanMushaf;
  W.ext.merge = mergeMushaf;
  W.state().mushaf = cleanMushaf(W.state().mushaf);
  W.mushaf = createReader(W);
  W.refresh();
}
