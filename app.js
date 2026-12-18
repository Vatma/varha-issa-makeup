// =====================================================================
//  Varha Issa Makeup — منطق الصفحة العامة
// =====================================================================
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const TZ = 'Africa/Nouakchott';
const COUNTRY_CODE = '222';
const CURRENCY = 'أوقية';
const CITY = 'نواكشوط';
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DEFAULTS = {
  shop_name: 'Varha Issa Makeup', whatsapp_phone: '',
  work_start: '10:00', work_end: '20:00', slot_minutes: 60, days_off: [5],
  home_service_enabled: false, home_service_fee: '', home_service_areas: '',
};

const configured = !SUPABASE_URL.includes('YOUR-') && !SUPABASE_ANON_KEY.includes('YOUR-');
const sb = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } }) : null;

let settings = { ...DEFAULTS };
let videos = [];
let currentVideo = null;

const $ = (s, el = document) => el.querySelector(s);
const el = (tag, attrs = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...children.filter((c) => c != null));
  return n;
};

// ---------- أدوات التاريخ والوقت ----------
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const nowMinutes = () => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  return Number(p.find((x) => x.type === 'hour').value) % 24 * 60 + Number(p.find((x) => x.type === 'minute').value);
};
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const fmtTime = (min) => {
  const h = Math.floor(min / 60), m = min % 60;
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
};
const addDays = (dateStr, n) => {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dow = (dateStr) => new Date(`${dateStr}T12:00:00Z`).getUTCDay();
const fmtDate = (dateStr) => new Date(`${dateStr}T12:00:00Z`).toLocaleDateString('ar-u-nu-latn', {
  timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
});
const isDayOff = (dateStr) => (settings.days_off || []).includes(dow(dateStr));

// ---------- أدوات عامة ----------
const digits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
const waNumber = (phone) => {
  let d = digits(phone).replace(/^00/, '');
  if (d && d.length <= 8) d = COUNTRY_CODE + d;
  return d;
};
const waLink = (text, phone = settings.whatsapp_phone) => {
  const n = waNumber(phone);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
};
const priceText = (p) => {
  if (!p) return '';
  return /^[\d\s.,٠-٩]+$/.test(p.trim()) ? `${p.trim()} ${CURRENCY}` : p;
};
const publicUrl = (bucket, path) => (path && sb ? sb.storage.from(bucket).getPublicUrl(path).data.publicUrl : '');
const videoLink = (id) => `${location.origin}${location.pathname}#video-${id}`;

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

// =====================================================================
//  تحميل البيانات
// =====================================================================
async function loadSettings() {
  const { data, error } = await sb.from('settings').select('*').eq('id', 1).maybeSingle();
  if (!error && data) settings = { ...DEFAULTS, ...data };
}

async function loadVideos() {
  const { data, error } = await sb.from('videos')
    .select('id,title,price,video_path,cover_path,created_at')
    .order('created_at', { ascending: false });
  if (error) throw error;
  videos = data || [];
}

function renderInfo() {
  const off = (settings.days_off || []).map((d) => DAYS[d]).join('، ');
  const items = [
    ['📍', CITY],
    ['🕙', `${fmtTime(toMin(settings.work_start))} – ${fmtTime(toMin(settings.work_end))}`],
  ];
  if (off) items.push(['🌙', `الإجازة: ${off}`]);
  if (settings.home_service_enabled) items.push(['🚗', 'خدمة التنقل للمنزل متاحة']);
  $('#infoList').replaceChildren(...items.map(([i, t]) => el('li', {}, `${i} `, el('b', {}, t))));

  const hasWa = !!waNumber(settings.whatsapp_phone);
  const fw = $('#footerWa');
  fw.hidden = !hasWa;
  if (hasWa) { fw.href = waLink('السلام عليكم'); fw.target = '_blank'; fw.rel = 'noopener'; }
}

const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';

function renderVideos() {
  const list = $('#videoList');
  if (!videos.length) {
    list.replaceChildren(el('p', { class: 'empty' }, 'لا توجد فيديوهات بعد. عودي قريباً 🌸'));
    return;
  }
  const hasWa = !!waNumber(settings.whatsapp_phone);
  list.replaceChildren(...videos.map((v) => {
    const cover = publicUrl('covers', v.cover_path);
    const media = el('div', { class: 'media' },
      cover
        ? el('img', { src: cover, alt: v.title, loading: 'lazy', decoding: 'async' })
        : el('div', { class: 'no-cover', dir: 'ltr' }, 'Varha Issa'),
      el('span', { class: 'media-tag' }, 'فيديو'),
    );
    const play = el('button', { class: 'play-btn', type: 'button', 'aria-label': `تشغيل: ${v.title}` });
    play.innerHTML = PLAY_ICON;
    play.addEventListener('click', () => playVideo(media, v, cover));
    media.append(play);

    const actions = el('div', { class: 'card-actions' },
      el('button', { class: 'btn btn-primary', type: 'button', onclick: () => openBooking(v) }, 'احجزي الآن'),
      hasWa
        ? el('button', { class: 'btn btn-wa', type: 'button', onclick: () => openBooking(v) }, 'احجزي عبر واتساب')
        : null,
      el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => shareVideo(v), style: hasWa ? null : 'grid-column: 1 / -1' }, 'شاركي'),
    );

    return el('article', { class: 'card', id: `video-${v.id}` },
      media,
      el('div', { class: 'card-body' },
        el('h3', { class: 'card-title' }, v.title),
        v.price ? el('p', { class: 'price' }, priceText(v.price)) : null,
        actions,
      ),
    );
  }));
}

// لا يُحمّل الفيديو إلا عند الضغط (توفير البيانات)
function playVideo(media, v, cover) {
  const video = el('video', {
    src: publicUrl('videos', v.video_path), poster: cover || null,
    controls: true, autoplay: true, playsinline: true, preload: 'auto',
  });
  media.replaceChildren(video);
  video.play().catch(() => {});
}
// تشغيل فيديو واحد فقط في نفس الوقت
document.addEventListener('play', (e) => {
  document.querySelectorAll('video').forEach((v) => { if (v !== e.target) v.pause(); });
}, true);

async function shareVideo(v) {
  const url = videoLink(v.id);
  const text = `شاهدي "${v.title}" من Varha Issa Makeup 💄`;
  if (navigator.share) {
    try { await navigator.share({ title: v.title, text, url }); return; }
    catch (err) { if (err.name === 'AbortError') return; }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`, '_blank', 'noopener');
}

function focusHash() {
  const m = location.hash.match(/^#video-(\d+)$/);
  if (!m) return;
  const card = document.getElementById(`video-${m[1]}`);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  card.classList.remove('highlight');
  void card.offsetWidth;
  card.classList.add('highlight');
  setTimeout(() => card.classList.remove('highlight'), 4000);
}
window.addEventListener('hashchange', focusHash);

// =====================================================================
//  نافذة الحجز
// =====================================================================
const dialog = $('#bookingDialog');
const form = $('#bookingForm');
const submitBtn = $('#submitBtn');
let slotsRequest = 0;

function openBooking(video = null) {
  if (!sb) { toast('الموقع غير مربوط بقاعدة البيانات بعد', true); return; }
  currentVideo = video;
  form.reset();
  form.hidden = false;
  $('#bookingDone').hidden = true;
  $('#formError').textContent = '';
  $('#dateHint').textContent = '';
  form.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
  $('#serviceLabel').textContent = video ? `💄 ${video.title}${video.price ? ` — ${priceText(video.price)}` : ''}` : '💄 موعد مكياج';

  const today = todayStr();
  form.date.min = today;
  form.date.max = addDays(today, 90);

  // خدمة التنقل
  const home = settings.home_service_enabled;
  $('#homeBox').hidden = !home;
  $('#addressField').hidden = true;
  if (home) {
    const parts = [];
    if (settings.home_service_fee) parts.push(`الرسوم: ${priceText(settings.home_service_fee)}`);
    if (settings.home_service_areas) parts.push(`المناطق: ${settings.home_service_areas}`);
    $('#homeInfo').textContent = parts.join(' · ');
  }

  renderDayChips();
  $('#slots').replaceChildren(el('p', { class: 'muted' }, 'اختاري التاريخ أولاً'));
  dialog.showModal();
}

function renderDayChips() {
  const chips = [];
  let d = todayStr();
  const lastToday = toMin(settings.work_end) - settings.slot_minutes;
  for (let i = 0; chips.length < 7 && i < 30; i++, d = addDays(d, 1)) {
    if (isDayOff(d)) continue;
    if (i === 0 && nowMinutes() >= lastToday) continue;
    const date = new Date(`${d}T12:00:00Z`);
    const label = i === 0 ? 'اليوم' : i === 1 ? 'غداً' : DAYS[date.getUTCDay()];
    const day = d;
    chips.push(el('button', {
      type: 'button', class: 'day-chip', 'aria-pressed': 'false', 'data-date': day,
      onclick: () => { form.date.value = day; onDateChange(); },
    }, el('small', {}, label), el('b', {}, String(date.getUTCDate()))));
  }
  $('#dayChips').replaceChildren(...chips);
}

function onDateChange() {
  const date = form.date.value;
  document.querySelectorAll('.day-chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.date === date)));
  const hint = $('#dateHint');
  if (!date) return;
  hint.textContent = '';
  form.date.removeAttribute('aria-invalid');
  if (date < todayStr()) {
    hint.textContent = 'لا يمكن اختيار تاريخ ماضٍ';
  } else if (date > form.date.max) {
    hint.textContent = 'يمكن الحجز خلال 90 يوماً فقط';
  } else if (isDayOff(date)) {
    hint.textContent = `يوم ${DAYS[dow(date)]} إجازة، اختاري يوماً آخر`;
  }
  if (hint.textContent) {
    form.date.setAttribute('aria-invalid', 'true');
    form.date.value = '';
    $('#slots').replaceChildren(el('p', { class: 'muted' }, 'اختاري التاريخ أولاً'));
    return;
  }
  loadSlots(date);
}

async function loadSlots(date) {
  const box = $('#slots');
  const req = ++slotsRequest;
  box.replaceChildren(el('p', { class: 'muted' }, 'جاري تحميل الأوقات المتاحة...'));

  const { data, error } = await sb.rpc('taken_slots', { d: date });
  if (req !== slotsRequest) return; // تجاهل الردود القديمة
  if (error) {
    box.replaceChildren(el('p', { class: 'muted' }, 'تعذر تحميل الأوقات، حاولي مجدداً'));
    return;
  }
  const taken = new Set((data || []).map((r) => hhmm(toMin(typeof r === 'string' ? r : r.taken_slots))));
  const start = toMin(settings.work_start);
  const end = toMin(settings.work_end);
  const step = Number(settings.slot_minutes) || 60;
  const isToday = date === todayStr();
  const now = nowMinutes();

  const slots = [];
  for (let m = start; m + step <= end; m += step) {
    const t = hhmm(m);
    const disabled = taken.has(t) || (isToday && m <= now);
    slots.push(el('label', { class: 'slot', title: taken.has(t) ? 'محجوز' : null },
      el('input', { type: 'radio', name: 'time', value: t, disabled, required: true }),
      el('span', {}, fmtTime(m)),
    ));
  }
  const available = slots.some((s) => !s.querySelector('input').disabled);
  if (!available) slots.push(el('p', { class: 'muted' }, 'لا توجد أوقات متاحة في هذا اليوم، اختاري يوماً آخر'));
  box.replaceChildren(...slots);
}

form.date.addEventListener('change', onDateChange);
form.atHome.addEventListener('change', () => {
  $('#addressField').hidden = !form.atHome.checked;
  if (form.atHome.checked) form.address.focus();
});
form.phone.addEventListener('input', () => {
  const d = digits(form.phone.value);
  if (d !== form.phone.value) form.phone.value = d;
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog || e.target.closest('[data-close]')) dialog.close();
});

function validate() {
  const errors = [];
  const mark = (input, bad) => (bad ? input.setAttribute('aria-invalid', 'true') : input.removeAttribute('aria-invalid'));
  const name = form.name.value.trim();
  let phone = digits(form.phone.value);
  if (phone.startsWith('00' + COUNTRY_CODE)) phone = phone.slice(5);
  else if (phone.startsWith(COUNTRY_CODE) && phone.length > 8) phone = phone.slice(3);

  mark(form.name, name.length < 2);
  if (name.length < 2) errors.push('اكتبي الاسم');
  const phoneBad = !/^\d{8,15}$/.test(phone);
  mark(form.phone, phoneBad);
  if (phoneBad) errors.push('رقم الهاتف غير صحيح (8 أرقام على الأقل)');
  if (!form.date.value) errors.push('اختاري التاريخ');
  const time = form.querySelector('input[name="time"]:checked')?.value;
  if (form.date.value && !time) errors.push('اختاري الوقت');
  const atHome = settings.home_service_enabled && form.atHome.checked;
  const address = form.address.value.trim();
  if (atHome) {
    mark(form.address, address.length < 3);
    if (address.length < 3) errors.push('اكتبي العنوان');
  }
  return { errors, name, phone, time, atHome, address, notes: form.notes ? form.notes.value.trim() : '' };
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (submitBtn.disabled) return; // منع الإرسال المزدوج
  const v = validate();
  $('#formError').textContent = v.errors.join(' · ');
  if (v.errors.length) return;

  const serviceTitle = currentVideo?.title || 'موعد مكياج';
  const booking = {
    customer_name: v.name,
    customer_phone: v.phone,
    video_id: currentVideo?.id ?? null,
    service_title: serviceTitle,
    booking_date: form.date.value,
    booking_time: v.time,
    at_home: v.atHome,
    address: v.atHome ? v.address : null,
    notes: v.notes || null,
  };

  submitBtn.disabled = true;
  const label = submitBtn.textContent;
  submitBtn.textContent = 'جاري الإرسال...';
  submitBtn.classList.add('spin');

  try {
    const { error } = await sb.from('bookings').insert(booking);
    if (error) {
      if (error.code === '23505') {
        $('#formError').textContent = 'عذراً، هذا الموعد حُجز للتو. اختاري وقتاً آخر.';
        loadSlots(booking.booking_date);
      } else {
        $('#formError').textContent = error.message?.match(/[\u0600-\u06FF]/) ? error.message : 'تعذر إرسال الحجز، تحققي من الاتصال وحاولي مجدداً.';
      }
      return;
    }
    showDone(booking);
  } catch {
    $('#formError').textContent = 'تعذر الاتصال، حاولي مجدداً.';
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = label;
    submitBtn.classList.remove('spin');
  }
});

function showDone(b) {
  const day = DAYS[dow(b.booking_date)];
  const date = new Date(`${b.booking_date}T12:00:00Z`).toLocaleDateString('ar-u-nu-latn', {
    timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric',
  });
  const time = fmtTime(toMin(b.booking_time));
  const phone = `+${COUNTRY_CODE} ${b.customer_phone}`;
  const place = b.at_home ? `في المنزل 🚗 — ${b.address}` : `في الصالون (${CITY})`;

  // الرسالة: الاسم، الهاتف، اليوم، الوقت أولاً
  const msg = [
    'السلام عليكم 🌸',
    'حجز جديد من الموقع:',
    '',
    `👤 الاسم: ${b.customer_name}`,
    `📞 رقم الهاتف: ${phone}`,
    `📅 اليوم: ${day} ${date}`,
    `⏰ الوقت: ${time}`,
    '',
    `💄 الخدمة: ${b.service_title}`,
    `📍 المكان: ${place}`,
    b.notes ? `📝 ملاحظات: ${b.notes}` : null,
  ].filter((x) => x != null).join('\n');

  // ملخص الحجز على الشاشة
  const rows = [['الاسم', b.customer_name], ['الهاتف', phone], ['اليوم', `${day} ${date}`], ['الوقت', time]];
  $('#doneSummary').replaceChildren(...rows.flatMap(([k, v]) => [
    el('dt', {}, k), el('dd', k === 'الهاتف' ? { dir: 'ltr', style: 'text-align:right' } : {}, v),
  ]));

  form.hidden = true;
  $('#bookingDone').hidden = false;
  const hasWa = !!waNumber(settings.whatsapp_phone);
  const btn = $('#doneWa');
  btn.hidden = !hasWa;
  if (hasWa) {
    btn.href = waLink(msg);
    // فتح واتساب تلقائياً؛ إن منع المتصفح النافذة نفتحه في نفس الصفحة
    const w = window.open(btn.href, '_blank');
    if (!w) location.href = btn.href;
  }
}

// =====================================================================
//  البدء
// =====================================================================
function bindGeneralBooking(a) {
  a.addEventListener('click', (e) => { e.preventDefault(); openBooking(null); });
}
bindGeneralBooking($('#headerBook'));

async function init() {
  renderInfo();
  if (!sb) {
    const n = $('#notice');
    n.hidden = false;
    n.textContent = 'الموقع جاهز! لربطه بقاعدة البيانات عدّلي ملف config.js (راجعي README.md).';
    $('#videoList').replaceChildren();
    return;
  }
  try {
    await Promise.all([loadSettings(), loadVideos()]);
    renderInfo();
    renderVideos();
    focusHash();
  } catch (err) {
    console.error(err);
    $('#videoList').replaceChildren(el('p', { class: 'empty' }, 'تعذر تحميل الفيديوهات. تحققي من الاتصال وأعيدي المحاولة.'));
  }
}

init();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
