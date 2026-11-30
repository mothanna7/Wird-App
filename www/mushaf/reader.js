/* Mushaf reader: 604-page view (single or two-page spread), jump/search, ayah sheet, mini audio player.
   Integrates with app.js through the small `W` API object (state, save, openSheet, closeSheet, toast, go, ...). */
import { buildIndex, PAGES } from './pages.js';
import { SURAH_NAMES, AYAH_COUNTS } from '../core/meta.js';
import { ayahId } from '../core/ranges.js';
import { toggleBookmark } from '../core/ext.js';
import { RECITERS, reciterById } from '../audio/reciters.js';
import { createPlayer } from '../audio/player.js';
import * as store from '../audio/store.js';
import { createRecite } from './recite.js';
import { filesWord } from '../core/format.js';

const $ = (s, r = document) => r.querySelector(s);
const p3 = n => String(n).padStart(3, '0');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SPREAD_MIN_W = 640;
const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const surahName = s => SURAH_NAMES[s - 1];

const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14M19 5L9 12l10 7z"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 5v14M5 5l10 7-10 7z"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>',
  chev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>'
};

export function createReader(W) {
  const root = document.getElementById('mz-root');
  const player = createPlayer();
  let idx = null, indexPromise = null, built = false, visible = false;
  let cur = 1;                          // current page (the right-hand page in a spread)
  let sel = null;                       // tapped ayah {s,a}
  let playing = null;                   // ayah being played {s,a}
  let renderTok = 0, saveTimer = null, jumpTab = 'surah', typical = null;
  let ps = null;                        // player sheet working state
  let dl = null;                        // active download {ctrl}
  let recite = null, mode0 = 'read';    // recite.js (created below); screen mode: 'read' | 'recite'
  let autoNext = false;                 // listening started without an explicit range: carry on to the next surah
  const landscape = () => window.innerWidth > window.innerHeight;
  const eff = () => { const z = prefs().size; return z === 'fit' && landscape() ? 'width' : z; };   // "fit to screen" overlaps when rotated: use screen width instead
  const M = () => W.state().mushaf;
  const prefs = () => M().prefs;

  /* ---------- data & fonts ---------- */
  function ensureIndex() {
    if (idx) return Promise.resolve(idx);
    return indexPromise || (indexPromise = fetch('data/pages.json').then(r => { if (!r.ok) throw new Error('pages.json ' + r.status); return r.json(); })
      .then(d => (idx = buildIndex(d))).catch(e => { indexPromise = null; throw e; }));
  }
  const fontPromises = new Map();
  function loadFont(name, url) {
    if (fontPromises.has(name)) return fontPromises.get(name);
    const pr = (async () => {
      const ff = new FontFace(name, `url(${new URL(url, document.baseURI).href})`, { display: 'block' });
      await ff.load(); document.fonts.add(ff);
    })().catch(e => { fontPromises.delete(name); throw e; });
    fontPromises.set(name, pr); return pr;
  }
  const pageFont = p => loadFont('QP' + p, `data/fonts/p${p3(p)}.woff2`);
  const bsmlFont = () => loadFont('QPBSML', 'data/fonts/bsml.ttf');

  /* ---------- layout mode ---------- */
  function stageSize() { const st = $('#mzStage'); return { w: st.clientWidth, h: st.clientHeight }; }
  function mode() {
    const v = prefs().view, { w, h } = stageSize();
    if (w < SPREAD_MIN_W) return 'single';          // two pages would be unreadably small
    if (v === 'single' || v === 'spread') return v;
    return w >= 760 && w > h ? 'spread' : 'single';
  }
  const visiblePages = () => {
    if (mode() === 'spread') { const sp = idx.spreadOf(cur); return [sp.right, sp.left].filter(Boolean); }
    return [cur];
  };

  /* ---------- building a page ---------- */
  function buildPage(p) {
    const el = document.createElement('section');
    el.className = 'mp'; el.dataset.p = p; el.style.setProperty('--pf', `QP${p}`);
    const lines = idx.pages[p - 1];
    const first = idx.firstAyah(p);
    const head = document.createElement('div');
    head.className = 'mp-head';
    head.innerHTML = `<span>${esc(surahName(first.s))}</span><span>الجزء ${idx.juzOfPage(p)}</span>`;
    const body = document.createElement('div'); body.className = 'mp-body';
    for (const l of lines) {
      const row = document.createElement('div');
      if (l[0] === 'h') { row.className = 'ml mh'; row.innerHTML = `<span>سورة ${esc(surahName(l[1]))}</span>`; }
      else if (l[0] === 'b') { row.className = 'ml mb'; row.textContent = l[1]; }
      else {
        row.className = 'ml mt';
        for (const it of l[1]) {
          const w = document.createElement('span');
          w.className = it[2] === 0 ? 'mw mk' : 'mw';
          w.dataset.s = it[0]; w.dataset.a = it[1]; w.dataset.w = it[2]; w.dataset.id = ayahId(it[0], it[1]);
          w.textContent = it[3];
          row.appendChild(w);
        }
      }
      body.appendChild(row);
    }
    const num = document.createElement('div'); num.className = 'mp-num'; num.textContent = p;
    el.append(head, body, num);
    return el;
  }

  /** Size the glyph font so the widest line fills the page box; centre short lines; spread the rest. */
  function fitPage(el, boxW, boxH, nat100Typical) {
    const body = el.querySelector('.mp-body');
    const rows = [...body.querySelectorAll('.ml.mt')];
    el.style.fontSize = '100px';
    rows.forEach(r => { r.style.width = 'max-content'; r.classList.remove('short'); });
    const nat = rows.map(r => r.getBoundingClientRect().width);
    const maxNat = Math.max(1, ...nat);
    rows.forEach(r => { r.style.width = ''; });
    const p = +el.dataset.p, size = eff();
    let fontW = 100 * boxW / maxNat * 0.985;
    if (p <= 2 && nat100Typical) fontW = Math.min(fontW, 100 * boxW / nat100Typical * 1.12);
    let font = fontW, lineH;
    if (size === 'fit') {
      const fontH = boxH / (15 * 1.55);
      font = Math.min(fontW, fontH);
      lineH = boxH / 15;
      if (lineH < font * 1.55) lineH = font * 1.55;
    } else {
      if (size === 'large') font = fontW * 1.22;
      lineH = font * 1.85;
    }
    el.style.fontSize = font + 'px';
    el.style.setProperty('--lh', lineH + 'px');
    const pageW = Math.min(size === 'large' ? Infinity : boxW, maxNat * font / 100 / 0.985);
    el.style.width = Math.round(size === 'large' ? maxNat * font / 100 / 0.985 : pageW) + 'px';
    rows.forEach((r, i) => r.classList.toggle('short', nat[i] * font / 100 < 0.8 * pageW));
    return { font, pageW };
  }
  async function typicalWidth() {
    if (typical) return typical;
    await pageFont(3);
    const el = buildPage(3); el.style.cssText = 'position:absolute;visibility:hidden;font-size:100px;font-family:var(--pf)';
    document.body.appendChild(el);
    const rows = [...el.querySelectorAll('.ml.mt')]; rows.forEach(r => { r.style.width = 'max-content'; });
    typical = Math.max(1, ...rows.map(r => r.getBoundingClientRect().width));
    el.remove(); return typical;
  }

  /* ---------- rendering ---------- */
  async function render(dir = 0) {
    if (!visible) return;
    const tok = ++renderTok, host = $('#mzPages');
    try { await ensureIndex(); } catch (e) { host.innerHTML = '<p class="mz-msg">تعذر تحميل بيانات المصحف</p>'; return; }
    cur = Math.min(PAGES, Math.max(1, cur));
    if (mode() === 'spread') cur = idx.spreadOf(cur).right;
    const pages = visiblePages();
    try { await Promise.all([...pages.map(pageFont), bsmlFont(), pages.some(p => p <= 2) ? typicalWidth() : null]); }
    catch (e) { host.innerHTML = '<p class="mz-msg">تعذر تحميل خطوط المصحف</p>'; return; }
    if (tok !== renderTok) return;
    const { w, h } = stageSize();
    const spread = pages.length === 2, gap = 10;
    const boxW = spread ? Math.floor((w - 28 - gap) / 2) : w - 20;
    const boxH = h - 2 * 26 - 10;
    const els = pages.map(buildPage);
    host.replaceChildren(...els);                       // DOM order = right to left in an RTL flex row
    host.dataset.mode = spread ? 'spread' : 'single';
    host.dataset.size = eff();
    $('#mzStage').style.touchAction = prefs().size === 'large' ? 'pan-x pan-y' : 'pan-y';   // large text must pan sideways
    const t = typical;
    const fits = els.map(el => fitPage(el, boxW, boxH, t));
    if (spread) { const f = Math.min(...fits.map(x => x.font)); if (f < Math.max(...fits.map(x => x.font)) * 0.98) els.forEach(el => fitPage(el, boxW, boxH, t)); }
    if (recite) recite.onRender();
    paint(); updateBar();
    const st = $('#mzStage'); st.scrollTop = 0; st.scrollLeft = 0;
    if (dir && !reduceMotion() && host.animate) host.animate([{ opacity: 0, transform: `translateX(${dir * 28}px)` }, { opacity: 1, transform: 'none' }], { duration: 170, easing: 'ease-out' });
    pages.forEach(p => { if (p > 1) pageFont(p - 1).catch(() => {}); if (p < PAGES) pageFont(p + 1).catch(() => {}); });
    queueSave();
  }

  function paint() {
    const host = $('#mzPages');
    host.querySelectorAll('.sel,.play,.bm').forEach(e => e.classList.remove('sel', 'play', 'bm'));
    const mark = (a, cls) => { if (a) host.querySelectorAll(`.mw[data-id="${ayahId(a.s, a.a)}"]`).forEach(e => e.classList.add(cls)); };
    M().bookmarks.forEach(b => host.querySelectorAll(`.mw.mk[data-id="${ayahId(b.s, b.a)}"]`).forEach(e => e.classList.add('bm')));
    mark(sel, 'sel'); mark(playing, 'play');
    if (recite) recite.paint();
  }

  function updateBar() {
    if (!idx) return;
    const first = idx.firstAyah(cur), pages = visiblePages();
    $('#mzT1').textContent = 'سورة ' + surahName(first.s);
    const pg = pages.length === 2 ? `${pages[0]} – ${pages[1]}` : `${cur}`;
    $('#mzT2').textContent = `الجزء ${idx.juzOfPage(cur)} • صفحة ${pg}`;
    W.indicize($('.mz-bar'));
  }

  function go(p, dir = 0) {
    p = Math.min(PAGES, Math.max(1, p | 0));
    if (p === cur && dir === 0) { render(); return; }
    cur = p; render(dir);
  }
  const step = n => go(cur + n * (mode() === 'spread' ? 2 : 1), n);   // n>0 = forward (next page is to the left)

  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!idx) return;
      const f = idx.firstAyah(cur);
      M().last = { page: cur, s: f.s, a: f.a, ts: Date.now() };
      W.save();
    }, 700);
  }

  /* ---------- player glue ---------- */
  function startPlay(s, from, to, over = {}) {
    const p = prefs(), { auto = false, ...rest } = over;
    autoNext = auto;
    player.setReciter(p.reciter); player.setSpeed(p.speed);
    player.play({ s, from, to, repeatAyah: p.repeatAyah, repeatRange: p.repeatRange, ...rest });
  }
  function playFromPage() {
    const f = idx.firstAyah(visiblePages()[0]);
    startPlay(f.s, f.a, AYAH_COUNTS[f.s - 1], { auto: true });
  }
  player.on('step', st => {
    playing = st ? { s: st.s, a: st.a } : null;
    paint(); miniUpdate();
    if (st && (prefs().follow || autoNext) && idx && visible) {
      const id = ayahId(st.s, st.a), a = idx.ayahPage[id], b = idx.ayahLastPage[id], vis = visiblePages();
      if (!vis.some(p => p >= a && p <= b)) { cur = a; render(1); }
    }
  });
  player.on('state', miniUpdate);
  player.on('error', e => W.toast(e.message));
  player.on('done', () => {
    const plan = player.plan;
    if (plan && autoNext && plan.s < 114) startPlay(plan.s + 1, 1, AYAH_COUNTS[plan.s], { auto: true });
  });

  function miniUpdate() {
    if (!built) return;
    const st = player.step;
    $('#mzPlay').innerHTML = player.playing ? ICON.pause : ICON.play;
    $('#mzPlay').setAttribute('aria-label', player.playing ? 'إيقاف مؤقت' : 'تشغيل');
    $('#mzPn').textContent = st ? `سورة ${surahName(st.s)} • آية ${st.a}` : 'الاستماع';
    $('#mzPs').textContent = reciterById(prefs().reciter).name;
    W.indicize($('#mzPlayer'));
  }

  /* ---------- copy an ayah ---------- */
  const arDigits = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
  async function copyAyah(s, a) {
    const text = `${idx.ayahText(s, a)} ﴿${arDigits(a)}﴾\n[سورة ${surahName(s)}: ${arDigits(a)}]`;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {}
    if (!ok) {
      try { const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove(); } catch (e) {}
    }
    W.closeSheet(); W.toast(ok ? 'تم نسخ الآية ✓' : 'تعذر النسخ');
  }

  /* ---------- sheets ---------- */
  const seg = (items, cur, act, extra = '') => `<div class="seg">${items.map(([v, l]) => `<button class="${String(cur) === String(v) ? 'on' : ''}" data-m="${act}" data-v="${v}" ${extra}>${l}</button>`).join('')}</div>`;
  const sw = (on, act) => `<button class="switch ${on ? 'on' : ''}" data-m="${act}" role="switch" aria-checked="${on}"></button>`;
  function sheet(html, name) { W.openSheet(html, name); }

  function openAyahSheet(s, a) {
    sel = { s, a }; paint();
    const bm = M().bookmarks.some(b => b.s === s && b.a === a), pg = idx.pageOf(s, a), part = idx.ayahsOfSurahOnPage(pg, s);
    const txt = idx.ayahText(s, a);
    sheet(`<h3 class="sh-title">سورة ${esc(surahName(s))} • آية ${a}</h3>
      <p class="sh-msg mz-ayah-txt">${esc(txt.length > 130 ? txt.slice(0, 130) + '…' : txt)}</p>
      <div class="sh-actions">
        <button class="btn primary" data-m="playFrom" data-s="${s}" data-a="${a}">${ICON.play}<span>استماع من هذه الآية</span></button>
        <div class="mz-line"><span>تكرار هذه الآية</span>${seg([[3, '3×'], [5, '5×'], [10, '10×']], '', 'repeatOne', `data-s="${s}" data-a="${a}"`)}</div>
        <button class="btn" data-m="copy" data-s="${s}" data-a="${a}">نسخ الآية</button>
        <button class="btn" data-m="bm" data-s="${s}" data-a="${a}">${bm ? 'إزالة العلامة' : 'إضافة علامة'}</button>
        <button class="btn" data-m="logAyah" data-s="${s}" data-from="${a}" data-to="${a}">تسجيل هذه الآية كمقروءة</button>
        ${part && (part.from !== a || part.to !== a) ? `<button class="btn" data-m="logAyah" data-s="${s}" data-from="${part.from}" data-to="${part.to}">تسجيل ما في الصفحة (آية ${part.from} – ${part.to})</button>` : ''}
        <button class="btn ghost" data-m="close">إغلاق</button>
      </div>`, 'ayah');
  }

  function openJumpSheet() {
    const tabs = seg([['surah', 'السور'], ['juz', 'الأجزاء'], ['page', 'صفحة'], ['bm', 'علاماتي']], jumpTab, 'jtab');
    let body = '';
    if (jumpTab === 'surah') body = `<div class="mz-list">${SURAH_NAMES.map((n, i) => `<button class="mz-li" data-m="gop" data-p="${idx.surahPage[i + 1]}"><i>${i + 1}</i><b>${esc(n)}</b><small>صفحة ${idx.surahPage[i + 1]}</small></button>`).join('')}</div>`;
    else if (jumpTab === 'juz') body = `<div class="mz-juz">${Array.from({ length: 30 }, (_, i) => `<button class="mz-li j" data-m="gop" data-p="${idx.juzPage[i + 1]}"><b>${i + 1}</b><small>جزء</small></button>`).join('')}</div>`;
    else if (jumpTab === 'page') body = `<form class="mz-pg" data-mform="page"><label>رقم الصفحة (١ – ٦٠٤)<input type="number" inputmode="numeric" min="1" max="604" id="mzPageNo" value="${cur}"></label><button class="btn primary" type="submit">اذهب</button></form>`;
    else body = M().bookmarks.length ? `<div class="mz-list">${M().bookmarks.map(b => `<div class="mz-li bmrow"><button class="mz-bmgo" data-m="gob" data-s="${b.s}" data-a="${b.a}"><b>سورة ${esc(surahName(b.s))} • آية ${b.a}</b><small>صفحة ${idx.pageOf(b.s, b.a)}</small></button><button class="mz-x" data-m="rmbm" data-s="${b.s}" data-a="${b.a}" aria-label="حذف العلامة">×</button></div>`).join('')}</div>` : '<p class="sh-msg">لا توجد علامات بعد. اضغط على أي آية ثم «إضافة علامة».</p>';
    sheet(`<h3 class="sh-title">الانتقال إلى</h3>${tabs}<div class="mz-body">${body}</div>`, 'jump');
  }

  function openSearchSheet() {
    sheet(`<h3 class="sh-title">بحث</h3>
      <input type="search" id="mzQ" data-minp="q" class="mz-q" placeholder="كلمة من الآية، اسم سورة، أو رقم مثل ٢:٢٥٥" enterkeyhint="search" autocomplete="off">
      <div id="mzRes" class="mz-list mz-body"><p class="sh-msg">اكتب للبحث في نص المصحف (بدون تشكيل).</p></div>`, 'search');
    setTimeout(() => { const q = $('#mzQ'); if (q) q.focus(); }, 60);
  }
  function runSearch(q) {
    const res = $('#mzRes'); if (!res) return;
    const out = idx.search(q, 60);
    res.innerHTML = out.length ? out.map(r => r.kind === 'surah'
      ? `<button class="mz-li" data-m="gop" data-p="${r.page}"><i>${r.s}</i><b>سورة ${esc(surahName(r.s))}</b><small>صفحة ${r.page}</small></button>`
      : `<button class="mz-li res" data-m="gob" data-s="${r.s}" data-a="${r.a}"><b>${esc(surahName(r.s))} • ${r.a}</b><span>${esc(idx.ayahText(r.s, r.a).slice(0, 110))}</span><small>صفحة ${r.page}</small></button>`).join('')
      : '<p class="sh-msg">لا نتائج.</p>';
    W.indicize(res);
  }

  function openPrefsSheet() {
    const p = prefs();
    sheet(`<h3 class="sh-title">إعدادات المصحف</h3>
      <div class="mz-set"><span>العرض</span>${seg([['auto', 'تلقائي'], ['single', 'صفحة'], ['spread', 'صفحتان']], p.view, 'pview')}${stageSize().w < SPREAD_MIN_W ? '<small class="muted">عرض الصفحتين يعمل على الشاشات العريضة أو بوضع أفقي.</small>' : ''}</div>
      <div class="mz-set"><span>حجم الخط</span>${seg(landscape() ? [['width', 'عرض الشاشة'], ['large', 'كبير']] : [['fit', 'ملائم للشاشة'], ['width', 'عرض الشاشة'], ['large', 'كبير']], eff(), 'psize')}${landscape() ? '<small class="muted">في الوضع الأفقي يُستخدم «عرض الشاشة» تلقائيًا لمنع التداخل، ويعود «ملائم للشاشة» عند الرجوع للوضع الرأسي.</small>' : ''}</div>
      <div class="mz-set"><span>الخلفية</span>${seg([['app', 'التطبيق'], ['light', 'فاتح'], ['dark', 'داكن'], ['sepia', 'ورقي']], p.theme, 'ptheme')}</div>
      <div class="mz-set row"><span>أرقام الآيات</span>${sw(p.nums, 'pnums')}</div>
      <div class="mz-set row"><span>تتبّع الآية أثناء الاستماع</span>${sw(p.follow, 'pfollow')}</div>
      <div class="sh-actions"><button class="btn ghost" data-m="close">تم</button></div>`, 'prefs');
  }

  /* --- player sheet --- */
  function openPlayerSheet() {
    const p = prefs();
    if (!ps) { const pl = player.plan, f = idx.firstAyah(visiblePages()[0]); ps = pl ? { s: pl.s, from: pl.from, to: pl.to } : { s: (sel || f).s, from: (sel || f).a, to: AYAH_COUNTS[(sel || f).s - 1] }; }
        sheet(`<h3 class="sh-title">الاستماع</h3>
      <label class="mz-f">القارئ<select data-minp="reciter">${RECITERS.map(r => `<option value="${r.id}" ${r.id === p.reciter ? 'selected' : ''}>${r.name}</option>`).join('')}</select></label>
      <label class="mz-f">السورة<select data-minp="psurah">${SURAH_NAMES.map((n, i) => `<option value="${i + 1}" ${ps.s === i + 1 ? 'selected' : ''}>${i + 1}. ${n}</option>`).join('')}</select></label>
      <div class="row2"><label>من آية<input type="number" inputmode="numeric" min="1" max="${AYAH_COUNTS[ps.s - 1]}" value="${ps.from}" data-minp="pfrom"></label>
        <label>إلى آية<input type="number" inputmode="numeric" min="1" max="${AYAH_COUNTS[ps.s - 1]}" value="${ps.to}" data-minp="pto"></label></div>
      <div class="mz-set"><span>تكرار الآية</span>${seg([[1, '1'], [2, '2'], [3, '3'], [5, '5'], [10, '10'], [0, '∞']], p.repeatAyah, 'prepA')}</div>
      <div class="mz-set"><span>تكرار المقطع (من – إلى)</span>${seg([[1, '1'], [2, '2'], [3, '3'], [5, '5'], [10, '10'], [0, '∞']], p.repeatRange, 'prepR')}</div>
      <div class="mz-set"><span>السرعة</span>${seg([[0.75, '0.75'], [1, '1'], [1.25, '1.25'], [1.5, '1.5']], p.speed, 'pspeed')}</div>
      <div class="mz-set row"><span>السورة التالية تلقائيًا (للمقطع المحدد؛ بلا تحديد تكون تلقائية)</span>${sw(p.continueNext, 'pcont')}</div>
      <div class="mz-set"><span>الاستماع دون إنترنت</span><div id="mzDl" class="mz-dl"><small class="muted">جارِ الفحص…</small></div></div>
      <div class="sh-actions"><button class="btn primary" data-m="pstart">${ICON.play}<span>ابدأ الاستماع</span></button><button class="btn ghost" data-m="close">إغلاق</button></div>`, 'player');
    refreshDl();
  }
  async function refreshDl() {
    const box = $('#mzDl'); if (!box || !ps) return;
    const rc = reciterById(prefs().reciter);
    try {
      const st = await store.surahStatus(rc, ps.s);
      if (!$('#mzDl')) return;
      if (dl && dl.s === ps.s) return;
      const full = st.have >= st.total;
      box.innerHTML = full ? `<span class="ok">✓ سورة ${esc(surahName(ps.s))} محمّلة (${filesWord(st.total)})</span><button class="btn sm danger" data-m="dlrm">حذف</button>`
        : `<small class="muted">${st.have ? `محمّل ${st.have} من ${st.total}` : `${filesWord(st.total)} صوتية`}</small><button class="btn sm" data-m="dlgo">${st.have ? 'إكمال التحميل' : 'تحميل السورة'}</button>`;
      W.indicize(box);
    } catch (e) { box.innerHTML = '<small class="muted">التخزين غير متاح</small>'; }
  }
  async function startDownload() {
    const box = $('#mzDl'), rc = reciterById(prefs().reciter), s = ps.s;
    const ctrl = new AbortController(); dl = { ctrl, s };
    box.innerHTML = `<div class="bar"><i style="width:0%"></i></div><small class="muted" id="mzDlT">٠٪</small><button class="btn sm" data-m="dlstop">إيقاف</button>`;
    try {
      await store.downloadSurah(rc, s, (d, t) => {
        const b = $('#mzDl .bar i'), tx = $('#mzDlT'); if (b) b.style.width = (100 * d / t) + '%'; if (tx) { tx.textContent = `${d} / ${t}`; W.indicize(tx.parentNode); }
      }, ctrl.signal);
      W.toast('تم التحميل ✓');
    } catch (e) { if (e.name !== 'AbortError') W.toast('تعذر التحميل، تحقق من الاتصال'); }
    dl = null; refreshDl();
  }

  /* ---------- events ---------- */
  function onClick(e) {
    const t = e.target.closest('[data-m]');
    if (!t) return;
    const m = t.dataset.m, v = t.dataset.v, p = prefs();
    const num = k => parseInt(t.dataset[k], 10);
    if (m.startsWith('rc')) { recite.handle(m, t); return; }
    switch (m) {
      case 'close': W.closeSheet(); break;
      case 'prev': step(-1); break;
      case 'next': step(1); break;
      case 'jump': ensureIndex().then(openJumpSheet); break;
      case 'search': ensureIndex().then(openSearchSheet); break;
      case 'prefs': openPrefsSheet(); break;
      case 'player': ensureIndex().then(() => { ps = null; openPlayerSheet(); }); break;
      case 'play':
        if (player.step) player.toggle(); else ensureIndex().then(playFromPage);
        break;
      case 'pnext': player.next(); break;
      case 'pprev': player.prev(); break;
      case 'jtab': jumpTab = v; openJumpSheet(); break;
      case 'gop': W.closeSheet(); go(num('p'), 1); break;
      case 'gob': { const s = num('s'), a = num('a'); W.closeSheet(); sel = { s, a }; cur = idx.pageOf(s, a); render(1); break; }
      case 'rmbm': M().bookmarks = toggleBookmark(M().bookmarks, num('s'), num('a')); W.save(); openJumpSheet(); paint(); break;
      case 'bm': { M().bookmarks = toggleBookmark(M().bookmarks, num('s'), num('a')); W.save(); paint(); W.closeSheet(); W.toast('تم تحديث العلامات ✓'); break; }
      case 'playFrom': W.closeSheet(); startPlay(num('s'), num('a'), AYAH_COUNTS[num('s') - 1], { auto: true }); break;
      case 'copy': copyAyah(num('s'), num('a')); break;
      case 'repeatOne': W.closeSheet(); startPlay(num('s'), num('a'), num('a'), { repeatAyah: +v, repeatRange: 1 }); break;
      case 'logAyah': W.closeSheet(); W.setLogPrefill({ surah: num('s'), from: num('from'), to: num('to') }); W.go('log'); break;
      case 'pview': p.view = v; W.save(); openPrefsSheet(); render(); break;
      case 'psize': if (!(landscape() && p.size === 'fit' && v === 'width')) p.size = v; W.save(); openPrefsSheet(); render(); break;
      case 'ptheme': p.theme = v; W.save(); applyTheme(); openPrefsSheet(); break;
      case 'pnums': p.nums = !p.nums; W.save(); applyTheme(); openPrefsSheet(); render(); break;
      case 'pfollow': p.follow = !p.follow; W.save(); openPrefsSheet(); break;
      case 'prepA': p.repeatAyah = +v; W.save(); openPlayerSheet(); break;
      case 'prepR': p.repeatRange = +v; W.save(); openPlayerSheet(); break;
      case 'pspeed': p.speed = +v; player.setSpeed(p.speed); W.save(); openPlayerSheet(); break;
      case 'pcont': p.continueNext = !p.continueNext; W.save(); openPlayerSheet(); break;
      case 'pstart': { const from = Math.max(1, ps.from), to = Math.max(from, ps.to); W.closeSheet(); startPlay(ps.s, from, to, { auto: p.continueNext }); break; }
      case 'dlgo': startDownload(); break;
      case 'dlstop': if (dl) dl.ctrl.abort(); break;
      case 'dlrm': store.removeSurah(reciterById(p.reciter), ps.s).then(() => { W.toast('تم الحذف'); refreshDl(); }); break;
      default: break;
    }
  }

  function onInput(e) {
    const t = e.target, k = t.dataset && t.dataset.minp; if (!k) return;
    if (k === 'q') return runSearch(t.value);
  }
  function onChange(e) {
    const t = e.target, k = t.dataset && t.dataset.minp; if (!k) return;
    const p = prefs();
    if (k === 'reciter') { p.reciter = t.value; W.save(); player.setReciter(t.value); openPlayerSheet(); miniUpdate(); }
    else if (k === 'psurah') { ps = { s: +t.value, from: 1, to: AYAH_COUNTS[+t.value - 1] }; openPlayerSheet(); }
    else if (k === 'pfrom') ps.from = Math.min(AYAH_COUNTS[ps.s - 1], Math.max(1, parseInt(t.value, 10) || 1));
    else if (k === 'pto') ps.to = Math.min(AYAH_COUNTS[ps.s - 1], Math.max(1, parseInt(t.value, 10) || AYAH_COUNTS[ps.s - 1]));
    if (k === 'pfrom' || k === 'pto') { if (ps.to < ps.from) ps.to = ps.from; openPlayerSheet(); }
  }
  function onSubmit(e) {
    if (e.target.dataset && e.target.dataset.mform === 'page') {
      e.preventDefault(); const n = parseInt(($('#mzPageNo') || {}).value, 10);
      if (!(n >= 1 && n <= PAGES)) return W.toast('أدخل رقمًا من ١ إلى ٦٠٤');
      W.closeSheet(); go(n, 1);
    }
  }

  // swipe + tap on the pages
  let down = null, swiped = false;
  function bindStage() {
    const st = $('#mzStage');
    st.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: Date.now() }; swiped = false; });
    st.addEventListener('pointerup', e => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y; down = null;
      if (prefs().size === 'large') return;                       // large text pans horizontally; use the edge buttons
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.6) { swiped = true; step(dx > 0 ? 1 : -1); }   // finger to the right = next page (RTL)
    });
    st.addEventListener('pointercancel', () => { down = null; });
    st.addEventListener('contextmenu', e => e.preventDefault());      // long-press must not select a single word
    st.addEventListener('click', e => {
      if (swiped) { swiped = false; return; }
      const w = e.target.closest('.mw');
      if (w) { ensureIndex().then(() => openAyahSheet(+w.dataset.s, +w.dataset.a)); }
      else if (sel) { sel = null; paint(); }
    });
  }
  function onKey(e) {
    if (!visible || e.target.closest('input,textarea,select')) return;
    if (e.key === 'ArrowLeft') step(1); else if (e.key === 'ArrowRight') step(-1);
  }

  function applyTheme() {
    const mz = $('#mz'); if (!mz) return;
    mz.dataset.t = prefs().theme; mz.classList.toggle('nonums', !prefs().nums);
    const dark = document.documentElement.dataset.theme === 'dark';
    mz.dataset.dark = dark ? '1' : '0';
  }

  /* ---------- build / show / hide ---------- */
  function build() {
    root.innerHTML = `<div class="mz" id="mz">
      <header class="mz-bar">
        <button class="mz-title" data-m="jump" aria-label="الانتقال إلى سورة أو جزء أو صفحة"><b id="mzT1">المصحف</b><span id="mzT2"></span></button>
        <button class="mz-ib" data-m="prev" aria-label="الصفحة السابقة">${ICON.chev}</button>
        <button class="mz-ib flip" data-m="next" aria-label="الصفحة التالية">${ICON.chev}</button>
        <button class="mz-ib" data-m="search" aria-label="بحث">${ICON.search}</button>
        <button class="mz-ib" data-m="prefs" aria-label="إعدادات المصحف">${ICON.gear}</button>
      </header>
      <div class="mz-stage" id="mzStage">
        <div class="mz-pages" id="mzPages"><p class="mz-msg">جارِ التحميل…</p></div>
      </div>
      <div class="mz-player" id="mzPlayer">
        <button class="mz-play" id="mzPlay" data-m="play" aria-label="تشغيل">${ICON.play}</button>
        <button class="mz-pinfo" data-m="player" aria-label="خيارات الاستماع"><b id="mzPn">الاستماع</b><small id="mzPs"></small></button>
        <button class="mz-ib" data-m="pprev" aria-label="الآية السابقة">${ICON.next}</button>
        <button class="mz-ib" data-m="pnext" aria-label="الآية التالية">${ICON.prev}</button>
      </div>
      ${recite.panelHTML()}</div>`;
    built = true;
    bindStage(); applyTheme(); miniUpdate();
    new ResizeObserver(() => { if (visible && idx) { clearTimeout(build.rt); build.rt = setTimeout(() => render(), 120); } }).observe($('#mzStage'));
  }

  document.addEventListener('click', onClick, true);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('submit', onSubmit, true);
  document.addEventListener('keydown', onKey);

  recite = createRecite({ W, $, esc, ICON, seg, sw, sheet, prefs, idx: () => idx, visiblePages, goPage: p => go(p, 1), startPlay });

  return {
    show(mode = 'read') {
      mode0 = mode;
      if (!built) build();
      visible = true; root.hidden = false; applyTheme();
      $('#mz').dataset.mode = mode; recite.setActive(mode === 'recite');
      const last = M().last;
      if (!idx && last) cur = last.page;
      render();
    },
    hide() { visible = false; if (root) root.hidden = true; if (recite) recite.setActive(false); },
    recite: () => recite,
    player,
    /** Open the Mushaf at the saved position (used by the Home "continue" card). */
    lastPage: () => (M().last && M().last.page) || null,
    applyTheme
  };
}
