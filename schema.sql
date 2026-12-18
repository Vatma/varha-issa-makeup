-- =====================================================================
--  Varha Issa Makeup — مخطط قاعدة البيانات (Supabase / PostgreSQL)
--  الصقي هذا الملف كاملاً مرة واحدة في: Supabase → SQL Editor → Run
--  (الملف آمن لإعادة التشغيل: لا يحذف أي بيانات موجودة)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) الجداول
-- ---------------------------------------------------------------------

create table if not exists public.videos (
  id          bigint generated always as identity primary key,
  title       text not null check (char_length(title) between 1 and 150),
  price       text check (price is null or char_length(price) <= 50),
  video_path  text not null check (char_length(video_path) <= 300),
  cover_path  text check (cover_path is null or char_length(cover_path) <= 300),
  created_at  timestamptz not null default now()
);

create table if not exists public.settings (
  id                    int primary key default 1 check (id = 1),   -- صف واحد فقط
  shop_name             text not null default 'Varha Issa Makeup' check (char_length(shop_name) <= 80),
  whatsapp_phone        text not null default '' check (whatsapp_phone ~ '^[0-9]{0,15}$'),
  work_start            time not null default '10:00',
  work_end              time not null default '20:00',
  slot_minutes          int  not null default 60 check (slot_minutes between 15 and 240),
  days_off              int[] not null default '{5}'                 -- 0=الأحد ... 5=الجمعة 6=السبت
                        check (days_off <@ array[0,1,2,3,4,5,6]),
  home_service_enabled  boolean not null default false,
  home_service_fee      text not null default '' check (char_length(home_service_fee) <= 50),
  home_service_areas    text not null default '' check (char_length(home_service_areas) <= 300),
  check (work_start < work_end)
);

insert into public.settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.bookings (
  id              bigint generated always as identity primary key,
  customer_name   text not null check (char_length(btrim(customer_name)) between 2 and 80),
  customer_phone  text not null check (customer_phone ~ '^[0-9]{8,15}$'),
  video_id        bigint references public.videos(id) on delete set null,
  service_title   text not null check (char_length(service_title) between 1 and 150),
  booking_date    date not null,
  booking_time    time not null,
  at_home         boolean not null default false,
  address         text check (address is null or char_length(address) <= 300),
  notes           text check (notes is null or char_length(notes) <= 500),
  status          text not null default 'جديد' check (status in ('جديد', 'مؤكد', 'ملغي')),
  reminded        boolean not null default false,
  created_at      timestamptz not null default now()
);

-- منع حجز نفس الموعد مرتين (إلا إذا كان الحجز السابق ملغياً)
create unique index if not exists bookings_unique_slot
  on public.bookings (booking_date, booking_time)
  where status <> 'ملغي';

create index if not exists bookings_date_idx on public.bookings (booking_date);
create index if not exists bookings_video_idx on public.bookings (video_id);
create index if not exists videos_created_idx on public.videos (created_at desc);

-- ---------------------------------------------------------------------
-- 2) التحقق من الحجز الجديد (تاريخ، أيام الإجازة، ساعات العمل، العنوان)
--    التوقيت: نواكشوط = Africa/Nouakchott (UTC)
-- ---------------------------------------------------------------------

create or replace function public.validate_booking()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  s        public.settings%rowtype;
  v_today  date := (now() at time zone 'Africa/Nouakchott')::date;
  v_now    time := (now() at time zone 'Africa/Nouakchott')::time;
  v_mins   int;
  v_title  text;
begin
  select * into s from public.settings where id = 1;

  new.customer_name := btrim(new.customer_name);

  if new.booking_date < v_today then
    raise exception 'لا يمكن الحجز في تاريخ ماضٍ' using errcode = 'P0001';
  end if;

  if new.booking_date = v_today and new.booking_time <= v_now then
    raise exception 'هذا الوقت قد مضى، اختاري وقتاً آخر' using errcode = 'P0001';
  end if;

  if new.booking_date > v_today + 180 then
    raise exception 'التاريخ بعيد جداً' using errcode = 'P0001';
  end if;

  if extract(dow from new.booking_date)::int = any (s.days_off) then
    raise exception 'هذا اليوم يوم إجازة' using errcode = 'P0001';
  end if;

  v_mins := (extract(epoch from (new.booking_time - s.work_start)) / 60)::int;
  if new.booking_time < s.work_start
     or v_mins % s.slot_minutes <> 0
     or extract(epoch from (s.work_end - new.booking_time)) / 60 < s.slot_minutes then
    raise exception 'الوقت خارج ساعات العمل' using errcode = 'P0001';
  end if;

  if new.at_home then
    if not s.home_service_enabled then
      raise exception 'خدمة التنقل إلى المنزل غير متاحة حالياً' using errcode = 'P0001';
    end if;
    if new.address is null or char_length(btrim(new.address)) < 3 then
      raise exception 'يرجى كتابة العنوان' using errcode = 'P0001';
    end if;
  else
    new.address := null;
  end if;

  -- اسم الخدمة يؤخذ من قاعدة البيانات عند ربط الحجز بفيديو (لا نثق بالمتصفح)
  if new.video_id is not null then
    select title into v_title from public.videos where id = new.video_id;
    if v_title is null then
      new.video_id := null;
    else
      new.service_title := v_title;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists bookings_validate on public.bookings;
create trigger bookings_validate
  before insert on public.bookings
  for each row execute function public.validate_booking();

-- ---------------------------------------------------------------------
-- 3) دالة الأوقات المحجوزة (بدون أي بيانات شخصية)
-- ---------------------------------------------------------------------

create or replace function public.taken_slots(d date)
returns setof time
language sql
stable
security definer
set search_path = public
as $$
  select booking_time
  from public.bookings
  where booking_date = d
    and status <> 'ملغي'
  order by booking_time;
$$;

revoke all on function public.taken_slots(date) from public;
grant execute on function public.taken_slots(date) to anon, authenticated;

revoke all on function public.validate_booking() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4) الصلاحيات وسياسات الأمان (RLS)
-- ---------------------------------------------------------------------

alter table public.videos   enable row level security;
alter table public.settings enable row level security;
alter table public.bookings enable row level security;

revoke all on public.videos, public.settings, public.bookings from anon;
grant select on public.videos, public.settings to anon;
grant insert (customer_name, customer_phone, video_id, service_title,
              booking_date, booking_time, at_home, address, notes)
  on public.bookings to anon;
grant select, insert, update, delete on public.videos, public.settings, public.bookings to authenticated;

-- videos: قراءة للجميع، كتابة للمسجل فقط
drop policy if exists "videos_read_all"      on public.videos;
drop policy if exists "videos_admin_write"   on public.videos;
create policy "videos_read_all"    on public.videos for select to anon, authenticated using (true);
create policy "videos_admin_write" on public.videos for all    to authenticated using (true) with check (true);

-- settings: قراءة للجميع، تعديل للمسجل فقط
drop policy if exists "settings_read_all"    on public.settings;
drop policy if exists "settings_admin_write" on public.settings;
create policy "settings_read_all"    on public.settings for select to anon, authenticated using (true);
create policy "settings_admin_write" on public.settings for update to authenticated using (true) with check (true);

-- bookings: الزائر يضيف فقط (بحالة "جديد")، ولا يقرأ أبداً
drop policy if exists "bookings_public_insert" on public.bookings;
drop policy if exists "bookings_admin_all"     on public.bookings;
create policy "bookings_public_insert" on public.bookings for insert to anon
  with check (status = 'جديد' and reminded = false);
create policy "bookings_admin_all"     on public.bookings for all to authenticated
  using (true) with check (true);

-- ---------------------------------------------------------------------
-- 5) التخزين: Buckets عامة للفيديوهات والأغلفة
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('videos', 'videos', true, 52428800,  array['video/mp4', 'video/webm', 'video/quicktime']),
  ('covers', 'covers', true, 5242880,   array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- القراءة العامة تتم عبر الروابط العامة للـ bucket. الرفع والتعديل والحذف للمسجل فقط.
drop policy if exists "media_admin_select" on storage.objects;
drop policy if exists "media_admin_insert" on storage.objects;
drop policy if exists "media_admin_update" on storage.objects;
drop policy if exists "media_admin_delete" on storage.objects;
create policy "media_admin_select" on storage.objects for select to authenticated
  using (bucket_id in ('videos', 'covers'));
create policy "media_admin_insert" on storage.objects for insert to authenticated
  with check (bucket_id in ('videos', 'covers'));
create policy "media_admin_update" on storage.objects for update to authenticated
  using (bucket_id in ('videos', 'covers'));
create policy "media_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id in ('videos', 'covers'));
