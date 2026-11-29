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
  const cfg = { free: false, s: 1, from: 1, to: 7, custom: false };
  const P = () => c.prefs();
  const idx = () => c.idx();
  let wc = null;
  const wordCount = (s, a) => (wc || (wc = refWordCount(idx().layoutWordCount)))(s, a);
  const passage = () => (cfg.free && !P().recTest ? null : { s: cfg.s, from: cfg.from, to: cfg.to });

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
  const label = () => { const p = passage(); return p ? `سورة ${SURAH_NAMES[p.s - 1]} • آية ${p.from}${p.to !== p.from ? ' – ' + p.to : ''}` : 'تلاوة حرة (أي موضع)'; };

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
    let prepared;
    try { prepared = eng.prepareMic(); } catch (e) { return W.toast(micMsg(e)); }
    start(prepared);
  }
  const micMsg = e => e && e.reason === 'denied' ? 'لم يُسمح باستخدام الميكروفون. فعّله من إعدادات التطبيق.' : e && e.reason === 'insecure-context' ? 'الميكروفون يحتاج اتصالًا آمنًا' : 'تعذر فتح الميكروفون';

  async function start(prepared) {
    const p = passage();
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
    if (ev.k === 'pos' && ev.state === 'locked' && ev.at && P().follow !== false) followTo(ev.at.s, ev.at.a);
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); });
  }
  function followTo(s, a) {
    const i = idx(); if (!i) return;
    const id = ayahId(s, a), pa = i.ayahPage[id], pb = i.ayahLastPage[id];
    if (!c.visiblePages().some(p => p >= pa && p <= pb)) c.goPage(pa);
  }

  async function stop() {
    if (phase !== 'listening') return;
    phase = 'stopping'; ui();
    try { await run.stop(); } catch (e) { console.error(e); }
    run = null; finish();
  }
  function finish() {
    finished = true; phase = 'ready';
    const sum = rec.summary({ countUnreached: P().recTest });
    const p = passage();
    const seg = sum.segments[0];
    last = { ...sum, mode: P().recTest ? 'test' : 'recite', p };
    if (sum.total > 0 && (seg || p)) {
      const a0 = p ? p.from : seg.from, a1 = p ? p.to : seg.to, s0 = p ? p.s : seg.s;
      const d = new Date(), pad = n => String(n).padStart(2, '0');
      W.state().mushaf.sessions = mergeSessions([{ ts: Date.now(), date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, mode: last.mode, s: s0, from: a0, to: a1,
        score: sum.score, total: sum.total, read: sum.read, wrong: sum.wrong, omitted: sum.omitted + sum.missing, added: sum.added }], W.state().mushaf.sessions);
      W.save();
    }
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
    spans.forEach(e => e.classList.remove(...CLS));
    const badge = $('#mzPages'); if (badge) badge.dataset.rc = active ? '1' : '0';
    if (!active) return;
    const p = passage(), test = P().recTest;
    const inP = (s, a) => p && s === p.s && a >= p.from && a <= p.to;
    const posA = rec && rec.position ? rec.position : null;
    if (test && !finished && p) {                               // hide the passage while the reader recites from memory
      const hide = P().recHide;
      spans.forEach(e => {
        const s = +e.dataset.s, a = +e.dataset.a, w = +e.dataset.w;
        if (!inP(s, a)) return;
        if (hide === 'hint' && w === 1) return;
        if (hide === 'ayah' && posA && s === posA.s && a < posA.a) return;     // finished ayahs are shown again
        e.classList.add('hid');
      });
    }
    if (!rec || !(phase === 'listening' || phase === 'stopping' || finished)) return;
    const { status, sus, added } = rec.view({ countUnreached: test && finished });
    const lay = new Map();                                      // layout word -> strongest status
    const put = (ord, cls, rank) => { const r = fromOrd(ord), k = ayahId(r.s, r.a) + ':' + refToLayout(r.s, r.a, r.w), o = lay.get(k); if (!o || rank > o.rank) lay.set(k, { cls, rank }); };
    status.forEach((st, ord) => put(ord, st === ST.READ ? 'rd-read' : st === ST.WRONG ? 'rd-wrong' : st === ST.OMIT ? 'rd-omit' : 'rd-miss', PRIO[st]));
    sus.forEach(ord => put(ord, 'rd-sus', 0.5));
    lay.forEach((v, k) => { const e = spans.get(k); if (e && !(e.classList.contains('hid') && !finished)) e.classList.add(v.cls); });
    added.forEach((n, ord) => { const r = fromOrd(ord), e = spans.get(ayahId(r.s, r.a) + ':' + refToLayout(r.s, r.a, r.w)); if (e) e.classList.add('rd-add'); });
    if (posA && !finished) { const e = spans.get(ayahId(posA.s, posA.a) + ':' + refToLayout(posA.s, posA.a, posA.w)); if (e) e.classList.add('rd-cur'); }
  }

  /* ---------- sheets ---------- */
  const seg = c.seg, sw = c.sw;
  function openPassageSheet() {
    const p = P();
    c.sheet(`<h3 class="sh-title">المقطع والوضع</h3>
      <div class="mz-set"><span>الوضع</span>${seg([[0, 'تسميع (يظهر النص)'], [1, 'اختبار حفظ (يُخفى النص)']], p.recTest ? 1 : 0, 'rcmode')}</div>
      ${p.recTest ? `<div class="mz-set"><span>إخفاء النص</span>${seg([['all', 'المقطع كله'], ['ayah', 'آية آية'], ['hint', 'تلميح أول كلمة']], p.recHide, 'rchide')}</div>` : `<div class="mz-set row"><span>تلاوة حرة (أبدأ من أي موضع)</span>${sw(cfg.free, 'rcfree')}</div>`}
      ${cfg.free && !p.recTest ? '<p class="sh-msg">سيتعرّف التطبيق على موضعك تلقائيًا وتُعلَّم الكلمات التي تتلوها.</p>' : `
      <label class="mz-f">السورة<select data-rcinp="s">${SURAH_NAMES.map((n, i) => `<option value="${i + 1}" ${cfg.s === i + 1 ? 'selected' : ''}>${i + 1}. ${n}</option>`).join('')}</select></label>
      <div class="row2"><label>من آية<input type="number" inputmode="numeric" min="1" max="${AYAH_COUNTS[cfg.s - 1]}" value="${cfg.from}" data-rcinp="from"></label>
      <label>إلى آية<input type="number" inputmode="numeric" min="1" max="${AYAH_COUNTS[cfg.s - 1]}" value="${cfg.to}" data-rcinp="to"></label></div>
      <button class="btn wide" data-m="rcpage" style="margin-top:10px">مقطع الصفحة الحالية</button>`}
      <div class="sh-actions" style="margin-top:12px"><button class="btn primary" data-m="rcdone">تم</button></div>`, 'rcpass');
  }
  function setFromPage() {
    const i = idx(); if (!i) return;
    const pg = c.visiblePages()[0], f = i.firstAyah(pg), r = i.ayahsOfSurahOnPage(pg, f.s);
    cfg.s = f.s; cfg.from = r.from; cfg.to = r.to;
  }

  function openResult() {
    const l = last; if (!l) return;
    const rows = (rec ? rec.perAyah({ countUnreached: l.mode === 'test' }) : []).filter(r => r.wrong || r.omitted || r.missing).slice(0, 8);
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
      case 'rcdone': W.closeSheet(); finished = false; rec = null; paint(); ui(); break;
      case 'rcmode': P().recTest = v === '1'; if (P().recTest) cfg.free = false; W.save(); finished = false; rec = null; openPassageSheet(); paint(); ui(); break;
      case 'rchide': P().recHide = v; W.save(); openPassageSheet(); paint(); break;
      case 'rcfree': cfg.free = !cfg.free; cfg.custom = true; openPassageSheet(); ui(); break;
      case 'rcpage': setFromPage(); cfg.custom = true; openPassageSheet(); ui(); paint(); break;
      case 'rcplay': W.closeSheet(); c.startPlay(+t.dataset.s, +t.dataset.a, +t.dataset.a); break;
      case 'rcretry': W.closeSheet(); finished = false; rec = null; paint(); ui(); break;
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
      rec = createRecitation({ passage: p, wordCount }); finished = false; last = null; phase = 'listening'; ui(); paint();
      run = await eng.start({ passage: p, prepared: null, onEvent });
      await run.feed(samples16k, 16000); await run.feed(new Float32Array(48000), 16000);
      await stop();
      return last;
    },
    get state() { return { phase, cfg, finished, last }; }
  };
}
