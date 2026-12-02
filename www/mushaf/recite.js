/* Recite (tasmee') and memorization test, drawn on the Mushaf pages. Engine: recognition/tilawa-adapter.js.
   Words are marked as they are recognized; mistakes get a colour AND an underline style AND a badge. */
import { SURAH_NAMES, AYAH_COUNTS } from '../core/meta.js';
import { ayahId } from '../core/ranges.js';
import { refToLayout, refWordCount, fromOrd } from '../core/wordmap.js';
import { createRecitation, ST } from '../recognition/session.js';
import { createEngine } from '../recognition/tilawa-adapter.js';
import { mergeSessions } from '../core/ext.js';

const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/></svg>';
const CLS = ['rd-read', 'rd-wrong', 'rd-omit', 'rd-miss', 'rd-sus', 'rd-add', 'rd-cur', 'hid'];
const PRIO = { [ST.WRONG]: 3, [ST.OMIT]: 2, [ST.MISS]: 1, [ST.READ]: 0 };
const NOTE = 'المراجعة آلية: قد تفوّت أخطاء ولا تفحص التجويد ولا النطق. اعتمد معلّمًا مؤهلًا مرجعًا نهائيًا.';

export function createRecite(c) {
  const { W, $, esc } = c;
  const eng = createEngine();
  let active = false, phase = 'idle';     // idle | needmodel | loading | ready | listening | stopping
  let rec = null, run = null, finished = false, last = null, progress = 0, spans = new Map(), raf = 0, initTried = false;
  let segs = [], chaining = false, alerted = new Set(), lastAlert = 0, actx = null;   // auto-continue segments, error alert state
  const cfg = { free: false, s: 1, from: 1, to: 7, custom: false };
  const P = () => c.prefs();
  const idx = () => c.idx();
  let wc = null;
  const wordCount = (s, a) => (wc || (wc = refWordCount(idx().layoutWordCount)))(s, a);
  const auto = () => P().recAuto !== false;      // keep going: next page, then next surah
  const passage = () => (cfg.free ? null : { s: cfg.s, from: cfg.from, to: auto() ? AYAH_COUNTS[cfg.s - 1] : cfg.to });

  /* ---------- panel ---------- */
  function panelHTML() {
    return `<div class="rc-panel" id="rcPanel">
      <div class="rc-top">
        <button class="rc-chip" id="rcChip" data-m="rcpass" aria-label="اختيار المقطع"></button>
        <span class="rc-badge" id="rcMode"></span>
      </div>
      <div class="rc-main">
        <button class="rc-mic" id="rcMic" data-m="rcgo" aria-label="ابدأ التسميع">${MIC}</button>
        <div class="rc-info"><b id="rcTitle"></b><small id="rcSub"></small><div class="rc-lvl" id="rcLvlBox"><i id="rcLvl"></i></div></div>
        <button class="btn sm" id="rcDlBtn" data-m="rcdl" hidden>تنزيل</button>
      </div></div>`;
  }
  const label = () => cfg.free ? 'تلاوة حرة (أي موضع)'
    : `سورة ${SURAH_NAMES[cfg.s - 1]} • آية ${cfg.from}${auto() ? ' وما بعدها' : cfg.to !== cfg.from ? ' – ' + cfg.to : ''}`;

  /* ---------- mistake alert: short vibration + light beep ---------- */
  function warm() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) {} }
  function alertNow() {
    const t = Date.now(); if (t - lastAlert < 600) return; lastAlert = t;
    try { if (navigator.vibrate) navigator.vibrate([90, 50, 90]); } catch (e) {}
    try {
      warm(); const o = actx.createOscillator(), g = actx.createGain(), n = actx.currentTime;
      o.type = 'sine'; o.frequency.value = 1100;
      g.gain.setValueAtTime(0.0001, n); g.gain.exponentialRampToValueAtTime(0.12, n + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, n + 0.12);
      o.connect(g); g.connect(actx.destination); o.start(n); o.stop(n + 0.14);
    } catch (e) {}
  }
  function checkAlert() {
    let fresh = false;
    for (const id of rec.errors()) if (!alerted.has(id)) { alerted.add(id); fresh = true; }
    if (fresh) alertNow();
  }

  /* ---------- results of one or several segments ---------- */
  function combine(ss) {
    const t = { total: 0, read: 0, wrong: 0, omitted: 0, missing: 0, added: 0, segments: [] };
    ss.forEach(x => { for (const k of ['total', 'read', 'wrong', 'omitted', 'missing', 'added']) t[k] += x[k]; t.segments.push(...x.segments); });
    t.score = t.total ? Math.max(0, Math.min(100, Math.round(100 * t.read / (t.total + t.added)))) : 0;
    t.segments.sort((a, b) => a.s - b.s || a.from - b.from);
    return t;
  }

  function ui() {
    if (!$('#rcPanel')) return;
    const mic = $('#rcMic'), t = $('#rcTitle'), s = $('#rcSub'), dl = $('#rcDlBtn'), lv = $('#rcLvlBox');
    $('#rcChip').textContent = label();
    $('#rcMode').textContent = P().recTest ? 'اختبار حفظ' : 'تسميع';
    dl.hidden = phase !== 'needmodel'; lv.style.visibility = phase === 'listening' ? 'visible' : 'hidden';
    mic.disabled = !(phase === 'ready' || phase === 'listening');
    mic.innerHTML = phase === 'listening' ? STOP : MIC;
    mic.classList.toggle('on', phase === 'listening');
    mic.setAttribute('aria-label', phase === 'listening' ? 'إيقاف' : 'ابدأ التسميع');
    const txt = {
      idle: ['جارِ التجهيز…', ''],
      needmodel: ['نزّل نموذج التعرّف مرة واحدة', 'حجمه نحو 25 ميغابايت، ثم يعمل دون إنترنت. الصوت لا يغادر جهازك.'],
      loading: ['جارِ تجهيز النموذج…', `${Math.round(progress * 100)}٪`],
      ready: [P().recTest ? 'ابدأ الاختبار وأنت تتلو من حفظك' : 'جاهز. اضغط الميكروفون وابدأ التلاوة', finished && last ? `آخر نتيجة: ${last.score}٪` : ''],
      listening: ['أستمع إليك…', P().recTest ? 'النص مخفي حتى تنتهي' : ''],
      stopping: ['جارِ إنهاء المراجعة…', '']
    }[phase];
    t.textContent = txt[0]; s.textContent = txt[1];
    W.indicize($('#rcPanel'));
  }

  /* ---------- model ---------- */
  async function init() {
    if (initTried && phase !== 'idle') return;
    initTried = true;
    try { await eng.loadLib(); } catch (e) { phase = 'needmodel'; W.toast('تعذر تحميل محرك التسميع'); return ui(); }
    if (eng.ready) { phase = 'ready'; return ui(); }
    if (await eng.modelCached()) return loadModel();
    phase = 'needmodel'; ui();
  }
  async function loadModel() {
    phase = 'loading'; progress = 0; ui();
    try {
      await eng.load({ tier: P().recTier, onProgress: p => { progress = (p.stage === 'model' ? 0.9 * p.fraction : p.stage === 'reference' ? 0.9 + 0.05 * p.fraction : 0.95 + 0.05 * p.fraction); ui(); } });
      phase = 'ready';
    } catch (e) {
      phase = 'needmodel'; W.toast(navigator.onLine === false ? 'التنزيل يحتاج اتصالًا بالإنترنت (مرة واحدة)' : 'تعذر تجهيز النموذج');
      console.error(e);
    }
    ui();
  }

  /* ---------- run ---------- */
  function onGo() {                                   // runs inside the tap: the microphone must be opened here
    if (phase === 'listening') return stop();
    if (phase !== 'ready') return;
    let prepared; warm();
    try { prepared = eng.prepareMic(); } catch (e) { return W.toast(micMsg(e)); }
    start(prepared);
  }
  const micMsg = e => e && e.reason === 'denied' ? 'لم يُسمح باستخدام الميكروفون. فعّله من إعدادات التطبيق.' : e && e.reason === 'insecure-context' ? 'الميكروفون يحتاج اتصالًا آمنًا' : 'تعذر فتح الميكروفون';

  async function start(prepared, keep = false) {
    const p = passage();
    if (!keep) segs = [];
    alerted = new Set();
    rec = createRecitation({ passage: p, wordCount }); finished = false; last = null;
    phase = 'listening'; ui(); paint();
    try {
      run = await eng.start({ passage: p, prepared, onEvent, onLevel: db => { const i = $('#rcLvl'); if (i) i.style.width = Math.max(4, Math.min(100, (db + 60) * 2.2)) + '%'; } });
    } catch (e) {
      try { prepared && prepared.release && prepared.release(); } catch (x) {}
      phase = 'ready'; ui(); W.toast(micMsg(e));
    }
  }
  function onEvent(ev) {
    if (!rec) return;
    rec.push(ev);
    if (P().recAlert !== false) checkAlert();
    if (ev.k === 'pos' && ev.state === 'locked' && ev.at && (auto() || P().follow !== false)) followTo(ev.at.s, ev.at.a);
    if (auto() && rec.reachedEnd && !chaining) chain();
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); });
  }
  /** The surah was recited to its last word: carry straight on with the next surah (same recitation, no tap needed). */
  async function chain() {
    const done = rec, ps = done.passage;
    if (!ps || ps.s >= 114 || !run) return;
    chaining = true;
    try {
      const prepared = eng.prepareMic(), old = run; run = null;
      try { await old.stop(); } catch (e) { console.error(e); }
      segs.push(done); cfg.s = ps.s + 1; cfg.from = 1; cfg.custom = true;
      W.toast('السورة التالية: ' + SURAH_NAMES[cfg.s - 1]);
      await start(prepared, true);
    } catch (e) { console.error(e); phase = 'ready'; ui(); }
    chaining = false;
  }
  function followTo(s, a) {
    const i = idx(); if (!i) return;
    const id = ayahId(s, a), pa = i.ayahPage[id], pb = i.ayahLastPage[id];
    if (!c.visiblePages().some(p => p >= pa && p <= pb)) c.goPage(pa);
  }

  async function stop() {
    if (phase !== 'listening' || chaining) return;
    phase = 'stopping'; ui();
    try { await run.stop(); } catch (e) { console.error(e); }
    run = null; finish();
  }
  function finish() {
    finished = true; phase = 'ready';
    let recs = segs.concat(rec ? [rec] : []);
    if (auto()) recs = recs.filter(r => !r.passage || r.position);          // a segment nothing was recited in is dropped
    if (!recs.length) { finished = false; rec = null; segs = []; paint(); ui(); return W.toast('لم أسمع تلاوة'); }
    if (auto()) recs.forEach(r => r.trim());                                // only what was actually reached counts
    const test = P().recTest, opts = { countUnreached: test };
    const sums = recs.map(r => r.summary(opts)), sum = combine(sums);
    last = { ...sum, mode: test ? 'test' : 'recite', p: recs[recs.length - 1].passage, recs };
    const d = new Date(), pad = n => String(n).padStart(2, '0'), date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, rows = [];
    recs.forEach((r, i) => {
      const sm = sums[i], p = r.passage, sg = sm.segments[0];
      if (sm.total > 0 && (sg || p)) rows.push({ ts: Date.now() + i, date, mode: last.mode, s: p ? p.s : sg.s, from: p ? p.from : sg.from, to: p ? p.to : sg.to,
        score: sm.score, total: sm.total, read: sm.read, wrong: sm.wrong, omitted: sm.omitted + sm.missing, added: sm.added });
    });
    if (rows.length) { W.state().mushaf.sessions = mergeSessions(rows, W.state().mushaf.sessions); W.save(); }
    paint(); ui(); openResult();
  }

  /* ---------- marking the pages ---------- */
  function onRender() {
    spans = new Map();
    const host = $('#mzPages'); if (!host) return;
    host.querySelectorAll('.mw:not(.mk)').forEach(e => spans.set(e.dataset.id + ':' + e.dataset.w, e));
    paint();
  }
  function paint() {
    if (!spans.size && !$('#mzPages')) return;
    const badge = $('#mzPages'); if (badge) badge.dataset.rc = active ? '1' : '0';
    const want = new Map(), hidden = new Set();                 // word key -> classes it should have now
    const add = (k, cls) => { const a = want.get(k); if (a) a.push(cls); else want.set(k, [cls]); };
    const key = r => ayahId(r.s, r.a) + ':' + refToLayout(r.s, r.a, r.w);
    if (active) {
      const p = passage(), test = P().recTest, hide = P().recHide;
      const live = rec && (phase === 'listening' || phase === 'stopping' || finished);
      const V = live ? rec.view({ countUnreached: test && finished }) : null;
      const lay = new Map();                                    // layout word -> strongest status
      if (V) {
        const put = (ord, cls, rank) => { const k = key(fromOrd(ord)), o = lay.get(k); if (!o || rank > o.rank) lay.set(k, { cls, rank }); };
        V.status.forEach((st, ord) => put(ord, st === ST.READ ? 'rd-read' : st === ST.WRONG ? 'rd-wrong' : st === ST.OMIT ? 'rd-omit' : 'rd-miss', PRIO[st]));
        V.sus.forEach(ord => put(ord, 'rd-sus', 0.5));
      }
      const posA = rec && rec.position ? rec.position : null;
      if (test && !finished) {                                  // hide the text while the reader recites from memory (passage, or the whole page in free mode)
        spans.forEach((e, k) => {
          const s = +e.dataset.s, a = +e.dataset.a, w = +e.dataset.w;
          if (p && !(s === p.s && a >= p.from && a <= p.to)) return;
          if (hide === 'hint' && w === 1) return;
          if (hide === 'ayah' && posA && (s < posA.s || (s === posA.s && a < posA.a))) return;   // finished ayahs are shown again
          if (hide === 'word' && lay.has(k) && lay.get(k).cls === 'rd-read') return;             // each word appears as it is recited
          hidden.add(k); add(k, 'hid');
        });
      }
      if (V) {
        lay.forEach((v, k) => { if (spans.has(k) && !(hidden.has(k) && !finished)) add(k, v.cls); });
        V.added.forEach((n, ord) => { const k = key(fromOrd(ord)); if (spans.has(k)) add(k, 'rd-add'); });
        if (posA && !finished) { const k = key(posA); if (spans.has(k)) add(k, 'rd-cur'); }
      }
    }
    spans.forEach((e, k) => {                                   // touch only the words whose look changed
      const n = (want.get(k) || []).join(' '), o = e._rc || '';
      if (n === o) return;
      if (o) e.classList.remove(...o.split(' '));
      if (n) e.classList.add(...n.split(' '));
      e._rc = n;
    });
  }

  /* ---------- sheets ---------- */
  const seg = c.seg, sw = c.sw;
  function openPassageSheet() {
    const p = P(), au = auto();
    const hideNote = { all: 'يُخفى النص كله حتى تنتهي.', ayah: 'تظهر كل آية بعد أن تُنهيها.', hint: 'تظهر أول كلمة من كل آية.', word: 'تظهر كل كلمة عند نطقها صحيحة.' }[p.recHide] || '';
    c.sheet(`<h3 class="sh-title">المقطع والوضع</h3>
      <div class="mz-set"><span>الوضع</span>${seg([[0, 'تسميع (يظهر النص)'], [1, 'اختبار حفظ (يُخفى النص)']], p.recTest ? 1 : 0, 'rcmode')}</div>
      ${p.recTest ? `<div class="mz-set"><span>إخفاء النص</span>${seg([['all', 'الكل'], ['ayah', 'آية آية'], ['hint', 'تلميح'], ['word', 'كلمة كلمة']], p.recHide, 'rchide')}<small class="muted">${hideNote}</small></div>` : ''}
      <div class="mz-set row"><span>تلاوة حرة (أبدأ من أي موضع)</span>${sw(cfg.free, 'rcfree')}</div>
      ${cfg.free ? `<p class="sh-msg">${p.recTest ? 'اختبار حر: يُخفى ما في الصفحة، ويتعرّف التطبيق على موضعك تلقائيًا وينتقل معك بين الصفحات والسور.' : 'سيتعرّف التطبيق على موضعك تلقائيًا وتُعلَّم الكلمات التي تتلوها.'}</p>` : `
      <div class="mz-set row"><span>متابعة تلقائية (الصفحة ثم السورة التالية)</span>${sw(au, 'rcauto')}</div>
      <label class="mz-f">السورة<select data-rcinp="s">${SURAH_NAMES.map((n, i) => `<option value="${i + 1}" ${cfg.s === i + 1 ? 'selected' : ''}>${i + 1}. ${n}</option>`).join('')}</select></label>
      <div class="row2"><label>من آية<input type="number" inputmode="numeric" min="1" max="${AYAH_COUNTS[cfg.s - 1]}" value="${cfg.from}" data-rcinp="from"></label>
      ${au ? '' : `<label>إلى آية<input type="number" inputmode="numeric" min="1" max="${AYAH_COUNTS[cfg.s - 1]}" value="${cfg.to}" data-rcinp="to"></label>`}</div>
      <button class="btn wide" data-m="rcpage" style="margin-top:10px">ابدأ من الصفحة الحالية</button>`}
      <div class="mz-set row"><span>تنبيه عند الخطأ (اهتزاز وصوت خفيف)</span>${sw(p.recAlert !== false, 'rcalert')}</div>
      <div class="sh-actions" style="margin-top:12px"><button class="btn primary" data-m="rcdone">تم</button></div>`, 'rcpass');
  }
  function setFromPage() {
    const i = idx(); if (!i) return;
    const pg = c.visiblePages()[0], f = i.firstAyah(pg), r = i.ayahsOfSurahOnPage(pg, f.s);
    cfg.s = f.s; cfg.from = r.from; cfg.to = r.to;
  }

  function openResult() {
    const l = last; if (!l) return;
    const rows = (l.recs || []).flatMap(r => r.perAyah({ countUnreached: l.mode === 'test' })).filter(r => r.wrong || r.omitted || r.missing).slice(0, 8);
    const fixes = rows.map(r => `<div class="rc-row"><span><b>${esc(SURAH_NAMES[r.s - 1])} • آية ${r.a}</b><small>${[r.wrong ? `✕ خاطئة ${r.wrong}` : '', r.omitted ? `○ ناقصة ${r.omitted}` : '', r.missing ? `○ لم تُتلَ ${r.missing}` : ''].filter(Boolean).join(' • ')}</small></span><button class="btn sm" data-m="rcplay" data-s="${r.s}" data-a="${r.a}">استمع للصحيح</button></div>`).join('');
    c.sheet(`<h3 class="sh-title">${l.mode === 'test' ? 'نتيجة اختبار الحفظ' : 'نتيجة التسميع'}</h3>
      <div class="rc-score"><b>${l.score}٪</b><span>${l.read} كلمة صحيحة من ${l.total}</span></div>
      <div class="rc-chips"><span class="ok">✓ صحيحة ${l.read}</span><span class="bad">✕ خاطئة ${l.wrong}</span><span class="om">○ ناقصة ${l.omitted + l.missing}</span><span class="ad">＋ زائدة ${l.added}</span></div>
      ${fixes ? `<div class="rc-list">${fixes}</div>` : '<p class="sh-msg">لم تُرصد ملاحظات في هذا المقطع.</p>'}
      <p class="rc-note">${NOTE}</p>
      <div class="sh-actions">
        ${l.segments.length ? '<button class="btn primary" data-m="rclog">حفظ في سجل القراءة</button>' : ''}
        <button class="btn" data-m="rcretry">إعادة المحاولة</button>
        <button class="btn ghost" data-m="close">إغلاق</button>
      </div>`, 'rcresult');
  }

  function openLogSheet() {
    const l = last; if (!l || !l.segments.length) return;
    const st = W.state(), types = W.khatmaTypes();
    const segs = l.segments.map((g, i) => `<div class="rc-seg"><b>${esc(SURAH_NAMES[g.s - 1])}</b>
      <label>من<input type="number" inputmode="numeric" min="1" max="${AYAH_COUNTS[g.s - 1]}" value="${g.from}" data-rcinp="sf${i}"></label>
      <label>إلى<input type="number" inputmode="numeric" min="1" max="${AYAH_COUNTS[g.s - 1]}" value="${g.to}" data-rcinp="st${i}"></label></div>`).join('');
    c.sheet(`<h3 class="sh-title">حفظ في سجل القراءة</h3>
      <label class="mz-f">الاسم<input type="text" id="rcName" value="${esc(st.settings.name || '')}" placeholder="اسم القارئ"></label>
      <label class="mz-f">نوع الختمة<select id="rcType">${types.map(t => `<option value="${t.id}" ${t.id === (l.mode === 'test' ? 'review' : 'read') ? 'selected' : ''}>${t.name}</option>`).join('')}</select></label>
      ${segs}
      <div class="sh-actions" style="margin-top:12px"><button class="btn primary" data-m="rcsave">حفظ</button><button class="btn" data-m="rcedit">تعديل في نموذج التسجيل</button><button class="btn ghost" data-m="rcresultback">رجوع</button></div>`, 'rclog');
  }
  function readSegs() {
    return last.segments.map((g, i) => {
      const f = parseInt(($(`[data-rcinp=sf${i}]`) || {}).value, 10), t = parseInt(($(`[data-rcinp=st${i}]`) || {}).value, 10);
      return { s: g.s, from: f, to: t };
    });
  }

  /* ---------- events (called by reader.js for data-m="rc…") ---------- */
  function handle(m, t) {
    const v = t.dataset.v;
    switch (m) {
      case 'rcgo': onGo(); break;
      case 'rcdl': loadModel(); break;
      case 'rcpass': if (phase === 'listening') break; openPassageSheet(); break;
      case 'rcdone': W.closeSheet(); finished = false; rec = null; segs = []; paint(); ui(); break;
      case 'rcmode': P().recTest = v === '1'; W.save(); finished = false; rec = null; segs = []; openPassageSheet(); paint(); ui(); break;
      case 'rchide': P().recHide = v; W.save(); openPassageSheet(); paint(); break;
      case 'rcauto': P().recAuto = !auto(); W.save(); openPassageSheet(); ui(); paint(); break;
      case 'rcalert': P().recAlert = P().recAlert === false; W.save(); openPassageSheet(); break;
      case 'rcfree': cfg.free = !cfg.free; cfg.custom = true; openPassageSheet(); ui(); break;
      case 'rcpage': setFromPage(); cfg.custom = true; openPassageSheet(); ui(); paint(); break;
      case 'rcplay': W.closeSheet(); c.startPlay(+t.dataset.s, +t.dataset.a, +t.dataset.a); break;
      case 'rcretry': W.closeSheet(); finished = false; rec = null; segs = []; paint(); ui(); break;
      case 'rclog': openLogSheet(); break;
      case 'rcresultback': openResult(); break;
      case 'rcsave': {
        const segs = readSegs(), type = $('#rcType').value, reader = $('#rcName').value.trim();
        if (!reader) return W.toast('اكتب اسمك');
        for (const g of segs) if (!(g.from >= 1 && g.to >= g.from && g.to <= AYAH_COUNTS[g.s - 1])) return W.toast('تحقق من أرقام الآيات');
        const fresh = W.addEntries(segs.map(g => ({ surah: g.s, from: g.from, to: g.to, type, reader, note: last.mode === 'test' ? 'اختبار حفظ' : 'تسميع' })));
        W.closeSheet(); W.toast(`تم الحفظ ✓  +${fresh} آية جديدة`); break;
      }
      case 'rcedit': {
        const g = readSegs()[0]; W.closeSheet();
        W.setLogPrefill({ surah: g.s, from: g.from, to: g.to, type: last.mode === 'test' ? 'review' : 'read' }); W.go('log'); break;
      }
      default: break;
    }
  }
  function onChange(e) {
    const t = e.target, k = t.dataset && t.dataset.rcinp; if (!k) return;
    if (k === 's') { cfg.s = +t.value; cfg.from = 1; cfg.to = Math.min(AYAH_COUNTS[cfg.s - 1], 7); cfg.custom = true; openPassageSheet(); }
    else if (k === 'from' || k === 'to') {
      const n = AYAH_COUNTS[cfg.s - 1], x = Math.min(n, Math.max(1, parseInt(t.value, 10) || 1));
      cfg[k] = x; if (cfg.to < cfg.from) { if (k === 'from') cfg.to = cfg.from; else cfg.from = cfg.to; }
      cfg.custom = true; openPassageSheet();
    }
    ui(); paint();
  }
  document.addEventListener('change', onChange);

  return {
    panelHTML, handle, onRender, paint, ui,
    get phase() { return phase; },
    get engine() { return eng; },
    /** Called when the Recite tab is shown / hidden. */
    setActive(on) {
      active = on;
      if (on) {
        if (!cfg.custom) setFromPage();
        if (phase === 'idle' || phase === 'needmodel') { phase = 'idle'; initTried = false; init(); }
        ui();
      }
      paint();
    },
    /** Test hook: runs a recitation by pushing samples instead of using the microphone. */
    async debugRun(samples16k, { passageOverride } = {}) {
      if (phase !== 'ready') throw new Error('engine not ready: ' + phase);
      const p = passageOverride !== undefined ? passageOverride : passage();
      segs = []; alerted = new Set(); rec = createRecitation({ passage: p, wordCount }); finished = false; last = null; phase = 'listening'; ui(); paint();
      run = await eng.start({ passage: p, prepared: null, onEvent });
      await run.feed(samples16k, 16000); await run.feed(new Float32Array(48000), 16000);
      await stop();
      return last;
    },
    get state() { return { phase, cfg, finished, last }; }
  };
}
