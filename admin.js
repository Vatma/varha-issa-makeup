// =====================================================================
//  Varha Issa Makeup — لوحة الإدارة
// =====================================================================
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const TZ = 'Africa/Nouakchott';
const COUNTRY_CODE = '222';
const CURRENCY = 'أوقية';
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const STATUS_CLASS = { 'جديد': 'status-new', 'مؤكد': 'status-ok', 'ملغي': 'status-cancel' };

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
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

let settings = null;
let bookings = [];
let videos = [];

// ---------- أدوات ----------
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const fmtTime = (t) => { const m = toMin(t), h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`; };
const fmtDate = (s) => new Date(`${s}T12:00:00Z`).toLocaleDateString('ar-u-nu-latn', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const digits = (s) => String(s || '').replace(/\D/g, '');
const waNumber = (p) => { let d = digits(p).replace(/^00/, ''); if (d && d.length <= 8) d = COUNTRY_CODE + d; return d; };
const waLink = (phone, text) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;
const priceText = (p) => (p && /^[\d\s.,]+$/.test(p.trim()) ? `${p.trim()} ${CURRENCY}` : p || '');
const publicUrl = (bucket, path) => (path ? sb.storage.from(bucket).getPublicUrl(path).data.publicUrl : '');

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}
async function busy(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
}

// =====================================================================
//  تسجيل الدخول
// =====================================================================
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const btn = f.querySelector('button');
  $('#loginError').textContent = '';
  await busy(btn, async () => {
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    if (!error) return;
    const msg = String(error.code || error.message || '').toLowerCase();
    $('#loginError').textContent = msg.includes('not_confirmed') || msg.includes('not confirmed')
      ? 'البريد لم يُؤكَّد بعد. افتحي رسالة التأكيد أو فعّلي الحساب من Supabase.'
      : msg.includes('fetch') || msg.includes('network')
        ? 'تعذر الاتصال، تحققي من الإنترنت وحاولي مجدداً.'
        : 'البريد أو كلمة المرور غير صحيحة';
  });
});
$('#logoutBtn').addEventListener('click', () => sb.auth.signOut());

let started = false;
sb.auth.onAuthStateChange((_event, session) => {
  $('#loginView').hidden = !!session;
  $('#appView').hidden = !session;
  if (session && !started) { started = true; start(); }
  if (!session) started = false;
});

async function start() {
  await loadSettings();
  await Promise.all([loadBookings(), loadVideos()]);
}

// =====================================================================
//  التبويبات
// =====================================================================
document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== `tab-${tab.dataset.tab}`; });
}));

// =====================================================================
//  الحجوزات
// =====================================================================
async function loadBookings() {
  const { data, error } = await sb.from('bookings').select('*')
    .order('booking_date', { ascending: true }).order('booking_time', { ascending: true });
  if (error) { toast('تعذر تحميل الحجوزات', true); return; }
  bookings = data || [];
  renderBookings();
}

function renderBookings() {
  const filter = $('#bookingFilter').value;
  const today = todayStr();
  const tomorrow = addDays(today, 1);

  const newCount = bookings.filter((b) => b.status === 'جديد' && b.booking_date >= today).length;
  $('#newCount').hidden = !newCount;
  $('#newCount').textContent = newCount;

  // تذكيرات الغد
  const due = bookings.filter((b) => b.booking_date === tomorrow && b.status !== 'ملغي' && !b.reminded);
  $('#reminders').replaceChildren(...(due.length ? [el('div', { class: 'notice' },
    `🔔 لديكِ ${due.length} موعد غداً لم تُرسلي له تذكيراً بعد. استخدمي زر "تذكير" في كل حجز.`)] : []));

  let list = bookings;
  if (filter === 'upcoming') list = bookings.filter((b) => b.booking_date >= today && b.status !== 'ملغي');
  else if (filter === 'today') list = bookings.filter((b) => b.booking_date === today);
  else if (filter === 'new') list = bookings.filter((b) => b.status === 'جديد');
  else if (filter === 'past') list = bookings.filter((b) => b.booking_date < today).reverse();

  const box = $('#bookingList');
  if (!list.length) { box.replaceChildren(el('p', { class: 'empty' }, 'لا توجد حجوزات هنا')); return; }

  const nodes = [];
  let lastDate = null;
  for (const b of list) {
    if (b.booking_date !== lastDate) {
      lastDate = b.booking_date;
      const tag = b.booking_date === today ? ' (اليوم)' : b.booking_date === tomorrow ? ' (غداً)' : '';
      nodes.push(el('h3', { class: 'group-title' }, `📅 ${fmtDate(b.booking_date)}${tag}`));
    }
    nodes.push(bookingItem(b));
  }
  box.replaceChildren(...nodes);
}

function bookingItem(b) {
  const place = b.at_home ? `في المنزل — ${b.address || ''}` : 'في الصالون';
  const confirmMsg = `مرحباً ${b.customer_name} 🌸\nتم تأكيد موعدك لـ "${b.service_title}" يوم ${fmtDate(b.booking_date)} الساعة ${fmtTime(b.booking_time)}.\nVarha Issa Makeup`;
  const remindMsg = `مرحباً ${b.customer_name} 🌸\nتذكير بموعدك غداً ${fmtDate(b.booking_date)} الساعة ${fmtTime(b.booking_time)} لـ "${b.service_title}".\nبانتظارك 💄 — Varha Issa Makeup`;

  const actions = [];
  if (b.status !== 'مؤكد') actions.push(el('button', { class: 'btn btn-small btn-primary', onclick: (e) => setStatus(e.currentTarget, b, 'مؤكد', confirmMsg) }, 'تأكيد'));
  if (b.status !== 'ملغي') actions.push(el('button', { class: 'btn btn-small btn-ghost', onclick: (e) => setStatus(e.currentTarget, b, 'ملغي') }, 'إلغاء'));
  actions.push(el('a', { class: 'btn btn-small btn-wa', href: waLink(b.customer_phone, `مرحباً ${b.customer_name} 🌸`), target: '_blank', rel: 'noopener' }, 'واتساب'));
  if (b.status !== 'ملغي') {
    actions.push(el('button', {
      class: `btn btn-small ${b.reminded ? 'btn-ghost' : 'btn-gold'}`,
      onclick: (e) => remind(e.currentTarget, b, remindMsg),
    }, b.reminded ? '✓ ذُكّرت' : '🔔 تذكير'));
  }
  actions.push(el('button', { class: 'btn btn-small btn-danger', onclick: (e) => removeBooking(e.currentTarget, b) }, 'حذف'));

  return el('article', { class: `item${b.status === 'ملغي' ? ' is-cancel' : ''}` },
    el('div', { class: 'item-head' },
      el('h3', {}, `${fmtTime(b.booking_time)} · ${b.customer_name}`),
      el('span', { class: `status ${STATUS_CLASS[b.status] || ''}` }, b.status),
    ),
    el('dl', {},
      el('dt', {}, 'الخدمة'), el('dd', {}, b.service_title),
      el('dt', {}, 'الهاتف'), el('dd', { dir: 'ltr', style: 'text-align:right' }, el('a', { href: `tel:+${waNumber(b.customer_phone)}` }, `+${waNumber(b.customer_phone)}`)),
      el('dt', {}, 'المكان'), el('dd', {}, place),
      b.notes ? el('dt', {}, 'ملاحظات') : null, b.notes ? el('dd', {}, b.notes) : null,
    ),
    el('div', { class: 'item-actions' }, ...actions),
  );
}

async function setStatus(btn, b, status, message) {
  await busy(btn, async () => {
    const { error } = await sb.from('bookings').update({ status }).eq('id', b.id);
    if (error) {
      toast(error.code === '23505' ? 'يوجد حجز آخر فعّال في نفس الموعد' : 'تعذر التحديث', true);
      return;
    }
    b.status = status;
    renderBookings();
    toast(`تم: ${status}`);
    if (message && confirm('إرسال رسالة التأكيد للزبونة عبر واتساب؟')) window.open(waLink(b.customer_phone, message), '_blank', 'noopener');
  });
}

async function remind(btn, b, message) {
  window.open(waLink(b.customer_phone, message), '_blank', 'noopener');
  if (b.reminded) return;
  await busy(btn, async () => {
    const { error } = await sb.from('bookings').update({ reminded: true }).eq('id', b.id);
    if (!error) { b.reminded = true; renderBookings(); }
  });
}

async function removeBooking(btn, b) {
  if (!confirm(`حذف حجز ${b.customer_name} نهائياً؟`)) return;
  await busy(btn, async () => {
    const { error } = await sb.from('bookings').delete().eq('id', b.id);
    if (error) { toast('تعذر الحذف', true); return; }
    bookings = bookings.filter((x) => x.id !== b.id);
    renderBookings();
    toast('تم الحذف');
  });
}

$('#bookingFilter').addEventListener('change', renderBookings);
$('#refreshBtn').addEventListener('click', (e) => busy(e.currentTarget, loadBookings));
document.addEventListener('visibilitychange', () => { if (!document.hidden && started) loadBookings(); });

// =====================================================================
//  الفيديوهات
// =====================================================================
async function loadVideos() {
  const { data, error } = await sb.from('videos').select('*').order('created_at', { ascending: false });
  if (error) { toast('تعذر تحميل الفيديوهات', true); return; }
  videos = data || [];
  renderVideos();
}

function renderVideos() {
  const box = $('#videoList');
  if (!videos.length) { box.replaceChildren(el('p', { class: 'empty' }, 'لم تُضيفي أي فيديو بعد')); return; }
  box.replaceChildren(...videos.map((v) => {
    const cover = publicUrl('covers', v.cover_path);
    const title = el('input', { type: 'text', value: v.title, maxlength: 150, 'aria-label': 'العنوان' });
    const price = el('input', { type: 'text', value: v.price || '', maxlength: 50, 'aria-label': 'السعر', placeholder: 'السعر' });
    const coverInput = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
    coverInput.addEventListener('change', () => replaceCover(v, coverInput.files[0]));
    return el('article', { class: 'item' },
      el('div', { class: 'video-row' },
        cover ? el('img', { src: cover, alt: '', loading: 'lazy' }) : el('div', { class: 'thumb-empty' }),
        el('div', { style: 'display:grid;gap:8px' }, title, price,
          el('small', { class: 'muted' }, `#${v.id} · ${new Date(v.created_at).toLocaleDateString('ar-u-nu-latn')}`)),
      ),
      el('div', { class: 'item-actions' },
        el('button', { class: 'btn btn-small btn-primary', onclick: (e) => updateVideo(e.currentTarget, v, title.value, price.value) }, 'حفظ'),
        el('button', { class: 'btn btn-small btn-ghost', onclick: () => coverInput.click() }, 'تغيير الغلاف'),
        el('a', { class: 'btn btn-small btn-ghost', href: `./#video-${v.id}`, target: '_blank' }, 'عرض'),
        el('button', { class: 'btn btn-small btn-danger', onclick: (e) => deleteVideo(e.currentTarget, v) }, 'حذف'),
        coverInput,
      ),
    );
  }));
}

const fileName = (ext) => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
const extOf = (file, fallback) => (file.name.split('.').pop() || fallback).toLowerCase().replace(/[^a-z0-9]/g, '') || fallback;

// توليد صورة غلاف من إطار في الفيديو (لتوفير بيانات الزائرات)
function coverFromVideo(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.preload = 'auto'; video.src = url;
    const done = (blob) => { URL.revokeObjectURL(url); resolve(blob); };
    const timer = setTimeout(() => done(null), 15000);
    video.addEventListener('loadeddata', () => { video.currentTime = Math.min(1, (video.duration || 2) / 3); }, { once: true });
    video.addEventListener('seeked', () => {
      const w = 720, h = Math.round(w * (video.videoHeight / video.videoWidth || 1.25));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(video, 0, 0, w, h);
      clearTimeout(timer);
      c.toBlob((b) => done(b), 'image/jpeg', 0.8);
    }, { once: true });
    video.addEventListener('error', () => { clearTimeout(timer); done(null); }, { once: true });
  });
}

const videoForm = $('#videoForm');
videoForm.cover.addEventListener('change', () => {
  const f = videoForm.cover.files[0];
  $('#coverPreview').hidden = !f;
  if (f) $('#coverPreview').src = URL.createObjectURL(f);
});

function setProgress(p) {
  $('#uploadProgress').hidden = p == null;
  $('#uploadProgress > div').style.width = `${p || 0}%`;
}

videoForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#videoSubmit');
  const err = $('#videoError');
  err.textContent = '';
  const title = videoForm.title.value.trim();
  const price = videoForm.price.value.trim();
  const file = videoForm.video.files[0];
  let cover = videoForm.cover.files[0];
  if (!title) { err.textContent = 'اكتبي العنوان'; return; }
  if (!file) { err.textContent = 'اختاري ملف الفيديو'; return; }
  if (file.size > 50 * 1024 * 1024) { err.textContent = 'حجم الفيديو أكبر من 50MB. صغّريه أولاً (مثلاً بتطبيق ضغط الفيديو).'; return; }

  await busy(btn, async () => {
    const label = btn.textContent;
    const uploaded = [];
    try {
      btn.textContent = 'جاري التجهيز...';
      setProgress(10);
      if (!cover) cover = await coverFromVideo(file);

      btn.textContent = 'جاري رفع الفيديو...';
      setProgress(25);
      const videoPath = fileName(extOf(file, 'mp4'));
      const up = await sb.storage.from('videos').upload(videoPath, file, { contentType: file.type || 'video/mp4', cacheControl: '31536000' });
      if (up.error) throw up.error;
      uploaded.push(['videos', videoPath]);
      setProgress(80);

      let coverPath = null;
      if (cover) {
        coverPath = fileName(cover.type === 'image/png' ? 'png' : cover.type === 'image/webp' ? 'webp' : 'jpg');
        const cu = await sb.storage.from('covers').upload(coverPath, cover, { contentType: cover.type || 'image/jpeg', cacheControl: '31536000' });
        if (cu.error) throw cu.error;
        uploaded.push(['covers', coverPath]);
      }
      setProgress(95);

      const { error } = await sb.from('videos').insert({ title, price: price || null, video_path: videoPath, cover_path: coverPath });
      if (error) throw error;

      setProgress(100);
      toast('تم نشر الفيديو ✓');
      videoForm.reset();
      $('#coverPreview').hidden = true;
      await loadVideos();
    } catch (ex) {
      console.error(ex);
      for (const [bucket, path] of uploaded) await sb.storage.from(bucket).remove([path]);
      err.textContent = `تعذر الرفع: ${ex.message || 'خطأ غير معروف'}`;
    } finally {
      btn.textContent = label;
      setTimeout(() => setProgress(null), 800);
    }
  });
});

async function updateVideo(btn, v, title, price) {
  title = title.trim();
  if (!title) { toast('العنوان مطلوب', true); return; }
  await busy(btn, async () => {
    const { error } = await sb.from('videos').update({ title, price: price.trim() || null }).eq('id', v.id);
    if (error) { toast('تعذر الحفظ', true); return; }
    Object.assign(v, { title, price: price.trim() || null });
    toast('تم الحفظ');
  });
}

async function replaceCover(v, file) {
  if (!file) return;
  const path = fileName(extOf(file, 'jpg'));
  const up = await sb.storage.from('covers').upload(path, file, { contentType: file.type, cacheControl: '31536000' });
  if (up.error) { toast('تعذر رفع الصورة', true); return; }
  const { error } = await sb.from('videos').update({ cover_path: path }).eq('id', v.id);
  if (error) { await sb.storage.from('covers').remove([path]); toast('تعذر الحفظ', true); return; }
  if (v.cover_path) await sb.storage.from('covers').remove([v.cover_path]);
  v.cover_path = path;
  renderVideos();
  toast('تم تغيير الغلاف');
}

async function deleteVideo(btn, v) {
  if (!confirm(`حذف "${v.title}" نهائياً؟ (الحجوزات المرتبطة به تبقى)`)) return;
  await busy(btn, async () => {
    const { error } = await sb.from('videos').delete().eq('id', v.id);
    if (error) { toast('تعذر الحذف', true); return; }
    await sb.storage.from('videos').remove([v.video_path]);
    if (v.cover_path) await sb.storage.from('covers').remove([v.cover_path]);
    videos = videos.filter((x) => x.id !== v.id);
    renderVideos();
    toast('تم الحذف');
  });
}

// =====================================================================
//  الإعدادات
// =====================================================================
const settingsForm = $('#settingsForm');
$('#daysOff').replaceChildren(...DAYS.map((d, i) => el('label', {}, el('input', { type: 'checkbox', name: 'day', value: i }), d)));

async function loadSettings() {
  const { data, error } = await sb.from('settings').select('*').eq('id', 1).maybeSingle();
  if (error || !data) { toast('تعذر تحميل الإعدادات', true); return; }
  settings = data;
  const f = settingsForm;
  f.shop_name.value = data.shop_name || '';
  f.whatsapp_phone.value = data.whatsapp_phone || '';
  f.work_start.value = String(data.work_start).slice(0, 5);
  f.work_end.value = String(data.work_end).slice(0, 5);
  if (![...f.slot_minutes.options].some((o) => o.value === String(data.slot_minutes))) {
    f.slot_minutes.append(el('option', { value: data.slot_minutes }, `${data.slot_minutes} دقيقة`));
  }
  f.slot_minutes.value = String(data.slot_minutes);
  f.querySelectorAll('input[name="day"]').forEach((c) => { c.checked = (data.days_off || []).includes(Number(c.value)); });
  f.home_service_enabled.checked = !!data.home_service_enabled;
  f.home_service_fee.value = data.home_service_fee || '';
  f.home_service_areas.value = data.home_service_areas || '';
  if (!data.whatsapp_phone) toast('⚠️ أضيفي رقم واتساب من تبويب الإعدادات', true);
}

settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = settingsForm;
  const err = $('#settingsError');
  err.textContent = '';
  const phone = waNumber(f.whatsapp_phone.value);
  if (phone && !/^\d{8,15}$/.test(phone)) { err.textContent = 'رقم واتساب غير صحيح'; return; }
  if (f.work_start.value >= f.work_end.value) { err.textContent = 'يجب أن تكون بداية العمل قبل نهايته'; return; }
  const days_off = [...f.querySelectorAll('input[name="day"]:checked')].map((c) => Number(c.value));
  if (days_off.length === 7) { err.textContent = 'لا يمكن أن تكون كل الأيام إجازة'; return; }

  const payload = {
    shop_name: f.shop_name.value.trim() || 'Varha Issa Makeup',
    whatsapp_phone: phone,
    work_start: f.work_start.value,
    work_end: f.work_end.value,
    slot_minutes: Number(f.slot_minutes.value),
    days_off,
    home_service_enabled: f.home_service_enabled.checked,
    home_service_fee: f.home_service_fee.value.trim(),
    home_service_areas: f.home_service_areas.value.trim(),
  };
  await busy(f.querySelector('button[type="submit"]'), async () => {
    const { error } = await sb.from('settings').update(payload).eq('id', 1);
    if (error) { err.textContent = 'تعذر الحفظ: تحققي من القيم'; return; }
    f.whatsapp_phone.value = phone;
    toast('تم حفظ الإعدادات ✓');
  });
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
